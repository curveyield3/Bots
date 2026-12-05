// SPDX-License-Identifier: GPL-3.0-only
import {DurableObject} from 'cloudflare:workers';
import {GuardStore} from './guard-store.mjs';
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
  async alarm() {
    const transport=this.#enabledFixture()?makeCleanupTransport(async(method,body,signal)=>{
      // Deliberately a test service binding, never the public Telegram API.
      const r=await this.env.GUARD_TEST_TRANSPORT.fetch('https://guard-fixture.invalid/telegram',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method,...body}),signal});
      if(!r.ok&&r.status!==429)return {error_code:r.status};
      return r.json();
    }):undefined;
    await runGuardAlarm(this.guardStore,{
      group:this.env.GUARD_GROUP_ID, clock:()=>Math.floor(Date.now()/1000),transport});
    await this.#arm(this.guardStore.nextWake(!!transport));
  }
  async ingest(event,now) {
    if(event.group!==this.env.GUARD_GROUP_ID)throw new Error('Group not configured');
    const accepted=this.guardStore.ingest(event,now);
    await this.#arm(this.guardStore.nextWake(this.#enabledFixture()));
    return accepted;
  }
}
export default {fetch:(request,env)=>handleTelegram(request,env)};
