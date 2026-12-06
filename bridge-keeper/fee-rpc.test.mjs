import test from 'node:test';
import assert from 'node:assert/strict';
import {readNativeFeeEvidence} from './fee-rpc.mjs';
import {assess} from './admission.mjs';
const a=n=>'0x'+n.repeat(40),h=n=>'0x'+n.repeat(64);
const receipt={status:'0x1',transactionHash:h('3'),blockHash:h('4'),blockNumber:'0x4',from:a('1'),to:a('2')};
function fake({change=false,deny=false,behind=false,receiptChange=false,badHeight=false}={}){
 let blocks=0, receipts=0;
 return async(_host,req)=>{
  const {method,params}=JSON.parse(req.body);
  let result;
  if(method==='eth_chainId')result='0x1ca5';
  else if(method==='eth_getTransactionReceipt')result=receiptChange&&++receipts===2?{...receipt,from:a('9')}:receipt;
  else if(method==='eth_getBlockByNumber')result=params[0]==='finalized'?{number:behind?'0x3':'0x7',hash:h('8')}:{number:badHeight?'0x5':'0x4',hash:change&&++blocks===2?h('9'):h('4')};
  else if(method==='debug_traceTransaction'){
   if(deny)return Response.json({jsonrpc:'2.0',id:1,error:{code:-32601}});
   assert.deepEqual(params[0],h('3'));
   result={type:'CALL',from:a('1'),to:a('2'),input:'0x1234',calls:[{type:'CALL',from:a('2'),to:a('5'),input:'0x',value:'0x64'}]};
  }else throw Error('unexpected method');
  return Response.json({jsonrpc:'2.0',id:1,result});
 };
}
test('accepts read-only fee evidence from one exact pinned receipt',async()=>assert.equal((await readNativeFeeEvidence(h('3'),{fetcher:fake()})).feeTransfers[0].value,'100'));
test('unavailable trace does not imply no fee or authorize settlement',async()=>assert.equal((await readNativeFeeEvidence(h('3'),{fetcher:fake({deny:true})})).reason,'canonical_trace_unavailable'));
test('does not accept evidence after a block recheck changes',async()=>assert.equal((await readNativeFeeEvidence(h('3'),{fetcher:fake({change:true})})).reason,'canonical_receipt_changed'));
test('does not query an unfinalized trace',async()=>assert.equal((await readNativeFeeEvidence(h('3'),{fetcher:fake({behind:true})})).reason,'receipt_not_finalized'));

test('rejects a canonical block response with wrong height',async()=>assert.equal((await readNativeFeeEvidence(h('3'),{fetcher:fake({badHeight:true})})).reason,'noncanonical_receipt'));
test('rejects changed receipt sender after trace',async()=>assert.equal((await readNativeFeeEvidence(h('3'),{fetcher:fake({receiptChange:true})})).reason,'canonical_receipt_changed'));
test('RPC evidence composes with admission without implying gas coverage',async()=>{
 const e=await readNativeFeeEvidence(h('3'),{fetcher:fake()});
 assert.deepEqual([e.status,e.chainId,e.txHash,e.blockHash],['read_only_evidence',7333,h('3'),h('4')]);
 const route={enabled:true,id:'mock-native',sourceChainId:7333,destinationChainId:42161,sourceGateway:a('6'),safe:a('5'),outbox:a('7'),maxFeeWei:'500'};
 const quote={authenticated:true,routeId:route.id,sourceChainId:7333,destinationChainId:42161,sender:a('2'),recipient:a('8'),asset:a('9'),amount:'20',feeWei:'100',expiresAt:200};
 const source={chainId:7333,txHash:h('3'),blockHash:h('4'),success:true,finalized:true,blockTimestamp:199,eligibleMessageCount:1,message:{txHash:h('3'),gateway:a('6'),sender:a('2'),recipient:a('8'),asset:a('9'),amount:'20',destinationChainId:42161,messageHash:h('6'),logIndex:1},feeEvidence:e};
 const destination={chainId:42161,outbox:a('7'),messageHash:h('6'),spent:false,proofVerified:true,confirmedRoot:true,simulationOk:true};
 assert.equal(assess({route,quote,source,destination}).reason,'delivery-cost-evidence-unavailable');
 assert.equal(assess({route,quote,source:{...source,blockHash:h('9')},destination}).reason,'fee-evidence-receipt-mismatch');
});
