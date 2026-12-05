// SPDX-License-Identifier: GPL-3.0-only
// Telegram adapter for the existing Rose-derived Guard flow. Not wired to production.
const officialGroup='-1003369828096',officialBot='9246346321';
const numeric=s=>typeof s==='string'&&/^[1-9]\d{0,15}$/.test(s)&&Number.isSafeInteger(Number(s));
const permissions=['can_send_messages','can_send_audios','can_send_documents','can_send_photos',
  'can_send_videos','can_send_video_notes','can_send_voice_notes','can_send_polls','can_send_other_messages',
  'can_add_web_page_previews','can_change_info','can_invite_users','can_pin_messages','can_manage_topics','can_react_to_messages',
  'can_edit_tag'];
const perms=value=>Object.fromEntries(permissions.map(k=>[k,value]));
const maxPng=512000;
const signature=[137,80,78,71,13,10,26,10];
export function captchaPhotoBody({group,bot,user,bytes}){
  if(group!==officialGroup||bot!==officialBot||!numeric(user)||user===bot||!(bytes instanceof Uint8Array)||
     bytes.length<33||bytes.length>maxPng||!signature.every((b,i)=>b===bytes[i]))return null;
  const form=new FormData();
  form.set('chat_id',user);
  form.set('photo',new Blob([bytes],{type:'image/png'}),'curveyield-verification.png');
  form.set('caption','Reply directly to this image with the digits to verify for CurveYield DAO.');
  form.set('protect_content','true');
  return form;
}
export function ownGuardRestriction(member,{user,expires}){
  return numeric(user)&&String(member?.user?.id)===user&&member.user.is_bot===false&&
    member.status==='restricted'&&member.is_member===true&&member.until_date===expires&&
    permissions.every(k=>member[k]===false);
}
export function telegramCaptchaAccess(call,{group,bot,clock,stillCurrent}){
  if(group!==officialGroup||bot!==officialBot||typeof call!=='function'||typeof stillCurrent!=='function')
    throw new TypeError('Invalid CAPTCHA transport configuration');
  async function allowed(user){
    if(!numeric(user)||user===bot)return false;
    const self=await call('getChatMember',{chat_id:group,user_id:Number(bot)});
    return self?.kind==='ok'&&String(self.value?.user?.id)===bot&&self.value.user.is_bot===true&&
      self.value.status==='administrator'&&self.value.can_restrict_members===true;
  }
  async function member(user){const r=await call('getChatMember',{chat_id:group,user_id:Number(user)});return r?.kind==='ok'?r.value:null;}
  const validWork=w=>w?.group===group&&numeric(w.user)&&w.user!==bot&&Number.isSafeInteger(w.expires)&&
    typeof w.ref==='string'&&/^[a-z0-9-]{18,64}$/i.test(w.ref);
  return {
    async restrict(w){
      if(!validWork(w)||w.expires<clock()+35||w.expires>clock()+600||!await allowed(w.user))return {status:'blocked'};
      const state=await member(w.user);
      if(ownGuardRestriction(state,w))return {status:'review'}; // Ambiguous write is not proof of ownership.
      if(String(state?.user?.id)!==w.user||state.user.is_bot!==false||state.status!=='member'||!await stillCurrent(w)||w.expires<clock()+35)
        return {status:'blocked'};
      const result=await call('restrictChatMember',{chat_id:group,user_id:Number(w.user),use_independent_chat_permissions:true,
        permissions:perms(false),until_date:w.expires});
      return result?.kind==='ok'&&result.value===true&&ownGuardRestriction(await member(w.user),w)?
        {status:'confirmed',ref:w.ref,expires:w.expires}:{status:result?.kind==='rejected'?'blocked':'review'};
    },
    async restore(w){
      // Telegram does not support a compare-and-set. Only restore a confirmed Guard restriction,
      // and leave changed/near-expiry state alone so the finite restriction expires naturally.
      if(!validWork(w)||w.confirmed!==true||w.expires<clock()+35||!await allowed(w.user)||
         !ownGuardRestriction(await member(w.user),w)||!await stillCurrent(w))return {status:'blocked'};
      const result=await call('restrictChatMember',{chat_id:group,user_id:Number(w.user),use_independent_chat_permissions:true,
        permissions:perms(true)});
      const state=result?.kind==='ok'&&result.value===true?await member(w.user):null;
      return String(state?.user?.id)===w.user&&state.user.is_bot===false&&state.status==='member'?
        {status:'confirmed',ref:w.ref}:{status:result?.kind==='rejected'?'blocked':'review'};
    }
  };
}
