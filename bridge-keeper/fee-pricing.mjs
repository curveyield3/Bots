const WAD=10n**18n;
// Price feed answer is USD/ETH scaled by 1e8; CYD pricer is protocol CYD/ETH scaled by 1e18.
const USD_TARGET_8=30_000_000n;
const ceil=(a,b)=>(a+b-1n)/b;
export function priceBridgeProtocolFee({sourceChainId,ethUsd8,ethUpdatedAt,ethRound,ethAnsweredInRound,cydPerEthWad,now,maxAge=3600}){
 if(typeof ethUsd8!=='bigint'||ethUsd8<=0n||typeof ethRound!=='bigint'||
    typeof ethAnsweredInRound!=='bigint'||ethRound<=0n||ethAnsweredInRound<ethRound||
    !Number.isSafeInteger(now)||!Number.isSafeInteger(ethUpdatedAt)||!Number.isSafeInteger(maxAge)||
    maxAge<=0||ethUpdatedAt>now||now-ethUpdatedAt>maxAge)throw Error('ETH/USD feed is unusable');
 if(sourceChainId==='0xa4b1')return {currency:'ETH',amount:ceil(USD_TARGET_8*WAD,ethUsd8),valuation:'ETH/USD'};
 if(sourceChainId==='0x1ca5'){
   if(typeof cydPerEthWad!=='bigint'||cydPerEthWad<=0n||cydPerEthWad>10n**26n)throw Error('CYD/ETH protocol rate unavailable');
   return {currency:'CYD',amount:ceil(USD_TARGET_8*cydPerEthWad,ethUsd8),valuation:'CurveYield protocol CYD/ETH rate, not a market quote'};
 }
 throw Error('Unsupported source network');
}
