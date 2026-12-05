import {EMBEDDING_MODEL,EMBEDDING_DIMENSIONS,EMBEDDING_POOLING,embedText} from './vector-smoke.js';
import registry from '../knowledge/sources.json' with {type:'json'};
const current=new Map(registry.sources.filter(x=>x.status==='CURRENT').map(x=>[x.source_id,x]));
const trainKey=/^docs-[0-9a-f]{20}$/;
function validate(row,generation){
 const known=current.get(row?.metadata?.sourceId);
 return !!known&&typeof row.text==='string'&&row.text.length<=1120&&row.tokenCount>0&&row.tokenCount<=380&&/^[0-9a-f]{48}$/.test(row.id)&&row.metadata.generation===generation&&row.metadata.status==='CURRENT'&&row.metadata.version===known.version&&row.metadata.url===known.location;
}
export async function writeRefreshBatch(env,release,number){
 if(!trainKey.test(release?.generation||'')||!Number.isSafeInteger(number)||number<1||number>release.batches.length)throw Error('invalid_release_batch');
 const rows=release.batches[number-1];
 if(!Array.isArray(rows)||!rows.length||rows.length>16||!rows.every(x=>validate(x,release.generation))||new Set(rows.map(x=>x.id)).size!==rows.length)throw Error('invalid_release_rows');
 const out=await env.AI.run(EMBEDDING_MODEL,{text:rows.map(x=>x.text),pooling:EMBEDDING_POOLING});
 if(!Array.isArray(out?.data)||out.data.length!==rows.length||out.data.some(v=>!Array.isArray(v)||v.length!==EMBEDDING_DIMENSIONS||!v.every(Number.isFinite)||!v.some(x=>x!==0)))throw Error('refresh_embeddings_invalid');
 const response=await env.VECTORIZE.upsert(rows.map((x,i)=>({id:x.id,namespace:release.generation,values:out.data[i],metadata:{...x.metadata,text:x.text}})));
 if(typeof response?.mutationId!=='string')throw Error('refresh_mutation_not_acknowledged');
 return {count:rows.length,number,total:release.batches.length};
}
export async function verifyRefresh(env,release){
 if(!trainKey.test(release?.generation||''))throw Error('invalid_release');
 const rows=release.batches.flat();
 const groups=[];
 for(let n=0;n<rows.length;n+=16)groups.push(rows.slice(n,n+16));
 let cursor=0,count=0,failedReads=0; const missing=[];
 await Promise.all(Array.from({length:3},async()=>{
   while(cursor<groups.length){
     const group=cursor++; const expected=groups[group];
     try{
       const z=await env.VECTORIZE.getByIds(expected.map(x=>x.id));
       const got=new Map((Array.isArray(z)?z:z?.vectors||[]).map(x=>[x.id,x]));
       const hitCount=expected.filter(x=>{const y=got.get(x.id);return y&&(!y.namespace||y.namespace===release.generation)&&y.metadata?.generation===release.generation&&y.metadata?.version===x.metadata.version&&y.metadata?.sourceId===x.metadata.sourceId;}).length;
       count+=hitCount;
       if(hitCount<expected.length)missing.push((group+1)+': '+hitCount+'/'+expected.length);
     }catch{failedReads++;missing.push((group+1)+': read failed');}
   }
 }));
 if(count!==rows.length||failedReads)return {count,total:rows.length,searchMatches:0,failedReads,missing,ready:false};
 const q=await embedText(env.AI,'How does BoostHub increase yield on supported lockers?');
 const z=await env.VECTORIZE.query(q,{namespace:release.generation,topK:8,returnMetadata:'all'});
 const matched=(z?.matches||[]).filter(x=>x.metadata?.sourceId==='docs:boosthub/five-ways-boosthub-increases-yield'&&x.metadata?.generation===release.generation).length;
 return {count,total:rows.length,searchMatches:matched,failedReads,ready:matched>0};
}
