import assert from 'node:assert/strict';
import {ingestPilot,queryPilot} from './src/pilot-ingest.js';
const vec=Array.from({length:384},()=>.125);let rows=[];
const e={AI:{run:async(_m,o)=>({data:o.text.map(()=>vec)})},VECTORIZE:{upsert:async x=>{rows=x;},query:async()=>({matches:rows})}};
const a=await ingestPilot(e);const b=await ingestPilot(e);
assert.deepEqual(a,b);assert.equal(a.sent,4);assert.ok(rows.every(r=>r.metadata.status==='CURRENT'));
const summary=await queryPilot(e);assert.equal(summary.matches,4);assert.ok(summary.source.startsWith('https://docs.curveyield.com/boosthub/'));
await assert.rejects(()=>ingestPilot({...e,AI:{run:async()=>({data:[[.1]]})}}),/pilot_vector_shape/);
console.log('Stage 2.3: idempotent verified pilot ingestion and source retrieval passed locally');
