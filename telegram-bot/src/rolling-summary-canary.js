import { durableMemoryScope } from './memory-scope.js';
import { compileRollingSummary, saveRollingSummary, readRollingTopics, resolveTopicReference } from './rolling-summary.js';

const encoder = new TextEncoder();
async function isolatedCanarySecret(seed) {
  if (typeof seed !== 'string' || seed.length < 32) return null;
  const hkdf = await crypto.subtle.importKey('raw', encoder.encode(seed), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name:'HKDF', hash:'SHA-256', salt:crypto.getRandomValues(new Uint8Array(16)),
    info:encoder.encode('private-memory-synthetic-canary-only'),
  }, hkdf, 256);
  return [...new Uint8Array(bits)].map(b=>b.toString(16).padStart(2,'0')).join('');
}

export async function simulatePrivateRollingSummary(env, message, askKnowledge, now=Date.now()) {
  const secret=await isolatedCanarySecret(env.TELEGRAM_WEBHOOK_SECRET);
  const scope=await durableMemoryScope(message,{privateGroupId:Number(env.TEST_GROUP_ID),secret});
  if(scope?.kind!=='private_test_group'||typeof env.BOT_MEMORY_DB?.prepare!=='function') return null;
  const canary=[
    'What is BoostHub?', 'Why are there BoostHub lockers?',
    'A third synthetic question', 'A fourth synthetic question',
  ].flatMap((content,i)=>[
    {role:'user',content,timestamp:now-4+i},
    {role:'assistant',content:'Synthetic fixture response',timestamp:now-4+i},
  ]);
  const summary=compileRollingSummary(canary,now);
  const db=env.BOT_MEMORY_DB;
  try {
    const saved=await saveRollingSummary(db,scope,summary,now);
    if(!saved)return null;
    const topics=await readRollingTopics(db,scope,now);
    const question=resolveTopicReference('What about its boosted rewards?',topics);
    if(question==='What about its boosted rewards?')return null;
    const answer=await askKnowledge(question);
    return answer?.sourceCount>0 ? { answer:answer.answer, sourceCount:answer.sourceCount } : null;
  } finally {
    await db.prepare('DELETE FROM chat_scopes WHERE scope_key=? AND scope_kind=?').bind(scope.scopeKey,scope.kind).run();
  }
}

