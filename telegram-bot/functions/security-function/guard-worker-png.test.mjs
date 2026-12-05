// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {renderGuardWorkerPng} from './guard-worker-png.mjs';
test('Worker CAPTCHA image is bounded, decodes and omits answer metadata',async()=>{
  const answers=new Set();
  for(let i=0;i<16;i++){
    const {answer,bytes}=await renderGuardWorkerPng();
    answers.add(answer); assert.match(answer,/^[0-9]{6}$/);
    const png=Buffer.from(bytes),offset=33,n=png.readUInt32BE(offset);
    assert.equal(png.toString('ascii',12,16),'IHDR');
    assert.equal(png.toString('ascii',offset+4,offset+8),'IDAT');
    assert.equal(png.toString('ascii',offset+16+n,offset+20+n),'IEND');
    const width=png.readUInt32BE(16),height=png.readUInt32BE(20),scanlines=inflateSync(png.subarray(offset+8,offset+8+n));
    assert.equal(scanlines.length,(width+1)*height);
    assert.ok(scanlines.filter(x=>x>=24&&x<=50).length>1200);
    assert.ok(!png.includes(Buffer.from(answer)));
  }
  assert.ok(answers.size>=15);
});
