import assert from 'node:assert/strict';
import {test} from 'node:test';
import {extractFixtureEvidence} from './guard-evidence.mjs';
import {normalizeModeration,evaluateModeration} from './guard-moderation.mjs';
import './guard-moderation.test.mjs';

const group='-1001234567890',now=4_000_000,secret='s'.repeat(32);
const policy={group,identityRosterComplete:true,authorizedIds:['99'],
  scamURLs:['https://not-real.invalid/claim'],externalHosts:['other-project.invalid']};
function make(text,meta={},kind='message'){
  return {update_id:7,[kind]:{chat:{id:Number(group),type:'supergroup'},from:{id:42,is_bot:false},
    message_id:9,date:now-2,edit_date:now-1,text,...meta}};
}
const hidden={type:'text_link',offset:6,length:4,url:'https://not-real.invalid/claim'};
async function run(update,extra={}){
  const e=await normalizeModeration(update,group,now,secret);
  const scope={group,user:e?.user,message:e?.message,revision:e?.revision,observedAt:now};
  const r=await extractFixtureEvidence(update,group,now,secret,{
    policy:extra.policy??policy,role:{...scope,value:'member',...extra.role},
    relationship:extra.relationship&&{...scope,...extra.relationship}
  });
  const actions=evaluateModeration(r.event,r.evidence,null,now).actions;
  return {...r,actions};
}
const ban=['delete','ban'],mute=['delete','mute'],review=['review'],pass=[];
const rows=[
  ['exact listed scam link',make('Click https://not-real.invalid/claim'),ban],
  ['hidden link in caption',make(undefined,{caption:'Click here',caption_entities:[hidden]}),ban],
  ['bare known scam link',make('https://not-real.invalid/claim'),review],
  ['host suffix mismatch',make('Click https://not-real.invalid.extra.invalid/claim'),pass],
  ['different path',make('Click https://not-real.invalid/info'),pass],
  ['multiple candidate destinations',make('Click https://safe.invalid/ instead of https://not-real.invalid/claim'),review],
  ['different fragment',make('Click https://not-real.invalid/claim#other'),pass],
  ['different query',make('Click https://not-real.invalid/claim?q=other'),pass],
  ['credentials in URL',make('Click https://x@not-real.invalid/claim'),pass],
  ['reported scam',make('Click https://not-real.invalid/claim is what the scammer wrote'),pass],
  ['quoted message',make('“Click https://not-real.invalid/claim”'),pass],
  ['blockquote entity',make('Click here',{entities:[hidden,{type:'blockquote',offset:0,length:10}]}),pass],
  ['forwarded message',make('Click https://not-real.invalid/claim',{forward_origin:{type:'hidden_user'}}),pass],
  ['invalid link offsets',make('Click here',{entities:[{...hidden,offset:16}]}),pass],
  ['asserts official identity',make("I'm CurveYield support."),ban],
  ['generic admin claim',make("I'm an admin for another project."),review],
  ['lookalike display name alone',make('Hello!',{from:{id:42,is_bot:false,first_name:'CurveYield Support'}}),pass],
  ['denial',make("I'm not a CurveYield admin."),pass],
  ['roleplay or exercise',make("I'm CurveYield support for this training demo."),review],
  ['unauthorized support pitch',make('I can fix your wallet, DM me.'),ban],
  ['ordinary peer help',make('I can help you find the wallet docs.'),pass],
  ['DM without proof',make('DM me.'),review],
  ['DM question',make('Can I DM you?'),pass],
  ['DM advice in open chat',make('Please do not DM me for support.'),pass],
  ['external investment pitch',make('Deposit into https://other-project.invalid/'),mute],
  ['neutral comparison',make('I compared the docs at https://other-project.invalid/ with ours.'),pass],
  ['unknown external pitch',make('Buy TOKEN now.'),review],
  ['promotion on edit',make('Invest in https://other-project.invalid/',{},'edited_message'),mute]
];
for(const [name,update,want] of rows)test('evidence: '+name,async()=>{
  const r=await run(update);
  assert.deepEqual(r.actions,want);
  assert.doesNotMatch(JSON.stringify({event:r.event,evidence:r.evidence}),/https:|here|wallet|not-real|other-project/);
});

test('role freshness, exact scope and complete identity roster are required',async()=>{
  const claim=make("I'm CurveYield admin.");
  for(const role of [{value:'administrator'},{observedAt:now-16},{group:'-999'},{revision:'old'}])
    assert.equal((await run(claim,{role})).evidence,null);
  for(const p of [{...policy,identityRosterComplete:false},{...policy,authorizedIds:[]},{...policy,group:'-999'}])
    assert.deepEqual((await run(claim,{policy:p})).actions,review);
  assert.deepEqual((await run(claim,{policy:{...policy,authorizedIds:['42']}})).actions,pass);
});
test('relationship proof requires a fresh exact target for a ban',async()=>{
  const ask=make('@other1, DM me.');
  const proof={targetId:'50',targetUsername:'other1',value:'verified-absent'};
  assert.deepEqual((await run(ask,{relationship:proof})).actions,ban);
  assert.deepEqual((await run(ask,{relationship:{...proof,value:'established'}})).actions,pass);
  for(const override of [{targetUsername:'other2'},{targetId:'42'},{revision:'other'},
    {observedAt:now-16},{value:'unknown'}])
    assert.deepEqual((await run(ask,{relationship:{...proof,...override}})).actions,review);
  const reply=make('DM me.',{reply_to_message:{from:{id:50}}});
  assert.deepEqual((await run(reply,{relationship:proof})).actions,ban);
  assert.deepEqual((await run(make('DM me.'),{relationship:proof})).actions,review);
});
test('evidence does not survive a change to link, edit, quote or reply target',async()=>{
  const ask=make('Click here',{entities:[hidden],reply_to_message:{from:{id:50}}});
  const r=await run(ask);
  assert.deepEqual(r.actions,ban);
  for(const replacement of [
    make('Click here',{entities:[{...hidden,url:'https://another.invalid/claim'}]}),
    make('Click here',{entities:[hidden]},'edited_message'),
    make('Click here',{entities:[hidden,{type:'blockquote'}],reply_to_message:{from:{id:50}}}),
    make('Click here',{entities:[hidden],reply_to_message:{from:{id:51}}})
  ]){
    const next=await normalizeModeration(replacement,group,now,secret);
    assert.notEqual(next.revision,r.event.revision);
    assert.deepEqual(evaluateModeration(next,r.evidence,null,now).actions,pass);
  }
});
