
import test from 'node:test';
import assert from 'node:assert/strict';
import app,{extendApp,speedUpApproval} from './canonical-web-worker.mjs';
test('canonical public worker exposes no admin or submission route',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async()=>{throw Error('no upstream access expected');};
 try{
  for(const path of ['/admin','/api/deploy','/api/submit'])assert.equal((await app.fetch(new Request('https://bridge.curveyield.com'+path))).status,404);
  assert.equal((await app.fetch(new Request('https://bridge.curveyield.com/',{method:'POST'}))).status,405);
  assert.equal((await app.fetch(new Request('https://bridge.curveyield.com/'))).status,503);
 }finally{globalThis.fetch=original;}
});
test('a changed canonical app does not activate the CYDx patch',()=>assert.equal(extendApp('console.log("different app");'),null));

test('only the known approval path is expedited and deposits retain their preflight',()=>{
 const input='const n=units($("amount").value.trim());const dep=$("direction").value==="deposit";await refresh();if(!readOK||n>balance)throw Error("Insufficient CYD or source network unavailable.");await request("eth_estimateGas",[tx]);';
 const output=speedUpApproval(input);
 assert.match(output,/if\(dep&&readOK&&allowance<n\)/);
 assert.match(output,/Promise\.all\(\[request\("eth_chainId"\),request\("eth_accounts"\)\]\)/);
 const approval=output.slice(0,output.indexOf('readOK=false;return;'));
 assert.match(approval,/request\("eth_sendTransaction"/);
 assert.doesNotMatch(approval,/eth_estimateGas|await refresh\(\)/);
 assert.match(output.slice(approval.length),/eth_estimateGas/);
 assert.equal(speedUpApproval(input+input),input+input);
});