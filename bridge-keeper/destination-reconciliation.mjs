import {BRIDGE,readRpc,readNativeSourceReceipt} from './orbit-readonly.mjs';

const hash=/^0x[0-9a-f]{64}$/i;
const address=/^0x[0-9a-f]{40}$/i;
const qty=/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i;
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
const event='0x20af7f3bbfe38132b8900ae295cd9c8d1914be7052d061a511f3f728dab18964';
const selector='0x08635a95';
const zero='0x'+'0'.repeat(64);
const pending=reason=>({status:'pending',reason});
const topicAddr=word=>/^0x0{24}[0-9a-f]{40}$/i.test(word??'')?'0x'+word.slice(-40):null;
function calldata(input){
  if(typeof input!=='string'||input.length>5000||!input.toLowerCase().startsWith(selector)||!/^0x[0-9a-f]+$/i.test(input))return null;
  const body=input.slice(10);if(body.length%64!==0)return null;
  const w=body.match(/.{64}/g);if(!w||w.length<11)return null;
  const n=i=>BigInt('0x'+w[i]);
  // Strict canonical direct Outbox ABI: empty call data and one bounded proof array.
  if(n(0)!==288n||n(9)>64n||w.length!==11+Number(n(9))||n(8)!==BigInt((w.length-1)*32)||n(w.length-1)!==0n)return null;
  return {index:n(1).toString(),sender:topicAddr('0x'+w[2]),recipient:topicAddr('0x'+w[3]),childBlock:n(4),parentBlock:n(5).toString(),timestamp:n(6).toString(),amount:n(7).toString()};
}

// Historical accounting only. This result cannot authorize an assisted transfer,
// establish reimbursement eligibility, or quote a future destination gas budget.
export async function reconcileNativeDestinationCost(sourceHash,destinationHash,{parent=readRpc(BRIDGE.parentRpc),child=readRpc(BRIDGE.childRpc),expectedSourceBlockHash,expectedSourceMessageHash,expectedLogIndex}={}){
  if(!hash.test(sourceHash??'')||!hash.test(destinationHash??''))return pending('invalid_hash');
  try{
    const source=await readNativeSourceReceipt(sourceHash,{child});
    if(source.status!=='native-withdrawal'||source.childFinalized!==true)return pending('unverified_source');
    if((expectedSourceBlockHash!==undefined&&!eq(source.blockHash,expectedSourceBlockHash))||(expectedSourceMessageHash!==undefined&&!eq(source.arbSysMessageHash,expectedSourceMessageHash))||(expectedLogIndex!==undefined&&source.logIndex!==expectedLogIndex))return pending('source_no_longer_matches_record');
    if(await parent('eth_chainId')!==BRIDGE.parentChain)return pending('wrong_destination_chain');
    const [tx,r,finalized]=await Promise.all([parent('eth_getTransactionByHash',[destinationHash]),parent('eth_getTransactionReceipt',[destinationHash]),parent('eth_getBlockByNumber',['finalized',false])]);
    if(!eq(tx?.hash,destinationHash)||!eq(r?.transactionHash,destinationHash)||!eq(tx?.to,BRIDGE.outbox)||!eq(r?.to,BRIDGE.outbox)||!address.test(tx?.from??'')||!eq(tx.from,r?.from)||r?.status!=='0x1')return pending('not_direct_successful_outbox');
    if(!hash.test(r.blockHash??'')||!qty.test(r.blockNumber??'')||!qty.test(r.transactionIndex??'')||!eq(tx.blockHash,r.blockHash)||!eq(tx.blockNumber,r.blockNumber)||!eq(tx.transactionIndex,r.transactionIndex)||!qty.test(finalized?.number??'')||!hash.test(finalized?.hash??'')||BigInt(r.blockNumber)>BigInt(finalized.number))return pending('unverified_destination_finality');
    const block=await parent('eth_getBlockByNumber',[r.blockNumber,false]);
    if(!eq(block?.hash,r.blockHash)||!eq(block?.number,r.blockNumber)||!Array.isArray(block?.transactions)||!eq(block.transactions[Number(r.transactionIndex)],destinationHash))return pending('unverified_destination_inclusion');
    const decoded=calldata(tx.input);
    if(!decoded||decoded.index!==source.sequenceIndex||!eq(decoded.sender,source.sender)||!eq(decoded.recipient,source.recipient)||decoded.childBlock!==BigInt(source.observedBlock)||decoded.parentBlock!==source.parentBlock||decoded.timestamp!==source.messageTimestamp||decoded.amount!==source.amount)return pending('outbox_calldata_mismatch');
    if(!Array.isArray(r.logs))return pending('missing_destination_events');
    const matching=r.logs.filter(l=>eq(l?.address,BRIDGE.outbox)&&eq(l?.topics?.[0],event));
    const l=matching[0];
    if(matching.length!==1||l.removed===true||l.topics.length!==4||!eq(l.transactionHash,destinationHash)||!eq(l.blockHash,r.blockHash)||!eq(l.blockNumber,r.blockNumber)||!eq(topicAddr(l.topics[1]),source.recipient)||!eq(topicAddr(l.topics[2]),source.sender)||!eq(l.topics[3],zero)||!hash.test(l.data??'')||BigInt(l.data).toString()!==source.sequenceIndex)return pending('outbox_event_mismatch');
    if(!qty.test(r.gasUsed??'')||!qty.test(r.effectiveGasPrice??'')||BigInt(r.gasUsed)<=0n||BigInt(r.effectiveGasPrice)<=0n)return pending('invalid_gas_receipt');
    const again=await parent('eth_getBlockByNumber',[r.blockNumber,false]);if(!eq(again?.hash,r.blockHash))return pending('destination_block_changed');
    return {status:'verified_historical_cost',sourceHash,destinationHash,destinationChainId:42161,destinationBlock:r.blockNumber,sequenceIndex:source.sequenceIndex,payer:tx.from,costWei:(BigInt(r.gasUsed)*BigInt(r.effectiveGasPrice)).toString(),denomination:'ETH',authorizesDelivery:false};
  }catch{return pending('unverified_chain_evidence');}
}
