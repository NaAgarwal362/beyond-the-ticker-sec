import {PersistentCoordinator} from './sec-coordinator.mjs';
import {annualFinancials} from './sec-financials.mjs';
import {enabled,parseQuery,retrieve} from './sec-fetch.mjs';
export class SecCoordinator {
  constructor(ctx,env) { this.coordinator = new PersistentCoordinator(ctx.storage); this.env=env; }
  async fetch(request) {
    const url=new URL(request.url);
    if(request.method!=='GET')return new Response(null,{status:404});
    const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
    if(url.pathname==='/status'){
      try{return json(await this.coordinator.status());}catch{return json({error:'Coordinator unavailable'},503);}
    }
    if(url.pathname!=='/financials')return new Response(null,{status:404});
    if(!enabled(this.env))return json({error:'Live SEC access disabled'},503);
    let q;
    try{q=parseQuery(url);}catch{return json({error:'Invalid financial query'},400);}
    const deps={controller:()=>new AbortController(),startTimer:(fn,ms)=>setTimeout(fn,ms),clearTimer:id=>clearTimeout(id),decoder:()=>new TextDecoder('utf-8',{fatal:true}),parse:annualFinancials,fetch:(url,opts)=>fetch(url,opts)};
    try{const r=await retrieve(this.coordinator,q,this.env.SEC_USER_AGENT,deps);return json(r.body,r.status);}catch{return json({error:'Coordinator unavailable'},503);}
  }
}
