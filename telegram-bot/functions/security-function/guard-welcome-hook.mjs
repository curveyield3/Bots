// SPDX-License-Identifier: GPL-3.0-only
// Call inside GuardStore.settle() so the verified access receipt and its welcome
// reservation land together. A CAPTCHA pass alone is not a delivery receipt.
export function welcomeAfterAccess(store,welcome){
  return ({type,job},now)=>{
    if(type!=='telegram-action'||!['approve-join','restore-owned-restriction'].includes(job?.action))return false;
    const current=store.memberChallenge(job.group,job.user);
    return welcome.queue(current,{...job,kind:'done',at:now},{insideTransaction:true});
  };
}
