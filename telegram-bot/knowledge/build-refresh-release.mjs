import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
const read=path=>fs.readFile(path,'utf8').then(JSON.parse);
const hex=x=>createHash('sha256').update(x).digest('hex');
const registry=await read('knowledge/sources.json');
const chunks=await read('.wrangler/knowledge-refresh/public-chunks.json');
const map=new Map(registry.sources.filter(x=>x.status==='CURRENT').map(s=>[s.source_id,s]));
const ids=new Set();
for(const c of chunks){
  const s=map.get(c.metadata.sourceId);
  if(!s||s.version!==c.metadata.version||s.location!==c.metadata.url||c.tokenCount>380||c.text.length>1120||ids.has(c.id))throw Error('unverified or duplicated chunk');
  ids.add(c.id);
}
const disposition=[...new Set(chunks.map(c=>c.metadata.sourceId+'='+c.metadata.version))].sort();
const generation='docs-'+hex(disposition.join('\n')).slice(0,20);
const withGeneration=chunks.map(c=>({id:hex(generation+'\n'+c.id).slice(0,48),text:c.text,tokenCount:c.tokenCount,metadata:{...c.metadata,generation}}));
const batchSize=16;
const batches=[];for(let i=0;i<withGeneration.length;i+=batchSize)batches.push(withGeneration.slice(i,i+batchSize));
await fs.writeFile('.wrangler/knowledge-refresh/release.json',JSON.stringify({generation,sourceCount:disposition.length,chunkCount:chunks.length,batches},null,2)+'\n');
const previous=await read('.wrangler/knowledge-refresh/previous-metadata.json').catch(()=>({sources:{}}));
const diff={new:[],changed:[],same:[],superseded:[]};
for(const key of disposition){const i=key.indexOf('=');const item=key.slice(0,i),version=key.slice(i+1); const old=previous.sources[item];diff[!old?'new':old===version?'same':'changed'].push(item);}
for(const [item] of Object.entries(previous.sources)){if(!disposition.some(x=>x.startsWith(item+'=')))diff.superseded.push(item);}
await fs.writeFile('.wrangler/knowledge-refresh/summary.json',JSON.stringify({generation,sources:disposition.length,chunks:chunks.length,batches:batches.length,diff},null,2)+'\n');
console.log(JSON.stringify({generation,sources:disposition.length,chunks:chunks.length,batches:batches.length}));
