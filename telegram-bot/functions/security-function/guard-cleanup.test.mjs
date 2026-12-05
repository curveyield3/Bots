import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createChallenge} from './captcha.mjs';
import {GuardStore} from './guard-store.mjs';
import {makeCleanupTransport,runGuardAlarm} from './guard-cleanup.mjs';
import {storage} from './guard-adapter.test.mjs';

const now=4_000_000, group='-1001234567890', user='42', token='abcdefghijklmnopqrstuvwxyzABC123';
const value={token,group,user,now};
function prepare(store, verify=true) {
  store.enroll(createChallenge({...value,mode:'direct',restrictionRef:'fixture-only'}));
  store.apply({...value,kind:'sent',chat:user,message:'23'},'private');
  store.apply({...value,kind:'sent',chat:group,message:'22'},'group');
  if(verify)store.apply({...value,kind:'answer',correct:true},'answer');
}
test('runner handles expiry and only claims deletion; no restriction or removal transport',async()=>{
  const db=new DatabaseSync(':memory:'), store=new GuardStore(storage(db));
  prepare(store,false);
  const calls=[], transport=makeCleanupTransport(async(method,params)=>{
    calls.push([method,params]);return {ok:true,result:true};
  });
  await runGuardAlarm(store,{group,clock:()=>now+300,transport});
  assert.deepEqual(calls.map(x=>x[0]),['deleteMessage','deleteMessage']);
  assert.deepEqual(new Set(calls.map(x=>x[1].message_id)),new Set([22,23]));
  assert.equal(store.pending(now+300).length,1);
  assert.equal(store.pending(now+300)[0].payload.job.action,'remove-with-rejoin');
  db.close();
});
test('lease blocks a concurrent attempt; expired lease cannot settle a reissued job',()=>{
  const db=new DatabaseSync(':memory:'), store=new GuardStore(storage(db));prepare(store);
  const first=store.claim(now,true), second=store.claim(now,true);
  assert.notEqual(first.id,second.id);
  assert.equal(store.claim(now+29,true),null);
  const next=store.claim(now+30,true);
  assert.equal(next.id,first.id);assert.notEqual(next.lease,first.lease);
  assert.equal(store.settle(first.id,first.lease,now+31,{kind:'done'}),false);
  assert.equal(store.settle(next.id,next.lease,now+31,{kind:'done'}),true);
  db.close();
});
test('rate-limited deletion retries independently after Telegram delay and then settles if absent',async()=>{
  const db=new DatabaseSync(':memory:'), store=new GuardStore(storage(db));prepare(store);
  const count=new Map();
  const transport=makeCleanupTransport(async(_,p)=>{
    const n=(count.get(p.message_id)??0)+1;count.set(p.message_id,n);
    if(p.message_id===22)return n===1?{ok:false,error_code:429,parameters:{retry_after:60}}:
      {ok:false,error_code:400,description:'Bad Request: message to delete not found'};
    return {ok:true,result:true};
  });
  assert.equal(await runGuardAlarm(store,{group,clock:()=>now,transport}),now+60);
  await runGuardAlarm(store,{group,clock:()=>now+59,transport});
  assert.equal(count.get(22),1);assert.equal(count.get(23),1);
  await runGuardAlarm(store,{group,clock:()=>now+60,transport});
  await runGuardAlarm(store,{group,clock:()=>now+61,transport});
  assert.equal(count.get(22),2);assert.equal(count.get(23),1);
  db.close();
});
test('never sends a request for an unrelated chat, message or action; timeout is bounded',async()=>{
  const j={action:'delete-message',group,user,chat:user,message:'23'};
  let calls=0;
  const fn=makeCleanupTransport(async()=>{calls++;return new Promise(()=>{});},10);
  assert.equal((await fn({...j,chat:'43'},group)).kind,'blocked');
  assert.equal((await fn({...j,action:'ban'},group)).kind,'blocked');
  assert.equal((await fn(j,group)).kind,'retry');
  assert.equal(calls,1);
});
test('no transport holds cleanup, and both records and terminal payloads have retention bounds',async()=>{
  const db=new DatabaseSync(':memory:'), store=new GuardStore(storage(db));prepare(store);
  assert.equal(await runGuardAlarm(store,{group,clock:()=>now}),now+2*86400);
  assert.equal(store.pending(now).length,3);
  store.prune(now+2*86400+300);
  assert.equal(store.pending(now+2*86400+300).length,0);
  assert.equal(store.nextWake(true),null);
  db.close();
});
test('schema upgrades keep legacy cleanup actions claimable',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec("CREATE TABLE work(id TEXT PRIMARY KEY,due INTEGER NOT NULL,payload TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'queued')");
  db.prepare('INSERT INTO work(id,due,payload) VALUES(?,?,?)').run(
    'action:token:delete-message:42:23',now,JSON.stringify({type:'telegram-action',job:{action:'delete-message'}}));
  const store=new GuardStore(storage(db));
  assert.equal(store.claim(now,true).payload.job.action,'delete-message');
  db.close();
});
