import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatch} from '../src/mcp-protocol.mjs';
const now=Date.UTC(2026,11,28),valid={"cik":"1234","period_end":"2025-09-27","as_of":"2026-12-28"};
function request(method,params={},id=1){return {jsonrpc:'2.0',method,params,id};}
function init(protocolVersion='2025-11-25'){return request('initialize',{protocolVersion,capabilities:{},clientInfo:{name:'test',version:'1'}});}
function fixture(){let calls=[];return {calls,run:(msg)=>dispatch(msg,async(name,args)=>{calls.push({name,args});return {status:name==='sec_gateway_status'?200:503,body:name==='sec_gateway_status'?{sec_enabled:false}:{error:'Live SEC access disabled'}};},now)};}
test("initialize negotiates supported version",async()=>assert.equal(await (async()=>{const f=fixture(),r=await f.run(init());return r.body.result.protocolVersion==='2025-11-25'&&r.body.result.capabilities.tools.listChanged===false&&f.calls.length===0;})(),true));
test("older supported version retained",async()=>assert.equal(await (async()=>{const f=fixture();return (await f.run(init('2025-06-18'))).body.result.protocolVersion==='2025-06-18';})(),true));
test("unknown version offers supported version",async()=>assert.equal(await (async()=>{const f=fixture();return (await f.run(init('2026-07-28'))).body.result.protocolVersion==='2025-11-25';})(),true));
test("initialized notification empty 202",async()=>assert.equal(await (async()=>{const f=fixture(),r=await f.run({jsonrpc:'2.0',method:'notifications/initialized'});return r.status===202&&r.body===null;})(),true));
test("tool discovery no upstream",async()=>assert.equal(await (async()=>{const f=fixture(),r=await f.run(request('tools/list'));return r.body.result.tools.length===2&&r.body.result.tools.every(t=>t.annotations.readOnlyHint)&&f.calls.length===0;})(),true));
test("status returns text content",async()=>assert.equal(await (async()=>{const f=fixture(),r=await f.run(request('tools/call',{name:'sec_gateway_status'}));return r.body.result.isError===false&&JSON.parse(r.body.result.content[0].text).sec_enabled===false&&f.calls.length===1;})(),true));
test("financial tool reports disabled as tool error",async()=>assert.equal(await (async()=>{const f=fixture(),r=await f.run(request('tools/call',{name:'sec_annual_financials',arguments:valid}));return r.body.result.isError===true&&JSON.parse(r.body.result.content[0].text).error==='Live SEC access disabled'&&f.calls.length===1;})(),true));
test("bad arguments no invocation",async()=>assert.equal(await (async()=>{const f=fixture();for(const a of [{...valid,cik:'AAPL'},{...valid,period_end:'2025-02-30'},{...valid,as_of:'2027-01-01'},{...valid,url:'https://example.invalid'},{}]){const r=await f.run(request('tools/call',{name:'sec_annual_financials',arguments:a}));if(!r.body.result.isError)return false;}return f.calls.length===0;})(),true));
test("unknown tool no invocation",async()=>assert.equal(await (async()=>{const f=fixture(),r=await f.run(request('tools/call',{name:'unknown'}));return r.body.error.code===-32602&&f.calls.length===0;})(),true));
test("notification cannot call tool",async()=>assert.equal(await (async()=>{const f=fixture(),r=await f.run({jsonrpc:'2.0',method:'tools/call',params:{name:'sec_annual_financials',arguments:valid}});return r.status===400&&f.calls.length===0;})(),true));
test("ping echoes id",async()=>assert.equal(await (async()=>{const f=fixture(),r=await f.run(request('ping',{},'abc'));return r.body.id==='abc'&&Object.keys(r.body.result).length===0;})(),true));
test("invalid batch rejected",async()=>assert.equal(await (async()=>{const f=fixture(),r=await f.run([init()]);return r.status===400&&r.body.error.code===-32600;})(),true));
test("unsupported method rejected",async()=>assert.equal(await (async()=>{const f=fixture(),r=await f.run(request('resources/list'));return r.body.error.code===-32601;})(),true));
test("gateway exception sanitized",async()=>assert.equal(await (async()=>{const r=await dispatch(request('tools/call',{name:'sec_gateway_status'}),async()=>{throw Error('secret');},now);return r.body.result.isError&&!JSON.stringify(r).includes('secret');})(),true));
test("invalid request ID rejected",async()=>assert.equal(await (async()=>{const f=fixture();return (await f.run(request('ping',{},null))).body.error.code===-32600;})(),true));
