import crypto from 'crypto';
import { vapidPublicKey } from './push';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SECRET = process.env.AUTH_SECRET || SERVICE_KEY || 'dev-only-secret-change-me';

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

export function hashSecret(secret) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(secret), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
export function verifySecret(secret, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(String(secret), salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(candidate));
}
export function signToken(payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 30 * 864e5 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}
export function verifyToken(token) {
  try {
    const [body, sig] = String(token || '').split('.');
    const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    return payload.exp > Date.now() ? payload : null;
  } catch { return null; }
}

function seedState() {
  const storeId = 'demo-store';
  return {
    stores: [{
      id: storeId, handle: 'demo', name: 'متجر تجريبي — دكان', whatsapp: '201000000000',
      pinHash: hashSecret('0000'), recoveryHash: hashSecret('demo-recovery'),
      plan: 'pro', planExpires: null, referredBy: null, discountAvailable: false, demo: true,
      settings: { description: 'متجر تجريبي لعرض شكل دكان. اعمل متجرك مجانًا وابدأ البيع على واتساب.', deliveryFee: 50, vodafone: '', instapay: '', affiliateCommissionType: 'percent', affiliateCommissionValue: 10 },
      createdAt: now(),
    }],
    products: [
      { id: uid(), storeId, name: 'منتج تجريبي أول', price: 250, comparePrice: 320, cost: 150, stock: 20, lowStockAt: 5, category: 'عام', description: 'وصف المنتج يظهر هنا للعميل.', image: '', active: true, createdAt: now() },
      { id: uid(), storeId, name: 'منتج تجريبي ثانٍ', price: 180, comparePrice: null, cost: 100, stock: 3, lowStockAt: 5, category: 'عام', description: 'مثال على تنبيه قرب النفاد.', image: '', active: true, createdAt: now() },
    ],
    orders: [], coupons: [], reviews: [], marketingPosts: [], marketers: [], abandonedCarts: [],
    subscriptionRequests: [], referrals: [], pendingVerifications: [], pushSubscriptions: [],
    platform: { vodafone: '', instapay: '', supportWhatsapp: '' },
    seq: { order: 1000 },
  };
}

// In-memory fallback for local development only (not persistent on Vercel).
globalThis.__dokanState = globalThis.__dokanState || null;

async function supabaseFetch(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json', ...(options.headers || {}),
    },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Supabase error ${res.status}: ${await res.text()}`);
  return res;
}

export async function loadState() {
  if (SUPABASE_URL && SERVICE_KEY) {
    const res = await supabaseFetch('dokan_kv?key=eq.main&select=value');
    const rows = await res.json();
    if (rows.length) return rows[0].value;
    const state = seedState();
    await saveState(state);
    return state;
  }
  if (!globalThis.__dokanState) globalThis.__dokanState = seedState();
  return structuredClone(globalThis.__dokanState);
}

export async function saveState(state) {
  if (SUPABASE_URL && SERVICE_KEY) {
    await supabaseFetch('dokan_kv', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ key: 'main', value: state, updated_at: now() }),
    });
    return;
  }
  globalThis.__dokanState = structuredClone(state);
}

export function isPro(store) {
  return store.plan === 'pro' && (!store.planExpires || new Date(store.planExpires) > new Date());
}

export const ORDER_STATUSES = ['new','confirmed','preparing','shipped','out','delivered','cancelled','returned'];
export function unifiedStatus(o) {
  if (['cancelled','returned'].includes(o.status)) return o.status;
  const ship = o.shipment?.status;
  if (['preparing','shipped','out','delivered'].includes(ship)) return ship;
  if (ORDER_STATUSES.includes(o.status)) return o.status;
  return 'new';
}
export function publicState(state, auth) {
  const myStoreId = auth?.role === 'seller' ? auth.storeId : null;
  const isOwner = auth?.role === 'owner';
  return {
    stores: state.stores.map((s) => {
      const { pinHash, recoveryHash, ...rest } = s;
      return { ...rest, pro: isPro(s), whatsappVerified: s.demo ? true : s.whatsappVerified === true };
    }),
    products: state.products.filter((p) => p.active !== false || p.storeId === myStoreId || isOwner)
      .map((p) => (p.storeId === myStoreId || isOwner ? p : { ...p, cost: undefined, commissionType: undefined, commissionValue: undefined })),
    orders: (isOwner ? state.orders : state.orders.filter((o) => o.storeId === myStoreId))
      .map((o) => ({ ...o, status: unifiedStatus(o), shipment: { ...o.shipment, status: unifiedStatus(o) } })),
    coupons: state.coupons.filter((c) => c.storeId === myStoreId || isOwner),
    marketers: (state.marketers || []).map((m) => (m.storeId === myStoreId || isOwner ? m
      : { id: m.id, storeId: m.storeId, name: m.name, code: m.code, active: m.active })),
    reviews: state.reviews.filter((r) => !r.hidden),
    marketingPosts: state.marketingPosts.filter((m) => m.storeId === myStoreId || isOwner),
    subscriptionRequests: isOwner ? state.subscriptionRequests
      : state.subscriptionRequests.filter((r) => r.storeId === myStoreId),
    abandonedCarts: (state.abandonedCarts || []).filter((c) => c.storeId === myStoreId || isOwner),
    referrals: isOwner ? state.referrals
      : state.referrals.filter((r) => r.inviterStoreId === myStoreId || r.inviteeStoreId === myStoreId),
    popular: (() => { const c={}; state.orders.forEach(o=>o.items.forEach(i=>{c[i.productId]=(c[i.productId]||0)+i.qty;})); return c; })(),
    platform: state.platform,
    pushPublicKey: vapidPublicKey(), // public VAPID key only; subscriptions never leave the server
    persistent: Boolean(SUPABASE_URL && SERVICE_KEY),
  };
}
