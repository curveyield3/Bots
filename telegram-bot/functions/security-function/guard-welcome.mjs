// SPDX-License-Identifier: GPL-3.0-only
// Scoped post-verification welcome queue. No member messages are deleted.
import {reserveWelcomeQuestion} from './guard-welcome-questions.mjs';
import {onboardingResponse,continueOnboarding} from './guard-welcome-conversation.mjs';
const userId=s=>typeof s==='string'&&/^[1-9]\d{0,15}$/.test(s);
const groupId=s=>typeof s==='string'&&/^-100[1-9]\d{4,12}$/.test(s);
const challengeId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{22,48}$/.test(s);
const WINDOW=600, KEEP=172800, SEND_MAX_AGE=300;
const sentDate=(n,now)=>Number.isSafeInteger(n)&&n>0&&n<=now+10;
export class GuardWelcome {
  constructor(storage,{group,bot,clock,call,readAccess,enabled=false}){
    if(!groupId(group)||!userId(bot))throw new TypeError('Invalid welcome scope');
    this.sql=storage.sql;
    Object.assign(this,{storage,group,bot,clock,call,readAccess,enabled});
    this.sql.exec('CREATE TABLE IF NOT EXISTS guard_welcome (token TEXT PRIMARY KEY,user_id TEXT NOT NULL,state TEXT NOT NULL,created INTEGER NOT NULL,due INTEGER NOT NULL,message TEXT,sent INTEGER,epoch INTEGER NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS guard_welcome_due ON guard_welcome(state,due)');
    this.sql.exec('CREATE UNIQUE INDEX IF NOT EXISTS guard_welcome_message ON guard_welcome(message) WHERE message IS NOT NULL');
    this.sql.exec('CREATE TABLE IF NOT EXISTS guard_welcome_meta (token TEXT PRIMARY KEY, topic TEXT NOT NULL, room TEXT NOT NULL, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS guard_welcome_conversation (token TEXT NOT NULL, turn INTEGER NOT NULL, target TEXT NOT NULL, room TEXT NOT NULL, copy TEXT NOT NULL, state TEXT NOT NULL, due INTEGER NOT NULL,parent TEXT,sent_message TEXT,sent_at INTEGER,PRIMARY KEY(token,turn),UNIQUE(token,target))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS guard_welcome_reply (message TEXT NOT NULL,user_id TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(message,user_id))');
  }
  // Call only from the durable Guard executor after successful restoration or join approval.
  // Proof is derived from persisted Guard state plus confirmed Telegram access receipt, never from chat.
  queue(challenge,receipt,{insideTransaction=false}={}){
    const now=this.clock();
    if(!this.enabled||challenge?.group!==this.group||challenge.status!=='passed'||
      !challengeId(challenge.token)||!userId(challenge.user)||challenge.user===this.bot||
      receipt?.kind!=='done'||receipt.token!==challenge.token||receipt.user!==challenge.user||
      receipt.group!==this.group||receipt.memberSession!==challenge.joinId||!challenge.joinId||
      receipt.action!==(challenge.mode==='request'?'approve-join':'restore-owned-restriction')||
      !sentDate(receipt.at,now)||receipt.at<challenge.startedAt||receipt.at<now-SEND_MAX_AGE)return false;
    const reserve=()=>{
      const existing=this.sql.exec("SELECT 1 FROM guard_welcome WHERE user_id=? AND state IN ('queued','sending','awaiting','deleting')",challenge.user).toArray()[0];
      if(existing)return false;
      return this.sql.exec("INSERT OR IGNORE INTO guard_welcome VALUES (?,?,'queued',?,?,NULL,NULL,0)",
        challenge.token,challenge.user,now,now).rowsWritten===1;
    };
    return insideTransaction?reserve():this.storage.transactionSync(reserve);
  }
  observe(update){
    const m=update?.message, parent=m?.reply_to_message, at=m?.date, now=this.clock();
    if(!this.enabled||String(m?.chat?.id)!==this.group||m?.chat?.type!=='supergroup'||m.from?.is_bot!==false||
       m.sender_chat||m.forward_origin||m.is_automatic_forward||!userId(String(m.from?.id))||
       !userId(String(m.message_id))||!sentDate(at,now)||at<now-WINDOW-30)return false;
    const actor=String(m.from.id), target=String(parent?.message_id);
    const room=String(m.message_thread_id??'0');
    const botParent=String(parent?.from?.id)===this.bot&&userId(target);
    if(parent&&!botParent&&!(m.message_thread_id&&parent.message_id===m.message_thread_id))return false;
    return this.storage.transactionSync(()=>{
      const row=this.sql.exec("SELECT w.*,v.room,v.topic FROM guard_welcome w JOIN guard_welcome_meta v ON v.token=w.token WHERE w.user_id=? AND w.state IN ('awaiting','deleting') ORDER BY w.sent DESC LIMIT 1",actor).toArray()[0];
      if(row){
        const direct=botParent&&row.message===target;
        if((botParent&&!direct)||row.room!==room||at<row.sent||at>=row.sent+WINDOW)return false;
        // Ignore someone addressing another member in a standalone comment.
        if(!direct&&Array.isArray(m.entities)&&m.entities.some(x=>x?.type==='mention'&&
          m.text?.slice(x.offset,x.offset+x.length).toLowerCase()!=='@yabadabobot'))return false;
        const copy=onboardingResponse(m.text,{direct,topic:row.topic});
        if(!direct&&!copy)return false;
        if(this.sql.exec("UPDATE guard_welcome SET state='answered',epoch=epoch+1 WHERE token=? AND state IN ('awaiting','deleting')",row.token).rowsWritten!==1)return false;
        if(copy)this.sql.exec("INSERT OR IGNORE INTO guard_welcome_conversation VALUES (?,1,?,?,?,'queued',?,?,NULL,NULL)",row.token,String(m.message_id),room,copy,now,row.message);
        return true;
      }
      // A direct Telegram reply can arrive while sendMessage is awaiting its response.
      const draft=botParent?this.sql.exec("SELECT w.token,v.topic FROM guard_welcome w JOIN guard_welcome_meta v ON v.token=w.token WHERE w.user_id=? AND w.state='sending'",actor).toArray()[0]:null;
      if(draft){
        this.sql.exec('INSERT OR IGNORE INTO guard_welcome_reply VALUES (?,?,?)',target,actor,at);
        const copy=onboardingResponse(m.text,{direct:true,topic:draft.topic});
        if(copy)this.sql.exec("INSERT OR IGNORE INTO guard_welcome_conversation VALUES (?,1,?,?,?,'waiting',?,?,NULL,NULL)",draft.token,String(m.message_id),room,copy,now,target);
      } else {
        return this.#observeConversation({actor,room,m,parent,botParent,now});
      }
      return false;
    });
  }
  #observeConversation({actor,room,m,parent,botParent,now}){
    if(parent&&!botParent&&!(m.message_thread_id&&parent.message_id===m.message_thread_id))return false;
    if(!botParent&&Array.isArray(m.entities)&&m.entities.some(x=>x?.type==='mention'))return false;
    const live=this.sql.exec("SELECT c.*,w.sent AS started FROM guard_welcome_conversation c JOIN guard_welcome w ON w.token=c.token WHERE w.user_id=? AND c.room=? ORDER BY w.sent DESC,c.turn DESC LIMIT 1",actor,room).toArray()[0];
    if(!live||live.state!=='sent'||live.turn>=3||m.date<live.sent_at||m.date>=live.started+1800||
       now-live.sent_at>=300||(botParent&&String(parent.message_id)!==live.sent_message))return false;
    const copy=continueOnboarding(m.text);
    if(!copy||this.sql.exec('SELECT 1 FROM guard_welcome_conversation WHERE token=? AND copy=?',live.token,copy).toArray().length)return false;
    return this.sql.exec("INSERT OR IGNORE INTO guard_welcome_conversation VALUES (?,?,?,?,?,'queued',?,?,NULL,NULL)",
      live.token,live.turn+1,String(m.message_id),room,copy,now,live.sent_message).rowsWritten===1;
  }
  async tick(){
    const now=this.clock();
    this.sql.exec("UPDATE guard_welcome SET state='unknown' WHERE state='sending' AND due<=?",now);
    this.sql.exec('DELETE FROM guard_welcome_reply WHERE at<=?',now-WINDOW-30);
    this.sql.exec("DELETE FROM guard_welcome WHERE created<=? AND state NOT IN ('queued','awaiting','deleting')", now-KEEP);
    this.sql.exec('DELETE FROM guard_welcome_meta WHERE expires<=?',now);
    this.sql.exec('DELETE FROM guard_welcome_conversation WHERE due<=?',now-3600);
    if(!this.enabled)return;
    await this.#converse();
    for(let i=0;i<8;i++){
      const row=this.storage.transactionSync(()=>{
        const r=this.sql.exec("SELECT * FROM guard_welcome WHERE state IN ('queued','awaiting','deleting') AND due<=? ORDER BY due,token LIMIT 1",this.clock()).toArray()[0];
        if(!r)return null;
        this.sql.exec('UPDATE guard_welcome SET state=?,due=?,epoch=epoch+1 WHERE token=?',
          r.state==='queued'?'sending':'deleting',this.clock()+30,r.token);
        return {...r,epoch:r.epoch+1};
      });
      if(!row)return;
      if(row.state==='queued')await this.#send(row);
      else await this.#delete(row);
    }
  }
  async #send(row){
    const now=this.clock();
    if(now>=row.created+SEND_MAX_AGE||!await this.readAccess({group:this.group,user:row.user_id}).catch(()=>false)){
      this.#settle(row,'skipped','sending');return;
    }
    const selected=this.storage.transactionSync(()=>{
      const live=this.sql.exec("SELECT 1 FROM guard_welcome WHERE token=? AND epoch=? AND state='sending'",row.token,row.epoch).toArray()[0];
      if(!live)return null;
      const q=reserveWelcomeQuestion(this.sql);
      this.sql.exec("INSERT OR REPLACE INTO guard_welcome_meta VALUES (?,?,'0',?)",row.token,q.topic,now+KEEP);
      return q;
    });
    if(!selected)return;
    const r=await this.call('sendMessage',{chat_id:this.group,parse_mode:'HTML',
      text:'<a href="tg://user?id='+row.user_id+'">Hey there</a>! '+selected.text,
      link_preview_options:{is_disabled:true}}).catch(()=>({kind:'unknown'}));
    const sent=r?.value,m=String(sent?.message_id);
    if(r?.kind!=='ok'||String(sent?.chat?.id)!==this.group||String(sent?.from?.id)!==this.bot||
       !userId(m)||!sentDate(sent.date,this.clock())||sent.date<now-30){
      this.#settle(row,r?.kind==='rejected'?'skipped':'unknown','sending');return;
    }
    this.storage.transactionSync(()=>{
      const replied=this.sql.exec('SELECT at FROM guard_welcome_reply WHERE message=? AND user_id=?',m,row.user_id).toArray()[0];
      this.sql.exec("UPDATE guard_welcome SET state=?,message=?,sent=?,due=? WHERE token=? AND state='sending' AND epoch=?",
        replied&&replied.at>=sent.date&&replied.at<sent.date+WINDOW?'answered':'awaiting',
        m,sent.date,sent.date+WINDOW,row.token,row.epoch);
      const room=String(sent.message_thread_id??'0');
      this.sql.exec('UPDATE guard_welcome_meta SET room=? WHERE token=?',room,row.token);
      if(replied&&replied.at>=sent.date&&replied.at<sent.date+WINDOW)
        this.sql.exec("UPDATE guard_welcome_conversation SET state='queued' WHERE token=? AND state='waiting' AND room=? AND parent=?",row.token,room,m);
      else this.sql.exec("DELETE FROM guard_welcome_conversation WHERE token=? AND state='waiting'",row.token);
      this.sql.exec('DELETE FROM guard_welcome_reply WHERE message=? AND user_id=?',m,row.user_id);
    });
  }
  async #converse(){
    for(let i=0;i<4;i++){
      const now=this.clock();
      const row=this.storage.transactionSync(()=>{
        const pending=this.sql.exec("SELECT c.*,w.user_id FROM guard_welcome_conversation c JOIN guard_welcome w ON w.token=c.token WHERE c.state='queued' AND w.state='answered' AND c.due<=? ORDER BY c.due LIMIT 1",now).toArray()[0];
        if(!pending)return null;
        this.sql.exec("UPDATE guard_welcome_conversation SET state='claimed' WHERE token=? AND turn=?",pending.token,pending.turn);
        return pending;
      });
      if(!row)return;
      // End after at most three useful turns. Never replay an ambiguous send.
      if(now-row.due>120||!userId(row.target)||!await this.readAccess({group:this.group,user:row.user_id}).catch(()=>false))continue;
      const reply={chat_id:this.group,text:row.copy,reply_parameters:{message_id:Number(row.target),allow_sending_without_reply:false}};
      if(userId(row.room))reply.message_thread_id=Number(row.room);
      const response=await this.call('sendMessage',reply).catch(()=>({kind:'unknown'}));
      const m=response?.value;
      if(response?.kind==='ok'&&String(m?.chat?.id)===this.group&&String(m?.from?.id)===this.bot&&
        userId(String(m?.message_id))&&sentDate(m?.date,this.clock())&&m.date>=now-10){
        this.sql.exec("UPDATE guard_welcome_conversation SET state='sent',sent_message=?,sent_at=? WHERE token=? AND turn=? AND state='claimed'",
          String(m.message_id),m.date,row.token,row.turn);
      }
    }
  }
  async #delete(row){
    if(!userId(row.message)||this.clock()>=row.sent+47*3600){
      this.#settle(row,'cleanup-failed','deleting');return;
    }
    const pending=this.sql.exec("SELECT 1 FROM guard_welcome WHERE token=? AND state='deleting' AND epoch=?",
      row.token,row.epoch).toArray()[0];
    if(!pending)return;
    const r=await this.call('deleteMessage',{chat_id:this.group,message_id:Number(row.message)}).catch(()=>({kind:'unknown'}));
    if(r?.kind==='ok'&&r.value===true)this.#settle(row,'deleted','deleting');
    else if(r?.kind==='rejected'&&r.code!==429)this.#settle(row,'cleanup-failed','deleting');
    // Unknown/429: only this bot's exact confirmed message can be retried.
  }
  #settle(row,state,previous){
    this.sql.exec('UPDATE guard_welcome SET state=? WHERE token=? AND state=? AND epoch=?',state,row.token,previous,row.epoch);
  }
  nextWake(){
    if(!this.enabled)return null;
    return this.sql.exec("SELECT MIN(due) AS due FROM (SELECT due FROM guard_welcome WHERE state IN ('queued','sending','awaiting','deleting') UNION ALL SELECT due FROM guard_welcome_conversation WHERE state='queued')").toArray()[0]?.due??null;
  }
}
