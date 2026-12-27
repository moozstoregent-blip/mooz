// =========================================================================
//  MOOZ - cok saticili pazaryeri (MVP cekirdek)
//  Sifir dis bagimlilik: sadece Node yerlesik modulleri.
// =========================================================================

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const qs = require('node:querystring');

const config = require('./config');
const db = require('./db');
const H = require('./helpers');
const payment = require('./payment');
const shipping = require('./shipping');
const i18n = require('./i18n');
const mailer = require('./mailer');
const legal = require('./legal');
const { pages } = require('./views');

// --- Mini router ---------------------------------------------------------
const routes = [];
function add(method, pattern, handler) {
  const keys = [];
  const rx = '^' + pattern.replace(/:[^/]+/g, m => { keys.push(m.slice(1)); return '([^/]+)'; }) + '/?$';
  routes.push({ method, rx: new RegExp(rx), keys, handler });
}

const allCategories = () => db.prepare('SELECT * FROM categories ORDER BY id').all();

// Host basligindan magaza slug'i cikar: <slug>.localhost  veya  <slug>.mooz.store
function storeSlugFromHost(host) {
  if (!host) return null;
  const h = host.split(':')[0].toLowerCase();
  const m = h.match(/^([a-z0-9-]+)\.localhost$/) || h.match(/^([a-z0-9-]+)\.mooz\.store$/);
  if (!m) return null;
  if (m[1] === 'www') return null;
  return m[1];
}

// --- Oturum / baglamyardimcilari ----------------------------------------
// Sitenin dis URL'i (saglayici yonlendirme/webhook icin). Render HTTPS verir.
function baseUrl(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  const proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = req.headers['host'];
  return proto + '://' + host;
}

// Tarayici dilini (Accept-Language) desteklenen dillerden birine esle
function detectLang(header) {
  if (!header) return null;
  // Orn: "nl-BE,nl;q=0.9,fr;q=0.8,en;q=0.7"
  const tags = header.split(',')
    .map(part => {
      const [tag, q] = part.trim().split(';q=');
      return { lang: (tag || '').trim().toLowerCase().split('-')[0], q: q ? parseFloat(q) : 1 };
    })
    .sort((a, b) => b.q - a.q);
  for (const t of tags) {
    if (config.languages.includes(t.lang)) return t.lang;
  }
  return null;
}

// Guvenlik basliklari (her yanitta). CSP inline stil/script'e izin verir (uygulama inline yogun).
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  // HTTPS zorla (tarayici http'de yok sayar, zararsiz). 180 gun.
  'Strict-Transport-Security': 'max-age=15552000',
  // Kullanilmayan tarayici ozelliklerini kapat
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=(), browsing-topics=()',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; " +
    "script-src 'self' 'unsafe-inline'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
};

// --- Basit rate limit (bellek ici): kaba kuvvet / spam korumasi ---
const rlHits = new Map(); // key -> [timestamps]
function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || (req.socket && req.socket.remoteAddress) || 'unknown';
}
function rateOk(key, max, windowMs) {
  const now = Date.now();
  const arr = (rlHits.get(key) || []).filter(t => now - t < windowMs);
  arr.push(now);
  rlHits.set(key, arr);
  return arr.length <= max; // true = izinli
}
// periyodik temizlik (bellek sismesin)
const _rlTimer = setInterval(() => {
  const now = Date.now();
  for (const [k, arr] of rlHits) {
    const keep = arr.filter(t => now - t < 3600000);
    if (keep.length) rlHits.set(k, keep); else rlHits.delete(k);
  }
}, 600000);
if (_rlTimer.unref) _rlTimer.unref();

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Son N gunu doldur (bos gunler 0). byDay: {'YYYY-MM-DD': cents} -> [{day,cents}]
function fillDays(byDay, days) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    out.push({ day: d, cents: byDay[d] || 0 });
  }
  return out;
}

