
import test from 'node:test';
import assert from 'node:assert/strict';
import app,{extendApp} from './canonical-web-worker.mjs';
test('canonical public worker exposes no admin or submission route',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async()=>{throw Error('no upstream access expected');};
 try{
  for(const path of ['/admin','/api/deploy','/api/submit'])assert.equal((await app.fetch(new Request('https://bridge.curveyield.com'+path))).status,404);
  assert.equal((await app.fetch(new Request('https://bridge.curveyield.com/',{method:'POST'}))).status,405);
  assert.equal((await app.fetch(new Request('https://bridge.curveyield.com/'))).status,503);
 }finally{globalThis.fetch=original;}
});
test('a changed canonical app does not activate the CYDx patch',()=>assert.equal(extendApp('console.log("different app");'),null));
