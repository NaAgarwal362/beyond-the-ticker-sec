import {FORMS,filingQuery} from './sec-filings.mjs';
export const toolPaths=Object.freeze({sec_gateway_status:'/status',sec_annual_financials:'/financials',sec_recent_filings:'/filings',sec_nport_summary:'/nport'});
// Stateless legacy Streamable HTTP JSON-RPC subset; no OAuth or direct SEC calls here.
const versions=["2025-11-25","2025-06-18","2025-03-26"];
const toolsList=[
  {
    "name": "sec_gateway_status",
    "description": "Check the private SEC gateway's readiness and today's request count. Makes no SEC requests.",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "additionalProperties": false
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false,
      "idempotentHint": true,
      "openWorldHint": false
    }
  },
  {
    "name": "sec_annual_financials",
    "description": "Retrieve six annual US GAAP financial metrics in USD for a company identified by its SEC CIK and exact fiscal year end. Requires live SEC access to be enabled. Each uncached call uses the shared SEC request budget. Returns filing provenance; missing data is not zero.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "cik": {
          "type": "string",
          "pattern": "^[0-9]{1,10}$",
          "description": "SEC Central Index Key; not a ticker"
        },
        "period_end": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$",
          "description": "Exact fiscal year end YYYY-MM-DD"
        },
        "as_of": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$",
          "description": "Include filings dated on or before this date; not a historical database snapshot"
        }
      },
      "required": [
        "cik",
        "period_end",
        "as_of"
      ],
      "additionalProperties": false
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false,
      "idempotentHint": true,
      "openWorldHint": true
    }
  }
  ,...['sec_recent_filings','sec_nport_summary'].map(name=>({name,description:name==='sec_recent_filings'?'Discover SEC filings by filer CIK and exact form, one page per call. If recent results are insufficient, use an older_archives name as archive in a separate call. Verify series for fund trusts.':'Analyze a specified public N-PORT XML filing identified by registrant CIK and accession. Returns series identity, NAV, direct holdings and separate disclosed USD futures notional; other derivatives are not aggregated. One uncached SEC request.',inputSchema:{type:'object',properties:{cik:{type:'string',pattern:'^[0-9]{1,10}$'},...(name==='sec_recent_filings'?{form:{type:'string',enum:FORMS},archive:{type:'string',description:'Optional SEC archive filename from older_archives for this same CIK; omit for recent submissions.'}}:{accession:{type:'string',pattern:'^[0-9]{10}-[0-9]{2}-[0-9]{6}$'}}),limit:{type:'string',pattern:'^(?:[1-9]|[12][0-9]|30)$',description:'Number of records or top rows, 1–30 as a string'}},required:['cik',name==='sec_recent_filings'?'form':'accession','limit'],additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true}}))
];
function object(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}

function date(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(Date.parse(v+'T00:00:00Z')).toISOString().slice(0,10)===v;}

function argsValid(name,a,now){
 if(!object(a))return false;
 if(name==='sec_gateway_status')return Object.keys(a).length===0;
 if(name==='sec_recent_filings'||name==='sec_nport_summary'){try{if(!Object.values(a).every(v=>typeof v==='string'))return false;filingQuery(toolPaths[name],new URLSearchParams(a));return true;}catch{return false;}}
 return name==='sec_annual_financials'&&Object.keys(a).length===3&&['cik','period_end','as_of'].every(k=>Object.prototype.hasOwnProperty.call(a,k))&&typeof a.cik==='string'&&/^\d{1,10}$/.test(a.cik)&&!/^0+$/.test(a.cik)&&date(a.period_end)&&date(a.as_of)&&a.period_end<=a.as_of&&a.as_of<=new Date(now).toISOString().slice(0,10);
}

function error(id,code,message,status=200){return {status,body:{jsonrpc:'2.0',id,error:{code,message}}};}

function result(id,value){return {status:200,body:{jsonrpc:'2.0',id,result:value}};}

function toolResult(value,isError=false){return {content:[{type:'text',text:JSON.stringify(value)}],isError};}

export async function dispatch(msg,invoke,now=Date.now()){
 if(!object(msg)||msg.jsonrpc!=='2.0'||typeof msg.method!=='string'||msg.method.length===0)return error(null,-32600,'Invalid Request',400);
 const hasId=Object.prototype.hasOwnProperty.call(msg,'id');
 if(hasId&&!(typeof msg.id==='string'||Number.isSafeInteger(msg.id)))return error(null,-32600,'Invalid Request',400);
 const id=hasId?msg.id:null;
 if(msg.params!==undefined&&!object(msg.params))return hasId?error(id,-32602,'Invalid params'):{status:400,body:null};
 if(!hasId){
  // Never execute a tool from a notification. No server-initiated requests or persistent sessions.
  return msg.method.startsWith('notifications/')?{status:202,body:null}:{status:400,body:null};
 }
 const p=msg.params??{};
 switch(msg.method){
 case 'initialize':
  if(typeof p.protocolVersion!=='string'||!object(p.capabilities)||!object(p.clientInfo)||typeof p.clientInfo.name!=='string'||typeof p.clientInfo.version!=='string')return error(id,-32602,'Invalid initialize parameters');
  return result(id,{protocolVersion:versions.includes(p.protocolVersion)?p.protocolVersion:versions[0],capabilities:{tools:{listChanged:false}},serverInfo:{name:'beyond-the-ticker-sec',version:'0.11.0'},instructions:'Read-only SEC financial research. Use exact fiscal year end and SEC CIK. Missing figures are not zero. Respect rate limit and disabled responses; do not automatically retry.'});
 case 'ping':return result(id,{});
 case 'tools/list':
  if(p.cursor!==undefined)return error(id,-32602,'No additional pages');
  return result(id,{tools:toolsList});
 case 'tools/call':{
  if(typeof p.name!=='string'||!toolsList.some(t=>t.name===p.name))return error(id,-32602,'Unknown tool');
  const a=p.arguments===undefined?{}:p.arguments;
  if(!argsValid(p.name,a,now))return result(id,toolResult({error:'Invalid tool arguments'},true));
  try{
   const r=await invoke(p.name,a);
   if(!object(r)||!Number.isInteger(r.status)||!object(r.body))throw Error('Invalid internal response');
   return result(id,toolResult(r.body,r.status!==200));
  }catch{return result(id,toolResult({error:'Gateway unavailable'},true));}
 }
 default:return error(id,-32601,'Method not found');
 }
}
export const supportedVersions=Object.freeze([...versions]);
