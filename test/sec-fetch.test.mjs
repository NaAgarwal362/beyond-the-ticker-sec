import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_BYTES,readLimited,retrieve,enabled,parseQuery} from '../src/sec-fetch.mjs';
const q={"cik":"0000001234","period_end":"2025-09-27","as_of":"2026-12-28"},agent="Example Research contact@example.invalid";
function fixtureResult(q){return {...q,company:'Synthetic',currency:'USD',source_url:'https://data.sec.gov/api/xbrl/companyfacts/CIK'+q.cik+'.json',metrics:Object.fromEntries(['revenue','net_income','operating_income','operating_cash_flow','capital_expenditure','free_cash_flow'].map(k=>[k,{value:1,sources:[]}]))};}
function mockResponse(status=200,body='{}',extra={}){
 const h={'content-type':'application/json',...extra};let done=false;
 return {status,headers:{get:k=>h[k]??null},body:{getReader:()=>({read:async()=>{if(done)return {done:true};done=true;return {done:false,value:{byteLength:body.length,text:body}};},cancel:async()=>{},releaseLock:()=>{}})}};
}
function fixture(){
 const events=[],state={response:mockResponse(),begin:{kind:'reserved',id:'test'},failFinish:false,failFetch:false,failBegin:false};
 const coordinator={begin:async key=>{events.push(['begin',key]);if(state.failBegin)throw Error('storage');return state.begin;},finish:async(...args)=>{events.push(['finish',...args]);if(state.failFinish)throw Error('storage');}};
 const deps={controller:()=>({signal:{},abort:()=>{}}),startTimer:()=>1,clearTimer:()=>{},decoder:()=>({decode:v=>v?.text??''}),parse:()=>fixtureResult(q),fetch:async(url,options)=>{events.push(['fetch',url,options]);if(state.failFetch)throw Error('network');return state.response;}};
 return {events,state,coordinator,deps,run:()=>retrieve(coordinator,q,agent,deps)};
}
test("valid request reserves before fetch and completes after",async()=>assert.equal(await (async()=>{const f=fixture(),r=await f.run();return r.status===200&&f.events.map(e=>e[0]).join(',')==='begin,fetch,finish'&&f.events[1][1]==='https://data.sec.gov/api/xbrl/companyfacts/CIK0000001234.json'&&f.events[1][2].redirect==='manual'&&f.events[1][2].headers['User-Agent']===agent&&JSON.parse(f.events[2][4]).cik===q.cik;})(),true));
test("cache hit no upstream",async()=>assert.equal(await (async()=>{const f=fixture();f.state.begin={kind:'cache',body:JSON.stringify(fixtureResult(q)),fetchedAt:1};return (await f.run()).body.cache_hit===true&&f.events.length===1;})(),true));
test("invalid cache fails closed",async()=>assert.equal(await (async()=>{const f=fixture();f.state.begin={kind:'cache',body:'{}',fetchedAt:1};return (await f.run()).status===503&&f.events.length===1;})(),true));
test("budget denial no fetch",async()=>assert.equal(await (async()=>{const f=fixture();f.state.begin={kind:'blocked',reason:'cooldown',retryAt:10};return (await f.run()).status===429&&f.events.length===1;})(),true));
test("storage failure no fetch",async()=>assert.equal(await (async()=>{const f=fixture();f.state.failBegin=true;return (await f.run()).status===503&&f.events.length===1;})(),true));
test("403 and 429 preserve Retry-After",async()=>assert.equal(await (async()=>{for(const status of [403,429]){const f=fixture();f.state.response=mockResponse(status,'',{'retry-after':'1200'});if((await f.run()).status!==429||f.events[2][2]!==status||f.events[2][3]!=='1200'||f.events[2][4]!==null)return false;}return true;})(),true));
test("redirect not followed",async()=>assert.equal(await (async()=>{const f=fixture();f.state.response=mockResponse(302);return (await f.run()).status===502&&f.events.length===3&&f.events[2][4]===null;})(),true));
test("oversized response not cached",async()=>assert.equal(await (async()=>{const f=fixture();f.state.response=mockResponse(200,'{}',{'content-length':String(MAX_BYTES+1)});return (await f.run()).status===502&&f.events[2][4]===null;})(),true));
test("stream size limit",async()=>assert.equal(await (async()=>{try{await readLimited(mockResponse(200,'12345'),()=>({decode:v=>v?.text??''}),4);return false;}catch{return true;}})(),true));
test("invalid JSON not cached",async()=>assert.equal(await (async()=>{const f=fixture();f.state.response=mockResponse(200,'bad');return (await f.run()).status===502&&f.events[2][4]===null;})(),true));
test("network error cooldown and no retry",async()=>assert.equal(await (async()=>{const f=fixture();f.state.failFetch=true;return (await f.run()).status===502&&f.events.length===3&&f.events[2][2]===null&&f.events[2][3]==='600';})(),true));
test("failed completion never returns data",async()=>assert.equal(await (async()=>{const f=fixture();f.state.failFinish=true;return (await f.run()).status===503;})(),true));
test("disabled unless explicit switch and agent",async()=>assert.equal(await (async()=>!enabled({SEC_USER_AGENT:agent})&&!enabled({SEC_LIVE_ENABLED:'true',SEC_USER_AGENT:'bad'})&&enabled({SEC_LIVE_ENABLED:'true',SEC_USER_AGENT:agent}))(),true));
test("wrong result identity not cached",async()=>assert.equal(await (async()=>{const f=fixture();f.deps.parse=()=>({...fixtureResult(q),cik:'0000009999'});return (await f.run()).status===502&&f.events[2][4]===null;})(),true));
test('query accepts only exact parameters and valid dates',()=>{const u=new URL('https://example.invalid/financials?cik=1234&period_end=2025-09-27&as_of=2026-12-28');assert.deepEqual(parseQuery(u,Date.UTC(2026,11,28)),q);u.searchParams.append('cik','9999');assert.throws(()=>parseQuery(u,Date.UTC(2026,11,28)));});
