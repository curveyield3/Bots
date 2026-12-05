// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createChallenge} from './captcha.mjs';
import {issueImage,bindImagePrompt,answerImage,closeImage} from './guard-image.mjs';
import './guard-replay.test.mjs';

const now=4000000,group='-1001234567890',user='42',token='abcdef1234567890abcdef123456';
const secret=Uint8Array.from({length:32},()=>7);
const image=Uint8Array.from([137,80,78,71,13,10,26,10,...new Array(25).fill(0)]);
const draw=async()=>({answer:'012345',bytes:image});
const make=(mode='direct')=>createChallenge({now,group,user,token,mode,restrictionRef:'fixture:one'});
const answer=(overrides={})=>({group,user,token,id:'90',now:now+5,replyTo:'77',answer:'012345',...overrides});
async function bound(mode){return bindImagePrompt((await issueImage(make(mode),now,secret,draw)).state,now+1,'77');}

test('image issue retains only a keyed proof; invalid renderer response is refused',async()=>{
  const {state,image:bytes}=await issueImage(make(),now,secret,draw);
  assert.equal(bytes,image);
  assert.deepEqual(Object.keys(state.image),['proof']);
  assert.doesNotMatch(JSON.stringify(state.image),/012345/);
  assert.equal(await issueImage(state,now,secret,draw),null);
  await assert.rejects(issueImage(make(),now,secret,async()=>({answer:'012345',bytes:new Uint8Array(40)})));
});
test('only exact user, group, token and private prompt can answer',async()=>{
  const s=await bound();
  for(const override of [{group:'-99'},{user:'43'},{token:'other'},{replyTo:'78'},
    {answer:'not digits'},{now:now+300}])
    assert.equal((await answerImage(s,answer(override),secret)).state,s);
  const pass=await answerImage(s,answer(),secret);
  assert.equal(pass.state.status,'passed');
  assert.equal(pass.state.image,undefined);
  assert.deepEqual(pass.jobs.map(j=>j.action),['delete-message','restore-owned-restriction']);
  assert.equal(pass.jobs[0].message,'77');
  assert.equal((await answerImage(pass.state,answer(),secret)).state,pass.state);
});
test('distinct wrong answers count once each; third fails without a permanent ban',async()=>{
  let s=await bound();
  const wrong=id=>answer({answer:'000000',id});
  for(const id of ['90','91']){
    s=(await answerImage(s,wrong(id),secret)).state;
    assert.equal((await answerImage(s,wrong(id),secret)).state,s);
  }
  const failed=await answerImage(s,wrong('92'),secret);
  assert.equal(failed.state.status,'failed');
  assert.equal(failed.state.image,undefined);
  assert.deepEqual(failed.jobs.map(j=>j.action),['delete-message','remove-with-rejoin']);
});
test('expiry, leaving, and successful join request reuse existing cleanup',async()=>{
  for(const [kind,want] of [['expire',['delete-message','remove-with-rejoin']],['leave',['delete-message']]]){
    const s=await bound();
    const r=closeImage(s,{group,user,token,kind,now:now+300});
    assert.equal(r.state.image,undefined);
    assert.deepEqual(r.jobs.map(j=>j.action),want);
  }
  const request=await bound('request');
  assert.deepEqual((await answerImage(request,answer(),secret)).jobs.map(j=>j.action),
    ['delete-message','approve-join']);
});
