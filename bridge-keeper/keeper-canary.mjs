import {inspectAutomaticClaim} from './automatic-claim.mjs';
import {BRIDGE} from './orbit-readonly.mjs';

const hash=v=>typeof v==='string'&&/^0x[0-9a-f]{64}$/i.test(v);
const addr=v=>typeof v==='string'&&/^0x[0-9a-f]{40}$/i.test(v)&&!/^0x0{40}$/i.test(v);
const n=v=>typeof v==='string'&&/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i.test(v)?BigInt(v):null;
const u=v=>typeof v==='string'&&/^(0|[1-9][0-9]{0,77})$/.test(v)?BigInt(v):null;
const eq=(x,y)=>typeof x==='string'&&typeof y==='string'&&x.toLowerCase()===y.toLowerCase();
const reject=reason=>({status:'not_sent',reason});
const hex=v=>'0x'+v.toString(16);
const cap=100000000000000n; // Hard canary ceiling: 0.0001 ETH per authorized claim.
// Only a privileged wrapper may supply signed-off service terms and transport.
// No browser route and no payable work without a durable reservation.
export async function runAuthorizedClaim({approval,keeper,parent,child,transport,lock,now=Date.now(),preview=inspectAutomaticClaim}={}){
 const max=u(approval?.maxGasWei);
 if(approval?.kind!=='one-claim-canary'||!Number.isSafeInteger(approval.expiresAt)||approval.expiresAt<=now||approval.expiresAt>now+600000||
  !hash(approval.sourceHash)||!addr(approval.recipient)||!addr(keeper)||!eq(keeper,approval.keeper)||
  !['CYD','CYDx'].includes(approval.asset)||!u(approval.amount)||!max||max>cap)return reject('invalid-approval');
 if(typeof parent!=='function'||typeof child!=='function'||typeof lock?.reserve!=='function'||typeof lock?.finish!=='function'||
    typeof transport?.submit!=='function')return reject('transport-or-durability-unavailable');
 const requested={sourceHash:approval.sourceHash,confirmationBlock:approval.confirmationBlock,keeper,parent,child};
 const sameIntent=c=>c.status==='verified-unsigned-claim'&&eq(c.sourceHash,approval.sourceHash)&&eq(c.recipient,approval.recipient)&&
   c.asset===approval.asset&&c.amount===approval.amount&&hash(c.messageHash)&&hash(c.confirmedRoot)&&eq(c.transaction?.to,BRIDGE.outbox)&&
   c.transaction?.chainId===42161&&eq(c.transaction?.from,keeper)&&c.transaction?.value==='0x0'&&/^0x08635a95(?:[a-f0-9]{2})+$/i.test(c.transaction?.data);
 let c, tx, total, exhausted;
 try{
   c=await preview(requested);
   if(c.status==='already-settled')return {status:'already-settled'};
   if(!sameIntent(c))return reject(c.reason??'claim-does-not-match-approved-intent');
   const [estimate,price,balance]=await Promise.all([parent('eth_estimateGas',[c.transaction]),parent('eth_gasPrice'),parent('eth_getBalance',[keeper,'pending'])]);
   const g=n(estimate),p=n(price),bal=n(balance);
   if(!g||!p||bal===null)return reject('unverified-fee-estimate');
   const gas=(g*120n+99n)/100n,maxFeePerGas=p*2n;
   total=gas*maxFeePerGas;
   if(total>max||bal<total)return reject('gas-budget-or-balance-insufficient');
   tx={...c.transaction,gas:hex(gas),maxFeePerGas:hex(maxFeePerGas),maxPriorityFeePerGas:hex(0n)};
   const current=await preview(requested);
   if(!sameIntent(current)||!eq(current.messageHash,c.messageHash)||!eq(current.confirmedRoot,c.confirmedRoot)||!eq(current.transaction.data,c.transaction.data))
     return reject('claim-changed-before-signing');
   exhausted=await lock.reserve({chainId:42161,sourceHash:approval.sourceHash,messageHash:c.messageHash,maximumCostWei:total.toString()});
 }catch{return reject('preflight-or-journal-failed');}
 if(exhausted!==true)return reject('duplicate-or-unavailable-journal');
 let txHash;
 try{
   txHash=await transport.submit(tx);
   if(!hash(txHash))throw Error('missing-transaction-hash');
 }catch{
   // An RPC timeout can occur after the submission. Do not release the lock
   // or retry until the signer/nonce and the canonical Outbox are reconciled.
   try{await lock.finish(c.messageHash,{state:'submission-uncertain'});}catch{}
   return {status:'submission-uncertain'};
 }
 try{await lock.finish(c.messageHash,{state:'submitted',txHash});}
 catch{return {status:'submitted-journal-unconfirmed',txHash};}
 return {status:'submitted-awaiting-final-receipt',txHash,maximumGasWei:total.toString()};
}
