
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openBridgeLedger} from './ledger.mjs';
import {sealOfflineQuote} from './quote-envelope.mjs';

const a=n=>'0x'+n.repeat(40),h=n=>'0x'+n.repeat(64);
const key=Buffer.alloc(32,7);
const make=(tx=h('7'),msg=h('9'),quoteId='1'.repeat(32),block=h('8'))=>{
 const route={enabled:true,id:'native-out',revision:'r1',sourceChainId:7333,destinationChainId:42161,
   sourceGateway:a('1'),outbox:a('2'),safe:a('3'),maxFeeWei:'500',assets:[a('0')]};
 const q={quoteId,routeId:route.id,routeRevision:route.revision,sourceChainId:7333,destinationChainId:42161,
   sourceGateway:a('1'),safe:a('3'),sender:a('5'),recipient:a('4'),asset:a('0'),amount:'100',
   protocolFeeWei:'100',automationFeeWei:'200',feeWei:'300',issuedAt:1000,expiresAt:1050};
 const source={chainId:7333,txHash:tx,blockHash:block,success:true,finalized:true,blockTimestamp:1049,eligibleMessageCount:1,
   message:{txHash:tx,messageHash:msg,gateway:a('1'),sender:a('5'),recipient:a('4'),destinationChainId:42161,logIndex:2,asset:a('0'),amount:'100'},
   feeEvidence:{status:'read_only_evidence',chainId:7333,txHash:tx,blockHash:block,
   feeTransfers:[{txHash:tx,from:a('5'),to:a('3'),data:'0x',value:'300',success:true}]}};
 return {envelope:sealOfflineQuote(q,'fixture',key),keys:new Map([['fixture',key]]),route,source};
};
function withFile(t){
 const dir=mkdtempSync(join(tmpdir(),'bridge-ledger-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 return join(dir,'ledger.sqlite');
}
test('records one exact source fee across separate handles and after restart',t=>{
 const path=withFile(t),p=openBridgeLedger(path),q=openBridgeLedger(path);
 const f=make();let id;
 try{const r=p.noteSource(f);id=r.id;assert.equal(r.status,'source-fee-recorded');
   assert.equal(r.authorizesDelivery,false);assert.equal(r.authorizesRefund,false);
   assert.equal(q.noteSource(f).status,'already-recorded');
 }finally{q.close();p.close();}
 const again=openBridgeLedger(path);
 try{assert.equal(again.get(id).fee.protocol_wei,'100');assert.equal(again.get(id).fee.automation_wei,'200');
  assert.equal(again.get(id).delivery,null);assert.equal(again.noteSource(f).status,'already-recorded');
 }finally{again.close();}
});
test('never reuses quote, source payment or canonical message for another transfer',t=>{
 const p=openBridgeLedger(withFile(t));
 try{assert.equal(p.noteSource(make()).status,'source-fee-recorded');
  assert.equal(p.noteSource(make(h('a'),h('b'))).status,'conflicting-source-evidence');
  assert.equal(p.noteSource(make(h('7'),h('b'),'2'.repeat(32))).status,'conflicting-source-evidence');
  assert.equal(p.noteSource(make(h('a'),h('9'),'3'.repeat(32))).status,'conflicting-source-evidence');
  assert.equal(p.noteSource(make(h('7'),h('9'),'1'.repeat(32),h('c'))).status,'conflicting-source-evidence');
 }finally{p.close();}
});
test('does not persist missing, forged, unfinalized, or ambiguous fee evidence',async t=>{
 const p=openBridgeLedger(withFile(t));
 try{const f=make();f.envelope.mac='0'.repeat(64);assert.equal(p.noteSource(f).reason,'quote-not-verified');
 const g=make();g.source.finalized=false;assert.equal(p.noteSource(g).reason,'waiting-for-source-finality');
 const v=make();v.source.feeEvidence.feeTransfers.push(v.source.feeEvidence.feeTransfers[0]);
 assert.equal(p.noteSource(v).reason,'fee-not-uniquely-bound');
 assert.equal((await p.noteHistoricalDelivery({id:'7333:'+h('7')+':2',destinationHash:h('2')})).reason,'missing-source-fee');
 assert.equal(p.get('7333:'+h('7')+':2').fee,null);
 }finally{p.close();}
});
