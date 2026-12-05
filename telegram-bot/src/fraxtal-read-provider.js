import {contractRegistry} from './contract-registry.js';
const PROVIDERS=Object.freeze(['https://rpc.frax.com/','https://fraxtal.gateway.tenderly.co/']);
const CHECKPOINT=Object.freeze({block:'0x2abd747',hash:'0x4393eff3ff022ef0a5c2acd0e0a9d4cc92709fa005807661c1b7006a62456db8'});
const addressResult=/^0x0{24}([0-9a-f]{40})$/i;
const timeout=2500;
let serial=0;
async function boundedRpc(fetcher,url,method,params) {
  const ctrl=new AbortController();
  const deadline=setTimeout(()=>ctrl.abort(),timeout);
  // A transaction can include sizable calldata even though the reply never includes it.
  const byteLimit=method==='eth_getTransactionByHash'?131072:32768;
  try {
    const id=++serial;
    // Workerd requires a compatibility flag for redirect:'error'. Manual plus
    // a non-2xx check rejects redirects without following or leaking the hash.
    const response=await fetcher(url,{method:'POST',redirect:'manual',signal:ctrl.signal,
      headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
    if(!response.ok)throw Error('rpc_http');
    const reader=response.body?.getReader();
    if(!reader)throw Error('rpc_body');
    let length=0,text='';
    const decoder=new TextDecoder();
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      length+=value.byteLength;
      if(length>byteLimit){await reader.cancel();throw Error('rpc_oversize');}
      text+=decoder.decode(value,{stream:true});
    }
    const rpc=JSON.parse(text+decoder.decode());
    if(rpc?.jsonrpc!=='2.0'||rpc.id!==id||rpc.error||rpc.result===undefined||rpc.result===null)throw Error('rpc_invalid');
    return rpc.result;
  }finally{clearTimeout(deadline);}
}
async function validateProvider(fetcher,url) {
  const chain=await boundedRpc(fetcher,url,'eth_chainId',[]);
  if(chain!=='0xfc')throw Error('rpc_chain_mismatch');
  const blk=await boundedRpc(fetcher,url,'eth_getBlockByNumber',[CHECKPOINT.block,false]);
  if(blk?.number!==CHECKPOINT.block||blk.hash!==CHECKPOINT.hash)throw Error('rpc_checkpoint_mismatch');
}
export async function verifyFraxtalRpc({fetcher=fetch,onProviderFailure=()=>{}}={}) {
  for(const url of PROVIDERS){
    try{await validateProvider(fetcher,url);return {verified:true,chainId:252,block:CHECKPOINT.block,blockHash:CHECKPOINT.hash};}
    catch{onProviderFailure({event:'fraxtal_read_provider_unavailable'});}
  }
  return {verified:false,chainId:252};
}
// Stage 4.2 acceptance read only. No caller-selected provider, call data or address.
export async function readPinnedRegistryAddress(contractId,chainId,viewName,{fetcher=fetch,onProviderFailure=()=>{}}={}){
  const resolved=contractRegistry.resolve(contractId,chainId,viewName);
  if(!resolved)return null;
  for(const url of PROVIDERS){
    try{
      await validateProvider(fetcher,url);
      const raw=await boundedRpc(fetcher,url,'eth_call',[{to:resolved.contract.address,data:resolved.abi.selector},CHECKPOINT.block]);
      const m=addressResult.exec(raw);
      if(!m)throw Error('rpc_bad_abi_result');
      return {chainId:252,contractId,address:'0x'+m[1].toLowerCase(),block:CHECKPOINT.block,blockHash:CHECKPOINT.hash};
    }catch{onProviderFailure({event:'fraxtal_read_provider_unavailable'});}
  }
  return null;
}



const transactionHash=/^0x[0-9a-f]{64}$/i;
const quantity=/^0x(?:0|[1-9a-f][0-9a-f]{0,15})$/i;
const address=/^0x[0-9a-f]{40}$/i;
const receiptProviders=Object.freeze([...PROVIDERS,'https://fraxtal-rpc.publicnode.com/']);
const receiptErrors=new Set(['rpc_http','rpc_body','rpc_oversize','rpc_invalid','rpc_chain_mismatch','rpc_checkpoint_mismatch','receipt_inconsistent','receipt_not_canonical','receipt_deadline']);
// Public-chain evidence only. No replay, writes, arbitrary RPC, or wallet state.
export async function inspectFraxtalReceipt(hash,{fetcher=fetch,onProviderFailure=()=>{}}={}){
 if(typeof hash!=='string'||!transactionHash.test(hash))return {ok:false,error:'invalid_transaction_hash'};
 const id=hash.toLowerCase();
 const deadline=Date.now()+20500;
 const timedFetch=(...args)=>{if(Date.now()>=deadline)throw Error('receipt_deadline');return fetcher(...args);};
 for(const [i,url] of receiptProviders.entries()){
   try{
     await validateProvider(timedFetch,url);
     const tx=await boundedRpc(timedFetch,url,'eth_getTransactionByHash',[id]);
     const receipt=await boundedRpc(timedFetch,url,'eth_getTransactionReceipt',[id]);
     if(tx?.hash?.toLowerCase()!==id||receipt?.transactionHash?.toLowerCase()!==id||
        !quantity.test(receipt.blockNumber??'')||!transactionHash.test(receipt.blockHash??'')||
        receipt.blockNumber!==tx.blockNumber||receipt.blockHash!==tx.blockHash||
        !quantity.test(receipt.transactionIndex??'')||receipt.transactionIndex!==tx.transactionIndex||
        receipt.to!==tx.to||!['0x0','0x1'].includes(receipt.status)||
        (receipt.to!==null&&!address.test(receipt.to??'')))throw Error('receipt_inconsistent');
     const block=await boundedRpc(timedFetch,url,'eth_getBlockByNumber',[receipt.blockNumber,false]);
     const index=Number.parseInt(receipt.transactionIndex,16);
     if(block?.hash!==receipt.blockHash||block.number!==receipt.blockNumber||
        !Number.isSafeInteger(index)||!Array.isArray(block.transactions)||block.transactions[index]?.toLowerCase()!==id)
       throw Error('receipt_not_canonical');
     const knownTarget=contractRegistry.active().find(x=>x.address===receipt.to?.toLowerCase());
     return {ok:true,data:{chain_id:252,hash:id,block:Number.parseInt(receipt.blockNumber,16),
       status:receipt.status==='0x1'?'success':'failed',
       target:knownTarget?.contract_id??null,
       evidence:'Public transaction and receipt agree with the canonical block observed at read time.',
       explanation:receipt.status==='0x1'?'The receipt reports success. It does not prove a user-intended business outcome.':
         'The receipt reports failure. It does not identify a specific cause.',
       source:'https://fraxscan.com/tx/'+id}};
   }catch(e){
     const reason=receiptErrors.has(e?.message)?e.message:e?.name==='AbortError'?'rpc_timeout':'rpc_transport';
     onProviderFailure({event:'fraxtal_receipt_provider_unavailable',provider:i+1,reason});
     if(Date.now()>=deadline)break;
   }
 }
 return {ok:false,error:'receipt_unavailable_or_unverified'};
}
