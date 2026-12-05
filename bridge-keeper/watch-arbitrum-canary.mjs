import {spawnSync} from 'node:child_process';
import {existsSync,appendFileSync,readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
if(process.platform!=='win32'||!process.env.LOCALAPPDATA)throw Error('Requires enrolled local keeper.');
const folder=join(process.env.LOCALAPPDATA,'CurveYieldBridgeKeeper');
const approval=join(folder,'owner-approved-claim.json');
const journal=join(folder,'canary-service.log');
const status=join(folder,'canary-service-status.json');
const script=join(dirname(fileURLToPath(import.meta.url)),'run-arbitrum-canary.mjs');
const deadline=Date.now()+30*60000;
const set=kind=>writeFileSync(status,JSON.stringify({pid:process.pid,status:kind,timestamp:new Date().toISOString()}));
const timer=setInterval(()=>{
 if(Date.now()>=deadline){set('expired');clearInterval(timer);return;}
 if(!existsSync(approval)){set('awaiting-owner-approved-source');return;}
 let request;try{request=JSON.parse(readFileSync(approval,'utf8'));}catch{set('approval-file-unavailable');return;}
 if(request.kind!=='one-claim-canary'||!Number.isSafeInteger(request.expiresAt)||request.expiresAt<=Date.now()){set('approval-expired-or-invalid');return;}
 try{
  const out=spawnSync(process.execPath,[script,'--owner-approved-file',approval],{encoding:'utf8',timeout:60000,windowsHide:true});
  const last=out.stdout?.trim().split('\n').at(-1);
  const result=last?JSON.parse(last):{status:'runner-unavailable'};
  const {status:kind,reason,txHash}=result;
  set(kind);
  appendFileSync(journal,JSON.stringify({time:new Date().toISOString(),kind,reason,txHash})+'\n');
  if(kind==='submitted-awaiting-final-receipt'||kind==='submitted-journal-unconfirmed'||kind==='already-settled'||
     kind==='submission-uncertain'||reason==='duplicate-or-unavailable-journal')clearInterval(timer);
 }catch{set('runner-error');}
},15000);
set('awaiting-owner-approved-source');
