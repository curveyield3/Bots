import {priceBridgeProtocolFee} from './fee-pricing.mjs';
const A='0xde4d823525352007e64b9388d4b88bc1cfbba8bc', T='0xcd01ee483a91177dfd70e4feea4f9dfe150f3078';
const NODE='0x00000000000000000000000000000000000000c8';
const ETH_USD='0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612';
const addr=x=>typeof x==='string'&&/^0x[0-9a-f]{40}$/i.test(x)&&!/^0x0{40}$/i.test(x);
const qty=x=>typeof x==='string'&&/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i.test(x)?BigInt(x):null;
const word=x=>x.toString(16).padStart(64,'0'), aw=x=>x.toLowerCase().slice(2).padStart(64,'0');
const words=x=>{if(typeof x!=='string'||!/^0x(?:[a-f0-9]{64})+$/i.test(x))throw Error('Invalid contract RPC response');return x.slice(2).match(/.{64}/g).map(v=>BigInt('0x'+v));};
const max=(1n<<256n)-1n;
export async function quoteArbitrumCydDeposit({account,amount,parent,child,now=Date.now(),enabled=false}={}){
 if(!enabled||!addr(account)||typeof amount!=='string'||!(/^[1-9][0-9]{0,76}$/).test(amount))throw Error('Deposit fee batching unavailable');
 const n=BigInt(amount), at=(rpc,to,data)=>rpc('eth_call',[{to,data},'latest']);
 const [pc,cc,paused,submission,decimals,price,round,b,a,eth,recipientCode,sourceCode]=await Promise.all([
 parent('eth_chainId'),child('eth_chainId'),at(parent,A,'0x5c975abb'),
 at(parent,A,'0xa66b327d'+word(0n)+word(0n)),at(parent,T,'0x313ce567'),child('eth_gasPrice'),
 at(parent,ETH_USD,'0xfeaf968c'),at(parent,T,'0x70a08231'+aw(account)),
 at(parent,T,'0xdd62ed3e'+aw(account)+aw(A)),parent('eth_getBalance',[account,'pending']),child('eth_getCode',[account,'latest']),parent('eth_getCode',[account,'latest'])
 ]);
 if(pc!=='0xa4b1'||cc!=='0x1ca5'||words(paused)[0]!==0n||words(submission)[0]!==0n||words(decimals)[0]!==18n||
 recipientCode!=='0x'||(sourceCode!=='0x'&&!/^0xef0100[0-9a-f]{40}$/i.test(sourceCode??'')))throw Error('Canonical native deposit route unavailable');
 const gp=qty(price), nativeBal=qty(eth), rd=words(round);
 if(!gp||nativeBal===null||rd.length!==5||rd[1]>=2n**255n)throw Error('Fee quote unavailable');
 const fee=priceBridgeProtocolFee({sourceChainId:pc,ethUsd8:rd[1],ethUpdatedAt:Number(rd[3]),ethRound:rd[0],ethAnsweredInRound:rd[4],now:Math.floor(now/1000)});
 const reserve=(n+gp*1000000n); if(reserve>max)throw Error('Deposit amount out of range');
 const estimate='0xc3dc5879'+[aw(account),word(reserve),aw(account),word(n),aw(account),aw(account),word(224n),word(0n)].join('');
 const g=qty(await child('eth_estimateGas',[{from:account,to:NODE,data:estimate}]));
 if(!g||g>1000000n)throw Error('Unverified CurveYield delivery gas estimate');
 const limit=(g*120n+99n)/100n>21000n?(g*120n+99n)/100n:21000n;
 const priceCap=(gp*125n+99n)/100n;
 const total=n+limit*priceCap;
 if(total>max||words(b)[0]<total||nativeBal<=fee.amount)throw Error('Insufficient CYD or ETH for the bridge and its fees');
 const expiresAt=now+60_000;
 return {direction:'deposit',account,amount,activation:'verified',automaticDeliveryReady:true,
 fee:{chainId:pc,asset:'ETH',protocol:fee.amount.toString(),keeper:'0',expiresAt},
 delivery:{method:'explicit-unaliased-retryable',ready:true,sender:account,refund:account,refundVerifiedUnaliased:true,
 amount,limit:limit.toString(),price:priceCap.toString(),allowance:words(a)[0].toString(),expiresAt}};
}
