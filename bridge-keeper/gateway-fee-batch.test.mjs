import {test} from 'node:test';import assert from 'node:assert/strict';import {buildGatewayFeeBatch as b} from './gateway-fee-batch.mjs';
const a='0x'+'1'.repeat(40), alt='0x'+'2'.repeat(40), y='0x82af49447d8a07e3bd95bd0d56f35241523fbab1', c='0xf8cc3a8dbc3d100a79d2eff4492c7b809837ec0b';
const word=x=>(typeof x==='string'?x.slice(2):x.toString(16)).padStart(64,'0'), data=(sig,args)=>sig+args.map(word).join('');
function f(kind,direction){
 const parent=direction==='deposit', chainId=parent?'0xa4b1':'0x1ca5', token=kind==='yield'?y:c;
 const bridgeData=parent?data(kind==='yield'?'0x77574101':'0x4fb1a07b',[token,a,a,10n,1n,1n,1n]):data('0x7b3a3c8b',[token,a,10n,128n,0n]);
 return {kind,direction,account:a,token,quantity:10n, now:1,capabilities:{[chainId]:{atomic:{status:'supported'}}},
  route:{kind,direction,account:a,token,quantity:10n,expiresAt:2,verified:true,automaticDeliveryReady:true,keeperFunded:true,
   retryableBudget:4n,gasAllowance:0n,assetAllowance:0n,bridgeData,retryableFundingMode:'atomic-verified'},
  quote:{currency:parent?'ETH':'CYD',chainId,protocol:parent?200000000000000n:30000000000000000000n,expiresAt:2,keeper:0n}};
}
for(const kind of ['cydx','yield'])for(const direction of ['deposit','withdraw'])test(kind+' '+direction+' batches the correct native fee and bridge call',()=>{
 const x=f(kind,direction), p=b(x), call=p.params[0];assert.equal(call.atomicRequired,true);assert.equal(call.from,a);
 assert.equal(p.currency,x.quote.currency);assert.equal(call.calls[0].value,'0x'+x.quote.protocol.toString(16));assert.equal(call.calls.at(-1).data,x.route.bridgeData);
 assert.equal(call.calls[0].to,direction==='deposit'?'0x47623c62f281807d615eeb4a2ceee9d97f9d3c49':'0xd4ccba698f6a668419c50e04827d26ddd1d67da0');
});
test('wrong recipient, unavailable modes and unverified routes are rejected',()=>{
 const x=f('cydx','deposit');
 assert.throws(()=>b({...x,route:{...x.route,bridgeData:data('0x4fb1a07b',[c,a,alt,10n])}}),/does not match/);
 assert.throws(()=>b({...x,route:{...x.route,retryableFundingMode:'prefund'}}),/not verified/);
 const w=f('yield','withdraw');
 assert.throws(()=>b({...w,route:{...w.route,automaticDeliveryReady:false}}),/No verified/);
 assert.throws(()=>b({...w,capabilities:{}}),/cannot batch/);
 assert.throws(()=>b({...w,quote:{...w.quote,currency:'ETH'}}),/No verified/);
});
test('keeper fee never sent to unverified receiver and USDT-style allowance resets happen in batch',()=>{
 const x=f('cydx','withdraw');assert.throws(()=>b({...x,quote:{...x.quote,keeper:1n,keeperReceiver:alt}}),/unavailable/);
 const y=f('yield','deposit'); const p=b({...y,route:{...y.route,assetAllowance:4n}}).params[0];
 assert.equal(p.calls[1].data.slice(-64),word(0n));assert.equal(p.calls[2].data.slice(-64),word(10n));
});
