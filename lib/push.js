import crypto from 'crypto';

// Web Push (RFC 8030 + RFC 8291 aes128gcm + RFC 8292 VAPID) with zero
// dependencies and zero cost: the browser vendors' push services are free.
//
// VAPID keys: if VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY env vars are set they
// are used as-is. Otherwise a stable P-256 keypair is derived from
// AUTH_SECRET (already required in production), so push works with no new
// env vars and no secret ever enters the repo. Rotating AUTH_SECRET
// invalidates existing subscriptions; sellers just re-enable notifications.

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const fromB64url = (s) => Buffer.from(String(s || ''), 'base64url');

let cachedKeys = null;
export function vapidKeys() {
  if (cachedKeys) return cachedKeys;
  const envPub = process.env.VAPID_PUBLIC_KEY;
  const envPriv = process.env.VAPID_PRIVATE_KEY;
  if (envPub && envPriv) {
    cachedKeys = { publicKey: envPub, privateKey: envPriv };
    return cachedKeys;
  }
  const secret = process.env.AUTH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'dev-only-secret-change-me';
  // Derive a P-256 private scalar from the secret. P-256 order n is just
  // below 2^256, so a sha256 digest is a valid scalar with overwhelming
  // probability; the loop re-hashes in the astronomically unlikely case.
  const N = BigInt('0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551');
  let seed = `dokan-vapid:${secret}`;
  let scalar;
  do {
    scalar = crypto.createHash('sha256').update(seed).digest();
    seed += ':retry';
  } while (BigInt('0x' + scalar.toString('hex')) === 0n || BigInt('0x' + scalar.toString('hex')) >= N);
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(scalar);
  cachedKeys = { publicKey: b64url(ecdh.getPublicKey()), privateKey: b64url(scalar) };
  return cachedKeys;
}

export const vapidPublicKey = () => vapidKeys().publicKey;

function vapidJwt(endpoint) {
  const { publicKey, privateKey } = vapidKeys();
  const pub = fromB64url(publicKey); // 65-byte uncompressed point
  const key = crypto.createPrivateKey({
    key: {
      kty: 'EC', crv: 'P-256',
      d: privateKey,
      x: b64url(pub.subarray(1, 33)),
      y: b64url(pub.subarray(33, 65)),
    },
    format: 'jwk',
  });
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64url(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: process.env.VAPID_SUBJECT || 'https://dokan-app-three.vercel.app',
  }));
  const signingInput = `${header}.${claims}`;
  const sig = crypto.sign('sha256', Buffer.from(signingInput), { key, dsaEncoding: 'ieee-p1363' });
  return `${signingInput}.${b64url(sig)}`;
}

// RFC 8291 aes128gcm encryption of the payload for one subscription.
export function encryptPayload(subscription, payload) {
  const clientPub = fromB64url(subscription.keys.p256dh); // 65 bytes
  const authSecret = fromB64url(subscription.keys.auth); // 16 bytes
  const ecdh = crypto.createECDH('prime256v1');
  const serverPub = ecdh.generateKeys(); // 65-byte uncompressed point
  const shared = ecdh.computeSecret(clientPub);

  const ikm = Buffer.from(crypto.hkdfSync(
    'sha256', shared, authSecret,
    Buffer.concat([Buffer.from('WebPush: info\0'), clientPub, serverPub]), 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync(
    'sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync(
    'sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));

  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const plaintext = Buffer.concat([Buffer.from(payload), Buffer.from([0x02])]); // final-record delimiter
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([serverPub.length]), serverPub, ciphertext]);
}

// Returns { ok, status, gone } — gone=true means the subscription is dead
// (404/410) and should be pruned. Never throws.
export async function sendPush(subscription, payloadObject) {
  try {
    const body = encryptPayload(subscription, JSON.stringify(payloadObject));
    const res = await fetch(subscription.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `vapid t=${vapidJwt(subscription.endpoint)}, k=${vapidPublicKey()}`,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400',
        Urgency: 'high',
      },
      body,
    });
    return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410 };
  } catch (e) {
    return { ok: false, status: 0, gone: false, error: e.message };
  }
}

export function validSubscription(sub) {
  try {
    const url = new URL(sub?.endpoint);
    if (url.protocol !== 'https:') return false;
    return fromB64url(sub.keys?.p256dh).length === 65 && fromB64url(sub.keys?.auth).length >= 16;
  } catch { return false; }
}
