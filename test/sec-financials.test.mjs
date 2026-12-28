import test from 'node:test';
import assert from 'node:assert/strict';
import {annualFinancials,companyFactsUrl} from '../src/sec-financials.mjs';
const tag={"r":"RevenueFromContractWithCustomerExcludingAssessedTax","n":"NetIncomeLoss","o":"OperatingIncomeLoss","c":"NetCashProvidedByUsedInOperatingActivities","p":"PaymentsToAcquirePropertyPlantAndEquipment"};
function fact(val,extra={}){return {start:'2024-09-29',end:'2025-09-27',filed:'2025-10-31',form:'10-K',accn:'0000001234-25-000001',val,...extra};}
function fixture(){return {cik:1234,entityName:'Synthetic Example Inc.',facts:{'us-gaap':Object.fromEntries([[tag.r,100000],[tag.n,18000],[tag.o,22000],[tag.c,25000],[tag.p,5000]].map(([k,v])=>[k,{units:{USD:[fact(v)]}}]))}};}
function rows(p,t){return p.facts['us-gaap'][t].units.USD;}
function run(p=fixture(),extra={}){return annualFinancials(p,{cik:'1234',period_end:'2025-09-27',as_of:'2026-12-28',...extra});}
function throws(f){try{f();return false;}catch{return true;}}
test("six metrics and provenance",()=>assert.equal((()=>{const r=run();return r.metrics.revenue.value===100000&&r.metrics.net_income.value===18000&&r.metrics.operating_income.value===22000&&r.metrics.operating_cash_flow.value===25000&&r.metrics.capital_expenditure.value===5000&&r.metrics.free_cash_flow.value===20000&&r.metrics.free_cash_flow.sources.length===2&&r.metrics.revenue.sources[0].filing_url.endsWith('0000001234-25-000001-index.html');})(),true));
test("CIK padded and fixed host",()=>assert.equal((()=>companyFactsUrl(1234)==='https://data.sec.gov/api/xbrl/companyfacts/CIK0000001234.json'&&throws(()=>companyFactsUrl('../x')))(),true));
test("mismatched company rejected",()=>assert.equal((()=>throws(()=>run(fixture(),{cik:9999})))(),true));
test("quarter and foreign filing excluded",()=>assert.equal((()=>{const p=fixture();rows(p,tag.r).push(fact(999,{start:'2025-06-29',filed:'2025-11-01'}),fact(888,{form:'20-F',filed:'2025-11-02'}));return run(p).metrics.revenue.value===100000;})(),true));
test("later amended filing selected",()=>assert.equal((()=>{const p=fixture();rows(p,tag.n).push(fact(19000,{form:'10-K/A',filed:'2025-12-01',accn:'0000001234-25-000002'}));return run(p).metrics.net_income.value===19000;})(),true));
test("as-of date excludes later filings",()=>assert.equal((()=>{const p=fixture();rows(p,tag.n).push(fact(19000,{form:'10-K/A',filed:'2025-12-01'}));return run(p,{as_of:'2025-11-01'}).metrics.net_income.value===18000;})(),true));
test("missing capex is not zero",()=>assert.equal((()=>{const p=fixture();delete p.facts['us-gaap'][tag.p];const r=run(p);return r.metrics.capital_expenditure.value===null&&r.metrics.free_cash_flow.value===null;})(),true));
test("zero capex remains zero",()=>assert.equal((()=>{const p=fixture();rows(p,tag.p)[0].val=0;return run(p).metrics.free_cash_flow.value===25000;})(),true));
test("negative profit is retained",()=>assert.equal((()=>{const p=fixture();rows(p,tag.n)[0].val=-10;return run(p).metrics.net_income.value===-10;})(),true));
test("non USD facts excluded",()=>assert.equal((()=>{const p=fixture();p.facts['us-gaap'][tag.n].units={EUR:[fact(100)]};return run(p).metrics.net_income.value===null;})(),true));
test("conflicting latest values return unavailable",()=>assert.equal((()=>{const p=fixture();rows(p,tag.r).push(fact(101000));return run(p).metrics.revenue.reason==='conflicting_latest_facts';})(),true));
test("conflicting periods fail closed",()=>assert.equal((()=>{const p=fixture();rows(p,tag.o)[0].start='2024-10-01';const r=run(p);return r.period_start===null&&r.metrics.net_income.value===null;})(),true));
test("FCF never mixes different filings",()=>assert.equal((()=>{const p=fixture();rows(p,tag.c).push(fact(26000,{filed:'2025-12-01',accn:'0000001234-25-000002'}));return run(p).metrics.free_cash_flow.reason==='cash_flow_inputs_from_different_filings';})(),true));
test("negative capex not silently reversed",()=>assert.equal((()=>{const p=fixture();rows(p,tag.p)[0].val=-5000;const r=run(p);return r.metrics.capital_expenditure.value===null&&r.metrics.free_cash_flow.value===null;})(),true));
test("invalid date rejected",()=>assert.equal((()=>throws(()=>run(fixture(),{period_end:'2025-02-30'})))(),true));
test("non-calendar fiscal year and comparative fact accepted",()=>assert.equal((()=>{const p=fixture();rows(p,tag.r).push(fact(110000,{filed:'2026-10-31',accn:'0000001234-26-000001',fy:2026,fp:'FY'}));const r=run(p);return r.period_start==='2024-09-29'&&r.metrics.revenue.value===110000;})(),true));
test("older revenue tag fallback",()=>assert.equal((()=>{const p=fixture();p.facts['us-gaap'].Revenues=p.facts['us-gaap'][tag.r];delete p.facts['us-gaap'][tag.r];return run(p).metrics.revenue.value===100000;})(),true));
test("unsafe numeric facts excluded",()=>assert.equal((()=>{const p=fixture();rows(p,tag.n)[0].val=Number.MAX_SAFE_INTEGER+1;return run(p).metrics.net_income.value===null;})(),true));
