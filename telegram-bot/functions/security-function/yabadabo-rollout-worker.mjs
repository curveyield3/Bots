// SPDX-License-Identifier: GPL-3.0-only
// Separate integration candidate. The live observer entry point is untouched.
import observer,{YabadabaObserver as Observer} from './yabadabo-live-worker.mjs';
import {boundedJson,secretMatches} from './telegram-ingress.mjs';
import {telegramClient} from './yabadabo-telegram-adapter.mjs';
import {DAO,BOT,WEBHOOK,YabadaboRollout,scopedHumanUpdate,inspectTelegram} from './yabadabo-rollout.mjs';

import {PublicIntro} from './guard-public-intro.mjs';
import {CommunityFAQ} from './guard-community.mjs';

const now=()=>Math.floor(Date.now()/1000);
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
      // Deliberate release lock. The engagement mode is limited to the one intro thread.
      // A production CAPTCHA, access reconciler and operator rollback are still required.
      mode:['pilot','engage'].includes(env.YABADABO_ROLLOUT_MODE)?'pilot':'observe',policy:policy(env)});
  }
  async fetch(request){
    const u=new URL(request.url);
    if(u.origin!=='https://yabadabo.internal')return reply({ok:false},404);
    if(u.pathname==='/rollout-status'&&request.method==='GET'){
      const connection=this.connection();
      if(connection.bot!==BOT)return reply({mode:'observe',registered:false},503);
      return reply({...await this.rollout.status(),introduction:this.intro.status()});
    }
    if(u.pathname==='/community-start'&&request.method==='POST')return reply(await this.intro.start());
    if(u.pathname==='/rollout-update'&&request.method==='POST'){
      if(this.connection().bot!==BOT)return reply({ok:false},503);
      const update=await boundedJson(request);
      await this.rollout.update(update);
      if(this.env.YABADABO_ROLLOUT_MODE==='engage'){
        const introHandled=this.intro.status().length&&await this.intro.observe(update);
        if(!introHandled)await this.faq.observe(update);
      }
      return new Response(null,{status:204});
    }
    return super.fetch(request);
  }
  async alarm(){await this.rollout.alarm();await this.faq.alarm();}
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
  if(seen.status!==204||!scopedHumanUpdate(update,now()))return seen;
  const delivered=await stub.fetch('https://yabadabo.internal/rollout-update',{
    method:'POST',headers:{'Content-Type':'application/json'},body});
  return delivered.status===204?seen:reply({ok:false},503);
}};
