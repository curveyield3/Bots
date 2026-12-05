import { durableMemoryScope } from './memory-scope.js';
import { applyUserMemoryMutation, loadUserPreferences } from './user-memory.js';

export async function verifySyntheticUserMemory(db,now=Date.now()) {
  if(typeof db?.prepare!=='function')return false;
  const bytes=crypto.getRandomValues(new Uint8Array(32));
  const secret=[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');
  const subject={ chat:{ id:17, type:'private' }, from:{id:17} };
  const origin=await durableMemoryScope(subject,{privateUserId:17,secret});
  const other=await durableMemoryScope({chat:{id:18,type:'private'},from:{id:18}},{privateUserId:18,secret});
  const group=await durableMemoryScope({chat:{id:-17,type:'group'},from:{id:17}},{privateGroupId:-17,secret});
  if(!origin||!other||!group)return false;
  const cmd={action:'save',key:'communication_preference',value:'concise'};
  const event=eventOrder=>({eventOrder,receivedAt:now,telegramSentAt:now});
  try{
    if(await applyUserMemoryMutation(db,origin,cmd,event(1),now)!=='applied')return false;
    const [own,otherDm,otherGroup]=await Promise.all([
      loadUserPreferences(db,origin,now),loadUserPreferences(db,other,now),loadUserPreferences(db,group,now),
    ]);
    if(own.length!==1||own[0].value!=='concise'||otherDm.length||otherGroup.length)return false;
    if(await applyUserMemoryMutation(db,origin,{action:'forgetAll'},event(3),now)!=='applied')return false;
    if(await applyUserMemoryMutation(db,origin,cmd,event(2),now)!=='ignored')return false;
    return !(await loadUserPreferences(db,origin,now)).length;
  }finally{
    await db.batch([
      db.prepare("DELETE FROM chat_scopes WHERE scope_key=? AND scope_kind='private_dm'").bind(origin.scopeKey),
      db.prepare('DELETE FROM memory_mutation_watermarks WHERE scope_key=?').bind(origin.scopeKey),
    ]);
  }
}
