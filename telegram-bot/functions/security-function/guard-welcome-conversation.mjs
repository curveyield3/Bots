// SPDX-License-Identifier: GPL-3.0-only
// Short-lived onboarding conversation. Raw messages are never persisted.
const beginner=/\b(?:new to (?:de\s?fi|crypto|onchain)|beginner|just (?:getting started|starting)|first (?:time|vault)|no idea where to start)\b/iu;
const themes=[
  ['stable',/\b(?:stablecoins?|usdc|usdt|frax|dai|stables)\b/iu,'Stablecoin yield is a good place to compare the source of yield and the exit terms. Are you looking for lending, LP fees, or something you can mostly leave alone?'],
  ['build',/\b(?:build|building|create|launch|design)\b.{0,32}\b(?:vault|strategy|market|allocation)\b/iu,'What asset would users deposit first? That choice narrows the strategies worth looking at.'],
  ['lending',/\b(?:lending|lend|lending market|borrow|morpho|aave|collateral|lltv)\b/iu,'Are you looking to supply assets or borrow against them? The things worth checking are different on each side.'],
  ['vault',/\b(?:vaults?|yearn|autocompound|auto.compound|beefy|omni vaults?|rebalance|compounding)\b/iu,'Would you rather keep one strategy simple or spread an allocation across a few? I’d compare how users exit before picking either.'],
  ['risk',/\b(?:risk|liquidity|withdraw|exit|peg|depeg|slippage|audit|audits|security)\b/iu,'What would worry you most: getting out quickly, the asset moving against you, or the strategy itself failing? Those are three different checks.'],
  ['chains',/\b(?:arbitrum|ethereum|base|katana|fraxtal|mainnet|polygon|optimism|solana|chain)\b/iu,'What keeps you on that chain: where your assets already are, fees, or the available strategies?'],
  ['rewards',/\b(?:boost|boosts|incentives?|rewards?|stakedao|liquid locker|lockers|boosthub|sdt|crv|fxn)\b/iu,'Are you more interested in where the boost comes from or what users can do with the position afterward?'],
  ['yield',/\b(?:yield|apr|apy|farm|farming|returns|staking|stake|basis|lp|pools?)\b/iu,'What makes a strategy worth keeping for you: steadier yield, a simpler exit, or fewer positions to manage?'],
  ['docs',/\b(?:docs|documentation|tutorial|read|research|source|walkthrough|checklist)\b/iu,'Would a quick example help, or do you want to go straight to how the strategy works under the hood?'],
  ['explore',/\b(?:here to|curious|look(?:ing)? around|explor(?:e|ing)|learn|checking (?:it|things|out)|friend (?:sent|told)|heard about)\b/iu,'What should we point you toward first: vaults, lending markets, or how the yield boosts work?']
];
const unrelated=/^\s*(?:\/|https?:\/\/|gm[!. ]*$|gn[!. ]*$|(?:hello|hi|hey)[!. ]*$|(?:thanks|thank you|lol|nice)[!. ]*$)/iu;
export function onboardingResponse(value,{direct=false,topic=null}={}){
  if(typeof value!=='string'||!value.trim()||value.length>2048)return null;
  const text=value.normalize('NFKC').trim();
  if(!direct&&unrelated.test(text))return null;
  if(beginner.test(text)||((topic==='level'||direct)&&/^\s*(?:i(?:’|'| a)m )?(?:new|a beginner|brand new)[.!]?$/iu.test(text)))
    return 'Welcome to DeFi! Would it help to start with how vault shares work, or with where the yield comes from?';
  for(const [,pattern,reply] of themes)if(pattern.test(text))return reply;
  if(direct&&/\p{L}/u.test(text)&&!unrelated.test(text))
    return 'What would make that more useful to you? A concrete example usually gives us more to work with.';
  if(!direct&&['arrival','curiosity','next','goals'].includes(topic)&&/^(?:i(?:’|'| a)m |i came |i want |i got |i heard |looking to |mostly here )/iu.test(text)&&text.split(/\s+/u).length>=4)
    return 'What are you most curious to try first? I can help narrow down where to look.';
  return null;
}

// Later turns favor a concrete observation over another interview question.
const later=[
  [/(?:^|\b)(?:thanks|thank you|got it|that helps|makes sense|all good|im good)(?:[!. ]*$)/iu,null],
  [/\b(?:shares?|share price)\b/iu,'A vault share is a claim on a slice of the vault, not a fixed token balance. What a share is worth can move as the strategy gains or loses value.'],
  [/\b(?:rewards?|incentives?|apy|apr|headline)\b/iu,'I’d separate the base return from temporary incentives. That makes it much easier to compare two opportunities on the same footing.'],
  [/\b(?:withdraw(?:al|als|ing)?|exit|liquidity|locked|lockup)\b/iu,'One useful distinction: TVL tells you what’s there, not what you can pull out right away. The actual exit rules matter more for that.'],
  [/\b(?:stablecoins?|usdc|usdt|peg|depeg)\b/iu,'A dollar-denominated yield doesn’t remove asset risk. I’d check the stablecoin and the strategy separately.'],
  [/\b(?:build|allocation|allocate|strategy|strategies)\b/iu,'I’d start with one deposit asset and one strategy that’s easy to reason about, then add routes only when they solve a specific problem.'],
  [/\b(?:lending|borrow|collateral|ltv)\b/iu,'Lenders and borrowers can care about the same market for different reasons. I’d look at liquidity for an exit and at collateral and liquidation rules before borrowing.']
];
export function continueOnboarding(value){
  if(typeof value!=='string'||!value.trim()||value.length>2048)return null;
  const text=value.normalize('NFKC').trim();
  if(unrelated.test(text))return null;
  for(const [pattern,copy] of later)if(pattern.test(text))return copy;
  return null;
}
