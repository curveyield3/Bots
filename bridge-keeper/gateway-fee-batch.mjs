const ARB='0xa4b1', CURVE='0x1ca5';
const PARENT='0x6a523739d9d3e794690587c0e643d221b5aeefb0', CHILD='0x32675fd3705a4f9f57721cebeee0dbf755b28f91';
const parentSafe='0x47623c62f281807d615eeb4a2ceee9d97f9d3c49', childSafe='0xd4ccba698f6a668419c50e04827d26ddd1d67da0', parentCyd='0xcd01ee483a91177dfd70e4feea4f9dfe150f3078';
const dx='0xf8cc3a8dbc3d100a79d2eff4492c7b809837ec0b', dxVault='0xb63c69d13f3a3eeb44ae1a2aa4e2e0cb37c32ac4';
const dxParent='0xc1c1a534771ac216a40e96c7540b77e6e3910963', dxChild='0xeb5e92c354d9099c39a75ca988e18bb788ccae74';
const yParent='0x8b072cffb174339a90ec790c68d8eecdf5462a9d';
const yTokens=new Set(['0x82af49447d8a07e3bd95bd0d56f35241523fbab1','0xaf88d065e77c8cc2239327c5edb3a432268e5831',
  '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9','0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f']);
function address(x){ if(typeof x!=='string'||!/^0x[0-9a-f]{40}$/i.test(x)||/^0x0{40}$/i.test(x))throw Error('Invalid address');return x.toLowerCase();}
const amount=(x)=>{if(typeof x!=='bigint'||x<0n||x>=2n**256n)throw Error('Invalid amount');return x;};
const wad=(x)=>amount(x).toString(16).padStart(64,'0'), addrWord=x=>address(x).slice(2).padStart(64,'0');
const hex=x=>'0x'+amount(x).toString(16);
const pinKeeper='0x3b279a7baea494ac89121585e51b6784ede6611d';
export function buildGatewayFeeBatch({kind,direction,account,token,quantity,route,quote,capabilities,now=Date.now()}={}){
 if(!['yield','cydx'].includes(kind)||!['deposit','withdraw'].includes(direction))throw Error('Unsupported route');
 const from=address(account), asset=address(token), qty=amount(quantity), parent=direction==='deposit', dxRoute=kind==='cydx';
 if(qty===0n||!(dxRoute?asset===dx:yTokens.has(asset)))throw Error('Asset unavailable');
 const chainId=parent?ARB:CURVE, currency=parent?'ETH':'CYD', treasury=parent?parentSafe:childSafe;
 if(!['supported','ready'].includes(capabilities?.[chainId]?.atomic?.status))throw Error('This wallet cannot batch on the source chain');
 if(route?.verified!==true||(route.automaticDeliveryReady!==true && !(direction==='withdraw'&&route.manualClaim===true&&quote?.keeper===0n))||!Number.isSafeInteger(route.expiresAt)||route.expiresAt<=now||
    route.kind!==kind||route.direction!==direction||address(route.account)!==from||address(route.token)!==asset||route.quantity!==qty||
    !quote||quote.currency!==currency||quote.chainId!==chainId||quote.protocol!==(parent?200000000000000n:30000000000000000000n)||!Number.isSafeInteger(quote.expiresAt)||quote.expiresAt<=now)
   throw Error('No verified paid route; no fee will be charged');
 const data=route.bridgeData;
 if(typeof data!=='string'||!/^0x[0-9a-f]{8}(?:[a-f0-9]{64}){3,32}$/i.test(data))throw Error('Invalid bridge calldata');
 const words=data.slice(10).toLowerCase().match(/.{64}/g), sel=data.slice(0,10).toLowerCase();
 const indices=parent?(dxRoute?(sel==='0x4fb1a07b'?[2,3,1]:sel==='0xd2ce7d65'?[1,2,null]:null):(sel==='0x77574101'?[2,3,1]:null)):
  (sel==='0x7b3a3c8b'?[1,2,null]:null);
 if(!indices||words[0]!==addrWord(asset)||words[indices[0]]!==addrWord(from)||words[indices[1]]!==wad(qty)||
    (indices[2]!==null&&words[indices[2]]!==addrWord(from)))throw Error('Bridge recipient, refund or amount does not match');
 if(parent&&dxRoute&&route.retryableFundingMode!=='atomic-verified')throw Error('CYDx return gas funding is not verified');
 const calls=[{to:treasury,value:hex(quote.protocol),data:'0x'}];
 const keeperFee=amount(quote.keeper??0n);
 if(keeperFee>0n){
   if(parent||address(quote.keeperReceiver)!==pinKeeper||route.keeperFunded!==true)throw Error('Keeper payment unavailable');
   calls.push({to:pinKeeper,value:hex(keeperFee),data:'0x'});
 }
 const appendApproval=(token,spender,needed,allowance)=>{
  if(amount(allowance)>=amount(needed))return;
  if(allowance>0n)calls.push({to:token,value:'0x0',data:'0x095ea7b3'+addrWord(spender)+wad(0n)});
  calls.push({to:token,value:'0x0',data:'0x095ea7b3'+addrWord(spender)+wad(needed)});
 };
 if(parent){
  const spender=dxRoute?dxParent:yParent;
  appendApproval(asset,spender,qty,route.assetAllowance);
  if(amount(route.retryableBudget)>0n)appendApproval(parentCyd,spender,route.retryableBudget,route.gasAllowance);
 }else if(dxRoute){appendApproval(dxVault,dxChild,qty,route.assetAllowance);}
 calls.push({to:parent?PARENT:CHILD,value:'0x0',data});
 return {method:'wallet_sendCalls',params:[{version:'2.0.0',from,chainId,atomicRequired:true,calls}],currency,keeperFee};
}
