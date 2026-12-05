const WINDOW_MS=48*60*60*1000;
export function reserveMonitorDigest(sql, updateId, now=Date.now()){
  if(!Number.isSafeInteger(updateId)||updateId<0||!Number.isSafeInteger(now)||now<0)return false;
  sql.exec('CREATE TABLE IF NOT EXISTS monitor_digest_delivery_v1 (update_id INTEGER PRIMARY KEY, seen_at INTEGER NOT NULL)');
  sql.exec('CREATE INDEX IF NOT EXISTS monitor_digest_delivery_seen_v1 ON monitor_digest_delivery_v1(seen_at)');
  sql.exec('DELETE FROM monitor_digest_delivery_v1 WHERE seen_at < ?',now-WINDOW_MS-60000);
  return Array.from(sql.exec('INSERT OR IGNORE INTO monitor_digest_delivery_v1 (update_id,seen_at) VALUES (?,?) RETURNING update_id',updateId,now)).length===1;
}
export function freshMonitorRequest(message, now=Date.now()){
 const sent=message?.date;
 return Number.isSafeInteger(sent)&&sent>0&&now-sent*1000<=WINDOW_MS&&sent*1000-now<=30000;
}
