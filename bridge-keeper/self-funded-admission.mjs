/**
 * Accounting gate for a bridge payment and the destination gas reservation.
 * The caller must obtain these records itself from pinned chain reads and its
 * approved sponsor. Do not wire this to a browser or user-supplied JSON.
 * A positive result is only a funding reconciliation, not a signer approval.
 */
const uint=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,77})$/.test(x)&&BigInt(x)<2n**256n;
const dig=x=>typeof x==='string'&&/^0x[0-9a-f]{64}$/i.test(x);
const eq=(x,y)=>typeof x==='string'&&typeof y==='string'&&x.toLowerCase()===y.toLowerCase();
const chainId=x=>Number.isSafeInteger(x)&&x>0;
const no=reason=>({covered:false,reason,authorizesDelivery:false});

export function reconcileBridgeFunding({quote,feeRecord,claim,gas,sponsor,rate,now}={}){
 if(!Number.isSafeInteger(now)||now<0||quote?.authenticated!==true||!uint(quote.automationFeeWei)||!uint(quote.protocolFeeWei)||!uint(quote.feeWei)||
   !dig(feeRecord?.sourceTx)||!dig(feeRecord?.messageHash)||feeRecord.quoteId!==quote.quoteId||
   feeRecord.sourceChainId!==quote.sourceChainId||feeRecord.destinationChainId!==quote.destinationChainId||
   !chainId(quote.sourceChainId)||!chainId(quote.destinationChainId)||quote.sourceChainId===quote.destinationChainId||
   !eq(feeRecord.sourceBlock,claim?.sourceBlock)||!eq(feeRecord.sourceTx,claim?.sourceHash)||
   !eq(feeRecord.messageHash,claim?.messageHash)||!eq(quote.recipient,claim?.recipient)||claim?.amount!==quote.amount||
   claim?.status!=='verified-unsigned-claim'||claim.transaction?.chainId!==quote.destinationChainId||
   feeRecord.protocolWei!==quote.protocolFeeWei||feeRecord.automationWei!==quote.automationFeeWei||
   feeRecord.totalWei!==quote.feeWei||BigInt(quote.protocolFeeWei)+BigInt(quote.automationFeeWei)!==BigInt(quote.feeWei))return no('bridge-fee-not-bound');
 if(!uint(gas?.limit)||!uint(gas?.maxFeePerGas)||!uint(gas?.maxAdditionalFeeWei)||gas.chainId!==quote.destinationChainId)return no('missing-destination-gas-bound');
 const destinationCost=BigInt(gas.limit)*BigInt(gas.maxFeePerGas)+BigInt(gas.maxAdditionalFeeWei);
 if(!destinationCost||destinationCost>=2n**256n)return no('invalid-destination-gas-bound');
 // The source fee cannot front destination gas. Require the destination sponsor
 // to reserve a cost bound for this exact verified message, without user top-up.
 if(sponsor?.providerApproved!==true||sponsor.chainId!==quote.destinationChainId||!eq(sponsor.messageHash,claim.messageHash)||
   !uint(sponsor.reservedWei)||BigInt(sponsor.reservedWei)<destinationCost||!Number.isSafeInteger(sponsor.expiresAt)||sponsor.expiresAt<=now)
   return no('destination-gas-not-reserved');
 if(rate?.verified!==true||rate.sourceChainId!==quote.sourceChainId||rate.destinationChainId!==quote.destinationChainId||
   !uint(rate.sourceWei)||!uint(rate.destinationWei)||BigInt(rate.sourceWei)===0n||BigInt(rate.destinationWei)===0n||
   !Number.isSafeInteger(rate.observedAt)||rate.observedAt>now||now-rate.observedAt>120)
   return no('conversion-not-verified');
 const n=destinationCost*BigInt(rate.sourceWei),d=BigInt(rate.destinationWei);
 const required=(n+d-1n)/d;
 if(required>BigInt(quote.automationFeeWei))return no('automation-fee-insufficient');
 return {covered:true,maximumDestinationGasWei:destinationCost.toString(),maximumSourceReimbursementWei:required.toString(),authorizesDelivery:false};
}
