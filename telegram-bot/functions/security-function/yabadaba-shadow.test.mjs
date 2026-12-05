// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {handleYabadaba} from './yabadaba-shadow.mjs';
import {YabadabaServiceLedger} from './yabadaba-ledger.mjs';
import {storage} from './guard-adapter.test.mjs';

const now=4_000_000, group='-1001234567890', secret='v'.repeat(40),bot='81';
const ctx={chat:{id:Number(group),type:'supergroup'},date:now};
const update={update_id:101,my_chat_member:{...ctx,new_chat_member:{user:{id:Number(bot),is_bot:true},status:'member'}}};
function req(content,value=secret){
  return new Request('https://fixture.invalid/telegram/yabadaba',{method:'POST',headers:{'Content-Type':'application/json',
   'X-Telegram-Bot-Api-Secret-Token':value},body:JSON.stringify(content)});
}
function scenario(){
  const db=new DatabaseSync(':memory:'),ledger=new YabadabaServiceLedger(storage(db)),events=[];
  const env={YABADABA_MODE:'observe',YABADABA_GROUP_ID:group,YABADABA_BOT_ID:bot,YABADABA_WEBHOOK_SECRET:secret,
    YABADABA_OBSERVER:{getByName:key=>({observe:(e,at)=>{assert.equal(key,group);events.push(e);ledger.observe(e,at);}})}};
  const counters=()=>db.prepare('SELECT kind,total FROM service_counter ORDER BY kind').all().map(x=>[x.kind,x.total]);
  return {db,env,events,counters};
}
test('only configured mode and authenticated requests can record service updates',async()=>{
  const {db,env,events}=scenario();
  try{
    assert.equal((await handleYabadaba(req(update),{...env,YABADABA_MODE:'off'},now)).status,503);
    assert.equal((await handleYabadaba(req(update,'x'.repeat(40)),env,now)).status,401);
    assert.deepEqual(events,[]);
    assert.equal((await handleYabadaba(req(update),env,now)).status,204);
    assert.deepEqual(events,[{id:'101',group,kind:'bot-member'}]);
  }finally{db.close();}
});
test('scope ignores ordinary content, private chats, other groups, stale updates and other bots',async()=>{
  const {db,env,events}=scenario();
  try{
    const msg=(extra={})=>({update_id:102,message:{...ctx,...extra}});
    for(const u of [
      msg({text:'Private-to-DAO message text'}),
      msg({chat:{id:41,type:'private'},new_chat_members:[{id:42,is_bot:false}]}),
      msg({chat:{id:-999,type:'supergroup'},new_chat_members:[{id:42,is_bot:false}]}),
      msg({date:now-300,new_chat_members:[{id:42,is_bot:false}]}),
      {...update,my_chat_member:{...ctx,new_chat_member:{user:{id:96,is_bot:true},status:'member'}}}
    ]) assert.equal((await handleYabadaba(req(u),env,now)).status,204);
    assert.deepEqual(events,[]);
  }finally{db.close();}
});
test('Telegram redelivery is deduplicated; no member IDs or source text are stored',async()=>{
  const {db,env,events,counters}=scenario();
  try{
    const join={update_id:103,message:{...ctx,text:'Synthetic private text',new_chat_members:[{id:420001,is_bot:false}]}};
    for(const u of [update,update,join,join])assert.equal((await handleYabadaba(req(u),env,now)).status,204);
    assert.deepEqual(counters(),[['bot-member',1],['human-join-service',1]]);
    assert.equal(events[3].kind,'human-join-service');
    assert.doesNotMatch(JSON.stringify(events),/420001|Synthetic private text/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM service_receipt').get().n,2);
  }finally{db.close();}
});
