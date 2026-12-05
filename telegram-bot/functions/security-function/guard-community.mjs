// SPDX-License-Identifier: GPL-3.0-only
// Narrow, unsolicited FAQ replies for the official DAO. No message text is persisted.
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
export function communityQuestion(update,{group,bot,now}){
  const m=update?.message, value=m?.text;
  if(!positive(update?.update_id)||!positive(m?.message_id)||!positive(m?.from?.id)||m.from.is_bot!==false||
     m.chat?.type!=='supergroup'||String(m.chat.id)!==group||!positive(m.date)||m.date<=now-120||m.date>now+10||
     m.sender_chat||m.forward_origin||m.is_automatic_forward||
     (m.reply_to_message&&String(m.reply_to_message.from?.id)!==bot)||
     typeof value!=='string'||value.length>420||
     m.entities?.some?.(x=>['blockquote','expandable_blockquote','url','text_link','bot_command'].includes(x?.type)))return null;
  const text=value.normalize('NFKC').trim();
  if(!text||/^(?:[>/"“‘]|https?:)/iu.test(text)||/\b(?:scam|phishing|hack(?:ed)?|seed phrase|private key|send me|dm me|test(?:ing)?|pretend|quote)\b/iu.test(text)||
     /@[a-z0-9_]+/iu.test(text.replace(/@yabadabobot\b/giu,'')))return null;
  const matched=answers.findIndex(([q])=>q.test(text));
  if(matched<0)return null;
  return {message:m.message_id,actor:m.from.id,topic:positive(m.message_thread_id)?m.message_thread_id:0,
    answer:matched,copy:answers[matched][1]};
}
export class CommunityFAQ {
  constructor(storage,{group,bot,clock,call,allowed}){
    Object.assign(this,{storage,sql:storage.sql,group,bot,clock,call,allowed});
    this.sql.exec('CREATE TABLE IF NOT EXISTS community_faq (message INTEGER PRIMARY KEY, actor INTEGER NOT NULL, answer INTEGER NOT NULL, at INTEGER NOT NULL, status TEXT NOT NULL)');
  }
  async observe(update){
    const now=this.clock(), q=communityQuestion(update,{group:this.group,bot:this.bot,now});
    if(!q||!await this.allowed())return false;
    const reserved=this.storage.transactionSync(()=>{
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
