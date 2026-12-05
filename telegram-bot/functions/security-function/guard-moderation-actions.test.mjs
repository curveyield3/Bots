// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ModerationFixtureLedger} from './guard-moderation-ledger.mjs';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {GuardStore} from './guard-store.mjs';
import {normalizeModeration} from './guard-moderation.mjs';
import {makeModerationActionFixture} from './guard-moderation-actions.mjs';
import './guard-image-fixture.test.mjs';

const now=4_000_000,group='-1001234567890',user='42',secret='f'.repeat(32);
function scenario(file=':memory:'){
  const db=new DatabaseSync(file),store=new GuardStore(storage(db)),calls=[];
  const ledger=new ModerationFixtureLedger(store.storage);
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
  return {db,store,calls,ledger,propose,role,mocks,advance:n=>{clock+=n;},
    run:makeModerationActionFixture(store,{clock:()=>clock,transport:mocks,ledger})};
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
function seed(sc,id,at,{status='applied',chat=group,actor=user,action='mute'}={}){
  sc.ledger.claim({id,chat,actor,action},at);
  if(status!=='pending')sc.ledger.settle(id,status==='overturned'?'applied':status,at);
  if(status==='overturned')sc.ledger.overturn(id,{chat,actor});
}
test('only upheld applied mutes escalate; unrelated users, groups and CAPTCHA never count',async()=>{
  for(const overturned of [false,true]){
    const sc=scenario();
    try{
      seed(sc,'old-1',now-500);
      seed(sc,'old-2',now-500,{status:overturned?'overturned':'applied'});
      seed(sc,'old-3',now-500,{status:'pending'});
      seed(sc,'old-4',now-500,{chat:'-10'});
      seed(sc,'old-5',now-500,{actor:'77'});
      seed(sc,'old-6',now-500,{action:'captcha'});
      const e=await sc.propose('external-promotion');
      assert.deepEqual((await sc.run(e)).map(x=>x.action),overturned?['delete','mute']:['delete','mute','ban']);
      if(!overturned)assert.equal(sc.calls[2].reason,'repeat-mutes');
      assert.deepEqual(await sc.run(e),[]);
    }finally{sc.db.close();}
  }
});
test('fifth upheld mute within thirty days escalates even outside the weekly window',async()=>{
  const sc=scenario();
  try{
    for(let i=0;i<5;i++)seed(sc,'old-'+i,now-(i===4?30:9+i*4)*86_400);
    const e=await sc.propose('external-promotion');
    assert.deepEqual((await sc.run(e)).map(x=>x.action),['delete','mute','ban']);
    assert.equal(sc.ledger.prune(now+2*86_400),1);
  }finally{sc.db.close();}
});
test('durable claims and ambiguous receipts prevent replay after reopening the database',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'guard-action-test-')),file=join(dir,'guard.db');
  try{
    let sc=scenario(file);
    const e=await sc.propose('known-scam');
    const incident=[group,user,e.message].join(':');
    sc.ledger.claim({id:incident+':delete',chat:group,actor:user,action:'delete',revision:e.revision},now);
    sc.mocks.apply=async work=>{sc.calls.push(work);throw new Error('Simulated lost receipt');};
    assert.deepEqual((await sc.run(e)).map(x=>[x.action,x.status]),[['ban','unconfirmed']]);
    sc.db.close();
    sc=scenario(file);
    try{
      assert.equal(sc.ledger.get(incident+':delete').status,'pending');
      assert.equal(sc.ledger.get(incident+':ban').status,'unconfirmed');
      assert.deepEqual(await sc.run(e),[]);
      assert.deepEqual(sc.calls,[]);
    }finally{sc.db.close();}
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('upheld mute count is checked again immediately before escalation',async()=>{
  const sc=scenario();
  try{
    seed(sc,'old-1',now-500);
    seed(sc,'old-2',now-500);
    const e=await sc.propose('external-promotion');
    let n=0;
    sc.mocks.readRole=async()=>{
      if(++n===3)sc.ledger.overturn('old-2',{chat:group,actor:user});
      return sc.role();
    };
    assert.deepEqual((await sc.run(e)).map(x=>x.action),['delete','mute']);
    assert.equal(n,3);
  }finally{sc.db.close();}
});

test('a flood burst deletes each still-current post and mutes only once',async()=>{
  const sc=scenario();
  try{
    const burst=[];
    for(let i=0;i<6;i++)burst.push(await sc.propose('neutral',{message:200+i,id:300+i}));
    const result=await sc.run(burst[5]);
    assert.deepEqual(result.filter(x=>x.action==='delete').map(x=>x.message).sort(),['200','201','202','203','204','205']);
    assert.equal(result.filter(x=>x.action==='mute').length,1);
    for(const item of result.filter(x=>x.action==='delete'))assert.equal(item.revision,burst.find(e=>e.message===item.message).revision);
    assert.deepEqual(await sc.run(burst[5]),[]);
  }finally{sc.db.close();}
});
test('a flood deletion skips edited posts, including a post edited while actions run',async()=>{
  const sc=scenario();
  try{
    const burst=[];
    for(let i=0;i<6;i++)burst.push(await sc.propose('neutral',{message:200+i,id:300+i}));
    await sc.propose(null,{message:201,id:308,edit:true,when:now});
    sc.mocks.apply=async work=>{
      sc.calls.push(work);
      if(work.message==='200')
        await sc.propose('neutral',{message:202,id:309,edit:true,when:now});
      return {id:work.id,status:'applied'};
    };
    const result=await sc.run(burst[5]);
    assert.deepEqual(result.filter(x=>x.action==='delete').map(x=>x.message).sort(),['200','203','204','205']);
    assert.equal(result.filter(x=>x.action==='mute').length,1);
  }finally{sc.db.close();}
});
