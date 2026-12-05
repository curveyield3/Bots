import assert from 'node:assert/strict';
import app from './src/index.js';
import release from './.wrangler/knowledge-refresh/release.json' with {type:'json'};
import chunks from './knowledge/pilot-chunks.json' with {type:'json'};
const source=release.batches.flat().find(x=>x.metadata.sourceId===chunks[0].metadata.sourceId);const originalFetch=globalThis.fetch, originalLog=console.info;
const outbound=[], logs=[];let failDelivery=false, outage=false, models=0;
const env={PUBLIC_DOCS_QA:'1',KNOWLEDGE_ACTIVE_GENERATION:release.generation,
 TELEGRAM_WEBHOOK_SECRET:'local-delivery-fixture-secret', TELEGRAM_BOT_TOKEN:'2345678901:'+('T'.repeat(35)),
 BOT_ID:'111',BOT_USERNAME:'CurveYieldCommunityBot',AI_MODEL:'@cf/zai-org/glm-4.7-flash',
 USER_RATE_LIMITER:{limit:async()=>({success:true})},
 TELEGRAM_CHAT_STATE:{getByName:()=>({reservePublicQuery:async()=>true})},
 AI:{run:async name=>{if(name.includes('bge-'))return {data:[Array(384).fill(.5)]};models++;return {response:'The mock docs describe shared boost.'};}},
 VECTORIZE:{query:async()=>{if(outage)throw Error('mock_provider_error');return {matches:[{id:source.id,score:.9,metadata:{...source.metadata,text:source.text,generation:release.generation}}]};}}};
globalThis.fetch=async (url,request)=>{
 assert.match(url,/^https:\/\/api\.telegram\.org\/bot[^/]+\/sendMessage$/);
 outbound.push(JSON.parse(request.body));return failDelivery?Response.json({ok:false,error_code:429,description:'Too Many Requests'},{status:429}):Response.json({ok:true});
};
console.info=entry=>{logs.push(JSON.parse(entry));};
const ask=async id=>{
 const tasks=[], request=new Request('https://test.invalid/telegram/webhook',{method:'POST',headers:{'x-telegram-bot-api-secret-token':env.TELEGRAM_WEBHOOK_SECRET},body:JSON.stringify({update_id:id,message:{message_id:id,chat:{id:22,type:'private'},from:{id:22,is_bot:false},text:'How does BoostHub increase yield?'}})});
 const r=await app.fetch(request,env,{waitUntil:t=>tasks.push(t)});assert.equal(r.status,200);await Promise.all(tasks);
};
try{
 await ask(450);
 assert.equal(logs.filter(x=>x.event==='public_knowledge_answer').at(-1).delivered,true);
 assert.match(outbound.at(-1).text,/docs\.curveyield\.com/);
 const count=outbound.length; await ask(450); assert.equal(outbound.length,count);
 failDelivery=true; await ask(451);
 assert.equal(logs.filter(x=>x.event==='public_knowledge_answer').at(-1).delivered,false);
 assert.equal(outbound.length,count+1);
 outage=true; failDelivery=false;await ask(452);
 assert.equal(logs.filter(x=>x.event==='public_knowledge_answer').at(-1).modelCalled,false);
 assert.match(outbound.at(-1).text,/won['’]t guess/);
 outage=false;await ask(453);assert.equal(logs.filter(x=>x.event==='public_knowledge_answer').at(-1).delivered,true);
 assert.equal(models,3);
 assert(!logs.some(x=>Object.values(x).some(v=>typeof v==='string'&&v.includes('How does BoostHub'))));
}finally{globalThis.fetch=originalFetch;console.info=originalLog;}
console.log('Offline public webhook: cited delivery, duplicate suppression, 429 tracked as failed, outage refusal and recovery verified');
