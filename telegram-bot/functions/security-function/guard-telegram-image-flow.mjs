// SPDX-License-Identifier: GPL-3.0-only
// Reuses GuardStore and the scoped HMAC image verifier; not imported by the live Worker.
import {issueImage,bindImagePrompt,answerImage} from './guard-image.mjs';
import {captchaPhotoBody} from './guard-telegram-captcha.mjs';
const DAO='-1003369828096',BOT='9246346321';
const id=x=>Number.isSafeInteger(x)&&x>0;
const active=(s,now)=>s?.status==='pending'&&now>=s.startedAt&&now<s.expiresAt;
const secretRe=/^9246346321:[a-z0-9_-]{25,100}$/i;
export function privatePhotoClient(token,http=fetch){
  if(!secretRe.test(token??''))return null;
  return async form=>{
    if(!(form instanceof FormData)||!/^[1-9]\d{0,15}$/.test(form.get('chat_id')??'')||
       form.get('chat_id')===BOT||!(form.get('photo') instanceof Blob)||form.get('photo').type!=='image/png')return {kind:'rejected'};
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000);
    try{
      const r=await http('https://api.telegram.org/bot'+token+'/sendPhoto',{method:'POST',body:form,
        redirect:'manual',signal:controller.signal});
      if(r.status>=300&&r.status<400||r.status>=500)return {kind:'unknown'};
      const body=await r.json();
      if(r.ok&&body?.ok===true)return {kind:'ok',value:body.result};
      return body?.ok===false&&body.error_code===r.status?{kind:'rejected'}:{kind:'unknown'};
    }catch{return {kind:'unknown'};}finally{clearTimeout(timer);}
  };
}
export function privateCaptchaEvent(update,now){
  const m=update?.message,u=m?.from;
  if(!id(update?.update_id)||!id(u?.id)||u.is_bot!==false||m.chat?.type!=='private'||m.chat.id!==u.id||
     !id(m.message_id)||!id(m.date)||m.date>now+10||m.date<=now-120||m.sender_chat||m.forward_origin||
     typeof m.text!=='string'||m.text.length>64)return null;
  const base={id:String(update.update_id),user:String(u.id),group:DAO,now};
  const open=/^\/start guard_([a-z0-9_-]{22,48})$/i.exec(m.text);
  if(open)return {...base,kind:'open',token:open[1]};
  const reply=m.reply_to_message;
  if(!id(reply?.message_id)||String(reply?.from?.id)!==BOT||reply.from.is_bot!==true||!/^\d{4,8}$/.test(m.text.trim()))return null;
  return {...base,kind:'answer',replyTo:String(reply.message_id),answer:m.text.trim()};
}
export function telegramImageFlow(store,{secret,render,sendPhoto,clock}){
  if(!(secret instanceof Uint8Array)||secret.length<32||typeof render!=='function'||typeof sendPhoto!=='function')
    throw new TypeError('Invalid production image-flow configuration');
  const db=store.sql;
  db.exec('CREATE TABLE IF NOT EXISTS guard_photo_send (token TEXT PRIMARY KEY, expires INTEGER NOT NULL, state TEXT NOT NULL)');
  return async function handle(update){
    const now=clock(),event=privateCaptchaEvent(update,now);
    if(!event)return {handled:false};
    const s=store.memberChallenge(DAO,event.user);
    if(!active(s,now)||!s.verifiedRestriction)return {handled:true,status:'no-pending-challenge'};
    if(event.kind==='open'){
      if(s.token!==event.token)return {handled:true,status:'wrong-challenge'};
      if(s.image)return {handled:true,status:'already-open'};
      db.exec('DELETE FROM guard_photo_send WHERE expires<=?',now);
      if(!db.exec("INSERT OR IGNORE INTO guard_photo_send VALUES (?,?,'claimed')",s.token,s.expiresAt+172800).rowsWritten)
        return {handled:true,status:'already-claimed'};
      const issued=await issueImage(s,now,secret,render);
      if(!issued||clock()>=s.expiresAt||JSON.stringify(s)!==JSON.stringify(store.memberChallenge(DAO,event.user)))return {handled:true,status:'expired'};
      const form=captchaPhotoBody({group:DAO,bot:BOT,user:event.user,bytes:issued.image});
      if(!form)return {handled:true,status:'invalid-image'};
      let r; try{r=await sendPhoto(form);}catch{}
      const m=r?.value;
      const valid=r?.kind==='ok'&&m?.chat?.type==='private'&&String(m.chat.id)===event.user&&
        String(m.from?.id)===BOT&&m.from.is_bot===true&&id(m.message_id)&&id(m.date)&&m.date>=now-10&&m.date<=clock()+10;
      if(!valid){
        db.exec('UPDATE guard_photo_send SET state=? WHERE token=?',r?.kind==='rejected'?'rejected':'unconfirmed',s.token);
        return {handled:true,status:r?.kind==='rejected'?'rejected':'unconfirmed'};
      }
      const message=String(m.message_id),at=clock();
      const bound=bindImagePrompt(issued.state,at,message);
      const written=bound!==issued.state&&store.commitImageFixture(s,{state:bound,jobs:[]},at)==='pending';
      // On an expired or concurrently closed challenge, retain only the exact confirmed
      // message ID for the normal Guard cleanup lane. No blind delete is attempted.
      if(!written)store.apply({kind:'sent',token:s.token,group:DAO,chat:event.user,message,now:at},'late-photo:'+s.token);
      db.exec('UPDATE guard_photo_send SET state=? WHERE token=?',written?'sent':'cleanup-pending',s.token);
      return {handled:true,status:written?'sent':'cleanup-pending'};
    }
    if(s.image?.message!==event.replyTo)return {handled:true,status:'wrong-message'};
    const out=await answerImage(s,{...event,token:s.token},secret);
    if(out.state===s)return {handled:true,status:'ignored'};
    const status=store.commitImageFixture(s,out,clock());
    return {handled:true,status};
  };
}
