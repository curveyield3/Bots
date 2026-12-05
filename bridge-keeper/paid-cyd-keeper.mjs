import {inspectAutomaticClaim} from './automatic-claim.mjs';
import {reconcileBridgeFunding} from './self-funded-admission.mjs';
import {BRIDGE} from './orbit-readonly.mjs';
const hash=s=>typeof s==='string'&&/^0x[0-9a-f]{64}$/i.test(s);
const address=s=>typeof s==='string'&&/^0x[0-9a-f]{40}$/i.test(s)&&!/^0x0{40}$/i.test(s);
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
const qty=s=>typeof s==='string'&&/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i.test(s)?BigInt(s):null;
const h=x=>'0x'+x.toString(16);
const stop=reason=>({status:'not_sent',reason});
const maxGasWei=100000000000000n;
const eligible=(x,keeper,sourceHash)=>x?.status==='verified-unsigned-claim'&&x.asset==='CYD'&&
 eq(x.sourceHash,sourceHash)&&hash(x.sourceBlock)&&hash(x.messageHash)&&hash(x.confirmedRoot)&&address(x.recipient)&&
 typeof x.amount==='string'&&/^[1-9][0-9]{0,76}$/.test(x.amount)&&
 x.transaction?.chainId===42161&&eq(x.transaction.to,BRIDGE.outbox)&&eq(x.transaction.from,keeper)&&
 x.transaction.value==='0x0'&&/^0x08635a95(?:[0-9a-f]{2})+$/i.test(x.transaction.data);
// Recurring keeper core. The only input submitted by the queue is the source transaction hash.
// The watcher provides the finalized assertion, fee proof, rate and reservation through trusted
// server components; none may be supplied by, or copied from, the browser request.
export async function processPaidCydClaim({sourceHash,keeper,parent,child,latestConfirmationBlock,
 acquireFundingEvidence, journal, transport, preview=inspectAutomaticClaim, clock=Date.now}={}){
 if(!hash(sourceHash)||!address(keeper)||typeof parent!=='function'||typeof child!=='function'||
 typeof latestConfirmationBlock!=='function'||typeof acquireFundingEvidence!=='function'||
 typeof journal?.reserve!=='function'||typeof journal?.finish!=='function'||typeof transport?.submit!=='function')return stop('keeper-dependencies-unavailable');
 let c,tx,total;
 try{
   const confirmationBlock=await latestConfirmationBlock();
   if(qty(confirmationBlock)===null)return stop('confirmation-not-yet-available');
   const input={sourceHash,keeper,confirmationBlock,parent,child};
   c=await preview(input);
   if(c?.status==='already-settled')return {status:'already-settled'};
   if(!eligible(c,keeper,sourceHash))return stop(c?.reason??'claim-not-verified');
   const [est,gasPrice,balance]=await Promise.all([parent('eth_estimateGas',[c.transaction]),parent('eth_gasPrice'),parent('eth_getBalance',[keeper,'pending'])]);
   const e=qty(est),p=qty(gasPrice),b=qty(balance);
   if(!e||!p||b===null)return stop('gas-or-balance-unverified');
   const gas=(e*120n+99n)/100n, price=p*2n;
   // Arbitrum eth_estimateGas is already all-in (L2 gas plus L1 posting estimate).
   total=gas*price;
   if(total>maxGasWei||b<total)return stop('destination-eth-unavailable');
   const evidence=await acquireFundingEvidence({claim:c,maximumCostWei:total.toString()});
   if(evidence?.quote?.sourceChainId!==7333||evidence?.quote?.destinationChainId!==42161||evidence?.quote?.asset!=='0x0000000000000000000000000000000000000000')
      return stop('unverified-native-cyd-fee-payment');
   const gasBound={chainId:42161,limit:gas.toString(),maxFeePerGas:price.toString(),maxAdditionalFeeWei:'0'};
   const funding=reconcileBridgeFunding({quote:evidence.quote,feeRecord:evidence.feeRecord,claim:c,gas:gasBound,
    sponsor:evidence.sponsor,rate:evidence.rate,now:Math.floor(clock()/1000)});
   if(!funding.covered)return stop(funding.reason);
   const current=await preview(input);
   if(!eligible(current,keeper,sourceHash)||!eq(current.messageHash,c.messageHash)||!eq(current.sourceBlock,c.sourceBlock)||
      !eq(current.confirmedRoot,c.confirmedRoot)||!eq(current.recipient,c.recipient)||current.amount!==c.amount||
      !eq(current.transaction.data,c.transaction.data)) return stop('claim-changed-before-submission');
   if(evidence.sponsor.expiresAt<=Math.floor(clock()/1000))return stop('gas-reservation-expired');
   if(await journal.reserve({chainId:42161,sourceHash,messageHash:c.messageHash,quoteId:evidence.quote.quoteId,
     maximumCostWei:total.toString()})!==true)return stop('duplicate-or-unavailable-journal');
   tx={...c.transaction,gas:h(gas),maxFeePerGas:h(price),maxPriorityFeePerGas:'0x0'};
 }catch{return stop('verification-or-reservation-failed');}
 try{
   const txHash=await transport.submit(tx);
   if(!hash(txHash))throw Error('Invalid destination transaction hash');
   try{await journal.finish(c.messageHash,{state:'submitted',txHash});}
   catch{return {status:'submitted-journal-unconfirmed',txHash};}
   return {status:'submitted-awaiting-final-receipt',txHash,maximumGasWei:total.toString()};
 }catch{
   try{await journal.finish(c.messageHash,{state:'submission-uncertain'});}catch{}
   return {status:'submission-uncertain'};
 }
}
