import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runAuthorizedClaim} from './keeper-canary.mjs';
import {BRIDGE,readRpc} from './orbit-readonly.mjs';

const opts=process.argv.slice(2);
if(process.platform!=='win32'||opts.length!==2||opts[0]!=='--owner-approved-file'||!process.env.LOCALAPPDATA){
 console.error('Use an owner-approved exact claim file on the enrolled keeper computer.');process.exit(2);
}
const state=join(process.env.LOCALAPPDATA,'CurveYieldBridgeKeeper');
const address=readFileSync(join(state,'arbitrum-live-v2.address'),'utf8').trim();
const approval=JSON.parse(readFileSync(opts[1],'utf8'));
const parent=readRpc(BRIDGE.parentRpc),child=readRpc(BRIDGE.childRpc);
const base=dirname(fileURLToPath(import.meta.url));
const db=new DatabaseSync(join(state,'arbitrum-canary-attempts.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS attempts(source_tx TEXT NOT NULL UNIQUE,message_hash TEXT PRIMARY KEY,chain_id INTEGER NOT NULL,
 max_cost TEXT NOT NULL,status TEXT NOT NULL,destination_tx TEXT,created_at INTEGER NOT NULL) STRICT;`);
const lock={
 async reserve(x){const z=db.prepare("INSERT OR IGNORE INTO attempts VALUES (?,?,?,?, 'signing',NULL,?)")
  .run(x.sourceHash.toLowerCase(),x.messageHash.toLowerCase(),x.chainId,x.maximumCostWei,Date.now());return z.changes===1;},
 async finish(id,r){db.prepare('UPDATE attempts SET status=?,destination_tx=? WHERE message_hash=?')
  .run(r.state,r.txHash??null,id.toLowerCase());}
};
const transport={
 async submit(tx){
  const nonce=await parent('eth_getTransactionCount',[tx.from,'pending']);
  if(!/^0x[0-9a-f]+$/i.test(nonce))throw Error('unverified nonce');
  const res=spawnSync('pwsh',['-NoProfile','-File',join(base,'sign-arbitrum-canary.ps1')],{
    input:JSON.stringify({...tx,nonce}),encoding:'utf8',timeout:20000,windowsHide:true});
  if(res.error||res.status!==0||!/^0x(?:[a-f0-9]{2})+$/i.test(res.stdout?.trim()??''))throw Error('signer refused');
  const raw=res.stdout.trim();
  const sent=await fetch(BRIDGE.parentRpc,{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_sendRawTransaction',params:[raw]}),
   signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!sent.ok)throw Error('submission uncertain');
  const j=await sent.json();
  if(j.id!==1||j.error||!/^0x[a-f0-9]{64}$/i.test(j.result??''))throw Error('submission uncertain');
  return j.result;
 }
};
try{
 const result=await runAuthorizedClaim({approval,keeper:address,parent,child,lock,transport});
 console.log(JSON.stringify(result));
}finally{db.close();}
