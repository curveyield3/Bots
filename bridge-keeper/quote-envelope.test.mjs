import test from 'node:test';
import assert from 'node:assert/strict';
import {sealOfflineQuote,verifyOfflineQuote} from './quote-envelope.mjs';
const makeAddress=x=>'0x'+x.repeat(40);
const old=Buffer.alloc(32,0x01),current=Buffer.alloc(32,0x43);
const keys=new Map([['previous',old],['current',current]]);
const route={id:'orbit-native',revision:'one',sourceChainId:7333,destinationChainId:42161,
 sourceGateway:makeAddress('a'),safe:makeAddress('9'),assets:[makeAddress('0')],maxFeeWei:'10'};
const quote={quoteId:'1'.repeat(32),routeId:route.id,routeRevision:route.revision,sourceChainId:7333,
 destinationChainId:42161,sourceGateway:route.sourceGateway,safe:route.safe,sender:makeAddress('1'),
 recipient:makeAddress('2'),asset:route.assets[0],amount:'500',protocolFeeWei:'3',automationFeeWei:'5',
 feeWei:'8',issuedAt:1000,expiresAt:1200};
const verified=(e=sealOfflineQuote(quote,'current',current),opts={})=>verifyOfflineQuote(e,{keys,route,sourceInclusionTime:1090,...opts});

test('canonical order, authenticated quote, key rotation and historic inclusion',()=>{
 const a=sealOfflineQuote(quote,'previous',old),r=verified(a);
 assert.deepEqual(r,{authenticated:true,...quote});
 assert.equal(sealOfflineQuote(Object.fromEntries(Object.entries(quote).reverse()),'previous',old).mac,a.mac);
 assert.equal(verified(a,{keys:new Map([['current',current]])}),null);
 assert.equal(verified(a,{sourceInclusionTime:1000}).feeWei,'8');
 assert.equal(verified(a,{sourceInclusionTime:1200}).feeWei,'8');
 assert.equal(verified(a,{sourceInclusionTime:1201}),null);
 assert.equal(verified(a,{sourceInclusionTime:999}),null);
});
test('forged or malformed envelopes never authenticate',()=>{
 const a=sealOfflineQuote(quote,'current',current);
 for(const e of [{...a,mac:'0'.repeat(64)},{...a,mac:'GG'.repeat(32)},{...a,keyId:'previous'},{...a,version:'v2'},
  {...a,signedBy:'self'},{...a,quote:{...a.quote,authenticated:true}},
  {...a,quote:{...a.quote,recipient:makeAddress('3')}},{...a,quote:{...a.quote,amount:'501'}},
  {...a,quote:{...a.quote,protocolFeeWei:'4',automationFeeWei:'4'}}])assert.equal(verified(e),null);
 assert.throws(()=>sealOfflineQuote(quote,'current',Buffer.alloc(31)));
});
test('route and denom bounds are verified independent of a correct MAC',()=>{
 const a=sealOfflineQuote(quote,'current',current);
 for(const patch of [{id:'wrong'},{revision:'two'},{sourceChainId:252},{destinationChainId:1},
  {safe:makeAddress('3')},{sourceGateway:makeAddress('4')},{maxFeeWei:'7'},{assets:[makeAddress('b')]}]){
   assert.equal(verified(a,{route:{...route,...patch}}),null);
 }
});
test('quote rejects non-canonical quantities and unbounded time or fees',()=>{
 for(const patch of [{amount:'0500'},{amount:'0'},{recipient:makeAddress('0')},{feeWei:'7'},
  {protocolFeeWei:'0',automationFeeWei:'8'},{automationFeeWei:'-5'},{amount:'9'.repeat(90)},{amount:'9'.repeat(78)},
  {feeWei:'8e0'},{expiresAt:3001},{issuedAt:1200},{sender:'0x'+ 'A'.repeat(40)}])
  assert.throws(()=>sealOfflineQuote({...quote,...patch},'current',current));
});

