import {DatabaseSync} from 'node:sqlite';
const h=/^0x[0-9a-f]{64}$/i, id=/^[0-9a-f]{32}$/i, u=/^[1-9][0-9]{0,77}$/;
const states=new Set(['submitted','submission-uncertain']);
export function openPaidClaimJournal(path,{dailyCapWei,now=Date.now}={}){
 if(!path||path===':memory:'||typeof dailyCapWei!=='bigint'||dailyCapWei<=0n||dailyCapWei>2n**256n-1n)
   throw Error('A durable journal and an explicit daily gas cap are required');
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS paid_claim_attempts(
  source_tx TEXT NOT NULL UNIQUE, quote_id TEXT NOT NULL UNIQUE, message_hash TEXT NOT NULL PRIMARY KEY,
  max_gas_wei TEXT NOT NULL, created INTEGER NOT NULL, state TEXT NOT NULL, destination_tx TEXT UNIQUE
 ) STRICT;`);
 const put=db.prepare("INSERT OR IGNORE INTO paid_claim_attempts VALUES (?,?,?,?,?,'reserved',NULL)");
 const funds=db.prepare('SELECT max_gas_wei FROM paid_claim_attempts WHERE created>=?');
 const unresolved=db.prepare("SELECT 1 FROM paid_claim_attempts WHERE state IN ('reserved','submission-uncertain') LIMIT 1");
 const finish=db.prepare("UPDATE paid_claim_attempts SET state=?,destination_tx=? WHERE message_hash=? AND state='reserved'");
 return {
   reserve({chainId,sourceHash,quoteId,messageHash,maximumCostWei}){
     if(chainId!==42161||!h.test(sourceHash)||!h.test(messageHash)||!id.test(quoteId)||!u.test(maximumCostWei))return false;
     const stamp=now(), end=stamp-86400000;
     if(!Number.isSafeInteger(stamp)||stamp<0)return false;
     db.exec('BEGIN IMMEDIATE');
     try {
       // Serializes nonce ownership and stops after a crash or ambiguous submission.
       const held=funds.all(end).reduce((sum,n)=>sum+BigInt(n.max_gas_wei),0n);
       const changes=!unresolved.get()&&held+BigInt(maximumCostWei)<=dailyCapWei&&
         put.run(sourceHash.toLowerCase(),quoteId.toLowerCase(),messageHash.toLowerCase(),maximumCostWei,stamp).changes;
       db.exec('COMMIT');return changes===1;
     }catch(e){db.exec('ROLLBACK');throw e;}
   },
   finish(messageHash,{state,txHash}){
     if(!h.test(messageHash)||!states.has(state)||(state==='submitted'?!h.test(txHash):txHash!==undefined))
       throw Error('Invalid claim outcome');
     if(finish.run(state,txHash?.toLowerCase()??null,messageHash.toLowerCase()).changes!==1)throw Error('Unknown or finalized reservation');
   },
   close(){db.close()},
 };
}
