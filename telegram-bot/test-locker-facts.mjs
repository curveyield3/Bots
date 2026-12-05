import assert from 'node:assert/strict';
import {lockerAnswer} from './src/locker-facts.js';
assert.match(lockerAnswer('sdCRV is not freely transferable',false),/Stake DAO’s transferable/);
assert.match(lockerAnswer('sdCRV is redeemable at par',true),/DEX pools/);
assert.match(lockerAnswer('Liquidity is fine',true),/can’t check current depth/);
assert.equal(lockerAnswer('**sdCRV** trades on DEX pools.',true),'sdCRV trades on DEX pools.');
console.log('Verified sdCRV factual guard and unavailable live-depth fallback');
