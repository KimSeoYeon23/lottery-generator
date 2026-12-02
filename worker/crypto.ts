const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false, ignoreBOM: false });

const bytesToHex = (bytes: Uint8Array): string => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
};

const hexToBytes = (hex: string): Uint8Array => {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

const base64ToBytes = (b64: string): Uint8Array => {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
};

const modPow = (base: bigint, exp: bigint, mod: bigint): bigint => {
  let result = 1n;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) {
      result = (result * b) % mod;
    }
    e >>= 1n;
    b = (b * b) % mod;
  }
  return result;
};

const nonZeroRandomBytes = (length: number): Uint8Array => {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  for (let i = 0; i < length; i += 1) {
    while (out[i] === 0) {
      const single = new Uint8Array(1);
      crypto.getRandomValues(single);
      out[i] = single[0];
    }
  }
  return out;
};

/** RFC 8017 RSAES-PKCS1-v1_5 Type 2 encryption returning lowercase hex */
export const rsaEncryptHex = (text: string, modHex: string, expHex: string): string => {
  const n = BigInt(`0x${modHex}`);
  const e = BigInt(`0x${expHex}`);
  const k = Math.ceil(modHex.length / 2);
  const msgBytes = encoder.encode(text);

  if (msgBytes.length > k - 11) {
    throw new Error('Message too long for RSA key size');
  }

  const psLen = k - msgBytes.length - 3;
  const ps = nonZeroRandomBytes(psLen);
  const em = new Uint8Array(k);
  em[0] = 0x00;
  em[1] = 0x02;
  em.set(ps, 2);
  em[2 + psLen] = 0x00;
  em.set(msgBytes, 3 + psLen);

  const m = BigInt(`0x${bytesToHex(em)}`);
  const c = modPow(m, e, n);
  return c.toString(16).padStart(k * 2, '0');
};

const deriveAesKey = async (
  keyStr: string,
  salt: Uint8Array,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> => {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(keyStr),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 1000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-CBC', length: 128 },
    false,
    [usage],
  );
};

export const aesEncrypt = async (plaintext: string, keyStr: string): Promise<string> => {
  const salt = new Uint8Array(32);
  const iv = new Uint8Array(16);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveAesKey(keyStr, salt, 'encrypt');
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-CBC', iv: iv as BufferSource },
    key,
    encoder.encode(plaintext),
  );
  return `${bytesToHex(salt)}${bytesToHex(iv)}${bytesToBase64(new Uint8Array(encrypted))}`;
};

export const aesDecrypt = async (enctext: string, keyStr: string): Promise<string> => {
  const salt = hexToBytes(enctext.slice(0, 64));
  const iv = hexToBytes(enctext.slice(64, 96));
  const cipherBytes = base64ToBytes(enctext.slice(96));

  const key = await deriveAesKey(keyStr, salt, 'decrypt');
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-CBC', iv: iv as BufferSource },
    key,
    cipherBytes as BufferSource,
  );
  return decoder.decode(decrypted);
};
