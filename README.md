# Beyond the Ticker SEC — phase 0.9
Educational SEC financial data MCP server hosted on Cloudflare Workers. GitHub source, Cloudflare Managed OAuth, one SQLite Durable Object for global rate limits and cache, SEC data off by default. MIT license.
## Setup
Workers Free, Node 22+, npm test as build command, npx wrangler deploy. Use runtime secrets MCP_API_KEY and SEC_USER_AGENT. See [Managed OAuth setup](docs/access-oauth.md). GitHub OAuth is retired; no GitHub OAuth credentials are required. /health reports format/configuration only, /mcp requires verified Access JWT, direct /status and /financials require bearer API key. Keep SEC_LIVE_ENABLED unset until end-to-end auth/storage and data verification pass.
## Technical documentation
- [Coordinator](docs/sec-coordinator.md)
- [Financial parser](docs/sec-financials.md)
- [SEC gateway](docs/sec-gateway.md)
- [MCP protocol](docs/mcp-protocol.md)
