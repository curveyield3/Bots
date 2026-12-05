import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decide,muteTotals,floodStep} from './policy.mjs';
import {createChallenge,transition} from './captcha.mjs';
const base={groupEnabled:true,subjectRole:'member'};
const observed=(kind,extra={})=>decide({...base,fact:{kind,authority:'verified-rule',...extra}});
for(const kind of ['admin-impersonation','unauthorized-support','known-scam'])
  test(kind,()=>assert.deepEqual(observed(kind).actions,['delete','ban']));
test('DM evidence distinguishes no relationship from unknown and established',()=>{
  assert.deepEqual(observed('dm-solicitation',{relationship:'verified-absent'}).actions,['delete','ban']);
  assert.deepEqual(observed('dm-solicitation',{relationship:'unknown'}).actions,['review']);
  assert.deepEqual(observed('dm-solicitation',{relationship:'established'}).actions,[]);
});
test('promotion mutes; comparisons do not',()=>{
  assert.equal(observed('external-promotion').muteSeconds,1800);
  assert.deepEqual(observed('neutral-comparison').actions,[]);
});
test('unverified reports, disabled groups, and admins cannot be automatically punished',()=>{
  assert.deepEqual(observed('admin-impersonation',{authority:'model-score'}).actions,['review']);
  for(const overrides of [{groupEnabled:false},{subjectRole:'administrator'},{subjectRole:'unknown'}])
    assert.deepEqual(decide({...base,...overrides,fact:{kind:'known-scam',authority:'verified-rule'}}).actions,[]);
});
const now=5_000_000, day=86400, scope={chat:'-100001',actor:'42',now};
const row=(id,days,extra={})=>({...scope,id,appliedAt:now-days*day,status:'applied',kind:'disciplinary-mute',...extra});
test('third in seven or fifth in thirty, exact boundaries',()=>{
  assert.equal(muteTotals([row('a',0),row('b',1),row('c',6)],scope).ban,true);
  assert.equal(muteTotals([row('a',0),row('b',1),row('c',7)],scope).ban,false);
  assert.equal(muteTotals([0,8,12,16,29].map(x=>row(String(x),x)),scope).ban,true);
  assert.equal(muteTotals([0,8,12,16,30].map(x=>row(String(x),x)),scope).ban,false);
});
test('exclude duplicates, CAPTCHA, overturned, stale, future and other groups',()=>{
  const a=row('a',1);
  const b=row('b',2);
  assert.deepEqual(muteTotals([a,a,b,{...b,status:'overturned'},row('c',0,{kind:'captcha'}),
    row('d',31),row('e',-1),row('f',0,{chat:'-100002'})],scope),{week:1,month:1,ban:false});
});
test('adapted flood counter handles duplicates, expiry, and isolated member keys',()=>{
  const e={chat:'-100001',actor:'42',fingerprint:'same',at:now};
  let state=null;
  for(let n=1;n<=6;n++){
    const out=floodStep(state,{...e,message:String(n),at:now+n});
    state=out.state;assert.equal(out.flood,n===6);
  }
  assert.equal(floodStep(state,{...e,message:'6',at:now+6}).flood,false);
  assert.equal(floodStep(state,{...e,actor:'43',message:'7',at:now+7}).state.seen.length,1);
  assert.equal(floodStep(state,{...e,message:'7',at:now+100}).state.seen.length,1);
});
const bound={token:'abcdefgABCDEFG1234567890',group:'-100001',user:'42',now};
const start=(mode='direct')=>createChallenge({...bound,mode,restrictionRef:'guard-issued-only'});
const step=(s,kind,more={})=>transition(s,{...bound,kind,...more});
test('challenge binds actor, token, group; success queues cleanup and guarded restore',()=>{
  let s=step(start(),'sent',{chat:'-100001',message:'90'}).state;
  s=step(s,'sent',{chat:'42',message:'91'}).state;
  for(const key of [{user:'43'},{group:'-100002'},{token:'wrong'}])
    assert.deepEqual(step(s,'answer',{...key,correct:true}).jobs,[]);
  const out=step(s,'answer',{correct:true});
  assert.equal(out.state.status,'passed');
  assert.deepEqual(out.jobs.map(x=>x.action),['delete-message','delete-message','restore-owned-restriction']);
  assert.equal(out.jobs.at(-1).restrictionRef,'guard-issued-only');
  assert.deepEqual(step(out.state,'answer',{correct:true}).jobs,[]);
});
test('third wrong answer permits rejoin and cleans up',()=>{
  let s=step(start(),'sent',{chat:'42',message:'91'}).state;
  for(let n=0;n<2;n++) s=step(s,'answer',{correct:false}).state;
  const out=step(s,'answer',{correct:false});
  assert.equal(out.state.status,'failed');
  assert.deepEqual(out.jobs.map(x=>x.action),['delete-message','remove-with-rejoin']);
});
test('expiry and join requests do not permanently ban',()=>{
  const s=start('request');
  assert.deepEqual(step(s,'expire',{now:now+299}).jobs,[]);
  assert.equal(step(s,'answer',{correct:true}).jobs[0].action,'approve-join');
  const out=step(s,'answer',{now:now+300,correct:true});
  assert.equal(out.state.status,'expired');
  assert.equal(out.jobs[0].action,'decline-join');
});
test('leaving queues cleanup only; late message gets cleanup once by stable job ID',()=>{
  const s=step(start(),'sent',{chat:'42',message:'91'}).state;
  const out=step(s,'leave');
  assert.deepEqual(out.jobs.map(x=>x.action),['delete-message']);
  const late=step(out.state,'sent',{chat:'42',message:'92'});
  assert.equal(late.jobs[0].id,step(out.state,'sent',{chat:'42',message:'92'}).jobs[0].id);
});
