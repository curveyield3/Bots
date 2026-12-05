import {generate,primaryModel,secondaryModel} from './model.js';
export const modelBudgetObject='ai-model-budget:v1';
const key='phase7_model_budget_v1';
const classes=new Set(['knowledge','conversation','canary']);
const modelIds=new Set([primaryModel,secondaryModel]);
const encoder=new TextEncoder();
const defaults={dayCalls:120,monthCalls:2600,dayUnits:440000,monthUnits:9200000};
const validInt=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const allowedFailure=(e)=>e?.message==='empty_model_response'||(Number(e?.status)>=500&&Number(e?.status)<=599);
export function boundedModelContext(messages){
 if(!Array.isArray(messages)||messages.length<2||messages.length>40||messages.length%2!==0||
    messages[0]?.role!=='system'||messages.at(-1)?.role!=='user')throw Error('invalid_messages');
 const [system]=messages, question=messages.at(-1);
 const validate=(m)=>m&&typeof m.content==='string'&&m.content.trim()&&m.content.length<=3000;
 if(!validate(system)||!validate(question))throw Error('invalid_messages');
 let used=system.content.length+question.content.length;
 const history=[];
 for(let i=messages.length-3;i>=1&&history.length<8;i-=2){
  const user=messages[i],assistant=messages[i+1];
  if(user?.role!=='user'||assistant?.role!=='assistant'||!validate(user)||!validate(assistant))throw Error('invalid_messages');
  if(used+user.content.length+assistant.content.length>12000)break;
  history.unshift({role:'user',content:user.content},{role:'assistant',content:assistant.content});
  used+=user.content.length+assistant.content.length;
 }
 return [{role:'system',content:system.content},...history,{role:'user',content:question.content}];
}
export async function reserveModelBudget(storage,{model,kind,units},now=Date.now(),limits=defaults){
 if(!modelIds.has(model)||!classes.has(kind)||!validInt(units,1,120000)||!validInt(now,1,8640000000000000))return false;
 const iso=new Date(now).toISOString(),day=iso.slice(0,10),month=iso.slice(0,7);
 return storage.transaction(async tx=>{
  const previous=await tx.get(key);
  if(previous?.day>day||previous?.month>month)return false;
  const d=previous?.day===day?previous.daily:{calls:0,units:0,byModel:{},byTask:{}};
  const m=previous?.month===month?previous.monthly:{calls:0,units:0,byModel:{},byTask:{}};
  if(d.calls>=limits.dayCalls||m.calls>=limits.monthCalls||d.units+units>limits.dayUnits||m.units+units>limits.monthUnits)return false;
  for(const q of [d,m]){
   q.calls++;q.units+=units;
   q.byModel[model]=(q.byModel[model]??0)+1;q.byTask[kind]=(q.byTask[kind]??0)+1;
  }
  await tx.put(key,{day,month,daily:d,monthly:m});
  return true;
 });
}
export async function modelBudgetSnapshot(storage){
 const q=await storage.get(key);
 return q?{day:q.day,month:q.month,daily:q.daily,monthly:q.monthly,unitDefinition:'Conservative weighted byte and output reservation, not monetary billing.'}:null;
}
export async function routedGeneration(env,messages,{kind='conversation',maxTokens=384}={}){
 if(!classes.has(kind)||!validInt(maxTokens,16,512)||env.AI_MODEL!==primaryModel)throw Error('model_unavailable');
 const context=boundedModelContext(messages);
 const budgetFlag=env.TELEGRAM_MODEL_BUDGET==='1';
 const reserve=async(model)=>{
  // Provider requests with uncertain completion still consume an attempt.
  if(!budgetFlag)return;
  const factor=model===secondaryModel?4:1;
  const units=(context.reduce((n,m)=>n+encoder.encode(m.content).length,256)+maxTokens)*factor;
  const admitted=await env.TELEGRAM_CHAT_STATE?.getByName(modelBudgetObject)?.reserveModelUsage({model,kind,units});
  if(admitted!==true)throw Error('model_budget_closed');
 };
 const run=async(model)=>{
  await reserve(model);
  const started=Date.now();
  try{const answer=await generate(env.AI,model,context,{maxTokens});
   console.info(JSON.stringify({event:'telegram_model_route',kind,model,result:'ok',ms:Date.now()-started}));return answer;
  }catch(error){console.warn(JSON.stringify({event:'telegram_model_route',kind,model,result:'unavailable',ms:Date.now()-started}));throw error;}
 };
 try{return await run(primaryModel);}
 catch(error){
  if(!budgetFlag||kind!=='knowledge'||env.TELEGRAM_SECONDARY_MODEL!==secondaryModel||!allowedFailure(error))throw error;
  return run(secondaryModel);
 }
}
