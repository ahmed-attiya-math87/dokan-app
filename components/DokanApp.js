'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import InstallApp from './InstallApp';

const money = (n) => `${Number(n || 0).toLocaleString('ar-EG')} ج.م`;
const ORDER_STATUS = { new: 'جديد', confirmed: 'اتأكد', preparing: 'جاري التجهيز', shipped: 'اتشحن', out: 'خرج للتوصيل', delivered: 'اتسلّم', cancelled: 'ملغي', returned: 'مرتجع' };
const SHIP_STATUS = ORDER_STATUS;
const PAYMENT_LABEL = { cod: 'عند الاستلام', vodafone: 'فودافون كاش', instapay: 'إنستاباي' };
const SUB_STATUS = { pending: 'مستني مراجعة التحويل', awaiting_payment: 'اتسجل — مستني التحويل/حسابات الاستلام', approved: 'اتفعّل برو ✓', rejected: 'اترفض' };

async function api(action, payload = {}, token) {
  const res = await fetch('/api/dokan', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, token: token || localStorage.getItem('dokan-token') || undefined, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(data.error || 'حصلت مشكلة في الاتصال، حاول تاني');
  return data;
}


function ConfirmButton({ label, confirmText, className, disabled, onConfirm }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return <>
    <button type="button" className={className} disabled={disabled || busy} onClick={() => setOpen(true)}>{busy ? 'بيتنفذ…' : label}</button>
    {open && <span className="confirm-modal" role="dialog" aria-modal="true" style={{position:'fixed',inset:0,background:'rgba(0,0,0,.55)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:9999,padding:16}}>
      <span style={{background:'#fff',color:'#123',borderRadius:16,padding:20,maxWidth:420,width:'100%',boxShadow:'0 20px 60px rgba(0,0,0,.35)'}}>
        <p style={{marginTop:0}}>{confirmText}</p>
        <span className="row">
          <button type="button" className="primary" disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); setOpen(false); } finally { setBusy(false); } }}>{busy ? 'بيتنفذ…' : 'أيوه، أكّد'}</button>
          <button type="button" disabled={busy} onClick={() => setOpen(false)}>إلغاء</button>
        </span>
      </span>
    </span>}
  </>;
}

export default function DokanApp({ initialHandle = null, joinRef = null, affiliateRef = null, landingProductId = null }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [handle, setHandle] = useState(initialHandle);
  const [tab, setTab] = useState(initialHandle ? 'store' : 'directory');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState({});
  const [seenOrders, setSeenOrders] = useState(() => Number(localStorageSafe('dokan-seen-orders')) || 0);
  const [authTick, setAuthTick] = useState(0);

  function localStorageSafe(k) { try { return localStorage.getItem(k); } catch { return null; } }

  const refresh = useCallback(async () => {
    try { const d = await api('getState'); setState(d.state); } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { refresh(); }, [refresh, authTick]);

  const myHandle = typeof window !== 'undefined' ? localStorageSafe('dokan-my-handle') : null;
  const isOwner = typeof window !== 'undefined' && localStorageSafe('dokan-role') === 'owner';
  const myStore = state?.stores.find((s) => s.handle === myHandle);
  const store = state?.stores.find((s) => s.handle === handle);
  const newOrders = myStore ? state.orders.filter((o) => o.storeId === myStore.id && o.status === 'new').length : 0;

  // Poll for new orders while admin is open
  const prevNew = useRef(null);
  useEffect(() => {
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [refresh]);
  useEffect(() => {
    document.title = newOrders > 0 ? `(${newOrders}) طلب جديد — دكان` : 'دكان — متجرك على واتساب';
    if (prevNew.current !== null && newOrders > prevNew.current && myStore) {
      setNotice(`🔔 عندك ${newOrders} طلب جديد مستني تأكيدك`);
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator(); const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination); osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.15, ctx.currentTime); osc.start(); osc.stop(ctx.currentTime + 0.35);
      } catch {}
      try {
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification('دكان — طلب جديد 🔔', { body: `عندك ${newOrders} طلب جديد في ${myStore.name} مستني تأكيدك` });
        }
      } catch {}
    }
    prevNew.current = newOrders;
  }, [newOrders, myStore]);

  const act = async (action, payload) => {
    setError('');
    try {
      const d = await api(action, payload);
      if (d.state) setState(d.state); else await refresh();
      return d;
    } catch (e) { setError(e.message); throw e; }
  };

  if (!state) return <main className="wrap"><div className="loading"><img src="/logo.webp" alt="دكان" /><p className="muted">بنحمّل دكان…</p>{error && <p className="alert">{error}</p>}</div></main>;

  const visibleStores = state.stores.filter((s) =>
    (s.demo || s.whatsappVerified !== false) &&
    (state.products.some((p) => p.storeId === s.id) || s.handle === myHandle))
    .filter((s) => !search || s.name.includes(search) || s.handle.includes(search.toLowerCase()));

  return (
    <main className="wrap">
      <header className="hero">
        <a href="/" className="brand"><img className="logo" src="/logo.webp" alt="شعار دكان" /><span><strong>دكان</strong><small>متجرك على واتساب</small></span></a>
        <nav>
          <button onClick={() => { setTab('directory'); setHandle(null); history.pushState(null, '', '/'); }}>المتاجر</button>
          <button onClick={() => setTab('pricing')}>الأسعار</button>
          <button onClick={() => setTab('track')}>تتبع الشحنة</button>
          {myStore && <button onClick={() => { setHandle(myStore.handle); setTab('admin'); }}>إدارة متجري{newOrders > 0 && <span className="badge">{newOrders}</span>}</button>}
          {!myStore && <button className="primary gold" onClick={() => setTab('create')}>اعمل متجرك مجانًا</button>}
          <InstallApp appName="دكان" />
        </nav>
      </header>

      {!state.persistent && <p className="warn">وضع تجريبي محلي: البيانات مش محفوظة دائمًا لحد ما تربط Supabase (شوف README).</p>}
      {error && <p className="alert">{error}</p>}
      {notice && <p className="notice" onClick={() => setNotice('')}>{notice} ✕</p>}

      {tab === 'directory' && (
        <section>
          <div className="intro">
            <h1>بيع على واتساب من غير ما تبعت صور وأسعار كل مرة</h1>
            <p>رابط متجر خاص بيك، طلبات واتساب جاهزة، دفع وتتبع شحنة ومخزون وتقارير أرباح. مجاني لحد 10 منتجات.</p>
            <p className="chips"><span>✓ دفع عند الاستلام</span><span>✓ توصيل</span><span>✓ طلب واتساب جاهز</span><span>✓ رابط خاص لكل بائع</span></p>
          </div>
          <input className="search" placeholder="دوّر على متجر بالاسم أو الرابط…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="grid">
            {visibleStores.map((s, i) => {
              const reviews = state.reviews.filter((r) => r.storeId === s.id);
              const avg = reviews.length ? (reviews.reduce((a, r) => a + r.rating, 0) / reviews.length).toFixed(1) : null;
              return (
                <a key={s.id} className={`card store-card sc${[...s.handle].reduce((a,c)=>a+c.charCodeAt(0),0)%6}`} href={`/s/${s.handle}`}>
                  <span className="avatar">{s.name.slice(0, 1)}</span>
                  <strong>{s.name}</strong>
                  <small>/{s.handle}{avg ? ` · ★ ${avg} (${reviews.length})` : ''}</small>
                  <p className="muted">{s.settings.description || 'دفع عند الاستلام · توصيل · طلب واتساب'}</p>
                </a>
              );
            })}
          </div>
          {visibleStores.length === 0 && <p className="muted">مفيش متاجر مطابقة. اعمل أول متجر مجانًا.</p>}
          <p className="muted">المتاجر بتظهر في الدليل بعد تأكيد رقم الواتساب وإضافة أول منتج — المتجر الفاضي أو غير المؤكد مش بيظهر للعملاء.</p>
          <OwnerPanel state={state} act={act} isOwner={isOwner} onAuth={() => setAuthTick((t) => t + 1)} />
        </section>
      )}

      {tab === 'create' && <CreateStore act={act} joinRef={joinRef} onDone={(h) => { setHandle(h); setTab('admin'); setAuthTick((t) => t + 1); }} />}
      {tab === 'pricing' && <><Pricing state={state} myStore={myStore} act={act} goCreate={() => setTab('create')} /><OwnerPanel state={state} act={act} isOwner={isOwner} onAuth={() => setAuthTick((t) => t + 1)} /></>}
      {tab === 'track' && <Track />}
      {tab === 'store' && store && (
        <StoreView state={state} store={store} cart={cart} setCart={setCart} act={act} affiliateRef={affiliateRef} landingProductId={landingProductId} />
      )}
      {tab === 'store' && !store && <p className="alert">المتجر ده مش موجود. <a href="/">ارجع للمتاجر</a></p>}
      {tab === 'admin' && (
        myStore ? <Admin state={state} store={myStore} act={act} newOrders={newOrders} />
          : <SellerLogin act={act} onDone={(h) => { setHandle(h); setAuthTick((t) => t + 1); }} />
      )}
      {tab !== 'admin' && !myStore && tab !== 'create' && (
        <p className="muted center"><button className="link" onClick={() => setTab('admin')}>عندك متجر؟ سجل دخول كبائع</button></p>
      )}
      <footer className="muted center"><img src="/logo.webp" alt="دكان" /><span>دكان — متجرك على واتساب · مجاني لحد 10 منتجات · برو 149 ج.م/شهر</span></footer>
    </main>
  );
}

