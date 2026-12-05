import assert from 'node:assert/strict';
import app from './src/index.js';
import {reduceMonitorIncidents} from './src/monitor-incidents.js';

const stamp=Math.floor(Date.now()/600000)*600000;
const interval=600000;
const opened=reduceMonitorIncidents(undefined,stamp-2*interval,{frontend:'unhealthy'});
const repeated=reduceMonitorIncidents(opened.ledger,stamp-interval,{frontend:'unhealthy'});
const resolved=reduceMonitorIncidents(repeated.ledger,stamp,{frontend:'healthy'});
const id=opened.ledger.records[0].incident_id;
assert.equal(repeated.ledger.records[0].incident_id,id);
assert.equal(repeated.events.length,0);
assert.equal(resolved.ledger.records.length,1);
assert.equal(resolved.ledger.records[0].incident_id,id);

let size=2, reads=0, ledger, membership=0;
const messages=[]; const attempts=[]; const reserved=new Set(); let uncertain=false;
const env={PUBLIC_DOCS_QA:'1',TEST_GROUP_ID:'-9981',BOT_ID:'127190',BOT_USERNAME:'CurveYieldCommunityBot',
 TELEGRAM_WEBHOOK_SECRET:'fixture-only',TELEGRAM_BOT_TOKEN:'2345678901:'+('T'.repeat(35)),
 TELEGRAM_CHAT_STATE:{getByName:()=>({reserveMonitorDigest:async(id)=>{if(reserved.has(id))return false;reserved.add(id);return true;},readMonitorIncidents:async()=>{reads++;return ledger;}})}};
const realFetch=globalThis.fetch;
globalThis.fetch=async(url,req)=>{
 assert.match(url,/^https:\/\/api\.telegram\.org\/bot[^/]+\/(getChatMemberCount|sendMessage)$/);
 const data=JSON.parse(req.body);assert.equal(data.chat_id,-9981);
 if(url.endsWith('/getChatMemberCount')){membership++;return Response.json({ok:true,result:size});}
 assert.ok(req.signal); attempts.push(data); if(uncertain)throw Error("uncertain delivery"); messages.push(data);return Response.json({ok:true,result:{message_id:991}});
};
let nextId=7900;
async function ask({id=nextId++,group=-9981,secret=env.TELEGRAM_WEBHOOK_SECRET,messageDate=Math.floor(Date.now()/1000)}={}){
 const request=new Request('https://phase5-fixture.invalid/telegram/webhook',{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},body:JSON.stringify({update_id:id,message:{message_id:id,date:messageDate,text:'/monitor_status@CurveYieldCommunityBot',from:{id:22,is_bot:false},chat:{id:group,type:'supergroup'}}})});
 const pending=[];
 const response=await app.fetch(request,env,{waitUntil:p=>pending.push(p)});
 await Promise.all(pending);
 return response.status;
}
const toDigest=result=>({checkedAt:result.ledger.slot,records:result.ledger.records});
try {
 ledger=toDigest(opened); assert.equal(await ask({id:7899}),200);
 assert.match(messages.at(-1).text,/Open confirmed signals:[\s\S]*CurveYield homepage \(open\)/);
 await ask({id:7899}); assert.equal(messages.length,1); assert.equal(reads,1);
 ledger=toDigest(repeated); await ask();
 assert.match(messages.at(-1).text,/CurveYield homepage \(monitoring\)/);
 assert.doesNotMatch(messages.at(-1).text,/Confirmed recovery/);
 ledger=toDigest(resolved); await ask();
 assert.match(messages.at(-1).text,/Confirmed recovery: CurveYield homepage/);
 assert.doesNotMatch(messages.at(-1).text,/Open confirmed signals/);
 ledger={...ledger,checkedAt:stamp-5*interval}; await ask();
 assert.match(messages.at(-1).text,/unavailable or stale/);
 const before=messages.length, oldReads=reads, oldMembership=membership;
 await ask({group:-9982}); assert.equal(membership,oldMembership);
 await ask({secret:'invalid'}); assert.equal(membership,oldMembership);
 size=3; await ask(); assert.equal(reads,oldReads); assert.equal(messages.length,before);
 size=2;
 const preAttempts=attempts.length;
 uncertain=true; await ask({id:8001});
 uncertain=false; await ask({id:8001});
 assert.equal(attempts.length,preAttempts+1,'uncertain delivery is never retried after a duplicate webhook');
 await ask({id:8002,messageDate:1}); assert.equal(attempts.length,preAttempts+1);
 await ask({id:8003}); assert.equal(attempts.length,preAttempts+2,'explicit new requests still get a reply');
}finally{globalThis.fetch=realFetch;}
console.log('Phase 5 webhook fixture: one incident across open/repeat/recovery, accurate private digest, duplicate suppression, stale caution, and scope passed without network.');
