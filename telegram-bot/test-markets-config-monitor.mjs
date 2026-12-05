import assert from 'node:assert/strict';
import {CHECKPOINT,PROVIDERS} from './src/fraxtal-rpc-transport.js';
import {probeFraxtalMarketsConfig,sampleFraxtalMarketsAlarm} from './src/markets-config-monitor.js';

const block='0x2abdec8', blockHash='0x'+'a'.repeat(64), core='0xcce2862aed7f2248063c3dcf6906582166c2b6ca';
const irm='0xf908a90a9e9a8e904ee884b82521e34996316373', owner='0xc715fc8944d565e27cc5598d8aeabb42e4ce71a0';
const now=Date.parse('2026-12-05T05:30:00Z'),timestamp='0x'+(now/1000-900).toString(16);
const word=(value)=>'0x'+value.replace(/^0x/,'').padStart(64,'0');
function scenario(mode='normal'){
 const calls=[];const fetcher=async(url,request)=>{
  assert.equal(url,PROVIDERS[0]); assert.equal(request.method,'POST'); assert.equal(request.redirect,'manual');
  const {id,method,params}=JSON.parse(request.body); calls.push([method,params]);
  const b={number:block,hash:blockHash,timestamp};let result;
  if(method==='eth_chainId')result=mode==='wrong-chain'?'0x1':'0xfc';
  else if(method==='eth_getBlockByNumber'){
   if(params[0]===CHECKPOINT.block)result={number:CHECKPOINT.block,hash:mode==='wrong-checkpoint'?blockHash:CHECKPOINT.hash};
   if(params[0]==='finalized')result={...b,timestamp:mode==='stale'?'0x1':timestamp};
   if(params[0]===block)result={...b,hash:mode==='changed'?'0x'+'b'.repeat(64):blockHash};
  }else if(method==='eth_call'){
   assert.equal(params[1],block);
   const {to,data}=params[0];
   if(to===core&&data==='0x8da5cb5b')result=word(mode==='zero-owner'?'0x0':owner);
   else if(to===irm&&data==='0x3acb5624')result=word(mode==='different-market'?owner:core);
   else if(to===core&&data==='0xf2b863ce'+word(irm).slice(2))result=word(mode==='bad-decode'?'2':mode==='disabled'?'0':'1');
   else throw Error('unexpected surface');
  }
  return Response.json({jsonrpc:'2.0',id,result});
 };
 return {calls,run:()=>probeFraxtalMarketsConfig({fetcher,now:()=>now})};
}
const normal=scenario(),good=await normal.run();
assert.deepEqual(good.checks,{ownerIsNonzero:true,irmPointsToMarket:true,irmEnabled:true});
assert.equal(normal.calls.length,7);
assert.deepEqual(normal.calls.map(x=>x[0]),['eth_chainId','eth_getBlockByNumber','eth_getBlockByNumber','eth_call','eth_call','eth_call','eth_getBlockByNumber']);
for(const [mode,reason] of [['stale','finalized_head_stale_or_invalid'],['changed','finalized_block_changed'],
 ['bad-decode','malformed_configuration'],['wrong-chain','unavailable'],['wrong-checkpoint','unavailable']]){
 const s=scenario(mode);assert.deepEqual(await s.run(),{ok:false,reason});
 if(['stale','wrong-chain','wrong-checkpoint'].includes(mode))assert.ok(s.calls.every(x=>x[0]!=='eth_call'));
}
for(const [mode,field] of [['zero-owner','ownerIsNonzero'],['different-market','irmPointsToMarket'],['disabled','irmEnabled']]){
 const result=await scenario(mode).run();assert.equal(result.ok,true);assert.equal(result.checks[field],false);
}
const data=new Map(),logs=[];
const storage={async get(k){return data.get(k)},async put(k,v){data.set(k,v)}};
const snapshot=(height,v=good.value,h=blockHash)=>({...good,block:height,blockHash:h,value:v});
const changed={...good.value,irmEnabled:false},other={...good.value,owner:'0x'+'b'.repeat(40)};
let counter=0;
async function sample(s,outcome){
 const time=now+counter++*600000;
 async function run(){return sampleFraxtalMarketsAlarm(storage,time,{probe:async()=>s,log:x=>logs.push(JSON.parse(x))});}
 assert.equal(await run(),true);assert.equal(logs.at(-1).outcome,outcome);
 assert.equal(await run(),false);assert.equal(logs.length,counter);
}
await sample(snapshot(100),'baseline_pending');
await sample(snapshot(100),'waiting_for_new_finalized_block');
await sample(snapshot(101),'baseline_confirmed');
await sample(snapshot(102,changed),'configuration_change_pending');
await sample(snapshot(103,other),'configuration_change_pending');
await sample({ok:false,reason:'unavailable'},'unverified');
assert.equal(logs.at(-1).value,undefined);
await sample(snapshot(104,changed),'configuration_change_pending');
await sample(snapshot(104,changed,'0x'+'b'.repeat(64)),'unverified');
await sample(snapshot(103,changed),'unverified');
await sample(snapshot(105,changed),'configuration_change_pending');
await sample(snapshot(106,changed),'configuration_change_confirmed');
await sample(snapshot(107,changed),'unchanged');
assert.equal(logs.filter(x=>x.outcome==='configuration_change_confirmed').length,1);
console.log('Fraxtal Markets monitor: exact read surfaces, canonical finality, decode, bounded scope, and durable two-block confirmation verified');

