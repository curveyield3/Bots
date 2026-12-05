// SPDX-License-Identifier: GPL-3.0-only
// Delete only the exact challenge message recorded by Guard. Do not retry
// independent moderation actions using this transport.
const groupId = n => typeof n==='string' && /^-[1-9]\d{0,15}$/.test(n);
const memberId = n => typeof n==='string' && /^[1-9]\d{0,15}$/.test(n);
const messageId = n => typeof n==='string' && /^[1-9]\d{0,15}$/.test(n);
export function makeCleanupTransport(call, timeoutMs=5000) {
  if(typeof call!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>10000)
    throw new TypeError('Invalid cleanup transport');
  return async (job, group) => {
    if(job?.action!=='delete-message'||!groupId(group)||job.group!==group||
       !memberId(job.user)||(job.chat!==group&&job.chat!==job.user)||!messageId(job.message))
      return {kind:'blocked'};
    const signal=AbortSignal.timeout(timeoutMs);
    let response;
    let timeout;
    try {
      const max=new Promise((_,reject)=>{
        timeout=setTimeout(()=>reject(new Error('Cleanup timeout')),timeoutMs);
      });
      response=await Promise.race([call('deleteMessage',{chat_id:job.chat,message_id:Number(job.message)},signal),max]);
    } catch {
      return {kind:'retry'};
    } finally {
      clearTimeout(timeout);
    }
    if(response?.ok===true&&response.result===true)return {kind:'done'};
    const code=response?.error_code;
    const description=typeof response?.description==='string'?response.description.toLowerCase().trim():'';
    if(code===400&&/^bad request: message to delete not found\.?$/.test(description))return {kind:'done'};
    if(code===429)return {kind:'retry',afterSeconds:response?.parameters?.retry_after};
    if(!Number.isInteger(code)||code>=500)return {kind:'retry'};
    return {kind:'blocked'};
  };
}

export async function runGuardAlarm(store,{group,clock,transport,flow,member,onDone,limit=12}) {
  const budget=Math.max(1,Math.min(12,Number.isInteger(limit)?limit:12));
  store.prune(clock());
  for(let i=0;i<budget;i++){
    const now=clock(), row=store.claim(now,!!transport,!!flow,!!member);
    if(!row)break;
    const {payload,lease,id}=row;
    let decision;
    if(payload.type==='expiry'){
      if(payload.event.group!==group)decision={kind:'blocked'};
      else {
        try {
          const result=store.apply({...payload.event,now},'alarm:'+id);
          decision={kind:result==='ignored'?'blocked':'done'};
        } catch { decision={kind:'retry'}; }
      }
    } else if(payload.type==='telegram-update') {
      try { decision=await flow(payload.event); }
      catch { decision={kind:'retry'}; }
    } else {
      try {
        decision=payload.job?.action==='delete-message'?await transport(payload.job,group):await member(payload.job);
      }
      catch { decision={kind:'retry'}; }
    }
    store.settle(id,lease,clock(),decision,onDone);
  }
  return store.nextWake(!!transport,!!flow,!!member);
}
