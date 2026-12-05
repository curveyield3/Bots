// CurveYield Bots PR #2; reviewed head 6309f5265e088cf4369a04f0c019a316857c6a46.
// Place in telegram-bot/ in a disposable local checkout. Node >=22.13.
// No network, no real secrets, no Wrangler configuration, no deployed bindings.
import assert from 'node:assert/strict';
import {test, after} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

const unitOnly = process.argv.includes('--unit-only');
const originalFetch = globalThis.fetch;
const unexpected = [];
// Never delegate to the real fetch, even for an unexpected URL.
globalThis.fetch = async () => { unexpected.push('unexpected global fetch'); throw Error('offline_network_denied'); };
after(() => { globalThis.fetch = originalFetch; assert.deepEqual(unexpected, []); });
const {reservePublicSlot, admitPublicQuestion} = await import('./src/public-qa.js');
const {reply} = await import('./src/telegram.js');
const {reserveUpdate} = await import('./src/dedup.js');
const NOW = Date.parse('2026-12-05T03:45:00Z');
const QUESTION = 'How does BoostHub increase yield?';
const BOT = 'CurveYieldCommunityBot';
const TOKEN = '000000:'+ 'LOCAL_TEST_ONLY_'.repeat(3); // synthetic, never transmitted
const SECRET = 'local-fixture-only';
const MODEL = '@cf/zai-org/glm-4.7-flash';
const EMBEDDING = '@cf/baai/bge-small-en-v1.5';
const LIMIT = 'The bot has reached a usage limit. Please try again later.';
const NO_SOURCE = 'I don’t have a current CurveYield source that answers that. I won’t guess.';
const AI_DOWN = 'The AI preview is temporarily unavailable. The basic commands still work.';
const ANSWER = 'Synthetic documentation answer.';
const message = (user, id, text=QUESTION, group=false) => ({message_id:id,text,
  from:{id:user,is_bot:false},chat:group?{id:-777,type:'supergroup'}:{id:user,type:'private'}});

// Same SQLite SQL execution interface as the repository's test-public-qa.mjs.
// This is a mock of DO RPC/transaction semantics, NOT a test of workerd scheduling.
function budget() {
  const db = new DatabaseSync(':memory:');
  let now=NOW, reservations=0, grants=0, failedWrite=false, failRpc=false;
  const names=[];
  const sql={exec(query,...args){
    if(failedWrite && query.startsWith('INSERT') && args[0]==='day') throw Error('synthetic_sql_failure');
    const stmt=db.prepare(query);
    const rows=query.startsWith('SELECT')?stmt.all(...args):(stmt.run(...args),[]);
    return {toArray:()=>rows};
  }};
  const stub={async reservePublicQuery(){
    reservations++;
    if(failRpc) throw Error('synthetic_do_unavailable');
    db.exec('BEGIN IMMEDIATE');
    try { const granted=reservePublicSlot(sql,now); db.exec('COMMIT'); if(granted)grants++; return granted; }
    catch(e){db.exec('ROLLBACK');throw e;}
  }};
  return {binding:{getByName(name){names.push(name);return stub;}}, names,
    get reservations(){return reservations;},get grants(){return grants;},
    setNow(v){now=v;},setFailWrite(v){failedWrite=v;},setFailRpc(v){failRpc=v;},
    counts(){return Object.fromEntries(db.prepare('SELECT kind,uses FROM public_query_counts').all().map(r=>[r.kind,r.uses]));},
    close(){db.close();}};
}
function users(){
  const counts=new Map(), keys=[];
  return {keys,binding:{async limit({key}){keys.push(key);const n=(counts.get(key)||0)+1;counts.set(key,n);return {success:n<=4};}},reset(){counts.clear();}};
}
function captureLogs(){
  const entries=[], old={info:console.info,warn:console.warn};
  for(const method of ['info','warn'])console[method]=(...args)=>{
    try{entries.push(JSON.parse(args[0]));}catch{entries.push({nonJson:true});}
  };
  return {entries,restore(){Object.assign(console,old);}};
}
function mockTelegram({rejectAt=0,transport=false}={}){
  const calls=[],violations=[];
  const fetcher=async (url,init)=>{
    // Record invalid calls even if the source catches the exception.
    if(url!==`https://api.telegram.org/bot${TOKEN}/sendMessage` || init?.method!=='POST'||init.redirect!=='manual'){
      violations.push('unexpected Telegram request');throw Error('offline_network_denied');
    }
    calls.push(JSON.parse(init.body));
    if(transport)throw Error('synthetic_transport_failure');
    if(calls.length===rejectAt)return Response.json({ok:false,error_code:429,description:'Too Many Requests',parameters:{retry_after:7}},{status:429});
    return Response.json({ok:true,result:{message_id:9000+calls.length}});
  };
  return {calls,violations,fetcher};
}

