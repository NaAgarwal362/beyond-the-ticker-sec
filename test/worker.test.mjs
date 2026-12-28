import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.mjs';
const binding = {idFromName:name=>{assert.equal(name,'sec-global-v1');return name;},get:()=>({fetch:async()=>Response.json({ready:true,attempts_today:0})})};
const env = {SEC_COORDINATOR:binding,MCP_API_KEY:'a'.repeat(64), SEC_USER_AGENT:'Example research contact@example.invalid'};
const request = (path, key, method='GET') => new Request('https://example.workers.dev'+path,{method,headers:key ? {authorization:'Bearer '+key} : {}});
test('health never exposes secrets',async()=>{const r=await worker.fetch(request('/health'),env);assert.equal(r.status,200);assert.deepEqual(await r.json(),{service:'beyond-the-ticker-sec',version:'0.6.0-sec-gateway',configured:true,coordinator_bound:true,sec_enabled:false});});
test('missing and wrong key rejected',async()=>{for(const k of [undefined,'b'.repeat(64),'short'])assert.equal((await worker.fetch(request('/status',k),env)).status,401);});
test('correct key accepted; no SEC requests',async()=>{const r=await worker.fetch(request('/status',env.MCP_API_KEY),env);assert.equal(r.status,200);assert.deepEqual(await r.json(),{authenticated:true,sec_user_agent_configured:true,coordinator_ready:true,sec_enabled:false,sec_requests:0});});
test('missing secret fails closed',async()=>{assert.equal((await worker.fetch(request('/status',env.MCP_API_KEY),{})).status,503);assert.equal((await (await worker.fetch(request('/health'),{})).json()).configured,false);});
test('unknown route and unsupported method rejected',async()=>{assert.equal((await worker.fetch(request('/mcp'),env)).status,404);assert.equal((await worker.fetch(request('/status',env.MCP_API_KEY,'POST'),env)).status,405);});

test('missing coordinator fails closed after authentication',async()=>{const r=await worker.fetch(request('/status',env.MCP_API_KEY),{...env,SEC_COORDINATOR:undefined});assert.equal(r.status,503);});
test('no public coordinator endpoint',async()=>{assert.equal((await worker.fetch(request('/coordinator',env.MCP_API_KEY),env)).status,404);});

test('financial endpoint rejects unauthenticated and disabled access',async()=>{assert.equal((await worker.fetch(request('/financials'),env)).status,401);assert.equal((await worker.fetch(request('/financials',env.MCP_API_KEY),env)).status,503);});
test('enabled endpoint rejects invalid query before coordinator',async()=>{assert.equal((await worker.fetch(request('/financials',env.MCP_API_KEY),{...env,SEC_LIVE_ENABLED:'true'})).status,400);});
