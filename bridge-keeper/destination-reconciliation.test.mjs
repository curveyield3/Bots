import assert from 'node:assert/strict';
import test from 'node:test';
import {BRIDGE} from './orbit-readonly.mjs';
import {reconcileNativeDestinationCost as read} from './destination-reconciliation.mjs';
const h=c=>'0x'+c.repeat(64),word=n=>BigInt(n).toString(16).padStart(64,'0'),topic=n=>'0x'+word(n),addr=n=>'0x'+word(n).slice(-40);
const source=h('a'),destination=h('b'),sourceBlock=h('c'),parentBlock=h('d');
const outEvent='0x20af7f3bbfe38132b8900ae295cd9c8d1914be7052d061a511f3f728dab18964';
const sendEvent='0x3e7aafa77dbf186b7fd488006beff893744caa3c4f6f299e8a709fa2087374fc';
function fixture(fault){
 const s={transactionHash:source,blockHash:sourceBlock,blockNumber:'0x2a',status:'0x1',logs:[{address:addr(100),topics:[sendEvent,topic(3),h('e'),topic(7)],transactionHash:source,blockHash:sourceBlock,blockNumber:'0x2a',logIndex:'0x1',data:'0x'+[2,42,55,67,100,192,0].map(word).join('')}]};
 const p={blockHash:parentBlock,blockNumber:'0x38',transactionIndex:'0x0',from:addr(5),to:BRIDGE.outbox};
 const values=[288,7,2,3,42,55,67,fault==='amount'?101:100,352,1,55,0];
 const tx={...p,hash:destination,input:'0x08635a95'+values.map(word).join('')};
 if(fault==='indirect')tx.to=addr(20);
 const log={address:BRIDGE.outbox,topics:[outEvent,topic(3),topic(2),topic(0)],data:topic(fault==='index'?8:7),transactionHash:destination,blockHash:parentBlock,blockNumber:'0x38'};
 const r={...p,transactionHash:destination,status:'0x1',logs:fault==='duplicate'?[log,log]:[log],gasUsed:'0x2d2a8',effectiveGasPrice:fault==='gas'?'0x0':'0x1312d00'};
 let canonical=0;
 return {child:async(m,args)=>m==='eth_chainId'?BRIDGE.childChain:m==='eth_getTransactionReceipt'?s:args[0]==='finalized'?{number:fault==='source-finality'?'0x29':'0x2a',hash:sourceBlock}:{number:'0x2a',hash:sourceBlock,timestamp:'0x43'},
   parent:async(m,args)=>{if(m==='eth_chainId')return fault==='network'?'0x1':BRIDGE.parentChain;if(m==='eth_getTransactionByHash')return tx;if(m==='eth_getTransactionReceipt')return r;if(m==='eth_getBlockByNumber'){if(args[0]==='finalized')return {number:fault==='finality'?'0x37':'0x39',hash:h('f')};canonical++;return {number:'0x38',hash:fault==='moved'&&canonical>1?h('f'):parentBlock,transactions:[fault==='inclusion'?h('0'):destination]};}throw Error('unexpected');}};
}
test('canonical direct native delivery has an actual cost in ETH without authorizing anything',async()=>{
 const r=await read(source,destination,fixture());assert.equal(r.status,'verified_historical_cost');assert.equal(r.denomination,'ETH');assert.equal(r.costWei,(BigInt('0x2d2a8')*20000000n).toString());assert.equal(r.payer,addr(5));assert.equal(r.authorizesDelivery,false);assert.equal(r.sequenceIndex,'7');
});
for(const [fault,reason] of [['amount','outbox_calldata_mismatch'],['index','outbox_event_mismatch'],['duplicate','outbox_event_mismatch'],['gas','invalid_gas_receipt'],['indirect','not_direct_successful_outbox'],['finality','unverified_destination_finality'],['source-finality','unverified_source'],['inclusion','unverified_destination_inclusion'],['network','wrong_destination_chain'],['moved','destination_block_changed']])test('fails closed: '+fault,async()=>assert.deepEqual(await read(source,destination,fixture(fault)),{status:'pending',reason}));
test('historical costs never attach to a different recorded source block, message or log',async()=>{
 for(const fields of [{expectedSourceBlockHash:h('0')},{expectedSourceMessageHash:h('0')},{expectedLogIndex:'2'}]){
  assert.deepEqual(await read(source,destination,{...fixture(),...fields}),{status:'pending',reason:'source_no_longer_matches_record'});
 }
 const ok=await read(source,destination,{...fixture(),expectedSourceBlockHash:sourceBlock,expectedSourceMessageHash:h('e'),expectedLogIndex:'1'});
 assert.equal(ok.status,'verified_historical_cost');
});
