// Phase 0.5: offline financial parser and persistent coordinator, no SEC traffic. Credentials only in runtime secrets.
export {SecCoordinator} from './durable-object.mjs';
const encoder = new TextEncoder();
const validKey = key => typeof key === 'string' && /^[a-f0-9]{64}$/i.test(key);
const validAgent = agent => typeof agent === 'string' && agent.length <= 200 && !/[\r\n]/.test(agent) && /\S+@\S+\.\S+/.test(agent) && agent.trim().split(/\s+/).length >= 2;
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
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path !== '/health' && path !== '/status') return json({error:'Not found'},404);
    if (request.method !== 'GET') return json({error:'Method not allowed'},405,{allow:'GET'});
    if (path === '/health') return json({service:'beyond-the-ticker-sec', version:'0.5.0-financial-parser', configured:validKey(env.MCP_API_KEY) && validAgent(env.SEC_USER_AGENT), coordinator_bound:!!env.SEC_COORDINATOR, sec_enabled:false});
    if (!validKey(env.MCP_API_KEY)) return json({error:'Server not configured'},503);
    if (!(await authorized(request, env.MCP_API_KEY))) return json({error:'Unauthorized'},401,{'www-authenticate':'Bearer'});
    try {
      const binding = env.SEC_COORDINATOR;
      const stub = binding.get(binding.idFromName('sec-global-v1'));
      const response = await stub.fetch('https://sec-coordinator.internal/status');
      if (!response.ok) throw Error('Coordinator unavailable');
      const state = await response.json();
      if (state.ready !== true || !Number.isInteger(state.attempts_today) || state.attempts_today < 0 || state.attempts_today > 100) throw Error('Invalid coordinator response');
      return json({authenticated:true, sec_user_agent_configured:validAgent(env.SEC_USER_AGENT), coordinator_ready:true, sec_enabled:false, sec_requests:0});
    } catch {
      return json({error:'Coordinator unavailable'},503);
    }
  }
};
