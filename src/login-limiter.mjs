import {advance} from './owner-policy.mjs';
// Private binding only; global attempt limit persists in SQLite.
export class LoginLimiter {
 constructor(ctx){this.storage=ctx.storage;}
 async fetch(request){
  if(request.method!=='POST'||new URL(request.url).pathname!=='/attempt')return new Response(null,{status:404});
  try{
   const allowed=this.storage.transactionSync(()=>{
    const s=this.storage.kv.get('state'),marker=this.storage.kv.get('initialized');
    if((marker===1&&s===undefined)||(marker===undefined&&s!==undefined)||(marker!==undefined&&marker!==1))throw Error('Invalid login state');
    const r=advance(s,Date.now());
    if(r.allowed){this.storage.kv.put('state',r.state);this.storage.kv.put('initialized',1);}
    return r.allowed;
   });
   await this.storage.sync();
   return new Response(null,{status:allowed?204:429});
  }catch{return new Response(null,{status:503});}
 }
}
