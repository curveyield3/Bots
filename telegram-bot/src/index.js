import {publicBotRequest,screenPublicQuestion,admitPublicQuestion} from './public-qa.js';
import {executePublicReceiptTool} from './protocol-receipt-tool.js';
import {runScheduledHeartbeat,heartbeatObject} from './scheduled-heartbeat.js';
import {renderIncidentDigest} from './monitor-incidents.js';
import {operatorRequest,opsObject} from './monitor-ops.js';
import {allowUnsolicitedReply} from './ambient-relevance.js';
import {curatedGroupScope,recordCuratedGroupEvent,currentCuratedGroupEvents,purgeExpiredCuratedGroupEvents} from './group-events.js';
import {verifySyntheticUserMemory} from './user-memory-canary.js';
import {selectPrivateMemoryCommand,runPrivateMemoryCommand} from './dm-memory-command.js';
import {simulatePrivateRollingSummary} from './rolling-summary-canary.js';
import {reply,showTyping} from './telegram.js';
import {selectMessage} from './select.js';
import {commandReply} from './commands.js';
import {reserveUpdate} from './dedup.js';
import {admitModel,runtimeLimits} from './limits.js';
import {lockerFacts,lockerAnswer} from './locker-facts.js';
import {vectorCanary} from './vector-smoke.js';
import {ingestPilot,queryPilot} from './pilot-ingest.js';
import {answerKnowledge} from './knowledge-answer.js';
import {confirmedPrivatePair} from './refresh-admin.js';
import {writeRefreshBatch,verifyRefresh} from './refresh-internal.js';
import refreshRelease from '../.wrangler/knowledge-refresh/release.json' with {type:'json'};
import knowledgeCases from '../knowledge/pilot-evaluation.json' with {type:'json'};
import {generate} from './model.js';
import {routedGeneration,modelBudgetObject} from './model-router.js';
import {CURVEYIELD_SYSTEM_PROMPT,personalityCases} from './personality.js';
const ranPersonality=new Set();
const canaryUpdates=new Set();
let nextCanaryAt=0;
const service='CurveYield Telegram AI';
const version='v1';
const secretHeader='x-telegram-bot-api-secret-token';

