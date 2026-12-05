// SPDX-License-Identifier: GPL-3.0-only
import {decide,floodStep,muteTotals} from './policy.mjs';

const safeId=n=>Number.isSafeInteger(n)&&n>0;
const kinds=['admin-impersonation','known-scam','unauthorized-support','dm-solicitation','external-promotion'];
const encoder=new TextEncoder();
export async function normalizeModeration(update,group,now,secret){
  if(!safeId(update?.update_id)||!safeId(now)||typeof group!=='string'||!/^-[1-9]\d{0,15}$/.test(group)||
     typeof secret!=='string'||secret.length<32)return null;
  const edited=!!update.edited_message, m=edited?update.edited_message:update.message;
  if(m?.chat?.type!=='supergroup'||String(m.chat.id)!==group||!safeId(m.from?.id)||m.from.is_bot!==false||
     m.sender_chat||!safeId(m.message_id))return null;
  const revisionAt=edited?m.edit_date:m.date;
  if(!safeId(revisionAt)||revisionAt<=now-300||revisionAt>now+30)return null;
  const isCaption=typeof m.text!=='string', body=isCaption?m.caption:m.text;
  if(typeof body!=='string'||!body.trim()||body.length>4096)return null;
  const entities=(isCaption?m.caption_entities:m.entities);
  const links=Array.isArray(entities)?entities.filter(x=>x?.type==='text_link'&&typeof x.url==='string')
    .slice(0,100).map(x=>[x.offset,x.length,x.url.slice(0,2048)]):[];
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const mac=async d=>Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(JSON.stringify(d)))),
    n=>n.toString(16).padStart(2,'0')).join('');
  const quoted=Array.isArray(entities)&&entities.some(x=>x?.type==='blockquote'||x?.type==='expandable_blockquote');
  const revision=await mac(['guard:revision:v3',group,String(m.from.id),String(m.message_id),
    revisionAt,edited?update.update_id:null,isCaption,body,links,quoted,!!m.forward_origin,!!m.is_automatic_forward,m.reply_to_message?.from?.id??null]);
  const fingerprint=await mac(['guard:flood:v1',group,String(m.from.id),
    body.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase(),links]);
  return {id:String(update.update_id),group,user:String(m.from.id),message:String(m.message_id),
    kind:'moderation-message',surface:isCaption?'caption':'text',edited,occurredAt:revisionAt,revision,fingerprint};
}
export function evaluateModeration(event,evidence,priorFlood,now){
  if(!event||event.kind!=='moderation-message'||!safeId(now)||event.occurredAt<=now-300||
     !evidence||evidence.group!==event.group||evidence.user!==event.user||evidence.message!==event.message||
     evidence.revision!==event.revision||!safeId(evidence.observedAt)||
     evidence.observedAt<now-15||evidence.observedAt>now)return {actions:[]};
  const subjectRole=evidence.role;
  if(subjectRole!=='member')return {actions:[]};
  const verified=Array.isArray(evidence.verifiedFacts)?evidence.verifiedFacts:[];
  const reason=kinds.find(k=>verified.includes(k)&&!(k==='dm-solicitation'&&evidence.relationship==='established'));
  // A weak DM candidate must not mask an independently verified promotion.
  const actionable=reason==='dm-solicitation'&&evidence.relationship!=='verified-absent'&&verified.includes('external-promotion')
    ?'external-promotion':reason;
  const core=actionable?decide({groupEnabled:true,subjectRole,
    fact:{kind:actionable,authority:'verified-rule',relationship:evidence.relationship}}):
    evidence.reviewCandidate===true?{actions:['review'],reason:'needs-review'}:{actions:[]};
  if(event.edited||core.actions.includes('ban'))return core;
  const burst=floodStep(priorFlood,{chat:event.group,actor:event.user,message:event.message,
    fingerprint:event.fingerprint,at:event.occurredAt});
  if(burst.flood&&!core.actions.includes('mute'))
    return {...decide({groupEnabled:true,subjectRole,fact:{kind:'repeat-flood',authority:'verified-rule'}}),
      messages:burst.messages,flood:burst.state};
  return {...core,flood:burst.state};
}
// Accept only confirmed, distinct mutes from the fixture ledger, never a queued intent.
export function assessFixtureEscalation(ledger,receipt,scope) {
  if(!receipt||receipt.kind!=='disciplinary-mute'||receipt.status!=='applied'||
     receipt.chat!==scope.chat||receipt.actor!==scope.actor||typeof receipt.id!=='string'||
     !receipt.id||!safeId(receipt.appliedAt)||receipt.appliedAt>scope.now)
    return {actions:[]};
  if(ledger.some(r=>r.chat===scope.chat&&r.actor===scope.actor&&r.id===receipt.id))
    return {actions:[]};
  const totals=muteTotals([...ledger,receipt],scope);
  return {actions:totals.ban?['ban']:[],...totals};
}
