import assert from 'node:assert/strict';
import {verifyFraxtalRpc,readPinnedRegistryAddress} from './src/fraxtal-read-provider.js';
const block='0x'+(44816199).toString(16),canonical='0x4393eff3ff022ef0a5c2acd0e0a9d4cc92709fa005807661c1b7006a62456db8';
const address='c715fc8944d565e27cc5598d8aeabb42e4ce71a0';
const mk=(opts={})=>{
 const calls=[];
 const fetcher=async(url,request)=>{
  const req=JSON.parse(request.body);calls.push({url,...req});
  if(opts.failFirst&&url.startsWith('https://rpc.frax.com'))return new Response('busy',{status:503});
  const result=req.method==='eth_chainId'?opts.chain??'0xfc':req.method==='eth_getBlockByNumber'?{number:block,hash:opts.hash??canonical}:opts.returnValue??'0x'+'0'.repeat(24)+address;
  return Response.json({jsonrpc:'2.0',id:req.id,result});
 };
 return {calls,fetcher};
};
const a=mk(), out=await readPinnedRegistryAddress('fraxtal-curveyield-markets',252,'owner',a);
assert.equal(out.address,'0x'+address);
assert.deepEqual(a.calls.map(c=>c.method),['eth_chainId','eth_getBlockByNumber','eth_call']);
assert.equal(a.calls.at(-1).params[1],block);
assert.equal(a.calls.at(-1).params[0].data,'0x8da5cb5b');
const w=mk({chain:'0x1'});assert.equal(await readPinnedRegistryAddress('fraxtal-curveyield-markets',252,'owner',w),null);
assert(w.calls.every(c=>c.method==='eth_chainId'));
const h=mk({hash:'0x'+'1'.repeat(64)});assert.equal((await verifyFraxtalRpc(h)).verified,false);
assert(!h.calls.some(c=>c.method==='eth_call'));
const z=mk();assert.equal(await readPinnedRegistryAddress('fraxtal-curveyield-markets',252,'setOwner',z),null);assert.equal(z.calls.length,0);
const f=mk({failFirst:true});assert.equal((await verifyFraxtalRpc(f)).verified,true);
assert.deepEqual([...new Set(f.calls.map(c=>c.url))],['https://rpc.frax.com/','https://fraxtal.gateway.tenderly.co/']);
assert.equal(await readPinnedRegistryAddress('fraxtal-curveyield-markets',252,'owner',mk({returnValue:'0x1234'})),null);
console.log('Fraxtal provider: exact target, network, checkpoint, ABI validation and bounded failover passed');
