import {evaluateModeration} from './guard-moderation.mjs';
// SPDX-License-Identifier: GPL-3.0-only
import {transition} from './captcha.mjs';
import {assistedTransition} from './guard-admin-help.mjs';
const MAX_AGE=86_400;
const KEEP=2*MAX_AGE, LEASE_SECONDS=30, MAX_ATTEMPTS=6;
export class GuardStore {
  constructor(storage) {
    this.storage=storage;this.sql=storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS receipt (id TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
    this.sql.exec("CREATE TABLE IF NOT EXISTS work (id TEXT PRIMARY KEY, due INTEGER NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'queued')");
    this.sql.exec('CREATE INDEX IF NOT EXISTS work_due ON work(state,due,id)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS challenge (token TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    const extend=(table,columns)=>{
      const have=new Set(this.sql.exec('PRAGMA table_info('+table+')').toArray().map(x=>x.name));
      for(const [name,type] of columns)if(!have.has(name))this.sql.exec('ALTER TABLE '+table+' ADD COLUMN '+name+' '+type);
    };
    extend('work',[['created','INTEGER'],['lane','TEXT'],['lease','TEXT'],['attempts','INTEGER NOT NULL DEFAULT 0']]);
    extend('challenge',[['expires','INTEGER'],['group_id','TEXT'],['user_id','TEXT'],['joined','INTEGER']]);
    this.sql.exec("UPDATE work SET created=due WHERE created IS NULL");
    this.sql.exec("UPDATE work SET lane=CASE WHEN id LIKE 'telegram:%' THEN 'flow' WHEN id LIKE 'expire:%' THEN 'expiry' WHEN id LIKE 'action:%:delete-message:%' THEN 'cleanup' WHEN id LIKE 'action:%:restore-owned-restriction:%' OR id LIKE 'action:%:remove-with-rejoin:%' THEN 'member' ELSE 'held' END WHERE lane IS NULL");
    this.sql.exec("UPDATE challenge SET expires=CAST(json_extract(payload,'$.expiresAt') AS INTEGER)+? WHERE expires IS NULL",KEEP);
    this.sql.exec('CREATE INDEX IF NOT EXISTS guard_runnable ON work(lane,state,due,id)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS guard_work_age ON work(created)');
    this.sql.exec("UPDATE work SET lane='member' WHERE lane='held' AND (id LIKE 'action:%:restore-owned-restriction:%' OR id LIKE 'action:%:remove-with-rejoin:%')");
    this.sql.exec("UPDATE work SET lane='flow' WHERE lane='held' AND id LIKE 'telegram:%'");
    this.sql.exec('CREATE INDEX IF NOT EXISTS guard_challenge_member ON challenge(group_id,user_id,joined DESC)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS guard_challenge_age ON challenge(expires)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS guard_receipt_age ON receipt(expires)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS moderation_observation (id TEXT PRIMARY KEY, expires INTEGER NOT NULL, plan TEXT NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS guard_mod_age ON moderation_observation(expires)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS moderation_flood (id TEXT PRIMARY KEY, expires INTEGER NOT NULL, snapshot TEXT NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS guard_flood_age ON moderation_flood(expires)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS moderation_head (id TEXT PRIMARY KEY, occurred INTEGER NOT NULL, edited INTEGER NOT NULL, update_id INTEGER NOT NULL, expires INTEGER NOT NULL)');
    extend('moderation_head',[['revision','TEXT'],['fingerprint','TEXT']]);
    this.sql.exec('CREATE INDEX IF NOT EXISTS guard_head_age ON moderation_head(expires)');
  }
  #add(id,due,payload) {
    const lane=payload.type==='telegram-update'?'flow':payload.type==='expiry'?'expiry':payload.job?.action==='delete-message'?'cleanup':
      ['restore-owned-restriction','remove-with-rejoin'].includes(payload.job?.action)?'member':'held';
    this.sql.exec('INSERT OR IGNORE INTO work (id,due,payload,created,lane) VALUES (?,?,?,?,?)',id,due,JSON.stringify(payload),due,lane);
  }
  ingest(event,now) {
    return this.storage.transactionSync(()=>{
      if(this.sql.exec('SELECT id FROM receipt WHERE id=?',event.id).toArray().length)return false;
      this.sql.exec('INSERT INTO receipt VALUES (?,?)',event.id,now+2*MAX_AGE);
      this.#add('telegram:'+event.id,now,{type:'telegram-update',event});
      return true;
    });
  }
  enroll(state) {
    return this.storage.transactionSync(()=>{
      const result=this.sql.exec('INSERT OR IGNORE INTO challenge (token,payload,expires,group_id,user_id,joined) VALUES (?,?,?,?,?,?)',state.token,JSON.stringify(state),state.expiresAt+KEEP,state.group,state.user,state.joinedAt??state.startedAt);
      if(result.rowsWritten!==1)return false;
      this.#add('expire:'+state.token,state.expiresAt,{type:'expiry',event:{
        token:state.token,group:state.group,user:state.user,kind:'expire',now:state.expiresAt}});
      return true;
    });
  }
  observeModeration(event,evidence,now,defer=false) {
    if(event?.kind!=='moderation-message'||!Number.isSafeInteger(now)||!Number.isSafeInteger(event.occurredAt)||
       event.occurredAt<=now-300||event.occurredAt>now+30||!Number.isSafeInteger(Number(event.id))||
       Number(event.id)<=0)return null;
    return this.storage.transactionSync(()=>{
      const incident=[event.group,event.user,event.message].join(':');
      const id=[incident,event.revision].join(':');
      const ordinal=Number(event.id), edited=Number(event.edited);
      const head=this.sql.exec('SELECT occurred,edited,update_id,revision FROM moderation_head WHERE id=? AND expires>?',
        incident,now).toArray()[0];
      if(head&&(head.edited>edited||head.occurred>event.occurredAt||
        (head.occurred===event.occurredAt&&head.edited===edited&&head.update_id>=ordinal)))return null;
      if(this.sql.exec('SELECT id FROM moderation_observation WHERE id=?',id).toArray().length)return null;
      this.sql.exec('INSERT OR REPLACE INTO moderation_head (id,occurred,edited,update_id,expires,revision,fingerprint) VALUES (?,?,?,?,?,?,?)',
        incident,event.occurredAt,edited,ordinal,now+KEEP,event.revision,event.fingerprint);
      if(defer)return true;
      return this.#recordModeration(event,evidence,now,id,incident);
    });
  }
  attachLiveEvidence(event,evidence,now) {
    if(!evidence||event?.occurredAt<=now-60||event?.occurredAt>now)return null;
    return this.storage.transactionSync(()=>{
      const incident=[event.group,event.user,event.message].join(':');
      const id=[incident,event.revision].join(':');
      const head=this.sql.exec('SELECT revision,update_id FROM moderation_head WHERE id=? AND expires>?',incident,now).toArray()[0];
      if(head?.revision!==event.revision||head.update_id!==Number(event.id)||
         this.sql.exec('SELECT id FROM moderation_observation WHERE id=?',id).toArray().length)return null;
      return this.#recordModeration(event,evidence,now,id,incident);
    });
  }
  #recordModeration(event,evidence,now,id,incident) {
      const key=[event.group,event.user,event.fingerprint].join(':');
      const row=this.sql.exec('SELECT snapshot FROM moderation_flood WHERE id=? AND expires>?',key,now).toArray()[0];
      const verdict=evaluateModeration(event,evidence,row?JSON.parse(row.snapshot):null,now);
      if(verdict.flood)this.sql.exec('INSERT OR REPLACE INTO moderation_flood VALUES (?,?,?)',
        key,Math.max(now,event.occurredAt)+15,JSON.stringify(verdict.flood));
      const {actions,reason,muteSeconds,messages}=verdict;
      const floodTargets=reason==='repeat-flood'&&Array.isArray(messages)?messages.flatMap(message=>{
        const peer=this.sql.exec('SELECT occurred,edited,update_id,revision,fingerprint FROM moderation_head WHERE id=? AND expires>?',
          [event.group,event.user,message].join(':'),now).toArray()[0];
        if(!peer||peer.edited!==0||!peer.revision||peer.fingerprint!==event.fingerprint||
           peer.occurred<=event.occurredAt-15||peer.occurred>event.occurredAt)return [];
        return [{message,revision:peer.revision,ordinal:peer.update_id}];
      }):undefined;
      const plan={incident,actions,reason,muteSeconds,messages,floodTargets,
        mode:'fixture-proposal-only'};
      this.sql.exec('INSERT INTO moderation_observation VALUES (?,?,?)',id,now+KEEP,JSON.stringify(plan));
      return plan;
  }
  currentModerationProposal(event,now) {
    if(event?.kind!=='moderation-message'||!Number.isSafeInteger(now)||!Number.isSafeInteger(event.occurredAt)||
       event.occurredAt>now||event.occurredAt<=now-60)return null;
    const incident=[event.group,event.user,event.message].join(':');
    const head=this.sql.exec('SELECT occurred,edited,update_id FROM moderation_head WHERE id=? AND expires>?',
      incident,now).toArray()[0];
    if(!head||head.occurred!==event.occurredAt||head.edited!==Number(event.edited)||
       head.update_id!==Number(event.id)||(head.revision&&head.revision!==event.revision))return null;
    const row=this.sql.exec('SELECT plan FROM moderation_observation WHERE id=? AND expires>?',
      [incident,event.revision].join(':'),now).toArray()[0];
    return row?JSON.parse(row.plan):null;
  }
  isCurrentFloodTarget(event,target,now) {
    if(!target||!/^[1-9]\d{0,15}$/.test(target.message??''))return false;
    const row=this.sql.exec('SELECT occurred,edited,update_id,revision,fingerprint FROM moderation_head WHERE id=? AND expires>?',
      [event.group,event.user,target.message].join(':'),now).toArray()[0];
    return !!row&&row.edited===0&&row.update_id===target.ordinal&&row.revision===target.revision&&
      row.fingerprint===event.fingerprint&&row.occurred>event.occurredAt-15&&row.occurred<=event.occurredAt;
  }
  memberChallenge(group,user) {
    const row=this.sql.exec('SELECT payload FROM challenge WHERE group_id=? AND user_id=? ORDER BY joined DESC,rowid DESC LIMIT 1',
      group,user).toArray()[0];
    return row?JSON.parse(row.payload):null;
  }
  apply(event,eventId) {
    return this.#apply(event,eventId,false);
  }
  applyAssistance(event,eventId,trustedReceipt) {
    if(!['help-request','help-approve'].includes(event?.kind)||
       typeof eventId!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(eventId))return 'ignored';
    return this.#apply(event,'assist:'+event.token+':'+eventId,true,trustedReceipt);
  }
  #apply(event,eventId,assisted,receiptAuthority) {
    return this.storage.transactionSync(()=>{
      // Key generated by the trusted executor, never taken from Telegram callback text.
      const receipt='transition:'+eventId;
      if(this.sql.exec('SELECT id FROM receipt WHERE id=?',receipt).toArray().length)return 'duplicate';
      const row=this.sql.exec('SELECT payload FROM challenge WHERE token=?',event.token).toArray()[0];
      if(!row)return 'missing';
      const previous=JSON.parse(row.payload);
      if(assisted&&this.memberChallenge(previous.group,previous.user)?.token!==previous.token)return 'ignored';
      const out=assisted?assistedTransition(previous,event,receiptAuthority):transition(previous,event);
      if(out.state===previous&&out.jobs.length===0)return 'ignored';
      this.sql.exec('INSERT INTO receipt VALUES (?,?)',receipt,event.now+2*MAX_AGE);
      return this.#commitChallenge(previous,out,event.now);
    });
  }
  // Only the offline adapter calls this with state produced by the image verifier.
  commitImageFixture(previous,out,now) {
    if(!previous?.token||!out?.state||!Array.isArray(out.jobs)||!Number.isSafeInteger(now)||
       previous.status!=='pending'||now<previous.startedAt||now>=previous.expiresAt||
       ['token','group','user','joinId','startedAt','expiresAt'].some(k=>previous[k]!==out.state[k]))
      return 'ignored';
    return this.storage.transactionSync(()=>{
      const current=this.memberChallenge(previous.group,previous.user);
      if(!current||JSON.stringify(current)!==JSON.stringify(previous))return 'conflict';
      if(out.state===previous&&out.jobs.length===0)return 'ignored';
      return this.#commitChallenge(previous,out,now);
    });
  }
  #commitChallenge(previous,out,now) {
    if(out.state.status!=='pending'&&out.state!==previous){
      delete out.state.puzzle;
      delete out.state.image;
      delete out.state.helpRequestedAt;
    }
    this.sql.exec('UPDATE challenge SET payload=? WHERE token=?',JSON.stringify(out.state),previous.token);
    for(const job of out.jobs)this.#add('action:'+job.id,now,{type:'telegram-action',job});
    if(out.state.status!=='pending')this.done('expire:'+previous.token);
    return out.state.status;
  }
  pending(now,limit=25) {
    const n=Number.isInteger(limit)?Math.min(100,Math.max(1,limit)):25;
    return this.sql.exec("SELECT id,due,payload FROM work WHERE state='queued' AND due<=? ORDER BY due,id LIMIT ?",now,n)
      .toArray().map(x=>({...x,payload:JSON.parse(x.payload)}));
  }
  done(id) {
    this.sql.exec("UPDATE work SET state='done',lease=NULL,payload='{}' WHERE id=?",id);
  }
  #scope(cleanup,flow,member) {
    return "lane IN ('expiry'"+(cleanup?",'cleanup'":"")+(flow?",'flow'":"")+(member?",'member'":"")+")";
  }
  claim(now,cleanup=false,flow=false,member=false) {
    return this.storage.transactionSync(()=>{
      const filter=this.#scope(cleanup,flow,member);
      // A process may have stopped after leasing but before recording the result.
      // Only expiry and idempotent deletes are claimable by this runner.
      this.sql.exec("UPDATE work SET state='blocked',lease=NULL,payload='{}' WHERE "+filter+
                    " AND state IN ('queued','leased') AND due<=? AND attempts>=?",now,MAX_ATTEMPTS);
      const row=this.sql.exec("SELECT id,payload,attempts FROM work WHERE "+filter+
        " AND state IN ('queued','leased') AND due<=? ORDER BY due,id LIMIT 1",now).toArray()[0];
      if(!row)return null;
      const lease=crypto.randomUUID();
      this.sql.exec("UPDATE work SET state='leased',lease=?,due=?,attempts=attempts+1 WHERE id=?",lease,now+LEASE_SECONDS,row.id);
      return {...row,lease,payload:JSON.parse(row.payload)};
    });
  }
  settle(id,lease,now,result,onDone) {
    return this.storage.transactionSync(()=>{
      const row=this.sql.exec("SELECT attempts,created,payload FROM work WHERE id=? AND lease=? AND state='leased' AND due>?",id,lease,now).toArray()[0];
      if(!row)return false;
      if(result?.kind==='done'){
        onDone?.(JSON.parse(row.payload),now);
        this.done(id);
      }
      else if(result?.kind==='retry'&&row.attempts<MAX_ATTEMPTS) {
        const requested=result.afterSeconds;
        const wait=Math.max(2**row.attempts,Number.isSafeInteger(requested)&&requested>0?requested:0);
        const due=now+wait;
        if(Number.isSafeInteger(due)&&due<row.created+KEEP)
          this.sql.exec("UPDATE work SET state='queued',lease=NULL,due=? WHERE id=?",due,id);
        else this.sql.exec("UPDATE work SET state='blocked',lease=NULL,payload='{}' WHERE id=?",id);
      } else this.sql.exec("UPDATE work SET state='blocked',lease=NULL,payload='{}' WHERE id=?",id);
      return true;
    });
  }
  prune(now) {
    this.storage.transactionSync(()=>{
      this.sql.exec('DELETE FROM receipt WHERE expires<=?',now);
      this.sql.exec('DELETE FROM challenge WHERE expires<=?',now);
      this.sql.exec('DELETE FROM moderation_observation WHERE expires<=?',now);
      this.sql.exec('DELETE FROM moderation_flood WHERE expires<=?',now);
      this.sql.exec('DELETE FROM moderation_head WHERE expires<=?',now);
      this.sql.exec("DELETE FROM work WHERE created<=? AND (state!='leased' OR due<=?)",now-KEEP,now);
    });
  }
  nextWake(cleanup=false,flow=false,member=false) {
    const r=this.sql.exec("SELECT MIN(value) AS next FROM ("+
      "SELECT MIN(due) AS value FROM work WHERE "+this.#scope(cleanup,flow,member)+" AND state IN ('queued','leased') "+
      "UNION ALL SELECT MIN(CASE WHEN state='leased' THEN MAX(created+?,due) ELSE created+? END) FROM work "+
      "UNION ALL SELECT MIN(expires) FROM receipt UNION ALL SELECT MIN(expires) FROM challenge "+
      "UNION ALL SELECT MIN(expires) FROM moderation_observation UNION ALL SELECT MIN(expires) FROM moderation_flood UNION ALL SELECT MIN(expires) FROM moderation_head)",KEEP,KEEP).toArray()[0];
    return r?.next??null;
  }
}
