import {priceBridgeProtocolFee} from './fee-pricing.mjs';
const E='0x639fe6ab55c921f74e7fac1ee960c0b6293ba612', P='0x34ac1f4e8ae118871e72445360d70e06e98445af';
const parentRouter='0x6a523739d9d3e794690587c0e643d221b5aeefb0',childRouter='0x32675fd3705a4f9f57721cebeee0dbf755b28f91';
const cydx='0xf8cc3a8dbc3d100a79d2eff4492c7b809837ec0b',cydxVault='0xb63c69d13f3a3eeb44ae1a2aa4e2e0cb37c32ac4';
const assets=new Set(['0x82af49447d8a07e3bd95bd0d56f35241523fbab1','0xaf88d065e77c8cc2239327c5edb3a432268e5831','0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9','0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f']);
const addr=x=>typeof x==='string'&&/^0x[0-9a-f]{40}$/i.test(x)&&!/^0x0{40}$/i.test(x);
const aw=x=>x.toLowerCase().slice(2).padStart(64,'0'), w=x=>BigInt(x).toString(16).padStart(64,'0');
const data=x=>{if(typeof x!=='string'||!/^0x(?:[0-9a-f]{64})+$/i.test(x))throw Error('Malformed response');return x.slice(2).match(/.{64}/g);};
const outAddr=x=>{const z=data(x);if(z.length!==1||!/^0{24}[0-9a-f]{40}$/i.test(z[0]))throw Error('Invalid mapping');return '0x'+z[0].slice(24).toLowerCase();};
const hasCode=x=>typeof x==='string'&&/^0x(?:[a-f0-9]{2})+$/i.test(x);
export async function quoteCurveYieldProtocolWithdrawal({intent,parent,child,now=Date.now()}){
 const {account,amount,token,kind}=intent;
 if(!addr(account)||typeof amount!=='string'||!(/^[1-9][0-9]{0,76}$/).test(amount)||intent.direction!=='withdraw')throw Error('Invalid withdrawal');
 const n=BigInt(amount), at=(rpc,to,data)=>rpc('eth_call',[{to,data},'latest']);
 const [pc,cc,b,round,rate]=await Promise.all([parent('eth_chainId'),child('eth_chainId'),child('eth_getBalance',[account,'pending']),
 at(parent,E,'0xfeaf968c'),at(parent,P,'0xe6aa216c')]);
 if(pc!=='0xa4b1'||cc!=='0x1ca5'||typeof b!=='string'||!/^0x[0-9a-f]+$/i.test(b))throw Error('Network verification failed');
 const r=data(round).map(x=>BigInt('0x'+x)), p=data(rate);
 if(r.length!==5||p.length!==1||r[1]>=2n**255n)throw Error('Rate unavailable');
 const priced=priceBridgeProtocolFee({sourceChainId:cc,ethUsd8:r[1],ethUpdatedAt:Number(r[3]),ethRound:r[0],ethAnsweredInRound:r[4],cydPerEthWad:BigInt('0x'+p[0]),now:Math.floor(now/1000)});
 const fee=priced.amount, expiresAt=now+60000;
 if(BigInt(b)<=fee+(kind===undefined?n:0n))throw Error('Not enough CYD for amount and protocol fee');
 if(kind===undefined)return {direction:'withdraw',account,amount,activation:'verified',manualClaim:true,
 fee:{chainId:cc,asset:'CYD',protocol:fee.toString(),keeper:'0',expiresAt}};
 if(!addr(token)||!['yield','cydx'].includes(kind))throw Error('Unsupported route');
 const asset=token.toLowerCase(), dx=kind==='cydx';
 if(dx?asset!==cydx:!assets.has(asset))throw Error('Unsupported asset');
 const [pg,cg]=await Promise.all([at(parent,parentRouter,'0xbda009fe'+aw(asset)),at(child,childRouter,'0xbda009fe'+aw(asset))]).then(pair=>pair.map(outAddr));
 if(dx?(pg!=='0xc1c1a534771ac216a40e96c7540b77e6e3910963'||cg!=='0xeb5e92c354d9099c39a75ca988e18bb788ccae74'):
      (pg!=='0x8b072cffb174339a90ec790c68d8eecdf5462a9d'||cg!=='0x3b31cdd315848672ef23c3a5f83509c452846002'))throw Error('Gateway not verified');
 const [pt,ct]=await Promise.all([at(parent,pg,'0xa7e28d48'+aw(asset)),at(child,cg,'0xa7e28d48'+aw(asset))]).then(pair=>pair.map(outAddr));
 if(pt!==ct||(dx&&ct!==cydxVault)||!hasCode(await child('eth_getCode',[ct,'latest'])))throw Error('Child asset not deployed');
 if(!dx){
   const vault=outAddr(await at(parent,'0xe8bf43c497b4f312c61de817f89065b6b7b98711','0xa2fc2afe'+aw(asset)));
   if(!hasCode(await parent('eth_getCode',[vault,'latest'])))throw Error('Arbitrum master vault not verified');
   if(outAddr(await at(parent,vault,'0x38d52e0f'))!==asset)throw Error('Arbitrum master vault asset mismatch');
 }
 const bal=BigInt('0x'+data(await at(child,ct,'0x70a08231'+aw(account)))[0]);
 if(bal<n)throw Error('Insufficient bridge token balance');
 const allowance=dx?BigInt('0x'+data(await at(child,ct,'0xdd62ed3e'+aw(account)+aw(cg)))[0]):0n;
 const bridgeData='0x7b3a3c8b'+aw(asset)+aw(account)+w(n)+w(128n)+w(0n);
 return {route:{kind,direction:'withdraw',account,token:asset,quantity:amount,verified:true,manualClaim:true,
  assetAllowance:allowance.toString(),bridgeData,expiresAt},quote:{chainId:cc,currency:'CYD',protocol:fee.toString(),keeper:'0',expiresAt}};
}
