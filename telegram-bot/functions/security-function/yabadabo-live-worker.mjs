import {DurableObject} from 'cloudflare:workers';
const bytes = new TextEncoder();
const reSecret = /^[A-Za-z0-9_-]{32,256}$/;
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

// SPDX-License-Identifier: GPL-3.0-only
// The YABADABA first-connect adapter observes service events only. No Telegram API client.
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
  } else if (env.YABADABA_PREVIEW) {
    const preview=await normalizeModeration(update,env.YABADABA_GROUP_ID,now,env.YABADABA_WEBHOOK_SECRET);
    if(preview)try {await env.YABADABA_PREVIEW(preview,now);}catch{return status(503);}
  }
  return status(204);
}

// SPDX-License-Identifier: GPL-3.0-only
const serviceKinds=['bot-member','bot-administrator','bot-left','bot-kicked','bot-restricted','human-join-service','human-leave-service'];
export class YabadabaServiceLedger {
  constructor(storage){
    this.storage=storage;this.sql=storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS service_receipt (id TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS service_receipt_age ON service_receipt(expires)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS service_counter (kind TEXT PRIMARY KEY, total INTEGER NOT NULL)');
  }
  observe(event,now){
    if(!Number.isSafeInteger(now)||!serviceKinds.includes(event?.kind)||!/^[1-9]\d{0,15}$/.test(event.id))return false;
    return this.storage.transactionSync(()=>{
      this.sql.exec('DELETE FROM service_receipt WHERE expires<=?',now);
      const add=this.sql.exec('INSERT OR IGNORE INTO service_receipt VALUES (?,?)',event.id,now+86400);
      if(add.rowsWritten!==1)return false;
      this.sql.exec('INSERT INTO service_counter VALUES (?,1) ON CONFLICT(kind) DO UPDATE SET total=total+1',event.kind);
      return true;
    });
  }
}

// SPDX-License-Identifier: GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only
// Flood counting adapted from PaulSonOfLars/tgbot, tg_bot/modules/sql/antiflood_sql.py.
// See UPSTREAM.md and LICENSE for provenance and license.
const DAY = 86_400;
const atom = id => typeof id === 'string' && /^-?\d{1,16}$/.test(id) && id !== '0';
const utc = n => Number.isSafeInteger(n) && n > 0;
export function floodStep(prior, event, { windowSeconds = 15, limit = 6 } = {}) {
  const { chat, actor, message, fingerprint, at } = event;
  if (![chat, actor, message].every(atom) || !utc(at) || !fingerprint ||
      !Number.isSafeInteger(limit) || limit < 2 || !Number.isSafeInteger(windowSeconds) || windowSeconds < 1)
    throw new TypeError('Invalid flood inputs');
  if (prior && (prior.chat !== chat || prior.actor !== actor || prior.fingerprint !== fingerprint)) prior = null;
  if (prior && at < prior.lastAt) return { state: prior, flood: false };
  const seen = (prior?.seen ?? []).filter(x => x.at > at - windowSeconds);
  if (seen.some(x => x.message === message)) return { state: prior, flood: false };
  const next = [...seen, { message, at }].slice(-limit);
  const flood = next.length >= limit;
  // Retain the triggering IDs until expiry so redeliveries cannot trigger again.
  return { state: {chat, actor, fingerprint, lastAt: at, seen: next},
           flood: flood && seen.length < limit, messages: flood ? next.map(x => x.message) : [] };
}
export function muteTotals(history, {chat, actor, now}) {
  if (![chat, actor].every(atom) || !utc(now)) throw new TypeError('Invalid ledger scope');
  const unique = new Map();
  // Store the latest status of each incident. An overturned incident cannot count.
  for (const row of history) {
    if (!row || row.chat !== chat || row.actor !== actor || row.kind !== 'disciplinary-mute' ||
        typeof row.id !== 'string' || !row.id || !utc(row.appliedAt) || row.appliedAt > now) continue;
    const old = unique.get(row.id);
    if (!old || row.status === 'overturned') unique.set(row.id, row);
  }
  const applied = [...unique.values()].filter(row => row.status === 'applied');
  const week = applied.filter(row => row.appliedAt > now - 7 * DAY).length;
  const month = applied.filter(row => row.appliedAt > now - 30 * DAY).length;
  return { week, month, ban: week >= 3 || month >= 5 };
}
export function decide(observation) {
  // Accept only normalized, server-derived facts. This function never receives chat text
  // directly and cannot execute Telegram actions.
  if (!observation?.groupEnabled || observation.subjectRole !== 'member') return { actions: [] };
  const fact = observation.fact;
  if (!fact || fact.authority !== 'verified-rule') return fact ? { actions: ['review'] } : { actions: [] };
  switch (fact.kind) {
    case 'admin-impersonation':
    case 'unauthorized-support':
    case 'known-scam':
      return { actions: ['delete', 'ban'], reason: fact.kind };
    case 'dm-solicitation':
      if (fact.relationship === 'established') return { actions: [] };
      return { actions: fact.relationship === 'verified-absent' ? ['delete', 'ban'] : ['review'], reason: fact.kind };
    case 'external-promotion':
    case 'repeat-flood':
      return { actions: ['delete', 'mute'], muteSeconds: 1800, reason: fact.kind };
    default:
      return { actions: [] };
  }
}

// SPDX-License-Identifier: GPL-3.0-only

const safeId=n=>Number.isSafeInteger(n)&&n>0;
const kinds=['admin-impersonation','known-scam','unauthorized-support','dm-solicitation','external-promotion'];
const encoder=new TextEncoder();
export async function normalizeModeration(update,group,now,secret){
  if(!safeId(update?.update_id)||!safeId(now)||typeof group!=='string'||!/^-[1-9]\d{0,15}$/.test(group)||
     typeof secret!=='string'||secret.length<32)return null;
  const edited=!!update.edited_message, m=edited?update.edited_message:update.message;
  if(m?.chat?.type!=='supergroup'||String(m.chat.id)!==group||!safeId(m.from?.id)||m.from.is_bot!==false||
     m.sender_chat||!safeId(m.message_id))return null;
  const revisionAt=edited?m.edit_date:m.date;
  if(!safeId(revisionAt)||revisionAt<=now-300||revisionAt>now+30)return null;
  const isCaption=typeof m.text!=='string', body=isCaption?m.caption:m.text;
  if(typeof body!=='string'||!body.trim()||body.length>4096)return null;
  const entities=(isCaption?m.caption_entities:m.entities);
  const links=Array.isArray(entities)?entities.filter(x=>x?.type==='text_link'&&typeof x.url==='string')
    .slice(0,100).map(x=>[x.offset,x.length,x.url.slice(0,2048)]):[];
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const mac=async d=>Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(JSON.stringify(d)))),
    n=>n.toString(16).padStart(2,'0')).join('');
  const quoted=Array.isArray(entities)&&entities.some(x=>x?.type==='blockquote'||x?.type==='expandable_blockquote');
  const revision=await mac(['guard:revision:v3',group,String(m.from.id),String(m.message_id),
    revisionAt,edited?update.update_id:null,isCaption,body,links,quoted,!!m.forward_origin,!!m.is_automatic_forward,m.reply_to_message?.from?.id??null]);
  const fingerprint=await mac(['guard:flood:v1',group,String(m.from.id),
    body.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase(),links]);
  return {id:String(update.update_id),group,user:String(m.from.id),message:String(m.message_id),
    kind:'moderation-message',surface:isCaption?'caption':'text',edited,occurredAt:revisionAt,revision,fingerprint};
}
export function evaluateModeration(event,evidence,priorFlood,now){
  if(!event||event.kind!=='moderation-message'||!safeId(now)||event.occurredAt<=now-300||
     !evidence||evidence.group!==event.group||evidence.user!==event.user||evidence.message!==event.message||
     evidence.revision!==event.revision||!safeId(evidence.observedAt)||
     evidence.observedAt<now-15||evidence.observedAt>now)return {actions:[]};
  const subjectRole=evidence.role;
  if(subjectRole!=='member')return {actions:[]};
  const verified=Array.isArray(evidence.verifiedFacts)?evidence.verifiedFacts:[];
  const reason=kinds.find(k=>verified.includes(k)&&!(k==='dm-solicitation'&&evidence.relationship==='established'));
  // A weak DM candidate must not mask an independently verified promotion.
  const actionable=reason==='dm-solicitation'&&evidence.relationship!=='verified-absent'&&verified.includes('external-promotion')
    ?'external-promotion':reason;
  const core=actionable?decide({groupEnabled:true,subjectRole,
    fact:{kind:actionable,authority:'verified-rule',relationship:evidence.relationship}}):
    evidence.reviewCandidate===true?{actions:['review'],reason:'needs-review'}:{actions:[]};
  if(event.edited||core.actions.includes('ban'))return core;
  const burst=floodStep(priorFlood,{chat:event.group,actor:event.user,message:event.message,
    fingerprint:event.fingerprint,at:event.occurredAt});
  if(burst.flood&&!core.actions.includes('mute'))
    return {...decide({groupEnabled:true,subjectRole,fact:{kind:'repeat-flood',authority:'verified-rule'}}),
      messages:burst.messages,flood:burst.state};
  return {...core,flood:burst.state};
}
// Accept only confirmed, distinct mutes from the fixture ledger, never a queued intent.
export function assessFixtureEscalation(ledger,receipt,scope) {
  if(!receipt||receipt.kind!=='disciplinary-mute'||receipt.status!=='applied'||
     receipt.chat!==scope.chat||receipt.actor!==scope.actor||typeof receipt.id!=='string'||
     !receipt.id||!safeId(receipt.appliedAt)||receipt.appliedAt>scope.now)
    return {actions:[]};
  if(ledger.some(r=>r.chat===scope.chat&&r.actor===scope.actor&&r.id===receipt.id))
    return {actions:[]};
  const totals=muteTotals([...ledger,receipt],scope);
  return {actions:totals.ban?['ban']:[],...totals};
}

