// Offline parser only. No network access, no SEC requests.
const METRICS={
  "revenue": [
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "Revenues",
    "SalesRevenueNet"
  ],
  "net_income": [
    "NetIncomeLoss"
  ],
  "operating_income": [
    "OperatingIncomeLoss"
  ],
  "operating_cash_flow": [
    "NetCashProvidedByUsedInOperatingActivities"
  ],
  "capital_expenditure": [
    "PaymentsToAcquirePropertyPlantAndEquipment"
  ]
};
export function normalizeCik(value){if(typeof value==='number'&&Number.isSafeInteger(value))value=String(value);if(typeof value!=='string'||!/^\d{1,10}$/.test(value)||/^0+$/.test(value))throw Error('Invalid CIK');return value.padStart(10,'0');}

function validDate(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const ms=Date.parse(value+'T00:00:00Z');return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value;}

export function companyFactsUrl(cik){return 'https://data.sec.gov/api/xbrl/companyfacts/CIK'+normalizeCik(cik)+'.json';}

function candidates(payload,tags,end,asOf){
 const out=[];
 for(const tag of tags){
  const rows=payload.facts['us-gaap'][tag]?.units?.USD;
  if(rows===undefined)continue;
  if(!Array.isArray(rows))throw Error('Invalid USD facts array');
  for(const r of rows){
   if(!r||!['10-K','10-K/A'].includes(r.form)||r.end!==end||!validDate(r.start)||!validDate(r.end)||!validDate(r.filed)||r.filed<r.end||r.filed>asOf||typeof r.accn!=='string'||!/^\d{10}-\d{2}-\d{6}$/.test(r.accn)||!Number.isSafeInteger(r.val))continue;
   const days=(Date.parse(r.end)-Date.parse(r.start))/86400000+1;
   if(days<350||days>380)continue;
   out.push({tag,start:r.start,end:r.end,filed:r.filed,form:r.form,accession:r.accn,value:r.val});
  }
 }
 return out;
}

function missing(reason){return {value:null,reason,sources:[]};}

function select(rows,cik,start){
 if(!rows.length)return missing('no_eligible_annual_USD_fact');
 if(!start)return missing('conflicting_fiscal_period_starts');
 const eligible=rows.filter(r=>r.start===start);
 if(!eligible.length)return missing('no_matching_fiscal_period');
 const newest=eligible.reduce((a,b)=>a>b.filed?a:b.filed,'');
 const latest=eligible.filter(r=>r.filed===newest);
 if(new Set(latest.map(r=>r.value)).size!==1)return missing('conflicting_latest_facts');
 const dedup=new Map();
 for(const r of latest){
  const key=r.tag+':'+r.accession;
  if(!dedup.has(key))dedup.set(key,{taxonomy:'us-gaap',tag:r.tag,start:r.start,end:r.end,filed:r.filed,form:r.form,accession:r.accession,filing_url:'https://www.sec.gov/Archives/edgar/data/'+Number(cik)+'/'+r.accession.replace(/-/g,'')+'/'+r.accession+'-index.html'});
 }
 return {value:latest[0].value,sources:[...dedup.values()].sort((a,b)=>(a.tag+':'+a.accession).localeCompare(b.tag+':'+b.accession))};
}

function freeCashFlow(ocf,capex){
 if(ocf.value===null||capex.value===null)return missing('missing_cash_flow_input');
 if(capex.value<0)return missing('unexpected_capex_sign');
 const paired=ocf.sources.some(a=>capex.sources.some(b=>a.accession===b.accession&&a.start===b.start&&a.end===b.end));
 if(!paired)return missing('cash_flow_inputs_from_different_filings');
 const value=ocf.value-capex.value;
 if(!Number.isSafeInteger(value))return missing('unsafe_numeric_result');
 return {value,calculation:'operating_cash_flow - capital_expenditure',sources:[...ocf.sources,...capex.sources]};
}

export function annualFinancials(payload,{cik,period_end,as_of}){
 const id=normalizeCik(cik);
 if(!validDate(period_end)||!validDate(as_of)||as_of<period_end)throw Error('Invalid period end or as-of date');
 if(!payload||normalizeCik(payload.cik)!==id||typeof payload.entityName!=='string'||!payload.entityName.trim()||!payload.facts||!payload.facts['us-gaap']||typeof payload.facts['us-gaap']!=='object'||Array.isArray(payload.facts['us-gaap']))throw Error('Invalid or mismatched company facts');
 const lists=Object.fromEntries(Object.entries(METRICS).map(([name,tags])=>[name,candidates(payload,tags,period_end,as_of)]));
 const starts=new Set(Object.values(lists).flatMap(rows=>rows.map(r=>r.start)));
 const start=starts.size===1?[...starts][0]:null;
 const metrics=Object.fromEntries(Object.entries(lists).map(([name,rows])=>[name,select(rows,id,start)]));
 if(metrics.capital_expenditure.value!==null&&metrics.capital_expenditure.value<0)metrics.capital_expenditure=missing('unexpected_capex_sign');
 metrics.free_cash_flow=freeCashFlow(metrics.operating_cash_flow,metrics.capital_expenditure);
 return {cik:id,company:payload.entityName,period_start:start,period_end,as_of,currency:'USD',source_url:companyFactsUrl(id),metrics,warnings:starts.size>1?['Conflicting annual fiscal period starts; no figures combined.']:starts.size===0?['No eligible annual facts for requested period.']:[],scope:'US GAAP; annual 10-K/10-K/A; standard tags; integer USD; 350-380 day periods; latest eligible filing date per metric; FCF is calculated, not a reported GAAP metric.'};
}
