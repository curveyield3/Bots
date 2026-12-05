import {inspectFraxtalReceipt} from './fraxtal-read-provider.js';
const hashPattern=/^0x[0-9a-f]{64}$/i;
const timeout=24000, maximum=1100;
export const receiptToolDefinition=Object.freeze({
 tool_name:'get_transaction_receipt',
 input_schema:Object.freeze({type:'object',required:Object.freeze(['chain_id','transaction_hash']),
  additionalProperties:false, chain_id:252, hash_pattern:'0x followed by 64 hex characters'}),
 allowed_chain:252, allowed_target_type:'explicit_public_transaction_hash_only',timeout,maximum_output:maximum,
 error_schema:Object.freeze(['invalid_arguments','receipt_unavailable_or_unverified','invalid_result'])
});
function error(code){return{ok:false,error:{code}};}
export async function executePublicReceiptTool(args,{inspector=inspectFraxtalReceipt,onProviderFailure=()=>{}}={}){
 if(!args||Object.getPrototypeOf(args)!==Object.prototype||
    Object.keys(args).sort().join(',')!=='chain_id,transaction_hash'||
    args.chain_id!==252||typeof args.transaction_hash!=='string'||!hashPattern.test(args.transaction_hash))return error('invalid_arguments');
 const hash=args.transaction_hash.toLowerCase();
 let timer;
 try{
   const result=await Promise.race([
     Promise.resolve().then(()=>inspector(hash,{onProviderFailure})),
     new Promise(resolve=>{timer=setTimeout(()=>resolve(null),timeout);})
   ]);
   if(!result?.ok)return error('receipt_unavailable_or_unverified');
   const x=result.data;
   if(x?.hash!==hash||x.chain_id!==252||!Number.isSafeInteger(x.block)||x.block<=0||
     !['success','failed'].includes(x.status)||x.source!=='https://fraxscan.com/tx/'+hash)return error('invalid_result');
   // Never pass through arbitrary upstream explanation, calldata, address,
   // private input, raw RPC payload or model-invented failure reasons.
   const out={ok:true,data:{chain_id:252,transaction_hash:hash,block:x.block,status:x.status,
     explanation:x.status==='failed'?'The receipt reports failure; it does not identify the cause.':
       'The receipt reports success; it does not establish whether the intended result occurred.',
     source:'https://fraxscan.com/tx/'+hash}};
   if(new TextEncoder().encode(JSON.stringify(out)).length>maximum)return error('invalid_result');
   return out;
 }catch{return error('receipt_unavailable_or_unverified');}
 finally{clearTimeout(timer);}
}
