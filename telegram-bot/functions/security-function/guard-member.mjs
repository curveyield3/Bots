// SPDX-License-Identifier: GPL-3.0-only
const userId=s=>typeof s==='string'&&/^[1-9]\d{0,15}$/.test(s);
const groupId=s=>typeof s==='string'&&/^-[1-9]\d{0,15}$/.test(s);
const owned=s=>typeof s==='string'&&/^fixture:[A-Za-z0-9_-]{1,64}$/.test(s);
const wait=r=>{
  if(r?.error_code===429)return {kind:'retry',afterSeconds:r.parameters?.retry_after};
  if(!Number.isSafeInteger(r?.error_code)||r.error_code>=500)return {kind:'retry'};
  return {kind:'blocked',reason:'fixture-permission-or-request'};
};
export function makeFixtureMemberAction(store,{call,group,clock}) {
  if(!groupId(group)||typeof call!=='function'||typeof clock!=='function')throw new TypeError('Invalid fixture configuration');
  const bounded=async(method,body,key)=>{
    let timer;
    try{
      return await Promise.race([
        call(method,body,key,AbortSignal.timeout(4000)),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Fixture timeout')),4000);})
      ]);
    }finally{clearTimeout(timer);}
  };
  return async job=>{
    const restore=job?.action==='restore-owned-restriction';
    if((!restore&&job?.action!=='remove-with-rejoin')||job.group!==group||!userId(job.user)||
       !userId(job.memberSession)||!owned(job.restrictionRef)||typeof job.token!=='string')
      return {kind:'blocked',reason:'missing-ownership-context'};
    const current=()=>store.memberChallenge(group,job.user);
    const matches=s=>s?.token===job.token&&s.mode==='direct'&&s.joinId===job.memberSession&&
      s.restrictionRef===job.restrictionRef&&(restore?s.status==='passed':['expired','failed'].includes(s.status));
    const target={group,user:job.user,session:job.memberSession,expectedRestriction:job.restrictionRef};
    if(!matches(current()))return {kind:'blocked',reason:'stale-challenge'};
    const started=clock();
    const prior=await bounded('fixtureReadMember',{group,user:job.user},'read:'+job.id);
    if(prior?.ok!==true)return wait(prior);
    const live=prior.member;
    const now=clock();
    if(live?.group!==group||live.user!==job.user||live.session!==job.memberSession||
       live.role!=='member'||live.present!==true||live.restrictionOwner!=='guard'||
       live.restrictionRef!==job.restrictionRef||!Number.isSafeInteger(live.observedAt)||
       live.observedAt<started||live.observedAt>now||now-live.observedAt>5||
       typeof live.revision!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(live.revision)||!matches(current()))
      return {kind:'blocked',reason:'membership-or-restriction-changed'};
    // Compare-and-set is an explicit fixture guarantee. Never substitute a real
    // Telegram mutator, whose API does not accept these version preconditions.
    const result=await bounded(restore?'fixtureRestoreIfCurrent':'fixtureRemoveWithRejoinIfCurrent',
      {...target,expectedRevision:live.revision,expectedRole:'member'},'effect:'+job.id);
    if(result?.ok!==true)return wait(result);
    if(result.outcome==='applied'||result.outcome==='already-applied')return {kind:'done'};
    return {kind:'blocked',reason:'fixture-precondition-changed'};
  };
}
