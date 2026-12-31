import {OAuthProvider} from '@cloudflare/workers-oauth-provider';
import worker from './worker.mjs';
import {PUBLIC_PATH,servePublicApple} from './public-demo.mjs';
import {toolPaths} from './mcp-protocol.mjs';
import {handleMcp,validOrigin} from './mcp-http.mjs';
import {readLimited} from './sec-fetch.mjs';
import {ORIGIN,CLIENT,REDIRECT,SCOPE,RESOURCE,keyFormat,ready,allowedClient,allowedScopes,trustedToken,consentPage} from './owner-policy.mjs';
export {SecCoordinator} from './durable-object.mjs';
export {LoginLimiter} from './login-limiter.mjs';
function protect(h){h.set('cache-control','no-store');h.set('referrer-policy','no-referrer');h.set('x-content-type-options','nosniff');h.set('x-frame-options','DENY');h.set('content-security-policy',"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");return h;}
function local(msg,status=400){return new Response(msg,{status,headers:protect(new Headers({'content-type':'text/plain; charset=utf-8'}))});}
function redirect(headers,target){const u=new URL(target);if(u.origin!=='https://chatgpt.com'||u.pathname!=='/connector_platform_oauth_redirect'||u.hash||u.username||u.password)return local('Unexpected callback');headers.set('location',target);return new Response(null,{status:303,headers:protect(headers)});}
async function matchKey(candidate,secret){
 if(!keyFormat(candidate)||!keyFormat(secret))return false;
 const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const sig=await crypto.subtle.sign('HMAC',key,enc.encode(candidate));
 return crypto.subtle.verify('HMAC',key,sig,enc.encode(secret));
}
function validAuth(a){return allowedClient(a.clientId,a.redirectUri)&&allowedScopes(a.scope);}
async function authorize(request,env){
 const oauth=env.OAUTH_PROVIDER;
 if(request.method==='GET'){
  const q=new URL(request.url).searchParams;
  if(q.getAll('client_id').length!==1||q.getAll('redirect_uri').length!==1||!allowedClient(q.get('client_id'),q.get('redirect_uri'))||q.get('code_challenge_method')!=='S256')return local('Use ChatGPT OAuth with CIMD and PKCE.');
  const a=await oauth.parseAuthRequest(request);
  if(!validAuth(a))return local('Unsupported authorization request');
  const details=await oauth.describeConsent(a),consent=await oauth.beginConsent(a);
  consent.headers.set('content-type','text/html; charset=utf-8');
  // Keep Origin available on same-origin HTML form POSTs; never send referrers cross-origin.
  const headers=protect(consent.headers);
  headers.set('referrer-policy','same-origin');
  // Chromium checks form-action against the redirect chain too. Allow only the registered callback.
  headers.set('content-security-policy',`default-src 'none'; form-action 'self' ${REDIRECT}; frame-ancestors 'none'; base-uri 'none'`);
  return new Response(consentPage(details,consent.handle),{headers});
 }
 if(request.method!=='POST')return local('Method not allowed',405);
 if(request.headers.get('origin')!==ORIGIN||!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return local('Invalid consent origin or content type',403);
 const form=new URLSearchParams(await readLimited(request,()=>new TextDecoder('utf-8',{fatal:true}),8192));
 const handle=form.get('handle'),decision=form.get('decision');
 if(!handle||form.getAll('handle').length!==1||form.getAll('decision').length!==1||!['approve','deny'].includes(decision))return local('Invalid consent form');
 if(decision==='deny'){const denied=await oauth.denyConsent(request,handle);return redirect(denied.headers,denied.headers.get('location'));}
 // Browser-bound consent handle must be valid; a failed login consumes the handle.
 const approved=await oauth.approveConsent(request,handle);
 if(!validAuth(approved.request))return local('Unsupported authorization request');
 const binding=env.LOGIN_LIMITER,stub=binding.get(binding.idFromName('owner-login-v1'));
 const attempt=await stub.fetch('https://login-limiter.internal/attempt',{method:'POST'});
 if(attempt.status===429)return local('Too many sign-in attempts. Try again after ten minutes.',429);
 if(attempt.status!==204)return local('Sign-in unavailable',503);
 if(form.getAll('login_key').length!==1||!await matchKey(form.get('login_key'),env.OWNER_LOGIN_KEY))return local('Sign-in failed. Start again from ChatGPT.',403);
 const {redirectTo}=await oauth.completeAuthorization({request:approved.request,userId:'owner',metadata:{},scope:approved.request.scope,props:{ownerId:'owner'},revokeExistingGrants:true});
 return redirect(approved.headers,redirectTo);
}
const defaultHandler={async fetch(request,env){
 if(new URL(request.url).pathname!=='/authorize')return local('Not found',404);
 try{return await authorize(request,env);}catch{return local('Authorization could not be completed. Start again from ChatGPT.',400);}
}};
const apiHandler={async fetch(request,env,ctx){
 if(new URL(request.url).pathname!=='/mcp')return local('Not found',404);
 if(!trustedToken(ctx))return local('Unauthorized',403);
 if(!validOrigin(request))return local('Forbidden origin',403);
 return handleMcp(request,async(name,args)=>{
  const u=new URL(toolPaths[name],ORIGIN);
  for(const [k,v] of Object.entries(args))u.searchParams.set(k,v);
  const r=await worker.fetch(new Request(u,{headers:{authorization:'Bearer '+env.MCP_API_KEY}}),env);
  return {status:r.status,body:await r.json()};
 });
}};
const provider=new OAuthProvider({
 apiRoute:'/mcp',apiHandler,defaultHandler,authorizeEndpoint:'/authorize',tokenEndpoint:'/oauth/token',
 resourceMetadata:{resource:RESOURCE,authorization_servers:[ORIGIN]},requiredScopes:[SCOPE],
 scopesSupported:[SCOPE,'offline_access'],clientIdMetadataDocumentEnabled:true,
 accessTokenTTL:3600,refreshTokenTTL:604800
});
export default {async fetch(request,env,ctx){
 const u=new URL(request.url),p=u.pathname;
 if(u.origin!==ORIGIN)return local('Not found',404);
 if(p===PUBLIC_PATH)return servePublicApple(request,env);
 if(p==='/health'){
  const r=await worker.fetch(request,env);if(!r.ok)return r;
  return Response.json({...await r.json(),oauth_mode:'owner-login',oauth_ready:ready(env)},{headers:{'cache-control':'no-store'}});
 }
 if(['/status','/financials','/filings','/nport'].includes(p))return worker.fetch(request,env);
 if(p==='/mcp'&&!validOrigin(request))return local('Forbidden origin',403);
 if(!ready(env))return local('OAuth configuration pending',503);
 // Only official CIMD client accepted. No public dynamic registration endpoint.
 try{return await provider.fetch(request,env,ctx);}catch{return local('OAuth service unavailable',503);}
}};
