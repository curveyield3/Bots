const ttl=15*60;
const memory=new Map();
const memoryLimit=4096;
function compact(now){
  for(const [k,t] of memory){if(t>now)break;memory.delete(k);}
  while(memory.size>=memoryLimit)memory.delete(memory.keys().next().value);
}
export async function reserveUpdate(botId,updateId,{cache=Reflect.get(globalThis, 'caches')?.default,now=Date.now(),origin='https://test.invalid'}={}){
  const k=String(botId)+':'+String(updateId);
  if((memory.get(k)||0)>now)return false;
  compact(now);memory.delete(k);memory.set(k,now+ttl*1000);
  if(!cache)return true;
  // Best effort across isolates in one Cloudflare data center; no permanent memory.
  const req=new Request(origin+'/_internal/dedup/v1/'+encodeURIComponent(k));
  try{
    if(await cache.match(req))return false;
    await cache.put(req,new Response('1',{headers:{'cache-control':'public, max-age='+ttl}}));
  }catch{/* Keep isolate-level duplicate protection when the cache is unavailable. */}
  return true;
}
