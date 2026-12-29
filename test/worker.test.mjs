import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.mjs';
const binding = {idFromName:name=>{assert.equal(name,'sec-global-v1');return name;},get:()=>({fetch:async()=>Response.json({ready:true,attempts_today:0})})};
const env = {SEC_COORDINATOR:binding,MCP_API_KEY:'a'.repeat(64), SEC_USER_AGENT:'Example research contact@example.invalid'};
const request = (path, key, method='GET') => new Request('https://example.workers.dev'+path,{method,headers:key ? {authorization:'Bearer '+key} : {}});
test('health never exposes secrets',async()=>{const r=await worker.fetch(request('/health'),env);assert.equal(r.status,200);assert.deepEqual(await r.json(),{service:'beyond-the-ticker-sec',version:'0.11.0-owner-oauth',configured:true,coordinator_bound:true,mcp_enabled:true,sec_enabled:false});});
test('missing and wrong key rejected',async()=>{for(const k of [undefined,'b'.repeat(64),'short'])assert.equal((await worker.fetch(request('/status',k),env)).status,401);});
test('correct key accepted; no SEC requests',async()=>{const r=await worker.fetch(request('/status',env.MCP_API_KEY),env);assert.equal(r.status,200);assert.deepEqual(await r.json(),{authenticated:true,sec_user_agent_configured:true,coordinator_ready:true,sec_enabled:false,sec_requests:0});});
test('missing secret fails closed',async()=>{assert.equal((await worker.fetch(request('/status',env.MCP_API_KEY),{})).status,503);assert.equal((await (await worker.fetch(request('/health'),{})).json()).configured,false);});
test('unknown route and unsupported method rejected',async()=>{assert.equal((await worker.fetch(request('/unknown'),env)).status,404);assert.equal((await worker.fetch(request('/status',env.MCP_API_KEY,'POST'),env)).status,405);});

test('missing coordinator fails closed after authentication',async()=>{const r=await worker.fetch(request('/status',env.MCP_API_KEY),{...env,SEC_COORDINATOR:undefined});assert.equal(r.status,503);});
test('no public coordinator endpoint',async()=>{assert.equal((await worker.fetch(request('/coordinator',env.MCP_API_KEY),env)).status,404);});

test('financial endpoint rejects unauthenticated and disabled access',async()=>{assert.equal((await worker.fetch(request('/financials'),env)).status,401);assert.equal((await worker.fetch(request('/financials',env.MCP_API_KEY),env)).status,503);});
test('enabled endpoint rejects invalid query before coordinator',async()=>{assert.equal((await worker.fetch(request('/financials',env.MCP_API_KEY),{...env,SEC_LIVE_ENABLED:'true'})).status,400);});

const mcp=(body,key=env.MCP_API_KEY,extra={})=>new Request('https://example.workers.dev/mcp',{method:'POST',headers:{authorization:'Bearer '+key,accept:'application/json, text/event-stream','content-type':'application/json',...extra},body:JSON.stringify(body)});
test('MCP rejects wrong key before processing',async()=>{assert.equal((await worker.fetch(mcp({jsonrpc:'2.0',id:1,method:'tools/list'},'b'.repeat(64)),env)).status,401);});
test('MCP lists four tools',async()=>{const r=await worker.fetch(mcp({jsonrpc:'2.0',id:1,method:'tools/list'}),env);assert.equal(r.status,200);assert.equal((await r.json()).result.tools.length,4);});
test('MCP finance tool stays disabled',async()=>{const r=await worker.fetch(mcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'sec_annual_financials',arguments:{cik:'1234',period_end:'2024-12-31',as_of:'2025-12-01'}}}),env);assert.equal((await r.json()).result.isError,true);});
test('MCP rejects other origin',async()=>{assert.equal((await worker.fetch(mcp({jsonrpc:'2.0',id:1,method:'ping'},env.MCP_API_KEY,{origin:'https://evil.invalid'}),env)).status,403);});
test('MCP GET does not open SSE',async()=>{assert.equal((await worker.fetch(request('/mcp',env.MCP_API_KEY),env)).status,405);});
test('MCP unsupported protocol header rejected',async()=>{assert.equal((await worker.fetch(mcp({jsonrpc:'2.0',id:1,method:'ping'},env.MCP_API_KEY,{'mcp-protocol-version':'2026-07-28'}),env)).status,400);});
