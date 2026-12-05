import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createChallenge} from './captcha.mjs';
import {GuardStore} from './guard-store.mjs';
import {handleTelegram, normalizeUpdate} from './telegram-ingress.mjs';

const now=4000000, group='-1001234567890', user='42', u={id:42,is_bot:false};
const example={update_id:123,chat_member:{chat:{id:Number(group),type:'supergroup'},date:now,
  old_chat_member:{user:u,status:'left'},new_chat_member:{user:u,status:'member'}}};
const token='abcdefghijklmnopqrstuvwxyzABC123';
const callback={update_id:88,callback_query:{id:'123456',from:u,data:'g:'+token+':3',
  message:{message_id:51,chat:{id:42,type:'private'}}}};
export function storage(db) {
  return {
    transactionSync(fn) {
      db.exec('BEGIN');
      try { const out=fn();db.exec('COMMIT');return out; }
      catch(e) {db.exec('ROLLBACK');throw e;}
    },
    sql:{exec(q,...args){
      const stmt=db.prepare(q);
      if(/^\s*(SELECT|PRAGMA)/i.test(q))return {toArray:()=>stmt.all(...args)};
      const res=stmt.run(...args);return {rowsWritten:Number(res.changes)};
    }}
  };
}
test('direct join normalization ignores wrong groups, bots, stale and privileged joins',()=>{
  assert.equal(normalizeUpdate(example,group,now).kind,'direct-join');
  assert.equal(normalizeUpdate(example,'-999',now),null);
  assert.equal(normalizeUpdate(example,group,now+300),null);
  const admin=structuredClone(example);admin.chat_member.new_chat_member.status='administrator';
  assert.equal(normalizeUpdate(admin,group,now),null);
  const bot=structuredClone(example);bot.chat_member.new_chat_member.user.is_bot=true;
  assert.equal(normalizeUpdate(bot,group,now),null);
});
test('private callback stores selection but cannot declare itself correct',()=>{
  const clean=normalizeUpdate(callback,group,now);
  assert.equal(clean.choice,3);
  assert.equal(clean.user,user);
  assert.equal(Object.hasOwn(clean,'correct'),false);
  const wrong=structuredClone(callback);wrong.callback_query.message.chat.id=7;
  assert.equal(normalizeUpdate(wrong,group,now),null);
});
test('webhook requires configured secret, configured group and shadow mode',async()=>{
  let intake=0;
  const env={GUARD_INGRESS:'shadow',GUARD_GROUP_ID:group,GUARD_WEBHOOK_SECRET:'a'.repeat(32),GUARD_CHATS:{
    getByName(g){assert.equal(g,group);return {ingest(){intake++;}};}
  }};
  const req=(secret,body=example)=>new Request('https://guard.example/telegram/guard',{method:'POST',
    headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify(body)});
  assert.equal((await handleTelegram(req('b'.repeat(32)),env,now)).status,401);
  assert.equal((await handleTelegram(req('a'.repeat(32)),{...env,GUARD_INGRESS:'live'},now)).status,503);
  assert.equal((await handleTelegram(req('a'.repeat(32),{...example,padding:'0'.repeat(65536)}),env,now)).status,400);
  assert.equal((await handleTelegram(req('a'.repeat(32)),env,now)).status,204);
  assert.equal(intake,1);
});
test('receipt and outbox deduplicate after store recreation',()=>{
  const db=new DatabaseSync(':memory:');const s=new GuardStore(storage(db));
  const event=normalizeUpdate(example,group,now);
  assert.equal(s.ingest(event,now),true);
  assert.equal(new GuardStore(storage(db)).ingest(event,now+1),false);
  assert.equal(s.pending(now).length,1);db.close();
});
test('state and cleanup jobs survive recreation; duplicate answer queues no second job',()=>{
  const db=new DatabaseSync(':memory:');let s=new GuardStore(storage(db));
  const state=createChallenge({token,group,user,now,mode:'direct',restrictionRef:'owned-only'});
  assert.equal(s.enroll(state),true);assert.equal(s.enroll(state),false);
  assert.equal(s.apply({token,group,user,now,kind:'sent',chat:user,message:'12'},'prompt:12'),'pending');
  s=new GuardStore(storage(db));
  const answer={token,group,user,now:now+8,kind:'answer',correct:true};
  assert.equal(s.apply(answer,'trusted-answer:51'),'passed');
  assert.equal(s.apply(answer,'trusted-answer:51'),'duplicate');
  assert.deepEqual(s.pending(now+301).map(x=>x.payload.job.action),['delete-message','restore-owned-restriction']);
  db.close();
});
test('receipt and work are rolled back together when enqueue fails',()=>{
  const db=new DatabaseSync(':memory:');const s=new GuardStore(storage(db));
  db.exec("CREATE TRIGGER fail_job BEFORE INSERT ON work BEGIN SELECT RAISE(ABORT,'queue failure'); END");
  const e=normalizeUpdate(example,group,now);
  assert.throws(()=>s.ingest(e,now),/queue failure/);
  db.exec('DROP TRIGGER fail_job');
  assert.equal(s.ingest(e,now),true);db.close();
});
