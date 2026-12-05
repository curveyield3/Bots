import {BRIDGE} from './orbit-readonly.mjs';
import {successfulNativeFees} from './fee-trace.mjs';
const h=/^0x[0-9a-f]{64}$/i;
const q=/^0x(?:0|[1-9a-f][0-9a-f]*)$/i;
const addr=/^0x[0-9a-f]{40}$/i;
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
const pending=reason=>({status:'pending',reason,feeTransfers:null});
export async function readNativeFeeEvidence(txHash,{fetcher=fetch,timeoutMs=6500,privateTraceRpc}={}){
 if(!h.test(txHash??''))throw new Error('invalid transaction hash');
 const rpc=async(method,params)=>{
  const r=await fetcher(BRIDGE.childRpc,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(timeoutMs)});
  if(!r.ok)throw Error('rpc_http');
  const v=await r.json();
  if(v?.id!==1||v.jsonrpc!=='2.0'||v.error||!Object.hasOwn(v,'result'))throw Error('rpc_result');
  return v.result;
 };
 try{
  if(await rpc('eth_chainId',[])!==BRIDGE.childChain)return pending('chain_mismatch');
  const [receipt,head]=await Promise.all([rpc('eth_getTransactionReceipt',[txHash]),rpc('eth_getBlockByNumber',['finalized',false])]);
  if(!receipt||receipt.status!=='0x1'||!same(receipt.transactionHash,txHash)||!h.test(receipt.blockHash)||!q.test(receipt.blockNumber)||!addr.test(receipt.from)||!addr.test(receipt.to))return pending('receipt_invalid');
  if(!head||!q.test(head.number)||!h.test(head.hash)||BigInt(head.number)<BigInt(receipt.blockNumber))return pending('receipt_not_finalized');
  const block=await rpc('eth_getBlockByNumber',[receipt.blockNumber,false]);
  if(!same(block?.hash,receipt.blockHash)||block.number!==receipt.blockNumber)return pending('noncanonical_receipt');
  let trace;
  try{
    const traceArgs=[txHash,{tracer:'callTracer',timeout:'5s',tracerConfig:{onlyTopCall:false,withLog:false}}];
    if(privateTraceRpc!==undefined){
      if(typeof privateTraceRpc!=='function'||await privateTraceRpc('eth_chainId',[])!==BRIDGE.childChain)return pending('private_trace_chain_mismatch');
      const privateBlock=await privateTraceRpc('eth_getBlockByNumber',[receipt.blockNumber,false]);
      const privateReceipt=await privateTraceRpc('eth_getTransactionReceipt',[txHash]);
      if(!same(privateBlock?.hash,receipt.blockHash)||privateBlock?.number!==receipt.blockNumber||
         !same(privateReceipt?.transactionHash,txHash)||!same(privateReceipt?.blockHash,receipt.blockHash)||
         !same(privateReceipt?.from,receipt.from)||!same(privateReceipt?.to,receipt.to)||privateReceipt?.status!=='0x1')
        return pending('private_trace_receipt_mismatch');
      trace=await privateTraceRpc('debug_traceTransaction',traceArgs);
    } else trace=await rpc('debug_traceTransaction',traceArgs);
  }
  catch{return pending('canonical_trace_unavailable');}
  const [after,afterReceipt]=await Promise.all([rpc('eth_getBlockByNumber',[receipt.blockNumber,false]),rpc('eth_getTransactionReceipt',[txHash])]);
  if(!same(after?.hash,receipt.blockHash)||after.number!==receipt.blockNumber||!same(afterReceipt?.transactionHash,txHash)||!same(afterReceipt?.blockHash,receipt.blockHash)||afterReceipt.blockNumber!==receipt.blockNumber||!same(afterReceipt.from,receipt.from)||!same(afterReceipt.to,receipt.to)||afterReceipt.status!=='0x1')return pending('canonical_receipt_changed');
  const feeTransfers=successfulNativeFees({receipt:{chainId:7333,success:true,from:receipt.from,to:receipt.to,txHash,blockHash:receipt.blockHash},trace,queriedTxHash:txHash,receiptBlockHash:after.hash,expectedChainId:7333});
  if(feeTransfers===null)return pending('trace_unusable');
  return {status:'read_only_evidence',chainId:Number(BigInt(BRIDGE.childChain)),txHash,blockHash:receipt.blockHash,feeTransfers};
 }catch{return pending('canonical_rpc_unavailable');}
}
