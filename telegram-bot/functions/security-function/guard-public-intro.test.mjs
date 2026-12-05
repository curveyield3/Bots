// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {PublicIntro,publicIntro} from './guard-public-intro.mjs';
const now=4_000_000,group='-1003369828096',bot='9246346321';
function fixture(){
  const db=new DatabaseSync(':memory:'),disk=storage(db),calls=[];
  let next=100;
  const flags={ready:true,unknown:false};
  const open=()=>new PublicIntro(disk,{group,bot,clock:()=>now,allowed:async()=>flags.ready,
    call:async(method,body)=>{calls.push({method,body});return flags.unknown?{kind:'unknown'}:
      {kind:'ok',value:{chat:{id:Number(group)},from:{id:Number(bot)},message_id:++next,date:now}};}});
  const answer=(text,{from=4,reply=undefined,id=77,chat=group}={})=>({message:{
    from:{id:from,is_bot:false},chat:{type:'supergroup',id:Number(chat)},date:now,message_id:id,text,
    ...(reply?{reply_to_message:{message_id:reply,from:{id:Number(bot),is_bot:true}}}:{})}});
  return {db,flags,open,calls,answer};
}
test('only one public introduction; check scope across restarts',async()=>{
  const f=fixture();try{
    const x=await Promise.all([f.open().start(),f.open().start()]);
    assert.deepEqual(x.map(y=>y.status).sort(),['already-reserved','sent']);
    assert.deepEqual(f.calls,[{method:'sendMessage',body:{chat_id:group,text:publicIntro}}]);
  }finally{f.db.close();}
});
test('only genuine responses, with a short natural exchange and no impersonation',async()=>{
  const f=fixture();try{
    const p=f.open();await p.start();
    assert.equal(await p.observe(f.answer('new to DeFi')),false);
    assert.equal(await p.observe(f.answer('I’m new to DeFi',{reply:101})),true);
    assert.match(f.calls.at(-1).body.text,/Welcome to DeFi/);
    assert.equal(f.calls.at(-1).body.reply_parameters.message_id,77);
    assert.equal(await f.open().observe(f.answer('What are shares?',{id:78,from:7})),false);
    assert.equal(await p.observe(f.answer('What are shares?',{id:79})),true);
    assert.equal(await p.observe(f.answer('And shares?',{id:80})),false);
    assert.equal(await p.observe(f.answer('And withdrawals?',{id:81,chat:'-1001234567890'})),false);
    assert.equal(await p.observe(f.answer('And withdrawals?',{id:82})),true);
    assert.equal(await p.observe(f.answer('How about rewards?',{id:83,reply:104})),false);
    assert.equal(f.calls.length,4);
  }finally{f.db.close();}
});
test('no retry under ambiguous delivery and no sends before live readiness',async()=>{
  const f=fixture();try{
    f.flags.ready=false;assert.equal((await f.open().start()).status,'not-ready');
    assert.equal(f.calls.length,0);
    f.flags.ready=true;f.flags.unknown=true;
    assert.equal((await f.open().start()).status,'unconfirmed');
    assert.equal((await f.open().start()).status,'already-reserved');
    assert.equal(f.calls.length,1);
  }finally{f.db.close();}
});