function CreateStore({ act, joinRef, onDone }) {
  const [f, setF] = useState({ name: '', handle: '', whatsapp: '', whatsappConfirm: '', whatsappCode: '', pin: '', referralCode: joinRef || '' });
  const [codeInfo, setCodeInfo] = useState(null);
  const [recovery, setRecovery] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  if (recovery) return (
    <section className="card narrow"><h2>متجرك اتعمل 🎉</h2>
      <p>كود الاسترجاع بتاعك: <strong dir="ltr">{recovery}</strong></p>
      <p className="muted">احفظه في مكان آمن، هو اللي هيرجعلك الرقم السري لو ضاع.</p>
      <button className="primary" onClick={() => onDone(f.handle.toLowerCase())}>روح لإدارة متجرك</button></section>
  );
  return (
    <form className="card narrow" onSubmit={async (e) => {
      e.preventDefault();
      const d = await act('createStore', f).catch(() => null);
      if (d) { localStorage.setItem('dokan-token', d.token); localStorage.setItem('dokan-my-handle', d.handle); localStorage.setItem('dokan-role', 'seller'); setRecovery(d.recoveryCode); }
    }}>
      <h2>اعمل متجرك مجانًا</h2>
      <label>اسم المتجر<input required value={f.name} onChange={set('name')} /></label>
      <label>رابط المتجر (إنجليزي)<span className="hint" dir="ltr">/s/</span><input required dir="ltr" placeholder="ahmed-store" value={f.handle} onChange={set('handle')} /></label>
      <label>رقم واتساب المتجر<input required inputMode="tel" placeholder="01xxxxxxxxx" value={f.whatsapp} onChange={set('whatsapp')} /></label>
      <label>تأكيد رقم الواتساب<input required inputMode="tel" value={f.whatsappConfirm} onChange={set('whatsappConfirm')} /></label>
      <div className="card">
        <strong>تأكيد رقم الواتساب</strong>
        <p className="muted">اطلب كود، وابعه لنفسك واتساب من نفس الرقم، وبعدين اكتبه هنا. ده تأكيد عملي مجاني يمنع الغلطات وتكرار الرقم بين المتاجر، لكنه مش إثبات ملكية رسمي زي رسائل OTP المدفوعة.</p>
        <button type="button" onClick={async () => { const d = await act('requestWhatsappCode', { whatsapp: f.whatsapp }).catch(() => null); if (d) setCodeInfo(d); }}>اطلب كود التأكيد</button>
        {codeInfo && <><p>كودك: <strong dir="ltr">{codeInfo.code}</strong></p>
          <p><a target="_blank" rel="noreferrer" href={`https://wa.me/${f.whatsapp.replace(/\D/g, '').replace(/^0/, '20')}?text=${encodeURIComponent(`كود تأكيد متجري على دكان: ${codeInfo.code}`)}`}>ابعت الكود لنفسي واتساب</a></p></>}
        <label>اكتب الكود<input required inputMode="numeric" dir="ltr" value={f.whatsappCode} onChange={set('whatsappCode')} /></label>
      </div>
      <label>رقم سري للدخول<input required type="password" value={f.pin} onChange={set('pin')} /></label>
      <label>كود دعوة (اختياري)<input dir="ltr" value={f.referralCode} onChange={set('referralCode')} /></label>
      <button className="primary big">اعمل المتجر</button>
    </form>
  );
}

function SellerLogin({ act, onDone }) {
  const [f, setF] = useState({ handle: '', pin: '', recoveryCode: '', newPin: '' });
  const [mode, setMode] = useState('login');
  const [recovery, setRecovery] = useState('');
  return (
    <form className="card narrow" onSubmit={async (e) => {
      e.preventDefault();
      const d = await act(mode === 'login' ? 'login' : 'recover', f).catch(() => null);
      if (d) {
        localStorage.setItem('dokan-token', d.token); localStorage.setItem('dokan-my-handle', d.handle); localStorage.setItem('dokan-role', 'seller');
        if (d.recoveryCode) setRecovery(d.recoveryCode); else onDone(d.handle);
      }
    }}>
      <h2>دخول البائع</h2>
      {recovery && <p className="notice">كود الاسترجاع الجديد: <strong dir="ltr">{recovery}</strong> — احفظه، وبعدين <button type="button" className="link" onClick={() => onDone(f.handle)}>ادخل</button></p>}
      <label>رابط المتجر<input required dir="ltr" value={f.handle} onChange={(e) => setF({ ...f, handle: e.target.value })} /></label>
      {mode === 'login'
        ? <label>الرقم السري<input required type="password" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value })} /></label>
        : <><label>كود الاسترجاع<input required dir="ltr" value={f.recoveryCode} onChange={(e) => setF({ ...f, recoveryCode: e.target.value })} /></label>
          <label>رقم سري جديد<input required type="password" value={f.newPin} onChange={(e) => setF({ ...f, newPin: e.target.value })} /></label></>}
      <button className="primary big">{mode === 'login' ? 'دخول' : 'استرجاع'}</button>
      <button type="button" className="link" onClick={() => setMode(mode === 'login' ? 'recover' : 'login')}>
        {mode === 'login' ? 'نسيت الرقم السري؟' : 'رجوع للدخول'}</button>
    </form>
  );
}