function buildCtx(req, res) {
  const cookies = H.parseCookies(req.headers.cookie);
  // HTTPS arkasindaysak (Render) oturum cerezine Secure ekle
  const isHttps = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  let user = null, myStore = null;
  const uid = H.unsign(cookies.mooz_uid);
  if (uid) {
    user = db.prepare('SELECT id,name,email,role,permissions FROM users WHERE id = ?').get(uid) || null;
    if (user && user.role === 'seller')
      myStore = db.prepare('SELECT * FROM stores WHERE user_id = ?').get(user.id) || null;
  }
  const flash = cookies.mooz_flash || null;
  const outCookies = [];
  if (flash) outCookies.push('mooz_flash=; Path=/; Max-Age=0');
  const couponCode = cookies.mooz_coupon || '';

  const cartCount = user
    ? db.prepare('SELECT COALESCE(SUM(qty),0) AS n FROM cart_items WHERE user_id = ?').get(user.id).n
    : 0;

  // Kullanicinin favori urun id'leri (kalp dolu/bos icin)
  const favSet = user
    ? new Set(db.prepare('SELECT product_id FROM favorites WHERE user_id = ?').all(user.id).map(r => r.product_id))
    : new Set();

  // Satici icin okunmamis (yeni) siparis sayisi
  const newOrders = (user && user.role === 'seller' && myStore)
    ? db.prepare("SELECT COUNT(*) AS n FROM seller_orders WHERE store_id = ? AND seen = 0").get(myStore.id).n
    : 0;

  // Satici icin cevap bekleyen acik tiket sayisi (son yazan alici/admin)
  const openTickets = (user && user.role === 'seller' && myStore)
    ? db.prepare("SELECT COUNT(*) AS n FROM tickets WHERE store_id = ? AND status = 'open' AND last_role <> 'seller'").get(myStore.id).n
    : 0;
  // Satici icin islem bekleyen iade sayisi (talep geldi / iade yolda)
  const openReturns = (user && user.role === 'seller' && myStore)
    ? db.prepare("SELECT COUNT(*) AS n FROM returns WHERE store_id = ? AND status IN ('requested','accepted')").get(myStore.id).n
    : 0;
  // Admin (support) icin acik tiket sayisi
  const adminOpenTickets = (user && user.role === 'admin' && hasPerm(user, 'support'))
    ? db.prepare("SELECT COUNT(*) AS n FROM tickets WHERE status = 'open'").get().n
    : 0;

  // Dil: cerez varsa manuel secim, yoksa tarayici dili (Accept-Language), o da yoksa varsayilan
  const lang = config.languages.includes(cookies.mooz_lang)
    ? cookies.mooz_lang
    : (detectLang(req.headers['accept-language']) || config.defaultLang);
  const displayCur = config.currencies.includes(cookies.mooz_cur) ? cookies.mooz_cur : config.defaultCurrency;
  // Alici ulkesi (Buy Box + urun gorunurlugu). Cookie ile; varsayilan ilk secenek.
  const country = config.shipCountryOptions.includes(cookies.mooz_country) ? cookies.mooz_country : config.shipCountryOptions[0];

  // Magaza alt alan adi mi? (<slug>.localhost / <slug>.mooz.store)
  const hostSlug = storeSlugFromHost(req.headers.host);
  let storeSite = null, mainSiteUrl = '/';
  if (hostSlug) {
    storeSite = db.prepare("SELECT * FROM stores WHERE slug = ? AND status = 'active'").get(hostSlug) || null;
    const host = (req.headers.host || '');
    mainSiteUrl = '//' + host.replace(hostSlug + '.', '');
  }

  return {
    req, res, user, myStore, flash, cartCount,
    lang, displayCur, country, storeSite, mainSiteUrl,
    t: (key) => i18n.t(lang, key),
    price: (cents, cur) => H.money(H.convert(cents, cur || config.defaultCurrency, displayCur), displayCur),
    categories: allCategories(),
    favSet,
    favCount: favSet.size,
    newOrders,
    openTickets,
    openReturns,
    adminOpenTickets,
    couponCode,
    hasPerm: (key) => hasPerm(user, key),
    params: {}, query: {}, body: {},
    path: req.url.split('?')[0],
    _cookies: outCookies,
    setCookie(c) { this._cookies.push(c); },
    login(id) { this.setCookie('mooz_uid=' + H.sign(String(id)) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' + (isHttps ? '; Secure' : '')); },
    logout() { this.setCookie('mooz_uid=; Path=/; Max-Age=0'); },
    flashMsg(m) { this.setCookie('mooz_flash=' + encodeURIComponent(m) + '; Path=/; Max-Age=30'); },
    send(html, status) {
      const h = Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, SEC_HEADERS);
      if (this._cookies.length) h['Set-Cookie'] = this._cookies;
      res.writeHead(status || 200, h); res.end(html);
    },
    redirect(loc) {
      const h = Object.assign({ Location: loc }, SEC_HEADERS);
      if (this._cookies.length) h['Set-Cookie'] = this._cookies;
      res.writeHead(302, h); res.end();
    },
  };
}

function requireRole(ctx, role) {
  if (!ctx.user) { ctx.redirect('/login'); return false; }
  if (role && ctx.user.role !== role) { ctx.send('Yetkiniz yok.', 403); return false; }
  return true;
}

// Yetki anahtarlari ve Turkce etiketleri (personel rolleri)
const PERMS = [
  ['sellers',   'Satici Yonetimi'],
  ['finance',   'Finans / Muhasebe'],
  ['support',   'Destek (Helpdesk)'],
  ['marketing', 'Pazarlama / Reklam'],
  ['staff',     'Personel Yonetimi'],
];
const PERM_KEYS = PERMS.map(p => p[0]);

// Bir kullanicinin belirli bir yetkisi var mi? (sadece admin rolu)
function hasPerm(user, key) {
  if (!user || user.role !== 'admin') return false;
  if (user.permissions === '*') return true;
  return (',' + (user.permissions || '') + ',').includes(',' + key + ',');
}

function requirePerm(ctx, key) {
  if (!ctx.user) { ctx.redirect('/login'); return false; }
  if (!hasPerm(ctx.user, key)) {
    ctx.send('Bu bolum icin yetkiniz yok. Gerekli yetki: ' + key, 403);
    return false;
  }
  return true;
}

// Gecerli (aktif) kupon dondur, yoksa null
function getCoupon(code) {
  if (!code) return null;
  return db.prepare("SELECT * FROM coupons WHERE code = ? AND active = 1").get(String(code).trim().toUpperCase()) || null;
}

function requireLogin(ctx) {
  if (!ctx.user) { ctx.flashMsg(ctx.t('fl_login_required')); ctx.redirect('/login'); return false; }
  return true;
}

// Sepet satirlari (urun + satici bilgisiyle)
function cartRows(userId) {
  return db.prepare(`SELECT ci.qty, p.id, p.name, p.price_cents, p.currency, p.emoji, p.stock, p.image_url,
    s.id AS store_id, s.name AS store_name, s.slug AS store_slug, s.status AS store_status,
    (SELECT ship_countries FROM offers o WHERE o.product_id=p.id ORDER BY o.id LIMIT 1) AS ship_countries
    FROM cart_items ci
    JOIN products p ON p.id = ci.product_id
    JOIN stores s ON s.id = p.store_id
    WHERE ci.user_id = ? ORDER BY s.name, p.name`).all(userId);
}

// =========================================================================
//  ROTALAR
// =========================================================================

// --- Vitrin ---
add('GET', '/', (ctx) => {
  const activeCat = ctx.query.cat || '';
  const q = (ctx.query.q || '').trim().slice(0, 100);
  ctx.activeCat = activeCat; ctx.q = q;

  // Magaza alt alan adindaysak: sadece o magazanin kendi vitrini
  if (ctx.storeSite) {
    let s2 = `SELECT p.*, c.slug AS cat_slug,
      (SELECT ship_countries FROM offers o WHERE o.product_id = p.id ORDER BY o.id LIMIT 1) AS ship_countries,
      (SELECT COUNT(*) FROM reviews WHERE product_id = p.id) AS rating_count,
      (SELECT COALESCE(AVG(rating),0) FROM reviews WHERE product_id = p.id) AS rating_avg
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id WHERE p.store_id = ?`;
    const a2 = [ctx.storeSite.id];
    if (activeCat) { s2 += ' AND c.slug = ?'; a2.push(activeCat); }
    if (q) { s2 += ' AND p.name LIKE ?'; a2.push('%' + q + '%'); }
    s2 += ' ORDER BY p.created_at DESC';
    const prods = db.prepare(s2).all(...a2).filter(p => offerOpenToCountry(p.ship_countries, ctx.country));
    ctx.title = ctx.storeSite.name;
    return ctx.send(pages.storeHome(ctx, { store: ctx.storeSite, products: prods, activeCat, q }));
  }

  // Filtre parametreleri
  const sort = ['new', 'price_asc', 'price_desc', 'rating', 'name'].includes(ctx.query.sort) ? ctx.query.sort : 'new';
  const instock = ctx.query.instock === '1';
  const minRaw = parseFloat(String(ctx.query.min || '').replace(',', '.'));
  const maxRaw = parseFloat(String(ctx.query.max || '').replace(',', '.'));
  const minV = isFinite(minRaw) && minRaw > 0 ? minRaw : null;
  const maxV = isFinite(maxRaw) && maxRaw > 0 ? maxRaw : null;

  let sql = `SELECT p.*, s.name AS store_name, s.slug AS store_slug, c.slug AS cat_slug,
    (SELECT ship_countries FROM offers o WHERE o.product_id = p.id ORDER BY o.id LIMIT 1) AS ship_countries,
    (SELECT COUNT(*) FROM reviews WHERE product_id = p.id) AS rating_count,
    (SELECT COALESCE(AVG(rating),0) FROM reviews WHERE product_id = p.id) AS rating_avg
    FROM products p JOIN stores s ON s.id = p.store_id AND s.status='active'
    LEFT JOIN categories c ON c.id = p.category_id WHERE 1=1`;
  const args = [];
  if (activeCat) { sql += ' AND c.slug = ?'; args.push(activeCat); }
  if (q) { sql += ' AND (p.name LIKE ? OR s.name LIKE ?)'; args.push('%' + q + '%', '%' + q + '%'); }
  if (instock) { sql += ' AND p.stock > 0'; }
  let products = db.prepare(sql).all(...args);

  // Fiyati gosterim para birimine cevir (dogru filtre/siralama icin)
  products = products.map(p => ({ ...p, _disp: H.convert(p.price_cents, p.currency, ctx.displayCur) }));
  if (minV !== null) products = products.filter(p => p._disp >= Math.round(minV * 100));
  if (maxV !== null) products = products.filter(p => p._disp <= Math.round(maxV * 100));

  // --- Alici ulkesi gorunurlugu: offer o ulkeye kapaliysa gizle (bos ship_countries = her yere acik) ---
  products = products.filter(p => offerOpenToCountry(p.ship_countries, ctx.country));

  // --- BUY BOX tekillestirme: ayni katalog urununun birden cok satici teklifi -> kazanan (stokta + en ucuz) ---
  const groups = new Map();
  for (const p of products) {
    const key = p.catalog_product_id ? ('c' + p.catalog_product_id) : ('p' + p.id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  products = [];
  for (const grp of groups.values()) {
    if (grp.length === 1) { grp[0]._otherSellers = 0; products.push(grp[0]); continue; }
    const inStock = grp.filter(p => p.stock > 0);
    const pool = inStock.length ? inStock : grp;
    pool.sort((a, b) => a._disp - b._disp || a.id - b.id);
    const winner = pool[0];
    winner._otherSellers = grp.length - 1;  // "diger saticilar" sayisi
    products.push(winner);
  }

  const sorters = {
    new: (a, b) => b.id - a.id,
    price_asc: (a, b) => a._disp - b._disp,
    price_desc: (a, b) => b._disp - a._disp,
    rating: (a, b) => (b.rating_avg - a.rating_avg) || (b.rating_count - a.rating_count),
    name: (a, b) => a.name.localeCompare(b.name, 'tr'),
  };
  products.sort(sorters[sort]);

  // --- Sponsorlu urun enjeksiyonu ( en uste, "Sponsorlu" rozetiyle) ---
  expireAds();
  let sponsored = activeSponsoredProducts(activeCat)
    .filter(p => offerOpenToCountry(p.ship_countries, ctx.country));
  if (q) { const ql = q.toLowerCase(); sponsored = sponsored.filter(p => (p.name || '').toLowerCase().includes(ql)); }
  if (sponsored.length) {
    const spIds = new Set(sponsored.map(p => p.id));
    products = products.filter(p => !spIds.has(p.id));   // organikte varsa cikar (tek sefer gosterim)
    sponsored = sponsored.map(p => ({ ...p, _disp: H.convert(p.price_cents, p.currency, ctx.displayCur) }));
    products = [...sponsored, ...products];
  }
  // --- Banner reklam (home veya aktif kategori) ---
  const banner = activeCat ? activeBanner('category', activeCat) : activeBanner('home');

  // Ana sayfada title bos birakilir -> "Mooz · <slogan>" (SEO dostu)
  ctx.send(pages.home(ctx, { products, activeCat, q, sort, instock, min: ctx.query.min || '', max: ctx.query.max || '', banner }));
});

add('GET', '/product/:id', (ctx) => {
  const p = db.prepare(`SELECT p.*, s.name AS store_name, s.slug AS store_slug, c.name AS cat_name
    FROM products p JOIN stores s ON s.id = p.store_id
    LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?`).get(ctx.params.id);
  if (!p) { ctx.title = 'Bulunamadi'; return ctx.send(pages.notFound(ctx), 404); }
  const agg = db.prepare('SELECT COUNT(*) AS n, COALESCE(AVG(rating),0) AS avg FROM reviews WHERE product_id = ?').get(p.id);
  const reviews = db.prepare(`SELECT r.id, r.rating, r.comment, r.created_at, u.name AS user_name
    FROM reviews r JOIN users u ON u.id = r.user_id
    WHERE r.product_id = ? ORDER BY r.created_at DESC`).all(p.id);
  const myReview = ctx.user
    ? db.prepare('SELECT rating, comment FROM reviews WHERE product_id = ? AND user_id = ?').get(p.id, ctx.user.id)
    : null;
  ctx.title = p.name;
  ctx.metaDesc = (p.description || p.name).replace(/\s+/g, ' ').trim().slice(0, 160);
  // Galeri gorselleri: birincil (image_url) + ek gorseller
  const extraImgs = db.prepare('SELECT url FROM product_images WHERE product_id=? ORDER BY position, id').all(p.id).map(r => r.url);
  const isImg = (u) => /^(https?:\/\/|data:image\/)/i.test(u || '');
  const images = [p.image_url, ...extraImgs].filter(isImg);
  // Bu urunun offer'i (GPSR/teslimat/ulke gosterimi — yasal zorunlu)
  const offer = db.prepare('SELECT * FROM offers WHERE product_id=? ORDER BY id LIMIT 1').get(p.id);
  if (offer && !offerOpenToCountry(offer.ship_countries, ctx.country)) {
    const alternative = buyBoxOffer(p.catalog_product_id, ctx.country);
    if (alternative) return ctx.redirect('/product/' + alternative.product_id);
    ctx.title = 'Bulunamadi';
    return ctx.send(pages.notFound(ctx), 404);
  }
  // Buy Box: bu katalog urununun kazanan teklifi + diger saticilar (alici ulkesine gore)
  const winner = buyBoxOffer(p.catalog_product_id, ctx.country);
  const others = offersForCatalog(p.catalog_product_id, ctx.country).filter(o => o.pid !== p.id);
  const isWinner = winner && offer && winner.id === offer.id;
  ctx.send(pages.product(ctx, { p, agg, reviews, myReview, images, offer, winner, others, isWinner }));
});

// Yorum / puan ekle (giris yapan herkes, urun basina 1 yorum)
add('POST', '/product/:id/review', (ctx) => {
  if (!requireLogin(ctx)) return;
  if (!rateOk('review:' + clientIp(ctx.req), 20, 600000)) { ctx.flashMsg(ctx.t('fl_too_many')); return ctx.redirect('/product/' + ctx.params.id); }
  const prod = db.prepare('SELECT id FROM products WHERE id = ?').get(ctx.params.id);
  if (!prod) { ctx.flashMsg(ctx.t('fl_product_notfound')); return ctx.redirect('/'); }
  let rating = parseInt(ctx.body.rating, 10);
  if (!(rating >= 1 && rating <= 5)) { ctx.flashMsg(ctx.t('fl_rating_range')); return ctx.redirect('/product/' + prod.id); }
  const comment = (ctx.body.comment || '').trim().slice(0, 1000);
  db.prepare(`INSERT INTO reviews (product_id, user_id, rating, comment) VALUES (?,?,?,?)
    ON CONFLICT(product_id, user_id) DO UPDATE SET rating = excluded.rating, comment = excluded.comment, created_at = datetime('now')`)
    .run(prod.id, ctx.user.id, rating, comment);
  ctx.flashMsg(ctx.t('fl_review_thanks'));
  ctx.redirect('/product/' + prod.id);
});

// --- Favoriler / istek listesi ---
add('POST', '/favorites/toggle', (ctx) => {
  if (!requireLogin(ctx)) return;
  const pid = parseInt(ctx.body.product_id, 10);
  const back = (ctx.body.back && ctx.body.back.startsWith('/')) ? ctx.body.back : '/';
  const prod = db.prepare('SELECT id FROM products WHERE id = ?').get(pid);
  if (!prod) { ctx.flashMsg(ctx.t('fl_product_notfound')); return ctx.redirect(back); }
  const exists = db.prepare('SELECT id FROM favorites WHERE user_id = ? AND product_id = ?').get(ctx.user.id, pid);
  if (exists) {
    db.prepare('DELETE FROM favorites WHERE id = ?').run(exists.id);
    ctx.flashMsg(ctx.t('fl_fav_removed'));
  } else {
    db.prepare('INSERT INTO favorites (user_id, product_id) VALUES (?,?)').run(ctx.user.id, pid);
    ctx.flashMsg(ctx.t('fl_fav_added'));
  }
  ctx.redirect(back);
});

add('GET', '/favorites', (ctx) => {
  if (!requireLogin(ctx)) return;
  const products = db.prepare(`SELECT p.*, s.name AS store_name, s.slug AS store_slug,
    (SELECT ship_countries FROM offers o WHERE o.product_id = p.id ORDER BY o.id LIMIT 1) AS ship_countries,
    (SELECT COUNT(*) FROM reviews WHERE product_id = p.id) AS rating_count,
    (SELECT COALESCE(AVG(rating),0) FROM reviews WHERE product_id = p.id) AS rating_avg
    FROM favorites f
    JOIN products p ON p.id = f.product_id
    JOIN stores s ON s.id = p.store_id AND s.status='active'
    WHERE f.user_id = ? ORDER BY f.created_at DESC`).all(ctx.user.id)
    .filter(p => offerOpenToCountry(p.ship_countries, ctx.country));
  ctx.title = 'Favorilerim';
  ctx.send(pages.favorites(ctx, { products }));
});

add('GET', '/store/:slug', (ctx) => {
  const store = db.prepare("SELECT * FROM stores WHERE slug = ? AND status='active'").get(ctx.params.slug);
  if (!store) { ctx.title = 'Magaza bulunamadi'; return ctx.send(pages.notFound(ctx), 404); }
  const products = db.prepare(`SELECT p.*,
    (SELECT ship_countries FROM offers o WHERE o.product_id = p.id ORDER BY o.id LIMIT 1) AS ship_countries,
    (SELECT COUNT(*) FROM reviews WHERE product_id = p.id) AS rating_count,
    (SELECT COALESCE(AVG(rating),0) FROM reviews WHERE product_id = p.id) AS rating_avg
    FROM products p WHERE p.store_id = ? ORDER BY p.created_at DESC`).all(store.id)
    .filter(p => offerOpenToCountry(p.ship_countries, ctx.country));
  ctx.title = store.name;
  ctx.send(pages.store(ctx, { store, products }));
});

// --- Uyelik ---
add('GET', '/register', (ctx) => { ctx.title = 'Kayit ol'; ctx.send(pages.register(ctx)); });
add('GET', '/login', (ctx) => { ctx.title = 'Giris yap'; ctx.send(pages.login(ctx)); });

add('POST', '/register', (ctx) => {
  if (!rateOk('reg:' + clientIp(ctx.req), 10, 3600000)) { ctx.flashMsg(ctx.t('fl_too_many')); return ctx.redirect('/register'); }
  const name = (ctx.body.name || '').trim();
  const email = (ctx.body.email || '').trim().toLowerCase();
  const password = ctx.body.password || '';
  const role = ctx.body.role;
  if (!name || !email || !password) { ctx.flashMsg(ctx.t('fl_fill_all')); return ctx.redirect('/register'); }
  if (!EMAIL_RE.test(email) || email.length > 160) { ctx.flashMsg(ctx.t('fl_email_invalid')); return ctx.redirect('/register'); }
  if (password.length < 6) { ctx.flashMsg(ctx.t('fl_pw_short')); return ctx.redirect('/register'); }
  if (name.length > 80) { ctx.flashMsg(ctx.t('fl_fill_all')); return ctx.redirect('/register'); }
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    ctx.flashMsg(ctx.t('fl_email_exists')); return ctx.redirect('/register');
  }
  const accountRole = role === 'seller' ? 'seller' : 'buyer';
  const info = db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
    .run(name, email, H.hashPassword(password), accountRole);
  const userId = Number(info.lastInsertRowid);
  if (accountRole === 'seller') {
    let base = H.slugify(name) || 'magaza', slug = base, i = 1;
    while (db.prepare('SELECT id FROM stores WHERE slug = ?').get(slug)) slug = base + '-' + (++i);
    db.prepare("INSERT INTO stores (user_id,name,slug,status) VALUES (?,?,?,'pending')").run(userId, name, slug);
  }
  ctx.login(userId);
  ctx.flashMsg(accountRole === 'seller' ? ctx.t('fl_welcome_seller') : ctx.t('fl_welcome'));
  ctx.redirect(accountRole === 'seller' ? '/seller' : '/');
});

add('POST', '/login', (ctx) => {
  const ip = clientIp(ctx.req);
  const email = (ctx.body.email || '').trim().toLowerCase();
  // IP + e-posta bazli: 10 dk icinde 8 basarisiz denemeden sonra kilitle
  if (!rateOk('login:' + ip, 20, 600000) || !rateOk('login:' + ip + ':' + email, 8, 600000)) {
    ctx.flashMsg(ctx.t('fl_too_many')); return ctx.redirect('/login');
  }
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!u || !H.verifyPassword(ctx.body.password || '', u.password_hash)) {
    ctx.flashMsg(ctx.t('fl_login_fail')); return ctx.redirect('/login');
  }
  ctx.login(u.id);
  ctx.redirect(u.role === 'admin' ? '/admin' : u.role === 'seller' ? '/seller' : '/');
});

add('POST', '/logout', (ctx) => { ctx.logout(); ctx.redirect('/'); });

// --- Sifre sifirlama ---
add('GET', '/forgot', (ctx) => { ctx.title = 'Sifremi unuttum'; ctx.send(pages.forgot(ctx)); });

add('POST', '/forgot', (ctx) => {
  if (!rateOk('forgot:' + clientIp(ctx.req), 5, 900000)) { ctx.flashMsg(ctx.t('fl_too_many')); return ctx.redirect('/forgot'); }
  const email = (ctx.body.email || '').trim().toLowerCase();
  const u = email ? db.prepare('SELECT id,email FROM users WHERE email = ?').get(email) : null;
  if (u) {
    const token = H.resetToken();
    db.prepare("INSERT INTO password_resets (user_id, token, expires_at) VALUES (?,?, datetime('now','+1 hour'))").run(u.id, token);
    const link = baseUrl(ctx.req) + '/reset?token=' + token;
    const body = '<p>Je hebt een wachtwoordreset aangevraagd voor ' + config.brand.name + '.</p>' +
      '<p><a href="' + link + '">Klik hier om een nieuw wachtwoord in te stellen</a> (1 uur geldig).</p>' +
      '<p style="color:#71717a;font-size:13px">Niet aangevraagd? Negeer deze e-mail.</p>';
    mailer.send({
      to: u.email,
      subject: config.brand.name + ' — Wachtwoord opnieuw instellen',
      html: mailer.layout('Wachtwoord opnieuw instellen', body),
      text: 'Wachtwoord resetten voor ' + config.brand.name + ': ' + link + ' (1 uur geldig).',
    }).catch(() => {});
  }
  // Her durumda ayni mesaj (e-posta var mi sizdirma)
  ctx.flashMsg(ctx.t('fl_fw_sent'));
  ctx.redirect('/login');
});

function validReset(token) {
  if (!token) return null;
  return db.prepare("SELECT * FROM password_resets WHERE token=? AND used=0 AND expires_at > datetime('now')").get(token) || null;
}

add('GET', '/reset', (ctx) => {
  const pr = validReset(ctx.query.token);
  if (!pr) { ctx.flashMsg(ctx.t('fl_rp_invalid')); return ctx.redirect('/forgot'); }
  ctx.title = 'Yeni sifre';
  ctx.send(pages.resetPassword(ctx, { token: ctx.query.token }));
});

add('POST', '/reset', (ctx) => {
  if (!rateOk('reset:' + clientIp(ctx.req), 10, 900000)) { ctx.flashMsg(ctx.t('fl_too_many')); return ctx.redirect('/forgot'); }
  const pr = validReset(ctx.body.token);
  if (!pr) { ctx.flashMsg(ctx.t('fl_rp_invalid')); return ctx.redirect('/forgot'); }
  const pw = ctx.body.password || '';
  if (pw.length < 6) { ctx.flashMsg(ctx.t('fl_pw_short')); return ctx.redirect('/reset?token=' + encodeURIComponent(ctx.body.token)); }
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(H.hashPassword(pw), pr.user_id);
  db.prepare('UPDATE password_resets SET used=1 WHERE id=?').run(pr.id);
  // Bu kullanicinin diger bekleyen token'larini da gecersiz kil
  db.prepare('UPDATE password_resets SET used=1 WHERE user_id=? AND used=0').run(pr.user_id);
  ctx.flashMsg(ctx.t('fl_rp_done'));
  ctx.redirect('/login');
});

// Dil / para birimi tercihi
add('POST', '/prefs', (ctx) => {
  if (config.languages.includes(ctx.body.lang))
    ctx.setCookie('mooz_lang=' + ctx.body.lang + '; Path=/; Max-Age=31536000');
  if (config.currencies.includes(ctx.body.currency))
    ctx.setCookie('mooz_cur=' + ctx.body.currency + '; Path=/; Max-Age=31536000');
  const ref = ctx.req.headers.referer || '';
  ctx.redirect(ref.startsWith('http') ? ref : '/');
});

// Alici ulkesi secimi (NL/BE) — Buy Box + gorunurluk
add('POST', '/country', (ctx) => {
  if (config.shipCountryOptions.includes(ctx.body.country))
    ctx.setCookie('mooz_country=' + ctx.body.country + '; Path=/; Max-Age=31536000');
  const ref = ctx.req.headers.referer || '';
  ctx.redirect(ref.startsWith('http') ? ref : '/');
});

// --- Satici ---
add('GET', '/seller', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  const store = ctx.myStore;
  const productCount = store ? db.prepare('SELECT COUNT(*) AS n FROM products WHERE store_id = ?').get(store.id).n : 0;
  let earnings = null;
  if (store) {
    earnings = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN so.payout_status='pending'
          THEN MAX(0, (so.subtotal_cents - so.commission_cents) - (SELECT COALESCE(SUM(refund_cents),0) FROM returns WHERE seller_order_id=so.id AND status='refunded'))
          ELSE 0 END),0) AS pending,
        COALESCE(SUM(CASE WHEN so.payout_status='paid'    THEN so.subtotal_cents - so.commission_cents ELSE 0 END),0) AS paid
      FROM seller_orders so
      WHERE so.store_id=? AND so.order_id IN (SELECT id FROM orders WHERE status='odendi')`).get(store.id);
  }
  // Son 14 gun satis grafigi
  let salesChart = null;
  if (store) {
    const rows = db.prepare(`SELECT substr(o.created_at,1,10) AS day, COALESCE(SUM(so.subtotal_cents),0) AS cents
      FROM seller_orders so JOIN orders o ON o.id=so.order_id
      WHERE so.store_id=? AND o.status='odendi' AND o.created_at >= date('now','-13 days') GROUP BY day`).all(store.id);
    const byDay = {}; rows.forEach(r => (byDay[r.day] = r.cents));
    salesChart = fillDays(byDay, 14);
  }
  ctx.title = 'Satici Paneli';
  ctx.allowedDays = allowedSettlementDays();
  ctx.send(pages.sellerDashboard(ctx, { store, productCount, earnings, salesChart }));
});

add('GET', '/seller/products', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  const products = db.prepare(`SELECT p.*, c.name AS cat_name,
      (SELECT o.id FROM offers o WHERE o.product_id=p.id ORDER BY o.id LIMIT 1) AS offer_id,
      (SELECT o.status FROM offers o WHERE o.product_id=p.id ORDER BY o.id LIMIT 1) AS offer_status,
      (SELECT cp.ean FROM catalog_products cp WHERE cp.id=p.catalog_product_id) AS ean
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id WHERE store_id = ? ORDER BY p.created_at DESC`).all(ctx.myStore.id);
  // Koopblok (Buy Box): bu urunun teklifi, katalogda kazanan mi? Hangi ulkede?
  for (const p of products) {
    p.buybox = false; p.buybox_country = '';
    if (!p.catalog_product_id) continue;
    for (const c of config.shipCountryOptions) {
      const w = buyBoxOffer(p.catalog_product_id, c);
      if (w && w.store_id === ctx.myStore.id && w.product_id === p.id) { p.buybox = true; p.buybox_country += (p.buybox_country ? ' ' : '') + c; }
    }
  }
  ctx.title = 'Urunlerim';
  ctx.send(pages.sellerProducts(ctx, { products }));
});

// --- Offer (teklif) alanlarini form body'sinden oku + dogrula ---
function parseOffer(ctx) {
  const b = ctx.body;
  const price_cents = Math.round(parseFloat(String(b.price || '').replace(',', '.')) * 100) || 0;
  const stock = parseInt(b.stock, 10) || 0;
  const condition = b.condition === 'used' ? 'used' : 'new';
  const countries = config.shipCountryOptions.filter(c => b['ship_' + c]);
  const ship_countries = countries.join(',');
  const delivery_days = config.deliveryDayOptions.includes(b.delivery_days) ? b.delivery_days : '';
  const eu = {
    name: (b.eu_resp_name || '').trim().slice(0, 120),
    address: (b.eu_resp_address || '').trim().slice(0, 200),
    email: (b.eu_resp_email || '').trim().slice(0, 120),
    phone: (b.eu_resp_phone || '').trim().slice(0, 40),
  };
  const errors = [];
  if (price_cents <= 0) errors.push('price');
  if (!eu.name || !eu.address || !eu.email) errors.push('gpsr');
  if (!ship_countries) errors.push('country');
  if (!delivery_days) errors.push('delivery');
  return { price_cents, stock, condition, ship_countries, delivery_days, eu, errors };
}

// EAN-oncelikli ekleme: Adim 1 = EAN kutusu; ?ean= verilince lookup + form (A/C)
add('GET', '/seller/products/new', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  const ean = (ctx.query.ean || '').trim().slice(0, 32);
  if (!ean) { ctx.title = ctx.t('ean_step_title'); return ctx.send(pages.newProductEan(ctx)); }
  // Katalogda bu EAN var mi? (placeholder MOOZ-* disinda gercek eslesme)
  const cat = db.prepare('SELECT * FROM catalog_products WHERE ean=?').get(ean);
  ctx.title = ctx.t('ean_form_title');
  ctx.send(pages.newProductForm(ctx, { ean, cat, cats: allCategories() }));
});

// EAN kutusundan devam (GET lookup'a yonlendir)
add('POST', '/seller/products/lookup', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  const ean = (ctx.body.ean || '').trim().slice(0, 32);
  if (!ean) { ctx.flashMsg(ctx.t('ean_fl_need')); return ctx.redirect('/seller/products/new'); }
  ctx.redirect('/seller/products/new?ean=' + encodeURIComponent(ean));
});

add('POST', '/seller/products', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  const b = ctx.body;
  const ean = (b.ean || '').trim().slice(0, 32);
  const offer = parseOffer(ctx);
  // Katalog urununu bul (A) ya da olustur (C)
  let cat = b.catalog_product_id ? db.prepare('SELECT * FROM catalog_products WHERE id=?').get(b.catalog_product_id) : null;
  if (!cat && ean) cat = db.prepare('SELECT * FROM catalog_products WHERE ean=?').get(ean);
  const isNew = !cat;
  // C durumu: yeni urun -> ad zorunlu
  if (isNew && !b.name) offer.errors.push('name');
  if (offer.errors.length) {
    ctx.flashMsg(ctx.t('offer_fl_missing') + ' (' + offer.errors.join(', ') + ')');
    return ctx.redirect('/seller/products/new?ean=' + encodeURIComponent(ean || ''));
  }
  // --- KISITLI MARKA ENGELI (gated brand) ---
  // A) mevcut katalog kisitliysa: sadece marka sahibi teklif ekleyebilir
  if (cat && cat.restricted_brand_id) {
    const br = db.prepare('SELECT name, owner_store_id FROM brands WHERE id=?').get(cat.restricted_brand_id);
    if (br && br.owner_store_id !== ctx.myStore.id) {
      ctx.flashMsg(ctx.t('brand_fl_blocked').replace('{brand}', br.name));
      return ctx.redirect('/seller/products');
    }
  }
  // C) yeni urunun markasi onayli/kisitli bir markaya esitse ve sahibi degilsen engelle
  if (isNew) {
    const brandName = (b.brand || '').trim();
    if (brandName) {
      const ab = db.prepare("SELECT name, owner_store_id FROM brands WHERE lower(name)=lower(?) AND status='approved'").get(brandName);
      if (ab && ab.owner_store_id !== ctx.myStore.id) {
        ctx.flashMsg(ctx.t('brand_fl_blocked').replace('{brand}', ab.name));
        return ctx.redirect('/seller/products/new?ean=' + encodeURIComponent(ean || ''));
      }
    }
  }
  const cur = config.currencies.includes(b.currency) ? b.currency : config.defaultCurrency;
  // Gorseller (C icin; A'da katalog gorseli kullanilir)
  const imgs = [];
  ['file_image_file', 'file_image_file2', 'file_image_file3'].forEach(k => { if ((b[k] || '').startsWith('data:image/')) imgs.push(b[k]); });
  const urlImg = (b.image_url || '').trim();
  if (/^https?:\/\//i.test(urlImg)) imgs.push(urlImg);

  let catId, name, categoryId, description, imageUrl, emoji;
  if (cat) {
    // A) var olana katil — ortak bilgi katalogdan
    catId = cat.id; name = cat.name; categoryId = cat.category_id;
    description = cat.description || ''; imageUrl = cat.image_url || ''; emoji = '\u{1F4E6}';
  } else {
    // C) yeni katalog kaydi
    name = b.name; categoryId = b.category_id || null; description = b.description || '';
    imageUrl = imgs[0] || ''; emoji = b.emoji || '\u{1F4E6}';
    const eanFinal = ean || null; // bos ise sonra backfill MOOZ-* verir (ama bu akista ean bekleriz)
    const brandName = (b.brand || '').trim().slice(0, 80);
    // Marka onaylanmis ve bana aitse -> katalog kisitli olarak isaretlenir (baskalari teklif ekleyemez)
    const myBrand = brandName ? db.prepare("SELECT id FROM brands WHERE lower(name)=lower(?) AND status='approved' AND owner_store_id=?").get(brandName, ctx.myStore.id) : null;
    catId = Number(db.prepare(`INSERT INTO catalog_products (ean, name, brand, description, category_id, image_url, source, restricted_brand_id)
      VALUES (?,?,?,?,?,?, 'manual', ?)`).run(eanFinal, name, brandName, description, categoryId, imageUrl, myBrand ? myBrand.id : null).lastInsertRowid);
  }
  // GUVENLI KATMAN: listeleme/sepet icin products satiri (catalog'a koprulu)
  const info = db.prepare(`INSERT INTO products (store_id,category_id,name,description,price_cents,currency,emoji,stock,image_url,catalog_product_id)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    ctx.myStore.id, categoryId, name, description, offer.price_cents, cur, emoji, offer.stock, imageUrl, catId);
  const pid = Number(info.lastInsertRowid);
  if (isNew && imgs.length > 1) {
    const insImg = db.prepare('INSERT INTO product_images (product_id,url,position) VALUES (?,?,?)');
    imgs.slice(1).forEach((u, i) => insImg.run(pid, u, i + 1));
  }
  // Offer (GPSR/ulke/teslimat dolu -> active)
  db.prepare(`INSERT INTO offers (catalog_product_id, store_id, product_id, price_cents, currency, stock, condition, ship_countries, delivery_days, eu_resp_name, eu_resp_address, eu_resp_email, eu_resp_phone, status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'active')`).run(
    catId, ctx.myStore.id, pid, offer.price_cents, cur, offer.stock, offer.condition,
    offer.ship_countries, offer.delivery_days, offer.eu.name, offer.eu.address, offer.eu.email, offer.eu.phone);
  ctx.flashMsg(ctx.t('fl_product_added'));
  ctx.redirect('/seller/products');
});

