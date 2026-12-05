export const heartbeatCron='*/10 * * * *';

// Phase 5.1 only. No provider calls, chat data, or notifications.
export function runScheduledHeartbeat(controller,log=console.info){
  const at=controller?.scheduledTime;
  if(controller?.cron!==heartbeatCron||!Number.isSafeInteger(at)||at<=0||at>8_640_000_000_000_000)return false;
  log(JSON.stringify({event:'curveyield_monitor_heartbeat',scheduledUtc:new Date(at).toISOString(),cron:heartbeatCron}));
  return true;
}
