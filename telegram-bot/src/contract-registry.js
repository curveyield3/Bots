import manifest from '../knowledge/contracts-fraxtal.json' with {type:'json'};
const addr=/^0x[0-9a-f]{40}$/i, hash=/^0x[0-9a-f]{64}$/i, slug=/^[a-z][a-z0-9-]{2,100}$/;
const roles=new Set(['market_core','interest_rate_model']);
const surfaces=new Map([['owner','0x8da5cb5b'],['MORPHO','0x3acb5624']]);
const urlOk=(v)=>typeof v==='string' && /^https:\/\/fraxscan\.com\/tx\/0x[0-9a-f]{64}$/i.test(v);
const when=(v)=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v));
const frozenAbi=items=>Object.freeze(items.map(item=>Object.freeze({
  name:item.name,type:'function',stateMutability:'view',selector:item.selector,
  inputs:Object.freeze([]),outputs:Object.freeze([Object.freeze({type:'address'})])
})));
export function constructRegistry(rows){
  if(!Array.isArray(rows)||!rows.length)throw Error('registry_empty');
  const targets=new Map(),addresses=new Set();
  for(const row of rows){
    if(!slug.test(row?.contract_id??'')||typeof row.name!=='string'||!row.name.trim()||
       row.chain_id!==252||!addr.test(row.address??'')||/^0x0{40}$/i.test(row.address)||
       !roles.has(row.role)||!['active','deprecated'].includes(row.status)||
       !when(row.deployed_at)||(row.status==='deprecated'?!when(row.deprecated_at)||row.deprecated_at<row.deployed_at:row.deprecated_at!==null)||
       !hash.test(row.deployment_tx??'')||row.version!=='deployment:'+row.deployment_tx.toLowerCase()||
       !urlOk(row.evidence?.receipt)||!row.evidence.receipt.toLowerCase().endsWith(row.deployment_tx.toLowerCase())||
       !Number.isSafeInteger(row.evidence.block)||row.evidence.block<=0||!hash.test(row.evidence.block_hash??'')||
       !Array.isArray(row.abi)||row.abi.length!==1||row.abi[0]?.name!==(row.role==='market_core'?'owner':'MORPHO')||
       surfaces.get(row.abi[0].name)!==row.abi[0].selector)throw Error('registry_bad_entry');
    const address=row.address.toLowerCase(),key=row.chain_id+':'+address;
    if(targets.has(row.contract_id)||addresses.has(key))throw Error('registry_duplicate');
    addresses.add(key);
    targets.set(row.contract_id,Object.freeze({...row,address,abi:frozenAbi(row.abi),
      evidence:Object.freeze({...row.evidence})}));
  }
  return Object.freeze({
    resolve(contractId,chainId,viewName){
      if(typeof contractId!=='string'||!slug.test(contractId)||!Number.isSafeInteger(chainId)||typeof viewName!=='string')return null;
      const row=targets.get(contractId);
      const abi=row?.abi.find(entry=>entry.name===viewName);
      return row?.status==='active'&&row.chain_id===chainId&&abi?Object.freeze({contract:row,abi}):null;
    },
    active:()=>Object.freeze([...targets.values()].filter(row=>row.status==='active'))
  });
}
export const contractRegistry=constructRegistry(manifest);
