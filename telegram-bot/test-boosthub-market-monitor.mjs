import assert from 'node:assert/strict';
import {parseBoostHubMarketSnapshot,probeBoostHubMarket,sampleBoostHubMarketAlarm} from './src/boosthub-market-monitor.js';

const now=Date.parse('2026-12-05T05:34:00.000Z'), at=new Date(now-1000).toISOString();
const sdcrv={id:'sdcrv',chainId:1,status:'current',observedAt:at,blockNumber:26561902,
 stakingAddress:'0x1a0263873c7671691eff84b20666ed1fb2337967',vaultAddress:'0x47c6ce915e24e50a5aa98e10d310968a554ee8af',
 stakingAprPercent:35,stakingAprStatus:'live',vaultApyPercent:42,vaultYieldSource:'boosthub-frontend-daily-compounding'};
const report={service:'CurveYield APR API',version:2,rateUnit:'percent',retrievedAt:new Date(now).toISOString(),lockers:[sdcrv]};
const clean=parseBoostHubMarketSnapshot(report,now);
assert.deepEqual(clean.rows[0].values,{stakingAprPercent:35,vaultApyPercent:42});
const withRow=(patch)=>parseBoostHubMarketSnapshot({...report,lockers:[{...sdcrv,...patch}]},now);
assert.deepEqual(withRow({stakingAprStatus:'historical'}).rows[0].values,{vaultApyPercent:42});
assert.deepEqual(withRow({vaultYieldSource:'fallback_indexer',stakingAprPercent:0}).rows[0].values,{stakingAprPercent:0});
for(const patch of [{status:'historical'},{chainId:252},{vaultAddress:'0x'+'0'.repeat(40)},
 {observedAt:new Date(now-31*60000).toISOString()},{observedAt:new Date(now+31*1000).toISOString()},
 {blockNumber:0},{stakingAprPercent:'35',vaultApyPercent:null}]){
 assert.equal(withRow(patch).ok,false);
}
assert.equal(parseBoostHubMarketSnapshot({...report,lockers:[sdcrv,sdcrv]},now).ok,false);
assert.equal(parseBoostHubMarketSnapshot({...report,rateUnit:'decimal'},now).ok,false);
assert.equal(parseBoostHubMarketSnapshot({...report,version:3},now).ok,false);
const good=await probeBoostHubMarket({now:()=>now,fetcher:async(url,request)=>{
 assert.equal(url,'https://api.curveyield.com/');assert.equal(request.method,'GET');assert.equal(request.redirect,'manual');
 return Response.json(report);
}});
assert.equal(good.ok,true);
assert.equal((await probeBoostHubMarket({fetcher:async()=>new Response('x',{status:302})})).ok,false);
assert.equal((await probeBoostHubMarket({fetcher:async()=>new Response('x'.repeat(16385),{headers:{'content-type':'application/json'}})})).reason,'oversize');
const data=new Map(),logs=[];
const storage={async get(k){return data.get(k)},async put(k,v){data.set(k,v)}};
let counter=0;
async function sample(block,value,expected){
 const current=now+counter++*600000;
 const seen=block?{ok:true,reason:'observed',rows:[{id:'sdcrv',values:{stakingAprPercent:value},chainId:1,block,at:current-1000}]}:{ok:false,reason:'unavailable',rows:[]};
 const opts={probe:async()=>seen,log:x=>logs.push(JSON.parse(x))};
 assert.equal(await sampleBoostHubMarketAlarm(storage,current,opts),true);
 assert.equal(logs.at(-1).results[0].outcome,expected);
 assert.equal(await sampleBoostHubMarketAlarm(storage,current,opts),false);
 assert.equal(logs.length,counter);
}
await sample(100,10,'baseline');
await sample(101,12.5,'normal');
await sample(102,14,'movement_pending');
await sample(102,80,'waiting_for_new_block');
await sample(101,99,'unverified');
await sample(103,14,'movement_pending');
await sample(null,null,'unverified');
await sample(104,14,'movement_pending');
await sample(105,14,'movement_confirmed');
await sample(106,14,'movement_open');
await sample(107,10.6,'recovery_pending');
await sample(108,10.7,'recovered');
assert.equal(logs.filter(x=>x.results[0].outcome==='movement_confirmed').length,1);
console.log('BoostHub monitor: fixed public source, per-locker identity/freshness, APR/APY separation, repeated reads and confirmed movement/recovery');

