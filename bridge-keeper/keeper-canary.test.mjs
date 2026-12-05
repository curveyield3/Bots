import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runAuthorizedClaim} from './keeper-canary.mjs';
import {BRIDGE} from './orbit-readonly.mjs';
const h=c=>'0x'+c.repeat(64),a=c=>'0x'+c.repeat(40);
function f(){
 const cfg={sends:0,writes:[],checks:0};
 const q={now:100,keeper:a('1'),approval:{kind:'one-claim-canary',expiresAt:200,keeper:a('1'),sourceHash:h('a'),recipient:a('2'),asset:'CYD',amount:'12',maxGasWei:'3000'},
  parent:async m=>({eth_estimateGas:'0x64',eth_gasPrice:'0xa',eth_getBalance:'0x10000'}[m]),child:async()=>null,
  lock:{reserve:async v=>{cfg.writes.push(v);return true;},finish:async (m,v)=>cfg.writes.push(v)},
  transport:{submit:async v=>{cfg.sends++;assert.equal(v.to,BRIDGE.outbox);assert.equal(v.gas,'0x78');return h('b');}},
  preview:async()=>{cfg.checks++;return {status:'verified-unsigned-claim',asset:'CYD',sourceHash:h('a'),recipient:a('2'),amount:'12',messageHash:h('e'),confirmedRoot:h('f'),
   transaction:{from:a('1'),chainId:42161,to:BRIDGE.outbox,value:'0x0',data:'0x08635a950000'}};}};
 return {cfg,q};
}
test('only a matching, verified, budgeted and durably reserved claim reaches an injected signer',async()=>{
 const {cfg,q}=f(); const r=await runAuthorizedClaim(q);assert.equal(r.status,'submitted-awaiting-final-receipt');assert.equal(cfg.sends,1);assert.equal(cfg.checks,2);assert.equal(cfg.writes[0].maximumCostWei,'2400');
});
test('fee cap, duplicate lock and approval expiry all fail before signing',async()=>{
 for(const [mut,reason] of [[x=>x.approval.maxGasWei='2399','gas-budget-or-balance-insufficient'],[x=>x.approval.expiresAt=100,'invalid-approval'],[x=>x.lock.reserve=async()=>false,'duplicate-or-unavailable-journal']]){
   const {cfg,q}=f();mut(q); assert.equal((await runAuthorizedClaim(q)).reason,reason);assert.equal(cfg.sends,0);
 }
});
test('transport timeout does not release the reservation',async()=>{
 const {cfg,q}=f();q.transport.submit=async()=>{throw Error('network timeout');};
 assert.equal((await runAuthorizedClaim(q)).status,'submission-uncertain');assert.equal(cfg.writes.at(-1).state,'submission-uncertain');
});
