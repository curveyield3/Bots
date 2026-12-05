import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {GuardStore} from './guard-store.mjs';
import {makeFixtureFlow} from './guard-flow.mjs';
import {makeCleanupTransport,runGuardAlarm} from './guard-cleanup.mjs';
import {handleTelegram} from './telegram-ingress.mjs';
import {storage} from './guard-adapter.test.mjs';
import './guard-cleanup.test.mjs';

const group='-1001234567890', user='42';
const actor=id=>({id:Number(id),is_bot:false});
const shadowSecret='x'.repeat(32);
function fixture({restrictionDenied=false,wrongDestination=false}={}) {
  let now=4_000_000, sequence=500, store;
  const db=new DatabaseSync(':memory:');store=new GuardStore(storage(db));
  const prompts=new Map(), deletes=[];
  const receipt=new Map();
  const groupChat={id:Number(group),type:'supergroup'};
  const flow=()=>makeFixtureFlow(store,{group,botName:'CurveYieldGuardFixtureBot',clock:()=>now,
    call:async(method,body,key)=>{
      if(receipt.has(key))return receipt.get(key);
      let result;
      if(method==='fixtureRestrict'){
        assert.equal(body.chat_id,group);
        result=restrictionDenied?{ok:false,error_code:403}:{ok:true,ref:'fixture:verified'};
      }else{
        assert.equal(method,'sendMessage');
        const id=++sequence;
        prompts.set(String(id),body);
        result={ok:true,result:{chat:{id:Number(wrongDestination?'99':body.chat_id)},message_id:id}};
      }
      receipt.set(key,result);return result;
    }});
  const transport=makeCleanupTransport(async(method,body)=>{
    assert.equal(method,'deleteMessage');deletes.push([body.chat_id,body.message_id]);return {ok:true,result:true};
  });
  const run=()=>runGuardAlarm(store,{group,clock:()=>now,transport,flow:flow()});
  const deliver=async u=>{
    const res=await handleTelegram(new Request('https://guard.example/telegram/guard',{method:'POST',
      headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':shadowSecret},body:JSON.stringify(u)}),
      {GUARD_INGRESS:'shadow',GUARD_WEBHOOK_SECRET:shadowSecret,GUARD_GROUP_ID:group,
       GUARD_CHATS:{getByName:()=>({ingest:(...args)=>store.ingest(...args)})}},now);
    assert.equal(res.status,204);await run();
  };
  const join=(id=1,type='member')=>deliver({update_id:id,chat_member:{chat:groupChat,date:now,
    old_chat_member:{user:actor(user),status:type==='left'?'member':'left'},
    new_chat_member:{user:actor(user),status:type}}});
  const open=(token,id=2,member=user)=>deliver({update_id:id,message:{chat:{id:Number(member),type:'private'},
    from:actor(member),message_id:81,text:'/start guard_'+token}});
  const answer=(token,index,prompt,id=3,member=user,cb=String(id))=>deliver({update_id:id,callback_query:{
    data:'g:'+token+':'+index,from:actor(member),id:cb,message:{message_id:Number(prompt),chat:{type:'private',id:Number(member)}}}});
  return {db,prompts,deletes,join,open,answer,run,advance:n=>{now+=n;},current:()=>store.memberChallenge(group,user),
    held:()=>store.pending(now).map(x=>x.payload.job?.action).filter(Boolean),restart:()=>{store=new GuardStore(storage(db));}};
}
test('authenticated join, persisted prompts, bound answer and exact cleanup end to end',async()=>{
  const f=fixture();await f.join();await f.join();
  let s=f.current();const originalToken=s.token;
  assert.equal(f.prompts.size,1);
  assert.match([...f.prompts.values()][0].reply_markup.inline_keyboard[0][0].url,new RegExp(originalToken+'$'));
  await f.open(originalToken,2,'77');assert.equal(f.prompts.size,1);
  f.restart();await f.open(originalToken,4);await f.open(originalToken,5);
  assert.equal(f.prompts.size,2);
  s=f.current();const id=s.messages.find(m=>m.chat===user).message;
  await f.answer(originalToken,s.puzzle.slot,id,6,'77');
  await f.answer(originalToken,s.puzzle.slot,999,7);
  assert.equal(f.current().remaining,3);
  await f.answer(originalToken,s.puzzle.slot,id,8);
  await f.answer(originalToken,s.puzzle.slot,id,9);
  assert.equal(f.current().status,'passed');
  assert.equal(Object.hasOwn(f.current(),'puzzle'),false);
  assert.deepEqual(f.deletes.sort(),[[group,501],[user,502]].sort());
  assert.deepEqual(f.held(),['restore-owned-restriction']);f.db.close();
});
test('wrong retries count once per callback; third distinct failure queues rejoin-allowed removal',async()=>{
  const f=fixture();await f.join();let s=f.current();await f.open(s.token);
  s=f.current();const id=s.messages.find(m=>m.chat===user).message, bad=(s.puzzle.slot+1)%8;
  await f.answer(s.token,bad,id,3,user,'100');
  await f.answer(s.token,bad,id,4,user,'100');
  assert.equal(f.current().remaining,2);
  await f.answer(s.token,bad,id,5,user,'101');await f.answer(s.token,bad,id,6,user,'102');
  assert.equal(f.current().status,'failed');
  assert.equal(f.deletes.length,2);assert.deepEqual(f.held(),['remove-with-rejoin']);f.db.close();
});
test('leaving or timing out cleans up without using a stale prompt',async()=>{
  const f=fixture();await f.join();const s=f.current();
  await f.join(8,'left');assert.equal(f.current().status,'left');
  assert.equal(f.deletes.length,1);assert.deepEqual(f.held(),[]);
  await f.open(s.token,9);assert.equal(f.prompts.size,1);f.db.close();
  const t=fixture();await t.join();const challenge=t.current();t.advance(300);
  await t.open(challenge.token,2);assert.equal(t.current().status,'expired');
  assert.equal(t.deletes.length,1);assert.deepEqual(t.held(),['remove-with-rejoin']);t.db.close();
});
test('failed permissions or incorrect transport destination cannot create an actionable prompt',async()=>{
  const f=fixture({restrictionDenied:true});await f.join();
  assert.equal(f.current(),null);assert.equal(f.prompts.size,0);f.db.close();
  const m=fixture({wrongDestination:true});await m.join();assert.deepEqual(m.current().messages,[]);m.db.close();
});
