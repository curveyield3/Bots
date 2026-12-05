// SPDX-License-Identifier: GPL-3.0-only
// SQLite receipts for the isolated mock fixture, not a Telegram action adapter.
import {muteTotals} from './policy.mjs';
const retention=31*86_400;
const statuses=['applied','rejected','unconfirmed'];
export class ModerationFixtureLedger {
  constructor(storage){
    this.storage=storage;
    this.sql=storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS guard_action_receipt (id TEXT PRIMARY KEY, chat TEXT NOT NULL, actor TEXT NOT NULL, status TEXT NOT NULL, expires INTEGER NOT NULL, payload TEXT NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS guard_action_scope ON guard_action_receipt(chat,actor,status)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS guard_action_expiry ON guard_action_receipt(expires)');
  }
  get(id){
    const row=this.sql.exec('SELECT payload FROM guard_action_receipt WHERE id=?',id).toArray()[0];
    return row?JSON.parse(row.payload):null;
  }
  claim(work,now){
    const row={...work,status:'pending'};
    return this.sql.exec('INSERT OR IGNORE INTO guard_action_receipt VALUES (?,?,?,?,?,?)',
      row.id,row.chat,row.actor,row.status,now+retention,JSON.stringify(row)).rowsWritten===1;
  }
  settle(id,status,now){
    if(!statuses.includes(status))return null;
    return this.storage.transactionSync(()=>{
      const row=this.get(id);
      if(row?.status!=='pending')return null;
      row.status=status;
      if(status==='applied'&&row.action==='mute'){
        row.kind='disciplinary-mute';
        row.appliedAt=now;
      }
      this.sql.exec('UPDATE guard_action_receipt SET status=?, expires=?, payload=? WHERE id=?',
        status,now+retention,JSON.stringify(row),id);
      return row;
    });
  }
  overturn(id,{chat,actor}){
    return this.storage.transactionSync(()=>{
      const row=this.get(id);
      if(!row||row.chat!==chat||row.actor!==actor||row.status!=='applied'||row.kind!=='disciplinary-mute')return false;
      row.status='overturned';
      this.sql.exec('UPDATE guard_action_receipt SET status=?, payload=? WHERE id=?',row.status,JSON.stringify(row),id);
      return true;
    });
  }
  escalationEligible(muteId,{chat,actor,now}){
    const row=this.get(muteId);
    if(row?.status!=='applied'||row.kind!=='disciplinary-mute'||row.chat!==chat||row.actor!==actor)return false;
    const applied=this.sql.exec("SELECT payload FROM guard_action_receipt WHERE chat=? AND actor=? AND status='applied' AND expires>?",
      chat,actor,now).toArray().map(x=>JSON.parse(x.payload));
    return muteTotals(applied,{chat,actor,now}).ban;
  }
  prune(now){
    // The retention outlives the 30-day disciplinary window and the proposal's one-minute lifetime.
    return this.sql.exec('DELETE FROM guard_action_receipt WHERE expires<=?',now).rowsWritten;
  }
}
