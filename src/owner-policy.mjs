export const ORIGIN="https://beyond-the-ticker-sec.email-navin-agarwal.workers.dev",CLIENT="https://chatgpt.com/oauth/client.json",REDIRECT="https://chatgpt.com/connector_platform_oauth_redirect",SCOPE="mcp:read",RESOURCE=ORIGIN+'/mcp';
export function keyFormat(v){return typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);}

export function ready(env){return keyFormat(env.OWNER_LOGIN_KEY)&&keyFormat(env.MCP_API_KEY?.toLowerCase())&&env.OWNER_LOGIN_KEY!==env.MCP_API_KEY.toLowerCase()&&!!env.OAUTH_KV&&!!env.LOGIN_LIMITER;}

export function allowedClient(id,uri){return id===CLIENT&&uri===REDIRECT;}

export function allowedScopes(s){return Array.isArray(s)&&s.includes(SCOPE)&&s.every(v=>v===SCOPE||v==='offline_access');}

export function trustedToken(ctx){return ctx?.props?.ownerId==='owner'&&ctx?.auth?.clientId===CLIENT&&allowedScopes(ctx.auth.scope);}

export function advance(state,now){
 if(!Number.isSafeInteger(now)||now<0)throw Error('Invalid clock');
 if(state===undefined)state={start:now,count:0,last:now};
 if(!state||!Number.isSafeInteger(state.start)||state.start<0||!Number.isSafeInteger(state.last)||state.last<state.start||state.last>now||!Number.isInteger(state.count)||state.count<0||state.count>5)throw Error('Invalid login state');
 if(now-state.start>=600000)state={start:now,count:0,last:now};
 if(state.count>=5)return {allowed:false,state};
 return {allowed:true,state:{start:state.start,count:state.count+1,last:now}};
}

export function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');}

export function consentPage(d,handle){return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Beyond the Ticker SEC</title><h1>Authorize Beyond the Ticker SEC</h1><p>Only continue if you just initiated this connection in ChatGPT.</p><p>Client: '+escapeHtml(d.clientName)+'</p><p>Verified domain: '+escapeHtml(d.clientDomain)+'</p><p>Return destination: '+escapeHtml(d.redirectHost)+'</p><p>Permissions: '+escapeHtml(d.scope.join(', '))+' (read-only SEC financial research).</p><form action="/authorize" method="post" autocomplete="off"><input type="hidden" name="handle" value="'+escapeHtml(handle)+'"><label>Private owner sign-in key <input name="login_key" type="password" maxlength="64" autocomplete="off" spellcheck="false"></label><p>Use the separate OWNER_LOGIN_KEY from your password manager, not your GitHub password or original API key.</p><button name="decision" value="approve">Authorize ChatGPT</button> <button name="decision" value="deny">Deny</button></form></html>';}
