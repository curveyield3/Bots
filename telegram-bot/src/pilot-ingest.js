import data from '../knowledge/pilot-chunks.json' with {type:'json'};
import {EMBEDDING_MODEL,EMBEDDING_DIMENSIONS,EMBEDDING_POOLING,embedText} from './vector-smoke.js';
const namespace='curveyield-public-docs-v1';
const query='How does BoostHub increase yield on supported liquid locker positions?';
const approved='docs:boosthub/five-ways-boosthub-increases-yield';
function validate(doc){
  const m=doc?.metadata;
  return /^[a-f0-9]{40}$/.test(doc?.id||'')&&doc.tokenCount>0&&doc.tokenCount<=380&&typeof doc.text==='string'&&doc.text.length<=1120&&m?.sourceId===approved&&m.status==='CURRENT'&&m.sourceType==='curveyield_public_gitbook'&&typeof m.url==='string'&&m.url.startsWith('https://docs.curveyield.com/')&&/^sha256:[a-f0-9]{64}$/.test(m.version);
}
export async function ingestPilot(env){
  if(!env?.VECTORIZE||typeof env.AI?.run!=='function'||!Array.isArray(data)||data.length<1||data.length>8||!data.every(validate))throw Error('pilot_unavailable_or_invalid');
  const r=await env.AI.run(EMBEDDING_MODEL,{text:data.map(x=>x.text),pooling:EMBEDDING_POOLING});
  const vectors=r?.data;
  if(!Array.isArray(vectors)||vectors.length!==data.length||vectors.some(v=>!Array.isArray(v)||v.length!==EMBEDDING_DIMENSIONS||!v.every(Number.isFinite)||!v.some(x=>x!==0)))throw Error('pilot_vector_shape');
  const ops=data.map((d,i)=>({id:d.id,namespace,values:vectors[i],metadata:{...d.metadata,text:d.text}}));
  await env.VECTORIZE.upsert(ops);
  return {sent:ops.length,firstId:ops[0].id};
}
export async function queryPilot(env){
  const q=await embedText(env.AI,query);
  const r=await env.VECTORIZE.query(q,{namespace,topK:4,returnMetadata:'all'});
  const valid=x=>x?.metadata?.status==='CURRENT'&&x.metadata.sourceId===approved;
  let matches=(r?.matches||[]).filter(valid);
  let broadCount=0, storedNamespace='unset', byIdCount=0;
  let indexed;
  if(!matches.length&&typeof env.VECTORIZE.getByIds==='function'){
    const known=await env.VECTORIZE.getByIds(data.map(x=>x.id));
    const records=Array.isArray(known)?known:known?.vectors||[];
    indexed=records.length;
    storedNamespace=records.length&&records.every(x=>x.namespace===namespace)?'expected':records.some(x=>x.namespace)?'different':'unset';
    if(indexed){
      const global=await env.VECTORIZE.query(q,{topK:8,returnMetadata:'all'});
      broadCount=global?.matches?.length||0;
      matches=(global?.matches||[]).filter(valid);
      if(!matches.length&&typeof env.VECTORIZE.queryById==='function'){
        const check=await env.VECTORIZE.queryById(data[0].id,{topK:4,namespace,returnMetadata:'all'});
        byIdCount=check?.matches?.length||0;
      }
    }
  }
  return {matches:matches.length,providerMatches:r?.matches?.length||0,indexed,broadCount,storedNamespace,byIdCount,source:matches[0]?.metadata?.url,section:matches[0]?.metadata?.section};
}
