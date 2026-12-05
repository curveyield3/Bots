import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const registry=JSON.parse(await fs.readFile('knowledge/sources.json','utf8'));
const output=process.argv[2]||'.wrangler/knowledge-refresh';
await fs.mkdir(output,{recursive:true});
const model='https://huggingface.co/BAAI/bge-small-en-v1.5/resolve/5e62ea33e012fda8c02802b906664c915ebd1bb1/';
const cacheDir=path.join(output,'tokenizer');
await fs.mkdir(cacheDir,{recursive:true});
for(const name of ['tokenizer.json','tokenizer_config.json']){
 try{JSON.parse(await fs.readFile(path.join(cacheDir,name),'utf8'));}
 catch{
  const r=await fetch(model+name,{signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('Tokenizer package HTTP '+r.status);
  const body=await r.text();JSON.parse(body);
  await fs.writeFile(path.join(cacheDir,name),body);
 }
}
process.env.CY_TOKENIZER_CACHE=pathToFileURL(path.resolve(cacheDir)+path.sep).href;
const skip=new Set(['docs:safety/build-fork-simulation-findings-validation']);
const sources=registry.sources.filter(x=>x.status==='CURRENT'&&!skip.has(x.source_id));
let cursor=0, reports=[];
const run=(id,where)=>new Promise(resolve=>{
  const c=spawn(process.execPath,['knowledge/prepare-pilot.mjs',id,where],{windowsHide:true});
  let stdout='',stderr='';c.stdout.on('data',x=>stdout+=x);c.stderr.on('data',x=>stderr+=x);
  c.on('error',()=>resolve({error:'chunk_process_unavailable',source:id}));
  c.on('exit',status=>{if(status!==0)resolve({error:'snapshot_chunking_failed',source:id,reason:stderr.split('\n').find(x=>x.startsWith('Error:'))?.slice(0,140)}); else try{resolve(JSON.parse(stdout));}catch{resolve({error:'invalid_chunk_report',source:id});}});
});
await Promise.all(Array.from({length:3},async()=>{
 while(cursor<sources.length){
  const i=cursor++;const source=sources[i].source_id;
  reports[i]=await run(source,path.join(output,'source-'+String(i).padStart(3,'0')+'.json'));
 }
}));
const failures=reports.filter(x=>x.error), success=reports.filter(x=>!x.error);
const records=[];
for(let i=0;i<reports.length;i++){if(reports[i].error)continue;records.push(...JSON.parse(await fs.readFile(path.join(output,'source-'+String(i).padStart(3,'0')+'.json'),'utf8')));}
const ids=new Set();
for(const r of records){if(ids.has(r.id)||r.tokenCount>380||r.metadata.status!=='CURRENT')throw Error('invalid combined chunks');ids.add(r.id);}
await fs.writeFile(path.join(output,'manifest.json'),JSON.stringify({sourceCount:success.length,chunkCount:records.length,skipped:[...skip],failures},null,2)+'\n');
if(failures.length){console.log(JSON.stringify({sources:success.length,chunks:records.length,failures}));process.exitCode=1;}
else{
 await fs.writeFile(path.join(output,'public-chunks.json'),JSON.stringify(records,null,2)+'\n');
 console.log(JSON.stringify({sources:success.length,chunks:records.length,maxTokens:Math.max(...records.map(r=>r.tokenCount)),skipped:[...skip]}));
}
