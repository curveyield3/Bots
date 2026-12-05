import {DatabaseSync} from 'node:sqlite';
import {sealOfflineQuote,verifyOfflineQuote} from './quote-envelope.mjs';
import {nativeCydWithdrawPolicy as policy} from './paid-cyd-source.mjs';
const id=/^[0-9a-f]{32}$/i, hash=/^0x[0-9a-f]{64}$/i;
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
export function openNativeCydQuoteQueue(path,{keys,maximumFeeWei,now=()=>Math.floor(Date.now()/1000)}={}){
 if(typeof path!=='string'||!path||path===':memory:'||!(keys instanceof Map)||
 !/^[1-9][0-9]{0,76}$/.test(maximumFeeWei??''))throw Error('A durable store and explicit ceiling are required');
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS native_cyd_issued_quotes(
 quote_id TEXT PRIMARY KEY, envelope TEXT NOT NULL, expires INTEGER NOT NULL, source_hash TEXT UNIQUE, queued INTEGER,
 state TEXT NOT NULL CHECK(state IN('issued','queued','closed'))
 ) STRICT;`);
 const insert=db.prepare("INSERT INTO native_cyd_issued_quotes VALUES (?,?,?,NULL,NULL,'issued')");
 const get=db.prepare('SELECT * FROM native_cyd_issued_quotes WHERE quote_id=?');
 const queue=db.prepare("UPDATE OR IGNORE native_cyd_issued_quotes SET source_hash=?,queued=?,state='queued' WHERE quote_id=? AND state='issued'");
 const pending=db.prepare("SELECT quote_id,source_hash FROM native_cyd_issued_quotes WHERE state='queued' AND quote_id>? ORDER BY quote_id LIMIT ?");
 const closeJob=db.prepare("UPDATE native_cyd_issued_quotes SET state='closed' WHERE quote_id=? AND source_hash=? AND state='queued'");
 const expired=db.prepare("DELETE FROM native_cyd_issued_quotes WHERE quote_id IN (SELECT quote_id FROM native_cyd_issued_quotes WHERE state='issued' AND expires<? LIMIT ?)");
 function parsed(row){return JSON.parse(row.envelope);}
 const route={...policy,maxFeeWei:maximumFeeWei};
 return {
  issue(quote,keyId){
   const stamp=now();
   if(quote?.issuedAt!==stamp||quote.expiresAt>stamp+300)throw Error('Invalid issue window');
   const env=sealOfflineQuote(quote,keyId,keys.get(keyId));
   if(!verifyOfflineQuote(env,{route,keys,sourceInclusionTime:stamp}))throw Error('Quote not admitted for the native withdrawal route');
   insert.run(quote.quoteId,JSON.stringify(env),quote.expiresAt);
   return {quoteId:quote.quoteId,expiresAt:quote.expiresAt};
  },
  // Admission time is the canonical source block timestamp, not when a browser reports a batch.
  // The service must derive this receipt and block itself before associating a queue entry.
  attachSource({quoteId,sourceHash,sourceInclusionTime}){
   if(!id.test(quoteId??'')||!hash.test(sourceHash??''))return false;
   const row=get.get(quoteId.toLowerCase());
   if(!row||!verifyOfflineQuote(parsed(row),{route,keys,sourceInclusionTime}))return false;
   if(row.state!=='issued')return eq(row.source_hash,sourceHash);
   return queue.run(sourceHash.toLowerCase(),now(),quoteId.toLowerCase()).changes===1;
  },
  readVerified({quoteId,sourceHash,sourceInclusionTime}){
   if(!id.test(quoteId??'')||!hash.test(sourceHash??''))return null;
   const row=get.get(quoteId.toLowerCase());
   if(!row||row.state!=='queued'||!eq(row.source_hash,sourceHash))return null;
   const storedEnvelope=parsed(row);
   return verifyOfflineQuote(storedEnvelope,{route,keys,sourceInclusionTime})?storedEnvelope:null;
  },
  list(after='',limit=25){
   if(after!==''&&!id.test(after)||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid queue range');
   return pending.all(after,limit).map(x=>({quoteId:x.quote_id,sourceHash:x.source_hash}));
  },
  complete(quoteId,sourceHash){return closeJob.run(quoteId,sourceHash.toLowerCase()).changes===1;},
  pruneUnattached(){return expired.run(now()-86400,100).changes;},
  close(){db.close();}
 };
}
