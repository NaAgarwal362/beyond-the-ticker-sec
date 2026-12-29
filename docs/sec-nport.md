# Phase 0.11 candidate — SEC fund holdings and filing discovery

## Educational purpose
A conventional balanced ETF and a capital-efficient ETF can hold similar assets but have very different economic exposure. Form N-PORT provides a dated filing-level view of reported positions. The key distinction is owned asset market value versus derivative notional. Notional is not cash invested, present value, or a guarantee of equivalent returns. Gross futures notional is not a complete leverage measure.

## New tools
- `sec_recent_filings(cik, form, limit)` retrieves at most 30 recent matching submission records from the official SEC submissions JSON. Dates and accession/document path are preserved. `limit` is a string from `1` to `30`. Forms include public N-PORT and amendments, N-CSR, N-1A, 485APOS/BPOS, 497, 10-K/Q, 8-K, 13F-HR and DEF 14A. Older files, full-text content, series-level matching and ticker-to-CIK resolution are not implemented. 13F reports manager holdings only, not complete investor exposure. Prospectuses describe strategy, not actual positions.
- `sec_nport_summary(cik, accession, limit)` requests the single pinned SEC Archives `primary_doc.xml` by registrant CIK and dashed accession. Public NPORT-P/P-A filings with a series ID only. Returns identity, period, NAV, direct holding category totals, top direct holdings, derivative positions, and disclosed gross USD futures notional/NAV. Derivative position fair value is separately labeled. Foreign-currency futures and other derivative types are not exposure-aggregated. Missing values are null, and incomplete category percent is null. The tool does not infer effective leverage, identify collateral from cash, or recursively look through underlying ETF shares. Always verify series ID and name: one registrant CIK can contain many funds. Response top rows are limited, totals cover all parsed positions. Exact public filing accession provided by the user or a validated discovery source is essential.

Except for the pinned route addition, the existing shared OAuth/bearer authorization, kill switch, 100/day request budget, spacing, backoff, timeout, no redirect/no retry, bounded response and coordinator are retained. No new secrets, bindings, migrations or service. XML reader intentionally limited and rejects DTD/entity declarations, malformed nesting and excessive complexity; no external network/entity resolution. Some valid schema variations are not supported, and Cloudflare CPU/memory behavior on large N-PORT files is not established. Recent filing results use current SEC submissions, not a point-in-time archive. Cached normalized results use separate v1 resource keys and existing size/TTL policy. Larger summaries may not fit the existing cache and must not be retried automatically.

## Test and deployment gates
Local synthetic tests cover numerical separation, security, routing, malformed input, and shared reservation. Do not claim live validation. Before merge/deployment, inspect actual public XML for the NTSX accession and one conventional ETF, reconcile NAV and example positions against filing, confirm content type and runtime resource budget, and confirm tool discovery/OAuth after deployment. Keep live SEC disabled during upgrade unless owner explicitly approves. Stop on 403/429, do not circumvent SEC blocks. No production change or live SEC request was made in this development session.

Suggested first case (verified TickerInside filing metadata, not yet parsed live): NTSX, registrant 1350487, accession 0000940400-26-048616, report date 2026-09-30; AOR, registrant 1100663, accession 0001004726-26-013421, report date 2026-10-31. Dates differ, compare structure rather than same-date exposure. The WisdomTree December exposure report has an internal discrepancy between individual and aggregate futures weights, so external reconciliation is required.

## Sources
- SEC EDGAR API documentation: https://www.sec.gov/search-filings/edgar-application-programming-interfaces
- Public N-PORT XML example: https://www.sec.gov/Archives/edgar/data/745463/000141036825032308/primary_doc.xml
- NTSX filing: https://www.sec.gov/Archives/edgar/data/1350487/000094040026048616/
- AOR filing: https://www.sec.gov/Archives/edgar/data/1100663/000100472626013421/
- WisdomTree target exposure: https://www.wisdomtree.com/us/bannerads/ntsx
- iShares fund structure: https://www.ishares.com/us/products/239756/