// --- Eksik (incomplete) offer'i tamamla / duzenle ---
add('GET', '/seller/offers/:id/edit', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  const o = db.prepare('SELECT * FROM offers WHERE id=? AND store_id=?').get(ctx.params.id, ctx.myStore ? ctx.myStore.id : 0);
  if (!o) { ctx.flashMsg(ctx.t('offer_fl_notfound')); return ctx.redirect('/seller/products'); }
  const cp = db.prepare('SELECT name, ean FROM catalog_products WHERE id=?').get(o.catalog_product_id);
  ctx.title = ctx.t('offer_edit_title');
  ctx.send(pages.offerEdit(ctx, { o, cp }));
});

add('POST', '/seller/offers/:id/edit', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  const o = db.prepare('SELECT * FROM offers WHERE id=? AND store_id=?').get(ctx.params.id, ctx.myStore ? ctx.myStore.id : 0);
  if (!o) { ctx.flashMsg(ctx.t('offer_fl_notfound')); return ctx.redirect('/seller/products'); }
  const offer = parseOffer(ctx);
  if (offer.errors.length) {
    ctx.flashMsg(ctx.t('offer_fl_missing') + ' (' + offer.errors.join(', ') + ')');
    return ctx.redirect('/seller/offers/' + o.id + '/edit');
  }
  db.prepare(`UPDATE offers SET price_cents=?, stock=?, condition=?, ship_countries=?, delivery_days=?,
    eu_resp_name=?, eu_resp_address=?, eu_resp_email=?, eu_resp_phone=?, status='active' WHERE id=?`).run(
    offer.price_cents, offer.stock, offer.condition, offer.ship_countries, offer.delivery_days,
    offer.eu.name, offer.eu.address, offer.eu.email, offer.eu.phone, o.id);
  // Fiyat/stok legacy products ile tutarli kalsin (guvenli katman)
  if (o.product_id) db.prepare('UPDATE products SET price_cents=?, stock=? WHERE id=?').run(offer.price_cents, offer.stock, o.product_id);
  ctx.flashMsg(ctx.t('offer_fl_saved'));
  ctx.redirect('/seller/products');
});

// --- Marka kaydi (satici tarafi) — kisitli marka basvurusu ---
add('GET', '/seller/brands', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  if (!ctx.myStore) { ctx.flashMsg(ctx.t('fl_store_notfound')); return ctx.redirect('/seller'); }
  const rows = db.prepare('SELECT * FROM brands WHERE owner_store_id=? ORDER BY id DESC').all(ctx.myStore.id);
  ctx.title = ctx.t('brand_title');
  ctx.send(pages.sellerBrands(ctx, { rows }));
});

add('POST', '/seller/brands', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  if (!ctx.myStore) { ctx.flashMsg(ctx.t('fl_store_notfound')); return ctx.redirect('/seller'); }
  const name = (ctx.body.name || '').trim().slice(0, 80);
  if (!name) { ctx.flashMsg(ctx.t('brand_fl_need_name')); return ctx.redirect('/seller/brands'); }
  // Ayni isim onayli/baska magazaya aitse basvuru alinmaz
  const exists = db.prepare("SELECT 1 FROM brands WHERE lower(name)=lower(?) AND status IN ('approved','pending')").get(name);
  if (exists) { ctx.flashMsg(ctx.t('brand_fl_taken')); return ctx.redirect('/seller/brands'); }
  db.prepare("INSERT INTO brands (name, owner_store_id, status) VALUES (?,?, 'pending')").run(name, ctx.myStore.id);
  ctx.flashMsg(ctx.t('brand_fl_applied'));
  ctx.redirect('/seller/brands');
});

add('POST', '/seller/store', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  const b = ctx.body;
  // Mahsuplasma gunleri: sadece platformun izin verdigi gunlerden secilebilir (bos = tum izinli gunler)
  const allowed = allowedSettlementDays();
  const picked = String(b.settlement_days || '').split(',').map(s => parseInt(s.trim(), 10)).filter(n => allowed.includes(n));
  db.prepare('UPDATE stores SET description = ?, settlement_days = ? WHERE id = ?')
    .run((b.description || '').slice(0, 300), [...new Set(picked)].sort((a, b) => a - b).join(','), ctx.myStore.id);
  ctx.flashMsg(ctx.t('fl_store_updated'));
  ctx.redirect('/seller');
});

// Satici KYC / isletme bilgileri kaydet
add('POST', '/seller/kyc', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  if (!ctx.myStore) { ctx.flashMsg(ctx.t('fl_store_notfound')); return ctx.redirect('/seller'); }
  const b = ctx.body;
  const cut = (s, n) => (s || '').toString().trim().slice(0, n);
  db.prepare('UPDATE stores SET company_name=?, kbo=?, vat_number=?, iban=?, phone=? WHERE id=?')
    .run(cut(b.company_name, 120), cut(b.kbo, 40), cut(b.vat_number, 40), cut(b.iban, 40).replace(/\s+/g, ''), cut(b.phone, 40), ctx.myStore.id);
  ctx.flashMsg(ctx.t('fl_kyc_saved'));
  ctx.redirect('/seller');
});

add('POST', '/seller/products/:id/delete', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  db.prepare('DELETE FROM products WHERE id = ? AND store_id = ?').run(ctx.params.id, ctx.myStore.id);
  ctx.flashMsg(ctx.t('fl_product_deleted'));
  ctx.redirect('/seller/products');
});

// --- Admin ---
add('GET', '/admin', (ctx) => {
  if (!requireRole(ctx, 'admin')) return;
  // Satici yonetimi yetkisi olana magaza listesi
  const stores = ctx.hasPerm('sellers')
    ? db.prepare(`SELECT s.*, u.email AS owner_email,
        (SELECT COUNT(*) FROM products WHERE store_id = s.id) AS product_count
        FROM stores s JOIN users u ON u.id = s.user_id ORDER BY s.created_at DESC`).all()
    : null;
  const stats = {
    stores: db.prepare('SELECT COUNT(*) AS n FROM stores').get().n,
    sellers: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='seller'").get().n,
    buyers: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='buyer'").get().n,
    products: db.prepare('SELECT COUNT(*) AS n FROM products').get().n,
    orders: db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,
    commission: db.prepare('SELECT COALESCE(SUM(commission_cents),0) AS n FROM seller_orders').get().n,
  };
  // Finans yetkisi olana ciro ozeti
  let finance = null;
  if (ctx.hasPerm('finance')) {
    finance = {
      sales: db.prepare('SELECT COALESCE(SUM(total_cents),0) AS n FROM orders').get().n,
      commission: stats.commission,
      payout: db.prepare(`SELECT COALESCE(SUM(MAX(0,(so.subtotal_cents - so.commission_cents) - (SELECT COALESCE(SUM(refund_cents),0) FROM returns WHERE seller_order_id=so.id AND status='refunded'))),0) AS n FROM seller_orders so`).get().n,
    };
  }
  // Son 14 gun ciro grafigi (finans yetkisi)
  let salesChart = null;
  if (ctx.hasPerm('finance')) {
    const rows = db.prepare(`SELECT substr(created_at,1,10) AS day, COALESCE(SUM(total_cents),0) AS cents
      FROM orders WHERE status='odendi' AND created_at >= date('now','-13 days') GROUP BY day`).all();
    const byDay = {}; rows.forEach(r => (byDay[r.day] = r.cents));
    salesChart = fillDays(byDay, 14);
  }
  ctx.title = 'Admin';
  ctx.send(pages.adminDashboard(ctx, { stores, stats, finance, salesChart }));
});

add('POST', '/admin/stores/:id/:action', (ctx) => {
  if (!requirePerm(ctx, 'sellers')) return;
  const map = { approve: 'active', suspend: 'suspended', pend: 'pending' };
  if (map[ctx.params.action]) db.prepare('UPDATE stores SET status = ? WHERE id = ?').run(map[ctx.params.action], ctx.params.id);
  ctx.redirect('/admin');
});

// --- Personel yonetimi (staff yetkisi) ---
add('GET', '/admin/staff', (ctx) => {
  if (!requirePerm(ctx, 'staff')) return;
  const staff = db.prepare("SELECT id,name,email,permissions FROM users WHERE role='admin' ORDER BY id").all();
  ctx.title = 'Personel';
  ctx.send(pages.adminStaff(ctx, { staff, perms: PERMS }));
});

add('POST', '/admin/staff', (ctx) => {
  if (!requirePerm(ctx, 'staff')) return;
  const name = (ctx.body.name || '').trim();
  const email = (ctx.body.email || '').trim().toLowerCase();
  const pass = ctx.body.password || '';
  if (!name || !email || pass.length < 6) {
    ctx.flashMsg(ctx.t('fl_staff_req'));
    return ctx.redirect('/admin/staff');
  }
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    ctx.flashMsg(ctx.t('fl_email_exists'));
    return ctx.redirect('/admin/staff');
  }
  const chosen = PERM_KEYS.filter(k => ctx.body['perm_' + k]).join(',');
  db.prepare("INSERT INTO users (name,email,password_hash,role,permissions) VALUES (?,?,?,'admin',?)")
    .run(name, email, H.hashPassword(pass), chosen);
  ctx.flashMsg(ctx.t('fl_staff_added') + ': ' + email);
  ctx.redirect('/admin/staff');
});

add('POST', '/admin/staff/:id/perms', (ctx) => {
  if (!requirePerm(ctx, 'staff')) return;
  const target = db.prepare("SELECT id,email,permissions FROM users WHERE id=? AND role='admin'").get(ctx.params.id);
  if (!target) { ctx.flashMsg(ctx.t('fl_staff_notfound')); return ctx.redirect('/admin/staff'); }
  if (target.email === 'admin@mooz.store') { ctx.flashMsg(ctx.t('fl_owner_perms_locked')); return ctx.redirect('/admin/staff'); }
  const chosen = PERM_KEYS.filter(k => ctx.body['perm_' + k]).join(',');
  db.prepare('UPDATE users SET permissions = ? WHERE id = ?').run(chosen, target.id);
  ctx.flashMsg(ctx.t('fl_perms_updated') + ': ' + target.email);
  ctx.redirect('/admin/staff');
});

// --- Kupon yonetimi (marketing yetkisi) ---
add('GET', '/admin/coupons', (ctx) => {
  if (!requirePerm(ctx, 'marketing')) return;
  const coupons = db.prepare('SELECT * FROM coupons ORDER BY id DESC').all();
  ctx.title = 'Kuponlar';
  ctx.send(pages.adminCoupons(ctx, { coupons }));
});

add('POST', '/admin/coupons', (ctx) => {
  if (!requirePerm(ctx, 'marketing')) return;
  const code = String(ctx.body.code || '').trim().toUpperCase().replace(/\s+/g, '');
  const percent = parseInt(ctx.body.percent, 10);
  if (!/^[A-Z0-9]{3,20}$/.test(code)) { ctx.flashMsg(ctx.t('fl_coupon_code_invalid')); return ctx.redirect('/admin/coupons'); }
  if (!(percent >= 1 && percent <= 90)) { ctx.flashMsg(ctx.t('fl_coupon_pct_invalid')); return ctx.redirect('/admin/coupons'); }
  if (db.prepare('SELECT id FROM coupons WHERE code = ?').get(code)) { ctx.flashMsg(ctx.t('fl_coupon_exists')); return ctx.redirect('/admin/coupons'); }
  db.prepare('INSERT INTO coupons (code,percent,active) VALUES (?,?,1)').run(code, percent);
  ctx.flashMsg(ctx.t('fl_coupon_created') + ': ' + code + ' (%' + percent + ')');
  ctx.redirect('/admin/coupons');
});

add('POST', '/admin/coupons/:id/toggle', (ctx) => {
  if (!requirePerm(ctx, 'marketing')) return;
  const c = db.prepare('SELECT * FROM coupons WHERE id = ?').get(ctx.params.id);
  if (c) db.prepare('UPDATE coupons SET active = ? WHERE id = ?').run(c.active ? 0 : 1, c.id);
  ctx.redirect('/admin/coupons');
});

add('POST', '/admin/coupons/:id/delete', (ctx) => {
  if (!requirePerm(ctx, 'marketing')) return;
  db.prepare('DELETE FROM coupons WHERE id = ?').run(ctx.params.id);
  ctx.flashMsg(ctx.t('fl_coupon_deleted'));
  ctx.redirect('/admin/coupons');
});

