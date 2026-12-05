export async function confirmedPrivatePair(env,m){
  if(!env.TEST_GROUP_ID||String(m?.chat?.id)!==String(env.TEST_GROUP_ID)||m?.from?.is_bot!==false||m.sender_chat)return false;
  const token=env.TELEGRAM_BOT_TOKEN;
  if(typeof token!=='string'||!/^\d{6,15}:[A-Za-z0-9_-]{30,80}$/.test(token))return false;
  try{
    const r=await fetch('https://api.telegram.org/bot'+token+'/getChatMemberCount',{method:'POST',redirect:'manual',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:m.chat.id})});
    if(!r.ok)return false;
    const result=await r.json();return result?.ok===true&&result.result===2;
  }catch{return false;}
}
