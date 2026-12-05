import test from "node:test";
import assert from "node:assert/strict";
import { BRIDGE, readRpc, readBridgeStatus } from "./orbit-readonly.mjs";
const hh="0x"+"a".repeat(64), ha="0x"+"b".repeat(64), exact="0x0100000000000000000000000000000000000000000000000000000000000000";
function fixture({reorg=false,spent=1n,childId=BRIDGE.childChain,bad=false}={}) {
  const calls=[];
  return {calls,parent:async(m,p)=>{calls.push([m,p]);if(m==="eth_chainId")return BRIDGE.parentChain;if(m==="eth_getBlockByNumber")return {number:"0x2a",hash:reorg&&p[0]==="0x2a"?ha:hh};
    if(m==="eth_call"&&p[0].to===BRIDGE.rollup)return ha;
    if(m==="eth_call"&&p[0].to===BRIDGE.outbox)return bad?exact:"0x"+spent.toString(16).padStart(64,"0");
    throw Error("unexpected read");},child:async()=>childId};
}
test("reads pinned finalized parent height and a canonical status bit",async()=>{const f=fixture();const r=await readBridgeStatus(4n,f);assert.equal(r.spent,true);assert.equal(r.claimability,"not determined by this probe");assert.deepEqual(f.calls.filter(x=>x[0]==="eth_call").map(x=>x[1][1]),["0x2a","0x2a"]);});
test("distinguishes unspent from ready",async()=>assert.equal((await readBridgeStatus(2n,fixture({spent:0n}))).spent,false));
test("fails closed on chain mismatch",async()=>assert.rejects(readBridgeStatus(1n,fixture({childId:"0x1"})),/chain ID/));
test("fails closed when finalized header changes",async()=>assert.rejects(readBridgeStatus(1n,fixture({reorg:true})),/block changed/));
test("fails closed on malformed ABI boolean",async()=>assert.rejects(readBridgeStatus(1n,fixture({bad:true})),/invalid data/));
test("blocks any state-changing RPC method before reaching the network",async()=>{const r=readRpc(BRIDGE.parentRpc,{fetcher:async()=>assert.fail("must not fetch")});await assert.rejects(r("eth_sendRawTransaction",["0x00"]),/not allowed/);});
test("rejects unaudited endpoints and invalid index",async()=>{assert.throws(()=>readRpc("https://example.com/"),/unapproved/);await assert.rejects(readBridgeStatus(-1n,fixture()),/invalid unsigned/);});
