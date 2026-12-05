import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {normalizeModeration,evaluateModeration,assessFixtureEscalation} from './guard-moderation.mjs';
import {handleTelegram} from './telegram-ingress.mjs';
import {GuardStore} from './guard-store.mjs';
import {runGuardAlarm} from './guard-cleanup.mjs';
import {storage} from './guard-adapter.test.mjs';
import './guard-member.test.mjs';

const group='-1001234567890', actor='42', now=4_000_000, secret='a'.repeat(32), day=86400;
function fixture(i,kind='message',body={text:'Example message.'}){
  return {update_id:i,[kind]:{from:{id:42,is_bot:false},chat:{type:'supergroup',id:Number(group)},
    message_id:i,date:now,edit_date:now+1,...body}};
}
const evidence=(e,k,extra={})=>({group,user:actor,message:e.message,revision:e.revision,observedAt:now,role:'member',
  verifiedFacts:k,...extra});
test('normalize message, edit and caption without keeping raw text or URLs',async()=>{
  const m=await normalizeModeration(fixture(1),group,now,secret);
  const c=await normalizeModeration(fixture(2,'edited_message',{caption:'Promote example',
    caption_entities:[{type:'text_link',offset:0,length:7,url:'https://example.invalid'}]}),group,now+1,secret);
  assert.equal(m.surface,'text');assert.equal(c.surface,'caption');assert.equal(c.edited,true);
  assert.doesNotMatch(JSON.stringify(c),/Promote example|example\.invalid/);
  const changed=await normalizeModeration(fixture(2,'edited_message',{caption:'Promote example',
    caption_entities:[{type:'text_link',offset:0,length:7,url:'https://other.invalid'}]}),group,now+1,secret);
  assert.notEqual(c.revision,changed.revision);
});
test('reject anonymous/channel senders, wrong group and stale original or edit',async()=>{
  for(const item of [fixture(1,'message',{sender_chat:{id:Number(group)}}),fixture(1,'edited_message',{edit_date:now-300}),
    fixture(1,'message',{date:now-300}),fixture(1,'message',{chat:{id:-100,type:'supergroup'}})])
    assert.equal(await normalizeModeration(item,group,now,secret),null);
});
test('hard evidence yields immediate bans; weak evidence, admins and stale revision do not',async()=>{
  const e=await normalizeModeration(fixture(1),group,now,secret);
  for(const k of ['admin-impersonation','unauthorized-support','known-scam'])
    assert.deepEqual(evaluateModeration(e,evidence(e,[k]),null,now).actions,['delete','ban']);
  assert.deepEqual(evaluateModeration(e,evidence(e,[],{reviewCandidate:true}),null,now).actions,['review']);
  for(const x of [{role:'administrator'},{user:'9'},{revision:'other'},{observedAt:now-16}])
    assert.deepEqual(evaluateModeration(e,evidence(e,['admin-impersonation'],x),null,now).actions,[]);
});
test('DM asks distinguish relationships; independently verified promotion still mutes',async()=>{
  const e=await normalizeModeration(fixture(1),group,now,secret);
  for(const [relationship,outcome] of [['established',[]],['unknown',['review']],['verified-absent',['delete','ban']]])
    assert.deepEqual(evaluateModeration(e,evidence(e,['dm-solicitation'],{relationship}),null,now).actions,outcome);
  assert.deepEqual(evaluateModeration(e,evidence(e,['dm-solicitation','external-promotion']),null,now).actions,['delete','mute']);
  assert.deepEqual(evaluateModeration(e,evidence(e,['external-promotion']),null,now).actions,['delete','mute']);
  assert.deepEqual(evaluateModeration(e,evidence(e,['neutral-comparison']),null,now).actions,[]);
});
test('six distinct posts can trigger flood; edits and duplicated deliveries do not count',async()=>{
  const db=new DatabaseSync(':memory:'),store=new GuardStore(storage(db));
  for(let i=1;i<=6;i++){
    const e=await normalizeModeration(fixture(i),group,now,secret);
    const f=evidence(e,[]);
    assert.deepEqual(store.observeModeration(e,f,now).actions,i===6?['delete','mute']:[]);
    assert.equal(store.observeModeration(e,f,now),null);
  }
  const edit=await normalizeModeration(fixture(7,'edited_message'),group,now+1,secret);
  assert.deepEqual(store.observeModeration(edit,evidence(edit,[]),now+1).actions,[]);
  assert.equal(store.pending(now).length,0);db.close();
});
test('escalation counts only applied distinct receipts; no extension to cross-group or CAPTCHA',()=>{
  const scope={chat:group,actor,now};
  const m=(id,days=0)=>({chat:group,actor,id,kind:'disciplinary-mute',status:'applied',appliedAt:now-days*day});
  const weekly=[m('a',6),m('b',1)], monthly=[m('a',29),m('b',15),m('c',9),m('d',8)];
  assert.deepEqual(assessFixtureEscalation(weekly,m('c'),scope).actions,['ban']);
  assert.deepEqual(assessFixtureEscalation(monthly,m('e'),scope).actions,['ban']);
  for(const receipt of [m('a'),{...m('c'),status:'queued'},{...m('c'),kind:'captcha'},{...m('c'),chat:'-123'}])
    assert.deepEqual(assessFixtureEscalation(weekly,receipt,scope).actions,[]);
});
test('fixture webhook through durable alarm stores proposals without executing them',async()=>{
  const db=new DatabaseSync(':memory:'),store=new GuardStore(storage(db));
  const req=()=>new Request('https://guard.fixture/telegram/guard',{method:'POST',
    headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret},
    body:JSON.stringify(fixture(10,'edited_message',{caption:'Offer a banned promotion.'}))});
  const env={GUARD_INGRESS:'shadow',GUARD_GROUP_ID:group,GUARD_WEBHOOK_SECRET:secret,GUARD_FIXTURE_BOT:'MockGuardBot',
    GUARD_CLEANUP_FIXTURE:'enabled',GUARD_MODERATION_FIXTURE:'enabled',GUARD_TEST_TRANSPORT:{fetch(){}},
    GUARD_CHATS:{getByName:()=>({ingest:(...args)=>store.ingest(...args)})}};
  assert.equal((await handleTelegram(req(),{...env,GUARD_MODERATION_FIXTURE:'off'},now+1)).status,204);
  assert.equal(store.pending(now+1).length,0);
  assert.equal((await handleTelegram(req(),env,now+1)).status,204);
  const plans=[];
  await runGuardAlarm(store,{group,clock:()=>now+1,flow:async e=>{
    plans.push(store.observeModeration(e,evidence(e,['external-promotion']),now+1));
    return {kind:'done'};
  }});
  assert.equal(plans[0].mode,'fixture-proposal-only');assert.deepEqual(plans[0].actions,['delete','mute']);
  assert.equal(store.pending(now+1).length,0);db.close();
});
