# Beyond the Ticker SEC — phase 0.10
Educational read-only SEC MCP server on Cloudflare Workers, MIT license. GitHub source, single-Worker OAuth, durable global SEC request limiter and cache. No Zero Trust or GitHub OAuth app required. Live SEC disabled by default.
## Setup
Workers Free, Node 22+, build command npm test, deploy npx wrangler deploy. Runtime secrets MCP_API_KEY, SEC_USER_AGENT and OWNER_LOGIN_KEY. See [owner OAuth setup](docs/owner-oauth.md). /health reports presence and format, /mcp uses OAuth, /status and /financials require original bearer API key. Do not enable SEC_LIVE_ENABLED until security checks pass.
## Technical docs
- [Coordinator](docs/sec-coordinator.md)
- [Financial parser](docs/sec-financials.md)
- [SEC gateway](docs/sec-gateway.md)
- [MCP protocol](docs/mcp-protocol.md)

## Phase 0.11 candidate (not deployed)
- [Fund holdings and filing discovery](docs/sec-nport.md): N-PORT direct holdings and separate futures notional; selected recent filing discovery; synthetic local tests. Live reconciliation and deployment are pending.
