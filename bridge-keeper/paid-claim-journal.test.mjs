import {test} from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {openPaidClaimJournal as open} from './paid-claim-journal.mjs';
const h=c=>'0x'+c.repeat(64), row=(i,cost='50')=>({sourceHash:h(i),quoteId:i.repeat(32),messageHash:h(i),chainId:42161,maximumCostWei:cost});
test('claim journal is durable, unique and serializes pending/uncertain submissions',()=>{
 const d=mkdtempSync(join(tmpdir(),'keeper-db-'));const f=join(d,'claims.sqlite');let x;
 try{x=open(f,{dailyCapWei:100n,now:()=>200000000});assert.equal(x.reserve(row('1')),true);assert.equal(x.reserve(row('2')),false);
  x.finish(h('1'),{state:'submitted',txHash:h('a')});assert.equal(x.reserve(row('1')),false);
  assert.equal(x.reserve(row('2','51')),false);assert.equal(x.reserve(row('2')),true);
  x.finish(h('2'),{state:'submission-uncertain'});x.close();x=open(f,{dailyCapWei:100n,now:()=>400000000});
  assert.equal(x.reserve(row('3')),false);
 }finally{x?.close();rmSync(d,{recursive:true,force:true})}
});
