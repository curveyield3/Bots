const knownKinds = new Set(['group', 'supergroup']);

export function recentChatObjectName(message) {
  const id = message?.chat?.id;
  if (!Number.isSafeInteger(id) || id === 0) return null;
  if (message.chat.type === 'private') {
    if (id <= 0 || message.from?.id !== id) return null;
  } else if (!knownKinds.has(message.chat.type) || id >= 0) return null;
  return 'chat:v2:' + String(id);
}

// Identities are derived only from Telegram's authenticated updates. The
// caller must separately authorize the private candidate or specific preview group.
export async function durableMemoryScope(message, options) {
  if (!options) return null;
  const { privateUserId, privateGroupId, secret } = options;
  const name = recentChatObjectName(message);
  if (!name || typeof secret !== 'string' || !/^[0-9a-f]{64}$/i.test(secret)) return null;
  const id = message.chat.id;
  const kind = message.chat.type === 'private'
    ? (id === privateUserId ? 'private_dm' : null)
    : (id === privateGroupId ? 'private_test_group' : null);
  if (!kind) return null;
  const encode = new TextEncoder();
  const keyBytes = Uint8Array.from(secret.match(/../g), byte => Number.parseInt(byte, 16));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encode.encode('curveyield:telegram:memory:v1:' + kind + ':' + id));
  const scopeKey = [...new Uint8Array(signature)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return { scopeKey, kind };
}
