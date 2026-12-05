// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {knowledgeIndex} from './guard-knowledge-index.mjs';
import {publicKnowledgeAnswer} from './guard-knowledge.mjs';
const stems=[
  'Can you explain %s?', 'What is %s?', 'Can someone tell me about %s?', 'Where do I start with %s?',
  'Quick question about %s.', 'I’m trying to understand %s.', 'Could someone break down %s?',
  'Can I get a plain-English explanation of %s?', 'I’m reading up on %s.', 'What should I know about %s?',
  'Does anyone know the basics of %s?', 'A quick overview of %s would help.',
  'How should I think about %s?', 'Does anyone have the docs for %s?', 'Tell me about %s.',
  'What do the docs say about %s?', 'I’m new here and curious about %s.', 'Can anybody summarize %s?',
  'Could you point me to %s?', 'Can you give me a short intro to %s?'
];
for(const row of knowledgeIndex)test('source and phrasing coverage for '+row.title,()=>{
  const variants=new Set(stems.map((s,i)=>s.replace('%s',row.aliases[i%row.aliases.length])));
  assert.equal(variants.size,20);
  for(const s of variants){
    const res=publicKnowledgeAnswer(s);
    assert.equal(res?.id,row.id,s);
    assert.equal(res.source,row.source);
    assert.match(res.source,/^https:\/\/docs\.curveyield\.com\//);
  }
});
test('ambiguity, unsupported questions and stale/volatile requests abstain',()=>{
 for(const s of ['Today’s current CYDx APY?', 'Give me your private key for CYDx', 'What is BoostHub and cyvlSDT?',
  'What is the price of BTC?', 'What is the latest fee for CurveYield DEX?', 'Look at https://example.com and explain CYDx'])
   assert.equal(publicKnowledgeAnswer(s),null,s);
});
