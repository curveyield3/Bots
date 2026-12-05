import {monitorOpsObject,operatorContext} from './operator-telegram.js';
import {canProposeMonitorOperation} from './operator-policy.js';
import {proposeDiagnostic,approveDiagnostic,readDiagnosticAudit} from './operator-approvals.js';
import {reserveMonitorDigest} from './monitor-digest-delivery.js';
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
  async reserveMonitorDigest(updateId){
    if(this.ctx.id.name!==heartbeatObject)return false;
    return this.ctx.storage.transactionSync(()=>reserveMonitorDigest(this.ctx.storage.sql,updateId));
  }
  async runPrivateMonitorDiagnostic(command){
    if(this.ctx.id.name!==monitorOpsObject)return null;
    const caller=operatorContext(command,this.env);
    if(!caller||!canProposeMonitorOperation(caller))return null;
    if(command.op==='verify-monitor')return {receipt:await proposeDiagnostic(this.ctx.storage,caller)};
    if(command.op==='approve')return {receipt:await approveDiagnostic(this.ctx.storage,caller,command.id,
      ()=>this.env.TELEGRAM_CHAT_STATE.getByName(heartbeatObject).readMonitorIncidents())};
    if(command.op==='audit')return {audit:await readDiagnosticAudit(this.ctx.storage,caller)};
    if(command.op==='help')return {help:true};
    return null;
  }
  async readMonitorIncidents(){
    if(this.ctx.id.name!==heartbeatObject)return null;
    return readIncidentLedger(this.ctx.storage);
  }
  async setMonitorHeartbeat(enabled){
    if(this.ctx.id.name!==heartbeatObject||typeof enabled!=='boolean')return null;
    return this.ctx.blockConcurrencyWhile(()=>setHeartbeatAlarm(this.ctx.storage,enabled));
  }
}
