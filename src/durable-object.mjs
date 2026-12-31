import {INTERNAL_PATH,publicApple} from './public-demo.mjs';
import {PersistentCoordinator} from './sec-coordinator.mjs';
import {annualFinancials} from './sec-financials.mjs';
import {enabled,parseQuery,retrieve} from './sec-fetch.mjs';
import {filingQuery,filingURL,nportURL,filingSummary,nportSummary} from './sec-filings.mjs';
export class SecCoordinator {
  constructor(ctx,env) { this.coordinator = new PersistentCoordinator(ctx.storage); this.env=env; this.storage=ctx.storage; }
  async fetch(request) {
    const url=new URL(request.url);
    if(request.method!=='GET')return new Response(null,{status:404});
    const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
    if(url.pathname==='/status'){
      try{return json(await this.coordinator.status());}catch{return json({error:'Coordinator unavailable'},503);}
    }
    if(url.pathname===INTERNAL_PATH){
      if(url.search||!enabled(this.env))return json({error:'Public SEC demonstration disabled or invalid'},503);
      const r=await publicApple(this.storage,req=>this.fetch(req));return json(r.body,r.status);
    }
    if(!['/financials','/filings','/nport'].includes(url.pathname))return new Response(null,{status:404});
    if(!enabled(this.env))return json({error:'Live SEC access disabled'},503);
    let q;
    try{q=url.pathname==='/financials'?parseQuery(url):filingQuery(url.pathname,url.searchParams);}catch{return json({error:'Invalid financial query'},400);}
    const deps={controller:()=>new AbortController(),startTimer:(fn,ms)=>setTimeout(fn,ms),clearTimer:id=>clearTimeout(id),decoder:()=>new TextDecoder('utf-8',{fatal:true}),parse:annualFinancials,fetch:(url,opts)=>fetch(url,opts)};
    const spec=url.pathname==='/financials'?null:url.pathname==='/filings'?{key:'filings-v2/'+q.cik+'/'+q.form.replace('/','-')+'/'+q.limit+'/'+(q.archive??'recent'),url:filingURL(q),parse:(raw,q)=>filingSummary(JSON.parse(raw),q),validate:(v,q)=>v?.source_url===filingURL(q)&&v.cik===q.cik&&v.form===q.form&&v.limit===Number(q.limit)&&v.archive===(q.archive??null)&&Array.isArray(v.records)&&Array.isArray(v.older_archives)}:{key:'nport-v1/'+q.cik+'/'+q.accession+'/'+q.limit,url:nportURL(q),accept:'application/xml, text/xml',mime:/^(?:application|text)\/(?:xml|[^;\s]+\+xml)(?:\s*;|$)/i,parse:nportSummary,validate:(v,q)=>v?.source_url===nportURL(q)&&v.cik===q.cik&&v.accession===q.accession&&v.limit===Number(q.limit)&&typeof v.series_id==='string'&&Number.isFinite(v.net_assets_usd)&&Array.isArray(v.largest_direct_holdings)&&Array.isArray(v.largest_derivatives)};
    try{const r=await retrieve(this.coordinator,q,this.env.SEC_USER_AGENT,deps,spec);return json(r.body,r.status);}catch{return json({error:'Coordinator unavailable'},503);}
  }
}
