import {dispatch,supportedVersions} from './mcp-protocol.mjs';
import {readLimited} from './sec-fetch.mjs';
const headers={'content-type':'application/json','cache-control':'no-store'};
function json(body,status=200,extra={}){return new Response(JSON.stringify(body),{status,headers:{...headers,...extra}});}
export function validOrigin(request){
 const origin=request.headers.get('origin');
 return origin===null||origin===new URL(request.url).origin;
}
export async function handleMcp(request,invoke){
 if(!validOrigin(request))return json({error:'Forbidden origin'},403);
 if(request.method!=='POST')return json({error:'Method not allowed'},405,{allow:'POST'});
 const version=request.headers.get('mcp-protocol-version');
 if(version!==null&&!supportedVersions.includes(version))return json({error:'Unsupported MCP protocol version'},400);
 const accept=request.headers.get('accept')||'';
 if(!accept.split(',').some(v=>{const [type,...params]=v.trim().toLowerCase().split(';');return (type.trim()==='application/json'||type.trim()==='*/*'||type.trim()==='application/*')&&!params.some(p=>/^q\s*=\s*0(?:\.0*)?$/.test(p.trim()));}))return json({error:'JSON response required'},406);
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return json({error:'Expected application/json'},415);
 let msg;
 try{msg=JSON.parse(await readLimited(request,()=>new TextDecoder('utf-8',{fatal:true}),16384));}
 catch{return json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid or oversized JSON'}},400);}
 const r=await dispatch(msg,invoke);
 return r.body===null?new Response(null,{status:r.status,headers:{'cache-control':'no-store'}}):json(r.body,r.status);
}
