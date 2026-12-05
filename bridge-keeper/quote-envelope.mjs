import {createHmac, timingSafeEqual} from 'node:crypto';

// Offline quote envelope only. A valid MAC is not proof of payment, coverage,
// destination proof, replay prevention, keeper authorization, or price accuracy.
const version='curveyield-bridge-quote-v1';
const words=['quoteId','routeId','routeRevision','sourceChainId','destinationChainId','sourceGateway',
 'safe','sender','recipient','asset','amount','protocolFeeWei','automationFeeWei','feeWei','issuedAt','expiresAt'];
const addr=/^0x[0-9a-f]{40}$/;
const zero=/^0x0{40}$/;
const qty=/^(0|[1-9][0-9]{0,77})$/;
const id=/^[a-z0-9][a-z0-9-]{0,63}$/;
const hex32=/^[0-9a-f]{64}$/;
const quoteId=/^[0-9a-f]{32}$/;
const MAX=2n**256n-1n;
const exactOwn=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const time=(n)=>Number.isSafeInteger(n)&&n>0;
const address=(s)=>typeof s==='string'&&addr.test(s)&&!zero.test(s);
const nativeOrToken=(s)=>typeof s==='string'&&addr.test(s);
const int=(s)=>typeof s==='string'&&qty.test(s)&&BigInt(s)<=MAX;
const keyOk=(key)=>Buffer.isBuffer(key)&&key.length>=32&&key.length<=64;
const chain=(x)=>Number.isSafeInteger(x)&&x>0;
const canonical=(keyId,quote)=>JSON.stringify([version,keyId,...words.map(k=>quote[k])]);
const tag=(key,keyId,quote)=>createHmac('sha256',key).update(canonical(keyId,quote),'utf8').digest();
function shape(q){
 if(!exactOwn(q,words)||typeof q.quoteId!=='string'||!quoteId.test(q.quoteId)||
    typeof q.routeId!=='string'||!id.test(q.routeId)||typeof q.routeRevision!=='string'||!id.test(q.routeRevision)||
    !chain(q.sourceChainId)||!chain(q.destinationChainId)||q.sourceChainId===q.destinationChainId||
    ![q.sourceGateway,q.safe,q.sender,q.recipient].every(address)||!nativeOrToken(q.asset)||
    ![q.amount,q.protocolFeeWei,q.automationFeeWei,q.feeWei].every(int)||!time(q.issuedAt)||!time(q.expiresAt)||
    q.expiresAt<=q.issuedAt||q.expiresAt-q.issuedAt>1800)return false;
 return q.amount!=='0'&&q.protocolFeeWei!=='0'&&q.automationFeeWei!=='0'&&
    BigInt(q.protocolFeeWei)+BigInt(q.automationFeeWei)===BigInt(q.feeWei);
}

export function sealOfflineQuote(quote,keyId,key){
 if(!shape(quote)||typeof keyId!=='string'||!id.test(keyId)||!keyOk(key))throw Error('invalid-quote-or-key');
 return {version,keyId,quote:{...quote},mac:tag(key,keyId,quote).toString('hex')};
}

export function verifyOfflineQuote(envelope,{keys,route,sourceInclusionTime}={}){
 if(!exactOwn(envelope,['version','keyId','quote','mac'])||envelope.version!==version||
    typeof envelope.keyId!=='string'||!id.test(envelope.keyId)||
    typeof envelope.mac!=='string'||!hex32.test(envelope.mac)||!shape(envelope.quote)||!(keys instanceof Map))return null;
 const q=envelope.quote,key=keys.get(envelope.keyId);
 if(!keyOk(key)||!timingSafeEqual(tag(key,envelope.keyId,q),Buffer.from(envelope.mac,'hex')))return null;
 if(!route||route.id!==q.routeId||route.revision!==q.routeRevision||route.sourceChainId!==q.sourceChainId||
    route.destinationChainId!==q.destinationChainId||route.sourceGateway!==q.sourceGateway||route.safe!==q.safe||
    !Array.isArray(route.assets)||!route.assets.includes(q.asset)||!int(route.maxFeeWei)||
    BigInt(q.feeWei)>BigInt(route.maxFeeWei)||!time(sourceInclusionTime)||
    sourceInclusionTime<q.issuedAt||sourceInclusionTime>q.expiresAt)return null;
 return {authenticated:true,...q};
}

