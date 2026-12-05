import {test} from 'node:test';import assert from 'node:assert/strict';import {BRIDGE} from './orbit-readonly.mjs';import {findLatestFinalizedConfirmation as find} from './confirmation-source.mjs';
const h=c=>'0x'+c.repeat(64), a=h('1'), block=h('2'), confirmation='0xfc42829b29c259a7370ab56c8f69fce23b5f351a9ce151da453281993ec0090c';
const log={address:BRIDGE.rollup,blockHash:block,blockNumber:'0xf',topics:[confirmation,a]};
const call=(chosen=log)=>async(method,args)=>{
 if(method==='eth_chainId')return BRIDGE.parentChain;
 if(method==='eth_call')return args[0].data==='0x353325e0'?h('4'):a;
 if(method==='eth_getBlockByNumber')return args[0]==='finalized'?{number:'0x20',hash:h('3')}:{number:'0xf',hash:block};
 if(method==='eth_getLogs')return BigInt(args[0].fromBlock)<=15n?[chosen]:[];throw Error('unexpected RPC');
};
test('finds the exact active assertion across bounded finalized ranges',async()=>assert.equal(await find(call(),{fromBlock:'0x0',window:12,maxWindows:2}),'0xf'));
test('rejects an inconsistent or stale confirmation log',async()=>{
 assert.equal(await find(call({...log,blockHash:h('3')}),{fromBlock:'0x0',window:12,maxWindows:2}),null);
 assert.equal(await find(call(),{fromBlock:'0x0',window:12,maxWindows:1}),null);
});
