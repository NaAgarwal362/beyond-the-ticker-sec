import {createRemoteJWKSet,jwtVerify} from 'jose';
import {config,owner} from './access-policy.mjs';
import worker from './worker.mjs';
import {handleMcp,validOrigin} from './mcp-http.mjs';
export {SecCoordinator} from './durable-object.mjs';
const ORIGIN='https://beyond-the-ticker-sec.email-navin-agarwal.workers.dev';
const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{'cache-control':'no-store',...headers}});
export async function verifyAssertion(token,c,keyset){
 const keys=keyset??createRemoteJWKSet(new URL(c.issuer+'/cdn-cgi/access/certs'),{timeoutDuration:5000});
 const {payload}=await jwtVerify(token,keys,{issuer:c.issuer,audience:c.audience,algorithms:['RS256'],requiredClaims:['exp','sub','email','type']});
 return owner(payload,c);
}
export function makeAccessWorker(verify=verifyAssertion){
 return {async fetch(request,env){
  const u=new URL(request.url),path=u.pathname;
  if(u.origin!==ORIGIN)return json({error:'Not found'},404);
  if(path==='/health'){
   const r=await worker.fetch(request,env);if(!r.ok)return r;
   return json({...await r.json(),oauth_mode:'cloudflare-access',oauth_ready:!!config(env)});
  }
  // Preserve private direct API routes, never expose raw-key MCP bypass.
  if(path==='/status'||path==='/financials')return worker.fetch(request,env);
  if(path!=='/mcp')return json({error:'Not found'},404);
  if(!validOrigin(request))return json({error:'Forbidden origin'},403);
  const c=config(env);
  if(!c)return json({error:'Access configuration pending'},503);
  const token=request.headers.get('cf-access-jwt-assertion');
  if(!token||token.length>16384)return json({error:'Access authentication required'},401);
  try{if(!await verify(token,c))return json({error:'Unauthorized'},403);}catch{return json({error:'Invalid Access assertion'},403);}
  if(typeof env.MCP_API_KEY!=='string'||!/^[a-f0-9]{64}$/i.test(env.MCP_API_KEY))return json({error:'Server not configured'},503);
  return handleMcp(request,async(name,args)=>{
   const target=new URL(name==='sec_gateway_status'?'/status':'/financials',ORIGIN);
   for(const [k,v] of Object.entries(args))target.searchParams.set(k,v);
   // In-process call only; no credential forwarding to network or SEC.
   const r=await worker.fetch(new Request(target,{headers:{authorization:'Bearer '+env.MCP_API_KEY}}),env);
   return {status:r.status,body:await r.json()};
  });
 }};
}
export default makeAccessWorker();
