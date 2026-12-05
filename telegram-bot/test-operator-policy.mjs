import assert from 'node:assert/strict';
import {canProposeMonitorOperation as check, permissionClasses} from './src/operator-policy.js';
const base={identity:{id:11,is_bot:false},chat:{type:'private',id:11},name:'verify-monitor',target:'incident-ledger',args:{},registry:[{telegram_user_id:11,role:'operator',permissions:['monitor:diagnostic'],status:'active',added_at:1770000000000,added_by:22}]};
assert.equal(check(base).class,'B');
assert.deepEqual(Object.keys(permissionClasses),['A','B','C','D']);
for(const patch of [
 {name:'deploy'},{target:'arbitrary'},{args:{url:'https://example.invalid'}},{identity:{id:12,is_bot:false,username:'operator'}},
 {chat:{type:'group',id:11}},{chat:{type:'private',id:12}},{identity:{id:11,is_bot:true}},
 {registry:[]},{registry:[...base.registry,...base.registry]},
 ...[{status:'disabled'},{role:'reader'},{added_by:0},{permissions:[]}].map(p=>({registry:[{...base.registry[0],...p}]})),
])assert.equal(check({...base,...patch}),null);
console.log('Phase 6.1/6.2: predefined private diagnostic allowlist and immutable enrolled actor verified; all broader actions fail closed.');

