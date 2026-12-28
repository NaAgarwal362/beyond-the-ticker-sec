export const ORIGIN="https://beyond-the-ticker-sec.email-navin-agarwal.workers.dev",CLIENT="https://chatgpt.com/oauth/client.json",REDIRECT="https://chatgpt.com/connector_platform_oauth_redirect",OWNER="374907220",SCOPE="mcp:read",RESOURCE=ORIGIN+'/mcp';
export function ready(env){return !!env.OAUTH_KV&&typeof env.GITHUB_CLIENT_ID==='string'&&/^[A-Za-z0-9_]{8,100}$/.test(env.GITHUB_CLIENT_ID)&&typeof env.GITHUB_CLIENT_SECRET==='string'&&env.GITHUB_CLIENT_SECRET.length>=20;}

export function trustedClient(clientId,redirectUri){return clientId===CLIENT&&redirectUri===REDIRECT;}

export function trustedUser(user){return !!user&&String(user.id)===OWNER;}

export function trustedToken(ctx){return ctx?.props?.ownerId===OWNER&&ctx?.auth?.clientId===CLIENT&&Array.isArray(ctx?.auth?.scope)&&ctx.auth.scope.includes(SCOPE);}

export function escapeHtml(v){return String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');}

export function allowedScopes(scopes){return Array.isArray(scopes)&&scopes.every(s=>s===SCOPE||s==='offline_access');}

export function consentHtml(details,handle){return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Beyond the Ticker — authorize</title><h1>Authorize Beyond the Ticker SEC</h1><p>Client: '+escapeHtml(details.clientName)+'</p><p>Verified client domain: '+escapeHtml(details.clientDomain)+'</p><p>Return to: '+escapeHtml(details.redirectHost)+'</p><p>Permission: read-only SEC research and gateway status. Sign in with your authorized GitHub account. No repository access requested.</p><form action="/authorize" method="post"><input type="hidden" name="handle" value="'+escapeHtml(handle)+'"><button name="decision" value="approve">Continue with GitHub</button> <button name="decision" value="deny">Deny</button></form></html>';}
