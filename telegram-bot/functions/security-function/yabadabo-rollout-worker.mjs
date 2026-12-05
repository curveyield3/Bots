// SPDX-License-Identifier: GPL-3.0-only
// Separate integration candidate. The live observer entry point is untouched.
import observer,{YabadabaObserver as Observer} from './yabadabo-live-worker.mjs';
import {boundedJson,secretMatches,normalizeUpdate} from './telegram-ingress.mjs';
import {telegramClient} from './yabadabo-telegram-adapter.mjs';
import {DAO,BOT,WEBHOOK,YabadaboRollout,scopedHumanUpdate,inspectTelegram} from './yabadabo-rollout.mjs';

import {PublicIntro} from './guard-public-intro.mjs';
import {CommunityFAQ,communityActor} from './guard-community.mjs';
import {canaryUsers,telegramGuardCanary,guardLive,validGuardActor} from './guard-telegram-canary.mjs';
import {privateCaptchaEvent} from './guard-telegram-image-flow.mjs';

const now=()=>Math.floor(Date.now()/1000);
const canarySet=env=>canaryUsers(env.YABADABO_CAPTCHA_MODE,env.YABADABO_CAPTCHA_TEST_USERS);
function canaryUpdate(update,env){
  const ids=canarySet(env);
  const live=guardLive(env.YABADABO_CAPTCHA_MODE);
  if(!ids.size&&!live)return false;
  const eligible=user=>live?validGuardActor(user):ids.has(user);
  const ts=now(),event=update?.chat_member?normalizeUpdate(update,DAO,ts):privateCaptchaEvent(update,ts);
  if(event)return eligible(event.user);
  return scopedHumanUpdate(update,ts)&&eligible(String(update?.message?.from?.id));
}
const reply=(obj,status=200)=>Response.json(obj,{status,headers:{'Cache-Control':'no-store'}});
function policy(env){
  try{
    const p=JSON.parse(env.YABADABO_VERIFIED_POLICY??'null');
    return p?.group===DAO?p:{};
  }catch{return {};}
}
export class YabadabaObserver extends Observer {
  constructor(ctx,env){
    super(ctx,env);
    const call=telegramClient(env.YABADABO_BOT_TOKEN);
    const allowed=async()=>{
      if(env.YABADABO_ROLLOUT_MODE!=='engage'||env.YABADABA_GROUP_ID!==DAO||this.connection().bot!==BOT||!call)return false;
      const h=await inspectTelegram(call);
      return h.identity&&h.admin&&h.webhook;
    };
    this.intro=new PublicIntro(ctx.storage,{group:DAO,bot:BOT,clock:now,call,allowed});
    this.faq=new CommunityFAQ(ctx.storage,{group:DAO,bot:BOT,clock:now,call,allowed});
    this.rollout=new YabadaboRollout(ctx.storage,{group:env.YABADABA_GROUP_ID,bot:BOT,
      clock:now,secret:env.YABADABA_WEBHOOK_SECRET,call,
      mode:env.YABADABO_ROLLOUT_MODE==='engage'&&guardLive(env.YABADABO_CAPTCHA_MODE)?'enforce':
        ['pilot','engage'].includes(env.YABADABO_ROLLOUT_MODE)?'pilot':'observe',policy:policy(env)});
    this.canary=telegramGuardCanary(this.rollout.store,{clock:now,token:env.YABADABO_BOT_TOKEN,call,
      flag:env.YABADABO_CAPTCHA_MODE,allowlist:env.YABADABO_CAPTCHA_TEST_USERS,
      secret:typeof env.YABADABO_CAPTCHA_KEY==='string'?new TextEncoder().encode(env.YABADABO_CAPTCHA_KEY):null});
  }
  async fetch(request){
    const u=new URL(request.url);
    if(u.origin!=='https://yabadabo.internal')return reply({ok:false},404);
    if(u.pathname==='/rollout-status'&&request.method==='GET'){
      const connection=this.connection();
      if(connection.bot!==BOT)return reply({mode:'observe',registered:false},503);
      const call=telegramClient(this.env.YABADABO_BOT_TOKEN);
      const hook=call?await call('getWebhookInfo'):null;
      return reply({...await this.rollout.status(),introduction:this.intro.status(),captchaCanaryConfigured:!!this.canary,captchaLive:!!this.canary&&guardLive(this.env.YABADABO_CAPTCHA_MODE),
        membershipDelivery:hook?.kind==='ok'&&hook.value?.url===WEBHOOK&&hook.value.allowed_updates?.includes('chat_member')===true});
    }
    if(u.pathname==='/community-start'&&request.method==='POST')return reply(await this.intro.start());
    if(u.pathname==='/captcha-update'&&request.method==='POST'){
      if(!this.canary||this.connection().bot!==BOT)return new Response(null,{status:204});
      const update=await boundedJson(request);
      if(canaryUpdate(update,this.env)){await this.canary.observe(update);await this.armCanary();}
      return new Response(null,{status:204});
    }
    if(u.pathname==='/rollout-update'&&request.method==='POST'){
      if(this.connection().bot!==BOT)return reply({ok:false},503);
      const update=await boundedJson(request);
      const observed=await this.rollout.update(update);
      if(this.env.YABADABO_ROLLOUT_MODE==='engage'){
        const introHandled=observed!=='moderated'&&this.intro.status().length&&await this.intro.observe(update);
        if(!introHandled&&observed!=='moderated')await this.faq.observe(update);
        if(this.canary)await this.armCanary();
      }
      return new Response(null,{status:204});
    }
    return super.fetch(request);
  }
  async armCanary(){
    if(!this.canary)return;
    const due=[this.faq.nextWake(),this.canary.nextWake()].filter(Number.isFinite);
    if(due.length)await this.ctx.storage.setAlarm(Math.max(now()*1000+100,Math.min(...due)*1000));
  }
  async alarm(){
    if(!this.canary)await this.rollout.alarm();
    await this.faq.alarm();
    if(this.canary){const due=await this.canary.tick();if(due!==null)await this.armCanary();}
  }
}
export default {async fetch(request,env,ctx){
  const url=new URL(request.url);
  if(url.origin!==new URL(WEBHOOK).origin||env.YABADABA_GROUP_ID!==DAO)return observer.fetch(request,env);
  const stub=env.YABADABA_OBSERVER.getByName(DAO);
  if(url.pathname==='/rollout-status'&&request.method==='GET'){
    if(!await secretMatches(request.headers.get('X-Setup-Key'),env.YABADABA_STATUS_KEY))
      return reply({ok:false},401);
    return stub.fetch('https://yabadabo.internal/rollout-status');
  }
  if(url.pathname==='/community/start'&&['GET','POST'].includes(request.method)){
    if(env.YABADABO_ROLLOUT_MODE!=='engage'||!await secretMatches(request.headers.get('X-Community-Key'),env.YABADABO_START_KEY))
      return reply({ok:false},401);
    if(request.method==='GET')return stub.fetch('https://yabadabo.internal/rollout-status');
    return stub.fetch('https://yabadabo.internal/community-start',{method:'POST'});
  }
  if(request.method!=='POST'||request.url!==WEBHOOK||!['pilot','engage'].includes(env.YABADABO_ROLLOUT_MODE))
    return observer.fetch(request,env);
  if(!await secretMatches(request.headers.get('X-Telegram-Bot-Api-Secret-Token'),env.YABADABA_WEBHOOK_SECRET))
    return reply({ok:false},401);
  if(!/^application\/json(?:;|$)/iu.test(request.headers.get('content-type')??''))
    return reply({ok:false},415);
  const update=await boundedJson(request);
  if(!update)return reply({ok:false},400);
  const body=JSON.stringify(update);
  const seen=await observer.fetch(new Request(request.url,{method:'POST',headers:request.headers,body}),env);
  if(seen.status!==204)return seen;
  if(canaryUpdate(update,env)){
    const verified=await stub.fetch('https://yabadabo.internal/captcha-update',{
      method:'POST',headers:{'Content-Type':'application/json'},body});
    if(verified.status!==204)return reply({ok:false},503);
  }
  if(!scopedHumanUpdate(update,now())&&!(update.message?.sender_chat&&communityActor(update.message,DAO)!==null))return seen;
  const delivered=await stub.fetch('https://yabadabo.internal/rollout-update',{
    method:'POST',headers:{'Content-Type':'application/json'},body});
  return delivered.status===204?seen:reply({ok:false},503);
}};
