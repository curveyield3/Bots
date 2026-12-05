const HOUR_MS = 3600000;
const MAX_WINDOW_MS = 30 * 60 * 1000;
const topics = new Map([
  ['boosthub', { pattern: /\bboosthub\b/i, label: 'BoostHub' }],
  ['cyvlsdt', { pattern: /\bcyvlSDT\b/i, label: 'cyvlSDT' }],
  ['sdcrv', { pattern: /\bsdCRV\b/i, label: 'sdCRV' }],
  ['omni-vaults', { pattern: /\bomni[ -]?vaults?\b/i, label: 'Omni Vaults' }],
  ['markets', { pattern: /\b(?:curveyield markets|creator fees|interest rate models?)\b/i, label: 'CurveYield Markets' }],
  ['dex', { pattern: /\b(?:curveyield dex|adaptive fees|balancer pools?)\b/i, label: 'CurveYield DEX' }],
  ['chain', { pattern: /\bcurveyield chain\b/i, label: 'CurveYield Chain' }],
  ['cydx', { pattern: /\bCYDx\b/i, label: 'CYDx' }],
]);
const supportedTags = values => Array.isArray(values) && values.length >= 1 && values.length <= 4 &&
  new Set(values).size === values.length && values.every(value => topics.has(value));
const summaryText = values => 'Earlier protocol topics: ' + values.map(value => topics.get(value).label).join(', ') + '.';

export function compileRollingSummary(rows, now = Date.now()) {
  // Keep the four newest turns verbatim only in their existing short-lived
  // state. Compact older pairs after at least four complete exchanges.
  if (!Array.isArray(rows) || rows.length < 8 || rows.length > 10 || rows.length % 2) return null;
  if (rows.some((r, i) => r?.role !== (i % 2 ? 'assistant' : 'user') ||
    !Number.isSafeInteger(r.timestamp) || r.timestamp > now || r.timestamp < now - MAX_WINDOW_MS ||
    (i > 0 && r.timestamp < rows[i - 1].timestamp) ||
    typeof r.content !== 'string' || r.content.length > 1200)) return null;
  const older = rows.slice(0, -4);
  const tags = new Set();
  for (const row of older.filter(r => r.role === 'user').reverse()) {
    for (const [id, { pattern }] of topics) if (pattern.test(row.content)) tags.add(id);
  }
  const values = [...tags].slice(0, 4);
  if (!values.length) return null;
  return { started: older[0].timestamp, ended: older.at(-1).timestamp,
    expires: older.at(-1).timestamp + HOUR_MS, topics: values, text: summaryText(values) };
}

function groupScope(scope) {
  return scope?.kind === 'private_test_group' && /^[0-9a-f]{64}$/.test(scope.scopeKey ?? '');
}

export async function saveRollingSummary(db, scope, summary, now = Date.now()) {
  if (!groupScope(scope) || !summary || !supportedTags(summary.topics) ||
    ![summary.started, summary.ended, summary.expires].every(Number.isSafeInteger) ||
    summary.started > summary.ended || summary.started < now - MAX_WINDOW_MS ||
    summary.ended > now || summary.expires !== summary.ended + HOUR_MS ||
    summary.text !== summaryText(summary.topics)) return false;
  const { scopeKey } = scope;
  await db.batch([
    db.prepare('INSERT INTO chat_scopes (scope_key,scope_kind,created_at_ms) VALUES (?,?,?) ON CONFLICT(scope_key) DO NOTHING')
      .bind(scopeKey, scope.kind, now),
    db.prepare(`INSERT INTO chat_summaries (scope_key,started_at_ms,ended_at_ms,topics_json,summary,expires_at_ms)
      SELECT scope_key,?,?,?,?,? FROM chat_scopes WHERE scope_key=? AND scope_kind=?
      ON CONFLICT(scope_key) DO UPDATE SET started_at_ms=excluded.started_at_ms,
      ended_at_ms=excluded.ended_at_ms,topics_json=excluded.topics_json,summary=excluded.summary,expires_at_ms=excluded.expires_at_ms
      WHERE excluded.ended_at_ms>chat_summaries.ended_at_ms`)
      .bind(summary.started, summary.ended, JSON.stringify(summary.topics), summary.text, summary.expires, scopeKey, scope.kind),
  ]);
  return true;
}

export async function readRollingTopics(db, scope, now = Date.now()) {
  if (!groupScope(scope)) return [];
  const row = await db.prepare(`SELECT s.topics_json FROM chat_summaries s
    JOIN chat_scopes c ON c.scope_key=s.scope_key
    WHERE s.scope_key=? AND c.scope_kind=? AND s.ended_at_ms<=? AND s.expires_at_ms>?`)
    .bind(scope.scopeKey, scope.kind, now, now).first();
  try {
    const values = JSON.parse(row?.topics_json ?? 'null');
    return supportedTags(values) ? values : [];
  } catch { return []; }
}

// Supply missing topic only for a narrow follow-up and a unique prior topic.
// Re-check safety and public sources as for any other knowledge query.
export function resolveTopicReference(question, values) {
  if (!supportedTags(values) || values.length !== 1 || typeof question !== 'string') return question;
  if (!/^(?:what about (?:its|their) |how does (?:it|that) )/i.test(question.trim())) return question;
  return topics.get(values[0]).label + ': ' + question;
}

export async function purgeExpiredSummary(db, scope, now = Date.now()) {
  if (!groupScope(scope)) return false;
  await db.prepare(`DELETE FROM chat_summaries WHERE expires_at_ms<=? AND scope_key IN
    (SELECT scope_key FROM chat_scopes WHERE scope_key=? AND scope_kind=?)`)
    .bind(now, scope.scopeKey, scope.kind).run();
  return true;
}

