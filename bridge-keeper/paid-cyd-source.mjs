import { verifyOfflineQuote } from './quote-envelope.mjs';
import { readNativeFeeEvidence } from './fee-rpc.mjs';
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
export const nativeCydWithdrawPolicy=Object.freeze({
 id:'native-cyd-withdraw',revision:'wallet-batch-v1',sourceChainId:7333,destinationChainId:42161,
 sourceGateway:'0x0000000000000000000000000000000000000064',
 safe:'0xd4ccba698f6a668419c50e04827d26ddd1d67da0',
 assets:Object.freeze(['0x0000000000000000000000000000000000000000']),
});
// The quote store and RPC adapters must be trusted server-side components. Never accept this
// evidence from a browser or interpret absent trace data as a paid transfer.
export async function validatePaidCydSource({claim,storedEnvelope,keys,sourceInclusionTime,keeperFeeReceiver,
 maxFeeWei,readFees=readNativeFeeEvidence}={}){
 if(claim?.status!=='verified-unsigned-claim'||claim.asset!=='CYD'||
 !/^0x[0-9a-f]{40}$/i.test(keeperFeeReceiver??'')||/^0x0{40}$/i.test(keeperFeeReceiver)||
 equal(keeperFeeReceiver,nativeCydWithdrawPolicy.safe))return null;
 const route={...nativeCydWithdrawPolicy,maxFeeWei};
 const quote=verifyOfflineQuote(storedEnvelope,{keys,route,sourceInclusionTime});
 if(!quote||!equal(quote.sender,claim.sender)||!equal(quote.recipient,claim.recipient)||quote.amount!==claim.amount)return null;
 const trace=await readFees(claim.sourceHash);
 if(trace?.status!=='read_only_evidence'||trace.chainId!==7333||!equal(trace.txHash,claim.sourceHash)||
   !equal(trace.blockHash,claim.sourceBlock)||!Array.isArray(trace.feeTransfers))return null;
 const payments=trace.feeTransfers.filter(x=>x.success===true&&equal(x.txHash,claim.sourceHash)&&
   equal(x.from,quote.sender)&&x.data==='0x');
 const exact=(to,value)=>{const matches=payments.filter(x=>equal(x.to,to));return matches.length===1&&matches[0].value===value;};
 if(!exact(route.safe,quote.protocolFeeWei)||!exact(keeperFeeReceiver,quote.automationFeeWei))return null;
 return {quote,feeRecord:{quoteId:quote.quoteId,sourceTx:claim.sourceHash,sourceBlock:claim.sourceBlock,messageHash:claim.messageHash,
 sourceChainId:7333,destinationChainId:42161,protocolWei:quote.protocolFeeWei,automationWei:quote.automationFeeWei,totalWei:quote.feeWei}};
}
