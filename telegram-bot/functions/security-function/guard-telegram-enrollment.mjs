// SPDX-License-Identifier: GPL-3.0-only
// Candidate connecting real Telegram receipts to the Rose-derived challenge state.
import {createChallenge} from './captcha.mjs';
import {normalizeUpdate} from './telegram-ingress.mjs';
import {telegramCaptchaAccess} from './guard-telegram-captcha.mjs';
const DAO='-1003369828096',BOT='9246346321';
const id=x=>Number.isSafeInteger(x)&&x>0;
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(18)),n=>n.toString(16).padStart(2,'0')).join('');
export function telegramEnrollment(store,{call,clock}){
  const db=store.sql;
  db.exec('CREATE TABLE IF NOT EXISTS guard_enrollment (user TEXT PRIMARY KEY, event TEXT NOT NULL, revision INTEGER NOT NULL, at INTEGER NOT NULL, ref TEXT NOT NULL, stage TEXT NOT NULL)');
  const current=user=>db.exec('SELECT * FROM guard_enrollment WHERE user=?',user).toArray()[0];
  const owned=(w,stage)=>{const row=current(w.user);return row?.event===w.event&&row.ref===w.ref&&row.stage===stage;};
  const access=telegramCaptchaAccess(call,{group:DAO,bot:BOT,clock,stillCurrent:w=>owned(w,w.stage)});
  function mark(w,stage){db.exec('UPDATE guard_enrollment SET stage=? WHERE user=? AND event=? AND ref=?',stage,w.user,w.event,w.ref);}
  async function observe(update){
    const now=clock(),event=normalizeUpdate(update,DAO,now);
    if(!event||!['direct-join','leave'].includes(event.kind))return false;
    // Restriction/unrestriction transitions do not re-enroll: only a normalized fresh join or leave.
    const ref=random();
    const acceptable=store.storage.transactionSync(()=>{
      db.exec('DELETE FROM guard_enrollment WHERE at<=?',now-172800);
      const prior=current(event.user);
      if(prior&&(prior.at>event.occurredAt||(prior.at===event.occurredAt&&prior.revision>=Number(event.id))))return false;
      db.exec('INSERT OR REPLACE INTO guard_enrollment VALUES (?,?,?,?,?,?)',event.user,event.id,Number(event.id),event.occurredAt,ref,event.kind==='leave'?'left':'claimed');
      return true;
    });
    if(!acceptable)return false;
    const prior=store.memberChallenge(DAO,event.user);
    if(prior?.status==='pending'){
      store.apply({kind:'leave',group:DAO,user:event.user,token:prior.token,now},'membership-change:'+event.id);
    }
    if(event.kind==='leave')return true;
    const w={group:DAO,user:event.user,event:event.id,ref,expires:now+420,stage:'claimed'};
    let restriction;
    try{restriction=await access.restrict(w);}catch{}
    if(restriction?.status!=='confirmed'||!owned(w,'claimed')){mark(w,'review');return true;}
    const s={...createChallenge({token:random(),group:DAO,user:event.user,now,mode:'direct',restrictionRef:ref}),
      joinedAt:event.occurredAt,joinId:event.id,restrictionExpires:w.expires,verifiedRestriction:true};
    if(!store.enroll(s)){mark(w,'review');return true;}
    mark(w,'confirmed');
    let result;
    try{result=await call('sendMessage',{chat_id:DAO,text:'Welcome! Open YABADABO to verify before posting.',
      reply_markup:{inline_keyboard:[[{text:'Verify',url:'https://t.me/YABADABOBOT?start=guard_'+s.token}]]}});}catch{}
    const m=result?.value;
    if(result?.kind==='ok'&&String(m?.chat?.id)===DAO&&String(m?.from?.id)===BOT&&m.from.is_bot===true&&
       id(m.message_id)&&id(m.date)&&m.date>=now-10&&m.date<=clock()+10)
      store.apply({kind:'sent',token:s.token,group:DAO,chat:DAO,message:String(m.message_id),now:clock()},'join-prompt:'+event.id);
    return true;
  }
  async function memberAction(job){
    // Failed/expired challenges never kick automatically in this candidate. Their own bounded
    // restriction expires, and exact challenge messages are still cleaned up by Guard.
    if(job?.action!=='restore-owned-restriction'||job.group!==DAO)return {kind:'blocked',reason:'no-confirmed-pass'};
    const s=store.memberChallenge(DAO,job.user);
    if(s?.status!=='passed'||s.token!==job.token||s.joinId!==job.memberSession||s.restrictionRef!==job.restrictionRef||
       s.verifiedRestriction!==true)return {kind:'blocked',reason:'no-confirmed-pass'};
    const input={group:DAO,user:s.user,event:s.joinId,ref:s.restrictionRef,expires:s.restrictionExpires,confirmed:true,stage:'confirmed'};
    let result;try{result=await access.restore(input);}catch{}
    if(result?.status!=='confirmed'||!owned(input,'confirmed'))return {kind:'blocked',reason:'access-not-confirmed'};
    mark(input,'restored');
    return {kind:'done'};
  }
  return {observe,memberAction};
}
