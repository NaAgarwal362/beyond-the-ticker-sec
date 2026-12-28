// Cloudflare's maintained OAuth provider handles codes, PKCE, consent state and token validation.
import {OAuthProvider} from '@cloudflare/workers-oauth-provider';
import worker from './worker.mjs';
import {handleMcp,validOrigin} from './mcp-http.mjs';
import {readLimited} from './sec-fetch.mjs';
import {ORIGIN,CLIENT,REDIRECT,OWNER,SCOPE,RESOURCE,ready,trustedClient,trustedUser,trustedToken,allowedScopes,consentHtml} from './oauth-policy.mjs';
export {SecCoordinator} from './durable-object.mjs';
const CALLBACK=ORIGIN+'/github/callback';
function local(message,status=400){return new Response(message,{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY'}});}
function protect(headers){headers.set('cache-control','no-store');headers.set('referrer-policy','no-referrer');headers.set('x-content-type-options','nosniff');headers.set('content-security-policy',"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");return headers;}
function redirect(headers,target){headers.set('location',target);return new Response(null,{status:302,headers:protect(headers)});}
async function sha256(v){const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v));return btoa(String.fromCharCode(...new Uint8Array(d))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function trustedAuth(a){return trustedClient(a.clientId,a.redirectUri)&&allowedScopes(a.scope);}
async function authorize(request,env){
 const oauth=env.OAUTH_PROVIDER;
 if(request.method==='GET'){
  const q=new URL(request.url).searchParams;
  if(q.getAll('client_id').length!==1||q.getAll('redirect_uri').length!==1||!trustedClient(q.get('client_id'),q.get('redirect_uri'))||q.get('code_challenge_method')!=='S256')return local('Unsupported client or callback. Use ChatGPT CIMD.');
  const a=await oauth.parseAuthRequest(request);
  if(!trustedAuth(a))return local('Unsupported authorization request');
  const details=await oauth.describeConsent(a);
  const consent=await oauth.beginConsent(a);
  consent.headers.set('content-type','text/html; charset=utf-8');
  return new Response(consentHtml(details,consent.handle),{headers:protect(consent.headers)});
 }
 if(request.method!=='POST')return local('Method not allowed',405);
 if(request.headers.get('origin')!==ORIGIN||!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('content-type')||''))return local('Invalid consent request',403);
 const form=new URLSearchParams(await readLimited(request,()=>new TextDecoder('utf-8',{fatal:true}),8192));
 const handle=form.get('handle'),decision=form.get('decision');
 if(!handle||form.getAll('handle').length!==1||form.getAll('decision').length!==1||!['approve','deny'].includes(decision))return local('Invalid consent form');
 if(decision==='deny'){const denied=await oauth.denyConsent(request,handle);return new Response(null,{status:302,headers:protect(denied.headers)});}
 const approved=await oauth.approveConsent(request,handle);
 if(!trustedAuth(approved.request))return local('Unsupported authorization request');
 const verifier=crypto.randomUUID()+crypto.randomUUID();
 const {state,headers}=await oauth.beginUpstream(approved.request,{data:{verifier},headers:approved.headers});
 const u=new URL('https://github.com/login/oauth/authorize');
 for(const [k,v] of Object.entries({client_id:env.GITHUB_CLIENT_ID,redirect_uri:CALLBACK,scope:'read:user',state,code_challenge:await sha256(verifier),code_challenge_method:'S256'}))u.searchParams.set(k,v);
 return redirect(headers,u.toString());
}
async function callback(request,env){
 if(request.method!=='GET')return local('Method not allowed',405);
 const oauth=env.OAUTH_PROVIDER;
 const {request:original,data,headers}=await oauth.finishUpstream(request);
 if(!trustedAuth(original)||typeof data?.verifier!=='string')return local('Invalid authorization');
 const q=new URL(request.url).searchParams,code=q.get('code');
 if(!code||q.getAll('code').length!==1||q.has('error'))return local('GitHub sign-in was not completed');
 const tokenResponse=await fetch('https://github.com/login/oauth/access_token',{method:'POST',redirect:'error',headers:{accept:'application/json','content-type':'application/json'},body:JSON.stringify({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,redirect_uri:CALLBACK,code,code_verifier:data.verifier}),signal:AbortSignal.timeout(10000)});
 if(!tokenResponse.ok)return local('GitHub sign-in failed',502);
 const token=await tokenResponse.json();
 if(typeof token.access_token!=='string'||token.error)return local('GitHub sign-in failed',403);
 const scopes=String(token.scope||'').split(/[, ]+/).filter(Boolean);
 if(scopes.some(s=>s!=='read:user'))return local('Unexpected GitHub permissions; revoke this OAuth app and try again',403);
 const userResponse=await fetch('https://api.github.com/user',{redirect:'error',headers:{authorization:'Bearer '+token.access_token,accept:'application/vnd.github+json','user-agent':'BeyondTheTickerSEC'},signal:AbortSignal.timeout(10000)});
 if(!userResponse.ok||!trustedUser(await userResponse.json()))return local('This GitHub account is not authorized',403);
 // Never persist or forward the GitHub access token. Only store the verified owner ID.
 const scope=[SCOPE,...(original.scope.includes('offline_access')?['offline_access']:[])];
 const {redirectTo}=await oauth.completeAuthorization({request:original,userId:OWNER,metadata:{},scope,props:{ownerId:OWNER},revokeExistingGrants:true});
 const target=new URL(redirectTo);
 if(target.origin!=='https://chatgpt.com'||target.pathname!=='/connector_platform_oauth_redirect')return local('Invalid return destination');
 return redirect(headers,redirectTo);
}
const defaultHandler={async fetch(request,env){
 const path=new URL(request.url).pathname;
 try{
  if(path==='/authorize')return await authorize(request,env);
  if(path==='/github/callback')return await callback(request,env);
  return worker.fetch(request,env);
 }catch{return local('Authorization could not be completed. Start again from ChatGPT.',400);}
}};
const apiHandler={async fetch(request,env,ctx){
 if(new URL(request.url).pathname!=='/mcp')return local('Not found',404);
 if(!trustedToken(ctx))return local('Unauthorized',403);
 if(!validOrigin(request))return local('Forbidden origin',403);
 // Only after provider verifies token, audience and our owner/scope checks.
 // Call existing API handlers in-process, never send the private API key to a network endpoint.
 return handleMcp(request,async(name,args)=>{
  const u=new URL(name==='sec_gateway_status'?'/status':'/financials',ORIGIN);
  for(const [k,v] of Object.entries(args))u.searchParams.set(k,v);
  const r=await worker.fetch(new Request(u,{headers:{authorization:'Bearer '+env.MCP_API_KEY}}),env);
  return {status:r.status,body:await r.json()};
 });
}};
const provider=new OAuthProvider({
 apiRoute:'/mcp',apiHandler,defaultHandler,authorizeEndpoint:'/authorize',tokenEndpoint:'/oauth/token',
 resourceMetadata:{resource:RESOURCE,authorization_servers:[ORIGIN]},requiredScopes:[SCOPE],
 scopesSupported:[SCOPE,'offline_access'],clientIdMetadataDocumentEnabled:true,clientIdMetadataDocumentFallback:false,
 accessTokenTTL:3600,refreshTokenTTL:604800
});
export default {async fetch(request,env,ctx){
 const u=new URL(request.url),p=u.pathname;
 if(u.origin!==ORIGIN)return local('Not found',404);
 if(p==='/health'){
  const r=await worker.fetch(request,env);
  if(!r.ok)return r;
  const b=await r.json();
  return Response.json({...b,oauth_ready:ready(env)},{headers:{'cache-control':'no-store'}});
 }
 if(p==='/status'||p==='/financials')return worker.fetch(request,env);
 if(p==='/mcp'&&!validOrigin(request))return local('Forbidden origin',403);
 if(!ready(env))return local('OAuth configuration pending',503);
 try{return await provider.fetch(request,env,ctx);}catch{return local('OAuth service unavailable',503);}
}};
