import assert from 'node:assert/strict';
import worker from './src/index.js';
const env={TELEGRAM_BOT_TOKEN:'placeholder',TELEGRAM_WEBHOOK_SECRET:'test-secret',BOT_ID:'123',BOT_USERNAME:'test',AI_MODEL:'mock',AI:{run(){}},USER_RATE_LIMITER:{limit(){}}};
const req=(p,options)=>new Request('https://test.invalid'+p,options);
const post=(value,body)=>req('/telegram/webhook',{method:'POST',headers:value?{'X-Telegram-Bot-Api-Secret-Token':value}:{},body});
const tests=[['health',req('/health'),200],['missing config',req('/health'),503,{}],['no setup route',req('/_setup'),404],['GET webhook',req('/telegram/webhook'),405],['missing auth',post(null,'{}'),401],['wrong auth',post('wrong','{}'),401],['malformed',post('test-secret','{'),400],['invalid shape',post('test-secret','{}'),400],['large body',post('test-secret','x'.repeat(262145)),413],['valid sample',post('test-secret','{"update_id":1,"message":{}}'),200]];
for(const [label,r,w,e=env] of tests){const got=await worker.fetch(r,e);assert.equal(got.status,w,label);assert.ok(!(await got.text()).includes('test-secret'),label);}
console.log('10/10 foundation and webhook authentication checks passed');