const officialOrigin='https://yabadabo-curveyield-bot.jamesnexus9999.workers.dev';
const webhookPath='/telegram/yabadaba';
const protectedHeaders={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const answer=(data,status=200)=>Response.json(data,{status,headers:protectedHeaders});
const nowSeconds=()=>Math.floor(Date.now()/1000);
export class YabadabaObserver extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.ledger=new YabadabaServiceLedger(ctx.storage);
    this.sql=ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS connection (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS seen_flood (fingerprint TEXT PRIMARY KEY, expires INTEGER NOT NULL, state TEXT NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS seen_flood_age ON seen_flood(expires)');
  }
  observe(event,now){
    if(event.group!==this.env.YABADABA_GROUP_ID)throw new Error('Out of scope');
    this.ledger.observe(event,now);
  }
  connection(){
    const rows=this.sql.exec('SELECT key,value FROM connection').toArray();
    return Object.fromEntries(rows.map(x=>[x.key,x.value]));
  }
  preview(event,now){
    if(event.group!==this.env.YABADABA_GROUP_ID||event.edited)return;
    this.ctx.storage.transactionSync(()=>{
      this.sql.exec('DELETE FROM seen_flood WHERE expires<=?',now);
      const row=this.sql.exec('SELECT state FROM seen_flood WHERE fingerprint=?',event.fingerprint).toArray()[0];
      const observation=floodStep(row?JSON.parse(row.state):null,{chat:event.group,actor:'1',
        fingerprint:event.fingerprint,message:event.message,at:event.occurredAt});
      this.sql.exec('INSERT OR REPLACE INTO seen_flood VALUES (?,?,?)',
        event.fingerprint,now+30,JSON.stringify(observation.state));
      if(observation.flood)
        this.sql.exec("INSERT INTO service_counter VALUES ('repeat-flood-review',1) ON CONFLICT(kind) DO UPDATE SET total=total+1");
    });
  }
  counters(){return this.sql.exec('SELECT kind,total FROM service_counter ORDER BY kind').toArray();}
  async fetch(request){
    const path=new URL(request.url).pathname;
    if(path==='/connection')return Response.json(this.connection());
    if(path==='/counters')return Response.json(this.counters());
    if(request.method!=='POST')return new Response(null,{status:405});
    const data=await request.json();
    if(path==='/observe')this.observe(data.event,data.now);
    else if(path==='/preview')this.preview(data.event,data.now);
    else return new Response(null,{status:404});
    return Response.json({ok:true});
  }
}
export default {async fetch(request,env){
  const url=new URL(request.url), group=env.YABADABA_GROUP_ID;
  if(url.origin!==officialOrigin)return answer({ok:false},404);
  if(!groupId(group))return answer({ok:false,stage:'group-not-configured'},503);
  const stub=env.YABADABA_OBSERVER.getByName(group);
  const rpc=async(path,data)=>{
    const response=await stub.fetch('https://yabadabo.internal/'+path,data===undefined?undefined:{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
    if(!response.ok)throw new Error('Durable Object request failed '+response.status);
    return response.json();
  };
  const dao={connection:()=>rpc('connection'),counters:()=>rpc('counters'),
    observe:(event,now)=>rpc('observe',{event,now}),preview:(event,now)=>rpc('preview',{event,now})};
  if(url.pathname==='/status'&&request.method==='GET'){
    if(!await secretMatches(request.headers.get('X-Setup-Key'),env.YABADABA_STATUS_KEY))return answer({ok:false},401);
    return answer({ok:true,connection:await dao.connection(),counters:await dao.counters()});
  }
  if(url.pathname!==webhookPath||request.method!=='POST')return answer({ok:false},404);
  if(!await secretMatches(request.headers.get('X-Telegram-Bot-Api-Secret-Token'),env.YABADABA_WEBHOOK_SECRET))
    return answer({ok:false},401);
  const connection=await dao.connection();
  if(!connection.bot)return answer({ok:false},503);
  const now=nowSeconds();
  return handleYabadaba(request,{
    ...env,YABADABA_MODE:'observe',YABADABA_BOT_ID:connection.bot,
    YABADABA_OBSERVER:{getByName(){return {observe:(event,at)=>dao.observe(event,at)};}},
    YABADABA_PREVIEW:(event,at)=>dao.preview(event,at)
  },now);
}};
