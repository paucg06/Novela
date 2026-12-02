function b64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function loadVaultDescriptor() {
  try {
    const res = await fetch(`./data/vault.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.salt || !data.iv || !data.ciphertext) return null;
    return data;
  } catch (e) {
    return null;
  }
}

export async function decryptVaultToken(vault, password) {
  if (!vault || !password) throw new Error('MISSING_VAULT_OR_PASSWORD');
  if (!globalThis.crypto || !globalThis.crypto.subtle) {
    throw new Error('WEBCRYPTO_UNAVAILABLE');
  }

  const enc = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const aesKey = await globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: b64ToBytes(vault.salt),
      iterations: Number(vault.iterations) || 310000,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  const decryptedBuf = await globalThis.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: b64ToBytes(vault.iv)
    },
    aesKey,
    b64ToBytes(vault.ciphertext)
  );

  const parsed = JSON.parse(new TextDecoder().decode(decryptedBuf));
  if (!parsed || !parsed.token) throw new Error('INVALID_VAULT_PAYLOAD');
  return String(parsed.token);
}
