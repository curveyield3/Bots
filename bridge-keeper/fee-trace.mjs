const address=/^0x[0-9a-f]{40}$/i;
const hash=/^0x[0-9a-f]{64}$/i;
const hex=/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i;
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
const known=new Set(['CALL','CALLCODE','DELEGATECALL','STATICCALL','CREATE','CREATE2','SELFDESTRUCT']);
/**
 * Interpret bounded Geth/Arbitrum callTracer receipt evidence fetched by a trusted adapter.
 * A canonical receipt check outside this function remains mandatory. Missing and malformed
 * evidence returns null, never an empty proof or a fee inferred from balance differences.
 */
export function successfulNativeFees({receipt,trace,queriedTxHash,receiptBlockHash,expectedChainId}){
 if(!receipt||receipt.chainId!==expectedChainId||receipt.success!==true||!hash.test(receipt.txHash)||!hash.test(receipt.blockHash)||!same(receipt.txHash,queriedTxHash)||!same(receipt.blockHash,receiptBlockHash)||!trace||trace.type!=='CALL'||trace.error||trace.revertReason)return null;
 if(receipt.from&&!same(trace.from,receipt.from))return null;
 if(receipt.to&&!same(trace.to,receipt.to))return null;
 const found=[];const seen=new Set();const stack=[{frame:trace,depth:0}];
 while(stack.length){
  const {frame,depth}=stack.pop();
  if(!frame||typeof frame!=='object'||Array.isArray(frame)||depth>64||seen.size>=2048||seen.has(frame)||!known.has(frame.type))return null;
  seen.add(frame);
  if(frame.error||frame.revertReason)continue;
  if(frame.calls!==undefined&&!Array.isArray(frame.calls))return null;
  if(frame.type==='CALL'){
   if(!address.test(frame.from)||!address.test(frame.to)||typeof frame.input!=='string'||!/^0x(?:[0-9a-f]{2})*$/i.test(frame.input)||!hex.test(frame.value||'0x0'))return null;
   const value=BigInt(frame.value||'0x0');
   if(value>0n&&frame.input==='0x'&&depth>0)found.push({success:true,txHash:receipt.txHash,from:frame.from.toLowerCase(),to:frame.to.toLowerCase(),data:'0x',value:value.toString(),depth});
  }
  for(const child of frame.calls||[])stack.push({frame:child,depth:depth+1});
 }
 return found;
}
