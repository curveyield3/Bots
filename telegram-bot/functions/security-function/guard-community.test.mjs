// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {CommunityFAQ,communityQuestion} from './guard-community.mjs';
const group='-1003369828096',bot='9246346321';
function f({schedule=false}={}){
  let now=4_000_000,ready=true,result='ok';
  const db=new DatabaseSync(':memory:'),disk=storage(db),calls=[],alarms=[]; disk.setAlarm=async at=>alarms.push(at);
  const open=()=>new CommunityFAQ(disk,{group,bot,clock:()=>now,allowed:async()=>ready,schedule,delay:()=>360,
    call:async(method,body)=>{calls.push({method,body});return {kind:result,value:{chat:{id:Number(group)},from:{id:Number(bot)},message_id:1300+calls.length}};}});
  const msg=(text='What are Omni Vaults?',id=1,user=20,extra={})=>({update_id:id,message:{message_id:id,from:{id:user,is_bot:false},
    chat:{id:Number(group),type:'supergroup'},date:now,text,...extra}});
  return {db,open,calls,alarms,msg,now:()=>now,advance:(s)=>{now+=s},setReady:v=>{ready=v},setResult:v=>{result=v}};
}
test('responds to supported untagged DAO questions, preserves the exact topic and reply',async()=>{
  const k=f();try{
    assert.equal(await k.open().observe(k.msg('What are Omni Vaults?',1,20,{message_thread_id:15})),true);
    assert.deepEqual(k.calls[0].body.reply_parameters,{message_id:1,allow_sending_without_reply:false});
    assert.equal(k.calls[0].body.message_thread_id,15);
    assert.match(k.calls[0].body.text,/without writing code/);
  }finally{k.db.close()}
});
test('scope, bot copy, risky content, and someone else’s conversation are excluded',()=>{
  const k=f();try{
    const opts={now:k.now(),group,bot};
    for(const q of [
      k.msg('gm'),k.msg('What are Omni Vaults? dm me'),
      k.msg('What are Omni Vaults?',1,20,{entities:[{type:'blockquote'}]}),
      k.msg('What are Omni Vaults?',1,20,{chat:{id:-10012345678,type:'supergroup'}}),
      k.msg('What are Omni Vaults?',1,20,{from:{id:20,is_bot:true}}),
      k.msg('@someperson what are Omni Vaults?'),
      k.msg('What are Omni Vaults?',1,20,{reply_to_message:{from:{id:99}}}),
      k.msg('What are Omni Vaults?',1,20,{date:k.now()-120})
    ])assert.equal(communityQuestion(q,opts),null);
  }finally{k.db.close()}
});
test('reserves before send; no duplicates across restart or ambiguous delivery',async()=>{
  const k=f();try{
    k.setReady(false);
    assert.equal(await k.open().observe(k.msg()),false);
    k.setReady(true);k.setResult('unknown');
    const out=await Promise.all([k.open().observe(k.msg()),k.open().observe(k.msg())]);
    assert.deepEqual(out,[false,false]);assert.equal(k.calls.length,1);
    k.advance(1900);k.setResult('ok');
    assert.equal(await k.open().observe(k.msg()),false);assert.equal(k.calls.length,1);
  }finally{k.db.close()}
});
test('enforces group, member, and answer cooldowns',async()=>{
  const k=f();try{
    let q=k.open();
    assert.equal(await q.observe(k.msg()),true);
    assert.equal(await q.observe(k.msg('What is BoostHub?',2,21)),false);
    k.advance(95);
    assert.equal(await q.observe(k.msg('What is BoostHub?',3,20)),false);
    assert.equal(await q.observe(k.msg('What are Omni Vaults?',4,21)),false);
    assert.equal(await q.observe(k.msg('What is BoostHub?',5,21)),true);
    k.advance(1800);
    assert.equal(await q.observe(k.msg('What are Omni Vaults?',6,22)),true);
  }finally{k.db.close()}
});
test('untagged question waits across restart and answers only after deadline',async()=>{
  const k=f({schedule:true});try{
    assert.equal(await k.open().observe(k.msg()),false);
    assert.deepEqual(k.alarms,[(k.now()+360)*1000]);
    k.advance(359); await k.open().alarm(); assert.equal(k.calls.length,0);
    k.advance(1); await k.open().alarm(); assert.equal(k.calls.length,1);
    await k.open().alarm(); assert.equal(k.calls.length,1);
  }finally{k.db.close()}
});
test('a different human can answer in the same thread and cancel the scheduled bot response',async()=>{
  const k=f({schedule:true});try{
    const q=k.msg('What are Omni Vaults?',1,20,{message_thread_id:15});
    await k.open().observe(q);
    const reply_to_message={message_id:1,from:{id:20}};
    await k.open().observe(k.msg('It lets people build a vault without code.',2,20,{message_thread_id:15,reply_to_message}));
    await k.open().observe(k.msg('It lets people build a vault without code.',3,21,{message_thread_id:16,reply_to_message}));
    await k.open().observe(k.msg('It lets people build a vault without code.',4,21,{message_thread_id:15,reply_to_message}));
    k.advance(360); await k.open().alarm(); assert.equal(k.calls.length,0);
  }finally{k.db.close()}
});
test('an explicit @mention skips the timer, but wrong scope and stale alarms do not send',async()=>{
  const k=f({schedule:true});try{
    assert.equal(await k.open().observe(k.msg('@YABADABOBOT What are Omni Vaults?')),true);
    assert.equal(k.calls.length,1);assert.equal(k.alarms.length,0);
    await k.open().observe(k.msg('What is BoostHub?',2,30));
    k.advance(500);await k.open().alarm();assert.equal(k.calls.length,1);
  }finally{k.db.close()}
});
test('source-backed documentation survives a restart and does not answer passing mentions',async()=>{
  const k=f({schedule:true});try{
    const statement=k.msg('I saw some discussion about market creator fees',1,20);
    await k.open().observe(statement); assert.equal(k.alarms.length,0);
    await k.open().observe(k.msg('Can someone explain market creator fees?',2,20));
    assert.equal(k.calls.length,0); assert.equal(k.alarms.length,1);
    k.advance(360); await k.open().alarm();
    assert.match(k.calls[0].body.text,/docs\.curveyield\.com\/curveyield-markets\/market-creator-fees/);
  }finally{k.db.close()}
});
test('real direct social replies still work after the one-time intro window',async()=>{
  const k=f({schedule:true});try{
    const oldBotMessage={from:{id:Number(bot),is_bot:true},date:k.now()-7200,message_id:14};
    assert.equal(await k.open().observe(k.msg('hey welcome',19,20,{reply_to_message:oldBotMessage})),true);
    assert.equal(k.calls.length,1);
    assert.match(k.calls[0].body.text,/I’m here/);
    assert.equal(k.calls[0].body.reply_parameters.message_id,19);
    assert.equal(k.alarms.length,0);
    assert.equal(await k.open().observe(k.msg('hey welcome',20,22)),false);
    assert.equal(await k.open().observe(k.msg('hey welcome',21,22,{reply_to_message:{from:{id:3}}})),false);
  }finally{k.db.close()}
});
test('direct unknown questions get an honest fallback, never an invented protocol fact',async()=>{
  const k=f({schedule:true});try{
    assert.equal(await k.open().observe(k.msg('@YABADABOBOT What is live APY today?',19,20)),true);
    assert.match(k.calls[0].body.text,/don’t have a verified answer/);
  }finally{k.db.close()}
});
test('same-group anonymous administrator posts engage but outside channels and forwards do not',async()=>{
  const k=f({schedule:true});try{
    const role={from:{id:1087968824,is_bot:true},sender_chat:{id:Number(group),type:'supergroup'}};
    const post='i came here for the lulz and the mad defi strats - i need to max my yields';
    for(const more of [{sender_chat:{id:-100555,type:'channel'}},{is_automatic_forward:true},{forward_origin:{type:'channel'}}]){
      await k.open().observe(k.msg(post,1,20,{...role,...more}));
      assert.equal(k.alarms.length,0);
    }
    await k.open().observe(k.msg(post,15,20,role));assert.equal(k.alarms.length,1);
    k.advance(360);await k.open().alarm();
    assert.equal(k.calls[0].body.reply_parameters.message_id,15);
    assert.match(k.calls[0].body.text,/stablecoin yield/);
  }finally{k.db.close()}
});
