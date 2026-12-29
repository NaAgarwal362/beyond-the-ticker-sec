// Phase 0.7: private MCP transport. Credentials only in runtime secrets.
import {toolPaths} from './mcp-protocol.mjs';
import {filingQuery} from './sec-filings.mjs';
import {handleMcp,validOrigin} from './mcp-http.mjs';
import {enabled,parseQuery,validAgent} from './sec-fetch.mjs';
export {SecCoordinator} from './durable-object.mjs';
const encoder = new TextEncoder();
const validKey = key => typeof key === 'string' && /^[a-f0-9]{64}$/i.test(key);
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }
});
async function authorized(request, secret) {
  const header = request.headers.get('authorization') || '';
  const candidate = /^Bearer ([a-f0-9]{64})$/i.exec(header)?.[1];
  if (!validKey(secret) || !candidate) return false;
  // Web Crypto performs the signature comparison; never log credentials.
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign','verify']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(candidate));
  return crypto.subtle.verify('HMAC', key, signature, encoder.encode(secret));
}
const worker = {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (!['/health','/status','/financials','/filings','/nport','/mcp'].includes(path)) return json({error:'Not found'},404);
    if (path === '/mcp' && !validOrigin(request)) return json({error:'Forbidden origin'},403);
    if (path !== '/mcp' && request.method !== 'GET') return json({error:'Method not allowed'},405,{allow:'GET'});
    if (path === '/health') return json({service:'beyond-the-ticker-sec', version:'0.11.0-owner-oauth', configured:validKey(env.MCP_API_KEY) && validAgent(env.SEC_USER_AGENT), coordinator_bound:!!env.SEC_COORDINATOR, mcp_enabled:true, sec_enabled:enabled(env)&&!!env.SEC_COORDINATOR});
    if (!validKey(env.MCP_API_KEY)) return json({error:'Server not configured'},503);
    if (!(await authorized(request, env.MCP_API_KEY))) return json({error:'Unauthorized'},401,{'www-authenticate':'Bearer'});
    if (path === '/mcp') {
      return handleMcp(request,async(name,args)=>{
        // Dispatch only to the two existing authenticated handlers, in process; never to user-supplied URLs.
        const u=new URL(toolPaths[name],request.url);
        for(const [k,v] of Object.entries(args))u.searchParams.set(k,v);
        const r=await worker.fetch(new Request(u,{headers:{authorization:request.headers.get('authorization')}}),env);
        return {status:r.status,body:await r.json()};
      });
    }
    if (['/financials','/filings','/nport'].includes(path)) {
      if (!enabled(env)) return json({error:'Live SEC access disabled'},503);
      let q;
      try { q=path==='/financials'?parseQuery(new URL(request.url)):filingQuery(path,new URL(request.url).searchParams); } catch { return json({error:'Invalid financial query'},400); }
      try {
        const binding=env.SEC_COORDINATOR;
        const stub=binding.get(binding.idFromName('sec-global-v1'));
        const u=new URL(path,'https://sec-coordinator.internal');
        for(const [k,v] of Object.entries(q))u.searchParams.set(k,v);
        const r=await stub.fetch(u.toString());
        return json(await r.json(),r.status);
      } catch { return json({error:'Coordinator unavailable'},503); }
    }
    try {
      const binding = env.SEC_COORDINATOR;
      const stub = binding.get(binding.idFromName('sec-global-v1'));
      const response = await stub.fetch('https://sec-coordinator.internal/status');
      if (!response.ok) throw Error('Coordinator unavailable');
      const state = await response.json();
      if (state.ready !== true || !Number.isInteger(state.attempts_today) || state.attempts_today < 0 || state.attempts_today > 100) throw Error('Invalid coordinator response');
      return json({authenticated:true, sec_user_agent_configured:validAgent(env.SEC_USER_AGENT), coordinator_ready:true, sec_enabled:enabled(env), sec_requests:state.attempts_today});
    } catch {
      return json({error:'Coordinator unavailable'},503);
    }
  }
};

export default worker;
