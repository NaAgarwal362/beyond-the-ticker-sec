// Pure policy only. No network or Cloudflare binding. Persist reserve atomically before any future fetch; persist completion after the body is consumed or aborted. Never auto-clear an unresolved reservation.
export const LIMITS = Object.freeze({"daily":100,"spacingMs":2000,"backoffMs":600000,"cacheMs":3600000});
export function initialState(){return {day:null,attempts:0,active:null,nextAt:0,lastAt:0};}

function check(s,now){
 if(!Number.isSafeInteger(now)||now<0||now>8640000000000000-LIMITS.backoffMs)throw new Error('Invalid clock');
 if(!s||!Number.isSafeInteger(s.attempts)||s.attempts<0||s.attempts>LIMITS.daily||!Number.isSafeInteger(s.nextAt)||s.nextAt<0||!Number.isSafeInteger(s.lastAt)||s.lastAt<0||!(s.day===null||typeof s.day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s.day))||!(s.active===null||typeof s.active==='string'))throw new Error('Invalid persisted state');
 if(now<s.lastAt)throw new Error('Clock moved backwards');
}

export function reserve(s,now){
 check(s,now);
 if(s.active!==null)return {ok:false,reason:'in_flight',state:s};
 if(now<s.nextAt)return {ok:false,reason:'cooldown',retryAt:s.nextAt,state:s};
 const day=new Date(now).toISOString().slice(0,10);
 if(s.day!==null&&day<s.day)throw new Error('Day moved backwards');
 const count=day===s.day?s.attempts:0;
 if(count>=LIMITS.daily)return {ok:false,reason:'daily_limit',retryAt:Date.parse(day+'T00:00:00Z')+86400000,state:s};
 const id=day+':'+(count+1);
 return {ok:true,id,state:{day,attempts:count+1,active:id,nextAt:s.nextAt,lastAt:now}};
}

function retryAt(value,now){
 if(typeof value!=='string'||!value.trim())return 0;
 const v=value.trim();
 if(/^\d+$/.test(v)){const seconds=Number(v);return Number.isSafeInteger(seconds)&&seconds<=(Number.MAX_SAFE_INTEGER-now)/1000?now+seconds*1000:Number.MAX_SAFE_INTEGER;}
 const date=Date.parse(v);return Number.isFinite(date)?Math.max(0,date):0;
}

export function complete(s,id,now,status,retryAfter){
 check(s,now);
 if(typeof id!=='string'||s.active!==id)throw new Error('Reservation mismatch');
 if(status!==null&&(!Number.isInteger(status)||status<100||status>599))throw new Error('Invalid status');
 const delay=status===403||status===429?LIMITS.backoffMs:LIMITS.spacingMs;
 return {...s,active:null,lastAt:now,nextAt:Math.max(s.nextAt,now+delay,retryAt(retryAfter,now))};
}

export function fresh(entry,now){
 return !!entry&&Number.isSafeInteger(entry.fetchedAt)&&Number.isSafeInteger(now)&&now>=entry.fetchedAt&&now-entry.fetchedAt<LIMITS.cacheMs;
}
