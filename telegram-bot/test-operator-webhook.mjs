import assert from 'node:assert/strict';
import app from './src/index.js';
import {opsObject} from './src/monitor-ops.js';
import {heartbeatObject} from './src/scheduled-heartbeat.js';
import {modelBudgetObject} from './src/model-router.js';

const owner=2241, secret='operator-test-only', token='1234567890:'+('T'.repeat(35));
const requestId='a'.repeat(16), outputs=[], reads=[];
const now=Date.now();
const stubs={
 [opsObject]:{requestOperatorDiagnostic:async id=>{assert.equal(id,owner);reads.push('request');return {status:'PENDING',action_id:requestId};},
 approveOperatorDiagnostic:async (id,ref)=>{assert.equal(id,owner);assert.equal(ref,requestId);reads.push('verify');return {status:'VERIFIED',result:{checked_at:now,open_count:0}};},
 readOperatorAudit:async id=>{assert.equal(id,owner);reads.push('audit');return [{state:'VERIFIED',action_id:requestId}];}},
 [heartbeatObject]:{readMonitorIncidents:async()=>{reads.push('monitor');return {checkedAt:now,records:[]};}},
 [modelBudgetObject]:{readModelBudget:async()=>{reads.push('budget');return {daily:{calls:3},monthly:{calls:10}};}}
};
const env={PUBLIC_DOCS_QA:'1',BOT_USERNAME:'CurveYieldCommunityBot',BOT_ID:'77',TELEGRAM_WEBHOOK_SECRET:secret,
 TELEGRAM_BOT_TOKEN:token,TELEGRAM_OPS_ENABLED:'1',OPS_ADMIN_TELEGRAM_ID:String(owner),
 TELEGRAM_MODEL_BUDGET:'1',KNOWLEDGE_ACTIVE_GENERATION:'docs-0123456789abcdef0123',
 TELEGRAM_CHAT_STATE:{getByName(name){assert(Object.hasOwn(stubs,name));return stubs[name];}}};
const prev=globalThis.fetch;
globalThis.fetch=async(url,req)=>{
 assert.match(url,/^https:\/\/api\.telegram\.org\/bot[^/]+\/sendMessage$/);
 const payload=JSON.parse(req.body);assert.equal(payload.chat_id,owner);outputs.push(payload.text);
 return Response.json({ok:true});
};
let id=900;
async function call(text,{actor=owner,chat=actor,type='private',header=secret,forward=false,update}={}){
 const message_id=update??id++;
 const payload={update_id:message_id,message:{message_id,text,from:{id:actor,is_bot:false},chat:{id:chat,type},...(forward?{forward_origin:{type:'user'}}:{})}};
 const req=new Request('https://ops-fixture.invalid/telegram/webhook',{method:'POST',headers:{'x-telegram-bot-api-secret-token':header},body:JSON.stringify(payload)});
 const pending=[];const res=await app.fetch(req,env,{waitUntil:p=>pending.push(p)});await Promise.all(pending);return res.status;
}
try{
 assert.equal(await call('/ops dashboard',{header:'wrong'}),401);
 await call('/ops dashboard',{actor:owner+1});
 await call('/ops@CurveYieldCommunityBot dashboard',{chat:-44,type:'supergroup'});
 await call('/ops dashboard',{forward:true});
 await call('/ops@CurveYieldCommunityBot arbitrary');
 assert.deepEqual(reads,[]);assert.deepEqual(outputs,[]);
 env.TELEGRAM_OPS_ENABLED='0';await call('/ops dashboard');assert.deepEqual(reads,[]);
 env.TELEGRAM_OPS_ENABLED='1';
 await call('/ops verify-monitor');assert.match(outputs.at(-1),new RegExp('/ops approve '+requestId));
 assert.deepEqual(reads,['request']);
 await call('/ops approve '+requestId,{update:990});
 await call('/ops approve '+requestId,{update:990});
 assert.deepEqual(reads,['request','verify']);assert.match(outputs.at(-1),/Verified monitoring snapshot/);
 await call('/ops audit');assert.match(outputs.at(-1),/VERIFIED/);
 await call('/ops dashboard');const result=outputs.at(-1);
 assert.match(result,/CurveYield operator dashboard/);assert.match(result,/No open confirmed signals/);assert.match(result,/3 today; 10 this month/);assert.match(result,/docs-0123456789abcdef0123/);
 assert(!result.includes(token));assert(!result.includes(secret));assert(!result.includes(requestId));
}finally{globalThis.fetch=prev;}
console.log('Operator webhook: verified owner, ignored foreign/group/forwarded/disabled commands, explicit approval, verified digest and dedup');
