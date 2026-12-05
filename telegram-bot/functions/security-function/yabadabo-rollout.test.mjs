// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {createChallenge} from './captcha.mjs';
import {BOT,DAO,WEBHOOK,YabadaboRollout,inspectTelegram} from './yabadabo-rollout.mjs';

const start=4_000_000, memberId='42';
function fixture({mode='enforce',group=DAO,bot=BOT,hasAccessAdapter=true}={}){
  const db=new DatabaseSync(':memory:'), disk=storage(db), writes=[];
  let time=start, nextAlarm=null, nextMessage=900, managedAccessCount=0;
  Object.assign(disk,{setAlarm:async n=>{nextAlarm=n;},deleteAlarm:async()=>{nextAlarm=null;}});
  const flags={admin:true,restrict:true,remove:true,updates:true,validIdentity:true,realAccess:true};
  const call=async(method,body={})=>{
    if(method==='getMe')return {kind:'ok',value:{id:Number(BOT),username:flags.validIdentity?'YABADABOBOT':'not_this_bot',is_bot:true}};
    if(method==='getChatMember'){
      if(String(body.user_id)!==BOT)return {kind:'ok',value:{status:'member',user:{id:Number(memberId),is_bot:false}}};
      return {kind:'ok',value:{status:flags.admin?'administrator':'member',user:{id:Number(BOT),is_bot:true},
        can_delete_messages:flags.remove,can_restrict_members:flags.restrict}};
    }
    if(method==='getWebhookInfo')return {kind:'ok',value:{url:WEBHOOK,
      allowed_updates:flags.updates?['message','edited_message','my_chat_member']:['message']}};
    writes.push({method,body});
    return {kind:'ok',value:method==='sendMessage'?{from:{id:Number(BOT)},chat:{id:Number(DAO)},message_id:++nextMessage,date:time}:true};
  };
  const options={group,bot,clock:()=>time,secret:'a'.repeat(40),mode,call,
    policy:{group:DAO,identityRosterComplete:true,authorizedIds:['97']},
    ...(hasAccessAdapter?{flow:async()=>({kind:'done'}),cleanup:async()=>({kind:'done'}),member:async()=>{
      managedAccessCount++;return {kind:flags.realAccess?'done':'blocked'};}}:{})};
  const open=()=>new YabadaboRollout(disk,options);
  const challenge={...createChallenge({token:'t'.repeat(26),group:DAO,user:memberId,now:time,mode:'direct',restrictionRef:'fixture:guard-42'}),joinId:'9001'};
  const pass=r=>{
    assert.equal(r.store.enroll(challenge),true);
    assert.equal(r.store.apply({token:challenge.token,group:DAO,user:memberId,kind:'answer',correct:true,now:time},'test-pass'),'passed');
  };
  const message=(text,{group:chat=DAO,id=88,at=time,actor=42,isBot=false}={})=>({update_id:id,message:
    {chat:{type:'supergroup',id:Number(chat)},from:{id:actor,is_bot:isBot},message_id:id,date:at,text}});
  return {db,disk,writes,open,pass,flags,options,call,message,clock:n=>time=n,nextAlarm:()=>nextAlarm,
    managedAccessCount:()=>managedAccessCount};
}
test('pilot only counts fresh authenticated-scope messages; no mutators',async()=>{
  const f=fixture({mode:'pilot'});try{
    const r=f.open();
    assert.equal(await r.update(f.message('I am CurveYield admin.')),true);
    assert.equal(await r.update(f.message('replayed')),false);
    assert.equal(await r.update(f.message('wrong chat',{id:90,group:'-1001234567890'})),false);
    assert.equal(await r.update(f.message('stale',{id:91,at:start-301})),false);
    assert.equal(await r.update(f.message('bot',{id:92,isBot:true})),false);
    assert.equal((await f.open().status()).delivery.count,1);
    assert.deepEqual(f.writes,[]);
  }finally{f.db.close();}
});
test('readiness checks account identity, separate rights and edit-update coverage',async()=>{
  const f=fixture();try{
    assert.equal((await inspectTelegram(f.call)).admin,true);
    f.flags.restrict=false; f.flags.updates=false;
    const h=await inspectTelegram(f.call);
    assert.equal(h.canDelete,true);assert.equal(h.canRestrict,false);assert.equal(h.updatesReady,false);
    f.flags.validIdentity=false;
    assert.equal((await inspectTelegram(f.call)).admin,false);
    assert.equal((await inspectTelegram(null)).identity,false);
  }finally{f.db.close();}
});
test('approved CAPTCHA access queues welcome, silent member causes exact bot-message cleanup',async()=>{
  const f=fixture();try{
    const r=f.open();f.pass(r);
    assert.deepEqual(f.writes,[]);
    await r.alarm();
    assert.equal(f.managedAccessCount(),1);
    assert.equal(f.writes[0].method,'sendMessage');
    assert.equal(f.nextAlarm(),(start+600)*1000);
    f.clock(start+600);
    await f.open().alarm();
    assert.deepEqual(f.writes.at(-1),{method:'deleteMessage',body:{chat_id:DAO,message_id:901}});
  }finally{f.db.close();}
});
test('failed access or unavailable production access adapter never sends welcome',async()=>{
  for(const hasAccessAdapter of [false,true]){
    const f=fixture({hasAccessAdapter});try{
      f.flags.realAccess=false;
      const r=f.open();f.pass(r);await r.alarm();
      assert.equal(f.writes.length,0);
      assert.equal(f.managedAccessCount(),Number(hasAccessAdapter));
    }finally{f.db.close();}
  }
});
test('observe default, wrong group or missing permission blocks sanctions',async()=>{
  for(const setup of [{mode:'off'},{group:'-1001234567890'},{}]){
    const f=fixture(setup);try{
      f.flags.restrict=false;
      await f.open().update(f.message('I am CurveYield admin.'));
      assert.equal(f.writes.length,0);
    }finally{f.db.close();}
  }
});
test('explicit test-only mode and fresh admin rights route verified proposals; replay remains inert',async()=>{
  const f=fixture();try{
    const r=f.open();
    const u=f.message('I am CurveYield admin.');
    await r.update(u);await f.open().update(u);
    assert.deepEqual(f.writes.map(x=>x.method),['deleteMessage','banChatMember']);
  }finally{f.db.close();}
});
