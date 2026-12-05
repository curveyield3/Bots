const domain=/\b(?:curveyield|boosthub|omni[ -]?vaults?|cyvlsdt|cydx)\b/i;
const docTopic=/\b(?:allocat(?:e|es|ion)|fees?|rewards?|compound\w*|lockers?|deposits?|withdraw\w*|routing|collateral|interest|strateg(?:y|ies)|security|liquidity)\b/i;
const directQuestion=/^(?:what|where|when|why|how|which|can|does|do|is|are)\b/i;
const privateOrUnrelated=/https?:\/\/|0x[0-9a-f]{8,}|\b(?:exploit|hack|phish|steal|bypass|private key|seed phrase|activate|try again|buy|sell|price|apr|apy|price target)\b/i;
export function classifyTelegramRelevance(message, mode, groupId) {
  try {
    if(!groupId||String(message?.chat?.id)!==String(groupId)||
       !['group','supergroup'].includes(message.chat.type)||message.from?.is_bot!==false||
       message.sender_chat||!Number.isSafeInteger(message.message_id)||!Number.isSafeInteger(message.from.id)||typeof message.text!=='string')return 'IGNORE';
    if(mode?.kind==='reply'||mode?.kind==='mention')return 'MUST_RESPOND';
    const question=message.text.trim();
    if(question.length<16||question.length>300||question.startsWith('/')||
       message.forward_origin||message.is_automatic_forward||message.via_bot||privateOrUnrelated.test(question)||!domain.test(question))return 'IGNORE';
    if(directQuestion.test(question)&&question.endsWith('?')&&docTopic.test(question))return 'LIKELY_RESPOND';
    if(docTopic.test(question))return 'MAY_RESPOND';
    return 'IGNORE';
  } catch { return 'IGNORE'; }
}

const cooldownMs=10*60*1000, windowMs=60*60*1000, maxCount=2;
export function reserveAmbientSlot(sql,now=Date.now()) {
  if(!Number.isSafeInteger(now)||now<0)return false;
  sql.exec('CREATE TABLE IF NOT EXISTS ambient_response_times (at_ms INTEGER PRIMARY KEY)');
  sql.exec('DELETE FROM ambient_response_times WHERE at_ms <= ?',now-windowMs);
  const snapshot=sql.exec('SELECT count(*) AS n,max(at_ms) AS latest FROM ambient_response_times').toArray()[0];
  if(!snapshot||snapshot.n>=maxCount||snapshot.latest!==null&&now-snapshot.latest<cooldownMs)return false;
  sql.exec('INSERT INTO ambient_response_times(at_ms) VALUES (?)',now);
  return true;
}

export async function allowUnsolicitedReply(env,message,mode){
  if(env.AMBIENT_ENABLED_TEST_GROUP!==String(env.TEST_GROUP_ID)||!env.AMBIENT_ENABLED_TEST_GROUP)return false;
  if(classifyTelegramRelevance(message,mode,env.TEST_GROUP_ID)!=='LIKELY_RESPOND')return false;
  try {
    const stub=env.TELEGRAM_CHAT_STATE.getByName('ambient:v1:'+String(message.chat.id));
    return await stub.reserveAmbientResponse()===true;
  } catch { return false; }
}
