// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createChallenge} from './captcha.mjs';
import {issueImage,bindImagePrompt,answerImage} from './guard-image.mjs';

const python=process.env.GUARD_FIXTURE_PYTHON;
const script=fileURLToPath(new URL('./guard-image-renderer.py',import.meta.url));

test('the licensed renderer produces a PNG accepted by the isolated verifier',async()=>{
  if(!python)throw new Error('Set GUARD_FIXTURE_PYTHON to the isolated Python executable');
  const result=spawnSync(python,[script],{encoding:'utf8',timeout:10000,maxBuffer:720_000,windowsHide:true});
  if(result.error||result.status!==0)throw new Error('Local image renderer failed');
  let raw;
  try {raw=JSON.parse(result.stdout);}
  catch {throw new Error('Local renderer returned invalid JSON');}
  assert.ok(typeof raw?.answer==='string'&&/^[0-9]{4,8}$/.test(raw.answer),'renderer returned unexpected answer format');
  assert.ok(typeof raw.png_b64==='string'&&raw.png_b64.length<=700_000,'renderer returned oversized image');
  const png=Buffer.from(raw.png_b64,'base64');
  assert.ok(png.length>=33&&png.length<=512_000,'PNG size out of bounds');
  assert.ok(png.toString('ascii',12,16)==='IHDR','PNG header missing');
  assert.equal(png.readUInt32BE(16),640);
  assert.equal(png.readUInt32BE(20),360);
  const now=4000000,group='-1001234567890',user='42',token='abcdef1234567890abcdef123456';
  const initial=createChallenge({now,group,user,token,mode:'direct',restrictionRef:'fixture:one'});
  const fixtureKey=crypto.getRandomValues(new Uint8Array(32));
  const created=await issueImage(initial,now,fixtureKey,async()=>({answer:raw.answer,bytes:png}));
  const prompt=bindImagePrompt(created.state,now+1,'77');
  const verified=await answerImage(prompt,{group,user,token,id:'90',now:now+2,replyTo:'77',answer:raw.answer},fixtureKey);
  assert.equal(verified.state.status,'passed');
  assert.equal(verified.state.image,undefined);
  assert.deepEqual(verified.jobs.map(x=>x.action),['delete-message','restore-owned-restriction']);
});
