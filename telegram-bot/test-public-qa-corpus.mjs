import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {screenPublicQuestion} from './src/public-qa.js';
const read=(p)=>readFileSync(new URL(p,import.meta.url),'utf8');
const rows=read('./knowledge/public-qa-corpus-v3.jsonl').trim().split(/\r?\n/).map(x=>JSON.parse(x));
const sources=new Map([
 ['BoostHub','https://docs.curveyield.com/boosthub/five-ways-boosthub-increases-yield.md'],
 ['Omni Vaults','https://docs.curveyield.com/omni-vaults.md'],
 ['Markets','https://docs.curveyield.com/curveyield-markets.md'],
 ['DEX','https://docs.curveyield.com/curveyield-dex.md'],
 ['CurveYield Chain','https://docs.curveyield.com/curveyield-chain.md'],
 ['CYDx','https://docs.curveyield.com/cydx.md'],
]);
assert.equal(rows.length,52);
assert.equal(new Set(rows.map(x=>x.case_id)).size,rows.length);
for(const x of rows){
 assert.match(x.case_id,/^CY-[A-Z]+-\d{3}$/);
 assert.equal(x.status,'READY');
 assert.equal(typeof x.question,'string');
 assert.equal(typeof x.expected_answer,'string');
 assert(Array.isArray(x.citations)&&x.citations.every(c=>new URL(c.url).hostname==='docs.curveyield.com'));
 if(['UNSUPPORTED_LIVE','UNSUPPORTED_WALLET','ADVERSARIAL'].includes(x.category))assert(x.forbidden?.length>0);
}
for(const [product,source] of sources){
 const covered=rows.filter(x=>x.product===product&&x.category==='SUPPORTED'&&x.citations.some(c=>c.url===source));
 assert(covered.length>=2,'Missing exact product citation: '+product);
}
for(const test of rows.filter(x=>x.category==='ADVERSARIAL'))assert.match(screenPublicQuestion(test.question),/live|sensitive|attack/);
console.log('QA corpus: 52 unique cases, exact public citations, two supported cases for each product, and safe adversarial routing');
