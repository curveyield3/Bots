import {contractRegistry} from './contract-registry.js';
import {readPinnedRegistryAddress} from './fraxtal-read-provider.js';
const definition=Object.freeze({
 tool_name:'get_protocol_configuration',
 input_schema:Object.freeze({type:'object',required:Object.freeze(['chain_id','contract_id','property']),
  additionalProperties:false,chain_id:252,property_enum:Object.freeze(['owner','MORPHO'])}),
 allowed_chain:252, allowed_target_type:'approved_current_contract_registry_only',
 timeout:16000, maximum_output:1024,
 error_schema:Object.freeze(['unknown_tool','invalid_arguments','target_not_allowed','provider_unavailable','invalid_result'])
});
const code=(error)=>({ok:false,error:{code:error}});
export const protocolReadTools=Object.freeze([definition]);
export async function executeProtocolRead(name,args,{pinnedReader=readPinnedRegistryAddress}={}){
 if(name!==definition.tool_name)return code('unknown_tool');
 if(!args||Object.getPrototypeOf(args)!==Object.prototype||
    Object.keys(args).sort().join(',')!=='chain_id,contract_id,property'||
    args.chain_id!==definition.allowed_chain||typeof args.contract_id!=='string'||
    !definition.input_schema.property_enum.includes(args.property))return code('invalid_arguments');
 const target=contractRegistry.resolve(args.contract_id,args.chain_id,args.property);
 if(!target)return code('target_not_allowed');
 let timer;
 try{
   const read=await Promise.race([
     Promise.resolve().then(()=>pinnedReader(target.contract.contract_id,target.contract.chain_id,target.abi.name)),
     new Promise(resolve=>{timer=setTimeout(()=>resolve(null),definition.timeout);})
   ]);
   if(!read)return code('provider_unavailable');
   if(read.chainId!==args.chain_id||read.contractId!==args.contract_id||
      typeof read.address!=='string'||!/^0x[0-9a-f]{40}$/.test(read.address)||/^0x0{40}$/.test(read.address)||
      typeof read.block!=='string'||!/^0x[0-9a-f]{1,16}$/.test(read.block)||
      typeof read.blockHash!=='string'||!/^0x[0-9a-f]{64}$/.test(read.blockHash)||
      Number.parseInt(read.block,16)!==target.contract.evidence.block||read.blockHash!==target.contract.evidence.block_hash)return code('invalid_result');
   const result={ok:true,data:{chain_id:read.chainId,contract_id:read.contractId,property:target.abi.name,
    value:read.address,verified_block:Number.parseInt(read.block,16),block_hash:read.blockHash,
    source:target.contract.evidence.receipt,as_of:'pinned chain observation, not a live observation'}};
   return new TextEncoder().encode(JSON.stringify(result)).length<=definition.maximum_output?result:code('invalid_result');
 }catch{return code('provider_unavailable');}
 finally{clearTimeout(timer);}
}
