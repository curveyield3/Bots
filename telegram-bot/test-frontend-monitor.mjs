import assert from 'node:assert/strict';
import {checkPublicFrontend,updateFrontendMonitor} from './src/frontend-monitor.js';
const html=(body,status=200)=>new Response(body,{status,headers:{'content-type':'text/html; charset=utf-8'}});
const first=await checkPublicFrontend({fetcher:async(url,request)=>{assert.equal(url,'https://curveyield.com/');assert.equal(request.redirect,'manual');return html('<html><title>CurveYield - More Yield</title></html>');}});
assert.deepEqual(first,{ok:true,reason:'expected_title'});
assert.equal((await checkPublicFrontend({fetcher:async()=>html('proxy error',503)})).reason,'http_status');
assert.equal((await checkPublicFrontend({fetcher:async()=>html('<title>Lookalike</title>')})).reason,'title_missing');
assert.equal((await checkPublicFrontend({fetcher:async()=>html(' '.repeat(8192)+'<title>CurveYield - More Yield</title>')})).reason,'title_missing');
assert.equal((await checkPublicFrontend({timeoutMs:10,fetcher:async(_,r)=>new Promise((_,reject)=>r.signal.addEventListener('abort',reject,{once:true}))})).reason,'timeout');
let state;const steps=[];for(const sample of [true,true,false,true,false,false,true,true]){state=updateFrontendMonitor(state,sample);if(state.transition)steps.push(state.transition);}
assert.deepEqual(steps,['healthy','unhealthy','healthy']);
console.log('Frontend monitor: exact target, bounded expected-page read, timeout, and two-sample incident/recovery passed');
