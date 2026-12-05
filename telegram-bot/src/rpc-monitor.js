import {probeFraxtalRpc} from './fraxtal-rpc-transport.js';
import {updateFrontendMonitor} from './frontend-monitor.js';

export async function sampleFraxtalRpcAlarm(storage,now=Date.now(),{probe=probeFraxtalRpc,log=console.info}={}){
  const key='monitor_fraxtal_rpc_v1';
  const slot=Math.floor(now/600000)*600000;
  const previous=await storage.get(key);
  if(Number.isSafeInteger(previous?.slot)&&previous.slot>=slot)return false;
  const observed=await probe();
  const next=updateFrontendMonitor(previous,observed.ok===true);
  await storage.put(key,{slot,state:next.state,ok:next.ok,count:next.count});
  log(JSON.stringify({event:'curveyield_fraxtal_rpc_probe',scheduledUtc:new Date(slot).toISOString(),healthySample:next.ok,reason:observed.reason,ageSeconds:observed.ageSeconds,block:observed.block,state:next.state,transition:next.transition}));
  return true;
}
