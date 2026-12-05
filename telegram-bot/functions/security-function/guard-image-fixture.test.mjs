// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {GuardStore} from './guard-store.mjs';
import {createChallenge} from './captcha.mjs';
import {makeImageVerificationFixture} from './guard-image-fixture.mjs';
import './guard-admin-help.test.mjs';

const now=4_000_000,group='-1001234567890',user='42',session='500';
const token='abcdef1234567890abcdef123456', digits='381952';
const bytes=Uint8Array.from([137,80,78,71,13,10,26,10,...new Array(25).fill(0)]);
const input=(extra={})=>({token,group,user,session,id:'90',...extra});
const receipt={token,group,user,session,role:'administrator',decision:'approve',actor:'99',observedAt:now+2};
const response=(extra={})=>input({replyTo:'88',answer:digits,...extra});
function scenario(){
  const db=new DatabaseSync(':memory:'),store=new GuardStore(storage(db));
  const s={...createChallenge({token,group,user,now,mode:'direct',restrictionRef:'fixture:join'}),
    joinId:session,joinedAt:now};
  store.enroll(s);
  store.apply(input({now,kind:'sent',chat:group,message:'70'}),'group-link');
  let at=now+2, prepared=0;
  const fixture=makeImageVerificationFixture(store,{
    group,clock:()=>at,key:Uint8Array.from({length:32},()=>7),
    render:async()=>({bytes,answer:digits}),
    stagePrompt({chat,image}){assert.equal(chat,user);assert.equal(image,bytes);prepared++;return {chat,message:'88'};}
  });
  return {db,store,s,fixture,clock:v=>at=v,staged:()=>prepared,
    actions:()=>store.pending(at).filter(x=>x.payload.job).map(x=>x.payload.job)};
}
test('synthetic image and exact prompt work through SQLite, without saving answer bytes',async()=>{
  const sc=scenario();
  try{
    const {fixture:f,store,db}=sc;
    assert.equal(await f.open(input({session:'501'})),'ignored');
    assert.equal(await f.open(input()),'pending');
    assert.equal(await f.open(input()),'ignored');
    assert.equal(sc.staged(),1);
    for(const values of [{group:'-9'},{user:'43'},{session:'501'},{replyTo:'70'}])
      assert.equal(await f.answer(response(values)),'ignored');
    assert.equal(await f.answer(response({answer:'000000'})),'pending');
    assert.equal(store.memberChallenge(group,user).remaining,2);
    assert.equal(await f.answer(response({answer:'000000'})),'ignored');
    const records=()=>['challenge','work','receipt'].map(t=>db.prepare('SELECT * FROM '+t).all());
    assert.ok(!JSON.stringify(records()).includes('"'+digits+'"'));
    assert.ok(!JSON.stringify(records()).includes(Buffer.from(bytes).toString('base64')));
    assert.equal(await f.answer(response({id:'91'})),'passed');
    const jobs=sc.actions();
    assert.deepEqual(jobs.filter(j=>j.action==='delete-message').map(j=>j.message).sort(),['70','88']);
    assert.equal(jobs.filter(j=>j.action==='restore-owned-restriction').length,1);
    assert.equal(store.memberChallenge(group,user).image,undefined);
  }finally{sc.db.close();}
});
test('two in-flight correct image answers can enqueue only one result',async()=>{
  const sc=scenario();
  try{
    await sc.fixture.open(input());
    const receipts=await Promise.all([sc.fixture.answer(response()),sc.fixture.answer(response({id:'91'}))]);
    assert.deepEqual(receipts.sort(),['conflict','passed']);
    assert.equal(sc.actions().filter(j=>j.action==='restore-owned-restriction').length,1);
  }finally{sc.db.close();}
});
test('an in-flight image answer cannot override help, expiry or a newer join',async()=>{
  for(const contender of ['help','expire','rejoin']){
    const sc=scenario();
    try{
      const {fixture:f,store,s}=sc;
      await f.open(input());
      if(contender==='help')assert.equal(f.requestHelp(input({id:'request'})),'pending');
      const pending=f.answer(response());
      if(contender==='help'){
        assert.equal(f.approveHelp(input({id:'decision'}),receipt),'passed');
      }else if(contender==='expire'){
        sc.clock(now+300);
        assert.equal(store.apply(input({now:now+300,kind:'expire'}),'time'),'expired');
      }else{
        store.enroll({...s,token:'fedcba0987654321fedcba098765',joinId:'501',joinedAt:now+1});
      }
      assert.equal(await pending,contender==='expire'?'ignored':'conflict');
      assert.equal(sc.actions().filter(j=>j.action==='restore-owned-restriction').length,contender==='help'?1:0);
      assert.equal(sc.actions().filter(j=>j.action==='remove-with-rejoin').length,contender==='expire'?1:0);
    }finally{sc.db.close();}
  }
});
