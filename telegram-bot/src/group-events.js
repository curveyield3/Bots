import { durableMemoryScope } from './memory-scope.js';
const slot = 24*60*60*1000;
const curated = new Map([
  ['knowledge-preview-20261205', {
    eventKind:'protocol_update', recorded:Date.parse('2026-12-05T03:12:00Z'),
    blurb:'The private CurveYield Telegram preview now answers from 45 current public documentation pages. Its answers cite the docs. It does not fetch live APY.',
    url:'https://docs.curveyield.com/',
  }],
]);
const encoder=new TextEncoder();
async function fingerprint(text){
  const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(text));
  return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
}

export async function curatedGroupScope(env,message){
  if(typeof env.TELEGRAM_WEBHOOK_SECRET!=='string'||env.TELEGRAM_WEBHOOK_SECRET.length<32)return null;
  // Group notes have their own namespace and contain only public claims and preview announcements.
  const key=await crypto.subtle.importKey('raw',encoder.encode(env.TELEGRAM_WEBHOOK_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('HMAC',key,encoder.encode('curveyield:telegram:curated-group-events:v1'));
  const secret=[...new Uint8Array(sig)].map(x=>x.toString(16).padStart(2,'0')).join('');
  return durableMemoryScope(message,{privateGroupId:Number(env.TEST_GROUP_ID),secret});
}

const isGroup=scope => scope?.kind==='private_test_group' && /^[0-9a-f]{64}$/.test(scope.scopeKey??'');
export async function recordCuratedGroupEvent(db,scope,id,now=Date.now()){
  if(!isGroup(scope)||!Number.isSafeInteger(now))return false;
  const entry=curated.get(id);
  if(!entry||now<entry.recorded||now>=entry.recorded+slot)return false;
  const eventKey=await fingerprint('curveyield:curated-event:'+id);
  const body=entry.blurb+'\n'+entry.url;
  await db.batch([
    db.prepare('INSERT INTO chat_scopes(scope_key,scope_kind,created_at_ms) VALUES(?,?,?) ON CONFLICT(scope_key) DO NOTHING')
      .bind(scope.scopeKey,scope.kind,now),
    db.prepare(`INSERT INTO group_events(scope_key,event_key,event_kind,body,recorded_at_ms,expires_at_ms)
      SELECT scope_key,?,?,?,?,? FROM chat_scopes WHERE scope_key=? AND scope_kind=?
      ON CONFLICT(scope_key,event_key) DO NOTHING`)
      .bind(eventKey,entry.eventKind,body,entry.recorded,entry.recorded+slot,scope.scopeKey,scope.kind),
  ]);
  return true;
}

export async function currentCuratedGroupEvents(db,scope,now=Date.now()){
  if(!isGroup(scope)||!Number.isSafeInteger(now))return [];
  const result=await db.prepare(`SELECT g.event_key,g.body FROM group_events g JOIN chat_scopes c ON g.scope_key=c.scope_key
    WHERE g.scope_key=? AND c.scope_kind=? AND g.recorded_at_ms<=? AND g.expires_at_ms>?
    ORDER BY g.recorded_at_ms DESC LIMIT 4`).bind(scope.scopeKey,scope.kind,now,now).all();
  const canonical = await Promise.all([...curated.entries()].map(async ([id,entry])=>
    ({key:await fingerprint('curveyield:curated-event:'+id),body:entry.blurb+'\n'+entry.url})));
  const expected=new Map();
  for(const entry of canonical)expected.set(entry.key,entry.body);
  return (result?.results??[]).filter(row=>expected.get(row.event_key)===row.body).map(row=>row.body);
}

export async function purgeExpiredCuratedGroupEvents(db,now=Date.now()){
  if(!Number.isSafeInteger(now)||now<0)return;
  await db.prepare(`DELETE FROM group_events WHERE rowid IN
    (SELECT rowid FROM group_events WHERE expires_at_ms<=? ORDER BY expires_at_ms LIMIT 100)`).bind(now).run();
}
