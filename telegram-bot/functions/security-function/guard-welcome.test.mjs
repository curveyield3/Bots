// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {GuardWelcome} from './guard-welcome.mjs';
import {questions,reserveWelcomeQuestion} from './guard-welcome-questions.mjs';

const group='-1001234567890', bot='7654321', user='42', now=4_000_000;
function fixture({enabled=true, room=88, access=true}={}){
  const db=new DatabaseSync(':memory:'), disk=storage(db), calls=[];
  let time=now,next=900;
  const config={group,bot,enabled,clock:()=>time,readAccess:async()=>access,call:async(method,body)=>{
    calls.push({method,body});
    return {kind:'ok',value:method==='deleteMessage'?true:{from:{id:Number(bot)},chat:{id:Number(group)},message_id:++next,date:time,message_thread_id:room}};
  }};
  const challenge={status:'passed',group,user,token:'t'.repeat(24),joinId:'114',mode:'direct',startedAt:now-10};
  const receipt={kind:'done',group,user,token:challenge.token,memberSession:challenge.joinId,action:'restore-owned-restriction',at:now};
  function message(text,{id=21,actor=user,reply,thread=room,at=time,chat=group,isBot=false,...rest}={}){
    return {message:{chat:{id:Number(chat),type:'supergroup'},from:{id:Number(actor),is_bot:isBot},
      message_id:id,date:at,text,message_thread_id:thread,...rest,
      ...(reply?{reply_to_message:{message_id:reply,from:{id:Number(bot),is_bot:true}}}:{})}};
  }
  return {db,disk,calls,config,challenge,receipt,message,clock:t=>time=t,open:()=>new GuardWelcome(disk,config)};
}
test('216 unique renderings and a restart retains the last 100 exclusions plus 8 topics',()=>{
  const f=fixture();try{
    assert.equal(questions.length,216);
    assert.equal(new Set(questions.map(q=>q.text)).size,216);
    assert.equal(new Set(questions.map(q=>q.topic)).size,36);
    const all=[];
    for(let i=0;i<1000;i++){
      if(i%14===0)f.open();
      const q=f.disk.transactionSync(()=>reserveWelcomeQuestion(f.disk.sql));
      assert.ok(!all.slice(-100).some(p=>p.text===q.text));
      assert.ok(!all.slice(-8).some(p=>p.topic===q.topic));
      all.push(q);
    }
    assert.equal(f.disk.sql.exec('SELECT COUNT(*) AS n FROM guard_welcome_question').toArray()[0].n,216);
  }finally{f.db.close();}
});
test('only a trusted passed current challenge can queue once; stale/mismatched receipts or disabled feature never queue',async()=>{
  const f=fixture();try{
    const w=f.open();
    assert.equal(w.queue({...f.challenge,status:'failed'},f.receipt),false);
    assert.equal(w.queue(f.challenge,{...f.receipt,memberSession:'3'}),false);
    assert.equal(w.queue(f.challenge,{...f.receipt,at:now-301}),false);
    assert.equal(w.queue(f.challenge,{...f.receipt,action:'decline-join'}),false);
    assert.equal(w.queue(f.challenge,f.receipt),true);
    assert.equal(f.open().queue(f.challenge,f.receipt),false);
    await Promise.all([w.tick(),f.open().tick()]);
    assert.equal(f.calls.length,1);
    assert.match(f.calls[0].body.text,/\?$/u);
    assert.equal(w.nextWake(),now+600);
  }finally{f.db.close();}
});
test('unanswered welcome deletes only the bot message at 10 minutes and retains the question in history',async()=>{
  const f=fixture();try{
    const w=f.open();w.queue(f.challenge,f.receipt);await w.tick();
    f.clock(now+599);await f.open().tick();assert.equal(f.calls.length,1);
    f.clock(now+600);await f.open().tick();await f.open().tick();
    assert.deepEqual(f.calls.at(-1),{method:'deleteMessage',body:{chat_id:group,message_id:901}});
    assert.equal(f.calls.length,2);
    assert.equal(f.disk.sql.exec('SELECT COUNT(*) AS n FROM guard_welcome_question').toArray()[0].n,1);
  }finally{f.db.close();}
});
test('same member can answer without reply or tag; capped conversation survives restart',async()=>{
  const f=fixture();try{
    const w=f.open();w.queue(f.challenge,f.receipt);await w.tick();
    f.clock(now+17);
    const base='I’m new to DeFi and want to learn';
    for(const extra of [{actor:'47'},{thread:99},{chat:'-1001234567891'},{isBot:true},
      {reply:703},{entities:[{type:'mention',offset:0,length:3}]}]){
      assert.equal(w.observe(f.message(base,extra)),false);
    }
    assert.equal(w.observe(f.message('gm')),false);
    const m=f.message(base);
    assert.equal(w.observe(m),true);assert.equal(w.observe(m),false);
    await f.open().tick();
    assert.match(f.calls.at(-1).body.text,/Welcome to DeFi/);
    assert.equal(f.calls.at(-1).body.reply_parameters.message_id,21);
    f.clock(now+29);
    assert.equal(w.observe(f.message('How do vault shares work?',{id:22})),true);
    await f.open().tick();
    assert.match(f.calls.at(-1).body.text,/slice of the vault/);
    assert.equal(w.observe(f.message('How do shares work?',{id:23})),false);
    assert.equal(w.observe(f.message('got it, thanks',{id:24})),false);
    f.clock(now+42);
    assert.equal(w.observe(f.message('What about the withdrawal rules?',{id:25,reply:903})),true);
    await w.tick();
    assert.equal(w.observe(f.message('What about APY?',{id:26,reply:904})),false);
    f.clock(now+600);await w.tick();
    assert.equal(f.calls.length,4);
    assert.equal(f.calls.some(x=>x.method==='deleteMessage'),false);
  }finally{f.db.close();}
});
test('direct in-flight reply cancels cleanup and queues follow-up for the exact welcome',async()=>{
  const f=fixture();try{
    const call=f.config.call;
    let w;
    f.config.call=async(method,body)=>{
      if(method==='sendMessage'&&!body.reply_parameters)
        assert.equal(w.observe(f.message('I like stablecoins',{reply:901})),false);
      return call(method,body);
    };
    w=f.open();w.queue(f.challenge,f.receipt);await w.tick();await f.open().tick();
    assert.match(f.calls.at(-1).body.text,/Stablecoin yield/);
    f.clock(now+600);await w.tick();assert.equal(f.calls.length,2);
  }finally{f.db.close();}
});
test('ambiguous initial send is never retried and an unknown message is never deleted',async()=>{
  const f=fixture();try{
    let count=0;
    f.config.call=async()=>{count++;return {kind:'unknown'};};
    const w=f.open();w.queue(f.challenge,f.receipt);await w.tick();f.clock(now+600);await f.open().tick();
    assert.equal(count,1);
    assert.equal(f.disk.sql.exec('SELECT COUNT(*) AS n FROM guard_welcome_question').toArray()[0].n,1);
  }finally{f.db.close();}
});
test('disabled feature never posts; a member without restored access is skipped',async()=>{
  for(const options of [{enabled:false},{access:false}]){
    const f=fixture(options);try{const w=f.open();w.queue(f.challenge,f.receipt);await w.tick();assert.equal(f.calls.length,0);}finally{f.db.close();}
  }
});
test('topic replies to someone else do not count just because Telegram marks them as topic messages',async()=>{
  const f=fixture();try{
    const w=f.open();w.queue(f.challenge,f.receipt);await w.tick();
    const m=f.message('I’m new to DeFi',{reply_to_message:{message_id:222,from:{id:15},is_topic_message:true}});
    assert.equal(w.observe(m),false);
    f.clock(now+600);await w.tick();assert.equal(f.calls.at(-1).method,'deleteMessage');
  }finally{f.db.close();}
});