test('G03: 13 concurrent admission calls, exactly 12 slots using real reservePublicSlot SQL',async()=>{
  const b=budget(),u=users();
  try{
    const env={USER_RATE_LIMITER:u.binding,TELEGRAM_CHAT_STATE:b.binding};
    const grants=await Promise.all(Array.from({length:13},(_,i)=>admitPublicQuestion(env,message(i+1,i+1))));
    assert.equal(grants.filter(Boolean).length,12);
    assert.equal(b.reservations,13);assert.equal(b.grants,12);
    assert.deepEqual(b.counts(),{minute:12,day:12});
    assert.deepEqual(new Set(b.names),new Set(['public-docs-budget:v1']));
    b.setNow(NOW+60000);assert.equal(await admitPublicQuestion(env,message(99,99)),true);
    assert.deepEqual(b.counts(),{minute:1,day:13});
  }finally{b.close();}
});
test('G09/R03: fail-closed rollback and later recovery, no budget reset',async()=>{
  const b=budget(),u=users();const env={USER_RATE_LIMITER:u.binding,TELEGRAM_CHAT_STATE:b.binding};
  try{
    assert.equal(await admitPublicQuestion(env,message(1,1)),true);
    b.setFailWrite(true);assert.equal(await admitPublicQuestion(env,message(2,2)),false);
    assert.deepEqual(b.counts(),{minute:1,day:1});
    b.setFailWrite(false);b.setFailRpc(true);assert.equal(await admitPublicQuestion(env,message(3,3)),false);
    assert.deepEqual(b.counts(),{minute:1,day:1});
    b.setFailRpc(false);assert.equal(await admitPublicQuestion(env,message(4,4)),true);
    assert.deepEqual(b.counts(),{minute:2,day:2});
  }finally{b.close();}
});
test('G05/G06/G07: daily cap and UTC renewal using real quota SQL',async()=>{
  const b=budget(),u=users();const env={USER_RATE_LIMITER:u.binding,TELEGRAM_CHAT_STATE:b.binding};
  try{
    for(let i=0;i<100;i++){b.setNow(NOW+Math.floor(i/12)*60000);assert.equal(await admitPublicQuestion(env,message(i+1,i+1)),true);}
    assert.deepEqual(b.counts(),{minute:4,day:100});
    b.setNow(NOW+9*60000);assert.equal(await admitPublicQuestion(env,message(101,101)),false);
    assert.deepEqual(b.counts(),{minute:4,day:100});
    b.setNow(Date.parse('2026-12-06T00:00:00Z'));assert.equal(await admitPublicQuestion(env,message(102,102)),true);
    assert.deepEqual(b.counts(),{minute:1,day:1});
  }finally{b.close();}
});
test('D01/D02/D03: actual dedup module admits one concurrent copy and older distinct ID',async()=>{
  const store=new Map();let puts=0;
  const cache={async match(r){return store.get(r.url);},async put(r,v){puts++;store.set(r.url,v);}};
  const opts={cache,now:NOW,origin:'https://test.invalid'};
  const attempts=await Promise.all(Array.from({length:10},()=>reserveUpdate('unit-dedup',102,opts)));
  assert.equal(attempts.filter(Boolean).length,1);
  assert.equal(await reserveUpdate('unit-dedup',102,opts),false);
  assert.equal(await reserveUpdate('unit-dedup',101,opts),true);
  assert.equal(await reserveUpdate('unit-dedup',101,opts),false);
  assert.equal(puts,2);
});
test('F10/F13: Telegram 429 on second chunk stops the reply; no retry or third chunk',async()=>{
  const t=mockTelegram({rejectAt:2}),logs=captureLogs();
  try{
    assert.equal(await reply({TELEGRAM_BOT_TOKEN:TOKEN},message(1,22),'x'.repeat(7500),t.fetcher),false);
    assert.equal(t.calls.length,2);assert.equal(t.calls[0].text.length,3500);
    assert.deepEqual(t.calls[0].reply_parameters,{message_id:22});
    assert.equal(t.calls[1].reply_parameters,undefined);assert.deepEqual(t.violations,[]);
    assert.deepEqual(logs.entries.filter(x=>x.event==='telegram_api_failed'),[{event:'telegram_api_failed',method:'sendMessage',code:429,category:'rate_limit'}]);
  }finally{logs.restore();}
});
test('F11: transport rejection returns false with sanitized failure category',async()=>{
  const t=mockTelegram({transport:true}),logs=captureLogs();
  try{
    assert.equal(await reply({TELEGRAM_BOT_TOKEN:TOKEN},message(1,23),ANSWER,t.fetcher),false);
    assert.equal(t.calls.length,1);assert.deepEqual(t.violations,[]);
    assert.deepEqual(logs.entries,[{event:'telegram_api_failed',method:'sendMessage',category:'transport_or_invalid_response'}]);
  }finally{logs.restore();}
});

