// SPDX-License-Identifier: GPL-3.0-only
// Opt-in production-shaped integration. Not imported by the live Worker.
import {telegramEnrollment} from './guard-telegram-enrollment.mjs';
import {privateCaptchaEvent,privatePhotoClient,telegramImageFlow} from './guard-telegram-image-flow.mjs';
import {renderGuardWorkerPng} from './guard-worker-png.mjs';
import {normalizeUpdate} from './telegram-ingress.mjs';
import {GuardWelcome} from './guard-welcome.mjs';
import {welcomeAfterAccess} from './guard-welcome-hook.mjs';
import {runGuardAlarm} from './guard-cleanup.mjs';
import {DAO,BOT,WEBHOOK,inspectTelegram} from './yabadabo-rollout.mjs';
const actor=/^[1-9]\d{0,15}$/;
const num=x=>Number.isSafeInteger(Number(x));
export function canaryUsers(flag,allowlist){
  if(flag!=='consented-canary'||typeof allowlist!=='string')return new Set();
  const users=allowlist.split(',').map(x=>x.trim());
  if(!users.length||users.length>5||users.some(u=>!actor.test(u)||!num(u)||u===BOT))return new Set();
  return new Set(users);
}
export const guardLive=flag=>flag==='live';
export const validGuardActor=user=>typeof user==='string'&&actor.test(user)&&num(user)&&user!==BOT;
export function telegramGuardCanary(store,{clock,token,secret,call,flag,allowlist,http=fetch,render=renderGuardWorkerPng}){
  const allowedUsers=canaryUsers(flag,allowlist),photo=token&&privatePhotoClient(token,http);
  const isAllowed=user=>guardLive(flag)?validGuardActor(user):allowedUsers.has(user);
  if((!allowedUsers.size&&!guardLive(flag))||!photo||!call||!(secret instanceof Uint8Array)||secret.length<32)return null;
  const check=async()=>{
    const health=await inspectTelegram(call);
    if(!health.identity||!health.admin||!health.canDelete||!health.canRestrict||!health.webhook||!health.updatesReady)return false;
    const hook=await call('getWebhookInfo');
    return hook?.kind==='ok'&&hook.value?.url===WEBHOOK&&hook.value.allowed_updates?.includes('chat_member')===true;
  };
  const enroll=telegramEnrollment(store,{clock,call});
  const images=telegramImageFlow(store,{secret,render,sendPhoto:photo,clock});
  const welcome=new GuardWelcome(store.storage,{group:DAO,bot:BOT,clock,call,enabled:true,readAccess:async({user})=>{
    if(!isAllowed(user))return false;
    const member=await call('getChatMember',{chat_id:DAO,user_id:Number(user)});
    return member?.kind==='ok'&&member.value?.status==='member'&&String(member.value.user?.id)===user&&member.value.user.is_bot===false;
  }});
  return {
    async observe(update){
      const now=clock(),event=update?.chat_member?normalizeUpdate(update,DAO,now):privateCaptchaEvent(update,now);
      if(event&&isAllowed(event.user)&&await check())
        return update?.chat_member?await enroll.observe(update):await images(update);
      const m=update?.message;
      if(m?.from?.is_bot===false&&isAllowed(String(m.from.id))&&String(m.chat?.id)===DAO)welcome.observe(update);
      return false;
    },
    async tick(){
      if(!await check())return null;
      const cleanup=async job=>{
        if(job.group!==DAO||!isAllowed(job.user)||!(job.chat===DAO||job.chat===job.user)||
           !actor.test(job.message)||!num(job.message))return {kind:'blocked'};
        const r=await call('deleteMessage',{chat_id:job.chat,message_id:Number(job.message)});
        return {kind:r?.kind==='ok'&&r.value===true?'done':r?.kind==='unknown'?'retry':'blocked'};
      };
      await runGuardAlarm(store,{group:DAO,clock,transport:cleanup,
        member:job=>isAllowed(job.user)?enroll.memberAction(job):{kind:'blocked'},
        onDone:welcomeAfterAccess(store,welcome)});
      await welcome.tick();
      return this.nextWake();
    },
    nextWake(){
      const candidates=[store.nextWake(true,false,true),welcome.nextWake()].filter(Number.isFinite);
      return candidates.length?Math.min(...candidates):null;
    }
  };
}
