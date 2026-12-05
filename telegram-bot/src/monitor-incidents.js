const key='monitor_incident_ledger_v1', period=600000, maxRows=48, retention=30*86400000;
const components=Object.freeze({
 frontend:'CurveYield homepage', rpc:'Fraxtal RPC', governance:'Fraxtal Markets configuration',
 'sdcrv:stakingAprPercent':'sdCRV staking APR','sdcrv:vaultApyPercent':'sdCRV vault APY',
 'sdfxn:stakingAprPercent':'sdFXN staking APR','sdfxn:vaultApyPercent':'sdFXN vault APY',
 'sdyb:stakingAprPercent':'sdYB staking APR','sdyb:vaultApyPercent':'sdYB vault APY',
 'sdfxs:stakingAprPercent':'sdFXS staking APR','sdfxs:vaultApyPercent':'sdFXS vault APY'
});
export function monitorIncidentLabel(component){return Object.hasOwn(components,component)?components[component]:null;}
const valid=(v)=>['healthy','unhealthy','unverified'].includes(v);
const time=(t)=>Number.isSafeInteger(t)&&t>0&&t<=8640000000000000;
export function reduceMonitorIncidents(previous,slot,states){
 const records=Array.isArray(previous?.records)?previous.records:[];
 if(!time(slot)||slot%period!==0||previous?.slot>=slot)return {changed:false,ledger:previous,events:[]};
 const list=records.filter(x=>monitorIncidentLabel(x.component)&&(!x.resolved_at||x.resolved_at>=slot-retention)).map(x=>({...x}));
 const events=[];
 for(const [component] of Object.entries(components)){
  const observed=Object.hasOwn(states,component)?states[component]:undefined;
  if(!valid(observed)||observed==='unverified')continue;
  const active=list.find(x=>x.component===component&&x.status!=='RESOLVED');
  if(observed==='unhealthy'){
   if(active){active.observed_state=observed;active.latest_update=slot;active.status='MONITORING';continue;}
   const next={incident_id:component+'@'+slot,component,severity:component.includes(':')?'watch':'warning',
    opened_at:slot,observed_state:observed,status:'OPEN',latest_update:slot,resolved_at:null,resolution:null};
   list.push(next);events.push({kind:'opened',incident:{...next}});
  }else if(active){
   active.status='RESOLVED';active.resolved_at=slot;active.latest_update=slot;
   active.observed_state=observed;active.resolution='confirmed_healthy';
   events.push({kind:'resolved',incident:{...active}});
  }
 }
 const active=list.filter(x=>x.status!=='RESOLVED');
 const recent=list.filter(x=>x.status==='RESOLVED').sort((a,b)=>b.resolved_at-a.resolved_at).slice(0,maxRows-active.length);
 return {changed:true,ledger:{slot,records:[...active,...recent]},events};
}
const flag=(v,slot)=>v?.slot===slot&&v.count===2?(v.state==='healthy'&&v.ok?'healthy':v.state==='unhealthy'&&!v.ok?'unhealthy':'unverified'):'unverified';
export async function collectIncidentSamples(storage,now=Date.now(),log=console.info){
 const slot=Math.floor(now/period)*period;
 if(!time(slot))return [];
 const names=['monitor_public_frontend_v1','monitor_fraxtal_rpc_v1','monitor_fraxtal_markets_config_v1','monitor_boosthub_market_v1'];
 const read=await storage.get(names);
 const states={frontend:flag(read.get(names[0]),slot),rpc:flag(read.get(names[1]),slot)};
 const g=read.get(names[2]),m=read.get(names[3]);
 if(g?.slot===slot&&g.checkSlot===slot&&g.healthy!==null&&typeof g.healthy==='boolean')states.governance=g.healthy?'healthy':'unhealthy';
 if(m?.slot===slot&&m.observations&&typeof m.observations==='object')for(const [k,v] of Object.entries(m.observations))if(k.includes(':')&&monitorIncidentLabel(k)&&valid(v))states[k]=v;
 const events=await storage.transaction(async tx=>{
  const change=reduceMonitorIncidents(await tx.get(key),slot,states);
  if(change.changed)await tx.put(key,change.ledger);
  return change.events;
 });
 for(const event of events)log(JSON.stringify({event:'curveyield_monitor_incident',kind:event.kind,...event.incident}));
 return events;
}
export async function readIncidentLedger(storage){
 const r=await storage.get(key);
 return {checkedAt:time(r?.slot)?r.slot:null,records:Array.isArray(r?.records)?r.records.filter(x=>monitorIncidentLabel(x.component)):[]};
}
export function renderIncidentDigest({checkedAt,records},now=Date.now()){
 if(!time(checkedAt)||now-checkedAt>3*period||checkedAt>now+30000)return 'Monitoring status is unavailable or stale. This does not mean all services are healthy.';
 const opened=records.filter(x=>x.status!=='RESOLVED').slice(0,12);
 const recovered=records.filter(x=>x.status==='RESOLVED'&&now-x.resolved_at<=86400000).slice(0,5);
 const out=['CurveYield monitoring ledger • '+new Date(checkedAt).toISOString(),opened.length?'Open confirmed signals:':'No open confirmed signals. Unverified readings do not count as healthy.'];
 for(const item of opened){
  out.push('• '+monitorIncidentLabel(item.component)+' ('+item.status.toLowerCase()+') since '+new Date(item.opened_at).toISOString());
  if(time(item.latest_update)&&item.latest_update>=item.opened_at&&item.latest_update<=checkedAt)
   out.push('  Last confirmed: '+new Date(item.latest_update).toISOString());
 }
 for(const item of recovered)out.push('• Confirmed recovery: '+monitorIncidentLabel(item.component)+' at '+new Date(item.resolved_at).toISOString());
 return out.join('\n');
}

