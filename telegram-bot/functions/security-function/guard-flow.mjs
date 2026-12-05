// SPDX-License-Identifier: GPL-3.0-only
import {createChallenge} from './captcha.mjs';

const userId=s=>typeof s==='string'&&/^[1-9]\d{0,15}$/.test(s);
const groupId=s=>typeof s==='string'&&/^-[1-9]\d{0,15}$/.test(s);
const randomToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(18)),n=>n.toString(16).padStart(2,'0')).join('');
function randomInt(n) {
  const b=new Uint8Array(1), lim=256-(256%n);
  do {crypto.getRandomValues(b);} while(b[0]>=lim);
  return b[0]%n;
}
function puzzle(){
  // Simple accessible challenge for fixture coverage, not a production anti-bot effectiveness claim.
  const a=7+randomInt(12), b=3+randomInt(16), answer=a+b, slot=randomInt(8);
  const choices=Array.from({length:8},(_,i)=>answer-4+i);choices[4]=choices[slot];choices[slot]=answer;
  return {text:'Verification: what is '+a+' + '+b+'?',choices,slot};
}
const promptId=(res,chat)=>res?.ok===true&&String(res.result?.chat?.id)===chat&&
  Number.isSafeInteger(res.result?.message_id)&&res.result.message_id>0?String(res.result.message_id):null;
function errorResult(r) {
  if(r?.error_code===429)return {kind:'retry',afterSeconds:r.parameters?.retry_after};
  if(!Number.isInteger(r?.error_code)||r.error_code>=500)return {kind:'retry'};
  return {kind:'blocked'};
}
async function boundedCall(call,method,body,key) {
  let timer;
  try {
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Timeout')),5000);});
    return await Promise.race([call(method,body,key,AbortSignal.timeout(5000)),timeout]);
  } finally { clearTimeout(timer); }
}
export function makeFixtureFlow(store,{group,botName,call,clock}) {
  if(!groupId(group)||typeof botName!=='string'||!/^[A-Za-z0-9_]{5,32}$/.test(botName)||
     typeof call!=='function'||typeof clock!=='function')throw new TypeError('Invalid Guard fixture configuration');
  const send=(m,b,k)=>boundedCall(call,m,b,k);
  return async event=>{
    if(!event||event.group!==group||!userId(event.user)||!userId(event.id))return {kind:'blocked'};
    const now=clock(), {user}=event;
    const current=store.memberChallenge(group,user);
    if(event.kind==='direct-join'){
      if(!Number.isSafeInteger(event.occurredAt)||event.occurredAt>now+30||event.occurredAt<=now-300)
        return {kind:'done'};
      // An earlier successful start remains authoritative. Reopening the same update
      // after a retry never enrolls a second challenge.
      if(current&&event.occurredAt<current.joinedAt)return {kind:'done'};
      let s=current;
      if(!s||s.joinId!==event.id){
        if(s?.status==='pending'&&s.expiresAt>now)return {kind:'done'};
        const guardRef=await send('fixtureRestrict',{chat_id:group,user_id:user},'restrict:'+event.id);
        if(guardRef?.ok!==true)return errorResult(guardRef);
        if(typeof guardRef.ref!=='string'||!/^fixture:[A-Za-z0-9_-]{1,64}$/.test(guardRef.ref))return {kind:'blocked'};
        s={...createChallenge({token:randomToken(),group,user,now,mode:'direct',restrictionRef:guardRef.ref}),
           joinedAt:event.occurredAt,joinId:event.id,puzzle:puzzle()};
        if(!store.enroll(s))return {kind:'retry'};
      }
      if(s.status!=='pending'||s.expiresAt<=now||s.messages.some(m=>m.chat===group))return {kind:'done'};
      const res=await send('sendMessage',{chat_id:group,text:'New members: open Guard to verify before posting.',
        reply_markup:{inline_keyboard:[[{text:'Verify',url:'https://t.me/'+botName+'?start=guard_'+s.token}]]}},'group-prompt:'+s.token);
      const message=promptId(res,group);if(!message)return res?.ok===true?{kind:'blocked'}:errorResult(res);
      store.apply({token:s.token,group,user,now:clock(),kind:'sent',chat:group,message},'group-prompt:'+s.token);
      return {kind:'done'};
    }
    if(!current)return {kind:'done'};
    if(event.kind==='leave'){
      if(event.occurredAt<current.joinedAt)return {kind:'done'};
      store.apply({token:current.token,group,user,now,kind:'leave'},'leave:'+event.id);
      return {kind:'done'};
    }
    if(current.token!==event.token||current.status!=='pending'||now>=current.expiresAt)return {kind:'done'};
    const s=current;
    if(event.kind==='open-challenge'){
      if(s.messages.some(m=>m.chat===user)||!s.puzzle)return {kind:'done'};
      const res=await send('sendMessage',{chat_id:user,text:s.puzzle.text,
        reply_markup:{inline_keyboard:[0,4].map(start=>s.puzzle.choices.slice(start,start+4).map((n,i)=>
          ({text:String(n),callback_data:'g:'+s.token+':'+(start+i)})))}},'private-prompt:'+s.token);
      const message=promptId(res,user);if(!message)return res?.ok===true?{kind:'blocked'}:errorResult(res);
      store.apply({token:s.token,group,user,now:clock(),kind:'sent',chat:user,message},'private-prompt:'+s.token);
      return {kind:'done'};
    }
    if(event.kind==='answer-selection'&&s.puzzle&&Number.isInteger(event.choice)&&event.choice>=0&&event.choice<8&&
       /^\d{1,32}$/.test(event.callbackId??'')&&s.messages.some(m=>m.chat===user&&m.message===event.message)){
      store.apply({token:s.token,group,user,now,kind:'answer',correct:s.puzzle.slot===event.choice},'answer:'+event.callbackId);
    }
    return {kind:'done'};
  };
}