// --- Odeme ayarlari (finance yetkisi) ---
add('GET', '/admin/payments', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  ctx.title = 'Odeme Ayarlari';
  ctx.send(pages.adminPayments(ctx, { configs: payment.availableConfigs(), providers: payment.PROVIDERS }));
});

add('POST', '/admin/payments/:provider/save', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  const p = ctx.params.provider;
  if (!payment.PROVIDER_KEYS.includes(p)) { ctx.flashMsg(ctx.t('fl_product_notfound')); return ctx.redirect('/admin/payments'); }
  const cur = payment.getConfig(p) || {};
  const mode = ctx.body.mode === 'live' ? 'live' : 'test';
  // Bos birakilan anahtar alani mevcut degeri korur (gizli secret tekrar girilmesin)
  const apiKey = (ctx.body.api_key || '').trim() || cur.api_key || '';
  const apiSecret = (ctx.body.api_secret || '').trim() || cur.api_secret || '';
  db.prepare("UPDATE payment_providers SET mode=?, api_key=?, api_secret=?, updated_at=datetime('now') WHERE provider=?")
    .run(mode, apiKey, apiSecret, p);
  ctx.flashMsg(ctx.t('fl_pay_saved') + ' ' + payment.PROVIDERS[p].label);
  ctx.redirect('/admin/payments');
});

add('POST', '/admin/payments/:provider/toggle', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  const p = ctx.params.provider;
  if (!payment.PROVIDER_KEYS.includes(p)) { ctx.flashMsg(ctx.t('fl_product_notfound')); return ctx.redirect('/admin/payments'); }
  const cur = payment.getConfig(p);
  const turningOn = !(cur && cur.active);
  if (turningOn && !payment.isConfigured(cur)) {
    ctx.flashMsg(ctx.t('fl_pay_need_keys'));
    return ctx.redirect('/admin/payments');
  }
  if (turningOn) {
    // Birden fazla saglayici ayni anda aktif olabilir; 2+ aktifse musteri
    // checkout'ta hangisiyle odeyecegini secer.
    db.prepare('UPDATE payment_providers SET active=1 WHERE provider=?').run(p);
    ctx.flashMsg(ctx.t('fl_pay_activated') + ' ' + payment.PROVIDERS[p].label);
  } else {
    db.prepare('UPDATE payment_providers SET active=0 WHERE provider=?').run(p);
    ctx.flashMsg(ctx.t('fl_pay_deactivated') + ' ' + payment.PROVIDERS[p].label);
  }
  ctx.redirect('/admin/payments');
});

// --- Satici odemeleri / payout (finance yetkisi) ---
// Hak edis = odenmis siparislerde (status 'odendi') subtotal - komisyon.
add('GET', '/admin/payouts', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  const stores = db.prepare(`
    SELECT s.id, s.name, s.slug, u.email AS owner_email,
      COALESCE(SUM(CASE WHEN so.payout_status='pending'
        THEN MAX(0, (so.subtotal_cents - so.commission_cents) - (SELECT COALESCE(SUM(refund_cents),0) FROM returns WHERE seller_order_id=so.id AND status='refunded'))
        ELSE 0 END),0) AS pending_net,
      COUNT(CASE WHEN so.payout_status='pending'
        AND (so.subtotal_cents - so.commission_cents) - (SELECT COALESCE(SUM(refund_cents),0) FROM returns WHERE seller_order_id=so.id AND status='refunded') > 0
        THEN 1 END) AS pending_orders,
      COALESCE(SUM(CASE WHEN so.payout_status='paid'    THEN so.subtotal_cents - so.commission_cents ELSE 0 END),0) AS paid_net
    FROM stores s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN seller_orders so ON so.store_id = s.id AND so.order_id IN (SELECT id FROM orders WHERE status='odendi')
    GROUP BY s.id
    ORDER BY pending_net DESC, s.name`).all();
  const history = db.prepare(`
    SELECT p.*, s.name AS store_name FROM payouts p JOIN stores s ON s.id = p.store_id
    ORDER BY p.created_at DESC LIMIT 50`).all();
  ctx.title = 'Satici Odemeleri';
  ctx.send(pages.adminPayouts(ctx, { stores, history }));
});

// Manuel "simdi kapat/ode": donemsel mahsuplasma motorunu hemen calistirir (tutarli, cift saymaz)
add('POST', '/admin/payouts/:storeId/pay', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  const store = db.prepare('SELECT id,name FROM stores WHERE id=?').get(ctx.params.storeId);
  if (!store) { ctx.flashMsg(ctx.t('fl_store_notfound')); return ctx.redirect('/admin/payouts'); }
  const res = runSettlement(store.id);
  if (!res.ok) { ctx.flashMsg(ctx.t('fl_payout_none')); return ctx.redirect('/admin/payouts'); }
  if (res.type === 'payout') ctx.flashMsg(ctx.t('fl_payout_done') + ' ' + store.name + ' — ' + H.money(res.net, 'EUR'));
  else ctx.flashMsg(ctx.t('st_fl_invoice') + ' ' + store.name + ' — ' + H.money(-res.net, 'EUR'));
  ctx.redirect('/admin/payouts');
});

// --- Donemsel mahsuplasma yonetimi (finance) ---
add('GET', '/admin/settlements', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  const allowed = getSetting('allowed_settlement_days', '1,15');
  const stores = db.prepare("SELECT * FROM stores WHERE status='active' ORDER BY name").all();
  const due = stores.filter(s => settlementDueToday(s));
  const settlements = db.prepare(`SELECT st.*, s.name AS store_name FROM settlements st JOIN stores s ON s.id=st.store_id ORDER BY st.id DESC LIMIT 50`).all();
  const invoices = db.prepare(`SELECT i.*, s.name AS store_name FROM invoices i JOIN stores s ON s.id=i.store_id ORDER BY CASE i.status WHEN 'open' THEN 0 ELSE 1 END, i.id DESC LIMIT 50`).all();
  ctx.title = ctx.t('st_title');
  ctx.send(pages.adminSettlements(ctx, { allowed, stores, due, settlements, invoices }));
});

// Izin verilen kapatma gunlerini ayarla (CSV, 1..31)
add('POST', '/admin/settlements/days', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  const days = String(ctx.body.days || '').split(',').map(s => parseInt(s.trim(), 10)).filter(n => n >= 1 && n <= 31);
  setSetting('allowed_settlement_days', [...new Set(days)].sort((a, b) => a - b).join(',') || '1,15');
  ctx.flashMsg(ctx.t('st_fl_days_saved'));
  ctx.redirect('/admin/settlements');
});

// Vadesi gelen tum magazalar icin kapat
add('POST', '/admin/settlements/run', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  const stores = db.prepare("SELECT * FROM stores WHERE status='active'").all().filter(s => settlementDueToday(s));
  let payouts = 0, invoices = 0;
  for (const s of stores) { const r = runSettlement(s.id); if (r.ok) { r.type === 'payout' ? payouts++ : invoices++; } }
  ctx.flashMsg(ctx.t('st_fl_run_done') + ' — ' + ctx.t('st_payout') + ': ' + payouts + ', ' + ctx.t('st_invoice') + ': ' + invoices);
  ctx.redirect('/admin/settlements');
});

// Tek bir magazayi simdi kapat (manuel)
add('POST', '/admin/settlements/run/:storeId', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  const store = db.prepare('SELECT id,name FROM stores WHERE id=?').get(ctx.params.storeId);
  if (!store) { ctx.flashMsg(ctx.t('fl_store_notfound')); return ctx.redirect('/admin/settlements'); }
  const r = runSettlement(store.id);
  if (!r.ok) ctx.flashMsg(ctx.t('st_fl_nothing') + ' ' + store.name);
  else if (r.type === 'payout') ctx.flashMsg(ctx.t('fl_payout_done') + ' ' + store.name + ' — ' + H.money(r.net, 'EUR'));
  else ctx.flashMsg(ctx.t('st_fl_invoice') + ' ' + store.name + ' — ' + H.money(-r.net, 'EUR'));
  ctx.redirect('/admin/settlements');
});

// Faturayi odendi isaretle
add('POST', '/admin/invoices/:id/paid', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  db.prepare("UPDATE invoices SET status='paid', paid_at=datetime('now') WHERE id=?").run(ctx.params.id);
  ctx.flashMsg(ctx.t('st_fl_invoice_paid'));
  ctx.redirect('/admin/settlements');
});

// --- Admin reklam yonetimi (marketing yetkisi) ---
add('GET', '/admin/ads', (ctx) => {
  if (!requirePerm(ctx, 'marketing')) return;
  expireAds();
  const rows = db.prepare(`SELECT a.*, s.name AS store_name, p.name AS product_name FROM ads a
    JOIN stores s ON s.id=a.store_id LEFT JOIN products p ON p.id=a.product_id
    ORDER BY CASE a.status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, a.id DESC`).all();
  // Toplam onaylanan reklam geliri (active+ended)
  const revenue = db.prepare("SELECT COALESCE(SUM(price_cents),0) AS c FROM ads WHERE status IN ('active','ended')").get().c;
  ctx.title = ctx.t('adv_admin_title');
  ctx.send(pages.adminAds(ctx, { rows, revenue, priceSponsored: adDayPrice('sponsored'), priceBanner: adDayPrice('banner') }));
});

// Slot gunluk fiyatlarini ayarla
add('POST', '/admin/ads/prices', (ctx) => {
  if (!requirePerm(ctx, 'marketing')) return;
  const sp = Math.max(0, Math.round(parseFloat(String(ctx.body.sponsored || '').replace(',', '.')) * 100) || 0);
  const bn = Math.max(0, Math.round(parseFloat(String(ctx.body.banner || '').replace(',', '.')) * 100) || 0);
  setSetting('ad_price_sponsored_day', sp);
  setSetting('ad_price_banner_day', bn);
  ctx.flashMsg(ctx.t('adv_fl_prices_saved'));
  ctx.redirect('/admin/ads');
});

// Reklami onayla -> aktif (starts_at=now, ends_at=now+gun). Ucret mahsupta borc.
add('POST', '/admin/ads/:id/approve', (ctx) => {
  if (!requirePerm(ctx, 'marketing')) return;
  const ad = db.prepare('SELECT * FROM ads WHERE id=?').get(ctx.params.id);
  if (!ad || ad.status !== 'pending') { ctx.flashMsg(ctx.t('adv_fl_notpending')); return ctx.redirect('/admin/ads'); }
  db.prepare(`UPDATE ads SET status='active', starts_at=datetime('now'), ends_at=datetime('now','+'||?||' days') WHERE id=?`).run(ad.days, ad.id);
  ctx.flashMsg(ctx.t('adv_fl_approved'));
  ctx.redirect('/admin/ads');
});

// Reklami reddet
add('POST', '/admin/ads/:id/reject', (ctx) => {
  if (!requirePerm(ctx, 'marketing')) return;
  const note = (ctx.body.note || '').toString().slice(0, 200);
  db.prepare("UPDATE ads SET status='rejected', reject_note=? WHERE id=? AND status='pending'").run(note, ctx.params.id);
  ctx.flashMsg(ctx.t('adv_fl_rejected'));
  ctx.redirect('/admin/ads');
});

// Aktif reklami durdur (ended) — mahsupta ucret yine tahsil edilir
add('POST', '/admin/ads/:id/stop', (ctx) => {
  if (!requirePerm(ctx, 'marketing')) return;
  db.prepare("UPDATE ads SET status='ended', ends_at=datetime('now') WHERE id=? AND status='active'").run(ctx.params.id);
  ctx.flashMsg(ctx.t('adv_fl_stopped'));
  ctx.redirect('/admin/ads');
});

// --- Katalog gorunurlugu (staff) — EAN/offer modelinin durumu (read-only) ---
add('GET', '/admin/catalog', (ctx) => {
  if (!requirePerm(ctx, 'staff')) return;
  const rows = db.prepare(`SELECT cp.*, c.name AS cat_name,
      (SELECT COUNT(*) FROM offers o WHERE o.catalog_product_id=cp.id) AS offer_count,
      (SELECT COUNT(DISTINCT o.store_id) FROM offers o WHERE o.catalog_product_id=cp.id) AS seller_count
      FROM catalog_products cp LEFT JOIN categories c ON c.id=cp.category_id
      ORDER BY cp.id DESC LIMIT 200`).all();
  const stats = {
    catalog: db.prepare('SELECT COUNT(*) n FROM catalog_products').get().n,
    offers: db.prepare('SELECT COUNT(*) n FROM offers').get().n,
    incomplete: db.prepare("SELECT COUNT(*) n FROM offers WHERE status='incomplete'").get().n,
  };
  ctx.title = ctx.t('cat_title');
  ctx.send(pages.adminCatalog(ctx, { rows, stats }));
});

// --- Admin marka yonetimi (staff) — basvuru onay/ret ---
add('GET', '/admin/brands', (ctx) => {
  if (!requirePerm(ctx, 'staff')) return;
  const rows = db.prepare(`SELECT b.*, s.name AS store_name,
      (SELECT COUNT(*) FROM catalog_products cp WHERE cp.restricted_brand_id=b.id) AS gated_count
      FROM brands b LEFT JOIN stores s ON s.id=b.owner_store_id
      ORDER BY CASE b.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, b.id DESC`).all();
  ctx.title = ctx.t('brand_admin_title');
  ctx.send(pages.adminBrands(ctx, { rows }));
});

// Markayi onayla -> status approved + ayni isimli mevcut katalog urunlerini kisitla (retro)
add('POST', '/admin/brands/:id/approve', (ctx) => {
  if (!requirePerm(ctx, 'staff')) return;
  const br = db.prepare('SELECT * FROM brands WHERE id=?').get(ctx.params.id);
  if (!br || br.status !== 'pending') { ctx.flashMsg(ctx.t('brand_fl_notpending')); return ctx.redirect('/admin/brands'); }
  const conflict = db.prepare("SELECT id FROM brands WHERE lower(name)=lower(?) AND status='approved' AND id<>?").get(br.name, br.id);
  if (conflict) { ctx.flashMsg(ctx.t('brand_fl_taken')); return ctx.redirect('/admin/brands'); }
  let n;
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE brands SET status='approved' WHERE id=?").run(br.id);
    // Bu markaya ait (ad eslesen) kisitsiz katalog urunlerini bu markayla kisitla
    n = db.prepare("UPDATE catalog_products SET restricted_brand_id=? WHERE lower(brand)=lower(?) AND restricted_brand_id IS NULL").run(br.id, br.name).changes;
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  ctx.flashMsg(ctx.t('brand_fl_approved').replace('{n}', n));
  ctx.redirect('/admin/brands');
});

// Markayi reddet
add('POST', '/admin/brands/:id/reject', (ctx) => {
  if (!requirePerm(ctx, 'staff')) return;
  const br = db.prepare('SELECT * FROM brands WHERE id=?').get(ctx.params.id);
  if (br && br.status === 'pending') db.prepare("UPDATE brands SET status='rejected' WHERE id=?").run(br.id);
  ctx.flashMsg(ctx.t('brand_fl_rejected'));
  ctx.redirect('/admin/brands');
});

// Marka kisitlamasini kaldir (onayliyi geri al + katalog kisitlarini sok)
add('POST', '/admin/brands/:id/revoke', (ctx) => {
  if (!requirePerm(ctx, 'staff')) return;
  const br = db.prepare('SELECT * FROM brands WHERE id=?').get(ctx.params.id);
  if (br && br.status === 'approved') {
    db.prepare('UPDATE catalog_products SET restricted_brand_id=NULL WHERE restricted_brand_id=?').run(br.id);
    db.prepare("UPDATE brands SET status='rejected' WHERE id=?").run(br.id);
  }
  ctx.flashMsg(ctx.t('brand_fl_revoked'));
  ctx.redirect('/admin/brands');
});

// Satici: finans / ekstre (mahsuplasma + fatura + odeme gecmisi)
add('GET', '/seller/finance', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  if (!ctx.myStore) { ctx.flashMsg(ctx.t('fl_store_notfound')); return ctx.redirect('/seller'); }
  const sid = ctx.myStore.id;
  // Kapatilmamis (bekleyen) net tahmini
  const pend = db.prepare(`SELECT COALESCE(SUM(so.subtotal_cents - so.commission_cents),0) AS net
    FROM seller_orders so WHERE so.store_id=? AND so.payout_status='pending'
      AND so.order_id IN (SELECT id FROM orders WHERE status='odendi')`).get(sid).net;
  const pendRef = db.prepare("SELECT COALESCE(SUM(refund_cents),0) AS n FROM returns WHERE store_id=? AND status='refunded' AND settled=0").get(sid).n;
  const settlements = db.prepare('SELECT * FROM settlements WHERE store_id=? ORDER BY id DESC LIMIT 50').all(sid);
  const invoices = db.prepare("SELECT * FROM invoices WHERE store_id=? ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, id DESC LIMIT 50").all(sid);
  const payouts = db.prepare('SELECT * FROM payouts WHERE store_id=? ORDER BY id DESC LIMIT 50').all(sid);
  ctx.title = ctx.t('sf_title');
  ctx.send(pages.sellerFinance(ctx, { pendingNet: pend - pendRef, settlements, invoices, payouts, days: storeSettlementDays(ctx.myStore), allowed: allowedSettlementDays() }));
});

// =========================================================================
//  REKLAMLAR (sponsorlu urun + banner) — Amazon "Sponsored Products" modeli
// =========================================================================
// Gunluk slot fiyati (cent). Admin panelden ayarlanir.
function adDayPrice(type) {
  const def = type === 'banner' ? '500' : '200'; // banner 5€/gun, sponsorlu 2€/gun
  return parseInt(getSetting('ad_price_' + type + '_day', def), 10) || 0;
}
function clampDays(d) { const n = parseInt(d, 10) || 0; return Math.min(30, Math.max(1, n)); }

// Suresi gecmis aktif reklamlari 'ended' yap (lazy; listeleme/panel acilisinda)
function expireAds() {
  db.prepare("UPDATE ads SET status='ended' WHERE status='active' AND ends_at IS NOT NULL AND ends_at < datetime('now')").run();
}