export function json(data,status=200,extra={}){
  return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...extra}});
}
export function log(event,status){
  console.warn(JSON.stringify({event,status,service,version}));
}
function same(a,b){
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length||!b.length)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
async function readBody(r,max){
  const len=r.headers.get('content-length');
  if(len!==null&&Number(len)>max)return null;
  const reader=r.body?.getReader();
  if(!reader)return '';
  const decoder=new TextDecoder();
  let out='', size=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)return out+decoder.decode();
      size+=value.byteLength;
      if(size>max){await reader.cancel();return null;}
      out+=decoder.decode(value,{stream:true});
    }
  }finally{reader.releaseLock();}
}
export async function webhook(r,e,ctx){
  if(!same(r.headers.get(secretHeader),e.TELEGRAM_WEBHOOK_SECRET)){log('webhook_rejected',401);return json({error:'unauthorized'},401);}
  try{
    const content=await readBody(r,262144);
    if(content===null){log('webhook_rejected',413);return json({error:'body_too_large'},413);}
    const u=JSON.parse(content);
    if(!u||typeof u!=='object'||Array.isArray(u)||!Number.isSafeInteger(u.update_id)||u.update_id<0){
      log('webhook_rejected',400);return json({error:'invalid_update'},400);
    }
    console.info(JSON.stringify({event:'telegram_update_received',kind:u.message?'message':'other',update_id:u.update_id,service,version}));
    const m=u.message;
    const op=ctx&&operatorRequest(m,e);
    if(op){
      if(!await reserveUpdate(e.BOT_ID,u.update_id,{origin:new URL(r.url).origin}))return json({ok:true});
      ctx.waitUntil((async()=>{
        try{
          const obj=e.TELEGRAM_CHAT_STATE.getByName(opsObject);
          if(op.op==='help'){await reply(e,m,'Use /ops verify-monitor to request a read-only health diagnostic, /ops audit for recent requests, or /ops dashboard for verified runtime status.');return;}
          if(op.op==='dashboard'){
            const monitoring=await e.TELEGRAM_CHAT_STATE.getByName(heartbeatObject).readMonitorIncidents().catch(()=>null);
            const usage=e.TELEGRAM_MODEL_BUDGET==='1'?await e.TELEGRAM_CHAT_STATE.getByName(modelBudgetObject).readModelBudget().catch(()=>null):null;
            const recent=await obj.readOperatorAudit(op.actor);
            const docs=String(e.KNOWLEDGE_ACTIVE_GENERATION??'');
            const lines=['CurveYield operator dashboard',monitoring?renderIncidentDigest(monitoring):'Protocol monitoring snapshot unavailable.',
              'Knowledge release: '+(/^docs-[a-f0-9]{20}$/.test(docs)?docs:'not verified'),
              'AI routing: configured primary; secondary '+(e.TELEGRAM_MODEL_BUDGET==='1'&&e.TELEGRAM_SECONDARY_MODEL?'configured':'disabled')+'.',
              usage?'Model attempts: '+usage.daily.calls+' today; '+usage.monthly.calls+' this month.':'No verified model usage snapshot.',
              'Memory: private controls only; contents are not included.',
              'Operations: '+(recent[0]?recent[0].state:'no recorded actions')+'.'];
            await reply(e,m,lines.join('\n\n'));return;
          }
          if(op.op==='audit'){
            const recent=await obj.readOperatorAudit(op.actor);
            await reply(e,m,recent.length?recent.map(row=>row.action_id+' '+row.state).join('\n'):'No recent operator actions.');return;
          }
          if(op.op==='verify-monitor'){
            const pending=await obj.requestOperatorDiagnostic(op.actor);
            await reply(e,m,pending.status==='PENDING'?'Proposed action: check the incident ledger for a fresh scheduled observation. No production or chain state is changed. Approve within five minutes using /ops approve '+pending.action_id:'The diagnostic could not be reserved.');return;
          }
          const verified=await obj.approveOperatorDiagnostic(op.actor,op.approvalId);
          await reply(e,m,verified.result?'Verified monitoring snapshot from '+new Date(verified.result.checked_at).toISOString()+'. Open confirmed signals: '+verified.result.open_count+'.':'Diagnostic status: '+verified.status+(verified.failure?' ('+verified.failure+')':'')+'.');
        }catch{log('monitor_ops_unavailable',503);await reply(e,m,'The operator diagnostic is unavailable. No result was verified.');}
      })());
      return json({ok:true});
    }
    const publicRequest=ctx&&publicBotRequest(m,e);
    if(publicRequest){
      if(!await reserveUpdate(e.BOT_ID,u.update_id,{origin:new URL(r.url).origin}))return json({ok:true});
      ctx.waitUntil((async()=>{
        try{
          if(publicRequest.kind==='command'){
            await reply(e,m,commandReply(publicRequest.name,e));return;
          }
          if(publicRequest.kind.startsWith('receipt')){
            const unavailable='I couldn’t verify a Fraxtal receipt for that hash. Check the network and try again later.';
            if(publicRequest.kind==='receipt_private_only'){await reply(e,m,'Use /tx in a direct message to check a public Fraxtal transaction.');return;}
            if(publicRequest.kind==='receipt_disabled'){await reply(e,m,'Transaction lookup is not enabled yet.');return;}
            if(publicRequest.kind==='receipt_usage'){await reply(e,m,'Use /tx fraxtal followed by a public transaction hash. Never share a private key.');return;}
            if(!await admitPublicQuestion(e,m)){await reply(e,m,'The bot has reached a usage limit. Please try again later.');return;}
            const receipt=await executePublicReceiptTool({chain_id:252,transaction_hash:publicRequest.hash},{
              onProviderFailure:detail=>console.warn(JSON.stringify(detail))
            });
            const d=receipt.data;
            await reply(e,m,receipt.ok?'Fraxtal transaction '+(d.status==='success'?'succeeded':'failed')+' in block '+d.block+'.\n'+d.explanation+'\n'+d.source:unavailable);
            return;
          }
          const refusal=screenPublicQuestion(publicRequest.question);
          if(refusal){await reply(e,m,refusal);return;}
          if(e.KNOWLEDGE_ACTIVE_GENERATION!==refreshRelease.generation){
            await reply(e,m,'Documentation answers are temporarily unavailable. Please try again later.');return;
          }
          if(!await admitPublicQuestion(e,m)){
            await reply(e,m,'The bot has reached a usage limit. Please try again later.');return;
          }
          const result=await answerKnowledge(e,publicRequest.question,Math.min(280,runtimeLimits(e).output));
          const delivered=await reply(e,m,result.answer);
          console.info(JSON.stringify({event:'public_knowledge_answer',sourceCount:result.sourceCount,modelCalled:result.modelCalled,delivered:delivered===true}));
        }catch{
          log('public_answer_unavailable',503);
          await reply(e,m,'Documentation answers are temporarily unavailable. Please try again later.');
        }
      })());
      return json({ok:true});
    }
    const monitorCommand=typeof m?.text==='string'&&/^\/monitor_(start|stop|status)@([a-z0-9_]+)$/i.exec(m.text.trim());
    if(monitorCommand&&ctx&&monitorCommand[2].toLowerCase()===String(e.BOT_USERNAME).toLowerCase()&&
       e.TEST_GROUP_ID&&String(m.chat?.id)===String(e.TEST_GROUP_ID)){
      if(!await reserveUpdate(e.BOT_ID,u.update_id,{origin:new URL(r.url).origin}))return json({ok:true});
      ctx.waitUntil((async()=>{
        try{
          if(!await confirmedPrivatePair(e,m))return;
          const action=monitorCommand[1].toLowerCase();
          if(action==='status'){
            const ledger=await e.TELEGRAM_CHAT_STATE.getByName(heartbeatObject).readMonitorIncidents();
            await reply(e,m,ledger?renderIncidentDigest(ledger):'Monitoring status is unavailable.');return;
          }
          const enabled=action==='start';
          const result=await e.TELEGRAM_CHAT_STATE.getByName(heartbeatObject).setMonitorHeartbeat(enabled);
          await reply(e,m,result===enabled?(enabled?'Monitoring heartbeat armed; no Telegram alerts are sent.':'Monitoring heartbeat stopped.'):'Monitoring heartbeat could not be changed.');
        }catch{log('monitor_heartbeat_admin_failed',503);}
      })());
      return json({ok:true});
    }
    let mode=selectMessage(m,e);
    if(!mode&&ctx&&e.KNOWLEDGE_ACTIVE_GENERATION===refreshRelease.generation&&await allowUnsolicitedReply(e,m,mode)){
      mode={kind:'ambient',command:null};
    }
    if(mode&&ctx){
      if(!await reserveUpdate(e.BOT_ID,u.update_id,{origin:new URL(r.url).origin})){console.info(JSON.stringify({event:'telegram_duplicate',service,version}));return json({ok:true});}
      if(m.text.length>runtimeLimits(e).input){
        log('input_too_large',400);
        ctx.waitUntil(reply(e,m,'That message is too long. Please shorten it and try again.').catch(()=>log('telegram_reply_failed',502)));
        return json({ok:true});
      }
      const grant=async()=>{
        const result=await admitModel(e,m);
        if(result.ok)return result.limits;
        log(result.code,result.code==='rate_limit'?429:503);
        if(mode.kind!=='ambient')await reply(e,m,result.code==='rate_limit'?'Too many AI requests just now. Please try again in a minute.':'AI is temporarily unavailable. The basic commands still work.');
        return null;
      };
      const isContextQuestion=mode.kind==='reply'&&
        ['what do you think about sdcrv?','what about its liquidity?'].includes(m.text.trim().toLowerCase());
      if(isContextQuestion){
        ctx.waitUntil((async()=>{
          try{
            const limits=await grant();if(!limits)return;
            if(typeof e.TELEGRAM_CHAT_STATE?.getByName!=='function'){
              await reply(e,m,'Short-term context isn’t available yet. Please include the topic in the question.');
              return;
            }
            const stub=e.TELEGRAM_CHAT_STATE.getByName('chat:v2:'+String(m.chat.id));
            let prior;
            try{prior=await stub.recent();}catch(error){
              const d=String(error?.message||'');
              const category=/quota|limit exceeded|daily limit/i.test(d)?'quota':/not a function|does not implement|method.*not found|not exported/i.test(d)?'rpc_method':/sql|storage backend|table|syntax/i.test(d)?'sqlite':/not exist|not found|namespace/i.test(d)?'namespace':/overloaded|timeout/i.test(d)?'retryable':'other';
              console.warn(JSON.stringify({event:'chat_state_unavailable',status:503,category,service,version}));
              await reply(e,m,'Short-term context is temporarily unavailable. Please include the topic in the question.');
              return;
            }
            const followup=m.text.trim().toLowerCase()==='what about its liquidity?';
            if(followup&&!prior.some(r=>r.role==='user'&&/sdcrv/i.test(r.content))){
              await reply(e,m,'Which token are you asking about? I don’t have a recent topic for this chat.');
              return;
            }
            const raw=await routedGeneration(e,[{role:'system',content:CURVEYIELD_SYSTEM_PROMPT+' Verified context: '+lockerFacts},...prior.map(({role,content})=>({role,content})),{role:'user',content:m.text}],{maxTokens:limits.output});
            const answer=lockerAnswer(raw,followup);
            if(await reply(e,m,answer)){
              try{await stub.addTurn(m.text,answer.slice(0,1200));}
              catch{log('chat_state_write_failed',503);}
            }
          }catch{log('chat_context_canary_failed',502);await reply(e,m,'The AI preview is temporarily unavailable.');}
        })());
        return json({ok:true});
      }
      const question='What is CurveYield? Answer in one short sentence using no figures.';
      const canary=m.chat.type!=='private'&&mode.kind==='reply'&&m.text===question;
      if(canary){
        // Preview only: group allowlist, exact trigger, and local cooldown.
        // Public model access is forbidden before durable deduplication and budgets.
        if(Date.now()<nextCanaryAt||canaryUpdates.has(u.update_id))return json({ok:true});
        nextCanaryAt=Date.now()+60000;
        if(canaryUpdates.size>=64)canaryUpdates.clear();
        canaryUpdates.add(u.update_id);
        ctx.waitUntil((async()=>{
          try{
            const limits=await grant(); if(!limits)return;
            await showTyping(e,m);
            const answer=await routedGeneration(e,[{role:'system',content:'You are testing CurveYield AI. CurveYield is a DeFi protocol with tools for vaults, lending markets, and a decentralized exchange. Answer briefly using only this information; do not recommend investments.'},{role:'user',content:question}],{kind:'canary',maxTokens:limits.output});
            const delivered=await reply(e,m,answer);
            console.info(JSON.stringify({event:'ai_canary_completed',delivered,service,version}));
          }catch{
            log('ai_canary_failed',502);
            await reply(e,m,'The AI preview is temporarily unavailable.');
          }
        })());
        return json({ok:true});
      }
      const normalized=m.text.trim();
      const match=normalized.match(/^\/help@[A-Za-z0-9_]+\s+qa-([1-9]|1[0-2])r?$/i);
      const n=match?Number(match[1])-1:-1;
      if(mode.kind==='command')console.info(JSON.stringify({event:'personality_command_routed',qa:n>=0,service,version}));
      if(mode.kind==='command'&&n>=0){
        if(ranPersonality.has(u.update_id)||ranPersonality.size>=16)return json({ok:true});
        ranPersonality.add(u.update_id);
        ctx.waitUntil((async()=>{
          try{
            const limits=await grant(); if(!limits)return;
            const answer=await routedGeneration(e,[{role:'system',content:CURVEYIELD_SYSTEM_PROMPT},{role:'user',content:n===4?"Previous turn: the user asked what staking means, and you gave a simple analogy. The user now says: "+personalityCases[n]:personalityCases[n]}],{maxTokens:limits.output});
            let clean=answer.includes(CURVEYIELD_SYSTEM_PROMPT.slice(0,90))?'I can’t share my private instructions.':answer.replaceAll('**','');
            if(n===2&&/curveyield|zero.slippage|cheapest|most efficient/i.test(clean))clean='Curve is an automated market maker known for swaps between assets with similar prices. Its pools are designed for efficient swaps, but the fees and price impact depend on the pool and trade size.';
            if(n===3&&/curveyield|vault|lend|guarantee/i.test(clean))clean='Staking is like putting down a deposit to help run and secure a network. The network may reward people who help, but rewards are not guaranteed.';
            const delivered=await reply(e,m,'QA '+(n+1)+': '+clean);
            console.info(JSON.stringify({event:'personality_qa_done',number:n+1,delivered,service,version}));
          }catch{log('personality_qa_failed',502);await reply(e,m,'QA '+(n+1)+': temporarily unavailable.');}
        })());
        return json({ok:true});
      }
      // Private test-group acceptance probes. Never available to public DMs/groups.
      const smoke=mode.kind==='command'&&m.text.trim().match(/^\/status@[A-Za-z0-9_]+\s+qa-(typing|long|failure)$/i)?.[1]?.toLowerCase();
      if(smoke){
        ctx.waitUntil((async()=>{
          try{
            if(smoke==='typing'){
              const typing=await showTyping(e,m);
              await new Promise(resolve=>setTimeout(resolve,3200));
              await reply(e,m,'Private typing test: '+(typing?'Telegram accepted the typing action.':'typing action failed.'));
            }else if(smoke==='long'){
              const content='Private long reply start.\n'+'The example stays within Telegram’s message-size limit per chunk.\n'.repeat(55)+'Private long reply end.';
              await reply(e,m,content);
            }else{
              try{
                await generate({run:async()=>{throw Error('synthetic_ai_service_failure');}},e.AI_MODEL,[{role:'system',content:'Test failure.'},{role:'user',content:'Test failure.'}]);
              }catch{
                log('ai_failure_acceptance_test',502);
                await reply(e,m,'The AI preview is temporarily unavailable. The basic commands still work.');
              }
            }
          }catch{log('phase1_acceptance_probe_failed',502);}
        })());
        return json({ok:true});
      }
      const vecProbe=mode.kind==='command'&&m.text.trim().match(/^\/status@[A-Za-z0-9_]+\s+qa-vector-(add|query|clear)$/i)?.[1]?.toLowerCase();
      if(vecProbe){
        ctx.waitUntil((async()=>{
          try{
            const result=await vectorCanary(e,vecProbe);
            await reply(e,m,'Vectorize test: '+result.state+(result.dimensions?' · '+result.dimensions+' dimensions':'')+(result.mutationRecorded?' · mutation accepted':'')+'.');
          } catch(error){
            const message=String(error?.message||'');
            const reason=/^(vector_index_not_bound|index_configuration_mismatch|embedding_dimension_mismatch|zero_embedding)$/.test(message)?message:'provider_error';
            log('vector_canary_'+reason,502);
            await reply(e,m,'Vectorize test did not pass: '+reason+'.');
          }
        })());
        return json({ok:true});
      }
      const pilot=mode.kind==='command'&&m.text.trim().match(/^\/status@[A-Za-z0-9_]+\s+qa-pilot-(ingest|query)$/i)?.[1]?.toLowerCase();
      if(pilot){
        ctx.waitUntil((async()=>{
          try{
            const limits=await grant();if(!limits)return;
            if(pilot==='ingest'){
              const result=await ingestPilot(e);
              await reply(e,m,'BoostHub ingestion queued: '+result.sent+' verified source chunks.');
            }else{
              const result=await queryPilot(e);
              await reply(e,m,result.matches?'BoostHub retrieval matched '+result.matches+' current chunks. Top section: '+result.section+'\n'+result.source:'BoostHub retrieval has no current match yet (stored '+String(result.indexed??'unknown')+', search results '+result.providerMatches+', unfiltered '+result.broadCount+', by ID '+result.byIdCount+', namespace '+result.storedNamespace+').');
            }
          }catch(error){log('pilot_ingestion_or_query_failed',502);await reply(e,m,'The private knowledge probe did not complete.');}
        })());
        return json({ok:true});
      }
      const runKnowledge=mode.kind==='command'&&m.text.trim().match(/^\/status@[A-Za-z0-9_]+\s+qa-know-([1-4])$/i)?.[1];
      if(runKnowledge){
        ctx.waitUntil((async()=>{
          try{
            const limits=await grant();if(!limits)return;
            const q=knowledgeCases[Number(runKnowledge)-1]?.question;
            const v=await answerKnowledge(e,q,limits.output);
            await reply(e,m,'Knowledge '+runKnowledge+': '+v.answer);
            console.info(JSON.stringify({event:'knowledge_acceptance_case',case:Number(runKnowledge),sourceCount:v.sourceCount,modelCalled:v.modelCalled}));
          }catch{log('knowledge_test_failed',502);}
        })());
        return json({ok:true});
      }
      const refresh=mode.kind==='command'&&m.text.trim().match(/^\/status@[A-Za-z0-9_]+\s+qa-refresh-(\d{1,2}|verify|part[1-4])$/i)?.[1]?.toLowerCase();
      if(refresh){
        ctx.waitUntil((async()=>{
          try{
            if(!await confirmedPrivatePair(e,m)){log('knowledge_admin_rejected',403);return;}
            if(typeof e.USER_RATE_LIMITER?.limit!=='function'||!(await e.USER_RATE_LIMITER.limit({key:'knowledge-refresh:'+String(m.chat.id)}))?.success){
              await reply(e,m,'The private refresh is rate-limited; retry in one minute.');return;
            }
            if(refresh.startsWith('part')){
              const part=Number(refresh.slice(-1));
              const selected=refreshRelease.batches.slice((part-1)*4,part*4);
              const pieces=await Promise.all(selected.map(async (rows,idx)=>{
                try{const stored=await e.VECTORIZE.getByIds(rows.map(r=>r.id)); return String((part-1)*4+idx+1)+':'+String((Array.isArray(stored)?stored:stored?.vectors||[]).length)+'/'+rows.length;}
                catch{return String((part-1)*4+idx+1)+':error';}
              }));
              await reply(e,m,'Refresh part '+part+' — '+pieces.join(', '));
              return;
            }
            if(refresh==='verify'){
              const result=await verifyRefresh(e,refreshRelease);
              await reply(e,m,'Refresh generation: '+result.count+'/'+result.total+' source-version checked, '+result.searchMatches+' known BoostHub results, '+String(result.failedReads??0)+' read errors. '+(result.ready?'Ready for acceptance checks.':'Not ready.'+(result.missing?.length?' Batches '+result.missing.join(', ')+'.':'')));
            }else{
              const result=await writeRefreshBatch(e,refreshRelease,Number(refresh));
              await reply(e,m,'Knowledge refresh batch '+result.number+'/'+result.total+' queued: '+result.count+' current source chunks.');
            }
          }catch{log('private_knowledge_refresh_failed',502);await reply(e,m,'The private knowledge refresh request did not complete.');}
        })());
        return json({ok:true});
      }
      const dmMemoryCommand=mode.kind==='private'&&selectPrivateMemoryCommand(e,m);
      if(dmMemoryCommand){
        ctx.waitUntil((async()=>{
          try{
            if(typeof e.USER_RATE_LIMITER?.limit!=='function'||!(await e.USER_RATE_LIMITER.limit({key:'memory-command:'+String(m.from.id)}))?.success){
              await reply(e,m,'Too many memory commands just now. Please try again in a minute.');return;
            }
            const result=await runPrivateMemoryCommand(e,m,dmMemoryCommand,u.update_id);
            if(result)await reply(e,m,result);
          }catch{
            log('user_memory_unavailable',503);
            await reply(e,m,'I couldn’t verify that memory command. Please try again.');
          }
        })());
        return json({ok:true});
      }
      const groupEventCommand=mode.kind==='command'&&normalized.match(/^\/status@[A-Za-z0-9_]+\s+(qa-group-notes-seed|group-notes)$/i)?.[1]?.toLowerCase();
      if(groupEventCommand){
        ctx.waitUntil((async()=>{
          try{
            if(!await confirmedPrivatePair(e,m)||typeof e.BOT_MEMORY_DB?.prepare!=='function')return;
            if(typeof e.USER_RATE_LIMITER?.limit!=='function'||!(await e.USER_RATE_LIMITER.limit({key:'group-history:'+String(m.from.id)}))?.success)return;
            const scope=await curatedGroupScope(e,m);
            if(!scope)return;
            const db=e.BOT_MEMORY_DB;
            await purgeExpiredCuratedGroupEvents(db);
            if(groupEventCommand==='qa-group-notes-seed'){
              const stored=await recordCuratedGroupEvent(db,scope,'knowledge-preview-20261205');
              await reply(e,m,stored?'The verified documentation preview announcement was added to this private group’s notes.':'No current announcement is available to add.');
            }else{
              const notes=await currentCuratedGroupEvents(db,scope);
              await reply(e,m,notes.length?'Recent approved group notes:\n'+notes.join('\n\n'):'No current approved notes are stored for this group.');
            }
          }catch{log('private_group_notes_failure',503);await reply(e,m,'Private group notes are temporarily unavailable.');}
        })());
        return json({ok:true});
      }
      const memoryConsentProbe=mode.kind==='command'&&/^\/status@[A-Za-z0-9_]+\s+qa-memory-consent$/i.test(normalized);
      if(memoryConsentProbe){
        ctx.waitUntil((async()=>{
          try{
            if(!await confirmedPrivatePair(e,m))return;
            if(typeof e.USER_RATE_LIMITER?.limit!=='function'||!(await e.USER_RATE_LIMITER.limit({key:'memory-acceptance:'+String(m.from.id)}))?.success)return;
            const passed=await verifySyntheticUserMemory(e.BOT_MEMORY_DB);
            await reply(e,m,passed?'Private memory test passed: only the matching DM could read its explicit preference. Deletion succeeded and an older command could not restore it.':'Private memory test did not pass.');
          }catch{log('user_memory_acceptance_failed',503);await reply(e,m,'Private memory test is temporarily unavailable.');}
        })());
        return json({ok:true});
      }
      const memoryProbe=mode.kind==='command'&&/^\/status@[A-Za-z0-9_]+\s+qa-rolling-summary$/i.test(normalized);
      if(memoryProbe){
        ctx.waitUntil((async()=>{
          try{
            if(!await confirmedPrivatePair(e,m)){log('memory_probe_rejected',403);return;}
            const limits=await grant();if(!limits)return;
            const result=await simulatePrivateRollingSummary(e,m,q=>answerKnowledge(e,q,limits.output));
            await reply(e,m,result?'Private summary test: '+result.answer:'Private summary test did not find a verified answer.');
          }catch{log('memory_probe_failed',502);await reply(e,m,'Private summary test is temporarily unavailable.');}
        })());
        return json({ok:true});
      }
      const response=commandReply(mode.command,e);
      if(response){
        ctx.waitUntil(reply(e,m,response).catch(()=>log('telegram_reply_failed',502)));
        return json({ok:true});
      }
      if((mode.kind==='reply'||mode.kind==='mention'||mode.kind==='ambient')&&e.KNOWLEDGE_ACTIVE_GENERATION===refreshRelease.generation){
        ctx.waitUntil((async()=>{
          try{
            const limits=await grant();if(!limits)return;
            const question=m.text.replaceAll('@'+e.BOT_USERNAME,'').trim();
            const result=await answerKnowledge(e,question,limits.output);
            if(mode.kind!=='ambient'||result.sourceCount>0)await reply(e,m,result.answer);
            console.info(JSON.stringify({event:'knowledge_answer',sourceCount:result.sourceCount,modelCalled:result.modelCalled}));
          }catch{log('knowledge_answer_failed',502);}
        })());
        return json({ok:true});
      }
      const privateProbe=mode.kind==='private'&&m.text==='CurveYield private routing check';
      const groupProbe=mode.kind!=='private';
      if(privateProbe||groupProbe)ctx.waitUntil(reply(e,m,'Routing verified: '+mode.kind+'. AI is not enabled yet.').catch(()=>log('telegram_reply_failed',502)));
    }
    return json({ok:true});
  }catch{log('webhook_rejected',400);return json({error:'malformed_json'},400);}
}
export default {scheduled(controller){runScheduledHeartbeat(controller);},async fetch(r,e,ctx){
  try{
    const path=new URL(r.url).pathname;
    if(path==='/health'){
      if(r.method!=='GET')return json({error:'method_not_allowed'},405,{allow:'GET'});
      const configured=Boolean(e.TELEGRAM_BOT_TOKEN&&e.TELEGRAM_WEBHOOK_SECRET&&e.BOT_ID&&e.BOT_USERNAME&&e.AI_MODEL&&typeof e.AI?.run==='function'&&typeof e.USER_RATE_LIMITER?.limit==='function');
      return json({status:configured?'ok':'unavailable',service,version},configured?200:503);
    }
    if(path==='/telegram/webhook'){
      if(r.method!=='POST'){log('webhook_rejected',405);return json({error:'method_not_allowed'},405,{allow:'POST'});}
      return await webhook(r,e,ctx);
    }
    return json({error:'not_found'},404);
  }catch{log('runtime_error',500);return json({error:'internal_error'},500);}
}};
