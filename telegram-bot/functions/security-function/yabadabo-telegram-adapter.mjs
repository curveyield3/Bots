// SPDX-License-Identifier: GPL-3.0-only
import {makeModerationActionFixture} from './guard-moderation-actions.mjs';
import {extractFixtureEvidence} from './guard-evidence.mjs';
import {normalizeModeration} from './guard-moderation.mjs';

const actorId=s=>typeof s==='string'&&/^[1-9]\d{0,15}$/.test(s);
const groupId=s=>typeof s==='string'&&/^-100[1-9]\d{4,12}$/.test(s);
const rights=['can_send_messages','can_send_audios','can_send_documents','can_send_photos',
  'can_send_videos','can_send_video_notes','can_send_voice_notes','can_send_polls',
  'can_send_other_messages','can_add_web_page_previews','can_change_info','can_invite_users',
  'can_pin_messages','can_manage_topics'];
const locked=Object.fromEntries(rights.map(k=>[k,false]));
const methods=new Set(['getMe','getWebhookInfo','getChatMember','getChatAdministrators',
  'deleteMessage','restrictChatMember','banChatMember','sendMessage']);
export function telegramClient(token,http=fetch){
  if (!/^9246346321:[A-Za-z0-9_-]{25,100}$/.test(token??'')) return null;
  return async(method,body={})=>{
    if(!methods.has(method))throw new Error('Unapproved Telegram method');
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),4000);
    try {
      const r=await http('https://api.telegram.org/bot'+token+'/'+method,{
        method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),
        redirect:'manual',signal:controller.signal});
      if(r.status>=300&&r.status<400||r.status>=500)return {kind:'unknown'};
      const data=await r.json();
      if(r.ok&&data?.ok===true)return {kind:'ok',value:data.result};
      if(data?.ok===false&&data.error_code===r.status)return {kind:'rejected',code:r.status};
      return {kind:'unknown'};
    } catch {return {kind:'unknown'};} finally {clearTimeout(timer);}
  };
}
export function moderationTransport(call,{group,bot,clock}){
  const read=async user=>{
    if(!groupId(group)||!actorId(user)||!actorId(bot))return null;
    const response=await call('getChatMember',{chat_id:group,user_id:Number(user)});
    const row=response.kind==='ok'?response.value:null;
    return String(row?.user?.id)===user?row:null;
  };
  return {
    async readRole({group:g,user}){
      if(g!==group||user===bot)return null;
      const row=await read(user);
      if(!row||row.user.is_bot!==false)return null;
      return {group,user,role:row.status,at:clock()};
    },
    async apply(work){
      const {id,chat,action,actor,message,seconds}=work;
      const rejected={id,status:'rejected'};
      if(chat!==group||!actorId(actor)||!actorId(message)||actor===bot)return rejected;
      const self=await read(bot);
      const admin=self?.status==='administrator'&&self.user.is_bot===true;
      if(!admin)return rejected;
      let method,body={chat_id:group};
      if(action==='delete'&&self.can_delete_messages===true){
        method='deleteMessage';body.message_id=Number(message);
      } else if(action==='mute'&&self.can_restrict_members===true&&Number.isInteger(seconds)&&seconds>=60&&seconds<=86400){
        method='restrictChatMember';Object.assign(body,{user_id:Number(actor),permissions:locked,
          until_date:clock()+seconds,use_independent_chat_permissions:true});
      } else if(action==='ban'&&self.can_restrict_members===true){
        method='banChatMember';Object.assign(body,{user_id:Number(actor),revoke_messages:false});
      } else return rejected;
      const current=await read(actor);
      if(current?.user?.is_bot!==false||!(current.status==='member'||
        (action==='ban'&&work.reason==='repeat-mutes'&&current.status==='restricted'&&current.is_member===true)))return rejected;
      // A fresh durable revision check must run after the Telegram reads and immediately before sending.
      if(!await work.stillCurrent?.())return rejected;
      const response=await call(method,body);
      return response.kind==='ok'&&response.value===true?{id,status:'applied'}:
        response.kind==='rejected'?rejected:{id,status:'unconfirmed'};
    }
  };
}

export function liveModeration(store,{call,group,bot,clock,secret,policy,ledger}){
  const transport=moderationTransport(call,{group,bot,clock});
  const run=makeModerationActionFixture(store,{clock,transport,ledger,beforeApply:(work,event,target,now)=>
    !!store.currentModerationProposal(event,now)&&(!target||store.isCurrentFloodTarget(event,target,now))});
  return async update=>{
    const now=clock();
    const event=await normalizeModeration(update,group,now,secret);
    if(!event)return [];
    // Observe all in-scope revisions before remote checks, including edits.
    if(!store.observeModeration(event,null,now,true))return [];
    const role=await transport.readRole({group,user:event.user});
    if(role?.role!=='member')return [];
    const out=await extractFixtureEvidence(update,group,now,secret,{
      role:{...event,value:role.role,observedAt:role.at},policy,officialRoleChecks:true});
    const plan=store.attachLiveEvidence(event,out.evidence,clock());
    if(!plan)return [];
    return run(event);
  };
}
