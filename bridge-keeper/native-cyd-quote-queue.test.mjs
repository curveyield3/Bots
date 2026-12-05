import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {openNativeCydQuoteQueue as open} from './native-cyd-quote-queue.mjs';import {nativeCydWithdrawPolicy as p} from './paid-cyd-source.mjs';
const h=c=>'0x'+c.repeat(64),sender='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40);
const q=(i)=>({quoteId:i.repeat(32),routeId:p.id,routeRevision:p.revision,sourceChainId:7333,destinationChainId:42161,sourceGateway:p.sourceGateway,
safe:p.safe,sender,recipient,asset:p.assets[0],amount:'10',protocolFeeWei:'3',automationFeeWei:'2',feeWei:'5',issuedAt:100,expiresAt:120});
test('persisted quote and unique source association survive restarts',()=>{
const temp=mkdtempSync(join(tmpdir(),'cydq-'));const db=join(temp,'queue.sqlite');let x;
try {
 const args={keys:new Map([['test',Buffer.alloc(32,1)]]),maximumFeeWei:'10',now:()=>100};
 x=open(db,args);assert.throws(()=>x.issue({...q('a'),feeWei:'0'},'test'));x.issue(q('a'),'test');x.issue(q('b'),'test');
 const a={quoteId:q('a').quoteId,sourceHash:h('a'),sourceInclusionTime:110};
 assert.equal(x.attachSource({...a,sourceInclusionTime:130}),false);assert.equal(x.attachSource(a),true);
 assert.equal(x.attachSource({...a,quoteId:q('b').quoteId}),false);assert.equal(x.attachSource({...a,sourceHash:h('b')}),false);
 x.close();x=open(db,args);assert.deepEqual(x.list(),[{quoteId:a.quoteId,sourceHash:a.sourceHash}]);assert.equal(x.readVerified(a).quote.amount,'10');
 assert.equal(x.complete(a.quoteId,a.sourceHash),true);assert.deepEqual(x.list(),[]);assert.equal(x.readVerified(a),null);
}finally{x?.close();rmSync(temp,{recursive:true,force:true})}
});
