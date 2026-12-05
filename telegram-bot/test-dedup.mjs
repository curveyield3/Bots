import assert from 'node:assert/strict';
import app from './src/index.js';
import {reserveUpdate} from './src/dedup.js';
const store=new Map(); const cache={match:async r=>store.has(r.url),put:async (r,v)=>store.set(r.url,v)};
assert.equal(await reserveUpdate('1',1,{cache,now:1000}),true);
assert.equal(await reserveUpdate('1',1,{cache,now:2000}),false);
assert.equal(await reserveUpdate('1',2,{cache,now:2000}),true);
assert.equal(await reserveUpdate('2',1,{cache,now:2000}),true);
const res=await Promise.all(Array.from({length:10},()=>reserveUpdate('3',1,{now:2000,cache})));assert.equal(res.filter(Boolean).length,1);
const realFetch=globalThis.fetch;let llm=0,replies=0;const tasks=[];
globalThis.fetch=async(u)=>{if(u.endsWith('/sendMessage'))replies++;return Response.json({ok:true});};
const env={TELEGRAM_WEBHOOK_SECRET:'secret-local',TELEGRAM_BOT_TOKEN:'1234567890:'+('X'.repeat(35)),BOT_ID:'99',BOT_USERNAME:'CurveYieldCommunityBot',AI_MODEL:'@cf/zai-org/glm-4.7-flash',TEST_GROUP_ID:'-123',USER_RATE_LIMITER:{limit:async()=>({success:true})},AI:{run:async()=>{llm++;return{response:'Mock result'};}}};
const input={update_id:111,message:{from:{id:7,is_bot:false},chat:{id:-123,type:'group'},reply_to_message:{from:{id:99}},message_id:33,text:'What is CurveYield? Answer in one short sentence using no figures.'}};
try{
 const send=()=>app.fetch(new Request('https://test.invalid/telegram/webhook',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'secret-local'},body:JSON.stringify(input)}),env,{waitUntil:p=>tasks.push(p)});
 const out=await Promise.all([send(),send()]);assert.deepEqual(out.map(x=>x.status),[200,200]);await Promise.all(tasks);
 assert.equal(llm,1);assert.equal(replies,1);
}finally{globalThis.fetch=realFetch;}
console.log('Stage 1.12: duplicate authenticated webhook produced exactly one AI generation and one reply');
