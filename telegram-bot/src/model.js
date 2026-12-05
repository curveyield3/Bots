export const primaryModel='@cf/zai-org/glm-4.7-flash';
export const secondaryModel='@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export async function generate(ai,model,messages,{maxTokens=384,timeoutMs=15000}={}){
  let timer;
  if(![primaryModel,secondaryModel].includes(model)||typeof ai?.run!=='function')throw Error('model_unavailable');
  if(!Array.isArray(messages)||messages.length<2||messages.length>12||messages.length%2!==0||messages[0]?.role!=='system'||messages.some((m,i)=>(i>0&&m.role!==(i%2===1?'user':'assistant'))||typeof m.content!=='string'||!m.content.trim()||m.content.length>3000)||messages.reduce((n,m)=>n+m.content.length,0)>15000)throw Error('invalid_messages');
  if(!Number.isSafeInteger(maxTokens)||maxTokens<16||maxTokens>512||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>16000)throw Error('unsafe_model_limits');
  try{
    const watchdog=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('inference_timeout')),timeoutMs);});
    const response=await Promise.race([Promise.resolve().then(()=>ai.run(model,model===primaryModel?{messages,max_completion_tokens:maxTokens,temperature:0.25,stream:false,chat_template_kwargs:{enable_thinking:false}}:{messages,max_tokens:maxTokens,temperature:0.25,stream:false})),watchdog]);
    const usage=response?.usage??response?.result?.usage;
    if(usage){
      const values={};
      for(const [to,from] of [['inputTokens',usage.input_tokens??usage.prompt_tokens],['outputTokens',usage.output_tokens??usage.completion_tokens],['totalTokens',usage.total_tokens]])if(Number.isSafeInteger(from)&&from>=0)values[to]=from;
      if(Object.keys(values).length)console.info(JSON.stringify({event:'model_usage',...values}));
    }
    const answer=response?.response??response?.choices?.[0]?.message?.content??response?.result?.response;
    if(typeof answer!=='string'||!answer.trim())throw Error('empty_model_response');
    return answer.trim().slice(0,3500);
  }finally{clearTimeout(timer);}
}
