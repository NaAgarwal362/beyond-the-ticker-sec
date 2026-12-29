import test from 'node:test';
import assert from 'node:assert/strict';
import {filingQuery,filingSummary,nportSummary,nportURL} from '../src/sec-filings.mjs';
import {retrieve} from '../src/sec-fetch.mjs';
import {dispatch} from '../src/mcp-protocol.mjs';
import worker from '../src/worker.mjs';
const q={cik:'0001350487',accession:'0000940400-26-048616',limit:'5'};
// Synthetic data, not actual NTSX records. Element layout follows public SEC XML examples.
const xml=`<?xml version="1.0"?><edgarSubmission xmlns="http://www.sec.gov/edgar/nport"><headerData><submissionType>NPORT-P</submissionType><isConfidential>false</isConfidential></headerData><formData><genInfo><regCik>0001350487</regCik><seriesId>S000000001</seriesId><seriesName>Example &amp; Fund</seriesName><repPdDate>2026-09-30</repPdDate></genInfo><fundInfo><netAssets>1000</netAssets><cshNotRptdInCorD>100</cshNotRptdInCorD></fundInfo><invstOrSecs><invstOrSec><name>Stock</name><title>Common</title><assetCat>EC</assetCat><valUSD>900</valUSD><pctVal>90</pctVal></invstOrSec><invstOrSec><name>Treasury future</name><assetCat>DIR</assetCat><valUSD>-5</valUSD><pctVal>-0.5</pctVal><derivativeInfo><futrDeriv derivCat="FUT"><payOffProf>Long</payOffProf><descRefInstrmnt><indexBasketInfo><indexName>US Treasury</indexName></indexBasketInfo></descRefInstrmnt><expDate>2027-03-31</expDate><notionalAmt>600</notionalAmt><curCd>USD</curCd></futrDeriv></derivativeInfo></invstOrSec><invstOrSec><name>Other future</name><assetCat>DIR</assetCat><derivativeInfo><futrDeriv derivCat="FUT"><notionalAmt>200</notionalAmt><curCd>EUR</curCd></futrDeriv></derivativeInfo></invstOrSec><invstOrSec><name>Swap</name><assetCat>DIR</assetCat><derivativeInfo><swapDeriv derivCat="SWP"><notionalAmt>400</notionalAmt><curCd>USD</curCd></swapDeriv></derivativeInfo></invstOrSec></invstOrSecs></formData></edgarSubmission>`;
test('N-PORT separates direct fair value and futures notional',()=>{const r=nportSummary(xml,q);assert.equal(r.series_name,'Example & Fund');assert.equal(r.positions,4);assert.equal(r.direct_positions,1);assert.equal(r.derivative_positions,3);assert.equal(r.asset_categories[0].pct_nav,90);assert.equal(r.gross_disclosed_usd_futures_pct_nav,60);assert.equal(r.futures_missing_usd_notional,1);assert.equal(r.other_derivative_positions,1);assert.equal(r.reported_cash_not_in_schedule_usd,100);assert.equal(r.largest_derivatives[0].market_value_usd,-5);assert.equal(r.largest_derivatives[0].reference_name,'US Treasury');});
test('N-PORT source is constrained to SEC fixed path',()=>assert.equal(nportURL(q),'https://www.sec.gov/Archives/edgar/data/1350487/000094040026048616/primary_doc.xml'));
test('reject malformed XML, DTD, incorrect filer, confidential or missing NAV',()=>{for(const input of ['<html/>','<!DOCTYPE a [<!ENTITY foo SYSTEM "https://evil.invalid">]>'+xml,xml.replace('</name>','</title>'),xml.replace('0001350487','0001350488'),xml.replace('false','true'),xml.replace('<netAssets>1000</netAssets>','')])assert.throws(()=>nportSummary(input,q));});
test('missing fair value is not zero',()=>{const r=nportSummary(xml.replace('<valUSD>900</valUSD>',''),q);assert.equal(r.largest_direct_holdings[0].market_value_usd,null);assert.equal(r.asset_categories[0].pct_nav,null);});
test('limit rows does not reduce total exposure calculation',()=>{const r=nportSummary(xml,{...q,limit:'1'});assert.equal(r.largest_derivatives.length,1);assert.equal(r.derivative_positions,3);assert.equal(r.gross_disclosed_usd_futures_pct_nav,60);});
test('filing query rejects unexpected URL, traversal, extra keys and invalid limit',()=>{for(const v of [{...q,accession:'../../evil'},{...q,url:'https://evil.invalid'},{...q,limit:'31'},{...q,cik:'0'}])assert.throws(()=>filingQuery('/nport',new URLSearchParams(v)));assert.deepEqual(filingQuery('/nport',new URLSearchParams({...q,cik:'1350487'})),q);});
test('submissions filter form and preserve report and filing dates',()=>{const a={cik:q.cik,form:'13F-HR',limit:'2'},r=filingSummary({cik:1350487,name:'Example',filings:{recent:{form:['10-K','13F-HR'],accessionNumber:['0000000000-26-000001',q.accession],filingDate:['2026-02-01','2026-11-30'],reportDate:['2025-12-31','2026-09-30'],primaryDocument:['report.htm','primary_doc.xml']}}},a);assert.equal(r.records.length,1);assert.equal(r.records[0].form,a.form);assert.equal(r.records[0].report_date,'2026-09-30');});
test('MCP validates strict filing arguments before dispatch',async()=>{const call=a=>({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'sec_nport_summary',arguments:a}});let calls=0;const invoke=async()=>{calls++;return {status:200,body:{ok:true}}};assert.equal((await dispatch(call(q),invoke)).body.result.isError,false);assert.equal((await dispatch(call({...q,url:'https://evil.invalid'}),invoke)).body.result.isError,true);assert.equal(calls,1);});
test('new route preserves authentication and kill switch',async()=>{const env={MCP_API_KEY:'a'.repeat(64),SEC_USER_AGENT:'Example research contact@example.invalid'},u='https://example.workers.dev/nport?'+new URLSearchParams(q);assert.equal((await worker.fetch(new Request(u),env)).status,401);const req=new Request(u,{headers:{authorization:'Bearer '+env.MCP_API_KEY}});assert.equal((await worker.fetch(req,env)).status,503);});
test('new route forwards only validated request to same global coordinator',async()=>{let called;const env={SEC_LIVE_ENABLED:'true',MCP_API_KEY:'a'.repeat(64),SEC_USER_AGENT:'Example research contact@example.invalid',SEC_COORDINATOR:{idFromName:n=>{assert.equal(n,'sec-global-v1');return n;},get:()=>({fetch:async url=>{called=new URL(url);return Response.json({ok:true});}})}};const r=await worker.fetch(new Request('https://example.workers.dev/nport?'+new URLSearchParams(q),{headers:{authorization:'Bearer '+env.MCP_API_KEY}}),env);assert.equal(r.status,200);assert.equal(called.pathname,'/nport');assert.equal(called.searchParams.get('accession'),q.accession);});
test('shared reservation, pinned URL and XML MIME execute only once',async()=>{let begin=0,finish=0,fetches=0;const c={begin:async()=>{begin++;return {kind:'reserved',id:'1'};},finish:async(id,status)=>{assert.equal(status,200);finish++;}};const deps={controller:()=>new AbortController(),startTimer:()=>1,clearTimer:()=>{},decoder:()=>new TextDecoder(),fetch:async(url,opts)=>{fetches++;assert.equal(url,nportURL(q));assert.equal(opts.redirect,'manual');return new Response(xml,{headers:{'content-type':'text/xml'}});}};const r=await retrieve(c,q,'Example research contact@example.invalid',deps,{key:'nport-v1/test',url:nportURL(q),accept:'text/xml',mime:/^text\/xml$/,parse:nportSummary,validate:v=>v.series_id==='S000000001'});assert.equal(r.status,200);assert.deepEqual([begin,finish,fetches],[1,1,1]);});

