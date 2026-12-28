# Beyond the Ticker — SEC gateway (phase 0.8)

This stage adds an offline annual financial-data parser to the existing persistent coordinator. Live requests are disabled by default; the new authenticated financial endpoint requires an explicit runtime switch. Private MCP protocol and owner-only OAuth integration added; live interoperability pending. No real credentials are committed.

## Cloudflare Workers

Use Workers Free, Worker name `beyond-the-ticker-sec`, main branch, repository root, build command `npm test` (Node 22+) and deployment command `npx wrangler deploy`. Disable preview deployments. The public Worker URL is shown in the dashboard.

Set `MCP_API_KEY` as a runtime Secret (64 randomly generated hexadecimal characters). Set `SEC_USER_AGENT` as a runtime variable or Secret with a real project name and monitored contact email. Do not commit values or include keys in URLs or logs.

- GET /health: public status, shows configuration validity, never secret values.
- GET /status: requires Authorization: Bearer header with the private key. Returns 401 for missing or incorrect credentials; 503 if the key is not configured. A successful response makes no SEC requests.

Run `npm test` locally or in Cloudflare build. Fixtures contain only synthetic credentials. See docs/sec-coordinator.md for test scope and remaining deployment verification.

## Next stage

Restore the separately tested SEC financial-data gateway, with one global SQLite Durable Object, one request in flight, two-second post-request spacing, 100 attempts per UTC day, cache and backoff, before enabling any SEC access. The SEC maximum is 10 requests per second per user across machines; our application budget is deliberately lower. Never use multiple deployments to bypass these limits. Live SEC access and MCP compatibility remain unverified. Add supported OAuth for ChatGPT without exposing the API key in the URL.

References: https://www.sec.gov/about/developer-resources and https://developers.cloudflare.com/workers/configuration/secrets/

See [persistent coordinator details](docs/sec-coordinator.md). The previous bootstrap remains available in Git history.

See [financial parser scope and test details](docs/sec-financials.md). Financial endpoint is implemented but disabled by default.

See [gated SEC gateway](docs/sec-gateway.md). Leave SEC_LIVE_ENABLED unset until deployment and security checks pass.

See [private MCP protocol](docs/mcp-protocol.md). Live SEC access remains disabled.

See [OAuth setup and verification](docs/oauth.md). Keep SEC_LIVE_ENABLED unset. GitHub OAuth credentials must be configured privately in production runtime secrets.
