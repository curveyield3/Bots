// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {GuardStore} from './guard-store.mjs';
import {telegramEnrollment} from './guard-telegram-enrollment.mjs';
import {telegramImageFlow} from './guard-telegram-image-flow.mjs';
import {runGuardAlarm} from './guard-cleanup.mjs';
import {GuardWelcome} from './guard-welcome.mjs';
import {welcomeAfterAccess} from './guard-welcome-hook.mjs';
const group='-1003369828096',bot=9246346321,user=1234567,now=4000000;
const human={id:user,is_bot:false},own={id:bot,is_bot:true};
const join=(n=1,{from='left',to='member',chat=group,date=now}={})=>({update_id:n,chat_member:{chat:{id:Number(chat),type:'supergroup'},date,
  old_chat_member:{status:from,user:human},new_chat_member:{status:to,user:human}}});
const message=(id,text,reply)=>({update_id:id,message:{date:now,message_id:id,text,from:human,chat:{id:user,type:'private'},
  ...(reply?{reply_to_message:{message_id:reply,from:own}}:{})}});
function f(){
 const db=new DatabaseSync(':memory:'),store=new GuardStore(storage(db)),writes=[];
 const ordinary={user:human,status:'member'};
 let member=ordinary,restrictResult='ok',sent=100;
 const call=async(method,p)=>{
  if(method==='getChatMember')return {kind:'ok',value:p.user_id===bot?{status:'administrator',user:own,can_restrict_members:true}:member};
  writes.push({method,p});
  if(method==='restrictChatMember'){
   member=p.until_date?{user:human,status:'restricted',is_member:true,until_date:p.until_date,...p.permissions}:ordinary;
   return {kind:restrictResult,value:true};
  }
  return {kind:'ok',value:{chat:{id:Number(group)},message_id:++sent,from:own,date:now}};
 };
 const open=()=>telegramEnrollment(store,{call,clock:()=>now});
 const bytes=new Uint8Array(33);bytes.set([137,80,78,71,13,10,26,10]);
 const image=telegramImageFlow(store,{clock:()=>now,secret:new Uint8Array(32),render:async()=>({answer:'145905',bytes}),
   sendPhoto:async()=>({kind:'ok',value:{chat:{id:user,type:'private'},message_id:900,from:own,date:now}})});
 const read=()=>store.memberChallenge(group,String(user));
 return {db,store,writes,read,open,image,call,status:s=>{restrictResult=s},change:fn=>{member=fn(member)}};
}
test('join > confirmed restriction > private CAPTCHA > restore > exact cleanup > welcome reservation',async()=>{
 const k=f();try{
  assert.equal(await k.open().observe(join()),true);
  assert.equal(await k.open().observe(join()),false);
  const s=k.read();assert.equal(s.verifiedRestriction,true);assert.equal(s.messages[0].message,'101');
  assert.equal((await k.image(message(2,'/start guard_'+s.token))).status,'sent');
  assert.equal((await k.image(message(3,'145905',900))).status,'passed');
  const deletes=[];
  const welcome=new GuardWelcome(k.store.storage,{group,bot:String(bot),clock:()=>now,enabled:true,call:k.call,
    readAccess:async()=>true});
  await runGuardAlarm(k.store,{group,clock:()=>now,transport:async job=>{deletes.push([job.chat,job.message]);return {kind:'done'};},
    member:k.open().memberAction,onDone:welcomeAfterAccess(k.store,welcome)});
  assert.deepEqual(deletes.sort(),[[group,'101'],[String(user),'900']].sort());
  assert.equal(k.writes.filter(r=>r.method==='restrictChatMember').length,2);
  assert.ok(Number.isFinite(welcome.nextWake()));
 }finally{k.db.close()}
});
test('uncertain restriction does not enroll, ping, or retry',async()=>{
 const k=f();try{
  k.status('unknown');
  await k.open().observe(join());assert.equal(await k.open().observe(join()),false);
  assert.equal(k.read(),null);assert.equal(k.writes.length,1);
 }finally{k.db.close()}
});
test('unexpected role and wrong group are ignored; manual restriction changes are never lifted',async()=>{
 const k=f();try{
  assert.equal(await k.open().observe(join(1,{chat:'-10055555'})),false);
  assert.equal(await k.open().observe(join(2,{to:'administrator'})),false);
  assert.equal(await k.open().observe(join(3)),true);
  const s=k.read();
  await k.image(message(4,'/start guard_'+s.token));await k.image(message(5,'145905',900));
  k.change(m=>({...m,until_date:now+4200}));
  const job=k.store.pending(now).map(x=>x.payload.job).find(x=>x?.action==='restore-owned-restriction');
  assert.equal((await k.open().memberAction(job)).kind,'blocked');
  assert.equal(k.writes.filter(r=>r.method==='restrictChatMember').length,1);
 }finally{k.db.close()}
});
