// SPDX-License-Identifier: GPL-3.0-only
import {DurableObject} from 'cloudflare:workers';
import {GuardStore} from './guard-store.mjs';
import {makeFixtureMemberAction} from './guard-member.mjs';
import {makeFixtureFlow} from './guard-flow.mjs';
import {runGuardAlarm,makeCleanupTransport} from './guard-cleanup.mjs';
import {handleTelegram} from './telegram-ingress.mjs';

export class GuardChat extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    this.guardStore=new GuardStore(ctx.storage);
  }
  #enabledFixture() {
    return this.env.GUARD_INGRESS==='shadow' && this.env.GUARD_CLEANUP_FIXTURE==='enabled' &&
      typeof this.env.GUARD_TEST_TRANSPORT?.fetch==='function';
  }
  async #arm(next) {
    if(next===null)await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.max(Date.now()+100,next*1000));
  }
  #hasFlow() {return this.#enabledFixture() && /^[A-Za-z0-9_]{5,32}$/.test(this.env.GUARD_FIXTURE_BOT??'');}
  #hasMemberActions() {return this.#hasFlow()&&this.env.GUARD_MEMBER_FIXTURE==='enabled';}
  async alarm() {
    const transport=this.#enabledFixture()?makeCleanupTransport(async(method,body,signal)=>{
      // Deliberately a test service binding, never the public Telegram API.
      const r=await this.env.GUARD_TEST_TRANSPORT.fetch('https://guard-fixture.invalid/telegram',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method,...body}),signal});
      if(!r.ok&&r.status!==429)return {error_code:r.status};
      return r.json();
    }):undefined;
    const clock=()=>Math.floor(Date.now()/1000);
    const group=this.env.GUARD_GROUP_ID;
    const fixtureCall=async(method,body,key,signal)=>{
        const r=await this.env.GUARD_TEST_TRANSPORT.fetch('https://guard-fixture.invalid/flow',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method,body,key}),signal});
        if(!r.ok&&r.status!==429)return {error_code:r.status};
        return r.json();
    };
    const captchaFlow=this.#hasFlow()?makeFixtureFlow(this.guardStore,{group,clock,botName:this.env.GUARD_FIXTURE_BOT,call:fixtureCall}):undefined;
    const flow=captchaFlow?async event=>{
      if(event.kind!=='moderation-message')return captchaFlow(event);
      if(this.env.GUARD_MODERATION_FIXTURE!=='enabled'||event.group!==group)return {kind:'blocked'};
      const response=await fixtureCall('fixtureModerationEvidence',event,'evidence:'+event.id,AbortSignal.timeout(4000));
      if(response?.ok!==true){
        if(response?.error_code===429)return {kind:'retry',afterSeconds:response.parameters?.retry_after};
        return {kind:!response?.error_code||response.error_code>=500?'retry':'blocked'};
      }
      this.guardStore.observeModeration(event,response.evidence,clock());
      return {kind:'done'};
    }:undefined;
    const member=this.#hasMemberActions()?makeFixtureMemberAction(this.guardStore,{group,clock,call:fixtureCall}):undefined;
    await runGuardAlarm(this.guardStore,{group,clock,transport,flow,member});
    await this.#arm(this.guardStore.nextWake(!!transport,!!flow,!!member));
  }
  async ingest(event,now) {
    if(event.group!==this.env.GUARD_GROUP_ID)throw new Error('Group not configured');
    const accepted=this.guardStore.ingest(event,now);
    await this.#arm(this.guardStore.nextWake(this.#enabledFixture(),this.#hasFlow(),this.#hasMemberActions()));
    return accepted;
  }
}
export default {fetch:(request,env)=>handleTelegram(request,env)};