if(!unitOnly){
  // Fail explicitly if the git-ignored release fixture is missing. Do not generate or download it here.
  const read=(path)=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
  const release=read('./.wrangler/knowledge-refresh/release.json');
  assert.match(release.generation,/^docs-[0-9a-f]{20}$/);
  const registry=read('./knowledge/sources.json');
  const source=registry.sources.find(s=>s.source_id==='docs:boosthub/five-ways-boosthub-increases-yield'&&s.status==='CURRENT');
  assert.ok(source,'reviewed BoostHub source must be CURRENT in checked-out registry');
  const exactChunk=release.batches.flat().find(x=>x.metadata.sourceId===source.source_id);
  assert.ok(exactChunk);
  const {default:app}=await import('./src/index.js');
  let nextBot=100000;
  function harness(){
    const b=budget(),u=users(),logs=captureLogs();
    const telegram=mockTelegram();
    const state={embedding:0,retrieval:0,generation:0,failRetrieval:false,failGeneration:false,failEmbedding:false,delivery:'ok',accepted:0};
    const bindingViolations=[];
    const requireMock=(ok,msg)=>{if(!ok){bindingViolations.push(msg);throw Error('invalid_mock_call');}};
    const cacheStore=new Map();
    const cache={async match(r){return cacheStore.get(r.url)?.clone();},async put(r,v){cacheStore.set(r.url,v.clone());}};
    const oldCache=Object.getOwnPropertyDescriptor(globalThis,'caches');
    Object.defineProperty(globalThis,'caches',{configurable:true,value:{default:cache}});
    globalThis.fetch=async(url,init)=>{
      // Return real Response objects entirely locally; validate request before simulating rejection.
      const ok=await telegram.fetcher(url,init);
      if(state.delivery==='reject')return Response.json({ok:false,error_code:429,description:'Too Many Requests',parameters:{retry_after:7}},{status:429});
      state.accepted++;return ok;
    };
    const env={PUBLIC_DOCS_QA:'1',BOT_ID:String(nextBot++),BOT_USERNAME:BOT,
      TELEGRAM_WEBHOOK_SECRET:SECRET,TELEGRAM_BOT_TOKEN:TOKEN,AI_MODEL:MODEL,
      KNOWLEDGE_ACTIVE_GENERATION:release.generation,MAX_OUTPUT_TOKENS:'384',
      USER_RATE_LIMITER:u.binding,TELEGRAM_CHAT_STATE:b.binding,
      AI:{async run(name,input){
        if(name===EMBEDDING){state.embedding++;requireMock(Array.isArray(input.text)&&input.text.length===1&&input.pooling==='cls','embedding payload');
          if(state.failEmbedding)throw Error('synthetic_embedding_outage');return {data:[Array(384).fill(.2)]};}
        requireMock(name===MODEL,'unexpected AI model');state.generation++;
        requireMock(input.max_completion_tokens===280&&input.stream===false&&input.messages?.length===2,'generation request limits');
        requireMock(input.messages[1].content.includes(exactChunk.text),'retrieved evidence absent from prompt');
        if(state.failGeneration)throw Error('synthetic_generation_outage');return {response:ANSWER};
      }},
      VECTORIZE:{async query(vector,options){state.retrieval++;
        requireMock(vector.length===384&&options.namespace===release.generation&&options.topK===5&&options.returnMetadata==='all','Vectorize request');
        if(state.failRetrieval)throw Error('synthetic_vectorize_outage');
        return {matches:[{id:exactChunk.id,score:.8,metadata:{sourceId:source.source_id,status:source.status,version:source.version,url:source.location,
          generation:release.generation,text:exactChunk.text}}]};
      }}
    };
    async function batch(updates){
      const tasks=[];
      const ctx={waitUntil(p){tasks.push(p);}};
      const responses=await Promise.all(updates.map(update=>app.fetch(new Request('https://test.invalid/telegram/webhook',{
        method:'POST',headers:{'x-telegram-bot-api-secret-token':SECRET},body:JSON.stringify(update)}),env,ctx)));
      for(const response of responses){assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true});}
      await Promise.all(tasks); // HTTP 200 is not proof of delivery.
      assert.deepEqual(bindingViolations,[]);assert.deepEqual(telegram.violations,[]);
      return tasks.length;
    }
    function update(id,user=11,text=QUESTION,group=false){return {update_id:id,message:message(user,id,text,group)};}
    function counts(){return [b.grants,state.embedding,state.retrieval,state.generation,telegram.calls.length,state.accepted];}
    function cleanup(){
      globalThis.fetch=async()=>{unexpected.push('unexpected global fetch');throw Error('offline_network_denied');};
      if(oldCache)Object.defineProperty(globalThis,'caches',oldCache);else delete globalThis.caches;
      logs.restore();b.close();
    }
    return {b,u,logs,state,env,telegram,batch,update,counts,cleanup};
  }
  const run=(name,fn)=>test(name,async()=>{const h=harness();try{await fn(h);}finally{h.cleanup();}});
  run('D01/D02/D03: public duplicate and out-of-order delivery',async h=>{
    const first=h.update(102),older=h.update(101);
    assert.equal(await h.batch([first,first]),1);assert.equal(await h.batch([first]),0);
    assert.equal(await h.batch([older]),1);assert.equal(await h.batch([older]),0);
    assert.deepEqual(h.counts(),[2,2,2,2,2,2]);
    assert.deepEqual(h.telegram.calls.map(x=>x.reply_parameters.message_id),[102,101]);
    assert.equal(h.u.keys.length,2);
  });
  run('U01/U02/U04/U06: public user quota shared across DM and explicit group /ask; help exempt',async h=>{
    for(let id=1;id<=4;id++)await h.batch([h.update(id,11,id%2?QUESTION:`/ask@${BOT} ${QUESTION}`,id%2===0)]);
    await h.batch([h.update(5)]);assert.equal(h.telegram.calls.at(-1).text,LIMIT);
    await h.batch([h.update(6,11,'/help')]);assert.match(h.telegram.calls.at(-1).text,/In a DM/);
    assert.deepEqual(h.counts(),[4,4,4,4,6,6]);assert.equal(h.b.reservations,4);
    assert.deepEqual(h.u.keys,Array(5).fill('public-docs:user:11'));
  });
  run('G03: 13 concurrent public webhook requests from distinct users; one refusal',async h=>{
    assert.equal(await h.batch(Array.from({length:13},(_,i)=>h.update(i+1,100+i))),13);
    assert.deepEqual(h.counts(),[12,12,12,12,13,13]);assert.equal(h.b.reservations,13);
    assert.equal(h.telegram.calls.filter(x=>x.text===LIMIT).length,1);
    assert.equal(h.telegram.calls.filter(x=>x.text.startsWith(ANSWER+'\n\nSource:')).length,12);
    assert.deepEqual(h.b.counts(),{minute:12,day:12});
  });
  run('F03/R02: retrieval outage, then new question recovers without refunding reservation',async h=>{
    h.state.failRetrieval=true;await h.batch([h.update(1)]);
    assert.deepEqual(h.counts(),[1,1,1,0,1,1]);assert.equal(h.telegram.calls[0].text,NO_SOURCE);
    assert.equal(h.logs.entries.filter(x=>x.event==='knowledge_retrieval_unavailable').length,1);
    h.state.failRetrieval=false;await h.batch([h.update(2)]);
    assert.deepEqual(h.counts(),[2,2,2,1,2,2]);assert.equal(h.telegram.calls[1].text,ANSWER+'\n\nSource:\n'+source.location);
    assert.deepEqual(h.b.counts(),{minute:2,day:2});
  });
  run('F01/F06/R01: embedding failure, generation failure, then recovery',async h=>{
    h.state.failEmbedding=true;await h.batch([h.update(1)]);assert.equal(h.telegram.calls[0].text,NO_SOURCE);
    assert.deepEqual(h.counts(),[1,1,0,0,1,1]);
    h.state.failEmbedding=false;h.state.failGeneration=true;await h.batch([h.update(2)]);assert.equal(h.telegram.calls[1].text,AI_DOWN);
    assert.deepEqual(h.counts(),[2,2,1,1,2,2]);
    h.state.failGeneration=false;await h.batch([h.update(3)]);assert.equal(h.telegram.calls[2].text,ANSWER+'\n\nSource:\n'+source.location);
    assert.deepEqual(h.counts(),[3,3,2,2,3,3]);
  });
  run('F10/D11/R04: Telegram rejects public answer, duplicate not retried, new update recovers',async h=>{
    h.state.delivery='reject';const first=h.update(1);await h.batch([first]);
    assert.deepEqual(h.counts(),[1,1,1,1,1,0]);
    assert.ok(h.logs.entries.some(x=>x.event==='telegram_api_failed'&&x.category==='rate_limit'&&x.code===429));
    // Generated answer and successful Telegram delivery are tracked separately.
    assert.ok(h.logs.entries.some(x=>x.event==='public_knowledge_answer'&&x.modelCalled===true&&x.delivered===false));
    h.state.delivery='ok';assert.equal(await h.batch([first]),0);assert.deepEqual(h.counts(),[1,1,1,1,1,0]);
    await h.batch([h.update(2)]);assert.deepEqual(h.counts(),[2,2,2,2,2,1]);
    assert.equal(h.telegram.calls[1].reply_parameters.message_id,2);
  });
  run('G10/F05: missing DO and release mismatch fail closed; static help still works',async h=>{
    delete h.env.TELEGRAM_CHAT_STATE;await h.batch([h.update(1)]);assert.equal(h.telegram.calls[0].text,LIMIT);
    h.env.TELEGRAM_CHAT_STATE=h.b.binding;h.env.KNOWLEDGE_ACTIVE_GENERATION='docs-ffffffffffffffffffff';
    if(h.env.KNOWLEDGE_ACTIVE_GENERATION===release.generation)h.env.KNOWLEDGE_ACTIVE_GENERATION='docs-eeeeeeeeeeeeeeeeeeee';
    await h.batch([h.update(2)]);assert.match(h.telegram.calls[1].text,/temporarily unavailable/);
    await h.batch([h.update(3,11,'/help')]);assert.match(h.telegram.calls[2].text,/In a DM/);
    assert.deepEqual(h.counts(),[0,0,0,0,3,3]);assert.equal(h.u.keys.length,1);
  });
}
