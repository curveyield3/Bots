import assert from 'node:assert/strict';
import app from './src/index.js';
import {operatorContext} from './src/operator-telegram.js';
import {canProposeMonitorOperation} from './src/operator-policy.js';
import {approveDiagnostic,proposeDiagnostic,readDiagnosticAudit} from './src/operator-approvals.js';
const now=Date.now();
const registry=[{telegram_user_id:11,status:'active',role:'operator',permissions:['monitor:diagnostic'],added_by:22,added_at:now-1000}];
let ownerReads=0,lookup=0, rows, queue=Promise.resolve();
const store={transaction:f=>{const p=queue.then(()=>f({get:async()=>structuredClone(rows),put:async(_,v)=>{rows=structuredClone(v);}}));queue=p.catch(()=>{});return p;}};
const note='local-fixture-key';
const responses=[];
const env={PUBLIC_DOCS_QA:'1',TELEGRAM_OPS_ENABLED:'1',TELEGRAM_OPS_REGISTRY_JSON:JSON.stringify(registry),BOT_ID:'91321',BOT_USERNAME:'SampleBot',
 TELEGRAM_WEBHOOK_SECRET:note,TELEGRAM_BOT_TOKEN:'123456789:'+('T'.repeat(35)),
 TELEGRAM_CHAT_STATE:{getByName(name){assert.equal(name,'private-monitor-diagnostic:v1');lookup++;return {async runPrivateMonitorDiagnostic(cmd){
   const ctx=operatorContext(cmd,env);
   if(!canProposeMonitorOperation(ctx))return null;
   if(cmd.op==='verify-monitor')return {receipt:await proposeDiagnostic(store,ctx)};
   if(cmd.op==='approve')return {receipt:await approveDiagnostic(store,ctx,cmd.id,async()=>{ownerReads++;return {checkedAt:Date.now(),records:[]};})};
   if(cmd.op==='audit')return {audit:await readDiagnosticAudit(store,ctx)};
   return {help:true};
 }}}}};
const orig=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
 assert.match(url,/^https:\/\/api\.telegram\.org\/bot[^/]+\/sendMessage$/);
 const body=JSON.parse(options.body);assert.equal(body.chat_id,11);responses.push(body.text);
 return Response.json({ok:true,result:{message_id:72}});
};
let id=88100;
async function ask(text,{actor=11,peer=actor,type='private',secret=note,date=Math.floor(Date.now()/1000),forwarded=false}={}){
 const pending=[];const message={text,date,message_id:++id,from:{id:actor,is_bot:false},chat:{id:peer,type},...(forwarded?{forward_origin:{type:'user'}}:{})};
 const request=new Request('https://operator-fixture.invalid/telegram/webhook',{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},body:JSON.stringify({update_id:id,message})});
 const result=await app.fetch(request,env,{waitUntil:p=>pending.push(p)});await Promise.all(pending);return result.status;
}
try{
 assert.equal(await ask('/ops verify-monitor',{secret:'bad'}),401);
 await ask('/ops verify-monitor',{type:'group'});await ask('/ops verify-monitor',{actor:19});
 await ask('/ops verify-monitor',{forwarded:true});await ask('/ops verify-monitor',{date:1});
 await ask('/ops approve whatever');await ask('/ops@OtherBot verify-monitor');
 assert.deepEqual(responses,[]);assert.equal(ownerReads,0);
 await ask('/ops verify-monitor');
 assert.match(responses.at(-1),/^Proposed: Verify Monitor \(read-only\)\./);
 const nonce=responses.at(-1).match(/approve ([a-f0-9]{32})/)[1];
 assert.equal(ownerReads,0);
 await ask('/ops approve '+nonce,{actor:19});
 assert.equal(ownerReads,0);
 await ask('/ops approve '+nonce);
 assert.equal(ownerReads,1);assert.match(responses.at(-1),/Verified: monitoring ledger read \(no changes made\)/);
 assert.match(responses.at(-1),/does not establish that all services are healthy/);
 await ask('/ops approve '+nonce);assert.equal(ownerReads,1);
 await ask('/ops audit');assert.match(responses.at(-1),/Recent diagnostics:\nVERIFIED /);
 const seen=responses.length;env.TELEGRAM_OPS_ENABLED='0';await ask('/ops verify-monitor');
 assert.equal(responses.length,seen);assert.equal(ownerReads,1);
}finally{globalThis.fetch=orig;}
console.log('Phase 6 webhook: allowlist, private identity, explicit approval, replay, audit, and disabled mode pass with no live traffic.');
