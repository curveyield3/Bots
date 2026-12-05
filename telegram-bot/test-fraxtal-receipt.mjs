import assert from 'node:assert/strict';
import {inspectFraxtalReceipt} from './src/fraxtal-read-provider.js';
const block='0x2abd747',hash='0x'+'1'.repeat(64),blockHash='0x4393eff3ff022ef0a5c2acd0e0a9d4cc92709fa005807661c1b7006a62456db8',to='0xcce2862aed7f2248063c3dcf6906582166c2b6ca';
const run=(status,fault)=>{const calls=[];return {calls,fetcher:async(u,r)=>{
 assert.equal(r.redirect,'manual');
 const req=JSON.parse(r.body);calls.push(req.method);const payload={blockNumber:block,blockHash,to,transactionIndex:'0x0'};
 if(fault==='redirect')return new Response(null,{status:302,headers:{location:'https://wrong.invalid/'}});
 const results={
  eth_chainId:'0xfc',
  eth_getBlockByNumber:{number:block,hash:blockHash,transactions:fault==='absent'?[]:[hash]},
  eth_getTransactionByHash:{...payload,hash},
  eth_getTransactionReceipt:{...payload,transactionIndex:fault==='index'?'0x1':'0x0',transactionHash:fault==='hash'?'0x'+'9'.repeat(64):hash,status}
 };
 return Response.json({jsonrpc:'2.0',id:req.id,result:results[req.method]});
}};};
const bad=run('0x1');assert.equal((await inspectFraxtalReceipt('not-a-hash',bad)).error,'invalid_transaction_hash');assert.equal(bad.calls.length,0);
const ok=run('0x1');assert.equal((await inspectFraxtalReceipt(hash,ok)).data.status,'success');
assert.deepEqual(ok.calls,['eth_chainId','eth_getBlockByNumber','eth_getTransactionByHash','eth_getTransactionReceipt','eth_getBlockByNumber']);
const fail=await inspectFraxtalReceipt(hash,run('0x0'));assert.equal(fail.data.status,'failed');assert.match(fail.data.explanation,/does not identify a specific cause/);
for(const fault of ['hash','index','absent','redirect'])assert.equal((await inspectFraxtalReceipt(hash,run('0x1',fault))).error,'receipt_unavailable_or_unverified');
console.log('Receipt troubleshooting: known success/failure semantics, hash and canonical binding, no unsupported diagnosis');
