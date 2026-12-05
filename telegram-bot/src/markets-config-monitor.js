import {contractRegistry} from './contract-registry.js';
import {PROVIDERS,CHECKPOINT,boundedRpc,validateProvider} from './fraxtal-rpc-transport.js';

const slotMs=600000, maxAgeSeconds=7200, key='monitor_fraxtal_markets_config_v1';
const uint=/^0x(?:0|[1-9a-f][0-9a-f]{0,13})$/i;
const hash=/^0x[0-9a-f]{64}$/i;
const addressWord=/^0x0{24}([0-9a-f]{40})$/i;
const boolWord=/^0x0{63}([01])$/i;

export async function probeFraxtalMarketsConfig({fetcher=(...args)=>fetch(...args),now=()=>Date.now()}={}){
  const url=PROVIDERS[0];
  try{
    const active=contractRegistry.active();
    const core=active.filter(x=>x.role==='market_core');
    const irm=active.filter(x=>x.role==='interest_rate_model');
    if(core.length!==1||irm.length!==1)return {ok:false,reason:'registry_unavailable'};
    const ownerView=contractRegistry.resolve(core[0].contract_id,252,'owner');
    const marketView=contractRegistry.resolve(irm[0].contract_id,252,'MORPHO');
    if(!ownerView||!marketView)return {ok:false,reason:'registry_unavailable'};
    await validateProvider(fetcher,url);
    const head=await boundedRpc(fetcher,url,'eth_getBlockByNumber',['finalized',false]);
    if(!uint.test(head?.number??'')||!hash.test(head?.hash??'')||!uint.test(head?.timestamp??'')||
       Number(head.number)<Number(CHECKPOINT.block))return {ok:false,reason:'invalid_finalized_block'};
    const age=Math.trunc(now()/1000)-Number(head.timestamp);
    if(!Number.isSafeInteger(age)||age< -60||age>maxAgeSeconds)return {ok:false,reason:'finalized_head_stale_or_invalid'};
    const read=(to,data)=>boundedRpc(fetcher,url,'eth_call',[{to,data},head.number]);
    const owner=addressWord.exec(await read(core[0].address,ownerView.abi.selector));
    const irmMarket=addressWord.exec(await read(irm[0].address,marketView.abi.selector));
    const enabled=boolWord.exec(await read(core[0].address,'0xf2b863ce'+irm[0].address.slice(2).padStart(64,'0')));
    if(!owner||!irmMarket||!enabled)return {ok:false,reason:'malformed_configuration'};
    const canonical=await boundedRpc(fetcher,url,'eth_getBlockByNumber',[head.number,false]);
    if(canonical?.number!==head.number||canonical.hash!==head.hash||canonical.timestamp!==head.timestamp)
      return {ok:false,reason:'finalized_block_changed'};
    const value={owner:'0x'+owner[1].toLowerCase(),irmMarket:'0x'+irmMarket[1].toLowerCase(),irmEnabled:enabled[1]==='1'};
    return {ok:true,reason:'observed',block:Number(head.number),blockHash:head.hash,value,
      checks:{ownerIsNonzero:!/^0x0{40}$/.test(value.owner),irmPointsToMarket:value.irmMarket===core[0].address,irmEnabled:value.irmEnabled}};
  }catch{return {ok:false,reason:'unavailable'};}
}

export async function sampleFraxtalMarketsAlarm(storage,now=Date.now(),{probe=probeFraxtalMarketsConfig,log=console.info}={}){
  const slot=Math.floor(now/slotMs)*slotMs;
  const previous=await storage.get(key);
  if(Number.isSafeInteger(previous?.slot)&&previous.slot>=slot)return false;
  const seen=await probe();
  const next={slot,block:previous?.block??0,blockHash:previous?.blockHash??null,baseline:previous?.baseline??null,pending:previous?.pending??null,checkSlot:null,healthy:null};
  let outcome='unverified',reason=seen.reason;
  if(!seen.ok||seen.block<next.block||(seen.block===next.block&&seen.blockHash!==next.blockHash)){
    if(seen.ok)reason='nonmonotonic_finalized_head';
    next.pending=null;
  }else if(seen.block===next.block){
    outcome='waiting_for_new_finalized_block';
  }else{
    next.block=seen.block;next.blockHash=seen.blockHash;
    const fingerprint=JSON.stringify(seen.value);
    if(next.baseline===fingerprint){next.pending=null;outcome='unchanged';}
    else if(next.pending===fingerprint){
      outcome=next.baseline===null?'baseline_confirmed':'configuration_change_confirmed';
      next.baseline=fingerprint;next.pending=null;
    }else{next.pending=fingerprint;outcome=next.baseline===null?'baseline_pending':'configuration_change_pending';}
  }
  if(['unchanged','baseline_confirmed','configuration_change_confirmed'].includes(outcome)){
    next.checkSlot=slot;
    next.healthy=seen.checks.ownerIsNonzero===true&&seen.checks.irmPointsToMarket===true&&seen.checks.irmEnabled===true;
  }
  await storage.put(key,next);
  log(JSON.stringify({event:'curveyield_fraxtal_markets_config',scheduledUtc:new Date(slot).toISOString(),outcome,reason,
    block:seen.ok?seen.block:undefined,blockHash:seen.ok?seen.blockHash:undefined,
    checks:outcome==='unverified'?undefined:seen.checks,value:outcome==='unverified'?undefined:seen.value}));
  return true;
}

