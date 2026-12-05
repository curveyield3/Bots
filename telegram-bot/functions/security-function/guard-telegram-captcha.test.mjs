// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captchaPhotoBody,telegramCaptchaAccess,ownGuardRestriction} from './guard-telegram-captcha.mjs';
const group='-1003369828096',bot='9246346321',user='1234567',now=2345000;
function f(){
 const w={group,user,expires:now+300,ref:'verification-abcd-123456789'};
 const api=[],human={id:Number(user),is_bot:false},ordinary={user:human,status:'member'};
 let current=ordinary,reply='ok',valid=true,clock=now;
 const access=telegramCaptchaAccess(async(method,value)=>{
   api.push({method,value});
   if(method==='getChatMember')return {kind:'ok',value:value.user_id===Number(bot)?
     {user:{id:Number(bot),is_bot:true},status:'administrator',can_restrict_members:true}:current};
   if(reply==='ok'||reply==='unknown')current=value.until_date?
     {user:human,status:'restricted',is_member:true,until_date:value.until_date,...value.permissions}:ordinary;
   return {kind:reply,value:reply==='ok'};
 },{group,bot,clock:()=>clock,stillCurrent:async()=>valid});
 return {access,w,api,set:x=>{current=x},get:()=>current,reply:x=>{reply=x},valid:x=>{valid=x},time:x=>{clock=x}};
}
test('uploads a bounded PNG only to the intended human private chat',()=>{
 const bytes=new Uint8Array(33);bytes.set([137,80,78,71,13,10,26,10]);
 const body=captchaPhotoBody({group,bot,user,bytes});
 assert.equal(body.get('chat_id'),user);assert.equal(body.get('photo').type,'image/png');
 assert.equal(body.get('photo').size,bytes.length);
 assert.equal(captchaPhotoBody({group:'-10012',bot,user,bytes}),null);
 assert.equal(captchaPhotoBody({group,bot,user:bot,bytes}),null);
 assert.equal(captchaPhotoBody({group,bot,user,bytes:new Uint8Array(33)}),null);
});
test('uses finite restriction and verifies receipt before removing it',async()=>{
 const a=f();assert.equal((await a.access.restrict(a.w)).status,'confirmed');
 assert.equal(ownGuardRestriction(a.get(),a.w),true);
 assert.equal((await a.access.restore(a.w)).status,'blocked');
 assert.equal((await a.access.restore({...a.w,confirmed:true})).status,'confirmed');
 const writes=a.api.filter(x=>x.method==='restrictChatMember');
 assert.equal(writes.length,2);
 assert.equal(writes[0].value.until_date,a.w.expires);
 assert.ok(Object.values(writes[0].value.permissions).every(x=>x===false));
 assert.ok(Object.values(writes[1].value.permissions).every(x=>x===true));
});
test('unconfirmed ownership, changed restrictions, superseded event, near expiry all fail closed',async()=>{
 const a=f();a.reply('unknown');
 assert.equal((await a.access.restrict(a.w)).status,'review');
 assert.equal((await a.access.restrict(a.w)).status,'review');
 assert.equal(a.api.filter(x=>x.method==='restrictChatMember').length,1);
 a.reply('ok');const good=a.get();a.set({...good,can_send_videos:true});
 assert.equal((await a.access.restore({...a.w,confirmed:true})).status,'blocked');
 a.set(good);a.valid(false);
 assert.equal((await a.access.restore({...a.w,confirmed:true})).status,'blocked');
 a.valid(true);a.time(a.w.expires-33);
 assert.equal((await a.access.restore({...a.w,confirmed:true})).status,'blocked');
 assert.equal(a.api.filter(x=>x.method==='restrictChatMember').length,1);
});
