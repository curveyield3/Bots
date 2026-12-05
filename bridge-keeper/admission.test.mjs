import test from 'node:test';
import assert from 'node:assert/strict';
import {assess} from './admission.mjs';
const a=n=>'0x'+n.repeat(40), h=n=>'0x'+n.repeat(64);
const fixture=()=>({route:{enabled:true,id:'native-out',sourceChainId:7333,destinationChainId:42161,sourceGateway:a('1'),outbox:a('2'),safe:a('3'),maxFeeWei:'500'},quote:{authenticated:true,routeId:'native-out',sourceChainId:7333,destinationChainId:42161,recipient:a('4'),sender:a('5'),expiresAt:1050,feeWei:'300',asset:a('6'),amount:'100'},source:{chainId:7333,txHash:h('7'),blockHash:h('8'),success:true,finalized:true,blockTimestamp:1049,eligibleMessageCount:1,message:{txHash:h('7'),messageHash:h('9'),gateway:a('1'),sender:a('5'),recipient:a('4'),destinationChainId:42161,logIndex:2,asset:a('6'),amount:'100'},feeTransfers:[{txHash:h('7'),from:a('5'),to:a('3'),data:'0x',value:'300',success:true}]},destination:{chainId:42161,outbox:a('2'),messageHash:h('9'),spent:false,proofVerified:true,confirmedRoot:true,simulationOk:true}});
test('admits an exact confirmed paid transfer only in dry-run mode',()=>assert.equal(assess(fixture()).status,'eligible-dry-run'));
for (const [name,mutate,status] of [
  ['unauthenticated quote',f=>f.quote.authenticated=false,'ineligible'],
  ['fee cannot be shared across multiple bridge messages',f=>f.source.eligibleMessageCount=2,'ineligible'],
  ['wrong chain',f=>f.source.chainId=1,'ineligible'],
  ['unfinalized source',f=>f.source.finalized=false,'pending'],
  ['expired quote at inclusion',f=>f.source.blockTimestamp=1051,'ineligible'],
  ['wrong recipient',f=>f.source.message.recipient=a('a'),'ineligible'],
  ['wrong amount',f=>f.source.message.amount='101','ineligible'],
  ['unpaid',f=>f.source.feeTransfers=[],'ineligible'],
  ['unrelated fee transaction',f=>f.source.feeTransfers[0].txHash=h('a'),'ineligible'],
  ['ambiguous double match',f=>f.source.feeTransfers.push(f.source.feeTransfers[0]),'ineligible'],
  ['receipt does not prove fee trace',f=>delete f.source.feeTransfers,'pending'],
  ['destination proof is for another message',f=>f.destination.messageHash=h('a'),'pending'],
  ['root unconfirmed',f=>f.destination.confirmedRoot=false,'pending'],
  ['already spent',f=>f.destination.spent=true,'already-settled'],
  ['failed simulation',f=>f.destination.simulationOk=false,'pending']
]) test(name,()=>{const f=fixture();mutate(f);assert.equal(assess(f).status,status);});
