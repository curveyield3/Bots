// SPDX-License-Identifier: GPL-3.0-only
import {onboardingResponse,continueOnboarding} from './guard-welcome-conversation.mjs';
export const publicIntro="Hey, I’m YABADABO, CurveYield’s community bot. I’ll break the ice: what brought you here? It’s fine if the answer is “a gold robot.”";
const id=n=>Number.isSafeInteger(n)&&n>0;
export class PublicIntro {
  constructor(storage,{group,bot,call,clock,allowed}){
    Object.assign(this,{storage,sql:storage.sql,group,bot,call,clock,allowed});
    this.sql.exec('CREATE TABLE IF NOT EXISTS public_intro (turn INTEGER PRIMARY KEY, status TEXT NOT NULL, participant INTEGER, message INTEGER, room INTEGER, sent INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS public_intro_guidance (copy TEXT PRIMARY KEY)');
  }
  status(){
    return this.sql.exec('SELECT turn,status,message,sent FROM public_intro ORDER BY turn').toArray();
  }
  async start(){
    if(!await this.allowed())return {status:'not-ready'};
    if(!this.sql.exec("INSERT OR IGNORE INTO public_intro(turn,status) VALUES (0,'claimed')").rowsWritten)
      return {status:'already-reserved'};
    return this.#send(0,{chat_id:this.group,text:publicIntro});
  }
  async observe(update){
    const m=update?.message,now=this.clock();
    if(m?.chat?.type!=='supergroup'||String(m.chat.id)!==this.group||m.from?.is_bot!==false||
       !id(m.from?.id)||!id(m.message_id)||!id(m.date)||m.date>now+10||m.date<=now-180||
       m.sender_chat||m.forward_origin||m.is_automatic_forward)return false;
    const parent=m.reply_to_message,room=m.message_thread_id??0;
    const latest=()=>this.sql.exec('SELECT * FROM public_intro ORDER BY turn DESC LIMIT 1').toArray()[0];
    const seen=latest();
    if(!seen||seen.status!=='sent'||seen.turn>=3||now-seen.sent>900||!await this.allowed())return false;
    const pending=this.storage.transactionSync(()=>{
      const last=latest();
      if(!last||last.status!=='sent'||last.turn>=3||m.date<last.sent||now-last.sent>900||room!==last.room||
         (last.participant!==null&&last.participant!==m.from.id))return null;
      const direct=String(parent?.from?.id)===this.bot&&parent.message_id===last.message;
      if(!direct&&(last.turn===0||parent||now-last.sent>180||m.entities?.some?.(x=>x?.type==='mention')))return null;
      const copy=last.turn===0?onboardingResponse(m.text,{direct}):continueOnboarding(m.text);
      if(!copy)return null;
      if(last.turn>0){
        // Do not repeat the same follow-up guidance in this short exchange.
        const seen=this.sql.exec('SELECT 1 FROM public_intro_guidance WHERE copy=?',copy).toArray().length;
        if(seen)return null;
      }
      const turn=last.turn+1;
      this.sql.exec('INSERT INTO public_intro_guidance VALUES (?)',copy);
      this.sql.exec("INSERT INTO public_intro(turn,status,participant) VALUES (?,'claimed',?)",turn,m.from.id);
      return {turn,copy};
    });
    if(!pending)return false;
    const body={chat_id:this.group,text:pending.copy,reply_parameters:{message_id:m.message_id,allow_sending_without_reply:false}};
    if(id(room))body.message_thread_id=room;
    await this.#send(pending.turn,body);
    return true;
  }
  async #send(turn,body){
    let r;
    const began=this.clock();
    try {r=await this.call('sendMessage',body);}catch{}
    const m=r?.value,sent=r?.kind==='ok'&&String(m?.chat?.id)===this.group&&String(m?.from?.id)===this.bot&&id(m?.message_id)&&
      id(m?.date)&&m.date>=began-10&&m.date<=this.clock()+10;
    const status=sent?'sent':r?.kind==='rejected'?'rejected':'unconfirmed';
    this.sql.exec("UPDATE public_intro SET status=?,message=?,room=?,sent=? WHERE turn=? AND status='claimed'",
      status,sent?m.message_id:null,sent?(m.message_thread_id??0):null,sent?m.date:null,turn);
    return {status,...(sent?{message:m.message_id}:{})};
  }
}
