// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {CommunityFAQ,communityQuestion} from './guard-community.mjs';
const group='-1003369828096',bot='9246346321';
function f(){
  let now=4_000_000,ready=true,result='ok';
  const db=new DatabaseSync(':memory:'),disk=storage(db),calls=[];
  const open=()=>new CommunityFAQ(disk,{group,bot,clock:()=>now,allowed:async()=>ready,
    call:async(method,body)=>{calls.push({method,body});return {kind:result,value:{chat:{id:Number(group)},from:{id:Number(bot)},message_id:1300+calls.length}};}});
  const msg=(text='What are Omni Vaults?',id=1,user=20,extra={})=>({update_id:id,message:{message_id:id,from:{id:user,is_bot:false},
    chat:{id:Number(group),type:'supergroup'},date:now,text,...extra}});
  return {db,open,calls,msg,now:()=>now,advance:(s)=>{now+=s},setReady:v=>{ready=v},setResult:v=>{result=v}};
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
