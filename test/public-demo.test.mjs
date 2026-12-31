import test from 'node:test';
import assert from 'node:assert/strict';
import {publicApple,servePublicApple,SITE_ORIGIN,PUBLIC_PATH} from '../src/public-demo.mjs';
const clock=()=>Date.parse('2026-12-31T01:00:00Z');
const fake=()=>{const map=new Map();return {kv:{get:k=>map.get(k),put:(k,v)=>map.set(k,structuredClone(v))},transactionSync:f=>f(),sync:async()=>{}}};
const metrics=Object.fromEntries(['revenue','operating_income','net_income','operating_cash_flow','capital_expenditure','free_cash_flow'].map(k=>[k,{value:1,sources:[]}]));
const data={cik:'0000320193',period_end:'2025-09-27',as_of:'2025-11-01',currency:'USD',company:'Apple Inc.',source_url:'https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json',metrics};
test('fixed query and only one daily refresh; persistent public cache',async()=>{
 const storage=fake();let calls=0;const refresh=async r=>{calls++;assert.equal(r.url,'https://sec-coordinator.internal/financials?cik=320193&period_end=2025-09-27&as_of=2025-11-01');return Response.json(data)};
 const first=await publicApple(storage,refresh,clock);assert.equal(first.status,200);assert.equal(first.body.public_cache_hit,false);
 const hit=await publicApple(storage,refresh,clock);assert.equal(hit.body.public_cache_hit,true);assert.equal(calls,1);
 const next=await publicApple(storage,refresh,()=>clock()+86400000);assert.equal(next.status,200);assert.equal(calls,2);
});
test('failed refresh cannot be repeated same day; no fabricated data',async()=>{
 const storage=fake();let calls=0;const refresh=async()=>{calls++;return Response.json({error:'disabled'},{status:503})};
 assert.equal((await publicApple(storage,refresh,clock)).status,503);assert.equal((await publicApple(storage,refresh,clock)).status,429);assert.equal(calls,1);
});
test('concurrent requests share one daily reservation',async()=>{
 const storage=fake();let release;const block=new Promise(r=>release=r);let calls=0;
 const first=publicApple(storage,async()=>{calls++;await block;return Response.json(data)},clock);
 const second=await publicApple(storage,async()=>{calls++;return Response.json(data)},clock);
 assert.equal(second.status,429);release();assert.equal((await first).status,200);assert.equal(calls,1);
});
test('wrong company result rejected',async()=>{assert.equal((await publicApple(fake(),async()=>Response.json({...data,cik:'0000000001'}),clock)).status,503)});
test('public route exact origin, method and no query; coordinator receives no client parameters',async()=>{
 let calls=0;const env={SEC_COORDINATOR:{idFromName:n=>n,get:n=>({fetch:async url=>{calls++;assert.equal(n,'sec-global-v1');assert.equal(url,'https://sec-coordinator.internal/public-apple-fy2025');return Response.json({ok:true})}})}};
 const url='https://example.workers.dev'+PUBLIC_PATH;
 assert.equal((await servePublicApple(new Request(url),env)).status,403);
 assert.equal((await servePublicApple(new Request(url,{headers:{origin:'https://elsewhere.test'}}),env)).status,403);
 assert.equal((await servePublicApple(new Request(url+'?cik=123',{headers:{origin:SITE_ORIGIN}}),env)).status,400);
 assert.equal((await servePublicApple(new Request(url,{method:'POST',headers:{origin:SITE_ORIGIN}}),env)).status,405);
 const res=await servePublicApple(new Request(url,{headers:{origin:SITE_ORIGIN}}),env);
 assert.equal(res.status,200);assert.equal(res.headers.get('access-control-allow-origin'),SITE_ORIGIN);assert.equal(calls,1);
});
