export const EMBEDDING_MODEL='@cf/baai/bge-small-en-v1.5';
export const EMBEDDING_DIMENSIONS=384;
export const EMBEDDING_POOLING='cls';
const canaryId='curveyield-smoke-vector-v1';
const canary='CurveYield Phase 2 synthetic indexing probe: the moonlit vault archives a violet receipt.';
const namespace='setup-canary';

export async function embedText(ai,text){
  if(typeof ai?.run!=='function'||typeof text!=='string'||!text.trim()||text.length>1250)throw Error('invalid_embedding_request');
  const r=await ai.run(EMBEDDING_MODEL,{text:[text],pooling:EMBEDDING_POOLING});
  const vector=r?.data?.[0];
  if(!Array.isArray(vector)||vector.length!==EMBEDDING_DIMENSIONS||vector.some(x=>typeof x!=='number'||!Number.isFinite(x)))throw Error('embedding_dimension_mismatch');
  if(!vector.some(x=>x!==0))throw Error('zero_embedding');
  return vector;
}
export async function vectorCanary(env,op){
  const i=env.VECTORIZE;
  if(!i||typeof i.describe!=='function')throw Error('vector_index_not_bound');
  const meta=await i.describe();
  const dimension=meta?.dimensions??meta?.config?.dimensions;
  const metric=meta?.metric??meta?.config?.metric;
  // Vectorize v2's Worker binding returns dimensions but may omit the immutable metric.
  // Provisioning separately checked the exact resource uses cosine.
  if(dimension!==EMBEDDING_DIMENSIONS||(metric!==undefined&&metric!=='cosine'))throw Error('index_configuration_mismatch');
  if(op==='clear'){await i.deleteByIds([canaryId]);return {state:'removal_queued'};}
  const values=await embedText(env.AI,canary);
  if(op==='add'){
    const output=await i.upsert([{id:canaryId,namespace,values,metadata:{kind:'synthetic_setup_only'}}]);
    return {state:'upsert_queued',dimensions:values.length,mutationRecorded:typeof output?.mutationId==='string'};
  }
  if(op==='query'){
    const result=await i.query(values,{topK:1,namespace,returnMetadata:'all'});
    if(result?.matches?.[0]?.id===canaryId)return {state:'matched',dimensions:values.length};
    if(typeof i.getByIds!=='function')return {state:'awaiting_index',dimensions:values.length};
    const stored=await i.getByIds([canaryId]);
    const saved=(Array.isArray(stored)?stored:stored?.vectors)?.find(x=>x.id===canaryId);
    if(saved){
      const broad=await i.query(values,{topK:1,returnMetadata:'all'});
      if(broad?.matches?.[0]?.id===canaryId)return {state:'matched_without_namespace',dimensions:values.length};
      return {state:'stored_but_not_queryable',dimensions:values.length};
    }
    return {state:'awaiting_index_count_'+String(Number(meta.vectorCount??meta.vectorsCount)||0),dimensions:values.length};
  }
  throw Error('unknown_vector_canary_operation');
}
