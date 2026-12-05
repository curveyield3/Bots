import assert from 'node:assert/strict';
import chunks from './knowledge/pilot-chunks.json' with {type:'json'};
import {answerKnowledge} from './src/knowledge-answer.js';
const p=chunks[0];
let models=0;
const e={AI_MODEL:'@cf/zai-org/glm-4.7-flash',AI:{run:async(name)=>{if(name.includes('bge-'))return{data:[Array(384).fill(.2)]};models++;return{response:'Shared boost and reinvested rewards. https://bad.invalid/fake'};}},VECTORIZE:{query:async()=>({matches:[{score:.7,metadata:{...p.metadata,text:p.text}}]})}};
const u=await answerKnowledge(e,'What growth does BoostHub add?');
assert.equal(u.sourceCount,1);assert.match(u.answer,/Shared boost/);assert.match(u.answer,/docs.curveyield.com/);assert.doesNotMatch(u.answer,/bad.invalid/);
const stale={...e,VECTORIZE:{query:async()=>({matches:[{score:.9,metadata:{...p.metadata,status:'DEPRECATED',text:p.text}}]})}};
const x=await answerKnowledge(stale,'What growth does BoostHub add?');assert.equal(x.sourceCount,0);assert.equal(x.modelCalled,false);
const z=await answerKnowledge(e,'What is today’s exact BoostHub APY for my wallet?');assert.equal(z.modelCalled,false);assert.match(z.answer,/can’t check live APY/);assert.equal(models,1);
console.log('Stage 2.4 tests passed: trusted hashes, citation sanitization, deprecated exclusion and live-data refusal');

const lexical={...e,VECTORIZE:{query:async()=>({matches:[]}),getByIds:async()=>chunks.map(x=>({metadata:{...x.metadata,text:x.text}}))}};
assert.equal((await answerKnowledge(lexical,'What is the difference between BoostHub boost and compounding?')).sourceCount,1);
assert.equal((await answerKnowledge(lexical,'What is the bridge finality?')).sourceCount,0);
