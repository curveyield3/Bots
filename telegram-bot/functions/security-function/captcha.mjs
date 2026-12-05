// SPDX-License-Identifier: GPL-3.0-only
// Cleanup handoff adapted from J-Rios/TLG_JoinCaptchaBot's tlg_send_autodelete_msg.
// This is a state transition module; persistence must commit state plus jobs atomically.
const id = n => typeof n === 'string' && /^-?[1-9]\d{0,15}$/.test(n);
const time = n => Number.isSafeInteger(n) && n > 0;
export function createChallenge({ token, group, user, now, mode, restrictionRef }) {
  if (!/^[A-Za-z0-9_-]{22,48}$/.test(token ?? '') || !id(group) || !id(user) || !time(now) ||
      !['direct', 'request'].includes(mode) || (mode === 'direct' && !restrictionRef))
    throw new TypeError('Invalid challenge context');
  return { token, group, user, startedAt: now, expiresAt: now + 300,
           mode, restrictionRef, remaining: 3, status: 'pending', messages: [] };
}
const job = (s, action, data={}) => ({ id: [s.token,action,data.chat,data.message].join(':'),
  action, group: s.group, user: s.user, token: s.token, memberSession: s.joinId, ...data });
const purge = (s, m) => job(s, 'delete-message', m);
export function transition(s, e) {
  const nothing = { state: s, jobs: [] };
  if (!e || e.token !== s.token || e.group !== s.group || !time(e.now) || e.now < s.startedAt) return nothing;
  if (e.kind === 'sent') {
    // Only the trusted Telegram response handler may supply a recorded message.
    if (!id(e.chat) || !id(e.message) || (e.chat !== s.group && e.chat !== s.user)) return nothing;
    const m = {chat: e.chat, message: e.message};
    if (s.status !== 'pending') return { state: s, jobs: [purge(s, m)] };
    if (s.messages.some(x => x.chat === m.chat && x.message === m.message)) return nothing;
    return { state: {...s, messages: [...s.messages, m]}, jobs: [] };
  }
  if (s.status !== 'pending' || e.user !== s.user) return nothing;
  let outcome;
  const expired = e.now >= s.expiresAt;
  if (e.kind === 'leave') outcome = 'left';
  else if (e.kind === 'expire') { if (!expired) return nothing; outcome = 'expired'; }
  else if (e.kind === 'answer') {
    // Correctness is computed by the server; never trust a value from callback data.
    if (expired) outcome = 'expired';
    else if (e.correct === true) outcome = 'passed';
    else if (e.correct === false && s.remaining > 1)
      return {state: {...s, remaining: s.remaining - 1}, jobs: []};
    else if (e.correct === false) outcome = 'failed';
    else return nothing;
  } else return nothing;
  const jobs = s.messages.map(m => purge(s, m));
  if (outcome === 'passed')
    jobs.push(job(s, s.mode === 'request' ? 'approve-join' : 'restore-owned-restriction',
                   { restrictionRef: s.restrictionRef }));
  if (outcome === 'expired' || outcome === 'failed')
    jobs.push(job(s, s.mode === 'request' ? 'decline-join' : 'remove-with-rejoin',
                   { restrictionRef: s.restrictionRef }));
  return { state: {...s, status: outcome, messages: [], remaining: outcome === 'failed' ? 0 : s.remaining}, jobs };
}
