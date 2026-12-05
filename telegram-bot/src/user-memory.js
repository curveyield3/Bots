const preferenceKeys = new Map([
  ['name', 'preferred_name'], ['style', 'communication_preference'],
  ['topic', 'technical_interest'],
]);
const topicOptions = new Set(['boosthub','cyvlsdt','omni-vaults','markets','dex','chain','cydx']);
const capabilities = ['preferred_name','communication_preference','technical_interest'];
const lifetime = 30 * 24 * 60 * 60 * 1000;
const isDmScope = scope => scope?.kind==='private_dm' && /^[0-9a-f]{64}$/.test(scope.scopeKey??'');

function safeValue(key, value) {
  if (typeof value!=='string') return null;
  const clean=value.trim().normalize('NFC');
  if (key==='communication_preference') return ['concise','detailed'].includes(clean.toLowerCase()) ? clean.toLowerCase() : null;
  if (key==='technical_interest') return topicOptions.has(clean.toLowerCase()) ? clean.toLowerCase() : null;
  if (key==='preferred_name') {
    // Do not accept addresses, account handles, links, or multiline content.
    const name=clean.replace(/ +/g,' ');
    return /^[\p{L}\p{M}]{1,24}(?:(?:[ '’.-])[\p{L}\p{M}]{1,24}){0,3}$/u.test(name)&&name.length<=32 ? name : null;
  }
  return null;
}

export function parseUserMemoryCommand(text, username) {
  if (typeof text!=='string'||text.length>100||/[\r\n]/.test(text)) return null;
  const hit=text.trim().match(/^\/(remember|memory|forget)(?:@([a-z0-9_]+))?(?:[ \t]+(.*))?$/i);
  if(!hit||hit[2]&&hit[2].toLowerCase()!==String(username??'').toLowerCase())return null;
  const command=hit[1].toLowerCase(), tail=(hit[3]??'').trim();
  if(command==='memory') return {action:tail?'help':'list'};
  if(command==='forget') {
    const key=preferenceKeys.get(tail.toLowerCase());
    return key ? {action:'forget',key} : tail.toLowerCase()==='all' ? {action:'forgetAll'} : {action:'help'};
  }
  const data=tail.match(/^(name|style|topic)\s+(.+)$/i);
  if(!data)return {action:'help'};
  const key=preferenceKeys.get(data[1].toLowerCase());
  const value=safeValue(key,data[2]);
  return value===null ? {action:'help'} : {action:'save',key,value};
}

export async function loadUserPreferences(db,scope,now=Date.now()) {
  if(!isDmScope(scope))return [];
  const result=await db.prepare(`SELECT m.memory_key,m.value,m.expires_at_ms
      FROM user_memory m JOIN chat_scopes c ON c.scope_key=m.scope_key
      WHERE m.scope_key=? AND c.scope_kind=? AND m.expires_at_ms>? AND m.consent_at_ms<=?
      ORDER BY m.memory_key LIMIT 4`).bind(scope.scopeKey,scope.kind,now,now).all();
  return (result?.results||[]).filter(row=>safeValue(row.memory_key,row.value)===row.value)
    .map(row=>({key:row.memory_key,value:row.value,expiresAt:row.expires_at_ms}));
}

export async function purgeExpiredUserPreferences(db,now=Date.now(),batch=100) {
  if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(batch)||batch<1||batch>100)return false;
  await db.batch([
    db.prepare(`DELETE FROM user_memory WHERE rowid IN
      (SELECT rowid FROM user_memory WHERE expires_at_ms<=? ORDER BY expires_at_ms LIMIT ?)`).bind(now,batch),
    db.prepare(`DELETE FROM chat_scopes WHERE scope_key IN
      (SELECT c.scope_key FROM chat_scopes c WHERE c.scope_kind='private_dm'
       AND NOT EXISTS(SELECT 1 FROM user_memory m WHERE m.scope_key=c.scope_key)
       AND NOT EXISTS(SELECT 1 FROM chat_summaries s WHERE s.scope_key=c.scope_key)
       ORDER BY c.scope_key LIMIT ?)`).bind(batch),
  ]);
  return true;
}

// The watermark outlives a deleted preference for at most one day, and contains
// no message content. A stale webhook cannot recreate a deleted preference.
export async function applyUserMemoryMutation(db,scope,command,{eventOrder,receivedAt,telegramSentAt},now=Date.now()) {
  if(!isDmScope(scope)||!['save','forget','forgetAll'].includes(command?.action)||
     !Number.isSafeInteger(eventOrder)||eventOrder<0||
     ![receivedAt,telegramSentAt,now].every(Number.isSafeInteger)||
     receivedAt>now||now-receivedAt>600000||telegramSentAt>receivedAt+10000||
     receivedAt-telegramSentAt>600000)return 'rejected';
  const { action,key,value }=command;
  const canonical=action==='save'?safeValue(key,value):null;
  if(action==='save'&&canonical===null||action==='forget'&&!capabilities.includes(key))return 'rejected';
  const receipt=crypto.randomUUID(), scopeKey=scope.scopeKey;
  const watermark=db.prepare(`INSERT INTO memory_mutation_watermarks(scope_key,event_order,receipt,expires_at_ms)
    VALUES (?,?,?,?) ON CONFLICT(scope_key) DO UPDATE SET event_order=excluded.event_order,
    receipt=excluded.receipt,expires_at_ms=excluded.expires_at_ms
    WHERE memory_mutation_watermarks.expires_at_ms<=? OR excluded.event_order>memory_mutation_watermarks.event_order`)
    .bind(scopeKey,eventOrder,receipt,now+86400000,now);
  const expected='EXISTS(SELECT 1 FROM memory_mutation_watermarks WHERE scope_key=? AND receipt=?)';
  const statements=[watermark];
  if(action==='save'){
    statements.push(
      db.prepare(`INSERT INTO chat_scopes(scope_key,scope_kind,created_at_ms) SELECT ?,?,? WHERE ${expected}
        ON CONFLICT(scope_key) DO NOTHING`).bind(scopeKey,scope.kind,now,scopeKey,receipt),
      db.prepare(`INSERT INTO user_memory(scope_key,memory_key,value,consent_at_ms,expires_at_ms)
        SELECT scope_key,?,?,?,? FROM chat_scopes WHERE scope_key=? AND scope_kind=? AND ${expected}
        ON CONFLICT(scope_key,memory_key) DO UPDATE SET value=excluded.value,
        consent_at_ms=excluded.consent_at_ms,expires_at_ms=excluded.expires_at_ms`)
        .bind(key,canonical,now,now+lifetime,scopeKey,scope.kind,scopeKey,receipt));
  }else if(action==='forget'){
    statements.push(db.prepare(`DELETE FROM user_memory WHERE memory_key=? AND scope_key IN
      (SELECT scope_key FROM chat_scopes WHERE scope_key=? AND scope_kind=?) AND ${expected}`)
      .bind(key,scopeKey,scope.kind,scopeKey,receipt));
  }else{
    statements.push(db.prepare(`DELETE FROM chat_scopes WHERE scope_key=? AND scope_kind=? AND ${expected}`)
      .bind(scopeKey,scope.kind,scopeKey,receipt));
  }
  const result=await db.batch(statements);
  return Number(result?.[0]?.meta?.changes??result?.[0]?.changes)===1?'applied':'ignored';
}

export async function purgeExpiredMutationWatermarks(db,now=Date.now()) {
  if(!Number.isSafeInteger(now)||now<0)return;
  await db.prepare(`DELETE FROM memory_mutation_watermarks WHERE rowid IN
    (SELECT rowid FROM memory_mutation_watermarks WHERE expires_at_ms<=? ORDER BY expires_at_ms LIMIT 100)`)
    .bind(now).run();
}