// =========================================================================
//  BUY BOX (Koopblok) — kazanan teklif secimi (ulke bazli)
// =========================================================================
// Offer o ulkeye acik mi? (ship_countries bos = her yere acik, geriye uyumlu)
function offerOpenToCountry(shipCountries, country) {
  const list = String(shipCountries || '').split(',').map(s => s.trim()).filter(Boolean);
  return list.length === 0 || list.includes(country);
}
// Bir katalog urunu icin kazanan offer (alici ulkesinde, stokta + en ucuz).
// Satilabilir tum teklifleri (active + incomplete) kapsar — guvenli katman: eski urunler incomplete.
function buyBoxOffer(catalogProductId, country) {
  if (!catalogProductId) return null;
  const offers = db.prepare(`SELECT o.*, p.stock AS current_stock, s.name AS store_name, s.slug AS store_slug
    FROM offers o JOIN products p ON p.id=o.product_id
    JOIN stores s ON s.id=o.store_id AND s.status='active'
    WHERE o.catalog_product_id=? AND o.status IN ('active','incomplete') AND o.product_id IS NOT NULL`).all(catalogProductId);
  const eligible = offers.filter(o => offerOpenToCountry(o.ship_countries, country));
  if (!eligible.length) return null;
  const inStock = eligible.filter(o => o.current_stock > 0);
  const pool = inStock.length ? inStock : eligible;
  pool.sort((a, b) => a.price_cents - b.price_cents || a.id - b.id);
  return pool[0];
}
// Bir katalog urununu satan tum teklifler (urun sayfasinda "diger saticilar" icin)
function offersForCatalog(catalogProductId, country) {
  if (!catalogProductId) return [];
  const offers = db.prepare(`SELECT o.*, s.name AS store_name, s.slug AS store_slug, p.id AS pid,
      p.stock AS current_stock
    FROM offers o JOIN stores s ON s.id=o.store_id AND s.status='active'
    JOIN products p ON p.id=o.product_id
    WHERE o.catalog_product_id=? AND o.status IN ('active','incomplete')`).all(catalogProductId);
  return offers.filter(o => offerOpenToCountry(o.ship_countries, country))
    .sort((a, b) => a.price_cents - b.price_cents || a.id - b.id);
}

// Aktif sponsorlu urunler (vitrin enjeksiyonu). catSlug verilirse o kategoriyle sinirli.
function activeSponsoredProducts(catSlug) {
  const rows = db.prepare(`SELECT p.*, s.name AS store_name, s.slug AS store_slug, c.slug AS cat_slug,
      (SELECT ship_countries FROM offers o WHERE o.product_id=p.id ORDER BY o.id LIMIT 1) AS ship_countries,
      (SELECT COUNT(*) FROM reviews WHERE product_id=p.id) AS rating_count,
      (SELECT COALESCE(AVG(rating),0) FROM reviews WHERE product_id=p.id) AS rating_avg
      FROM ads a JOIN products p ON p.id=a.product_id
      JOIN stores s ON s.id=p.store_id AND s.status='active'
      LEFT JOIN categories c ON c.id=p.category_id
      WHERE a.type='sponsored' AND a.status='active'
        AND a.starts_at<=datetime('now') AND a.ends_at>=datetime('now')
      ORDER BY a.id DESC`).all();
  const seen = new Set();
  const out = [];
  for (const p of rows) {
    if (seen.has(p.id)) continue;            // ayni urun birden fazla kez sponsorsa bir kez
    if (catSlug && p.cat_slug !== catSlug) continue;
    seen.add(p.id); out.push({ ...p, _sponsored: true });
  }
  return out;
}

// Aktif banner (home veya category yerlesimine gore en yenisi)
function activeBanner(placement, catSlug) {
  if (placement === 'home') {
    return db.prepare(`SELECT a.* FROM ads a JOIN stores s ON s.id=a.store_id AND s.status='active'
      WHERE a.type='banner' AND a.status='active' AND a.placement='home'
        AND a.starts_at<=datetime('now') AND a.ends_at>=datetime('now')
      ORDER BY a.id DESC LIMIT 1`).get();
  }
  return db.prepare(`SELECT a.* FROM ads a JOIN stores s ON s.id=a.store_id AND s.status='active'
    WHERE a.type='banner' AND a.status='active' AND a.placement='category'
      AND (a.cat_slug='' OR a.cat_slug=?)
      AND a.starts_at<=datetime('now') AND a.ends_at>=datetime('now')
    ORDER BY a.id DESC LIMIT 1`).get(catSlug || '');
}

// Satici: reklamlarim
add('GET', '/seller/ads', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  if (!ctx.myStore) { ctx.flashMsg(ctx.t('fl_store_notfound')); return ctx.redirect('/seller'); }
  expireAds();
  const rows = db.prepare(`SELECT a.*, p.name AS product_name FROM ads a
    LEFT JOIN products p ON p.id=a.product_id WHERE a.store_id=? ORDER BY a.id DESC`).all(ctx.myStore.id);
  ctx.title = ctx.t('adv_title');
  ctx.send(pages.sellerAds(ctx, { rows }));
});

// Satici: yeni reklam formu
add('GET', '/seller/ads/new', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  if (!ctx.myStore) { ctx.flashMsg(ctx.t('fl_store_notfound')); return ctx.redirect('/seller'); }
  const products = db.prepare("SELECT id, name FROM products WHERE store_id=? ORDER BY name").all(ctx.myStore.id);
  const cats = db.prepare('SELECT slug, name FROM categories ORDER BY name').all();
  ctx.title = ctx.t('adv_new');
  ctx.send(pages.sellerAdNew(ctx, {
    products, cats,
    priceSponsored: adDayPrice('sponsored'),
    priceBanner: adDayPrice('banner'),
  }));
});

// Satici: reklam olustur (multipart: banner gorseli)
add('POST', '/seller/ads', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  if (!ctx.myStore) { ctx.flashMsg(ctx.t('fl_store_notfound')); return ctx.redirect('/seller'); }
  const b = ctx.body;
  const type = b.type === 'banner' ? 'banner' : 'sponsored';
  const days = clampDays(b.days);
  const price = adDayPrice(type) * days;
  if (type === 'sponsored') {
    const prod = db.prepare('SELECT id FROM products WHERE id=? AND store_id=?').get(b.product_id, ctx.myStore.id);
    if (!prod) { ctx.flashMsg(ctx.t('adv_fl_need_product')); return ctx.redirect('/seller/ads/new'); }
    db.prepare(`INSERT INTO ads (store_id, type, product_id, days, price_cents, status) VALUES (?,?,?,?,?,'pending')`)
      .run(ctx.myStore.id, type, prod.id, days, price);
  } else {
    const image = (b.file_ad_image || '').startsWith('data:image/') ? b.file_ad_image : '';
    if (!image) { ctx.flashMsg(ctx.t('adv_fl_need_image')); return ctx.redirect('/seller/ads/new'); }
    const rawTarget = String(b.target_url || '').trim().slice(0, 300);
    let parsedTarget = null;
    if (rawTarget) {
      try { parsedTarget = new URL(rawTarget); } catch {}
      if (!parsedTarget || !['http:', 'https:'].includes(parsedTarget.protocol)) {
        ctx.flashMsg(ctx.t('adv_fl_bad_target'));
        return ctx.redirect('/seller/ads/new');
      }
    }
    const target = parsedTarget ? parsedTarget.href : '';
    const placement = b.placement === 'category' ? 'category' : 'home';
    const catSlug = placement === 'category' ? (b.cat_slug || '').trim().slice(0, 60) : '';
    db.prepare(`INSERT INTO ads (store_id, type, placement, image, target_url, cat_slug, days, price_cents, status) VALUES (?,?,?,?,?,?,?,?,'pending')`)
      .run(ctx.myStore.id, type, placement, image, target, catSlug, days, price);
  }
  ctx.flashMsg(ctx.t('adv_fl_created'));
  ctx.redirect('/seller/ads');
});

// Satici: bekleyen reklami iptal et (sadece pending)
add('POST', '/seller/ads/:id/cancel', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  const ad = db.prepare('SELECT * FROM ads WHERE id=? AND store_id=?').get(ctx.params.id, ctx.myStore ? ctx.myStore.id : 0);
  if (ad && ad.status === 'pending') {
    db.prepare("UPDATE ads SET status='rejected', reject_note='cancelled by seller' WHERE id=?").run(ad.id);
    ctx.flashMsg(ctx.t('adv_fl_cancelled'));
  }
  ctx.redirect('/seller/ads');
});

// --- Iadeler / geri odeme (finance yetkisi) ---
// ---- Platform ayarlari (anahtar/deger) ----
function getSetting(key, def) {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return row ? row.value : def;
}
function setSetting(key, val) {
  db.prepare("INSERT INTO settings (key,value,updated_at) VALUES (?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')").run(key, String(val));
}
function autoRefundOn() { return getSetting('auto_refund', '0') === '1'; }

// =========================================================================
//  DONEMSEL MAHSUPLASMA (settlement) + FATURALANDIRMA
// =========================================================================
// Platformun izin verdigi kapatma gunleri (ayin gunleri, CSV). Varsayilan 1 ve 15.
function allowedSettlementDays() {
  return getSetting('allowed_settlement_days', '1,15').split(',').map(s => parseInt(s.trim(), 10)).filter(n => n >= 1 && n <= 31);
}
// Magazanin etkin gunleri: kendi sectikleri (bos ise tum izinli gunler)
function storeSettlementDays(store) {
  const own = (store.settlement_days || '').split(',').map(s => parseInt(s.trim(), 10)).filter(n => n >= 1 && n <= 31);
  const allowed = allowedSettlementDays();
  const eff = own.length ? own.filter(d => allowed.includes(d)) : allowed;
  return eff.length ? eff : allowed;
}
// Bugun bu magaza icin kapatma gunu mu (ve bugun henuz kapatilmadi mi)?
function settlementDueToday(store) {
  const today = new Date().getUTCDate();
  const days = storeSettlementDays(store);
  // Ay sonu kisaysa 29/30/31 secili gun bugune denk getirilir
  const dim = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 0)).getUTCDate();
  const match = days.includes(today) || (today === dim && days.some(d => d > dim));
  if (!match) return false;
  const done = db.prepare("SELECT 1 FROM settlements WHERE store_id=? AND date(period_end)=date('now') LIMIT 1").get(store.id);
  return !done;
}

// Fatura bildirim maili (magaza borclu)
function sendInvoiceEmail(invoiceId) {
  try {
    const inv = db.prepare(`SELECT i.*, s.name AS store_name, u.email AS owner_email
      FROM invoices i JOIN stores s ON s.id=i.store_id JOIN users u ON u.id=s.user_id WHERE i.id=?`).get(invoiceId);
    if (!inv) return;
    const body =
      '<p>Beste ' + H.esc(inv.store_name) + ',</p>' +
      '<p>Voor de afgelopen periode is je saldo negatief. Hierbij een factuur van <b>' + H.money(inv.amount_cents, inv.currency) + '</b> (factuur #' + inv.id + ').</p>' +
      '<p style="color:#71717a;font-size:13px">Dit bedrag (o.a. terugbetalingen die de verkopen oversteeg) wordt met je volgende uitbetalingen verrekend of apart gefactureerd.</p>';
    mailer.send({
      to: inv.owner_email,
      subject: config.brand.name + ' — Factuur #' + inv.id + ' (' + H.money(inv.amount_cents, inv.currency) + ')',
      html: mailer.layout('Nieuwe factuur', body),
      text: 'Factuur #' + inv.id + ': ' + H.money(inv.amount_cents, inv.currency) + ' te betalen.',
    }).catch(() => {});
  } catch (e) { console.log('[MAIL] sendInvoiceEmail hata:', e && e.message); }
}

