import assert from 'node:assert/strict';
import {executeProtocolRead,protocolReadTools} from './src/protocol-read-tools.js';
const args={chain_id:252,contract_id:'fraxtal-curveyield-markets',property:'owner'};
const name='get_protocol_configuration', address='0xc715fc8944d565e27cc5598d8aeabb42e4ce71a0';
const read={chainId:252,contractId:args.contract_id,address,block:'0x2abd747',blockHash:'0x4393eff3ff022ef0a5c2acd0e0a9d4cc92709fa005807661c1b7006a62456db8'};
let calls=0; const pinnedReader=async(...a)=>{calls++;assert.deepEqual(a,[args.contract_id,252,'owner']);return read;};
const ok=await executeProtocolRead(name,args,{pinnedReader});
assert(ok.ok);assert.equal(ok.data.value,address);assert.equal(ok.data.verified_block,44816199);assert.equal(calls,1);
for(const bad of [{...args,chain_id:1},{...args,property:'setOwner'},{...args,to:address},{...args,chain_id:'252'}]){
 assert.equal((await executeProtocolRead(name,bad,{pinnedReader})).error.code,'invalid_arguments');
}
assert.equal((await executeProtocolRead(name,{...args,contract_id:address},{pinnedReader})).error.code,'target_not_allowed');
assert.equal((await executeProtocolRead('eth_sendRawTransaction',args,{pinnedReader})).error.code,'unknown_tool');
assert.equal(calls,1);
assert.equal((await executeProtocolRead(name,args,{pinnedReader:async()=>({...read,blockHash:'0x'+'1'.repeat(64)})})).error.code,'invalid_result');
assert.equal((await executeProtocolRead(name,args,{pinnedReader:async()=>{throw Error('provider diagnostic');}})).error.code,'provider_unavailable');
assert.equal(protocolReadTools[0].maximum_output,1024);
console.log('Strict protocol read tool: single selector allowlist, bounded structured output, pinned proof, and closed failure paths verified');
