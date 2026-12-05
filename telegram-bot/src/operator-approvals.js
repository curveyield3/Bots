import { canProposeMonitorOperation } from './operator-policy.js';
const KEY='operator:monitor-diagnostic:v1';
const TTL=5*60*1000, AUDIT=30*86400000, LEASE=10_000, MAX=96;
const validTime=n=>Number.isSafeInteger(n)&&n>0;
const validNonce=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const sameAction=(a,b)=>a?.name===b.name&&a?.target===b.target&&a?.permission===b.permission&&a?.class===b.class&&a?.timeoutMs===b.timeoutMs&&a?.verification===b.verification&&a?.failure===b.failure;
const exported=row=>row?{id:row.id,state:row.state,action:row.action.name,target:row.action.target,
 expiresAt:row.expiresAt,result:row.result??null,reason:row.reason??null}:null;

function retained(raw,now){
 return Array.isArray(raw)?raw.filter(row=>validTime(row.createdAt)&&now-row.createdAt<AUDIT).map(row=>{
   if(row.state==='PENDING'&&now>=row.expiresAt)return {...row,state:'EXPIRED',finishedAt:now,reason:'approval_expired'};
   if(row.state==='RUNNING'&&now>=row.leaseUntil)return {...row,state:'INTERRUPTED',finishedAt:now,reason:'execution_unconfirmed'};
   return row;
 }):[];
}

function entry(env){
 const a=canProposeMonitorOperation(env);
 return a?{actor:env.identity.id,action:a}:null;
}

export async function proposeDiagnostic(store,env,{now=Date.now(),id=crypto.randomUUID().replaceAll('-','')}={}){
 const auth=entry(env);
 if(!auth||!validTime(now)||!validNonce(id))return null;
 return store.transaction(async tx=>{
   const rows=retained(await tx.get(KEY),now);
   const active=rows.find(r=>r.actor===auth.actor&&['PENDING','RUNNING'].includes(r.state));
   if(active||rows.some(r=>r.id===id))return exported(active);
   if(rows.length>=MAX){const i=rows.findIndex(r=>!['PENDING','RUNNING'].includes(r.state));if(i<0)return null;rows.splice(i,1);}
   const row={id,actor:auth.actor,state:'PENDING',action:{...auth.action},args:{},createdAt:now,expiresAt:now+TTL};
   rows.push(row);await tx.put(KEY,rows);return exported(row);
 });
}

function verifySnapshot(snapshot,now){
 const t=snapshot?.checkedAt, list=snapshot?.records;
 if(!validTime(t)||t>now+30_000||now-t>30*60*1000||!Array.isArray(list)||list.length>48)return null;
 const identifiers=new Set();
 for(const record of list){
  if(typeof record?.incident_id!=='string'||!record.incident_id.length||identifiers.has(record.incident_id)||
     !['OPEN','MONITORING','RESOLVED'].includes(record.status))return null;
  identifiers.add(record.incident_id);
 }
 return {ledgerAt:t,openCount:list.filter(r=>r.status!=='RESOLVED').length};
}
export async function approveDiagnostic(store,env,id,readLedger,{now=Date.now(),clock=Date.now,timeoutMs}={}){
 const auth=entry(env);
 if(!auth||!validNonce(id)||!validTime(now)||typeof readLedger!=='function')return null;
 const claim=await store.transaction(async tx=>{
   const rows=retained(await tx.get(KEY),now);
   const row=rows.find(r=>r.id===id);
   if(!row||row.actor!==auth.actor||now<row.createdAt||!sameAction(row.action,auth.action)||Object.keys(row.args??{}).length!==0)return null;
   if(row.state!=='PENDING'){await tx.put(KEY,rows);return {run:false,value:exported(row)};}
   Object.assign(row,{state:'RUNNING',approvedBy:auth.actor,approvedAt:now,leaseUntil:now+LEASE});
   await tx.put(KEY,rows);return {run:true};
 });
 if(!claim)return null;
 if(!claim.run)return claim.value;
 const limit=Number.isSafeInteger(timeoutMs)&&timeoutMs>0?Math.min(timeoutMs,auth.action.timeoutMs):auth.action.timeoutMs;
 let timer,result=null,reason='invalid_snapshot';
 try{
  const data=await Promise.race([
   Promise.resolve().then(()=>readLedger(auth.action.target)),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('verify_timeout')),limit);}),
  ]);
  result=verifySnapshot(data,clock());
 }catch(e){reason=e?.message==='verify_timeout'?'diagnostic_timed_out':'ledger_unavailable';}
 finally{clearTimeout(timer);}
 const finishedAt=Math.max(now,clock());
 return store.transaction(async tx=>{
  const rows=retained(await tx.get(KEY),finishedAt);
  const row=rows.find(r=>r.id===id&&r.actor===auth.actor&&r.approvedBy===auth.actor);
  if(!row)return null;
  if(row.state==='RUNNING'){
   Object.assign(row,{state:result?'VERIFIED':'FAILED',result,reason:result?null:reason,finishedAt});
  }
  await tx.put(KEY,rows);
  return exported(row);
 });
}

export async function readDiagnosticAudit(store,env,now=Date.now()){
 const auth=entry(env);
 if(!auth||!validTime(now))return [];
 return store.transaction(async tx=>{
  const rows=retained(await tx.get(KEY),now);
  await tx.put(KEY,rows);
  return rows.filter(r=>r.actor===auth.actor).slice(-8).reverse().map(exported);
 });
}
