import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createChallenge} from './captcha.mjs';
import {GuardStore} from './guard-store.mjs';
import {runGuardAlarm} from './guard-cleanup.mjs';
import {makeFixtureMemberAction} from './guard-member.mjs';
import {storage} from './guard-adapter.test.mjs';
import './guard-flow.test.mjs';

const group='-1001234567890',user='42',token='abcdefghijklmnopqrstuvwxyzABC123';
const originalAt=4_000_000, base={token,group,user,now:originalAt};
function fixture({pass=true,changeDuringRead=false,fixtureReject=false,loseReply=false}={}) {
  const db=new DatabaseSync(':memory:'), store=new GuardStore(storage(db));
  store.enroll({...createChallenge({...base,mode:'direct',restrictionRef:'fixture:one'}),
    joinedAt:originalAt,joinId:'111'});
  let now=pass?originalAt+1:originalAt+300;
  store.apply({...base,now,kind:pass?'answer':'expire',correct:pass},'decide');
  const live={group,user,session:'111',revision:'v1',restrictionOwner:'guard',restrictionRef:'fixture:one',
    present:true,role:'member',observedAt:now};
  let writes=0;const effects=[], completed=new Set();
  const member=makeFixtureMemberAction(store,{group,clock:()=>now,call:async(method,args,key)=>{
    if(method==='fixtureReadMember'){
      const old={...live,observedAt:now};
      if(changeDuringRead)live.revision='v2';
      return {ok:true,member:old};
    }
    writes++;
    if(fixtureReject||args.expectedRevision!==live.revision || args.session!==live.session ||
        args.expectedRestriction!==live.restrictionRef || args.expectedRole!==live.role)
      return {ok:true,outcome:'precondition-changed'};
    if(completed.has(key))return {ok:true,outcome:'already-applied'};
    completed.add(key);effects.push([method,args]);
    if(loseReply)throw new Error('Response dropped after applying fixture action');
    return {ok:true,outcome:'applied'};
  }});
  return {db,store,live,effects,writes:()=>writes,advance:n=>{now+=n;},
    run:()=>runGuardAlarm(store,{group,clock:()=>now,member}),
    due:()=>store.pending(now)};
}
test('passing restores only the same guard restriction',async()=>{
  const f=fixture();await f.run();await f.run();
  assert.equal(f.writes(),1);assert.equal(f.effects[0][0],'fixtureRestoreIfCurrent');
  assert.equal(f.effects[0][1].expectedRestriction,'fixture:one');assert.equal(f.due().length,0);f.db.close();
});
test('expiry requests temporary removal with rejoin only once',async()=>{
  const f=fixture({pass:false});await f.run();await f.run();
  assert.equal(f.writes(),1);assert.equal(f.effects[0][0],'fixtureRemoveWithRejoinIfCurrent');f.db.close();
});
test('admin role, mod restriction, or new membership blocks action before any mutator',async()=>{
  for(const change of [{role:'administrator'},{restrictionOwner:'admin'},{restrictionRef:'fixture:other'},
    {session:'112'},{present:false},{group:'-100987'}, {user:'7'}]){
    const f=fixture({pass:false});Object.assign(f.live,change);await f.run();
    assert.equal(f.writes(),0,JSON.stringify(change));assert.equal(f.due().length,0);f.db.close();
  }
});
test('new local challenge blocks expiry even if role lookup would say the old session',async()=>{
  const f=fixture({pass:false});
  f.store.enroll({...createChallenge({...base,now:originalAt+301,token:token+'2',mode:'direct',restrictionRef:'fixture:two'}),
    joinedAt:originalAt+301,joinId:'112'});
  await f.run();assert.equal(f.writes(),0);f.db.close();
});
test('a race between the verified read and mutation cannot apply stale action',async()=>{
  const f=fixture({changeDuringRead:true});await f.run();
  assert.equal(f.writes(),1);assert.equal(f.effects.length,0);f.db.close();
});
test('lost response retries by operation key without applying the same action twice',async()=>{
  const f=fixture({loseReply:true});await f.run();f.advance(2);await f.run();await f.run();
  assert.equal(f.writes(),2);assert.equal(f.effects.length,1);f.db.close();
});
