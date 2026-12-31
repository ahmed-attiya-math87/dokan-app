import { NextResponse } from 'next/server';
import { loadState, saveState, publicState, hashSecret, verifySecret, signToken, verifyToken, uid, now, isPro, unifiedStatus, ORDER_STATUSES } from '../../../lib/server';
import { sendPush, validSubscription } from '../../../lib/push';

const err = (message, status = 400) => NextResponse.json({ ok: false, error: message }, { status });
const ok = (data = {}) => NextResponse.json({ ok: true, ...data });
const cleanPhone = (p) => {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '20' + d.slice(1);
  return d;
};
const validEgyptPhone = (p) => /^20(10|11|12|15)\d{8}$/.test(cleanPhone(p));

export async function POST(req) {
  try {
    const { action, token, ...a } = await req.json();
    const auth = verifyToken(token);
    const state = await loadState(); state.pendingVerifications = state.pendingVerifications || []; state.subscriptionRequests = state.subscriptionRequests || []; state.marketers = state.marketers || []; state.pushSubscriptions = state.pushSubscriptions || []; state.abandonedCarts = state.abandonedCarts || [];
    const storeByHandle = (h) => state.stores.find((s) => s.handle === String(h || '').toLowerCase().trim());
    const myStore = () => auth?.role === 'seller' ? state.stores.find((s) => s.id === auth.storeId) : null;
    const requireSeller = () => { const s = myStore(); if (!s) throw new Error('لازم تسجل دخول كبائع الأول'); return s; };
    const requireOwner = () => { if (auth?.role !== 'owner') throw new Error('صلاحية صاحب المنصة مطلوبة'); };

    switch (action) {
      case 'getState': return ok({ state: publicState(state, auth) });

      case 'requestWhatsappCode': {
        if (!validEgyptPhone(a.whatsapp)) return err('رقم الواتساب مش صحيح');
        const phone = cleanPhone(a.whatsapp);
        const me = myStore();
        if (state.stores.some((x) => !x.demo && x.id !== me?.id && cleanPhone(x.whatsapp) === phone)) return err('رقم الواتساب ده مسجل لمتجر تاني بالفعل. لو ده رقمك ومتجرك، سجل دخول أو كلّم الدعم');
        const code = String(Math.floor(100000 + Math.random() * 900000));
        state.pendingVerifications = state.pendingVerifications.filter((v) => v.phone !== phone && new Date(v.expiresAt) > new Date());
        state.pendingVerifications.push({ phone, codeHash: hashSecret(code), purpose: me ? 'seller' : 'create', storeId: me?.id || null, expiresAt: new Date(Date.now() + 15 * 60000).toISOString() });
        await saveState(state);
        return ok({ code, note: 'ابعت الكود ده من واتسابك لنفس رقمك، وبعدين اكتبه هنا. ده تأكيد عملي مجاني، مش إثبات ملكية رسمي زي رسائل OTP المدفوعة.' });
      }

      case 'createStore': {
        const handle = String(a.handle || '').toLowerCase().trim();
        if (!/^[a-z0-9-]{3,30}$/.test(handle)) return err('رابط المتجر لازم يكون حروف إنجليزي وأرقام من 3 لـ30 حرف');
        if (storeByHandle(handle)) return err('رابط المتجر ده مستخدم، اختار رابط تاني');
        if (!a.name?.trim()) return err('اكتب اسم المتجر');
        if (!validEgyptPhone(a.whatsapp)) return err('رقم الواتساب مش صحيح');
        if (cleanPhone(a.whatsapp) !== cleanPhone(a.whatsappConfirm)) return err('رقم الواتساب وتأكيده مش متطابقين');
        if (state.stores.some((x) => !x.demo && cleanPhone(x.whatsapp) === cleanPhone(a.whatsapp))) return err('رقم الواتساب ده مسجل لمتجر تاني بالفعل. لو ده رقمك ومتجرك، سجل دخول أو كلّم الدعم');
        const ver = state.pendingVerifications.find((v) => v.phone === cleanPhone(a.whatsapp) && v.purpose === 'create' && new Date(v.expiresAt) > new Date());
        if (!ver || !verifySecret(String(a.whatsappCode || ''), ver.codeHash)) return err('كود تأكيد الواتساب غلط أو انتهى. اطلب كود جديد وابعه لنفسك واتساب وبعدين اكتبه');
        state.pendingVerifications = state.pendingVerifications.filter((v) => v !== ver);
        if (String(a.pin || '').length < 4) return err('الرقم السري لازم يكون 4 أرقام على الأقل');
        let inviter = null;
        if (a.referralCode) {
          inviter = storeByHandle(a.referralCode);
          if (!inviter) return err('كود الدعوة مش صحيح');
        }
        const recoveryCode = uid().slice(0, 8).toUpperCase();
        const store = {
          id: uid(), handle, name: a.name.trim(), whatsapp: cleanPhone(a.whatsapp),
          pinHash: hashSecret(a.pin), recoveryHash: hashSecret(recoveryCode),
          plan: 'free', planExpires: null, referredBy: inviter?.id || null,
          discountAvailable: Boolean(inviter), whatsappVerified: true,
          settings: { description: '', deliveryFee: 50, vodafone: '', instapay: '', affiliateCommissionType: 'percent', affiliateCommissionValue: 0 },
          createdAt: now(),
        };
        state.stores.push(store);
        if (inviter) state.referrals.push({ id: uid(), inviterStoreId: inviter.id, inviteeStoreId: store.id, rewarded: false, createdAt: now() });
        await saveState(state);
        return ok({ token: signToken({ role: 'seller', storeId: store.id }), handle, recoveryCode, state: publicState(state, { role: 'seller', storeId: store.id }) });
      }

      case 'login': {
        const store = storeByHandle(a.handle);
        if (!store || !verifySecret(a.pin, store.pinHash)) return err('رابط المتجر أو الرقم السري غلط', 401);
        return ok({ token: signToken({ role: 'seller', storeId: store.id }), handle: store.handle });
      }

      case 'recover': {
        const store = storeByHandle(a.handle);
        if (!store || !verifySecret(String(a.recoveryCode || '').toUpperCase(), store.recoveryHash)) return err('كود الاسترجاع غلط', 401);
        if (String(a.newPin || '').length < 4) return err('الرقم السري الجديد لازم يكون 4 أرقام على الأقل');
        store.pinHash = hashSecret(a.newPin);
        const recoveryCode = uid().slice(0, 8).toUpperCase();
        store.recoveryHash = hashSecret(recoveryCode);
        await saveState(state);
        return ok({ token: signToken({ role: 'seller', storeId: store.id }), handle: store.handle, recoveryCode });
      }

      case 'ownerLogin': {
        const ownerPin = process.env.OWNER_PIN || '';
        if (!ownerPin) return err('كلمة سر صاحب المنصة مش مضبوطة في إعدادات الاستضافة (OWNER_PIN)');
        // Never accept a phone number as the owner password: not the published
        // Vodafone/support numbers, not any store WhatsApp, not phone-shaped.
        const published = [state.platform.vodafone, state.platform.supportWhatsapp, ...state.stores.map((x) => x.whatsapp)]
          .filter(Boolean).map(cleanPhone);
        const looksLikePhone = (v) => /^20(10|11|12|15)\d{8}$/.test(cleanPhone(v)) || /^01\d{9}$/.test(String(v).replace(/\D/g, ''));
        if (looksLikePhone(ownerPin) || published.includes(cleanPhone(ownerPin))) {
          return err('كلمة سر صاحب المنصة مضبوطة برقم موبايل منشور — ده خطر. غيّر OWNER_PIN في إعدادات الاستضافة لكلمة سر سرية مش رقم موبايل، وبعدين حاول تاني', 500);
        }
        const submitted = String(a.pin || '');
        if (looksLikePhone(submitted) || published.includes(cleanPhone(submitted))) return err('دي مش كلمة سر صاحب المنصة — رقم الموبايل المنشور مش بيفتح لوحة المالك', 401);
        // Rate limit: 5 failures -> 15 min lockout (stored in state)
        state.ownerLoginGuard = state.ownerLoginGuard || { fails: 0, lockedUntil: null };
        const guard = state.ownerLoginGuard;
        if (guard.lockedUntil && new Date(guard.lockedUntil) > new Date()) return err('محاولات دخول صاحب المنصة اتقفلت مؤقتًا بعد محاولات غلط كتير. حاول بعد 15 دقيقة', 429);
        const crypto = await import('crypto');
        const eq = submitted.length === ownerPin.length && crypto.timingSafeEqual(Buffer.from(submitted), Buffer.from(ownerPin));
        if (!eq) {
          guard.fails = (guard.fails || 0) + 1;
          if (guard.fails >= 5) { guard.lockedUntil = new Date(Date.now() + 15 * 60000).toISOString(); guard.fails = 0; }
          await saveState(state);
          return err('كلمة سر صاحب المنصة غلط', 401);
        }
        guard.fails = 0; guard.lockedUntil = null; await saveState(state);
        return ok({ token: signToken({ role: 'owner' }) });
      }

      case 'placeOrder': {
        const store = storeByHandle(a.handle);
        if (!store) return err('المتجر مش موجود', 404);
        if (!a.customerName?.trim() || !validEgyptPhone(a.customerPhone) || !a.address?.trim()) return err('املأ الاسم ورقم موبايل صحيح والعنوان');
        if (!Array.isArray(a.items) || !a.items.length) return err('السلة فاضية');
        const items = [];
        for (const item of a.items) {
          const p = state.products.find((x) => x.id === item.productId && x.storeId === store.id && x.active !== false);
          if (!p) return err('فيه منتج مش متاح دلوقتي');
          const qty = Math.max(1, parseInt(item.qty) || 1);
          if (p.stock != null && qty > p.stock) return err(`المتاح من «${p.name}» هو ${p.stock} بس`);
          items.push({ productId: p.id, name: p.name, price: p.price, cost: p.cost || 0, qty });
        }
        const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
        let discount = 0, couponCode = null;
        if (a.couponCode) {
          const c = state.coupons.find((x) => x.storeId === store.id && x.code === String(a.couponCode).toUpperCase() && x.active);
          if (!c || (c.expiresAt && new Date(c.expiresAt) < new Date()) || (c.maxUses && c.used >= c.maxUses) || subtotal < (c.minSubtotal || 0)) return err('الكوبون مش صالح');
          discount = c.type === 'percent' ? Math.round(subtotal * c.value / 100) : Math.min(c.value, subtotal);
          couponCode = c.code; c.used = (c.used || 0) + 1;
        }
        const deliveryFee = store.settings.deliveryFee || 0;
        // Affiliate marketer: /s/handle?ref=code
        let affiliate = null;
        const refCode = String(a.ref || '').toLowerCase().trim();
        if (refCode) {
          const m = state.marketers.find((x) => x.storeId === store.id && x.code === refCode && x.active !== false);
          if (m) {
            const netSubtotal = Math.max(0, subtotal - discount);
            let commission = 0; const breakdown = [];
            for (const i of items) {
              const prod = state.products.find((x) => x.id === i.productId);
              const lineNet = subtotal ? (i.price * i.qty) * (netSubtotal / subtotal) : 0;
              let c = null;
              if (prod?.commissionValue > 0) c = prod.commissionType === 'amount' ? prod.commissionValue * i.qty : lineNet * prod.commissionValue / 100;
              if (c == null && m.commissionValue > 0) c = m.commissionType === 'amount' ? null : lineNet * m.commissionValue / 100;
              if (c == null && !(m.commissionType === 'amount' && m.commissionValue > 0) && store.settings.affiliateCommissionValue > 0 && store.settings.affiliateCommissionType !== 'amount') c = lineNet * store.settings.affiliateCommissionValue / 100;
              if (c != null) { commission += c; breakdown.push({ productId: i.productId, name: i.name, qty: i.qty, commission: Math.round(c) }); }
            }
            // Fixed-amount rates (marketer first, else store) are per order, only if no per-item commission applied
            if (!breakdown.length) {
              if (m.commissionType === 'amount' && m.commissionValue > 0) commission = m.commissionValue;
              else if (store.settings.affiliateCommissionType === 'amount' && store.settings.affiliateCommissionValue > 0) commission = store.settings.affiliateCommissionValue;
            }
            affiliate = { marketerId: m.id, code: m.code, name: m.name, commission: Math.round(commission), breakdown, paid: false, paidAt: null };
          }
        }
        const order = {
          id: uid(), number: ++state.seq.order, storeId: store.id,
          customerName: a.customerName.trim(), customerPhone: cleanPhone(a.customerPhone), address: a.address.trim(),
          items, subtotal, discount, couponCode, deliveryFee, total: subtotal - discount + deliveryFee,
          paymentMethod: a.paymentMethod || 'cod', paid: false, status: 'new', affiliate,
          shipment: { status: 'new', carrier: '', trackingNumber: '', trackingUrl: '', expected: '', events: [{ status: 'new', at: now() }] },
          createdAt: now(),
        };
        for (const i of items) { const p = state.products.find((x) => x.id === i.productId); if (p.stock != null) p.stock -= i.qty; }
        state.orders.unshift(order);
        state.abandonedCarts = state.abandonedCarts.filter((c) => !(c.storeId === store.id && c.customerPhone === order.customerPhone));
        await saveState(state);
        // Free Web Push to the seller's devices (works with the tab closed).
        // Awaited so serverless doesn't kill it; failures never fail the order.
        const subs = state.pushSubscriptions.filter((x) => x.storeId === store.id);
        if (subs.length) {
          const results = await Promise.all(subs.map((sub) => sendPush(sub, {
            title: 'دكان — طلب جديد 🔔',
            body: `طلب ${order.number} في ${store.name} بـ${order.total} ج.م من ${order.customerName}`,
            url: '/',
          })));
          const dead = subs.filter((_, i) => results[i].gone).map((x) => x.endpoint);
          if (dead.length) {
            state.pushSubscriptions = state.pushSubscriptions.filter((x) => !dead.includes(x.endpoint));
            await saveState(state).catch(() => {});
          }
        }
        return ok({ order: { number: order.number, total: order.total, affiliate: affiliate ? { name: affiliate.name, code: affiliate.code } : null } });
      }

      case 'saveAbandonedCart': {
        const store = storeByHandle(a.handle);
        if (!store) return err('المتجر مش موجود', 404);
        if (!validEgyptPhone(a.customerPhone)) return err('رقم الموبايل مش صحيح');
        if (!Array.isArray(a.items) || !a.items.length) return err('السلة فاضية');
        const items = [];
        for (const item of a.items.slice(0, 50)) {
          const prod = state.products.find((x) => x.id === item.productId && x.storeId === store.id && x.active !== false);
          if (!prod) continue;
          const qty = Math.min(999, Math.max(1, parseInt(item.qty) || 1));
          items.push({ productId: prod.id, name: prod.name, price: prod.price, qty });
        }
        if (!items.length) return err('مفيش منتجات متاحة في السلة');
        const phone = cleanPhone(a.customerPhone);
        const cartKey = String(a.cartKey || '').slice(0, 80) || phone;
        const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
        const existing = state.abandonedCarts.find((c) => c.storeId === store.id && c.cartKey === cartKey);
        const data = { storeId: store.id, cartKey, customerName: String(a.customerName || '').trim().slice(0, 120),
          customerPhone: phone, address: String(a.address || '').trim().slice(0, 300), items, subtotal,
          total: subtotal + (store.settings.deliveryFee || 0), updatedAt: now() };
        if (existing) Object.assign(existing, data);
        else state.abandonedCarts.unshift({ id: uid(), createdAt: now(), ...data });
        const cutoff = Date.now() - 30 * 864e5;
        state.abandonedCarts = state.abandonedCarts.filter((c) => new Date(c.updatedAt || c.createdAt).getTime() >= cutoff).slice(0, 200);
        await saveState(state);
        return ok({ saved: true });
      }

      case 'dismissAbandonedCart': {
        const s = requireSeller();
        state.abandonedCarts = state.abandonedCarts.filter((c) => !(c.id === a.id && c.storeId === s.id));
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'track': {
        const order = state.orders.find((o) => o.number === parseInt(a.number) && o.customerPhone === cleanPhone(a.phone));
        if (!order) return err('مش لاقيين طلب بالبيانات دي، اتأكد من رقم الطلب والموبايل', 404);
        const store = state.stores.find((s) => s.id === order.storeId);
        return ok({ order: { number: order.number, status: unifiedStatus(order), total: order.total, items: order.items, shipment: { ...order.shipment, status: unifiedStatus(order) }, storeName: store?.name, storeWhatsapp: store?.whatsapp, createdAt: order.createdAt } });
      }

      case 'review': {
        const order = state.orders.find((o) => o.number === parseInt(a.number) && o.customerPhone === cleanPhone(a.phone));
        if (!order) return err('التقييم متاح للي اشترى فعلًا: اتأكد من رقم الطلب والموبايل', 404);
        const rating = Math.min(5, Math.max(1, parseInt(a.rating) || 5));
        state.reviews.unshift({ id: uid(), storeId: order.storeId, orderNumber: order.number, customerName: order.customerName, rating, comment: String(a.comment || '').slice(0, 500), hidden: false, createdAt: now() });
        await saveState(state);
        return ok();
      }

      case 'validateCoupon': {
        const store = storeByHandle(a.handle);
        const c = state.coupons.find((x) => x.storeId === store?.id && x.code === String(a.code || '').toUpperCase() && x.active);
        if (!c) return err('الكوبون مش صالح');
        return ok({ coupon: { code: c.code, type: c.type, value: c.value, minSubtotal: c.minSubtotal || 0 } });
      }

      // ---- Seller actions ----
      case 'verifyWhatsapp': {
        const s = requireSeller();
        const ver = state.pendingVerifications.find((v) => v.phone === cleanPhone(s.whatsapp) && v.purpose === 'seller' && v.storeId === s.id && new Date(v.expiresAt) > new Date());
        if (!ver || !verifySecret(String(a.whatsappCode || ''), ver.codeHash)) return err('كود تأكيد الواتساب غلط أو انتهى. اطلب كود جديد');
        state.pendingVerifications = state.pendingVerifications.filter((v) => v !== ver);
        s.whatsappVerified = true;
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'subscribePush': {
        const s = requireSeller();
        if (!validSubscription(a.subscription)) return err('اشتراك الإشعارات مش صالح');
        const { endpoint, keys } = a.subscription;
        state.pushSubscriptions = state.pushSubscriptions.filter((x) => x.endpoint !== endpoint);
        state.pushSubscriptions.push({ id: uid(), storeId: s.id, endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, createdAt: now() });
        await saveState(state); return ok({ subscribed: true });
      }

      case 'unsubscribePush': {
        const s = requireSeller();
        state.pushSubscriptions = state.pushSubscriptions.filter((x) => !(x.storeId === s.id && x.endpoint === a.endpoint));
        await saveState(state); return ok({ subscribed: false });
      }

      case 'updateSettings': {
        const s = requireSeller();
        // WhatsApp number is where orders go: changing it (or the payment
        // numbers) is sensitive. Server-side, no exceptions:
        //  - new WhatsApp must be valid, confirmed twice, not another store's
        //  - a fresh code requested BY THIS STORE for the NEW number
        //  - the seller's current PIN re-entered
        const hasWhatsapp = Object.prototype.hasOwnProperty.call(a, 'whatsapp');
        const whatsappChanged = hasWhatsapp && cleanPhone(a.whatsapp) !== cleanPhone(s.whatsapp);
        const paymentChanged =
          (a.vodafone != null && String(a.vodafone).replace(/\D/g, '') !== String(s.settings.vodafone || '').replace(/\D/g, '')) ||
          (a.instapay != null && String(a.instapay).trim() !== String(s.settings.instapay || '').trim());
        if (hasWhatsapp) {
          if (!validEgyptPhone(a.whatsapp)) return err('رقم واتساب المتجر مش صحيح — ما ينفعش يبقى فاضي أو ناقص');
          if (cleanPhone(a.whatsapp) !== cleanPhone(a.whatsappConfirm)) return err('رقم الواتساب وتأكيده مش متطابقين');
          if (state.stores.some((x) => x.id !== s.id && !x.demo && cleanPhone(x.whatsapp) === cleanPhone(a.whatsapp))) return err('رقم الواتساب ده مسجل لمتجر تاني بالفعل');
        }
        if (whatsappChanged || paymentChanged) {
          if (!verifySecret(String(a.currentPin || ''), s.pinHash)) return err('تغيير رقم الواتساب أو أرقام الدفع محتاج الرقم السري الحالي للمتجر — اكتبه قبل الحفظ', 401);
        }
        if (whatsappChanged) {
          const ver = state.pendingVerifications.find((v) => v.phone === cleanPhone(a.whatsapp) && v.purpose === 'seller' && v.storeId === s.id && new Date(v.expiresAt) > new Date());
          if (!ver || !verifySecret(String(a.whatsappCode || ''), ver.codeHash)) return err('تغيير رقم الواتساب محتاج كود تأكيد للرقم الجديد: اطلب كود وابعه لنفسك واتساب على الرقم الجديد واكتبه قبل الحفظ');
          state.pendingVerifications = state.pendingVerifications.filter((v) => v !== ver);
          s.whatsappVerified = true;
        }
        if (a.name) s.name = a.name.trim();
        if (hasWhatsapp) s.whatsapp = cleanPhone(a.whatsapp);
        Object.assign(s.settings, {
          description: a.description ?? s.settings.description,
          deliveryFee: Number(a.deliveryFee ?? s.settings.deliveryFee) || 0,
          vodafone: a.vodafone ?? s.settings.vodafone,
          instapay: a.instapay ?? s.settings.instapay,
          affiliateCommissionType: a.affiliateCommissionType === 'amount' ? 'amount' : (a.affiliateCommissionType ? 'percent' : s.settings.affiliateCommissionType || 'percent'),
          affiliateCommissionValue: a.affiliateCommissionValue != null ? Math.max(0, Number(a.affiliateCommissionValue) || 0) : (s.settings.affiliateCommissionValue || 0),
        });
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'saveProduct': {
        const s = requireSeller();
        const existing = a.id ? state.products.find((p) => p.id === a.id && p.storeId === s.id) : null;
        if (!existing && !isPro(s) && state.products.filter((p) => p.storeId === s.id).length >= 10) return err('الخطة المجانية لحد 10 منتجات. اشترك في برو لمنتجات بدون حد');
        const data = {
          name: String(a.name || '').trim(), price: Number(a.price) || 0,
          comparePrice: a.comparePrice ? Number(a.comparePrice) : null,
          cost: Number(a.cost) || 0, stock: a.stock === '' || a.stock == null ? null : Number(a.stock),
          lowStockAt: Number(a.lowStockAt) || 5, category: a.category || 'عام',
          description: a.description || '', image: a.image || '', active: a.active !== false,
          commissionType: a.commissionType === 'amount' ? 'amount' : 'percent',
          commissionValue: Math.max(0, Number(a.commissionValue) || 0),
        };
        if (!data.name) return err('اكتب اسم المنتج');
        if (!data.price || data.price <= 0) return err('السعر لازم يكون أكبر من صفر');
        if (data.comparePrice != null && data.comparePrice <= data.price) return err('السعر قبل الخصم لازم يكون أكبر من سعر البيع، وإلا سيبه فاضي');
        if (existing) Object.assign(existing, data);
        else state.products.unshift({ id: uid(), storeId: s.id, createdAt: now(), ...data });
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'deleteProduct': {
        const s = requireSeller();
        state.products = state.products.filter((p) => !(p.id === a.id && p.storeId === s.id));
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'restock': {
        const s = requireSeller();
        const p = state.products.find((x) => x.id === a.id && x.storeId === s.id);
        if (p) p.stock = (p.stock || 0) + (Number(a.qty) || 10);
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'updateOrder': {
        const s = requireSeller();
        const o = state.orders.find((x) => x.id === a.id && x.storeId === s.id);
        if (!o) return err('الطلب مش موجود', 404);
        const wasCancelled = ['cancelled', 'returned'].includes(unifiedStatus(o));
        // Status changes only via explicit a.status. Saving shipment details
        // must never reset status: the client form may carry a stale
        // shipment.status (e.g. 'new') from when the row first mounted.
        const newStatus = a.status;
        if (newStatus) {
          if (!ORDER_STATUSES.includes(newStatus)) return err('حالة الطلب مش صحيحة');
          o.status = newStatus;
          o.shipment = o.shipment || { carrier: '', trackingNumber: '', trackingUrl: '', expected: '', events: [] };
          if (o.shipment.status !== newStatus) { o.shipment.status = newStatus; o.shipment.events = o.shipment.events || []; o.shipment.events.push({ status: newStatus, at: now() }); }
        }
        if (a.paid != null) o.paid = Boolean(a.paid);
        if (a.shipment) { const { status: _ignored, events: _ev, ...rest } = a.shipment; Object.assign(o.shipment, rest); }
        const nowCancelled = ['cancelled', 'returned'].includes(o.status);
        if (nowCancelled && !wasCancelled) for (const i of o.items) { const p = state.products.find((x) => x.id === i.productId); if (p && p.stock != null) p.stock += i.qty; }
        if (!nowCancelled && wasCancelled) for (const i of o.items) { const p = state.products.find((x) => x.id === i.productId); if (p && p.stock != null) p.stock -= i.qty; }
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'deleteOrder': {
        const s = requireSeller();
        const o = state.orders.find((x) => x.id === a.id && x.storeId === s.id);
        if (!o) return err('الطلب مش موجود', 404);
        if (!['cancelled', 'returned'].includes(unifiedStatus(o))) {
          for (const i of o.items) { const p = state.products.find((x) => x.id === i.productId); if (p && p.stock != null) p.stock += i.qty; }
        }
        state.orders = state.orders.filter((x) => x.id !== o.id);
        await saveState(state); return ok({ state: publicState(state, auth), deletedOrder: o.number });
      }

      case 'saveCoupon': {
        const s = requireSeller();
        if (!isPro(s)) return err('الكوبونات ضمن خطة برو (149 ج.م/شهر) — انت على الخطة المجانية. اشترك في برو من صفحة الأسعار عشان تضيف كوبونات');
        const code = String(a.code || '').toUpperCase().trim();
        if (!code) return err('اكتب كود الكوبون');
        state.coupons.unshift({ id: uid(), storeId: s.id, code, type: a.type === 'percent' ? 'percent' : 'amount', value: Number(a.value) || 0, minSubtotal: Number(a.minSubtotal) || 0, maxUses: a.maxUses ? Number(a.maxUses) : null, used: 0, expiresAt: a.expiresAt || null, active: true, createdAt: now() });
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'deleteCoupon': {
        const s = requireSeller();
        state.coupons = state.coupons.filter((c) => !(c.id === a.id && c.storeId === s.id));
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'saveMarketingPost': {
        const s = requireSeller();
        state.marketingPosts.unshift({ id: uid(), storeId: s.id, text: String(a.text || ''), status: a.status || 'draft', scheduledAt: a.scheduledAt || null, createdAt: now() });
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'updateMarketingPost': {
        const s = requireSeller();
        const m = state.marketingPosts.find((x) => x.id === a.id && x.storeId === s.id);
        if (m) m.status = a.status;
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'deleteReview': {
        const s = requireSeller();
        state.reviews = state.reviews.filter((r) => !(r.id === a.id && r.storeId === s.id));
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'hideReview': {
        const s = requireSeller();
        const r = state.reviews.find((x) => x.id === a.id && x.storeId === s.id);
        if (r) r.hidden = true;
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'saveMarketer': {
        const s = requireSeller();
        const name = String(a.name || '').trim();
        if (!name) return err('اكتب اسم المسوّق');
        let code = String(a.code || '').toLowerCase().trim().replace(/[^a-z0-9-]/g, '');
        if (!code) code = uid().slice(0, 6);
        if (!/^[a-z0-9-]{3,30}$/.test(code)) return err('كود المسوّق لازم حروف إنجليزي وأرقام من 3 لـ30');
        const existing = a.id ? state.marketers.find((m) => m.id === a.id && m.storeId === s.id) : null;
        if (state.marketers.some((m) => m.storeId === s.id && m.code === code && m.id !== existing?.id)) return err('كود المسوّق ده مستخدم في متجرك، اختار كود تاني');
        const data = { name, phone: a.phone ? cleanPhone(a.phone) : '', code,
          commissionType: a.commissionType === 'amount' ? 'amount' : 'percent',
          commissionValue: Math.max(0, Number(a.commissionValue) || 0), active: a.active !== false };
        if (data.commissionType === 'percent' && data.commissionValue > 100) return err('نسبة العمولة ما تزيدش عن 100٪');
        if (existing) Object.assign(existing, data);
        else state.marketers.unshift({ id: uid(), storeId: s.id, createdAt: now(), ...data });
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'deleteMarketer': {
        const s = requireSeller();
        state.marketers = state.marketers.filter((m) => !(m.id === a.id && m.storeId === s.id));
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'markCommissionPaid': {
        const s = requireSeller();
        let count = 0, amount = 0;
        for (const o of state.orders) {
          if (o.storeId !== s.id || !o.affiliate || o.affiliate.paid) continue;
          if (a.orderId && o.id !== a.orderId) continue;
          if (a.marketerId && o.affiliate.marketerId !== a.marketerId) continue;
          if (!a.orderId && unifiedStatus(o) !== 'delivered') continue; // bulk: delivered only
          o.affiliate.paid = true; o.affiliate.paidAt = now(); count++; amount += o.affiliate.commission || 0;
        }
        if (!count) return err('مفيش عمولات مستحقة غير مدفوعة للاختيار ده (الدفع الجماعي للطلبات المسلّمة بس)');
        await saveState(state); return ok({ state: publicState(state, auth), paidCount: count, paidAmount: amount });
      }

      case 'requestSubscription': {
        const s = requireSeller();
        const amount = s.discountAvailable ? 75 : 149;
        const accountsSet = Boolean(state.platform.vodafone || state.platform.instapay);
        const transferRef = String(a.transferRef || '').trim();
        const request = { id: uid(), storeId: s.id, amount, transferRef,
          status: accountsSet && transferRef ? 'pending' : 'awaiting_payment',
          note: accountsSet ? (transferRef ? 'مستني مراجعة صاحب المنصة' : 'اتسجل طلبك، ابعت مرجع التحويل بعد ما تحوّل') : 'اتسجل طلبك عند صاحب المنصة، وحسابات الاستلام لسه بتتظبط — هنفعّل برو أول ما التحويل يتأكد',
          createdAt: now() };
        state.subscriptionRequests.unshift(request);
        await saveState(state); return ok({ state: publicState(state, auth), request });
      }

      // ---- Owner actions ----
      case 'setPlatform': {
        requireOwner();
        Object.assign(state.platform, { vodafone: a.vodafone || '', instapay: a.instapay || '', supportWhatsapp: a.supportWhatsapp || '' });
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'decideSubscription': {
        requireOwner();
        const r = state.subscriptionRequests.find((x) => x.id === a.id);
        if (!r) return err('الطلب مش موجود', 404);
        r.status = a.approve ? 'approved' : 'rejected'; r.reason = a.reason || '';
        if (a.approve) {
          const s = state.stores.find((x) => x.id === r.storeId);
          s.plan = 'pro';
          const base = s.planExpires && new Date(s.planExpires) > new Date() ? new Date(s.planExpires) : new Date();
          s.planExpires = new Date(base.getTime() + 30 * 864e5).toISOString();
          if (s.discountAvailable) s.discountAvailable = false;
          const ref = state.referrals.find((x) => x.inviteeStoreId === s.id && !x.rewarded);
          if (ref) {
            ref.rewarded = true;
            const inviter = state.stores.find((x) => x.id === ref.inviterStoreId);
            if (inviter) {
              inviter.plan = 'pro';
              const b = inviter.planExpires && new Date(inviter.planExpires) > new Date() ? new Date(inviter.planExpires) : new Date();
              inviter.planExpires = new Date(b.getTime() + 30 * 864e5).toISOString();
            }
          }
        }
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'setPlan': {
        requireOwner();
        const s = state.stores.find((x) => x.id === a.storeId);
        if (s) { s.plan = a.plan; s.planExpires = a.plan === 'pro' ? new Date(Date.now() + 30 * 864e5).toISOString() : null; }
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      case 'resetSellerPin': {
        requireOwner();
        const s = state.stores.find((x) => x.id === a.storeId);
        if (!s) return err('المتجر مش موجود', 404);
        s.pinHash = hashSecret(a.newPin);
        await saveState(state); return ok({ state: publicState(state, auth) });
      }

      default: return err('إجراء غير معروف');
    }
  } catch (e) {
    return err(e.message || 'حصلت مشكلة، حاول تاني', 500);
  }
}