function StoreView({ state, store, cart, setCart, act, affiliateRef, landingProductId = null }) {
  const [refCode, setRefCode] = useState('');
  useEffect(() => {
    const fromUrl = affiliateRef || new URLSearchParams(location.search).get('ref') || '';
    const key = `dokan-ref-${store.handle}`;
    if (fromUrl) { localStorage.setItem(key, fromUrl.toLowerCase()); setRefCode(fromUrl.toLowerCase()); }
    else setRefCode(localStorage.getItem(key) || '');
  }, [affiliateRef, store.handle]);
  const marketer = (state.marketers || []).find((m) => m.storeId === store.id && m.code === refCode && m.active !== false);
  const products = state.products.filter((p) => p.storeId === store.id && p.active !== false);
  const reviews = state.reviews.filter((r) => r.storeId === store.id);
  const avg = reviews.length ? (reviews.reduce((a, r) => a + r.rating, 0) / reviews.length).toFixed(1) : null;
  const offers = products.filter((p) => p.comparePrice > p.price).sort((a, b) => (b.comparePrice - b.price) - (a.comparePrice - a.price));
  const orderCounts = state.popular || {};
  const popular = [...products].sort((a, b) => (orderCounts[b.id] || 0) - (orderCounts[a.id] || 0)).filter((p) => orderCounts[p.id]).slice(0, 4);
  const [checkout, setCheckout] = useState({ customerName: '', customerPhone: '', address: '', paymentMethod: 'cod', couponCode: '' });
  const [coupon, setCoupon] = useState(null);
  const [done, setDone] = useState(null);
  const [checkoutMsg, setCheckoutMsg] = useState('');
  const [cat, setCat] = useState('الكل');
  const [q, setQ] = useState('');
  const cats = ['الكل', ...new Set(products.map((p) => p.category || 'عام'))];
  const landingProduct = landingProductId ? products.find((p) => p.id === landingProductId) : null;
  const shown = landingProduct ? [landingProduct] : products.filter((p) => (cat === 'الكل' || p.category === cat) && (!q || p.name.includes(q)));
  const cartItems = Object.entries(cart).map(([id, qty]) => ({ p: products.find((x) => x.id === id), qty })).filter((x) => x.p && x.qty > 0);
  const subtotal = cartItems.reduce((s, x) => s + x.p.price * x.qty, 0);
  const discount = coupon ? (coupon.type === 'percent' ? Math.round(subtotal * coupon.value / 100) : Math.min(coupon.value, subtotal)) : 0;
  const total = subtotal - discount + (store.settings.deliveryFee || 0);
  const add = (id, d) => setCart((c) => { const p = products.find((x) => x.id === id); const cap = p?.stock != null ? p.stock : 999; return { ...c, [id]: Math.min(cap, Math.max(0, (c[id] || 0) + d)) }; });
  const suggestions = products.filter((p) => !cart[p.id]).slice(0, 3);
  useEffect(() => {
    const code = new URLSearchParams(location.search).get('coupon');
    if (code) { setCheckout((c) => ({ ...c, couponCode: code.toUpperCase() }));
      act('validateCoupon', { handle: store.handle, code }).then((d) => setCoupon(d.coupon)).catch(() => {}); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.handle]);

  // Abandoned-cart recovery: once the customer typed a valid mobile and has
  // items, quietly save the incomplete checkout for the seller (debounced).
  // Silent on purpose: failures must never disturb checkout.
  useEffect(() => {
    if (done || !cartItems.length) return;
    const digits = checkout.customerPhone.replace(/\D/g, '');
    if (!/^01[0125]\d{8}$/.test(digits) && !/^20(10|11|12|15)\d{8}$/.test(digits)) return;
    const keyName = `dokan-cartkey-${store.handle}`;
    let cartKey = localStorage.getItem(keyName);
    if (!cartKey) { cartKey = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(keyName, cartKey); }
    const t = setTimeout(() => {
      api('saveAbandonedCart', { handle: store.handle, cartKey, customerName: checkout.customerName,
        customerPhone: checkout.customerPhone, address: checkout.address,
        items: cartItems.map((x) => ({ productId: x.p.id, qty: x.qty })) }).catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkout.customerName, checkout.customerPhone, checkout.address, JSON.stringify(cart), done, store.handle]);

  const productCard = (p) => (
    <article key={p.id} className="card product">
      <div className="pimg">
        {p.image ? <img src={p.image} alt={p.name} /> : <div className="img-placeholder">{p.name.slice(0, 1)}</div>}
        {p.comparePrice > p.price && <span className="off-badge">خصم {Math.round((1 - p.price / p.comparePrice) * 100)}٪</span>}
        {p.stock != null && p.stock <= (p.lowStockAt || 5) && p.stock > 0 && <span className="low-badge">فاضل {p.stock} بس</span>}
      </div>
      <strong className="pname">{p.name}</strong>
      {p.description && <p className="muted pdesc">{p.description}</p>}
      <p className="prow"><span className="pprice">{money(p.price)}</span>{p.comparePrice > p.price && <> <s>{money(p.comparePrice)}</s> <span className="save">وفّر {money(p.comparePrice - p.price)}</span></>}</p>
      {p.stock === 0 ? <p className="alert-inline">خلصان</p> : (
        <div className="qty">
          <button aria-label={`قلل ${p.name}`} onClick={() => add(p.id, -1)}>−</button>
          <span>{cart[p.id] || 0}</span>
          <button className="plus" aria-label={`زوّد ${p.name}`} onClick={() => add(p.id, 1)}>+</button>
        </div>)}
    </article>
  );

  if (done) {
    const totalLabel = checkout.paymentMethod === 'cod' ? 'الإجمالي عند الاستلام' : `الإجمالي (${PAYMENT_LABEL[checkout.paymentMethod]})`;
    const msg = encodeURIComponent(`طلب جديد رقم ${done.number} من ${store.name.startsWith('متجر') ? store.name : 'متجر ' + store.name}\n${cartItems.map((x) => `- ${x.p.name} × ${x.qty}`).join('\n')}\n${totalLabel}: ${money(done.total)}\nالاسم: ${checkout.customerName}\nموبايل العميل: ${checkout.customerPhone}\nالعنوان: ${checkout.address}\nالدفع: ${PAYMENT_LABEL[checkout.paymentMethod]}${coupon ? `\nكوبون الخصم: ${coupon.code} (-${money(discount)})` : ''}${marketer ? `\nعن طريق المسوّق: ${marketer.name} (${marketer.code})` : ''}`);
    return <section className="card narrow"><h2>طلبك اتسجل ✅</h2>
      <p>رقم الطلب: <strong>{done.number}</strong> — احفظه عشان تتتبع الشحنة وتقيّم.</p>
      <p>الإجمالي: {money(done.total)}</p>
      <p className="warn">خطوة أخيرة مهمة: دوس الزر اللي تحت عشان تنبيه الطلب يوصل للبائع على واتساب فورًا.</p>
      <a className="wa big btn" target="_blank" rel="noreferrer" href={`https://wa.me/${store.whatsapp}?text=${msg}`}>🔔 ابعت تنبيه الطلب واتساب للبائع</a>
      <ReviewForm act={act} /></section>;
  }

  return (
    <section>
      <div className="store-hero">
        <span className="avatar big-avatar">{store.name.slice(0, 1)}</span>
        <div><h1>{store.name}</h1>
          <p>{store.settings.description}</p>
          <p className="chips"><span>✓ دفع عند الاستلام</span><span>✓ توصيل {money(store.settings.deliveryFee)}</span><span>✓ طلب واتساب</span>{avg && <span>★ {avg} ({reviews.length} تقييم)</span>}</p>
        </div>
      </div>
      {landingProduct && <p className="notice">🛍️ صفحة منتج واحد من {store.name} — دوس + وكمّل طلبك تحت، أو <a href={`/s/${store.handle}`}>شوف كل منتجات المتجر</a></p>}
      {landingProductId && !landingProduct && <p className="alert">المنتج ده مش متاح دلوقتي. <a href={`/s/${store.handle}`}>شوف باقي منتجات المتجر</a></p>}
      {marketer && <p className="notice">🤝 انت بتتسوق عن طريق المسوّق <strong>{marketer.name}</strong> — طلبك هيتسجل باسمه.</p>}
      {!landingProduct && <input className="search" placeholder="دوّر على منتج…" value={q} onChange={(e) => setQ(e.target.value)} />}
      {!landingProduct && <div className="chips">{cats.map((c) => <button key={c} className={cat === c ? 'chip active' : 'chip'} onClick={() => setCat(c)}>{c}</button>)}</div>}
      {!landingProduct && offers.length > 0 && <><div className="section-head"><h2>عروض المتجر</h2><span className="tag">خصومات</span></div><div className="offers-strip">{offers.map(productCard)}</div></>}
      {!landingProduct && popular.length > 0 && <><div className="section-head"><h2>الأكثر طلبًا عندنا</h2><span className="tag gold">الأكثر مبيعًا</span></div><div className="grid">{popular.map(productCard)}</div></>}
      <div className="section-head"><h2>{landingProduct ? landingProduct.name : 'كل المنتجات'}</h2></div>
      <div className="grid">{shown.map(productCard)}</div>
      {shown.length === 0 && <p className="muted">مفيش منتجات مطابقة.</p>}

      {cartItems.length > 0 && (
        <form className="card" id="checkout" noValidate onSubmit={async (e) => {
          e.preventDefault(); setCheckoutMsg('');
          const missing = [];
          if (!checkout.customerName.trim()) missing.push('الاسم');
          const phoneDigits = checkout.customerPhone.replace(/\D/g, '');
          if (!phoneDigits) missing.push('رقم الموبايل');
          else if (!/^01[0125]\d{8}$/.test(phoneDigits) && !/^20(10|11|12|15)\d{8}$/.test(phoneDigits)) missing.push('رقم موبايل صحيح (11 رقم يبدأ بـ01)');
          if (!checkout.address.trim()) missing.push('العنوان');
          if (missing.length) { setCheckoutMsg(`الطلب ما اتأكدش: اكتب ${missing.join(' و')} عشان نكمّل.`); return; }
          try {
            const d = await act('placeOrder', { handle: store.handle, ref: marketer ? refCode : undefined, ...checkout, couponCode: coupon?.code, items: cartItems.map((x) => ({ productId: x.p.id, qty: x.qty })) });
            if (d) setDone(d.order);
          } catch (err) { setCheckoutMsg(`الطلب ما اتأكدش: ${err.message}`); }
        }}>
          <h2>السلة وإتمام الطلب</h2>
          {cartItems.map((x) => <p key={x.p.id}>{x.p.name} × {x.qty} = {money(x.p.price * x.qty)}</p>)}
          {suggestions.length > 0 && <><h3>ممكن يعجبك كمان</h3><div className="grid small">{suggestions.map(productCard)}</div></>}
          <div className="row">
            <input placeholder="كود خصم" value={checkout.couponCode} onChange={(e) => setCheckout({ ...checkout, couponCode: e.target.value })} />
            <button type="button" onClick={async () => { const d = await act('validateCoupon', { handle: store.handle, code: checkout.couponCode }).catch(() => null); if (d) setCoupon(d.coupon); }}>طبّق</button>
          </div>
          {coupon && <p className="notice">اتطبق خصم {money(discount)}</p>}
          <label>الاسم<input required value={checkout.customerName} onChange={(e) => setCheckout({ ...checkout, customerName: e.target.value })} /></label>
          <label>رقم الموبايل<input required inputMode="tel" value={checkout.customerPhone} onChange={(e) => setCheckout({ ...checkout, customerPhone: e.target.value })} /></label>
          <label>العنوان<input required value={checkout.address} onChange={(e) => setCheckout({ ...checkout, address: e.target.value })} /></label>
          <label>طريقة الدفع<select value={checkout.paymentMethod} onChange={(e) => setCheckout({ ...checkout, paymentMethod: e.target.value })}>
            <option value="cod">عند الاستلام</option>
            {store.settings.vodafone && <option value="vodafone">فودافون كاش</option>}
            {store.settings.instapay && <option value="instapay">إنستاباي</option>}
          </select></label>
          {checkout.paymentMethod === 'vodafone' && <p>حوّل على فودافون كاش: <strong>{store.settings.vodafone}</strong> <button type="button" onClick={() => navigator.clipboard.writeText(store.settings.vodafone)}>نسخ</button></p>}
          {checkout.paymentMethod === 'instapay' && <p>حوّل إنستاباي: <strong>{store.settings.instapay}</strong> <button type="button" onClick={() => navigator.clipboard.writeText(store.settings.instapay)}>نسخ</button></p>}
          <p>المجموع {money(subtotal)} − خصم {money(discount)} + توصيل {money(store.settings.deliveryFee)} = <strong>{money(total)}</strong></p>
          {checkoutMsg && <p className="alert" role="alert">{checkoutMsg}</p>}
          <button className="primary big">أكّد الطلب</button>
        </form>
      )}

      {cartItems.length > 0 && <a className="cart-bar" href="#checkout"><span>السلة: {cartItems.reduce((s,x)=>s+x.qty,0)} منتج<small>الإجمالي {money(total)} شامل التوصيل</small></span><span className="gold">إتمام الطلب ←</span></a>}
      {reviews.length > 0 && <section><h2>تقييمات العملاء</h2>
        {reviews.map((r) => <p key={r.id} className="card">{'★'.repeat(r.rating)} {r.comment} <small className="muted">— {r.customerName}</small></p>)}
      </section>}
    </section>
  );
}

function ReviewForm({ act }) {
  const [f, setF] = useState({ number: '', phone: '', rating: 5, comment: '' });
  const [done, setDone] = useState(false);
  if (done) return <p className="notice">شكرًا على تقييمك ❤️</p>;
  return <form onSubmit={async (e) => { e.preventDefault(); const d = await act('review', f).catch(() => null); if (d) setDone(true); }}>
    <h3>قيّم تجربتك بعد الاستلام</h3>
    <label>رقم الطلب<input required inputMode="numeric" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></label>
    <label>رقم موبايلك<input required inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
    <label>التقييم<select value={f.rating} onChange={(e) => setF({ ...f, rating: e.target.value })}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{'★'.repeat(n)}</option>)}</select></label>
    <label>تعليق<input value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} /></label>
    <button>ابعت التقييم</button></form>;
}

function Track() {
  const [f, setF] = useState({ number: '', phone: '' });
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  return <section className="card narrow"><h2>تتبع الشحنة</h2>
    <form onSubmit={async (e) => {
      e.preventDefault(); setError('');
      try { const d = await api('track', f); setOrder(d.order); } catch (err) { setError(err.message); setOrder(null); }
    }}>
      <label>رقم الطلب<input required inputMode="numeric" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></label>
      <label>رقم موبايلك<input required inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
      <button className="primary big">تتبع</button></form>
    {error && <p className="alert">{error}</p>}
    {order && <div><h3>طلب {order.number} — {order.storeName}</h3><p>الحالة: <strong>{ORDER_STATUS[order.status] || order.status}</strong></p>
      <ol className="timeline">{Object.entries(SHIP_STATUS).filter(([k]) => !['cancelled','returned'].includes(k)).map(([k, label]) => {
        const keys = Object.keys(SHIP_STATUS).filter((x) => !['cancelled','returned'].includes(x));
        const reached = keys.indexOf(k) <= keys.indexOf(order.status);
        return <li key={k} className={reached ? 'done' : ''}>{reached ? '✓' : '○'} {label}</li>;
      })}</ol>
      {order.shipment.carrier && <p>شركة الشحن: {order.shipment.carrier} · رقم التتبع: {order.shipment.trackingNumber}</p>}
      {order.shipment.trackingUrl && <p><a href={order.shipment.trackingUrl} target="_blank" rel="noreferrer">تتبع على موقع شركة الشحن</a></p>}
      {order.shipment.expected && <p>التوصيل المتوقع: {order.shipment.expected}</p>}
      {order.shipment.events?.length > 0 && <><h4>سجل تحديثات الشحنة</h4><ul>{order.shipment.events.map((e, i) => <li key={i}>{ORDER_STATUS[e.status] || e.status} — {new Date(e.at).toLocaleString('ar-EG')}</li>)}</ul></>}
      <p>الإجمالي: {money(order.total)}</p></div>}
  </section>;
}

