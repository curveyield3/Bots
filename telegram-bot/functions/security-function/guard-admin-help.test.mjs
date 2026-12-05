// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {storage} from './guard-adapter.test.mjs';
import {GuardStore} from './guard-store.mjs';
import {createChallenge} from './captcha.mjs';
import './guard-image.test.mjs';

const now=4_000_000,group='-1001234567890',user='42',session='500';
const token='abcdef1234567890abcdef123456';
const ev=(kind,extra={})=>({kind,group,user,token,session,now:now+20,...extra});
const approval=(overrides={})=>({group,user,token,session,decision:'approve',role:'administrator',
  actor:'99',observedAt:now+16,...overrides});
function scenario(mode='direct'){
  const db=new DatabaseSync(':memory:'),guard=new GuardStore(storage(db));
  const state={...createChallenge({token,group,user,now,mode,restrictionRef:'fixture:one'}),
    joinId:session,joinedAt:now,image:{proof:'a'.repeat(64)}};
  guard.enroll(state);
  guard.apply(ev('sent',{chat:user,message:'77'}),'prompt');
  return {db,guard,state};
}
const ask=(g,overrides={})=>g.applyAssistance(ev('help-request',{now:now+10,...overrides}),'ask');
const approve=(g,proof=approval(),overrides={})=>g.applyAssistance(ev('help-approve',overrides),'approve',proof);
const actions=(g,t=now+20)=>g.pending(t).map(x=>x.payload.job?.action).filter(Boolean).sort();

test('requesting help leaves permissions unchanged until exact trusted approval',()=>{
  const {db,guard:g}=scenario();
  try{
    assert.equal(approve(g),'ignored');
    assert.equal(ask(g,{user:'43'}),'ignored');
    assert.equal(ask(g),'pending');
    assert.deepEqual(actions(g),[]);
    assert.equal(g.memberChallenge(group,user).remaining,3);
    assert.equal(g.memberChallenge(group,user).expiresAt,now+300);
    assert.equal(ask(g),'duplicate');
    assert.equal(g.apply(ev('help-approve'),'raw-input'),'ignored');
    const restart=new GuardStore(storage(db));
    assert.equal(approve(restart),'passed');
    const state=restart.memberChallenge(group,user);
    assert.equal(state.assistedBy,'99');
    assert.equal(state.image,undefined);
    assert.equal(state.helpRequestedAt,undefined);
    assert.deepEqual(actions(restart),['delete-message','restore-owned-restriction']);
    assert.equal(approve(restart),'duplicate');
    assert.equal(restart.applyAssistance(ev('help-approve'),'different',approval()),'ignored');
  }finally{db.close();}
});
test('approval needs fresh admin scope, exact join session, and active request',()=>{
  const {db,guard:g}=scenario();
  try{
    ask(g);
    for(const p of [null,approval({group:'-9'}),approval({user:'43'}),approval({token:'wrong'}),
      approval({session:'501'}),approval({actor:user}),approval({role:'member'}),
      approval({observedAt:now+9}),approval({observedAt:now+21}),approval({decision:'deny'})])
      assert.equal(approve(g,p),'ignored');
    assert.equal(approve(g,approval({observedAt:now+299}),{now:now+300}),'ignored');
    const later={...createChallenge({token:'fedcba0987654321fedcba098765',group,user,now:now+12,
      mode:'direct',restrictionRef:'fixture:new'}),joinId:'501',joinedAt:now+12};
    g.enroll(later);
    assert.equal(approve(g),'ignored');
    assert.deepEqual(actions(g),[]);
  }finally{db.close();}
});
test('normal answer and admin approval share one terminal transition in either order',()=>{
  for(const first of ['answer','admin']){
    const {db,guard:g}=scenario('request');
    try{
      ask(g);
      const numeric=()=>g.apply(ev('answer',{correct:true}),'normal-answer');
      const [winner,loser]=first==='answer'?[numeric,()=>approve(g)]:[()=>approve(g),numeric];
      assert.equal(winner(),'passed');
      assert.equal(loser(),'ignored');
      assert.deepEqual(actions(g),['approve-join','delete-message']);
    }finally{db.close();}
  }
});
test('waiting past expiry queues cleanup and remove-with-rejoin, never a permanent ban',()=>{
  const {db,guard:g}=scenario();
  try{
    ask(g);
    assert.equal(g.apply(ev('expire',{now:now+300}),'expiration'),'expired');
    assert.deepEqual(actions(g,now+300),['delete-message','remove-with-rejoin']);
    assert.equal(approve(g),'ignored');
  }finally{db.close();}
});
