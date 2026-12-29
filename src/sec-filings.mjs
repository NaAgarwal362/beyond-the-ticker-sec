// Bounded SEC filing discovery and N-PORT summary. No arbitrary URL parameter.
export const FORMS=['NPORT-P','NPORT-P/A','N-CSR','N-CSR/A','N-1A','N-1A/A','485BPOS','485APOS','497','10-K','10-K/A','10-Q','10-Q/A','8-K','13F-HR','13F-HR/A','DEF 14A'];
const cikOK=v=>typeof v==='string'&&/^\d{1,10}$/.test(v)&&!/^0+$/.test(v);
const accessionOK=v=>typeof v==='string'&&/^\d{10}-\d{2}-\d{6}$/.test(v);
const limitOK=v=>typeof v==='string'&&/^(?:[1-9]|[12]\d|30)$/.test(v);
const dateOK=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const archiveOK=(name,cik)=>typeof name==='string'&&new RegExp('^CIK'+cik+'-submissions-[0-9]{3,6}\\.json$').test(name);
const documentOK=doc=>typeof doc==='string'&&doc.length<=256&&doc.split('/').every(part=>/^[A-Za-z0-9_.-]+$/.test(part)&&part!=='.'&&!part.includes('..'));
export function filingQuery(path,params){
 const required=path==='/nport'?['cik','accession','limit']:['cik','form','limit'];
 const allowed=path==='/nport'?required:[...required,'archive'];
 if([...params.keys()].some(k=>!allowed.includes(k))||required.some(k=>params.getAll(k).length!==1)||params.getAll('archive').length>1)throw Error('Invalid filing query');
 const q=Object.fromEntries(required.map(k=>[k,params.get(k)]));
 if(!cikOK(q.cik)||!limitOK(q.limit)||(path==='/nport'?!accessionOK(q.accession):!FORMS.includes(q.form)))throw Error('Invalid filing query');
 q.cik=q.cik.padStart(10,'0');
 if(params.has('archive')){const archive=params.get('archive');if(!archiveOK(archive,q.cik))throw Error('Invalid archive');q.archive=archive;}
 return q;
}
export const filingURL=q=>'https://data.sec.gov/submissions/'+(q.archive??('CIK'+q.cik+'.json'));
export const nportURL=q=>'https://www.sec.gov/Archives/edgar/data/'+String(Number(q.cik))+'/'+q.accession.replaceAll('-','')+'/primary_doc.xml';
export function filingSummary(raw,q){
 if(!raw||(!q.archive&&(String(raw.cik).padStart(10,'0')!==q.cik||typeof raw.name!=='string')))throw Error('Wrong filer');
 // SEC archive pages contain the column arrays directly, without the registrant wrapper.
 const r=q.archive?raw:raw.filings?.recent;
 if(!r||!Array.isArray(r.form)||!['accessionNumber','filingDate','reportDate','primaryDocument'].every(k=>Array.isArray(r[k])&&r[k].length===r.form.length))throw Error('Invalid submissions');
 const records=[];let matching=0,invalid=0;
 for(let i=0;i<r.form.length;i++)if(r.form[i]===q.form){
  matching++;
  const accession=r.accessionNumber[i],doc=r.primaryDocument[i];
  if(!accessionOK(accession)||!dateOK(r.filingDate[i])||!documentOK(doc)){invalid++;continue;}
  if(records.length>=Number(q.limit))continue;
  records.push({accession,form:q.form,filed:r.filingDate[i],report_date:dateOK(r.reportDate[i])?r.reportDate[i]:null,primary_document:doc,filing_url:'https://www.sec.gov/Archives/edgar/data/'+String(Number(q.cik))+'/'+accession.replaceAll('-','')+'/'+doc});
 }
 const available=Array.isArray(raw.filings?.files)?raw.filings.files.filter(f=>archiveOK(f?.name,q.cik)&&dateOK(f.filingFrom)&&dateOK(f.filingTo)&&f.filingFrom<=f.filingTo).sort((a,b)=>b.filingTo.localeCompare(a.filingTo)):[]; 
 return {cik:q.cik,name:q.archive?null:raw.name,form:q.form,limit:Number(q.limit),records,matching_form_rows:matching,invalid_matching_rows:invalid,archive:q.archive??null,older_archives:available.slice(0,30).map(f=>({name:f.name,filing_from:f.filingFrom,filing_to:f.filingTo})),older_archive_count:available.length,source_url:filingURL(q),scope:q.archive?'One explicitly selected SEC archive page only; no automatic follow-up requests. Verify N-PORT series identity.':'Recent submissions only; if more records are needed, select an older_archives name as archive in a separate call. Trust CIK may contain multiple funds; verify N-PORT series identity.'};
}
// Limited, non-validating XML reader: strict nesting, bounded nodes/depth, no DTD or external entities.
// Keeps element local names for SEC namespace variants; rejects malformed/unsupported content.
function decode(s){return s.replace(/&([^;]+);/g,(_,e)=>{const known={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};if(Object.hasOwn(known,e))return known[e];if(/^#(?:\d+|x[0-9a-f]+)$/i.test(e)){const n=e[1]==='x'?parseInt(e.slice(2),16):Number(e.slice(1));if(n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff))return String.fromCodePoint(n);}throw Error('Unsupported XML entity');});}
function xmlTree(xml){
 if(typeof xml!=='string'||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('DTD prohibited');
 const root={name:'#document',children:[],text:'',attrs:{}};let stack=[root],nodes=0,pos=0;
 const tokens=/<\?[^]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[A-Za-z_][\w:.-]*(?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"]*"|'[^']*'))*\s*\/?>|[^<]+/gy;
 while(pos<xml.length){tokens.lastIndex=pos;const m=tokens.exec(xml);if(!m)throw Error('Malformed XML');pos=tokens.lastIndex;const t=m[0],top=stack.at(-1);
 if(t.startsWith('<?')||t.startsWith('<!--'))continue;
 if(t.startsWith('<![CDATA[')){top.text+=t.slice(9,-3);continue;}
 if(t.startsWith('</')){if(stack.length===1||top.full!==t.slice(2,-1).trim())throw Error('Unbalanced XML');stack.pop();continue;}
 if(t.startsWith('<')){const full=/^<([\w:.-]+)/.exec(t)[1];const node={name:full.split(':').at(-1),full,children:[],text:'',attrs:Object.create(null)};
  for(const a of t.slice(full.length+1).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)){const k=a[1].split(':').at(-1);if(Object.hasOwn(node.attrs,k))throw Error('Duplicate XML attribute');node.attrs[k]=decode(a[2]??a[3]);}
  if(++nodes>160000||stack.length>40)throw Error('XML complexity limit');top.children.push(node);if(!t.endsWith('/>'))stack.push(node);
 }else{if(top===root&&t.trim())throw Error('Unexpected text');top.text+=decode(t);}
 }
 if(stack.length!==1||root.children.length!==1)throw Error('Invalid XML document');return root.children[0];
}
const child=(n,k)=>n?.children.find(x=>x.name===k);
const descendants=(n,k)=>{const found=[];if(n){const pending=[n];while(pending.length){const a=pending.pop();if(a.name===k)found.push(a);pending.push(...a.children);}}return found.reverse();};
const field=(n,k)=>child(n,k)?.text.trim()||null;
const number=(n,k)=>{const s=field(n,k);if(s===null||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(s))return null;const v=Number(s);return Number.isFinite(v)?v:null;};
const short=s=>typeof s==='string'?s.slice(0,180):null;
// SEC otherRefInst reports the underlying security's identifiers as value attributes.
// Scope the lookup to descRefInstrmnt; never mistake the contract or counterparty identifier for its reference.
function referenceDetails(derivative){
 const desc=child(derivative,'descRefInstrmnt'),others=descendants(desc,'otherRefInst');
 const indexName=descendants(desc,'indexName')[0]?.text.trim()||null;
 const indexId=descendants(desc,'indexIdentifier')[0];
 const indexIdentifier=indexId?.attrs.value||indexId?.text.trim()||null;
 const empty={reference_name:null,reference_identifier:null,reference_identifier_type:null,reference_cusip:null,reference_isin:null,reference_issue_title:null};
 if(others.length>1)return empty; // A scalar cannot faithfully identify several reference securities.
 if(others.length===1){
  const other=others[0],ids=child(other,'identifiers');
  const value=k=>{const n=child(ids,k);return short(n?.attrs.value?.trim()||n?.text.trim()||null);};
  const cusip=value('cusip'),isin=value('isin');
  return {reference_name:short(field(other,'issuerName')||field(other,'issueTitle')),reference_identifier:cusip||isin,reference_identifier_type:cusip?'CUSIP':isin?'ISIN':null,reference_cusip:cusip,reference_isin:isin,reference_issue_title:short(field(other,'issueTitle'))};
 }
 return {...empty,reference_name:short(indexName||descendants(desc,'name')[0]?.text.trim()),reference_identifier:short(indexIdentifier),reference_identifier_type:indexIdentifier?'INDEX':null};
}
export function nportSummary(xml,q){
 const root=xmlTree(xml),form=child(root,'formData'),gen=child(form,'genInfo'),fund=child(form,'fundInfo'),header=child(root,'headerData');
 const type=field(header,'submissionType');if(root.name!=='edgarSubmission'||!['NPORT-P','NPORT-P/A'].includes(type)||field(header,'isConfidential')==='true'||field(gen,'regCik')?.padStart(10,'0')!==q.cik||!/^S\d{9}$/.test(field(gen,'seriesId')||'')||!dateOK(field(gen,'repPdDate')))throw Error('Not matching public N-PORT');
 const nav=number(fund,'netAssets');if(nav===null||nav<=0)throw Error('Invalid fund NAV');
 const all=descendants(form,'invstOrSec');if(!all.length)throw Error('Missing positions');
 const assets=Object.create(null),direct=[],derivatives=[];let futuresUSD=0,missing=0,otherDerivatives=0;
 for(const n of all){const asset=field(n,'assetCat')||child(n,'assetConditional')?.attrs.assetCat||'UNKNOWN';const val=number(n,'valUSD'),pct=number(n,'pctVal');const info=child(n,'derivativeInfo');
  const base={name:short(field(n,'name')),title:short(field(n,'title')),cusip:short(field(n,'cusip')),asset_category:short(asset),market_value_usd:val,reported_pct_nav:pct};
  if(info){const d=info.children[0];const notional=number(d,'notionalAmt'),currency=field(d,'curCd');const side=field(d,'payOffProf');const kind=d?.attrs.derivCat||d?.name||'UNKNOWN';
   const row={...base,kind,side,...referenceDetails(d),expiration:field(d,'expDate'),notional,currency};derivatives.push(row);
   if(kind==='FUT'&&currency==='USD'&&notional!==null)futuresUSD+=Math.abs(notional);else if(kind==='FUT')missing++;else otherDerivatives++;
  }else{direct.push(base);const group=assets[asset]??={count:0,value_usd:0,missing_values:0};group.count++;if(val===null)group.missing_values++;else group.value_usd+=val;}
 }
 const sort=(a,b)=>Math.abs(b.market_value_usd??0)-Math.abs(a.market_value_usd??0);direct.sort(sort);derivatives.sort((a,b)=>Math.abs(b.notional??0)-Math.abs(a.notional??0));
 return {cik:q.cik,accession:q.accession,form:type,series_id:field(gen,'seriesId'),series_name:short(field(gen,'seriesName')),report_date:field(gen,'repPdDate'),net_assets_usd:nav,reported_cash_not_in_schedule_usd:number(fund,'cshNotRptdInCorD'),positions:all.length,direct_positions:direct.length,derivative_positions:derivatives.length,asset_categories:Object.entries(assets).map(([category,x])=>({category,...x,pct_nav:x.missing_values?null:100*x.value_usd/nav})),largest_direct_holdings:direct.slice(0,Number(q.limit)),largest_derivatives:derivatives.slice(0,Number(q.limit)),gross_disclosed_usd_futures_notional:futuresUSD,gross_disclosed_usd_futures_pct_nav:100*futuresUSD/nav,futures_missing_usd_notional:missing,other_derivative_positions:otherDerivatives,source_url:nportURL(q),limit:Number(q.limit),limitations:['Futures notional is as reported at trade date, not current mark-to-market exposure; notional is separate from market value and is not an owned asset.','Gross USD futures notional only; foreign currency and missing values excluded. Other derivative classes listed but not exposure-aggregated.','No inferred effective leverage or collateral allocation. Cash not reported in schedule is not necessarily futures collateral. Verify series identity and report date.']};
}
