// SPDX-License-Identifier: GPL-3.0-only
// Scoped FAQ replies for the official DAO. No message text is persisted.
import {publicKnowledgeAnswer,knowledgeCopy} from './guard-knowledge.mjs';
const answers=[
  [/\b(?:where (?:are|is|can i find)|link to|anyone (?:got|have))\b.{0,42}\b(?:curve\s?yield\s+)?(?:docs|documentation)\b/iu,
   'The CurveYield docs are at https://docs.curveyield.com/. They give the why behind each product before the nuts and bolts.'],
  [/\b(?:what (?:is|are|does)|how (?:do|does))\b.{0,25}\b(?:curve\s?yield\s+)?omni\s?vaults?\b/iu,
   'Omni Vaults let users create their own vaults without writing code, then allocate to compatible markets, strategies, and vaults on the same chain. Think “build the strategy,” not just “choose a vault.”'],
  [/\b(?:what (?:is|are|does)|how (?:do|does))\b.{0,25}\b(?:curve\s?yield\s+)?boost\s?hub\b/iu,
   'BoostHub is where CurveYield groups its yield-boosting products. The boost depends on the specific product and how it earns rewards; the BoostHub section of the docs breaks those down.'],
  [/\b(?:what (?:is|are|does)|how (?:do|does)|difference between)\b.{0,32}\b(?:apy|apr)\b/iu,
   'APR is annualized without compounding. APY includes an assumption about compounding. The headline is a snapshot, not a promise of what a position will earn.'],
  [/\b(?:what (?:is|are|does)|how (?:do|does))\b.{0,23}\b(?:vault shares?|share price)\b/iu,
   'A vault share is a claim on a portion of the vault. Its value can move as the strategy earns or loses value. The number of shares and what each share is worth are separate things.'],
  [/\b(?:what (?:is|are)|how (?:do|does))\b.{0,25}\b(?:curve\s?yield\s+markets|market creator fees?|custom irms?)\b/iu,
   'CurveYield Markets lets creators set up lending markets without code. Creators can earn market creator fees and choose a specialized interest rate model, which governs how borrowing rates change.'],
];
const positive=n=>Number.isSafeInteger(n)&&n>0;
export function communityActor(m,group){
  if(m?.chat?.type!=='supergroup'||String(m.chat.id)!==group||m.is_automatic_forward||m.forward_origin)return null;
  if(m.sender_chat)return m.sender_chat.type==='supergroup'&&String(m.sender_chat.id)===group?Number(group):null;
  return m.from?.is_bot===false&&positive(m.from.id)?m.from.id:null;
}
export const introYieldReply='Lulz welcome. 🤖 I’d start with the yield that lasts, not just the biggest APY. Are you after stablecoin yield, or are you open to assets that swing in price?';
export function communityQuestion(update,{group,bot,now}){
  const m=update?.message, value=m?.text;
  const actor=communityActor(m,group);
  if(!positive(update?.update_id)||!positive(m?.message_id)||actor===null||
     !positive(m.date)||m.date<=now-120||m.date>now+10||
     (m.reply_to_message&&String(m.reply_to_message.from?.id)!==bot)||
     typeof value!=='string'||value.length>420||
     m.entities?.some?.(x=>['blockquote','expandable_blockquote','url','text_link','bot_command'].includes(x?.type)))return null;
  const text=value.normalize('NFKC').trim();
  if(!text||/^(?:[>/"“‘]|https?:)/iu.test(text)||/\b(?:scam|phishing|hack(?:ed)?|seed phrase|private key|send me|dm me|test(?:ing)?|pretend|quote)\b/iu.test(text)||
     /@[a-z0-9_]+/iu.test(text.replace(/@yabadabobot\b/giu,'')))return null;
  const direct=/@yabadabobot\b/iu.test(text)||String(m.reply_to_message?.from?.id)===bot;
  const wantsLive=/\b(?:live|current|today|right now|latest)\b/iu.test(text)&&/\b(?:apy|apr|tvl|price|fee|yield|rate)\b/iu.test(text);
  const matched=wantsLive?-1:answers.findIndex(([q])=>q.test(text));
  const question= /[?]\s*$/u.test(text)||/^(?:what|where|how|why|can you|could you|please explain|tell me about)\b/iu.test(text);
  const docs=matched<0&&(direct||question)?publicKnowledgeAnswer(text):null;
  const addressed=text.replace(/@yabadabobot\b/giu,'').trim();
  const greeting=/^(?:hi|hey|hello|gm|good (?:morning|evening)|you there|welcome|hey there)\b/iu.test(addressed);
  const thanks=/^(?:thanks|thank you|ty|much appreciated|glad you’re here|glad you're here)\b/iu.test(addressed);
  const introResponse=/^i (?:came|am here|’m here|'m here)\b/iu.test(addressed)&&/\b(?:defi|yield|yields|strat|strats|strategy)\b/iu.test(addressed);
  const fallback=matched<0&&!docs&&introResponse?{id:6,copy:introYieldReply}:direct&&matched<0&&!docs?thanks?
    {id:2001,copy:'Anytime. 🤖'}:greeting||!addressed?
    {id:2000,copy:'Hey, I’m here! 🤖 What brought you to CurveYield?'}:
    {id:2002,copy:question?'I’m here. I don’t have a verified answer to that one yet. The docs are a good place to check: https://docs.curveyield.com/.':'I’m here! 🤖 What would you like to talk about?'}:null;
  if(matched<0&&!docs&&!fallback)return null;
  return {message:m.message_id,actor,topic:positive(m.message_thread_id)?m.message_thread_id:0,
    answer:docs?1000+docs.id:fallback?.id??matched,copy:docs?.text??fallback?.copy??answers[matched][1],direct};
}
export class CommunityFAQ {
  constructor(storage,{group,bot,clock,call,allowed,delay=()=>300+Math.floor(Math.random()*181),schedule=true}){
    Object.assign(this,{storage,sql:storage.sql,group,bot,clock,call,allowed,delay,schedule});
    this.sql.exec('CREATE TABLE IF NOT EXISTS community_faq (message INTEGER PRIMARY KEY, actor INTEGER NOT NULL, answer INTEGER NOT NULL, at INTEGER NOT NULL, status TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS community_faq_queue (message INTEGER PRIMARY KEY, actor INTEGER NOT NULL, answer INTEGER NOT NULL, topic INTEGER NOT NULL, due INTEGER NOT NULL, state TEXT NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS community_faq_due ON community_faq_queue(state,due)');
  }
  async observe(update){
    const now=this.clock(), m=update?.message;
    if(this.schedule)this.#cancelAnswered(m,now);
    const q=communityQuestion(update,{group:this.group,bot:this.bot,now});
    if(!q)return false;
    if(this.schedule&&!q.direct){
      const pending=this.storage.transactionSync(()=>{
        this.sql.exec('DELETE FROM community_faq_queue WHERE due<=?',now-86400);
        if(this.sql.exec("SELECT count(*) AS n FROM community_faq_queue WHERE state='pending'").toArray()[0].n>=24)return false;
        return this.sql.exec("INSERT OR IGNORE INTO community_faq_queue VALUES (?,?,?,?,?,'pending')",q.message,q.actor,q.answer,q.topic,now+Math.min(480,Math.max(300,this.delay()))).rowsWritten===1;
      });
      if(pending)await this.arm();
      return false;
    }
    return this.#send(q,now);
  }
  #cancelAnswered(m,now){
    const actor=communityActor(m,this.group);
    const human=actor!==null&&positive(m.date)&&m.date>now-120&&m.date<=now+10;
    const reply=m?.reply_to_message, t=typeof m?.text==='string'?m.text.trim():'';
    if(!human||!positive(reply?.message_id)||t.length<12||t.length>3000||
      !/\p{L}/u.test(t)||/^(?:[>/"“‘?]|(?:what|where|how|why|who|when|does|did|is|are|anyone|idk|not sure|i don.t know)\b)/iu.test(t)||
      /[?]$/u.test(t))return false;
    return this.sql.exec("UPDATE community_faq_queue SET state='answered' WHERE message=? AND actor<>? AND actor=? AND topic=? AND state='pending'",
      reply.message_id,actor,reply.sender_chat?.type==='supergroup'&&String(reply.sender_chat.id)===this.group?Number(this.group):reply.from?.id??0,m.message_thread_id??0).rowsWritten===1;
  }
  nextWake(){
    if(!this.schedule)return null;
    const row=this.sql.exec("SELECT min(due) AS due FROM community_faq_queue WHERE state='pending'").toArray()[0];
    return Number.isSafeInteger(row?.due)?row.due:null;
  }
  async arm(){
    const due=this.nextWake();
    if(due!==null)await this.storage.setAlarm(Math.max(this.clock()*1000+100,due*1000));
  }
  async alarm(){
    const now=this.clock();
    const items=this.sql.exec("SELECT * FROM community_faq_queue WHERE state='pending' AND due<=? ORDER BY due,message LIMIT 24",now).toArray();
    for(const row of items){
      if(row.due<now-120){
        this.sql.exec("UPDATE community_faq_queue SET state='expired' WHERE message=? AND state='pending'",row.message);continue;
      }
      await this.#send({...row,copy:row.answer===6?introYieldReply:row.answer>=1000?knowledgeCopy(row.answer-1000):answers[row.answer]?.[1]},now,{queued:true});
    }
    await this.arm();
  }
  async #send(q,now,{queued=false}={}){
    if(!q.copy||!await this.allowed()){
      if(queued)this.sql.exec("UPDATE community_faq_queue SET state='skipped' WHERE message=? AND state='pending'",q.message);
      return false;
    }
    const reserved=this.storage.transactionSync(()=>{
      if(queued&&!this.sql.exec("UPDATE community_faq_queue SET state='consumed' WHERE message=? AND state='pending'",q.message).rowsWritten)return false;
      this.sql.exec('DELETE FROM community_faq WHERE at<=?',now-86400);
      const [s]=this.sql.exec('SELECT count(*) AS total, max(at) AS latest, max(CASE WHEN actor=? THEN at END) AS actor_latest, max(CASE WHEN answer=? THEN at END) AS answer_latest FROM community_faq WHERE at>?',q.actor,q.answer,now-3600).toArray();
      if(s.total>=5||s.latest>now-90||s.actor_latest>now-600||s.answer_latest>now-1800)return false;
      return this.sql.exec("INSERT OR IGNORE INTO community_faq VALUES (?,?,?,?,'claimed')",q.message,q.actor,q.answer,now).rowsWritten===1;
    });
    if(!reserved)return false;
    const body={chat_id:this.group,text:q.copy,reply_parameters:{message_id:q.message,allow_sending_without_reply:false},link_preview_options:{is_disabled:true}};
    if(q.topic)body.message_thread_id=q.topic;
    let r;try{r=await this.call('sendMessage',body);}catch{}
    const m=r?.value;
    const sent=r?.kind==='ok'&&String(m?.chat?.id)===this.group&&String(m?.from?.id)===this.bot&&positive(m?.message_id);
    this.sql.exec('UPDATE community_faq SET status=? WHERE message=?',sent?'sent':r?.kind==='rejected'?'rejected':'unconfirmed',q.message);
    return sent;
  }
}
