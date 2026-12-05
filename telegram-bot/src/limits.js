export function runtimeLimits(e){
  const bounded=(v,min,max,def)=>{const n=Number(v);return Number.isSafeInteger(n)&&n>=min&&n<=max?n:def;};
  return {
    input:bounded(e.MAX_INPUT_CHARS,256,2000,1200),
    output:bounded(e.MAX_OUTPUT_TOKENS,32,512,384),
    rate:bounded(e.RATE_LIMIT_PER_MINUTE,1,60,4)
  };
}
export async function admitModel(e,m){
  const limits=runtimeLimits(e);
  if(typeof m?.text!=='string'||m.text.length>limits.input)return {ok:false,code:'input_too_large',limits};
  if(!Number.isSafeInteger(m.chat?.id)||!Number.isSafeInteger(m.from?.id)||typeof e.USER_RATE_LIMITER?.limit!=='function')return {ok:false,code:'limiter_unavailable',limits};
  try{
    const result=await e.USER_RATE_LIMITER.limit({key:'chat:'+m.chat.id+':user:'+m.from.id});
    return result?.success===true?{ok:true,limits}:{ok:false,code:'rate_limit',limits};
  }catch{return {ok:false,code:'limiter_unavailable',limits};}
}
