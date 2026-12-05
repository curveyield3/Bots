// SPDX-License-Identifier: GPL-3.0-only
// Candidate only: not imported by the Worker or wired to live Telegram.
import {transition} from './captcha.mjs';
const enc=new TextEncoder(), hex=/^[0-9a-f]{64}$/;
const digits=/^[0-9]{4,8}$/;
const png=[137,80,78,71,13,10,26,10];
const decimal=x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x);
const active=(s,now)=>s?.status==='pending'&&Number.isSafeInteger(now)&&
  now>=s.startedAt&&now<s.expiresAt;
const tag=(s,answer)=>enc.encode(JSON.stringify(['guard:image:v1',s.group,s.user,s.token,s.expiresAt,answer]));
async function key(secret){
  if(!(secret instanceof Uint8Array)||secret.length<32)throw new TypeError('Invalid fixture signing key');
  return crypto.subtle.importKey('raw',secret,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
export async function issueImage(s,now,secret,render){
  if(!active(s,now)||s.image)return null;
  const k=await key(secret);
  const result=await render();
  if(typeof result?.answer!=='string'||!digits.test(result.answer)||
     !(result.bytes instanceof Uint8Array)||result.bytes.length<33||result.bytes.length>512_000||
     !png.every((value,i)=>result.bytes[i]===value))
    throw new TypeError('Invalid PNG fixture result');
  const proof=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',k,tag(s,result.answer))),
    x=>x.toString(16).padStart(2,'0')).join('');
  return {image:result.bytes,state:{...s,image:{proof}}};
}
export function bindImagePrompt(s,now,message){
  if(!active(s,now)||!hex.test(s.image?.proof??'')||s.image.message||!decimal(message))return s;
  const {state}=transition(s,{kind:'sent',token:s.token,group:s.group,chat:s.user,message,now});
  return {...state,image:{...state.image,message}};
}
export async function answerImage(s,event,secret){
  const skip={state:s,jobs:[]};
  if(!event||!active(s,event.now)||event.group!==s.group||event.user!==s.user||event.token!==s.token||
     event.replyTo!==s.image?.message||!decimal(event.replyTo)||!decimal(event.id)||!hex.test(s.image?.proof??'')||
     typeof event.answer!=='string'||event.answer.length>16)return skip;
  if((s.image.seen??[]).includes(event.id))return skip;
  const value=event.answer.trim();
  if(!digits.test(value))return skip;
  const digest=Uint8Array.from(s.image.proof.match(/../g),x=>parseInt(x,16));
  const correct=await crypto.subtle.verify('HMAC',await key(secret),digest,tag(s,value));
  const result=transition(s,{...event,kind:'answer',correct});
  if(result.state.status==='pending')
    result.state.image={...result.state.image,seen:[...(s.image.seen??[]),event.id]};
  else delete result.state.image;
  return result;
}
export function closeImage(s,event){
  if(!['leave','expire'].includes(event?.kind))return {state:s,jobs:[]};
  const result=transition(s,event);
  if(result.state!==s&&result.state.status!=='pending')delete result.state.image;
  return result;
}
