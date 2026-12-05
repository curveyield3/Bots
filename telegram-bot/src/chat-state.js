import {reservePublicSlot} from './public-qa.js';
import {reserveAmbientSlot} from './ambient-relevance.js';
import {DurableObject} from 'cloudflare:workers';
import {createRecentWindow,recentWindowRetentionMs} from './recent-window.js';
import {heartbeatObject,setHeartbeatAlarm,runHeartbeatAlarm} from './scheduled-heartbeat.js';
import {sampleFrontendAlarm} from './frontend-monitor.js';
import {sampleFraxtalRpcAlarm} from './rpc-monitor.js';
import {sampleFraxtalMarketsAlarm} from './markets-config-monitor.js';
import {sampleBoostHubMarketAlarm} from './boosthub-market-monitor.js';
import {collectIncidentSamples,readIncidentLedger} from './monitor-incidents.js';
import {opsObject,requestMonitorOperation,approveMonitorOperation,readMonitorOpsAudit} from './monitor-ops.js';
import {modelBudgetObject,reserveModelBudget,modelBudgetSnapshot} from './model-router.js';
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
    if(this.ctx.id.name===heartbeatObject){
      const now=Date.now();
      if(await runHeartbeatAlarm(this.ctx.storage,now)){
        await Promise.allSettled([sampleFrontendAlarm(this.ctx.storage,now),sampleFraxtalRpcAlarm(this.ctx.storage,now)]);
        await Promise.allSettled([sampleFraxtalMarketsAlarm(this.ctx.storage,now),sampleBoostHubMarketAlarm(this.ctx.storage,now)]);
        await collectIncidentSamples(this.ctx.storage,now);
      }
      return;
    }
    const oldest=this.window.purge();
    if(oldest!==null)await this.ctx.storage.setAlarm(oldest+recentWindowRetentionMs);
  }
  async reserveModelUsage(reservation){return this.ctx.id.name===modelBudgetObject&&this.env.TELEGRAM_MODEL_BUDGET==='1'?reserveModelBudget(this.ctx.storage,reservation):false;}
  async readModelBudget(){return this.ctx.id.name===modelBudgetObject?modelBudgetSnapshot(this.ctx.storage):null;}
  canRunOps(actor){return this.ctx.id.name===opsObject&&this.env.TELEGRAM_OPS_ENABLED==='1'&&Number.isSafeInteger(actor)&&actor>0&&String(actor)===this.env.OPS_ADMIN_TELEGRAM_ID;}
  async requestOperatorDiagnostic(actor){
    return this.canRunOps(actor)?requestMonitorOperation(this.ctx.storage,actor):{status:'denied'};
  }
  async approveOperatorDiagnostic(actor,id){
    return this.canRunOps(actor)?approveMonitorOperation(this.ctx.storage,actor,id,()=>this.env.TELEGRAM_CHAT_STATE.getByName(heartbeatObject).readMonitorIncidents()):{status:'denied'};
  }
  async readOperatorAudit(actor){return this.canRunOps(actor)?readMonitorOpsAudit(this.ctx.storage,actor):[];}
  async readMonitorIncidents(){
    if(this.ctx.id.name!==heartbeatObject)return null;
    return readIncidentLedger(this.ctx.storage);
  }
  async setMonitorHeartbeat(enabled){
    if(this.ctx.id.name!==heartbeatObject||typeof enabled!=='boolean')return null;
    return this.ctx.blockConcurrencyWhile(()=>setHeartbeatAlarm(this.ctx.storage,enabled));
  }
}
