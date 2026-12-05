const commands=new Set(['start','help','about','status']);
const lower=x=>String(x??'').toLowerCase();
function entityText(text,entity){
 if(!Number.isSafeInteger(entity?.offset)||!Number.isSafeInteger(entity?.length)||entity.offset<0||entity.length<1||entity.offset+entity.length>text.length)return '';
 return text.slice(entity.offset,entity.offset+entity.length); // Telegram entity offsets are UTF-16.
}
export function selectMessage(m,{BOT_ID,BOT_USERNAME,TEST_GROUP_ID}){
 if(!m||!Number.isSafeInteger(m.message_id)||!Number.isSafeInteger(m.chat?.id)||
    m.from?.is_bot!==false||m.sender_chat||typeof m.text!=='string'||!m.text.trim())return null;
 const bot=lower(BOT_USERNAME).replace(/^@/,'');
 if(!bot||!/^\d+$/.test(String(BOT_ID)))return null;
 const text=m.text;
 const entities=Array.isArray(m.entities)?m.entities:[];
 const command=text.match(/^\/([a-z][a-z0-9_]*)(?:@([a-z0-9_]+))?(?=\s|$)/i);
 const target=command?.[2]&&lower(command[2]);
 if(target&&target!==bot)return null;
 if(m.chat.type==='private')return {kind:'private',command:commands.has(lower(command?.[1]))?lower(command[1]):null};
 if(!['group','supergroup'].includes(m.chat.type)||!TEST_GROUP_ID||String(m.chat.id)!==String(TEST_GROUP_ID))return null;
 if(command&&commands.has(lower(command[1]))&&target===bot)return {kind:'command',command:lower(command[1])};
 if(String(m.reply_to_message?.from?.id)===String(BOT_ID))return {kind:'reply',command:null};
 if(entities.some(e=>e.type==='mention'&&lower(entityText(text,e))==='@'+bot))return {kind:'mention',command:null};
 if(!entities.some(e=>e.type==='mention')&&new RegExp('(?:^|[^a-z0-9_@])@'+bot+'(?![a-z0-9_])','i').test(text)&&/^[a-z0-9_]+$/.test(bot))return {kind:'mention',command:null};
 return null;
}