function Pricing({ state, myStore, act, goCreate }) {
  const [ref, setRef] = useState('');
  const [sent, setSent] = useState('');
  const myRequests = myStore ? state.subscriptionRequests.filter((r) => r.storeId === myStore.id) : [];
  const price = myStore?.discountAvailable ? 75 : 149;
  const storeUrl = myStore ? `${location.origin}/s/${myStore.handle}` : '';
  const joinUrl = myStore ? `${location.origin}/?join=${myStore.handle}` : '';
  return <section><h1>الأسعار</h1>
    <div className="grid">
      <article className="card"><h2>مجاني</h2><p className="price">0 ج.م</p>
        <ul><li>لحد 10 منتجات</li><li>طلبات واتساب جاهزة</li><li>دفع عند الاستلام وفودافون كاش وإنستاباي</li><li>تتبع شحنة ومخزون وتقييمات</li><li>رابط إحالة</li></ul>
        {!myStore && <button className="primary" onClick={goCreate}>ابدأ مجانًا</button>}</article>
      <article className="card pro"><h2>برو</h2>
        <p className="price">{myStore?.discountAvailable && <s>149</s>} {price} ج.م/شهر</p>
        {myStore?.discountAvailable && <p className="notice">خصم الدعوة على أول شهر</p>}
        <ul><li>منتجات بدون حد</li><li>كوبونات خصم</li><li>تقارير أرباح</li><li>تصدير الطلبات إكسل</li><li>كل مميزات المجاني</li></ul>
        {myStore?.pro ? <p className="notice">انت على برو{myStore.planExpires ? ` لحد ${new Date(myStore.planExpires).toLocaleDateString('ar-EG')}` : ''}</p>
          : myStore ? <>
            {state.platform.vodafone || state.platform.instapay
              ? <p>حوّل {price} ج.م على {state.platform.vodafone && <>فودافون كاش <strong>{state.platform.vodafone}</strong></>} {state.platform.instapay && <>أو إنستاباي <strong>{state.platform.instapay}</strong></>} وبعدين ابعت طلب التفعيل برقم التحويل.</p>
              : <p className="warn">حسابات استلام الاشتراك لسه بتتظبط من صاحب المنصة. ابعت طلب التفعيل دلوقتي وهيتسجل عندنا، وهنكلمك برقم التحويل أول ما يجهز.</p>}
            <div className="row"><input placeholder="رقم/مرجع التحويل (لو حوّلت)" value={ref} onChange={(e) => setRef(e.target.value)} />
              <button className="primary" onClick={async () => { const d = await act('requestSubscription', { transferRef: ref }).catch(() => null); if (d) setSent(d.request?.note || 'اتسجل طلب تفعيل برو عند صاحب المنصة ✓'); }}>طلب تفعيل برو</button></div>
            {sent && <p className="notice">{sent}</p>}
            {myRequests.length > 0 && <div><h3>طلبات تفعيل برو بتاعتك</h3>
              {myRequests.map((r) => <p key={r.id}>{money(r.amount)} — <strong>{SUB_STATUS[r.status] || r.status}</strong>{r.transferRef ? ` · مرجع: ${r.transferRef}` : ''}{r.reason ? ` · ${r.reason}` : ''}<br /><small className="muted">{r.note || ''} {new Date(r.createdAt).toLocaleString('ar-EG')}</small></p>)}
            </div>}
          </> : <button className="primary" onClick={goCreate}>اعمل متجرك الأول</button>}
      </article>
    </div>
    {myStore && <article className="card"><h2>رابط متجرك ورابط الدعوة</h2>
      <p>رابط متجرك: <a href={storeUrl}>{storeUrl}</a> <button onClick={() => navigator.clipboard.writeText(storeUrl)}>نسخ الرابط الكامل</button></p>
      <p>دعواتك: <strong>{state.referrals.filter((r) => r.inviterStoreId === myStore.id).length}</strong> تاجر سجل من رابطك · كسبت شهر برو مجاني <strong>{state.referrals.filter((r) => r.inviterStoreId === myStore.id && r.rewarded).length}</strong> مرة</p>
      <p>ادعُ تاجر تاني: اللي يسجل من رابطك ياخد أول شهر برو بـ75 بدل 149، وانت تكسب 30 يوم برو مجانًا أول ما يدفع.</p>
      <p><a href={joinUrl}>{joinUrl}</a> <button onClick={() => navigator.clipboard.writeText(joinUrl)}>نسخ رابط الدعوة</button>{' '}
        <a target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`اعمل متجرك على دكان من رابطي وخد أول شهر برو بـ75 بدل 149: ${joinUrl}`)}`}>ابعت واتساب</a></p>
    </article>}
  </section>;
}

function Admin({ state, store, act, newOrders }) {
  const products = state.products.filter((p) => p.storeId === store.id);
  const orders = state.orders.filter((o) => o.storeId === store.id);
  const coupons = state.coupons.filter((c) => c.storeId === store.id);
  const reviews = state.reviews.filter((r) => r.storeId === store.id);
  const posts = state.marketingPosts.filter((m) => m.storeId === store.id);
  const marketers = (state.marketers || []).filter((m) => m.storeId === store.id);
  const abandoned = (state.abandonedCarts || []).filter((c) => c.storeId === store.id);
  const low = products.filter((p) => p.stock != null && p.stock <= (p.lowStockAt || 5));
  const [product, setProduct] = useState({ name: '', price: '', comparePrice: '', cost: '', stock: '', category: 'عام', description: '', image: '', commissionType: 'percent', commissionValue: '' });
  const [marketerForm, setMarketerForm] = useState({ name: '', phone: '', code: '', commissionType: 'percent', commissionValue: '' });
  const [settings, setSettings] = useState({ name: store.name, whatsapp: store.whatsapp, whatsappConfirm: store.whatsapp, whatsappCode: '', description: store.settings.description, deliveryFee: store.settings.deliveryFee, vodafone: store.settings.vodafone, instapay: store.settings.instapay, affiliateCommissionType: store.settings.affiliateCommissionType || 'percent', affiliateCommissionValue: store.settings.affiliateCommissionValue || '', currentPin: '' });
  const [coupon, setCoupon] = useState({ code: '', type: 'percent', value: '', minSubtotal: '', maxUses: '', expiresAt: '' });
  const [couponMsg, setCouponMsg] = useState('');
  const [productMsg, setProductMsg] = useState('');
  const [settingsMsg, setSettingsMsg] = useState('');
  const [period, setPeriod] = useState(30);
  const [postText, setPostText] = useState('');
  const [postWhen, setPostWhen] = useState('');
  const [postProductId, setPostProductId] = useState('');
  const storeUrl = `${location.origin}/s/${store.handle}`;

  const report = useMemo(() => {
    const since = period === 0 ? 0 : Date.now() - period * 864e5;
    const os = orders.filter((o) => new Date(o.createdAt).getTime() >= since && o.status === 'delivered');
    const sales = os.reduce((s, o) => s + o.total, 0);
    const cost = os.reduce((s, o) => s + o.items.reduce((a, i) => a + (i.cost || 0) * i.qty, 0), 0);
    const byPay = {};
    orders.forEach((o) => { byPay[o.paymentMethod] = (byPay[o.paymentMethod] || 0) + (o.paid ? o.total : 0); });
    const unpaid = orders.filter((o) => !o.paid && o.status !== 'cancelled').reduce((s, o) => s + o.total, 0);
    const days = [...Array(14)].map((_, i) => { const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() - (13 - i));
      const dayOrders = orders.filter((o) => o.status === 'delivered' && new Date(o.createdAt) >= d && new Date(o.createdAt) < new Date(d.getTime() + 864e5));
      return { label: d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'numeric' }), profit: dayOrders.reduce((s2, o) => s2 + o.total - o.items.reduce((a, i) => a + (i.cost || 0) * i.qty, 0), 0) }; });
    const topMap = {};
    os.forEach((o) => o.items.forEach((i) => { topMap[i.name] = topMap[i.name] || { name: i.name, sales: 0, profit: 0 }; topMap[i.name].sales += i.price * i.qty; topMap[i.name].profit += (i.price - (i.cost || 0)) * i.qty; }));
    const top = Object.values(topMap).sort((a, b) => b.profit - a.profit).slice(0, 5);
    return { sales, cost, profit: sales - cost, byPay, unpaid, count: os.length, days, top };
  }, [orders, period]);

  const exportCsv = () => {
    const rows = [['رقم الطلب', 'العميل', 'الموبايل', 'العنوان', 'الإجمالي', 'الدفع', 'مدفوع', 'الحالة', 'التاريخ', 'المسوّق', 'العمولة', 'العمولة اتدفعت'],
      ...orders.map((o) => [o.number, o.customerName, o.customerPhone, o.address, o.total, PAYMENT_LABEL[o.paymentMethod] || o.paymentMethod, o.paid ? 'نعم' : 'لا', ORDER_STATUS[o.status], o.createdAt, o.affiliate?.name || '', o.affiliate?.commission || 0, o.affiliate ? (o.affiliate.paid ? 'نعم' : 'لا') : ''])];
    const csv = '\ufeff' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'orders.csv'; a.click();
  };

  const genPost = (type) => {
    const p = products.find((x) => x.id === postProductId) || products[0];
    const texts = {
      offer: p ? `عرض من ${store.name} 🔥\n${p.name} بـ${money(p.price)}${p.comparePrice ? ` بدل ${money(p.comparePrice)}` : ''}\nاطلب من هنا: ${storeUrl}\nأو واتساب: ${store.whatsapp}` : '',
      new: p ? `جديد عند ${store.name} ✨\n${p.name} — ${money(p.price)}\nشوفه واطلب: ${storeUrl}` : '',
      intro: `${store.name} بقى له متجر أونلاين 🛍️\nتصفح المنتجات واطلب واتساب من هنا: ${storeUrl}\nدفع عند الاستلام وتوصيل لحد الباب.`,
      reviews: `عملاؤنا بيقولوا إيه عن ${store.name}؟ ★\n${reviews[0] ? `«${reviews[0].comment}»` : 'جرّب بنفسك'}\nاطلب: ${storeUrl}`,
    };
    setPostText(texts[type] || '');
  };
  const due = posts.filter((m) => m.status === 'scheduled' && m.scheduledAt && new Date(m.scheduledAt) <= new Date());
  const normPhone = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.startsWith('0') ? '20' + d.slice(1) : d; };
  const whatsappChangedUi = normPhone(settings.whatsapp) !== normPhone(store.whatsapp);
  const paymentChangedUi = String(settings.vodafone || '').replace(/\D/g, '') !== String(store.settings.vodafone || '').replace(/\D/g, '')
    || String(settings.instapay || '').trim() !== String(store.settings.instapay || '').trim();
  const sensitiveChangedUi = whatsappChangedUi || paymentChangedUi;

  return <section><h1>إدارة {store.name}</h1>
    <p>رابط متجرك الكامل: <a href={storeUrl}>{storeUrl}</a> <button onClick={() => navigator.clipboard.writeText(storeUrl)}>نسخ</button>
      {' '}· الخطة: {store.pro ? 'برو' : 'مجاني'} ({products.length} منتج)</p>
    {newOrders > 0 && <p className="notice">🔔 عندك {newOrders} طلب جديد مستني تأكيدك</p>}
    {products.length === 0 && <p className="warn">متجرك لسه مش ظاهر في دليل المتاجر عشان ما فيهوش منتجات. ضيف أول منتج وهيظهر للعملاء.</p>}
    {store.whatsappVerified === false && <VerifyWhatsapp store={store} act={act} />}
    <PushButton state={state} act={act} />
    {(() => { const start = new Date(); start.setHours(0,0,0,0);
      const today = orders.filter((o) => new Date(o.createdAt) >= start && !['cancelled','returned'].includes(o.status));
      const deliveredToday = today.filter((o) => o.status === 'delivered');
      const salesToday = today.reduce((a,o)=>a+o.total,0);
      const profitToday = deliveredToday.reduce((a,o)=>a+o.total-o.items.reduce((x,i)=>x+(i.cost||0)*i.qty,0),0);
      const pendingToday = today.filter((o)=>o.status!=='delivered').reduce((a,o)=>a+o.total,0);
      const unpaidToday = today.filter((o)=>!o.paid).reduce((a,o)=>a+o.total,0);
      const reportText = `تقرير ${store.name} اليوم ${start.toLocaleDateString('ar-EG')}\nطلبات اليوم: ${today.length}\nمبيعات اليوم: ${money(salesToday)}\nطلبات مسلّمة: ${deliveredToday.length}${store.pro ? `\nصافي ربح المسلّم: ${money(profitToday)}` : ''}\nقيمة لسه ما اتسلّمتش: ${money(pendingToday)}\nلسه ما اتحصلش: ${money(unpaidToday)}\nرابط المتجر: ${storeUrl}`;
      return <div className="card"><h2>📊 تقرير اليوم</h2>
        <p>طلبات اليوم: <strong>{today.length}</strong> · مبيعات اليوم: <strong>{money(salesToday)}</strong> · مسلّم: <strong>{deliveredToday.length}</strong>{store.pro ? <> · صافي ربح المسلّم: <strong>{money(profitToday)}</strong></> : ' · صافي الربح ضمن برو'}</p>
        <p>لسه ما اتسلّمش: {money(pendingToday)} · لسه ما اتحصلش: {money(unpaidToday)}</p>
        <div className="row"><button onClick={() => navigator.clipboard.writeText(reportText)}>نسخ تقرير اليوم</button>
        <a target="_blank" rel="noreferrer" href={`https://wa.me/${store.whatsapp}?text=${encodeURIComponent(reportText)}`}>ابعت التقرير لنفسي واتساب</a></div>
        <h3>🔔 تنبيه الطلبات على واتساب</h3>
        <p className="muted">عند كل طلب، العميل بيظهر له زر «ابعت تنبيه الطلب واتساب للبائع» بيفتح واتساب على رقمك {store.whatsapp} برسالة جاهزة برقم الطلب والإجمالي وبيانات العميل — مجاني ومن غير أي بوت. التنبيه التلقائي من غير ما العميل يدوس محتاج WhatsApp API مدفوعة، فالبديل المجاني المضمون هو إشعارات Push اللي فوق + زر العميل ده.</p>
        <a target="_blank" rel="noreferrer" href={`https://wa.me/${store.whatsapp}?text=${encodeURIComponent(`تجربة تنبيه طلبات ${store.name} على دكان 🔔 لو وصلتك الرسالة دي، تنبيه الواتساب شغال على رقمك.`)}`}>جرّب تنبيه الواتساب على رقمي</a>
      </div>; })()}
    {due.length > 0 && <p className="notice">عندك {due.length} منشور تسويقي ميعاده جه</p>}
    {low.length > 0 && <div className="card"><h2>تنبيه مخزون</h2>{low.map((p) => <p key={p.id}>{p.name}: فاضل {p.stock} <button onClick={() => act('restock', { id: p.id, qty: 10 })}>+10</button></p>)}</div>}

    {abandoned.length > 0 && <div className="card"><h2>🛒 سلات متروكة ({abandoned.length})</h2>
      <p className="muted">عملاء بدأوا الطلب وكتبوا رقمهم وما كمّلوش. ابعتلهم رسالة جاهزة واتساب، ولو طلبوا هتختفي من هنا لوحدها.</p>
      {abandoned.map((c) => { const msg = `أهلًا ${c.customerName || ''} 👋 لاحظنا إنك بدأت طلب من ${store.name} وما كمّلتوش:\n${c.items.map((i) => `- ${i.name} × ${i.qty}`).join('\n')}\nالإجمالي شامل التوصيل: ${money(c.total)}\nكمّل طلبك من هنا: ${storeUrl}\nولو محتاج مساعدة رد علينا هنا.`; return <article key={c.id} className="order">
        <p><strong>{c.customerName || 'عميل'}</strong> · {c.customerPhone}{c.address ? ` · ${c.address}` : ''}</p>
        <p>{c.items.map((i) => `${i.name} × ${i.qty}`).join('، ')} · الإجمالي {money(c.total)} · آخر تحديث {new Date(c.updatedAt || c.createdAt).toLocaleString('ar-EG')}</p>
        <div className="row">
          <a className="wa btn" target="_blank" rel="noreferrer" href={`https://wa.me/${c.customerPhone}?text=${encodeURIComponent(msg)}`}>ابعت رسالة استرجاع واتساب</a>
          <button onClick={() => navigator.clipboard.writeText(msg)}>نسخ الرسالة</button>
          <button onClick={() => act('dismissAbandonedCart', { id: c.id })}>إخفاء</button>
        </div></article>; })}
    </div>}

    <div className="card"><h2>الطلبات</h2>
      {orders.length === 0 && <p className="muted">لسه مفيش طلبات. شارك رابط متجرك.</p>}
      {orders.map((o) => <OrderRow key={o.id} o={o} act={act} allOrders={orders} />)}
      {store.pro && orders.length > 0 && <button onClick={exportCsv}>تصدير الطلبات إكسل (CSV)</button>}
    </div>

    <form className="card" noValidate onSubmit={async (e) => { e.preventDefault(); setProductMsg('');
      const price = Number(product.price); const compare = product.comparePrice === '' || product.comparePrice == null ? null : Number(product.comparePrice);
      if (!String(product.name || '').trim()) { setProductMsg('المنتج ما اتحفظش: اكتب اسم المنتج.'); return; }
      if (!price || price <= 0) { setProductMsg('المنتج ما اتحفظش: السعر لازم يكون أكبر من صفر.'); return; }
      if (compare != null && compare <= price) { setProductMsg('المنتج ما اتحفظش: «السعر قبل الخصم» لازم يكون أكبر من سعر البيع، وإلا شيله وسيبه فاضي.'); return; }
      try { await act('saveProduct', product); setProduct({ name: '', price: '', comparePrice: '', cost: '', stock: '', category: 'عام', description: '', image: '', commissionType: 'percent', commissionValue: '' }); setProductMsg('اتحفظ المنتج ✓'); }
      catch (err) { setProductMsg(`المنتج ما اتحفظش: ${err.message}`); } }}>
      <h2>{product.id ? 'تعديل منتج' : 'إضافة منتج'}</h2>
      <div className="grid form-grid">
        <label>الاسم<input required value={product.name} onChange={(e) => setProduct({ ...product, name: e.target.value })} /></label>
        <label>السعر<input required type="number" value={product.price} onChange={(e) => setProduct({ ...product, price: e.target.value })} /></label>
        <label>السعر قبل الخصم<input type="number" value={product.comparePrice || ''} onChange={(e) => setProduct({ ...product, comparePrice: e.target.value })} /></label>
        <label>سعر التكلفة (ليك بس)<input type="number" value={product.cost} onChange={(e) => setProduct({ ...product, cost: e.target.value })} /></label>
        <label>عمولة المسوّق للمنتج ده (اختياري — بتتقدّم على عمولة المتجر)<span className="row"><select value={product.commissionType || 'percent'} onChange={(e) => setProduct({ ...product, commissionType: e.target.value })}><option value="percent">نسبة %</option><option value="amount">جنيه/قطعة</option></select><input type="number" placeholder="0 = عمولة المتجر" value={product.commissionValue ?? ''} onChange={(e) => setProduct({ ...product, commissionValue: e.target.value })} /></span></label>
        <label>الكمية بالمخزون<input type="number" value={product.stock ?? ''} onChange={(e) => setProduct({ ...product, stock: e.target.value })} /></label>
        <label>التصنيف<input value={product.category} onChange={(e) => setProduct({ ...product, category: e.target.value })} /></label>
        <label>صورة من الموبايل<input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); const scale = Math.min(1, 800 / img.width); c.width = img.width * scale; c.height = img.height * scale; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); setProduct((p) => ({ ...p, image: c.toDataURL('image/jpeg', 0.82) })); URL.revokeObjectURL(img.src); }; img.src = URL.createObjectURL(f); }} /></label>
        <label>أو رابط صورة<input dir="ltr" value={product.image?.startsWith('data:') ? '' : product.image} placeholder={product.image?.startsWith('data:') ? 'صورة مرفوعة من الموبايل ✓' : ''} onChange={(e) => setProduct({ ...product, image: e.target.value })} /></label>
        {product.image && <img src={product.image} alt="معاينة" style={{ maxWidth: 120, borderRadius: 10 }} />}
        <label>الوصف<input value={product.description} onChange={(e) => setProduct({ ...product, description: e.target.value })} /></label>
      </div>
      {productMsg && <p className={productMsg.startsWith('اتحفظ') ? 'notice' : 'alert'} role="alert">{productMsg}</p>}
      <button className="primary">حفظ المنتج</button>
    </form>

    <div className="card"><h2>منتجاتك</h2>
      {products.map((p) => <p key={p.id}>{p.name} — {money(p.price)}{p.stock != null ? ` · مخزون ${p.stock}` : ''}
        {' '}<button onClick={() => setProduct(p)}>تعديل</button>
        {' '}<button onClick={() => act('saveProduct', { ...p, active: p.active === false })}>{p.active === false ? 'إظهار' : 'تعليم خلصان/إخفاء'}</button>
        {' '}<button onClick={() => navigator.clipboard.writeText(`${location.origin}/s/${store.handle}/p/${p.id}`)}>نسخ رابط صفحة المنتج</button>{' '}<a target="_blank" rel="noreferrer" href={`/s/${store.handle}/p/${p.id}`}>افتحها</a>{' '}<button onClick={() => act('deleteProduct', { id: p.id })}>حذف</button></p>)}
    </div>

    <form className="card" noValidate onSubmit={async (e) => { e.preventDefault(); setSettingsMsg('');
      if (whatsappChangedUi && !String(settings.whatsappCode || '').trim()) { setSettingsMsg('ما اتحفظش: غيّرت رقم الواتساب، فلازم تطلب كود تأكيد للرقم الجديد وتكتبه في خانة «اكتب كود الرقم الجديد» قبل الحفظ.'); return; }
      if (sensitiveChangedUi && !String(settings.currentPin || '').trim()) { setSettingsMsg('ما اتحفظش: تغيير رقم الواتساب أو أرقام الدفع محتاج الرقم السري الحالي للمتجر — اكتبه في خانة «الرقم السري الحالي» قبل الحفظ.'); return; }
      try { const d = await act('updateSettings', settings); if (d) { setSettings((x) => ({ ...x, currentPin: '', whatsappCode: '', _codeHint: '' })); setSettingsMsg('اتحفظت بيانات المتجر ✓'); } }
      catch (err) { setSettingsMsg(`ما اتحفظش: ${err.message}`); } }}>
      <h2>بيانات المتجر والدفع</h2>
      <div className="grid form-grid">
        <label>اسم المتجر<input value={settings.name} onChange={(e) => setSettings({ ...settings, name: e.target.value })} /></label>
        <label>واتساب المتجر<input value={settings.whatsapp} onChange={(e) => setSettings({ ...settings, whatsapp: e.target.value })} /></label>
        <label>تأكيد الواتساب<input value={settings.whatsappConfirm} onChange={(e) => setSettings({ ...settings, whatsappConfirm: e.target.value })} /></label>
        {settings.whatsapp.replace(/\D/g,'') !== String(store.whatsapp).replace(/\D/g,'') && settings.whatsapp.replace(/\D/g,'').replace(/^0/,'20') !== String(store.whatsapp) && <>
          <div className="card"><strong>تغيير رقم الواتساب محتاج كود تأكيد للرقم الجديد</strong>
          <p className="muted">اطلب كود وابعه لنفسك واتساب على الرقم الجديد واكتبه هنا قبل الحفظ. ده تأكيد عملي مجاني ضد الغلطات والتكرار، مش إثبات ملكية رسمي زي OTP المدفوعة — اللي يشوف الكود يقدر يكتبه.</p>
          <button type="button" onClick={async () => { const d = await act('requestWhatsappCode', { whatsapp: settings.whatsapp }).catch(() => null); if (d) setSettings((x) => ({ ...x, _codeHint: d.code })); }}>اطلب كود للرقم الجديد</button>
          {settings._codeHint && <p>كودك: <strong dir="ltr">{settings._codeHint}</strong> · <a target="_blank" rel="noreferrer" href={`https://wa.me/${settings.whatsapp.replace(/\D/g, '').replace(/^0/, '20')}?text=${encodeURIComponent(`كود تأكيد رقم متجري على دكان: ${settings._codeHint}`)}`}>ابعت الكود لنفسي واتساب</a></p>}
          <label>اكتب كود الرقم الجديد<input inputMode="numeric" dir="ltr" value={settings.whatsappCode} onChange={(e) => setSettings({ ...settings, whatsappCode: e.target.value })} /></label></div>
        </>}
        {sensitiveChangedUi && <div className="card"><strong>تأكيد بالرقم السري</strong>
          <p className="muted">غيّرت رقم الواتساب أو أرقام الدفع — دي أرقام الطلبات والفلوس، فالحفظ محتاج رقمك السري الحالي{whatsappChangedUi ? ' + كود الرقم الجديد اللي فوق' : ''}.</p>
          <label>الرقم السري الحالي للمتجر<input type="password" autoComplete="current-password" value={settings.currentPin} onChange={(e) => setSettings({ ...settings, currentPin: e.target.value })} /></label></div>}
        <label>رسوم التوصيل<input type="number" value={settings.deliveryFee} onChange={(e) => setSettings({ ...settings, deliveryFee: e.target.value })} /></label>
        <label>رقم فودافون كاش<input value={settings.vodafone} onChange={(e) => setSettings({ ...settings, vodafone: e.target.value })} /></label>
        <label>حساب إنستاباي<input value={settings.instapay} onChange={(e) => setSettings({ ...settings, instapay: e.target.value })} /></label>
        <label>وصف المتجر<input value={settings.description} onChange={(e) => setSettings({ ...settings, description: e.target.value })} /></label>
        <label>عمولة المسوّقين الافتراضية للمتجر<span className="row"><select value={settings.affiliateCommissionType} onChange={(e) => setSettings({ ...settings, affiliateCommissionType: e.target.value })}><option value="percent">نسبة % من قيمة الطلب</option><option value="amount">جنيه ثابت/طلب</option></select><input type="number" placeholder="مثال 10" value={settings.affiliateCommissionValue} onChange={(e) => setSettings({ ...settings, affiliateCommissionValue: e.target.value })} /></span></label>
      </div>
      {settingsMsg && <p className={settingsMsg.startsWith('اتحفظت') ? 'notice' : 'alert'} role="alert">{settingsMsg}</p>}
      <button className="primary">حفظ</button>
    </form>

    <div className="card"><h2>🤝 المسوّقون والعمولات</h2>
      <p className="muted">كل مسوّق له رابط خاص <span dir="ltr">/s/{store.handle}?ref=code</span> — أي طلب ييجي منه بيتسجل باسمه وعمولته بتتحسب تلقائيًا (عمولة المنتج أولًا، بعدين عمولة المسوّق، بعدين عمولة المتجر الافتراضية من بيانات المتجر). العمولة بتستحق بعد تسليم الطلب، وانت بتدفعها للمسوّق بنفسك وتعلّمها مدفوعة هنا.</p>
      {(() => { const aff = orders.filter((o) => o.affiliate); const owed = aff.filter((o) => o.status === 'delivered' && !o.affiliate.paid).reduce((a,o)=>a+o.affiliate.commission,0);
        return <p>طلبات عن طريق مسوّقين: <strong>{aff.length}</strong> · مبيعاتهم: <strong>{money(aff.filter(o=>!['cancelled','returned'].includes(o.status)).reduce((a,o)=>a+o.total,0))}</strong> · عمولات مستحقة (مسلّمة ولسه ما اتدفعتش): <strong>{money(owed)}</strong></p>; })()}
      {marketers.map((m) => { const mine = orders.filter((o) => o.affiliate?.marketerId === m.id);
        const valid = mine.filter((o) => !['cancelled','returned'].includes(o.status));
        const owed = mine.filter((o) => o.status === 'delivered' && !o.affiliate.paid).reduce((a,o)=>a+o.affiliate.commission,0);
        const pending = mine.filter((o) => o.status !== 'delivered' && !['cancelled','returned'].includes(o.status) && !o.affiliate.paid).reduce((a,o)=>a+o.affiliate.commission,0);
        const paidSum = mine.filter((o) => o.affiliate.paid).reduce((a,o)=>a+o.affiliate.commission,0);
        const link = `${location.origin}/s/${store.handle}?ref=${m.code}`;
        return <article key={m.id} className="order">
          <p><strong>{m.name}</strong> {m.phone ? `· ${m.phone}` : ''} · عمولته: {m.commissionValue > 0 ? (m.commissionType === 'amount' ? `${money(m.commissionValue)}/طلب` : `${m.commissionValue}٪`) : 'عمولة المتجر الافتراضية'} {m.active === false && <span className="alert-inline">موقوف</span>}</p>
          <p>طلبات: {mine.length} · مبيعات: {money(valid.reduce((a,o)=>a+o.total,0))} · مستحق دلوقتي: <strong>{money(owed)}</strong> · جاري (لسه ما اتسلّمش): {money(pending)} · اتدفع قبل كده: {money(paidSum)}</p>
          <p dir="ltr" style={{textAlign:'left'}}>{link}</p>
          <div className="row">
            <button onClick={() => navigator.clipboard.writeText(link)}>نسخ رابط المسوّق</button>
            <a target="_blank" rel="noreferrer" href={`https://wa.me/${m.phone || ''}?text=${encodeURIComponent(`ده رابطك الخاص لبيع منتجات ${store.name}، أي طلب ييجي منه عمولتك بتتسجل باسمك: ${link}`)}`}>ابعتله الرابط واتساب</a>
            {owed > 0 && <ConfirmButton className="primary" label={`علّم المستحق مدفوع (${money(owed)})`} confirmText={`تعليم عمولات ${m.name} المستحقة (${money(owed)}) كمدفوعة؟`} onConfirm={() => act('markCommissionPaid', { marketerId: m.id })} />}
            <button onClick={() => setMarketerForm(m)}>تعديل</button>
            <button onClick={() => act('saveMarketer', { ...m, active: m.active === false })}>{m.active === false ? 'تشغيل' : 'إيقاف'}</button>
            <ConfirmButton label="حذف" confirmText={`حذف المسوّق ${m.name}؟ طلباته وعمولاته القديمة هتفضل مسجلة.`} onConfirm={() => act('deleteMarketer', { id: m.id })} />
          </div>
        </article>; })}
      <form onSubmit={async (e) => { e.preventDefault(); const d = await act('saveMarketer', marketerForm).catch(() => null); if (d) setMarketerForm({ name: '', phone: '', code: '', commissionType: 'percent', commissionValue: '' }); }}>
        <h3>{marketerForm.id ? 'تعديل مسوّق' : 'إضافة مسوّق'}</h3>
        <div className="grid form-grid">
          <label>اسم المسوّق<input required value={marketerForm.name} onChange={(e) => setMarketerForm({ ...marketerForm, name: e.target.value })} /></label>
          <label>موبايل/واتساب المسوّق<input inputMode="tel" placeholder="01xxxxxxxxx" value={marketerForm.phone} onChange={(e) => setMarketerForm({ ...marketerForm, phone: e.target.value })} /></label>
          <label>كود الرابط (إنجليزي — سيبه فاضي ويتولد)<input dir="ltr" placeholder="ahmed10" value={marketerForm.code} onChange={(e) => setMarketerForm({ ...marketerForm, code: e.target.value })} /></label>
          <label>عمولة المسوّق<span className="row"><select value={marketerForm.commissionType} onChange={(e) => setMarketerForm({ ...marketerForm, commissionType: e.target.value })}><option value="percent">نسبة %</option><option value="amount">جنيه ثابت/طلب</option></select><input type="number" placeholder="0 = عمولة المتجر" value={marketerForm.commissionValue} onChange={(e) => setMarketerForm({ ...marketerForm, commissionValue: e.target.value })} /></span></label>
        </div>
        <button className="primary">{marketerForm.id ? 'حفظ التعديل' : 'إضافة المسوّق وإنشاء رابطه'}</button>
        {marketerForm.id && <button type="button" className="link" onClick={() => setMarketerForm({ name: '', phone: '', code: '', commissionType: 'percent', commissionValue: '' })}>إلغاء التعديل</button>}
      </form>
    </div>

    <div className="card"><h2>تقارير الأرباح {store.pro ? '' : '(برو)'}</h2>
      {store.pro ? <>
        <div className="chips">{[[1, 'النهاردة'], [7, '7 أيام'], [30, '30 يوم'], [0, 'الكل']].map(([d, l]) => <button key={d} className={period === d ? 'chip active' : 'chip'} onClick={() => setPeriod(d)}>{l}</button>)}</div>
        <p>طلبات مسلّمة: {report.count} · مبيعات: {money(report.sales)} · تكلفة: {money(report.cost)} · <strong>صافي ربح: {money(report.profit)}</strong></p>
        <p>لسه ما اتحصلش: {money(report.unpaid)}</p>
        <p>التحصيل حسب طريقة الدفع: عند الاستلام {money(report.byPay.cod)} · فودافون كاش {money(report.byPay.vodafone)} · إنستاباي {money(report.byPay.instapay)}</p>
        <h3>ربح آخر 14 يوم</h3>
        <div className="chart">{report.days.map((d, i) => { const max = Math.max(1, ...report.days.map((x) => x.profit)); return <div key={i} className="bar-wrap" title={`${d.label}: ${money(d.profit)}`}><div className="bar" style={{ height: `${Math.max(3, d.profit / max * 100)}%` }} /><small>{d.label}</small></div>; })}</div>
        {report.top.length > 0 && <><h3>أعلى المنتجات ربحًا</h3>{report.top.map((t) => <p key={t.name}>{t.name} — مبيعات {money(t.sales)} · ربح {money(t.profit)}</p>)}</>}
      </> : <p className="muted">اشترك في برو عشان تشوف صافي الربح والمبيعات والتكلفة.</p>}
    </div>

    <form className="card" onSubmit={async (e) => { e.preventDefault(); setCouponMsg(''); if (!store.pro) { setCouponMsg('الكوبونات ضمن خطة برو (149 ج.م/شهر). اشترك في برو من صفحة الأسعار عشان تضيف كوبونات.'); return; } const d = await act('saveCoupon', coupon).catch((err) => { setCouponMsg(err.message); return null; }); if (d) setCouponMsg('اتضاف الكوبون ✓'); }}>
      <h2>كوبونات خصم {store.pro ? '' : '(برو)'}</h2>
      {!store.pro && <p className="warn">انت على الخطة المجانية — الكوبونات ميزة برو. دوس «إضافة كوبون» وهيظهر لك الشرح، أو اشترك من صفحة الأسعار.</p>}
      {couponMsg && <p className={couponMsg.includes('✓') ? 'notice' : 'alert'}>{couponMsg}</p>}
      <div className="chips">{[['WELCOME10','percent',10],['SALE20','percent',20],['خصم50','amount',50]].map(([code,type,value]) => <button type="button" key={code} className="chip" onClick={() => setCoupon({ code, type, value, minSubtotal: '', maxUses: '', expiresAt: '' })}>جاهز: {code}</button>)}</div>
      {coupons.map((c) => { const link = `${storeUrl}?coupon=${encodeURIComponent(c.code)}`; return <p key={c.id}>{c.code}: {c.type === 'percent' ? `${c.value}%` : money(c.value)} · اتستخدم {c.used || 0}{c.maxUses ? `/${c.maxUses}` : ''}{c.expiresAt ? ` · ينتهي ${c.expiresAt}` : ''} <button type="button" onClick={() => navigator.clipboard.writeText(link)}>نسخ رابط الخصم</button> <a target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`خصم ${c.type === 'percent' ? c.value + '%' : money(c.value)} من ${store.name} بكود ${c.code} — اطلب من هنا وهيتطبق تلقائيًا: ${link}`)}`}>شاركه واتساب</a> <button type="button" onClick={() => act('deleteCoupon', { id: c.id })}>حذف</button></p>; })}
      <div className="grid form-grid">
        <label>الكود<input dir="ltr" value={coupon.code} onChange={(e) => setCoupon({ ...coupon, code: e.target.value })} /></label>
        <label>النوع<select value={coupon.type} onChange={(e) => setCoupon({ ...coupon, type: e.target.value })}><option value="percent">نسبة %</option><option value="amount">مبلغ</option></select></label>
        <label>القيمة<input type="number" value={coupon.value} onChange={(e) => setCoupon({ ...coupon, value: e.target.value })} /></label>
        <label>حد أدنى للطلب<input type="number" value={coupon.minSubtotal} onChange={(e) => setCoupon({ ...coupon, minSubtotal: e.target.value })} /></label>
        <label>مرات الاستخدام<input type="number" value={coupon.maxUses} onChange={(e) => setCoupon({ ...coupon, maxUses: e.target.value })} /></label>
        <label>تاريخ الانتهاء<input type="date" value={coupon.expiresAt} onChange={(e) => setCoupon({ ...coupon, expiresAt: e.target.value })} /></label>
      </div>
      <button className="primary">إضافة كوبون</button>
    </form>

    <div className="card"><h2>سوّق لمتجرك بمنشور جاهز</h2>
      <div className="chips">
        <button className="chip" onClick={() => genPost('offer')}>عرض</button>
        <button className="chip" onClick={() => genPost('new')}>منتج جديد</button>
        <button className="chip" onClick={() => genPost('intro')}>تعريف بالمتجر</button>
        <button className="chip" onClick={() => genPost('reviews')}>تقييمات العملاء</button>
      </div>
      {products.length > 0 && <label>المنتج في المنشور<select value={postProductId} onChange={(e) => setPostProductId(e.target.value)}><option value="">أول منتج</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      <textarea rows={5} value={postText} onChange={(e) => setPostText(e.target.value)} placeholder="اختار نوع المنشور وهيتولد هنا، وعدّله براحتك" />
      <div className="row">
        <button onClick={() => navigator.clipboard.writeText(postText)}>نسخ</button>
        <a target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(postText)}`}>ابعت واتساب</a>
        <button onClick={async () => { await navigator.clipboard.writeText(postText); window.open('https://www.facebook.com/groups/feed/', '_blank'); }}>انسخ وافتح جروبات فيسبوك</button>
      </div>
      <div className="row">
        <input type="datetime-local" value={postWhen} onChange={(e) => setPostWhen(e.target.value)} />
        <button onClick={() => act('saveMarketingPost', { text: postText, status: postWhen ? 'scheduled' : 'draft', scheduledAt: postWhen || null })}>{postWhen ? 'جدولة' : 'حفظ مسودة'}</button>
      </div>
      {posts.map((m) => <p key={m.id} className="muted">{m.status === 'scheduled' ? `مجدول ${m.scheduledAt}` : m.status} — {m.text.slice(0, 80)}…
        {m.status !== 'published' && <button onClick={() => act('updateMarketingPost', { id: m.id, status: 'published' })}>اتنشر</button>}</p>)}
      <p className="muted">النشر بنفسك أأمن لحسابك من أي بوت نشر تلقائي.</p>
    </div>

    {reviews.length > 0 && <div className="card"><h2>التقييمات</h2>
      {reviews.map((r) => <p key={r.id}>{'★'.repeat(r.rating)} {r.comment} — {r.customerName} <button onClick={() => act('hideReview', { id: r.id })}>إخفاء</button> <button onClick={() => act('deleteReview', { id: r.id })}>حذف</button></p>)}
    </div>}
    <button className="link" onClick={() => { localStorage.removeItem('dokan-token'); localStorage.removeItem('dokan-my-handle'); location.href = '/'; }}>تسجيل خروج</button>
  </section>;
}

