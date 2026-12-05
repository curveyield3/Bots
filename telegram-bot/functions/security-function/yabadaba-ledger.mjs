// SPDX-License-Identifier: GPL-3.0-only
const kinds=['bot-member','bot-administrator','bot-left','bot-kicked','bot-restricted','human-join-service','human-leave-service'];
export class YabadabaServiceLedger {
  constructor(storage){
    this.storage=storage;this.sql=storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS service_receipt (id TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS service_receipt_age ON service_receipt(expires)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS service_counter (kind TEXT PRIMARY KEY, total INTEGER NOT NULL)');
  }
  observe(event,now){
    if(!Number.isSafeInteger(now)||!kinds.includes(event?.kind)||!/^[1-9]\d{0,15}$/.test(event.id))return false;
    return this.storage.transactionSync(()=>{
      this.sql.exec('DELETE FROM service_receipt WHERE expires<=?',now);
      const add=this.sql.exec('INSERT OR IGNORE INTO service_receipt VALUES (?,?)',event.id,now+86400);
      if(add.rowsWritten!==1)return false;
      this.sql.exec('INSERT INTO service_counter VALUES (?,1) ON CONFLICT(kind) DO UPDATE SET total=total+1',event.kind);
      return true;
    });
  }
}
