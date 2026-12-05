const reference='https://docs.stakedao.org/liquidlockers';
export const lockerFacts='Stake DAO sdCRV is a transferable liquid locker token representing CRV locked by Stake DAO. sdCRV can be swapped through DEX liquidity pools, and its exchange rate relative to CRV can move. Do not promise direct redemption at par, a particular swap price, or current liquidity without a live quote.';
export function lockerAnswer(answer,isFollowup){
 const unsupported=/not (?:freely )?transferable|non[- ]transferable|cannot (?:be )?(?:trade|transfer|swap)|guaranteed|redeem(?:ed|able)? (?:at|1:1)|no liquidity|always (?:sell|swap|redeem)/i;
 if(unsupported.test(answer)||!(/sdcrv/i.test(answer)&&/transferable|(?:d|D)EX|liquidity pool/.test(answer))){
  return isFollowup?'For sdCRV, liquidity comes from DEX pools. The swap price and how much you can trade depend on available pool liquidity and trade size. I can’t check current depth. '+reference
  :'sdCRV is Stake DAO’s transferable token for locked CRV. Users can trade it through DEX pools; its market price can differ from CRV. '+reference;
 }
 return answer.replaceAll('**','');
}
