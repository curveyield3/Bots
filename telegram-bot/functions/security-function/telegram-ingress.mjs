import {normalizeModeration} from './guard-moderation.mjs';
// SPDX-License-Identifier: GPL-3.0-only
const header = 'X-Telegram-Bot-Api-Secret-Token';
const bytes = new TextEncoder();
const reSecret = /^[A-Za-z0-9_-]{32,256}$/;
const positive = n => Number.isSafeInteger(n) && n > 0;
const groupId = n => typeof n === 'string' && /^-[1-9]\d{0,15}$/.test(n);
const eligible = m => ['member','restricted','administrator','creator'].includes(m?.status)
  && (m.status !== 'restricted' || m.is_member === true);
export function secretMatches(received, configured) {
  if (typeof configured !== 'string' || !reSecret.test(configured) ||
      typeof received !== 'string' || !reSecret.test(received)) return false;
  // Hash first so the comparison has fixed length and uses the runtime's constant-time primitive.
  return Promise.all([received, configured].map(s => crypto.subtle.digest('SHA-256', bytes.encode(s))))
    .then(([a,b]) => {
      if (typeof crypto.subtle.timingSafeEqual === 'function') return crypto.subtle.timingSafeEqual(a,b);
      let dif = 0;const x=new Uint8Array(a),y=new Uint8Array(b);
      for(let i=0;i<x.length;i++) dif |= x[i]^y[i];
      return dif === 0;
    });
}
export function normalizeUpdate(update, group, now) {
  if (!groupId(group) || !positive(update?.update_id) || !positive(now)) return null;
  const id = String(update.update_id);
  const m = update.chat_member;
  if(m) {
    const before=m.old_chat_member, after=m.new_chat_member, u=after?.user;
    if(m.chat?.type!=='supergroup'||String(m.chat.id)!==group||!positive(u?.id)||u.is_bot!==false||
       before?.user?.id!==u.id||!positive(m.date)||m.date>now+30||m.date<=now-300)return null;
    const base={id,group,user:String(u.id),occurredAt:m.date};
    if(['left','kicked'].includes(before.status)&&after.status==='member')return {...base,kind:'direct-join'};
    if(eligible(before)&&['left','kicked'].includes(after.status))return {...base,kind:'leave'};
    return null;
  }
  const callback=update.callback_query;
  const c=callback?.message?.chat;
  if(c?.type==='private'&&positive(callback.from?.id)&&c.id===callback.from.id&&
     callback.from.is_bot===false&&typeof callback.id==='string'&&/^\d{1,32}$/.test(callback.id)&&
     positive(callback.message.message_id)&&typeof callback.data==='string'){
    const x=/^g:([A-Za-z0-9_-]{22,48}):([0-7])$/.exec(callback.data);
    if(x)return {id,group,user:String(callback.from.id),kind:'answer-selection',
      token:x[1],choice:Number(x[2]),callbackId:callback.id,message:String(callback.message.message_id),occurredAt:now};
  }
  const msg=update.message;
  if(msg?.chat?.type==='private'&&positive(msg.from?.id)&&msg.chat.id===msg.from.id&&msg.from.is_bot===false&&
     positive(msg.message_id)&&typeof msg.text==='string'){
    const x=/^\/start guard_([A-Za-z0-9_-]{22,48})$/.exec(msg.text);
    if(x)return {id,group,user:String(msg.from.id),kind:'open-challenge',token:x[1],
      message:String(msg.message_id),occurredAt:now};
  }
  return null;
}
export async function boundedJson(request) {
  if(!request.body)return null;
  const reader=request.body.getReader();let size=0;const decoder=new TextDecoder('utf-8',{fatal:true});
  let body='';
  try {
    for(;;) {
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>65536){await reader.cancel();return null;}
      body+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(body+decoder.decode());
  } catch { return null; }
}
export async function handleTelegram(request, env, now=Math.floor(Date.now()/1000)) {
  const res=status=>new Response(null,{status});
  if(request.method!=='POST'||new URL(request.url).pathname!=='/telegram/guard')return res(404);
  if(env.GUARD_INGRESS!=='shadow'||!groupId(env.GUARD_GROUP_ID))return res(503);
  if(!await secretMatches(request.headers.get(header),env.GUARD_WEBHOOK_SECRET))return res(401);
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))return res(415);
  const source=await boundedJson(request);
  if(!source||!positive(source.update_id))return res(400);
  let clean=normalizeUpdate(source,env.GUARD_GROUP_ID,now);
  if(!clean&&env.GUARD_MODERATION_FIXTURE==='enabled'&&env.GUARD_CLEANUP_FIXTURE==='enabled'&&
     typeof env.GUARD_TEST_TRANSPORT?.fetch==='function'&&/^[A-Za-z0-9_]{5,32}$/.test(env.GUARD_FIXTURE_BOT??''))
    clean=await normalizeModeration(source,env.GUARD_GROUP_ID,now,env.GUARD_WEBHOOK_SECRET);
  if(clean) {
    try { await env.GUARD_CHATS.getByName(clean.group).ingest(clean,now); }
    catch { return res(503); } // Telegram may retry; the durable receipt deduplicates it.
  }
  return res(204);
}
