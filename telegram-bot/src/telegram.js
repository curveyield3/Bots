export function splitTelegram(text,limit=3500){
  if(!Number.isSafeInteger(limit)||limit<2||limit>4000)throw new RangeError('invalid chunk limit');
  const result=[];let chunk='';
  for(const cp of String(text)){
    if(chunk.length+cp.length>limit){result.push(chunk);chunk='';}
    chunk+=cp;
  }
  if(chunk)result.push(chunk);
  return result;
}
export async function telegram(env,method,payload,fetcher=fetch){
  if(method!=='sendMessage'&&method!=='sendChatAction')throw Error('telegram_method_not_allowed');
  const token=env.TELEGRAM_BOT_TOKEN;
  if(typeof token!=='string'||!/^\d{6,15}:[A-Za-z0-9_-]{30,80}$/.test(token))throw Error('telegram_not_configured');
  try{
    const response=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',redirect:'manual',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
    const data=await response.json();
    if(!response.ok||!data.ok){
      const code=Number(data.error_code)||response.status;
      const detail=String(data.description||'').toLowerCase();
      const category=detail.includes('too many requests')?'rate_limit':detail.includes('chat not found')?'chat_not_found':detail.includes('bot was blocked')?'bot_blocked':'rejected';
      console.warn(JSON.stringify({event:'telegram_api_failed',method,code,category}));return false;
    }
    return true;
  }catch{console.warn(JSON.stringify({event:'telegram_api_failed',method,category:'transport_or_invalid_response'}));return false;}
}
export async function reply(env,m,content,fetcher=fetch){
  const chunks=splitTelegram(content);
  for(let i=0;i<chunks.length;i++){
    const payload={chat_id:m.chat.id,text:chunks[i]};
    if(i===0)payload.reply_parameters={message_id:m.message_id};
    if(Number.isSafeInteger(m.message_thread_id)&&m.is_topic_message===true)payload.message_thread_id=m.message_thread_id;
    if(!await telegram(env,'sendMessage',payload,fetcher))return false;
  }
  return chunks.length>0;
}
export function showTyping(env,m,fetcher=fetch){
 return telegram(env,'sendChatAction',{chat_id:m.chat.id,action:'typing',...(m.is_topic_message===true&&Number.isSafeInteger(m.message_thread_id)?{message_thread_id:m.message_thread_id}:{})},fetcher);
}
