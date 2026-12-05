import {BRIDGE} from './orbit-readonly.mjs';
const hash=x=>typeof x==='string'&&/^0x[0-9a-f]{64}$/i.test(x);
const quantity=x=>typeof x==='string'&&/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i.test(x);
const eq=(x,y)=>typeof x==='string'&&typeof y==='string'&&x.toLowerCase()===y.toLowerCase();
const CONFIRMED='0xfc42829b29c259a7370ab56c8f69fce23b5f351a9ce151da453281993ec0090c';
export async function findLatestFinalizedConfirmation(parent,{fromBlock,window=2048,maxWindows=16}={}){
 if(typeof parent!=='function'||!quantity(fromBlock)||!Number.isSafeInteger(window)||window<=0||window>10000||
   !Number.isSafeInteger(maxWindows)||maxWindows<=0||maxWindows>100)throw Error('Invalid finalized confirmation search range');
 const [chain,tail]=await Promise.all([parent('eth_chainId'),parent('eth_getBlockByNumber',['finalized',false])]);
 if(chain!==BRIDGE.parentChain||!quantity(tail?.number)||!hash(tail.hash))return null;
 const [assertion,genesis]=await Promise.all([parent('eth_call',[{to:BRIDGE.rollup,data:'0x65f7f80d'},tail.number]),parent('eth_call',[{to:BRIDGE.rollup,data:'0x353325e0'},tail.number])]);
 if(!hash(assertion)||!hash(genesis)||BigInt(assertion)===0n||eq(assertion,genesis))return null;
 const min=BigInt(fromBlock), fmt=x=>'0x'+x.toString(16);
 let to=BigInt(tail.number);
 for(let i=0;i<maxWindows&&to>=min;i++){
   let start=to-BigInt(window)+1n;if(start<min)start=min;
   const list=await parent('eth_getLogs',[{address:BRIDGE.rollup,fromBlock:fmt(start),toBlock:fmt(to),topics:[CONFIRMED,assertion]}]);
   if(!Array.isArray(list)||list.length>1)return null;
   if(list.length===1){
     const l=list[0];
     if(l.removed||!eq(l.address,BRIDGE.rollup)||!eq(l.topics?.[0],CONFIRMED)||!eq(l.topics?.[1],assertion)||
      !hash(l.blockHash)||!quantity(l.blockNumber)||BigInt(l.blockNumber)<start||BigInt(l.blockNumber)>to)return null;
     const block=await parent('eth_getBlockByNumber',[l.blockNumber,false]);
     return eq(block?.hash,l.blockHash)&&block?.number===l.blockNumber?l.blockNumber:null;
   }
   if(start===0n)break;to=start-1n;
 }
 return null;
}
