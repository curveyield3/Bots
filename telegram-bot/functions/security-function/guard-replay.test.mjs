// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {GuardStore} from './guard-store.mjs';
import {extractFixtureEvidence} from './guard-evidence.mjs';
import {normalizeModeration,assessFixtureEscalation} from './guard-moderation.mjs';
import './guard-evidence.test.mjs';

const group='-1001234567890',now=4_000_000,secret='p'.repeat(32);
const destination='https://not-real.invalid/welcome';
const text='Click '+destination;
const policy={group,scamURLs:[destination]};
function msg(id,content,{message=70,editAt=null,date=now-3,user=42}={}){
  const kind=editAt===null?'message':'edited_message';
  return {update_id:id,[kind]:{chat:{id:Number(group),type:'supergroup'},from:{id:user,is_bot:false},
    message_id:message,date,edit_date:editAt,text:content}};
}
async function classify(update,at=now){
  const e=await normalizeModeration(update,group,at,secret);
  if(!e)return null;
  return extractFixtureEvidence(update,group,at,secret,{policy,role:{
    group,user:e.user,message:e.message,revision:e.revision,observedAt:at,value:'member'
  }});
}
async function replay(store,update,at=now){
  const r=await classify(update,at);
  return r?store.observeModeration(r.event,r.evidence,at):null;
}
const observations=db=>db.prepare('SELECT plan FROM moderation_observation ORDER BY rowid').all()
  .map(({plan})=>JSON.parse(plan));

test('full replay stores only sanitized proposals, never jobs; restart preserves deduplication',async()=>{
  const db=new DatabaseSync(':memory:');
  try{
    let guard=new GuardStore(storage(db));
    const original=msg(100,text);
    const neutralEdit=msg(101,'Resolved in public chat.',{editAt:now-2});
    assert.deepEqual((await replay(guard,original)).actions,['delete','ban']);
    guard=new GuardStore(storage(db));
    assert.equal(await replay(guard,original),null);
    assert.deepEqual((await replay(guard,neutralEdit)).actions,[]);
    assert.equal(await replay(guard,neutralEdit),null);
    assert.equal(await replay(guard,msg(240,text,{date:now-300,message:71})),null);
    assert.deepEqual(observations(db).map(p=>p.actions),[['delete','ban'],[]]);
    assert.ok(observations(db).every(p=>p.mode==='fixture-proposal-only'));
    for(const table of ['moderation_observation','moderation_head','moderation_flood','work']){
      const rows=db.prepare('SELECT * FROM '+table).all();
      assert.doesNotMatch(JSON.stringify(rows),/not-real|Resolved in public chat|Click https/);
    }
    assert.deepEqual(guard.pending(now),[]);
  }finally{db.close();}
});
test('reordered delivery cannot reopen older proposals, including same-second edits',async()=>{
  const db=new DatabaseSync(':memory:');
  try{
    let guard=new GuardStore(storage(db));
    const neutral=msg(104,'Resolved.',{editAt:now-1});
    assert.deepEqual((await replay(guard,neutral)).actions,[]);
    guard=new GuardStore(storage(db));
    assert.equal(await replay(guard,msg(100,text)),null);
    assert.equal(await replay(guard,msg(102,text,{editAt:now-2})),null);
    assert.equal(await replay(guard,msg(103,text,{editAt:now-1})),null);
    assert.deepEqual((await replay(guard,msg(105,text,{editAt:now-1}))).actions,['delete','ban']);
    assert.deepEqual((await replay(guard,msg(106,'Resolved.',{editAt:now-1}))).actions,[]);
    assert.deepEqual(observations(db).map(p=>p.actions),[[],['delete','ban'],[]]);
    const expiry=guard.nextWake();
    assert.ok(expiry>now);
    guard.prune(expiry-1);
    assert.equal(observations(db).length,3);
    guard.prune(expiry);
    assert.equal(guard.nextWake(),null);
    assert.deepEqual(observations(db),[]);
    assert.equal(db.prepare('SELECT * FROM moderation_head').all().length,0);
  }finally{db.close();}
});
test('a queued or overturned mute never supplies the final strike',()=>{
  const actor='42', scope={chat:group,actor,now};
  const mute=(id,age,status='applied')=>({id,chat:group,actor,
    kind:'disciplinary-mute',appliedAt:now-age,status});
  const applied=mute('third',10);
  const a=mute('first',250), b=mute('second',100);
  assert.deepEqual(assessFixtureEscalation([a,b],applied,scope).actions,['ban']);
  assert.deepEqual(assessFixtureEscalation([a,{...a,status:'overturned'},b],applied,scope).actions,[]);
  assert.deepEqual(assessFixtureEscalation([a,b],{...applied,status:'queued'},scope).actions,[]);
  assert.deepEqual(assessFixtureEscalation([a,b,{...applied,status:'overturned'}],applied,scope).actions,[]);
});
