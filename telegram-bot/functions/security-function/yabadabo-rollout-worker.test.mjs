// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import {DAO,BOT,WEBHOOK} from './yabadabo-rollout.mjs';

const hook=registerHooks({resolve(specifier,ctx,next){
  if(specifier==='cloudflare:workers')
    return {url:'data:text/javascript,export class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env;}}',shortCircuit:true};
  return next(specifier,ctx);
}});
const {default:worker}=await import('./yabadabo-rollout-worker.mjs');
hook.deregister();
const secret='g'.repeat(40);
function fixture({pilot=true}={}){
  const hits=[];
  const env={YABADABA_GROUP_ID:DAO,YABADABA_WEBHOOK_SECRET:secret,YABADABA_STATUS_KEY:'s'.repeat(40),
    YABADABO_ROLLOUT_MODE:pilot?'pilot':'observe',YABADABA_OBSERVER:{getByName(group){
      assert.equal(group,DAO);
      return {async fetch(url,{body}={}){
        const path=new URL(url).pathname;
        hits.push(path);
        if(path==='/connection')return Response.json({bot:BOT,status:'registered'});
        if(path==='/preview')return Response.json({ok:true});
        if(path==='/rollout-update'){
          assert.equal(JSON.parse(body).message.chat.id,Number(DAO));return new Response(null,{status:204});
        }
        if(path==='/rollout-status')return Response.json({mode:'pilot',delivery:{count:1}});
        if(path==='/captcha-update')return new Response(null,{status:204});
        throw Error('Unexpected route');
      }};
    }}};
  return {hits,env};
}
const update=(chat=DAO)=>({update_id:42,message:{chat:{id:Number(chat),type:'supergroup'},
  date:Math.floor(Date.now()/1000),message_id:42,from:{id:88,is_bot:false},text:'Hello CurveYield'}});
const send=(body=update(),key=secret)=>new Request(WEBHOOK,{method:'POST',
  headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':key},body:JSON.stringify(body)});
test('Worker pilot rejects bad auth and unrelated chats before rollout dispatch',async()=>{
  const f=fixture();
  assert.equal((await worker.fetch(send(update(),'z'.repeat(40)),f.env)).status,401);
  assert.deepEqual(f.hits,[]);
  assert.equal((await worker.fetch(send(update('-1001234567890')),f.env)).status,204);
  assert.equal(f.hits.includes('/rollout-update'),false);
  assert.equal((await worker.fetch(send(),f.env)).status,204);
  assert.equal(f.hits.filter(x=>x==='/rollout-update').length,1);
});
test('observer remains observe-only and readiness is authenticated',async()=>{
  const f=fixture({pilot:false});
  assert.equal((await worker.fetch(send(),f.env)).status,204);
  assert.equal(f.hits.includes('/rollout-update'),false);
  const url=new URL('/rollout-status',WEBHOOK);
  assert.equal((await worker.fetch(new Request(url),f.env)).status,401);
  const protectedStatus=await worker.fetch(new Request(url,{headers:{'X-Setup-Key':'s'.repeat(40)}}),f.env);
  assert.equal((await protectedStatus.json()).delivery.count,1);
});
test('engage readiness is read-only and requires its own community key',async()=>{
  const f=fixture(); f.env.YABADABO_ROLLOUT_MODE='engage'; f.env.YABADABO_START_KEY='c'.repeat(40);
  const url=new URL('/community/start',WEBHOOK);
  assert.equal((await worker.fetch(new Request(url,{headers:{'X-Community-Key':'s'.repeat(40)}}),f.env)).status,401);
  assert.deepEqual(f.hits,[]);
  assert.equal((await worker.fetch(new Request(url,{headers:{'X-Community-Key':'c'.repeat(40)}}),f.env)).status,200);
  assert.deepEqual(f.hits,['/rollout-status']);
});
test('CAPTCHA staging dispatches only a consenting numeric account from the configured DAO',async()=>{
  const f=fixture(); const id=40001; const human={id,is_bot:false};
  f.env.YABADABO_CAPTCHA_MODE='consented-canary';
  f.env.YABADABO_CAPTCHA_TEST_USERS=String(id);
  const join=(uid=id,chat=DAO)=>({update_id:43,chat_member:{chat:{id:Number(chat),type:'supergroup'},
    date:Math.floor(Date.now()/1000),old_chat_member:{status:'left',user:{...human,id:uid}},
    new_chat_member:{status:'member',user:{...human,id:uid}}}});
  assert.equal((await worker.fetch(send(join(id), 'z'.repeat(40)),f.env)).status,401);
  for(const u of [join(id+1),join(id,'-1001234567890')])
    assert.equal((await worker.fetch(send(u),f.env)).status,204);
  assert.equal(f.hits.includes('/captcha-update'),false);
  assert.equal((await worker.fetch(send(join()),f.env)).status,204);
  assert.equal(f.hits.filter(p=>p==='/captcha-update').length,1);
  f.env.YABADABO_CAPTCHA_MODE='off'; f.hits.length=0;
  assert.equal((await worker.fetch(send(join()),f.env)).status,204);
  assert.equal(f.hits.includes('/captcha-update'),false);
});
test('live guard scopes real-shaped delivery to fresh members in the official DAO',async()=>{
  const f=fixture();
  f.env.YABADABO_CAPTCHA_MODE='live';
  const membership=(chat=DAO,is_bot=false,status='member',old='left')=>{
    const user={id:70123,is_bot};
    return {update_id:70,chat_member:{chat:{id:Number(chat),type:'supergroup'},
      date:Math.floor(Date.now()/1000),old_chat_member:{status:old,user},new_chat_member:{status,user}}};
  };
  for(const u of [membership('-1001234567890'),membership(DAO,true),membership(DAO,false,'administrator'),membership(DAO,false,'member','restricted')]){
    assert.equal((await worker.fetch(send(u),f.env)).status,204);
    assert.equal(f.hits.includes('/captcha-update'),false);
  }
  assert.equal((await worker.fetch(send(membership()),f.env)).status,204);
  assert.equal(f.hits.filter(p=>p==='/captcha-update').length,1);
});
