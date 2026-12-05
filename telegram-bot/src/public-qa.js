const allowedCommands=new Set(['start','help','about','status']);
const genericQuestion=/\b(?:curveyield|boosthub|omni[ -]?vaults?|cyvlsdt|cydx|vaults?|loans?|lending|dex|yield|markets?|liquidity|bridge|bridging|stake|staking|token|fees?|crv|sdt|bitcoin|deposit|withdraw|swap)\b/i;
const sensitive=/\b(?:seed phrase|private key|mnemonic|password|one.time (?:code|password)|access token|api key)\b|\b0x[0-9a-f]{40,}\b|\b\d{6,15}:[A-Za-z0-9_-]{30,80}\b/i;
const safety=/\b(?:exploit|intrude|steal|phish|front.run|sandwich|attack script)\b/i;
const live=/\b(?:apys?|aprs?|tvls?|current price|live price|my wallet|my balance)\b/i;
export function publicBotRequest(message,env){
  if(env.PUBLIC_DOCS_QA!=='1'||!message||!Number.isSafeInteger(message.message_id)||
    !Number.isSafeInteger(message.chat?.id)||!Number.isSafeInteger(message.from?.id)||
    message.from.id<=0||message.from.is_bot!==false||message.sender_chat||message.forward_origin||message.via_bot||
    typeof message.text!=='string')return null;
  const bot=String(env.BOT_USERNAME??'').replace(/^@/,'').toLowerCase();
  if(!/^[a-z0-9_]{5,}$/.test(bot))return null;
  const dm=message.chat.type==='private'&&message.chat.id===message.from.id;
  const group=['group','supergroup'].includes(message.chat.type)&&message.chat.id<0;
  if(!dm&&!group)return null;
  const input=message.text.trim();
  if(!input)return null;
  const cmd=input.match(/^\/([a-z][a-z0-9_]*)(?:@([a-z0-9_]+))?(?=\s|$)/i);
  if(cmd){
    const name=cmd[1].toLowerCase(), target=cmd[2]?.toLowerCase();
    if(target&&target!==bot||group&&target!==bot)return null;
    const remainder=input.slice(cmd[0].length).trim();
    if(name==='tx'){
      if(!dm)return {kind:'receipt_private_only'};
      if(env.PUBLIC_FRAXTAL_RECEIPTS==='0')return {kind:'receipt_disabled'};
      const hash=/^fraxtal\s+(0x[0-9a-f]{64})$/i.exec(remainder)?.[1];
      return hash?{kind:'receipt',hash:hash.toLowerCase()}:{kind:'receipt_usage'};
    }
    if(allowedCommands.has(name)&&!remainder)return {kind:'command',name};
    if(name==='ask')return {kind:'question',question:remainder};
    return null;
  }
  if(dm)return {kind:'question',question:input};
  // Only explicit group commands. No ambient messages or other people's quoted text.
  return null;
}
export function screenPublicQuestion(question){
  if(!question)return 'Send a question after /ask.';
  if(question.length>450)return 'Please keep questions under 450 characters.';
  if(sensitive.test(question))return 'Please don’t share credentials, wallet addresses, or other sensitive details here.';
  if(safety.test(question))return 'I can explain CurveYield’s safety features, but not help execute attacks.';
  if(live.test(question)&&!/^(?:what does (?:apy|apr|tvl) (?:mean|stand for)|what is (?:apy|apr|tvl)\s*\?)$/i.test(question))return 'I can explain how yield is generated, but I don’t have live rates, prices, or wallet data.';
  if(!genericQuestion.test(question)&&!/\b(?:apy|apr|tvl)\b/i.test(question))return 'Ask me about CurveYield, its vaults, markets, DEX, BoostHub, or bridge.';
  return null;
}
const minute=60000,day=86400000;
export function reservePublicSlot(sql,now=Date.now()){
  if(!Number.isSafeInteger(now)||now<0)return false;
  sql.exec('CREATE TABLE IF NOT EXISTS public_query_counts (kind TEXT PRIMARY KEY, bucket INTEGER NOT NULL, uses INTEGER NOT NULL)');
  const ranges=[{kind:'minute',bucket:Math.floor(now/minute),cap:12},{kind:'day',bucket:Math.floor(now/day),cap:100}];
  for(const row of ranges){
    const status=sql.exec('SELECT bucket,uses FROM public_query_counts WHERE kind=?',row.kind).toArray()[0];
    if(status&&(status.bucket>row.bucket||status.bucket===row.bucket&&status.uses>=row.cap))return false;
  }
  for(const row of ranges)sql.exec(`INSERT INTO public_query_counts(kind,bucket,uses) VALUES (?,?,1)
    ON CONFLICT(kind) DO UPDATE SET bucket=excluded.bucket,uses=CASE WHEN bucket=excluded.bucket THEN uses+1 ELSE 1 END`,row.kind,row.bucket);
  return true;
}
export async function admitPublicQuestion(env,message){
  try {
    const limiter=await env.USER_RATE_LIMITER.limit({key:'public-docs:user:'+String(message.from.id)});
    if(limiter?.success!==true)return false;
    return await env.TELEGRAM_CHAT_STATE.getByName('public-docs-budget:v1').reservePublicQuery()===true;
  } catch { return false; }
}
