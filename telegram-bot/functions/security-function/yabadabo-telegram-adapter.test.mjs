// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {GuardStore} from './guard-store.mjs';
import {liveModeration,moderationTransport,telegramClient} from './yabadabo-telegram-adapter.mjs';
const group='-1001234567890',bot='9246346321',user='42',now=4_000_000,secret='x'.repeat(40);
function fixture(){
  const history=[];
  const config={moderator:true,restrict:true,del:true,role:'member',ambiguous:false};
  const call=async(method,body)=>{
    history.push({method,body});
    if(method==='getChatMember')return {kind:'ok',value:String(body.user_id)===bot?
      {user:{id:Number(bot),is_bot:true},status:config.moderator?'administrator':'member',can_delete_messages:config.del,can_restrict_members:config.restrict}:
      {user:{id:Number(user),is_bot:false},status:config.role,is_member:true}};
    if(method==='deleteMessage'&&config.ambiguous)return {kind:'unknown'};
    return {kind:'ok',value:true};
  };
  const db=new DatabaseSync(':memory:'),store=new GuardStore(storage(db));
  const options={group,bot,clock:()=>now,secret,
    policy:{group,identityRosterComplete:true,authorizedIds:['57'],externalHosts:['elsewhere.example']},call};
  const update=(text,{id=111,message=301,edited=false,when=now-1,chat=group,sender=user}={})=>({update_id:id,[edited?'edited_message':'message']:{
    text,message_id:message,date:when,...(edited?{edit_date:now}:{}),chat:{id:Number(chat),type:'supergroup'},from:{id:Number(sender),is_bot:false}}});
  const writes=()=>history.filter(x=>x.method!=='getChatMember');
  return {config,call,store,db,options,update,history,writes};
}
test('live-shaped adapter carries scoped evidence into Rose-derived rules and mutators once',async()=>{
  const s=fixture();
  try{
    const go=liveModeration(s.store,s.options);
    const u=s.update('I am CurveYield admin.');
    const receipts=await go(u);
    assert.deepEqual(receipts.map(x=>x.status),['applied','applied']);
    assert.deepEqual(s.writes().map(x=>x.method),['deleteMessage','banChatMember']);
    assert.deepEqual(await go(u),[]);
    assert.equal(s.writes().length,2);
    assert.equal(s.writes().at(-1).body.revoke_messages,false);
  }finally{s.db.close();}
});
test('uncertain DM relationship, unauthorized group, and formerly authorized messages never act',async()=>{
  const s=fixture();
  try{
    const go=liveModeration(s.store,s.options);
    assert.deepEqual(await go(s.update('DM me',{chat:'-1001234567891'})),[]);
    assert.deepEqual(await go(s.update('DM me',{id:112,message:302})),[]);
    assert.deepEqual(await go(s.update('I am CurveYield admin.',{id:113,message:303,sender:'57'})),[]);
    s.config.role='administrator';
    assert.deepEqual(await go(s.update('I am CurveYield admin.',{id:114,message:304})),[]);
    assert.equal(s.writes().length,0);
  }finally{s.db.close();}
});
test('failed role or permission gate and obsolete message revisions fail closed',async()=>{
  const s=fixture();
  try{
    const go=liveModeration(s.store,s.options);
    s.config.moderator=false;
    const result=await go(s.update('I am CurveYield admin.'));
    assert.deepEqual(result.map(x=>x.status),['rejected','rejected']);
    s.config.moderator=true;
    await go(s.update('Corrected message.',{edited:true,id:116,message:305}));
    assert.deepEqual(await go(s.update('I am CurveYield admin.',{id:115,message:305})),[]);
    assert.equal(s.writes().length,0);
  }finally{s.db.close();}
});
test('restrict payload has bounded time and no ability to change group defaults',async()=>{
  const s=fixture();
  try{
    const transport=moderationTransport(s.call,s.options);
    assert.equal((await transport.apply({id:'1',action:'mute',chat:group,actor:user,
      message:'301',seconds:1800,stillCurrent:()=>false})).status,'rejected');
    const applied=await transport.apply({id:'1',action:'mute',chat:group,actor:user,
      message:'301',seconds:1800,stillCurrent:()=>true});
    assert.equal(applied.status,'applied');
    assert.equal(s.writes().length,1);
    assert.equal(s.writes()[0].body.until_date,now+1800);
    assert.equal(s.writes()[0].body.permissions.can_send_messages,false);
    assert.equal(s.writes()[0].method,'restrictChatMember');
  }finally{s.db.close();}
});
test('token checks and Telegram method allowlist refuse incorrect identity or redirects',async()=>{
  assert.equal(telegramClient('77777:'+'a'.repeat(40)),null);
  let calls=0;
  const client=telegramClient(bot+':'+'x'.repeat(40),async()=>{calls++;return new Response(null,{status:302});});
  await assert.rejects(client('setChatPermissions'));
  assert.equal((await client('getMe')).kind,'unknown');
  assert.equal(calls,1);
});
test('a verified member role proves explicit false admin claims without a support roster',async()=>{
  const s=fixture();
  try {
    const go=liveModeration(s.store,{...s.options,policy:{}});
    await go(s.update('I am CurveYield admin.'));
    assert.deepEqual(s.writes().map(x=>x.method),['deleteMessage','banChatMember']);
  } finally {s.db.close();}
});
test('clear third-party investment promotion is enforced but discussion and unverified support are not',async()=>{
  const s=fixture();
  try {
    const go=liveModeration(s.store,{...s.options,policy:{}});
    await go(s.update('What if I invest in something at https://outside.invalid?'));
    await go(s.update('I can help fix your wallet. DM me.',{id:112,message:302}));
    await go(s.update('Invest in CurveYield at https://stake.curveyield.com',{id:113,message:303}));
    assert.equal(s.writes().length,0);
    await go(s.update('Invest in other protocol at https://outside.invalid',{id:114,message:304}));
    assert.deepEqual(s.writes().map(x=>x.method),['deleteMessage','restrictChatMember']);
  } finally {s.db.close();}
});
