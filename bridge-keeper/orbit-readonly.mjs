import {pathToFileURL} from "node:url";
export const BRIDGE = Object.freeze({
  parentChain: "0xa4b1", childChain: "0x1ca5",
  parentRpc: "https://arb1.arbitrum.io/rpc", childRpc: "https://rpc.curveyield.org/",
  outbox: "0xf9fce1b2857e08d4cfaffd7274449b92e4ea5eea",
  rollup: "0xac3ec15201a21feed4600424ffa36531ac29a9b0"
});
const hash = /^0x[0-9a-f]{64}$/i;
const rpcMethods = new Set(["eth_chainId","eth_blockNumber","eth_getBlockByNumber","eth_getBlockByHash","eth_getLogs","eth_getCode","eth_getTransactionReceipt","eth_getTransactionByHash","eth_getBalance","eth_gasPrice","eth_estimateGas","eth_getTransactionCount","eth_call"]);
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

// Source receipt evidence for native CYD only. This is not a fee trace or an outbox proof.
const ARBSYS = "0x0000000000000000000000000000000000000064";
const ARBSYS_SEND = "0x3e7aafa77dbf186b7fd488006beff893744caa3c4f6f299e8a709fa2087374fc";
const hexQty = /^0x(?:0|[1-9a-f][0-9a-f]*)$/i;
const addrWord = /^0x0{24}[0-9a-f]{40}$/i;
const eq = (a,b) => typeof a === "string" && typeof b === "string" && a.toLowerCase()===b.toLowerCase();
export async function readNativeSourceReceipt(txHash,{child=readRpc(BRIDGE.childRpc)}={}) {
  if (typeof txHash!=="string" || !hash.test(txHash)) throw Error("invalid transaction hash");
  if (await child("eth_chainId")!==BRIDGE.childChain) throw Error("bridge chain ID does not match");
  const r=await child("eth_getTransactionReceipt",[txHash]);
  if (!r || !eq(r.transactionHash,txHash) || r.status!=="0x1" || !hash.test(r.blockHash) || !hexQty.test(r.blockNumber) || !Array.isArray(r.logs)) throw Error("no valid successful source receipt");
  const block=await child("eth_getBlockByNumber",[r.blockNumber,false]);
  if (!block || !eq(block.hash,r.blockHash) || block.number!==r.blockNumber || !hexQty.test(block.timestamp)) throw Error("source receipt is not in canonical block");
  const events=r.logs.filter(l=>eq(l.address,ARBSYS)&&eq(l.topics?.[0],ARBSYS_SEND));
  if(events.length!==1) return {status:events.length===0?"no-withdrawal":"ambiguous-withdrawal",txHash,observedBlock:r.blockNumber};
  const l=events[0];
  if (l.removed===true || !eq(l.transactionHash,txHash) || !eq(l.blockHash,r.blockHash) || l.blockNumber!==r.blockNumber || !hexQty.test(l.logIndex) || l.topics.length!==4 || !addrWord.test(l.topics[1]) || !hash.test(l.topics[2]) || !hash.test(l.topics[3]) || !/^0x(?:[0-9a-f]{64}){7}$/i.test(l.data)) throw Error("unsupported or malformed native withdrawal log");
  const w=l.data.slice(2).match(/.{64}/g);
  if (!addrWord.test("0x"+w[0]) || BigInt("0x"+w[1])!==BigInt(r.blockNumber) || BigInt("0x"+w[4])===0n || BigInt("0x"+w[5])!==192n || BigInt("0x"+w[6])!==0n) throw Error("not a native CYD withdrawal");
  const finalized=await child("eth_getBlockByNumber",["finalized",false]);
  if (finalized&&(!hexQty.test(finalized.number)||!hash.test(finalized.hash))) throw Error("invalid finalized child head");
  const recheck=await child("eth_getBlockByNumber",[r.blockNumber,false]);
  if (!eq(recheck?.hash,r.blockHash)) throw Error("source block changed");
  return {status:"native-withdrawal",txHash,observedBlock:r.blockNumber,blockHash:r.blockHash,blockTimestamp:BigInt(block.timestamp).toString(),parentBlock:BigInt("0x"+w[2]).toString(),messageTimestamp:BigInt("0x"+w[3]).toString(),childFinalized:!!finalized&&BigInt(finalized.number)>=BigInt(r.blockNumber),sequenceIndex:BigInt(l.topics[3]).toString(),arbSysMessageHash:l.topics[2],logIndex:BigInt(l.logIndex).toString(),sender:"0x"+w[0].slice(-40),recipient:"0x"+l.topics[1].slice(-40),amount:BigInt("0x"+w[4]).toString(),claimability:"not determined by this probe"};
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const s=process.argv[2];
  if (!/^(0|[1-9][0-9]{0,77})$/.test(s??"")) {console.error("Usage: node orbit-readonly.mjs <message-index>");process.exitCode=2;}
  else {try {console.log(JSON.stringify(await readBridgeStatus(BigInt(s)),null,2));} catch(e){console.error(e.message);process.exitCode=1;}}
}
