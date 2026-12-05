// SPDX-License-Identifier: GPL-3.0-only
import {DurableObject} from 'cloudflare:workers';
import {handleYabadaba} from './yabadaba-shadow.mjs';
import {YabadabaServiceLedger} from './yabadaba-ledger.mjs';
export class YabadabaObserver extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.ledger=new YabadabaServiceLedger(ctx.storage);}
  async observe(event,now){
    if(this.env.YABADABA_MODE!=='observe'||event.group!==this.env.YABADABA_GROUP_ID)
      throw new Error('Observer not configured for chat');
    this.ledger.observe(event,now);
  }
}
export default {fetch:(request,env)=>handleYabadaba(request,env)};
