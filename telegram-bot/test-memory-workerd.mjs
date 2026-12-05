import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const fixture = `
import { TelegramChatState } from "./chat-state.js";
import { heartbeatObject } from './scheduled-heartbeat.js';
import { durableMemoryScope, recentChatObjectName } from "./memory-scope.js";
import { compileRollingSummary, saveRollingSummary, readRollingTopics, resolveTopicReference, purgeExpiredSummary } from "./rolling-summary.js";
import { simulatePrivateRollingSummary } from './rolling-summary-canary.js';
import { selectPrivateMemoryCommand, runPrivateMemoryCommand } from './dm-memory-command.js';
import { verifySyntheticUserMemory } from './user-memory-canary.js';
import { curatedGroupScope,recordCuratedGroupEvent,currentCuratedGroupEvents } from './group-events.js';
export { TelegramChatState };
export default { async fetch(request, env) {
  const { task, id, now, text, updateId } = await request.json();
  const message = {chat:{id,type:id>0?'private':'group'},from:{id:11}};
  const scope = await durableMemoryScope(message,{privateGroupId:-11,privateUserId:11,secret:'23'.repeat(32)});
  const chat = env.TELEGRAM_CHAT_STATE.getByName(recentChatObjectName(message));
  if(task==='monitor-reserve')return Response.json(await env.TELEGRAM_CHAT_STATE.getByName(heartbeatObject).reserveMonitorDigest(updateId));
  if(task==='operator-native'){
    const state=env.TELEGRAM_CHAT_STATE.getByName('private-monitor-diagnostic:v1');
    const op=updateId?'approve':'verify-monitor';
    return Response.json(await state.runPrivateMonitorDiagnostic({op,id:updateId,identity:{id,is_bot:false},chat:{type:'private',id}}));
  }
  if(task==='public-slot')return Response.json(await env.TELEGRAM_CHAT_STATE.getByName('public-docs-budget:v1').reservePublicQuery());
  if(task==='ambient-slot')return Response.json(await env.TELEGRAM_CHAT_STATE.getByName('ambient:v1:'+id).reserveAmbientResponse());
  if(task==='group-note-seed'||task==='group-note-read'){
    const scope=await curatedGroupScope({...env,TEST_GROUP_ID:'-11',TELEGRAM_WEBHOOK_SECRET:'42'.repeat(32)},message);
    if(task==='public-slot')return Response.json(await env.TELEGRAM_CHAT_STATE.getByName('public-docs-budget:v1').reservePublicQuery());
  if(task==='ambient-slot')return Response.json(await env.TELEGRAM_CHAT_STATE.getByName('ambient:v1:'+id).reserveAmbientResponse());
  if(task==='group-note-seed')return Response.json(await recordCuratedGroupEvent(env.BOT_MEMORY_DB,scope,'knowledge-preview-20261205',now));
    return Response.json(await currentCuratedGroupEvents(env.BOT_MEMORY_DB,scope,now));
  }
  if(task==='consent-canary')return Response.json(await verifySyntheticUserMemory(env.BOT_MEMORY_DB,now));
  if(task==='dm'){
    const config={...env,MEMORY_DM_PREVIEW_OWNER:'11',TELEGRAM_MEMORY_SCOPE_SEED:'b2'.repeat(32)};
    const m={...message,date:Math.floor(now/1000),text,from:{id,is_bot:false}};
    const command=selectPrivateMemoryCommand(config,m);
    return Response.json(command ? await runPrivateMemoryCommand(config,m,command,updateId,now) : null);
  }
  if (task==='canary') {
    const answer=await simulatePrivateRollingSummary({...env,TEST_GROUP_ID:'-11',TELEGRAM_WEBHOOK_SECRET:'a1'.repeat(32)},message,
      async question=>({answer:question,sourceCount:1}),now);
    return Response.json(answer);
  }
  if (task==='seed') {
    for(const question of ['What is BoostHub?','Does BoostHub have lockers?','Third question','Fourth question'])
      await chat.addTurn(question,'Public docs and a synthetic private marker');
  }
  if (task==='roll') {
    const recent=await chat.recent();
    const snapshotNow=Math.max(now,Date.now(),recent.at(-1)?.timestamp??0);
    const summary=compileRollingSummary(recent,snapshotNow);
    if (!summary) return Response.json({saved:false});
    return Response.json({saved:await saveRollingSummary(env.BOT_MEMORY_DB,scope,summary,snapshotNow),expires:summary.expires,snapshotNow});
  }
  if (task==='purge') await purgeExpiredSummary(env.BOT_MEMORY_DB,scope,now);
  const tags=await readRollingTopics(env.BOT_MEMORY_DB,scope,now);
  return Response.json({topics:tags,question:resolveTopicReference('What about its lockers?',tags),recentCount:(await chat.recent()).length});
}};
`;
// The unbundled memory fixture serves the same manifest as a JS module, like Wrangler's bundle.
const module = (name,contents)=>({type:'ESModule',path:resolve('src',name),contents:name==='contract-registry.js'?contents.replace(" with {type:'json'}", ''):contents});
const mf = new Miniflare(convertV4MiniflareOptions({
  workers:[{
    name:'private-memory-fixture',
    modulesRoot:resolve('.'),
    modules:[
      module('memory-test-fixture.js',fixture),
      module('../knowledge/contracts-fraxtal.json','export default '+readFileSync(resolve('knowledge/contracts-fraxtal.json'),'utf8')),
      ...['chat-state.js','scheduled-heartbeat.js','frontend-monitor.js','rpc-monitor.js','markets-config-monitor.js','boosthub-market-monitor.js','monitor-incidents.js','operator-policy.js','operator-telegram.js','operator-approvals.js','monitor-digest-delivery.js','contract-registry.js','fraxtal-rpc-transport.js','recent-window.js','memory-scope.js','rolling-summary.js','rolling-summary-canary.js','dm-memory-command.js','user-memory.js','user-memory-canary.js','group-events.js','ambient-relevance.js','public-qa.js'].map(name=>module(name,readFileSync(resolve('src',name),'utf8')))
    ],
    compatibilityDate:'2026-12-01',
    bindings:{TELEGRAM_OPS_ENABLED:'1',TELEGRAM_OPS_REGISTRY_JSON:JSON.stringify([{telegram_user_id:11,role:'operator',status:'active',permissions:['monitor:diagnostic'],added_by:22,added_at:1700000000000}])},
    d1Databases:{BOT_MEMORY_DB:'00000000-64c0-4829-a448-59d1f083118a'},
    durableObjects:{TELEGRAM_CHAT_STATE:{className:'TelegramChatState',useSQLite:true}},
  }],
}));
try {
  const db=await mf.getD1Database('BOT_MEMORY_DB');
  // Take exact migration statements from SQLite's schema catalog, preserving
  // multiline trigger bodies (D1 exec splits input by newline).
  const {DatabaseSync}=await import('node:sqlite');
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync('migrations/0001_private_memory.sql','utf8'));
  sqlite.exec(readFileSync('migrations/0002_preference_replay_protection.sql','utf8'));
  const schema=sqlite.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY rowid").all();
  await db.batch([...schema.map(({sql})=>db.prepare(sql)),db.prepare('INSERT INTO memory_schema VALUES(1,0)')]);
  const dispatch=async (task,id,now=Date.now(),text,updateId)=>{
    const response=await mf.dispatchFetch('http://localhost/memory-fixture',{method:'POST',body:JSON.stringify({task,id,now,text,updateId})});
    assert.equal(response.status,200);
    return response.json();
  };
  const monitorAttempts=await Promise.all(Array.from({length:8},()=>dispatch('monitor-reserve',-11,Date.now(),null,916001)));
 assert.equal(monitorAttempts.filter(Boolean).length,1);
 assert.equal(await dispatch('monitor-reserve',-11,Date.now(),null,916001),false);
 assert.equal(await dispatch('monitor-reserve',-11,Date.now(),null,916002),true);
 console.log('Distinct digest events admitted once by the real Durable Object SQLite implementation.');
 const applied=await dispatch('operator-native',11,Date.now(),null,null);
 assert.equal(applied.receipt.state,'PENDING');
 assert.equal(await dispatch('operator-native',12,Date.now(),null,applied.receipt.id),null);
 const unobserved=await dispatch('operator-native',11,Date.now(),null,applied.receipt.id);
 assert.equal(unobserved.receipt.state,'FAILED');
 assert.equal(unobserved.receipt.reason,'invalid_snapshot');
 assert.equal((await dispatch('operator-native',11,Date.now(),null,applied.receipt.id)).receipt.state,'FAILED');
 console.log('Workerd Phase 6: real Durable Object rejects unauthenticated approval and never retries an unverified diagnostic.');
 assert.equal((await dispatch('canary',-11)).answer,'BoostHub: What about its boosted rewards?');
  assert.deepEqual(await dispatch('canary',-12),null);
  assert.deepEqual(await dispatch('canary',11),null);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM chat_scopes').first()).n,0);
  await dispatch('seed',-11);
  const result=await dispatch('roll',-11);
  assert.equal(result.saved,true);
  assert.equal((await dispatch('read',-11,result.snapshotNow)).question,'BoostHub: What about its lockers?');
  assert.equal((await dispatch('read',-11)).recentCount,8);
  assert.deepEqual((await dispatch('read',-12)).topics,[]);
  assert.equal((await dispatch('read',-12)).recentCount,0);
  assert.deepEqual((await dispatch('read',11)).topics,[]);
  assert.equal((await dispatch('read',11)).recentCount,0);
  assert.deepEqual((await dispatch('read',-11,result.expires)).topics,[]);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM chat_summaries WHERE summary LIKE '%synthetic%'").first()).n,0);
  await dispatch('purge',-11,result.expires);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM chat_summaries').first()).n,0);
  assert.equal(await dispatch('consent-canary',-11),true);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM memory_mutation_watermarks').first()).n,0);
  const dmNow=Date.now();
  assert.match(await dispatch('dm',11,dmNow,'/remember style concise',201),/Saved only for this DM/);
  assert.match(await dispatch('dm',11,dmNow+1,'/memory',202),/Reply style: concise/);
  assert.equal(await dispatch('dm',12,dmNow+2,'/memory',203),null);
  assert.equal(await dispatch('dm',-11,dmNow+3,'/memory',204),null);
  assert.match(await dispatch('dm',11,dmNow+4,'/forget all',205),/Deleted/);
  assert.equal(await dispatch('dm',11,dmNow+5,'/remember style concise',201),null);
  assert.match(await dispatch('dm',11,dmNow+6,'/memory',206),/Nothing is saved/);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM user_memory').first()).n,0);
  assert.equal(await dispatch('ambient-slot',-11),true);
  assert.equal(await dispatch('ambient-slot',-11),false);
  assert.equal(await dispatch('ambient-slot',-12),true);
  assert.equal(await dispatch('public-slot',-11),true);
  const groupNow=Date.parse('2026-12-05T03:13:00Z');
  assert.equal(await dispatch('group-note-seed',-11,groupNow),true);
  assert.match((await dispatch('group-note-read',-11,groupNow+1000))[0],/45 current public documentation pages/);
  assert.deepEqual(await dispatch('group-note-read',-12,groupNow+1000),[]);
  assert.deepEqual(await dispatch('group-note-read',11,groupNow+1000),[]);
  console.log('Workerd D1 + SQLite DO: private memory and previously recorded group announcement passed');
} finally { await mf.dispose(); }
