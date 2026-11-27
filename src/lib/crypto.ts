import * as Crypto from 'expo-crypto';

/** Hash password with a random 16-byte salt using SHA-256. */
export async function hashPassword(plain: string): Promise<string> {
  const bytes = Crypto.getRandomBytes(16);
  const salt = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${salt}:${plain}`
  );
  return `sha256$${salt}$${digest}`;
}

/** Verify input password against stored salted SHA-256 hash (with legacy plain migration). */
export async function verifyPassword(
  plain: string,
  stored?: string | null
): Promise<{ ok: boolean; needsUpgrade: boolean }> {
  if (!stored) return { ok: false, needsUpgrade: false };

  if (stored.startsWith('sha256$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return { ok: false, needsUpgrade: false };
    const [, salt, expectedHash] = parts;
    const digest = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `${salt}:${plain}`
    );
    return { ok: digest === expectedHash, needsUpgrade: false };
  }

  // Legacy plaintext compatibility: auto-upgrade on successful verification
  const matches = stored === plain;
  return { ok: matches, needsUpgrade: matches };
}
