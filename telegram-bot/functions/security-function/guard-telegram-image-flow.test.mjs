// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {GuardStore} from './guard-store.mjs';
import {createChallenge} from './captcha.mjs';
import {telegramImageFlow,privateCaptchaEvent,privatePhotoClient} from './guard-telegram-image-flow.mjs';
const group='-1003369828096',bot=9246346321,user=1234567,at=4000000,token='a'.repeat(36),secret=new Uint8Array(32);
const bytes=new Uint8Array(33);bytes.set([137,80,78,71,13,10,26,10]);
const up=(text,update_id=11,{reply=null,actor=user,date=at,...rest}={})=>({update_id,message:{from:{id:actor,is_bot:false},
  chat:{id:actor,type:'private'},message_id:update_id,date,text,reply_to_message:reply?{message_id:reply,from:{id:bot,is_bot:true}}:undefined,...rest}});
function testEnv(){
 const db=new DatabaseSync(':memory:'),disk=storage(db),writes=[];
 let now=at,result='ok';
 const flow=()=>telegramImageFlow(new GuardStore(disk),{clock:()=>now,secret,render:async()=>({answer:'123456',bytes}),sendPhoto:async form=>{
   writes.push(form);return {kind:result,value:{chat:{type:'private',id:user},from:{id:bot,is_bot:true},message_id:77,date:now}}}});
 const store=new GuardStore(disk);
 store.enroll({...createChallenge({token,group,user:String(user),now,mode:'direct',restrictionRef:'verification-abcd-9876'}),joinId:'199',verifiedRestriction:true});
 return {db,flow,store,writes,advance:d=>{now+=d},result:s=>{result=s}};
}
test('private image send is scoped, exact-message bound, and persists no raw answer',async()=>{
 const f=testEnv();try{
  assert.equal((await f.flow()(up('/start guard_'+token))).status,'sent');
  assert.equal(f.writes[0].get('chat_id'),String(user));
  const s=f.store.memberChallenge(group,String(user));
  assert.equal(s.image.message,'77');assert.match(s.image.proof,/^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(s).includes('"123456"'));
  assert.equal((await f.flow()(up('123456',12,{reply:78}))).status,'wrong-message');
  assert.equal((await f.flow()(up('123456',13,{reply:77}))).status,'passed');
  const jobs=f.store.pending(at).map(r=>r.payload.job).filter(Boolean);
  assert.deepEqual(jobs.map(j=>j.action).sort(),['delete-message','restore-owned-restriction']);
  assert.equal(jobs.find(j=>j.action==='delete-message').message,'77');
 }finally{f.db.close()}
});
test('ambiguous send never re-posts across a restart or validates unknown prompt',async()=>{
 const f=testEnv();try{
  f.result('unknown');
  const copies=await Promise.all([f.flow()(up('/start guard_'+token)),f.flow()(up('/start guard_'+token,12))]);
  assert.deepEqual(copies.map(x=>x.status).sort(),['already-claimed','unconfirmed']);assert.equal(f.writes.length,1);
  assert.equal((await f.flow()(up('123456',13,{reply:77}))).status,'wrong-message');
 }finally{f.db.close()}
});
test('real ingress accepts only recent private replies to this exact bot',()=>{
 assert.equal(privateCaptchaEvent(up('123456',12,{reply:77}),at).kind,'answer');
 for(const event of [up('123456'),up('123456',13,{reply:77,date:at-120}),up('123456',14,{reply:77,chat:{id:Number(group),type:'supergroup'}}),
   up('123456',15,{reply:77,reply_to_message:{message_id:77,from:{id:123,is_bot:true}}})])
   assert.equal(privateCaptchaEvent(event,at),null);
});
test('multipart client sends only to official Bot API and refuses redirects',async()=>{
  const form=new FormData();form.set('chat_id',String(user));form.set('photo',new Blob([bytes],{type:'image/png'}),'verify.png');
  const client=privatePhotoClient(String(bot)+':'+('s'.repeat(35)),async (u,opts)=>{
    assert.equal(new URL(u).hostname,'api.telegram.org');assert.match(u,/\/sendPhoto$/);
    assert.equal(opts.redirect,'manual');assert.equal(opts.body,form);
    return new Response(null,{status:302});
  });
  assert.deepEqual(await client(form),{kind:'unknown'});
  form.set('chat_id',group);assert.deepEqual(await client(form),{kind:'rejected'});
});
