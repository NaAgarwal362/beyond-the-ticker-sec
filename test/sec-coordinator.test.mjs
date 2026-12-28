import test from 'node:test';
import assert from 'node:assert/strict';
import {PersistentCoordinator} from '../src/sec-coordinator.mjs';
class FakeStorage {
 constructor(){this.data=new Map();this.failSync=false;this.failRead=false;this.kv={get:k=>{if(this.failRead)throw Error('read failed');return this.data.has(k)?JSON.parse(JSON.stringify(this.data.get(k))):undefined;},put:(k,v)=>this.data.set(k,JSON.parse(JSON.stringify(v)))};}
 transactionSync(fn){const before=new Map(this.data);try{return fn();}catch(e){this.data=before;throw e;}}
 async sync(){if(this.failSync)throw Error('sync failed');}
}
function fixture(){let now=Date.UTC(2026,0,1);const storage=new FakeStorage();return {storage,c:new PersistentCoordinator(storage,()=>now),advance:ms=>{now+=ms;},restart:()=>new PersistentCoordinator(storage,()=>now)};}
async function rejects(fn){try{await fn();return false;}catch{return true;}}
test("initialize and reload state",async()=>assert.equal(await (async()=>{const f=fixture();return (await f.c.status()).attempts_today===0&&(await f.restart().status()).ready===true;})(),true));
test("parallel reservations allow one",async()=>assert.equal(await (async()=>{const f=fixture();const out=await Promise.all([f.c.begin('a'),f.c.begin('b')]);return out.filter(x=>x.kind==='reserved').length===1&&out.filter(x=>x.reason==='in_flight').length===1;})(),true));
test("restart preserves unresolved reservation",async()=>assert.equal(await (async()=>{const f=fixture();await f.c.begin('a');f.advance(86400000);return (await f.restart().begin('b')).reason==='in_flight';})(),true));
test("completion persists cooldown",async()=>assert.equal(await (async()=>{const f=fixture();const a=await f.c.begin('a');f.advance(5000);await f.c.finish(a.id,200);f.advance(1999);if((await f.restart().begin('b')).reason!=='cooldown')return false;f.advance(1);return (await f.restart().begin('b')).kind==='reserved';})(),true));
test("backoff persists",async()=>assert.equal(await (async()=>{const f=fixture();const a=await f.c.begin('a');await f.c.finish(a.id,429,'1200');f.advance(1199999);if((await f.restart().begin('b')).reason!=='cooldown')return false;f.advance(1);return (await f.restart().begin('b')).kind==='reserved';})(),true));
test("cache survives restart without new attempt",async()=>assert.equal(await (async()=>{const f=fixture();const a=await f.c.begin('a');await f.c.finish(a.id,200,null,'{"value":1}');return (await f.restart().begin('a')).kind==='cache'&&(await f.c.status()).attempts_today===1;})(),true));
test("cache expires",async()=>assert.equal(await (async()=>{const f=fixture();const a=await f.c.begin('a');await f.c.finish(a.id,200,null,'{"value":1}');f.advance(3600000);return (await f.restart().begin('a')).kind==='reserved';})(),true));
test("errors and oversized or malformed bodies not cached",async()=>assert.equal(await (async()=>{const f=fixture();for(const [status,body] of [[500,'{}'],[200,'x'],[200,JSON.stringify({v:'x'.repeat(40000)})]]){const a=await f.c.begin('a');await f.c.finish(a.id,status,null,body);f.advance(2000);}return (await f.c.status()).cache_entries===0;})(),true));
test("cache bounded and oldest evicted",async()=>assert.equal(await (async()=>{const f=fixture();for(let i=0;i<9;i++){const a=await f.c.begin('k'+i);await f.c.finish(a.id,200,null,'{}');f.advance(2000);}return (await f.c.status()).cache_entries===8&&(await f.c.begin('k0')).kind==='reserved';})(),true));
test("daily limit persists across reload",async()=>assert.equal(await (async()=>{const f=fixture();for(let i=0;i<100;i++){const a=await f.c.begin('a');await f.c.finish(a.id,null);f.advance(2000);}return (await f.restart().begin('a')).reason==='daily_limit';})(),true));
test("missing state with schema fails closed",async()=>assert.equal(await (async()=>{const f=fixture();await f.c.status();f.storage.data.delete('record');return rejects(()=>f.restart().begin('a'));})(),true));
test("storage failure denies reservation",async()=>assert.equal(await (async()=>{const f=fixture();f.storage.failSync=true;const failed=await rejects(()=>f.c.begin('a'));f.storage.failSync=false;return failed&&(await f.restart().begin('a')).reason==='in_flight';})(),true));
test("read error never initializes state",async()=>assert.equal(await (async()=>{const f=fixture();f.storage.failRead=true;return (await rejects(()=>f.c.begin('a')))&&f.storage.data.size===0;})(),true));
test("wrong completion id leaves reservation locked",async()=>assert.equal(await (async()=>{const f=fixture();await f.c.begin('a');return (await rejects(()=>f.c.finish('wrong',200)))&&(await f.restart().begin('b')).reason==='in_flight';})(),true));
