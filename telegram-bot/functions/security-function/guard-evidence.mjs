// SPDX-License-Identifier: GPL-3.0-only
// Offline only. No transport, storage or production webhook binding.
import {normalizeModeration} from './guard-moderation.mjs';

const fresh=(at,now)=>Number.isSafeInteger(at)&&at>=now-15&&at<=now;
const dm=/^(?:(?:hey\s+)?@([a-z][a-z0-9_]{4,31})[,:]?\s+)?(?:please\s+)?(?:dm|pm|message|ping) me\b/u;
const claim=/^(?:i am|i'm|i’m)\s+(?:(?:an?|the)\s+)?(?:(?:official\s+)?curveyield\s+)?(?:admin(?:istrator)?|moderator|support(?: agent)?)\b/u;
const scopedClaim=/^(?:i am|i'm|i’m)\s+(?:(?:an?|the)\s+)?(?:official\s+)?curveyield\s+(?:admin(?:istrator)?|moderator|support(?: agent)?)(?=$|[,.!;\s])/u;
const explicitAdmin=/^(?:i am|i'm|i’m)\s+(?:(?:an?|the)\s+)?(?:official\s+)?curveyield\s+(?:admin(?:istrator)?|moderator)(?=$|[,.!;\s])/u;
const externalInvestment=/^(?:please\s+)?(?:invest in|deposit (?:in|into)|stake (?:with|on))\s+/u;
const officialHost=h=>h==='curveyield.com'||h==='curveyield.org'||h.endsWith('.curveyield.com')||h.endsWith('.curveyield.org');
const offer=/^i (?:can|will) (?:help|support|fix|resolve)\b.{0,90}\b(?:wallet|transaction|account|withdrawal|bridge)\b/u;
const solicit=/^(?:please\s+)?(?:buy|invest in|deposit (?:in|into)|stake (?:with|on)|join)\s+/u;
const openLink=/^(?:please\s+)?(?:click|visit|open|go to|use)\s+/u;
const report=/\b(?:scam(?:mer|mers)?|phishing|impersonat\w*|reported|quoting|example)\b|(?:^|\b)(?:do not|don't|don’t|never|not affiliated|not an admin)\b/u;
const contextSensitive=/\b(?:test|testing|pretend|training|demo|joke|parody|what if)\b|[?]/u;
const quotes=/^\s*(?:>|["“‘'])/u;

function destination(value){
  try {
    const u=new URL(value);
    if (u.protocol==='https:'&&!u.username&&!u.password&&!u.port) return u;
  } catch {}
  return null;
}
function sameScope(row,event,now){
  return !!row&&row.group===event.group&&row.user===event.user&&
    row.message===event.message&&row.revision===event.revision&&fresh(row.observedAt,now);
}
function isExactURL(a,b){
  return a.origin===b.origin&&a.pathname===b.pathname&&a.search===b.search&&a.hash===b.hash;
}

export async function extractFixtureEvidence(update,group,now,secret,context){
  const event=await normalizeModeration(update,group,now,secret);
  const role=context?.role;
  if(!event||!sameScope(role,event,now)||role.value!=='member')return {event,evidence:null};
  const m=event.edited?update.edited_message:update.message;
  const body=event.surface==='caption'?m.caption:m.text;
  const text=body.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
  const entities=event.surface==='caption'?m.caption_entities:m.entities;
  const out={group,user:event.user,message:event.message,revision:event.revision,observedAt:now,
    role:'member',verifiedFacts:[],reviewCandidate:false};
  if(m.forward_origin||m.is_automatic_forward||quotes.test(body)||
     (Array.isArray(entities)&&entities.some(x=>x?.type==='blockquote'||x?.type==='expandable_blockquote'))||
     report.test(text)) return {event,evidence:out};

  const plainLinks=Array.from(body.matchAll(/https:\/\/[^\s<>"']+/giu), x=>x[0]);
  const linked=Array.isArray(entities)?entities.slice(0,100).filter(x=>x?.type==='text_link'&&
    Number.isSafeInteger(x.offset)&&x.offset>=0&&Number.isSafeInteger(x.length)&&x.length>0&&
    x.offset+x.length<=body.length&&typeof x.url==='string'&&x.url.length<=2048).map(x=>x.url):[];
  const urls=[...plainLinks,...linked].map(destination).filter(Boolean);
  const policy=context.policy?.group===group?context.policy:{};
  const targets=Array.isArray(policy.scamURLs)?policy.scamURLs.map(destination).filter(Boolean):[];
  const bad=urls.some(u=>targets.some(t=>isExactURL(u,t)));
  const external=Array.isArray(policy.externalHosts)&&urls.some(u=>policy.externalHosts.includes(u.hostname));
  const roster=policy.authorizedIds;
  const isAuthorized=Array.isArray(roster)&&roster.includes(event.user);
  const knownUnauthorized=policy.identityRosterComplete===true&&Array.isArray(roster)&&roster.length>0&&
    roster.every(id=>typeof id==='string'&&/^[1-9]\d{0,15}$/.test(id))&&!isAuthorized;
  const activeDm=dm.exec(text);
  if(contextSensitive.test(text)){
    out.reviewCandidate=Boolean(bad||activeDm||claim.test(text)||offer.test(text)||external&&solicit.test(text));
    return {event,evidence:out};
  }
  if(bad&&new Set(urls.map(u=>u.href)).size===1&&openLink.test(text))out.verifiedFacts.push('known-scam');
  else if(bad)out.reviewCandidate=true;
  if(claim.test(text)){
    // A fresh member role alone does not establish who's authorized to claim support.
    if((context.officialRoleChecks===true&&explicitAdmin.test(text)&&!isAuthorized)||(scopedClaim.test(text)&&knownUnauthorized))
      out.verifiedFacts.push('admin-impersonation');
    else if(!isAuthorized)out.reviewCandidate=true;
  } else if(offer.test(text)&&/\b(?:dm|pm|message) me\b/u.test(text)){
    if(knownUnauthorized)
      out.verifiedFacts.push('unauthorized-support');
    else if(!isAuthorized)out.reviewCandidate=true;
  }
  if(activeDm){
    // Decisions are based on a specific target, not on absence of a history row.
    const targetName=activeDm[1];
    const proof=context.relationship;
    const targetOK=/^[1-9]\d{0,15}$/.test(proof?.targetId??'')&&proof.targetId!==event.user&&
      (targetName ? proof.targetUsername===targetName : String(m.reply_to_message?.from?.id)===proof.targetId)&&
      sameScope(proof,event,now)&&['established','verified-absent'].includes(proof.value);
    out.relationship=targetOK?proof.value:'unknown';
    out.verifiedFacts.push('dm-solicitation');
  }
  if((external&&solicit.test(text))||(context.officialRoleChecks===true&&externalInvestment.test(text)&&!text.includes('curveyield')&&
    urls.length>0&&urls.every(u=>!officialHost(u.hostname))&&new Set(urls.map(u=>u.hostname)).size===1))out.verifiedFacts.push('external-promotion');
  else if(solicit.test(text))out.reviewCandidate=true;
  return {event,evidence:out};
}