// Regression for actual N-PORT otherRefInst layout, using synthetic identifiers.
const otherRef='<otherRefInst><issuerName>Example Treasury</issuerName><issueTitle>Example Treasury Note</issueTitle><identifiers><cusip value="123456789"/><isin value="US1234567890"/></identifiers></otherRefInst>';
const refXml=ref=>xml.replace('<indexBasketInfo><indexName>US Treasury</indexName></indexBasketInfo>',ref).replace('<name>Treasury future</name>','<name>Treasury future</name><cusip>000000000</cusip>');
test('extracts otherRefInst CUSIP and ISIN from value attributes, not the contract CUSIP',()=>{
 const [r]=nportSummary(refXml(otherRef),q).largest_derivatives;
 assert.equal(r.cusip,'000000000');assert.equal(r.reference_identifier,'123456789');assert.equal(r.reference_identifier_type,'CUSIP');assert.equal(r.reference_cusip,'123456789');assert.equal(r.reference_isin,'US1234567890');assert.equal(r.reference_name,'Example Treasury');assert.equal(r.reference_issue_title,'Example Treasury Note');
});
test('falls back to ISIN when CUSIP is absent and preserves index identifier format',()=>{
 const [a]=nportSummary(refXml(otherRef.replace('<cusip value="123456789"/>','')),q).largest_derivatives;
 assert.equal(a.reference_identifier,'US1234567890');assert.equal(a.reference_identifier_type,'ISIN');assert.equal(a.reference_cusip,null);
 const [b]=nportSummary(refXml('<indexBasketInfo><indexName>Example Index</indexName><indexIdentifier>EXI</indexIdentifier></indexBasketInfo>'),q).largest_derivatives;
 assert.equal(b.reference_name,'Example Index');assert.equal(b.reference_identifier,'EXI');assert.equal(b.reference_identifier_type,'INDEX');
});
test('does not attribute unrelated or multiple underlying CUSIPs to a scalar reference',()=>{
 const [a]=nportSummary(refXml(otherRef+otherRef),q).largest_derivatives;assert.equal(a.reference_identifier,null);
 const [b]=nportSummary(refXml('<indexBasketInfo><indexName>Example Index</indexName></indexBasketInfo>').replace('<payOffProf>Long</payOffProf>','<payOffProf>Long</payOffProf><identifiers><cusip value="987654321"/></identifiers>'),q).largest_derivatives;
 assert.equal(b.reference_identifier,null);
});

