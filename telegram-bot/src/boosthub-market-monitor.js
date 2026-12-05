const url='https://api.curveyield.com/';
const expected=new Map([
 ['sdcrv', [1,'0x1a0263873c7671691eff84b20666ed1fb2337967','0x47c6ce915e24e50a5aa98e10d310968a554ee8af','boosthub-frontend-daily-compounding']],
 ['sdfxn', [1,'0x32a8864466ae0d240c4ca7f3e4fbca2ca1f3ac60','0x2d27fa0be96fb830d47607213b32803a0b48844f','boosthub-frontend-daily-compounding']],
 ['sdyb', [1,'0xd63819fef90981fac8cd6240ea1f2559cd835cba','0x8582dc9a1f0e6defcb2cd3cfd6bf36b053a4cce3','curve-weekly-apy-plus-max-crv-plus-yield-boosting-tokens']],
 ['sdfxs', [252,'0x9d6d34384f41dfcb70a86ac7b433b53f69efe07c','0xd1aad66d481d449c4d79f736fe456d261ac9bd5b','boosthub-frontend-daily-compounding']]
]);
const rate=(n)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=100000;
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const fresh=(t,now)=>typeof t==='string'&&iso.test(t)&&Date.parse(t)>=now-1800000&&Date.parse(t)<=now+30000;
const dataFields=['stakingAprPercent','vaultApyPercent'];

export function parseBoostHubMarketSnapshot(report,now){
 if(report?.service!=='CurveYield APR API'||report.version!==2||report.rateUnit!=='percent'||
    !fresh(report.retrievedAt,now)||!Array.isArray(report.lockers)||report.lockers.length>16)
  return {ok:false,reason:'invalid_or_stale_snapshot',rows:[]};
 const rows=[];
 for(const [id,[chainId,staking,vault,vaultSource]] of expected){
  const matches=report.lockers.filter(x=>x?.id===id);
  if(matches.length!==1)continue;
  const row=matches[0],at=Date.parse(row.observedAt);
  if(row.chainId!==chainId||typeof row.stakingAddress!=='string'||row.stakingAddress.toLowerCase()!==staking||typeof row.vaultAddress!=='string'||row.vaultAddress.toLowerCase()!==vault||
     row.status!=='current'||!fresh(row.observedAt,now)||at>Date.parse(report.retrievedAt)+30000||
     !Number.isSafeInteger(row.blockNumber)||row.blockNumber<1)continue;
  const values={};
  if(row.stakingAprStatus==='live'&&rate(row.stakingAprPercent))values.stakingAprPercent=row.stakingAprPercent;
  if(row.vaultYieldSource===vaultSource&&rate(row.vaultApyPercent))values.vaultApyPercent=row.vaultApyPercent;
  if(Object.keys(values).length)rows.push({id,chainId,block:row.blockNumber,at,values});
 }
 return {ok:rows.length>0,reason:rows.length?'observed':'no_current_lockers',rows};
}

export async function probeBoostHubMarket({fetcher=(...args)=>fetch(...args),now=()=>Date.now()}={}){
 const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),8000);
 try{
  const response=await fetcher(url,{method:'GET',redirect:'manual',signal:ctrl.signal,headers:{accept:'application/json'}});
  if(!response.ok||!/^application\/json\b/i.test(response.headers.get('content-type')??''))
   return {ok:false,reason:'api_unavailable',rows:[]};
  const reader=response.body?.getReader();if(!reader)return {ok:false,reason:'api_unavailable',rows:[]};
  let total=0,out='';const decoder=new TextDecoder('utf-8',{fatal:true});
  for(;;){
   const {value,done}=await reader.read();if(done)break;
   total+=value.byteLength;
   if(total>16384){await reader.cancel();return {ok:false,reason:'oversize',rows:[]};}
   out+=decoder.decode(value,{stream:true});
  }
  return parseBoostHubMarketSnapshot(JSON.parse(out+decoder.decode()),now());
 }catch(e){return {ok:false,reason:e?.name==='AbortError'?'timeout':'api_unavailable',rows:[]};}
 finally{clearTimeout(timer);}
}

// A 2 percentage point floor prevents noisy low-rate flags; 30% also filters
// routine variation from high rates. Two advancing observations confirm a move.
export function compareBoostHubMetric(prior,row,value){
 if(prior&&row.block<=prior.block)return {next:prior,outcome:'waiting_for_new_block'};
 let current={block:row.block,at:row.at,baseline:prior?.baseline??value,pending:0,incident:prior?.incident??0};
 if(!prior||(!prior.incident&&row.at-prior.at>3600000)){
  current.baseline=value;return {next:current,outcome:'baseline'};
 }
 const delta=value-prior.baseline, bound=Math.max(2,Math.abs(prior.baseline)*0.3);
 // Use a tighter quiet band for recovery to avoid flapping at the opening threshold.
 const direction=Math.abs(delta)>=bound?Math.sign(delta):0;
 const consecutive=row.at>prior.at&&row.at-prior.at<=1800000;
 if(prior.incident){
  if(Math.abs(delta)<=bound/2){
   if(consecutive&&prior.pending===2){current.baseline=value;current.incident=0;return {next:current,outcome:'recovered'};}
   current.pending=2;return {next:current,outcome:'recovery_pending'};
  }
  return {next:current,outcome:'movement_open'};
 }
 if(direction!==0){
  if(consecutive&&prior.pending===direction){
   current.incident=direction;return {next:current,outcome:'movement_confirmed'};
  }
  current.pending=direction;return {next:current,outcome:'movement_pending'};
 }
 // Smooth ordinary changes without having the second anomalous point reset the baseline.
 current.baseline=0.8*current.baseline+0.2*value;
 return {next:current,outcome:'normal'};
}

export async function sampleBoostHubMarketAlarm(storage,now=Date.now(),{probe=probeBoostHubMarket,log=console.info}={}){
 const key='monitor_boosthub_market_v1',slot=Math.floor(now/600000)*600000;
 const previous=await storage.get(key);
 if(Number.isSafeInteger(previous?.slot)&&previous.slot>=slot)return false;
 const observed=await probe(),state={...previous?.metrics},results=[];
 const values=new Map(observed.rows.map(v=>[v.id,v]));
 for(const [id] of expected)for(const metric of dataFields){
  const k=id+':'+metric,row=values.get(id),value=row?.values?.[metric];
  if(!rate(value)||state[k]?.at>row.at||state[k]?.block>row.block){
   if(state[k])state[k]={...state[k],pending:0};
   results.push({id,metric,outcome:'unverified'});continue;
  }
  const {next,outcome}=compareBoostHubMetric(state[k],row,value);
  state[k]=next;
  results.push({id,metric,outcome,value,block:row.block,chainId:row.chainId,observedAt:new Date(row.at).toISOString()});
 }
 const observations=Object.fromEntries(results.map(({id,metric,outcome})=>[id+':'+metric,
  ['movement_open','movement_confirmed'].includes(outcome)?'unhealthy':
  ['baseline','normal','recovered'].includes(outcome)?'healthy':'unverified']));
 await storage.put(key,{slot,metrics:state,observations});
 log(JSON.stringify({event:'curveyield_boosthub_market_probe',scheduledUtc:new Date(slot).toISOString(),source:url,reason:observed.reason,results}));
 return true;
}

