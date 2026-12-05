// SPDX-License-Identifier: GPL-3.0-only
// Keep keys stable when copy is edited. Pool shape: 36 topics × 6 phrasings.
const templates={
  "arrival": "{What brought you to|How did you find|What made you check out} {CurveYield|this community}?",
  "level": "{Are you new to|Have you spent much time around|Is this your first time exploring} {DeFi|crypto communities}?",
  "favorite": "{What do you enjoy most about|What’s the fun part of|What keeps you curious about} {crypto|DeFi}?",
  "goals": "{What would you like to learn|What are you hoping to find out|What would you like to understand better} {while you’re here|in this group}?",
  "allocation": "{Are you here to learn or just look around|Are you exploring or looking for something specific|Are you browsing or here with a question} {today|right now}?",
  "compare": "{What makes|What would make|What helps make} {a new community worth sticking with|an online group worth coming back to}?",
  "build": "{If you could make a simple tool for|If you could build one thing for|If you could dream up an app for} {this community, what would it do|people who are new here, what would it help with}?",
  "clarity": "{What would you like us to explain|What should we make easier to understand|What could we explain in plain English} {around here|for someone who just joined}?",
  "choose": "{What first got you curious about|How did you get interested in|What was your introduction to} {crypto|DeFi}?",
  "chains": "{Is there|Do you have|Can you think of} {an app that made crypto feel easier to use|a website that helped you get your bearings in crypto}?",
  "assumption": "{What confused you at first about|What took a while to click about|What still feels unfamiliar about} {crypto|DeFi}?",
  "risk": "{What helps you feel comfortable trying|What makes you willing to try|What do you like to know before trying} {a new app|a new website}?",
  "experience": "{What do you wish someone told you|What would have made life easier|What would you tell your past self now} {when you first explored crypto|on your first day in a crypto community}?",
  "research": "{Where do you look first|Where do you usually turn|Who or what helps you most} when you {want to learn something new|get stuck on a question}?",
  "feature": "{What would make this place more useful|What would make you want to come back|What could we do to make things easier} {for you|when you’re new here}?",
  "manual": "{What part of getting started could be easier|What feels like an unnecessary hurdle|What step do you wish you could skip} {in crypto apps|when trying a new crypto website}?",
  "curiosity": "{Would you rather try|Which sounds better right now:|Which would you be more comfortable with:} {asking a question or listening in|talking through an idea or looking around}?",
  "explain": "{Is there a crypto word|What’s a word|Is there a bit of jargon} {you keep seeing but would like explained|you wish people would just say in plain English}?",
  "duration": "{Do you tend to|Are you more likely to|Would you usually} {try something right away or watch how others use it first|read a quick guide or jump in and figure it out}?",
  "favoritechain": "{What makes|What keeps|What helps make} {a crypto app easy for you to use|a website simple enough to come back to}?",
  "gap": "{What would you like us to share more of|What would you be happy to see more often|What would you enjoy seeing more of} {in this group|around here}?",
  "past": "{Has anything surprised you|Was anything not what you expected|Have you found anything unexpectedly fun} {while exploring crypto|since you started looking around here}?",
  "advice": "{What would you say to|What’s one tip you’d give|What would you tell} {someone joining their first online community|a friend who’s shy about asking a question}?",
  "docs": "{Would you prefer|What works better for you:|What would you reach for first:} {a quick example or a short guide|a quick video or a written explanation}?",
  "supply": "{What are you most curious about today|What’s one question on your mind right now|What would you like a quick answer to} {about CurveYield|about this group}?",
  "proof": "{What makes you trust|What helps you feel confident about|What’s a good sign when you’re reading} {an explanation online|an answer from a community}?",
  "observation": "{What has caught your eye|What’s something interesting you’ve seen|What have you been curious about} {in crypto lately|around here so far}?",
  "incentives": "{What brings you back to|What makes you look forward to visiting|What’s your favorite thing about} {a good group chat|an online community you like}?",
  "fit": "{Is there anything here you’d like to try|What would you like to take a closer look at|What sounds like something you’d want to explore} {first|when you have a little time}?",
  "interface": "{What should be the easiest thing to find|What would you want us to point out first|What would you look for first} {when you join a group like this|when you open a crypto app for the first time}?",
  "habits": "{Do you usually|When you join a new group, do you tend to|Are you more likely to} {say hi right away or read along for a bit|pick up the conversation first or ask a question right away}?",
  "forum": "{What do you enjoy talking about|What topic could you happily chat about|What would you like to talk about} {with people here|in a group like this}?",
  "test": "{What’s something new you’ve wanted to try|What would you like to have a go at|What have you been meaning to check out} {in crypto lately|when you have a free afternoon}?",
  "puzzle": "{What’s a question you thought was too basic to ask|What’s something you’d like to ask without getting a jargon-filled answer|What’s one thing you’d like someone to make simple} {about crypto|about DeFi}?",
  "example": "{Have you found|Can you name|Do you remember} {a group that made you feel welcome right away|an app that made something confusing feel simple}?",
  "next": "{What would you like to explore next|What would you like to know more about|What are you curious to try} {here|with this community}?"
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
