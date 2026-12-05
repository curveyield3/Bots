import test from 'node:test';
import assert from 'node:assert/strict';
import {readNativeFeeEvidence} from './fee-rpc.mjs';
const a=n=>'0x'+n.repeat(40),h=n=>'0x'+n.repeat(64);
const receipt={status:'0x1',transactionHash:h('3'),blockHash:h('4'),blockNumber:'0x4',from:a('1'),to:a('2')};
function fake({change=false,deny=false,behind=false}={}){
 let blocks=0;
 return async(_host,req)=>{
  const {method,params}=JSON.parse(req.body);
  let result;
  if(method==='eth_chainId')result='0x1ca5';
  else if(method==='eth_getTransactionReceipt')result=receipt;
  else if(method==='eth_getBlockByNumber')result=params[0]==='finalized'?{number:behind?'0x3':'0x7',hash:h('8')}:{number:'0x4',hash:change&&++blocks===2?h('9'):h('4')};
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
