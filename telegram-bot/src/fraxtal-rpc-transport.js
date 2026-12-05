export const PROVIDERS=Object.freeze(['https://rpc.frax.com/','https://fraxtal.gateway.tenderly.co/']);
export const CHECKPOINT=Object.freeze({block:'0x2abd747',hash:'0x4393eff3ff022ef0a5c2acd0e0a9d4cc92709fa005807661c1b7006a62456db8'});
const timeout=2500;
let serial=0;
export async function boundedRpc(fetcher,url,method,params) {
  const ctrl=new AbortController();
  const deadline=setTimeout(()=>ctrl.abort(),timeout);
  // A transaction can include sizable calldata even though the reply never includes it.
  const byteLimit=method==='eth_getTransactionByHash'?131072:32768;
  try {
    const id=++serial;
    // Workerd requires a compatibility flag for redirect:'error'. Manual plus
    // a non-2xx check rejects redirects without following or leaking the hash.
    const response=await fetcher(url,{method:'POST',redirect:'manual',signal:ctrl.signal,
      headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
    if(!response.ok)throw Error('rpc_http');
    const reader=response.body?.getReader();
    if(!reader)throw Error('rpc_body');
    let length=0,text='';
    const decoder=new TextDecoder();
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      length+=value.byteLength;
      if(length>byteLimit){await reader.cancel();throw Error('rpc_oversize');}
      text+=decoder.decode(value,{stream:true});
    }
    const rpc=JSON.parse(text+decoder.decode());
    if(rpc?.jsonrpc!=='2.0'||rpc.id!==id||rpc.error||rpc.result===undefined||rpc.result===null)throw Error('rpc_invalid');
    return rpc.result;
  }finally{clearTimeout(deadline);}
}
export async function validateProvider(fetcher,url) {
  const chain=await boundedRpc(fetcher,url,'eth_chainId',[]);
  if(chain!=='0xfc')throw Error('rpc_chain_mismatch');
  const blk=await boundedRpc(fetcher,url,'eth_getBlockByNumber',[CHECKPOINT.block,false]);
  if(blk?.number!==CHECKPOINT.block||blk.hash!==CHECKPOINT.hash)throw Error('rpc_checkpoint_mismatch');
}
// Monitor the primary receipt provider itself; fallback must not mask an outage.
export async function probeFraxtalRpc({fetcher=(...args)=>fetch(...args),now=()=>Date.now()}={}) {
  const url=PROVIDERS[0];
  try {
    await validateProvider(fetcher,url);
    const head=await boundedRpc(fetcher,url,'eth_getBlockByNumber',['latest',false]);
    const uint=/^0x(?:0|[1-9a-f][0-9a-f]{0,13})$/i;
    if(!uint.test(head?.number??'')||!uint.test(head?.timestamp??'')||!/^0x[0-9a-f]{64}$/i.test(head?.hash??'')||Number(head.number)<Number(CHECKPOINT.block))return {ok:false,reason:'invalid_head'};
    const age=Math.trunc(now()/1000)-Number(head.timestamp);
    if(!Number.isSafeInteger(age)||age< -60)return {ok:false,reason:'clock_mismatch'};
    if(age>600)return {ok:false,reason:'stale_head',ageSeconds:age};
    return {ok:true,reason:'fresh_head',ageSeconds:age,block:Number(head.number)};
  } catch(e) {
    const reason=e?.message==='rpc_chain_mismatch'?'wrong_chain':e?.message==='rpc_checkpoint_mismatch'?'wrong_checkpoint':e?.name==='AbortError'?'timeout':'unavailable';
    return {ok:false,reason};
  }
}
