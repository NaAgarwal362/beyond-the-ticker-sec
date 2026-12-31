// Fixed, public educational sample. Origin restricts browser CORS, NOT authentication.
// The private MCP and financial routes remain protected. No caller-controlled query.
export const SITE_ORIGIN='https://beyond-the-ticker-navin.cuppedhoop33.chatgpt.site';
export const PUBLIC_PATH='/public/apple-fy2025';
export const INTERNAL_PATH='/public-apple-fy2025';
const CACHE_KEY='public-apple-fy2025-v1';
const FIXED_URL='https://sec-coordinator.internal/financials?cik=320193&period_end=2025-09-27&as_of=2025-11-01';
const METRICS=['revenue','operating_income','net_income','operating_cash_flow','capital_expenditure','free_cash_flow'];
const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
function validPayload(v){return v?.cik==='0000320193'&&v.period_end==='2025-09-27'&&v.as_of==='2025-11-01'&&v.currency==='USD'&&typeof v.company==='string'&&v.source_url==='https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json'&&METRICS.every(k=>{const m=v.metrics?.[k];return !!m&&(m.value===null||Number.isSafeInteger(m.value))&&Array.isArray(m.sources)})}
function make(body,status=200){return {body,status}}
export async function publicApple(storage,refresh,clock=()=>Date.now()){
 const now=clock(),day=new Date(now).toISOString().slice(0,10);
 let claim;
 try{
  claim=storage.transactionSync(()=>{
   const r=storage.kv.get(CACHE_KEY);
   if(r!==undefined){
    if(!validDay(r?.day)||r.day>day||!['reserved','done','failed'].includes(r.state)||(r.state==='done'&&(!validPayload(r.data?.financials)||typeof r.data.retrieved_at!=='string')))throw Error('Invalid public state');
    if(r.day===day)return r.state==='done'?{cached:r.data}:{blocked:true};
   }
   storage.kv.put(CACHE_KEY,{day,state:'reserved'});return {reserved:true};
  });
  await storage.sync();
 }catch{return make({error:'Public demonstration unavailable'},503)}
 if(claim.cached)return make({...claim.cached,public_cache_hit:true});
 if(claim.blocked)return make({error:'Daily public demonstration refresh already attempted. Try tomorrow (UTC).'},429);
 let data=null;
 try{
  const result=await refresh(new Request(FIXED_URL));
  if(result.status===200){
   const financials=await result.json();
   if(validPayload(financials)&&JSON.stringify(financials).length<=40000)data={financials,retrieved_at:new Date(clock()).toISOString(),demo:'apple-fy2025',public_cache_hit:false};
  }
 }catch{/* No automatic retries; the public quota remains reserved. */}
 try{
  storage.transactionSync(()=>{
   const r=storage.kv.get(CACHE_KEY);
   if(r?.day!==day||r.state!=='reserved')throw Error('Public reservation mismatch');
   storage.kv.put(CACHE_KEY,data?{day,state:'done',data}:{day,state:'failed'});
  });await storage.sync();
 }catch{return make({error:'Public demonstration storage unavailable'},503)}
 return data?make(data):make({error:'SEC demonstration refresh unavailable; no automatic retry today.'},503);
}
export async function servePublicApple(request,env){
 const u=new URL(request.url),origin=request.headers.get('origin');
 const headers=new Headers({'content-type':'application/json; charset=utf-8','cache-control':'no-store','vary':'Origin','x-content-type-options':'nosniff','referrer-policy':'no-referrer'});
 const respond=(body,status)=>new Response(JSON.stringify(body),{status,headers});
 if(origin!==SITE_ORIGIN)return respond({error:'Forbidden origin'},403);
 headers.set('access-control-allow-origin',SITE_ORIGIN);
 if(request.method!=='GET')return respond({error:'Method not allowed'},405);
 if(u.pathname!==PUBLIC_PATH||u.search)return respond({error:'Only the fixed Apple demonstration is available'},400);
 try{
  const binding=env.SEC_COORDINATOR,stub=binding.get(binding.idFromName('sec-global-v1'));
  const r=await stub.fetch('https://sec-coordinator.internal'+INTERNAL_PATH);
  return respond(await r.json(),r.status);
 }catch{return respond({error:'Public demonstration unavailable'},503)}
}
