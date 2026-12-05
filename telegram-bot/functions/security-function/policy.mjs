// SPDX-License-Identifier: GPL-3.0-only
// Flood counting adapted from PaulSonOfLars/tgbot, tg_bot/modules/sql/antiflood_sql.py.
// See UPSTREAM.md and LICENSE for provenance and license.
const DAY = 86_400;
const atom = id => typeof id === 'string' && /^-?\d{1,16}$/.test(id) && id !== '0';
const utc = n => Number.isSafeInteger(n) && n > 0;
export function floodStep(prior, event, { windowSeconds = 15, limit = 6 } = {}) {
  const { chat, actor, message, fingerprint, at } = event;
  if (![chat, actor, message].every(atom) || !utc(at) || !fingerprint ||
      !Number.isSafeInteger(limit) || limit < 2 || !Number.isSafeInteger(windowSeconds) || windowSeconds < 1)
    throw new TypeError('Invalid flood inputs');
  if (prior && (prior.chat !== chat || prior.actor !== actor || prior.fingerprint !== fingerprint)) prior = null;
  if (prior && at < prior.lastAt) return { state: prior, flood: false };
  const seen = (prior?.seen ?? []).filter(x => x.at > at - windowSeconds);
  if (seen.some(x => x.message === message)) return { state: prior, flood: false };
  const next = [...seen, { message, at }].slice(-limit);
  const flood = next.length >= limit;
  // Retain the triggering IDs until expiry so redeliveries cannot trigger again.
  return { state: {chat, actor, fingerprint, lastAt: at, seen: next},
           flood: flood && seen.length < limit, messages: flood ? next.map(x => x.message) : [] };
}
export function muteTotals(history, {chat, actor, now}) {
  if (![chat, actor].every(atom) || !utc(now)) throw new TypeError('Invalid ledger scope');
  const unique = new Map();
  // Store the latest status of each incident. An overturned incident cannot count.
  for (const row of history) {
    if (!row || row.chat !== chat || row.actor !== actor || row.kind !== 'disciplinary-mute' ||
        typeof row.id !== 'string' || !row.id || !utc(row.appliedAt) || row.appliedAt > now) continue;
    const old = unique.get(row.id);
    if (!old || row.status === 'overturned') unique.set(row.id, row);
  }
  const applied = [...unique.values()].filter(row => row.status === 'applied');
  const week = applied.filter(row => row.appliedAt > now - 7 * DAY).length;
  const month = applied.filter(row => row.appliedAt > now - 30 * DAY).length;
  return { week, month, ban: week >= 3 || month >= 5 };
}
export function decide(observation) {
  // Accept only normalized, server-derived facts. This function never receives chat text
  // directly and cannot execute Telegram actions.
  if (!observation?.groupEnabled || observation.subjectRole !== 'member') return { actions: [] };
  const fact = observation.fact;
  if (!fact || fact.authority !== 'verified-rule') return fact ? { actions: ['review'] } : { actions: [] };
  switch (fact.kind) {
    case 'admin-impersonation':
    case 'unauthorized-support':
    case 'known-scam':
      return { actions: ['delete', 'ban'], reason: fact.kind };
    case 'dm-solicitation':
      if (fact.relationship === 'established') return { actions: [] };
      return { actions: fact.relationship === 'verified-absent' ? ['delete', 'ban'] : ['review'], reason: fact.kind };
    case 'external-promotion':
    case 'repeat-flood':
      return { actions: ['delete', 'mute'], muteSeconds: 1800, reason: fact.kind };
    default:
      return { actions: [] };
  }
}
