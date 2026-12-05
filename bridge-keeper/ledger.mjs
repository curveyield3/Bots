
import {DatabaseSync} from 'node:sqlite';
import {assess} from './admission.mjs';
import {verifyOfflineQuote} from './quote-envelope.mjs';
import {reconcileNativeDestinationCost} from './destination-reconciliation.mjs';

const digest=/^0x[0-9a-f]{64}$/i;
const notAuthorized={authorizesDelivery:false,authorizesRefund:false};
const result=(status,detail={})=>({status,...detail,...notAuthorized});

// One durable SQLite file for the keeper process, not an Actions runner's scratch disk.
// All bridge/RPC evidence entering this module must be from trusted server adapters.
// No key storage, browser endpoint, payout authorization, or transaction submission.
export function openBridgeLedger(path) {
  if(typeof path!=='string'||!path||path===':memory:')throw Error('durable-ledger-path-required');
  const db=new DatabaseSync(path);
  try{
    db.exec(`PRAGMA busy_timeout=5000;
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS verified_source_fees (
        transfer_id TEXT PRIMARY KEY,
        quote_id TEXT NOT NULL UNIQUE,
        source_chain INTEGER NOT NULL,
        source_tx TEXT NOT NULL,
        source_block TEXT NOT NULL,
        message_hash TEXT NOT NULL,
        route_id TEXT NOT NULL,
        route_revision TEXT NOT NULL,
        destination_chain INTEGER NOT NULL,
        source_payer TEXT NOT NULL,
        source_safe TEXT NOT NULL,
        protocol_wei TEXT NOT NULL,
        automation_wei TEXT NOT NULL,
        total_wei TEXT NOT NULL,
        UNIQUE(source_chain,source_tx),
        UNIQUE(source_chain,message_hash)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS verified_historical_delivery (
        transfer_id TEXT PRIMARY KEY REFERENCES verified_source_fees(transfer_id),
        destination_chain INTEGER NOT NULL,
        destination_tx TEXT NOT NULL,
        destination_block TEXT NOT NULL,
        payer TEXT NOT NULL,
        cost_wei TEXT NOT NULL,
        denomination TEXT NOT NULL,
        UNIQUE(destination_chain,destination_tx)
      ) STRICT;
      PRAGMA foreign_keys=ON;`);
  }catch(e){db.close();throw e;}
  const feeById=db.prepare('SELECT * FROM verified_source_fees WHERE transfer_id=?');
  const feeByTx=db.prepare('SELECT * FROM verified_source_fees WHERE source_chain=? AND source_tx=?');
  const feeByMessage=db.prepare('SELECT * FROM verified_source_fees WHERE source_chain=? AND message_hash=?');
  const feeByQuote=db.prepare('SELECT * FROM verified_source_fees WHERE quote_id=?');
  const putFee=db.prepare('INSERT INTO verified_source_fees VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const deliveryById=db.prepare('SELECT * FROM verified_historical_delivery WHERE transfer_id=?');
  const deliveryByTx=db.prepare('SELECT * FROM verified_historical_delivery WHERE destination_chain=? AND destination_tx=?');
  const putDelivery=db.prepare('INSERT INTO verified_historical_delivery VALUES (?,?,?,?,?,?,?)');
  const same=(a,b)=>Object.keys(b).every(k=>Object.hasOwn(a,k)&&a[k]===b[k]);
  const tx=fn=>{
    db.exec('BEGIN IMMEDIATE');
    try{const value=fn();db.exec('COMMIT');return value;}
    catch(e){db.exec('ROLLBACK');throw e;}
  };
  function noteSource({envelope,route,keys,source}) {
    const quote=verifyOfflineQuote(envelope,{keys,route,sourceInclusionTime:source?.blockTimestamp});
    if(!quote)return result('unrecorded',{reason:'quote-not-verified'});
    const a=assess({quote,source,route});
    if(!a.paidFee)return result('unrecorded',{reason:a.reason});
    const f=a.paidFee;
    const row={
      transfer_id:a.id, quote_id:quote.quoteId, source_chain:f.chainId, source_tx:f.txHash.toLowerCase(),
      source_block:f.blockHash.toLowerCase(), message_hash:f.messageHash.toLowerCase(), route_id:quote.routeId,
      route_revision:quote.routeRevision,destination_chain:quote.destinationChainId,source_payer:f.payer.toLowerCase(),
      source_safe:f.payee.toLowerCase(),protocol_wei:quote.protocolFeeWei,automation_wei:quote.automationFeeWei,total_wei:f.nativeWei
    };
    return tx(()=>{
      const collisions=[feeById.get(row.transfer_id),feeByQuote.get(row.quote_id),feeByTx.get(row.source_chain,row.source_tx),
        feeByMessage.get(row.source_chain,row.message_hash)].filter(Boolean);
      if(collisions.length)return result(collisions.every(old=>same(old,row))?'already-recorded':'conflicting-source-evidence',{id:a.id});
      putFee.run(...Object.values(row));
      return result('source-fee-recorded',{id:a.id});
    });
  }
  async function noteHistoricalDelivery({id,destinationHash,parent,child}) {
    if(typeof id!=='string'||id.length>140||typeof destinationHash!=='string'||!digest.test(destinationHash))return result('unrecorded',{reason:'invalid-identity'});
    const fee=feeById.get(id);
    if(!fee)return result('unrecorded',{reason:'missing-source-fee'});
    // Reconciliation independently binds the direct Outbox transaction to the exact source message.
    const cost=await reconcileNativeDestinationCost(fee.source_tx,destinationHash,{parent,child,expectedSourceBlockHash:fee.source_block,expectedSourceMessageHash:fee.message_hash,expectedLogIndex:id.split(":").at(-1)});
    if(cost.status!=='verified_historical_cost'||cost.destinationChainId!==fee.destination_chain)return result('unrecorded',{reason:cost.reason??'wrong-destination'});
    const row={transfer_id:id,destination_chain:cost.destinationChainId,destination_tx:cost.destinationHash.toLowerCase(),
      destination_block:cost.destinationBlock,payer:cost.payer.toLowerCase(),cost_wei:cost.costWei,denomination:cost.denomination};
    return tx(()=>{
      const prior=deliveryById.get(id), other=deliveryByTx.get(row.destination_chain,row.destination_tx);
      if(prior||other)return result([prior,other].filter(Boolean).every(old=>same(old,row))?'already-recorded':'conflicting-delivery-evidence',{id});
      putDelivery.run(...Object.values(row));
      return result('historical-cost-recorded',{id});
    });
  }
  return {noteSource,noteHistoricalDelivery,get:id=>({fee:feeById.get(id)??null,delivery:deliveryById.get(id)??null,...notAuthorized}),close:()=>db.close()};
}
