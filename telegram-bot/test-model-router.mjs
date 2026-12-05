import assert from 'node:assert/strict';
import {test} from 'node:test';
import {primaryModel,secondaryModel} from './src/model.js';
import {boundedModelContext,reserveModelBudget,modelBudgetSnapshot,routedGeneration,modelBudgetObject} from './src/model-router.js';
const m=[{role:'system',content:'Use only verified sources.'},{role:'user',content:'What is BoostHub?'}];
test('keeps the latest four complete turns, drops older turns, and preserves the guard',()=>{
 const history=Array.from({length:9},(_,i)=>[{role:'user',content:'u'+i},{role:'assistant',content:'a'+i}]).flat();
 const got=boundedModelContext([m[0],...history,m[1]]);
 assert.equal(got.length,10);assert.deepEqual(got[0],m[0]);assert.deepEqual(got.at(-1),m[1]);
 assert.equal(got[1].content,'u5');
 assert.throws(()=>boundedModelContext([m[0],{role:'system',content:'extra'}, {role:'assistant',content:'answer'},m[1]]),/invalid_messages/);
});
test('cap is atomic, enforced across retries, and refuses a backwards period',async()=>{
 let data,lock=Promise.resolve();
 const store={get:async()=>structuredClone(data),put:async(_k,v)=>{data=structuredClone(v);}};
 store.transaction=fn=>{const run=lock.then(()=>fn(store));lock=run.catch(()=>{});return run};
 const cap={dayCalls:3,monthCalls:4,dayUnits:100,monthUnits:1000};
 const req={model:primaryModel,kind:'knowledge',units:33};
 const now=Date.parse('2026-12-05T06:00Z');
 const granted=await Promise.all(Array.from({length:14},()=>reserveModelBudget(store,req,now,cap)));
 assert.equal(granted.filter(Boolean).length,3);
 assert.equal(await reserveModelBudget(store,req,now+86400000,cap),true);
 assert.equal(await reserveModelBudget(store,req,now+86400000,cap),false);
 assert.equal(await reserveModelBudget(store,req,now,cap),false);
 assert.equal((await modelBudgetSnapshot(store)).monthly.calls,4);
});
test('reserves each model attempt and never fails over after rate limiting or a closed budget',async()=>{
 const traced=[],reserved=[];
 let http=503, allow=true;
 const env={AI_MODEL:primaryModel,TELEGRAM_SECONDARY_MODEL:secondaryModel,TELEGRAM_MODEL_BUDGET:'1',
   TELEGRAM_CHAT_STATE:{getByName(name){assert.equal(name,modelBudgetObject);return {reserveModelUsage:async req=>{reserved.push(req);return allow;}}}},
   AI:{run:async (name,input)=>{traced.push(name);assert.deepEqual(input.messages,m);
    if(name===primaryModel){assert.equal(input.max_completion_tokens,32);throw Object.assign(new Error('unavailable'),{status:http});}
    assert.equal(input.max_tokens,32);return {response:'bounded fallback'};
   }}};
 assert.equal(await routedGeneration(env,m,{kind:'knowledge',maxTokens:32}),'bounded fallback');
 assert.deepEqual(traced,[primaryModel,secondaryModel]);assert.equal(reserved[1].units,reserved[0].units*4);
 http=429;traced.length=0;await assert.rejects(routedGeneration(env,m,{kind:'knowledge',maxTokens:32}));assert.deepEqual(traced,[primaryModel]);
 http=503;traced.length=0;await assert.rejects(routedGeneration(env,m,{kind:'conversation',maxTokens:32}));assert.deepEqual(traced,[primaryModel]);
 allow=false;traced.length=0;await assert.rejects(routedGeneration(env,m,{kind:'knowledge',maxTokens:32}),/model_budget_closed/);assert.deepEqual(traced,[]);
});
