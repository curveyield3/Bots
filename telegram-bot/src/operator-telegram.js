export const monitorOpsObject='private-monitor-diagnostic:v1';
export const isOperatorCommand=text=>typeof text==='string'&&/^\/ops(?:@[a-z0-9_]+)?(?=\s|$)/i.test(text.trim());

export function parseOperatorCommand(m,env,now=Date.now()){
 const text=typeof m?.text==='string'?m.text.trim():null;
 const match=typeof text==='string'&&text.length<=96&&/^\/ops(?:@([a-z0-9_]+))?(?: +(verify-monitor|audit|approve +([a-f0-9]{32})))?$/i.exec(text);
 if(!match||env.TELEGRAM_OPS_ENABLED!=='1'||m.sender_chat||m.forward_origin||m.via_bot||
    !Number.isSafeInteger(m?.date)||m.date<1||now-m.date*1000>120000||m.date*1000-now>30000||
    (match[1]&&match[1].toLowerCase()!==String(env.BOT_USERNAME??'').toLowerCase()))return null;
 if(!Number.isSafeInteger(m?.from?.id)||m.from.id<=0||m.from.is_bot!==false||m.chat?.type!=='private'||m.chat.id!==m.from.id)return null;
 return {op:match[3]?'approve':(match[2]?.toLowerCase()??'help'),id:match[3]?.toLowerCase()??null,
  identity:{id:m.from.id,is_bot:false},chat:{id:m.chat.id,type:'private'}};
}

export function operatorContext(cmd,env){
 if(!cmd||env.TELEGRAM_OPS_ENABLED!=='1'||typeof env.TELEGRAM_OPS_REGISTRY_JSON!=='string'||env.TELEGRAM_OPS_REGISTRY_JSON.length>8192)return null;
 let registry;try{registry=JSON.parse(env.TELEGRAM_OPS_REGISTRY_JSON);}catch{return null;}
 return {identity:cmd.identity,chat:cmd.chat,registry,name:'verify-monitor',target:'incident-ledger',args:{}};
}

export function operatorReply(receipt){
 if(!receipt)return null;
 if(receipt.state==='PENDING')return [
   'Proposed: Verify Monitor (read-only).',
   'Target: the CurveYield monitoring ledger. No changes will be made.',
   'Approval expires: '+new Date(receipt.expiresAt).toISOString(),
   'To approve, reply /ops approve '+receipt.id,
 ].join('\n');
 if(receipt.state==='VERIFIED')return [
   'Verified: monitoring ledger read (no changes made).',
   'Ledger timestamp: '+new Date(receipt.result.ledgerAt).toISOString(),
   'Open confirmed incidents: '+receipt.result.openCount+'. This does not establish that all services are healthy.',
 ].join('\n');
 if(receipt.state==='EXPIRED')return 'Approval expired. No diagnostic was run.';
 if(receipt.state==='RUNNING')return 'The diagnostic has started. No verified result is available yet.';
 if(receipt.state==='INTERRUPTED')return 'No result was verified. The diagnostic will not retry automatically.';
 if(receipt.state==='FAILED')return 'The diagnostic did not verify a current ledger. No changes were made.';
 return null;
}
