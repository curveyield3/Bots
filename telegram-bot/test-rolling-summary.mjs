import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { compileRollingSummary, saveRollingSummary, readRollingTopics, resolveTopicReference, purgeExpiredSummary } from './src/rolling-summary.js';

const now = 72000000;
const user = (content, timestamp) => ({ role:'user', content, timestamp });
const assistant = (content, timestamp) => ({ role:'assistant', content, timestamp });
const rows = [
  user('How does BoostHub work? My private canary is NOT-IN-DB', now-600), assistant('BoostHub overview', now-600),
  user('Does BoostHub have lockers?', now-500), assistant('Public docs describe them', now-500),
  user('What about Omni Vaults?', now-400), assistant('Different product', now-400),
  user('What are pool fees?', now-300), assistant('Read the DEX docs', now-300),
];
assert.equal(compileRollingSummary(rows.slice(0,6),now),null);
const summary = compileRollingSummary(rows, now);
assert.deepEqual(summary.topics, ['boosthub']);
assert.equal(summary.started, now-600);
assert.equal(summary.ended, now-500);
assert.equal(summary.expires, now-500+3600000);
assert.doesNotMatch(JSON.stringify(summary), /NOT-IN-DB|pool fees|Omni Vaults/);
assert.equal(compileRollingSummary(rows.map(x=>({...x,timestamp:x.timestamp-3600000})),now),null);
assert.equal(compileRollingSummary([rows[1],...rows.slice(1)],now),null);
assert.equal(resolveTopicReference('What about its lockers?',summary.topics),'BoostHub: What about its lockers?');
assert.equal(resolveTopicReference('What about its lockers?',['boosthub','sdcrv']),'What about its lockers?');
assert.equal(resolveTopicReference('Does Markets support creator fees?',summary.topics),'Does Markets support creator fees?');

const sql = new DatabaseSync(':memory:',{enableForeignKeyConstraints:true});
sql.exec(readFileSync(new URL('./migrations/0001_private_memory.sql', import.meta.url),'utf8'));
const db = {
  prepare(query) {
    const stmt = sql.prepare(query);
    return { bind: (...values) => ({
      run: () => stmt.run(...values),
      first: () => stmt.get(...values),
    }) };
  },
  async batch(statements) {
    sql.exec('BEGIN');
    try {
      for(const statement of statements) statement.run();
      sql.exec('COMMIT');
    } catch(error) { sql.exec('ROLLBACK'); throw error; }
  },
};
const group={kind:'private_test_group',scopeKey:'b'.repeat(64)};
const unrelatedGroup={kind:'private_test_group',scopeKey:'c'.repeat(64)};
const unrelatedDm={kind:'private_dm',scopeKey:group.scopeKey};
assert.equal(await saveRollingSummary(db,unrelatedDm,summary,now),false);
assert.equal(await saveRollingSummary(db,group,{...summary,text:'Injected private note'},now),false);
assert.equal(await saveRollingSummary(db,group,summary,now),true);
assert.deepEqual(await readRollingTopics(db,group,now),['boosthub']);
assert.deepEqual(await readRollingTopics(db,unrelatedGroup,now),[]);
assert.deepEqual(await readRollingTopics(db,unrelatedDm,now),[]);
assert.equal(sql.prepare("SELECT count(*) AS n FROM chat_summaries WHERE summary LIKE '%NOT-IN-DB%'").get().n,0);
const older={...summary,started:now-700,ended:now-699,expires:now-699+3600000,topics:['cydx'],text:'Earlier protocol topics: CYDx.'};
assert.equal(await saveRollingSummary(db,group,older,now),true);
assert.deepEqual(await readRollingTopics(db,group,now),['boosthub']);
assert.deepEqual(await readRollingTopics(db,group,summary.expires),[]);
await purgeExpiredSummary(db,group,summary.expires);
assert.equal(sql.prepare('SELECT count(*) AS n FROM chat_summaries').get().n,0);
console.log('rolling summary: minimum turns, no raw text, bounded scope, safe follow-ups, stale-write protection, and expiry passed');
