import {BRIDGE,readRpc} from './orbit-readonly.mjs';
const C=Object.freeze({arbSys:'0x0000000000000000000000000000000000000064',node:'0x00000000000000000000000000000000000000c8',
 childGateway:'0xeb5e92c354d9099c39a75ca988e18bb788ccae74',parentGateway:'0xc1c1a534771ac216a40e96c7540b77e6e3910963',
 external:'0xf8cc3a8dbc3d100a79d2eff4492c7b809837ec0b',
 sent:'0x3e7aafa77dbf186b7fd488006beff893744caa3c4f6f299e8a709fa2087374fc',
 confirmed:'0xfc42829b29c259a7370ab56c8f69fce23b5f351a9ce151da453281993ec0090c'});
const hash=x=>typeof x==='string'&&/^0x[0-9a-f]{64}$/i.test(x);
const addr=x=>typeof x==='string'&&/^0x[0-9a-f]{40}$/i.test(x)&&!/^0x0{40}$/i.test(x);
const eq=(x,y)=>typeof x==='string'&&typeof y==='string'&&x.toLowerCase()===y.toLowerCase();
const quantity=x=>typeof x==='string'&&/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i.test(x);
const w=n=>BigInt(n).toString(16).padStart(64,'0');
const hx=n=>'0x'+BigInt(n).toString(16);
const wa=a=>a.slice(2).toLowerCase().padStart(64,'0');
const aw=s=>/^0{24}[0-9a-f]{40}$/i.test(s)&&addr('0x'+s.slice(24))?'0x'+s.slice(24).toLowerCase():null;
const fixed=(s,i)=>s.slice(i*64,(i+1)*64);
const num=(s,i)=>BigInt('0x'+fixed(s,i));
const validBody=s=>typeof s==='string'&&/^0x(?:[a-f0-9]{64}){1,90}$/i.test(s);
const cap=3200;
const result=(status,extra={})=>({status,...extra,authorizesDelivery:false});
const pending=reason=>result('pending',{reason});
function dyn(s,start,min,limit=cap){
  const off=num(s,start);
  if(off%32n!==0n||off<BigInt(min)||off>BigInt(s.length/2-32))throw Error('offset');
  const i=Number(off)*2, len=BigInt('0x'+s.slice(i,i+64));
  if(len>BigInt(limit))throw Error('length');
  const n=Number(len)*2,end=i+64+n,padded=i+64+Math.ceil(n/64)*64;
  if(padded!==s.length||/[^0]/.test(s.slice(end,padded)))throw Error('padding');
  return '0x'+s.slice(i+64,end);
}
const wordBytes=s=>{const d=s.slice(2);return w(d.length/2)+d.padEnd(Math.ceil(d.length/64)*64,'0');};
export function decodeKeeperMessage(log){
 try{
  if(!eq(log?.address,C.arbSys)||log.removed===true||!Array.isArray(log.topics)||log.topics.length!==4||
     !eq(log.topics[0],C.sent)||!hash(log.topics[2])||!hash(log.topics[3])||!validBody(log.data))return null;
  const v=log.data.slice(2),from=aw(fixed(v,0)),to=aw(log.topics[1].slice(2));
  if(!from||!to||num(v,5)!==192n)return null;
  const data=dyn(v,5,192),value=num(v,4),index=BigInt(log.topics[3]),l2Block=num(v,1),l1Block=num(v,2),timestamp=num(v,3);
  if(index>=2n**64n)return null;
  const base={from,to,index,l2Block,l1Block,timestamp,value,data,messageHash:log.topics[2]};
  if(value>0n&&data==='0x')return {...base,asset:'CYD',recipient:to,amount:value};
  if(value!==0n||!eq(from,C.childGateway)||!eq(to,C.parentGateway)||!data.startsWith('0x2e567b36'))return null;
  const inner=data.slice(10);
  if(!eq(aw(fixed(inner,0)),C.external)||!aw(fixed(inner,1))||!aw(fixed(inner,2))||num(inner,3)<=0n||num(inner,4)!==160n)return null;
  const nested=dyn(inner,4,160);if(!validBody(nested))return null;
  return {...base,asset:'CYDx',recipient:aw(fixed(inner,2)),amount:num(inner,3)};
 }catch{return null;}
}
function encode(m,proof){
 const p=w(proof.length)+proof.join('');
 return '0x08635a95'+w(288)+w(m.index)+wa(m.from)+wa(m.to)+w(m.l2Block)+w(m.l1Block)+w(m.timestamp)+w(m.value)+w(288+p.length/2)+p+wordBytes(m.data);
}
function proofWords(s,root){
 if(!validBody(s))return null;
 const d=s.slice(2);
 if(!eq('0x'+fixed(d,1),root)||num(d,2)!==96n)return null;
 const count=num(d,3);
 if(count>64n||d.length!==Number(4n+count)*64)return null;
 return Array.from({length:Number(count)},(_,i)=>fixed(d,i+4));
}
const checkedHead=b=>b&&hash(b.hash)&&quantity(b.number);
const checkedReceiptBlock=(b,r,tx)=>checkedHead(b)&&eq(b.hash,r.blockHash)&&eq(b.number,r.blockNumber)&&quantity(r.transactionIndex)&&Array.isArray(b.transactions)&&eq(b.transactions[Number(r.transactionIndex)],tx);
// Read-only automatic claim planning. It will not send, sign, or accept proof data from a browser.
export async function inspectAutomaticClaim({sourceHash,keeper,confirmationBlock,parent=readRpc(BRIDGE.parentRpc),child=readRpc(BRIDGE.childRpc)}={}){
 if(!hash(sourceHash)||!addr(keeper)||!quantity(confirmationBlock))return pending('invalid-request');
 try{
  const [pc,cc,pFinal,cFinal,r]=await Promise.all([parent('eth_chainId'),child('eth_chainId'),
   parent('eth_getBlockByNumber',['finalized',false]),child('eth_getBlockByNumber',['finalized',false]),
   child('eth_getTransactionReceipt',[sourceHash])]);
  if(pc!==BRIDGE.parentChain||cc!==BRIDGE.childChain||!checkedHead(pFinal)||!checkedHead(cFinal))return pending('wrong-chain-or-finality');
  if(!r||!eq(r.transactionHash,sourceHash)||r.status!=='0x1'||!quantity(r.blockNumber)||!hash(r.blockHash)||!Array.isArray(r.logs))return pending('missing-successful-source');
  if(BigInt(r.blockNumber)>BigInt(cFinal.number))return pending('source-not-finalized');
  if(BigInt(confirmationBlock)>BigInt(pFinal.number))return pending('confirmation-not-finalized');
  const cb=await child('eth_getBlockByNumber',[r.blockNumber,false]);
  if(!checkedReceiptBlock(cb,r,sourceHash))return pending('source-not-canonical');
  const msgs=r.logs.filter(l=>eq(l?.address,C.arbSys)&&eq(l.topics?.[0],C.sent));
  if(msgs.length!==1)return pending('expected-one-arbsys-message');
  const l=msgs[0],m=decodeKeeperMessage(l);
  if(!m||!eq(l.transactionHash,sourceHash)||!eq(l.blockHash,r.blockHash)||!eq(l.blockNumber,r.blockNumber)||
     !quantity(l.logIndex)||m.l2Block!==BigInt(r.blockNumber))return pending('unsupported-or-unbound-message');
  const at=(to,data,from)=>parent('eth_call',[{to,data,...(from?{from}:{})},pFinal.number]);
  const spentAt=()=>at(BRIDGE.outbox,'0x5a129efe'+w(m.index));
  const [spent,assertion,pBlock]=await Promise.all([spentAt(),at(BRIDGE.rollup,'0x65f7f80d'),
    parent('eth_getBlockByNumber',[confirmationBlock,false])]);
  if(!hash(spent)||![0n,1n].includes(BigInt(spent))) return pending('outbox-state-unverified');
  if(BigInt(spent)===1n)return result('already-settled',{asset:m.asset,index:m.index.toString()});
  if(!hash(assertion)||BigInt(assertion)===0n||!checkedHead(pBlock)||!eq(pBlock.number,confirmationBlock))return pending('assertion-unverified');
  const logs=await parent('eth_getLogs',[{blockHash:pBlock.hash,address:BRIDGE.rollup,topics:[C.confirmed,assertion]}]);
  if(!Array.isArray(logs)||logs.length!==1)return pending('unique-confirmation-not-found');
  const v=logs[0];
  if(!eq(v.blockHash,pBlock.hash)||!eq(v.blockNumber,confirmationBlock)||v.removed===true||!eq(v.address,BRIDGE.rollup)||
    !eq(v.topics?.[0],C.confirmed)||!eq(v.topics?.[1],assertion)||!/^0x[a-f0-9]{128}$/i.test(v.data))return pending('confirmation-not-canonical');
  const blockHash=v.data.slice(0,66),root='0x'+v.data.slice(66);
  const [rootBlock,registered]=await Promise.all([child('eth_getBlockByHash',[blockHash,false]),at(BRIDGE.outbox,'0xae6dead7'+root.slice(2))]);
  if(!checkedHead(rootBlock)||!eq(rootBlock.hash,blockHash)||!eq(rootBlock.sendRoot,root)||!quantity(rootBlock.sendCount)||!eq(registered,blockHash))return pending('unregistered-or-inconsistent-root');
  const size=BigInt(rootBlock.sendCount);
  if(size<=m.index||size>=2n**64n)return pending('message-not-in-confirmed-root');
  const proof=proofWords(await child('eth_call',[{to:C.node,data:'0x42696350'+w(size)+w(m.index)},'latest']),root);
  if(!proof)return pending('invalid-or-mismatched-proof');
  const data=encode(m,proof);
  if(await at(BRIDGE.outbox,data,keeper)!=='0x')return pending('claim-simulation-not-verified');
  const [now,pAgain,cAgain]=await Promise.all([parent('eth_call',[{to:BRIDGE.outbox,data:'0x5a129efe'+w(m.index)},'latest']),
    parent('eth_getBlockByNumber',[pFinal.number,false]),child('eth_getBlockByNumber',[r.blockNumber,false])]);
  if(!hash(now)||BigInt(now)!==0n||!eq(pAgain?.hash,pFinal.hash)||!checkedReceiptBlock(cAgain,r,sourceHash))return pending('already-claimed-or-canonicality-changed');
  return result('verified-unsigned-claim',{asset:m.asset,sourceHash,sourceBlock:r.blockHash,messageHash:m.messageHash,
    index:m.index.toString(),sender:m.from,recipient:m.recipient,amount:m.amount.toString(),confirmedRoot:root,
    transaction:{chainId:42161,to:BRIDGE.outbox,data,value:'0x0',from:keeper}});
 }catch{return pending('rpc-proof-or-simulation-failed');}
}
