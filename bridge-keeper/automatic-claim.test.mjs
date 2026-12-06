import test from 'node:test';
import assert from 'node:assert/strict';
import {BRIDGE} from './orbit-readonly.mjs';
import {inspectAutomaticClaim,decodeKeeperMessage} from './automatic-claim.mjs';
const h=c=>'0x'+c.repeat(64),a=c=>'0x'+c.repeat(40),w=n=>BigInt(n).toString(16).padStart(64,'0');
const aw=s=>s.slice(2).padStart(64,'0'), b=s=>w(s.length/2)+s.padEnd(Math.ceil(s.length/64)*64,'0');
const src=h('a'), cbh=h('b'), pbh=h('c'), root=h('d'), assertion=h('e'), confirmed=h('f'), proof=h('8');
const cyChild='0xeb5e92c354d9099c39a75ca988e18bb788ccae74',cyParent='0xc1c1a534771ac216a40e96c7540b77e6e3910963';
const cyToken='0xf8cc3a8dbc3d100a79d2eff4492c7b809837ec0b';
const sent='0x3e7aafa77dbf186b7fd488006beff893744caa3c4f6f299e8a709fa2087374fc', ct='0xfc42829b29c259a7370ab56c8f69fce23b5f351a9ce151da453281993ec0090c';
const logFor=(cy=false)=>{
 const dest=cy?cyParent:a('4');
 const payload=cy?'2e567b36'+[aw(cyToken),aw(a('5')),aw(a('4')),w(100),w(160),b(w(64)+w(0)+w(0))].join(''):'';
 return {address:'0x'+(100).toString(16).padStart(40,'0'),topics:[sent,'0x'+aw(dest),h('7'),'0x'+w(7)],data:'0x'+
  [aw(cy?cyChild:a('5')),w(42),w(55),w(67),w(cy?0:100),w(192),b(payload)].join(''),
  transactionHash:src,blockNumber:'0x2a',blockHash:cbh,logIndex:'0x1'};
};
function fixtures({cy=false,fault}={}){
 const l=logFor(cy), cb={number:'0x2a',hash:cbh,transactions:[src]};
 const r={transactionHash:src,blockNumber:cb.number,blockHash:cbh,transactionIndex:'0x0',status:'0x1',logs:fault==='ambiguous'?[l,l]:[l]};
 const conf={blockHash:pbh,blockNumber:'0x37',address:BRIDGE.rollup,topics:[ct,assertion],data:confirmed+root.slice(2)};
 const parent=async(m,args)=>{
  if(m==='eth_chainId')return BRIDGE.parentChain;
  if(m==='eth_getBlockByNumber')return args[0]==='0x37'?{number:'0x37',hash:pbh}:{number:'0x38',hash:h('6')};
  if(m==='eth_getLogs')return fault==='confirmation'?[]:[conf];
  if(m==='eth_call'){
   const d=args[0].data;
   if(d.startsWith('0x5a129efe'))return '0x'+w(fault==='spent'||(fault==='race'&&args[1]==='latest')?1:0);
   if(d==='0x65f7f80d')return assertion;
   if(d.startsWith('0xae6dead7'))return confirmed;
   if(d.startsWith('0x08635a95'))return fault==='simulation'?'0xdeaf':'0x';
  }
  throw Error('unexpected '+m);
 };
 const child=async(m,args)=>{
  if(m==='eth_chainId')return BRIDGE.childChain;
  if(m==='eth_getTransactionReceipt')return r;
  if(m==='eth_getBlockByNumber')return args[0]==='finalized'?{number:fault==='finality'?'0x29':'0x2a',hash:cbh}:cb;
  if(m==='eth_getBlockByHash')return {number:'0x2b',hash:confirmed,sendRoot:root,sendCount:'0x8'};
  if(m==='eth_call')return '0x'+[w(0),(fault==='proof'?h('0'):root).slice(2),w(96),w(1),proof.slice(2)].join('');
  throw Error('unexpected '+m);
 };
 return {sourceHash:src,keeper:a('1'),confirmationBlock:'0x37',parent,child};
}
for(const cy of [false,true])test(cy?'CYDx preview binds the reverse gateway and external token':'CYD preview binds the finalized native withdrawal',async()=>{
 const r=await inspectAutomaticClaim(fixtures({cy}));
 assert.equal(r.status,'verified-unsigned-claim');assert.equal(r.asset,cy?'CYDx':'CYD');
 assert.equal(r.authorizesDelivery,false);assert.equal(r.amount,'100');assert.equal(r.recipient,a('4'));
 assert.equal(r.transaction.to,BRIDGE.outbox);assert.match(r.transaction.data,/^0x08635a95/);
});
for(const [fault,reason] of Object.entries({ambiguous:'expected-one-arbsys-message',finality:'source-not-finalized',confirmation:'unique-confirmation-not-found',proof:'invalid-or-mismatched-proof',simulation:'claim-simulation-not-verified',race:'already-claimed-or-canonicality-changed'})){
 test('claim remains pending: '+fault,async()=>assert.equal((await inspectAutomaticClaim(fixtures({fault}))).reason,reason));
}
test('already settled never supplies execution calldata',async()=>{
 const r=await inspectAutomaticClaim(fixtures({fault:'spent'}));assert.equal(r.status,'already-settled');assert(!r.transaction);
});
test('reject malformed CYDx message payload',()=>{const l=logFor(true);l.data=l.data.replace(cyToken.slice(2),a('3').slice(2));assert.equal(decodeKeeperMessage(l),null);});
