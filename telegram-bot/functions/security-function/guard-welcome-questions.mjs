// SPDX-License-Identifier: GPL-3.0-only
// Keep keys stable when copy is edited. Pool shape: 36 topics × 6 phrasings.
const templates={
  arrival:'{What brought you to|What made you check out} {CurveYield|the CurveYield community|this corner of DeFi}?',
  level:'{Are you just getting started with|Are you already familiar with} {DeFi|onchain finance|earning yield onchain}?',
  favorite:'{What’s your go-to|What’s your favorite} {yield strategy|way to earn yield|approach to putting idle assets to work}?',
  goals:'{What would you most like to|What are you hoping to} {learn here|get better at in DeFi|figure out about earning yield}?',
  allocation:'{Do you lean toward|Are you more interested in} {stablecoin yield or volatile assets|one strategy or a few different ones|hands-off vaults or managing positions yourself}?',
  compare:'{When you compare|When you’re weighing up} {two vaults, what do you check first|two yields, what breaks the tie|two strategies, what would rule one out}?',
  build:'{If you built a vault, what would|If you could design a vault, what would} {you put in it|it do differently|be your first rule}?',
  clarity:'{What could we make clearer about|What would you like explained better about} {vaults|yield boosts|lending markets}?',
  choose:'{What got you interested in|What first made you curious about} {onchain yield|lending protocols|building with vaults}?',
  chains:'{Which chain do you|What chain do you} {use most for DeFi|usually look at first for yield|spend most of your time on}?',
  assumption:'{What’s one assumption you question|What’s one claim you take with a grain of salt} when {looking at APY|comparing vaults|reading about a yield strategy}?',
  risk:'{What’s your first check|What’s the first thing you look up} before {trying a vault|using a new protocol|allocating to a lending market}?',
  experience:'{What’s one thing you wish you knew|What would have saved you time} when you first {tried DeFi|used a vault|looked for onchain yield}?',
  research:'{Where do you usually start|What do you usually check first} when {researching a strategy|vetting a protocol|checking where yield comes from}?',
  feature:'{What feature would make|What would make} {vaults more useful to you|comparing strategies less of a chore|finding opportunities easier for you}?',
  manual:'{Which part would you rather automate|What would you hand off to a vault} when it comes to {rebalancing|compounding rewards|keeping an allocation current}?',
  curiosity:'{Are you mainly here to|Did you come here to} {learn, build, or find yield|check out vaults, markets, or both|browse or dig into a specific strategy}?',
  explain:'{How would you explain|How do you think about} {good yield versus high yield|when compounding actually helps|the trade-off between yield and liquidity}?',
  duration:'{Do you usually optimize for|Do you care more about} {liquidity or yield|simple strategies or more flexible ones|steady yield or a higher variable rate}?',
  favoritechain:'{What makes a chain worth using|What makes you stick with a chain} for {yield strategies|managing vault allocations|everyday DeFi}?',
  gap:'{What’s missing from|What would you add to} {your current DeFi toolkit|the way you track yield|the dashboards you use for vaults}?',
  past:'{Which kind of strategy surprised you|Have you ever been pleasantly surprised by a strategy} {after trying it|once you looked under the hood|when you compared it with your usual approach}?',
  advice:'{What tip would you give|What would you tell} a friend {trying their first vault|comparing yields for the first time|just starting out in DeFi}?',
  docs:'{Would you rather see|Which would help you more:} {a worked example or a quick comparison|a strategy walkthrough or a checklist|a plain-language overview or the contract details}?',
  supply:'{What matters most to you|What do you look at first} when {supplying assets to a market|picking collateral|checking the liquidity of a market}?',
  proof:'{What evidence helps you|What would you look for to} {trust a quoted yield|verify that a boost is working|decide a strategy is worth a closer look}?',
  observation:'{What have you been noticing|What’s caught your attention lately} {in DeFi|in lending markets|in the way protocols offer yield}?',
  incentives:'{How do you weigh|What’s your take on} {token incentives versus organic yield|higher rewards versus simpler mechanics|incentivized liquidity versus steady fee income}?',
  fit:'{What would make you try|What would get you interested in} {a new vault|a no-code vault builder|a strategy on a chain you haven’t used before}?',
  interface:'{What information belongs front and center|What should be easy to find} on {a vault page|a market page|a strategy comparison page}?',
  habits:'{Do you regularly check|How often do you check} {your allocations after you set them|how your yield is tracking|whether your strategy still makes sense}?',
  forum:'{What would you like to see discussed|What topic would you bring up} {in this group|with other CurveYield users|with people who build DeFi strategies}?',
  test:'{What would you test first|What would you want to try out} in {a new yield vault|a no-code vault builder|a lending market you’d never used before}?',
  puzzle:'{Is there anything you’re still curious about|What have you always wanted to understand better} when it comes to {vault fees|yield boosts|lending rates}?',
  example:'{What’s an example of|Can you think of} a DeFi tool that {felt intuitive right away|saved you time|made a complicated strategy easier to understand}?',
  next:'{What are you looking to try next|What would be fun to explore next} {in DeFi|with onchain yield|with vault strategies}?'
};
function expand(template){
  const token=/\{([^{}]+)\}/u.exec(template);
  return token?token[1].split('|').flatMap(value=>expand(template.replace(token[0],value))):[template];
}
export const questions=Object.freeze(Object.entries(templates).flatMap(([topic,template])=>
  expand(template).map((text,i)=>Object.freeze({id:topic+':'+i,topic,text}))));
if(questions.length!==216||new Set(questions.map(x=>x.text.normalize('NFKC').toLowerCase())).size!==216)
  throw new Error('Unexpected welcome pool shape');
function randomIndex(n){
  const x=new Uint32Array(1),cap=Math.floor(2**32/n)*n;
  do crypto.getRandomValues(x);while(x[0]>=cap);
  return x[0]%n;
}
export function reserveWelcomeQuestion(sql){
  sql.exec('CREATE TABLE IF NOT EXISTS guard_welcome_question (ordinal INTEGER PRIMARY KEY AUTOINCREMENT,question TEXT NOT NULL,topic TEXT NOT NULL,rendered TEXT NOT NULL)');
  const history=sql.exec('SELECT ordinal,question,topic,rendered FROM guard_welcome_question ORDER BY ordinal DESC LIMIT 216').toArray();
  const locked=new Set(history.slice(0,100).flatMap(x=>[x.question,x.rendered.normalize('NFKC').toLowerCase()]));
  const recentTopics=new Set(history.slice(0,8).map(x=>x.topic));
  const available=questions.filter(x=>!locked.has(x.id)&&!locked.has(x.text.normalize('NFKC').toLowerCase()));
  const diverse=available.filter(x=>!recentTopics.has(x.topic));
  const eligible=diverse.length?diverse:available;
  if(!eligible.length)throw new Error('Welcome questions exhausted');
  const used=new Set(history.map(x=>x.question));
  const unseen=eligible.filter(x=>!used.has(x.id));
  const q=unseen.length?unseen[randomIndex(unseen.length)]:eligible[randomIndex(eligible.length)];
  sql.exec('INSERT INTO guard_welcome_question(question,topic,rendered) VALUES (?,?,?)',q.id,q.topic,q.text);
  if(history.length===216)sql.exec('DELETE FROM guard_welcome_question WHERE ordinal<=?',history.at(-1).ordinal);
  return q;
}
