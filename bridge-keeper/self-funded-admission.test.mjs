import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileBridgeFunding as verify} from './self-funded-admission.mjs';
const h=c=>'0x'+c.repeat(64);
function f(){return {
 now:1000,quote:{authenticated:true,quoteId:'q',sourceChainId:7333,destinationChainId:42161,automationFeeWei:'210',protocolFeeWei:'40',feeWei:'250',recipient:'0x'+('1'.repeat(40)),amount:'99'},
 feeRecord:{quoteId:'q',sourceChainId:7333,destinationChainId:42161,sourceBlock:h('a'),sourceTx:h('b'),messageHash:h('c'),protocolWei:'40',automationWei:'210',totalWei:'250'},
 claim:{status:'verified-unsigned-claim',sourceBlock:h('a'),sourceHash:h('b'),messageHash:h('c'),recipient:'0x'+('1'.repeat(40)),amount:'99',transaction:{chainId:42161}},
 gas:{chainId:42161,limit:'7',maxFeePerGas:'5',maxAdditionalFeeWei:'2'},
 sponsor:{providerApproved:true,chainId:42161,messageHash:h('c'),reservedWei:'37',expiresAt:1010},
 rate:{verified:true,sourceChainId:7333,destinationChainId:42161,sourceWei:'11',destinationWei:'2',observedAt:990}
};}
test('bridging fee covers a separate no-top-up destination reserve with upward rounding',()=>{
 assert.deepEqual(verify(f()),{covered:true,maximumDestinationGasWei:'37',maximumSourceReimbursementWei:'204',authorizesDelivery:false});
});
for(const [name,change,reason] of [
 ['even full source fee is not destination gas',o=>delete o.sponsor,'destination-gas-not-reserved'],
 ['expired reservation',o=>o.sponsor.expiresAt=1000,'destination-gas-not-reserved'],
 ['wrong sponsor message',o=>o.sponsor.messageHash=h('b'),'destination-gas-not-reserved'],
 ['wrong chain reservation',o=>o.sponsor.chainId=7333,'destination-gas-not-reserved'],
 ['cannot spend protocol revenue for gas',o=>{o.quote.automationFeeWei=o.feeRecord.automationWei='203';o.quote.protocolFeeWei=o.feeRecord.protocolWei='47';},'automation-fee-insufficient'],
 ['stale exchange rate',o=>o.rate.observedAt=879,'conversion-not-verified'],
 ['conflicting source and claim',o=>o.claim.sourceBlock=h('d'),'bridge-fee-not-bound'],
 ['minimum gas price does not bound total fees',o=>delete o.gas.maxAdditionalFeeWei,'missing-destination-gas-bound']]){
 test(name,()=>{const x=f();change(x);assert.equal(verify(x).reason,reason);});
}
