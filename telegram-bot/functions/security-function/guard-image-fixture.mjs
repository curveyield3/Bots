// SPDX-License-Identifier: GPL-3.0-only
// Explicitly offline. No live Worker import or Telegram API transport.
import {issueImage,bindImagePrompt,answerImage} from './guard-image.mjs';

export function makeImageVerificationFixture(store,{group,clock,key,render,stagePrompt}){
  const member=e=>e?.group===group&&typeof e.user==='string'?
    store.memberChallenge(group,e.user):null;
  const exact=(s,e)=>s?.status==='pending'&&s.token===e.token&&s.joinId===e.session&&
    s.user===e.user&&s.group===group;
  return {
    async open(e){
      const before=member(e);
      if(!exact(before,e))return 'ignored';
      const rendered=await issueImage(before,clock(),key,render);
      if(!rendered)return 'ignored';
      // The test transport reserves a synthetic ID but cannot send anything.
      const prepared=stagePrompt({image:rendered.image,chat:before.user});
      if(prepared?.chat!==before.user)return 'ignored';
      const after=bindImagePrompt(rendered.state,clock(),prepared.message);
      if(after===rendered.state)return 'ignored';
      return store.commitImageFixture(before,{state:after,jobs:[]},clock());
    },
    async answer(e){
      const before=member(e);
      if(!exact(before,e))return 'ignored';
      const out=await answerImage(before,{...e,now:clock()},key);
      return store.commitImageFixture(before,out,clock());
    },
    requestHelp(e){
      const before=member(e);
      if(!exact(before,e))return 'ignored';
      return store.applyAssistance({...e,kind:'help-request',now:clock()},e.id);
    },
    approveHelp(e,trustedReceipt){
      const before=member(e);
      if(!exact(before,e))return 'ignored';
      return store.applyAssistance({...e,kind:'help-approve',now:clock()},e.id,trustedReceipt);
    }
  };
}
