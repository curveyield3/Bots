// SPDX-License-Identifier: GPL-3.0-only
// Offline-only mock action runner. No API client or Worker imports this module.
import {ModerationFixtureLedger} from './guard-moderation-ledger.mjs';

const allowed=new Set(['delete','mute','ban']);
function roleIsFresh(record,event,now){
  return record?.group===event.group&&record.user===event.user&&record.role==='member'&&
    Number.isSafeInteger(record.at)&&record.at<=now&&record.at>=now-10;
}
export function makeModerationActionFixture(store,{clock,transport,ledger=new ModerationFixtureLedger(store.storage),beforeApply}){
  return async function run(event){
    const plan=store.currentModerationProposal(event,clock());
    if(!plan||plan.mode!=='fixture-proposal-only')return [];
    const outcomes=[];
    const muteId=plan.incident+':mute';
    const eligible=now=>ledger.escalationEligible(muteId,{chat:event.group,actor:event.user,now});
    async function one(action,escalation=false,target=null){
      const message=target?.message??event.message;
      const id=[event.group,event.user,message,action].join(':');
      if(ledger.get(id))return;
      let role;
      try {role=await transport.readRole({group:event.group,user:event.user});}
      catch {return;}
      const now=clock();
      if(!(roleIsFresh(role,event,now)||(beforeApply&&escalation&&roleIsFresh({...role,role:role?.role==='restricted'?'member':role?.role},event,now)))||!store.currentModerationProposal(event,now)||(escalation&&!eligible(now))||
         (target&&!store.isCurrentFloodTarget(event,target,now)))return;
      const work={id,action,chat:event.group,actor:event.user,message,revision:target?.revision??event.revision,
        ...(action==='mute'?{seconds:plan.muteSeconds}:{}),...(escalation?{reason:'repeat-mutes'}:{})};
      if(!ledger.claim(work,now))return;
      let result;
      try {result=await transport.apply(beforeApply?{...work,stillCurrent:()=>beforeApply(work,event,target,clock())&&(!escalation||eligible(clock()))}:work);}
      catch {result=null;}
      // A pending claim after interruption or ambiguous receipt is held across restarts.
      const status=result?.id===id&&['applied','rejected'].includes(result.status)?result.status:'unconfirmed';
      const settled=ledger.settle(id,status,clock());
      if(settled)outcomes.push(settled);
    }
    for(const action of plan.actions){
      if(!allowed.has(action))continue;
      if(action==='delete'&&plan.reason==='repeat-flood'&&Array.isArray(plan.floodTargets)){
        for(const target of plan.floodTargets)await one('delete',false,target);
      }else await one(action);
    }
    if(plan.actions.includes('mute')&&eligible(clock()))await one('ban',true);
    return outcomes;
  };
}
