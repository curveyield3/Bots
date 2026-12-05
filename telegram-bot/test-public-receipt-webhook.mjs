import assert from 'node:assert/strict';
import app from './src/index.js';

const hash='0x'+'1'.repeat(64), block='0x2abd747';
const blockHash='0x4393eff3ff022ef0a5c2acd0e0a9d4cc92709fa005807661c1b7006a62456db8';
const to='0x'+'2'.repeat(40), command='/tx fraxtal '+hash;
const out=[], calls=[];
let status='0x1', deny=false, mismatch=false;
const env={PUBLIC_DOCS_QA:'1',PUBLIC_FRAXTAL_RECEIPTS:'1',BOT_USERNAME:'CurveYieldCommunityBot',BOT_ID:'121',
  TELEGRAM_WEBHOOK_SECRET:'test-only',TELEGRAM_BOT_TOKEN:'2345678901:'+('T'.repeat(35)),
  USER_RATE_LIMITER:{limit:async()=>({success:!deny})},
  TELEGRAM_CHAT_STATE:{getByName:()=>({reservePublicQuery:async()=>true})}};
const original=globalThis.fetch;
globalThis.fetch=async(url,request)=>{
  const data=JSON.parse(request.body);
  if(url.startsWith('https://api.telegram.org/')){assert.match(url,/\/sendMessage$/);out.push(data);return Response.json({ok:true});}
  assert(['https://rpc.frax.com/','https://fraxtal.gateway.tenderly.co/','https://fraxtal-rpc.publicnode.com/'].includes(url));
  calls.push(data.method);
  const tx={to,blockNumber:block,blockHash,transactionIndex:'0x0'};
  const result={eth_chainId:'0xfc',eth_getBlockByNumber:{number:block,hash:blockHash,transactions:[mismatch?'0x'+'3'.repeat(64):hash]},
    eth_getTransactionByHash:{...tx,hash,input:'0x'+'a'.repeat(35000)},eth_getTransactionReceipt:{...tx,transactionHash:hash,status}}[data.method];
  return Response.json({jsonrpc:'2.0',id:data.id,result});
};
async function run(update_id,text=command,group=false){
  const message={message_id:update_id,text,from:{id:22,is_bot:false},chat:{id:group?-121:22,type:group?'supergroup':'private'}};
  const req=new Request('https://receipt-test.invalid/telegram/webhook',{method:'POST',headers:{'x-telegram-bot-api-secret-token':env.TELEGRAM_WEBHOOK_SECRET},body:JSON.stringify({update_id,message})});
  const pending=[];assert.equal((await app.fetch(req,env,{waitUntil:promise=>pending.push(promise)})).status,200);
  await Promise.all(pending);
}
try{
  await run(111);assert.match(out.at(-1).text,/succeeded in block/);assert(out.at(-1).text.endsWith('https://fraxscan.com/tx/'+hash));assert.equal(out.at(-1).chat_id,22);assert(!out.at(-1).text.includes('a'.repeat(100)));
  const first=calls.length;await run(111);assert.equal(calls.length,first);assert.equal(out.length,1);
  status='0x0';await run(112);assert.match(out.at(-1).text,/failed in block/);assert.match(out.at(-1).text,/does not identify the cause/);
  mismatch=true;await run(113);assert.match(out.at(-1).text,/couldn.t verify/i);assert(!out.at(-1).text.includes(hash));
  const reads=calls.length;
  await run(114,'/tx@CurveYieldCommunityBot fraxtal '+hash,true);assert.match(out.at(-1).text,/direct message/);assert(!out.at(-1).text.includes(hash));
  await run(115,'/tx ethereum '+hash);assert.match(out.at(-1).text,/public transaction hash/);
  await run(116,hash);assert.match(out.at(-1).text,/don.t share/i);
  deny=true;await run(117);assert.match(out.at(-1).text,/usage limit/);
  env.PUBLIC_FRAXTAL_RECEIPTS='0';await run(118);assert.match(out.at(-1).text,/not enabled/);
  assert.equal(calls.length,reads);
}finally{globalThis.fetch=original;}
console.log('Telegram receipt webhook: success, failure, mismatch, dedup, DM-only, exact network, privacy guard, quota, and disabled flag passed');
