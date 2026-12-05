import {pathToFileURL} from "node:url";
export const BRIDGE = Object.freeze({
  parentChain: "0xa4b1", childChain: "0x1ca5",
  parentRpc: "https://arb1.arbitrum.io/rpc", childRpc: "https://rpc.curveyield.org/",
  outbox: "0xf9fce1b2857e08d4cfaffd7274449b92e4ea5eea",
  rollup: "0xac3ec15201a21feed4600424ffa36531ac29a9b0"
});
const hash = /^0x[0-9a-f]{64}$/i;
const rpcMethods = new Set(["eth_chainId","eth_blockNumber","eth_getBlockByNumber","eth_getCode","eth_call"]);
function word(n) {
  if (typeof n !== "bigint" || n < 0n || n >= 2n**256n) throw Error("invalid unsigned index");
  return n.toString(16).padStart(64,"0");
}
export function readRpc(url,{fetcher=fetch,timeoutMs=8000}={}) {
  if (!(url===BRIDGE.parentRpc || url===BRIDGE.childRpc)) throw Error("unapproved RPC");
  return async (method,params=[]) => {
    if (!rpcMethods.has(method)) throw Error("RPC method not allowed");
    const res=await fetcher(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(timeoutMs),redirect:"error"});
    if (!res.ok) throw Error("RPC HTTP "+res.status);
    const j=await res.json();
    if (j?.jsonrpc!=="2.0" || j?.id!==1 || j.error || !Object.hasOwn(j,"result")) throw Error("invalid or unsuccessful RPC response");
    return j.result;
  };
}
export async function readBridgeStatus(index,{parent=readRpc(BRIDGE.parentRpc),child=readRpc(BRIDGE.childRpc)}={}) {
  const arg=word(index);
  const [parentId,childId]=await Promise.all([parent("eth_chainId"),child("eth_chainId")]);
  if (parentId!==BRIDGE.parentChain || childId!==BRIDGE.childChain) throw Error("bridge chain ID does not match");
  const head=await parent("eth_getBlockByNumber",["finalized",false]);
  if (!head || !/^0x[0-9a-f]+$/i.test(head.number) || !hash.test(head.hash)) throw Error("parent finalized block unavailable");
  const [spent,assertion]=await Promise.all([
    parent("eth_call",[{to:BRIDGE.outbox,data:"0x5a129efe"+arg},head.number]),
    parent("eth_call",[{to:BRIDGE.rollup,data:"0x65f7f80d"},head.number])
  ]);
  const recheck=await parent("eth_getBlockByNumber",[head.number,false]);
  if (!recheck || recheck.hash?.toLowerCase()!==head.hash.toLowerCase()) throw Error("parent block changed");
  if (!hash.test(spent) || ![0n,1n].includes(BigInt(spent)) || !hash.test(assertion) || /^0x0{64}$/.test(assertion)) throw Error("outbox or rollup returned invalid data");
  return {mode:"dry-run",parentBlock:head.number,parentBlockHash:head.hash,childChain:childId,index:index.toString(),spent:BigInt(spent)===1n,latestConfirmedAssertion:assertion,claimability:"not determined by this probe"};
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const s=process.argv[2];
  if (!/^(0|[1-9][0-9]{0,77})$/.test(s??"")) {console.error("Usage: node orbit-readonly.mjs <message-index>");process.exitCode=2;}
  else {try {console.log(JSON.stringify(await readBridgeStatus(BigInt(s)),null,2));} catch(e){console.error(e.message);process.exitCode=1;}}
}
