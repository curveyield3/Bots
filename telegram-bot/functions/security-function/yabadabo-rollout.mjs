// SPDX-License-Identifier: GPL-3.0-only
import {GuardStore} from './guard-store.mjs';
import {GuardWelcome} from './guard-welcome.mjs';
import {welcomeAfterAccess} from './guard-welcome-hook.mjs';
import {runGuardAlarm} from './guard-cleanup.mjs';
import {ModerationFixtureLedger} from './guard-moderation-ledger.mjs';
import {liveModeration} from './yabadabo-telegram-adapter.mjs';

export const DAO='-1003369828096', BOT='9246346321';
export const WEBHOOK='https://yabadabo-curveyield-bot.jamesnexus9999.workers.dev/telegram/yabadaba';
const groupCases=Object.freeze(['message','edited_message','my_chat_member']);
const id=n=>Number.isSafeInteger(n)&&n>0;
export function scopedHumanUpdate(update,now){
  const message=update?.edited_message??update?.message;
  const at=update?.edited_message?message?.edit_date:message?.date;
  return id(update?.update_id)&&message?.chat?.type==='supergroup'&&String(message.chat.id)===DAO&&
    id(message.message_id)&&id(message?.from?.id)&&message.from.is_bot===false&&!message.sender_chat&&
    id(at)&&at<=now+10&&at>now-300;
}
export async function inspectTelegram(call){
  if(!call)return {identity:false,admin:false,canDelete:false,canRestrict:false,webhook:false,updatesReady:false,deliveryError:false};
  const [me,member,webhook]=await Promise.all([
    call('getMe'),call('getChatMember',{chat_id:DAO,user_id:Number(BOT)}),call('getWebhookInfo')]);
  const u=me.kind==='ok'?me.value:null;
  const role=member.kind==='ok'?member.value:null;
  const hook=webhook.kind==='ok'?webhook.value:null;
  const identity=String(u?.id)===BOT&&u.is_bot===true&&u.username?.toLowerCase()==='yabadabobot';
  const admin=identity&&String(role?.user?.id)===BOT&&role.user.is_bot===true&&role.status==='administrator';
  return {identity,admin,canDelete:admin&&role.can_delete_messages===true,canRestrict:admin&&role.can_restrict_members===true,
    webhook:hook?.url===WEBHOOK,updatesReady:groupCases.every(x=>hook?.allowed_updates?.includes(x)===true),
    deliveryError:id(hook?.last_error_date)};
}
export class YabadaboRollout {
  constructor(storage,{group,bot,clock,secret,mode,call,policy={},flow,member,cleanup}){
    this.store=new GuardStore(storage);
    this.ledger=new ModerationFixtureLedger(storage);
    this.sql=storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS rollout_delivery (kind TEXT PRIMARY KEY,count INTEGER NOT NULL,last_at INTEGER NOT NULL)');
    this.clock=clock;
    this.scoped=group===DAO&&bot===BOT;
    this.call=this.scoped?call:null;
    this.mode=this.scoped&&['pilot','enforce'].includes(mode)?mode:'observe';
    this.flow=flow;
    this.member=member;
    this.cleanup=cleanup;
    this.managedAccess=typeof flow==='function'&&typeof member==='function'&&typeof cleanup==='function';
    this.welcome=new GuardWelcome(storage,{group:DAO,bot:BOT,clock,call:call??(async()=>({kind:'unknown'})),
      enabled:this.mode==='enforce'&&this.managedAccess&&!!this.call,
      readAccess:async({user})=>{
        if(!this.call)return false;
        const r=await this.call('getChatMember',{chat_id:DAO,user_id:Number(user)});
        return r.kind==='ok'&&String(r.value?.user?.id)===user&&r.value.user.is_bot===false&&
          ['member','administrator','creator'].includes(r.value.status);
      }});
    this.runModeration=this.mode==='enforce'&&this.call?
      liveModeration(this.store,{call:this.call,group:DAO,bot:BOT,clock,secret,policy,ledger:this.ledger}):null;
  }
  received(){
    const count=this.sql.exec("SELECT count,last_at FROM rollout_delivery WHERE kind='message'").toArray()[0];
    return {count:count?.count??0,lastAt:count?.last_at??null};
  }
  async #readiness(){
    try {return await inspectTelegram(this.call);}
    catch {return inspectTelegram(null);}
  }
  async status(){
    const readiness=await this.#readiness();
    return {mode:this.mode,delivery:this.received(),welcomeAdapter:this.managedAccess,
      actionTransport:!!this.runModeration,readiness};
  }
  async update(update){
    const now=this.clock();
    if(!this.scoped||!scopedHumanUpdate(update,now))return false;
    // An observed, authenticated member event is separate from registration and action success.
    const key='live-delivery:'+update.update_id;
    const first=this.store.storage.transactionSync(()=>{
      const isNew=this.sql.exec('INSERT OR IGNORE INTO receipt VALUES (?,?)',key,now+7200).rowsWritten===1;
      if(isNew)this.sql.exec("INSERT INTO rollout_delivery VALUES ('message',1,?) ON CONFLICT(kind) DO UPDATE SET count=count+1,last_at=excluded.last_at",now);
      return isNew;
    });
    if(!first||this.mode!=='enforce')return first;
    const health=await this.#readiness();
    if(!health.identity||!health.webhook||!health.updatesReady||!health.admin||!health.canDelete||!health.canRestrict)return true;
    const outcomes=await this.runModeration?.(update)??[];
    // Do not start or continue a friendly exchange on a moderated message.
    if(!outcomes.length)this.welcome.observe(update);
    await this.arm();
    return outcomes.length?'moderated':true;
  }
  async alarm(){
    const now=this.clock();
    this.ledger.prune(now);
    const gate=this.mode==='enforce'&&this.managedAccess?await this.#readiness():null;
    const live=gate?.identity&&gate.admin&&gate.webhook&&gate.updatesReady&&gate.canRestrict&&gate.canDelete;
    if(live){
      await runGuardAlarm(this.store,{group:DAO,clock:this.clock,transport:this.cleanup,
        flow:this.flow,member:this.member,onDone:welcomeAfterAccess(this.store,this.welcome)});
      await this.welcome.tick();
    } else {
      this.store.prune(now);
      // Do not thrash the alarm while access/permissions are missing.
      await this.store.storage.deleteAlarm();
      return;
    }
    await this.arm();
  }
  async arm(){
    if(this.mode!=='enforce'||!this.managedAccess)return;
    const due=[this.store.nextWake(true,true,true),this.welcome.nextWake()].filter(Number.isFinite);
    if(!due.length)await this.store.storage.deleteAlarm();
    else await this.store.storage.setAlarm(Math.max(this.clock()*1000+100,Math.min(...due)*1000));
  }
}