function OrderRow({ o, act, allOrders = [] }) {
  const [ship, setShip] = useState(o.shipment);
  const [msg, setMsg] = useState('');
  const [deleting, setDeleting] = useState(false);
  const history = allOrders.filter((x) => x.id !== o.id && x.customerPhone === o.customerPhone && ['delivered','returned','cancelled'].includes(x.status));
  const deliveredCount = history.filter((x) => x.status === 'delivered').length;
  const deliveryRate = history.length ? Math.round(deliveredCount / history.length * 100) : null;

  return <article className="order">
    <p><strong>طلب {o.number}</strong> — {o.customerName} · {o.customerPhone} · {o.address}</p>
    <p>{o.items.map((i) => `${i.name} × ${i.qty}`).join('، ')} · الإجمالي {money(o.total)} · {PAYMENT_LABEL[o.paymentMethod] || o.paymentMethod} {o.paid ? '· مدفوع ✓' : ''}</p>
    <p>{deliveryRate == null ? <span className="muted">📦 عميل جديد عندك — مفيش سجل استلام سابق</span> : <>📦 نسبة استلام العميل عندك: <strong>{deliveryRate}٪</strong> <span className="muted">(استلم {deliveredCount} من {history.length} طلب سابق منتهي)</span></>}</p>
    {o.affiliate && <p>🤝 عن طريق المسوّق <strong>{o.affiliate.name}</strong> ({o.affiliate.code}) · عمولته: <strong>{money(o.affiliate.commission)}</strong> {o.affiliate.paid ? '· اتدفعت ✓' : o.status === 'delivered' ? '· مستحقة دلوقتي' : '· تستحق بعد التسليم'}
      {!o.affiliate.paid && <ConfirmButton label="علّم العمولة مدفوعة" confirmText={`تعليم عمولة طلب ${o.number} (${money(o.affiliate.commission)}) كمدفوعة لـ${o.affiliate.name}؟`} onConfirm={() => act('markCommissionPaid', { orderId: o.id })} />}</p>}
    <div className="row">
      <label>حالة الطلب والشحنة<select value={o.status} onChange={(e) => act('updateOrder', { id: o.id, status: e.target.value })}>
        {Object.entries(ORDER_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select></label>
      <button onClick={() => act('updateOrder', { id: o.id, paid: !o.paid })}>{o.paid ? 'إلغاء مدفوع' : 'علّم مدفوع'}</button>
      <a target="_blank" rel="noreferrer" href={`https://wa.me/${o.customerPhone}?text=${encodeURIComponent(`طلبك رقم ${o.number} حالته: ${ORDER_STATUS[o.status]}`)}`}>كلّم العميل واتساب</a>
      <ConfirmButton label={deleting ? 'بيتحذف…' : 'حذف الطلب'} disabled={deleting} confirmText={`حذف الطلب ${o.number} نهائيًا؟ المخزون هيرجع لو الطلب مش ملغي/مرتجع.`} onConfirm={async () => { setDeleting(true); setMsg(''); try { await act('deleteOrder', { id: o.id }); } catch (e) { setMsg(`ما اتحذفش: ${e.message}`); setDeleting(false); throw e; } }} />
    </div>
    {msg && <p className="alert">{msg}</p>}
    <div className="row">
      <input placeholder="شركة الشحن" value={ship.carrier} onChange={(e) => setShip({ ...ship, carrier: e.target.value })} />
      <input placeholder="رقم التتبع" value={ship.trackingNumber} onChange={(e) => setShip({ ...ship, trackingNumber: e.target.value })} />
      <input placeholder="رابط تتبع الشركة" dir="ltr" value={ship.trackingUrl} onChange={(e) => setShip({ ...ship, trackingUrl: e.target.value })} />
      <input placeholder="التوصيل المتوقع" value={ship.expected} onChange={(e) => setShip({ ...ship, expected: e.target.value })} />
      <button onClick={() => act('updateOrder', { id: o.id, shipment: { carrier: ship.carrier, trackingNumber: ship.trackingNumber, trackingUrl: ship.trackingUrl, expected: ship.expected } })}>حفظ الشحنة</button>
    </div>
  </article>;
}

function PushButton({ state, act }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const enable = async () => {
    setBusy(true); setMsg('');
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setMsg('المتصفح ده مش بيدعم إشعارات Push. على آيفون: ثبّت التطبيق على الشاشة الرئيسية الأول (زر «حمّل التطبيق») وافتحه منها، وعلى أندرويد استخدم كروم. لحد ما تفعّلها، التنبيه شغال طول ما صفحة الإدارة مفتوحة (عدّاد + صوت).');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setMsg('المتصفح رفض الإشعارات — فعّلها من إعدادات الموقع في المتصفح وبعدين دوس تاني.'); return; }
      // Register explicitly (don't rely on the install button having run)
      // and wait for an ACTIVE worker: subscribing against a still-installing
      // registration is a known cause of Chrome Android's
      // "Registration failed - push service error" (AbortError).
      let reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await reg.update().catch(() => {});
      if (!reg.active) {
        const worker = reg.installing || reg.waiting;
        if (worker) await new Promise((resolve) => {
          const done = () => resolve();
          worker.addEventListener('statechange', () => { if (worker.state === 'activated' || worker.state === 'redundant') done(); });
          setTimeout(done, 5000);
        });
        reg = await navigator.serviceWorker.ready;
      }
      const key = state.pushPublicKey;
      if (!key) { setMsg('مفتاح الإشعارات مش جاهز من السيرفر لسه.'); return; }
      const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - key.length % 4) % 4));
      const appKey = Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer;
      const subscribe = () => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
      let sub = await reg.pushManager.getSubscription();
      if (sub) {
        const existingKey = sub.options?.applicationServerKey;
        const same = existingKey && btoa(String.fromCharCode(...new Uint8Array(existingKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === key;
        if (!same) { await sub.unsubscribe().catch(() => {}); sub = null; await new Promise((r) => setTimeout(r, 800)); }
      }
      if (!sub) {
        try { sub = await subscribe(); }
        catch (firstError) {
          // Stale FCM registration on the device: drop any half-registered
          // subscription, give the push service a moment, retry once.
          const stale = await reg.pushManager.getSubscription().catch(() => null);
          if (stale) await stale.unsubscribe().catch(() => {});
          await new Promise((r) => setTimeout(r, 1200));
          try { sub = await subscribe(); }
          catch { throw firstError; }
        }
      }
      await act('subscribePush', { subscription: sub.toJSON() });
      setMsg('إشعارات الطلبات الجديدة اتفعّلت على الجهاز ده ✓ هتوصلك حتى لو قفلت التاب. (كل جهاز عايز تنبيه يفعّلها مرة من إدارته.)');
    } catch (e) {
      setMsg(`ما اتفعّلتش (${e.name || 'خطأ'}: ${e.message}). اقفل التاب وافتحه ودوس تاني، ولو كررت جرّب من كروم مباشرة مش من جوه تطبيق تاني. التنبيه لسه شغال طول ما صفحة الإدارة مفتوحة.`);
    } finally { setBusy(false); }
  };
  return <div>
    <p><button type="button" onClick={enable} disabled={busy}>{busy ? 'بيفعّل…' : '🔔 فعّل إشعارات الطلبات على الجهاز ده'}</button>
    <small className="muted"> إشعار فوري عند كل طلب جديد حتى لو التاب مقفول، وبالإضافة للعدّاد والصوت طول ما الإدارة مفتوحة.</small></p>
    {msg && <p className={msg.includes('✓') ? 'notice' : 'warn'}>{msg}</p>}
  </div>;
}

