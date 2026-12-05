// SPDX-License-Identifier: GPL-3.0-only
import {DurableObject} from 'cloudflare:workers';
import {GuardStore} from './guard-store.mjs';
import {handleTelegram} from './telegram-ingress.mjs';

export class GuardChat extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    this.guardStore=new GuardStore(ctx.storage);
  }
  ingest(event,now) {
    if(event.group!==this.env.GUARD_GROUP_ID)throw new Error('Group not configured');
    return this.guardStore.ingest(event,now);
  }
}
export default {fetch:(request,env)=>handleTelegram(request,env)};
