const endpoint='https://curveyield.com/';
const title=/<title>\s*CurveYield\s*-\s*More Yield\s*<\/title>/i;

// Stage 5.2 first monitor. Only this public endpoint; do not follow redirects.
export async function checkPublicFrontend({fetcher=(...args)=>fetch(...args),timeoutMs=4000}={}){
  const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),timeoutMs);
  try{
    const response=await fetcher(endpoint,{method:'GET',redirect:'manual',signal:ctl.signal});
    if(response.status!==200)return {ok:false,reason:'http_status'};
    if(!response.headers.get('content-type')?.toLowerCase().includes('text/html'))return {ok:false,reason:'content_type'};
    const reader=response.body?.getReader();if(!reader)return {ok:false,reason:'body'};
    let size=0,body='';const decoder=new TextDecoder();
    try{while(size<8192){const {done,value}=await reader.read();if(done)break;const piece=value.subarray(0,8192-size);size+=piece.length;body+=decoder.decode(piece,{stream:true});if(title.test(body))return {ok:true,reason:'expected_title'};}}
    finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    return {ok:false,reason:'title_missing'};
  }catch{return {ok:false,reason:ctl.signal.aborted?'timeout':'transport'};}
  finally{clearTimeout(timer);}
}

// Two consecutive samples to enter or clear an incident; no outbound alerts.
export function updateFrontendMonitor(previous,ok){
  const prior=['unknown','healthy','unhealthy'].includes(previous?.state)?previous.state:'unknown';
  const count=Number.isSafeInteger(previous?.count)&&previous.count>=1&&previous.count<=2?previous.count:0;
  const consecutive=previous?.ok===ok?Math.min(2,count+1):1;
  const next=consecutive===2?(ok?'healthy':'unhealthy'):prior;
  return {state:next,ok,count:consecutive,transition:next===prior?null:next};
}
