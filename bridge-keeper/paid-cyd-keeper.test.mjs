import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BRIDGE} from './orbit-readonly.mjs';
import {processPaidCydClaim as process} from './paid-cyd-keeper.mjs';
import {validatePaidCydSource as verify,nativeCydWithdrawPolicy as rule} from './paid-cyd-source.mjs';
import {sealOfflineQuote} from './quote-envelope.mjs';
const hash=(c)=>'0x'+c.repeat(64), addr=(c)=>'0x'+c.repeat(40), keeper=addr('1'), receiver=addr('2'), to=addr('3'), sender=addr('4');
const sourceHash=hash('1'), sourceBlock=hash('2'), messageHash=hash('3'), confirmedRoot=hash('4');
const c={status:'verified-unsigned-claim',asset:'CYD',sourceHash,sourceBlock,messageHash,confirmedRoot,sender,recipient:to,amount:'15',
 transaction:{chainId:42161,to:BRIDGE.outbox,from:keeper,value:'0x0',data:'0x08635a9501'}};
const now=1000;
const q={quoteId:'f'.repeat(32),routeId:rule.id,routeRevision:rule.revision,sourceChainId:7333,destinationChainId:42161,sourceGateway:rule.sourceGateway,
 safe:rule.safe,sender,recipient:to,asset:rule.assets[0],amount:c.amount,protocolFeeWei:'100',automationFeeWei:'100000',feeWei:'100100',issuedAt:100,expiresAt:200};
const key=Buffer.alloc(32,1), keys=new Map([['qa',key]]), envelope=sealOfflineQuote(q,'qa',key);
const transfers=[{to:rule.safe,value:q.protocolFeeWei},{to:receiver,value:q.automationFeeWei}].map(p=>({...p,success:true,txHash:sourceHash,from:sender,data:'0x'}));
const trace={status:'read_only_evidence',chainId:7333,txHash:sourceHash,blockHash:sourceBlock,feeTransfers:transfers};
const v={claim:c,storedEnvelope:envelope,keys,sourceInclusionTime:150,keeperFeeReceiver:receiver,maxFeeWei:'200000',readFees:async()=>trace};
test('authenticated matching quote and both exact finalized fee transfers',async()=>assert.equal((await verify(v)).feeRecord.automationWei,q.automationFeeWei));
test('missing trace, wrong block, duplicate, wrong payer and expired quote all reject',async()=>{
 for(const t of [{status:'pending'},{...trace,blockHash:hash('a')},{...trace,feeTransfers:[...transfers,transfers[0]]},{...trace,feeTransfers:[transfers[0],{...transfers[1],from:to}]}])
   assert.equal(await verify({...v,readFees:async()=>t}),null);
 assert.equal(await verify({...v,sourceInclusionTime:201}),null);
});
function fixture(over={}){
 const states=[];let submitted=0;
 const f={sourceHash,keeper,parent:async method=>({eth_estimateGas:'0x5208',eth_gasPrice:'0x1',eth_getBalance:'0x186a0'})[method],child:async()=>null,
 latestConfirmationBlock:async()=>'0x1',preview:async()=>c,clock:()=>now*1000,
 acquireFundingEvidence:async()=>({...await verify(v),sponsor:{providerApproved:true,chainId:42161,messageHash,reservedWei:'100000',expiresAt:1005},
   rate:{verified:true,sourceChainId:7333,destinationChainId:42161,sourceWei:'1',destinationWei:'1',observedAt:now}}),
 journal:{reserve:async()=>{states.push('reserved'); return true;},finish:async(_,x)=>states.push(x.state)},
 transport:{submit:async(tx)=>{assert.equal(tx.value,'0x0');assert.equal(tx.to,BRIDGE.outbox);submitted++;return hash('a');}},...over};
 return {f,states,count:()=>submitted};
}
test('settles eligible funded claims with no per-claim signed approval or wallet input',async()=>{
 const x=fixture();assert.equal((await process(x.f)).status,'submitted-awaiting-final-receipt');assert.equal(x.count(),1);assert.deepEqual(x.states,['reserved','submitted']);
});
test('zero destination ETH stops before requesting a signature',async()=>{
 const x=fixture({parent:async method=>({eth_estimateGas:'0x5208',eth_gasPrice:'0x1',eth_getBalance:'0x0'})[method]});
 assert.equal((await process(x.f)).reason,'destination-eth-unavailable');assert.equal(x.count(),0);
});
test('unpaid fee and duplicate reservation both fail closed',async()=>{
 const a=fixture({acquireFundingEvidence:async()=>null});
 assert.equal((await process(a.f)).reason,'unverified-native-cyd-fee-payment');assert.equal(a.count(),0);
 const b=fixture({journal:{reserve:async()=>false,finish:async()=>{throw Error('unexpected');}}});
 assert.equal((await process(b.f)).reason,'duplicate-or-unavailable-journal');assert.equal(b.count(),0);
});
test('unknown submission is journaled and not implicitly retried',async()=>{
 const x=fixture({transport:{submit:async()=>{throw Error('timed out');}}});
 assert.equal((await process(x.f)).status,'submission-uncertain');assert.deepEqual(x.states,['reserved','submission-uncertain']);
});