const filingArgs={cik:'0001100663',form:'NPORT-P',limit:'5'};
const archive='CIK0001100663-submissions-001.json';
const cols=docs=>({form:docs.map(()=>filingArgs.form),accessionNumber:docs.map((_,i)=>'0002071691-26-'+String(19760+i).padStart(6,'0')),filingDate:docs.map(()=> '2026-08-25'),reportDate:docs.map(()=> '2026-06-30'),primaryDocument:docs});
const submission=(docs,files=[])=>({cik:1100663,name:'iSHARES TRUST',filings:{recent:cols(docs),files}});
test('N-PORT discovery accepts SEC viewer folder and raw XML document paths',()=>{
 const r=filingSummary(submission(['xslFormNPORT-P_X01/primary_doc.xml','primary_doc.xml']),filingArgs);
 assert.equal(r.records.length,2);assert.equal(r.invalid_matching_rows,0);
 assert.equal(r.records[0].filing_url,'https://www.sec.gov/Archives/edgar/data/1100663/000207169126019760/xslFormNPORT-P_X01/primary_doc.xml');
 assert.equal(nportURL({...filingArgs,accession:r.records[0].accession}),'https://www.sec.gov/Archives/edgar/data/1100663/000207169126019760/primary_doc.xml');
});
test('viewer paths reject absolute, traversal, encoded and URL-like documents',()=>{
 const docs=['../bad.xml','/bad.xml','x/../bad.xml','x//bad.xml','https://evil.invalid/a','x/%2e%2e/a','x/./a','x\\bad.xml','x/primary_doc.xml?x=1'];
 const r=filingSummary(submission(docs),filingArgs);
 assert.equal(r.records.length,0);assert.equal(r.matching_form_rows,docs.length);assert.equal(r.invalid_matching_rows,docs.length);
});
test('recent empty returns same-CIK archive pointers ordered newest first',()=>{
 const r=filingSummary(submission([],[
 {name:archive,filingFrom:'2025-01-01',filingTo:'2025-12-31'},
 {name:'CIK0001100663-submissions-002.json',filingFrom:'2026-01-01',filingTo:'2026-06-30'},
 {name:'CIK0001100664-submissions-001.json',filingFrom:'2026-01-01',filingTo:'2026-06-30'},
 {name:'../bad.json',filingFrom:'2026-01-01',filingTo:'2026-06-30'}]),filingArgs);
 assert.equal(r.records.length,0);assert.equal(r.older_archive_count,2);assert.equal(r.older_archives[0].name,'CIK0001100663-submissions-002.json');
});
test('explicit archive is validated and parsed as SEC top-level columns',()=>{
 const a=filingQuery('/filings',new URLSearchParams({...filingArgs,archive}));
 const r=filingSummary(cols(['xslFormNPORT-P_X01/primary_doc.xml']),a);
 assert.equal(r.source_url,'https://data.sec.gov/submissions/'+archive);assert.equal(r.archive,archive);assert.equal(r.name,null);assert.equal(r.records.length,1);
 for(const bad of ['https://evil.invalid/foo','CIK0001100664-submissions-001.json','../'+archive,archive+'?x=1','']) assert.throws(()=>filingQuery('/filings',new URLSearchParams({...filingArgs,archive:bad})));
 assert.throws(()=>filingQuery('/nport',new URLSearchParams({...q,archive})));
});
test('MCP accepts optional archive only for filings and passes validated args to existing route',async()=>{
 const call=args=>({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'sec_recent_filings',arguments:args}});
 let calls=0;const invoke=async(name,args)=>{calls++;assert.equal(name,'sec_recent_filings');assert.equal(args.archive,archive);return {status:200,body:{ok:true}};};
 assert.equal((await dispatch(call({...filingArgs,archive}),invoke)).body.result.isError,false);
 assert.equal((await dispatch(call({...filingArgs,archive:'../bad'}),invoke)).body.result.isError,true);
 assert.equal(calls,1);
});
