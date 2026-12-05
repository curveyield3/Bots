export const heartbeatCron='*/10 * * * *';
export const heartbeatObject='curveyield-monitor-heartbeat:v1';
const intervalMs=600000;
const activeKey='monitor_heartbeat_active';

// Phase 5.1 only. No provider calls, chat data, or notifications.
export function runScheduledHeartbeat(controller,log=console.info){
  const at=controller?.scheduledTime;
  if(controller?.cron!==heartbeatCron||!Number.isSafeInteger(at)||at<=0||at>8_640_000_000_000_000)return false;
  log(JSON.stringify({event:'curveyield_monitor_heartbeat',scheduledUtc:new Date(at).toISOString(),cron:heartbeatCron}));
  return true;
}

export async function setHeartbeatAlarm(storage,enabled,now=Date.now()){
  if(!enabled){await storage.delete(activeKey);await storage.deleteAlarm();return false;}
  await storage.put(activeKey,true);
  if(await storage.getAlarm()===null)await storage.setAlarm(Math.floor(now/intervalMs)*intervalMs+intervalMs);
  return true;
}

export async function runHeartbeatAlarm(storage,now=Date.now(),log=console.info){
  if(await storage.get(activeKey)!==true)return false;
  // Re-arm one fixed UTC slot ahead. Never replay a backlog or send chat messages.
  const slot=Math.floor(now/intervalMs)*intervalMs;
  await storage.setAlarm(slot+intervalMs);
  return runScheduledHeartbeat({cron:heartbeatCron,scheduledTime:slot},log);
}
