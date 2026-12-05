// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {GuardStore} from './guard-store.mjs';
import {normalizeModeration} from './guard-moderation.mjs';
import {makeModerationActionFixture} from './guard-moderation-actions.mjs';
import './guard-image-fixture.test.mjs';

const now=4_000_000,group='-1001234567890',user='42',secret='f'.repeat(32);
function scenario(){
  const db=new DatabaseSync(':memory:'),store=new GuardStore(storage(db)),calls=[],receipts=new Map();
  let clock=now;
  const role=()=>({group,user,role:'member',at:clock});
  const mocks={
    async readRole(){return role();},
    async apply(work){calls.push(work);return {id:work.id,status:'applied'};}
  };
  async function propose(kind,{message=99,id=103,edit=false,when=now-1}={}){
    const m={chat:{id:Number(group),type:'supergroup'},from:{id:42,is_bot:false},
      message_id:message,date:when,edit_date:when,text:kind?'Message for offline policy fixture.':'Corrected text.'};
    const e=await normalizeModeration({update_id:id,[edit?'edited_message':'message']:m},group,clock,secret);
    store.observeModeration(e,{group,user,message:e.message,revision:e.revision,role:'member',
      observedAt:clock,verifiedFacts:kind?[kind]:[]},clock);
    return e;
  }
  return {db,store,calls,receipts,propose,role,mocks,advance:n=>{clock+=n;},
    run:makeModerationActionFixture(store,{clock:()=>clock,transport:mocks,receipts})};
}
test('known scam is deleted and banned once with independently applied receipts',async()=>{
  const sc=scenario();
  try{
    const e=await sc.propose('known-scam');
    const next=await Promise.all([sc.run(e),sc.run(e)]);
    assert.deepEqual(next.flat().map(x=>x.action).sort(),['ban','delete']);
    assert.deepEqual(sc.calls.map(x=>x.action).sort(),['ban','delete']);
    assert.ok(next.flat().every(x=>x.status==='applied'));
    assert.deepEqual(await sc.run(e),[]);
  }finally{ sc.db.close(); }
});
test('an ambiguous delete does not count as applied or prevent a separate mute',async()=>{
  const sc=scenario();
  try{
    sc.mocks.apply=async work=>{
      sc.calls.push(work);
      return work.action==='delete'?{id:'other',status:'applied'}:{id:work.id,status:'applied'};
    };
    const e=await sc.propose('external-promotion');
    const [d,m]=await sc.run(e);
    assert.equal(d.status,'unconfirmed');
    assert.equal(m.status,'applied');
    assert.equal(m.seconds,1800);
    assert.equal(m.kind,'disciplinary-mute');
    assert.equal(m.escalationProposed,false);
    assert.deepEqual(await sc.run(e),[]);
    assert.equal(sc.calls.length,2);
  }finally{ sc.db.close(); }
});
test('no action for stale proposal, revised message, changed role or wrong fresh-role scope',async()=>{
  const sc=scenario();
  try{
    const event=await sc.propose('known-scam');
    const edit=await sc.propose(null,{id:104,edit:true,when:now});
    assert.deepEqual(await sc.run(event),[]);
    assert.deepEqual(await sc.run(edit),[]);
    const e=await sc.propose('known-scam',{message:100});
    for(const overrides of [{role:'administrator'},{group:'-9'},{user:'43'},{at:now-11}]){
      sc.mocks.readRole=async()=>({...sc.role(),...overrides});
      assert.deepEqual(await sc.run(e),[]);
    }
    sc.mocks.readRole=async()=>sc.role();
    sc.advance(60);
    assert.deepEqual(await sc.run(e),[]);
    assert.equal(sc.calls.length,0);
  }finally{ sc.db.close(); }
});
test('role and revision are rechecked after the first separate action',async()=>{
  for(const change of ['edit','promoted']){
    const sc=scenario();
    try{
      const e=await sc.propose('known-scam');
      sc.mocks.apply=async work=>{
        sc.calls.push(work);
        if(change==='edit')await sc.propose(null,{id:104,edit:true,when:now});
        else sc.mocks.readRole=async()=>({...sc.role(),role:'administrator'});
        return {id:work.id,status:'applied'};
      };
      assert.deepEqual((await sc.run(e)).map(x=>x.action),['delete']);
    }finally{ sc.db.close(); }
  }
});
test('only upheld applied mutes can flag an escalation, not queued or overturned actions',async()=>{
  for(const overturned of [false,true]){
    const sc=scenario();
    try{
      for(const [id,status] of [['old-1','applied'],['old-2',overturned?'overturned':'applied'],['old-3','pending']])
        sc.receipts.set(id,{id,status,chat:group,actor:user,kind:'disciplinary-mute',appliedAt:now-500});
      const e=await sc.propose('external-promotion');
      const [,mute]=await sc.run(e);
      assert.equal(mute.escalationProposed,!overturned);
      assert.deepEqual(sc.calls.map(x=>x.action),['delete','mute']);
    }finally{sc.db.close();}
  }
});
