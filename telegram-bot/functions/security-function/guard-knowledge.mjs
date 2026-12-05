// SPDX-License-Identifier: GPL-3.0-only
import {knowledgeIndex} from './guard-knowledge-index.mjs';
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
const contains=(s,p)=>(' '+s+' ').includes(' '+p+' ');
const volatile=/\b(?:latest|current(?:ly)?|today|right now|live|guarantee\w*|safest|best apy|price prediction|seed phrase|private key|recommend(?:ation)?|should i buy|how much (?:does|will|can)|contract address|minimum fee)\b/iu;
const rows=knowledgeIndex.map(row=>({...row,keys:row.aliases.map(normalize)}));
export function publicKnowledgeAnswer(question){
  if(typeof question!=='string'||question.length>420||volatile.test(question)||/https?:\/\/|0x[a-f0-9]{18,}/iu.test(question))return null;
  const s=normalize(question);if(!s)return null;
  const hits=rows.flatMap(row=>{
    const exact=row.keys.filter(k=>contains(s,k));
    if(!exact.length)return [];
    const score=Math.max(...exact.map(k=>k.split(' ').length*20+k.length));
    return [{row,score}];
  }).sort((a,b)=>b.score-a.score);
  if(!hits.length||hits[1]?.score>=hits[0].score-9)return null;
  const {row}=hits[0];
  return {id:row.id,text:row.answer+'\n\n'+row.source,source:row.source};
}
export const knowledgeCopy=id=>{const row=rows.find(r=>r.id===id);return row?row.answer+'\n\n'+row.source:null;};