// ÇEKIRDEK: bir magaza icin donemi kapat. Pozitif net -> payout; negatif -> fatura.
// payout_status ile tutarlidir (ayni seller_order iki kez sayilmaz). Manuel odeme de bunu kullanir.
function runSettlement(storeId) {
  const store = db.prepare('SELECT * FROM stores WHERE id=?').get(storeId);
  if (!store) return { ok: false, error: 'store' };
  const sos = db.prepare(`SELECT so.* FROM seller_orders so
    WHERE so.store_id=? AND so.payout_status='pending'
      AND so.order_id IN (SELECT id FROM orders WHERE status='odendi')`).all(storeId);
  const refunds = db.prepare(`SELECT id, refund_cents FROM returns
    WHERE store_id=? AND status='refunded' AND settled=0`).all(storeId);
  // Onaylanmis, henuz tahsil edilmemis reklam ucretleri (active/ended) -> magaza borcu
  const ads = db.prepare(`SELECT id, price_cents FROM ads
    WHERE store_id=? AND status IN ('active','ended') AND settled=0`).all(storeId);
  if (!sos.length && !refunds.length && !ads.length) return { ok: false, empty: true };
  let gross = 0, commission = 0;
  for (const so of sos) { gross += so.subtotal_cents; commission += so.commission_cents; }
  let refundsTot = 0;
  for (const r of refunds) refundsTot += r.refund_cents;
  let adsTot = 0;
  for (const a of ads) adsTot += a.price_cents;
  const net = (gross - commission) - refundsTot - adsTot;
  const type = net >= 0 ? 'payout' : 'invoice';
  const periodStart = getSetting('settle_last_' + storeId, store.created_at);
  const now = db.prepare("SELECT datetime('now') AS t").get().t;
  const info = db.prepare(`INSERT INTO settlements (store_id, period_start, period_end, gross_cents, commission_cents, refunds_cents, ads_cents, net_cents, type)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(storeId, periodStart, now, gross, commission, refundsTot, adsTot, net, type);
  const sid = Number(info.lastInsertRowid);
  const mSo = db.prepare("UPDATE seller_orders SET payout_status='paid', settlement_id=? WHERE id=?");
  for (const so of sos) mSo.run(sid, so.id);
  const mR = db.prepare('UPDATE returns SET settled=1, settlement_id=? WHERE id=?');
  for (const r of refunds) mR.run(sid, r.id);
  const mA = db.prepare('UPDATE ads SET settled=1, settlement_id=? WHERE id=?');
  for (const a of ads) mA.run(sid, a.id);
  setSetting('settle_last_' + storeId, now);
  if (type === 'payout') {
    if (net > 0) db.prepare('INSERT INTO payouts (store_id, amount_cents, currency, note) VALUES (?,?,?,?)').run(storeId, net, 'EUR', 'settlement #' + sid);
  } else {
    const inv = db.prepare("INSERT INTO invoices (store_id, settlement_id, amount_cents, currency, status) VALUES (?,?,?,?,'open')").run(storeId, sid, -net, 'EUR');
    sendInvoiceEmail(Number(inv.lastInsertRowid));
  }
  return { ok: true, type, net, settlementId: sid, gross, commission, refunds: refundsTot, ads: adsTot };
}

// ---- Ortak geri odeme (refund) islemi: hem admin hem satici-auto yolu kullanir ----
// Gercek saglayici varsa API ile; simulasyon/desteklenmiyorsa manuel isaretle.
async function performRefund(r, amountCents, note) {
  const so = db.prepare('SELECT * FROM seller_orders WHERE id=?').get(r.seller_order_id);
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(r.order_id);
  let amount = Math.min(Math.max(1, amountCents || so.subtotal_cents), so.subtotal_cents);
  const isFull = amount >= so.subtotal_cents;
  let refundRef = 'manual';
  if (order && order.payment_ref && (order.payment_method === 'mollie' || order.payment_method === 'stripe')) {
    const res = await payment.refund({ provider: order.payment_method, ref: order.payment_ref, amountCents: amount, currency: so.currency });
    if (res.ok) { refundRef = res.refundRef || 'ok'; }
    else if (!res.unsupported) { return { ok: false, error: res.error }; }
  }
  db.prepare("UPDATE returns SET status='refunded', refund_cents=?, refund_ref=?, admin_note=CASE WHEN ?='' THEN admin_note ELSE ? END, updated_at=datetime('now') WHERE id=?")
    .run(amount, refundRef, (note || '').toString().slice(0, 200), (note || '').toString().slice(0, 200), r.id);
  db.prepare("UPDATE seller_orders SET return_status='refunded' WHERE id=?").run(r.seller_order_id);
  // Stok sadece TAM iadede geri yuklenir (kismi iade: urun musteride kalir)
  if (isFull) {
    const inc = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
    db.prepare('SELECT product_id, qty FROM order_items WHERE seller_order_id=?').all(r.seller_order_id)
      .forEach(it => { if (it.product_id) inc.run(it.qty, it.product_id); });
  }
  sendRefundEmail(r.id, amount, so.currency);
  return { ok: true, amount, isFull, refundRef, currency: so.currency };
}

add('GET', '/admin/returns', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  const rows = db.prepare(`
    SELECT r.*, s.name AS store_name, u.email AS buyer_email,
      o.payment_method, o.payment_ref, so.subtotal_cents, so.currency AS so_currency
    FROM returns r
    JOIN stores s ON s.id = r.store_id
    JOIN users u ON u.id = r.buyer_id
    JOIN orders o ON o.id = r.order_id
    JOIN seller_orders so ON so.id = r.seller_order_id
    ORDER BY CASE r.status WHEN 'approved' THEN 0 WHEN 'requested' THEN 1 WHEN 'disputed' THEN 2 ELSE 3 END, r.created_at DESC`).all();
  ctx.title = 'Iadeler';
  ctx.send(pages.adminReturns(ctx, { rows, autoRefund: autoRefundOn() }));
});

// Admin: otomatik iade (auto-refund) anahtarini ac/kapat
add('POST', '/admin/returns/auto-refund', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  setSetting('auto_refund', ctx.body.enabled === '1' ? '1' : '0');
  ctx.flashMsg(ctx.t(autoRefundOn() ? 'rt_auto_on_msg' : 'rt_auto_off_msg'));
  ctx.redirect('/admin/returns');
});

// Admin geri odeme: 'requested' (dogrudan) veya 'approved' (satici saglam teslim aldi, admin onayi) uzerinden
add('POST', '/admin/returns/:id/refund', async (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  const r = db.prepare('SELECT * FROM returns WHERE id=?').get(ctx.params.id);
  if (!r || !['requested', 'approved'].includes(r.status)) { ctx.flashMsg(ctx.t('fl_ret_notfound')); return ctx.redirect('/admin/returns'); }
  const so = db.prepare('SELECT * FROM seller_orders WHERE id=?').get(r.seller_order_id);
  let amount = so.subtotal_cents;
  const raw = String(ctx.body.amount || '').replace(',', '.').trim();
  if (raw) {
    const cents = Math.round(parseFloat(raw) * 100);
    if (isFinite(cents) && cents > 0) amount = Math.min(cents, so.subtotal_cents);
  }
  const res = await performRefund(r, amount, ctx.body.note);
  if (!res.ok) { ctx.flashMsg(ctx.t('fl_ret_refund_fail') + (res.error ? ' (' + res.error + ')' : '')); return ctx.redirect('/admin/returns'); }
  ctx.flashMsg(ctx.t('fl_ret_refunded') + ' ' + H.money(res.amount, res.currency) + (res.isFull ? '' : ' (' + ctx.t('rt_partial') + ')') + (res.refundRef === 'manual' ? ' (' + ctx.t('fl_ret_manual') + ')' : ''));
  ctx.redirect('/admin/returns');
});

add('POST', '/admin/returns/:id/reject', (ctx) => {
  if (!requirePerm(ctx, 'finance')) return;
  const r = db.prepare('SELECT * FROM returns WHERE id=?').get(ctx.params.id);
  if (!r || !['requested', 'approved', 'disputed'].includes(r.status)) { ctx.flashMsg(ctx.t('fl_ret_notfound')); return ctx.redirect('/admin/returns'); }
  db.prepare("UPDATE returns SET status='rejected', admin_note=?, updated_at=datetime('now') WHERE id=?")
    .run((ctx.body.note || '').toString().slice(0, 200), r.id);
  db.prepare("UPDATE seller_orders SET return_status='rejected' WHERE id=?").run(r.seller_order_id);
  ctx.flashMsg(ctx.t('fl_ret_rejected'));
  ctx.redirect('/admin/returns');
});

// Yorum moderasyonu: admin uygunsuz yorumu siler (support yetkisi)
add('POST', '/admin/reviews/:id/delete', (ctx) => {
  if (!requirePerm(ctx, 'support')) return;
  const rev = db.prepare('SELECT product_id FROM reviews WHERE id=?').get(ctx.params.id);
  db.prepare('DELETE FROM reviews WHERE id=?').run(ctx.params.id);
  ctx.flashMsg(ctx.t('fl_review_deleted'));
  const pid = (ctx.body.product_id || (rev && rev.product_id) || '').toString().replace(/[^0-9]/g, '');
  ctx.redirect(pid ? '/product/' + pid : '/');
});

// --- Admin siparis yonetimi (support yetkisi) ---
add('GET', '/admin/orders', (ctx) => {
  if (!requirePerm(ctx, 'support')) return;
  const status = ['odendi', 'pending', 'iptal'].includes(ctx.query.status) ? ctx.query.status : '';
  const q = (ctx.query.q || '').trim().slice(0, 100);
  let sql = `SELECT o.*, u.email AS buyer_email, u.name AS buyer_name,
      (SELECT COUNT(*) FROM seller_orders so WHERE so.order_id=o.id) AS seller_count
    FROM orders o JOIN users u ON u.id=o.buyer_id WHERE 1=1`;
  const args = [];
  if (status) { sql += ' AND o.status=?'; args.push(status); }
  if (q) { sql += ' AND (u.email LIKE ? OR u.name LIKE ? OR o.id=?)'; args.push('%' + q + '%', '%' + q + '%', /^\d+$/.test(q) ? Number(q) : -1); }
  sql += ' ORDER BY o.created_at DESC LIMIT 200';
  const orders = db.prepare(sql).all(...args);
  const counts = {
    all: db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,
    odendi: db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status='odendi'").get().n,
    pending: db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status='pending'").get().n,
    iptal: db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status='iptal'").get().n,
  };
  ctx.title = 'Siparisler';
  ctx.send(pages.adminOrders(ctx, { orders, status, q, counts }));
});

// Siparisleri CSV olarak indir (muhasebe). Excel icin UTF-8 BOM.
add('GET', '/admin/orders.csv', (ctx) => {
  if (!requirePerm(ctx, 'support')) return;
  const rows = db.prepare(`SELECT o.id, o.created_at, o.status, o.payment_method, o.payment_ref,
      o.total_cents, o.discount_cents, o.currency, u.email, u.name
    FROM orders o JOIN users u ON u.id=o.buyer_id ORDER BY o.created_at DESC LIMIT 5000`).all();
  const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = [['id', 'datum', 'status', 'betaalmethode', 'referentie', 'totaal', 'korting', 'valuta', 'email', 'naam'].join(',')];
  rows.forEach(r => lines.push([
    r.id, (r.created_at || '').slice(0, 16), r.status, r.payment_method, r.payment_ref,
    (r.total_cents / 100).toFixed(2), ((r.discount_cents || 0) / 100).toFixed(2), r.currency, r.email, r.name,
  ].map(cell).join(',')));
  const csv = '﻿' + lines.join('\r\n');
  ctx.res.writeHead(200, Object.assign({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="mooz-bestellingen.csv"',
  }, SEC_HEADERS));
  ctx.res.end(csv);
});

add('POST', '/admin/staff/:id/delete', (ctx) => {
  if (!requirePerm(ctx, 'staff')) return;
  const target = db.prepare("SELECT id,email FROM users WHERE id=? AND role='admin'").get(ctx.params.id);
  if (!target) { ctx.flashMsg(ctx.t('fl_staff_notfound')); return ctx.redirect('/admin/staff'); }
  if (target.email === 'admin@mooz.store') { ctx.flashMsg(ctx.t('fl_owner_del_locked')); return ctx.redirect('/admin/staff'); }
  if (target.id === ctx.user.id) { ctx.flashMsg(ctx.t('fl_self_del')); return ctx.redirect('/admin/staff'); }
  db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
  ctx.flashMsg(ctx.t('fl_staff_deleted') + ': ' + target.email);
  ctx.redirect('/admin/staff');
});

// --- Hukuki sayfalar (Sartlar / Gizlilik / Cerez) ---
add('GET', '/legal/:slug', (ctx) => {
  const doc = legal.page(ctx.params.slug, ctx.lang);
  if (!doc) { ctx.title = 'Bulunamadi'; return ctx.send(pages.notFound(ctx), 404); }
  ctx.title = doc.title;
  ctx.send(pages.legalPage(ctx, { doc }));
});

// Icerik sayfalari (temiz URL): /about /contact /faq
['about', 'contact', 'faq'].forEach(slug => {
  add('GET', '/' + slug, (ctx) => {
    const doc = legal.page(slug, ctx.lang);
    if (!doc) { ctx.title = 'Bulunamadi'; return ctx.send(pages.notFound(ctx), 404); }
    ctx.title = doc.title;
    ctx.send(pages.legalPage(ctx, { doc }));
  });
});

// --- SEO: robots.txt + sitemap.xml ---
add('GET', '/robots.txt', (ctx) => {
  const base = baseUrl(ctx.req);
  ctx.res.writeHead(200, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, SEC_HEADERS));
  ctx.res.end('User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /seller\nDisallow: /cart\nDisallow: /checkout\nDisallow: /orders\nSitemap: ' + base + '/sitemap.xml\n');
});

add('GET', '/sitemap.xml', (ctx) => {
  const base = baseUrl(ctx.req);
  const urls = ['/', '/about', '/faq', '/contact', '/legal/terms', '/legal/privacy', '/legal/cookies'];
  db.prepare("SELECT p.id FROM products p JOIN stores s ON s.id=p.store_id AND s.status='active'").all().forEach(p => urls.push('/product/' + p.id));
  db.prepare("SELECT slug FROM stores WHERE status='active'").all().forEach(s => urls.push('/store/' + s.slug));
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(u => '  <url><loc>' + H.esc(base + u) + '</loc></url>').join('\n') + '\n</urlset>\n';
  ctx.res.writeHead(200, Object.assign({ 'Content-Type': 'application/xml; charset=utf-8' }, SEC_HEADERS));
  ctx.res.end(xml);
});

// =========================================================================
//  SEPET & SIPARIS
// =========================================================================
add('POST', '/cart/add', (ctx) => {
  if (!requireLogin(ctx)) return;
  const pid = ctx.body.product_id;
  const prod = db.prepare(`SELECT p.id, p.stock,
      (SELECT ship_countries FROM offers o WHERE o.product_id=p.id ORDER BY o.id LIMIT 1) AS ship_countries
    FROM products p JOIN stores s ON s.id=p.store_id AND s.status='active' WHERE p.id=?`).get(pid);
  if (!prod) { ctx.flashMsg(ctx.t('fl_product_notfound')); return ctx.redirect('/'); }
  if (!offerOpenToCountry(prod.ship_countries, ctx.country)) { ctx.flashMsg(ctx.t('bb_country_unavailable')); return ctx.redirect('/'); }
  if (prod.stock <= 0) { ctx.flashMsg(ctx.t('fl_out_of_stock')); return ctx.redirect('/product/' + pid); }
  db.prepare(`INSERT INTO cart_items (user_id, product_id, qty) VALUES (?,?,1)
    ON CONFLICT(user_id, product_id) DO UPDATE SET qty = qty + 1`).run(ctx.user.id, pid);
  ctx.flashMsg(ctx.t('fl_cart_added'));
  ctx.redirect('/cart');
});

add('GET', '/cart', (ctx) => {
  if (!requireLogin(ctx)) return;
  ctx.title = 'Sepetim';
  ctx.send(pages.cart(ctx, { rows: cartRows(ctx.user.id), coupon: getCoupon(ctx.couponCode) }));
});

add('POST', '/cart/update', (ctx) => {
  if (!requireLogin(ctx)) return;
  const qty = parseInt(ctx.body.qty) || 0;
  if (qty <= 0) db.prepare('DELETE FROM cart_items WHERE user_id=? AND product_id=?').run(ctx.user.id, ctx.body.product_id);
  else db.prepare('UPDATE cart_items SET qty=? WHERE user_id=? AND product_id=?').run(qty, ctx.user.id, ctx.body.product_id);
  ctx.redirect('/cart');
});

add('POST', '/cart/remove', (ctx) => {
  if (!requireLogin(ctx)) return;
  db.prepare('DELETE FROM cart_items WHERE user_id=? AND product_id=?').run(ctx.user.id, ctx.body.product_id);
  ctx.redirect('/cart');
});

add('POST', '/cart/coupon', (ctx) => {
  if (!requireLogin(ctx)) return;
  // Kupon kodu kaba kuvvetle denenmesin
  if (!rateOk('coupon:' + clientIp(ctx.req), 15, 600000)) { ctx.flashMsg(ctx.t('fl_too_many')); return ctx.redirect('/cart'); }
  const code = String(ctx.body.code || '').trim().toUpperCase().slice(0, 20);
  const c = getCoupon(code);
  if (!c) { ctx.flashMsg(ctx.t('fl_coupon_invalid')); ctx.setCookie('mooz_coupon=; Path=/; Max-Age=0'); }
  else { ctx.setCookie('mooz_coupon=' + encodeURIComponent(code) + '; Path=/; Max-Age=86400'); ctx.flashMsg(ctx.t('fl_coupon_applied') + ' %' + c.percent + ' ' + ctx.t('cp_off')); }
  ctx.redirect('/cart');
});

add('POST', '/cart/coupon/remove', (ctx) => {
  if (!requireLogin(ctx)) return;
  ctx.setCookie('mooz_coupon=; Path=/; Max-Age=0');
  ctx.flashMsg(ctx.t('fl_coupon_removed'));
  ctx.redirect('/cart');
});

add('GET', '/checkout', (ctx) => {
  if (!requireLogin(ctx)) return;
  const rows = cartRows(ctx.user.id);
  if (!rows.length) { ctx.flashMsg(ctx.t('fl_cart_empty')); return ctx.redirect('/cart'); }
  if (rows.some(r => !offerOpenToCountry(r.ship_countries, ctx.country))) {
    ctx.flashMsg(ctx.t('bb_country_unavailable'));
    return ctx.redirect('/cart');
  }
  // 2+ aktif saglayici varsa musteri checkout'ta secer
  const providers = payment.activeProvidersFor(rows[0].currency);
  ctx.title = 'Odeme';
  ctx.send(pages.checkout(ctx, { rows, coupon: getCoupon(ctx.couponCode), providers }));
});

// Siparisi "rezerve et": satici siparisleri + kalemler olustur, stok dus,
// kupon say, sepeti temizle. (Siparis satiri onceden olusturulmus olmali.)
function fulfillOrder(orderId, { usable, percent, coupon, userId }) {
  const byStore = {};
  usable.forEach(r => { (byStore[r.store_id] = byStore[r.store_id] || []).push(r); });
  const insSO = db.prepare('INSERT INTO seller_orders (order_id,store_id,subtotal_cents,commission_cents,currency,status) VALUES (?,?,?,?,?,?)');
  const insOI = db.prepare('INSERT INTO order_items (seller_order_id,product_id,name,price_cents,currency,qty) VALUES (?,?,?,?,?,?)');
  const decStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
  Object.keys(byStore).forEach(storeId => {
    const items = byStore[storeId];
    const gross = items.reduce((s, it) => s + it.price_cents * it.qty, 0);
    const subtotal = Math.round(gross * (100 - percent) / 100);
    const commission = Math.round(subtotal * config.commissionRate);
    const soId = Number(insSO.run(orderId, storeId, subtotal, commission, items[0].currency, 'hazirlaniyor').lastInsertRowid);
    items.forEach(it => { insOI.run(soId, it.id, it.name, it.price_cents, it.currency, it.qty); decStock.run(it.qty, it.id); });
  });
  if (coupon) db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?').run(coupon.id);
  db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(userId);
}

// Siparis odendiginde alici + saticilara e-posta gonder (fire-and-forget).
// Anahtar yoksa log modunda calisir; her ihtimalde siparis akisini bozmaz.
function sendOrderEmails(orderId) {
  try {
    const o = db.prepare('SELECT o.*, u.email AS buyer_email, u.name AS buyer_name FROM orders o JOIN users u ON u.id = o.buyer_id WHERE o.id = ?').get(orderId);
    if (!o) return;
    const sos = db.prepare(
      'SELECT so.*, s.name AS store_name, u.email AS seller_email FROM seller_orders so ' +
      'JOIN stores s ON s.id = so.store_id JOIN users u ON u.id = s.user_id WHERE so.order_id = ?'
    ).all(orderId);

    const row = (it) => '<tr><td style="padding:4px 0">' + H.esc(it.name) + ' &times; ' + it.qty +
      '</td><td style="padding:4px 0;text-align:right">' + H.money(it.price_cents * it.qty, it.currency) + '</td></tr>';
    const addr = H.esc(o.address || '-');

    // 1) Alici onay e-postasi (tum siparis)
    const allItems = [];
    sos.forEach(so => { db.prepare('SELECT * FROM order_items WHERE seller_order_id = ?').all(so.id).forEach(it => allItems.push(it)); });
    const buyerBody =
      '<p>Bedankt voor je bestelling bij ' + config.brand.name + '!</p>' +
      '<p><b>Bestelling #' + o.id + '</b></p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:14px">' + allItems.map(row).join('') + '</table>' +
      '<hr style="border:none;border-top:1px solid #e4e4e7;margin:12px 0">' +
      '<p style="text-align:right"><b>Totaal: ' + H.money(o.total_cents, o.currency) + '</b></p>' +
      '<p style="color:#71717a;font-size:13px">Leveradres: ' + addr + '</p>';
    mailer.send({
      to: o.buyer_email,
      subject: config.brand.name + ' — Bevestiging bestelling #' + o.id,
      html: mailer.layout('Bestelling #' + o.id + ' bevestigd', buyerBody),
      text: 'Bedankt voor je bestelling #' + o.id + ' bij ' + config.brand.name + '. Totaal: ' + H.money(o.total_cents, o.currency) + '.',
    }).catch(() => {});

    // 2) Satici bildirimi (her magaza kendi kalemleri)
    sos.forEach(so => {
      const items = db.prepare('SELECT * FROM order_items WHERE seller_order_id = ?').all(so.id);
      const sellerBody =
        '<p>Je hebt een nieuwe bestelling ontvangen voor <b>' + H.esc(so.store_name) + '</b>.</p>' +
        '<p><b>Bestelling #' + o.id + '</b></p>' +
        '<table style="width:100%;border-collapse:collapse;font-size:14px">' + items.map(row).join('') + '</table>' +
        '<hr style="border:none;border-top:1px solid #e4e4e7;margin:12px 0">' +
        '<p style="text-align:right"><b>Subtotaal: ' + H.money(so.subtotal_cents, so.currency) + '</b></p>' +
        '<p style="color:#71717a;font-size:13px">Leveradres: ' + addr + '</p>' +
        '<p style="color:#71717a;font-size:13px">Log in op je verkooppaneel om de bestelling te verwerken.</p>';
      mailer.send({
        to: so.seller_email,
        subject: config.brand.name + ' — Nieuwe bestelling #' + o.id,
        html: mailer.layout('Nieuwe bestelling #' + o.id, sellerBody),
        text: 'Nieuwe bestelling #' + o.id + ' voor ' + so.store_name + '. Subtotaal: ' + H.money(so.subtotal_cents, so.currency) + '.',
      }).catch(() => {});
    });
  } catch (e) {
    console.log('[MAIL] sendOrderEmails hata:', e && e.message);
  }
}

// Iade onaylaninca aliciya geri odeme bilgilendirme maili (fire-and-forget)
function sendRefundEmail(returnId, amountCents, currency) {
  try {
    const r = db.prepare(`SELECT r.order_id, u.email AS buyer_email FROM returns r JOIN users u ON u.id=r.buyer_id WHERE r.id=?`).get(returnId);
    if (!r) return;
    const body =
      '<p>Je retour voor bestelling #' + r.order_id + ' is goedgekeurd.</p>' +
      '<p><b>Terugbetaald: ' + H.money(amountCents, currency) + '</b></p>' +
      '<p style="color:#71717a;font-size:13px">De terugbetaling verschijnt binnen enkele dagen op je rekening of kaart.</p>';
    mailer.send({
      to: r.buyer_email,
      subject: config.brand.name + ' — Terugbetaling bestelling #' + r.order_id,
      html: mailer.layout('Terugbetaling verwerkt', body),
      text: 'Je retour voor bestelling #' + r.order_id + ' is goedgekeurd. Terugbetaald: ' + H.money(amountCents, currency) + '.',
    }).catch(() => {});
  } catch (e) { console.log('[MAIL] sendRefundEmail hata:', e && e.message); }
}

// Satici "kargoya verildi" yapinca aliciya bildirim maili (fire-and-forget)
function sendShippedEmail(sellerOrderId) {
  try {
    const so = db.prepare(`SELECT so.order_id, so.carrier, so.tracking_no, s.name AS store_name, u.email AS buyer_email
      FROM seller_orders so JOIN orders o ON o.id=so.order_id JOIN users u ON u.id=o.buyer_id
      JOIN stores s ON s.id=so.store_id WHERE so.id=?`).get(sellerOrderId);
    if (!so) return;
    const track = so.tracking_no
      ? '<p>' + shipping.carrierLabel(so.carrier) + ' · <b>' + H.esc(so.tracking_no) + '</b></p>'
      : '';
    const body =
      '<p>Goed nieuws! Je bestelling #' + so.order_id + ' van <b>' + H.esc(so.store_name) + '</b> is verzonden.</p>' +
      track +
      '<p style="color:#71717a;font-size:13px">Je kunt de levering volgen bij de vervoerder.</p>';
    mailer.send({
      to: so.buyer_email,
      subject: config.brand.name + ' — Bestelling #' + so.order_id + ' verzonden',
      html: mailer.layout('Je bestelling is onderweg', body),
      text: 'Je bestelling #' + so.order_id + ' van ' + so.store_name + ' is verzonden.' + (so.tracking_no ? ' Tracking: ' + so.tracking_no : ''),
    }).catch(() => {});
  } catch (e) { console.log('[MAIL] sendShippedEmail hata:', e && e.message); }
}

add('POST', '/checkout', async (ctx) => {
  if (!requireLogin(ctx)) return;
  const rows = cartRows(ctx.user.id);
  if (!rows.length) { ctx.flashMsg(ctx.t('fl_cart_empty')); return ctx.redirect('/cart'); }
  const shipCountry = config.shipCountryOptions.includes(ctx.body.country) ? ctx.body.country : '';
  if (!shipCountry || rows.some(r => !offerOpenToCountry(r.ship_countries, shipCountry))) {
    ctx.flashMsg(ctx.t('bb_country_unavailable'));
    return ctx.redirect('/cart');
  }
  if (!rateOk('checkout:' + clientIp(ctx.req), 20, 600000)) { ctx.flashMsg(ctx.t('fl_too_many')); return ctx.redirect('/cart'); }
  if (!ctx.body.terms) { ctx.flashMsg(ctx.t('fl_terms_required')); return ctx.redirect('/checkout'); }
  const b = ctx.body;
  const address = [b.name, b.address, ((b.zip || '') + ' ' + (b.city || '')).trim(), b.country].filter(x => x && x.trim()).join(', ');

  // Stok kontrolu: alinabilecek adet = min(sepet, stok)
  const usable = [];
  rows.forEach(r => {
    const qty = Math.min(r.qty, r.stock);
    if (qty > 0) usable.push({ ...r, qty });
  });
  if (!usable.length) { ctx.flashMsg(ctx.t('fl_cart_sold_out')); return ctx.redirect('/cart'); }

  const orderCurrency = usable[0].currency;
  const grossTotal = usable.reduce((s, it) => s + it.price_cents * it.qty, 0);
  const coupon = getCoupon(ctx.couponCode);
  const percent = coupon ? coupon.percent : 0;
  const orderTotal = Math.round(grossTotal * (100 - percent) / 100);
  const discountCents = grossTotal - orderTotal;

  // Aktif saglayicilar: 0 -> simulasyon, 1 -> direkt, 2+ -> musteri secer
  const providers = payment.activeProvidersFor(orderCurrency);
  let prov = null;
  if (providers.length === 1) {
    prov = providers[0];
  } else if (providers.length > 1) {
    prov = providers.find(c => c.provider === ctx.body.provider) || null;
    if (!prov) { ctx.flashMsg(ctx.t('fl_pay_choose')); return ctx.redirect('/checkout'); }
  }

  // --- SIMULASYON (aktif saglayici yok) ---
  if (!prov) {
    const info = db.prepare('INSERT INTO orders (buyer_id,total_cents,currency,status,address,payment_method,payment_ref,discount_cents,coupon_code) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(ctx.user.id, orderTotal, orderCurrency, 'odendi', address, 'simulation', payment.simRef(), discountCents, coupon ? coupon.code : '');
    const orderId = Number(info.lastInsertRowid);
    fulfillOrder(orderId, { usable, percent, coupon, userId: ctx.user.id });
    sendOrderEmails(orderId);
    ctx.setCookie('mooz_coupon=; Path=/; Max-Age=0');
    ctx.flashMsg(ctx.t('fl_order_placed') + ' (' + ctx.t('fl_simulation') + ')');
    return ctx.redirect('/orders/' + orderId);
  }

  // --- GERCEK SAGLAYICI (Mollie/Stripe) ---
  // 1) Once "beklemede" siparis satiri olustur (id lazim), henuz stok dusme
  const info = db.prepare('INSERT INTO orders (buyer_id,total_cents,currency,status,address,payment_method,payment_ref,discount_cents,coupon_code) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(ctx.user.id, orderTotal, orderCurrency, 'pending', address, prov.provider, '', discountCents, coupon ? coupon.code : '');
  const orderId = Number(info.lastInsertRowid);

  // 2) Saglayicida odeme oturumu ac
  const base = baseUrl(ctx.req);
  const r = await payment.createPayment({
    orderId, amountCents: orderTotal, currency: orderCurrency,
    description: config.brand.name + ' #' + orderId,
    returnUrl: base + '/payment/return?order=' + orderId,
    webhookUrl: base + '/payment/webhook/' + prov.provider,
  });

  if (!r.ok || !r.checkoutUrl) {
    db.prepare('DELETE FROM orders WHERE id = ?').run(orderId); // sepet/stok korunur
    ctx.flashMsg(ctx.t('fl_pay_fail') + (r.error ? ' (' + r.error + ')' : ''));
    return ctx.redirect('/checkout');
  }

  // 3) Odeme ok -> rezerve et, referansi kaydet, kullaniciyi odeme sayfasina yonlendir
  db.prepare('UPDATE orders SET payment_ref = ? WHERE id = ?').run(r.providerRef, orderId);
  fulfillOrder(orderId, { usable, percent, coupon, userId: ctx.user.id });
  ctx.setCookie('mooz_coupon=; Path=/; Max-Age=0');
  ctx.redirect(r.checkoutUrl);
});

// Siparisi "odendi" yap (beklemedeyse). Idempotent.
function markOrderPaid(orderId) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!o || o.status !== 'pending') return false;
  db.prepare("UPDATE orders SET status = 'odendi' WHERE id = ?").run(orderId);
  sendOrderEmails(orderId);
  return true;
}
// Siparisi iptal et + stok iade (beklemedeyse). Idempotent.
function cancelOrder(orderId) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!o || o.status !== 'pending') return false;
  const items = db.prepare('SELECT oi.product_id, oi.qty FROM order_items oi JOIN seller_orders so ON so.id = oi.seller_order_id WHERE so.order_id = ?').all(orderId);
  const inc = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
  items.forEach(it => { if (it.product_id) inc.run(it.qty, it.product_id); });
  db.prepare("UPDATE orders SET status = 'iptal' WHERE id = ?").run(orderId);
  return true;
}

// Saglayicidan durum sorgulayip siparisi sonlandir -> 'paid'|'failed'|'pending'
async function reconcileOrder(order) {
  if (!order || order.status !== 'pending') return order ? order.status : 'unknown';
  const st = await payment.checkStatus(order.payment_method, order.payment_ref);
  if (st === 'paid') { markOrderPaid(order.id); return 'paid'; }
  if (st === 'failed') { cancelOrder(order.id); return 'failed'; }
  return 'pending';
}

// Odeme donus sayfasi (kullanici saglayicidan geri doner)
add('GET', '/payment/return', async (ctx) => {
  if (!requireLogin(ctx)) return;
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(ctx.query.order);
  if (!order || order.buyer_id !== ctx.user.id) { ctx.title = 'Bulunamadi'; return ctx.send(pages.notFound(ctx), 404); }
  const result = await reconcileOrder(order);
  const provLabel = (payment.PROVIDERS[order.payment_method] && payment.PROVIDERS[order.payment_method].label) || order.payment_method;
  if (result === 'paid') ctx.flashMsg(ctx.t('fl_order_placed') + ' ' + provLabel);
  else if (result === 'failed') ctx.flashMsg(ctx.t('fl_pay_fail'));
  ctx.redirect('/orders/' + order.id);
});

// Saglayici webhook'u (odeme sonucunu dogrular). Kimlik: saglayici API'sinden teyit.
add('POST', '/payment/webhook/:provider', async (ctx) => {
  const provider = ctx.params.provider;
  let ref = '';
  if (provider === 'mollie') {
    ref = (ctx.body && ctx.body.id) || '';
  } else if (provider === 'stripe') {
    try { const ev = JSON.parse(ctx.rawBody || '{}'); ref = ev.data && ev.data.object && ev.data.object.id; } catch (_) { ref = ''; }
  }
  if (ref) {
    const order = db.prepare('SELECT * FROM orders WHERE payment_ref = ? AND payment_method = ?').get(ref, provider);
    if (order) await reconcileOrder(order);
  }
  ctx.res.writeHead(200, { 'Content-Type': 'text/plain' });
  ctx.res.end('ok');
});

add('GET', '/orders', (ctx) => {
  if (!requireLogin(ctx)) return;
  const orders = db.prepare('SELECT * FROM orders WHERE buyer_id=? ORDER BY created_at DESC').all(ctx.user.id);
  ctx.title = 'Siparislerim';
  ctx.send(pages.orders(ctx, { orders }));
});

add('GET', '/orders/:id', (ctx) => {
  if (!requireLogin(ctx)) return;
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(ctx.params.id);
  if (!order || (order.buyer_id !== ctx.user.id && ctx.user.role !== 'admin')) {
    ctx.title = 'Bulunamadi'; return ctx.send(pages.notFound(ctx), 404);
  }
  const sellerOrders = db.prepare(`SELECT so.*, s.name AS store_name, s.slug AS store_slug
    FROM seller_orders so JOIN stores s ON s.id=so.store_id WHERE so.order_id=?`).all(order.id);
  sellerOrders.forEach(so => {
    so.items = db.prepare('SELECT * FROM order_items WHERE seller_order_id=?').all(so.id);
    so.canReturn = returnEligible(order, so);
    so.returnRow = db.prepare('SELECT * FROM returns WHERE seller_order_id=? ORDER BY id DESC LIMIT 1').get(so.id);
  });
  ctx.title = 'Siparis #' + order.id;
  ctx.send(pages.orderDetail(ctx, { order, sellerOrders }));
});

// Iade politikasi: alinmis (odendi) + 14 gun icinde + daha once talep edilmemis
const RETURN_DAYS = 14;
function returnEligible(order, so) {
  if (!order || order.status !== 'odendi') return false;
  if (!so || (so.return_status && so.return_status !== 'none')) return false;
  const ms = new Date(String(order.created_at || '').replace(' ', 'T') + 'Z').getTime();
  if (!ms) return true;
  return (Date.now() - ms) / 86400000 <= RETURN_DAYS;
}

// Alici: bir satici-siparisi icin iade talebi olustur
add('POST', '/returns', (ctx) => {
  if (!requireLogin(ctx)) return;
  const so = db.prepare(`SELECT so.*, o.buyer_id, o.status AS order_status, o.created_at AS order_date
    FROM seller_orders so JOIN orders o ON o.id = so.order_id WHERE so.id = ?`).get(ctx.body.seller_order_id);
  if (!so || so.buyer_id !== ctx.user.id) { ctx.flashMsg(ctx.t('fl_order_notfound')); return ctx.redirect('/orders'); }
  const order = { status: so.order_status, created_at: so.order_date };
  if (!returnEligible(order, so)) { ctx.flashMsg(ctx.t('fl_ret_ineligible')); return ctx.redirect('/orders/' + so.order_id); }
  const reason = (ctx.body.reason || '').toString().slice(0, 500);
  db.prepare("INSERT INTO returns (seller_order_id,order_id,buyer_id,store_id,reason,status) VALUES (?,?,?,?,?,'requested')")
    .run(so.id, so.order_id, ctx.user.id, so.store_id, reason);
  db.prepare("UPDATE seller_orders SET return_status='requested' WHERE id=?").run(so.id);
  ctx.flashMsg(ctx.t('fl_ret_created'));
  ctx.redirect('/orders/' + so.order_id);
});

// =========================================================================
//  MAGAZA-ODAKLI IADE  (satici yonetir, platform hakem + para)
// =========================================================================
// Iadeyi yukle + satici sahipligini dogrula
function loadSellerReturn(ctx, id) {
  if (!ctx.myStore) { ctx.flashMsg(ctx.t('fl_store_notfound')); ctx.redirect('/seller'); return null; }
  const r = db.prepare('SELECT * FROM returns WHERE id=?').get(id);
  if (!r || r.store_id !== ctx.myStore.id) { ctx.flashMsg(ctx.t('fl_ret_notfound')); ctx.redirect('/seller/returns'); return null; }
  return r;
}

// Satici: magazasina gelen iade talepleri
add('GET', '/seller/returns', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  if (!ctx.myStore) { ctx.flashMsg(ctx.t('fl_store_notfound')); return ctx.redirect('/seller'); }
  const rows = db.prepare(`SELECT r.*, u.name AS buyer_name, so.subtotal_cents, so.currency AS so_currency
    FROM returns r JOIN users u ON u.id = r.buyer_id JOIN seller_orders so ON so.id = r.seller_order_id
    WHERE r.store_id = ?
    ORDER BY CASE r.status WHEN 'requested' THEN 0 WHEN 'accepted' THEN 1 ELSE 2 END, r.created_at DESC`).all(ctx.myStore.id);
  ctx.title = ctx.t('rt_title');
  ctx.send(pages.sellerReturns(ctx, { rows, autoRefund: autoRefundOn() }));
});

// Satici: talebi kabul et -> iade adresi + takip no ver (manuel)
add('POST', '/seller/returns/:id/accept', (ctx) => {
  const r = loadSellerReturn(ctx, ctx.params.id); if (!r) return;
  if (r.status !== 'requested') { ctx.flashMsg(ctx.t('fl_ret_notfound')); return ctx.redirect('/seller/returns'); }
  const addr = (ctx.body.return_address || '').toString().trim().slice(0, 300);
  if (!addr) { ctx.flashMsg(ctx.t('rt_fl_need_addr')); return ctx.redirect('/seller/returns'); }
  db.prepare("UPDATE returns SET status='accepted', return_address=?, return_carrier=?, return_tracking=?, updated_at=datetime('now') WHERE id=?")
    .run(addr, (ctx.body.return_carrier || '').toString().slice(0, 60), (ctx.body.return_tracking || '').toString().slice(0, 100), r.id);
  db.prepare("UPDATE seller_orders SET return_status='accepted' WHERE id=?").run(r.seller_order_id);
  ctx.flashMsg(ctx.t('rt_fl_accepted'));
  ctx.redirect('/seller/returns');
});

// Satici: talebi reddet (14 gun cayma hakki disi / istisna; sebep zorunlu)
add('POST', '/seller/returns/:id/reject', (ctx) => {
  const r = loadSellerReturn(ctx, ctx.params.id); if (!r) return;
  if (!['requested', 'accepted'].includes(r.status)) { ctx.flashMsg(ctx.t('fl_ret_notfound')); return ctx.redirect('/seller/returns'); }
  const note = (ctx.body.seller_note || '').toString().trim().slice(0, 300);
  if (!note) { ctx.flashMsg(ctx.t('rt_fl_need_reason')); return ctx.redirect('/seller/returns'); }
  db.prepare("UPDATE returns SET status='rejected', seller_note=?, updated_at=datetime('now') WHERE id=?").run(note, r.id);
  db.prepare("UPDATE seller_orders SET return_status='rejected' WHERE id=?").run(r.seller_order_id);
  ctx.flashMsg(ctx.t('fl_ret_rejected'));
  ctx.redirect('/seller/returns');
});

// Satici: urunu sağlam teslim aldim -> iade sureci (auto ise hemen iade, degilse admin onayina)
add('POST', '/seller/returns/:id/intact', async (ctx) => {
  const r = loadSellerReturn(ctx, ctx.params.id); if (!r) return;
  if (r.status !== 'accepted') { ctx.flashMsg(ctx.t('fl_ret_notfound')); return ctx.redirect('/seller/returns'); }
  db.prepare("UPDATE returns SET inspection='intact', updated_at=datetime('now') WHERE id=?").run(r.id);
  if (autoRefundOn()) {
    const res = await performRefund(r, 0, ctx.t('rt_auto_note'));
    if (!res.ok) { ctx.flashMsg(ctx.t('fl_ret_refund_fail') + (res.error ? ' (' + res.error + ')' : '')); return ctx.redirect('/seller/returns'); }
    ctx.flashMsg(ctx.t('fl_ret_refunded') + ' ' + H.money(res.amount, res.currency));
  } else {
    db.prepare("UPDATE returns SET status='approved', updated_at=datetime('now') WHERE id=?").run(r.id);
    db.prepare("UPDATE seller_orders SET return_status='approved' WHERE id=?").run(r.seller_order_id);
    ctx.flashMsg(ctx.t('rt_fl_approved'));
  }
  ctx.redirect('/seller/returns');
});

// Satici: urunu kabul etmiyorum (hasarli/anlasmazlik) -> musteriye geri + tiket ac (admin hakem)
add('POST', '/seller/returns/:id/damaged', (ctx) => {
  const r = loadSellerReturn(ctx, ctx.params.id); if (!r) return;
  if (r.status !== 'accepted') { ctx.flashMsg(ctx.t('fl_ret_notfound')); return ctx.redirect('/seller/returns'); }
  const note = (ctx.body.seller_note || '').toString().trim().slice(0, 500);
  if (!note) { ctx.flashMsg(ctx.t('rt_fl_need_reason')); return ctx.redirect('/seller/returns'); }
  // Anlasmazlik tiketi ac (iade kategorisi) - alici<->satici, admin hakem
  const subject = ctx.t('rt_dispute_subject') + ' #' + r.order_id;
  const info = db.prepare(`INSERT INTO tickets (order_id, seller_order_id, store_id, buyer_id, subject, category, status, last_role, due_at)
    VALUES (?,?,?,?,?,'return','open','seller',?)`).run(r.order_id, r.seller_order_id, r.store_id, r.buyer_id, subject, ticketSlaStamp());
  const tid = Number(info.lastInsertRowid);
  db.prepare("INSERT INTO ticket_messages (ticket_id, author_role, author_id, body) VALUES (?, 'seller', ?, ?)")
    .run(tid, ctx.user.id, ctx.t('rt_dispute_msg_prefix') + ' ' + note);
  db.prepare("UPDATE returns SET status='disputed', inspection='damaged', seller_note=?, ticket_id=?, updated_at=datetime('now') WHERE id=?").run(note, tid, r.id);
  db.prepare("UPDATE seller_orders SET return_status='disputed' WHERE id=?").run(r.seller_order_id);
  sendTicketEmail(tid, 'seller');
  ctx.flashMsg(ctx.t('rt_fl_disputed'));
  ctx.redirect('/tickets/' + tid);
});

add('GET', '/seller/orders', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  const sellerOrders = db.prepare(`SELECT so.*, o.address, o.created_at AS order_date, u.name AS buyer_name
    FROM seller_orders so JOIN orders o ON o.id=so.order_id JOIN users u ON u.id=o.buyer_id
    WHERE so.store_id=? ORDER BY so.created_at DESC`).all(ctx.myStore.id);
  sellerOrders.forEach(so => { so.items = db.prepare('SELECT * FROM order_items WHERE seller_order_id=?').all(so.id); });
  const newCount = ctx.newOrders;
  // Goruldu olarak isaretle (bu sayfayi acinca bildirim sifirlanir)
  db.prepare("UPDATE seller_orders SET seen = 1 WHERE store_id = ? AND seen = 0").run(ctx.myStore.id);
  ctx.title = 'Gelen Siparisler';
  ctx.send(pages.sellerOrders(ctx, { sellerOrders, newCount }));
});

add('POST', '/seller/orders/:id/status', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  const valid = ['hazirlaniyor', 'kargoda', 'teslim'];
  const st = ctx.body.status;
  if (valid.includes(st)) {
    if (st === 'kargoda') {
      const carrier = shipping.isValidCarrier(ctx.body.carrier) ? ctx.body.carrier : '';
      const tracking = (ctx.body.tracking_no || '').trim();
      const info = db.prepare('UPDATE seller_orders SET status=?, carrier=?, tracking_no=? WHERE id=? AND store_id=?')
        .run(st, carrier, tracking, ctx.params.id, ctx.myStore.id);
      if (info.changes) sendShippedEmail(ctx.params.id);
    } else {
      db.prepare('UPDATE seller_orders SET status=? WHERE id=? AND store_id=?').run(st, ctx.params.id, ctx.myStore.id);
    }
  }
  ctx.redirect('/seller/orders');
});

// =========================================================================
//  DESTEK / ANLASMAZLIK TIKETLERI  (alici <-> satici, admin hakem)
// =========================================================================
const TICKET_CATEGORIES = ['warranty', 'return', 'payment', 'delivery', 'product', 'other'];

// SLA damgasi: SQLite datetime('now') ile kiyaslanabilir UTC 'YYYY-MM-DD HH:MM:SS'
function ticketSlaStamp() {
  return new Date(Date.now() + (config.ticketSlaHours || 48) * 3600000)
    .toISOString().slice(0, 19).replace('T', ' ');
}

// Tiketi yukle + bakan kisinin rolunu belirle. Yetkisizse 403/404 gonderir, null doner.
function loadTicketForViewer(ctx, id) {
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
  if (!ticket) { ctx.title = 'Bulunamadi'; ctx.send(pages.notFound(ctx), 404); return null; }
  let role = null;
  if (ctx.user.role === 'admin' && hasPerm(ctx.user, 'support')) role = 'admin';
  else if (ctx.user.role === 'seller' && ctx.myStore && ctx.myStore.id === ticket.store_id) role = 'seller';
  else if (ctx.user.id === ticket.buyer_id) role = 'buyer';
  if (!role) { ctx.send('Yetkiniz yok.', 403); return null; }
  return { ticket, role };
}

// Yeni mesajda karsi taraf(lar)a bildirim maili (fire-and-forget).
function sendTicketEmail(ticketId, authorRole) {
  try {
    const tk = db.prepare(`SELECT t.id, t.subject, t.order_id, u.email AS buyer_email,
        su.email AS seller_email, s.name AS store_name
      FROM tickets t
      JOIN users u ON u.id = t.buyer_id
      JOIN stores s ON s.id = t.store_id
      JOIN users su ON su.id = s.user_id
      WHERE t.id = ?`).get(ticketId);
    if (!tk) return;
    const subj = tk.subject || ('#' + tk.id);
    const link = '/tickets/' + tk.id;
    const recipients = [];
    if (authorRole === 'buyer') recipients.push(tk.seller_email);
    else if (authorRole === 'seller') recipients.push(tk.buyer_email);
    else { recipients.push(tk.buyer_email, tk.seller_email); } // admin -> ikisi
    const site = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
    const url = site ? site + link : link;
    const body =
      '<p>Er is een nieuw bericht in support-ticket <b>' + H.esc(subj) + '</b>' +
      (tk.order_id ? ' (bestelling #' + tk.order_id + ')' : '') + '.</p>' +
      '<p>Open <a href="' + H.esc(url) + '">' + config.brand.name + '</a> om te antwoorden.</p>';
    recipients.filter(Boolean).forEach(to => {
      mailer.send({
        to,
        subject: config.brand.name + ' — Nieuw bericht in ticket: ' + subj,
        html: mailer.layout('Nieuw support-bericht', body),
        text: 'Nieuw bericht in support-ticket "' + subj + '". Open ' + link + ' om te antwoorden.',
      }).catch(() => {});
    });
  } catch (e) { console.log('[MAIL] sendTicketEmail hata:', e && e.message); }
}

// Alici: bir satici-siparisinden destek tiketi acar
add('POST', '/tickets', (ctx) => {
  if (!requireLogin(ctx)) return;
  const so = db.prepare(`SELECT so.*, o.buyer_id FROM seller_orders so JOIN orders o ON o.id = so.order_id WHERE so.id = ?`)
    .get(ctx.body.seller_order_id);
  if (!so || so.buyer_id !== ctx.user.id) { ctx.flashMsg(ctx.t('fl_order_notfound')); return ctx.redirect('/orders'); }
  const msg = (ctx.body.message || '').toString().trim().slice(0, 2000);
  if (!msg) { ctx.flashMsg(ctx.t('tk_fl_empty')); return ctx.redirect('/orders/' + so.order_id); }
  const category = TICKET_CATEGORIES.includes(ctx.body.category) ? ctx.body.category : 'other';
  const subject = (ctx.body.subject || '').toString().trim().slice(0, 120);
  const info = db.prepare(`INSERT INTO tickets (order_id, seller_order_id, store_id, buyer_id, subject, category, status, last_role, due_at)
    VALUES (?,?,?,?,?,?,'open','buyer',?)`).run(so.order_id, so.id, so.store_id, ctx.user.id, subject, category, ticketSlaStamp());
  const tid = Number(info.lastInsertRowid);
  db.prepare("INSERT INTO ticket_messages (ticket_id, author_role, author_id, body) VALUES (?, 'buyer', ?, ?)").run(tid, ctx.user.id, msg);
  sendTicketEmail(tid, 'buyer');
  ctx.flashMsg(ctx.t('tk_fl_opened'));
  ctx.redirect('/tickets/' + tid);
});

// Alici: kendi tiketleri
add('GET', '/tickets', (ctx) => {
  if (!requireLogin(ctx)) return;
  const rows = db.prepare(`SELECT t.*, s.name AS store_name,
      (SELECT body FROM ticket_messages WHERE ticket_id = t.id ORDER BY id DESC LIMIT 1) AS last_msg,
      (t.status='open' AND t.last_role<>'seller' AND t.due_at IS NOT NULL AND t.due_at < datetime('now')) AS is_late
    FROM tickets t JOIN stores s ON s.id = t.store_id
    WHERE t.buyer_id = ? ORDER BY t.updated_at DESC`).all(ctx.user.id);
  ctx.title = ctx.t('tk_title');
  ctx.send(pages.tickets(ctx, { rows, role: 'buyer' }));
});

// Tiket detayi (sohbet) - alici / satici / admin
add('GET', '/tickets/:id', (ctx) => {
  if (!requireLogin(ctx)) return;
  const res = loadTicketForViewer(ctx, ctx.params.id); if (!res) return;
  const { ticket, role } = res;
  const messages = db.prepare(`SELECT m.*, u.name AS author_name FROM ticket_messages m
    JOIN users u ON u.id = m.author_id WHERE m.ticket_id = ? ORDER BY m.id ASC`).all(ticket.id);
  const meta = db.prepare(`SELECT s.name AS store_name, u.name AS buyer_name FROM tickets t
    JOIN stores s ON s.id = t.store_id JOIN users u ON u.id = t.buyer_id WHERE t.id = ?`).get(ticket.id);
  ctx.title = ctx.t('tk_title') + ' #' + ticket.id;
  ctx.send(pages.ticketDetail(ctx, { ticket, messages, viewerRole: role, meta }));
});

// Tikete yanit yaz
add('POST', '/tickets/:id/reply', (ctx) => {
  if (!requireLogin(ctx)) return;
  const res = loadTicketForViewer(ctx, ctx.params.id); if (!res) return;
  const { ticket, role } = res;
  const msg = (ctx.body.message || '').toString().trim().slice(0, 2000);
  if (!msg) { ctx.flashMsg(ctx.t('tk_fl_empty')); return ctx.redirect('/tickets/' + ticket.id); }
  db.prepare('INSERT INTO ticket_messages (ticket_id, author_role, author_id, body) VALUES (?,?,?,?)')
    .run(ticket.id, role, ctx.user.id, msg);
  // SLA: alici yazarsa saat baslar; satici yazarsa durur; admin degistirmez
  let due = ticket.due_at;
  if (role === 'buyer') due = ticketSlaStamp();
  else if (role === 'seller') due = null;
  db.prepare("UPDATE tickets SET last_role=?, status='open', due_at=?, updated_at=datetime('now') WHERE id=?")
    .run(role, due, ticket.id);
  sendTicketEmail(ticket.id, role);
  ctx.redirect('/tickets/' + ticket.id);
});

// Tiketi cozuldu olarak kapat (her taraf kapatabilir)
add('POST', '/tickets/:id/close', (ctx) => {
  if (!requireLogin(ctx)) return;
  const res = loadTicketForViewer(ctx, ctx.params.id); if (!res) return;
  db.prepare("UPDATE tickets SET status='resolved', due_at=NULL, updated_at=datetime('now') WHERE id=?").run(res.ticket.id);
  ctx.flashMsg(ctx.t('tk_fl_closed'));
  ctx.redirect('/tickets/' + res.ticket.id);
});

// Satici: kendi magazasinin tiketleri
add('GET', '/seller/tickets', (ctx) => {
  if (!requireRole(ctx, 'seller')) return;
  if (!ctx.myStore) { ctx.flashMsg(ctx.t('fl_store_notfound')); return ctx.redirect('/seller'); }
  const rows = db.prepare(`SELECT t.*, u.name AS buyer_name,
      (SELECT body FROM ticket_messages WHERE ticket_id = t.id ORDER BY id DESC LIMIT 1) AS last_msg,
      (t.status='open' AND t.last_role<>'seller' AND t.due_at IS NOT NULL AND t.due_at < datetime('now')) AS is_late
    FROM tickets t JOIN users u ON u.id = t.buyer_id
    WHERE t.store_id = ? ORDER BY (t.status='open' AND t.last_role<>'seller') DESC, t.updated_at DESC`).all(ctx.myStore.id);
  ctx.title = ctx.t('tk_title');
  ctx.send(pages.tickets(ctx, { rows, role: 'seller' }));
});

// Admin: tum tiketler (support yetkisi)
add('GET', '/admin/tickets', (ctx) => {
  if (!requirePerm(ctx, 'support')) return;
  const rows = db.prepare(`SELECT t.*, s.name AS store_name, u.name AS buyer_name,
      (SELECT body FROM ticket_messages WHERE ticket_id = t.id ORDER BY id DESC LIMIT 1) AS last_msg,
      (t.status='open' AND t.last_role<>'seller' AND t.due_at IS NOT NULL AND t.due_at < datetime('now')) AS is_late
    FROM tickets t JOIN stores s ON s.id = t.store_id JOIN users u ON u.id = t.buyer_id
    ORDER BY CASE t.status WHEN 'open' THEN 0 ELSE 1 END, t.updated_at DESC`).all();
  ctx.title = ctx.t('tk_title');
  ctx.send(pages.tickets(ctx, { rows, role: 'admin' }));
});

// =========================================================================
//  HTTP sunucusu
// =========================================================================
const MIME = { '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const server = http.createServer((req, res) => {
  const urlPath = req.url.split('?')[0];

  // Statik dosyalar (public/)
  if (urlPath.startsWith('/css/') || urlPath === '/favicon.ico') {
    const file = path.join(__dirname, 'public', urlPath.replace(/\.\./g, ''));
    return fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  }

  const match = routes.find(r => r.method === req.method && r.rx.test(urlPath));

  const run = (body, raw) => {
    const ctx = buildCtx(req, res);
    ctx.query = qs.parse(req.url.split('?')[1] || '');
    ctx.body = body || {};
    ctx.rawBody = raw || '';
    if (!match) { ctx.title = 'Bulunamadi'; return ctx.send(pages.notFound(ctx), 404); }
    const m = urlPath.match(match.rx);
    match.keys.forEach((k, i) => { ctx.params[k] = decodeURIComponent(m[i + 1]); });
    // Handler sync veya async olabilir; her iki durumda da hatayi yakala
    Promise.resolve().then(() => match.handler(ctx)).catch((e) => {
      console.error(e);
      if (!res.headersSent) { res.writeHead(500); res.end('Sunucu hatasi'); }
    });
  };

  if (req.method === 'POST') {
    const ctype = req.headers['content-type'] || '';
    const chunks = [];
    let size = 0;
    const limit = 10 * 1024 * 1024; // 10 MB (birden fazla base64 gorsel icin)
    req.on('data', c => { size += c.length; if (size > limit) { req.destroy(); return; } chunks.push(c); });
    req.on('end', () => {
      const buf = Buffer.concat(chunks);
      const raw = buf.toString('utf8');
      if (ctype.startsWith('multipart/form-data')) {
        const m = ctype.match(/boundary=(?:"([^"]+)"|([^;]+))/);
        const boundary = m ? (m[1] || m[2]).trim() : '';
        run(parseMultipart(buf, boundary), raw);
      } else {
        run(qs.parse(raw), raw);
      }
    });
  } else {
    run();
  }
});

// Basit multipart/form-data cozucu (sifir bagimlilik).
// Metin alanlarini body'ye koyar; dosya alanini image_<name> = data URI yapar.
function parseMultipart(buf, boundary) {
  const out = {};
  if (!boundary) return out;
  const delim = Buffer.from('--' + boundary);
  let start = buf.indexOf(delim);
  if (start < 0) return out;
  start += delim.length;
  while (start < buf.length) {
    if (buf[start] === 0x2d && buf[start + 1] === 0x2d) break; // kapanis "--"
    start += 2; // \r\n
    const headerEnd = buf.indexOf(Buffer.from('\r\n\r\n'), start);
    if (headerEnd < 0) break;
    const header = buf.slice(start, headerEnd).toString('utf8');
    const bodyStart = headerEnd + 4;
    const nextDelim = buf.indexOf(delim, bodyStart);
    if (nextDelim < 0) break;
    const content = buf.slice(bodyStart, nextDelim - 2); // sondaki \r\n'i at
    const nameM = header.match(/name="([^"]*)"/i);
    const fileM = header.match(/filename="([^"]*)"/i);
    const typeM = header.match(/Content-Type:\s*([^\r\n]+)/i);
    if (nameM) {
      const name = nameM[1];
      if (fileM && fileM[1]) {
        // Dosya: sadece gorselleri kabul et, data URI'ye cevir
        const mime = (typeM ? typeM[1].trim() : '').toLowerCase();
        if (/^image\/(png|jpe?g|webp|gif)$/.test(mime) && content.length > 0) {
          out['file_' + name] = 'data:' + mime + ';base64,' + content.toString('base64');
        }
      } else {
        out[name] = content.toString('utf8');
      }
    }
    start = nextDelim + delim.length;
  }
  return out;
}

server.listen(config.port, () => {
  console.log(`\n  ${config.brand.name} calisiyor -> http://localhost:${config.port}\n`);
});
