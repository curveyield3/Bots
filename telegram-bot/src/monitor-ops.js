export const opsObject='monitor-operations:v1';
const key='monitor_ops_records_v1', ttl=300000, auditRetention=30*86400000, max=120;
const idMatch=/^[0-9a-f]{16}$/;
const command=/^\/ops(?:@([a-z0-9_]+))?(?: +(verify-monitor|approve [a-f0-9]{16}|audit|dashboard))?$/i;
export const allowedAction=Object.freeze({name:'verify-monitor',permission:'monitor:diagnostic',class:'B',target:'incident-ledger',timeoutMs:2500,args:Object.freeze({})});
export function operatorRequest(m,env){
 const found=typeof m?.text==='string'&&m.text.length<95&&command.exec(m.text.trim());
 if(!found)return null;
 const actor=m.from?.id, configured=String(env.OPS_ADMIN_TELEGRAM_ID??'');
 if(env.TELEGRAM_OPS_ENABLED!=='1'||!Number.isSafeInteger(actor)||actor<=0||String(actor)!==configured||
   m.from.is_bot!==false||m.chat?.type!=='private'||m.chat.id!==actor||
   m.sender_chat||m.forward_origin||m.via_bot||!Number.isSafeInteger(m.message_id)||
   (found[1]&&found[1].toLowerCase()!==String(env.BOT_USERNAME).toLowerCase()))return null;
 const intent=found[2]?.toLowerCase();
 return {actor,op:intent?.startsWith('approve ')?'approve':intent??'help',approvalId:intent?.startsWith('approve ')?intent.slice(8):null};
}
const actorOk=(v)=>Number.isSafeInteger(v)&&v>0;
const validDate=(v)=>Number.isSafeInteger(v)&&v>0;
const normalized=(v,now)=>Array.isArray(v)?v.filter(x=>validDate(x.requested_at)&&x.requested_at>=now-auditRetention):[];
const approvedResult=(state)=>({status:state.state,action_id:state.action_id});
export async function requestMonitorOperation(storage,actor,now=Date.now(),id=crypto.randomUUID().replaceAll('-','').slice(0,16)){
 if(!actorOk(actor)||!validDate(now)||!idMatch.test(id))return {status:'invalid'};
 return storage.transaction(async tx=>{
   const rows=normalized(await tx.get(key),now);
   const pending=rows.find(x=>x.requested_by===actor&&x.state==='PENDING'&&x.expires_at>=now);
   if(pending)return {...approvedResult(pending),expires_at:pending.expires_at};
   if(rows.some(x=>x.action_id===id))return {status:'invalid'};
   const pendingRecord={action_id:id,action:allowedAction.name,target:allowedAction.target,arguments:{},required_permission:allowedAction.permission,
    requested_by:actor,approved_by:null,state:'PENDING',requested_at:now,expires_at:now+ttl,started_at:null,finished_at:null,result:null,verification:null,failure:null};
   rows.push(pendingRecord);
   await tx.put(key,rows.slice(-max));
   return {...approvedResult(pendingRecord),expires_at:pendingRecord.expires_at};
 });
}
export async function approveMonitorOperation(storage,actor,id,read,now=Date.now(),{timeoutMs=allowedAction.timeoutMs,clock=Date.now}={}){
 if(!actorOk(actor)||!idMatch.test(id??'')||!validDate(now)||typeof read!=='function')return {status:'invalid'};
 const first=await storage.transaction(async tx=>{
  const rows=normalized(await tx.get(key),now), r=rows.find(x=>x.action_id===id);
  if(!r||r.requested_by!==actor||r.action!==allowedAction.name||r.target!==allowedAction.target||r.required_permission!==allowedAction.permission)return {status:'invalid'};
  if(r.state!=='PENDING')return approvedResult(r);
  if(now>r.expires_at||now<r.requested_at){Object.assign(r,{state:'EXPIRED',finished_at:now,failure:'expired'});await tx.put(key,rows);return approvedResult(r);}
  Object.assign(r,{state:'RUNNING',approved_by:actor,started_at:now});await tx.put(key,rows);
  return {status:'claimed'};
 });
 if(first.status!=='claimed')return first;
 let timer,result={state:'FAILED',result:null,verification:null,failure:'unavailable'};
 try{
  const sample=await Promise.race([read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('timeout')),timeoutMs);})]);
  const at=sample?.checkedAt, count=Array.isArray(sample?.records)?sample.records.filter(x=>x.status==='OPEN'||x.status==='MONITORING').length:null;
  const seen=clock();
  if(validDate(at)&&at>=seen-1800000&&at<=seen+30000&&Number.isSafeInteger(count)&&count<=12){
   result={state:'VERIFIED',result:{open_count:count,checked_at:at},verification:'fresh_authoritative_monitor_ledger',failure:null};
  }else result.failure='stale_or_unverified';
 }catch(e){if(e?.message==='timeout')result.failure='timeout';}finally{clearTimeout(timer);}
 return storage.transaction(async tx=>{
  const rows=normalized(await tx.get(key),now), r=rows.find(x=>x.action_id===id);
  if(!r||r.state!=='RUNNING'||r.approved_by!==actor)return {status:'unknown'};
  Object.assign(r,result,{finished_at:clock()});await tx.put(key,rows);
  return {...approvedResult(r),result:r.result,failure:r.failure};
 });
}
export async function readMonitorOpsAudit(storage,actor,now=Date.now()){
 if(!actorOk(actor))return [];
 return normalized(await storage.get(key),now).filter(x=>x.requested_by===actor).slice(-4).reverse()
  .map(({action_id,state,started_at,finished_at,result})=>({action_id,state,started_at,finished_at,result}));
}