function VerifyWhatsapp({ store, act }) {
  const [code, setCode] = useState('');
  const [hint, setHint] = useState('');
  return <div className="card"><h2>أكّد رقم واتساب متجرك</h2>
    <p className="warn">متجرك مش ظاهر في الدليل لحد ما تأكد رقم الواتساب وتضيف منتج. اطلب كود وابعه لنفسك واتساب واكتبه هنا. ده تأكيد عملي مجاني، مش إثبات ملكية رسمي.</p>
    <button type="button" onClick={async () => { const d = await act('requestWhatsappCode', { whatsapp: store.whatsapp }).catch(() => null); if (d) setHint(d.code); }}>اطلب كود التأكيد</button>
    {hint && <p>كودك: <strong dir="ltr">{hint}</strong> · <a target="_blank" rel="noreferrer" href={`https://wa.me/${store.whatsapp}?text=${encodeURIComponent(`كود تأكيد متجري على دكان: ${hint}`)}`}>ابعت الكود لنفسي واتساب</a></p>}
    <div className="row"><input inputMode="numeric" dir="ltr" placeholder="اكتب الكود" value={code} onChange={(e) => setCode(e.target.value)} />
    <button type="button" className="primary" onClick={() => act('verifyWhatsapp', { whatsappCode: code }).catch(() => {})}>تأكيد الرقم</button></div>
  </div>;
}

