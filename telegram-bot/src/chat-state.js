import {reservePublicSlot} from './public-qa.js';
import {reserveAmbientSlot} from './ambient-relevance.js';
import {DurableObject} from 'cloudflare:workers';
import {createRecentWindow,recentWindowRetentionMs} from './recent-window.js';
export class TelegramChatState extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.window=createRecentWindow(ctx.storage.sql);
  }
  async reservePublicQuery(){
    return this.ctx.storage.transactionSync(()=>reservePublicSlot(this.ctx.storage.sql));
  }
  async reserveAmbientResponse(){
    return this.ctx.storage.transactionSync(()=>reserveAmbientSlot(this.ctx.storage.sql));
  }
  async recent(){return this.window.list();}
  async addTurn(user,assistant){
    this.window.append(user,assistant);
    const oldest=this.window.purge();
    if(oldest!==null)await this.ctx.storage.setAlarm(oldest+recentWindowRetentionMs);
    return true;
  }
  async alarm(){
    const oldest=this.window.purge();
    if(oldest!==null)await this.ctx.storage.setAlarm(oldest+recentWindowRetentionMs);
  }
}
