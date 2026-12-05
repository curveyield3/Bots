import manifest from '../.wrangler/knowledge-refresh/release.json' with {type:'json'};
// The shipped release is authoritative. Hosted vector metadata is retrieval data,
// not authority to invent or alter the exact published excerpt.
const chunks = new Map(manifest.batches.flat().map(row=>[row.id,row]));
export function isActiveReleaseMatch(hit,generation){
  const known=chunks.get(hit?.id),got=hit?.metadata;
  if(!known||!got||generation!==manifest.generation||got.generation!==generation)return false;
  const expected=known.metadata;
  return got.sourceId===expected.sourceId&&got.version===expected.version&&got.url===expected.url&&
    got.status==='CURRENT'&&got.text===known.text;
}
export function releasedSourceContains(generation,url,phrases){
  if(generation!==manifest.generation||!Array.isArray(phrases)||phrases.length===0)return false;
  const eligible=[...chunks.values()].filter(row=>row.metadata?.url===url&&row.metadata.status==='CURRENT');
  return phrases.every(phrase=>typeof phrase==='string'&&phrase.length>0&&eligible.some(row=>row.text.includes(phrase)));
}
