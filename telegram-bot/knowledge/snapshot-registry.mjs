import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root='https://docs.curveyield.com';
const allowedRoots=new Set(['curveyield-documentation','boosthub','curveyield-vlsdt','governance','curveyield-dex','curveyield-markets','omni-vaults','curveyield-chain','yield-vaults','cyd','cydx','safety']);
const excluded=new Map(Object.entries({
 'boosthub/yield-enhancing-tokens':'Deprecated product class excluded from current answers.',
 'boosthub/yield-looping-coming-soon':'Roadmap; not evidence of production availability.',
 'boosthub/yield-looping-what-the-protections-do':'Related roadmap content; release status not yet verified.',
 'curveyield-chain/curveyield-perps':'Planned market; not evidence of live availability.',
 'deployment-and-risk-reference':'Legacy navigation reference excluded per project direction.',
 'products/stakedao-boosthub':'Noncurrent duplicate of the dedicated BoostHub section.',
 'yield-vaults/katana-vaults-cyavkat-and-cyvbwbtc':'Needs confirmation of current vault versions before use.',
 'cydx/bridging-cydx-shares':'Chain-by-chain token types must be reconciled before use.',
 'cydx/technical-reference-layerzero-verification-and-rates':'Hold for verified current routes and deployment version.',
 'cydx/fraxtal-routes-and-fees':'Hold until rates and deployment references are reconciled.'
}));
const get=async path=>{
 const res=await fetch(root+path,{signal:AbortSignal.timeout(9000),redirect:'error'});
 if(!res.ok)throw Error('HTTP '+res.status);
 const body=await res.text(); if(body.length>500000||/^\s*<!doctype html/i.test(body))throw Error('unexpected source format');
 return {body,modified:res.headers.get('last-modified')};
};
const index=(await get('/llms.txt')).body;
const recognized=[...index.matchAll(/^- \[([^\]\n]+)\]\((https:\/\/docs\.curveyield\.com\/[^)\s]+\.md)\)/gm)];
const seen=new Set();const queue=[]; const held=[];
for(const [,title,location] of recognized){
 const url=new URL(location), key=url.pathname.slice(1,-3);
 if(seen.has(key))continue;seen.add(key);
 const section=key.split('/')[0];
 if(excluded.has(key)||!allowedRoots.has(section)){held.push({location,reason:excluded.get(key)||'Outside the initial canonical product sections; may duplicate a newer public page.'});continue;}
 queue.push({title,location,key});
}
let cursor=0;
const records=[],errors=[];
await Promise.all(Array.from({length:4},async()=>{
 while(cursor<queue.length){
  const row=queue[cursor++];
  try{
   const {body,modified}=await get('/'+row.key+'.md');
   const checksum=createHash('sha256').update(body).digest('hex');
   records.push({source_id:'docs:'+row.key,title:row.title,source_type:'curveyield_public_gitbook',version:'sha256:'+checksum,effective_date:'2026-12-05',status:'CURRENT',location:row.location,observed_last_modified:modified??null});
  }catch(e){errors.push({location:row.location,reason:e.message});}
 }
}));
records.sort((a,b)=>a.source_id.localeCompare(b.source_id));
const unique=new Map();for(const row of records){if(unique.has(row.version)){held.push({location:row.location,reason:'Identical snapshot to '+unique.get(row.version)});}else{unique.set(row.version,row.location);}}
const clean=records.filter(row=>unique.get(row.version)===row.location);
held.push(...errors);held.sort((a,b)=>a.location.localeCompare(b.location));
await fs.writeFile('knowledge/sources.json',JSON.stringify({schema_version:1,effective_date_basis:'Public documentation snapshot captured 2026-12-05 UTC; not a contract activation or on-chain verification date.',index:root+'/llms.txt',sources:clean,held_not_indexed:held},null,2)+'\n');
console.log(JSON.stringify({inPublicIndex:recognized.length,uniquePaths:seen.size,registered:clean.length,held:held.length,fetchErrors:errors.length}));
