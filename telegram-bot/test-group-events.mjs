import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {curatedGroupScope,recordCuratedGroupEvent,currentCuratedGroupEvents,purgeExpiredCuratedGroupEvents} from './src/group-events.js';
const now=Date.parse('2026-12-05T03:13:00Z');
const socket=new DatabaseSync(':memory:',{enableForeignKeyConstraints:true});
socket.exec(readFileSync('migrations/0001_private_memory.sql','utf8'));
const db={
  prepare(sql){const st=socket.prepare(sql);return {bind:(...v)=>({run:()=>st.run(...v),all:()=>({results:st.all(...v)})})};},
  async batch(stmts){socket.exec('BEGIN');try{const r=stmts.map(s=>s.run());socket.exec('COMMIT');return r;}catch(e){socket.exec('ROLLBACK');throw e;}},
};
const env={TEST_GROUP_ID:'-10',TELEGRAM_WEBHOOK_SECRET:'x9'.repeat(32)};
const group=await curatedGroupScope(env,{chat:{type:'group',id:-10}});
const other=await curatedGroupScope(env,{chat:{type:'group',id:-12}});
const dm=await curatedGroupScope(env,{chat:{type:'private',id:10},from:{id:10}});
assert.equal(other,null);
assert.equal(dm,null);
assert.deepEqual(await currentCuratedGroupEvents(db,group,now),[]);
assert.equal(await recordCuratedGroupEvent(db,group,'untrusted user chat',now),false);
assert.equal(await recordCuratedGroupEvent(db,group,'knowledge-preview-20261205',now),true);
assert.equal(await recordCuratedGroupEvent(db,group,'knowledge-preview-20261205',now+1000),true);
assert.match((await currentCuratedGroupEvents(db,group,now+2000))[0],/45 current public documentation pages/);
assert.equal(socket.prepare('SELECT count(*) AS n FROM group_events').get().n,1);
assert.deepEqual(await currentCuratedGroupEvents(db,other,now),[]);
assert.deepEqual(await currentCuratedGroupEvents(db,dm,now),[]);
assert.deepEqual(await currentCuratedGroupEvents(db,{...group,kind:'private_dm'},now),[]);
assert.deepEqual(await currentCuratedGroupEvents(db,group,now+86400000),[]);
await purgeExpiredCuratedGroupEvents(db,now+86400000);
assert.equal(socket.prepare('SELECT count(*) AS n FROM group_events').get().n,0);
console.log('curated group events: real announcement registry, dedupe, group isolation, no arbitrary message storage and expiry passed');
