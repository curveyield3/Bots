// SPDX-License-Identifier: GPL-3.0-only
// The YABADABA first-connect adapter observes service events only. No Telegram API client.
import {boundedJson,secretMatches} from './telegram-ingress.mjs';
const positive=n=>Number.isSafeInteger(n)&&n>0;
const groupId=s=>typeof s==='string'&&/^-[1-9]\d{0,15}$/.test(s);

export function shadowServiceEvent(update,group,botId,now){
  if(!positive(update?.update_id))return null;
  const m=update.my_chat_member??update.message;
  if(!['group','supergroup'].includes(m?.chat?.type)||String(m.chat.id)!==group||
     !positive(m.date)||m.date<=now-300||m.date>now+30)return null;
  const base={id:String(update.update_id),group};
  if(update.my_chat_member){
    const who=m.new_chat_member?.user, status=m.new_chat_member?.status;
    if(who?.is_bot!==true||String(who.id)!==botId||
       !['member','administrator','left','kicked','restricted'].includes(status))return null;
    return {...base,kind:'bot-'+status};
  }
  if(Array.isArray(m.new_chat_members)&&m.new_chat_members.some(u=>positive(u?.id)&&u.is_bot===false))
    return {...base,kind:'human-join-service'};
  if(positive(m.left_chat_member?.id)&&m.left_chat_member.is_bot===false)
    return {...base,kind:'human-leave-service'};
  return null;
}

export async function handleYabadaba(request,env,now=Math.floor(Date.now()/1000)){
  const status=n=>new Response(null,{status:n});
  const path=new URL(request.url).pathname;
  if(request.method!=='POST'||path!=='/telegram/yabadaba')return status(404);
  if(env.YABADABA_MODE!=='observe'||!groupId(env.YABADABA_GROUP_ID)||
     typeof env.YABADABA_BOT_ID!=='string'||!positive(Number(env.YABADABA_BOT_ID)))return status(503);
  if(!await secretMatches(request.headers.get('X-Telegram-Bot-Api-Secret-Token'),env.YABADABA_WEBHOOK_SECRET))return status(401);
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')??''))return status(415);
  const update=await boundedJson(request);
  if(!positive(update?.update_id))return status(400);
  const event=shadowServiceEvent(update,env.YABADABA_GROUP_ID,env.YABADABA_BOT_ID,now);
  if(event){
    try {await env.YABADABA_OBSERVER.getByName(event.group).observe(event,now);}
    catch {return status(503);}
  }
  return status(204);
}
