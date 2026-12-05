import {reply} from './telegram.js';
const service='CurveYield Telegram AI';
const version='v1';
const secretHeader='x-telegram-bot-api-secret-token';

export function json(data,status=200,extra={}){
  return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...extra}});
}
export function log(event,status){
  console.warn(JSON.stringify({event,status,service,version}));
}
function same(a,b){
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length||!b.length)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
async function readBody(r,max){
  const len=r.headers.get('content-length');
  if(len!==null&&Number(len)>max)return null;
  const reader=r.body?.getReader();
  if(!reader)return '';
  const decoder=new TextDecoder();
  let out='', size=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)return out+decoder.decode();
      size+=value.byteLength;
      if(size>max){await reader.cancel();return null;}
      out+=decoder.decode(value,{stream:true});
    }
  }finally{reader.releaseLock();}
}
export async function webhook(r,e,ctx){
  if(!same(r.headers.get(secretHeader),e.TELEGRAM_WEBHOOK_SECRET)){log('webhook_rejected',401);return json({error:'unauthorized'},401);}
  try{
    const content=await readBody(r,262144);
    if(content===null){log('webhook_rejected',413);return json({error:'body_too_large'},413);}
    const u=JSON.parse(content);
    if(!u||typeof u!=='object'||Array.isArray(u)||!Number.isSafeInteger(u.update_id)||u.update_id<0){
      log('webhook_rejected',400);return json({error:'invalid_update'},400);
    }
    console.info(JSON.stringify({event:'telegram_update_received',kind:u.message?'message':'other',update_id:u.update_id,service,version}));
    const m=u.message;
    if(ctx&&m?.chat?.type==='private'&&Number.isSafeInteger(m.chat.id)&&Number.isSafeInteger(m.message_id)&&m.from?.is_bot===false&&m.text==='/cy_stage17_check_99029'){
      ctx.waitUntil(reply(e,m,'CurveYield AI is connected. This is a fixed reply test; AI is not enabled yet.').catch(()=>log('telegram_reply_failed',502)));
    }
    return json({ok:true});
  }catch{log('webhook_rejected',400);return json({error:'malformed_json'},400);}
}
export default {async fetch(r,e,ctx){
  try{
    const path=new URL(r.url).pathname;
    if(path==='/health'){
      if(r.method!=='GET')return json({error:'method_not_allowed'},405,{allow:'GET'});
      const configured=Boolean(e.TELEGRAM_BOT_TOKEN&&e.TELEGRAM_WEBHOOK_SECRET&&e.BOT_ID&&e.BOT_USERNAME&&e.AI_MODEL&&typeof e.AI?.run==='function');
      return json({status:configured?'ok':'unavailable',service,version},configured?200:503);
    }
    if(path==='/telegram/webhook'){
      if(r.method!=='POST'){log('webhook_rejected',405);return json({error:'method_not_allowed'},405,{allow:'POST'});}
      return await webhook(r,e,ctx);
    }
    return json({error:'not_found'},404);
  }catch{log('runtime_error',500);return json({error:'internal_error'},500);}
}};
