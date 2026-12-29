// One upstream request per durable reservation. No retry, no redirects, bounded streaming.
export const MAX_BYTES=8*1024*1024, TIMEOUT_MS=15000;
function validDate(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(Date.parse(v+'T00:00:00Z')).toISOString().slice(0,10)===v;}

export function validAgent(v){return typeof v==='string'&&v.length<=200&&/^[\x20-\x7e]+$/.test(v)&&/\S+@\S+\.\S+/.test(v)&&v.trim().split(/\s+/).length>=2;}

export function parseQuery(url,now=Date.now()){
 const q=url.searchParams;
 if([...q.keys()].some(k=>!['cik','period_end','as_of'].includes(k))||['cik','period_end','as_of'].some(k=>q.getAll(k).length!==1))throw Error('Invalid query');
 const raw=q.get('cik'),period_end=q.get('period_end'),as_of=q.get('as_of');
 if(!/^\d{1,10}$/.test(raw)||/^0+$/.test(raw)||!validDate(period_end)||!validDate(as_of)||period_end>as_of||as_of>new Date(now).toISOString().slice(0,10))throw Error('Invalid query');
 return {cik:raw.padStart(10,'0'),period_end,as_of};
}

export function enabled(env){return env.SEC_LIVE_ENABLED==='true'&&validAgent(env.SEC_USER_AGENT);}

function cacheKey(q){return 'financials-v1/'+q.cik+'/'+q.period_end+'/'+q.as_of;}

function validResult(value,q){
 const names=['revenue','net_income','operating_income','operating_cash_flow','capital_expenditure','free_cash_flow'];
 return !!value&&value.cik===q.cik&&value.period_end===q.period_end&&value.as_of===q.as_of&&value.currency==='USD'&&typeof value.company==='string'&&value.source_url==='https://data.sec.gov/api/xbrl/companyfacts/CIK'+q.cik+'.json'&&names.every(k=>{const m=value.metrics?.[k];return !!m&&(m.value===null||Number.isSafeInteger(m.value))&&Array.isArray(m.sources);});
}

export async function readLimited(response,decoderFactory,maxBytes=MAX_BYTES){
 const raw=response.headers.get('content-length');
 if(raw!==null&&(!/^\d+$/.test(raw)||Number(raw)>maxBytes))throw Error('Response too large or invalid length');
 if(!response.body)throw Error('Missing response body');
 const reader=response.body.getReader();
 const decoder=decoderFactory();
 let bytes=0,parts=[];
 try{
  while(true){const {done,value}=await reader.read();if(done)break;if(!value||!Number.isSafeInteger(value.byteLength))throw Error('Invalid stream');bytes+=value.byteLength;if(bytes>maxBytes)throw Error('Response too large');parts.push(decoder.decode(value,{stream:true}));}
  parts.push(decoder.decode());return parts.join('');
 }catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
}

export async function retrieve(coordinator,q,agent,deps,spec=null){
 const validate=spec?.validate??validResult;
 if(!validAgent(agent))return {status:503,body:{error:'SEC user agent not configured'}};
 const key=spec?.key??cacheKey(q);
 let reservation;
 try{reservation=await coordinator.begin(key);}catch{return {status:503,body:{error:'Coordinator unavailable'}};}
 if(reservation.kind==='cache'){
  try{const value=JSON.parse(reservation.body);if(!validate(value,q))throw Error('Invalid cache');return {status:200,body:{...value,cache_hit:true,fetched_at:new Date(reservation.fetchedAt).toISOString()}};}catch{return {status:503,body:{error:'Invalid cache'}};}
 }
 if(reservation.kind==='blocked')return {status:429,body:{error:'SEC request budget unavailable',reason:reservation.reason,retry_at:reservation.retryAt??null}};
 if(reservation.kind!=='reserved'||typeof reservation.id!=='string')return {status:503,body:{error:'Invalid coordinator reservation'}};
 // On interrupted execution the durable reservation remains locked. No automatic recovery.
 let status=null,retryAfter=null,cache=null,result={status:502,body:{error:'SEC request failed'}},response=null;
 let control,timer;
 try{
  control=deps.controller();
  timer=deps.startTimer(()=>control.abort(),TIMEOUT_MS);
  const url=spec?.url??('https://data.sec.gov/api/xbrl/companyfacts/CIK'+q.cik+'.json');
  response=await deps.fetch(url,{method:'GET',redirect:'manual',signal:control.signal,headers:{'User-Agent':agent,'Accept':spec?.accept??'application/json','Cache-Control':'no-cache'},cache:'no-store'});
  status=response.status;
  if(!Number.isInteger(status)||status<100||status>599){status=null;throw Error('Invalid status');}
  retryAfter=response.headers.get('retry-after');
  if(status!==200){
   control.abort();
   result={status:status===403||status===429?429:502,body:{error:'SEC did not return data',upstream_status:status}};
  }else{
   const mime=response.headers.get('content-type')||'';
   if(!(spec?.mime??/^application\/(?:json|[^;\s]+\+json)(?:\s*;|$)/i).test(mime))throw Error('Unexpected response type');
   const raw=await readLimited(response,deps.decoder);
   const value=spec?spec.parse(raw,q):deps.parse(JSON.parse(raw),q);
   if(!validate(value,q))throw Error('Invalid parsed data');
   cache=JSON.stringify(value);
   result={status:200,body:{...value,cache_hit:false}};
  }
 }catch{
  if(control)control.abort();
  // Unknown completion or malformed response: conservative pause, no automatic retry.
  if(!retryAfter||!/^\d+$/.test(retryAfter)||Number(retryAfter)<600)retryAfter='600';
 }finally{
  if(control)control.abort();
  if(timer!==undefined)deps.clearTimer(timer);
 }
 try{await coordinator.finish(reservation.id,status,retryAfter,cache);}catch{return {status:503,body:{error:'Coordinator could not record completion'}};}
 return result;
}
