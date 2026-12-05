const permission = 'monitor:diagnostic';
const action = Object.freeze({
  name:'verify-monitor',
  permission,
  class:'B',
  target:'incident-ledger',
  timeoutMs:2500,
  verification:'fresh authoritative monitor ledger',
  failure:'record failure without automatic retry',
});
export const permissionClasses = Object.freeze({
  A:'Existing read-only user functions; no operator enrollment',
  B:'One predefined private monitor diagnostic, with explicit approval',
  C:'Production administration is not exposed',
  D:'Blockchain writes and wallet actions are not exposed',
});
const validId = n => Number.isSafeInteger(n) && n > 0;
export function canProposeMonitorOperation({identity, chat, registry, name, target, args}={}){
  if(name!==action.name || target!==action.target ||
    !args || Object.getPrototypeOf(args)!==Object.prototype || Reflect.ownKeys(args).length!==0 ||
    !validId(identity?.id) || identity.is_bot!==false || chat?.type!=='private' || chat?.id!==identity.id ||
    !Array.isArray(registry))return null;
  const candidates=registry.filter(row=>row?.telegram_user_id===identity.id);
  if(candidates.length!==1)return null;
  const member=candidates[0];
  if(member.role!=='operator' || member.status!=='active' ||
    !validId(member.added_by) || !validId(member.added_at) ||
    !Array.isArray(member.permissions)||!member.permissions.includes(action.permission))return null;
  return action;
}

