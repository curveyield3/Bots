// SPDX-License-Identifier: GPL-3.0-only
// Offline-only mock action runner. No API client or Worker imports this module.
import {assessFixtureEscalation} from './guard-moderation.mjs';

const allowed=new Set(['delete','mute','ban']);
function roleIsFresh(record,event,now){
  return record?.group===event.group&&record.user===event.user&&record.role==='member'&&
    Number.isSafeInteger(record.at)&&record.at<=now&&record.at>=now-10;
}
export function makeModerationActionFixture(store,{clock,transport,receipts=new Map()}){
  return async function run(event){
    const plan=store.currentModerationProposal(event,clock());
    if(!plan||plan.mode!=='fixture-proposal-only')return [];
    const outcomes=[];
    for(const action of plan.actions){
      if(!allowed.has(action))continue;
      const id=plan.incident+':'+action;
      if(receipts.has(id))continue;
      let role;
      try { role=await transport.readRole({group:event.group,user:event.user}); }
      catch { continue; }
      const now=clock();
      if(!roleIsFresh(role,event,now)||!store.currentModerationProposal(event,now)||receipts.has(id))continue;
      const work={id,action,chat:event.group,actor:event.user,message:event.message,revision:event.revision,
        ...(action==='mute'?{seconds:plan.muteSeconds}:{})};
      receipts.set(id,{...work,status:'pending'});
      let result;
      try {result=await transport.apply(work);}
      catch {result=null;}
      // Unknown delivery is held, never blindly replayed. A valid positive receipt must echo the job ID.
      const status=result?.id===id&&['applied','rejected'].includes(result.status)?result.status:'unconfirmed';
      const settled={...work,status};
      if(status==='applied'&&action==='mute'){
        const now=clock(), mark={...settled,kind:'disciplinary-mute',appliedAt:now};
        const history=[...receipts.values()].filter(row=>row.id!==id);
        settled.kind=mark.kind;
        settled.appliedAt=now;
        settled.escalationProposed=assessFixtureEscalation(history,mark,{chat:event.group,actor:event.user,now})
          .actions.includes('ban');
      }
      receipts.set(id,settled);
      outcomes.push(settled);
    }
    return outcomes;
  };
}