function OwnerPanel({ state, act, isOwner, onAuth }) {
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [platform, setPlatform] = useState(state.platform);
  const pending = state.subscriptionRequests.filter((r) => ['pending','awaiting_payment'].includes(r.status));
  if (!isOwner) return <section className="card narrow"><button className="link" onClick={() => setOpen(!open)}>صاحب المنصة؟</button>
    {open && <form onSubmit={async (e) => {
      e.preventDefault();
      const d = await act('ownerLogin', { pin }).catch(() => null);
      if (d) { localStorage.setItem('dokan-token', d.token); localStorage.setItem('dokan-role', 'owner'); localStorage.removeItem('dokan-my-handle'); onAuth(); }
    }}><label>كلمة سر صاحب المنصة (مش رقم الموبايل)<input type="password" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} /></label><p className="muted">دي كلمة سر سرية مضبوطة في إعدادات الاستضافة، ومش رقم فودافون كاش ولا واتساب الدعم المنشورين.</p>
      <button className="primary">دخول</button></form>}
  </section>;
  return <section className="card">
    <button className="link" onClick={() => setOpen(!open)}>👑 لوحة صاحب المنصة {pending.length > 0 && <span className="badge">{pending.length}</span>} {open ? '▲' : '▼'}</button>
    {open && <>
      <p className="muted">دي لوحتك انت بس، التجار ما بيشوفوهاش.</p>
      <form onSubmit={async (e) => { e.preventDefault(); await act('setPlatform', platform).catch(() => {}); }}>
        <h3>حسابات استلام اشتراك برو</h3><p className="muted">حط رقم فودافون كاش و/أو إنستاباي هنا، وهيظهروا للتجار في صفحة الأسعار فورًا بعد الحفظ.</p>
        <label>رقم فودافون كاش<input value={platform.vodafone} onChange={(e) => setPlatform({ ...platform, vodafone: e.target.value })} /></label>
        <label>حساب إنستاباي<input value={platform.instapay} onChange={(e) => setPlatform({ ...platform, instapay: e.target.value })} /></label>
        <label>واتساب الدعم<input value={platform.supportWhatsapp} onChange={(e) => setPlatform({ ...platform, supportWhatsapp: e.target.value })} /></label>
        <button className="primary">احفظ حسابات الاستلام</button>
      </form>
      <h3>طلبات تفعيل برو ({pending.length} مستنية مراجعة)</h3>
      {pending.map((r) => {
        const s = state.stores.find((x) => x.id === r.storeId);
        return <p key={r.id}>{s?.name} (/{s?.handle}) — {money(r.amount)} — {SUB_STATUS[r.status] || r.status} — مرجع التحويل: {r.transferRef || 'لسه ما اتبعتش'}
          {' '}<button onClick={() => act('decideSubscription', { id: r.id, approve: true })}>موافقة وتفعيل 30 يوم</button>
          {' '}<button onClick={() => act('decideSubscription', { id: r.id, approve: false, reason: 'التحويل مش مؤكد' })}>رفض</button></p>;
      })}
      <h3>كل المتاجر ({state.stores.length}) · دعوات: {state.referrals.length}</h3>
      {state.stores.map((s) => <p key={s.id}>{s.name} (/{s.handle}) — {s.pro ? 'برو' : 'مجاني'}
        {' '}<button onClick={() => act('setPlan', { storeId: s.id, plan: s.pro ? 'free' : 'pro' })}>{s.pro ? 'إلغاء برو' : 'تفعيل برو'}</button>
        {' '}<button onClick={() => { const np = prompt(`رقم سري جديد لمتجر ${s.name} (4 أرقام على الأقل)`); if (np) act('resetSellerPin', { storeId: s.id, newPin: np }); }}>إعادة تعيين الرقم السري</button></p>)}
      <button className="link" onClick={() => { localStorage.removeItem('dokan-token'); localStorage.removeItem('dokan-role'); location.reload(); }}>خروج صاحب المنصة</button>
    </>}
  </section>;
}
