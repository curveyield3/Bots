import {test} from 'node:test';import assert from 'node:assert/strict';import {quoteArbitrumCydDeposit as q} from './quote-arbitrum-native-deposit.mjs';
const a='0x'+'1'.repeat(40),now=1000_000;
const w=n=>BigInt(n).toString(16).padStart(64,'0'), up=n=>'0x'+w(n);
function f({paused=false,code='0x',sourceCode='0x',funded=true}={}){
 const p=async (m,p)=>{
  if(m==='eth_chainId')return '0xa4b1'; if(m==='eth_getCode')return sourceCode;
  if(m==='eth_getBalance')return funded?'0xde0b6b3a7640000':'0x0';
  const sig=p[0].data.slice(0,10);
  return ({'0x5c975abb':up(paused?1:0),'0xa66b327d':up(0),'0x313ce567':up(18),'0xe6aa216c':up(166000n*10n**18n),
    '0x70a08231':up(10n**25n),'0xdd62ed3e':up(0)})[sig];
 };
 const c=async(m,params)=>m==='eth_chainId'?'0x1ca5':m==='eth_gasPrice'?'0x2ba7def3000':
   m==='eth_getCode'?code:(assert(params[0].data.startsWith('0xc3dc5879')),'0x52ab');
 return {parent:p,child:c,account:a,amount:'1000000000000000000',now,enabled:true};
}
test('ETH fee and CurveYield gas budget stay separate, with original recipient on the native ticket',async()=>{
 const res=await q(f());
 assert.equal(res.fee.asset,'ETH');assert.equal(res.fee.protocol,'200000000000000');assert.equal(res.delivery.refund,a);assert.equal(res.delivery.sender,a);assert.equal(res.fee.keeper,'0');
 assert.equal(res.delivery.method,'explicit-unaliased-retryable');assert(BigInt(res.delivery.limit)>21000n);
});
test('unavailable, disabled and insufficient funds fail closed',async()=>{
 await assert.rejects(q(f({paused:true})),/unavailable/);await assert.rejects(q(f({code:'0x12'})),/unavailable/);
 await assert.rejects(q(f({sourceCode:'0x1234'})),/unavailable/); await assert.rejects(q(f({funded:false})),/Insufficient/);await assert.rejects(q({...f(),enabled:false}),/unavailable/);
});