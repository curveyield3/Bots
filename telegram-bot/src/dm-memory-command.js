import { durableMemoryScope } from './memory-scope.js';
import { parseUserMemoryCommand, applyUserMemoryMutation, loadUserPreferences } from './user-memory.js';
const encoder=new TextEncoder();
const guide='Memory is optional and private to this DM. Use /remember name <name>, /remember style concise (or detailed), or /remember topic <boosthub|cyvlsdt|omni-vaults|markets|dex|chain|cydx>. Use /memory to see what is saved and /forget name, /forget style, /forget topic, or /forget all to delete it. Preferences expire after 30 days. Do not include wallet details or credentials.';
const labels=new Map([['preferred_name','Name'],['communication_preference','Reply style'],['technical_interest','Protocol topic']]);

async function stableMemoryKey(seed){
  if(typeof seed!=='string'||seed.length<32)return null;
  const source=await crypto.subtle.importKey('raw',encoder.encode(seed),'HKDF',false,['deriveBits']);
  const bytes=await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',
    salt:encoder.encode('curveyield:telegram:durable-memory:v1'), info:encoder.encode('private-dm-opt-in-keys')},source,256);
  return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
}

export function selectPrivateMemoryCommand(env,message){
  // Initial rollout remains off unless a specific owner opts into the preview.
  const owner=Number(env.MEMORY_DM_PREVIEW_OWNER);
  if(typeof env.TELEGRAM_MEMORY_SCOPE_SEED!=='string'||env.TELEGRAM_MEMORY_SCOPE_SEED.length<32||!Number.isSafeInteger(owner)||owner<=0||message?.chat?.type!=='private'||message.chat.id!==owner||
     message.from?.id!==owner||message.from?.is_bot!==false||message.sender_chat)return null;
  return parseUserMemoryCommand(message.text,env.BOT_USERNAME);
}

export async function runPrivateMemoryCommand(env,message,command,updateId,now=Date.now()){
  if(!selectPrivateMemoryCommand(env,message)||typeof env.BOT_MEMORY_DB?.prepare!=='function')return null;
  if(command.action==='help')return guide;
  const secret=await stableMemoryKey(env.TELEGRAM_MEMORY_SCOPE_SEED);
  const scope=await durableMemoryScope(message,{privateUserId:Number(env.MEMORY_DM_PREVIEW_OWNER),secret});
  if(!scope)return null;
  const db=env.BOT_MEMORY_DB;
  if(command.action==='list'){
    const saved=await loadUserPreferences(db,scope,now);
    return saved.length?'Saved only in this DM:\n'+saved.map(item=>labels.get(item.key)+': '+item.value).join('\n')
      :'Nothing is saved for this DM. Use /remember to see what can be saved.';
  }
  const result=await applyUserMemoryMutation(db,scope,command,
    {eventOrder:updateId,receivedAt:now,telegramSentAt:message.date*1000},now);
  if(result==='ignored')return null;
  if(result==='rejected')return 'That memory command was too old or invalid. Please send it again.';
  return command.action==='save'?'Saved only for this DM for 30 days. Use /memory to view it or /forget to remove it.'
    :'Deleted from this bot’s active memory for this DM.';
}
