// SPDX-License-Identifier: GPL-3.0-only
// Trusted fixture receipt only. No webhook or live Telegram call reaches this code.
import {transition} from './captcha.mjs';
const id=value=>typeof value==='string'&&/^[1-9]\d{0,15}$/.test(value);
const active=(s,e)=>s.status==='pending'&&s.group===e.group&&s.user===e.user&&s.token===e.token&&
  id(s.joinId)&&e.session===s.joinId&&Number.isSafeInteger(e.now)&&e.now>=s.startedAt&&e.now<s.expiresAt;
export function assistedTransition(s,e,receipt){
  const skip={state:s,jobs:[]};
  if(!active(s,e))return skip;
  if(e.kind==='help-request'){
    if(s.helpRequestedAt!==undefined)return skip;
    return {state:{...s,helpRequestedAt:e.now},jobs:[]};
  }
  if(e.kind!=='help-approve'||s.helpRequestedAt===undefined||receipt?.decision!=='approve'||
     !['administrator','creator'].includes(receipt.role)||!id(receipt.actor)||receipt.actor===s.user||
     receipt.group!==s.group||receipt.user!==s.user||receipt.token!==s.token||receipt.session!==s.joinId||
     !Number.isSafeInteger(receipt.observedAt)||receipt.observedAt<s.helpRequestedAt||
     receipt.observedAt<e.now-15||receipt.observedAt>e.now)return skip;
  const result=transition(s,{...e,kind:'answer',correct:true});
  if(result.state.status==='passed')result.state.assistedBy=receipt.actor;
  return result;
}
