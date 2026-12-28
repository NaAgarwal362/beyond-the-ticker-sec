import {initialState,reserve,complete,fresh} from './sec-policy.mjs';
// Atomic SQLite-backed storage. No upstream networking. Cache cap is conservative to keep the entire record bounded.
const MAX_ENTRIES=8, MAX_CHARS=40000;
function validResource(key){return typeof key==='string'&&/^[A-Za-z0-9_./-]{1,200}$/.test(key)&&!key.includes('..');}
function bodyOkay(body){if(typeof body!=='string'||body.length>MAX_CHARS)return false;try{const v=JSON.parse(body);return v!==null&&typeof v==='object'&&!Array.isArray(v);}catch{return false;}}
function validateRecord(r,now){
 if(!r||typeof r!=='object'||!r.policy||!Array.isArray(r.cache)||r.cache.length>MAX_ENTRIES)throw Error('Invalid coordinator record');
 const p=r.policy;
 if(p.day===null?(p.attempts!==0||p.active!==null||p.lastAt!==0||p.nextAt!==0):(!/^\d{4}-\d{2}-\d{2}$/.test(p.day)||!Number.isInteger(p.attempts)||p.attempts<1||p.attempts>100||(p.active!==null&&p.active!==p.day+':'+p.attempts)))throw Error('Invalid policy state');
 if(p.active===null?r.pendingKey!==null:!validResource(r.pendingKey))throw Error('Invalid pending key');
 reserve(p,now);
 const seen=new Set();
 for(const e of r.cache){if(!e||!validResource(e.key)||seen.has(e.key)||!Number.isSafeInteger(e.fetchedAt)||e.fetchedAt<0||e.fetchedAt>p.lastAt||!bodyOkay(e.body))throw Error('Invalid cache');seen.add(e.key);}
}
export class PersistentCoordinator {
 constructor(storage,clock=()=>Date.now()){this.storage=storage;this.clock=clock;}
 async transact(action){
  const storage=this.storage;
  const result=storage.transactionSync(()=>{
   const now=this.clock(),marker=storage.kv.get('schema');
   let record=storage.kv.get('record');
   if(marker===undefined&&record===undefined){record={policy:initialState(),pendingKey:null,cache:[]};storage.kv.put('schema',1);storage.kv.put('record',record);}
   else if(marker!==1||record===undefined)throw Error('Missing or unknown persistent state');
   validateRecord(record,now);
   return action(record,now,storage.kv);
  });
  await storage.sync();
  return result;
 }
 async status(){return this.transact((r,now)=>({ready:true,attempts_today:r.policy.day===new Date(now).toISOString().slice(0,10)?r.policy.attempts:0,in_flight:r.policy.active!==null,cache_entries:r.cache.filter(e=>fresh(e,now)).length}));}
 async begin(key){
  if(!validResource(key))throw Error('Invalid resource');
  return this.transact((r,now,kv)=>{
   const cached=r.cache.find(e=>e.key===key&&fresh(e,now));
   if(cached)return {kind:'cache',body:cached.body,fetchedAt:cached.fetchedAt};
   const a=reserve(r.policy,now);
   if(!a.ok)return {kind:'blocked',reason:a.reason,retryAt:a.retryAt??null};
   kv.put('record',{...r,policy:a.state,pendingKey:key});
   return {kind:'reserved',id:a.id};
  });
 }
 async finish(id,status,retryAfter=null,body=null){
  return this.transact((r,now,kv)=>{
   const policy=complete(r.policy,id,now,status,retryAfter);
   let cache=r.cache.filter(e=>fresh(e,now));
   if(status===200&&bodyOkay(body)){
    cache=cache.filter(e=>e.key!==r.pendingKey);
    cache.push({key:r.pendingKey,body,fetchedAt:now});
    cache=cache.slice(-MAX_ENTRIES);
   }
   kv.put('record',{policy,pendingKey:null,cache});
   return {completed:true};
  });
 }
}
