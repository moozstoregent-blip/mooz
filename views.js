// =========================================================================
//  HTML sablonlari - dis sablon motoru yok, duz template literal.
// =========================================================================

const config = require('./config');
const { esc, money, convert, btwOf } = require('./helpers');
const payment = require('./payment');
const shipping = require('./shipping');
const i18n = require('./i18n');
const CSS = require('./styles');
const B = config.brand;

function layout(ctx, body) {
  const { user, categories = [], activeCat = '', q = '', flash = null, path = '/' } = ctx;
  const t = ctx.t || ((k) => k);
  const catNav = categories.length ? `
    <nav class="cats">
      <a href="/" class="${(!activeCat && path === '/') ? 'active' : ''}">${esc(t('all'))}</a>
      ${categories.map(c => `<a href="/?cat=${esc(c.slug)}" class="${activeCat === c.slug ? 'active' : ''}">${esc(c.name)}</a>`).join('')}
    </nav>` : '';

  const prefs = `
    <form action="/country" method="post" class="prefs" title="${esc(t('bb_country_hint'))}">
      <select name="country" onchange="this.form.submit()">
        ${config.shipCountryOptions.map(c => `<option value="${c}"${ctx.country === c ? ' selected' : ''}>${c === 'NL' ? '\u{1F1F3}\u{1F1F1} NL' : c === 'BE' ? '\u{1F1E7}\u{1F1EA} BE' : c}</option>`).join('')}
      </select>
    </form>
    <form action="/prefs" method="post" class="prefs">
      <select name="lang" onchange="this.form.submit()">
        ${config.languages.map(l => `<option value="${l}"${ctx.lang === l ? ' selected' : ''}>${esc(i18n.LANGS[l] || l)}</option>`).join('')}
      </select>
      <select name="currency" onchange="this.form.submit()">
        ${config.currencies.map(c => `<option value="${c}"${ctx.displayCur === c ? ' selected' : ''}>${c}</option>`).join('')}
      </select>
    </form>`;

  let right;
  if (user) {
    right = `
      <a class="btn btn-ghost" href="/favorites">&#x2665; ${esc(t('fav_mine'))}${ctx.favCount ? ' (' + ctx.favCount + ')' : ''}</a>
      <a class="btn btn-ghost" href="/orders">${esc(t('orders'))}</a>
      ${user.role === 'buyer' ? `<a class="btn btn-ghost" href="/tickets">${esc(t('tk_nav'))}</a>` : ''}
      <a class="btn btn-brand" href="/cart">${esc(t('cart'))}${ctx.cartCount ? ' (' + ctx.cartCount + ')' : ''}</a>
      ${user.role === 'seller' ? `<a class="btn btn-ghost nav-badge-wrap" href="/seller">${esc(t('seller_panel'))}${(ctx.newOrders + (ctx.openTickets || 0) + (ctx.openReturns || 0)) ? `<span class="nav-badge">${ctx.newOrders + (ctx.openTickets || 0) + (ctx.openReturns || 0)}</span>` : ''}</a>` : ''}
      ${user.role === 'admin' ? `<a class="btn btn-ghost" href="/admin">${esc(t('admin'))}</a>` : ''}
      <span class="hi">${esc(user.name)}</span>
      <form action="/logout" method="post" style="display:inline"><button class="btn btn-ghost" type="submit">${esc(t('logout'))}</button></form>`;
  } else {
    right = `<a class="btn btn-ghost" href="/login">${esc(t('login'))}</a><a class="btn btn-brand" href="/register">${esc(t('register'))}</a>`;
  }

  const pageTitle = ctx.title ? ctx.title + ' · ' + B.name : B.name + ' · ' + t('tagline');
  const metaDesc = esc(ctx.metaDesc || t('tagline'));
  return `<!DOCTYPE html>
<html lang="${esc(ctx.lang || 'nl')}"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(pageTitle)}</title>
<meta name="description" content="${metaDesc}">
<meta name="theme-color" content="${B.color}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(B.name)}">
<meta property="og:title" content="${esc(pageTitle)}">
<meta property="og:description" content="${metaDesc}">
<meta name="twitter:card" content="summary">
<style>${CSS}</style>
<style>:root{ --brand:${B.color}; --brand-dark:${B.colorDark}; }</style>
</head><body>
<header class="site-header">
  <div class="hwrap">
    <a class="logo" href="/"><span class="mark">${B.emoji}</span>${ctx.storeSite ? esc(ctx.storeSite.name) : esc(B.name)}</a>
    ${ctx.storeSite ? `<a class="powered" href="${esc(ctx.mainSiteUrl)}">${B.emoji} Mooz</a>` : ''}
    <form class="search" action="/" method="get">
      <input name="q" value="${esc(q)}" placeholder="${esc(t('search_ph'))}">
      <button type="submit">${esc(t('search'))}</button>
    </form>
    <nav class="hactions">${prefs}${right}</nav>
  </div>
  ${catNav}
</header>
${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
<main class="wrap">${body}</main>
<footer class="site-footer"><div class="fwrap">
  <div><div class="logo" style="font-size:18px">${B.emoji} ${esc(B.name)}</div>
  <p class="muted">${esc(t('tagline'))}</p>
  <p class="muted small">${esc(config.company.legalName)} · ${esc(config.company.address)}, ${esc(config.company.postalCity)}, ${esc(config.company.country)}<br>
  ${esc(t('btw'))}: ${esc(config.company.vat)} · ${esc(t('lg_vat_incl'))}</p></div>
  <div class="muted small">
  <nav class="legal-links">
    <a href="/about">${esc(t('nav_about'))}</a>
    <a href="/faq">${esc(t('nav_faq'))}</a>
    <a href="/contact">${esc(t('lg_contact'))}</a>
    <a href="/legal/terms">${esc(t('lg_terms'))}</a>
    <a href="/legal/privacy">${esc(t('lg_privacy'))}</a>
    <a href="/legal/cookies">${esc(t('lg_cookies'))}</a>
  </nav>
  ${ctx.storeSite ? `<p><a href="${esc(ctx.mainSiteUrl)}">${B.emoji} Mooz pazaryeri &rarr;</a></p>` : ''}
  <p>&copy; ${new Date().getFullYear()} ${esc(B.name)}</p></div>
</div></footer>
<div id="cookiebar" class="cookiebar" hidden>
  <span>${esc(t('ck_text'))} <a href="/legal/cookies">${esc(t('lg_cookies'))}</a>.</span>
  <button type="button" onclick="moozCookieOk()">${esc(t('ck_ok'))}</button>
</div>
<script>(function(){try{if(!localStorage.getItem('mooz_cookie_ok')){var b=document.getElementById('cookiebar');if(b)b.hidden=false;}}catch(e){}})();function moozCookieOk(){try{localStorage.setItem('mooz_cookie_ok','1');}catch(e){}var b=document.getElementById('cookiebar');if(b)b.hidden=true;}</script>
</body></html>`;
}

// Urun gorseli: link varsa resim, yoksa emoji
function thumb(p) {
  return (p.image_url && /^(https?:\/\/|data:image\/)/i.test(p.image_url))
    ? `<img class="pimg" src="${esc(p.image_url)}" alt="${esc(p.name)}">`
    : (p.emoji || '');
}

// Yildiz gosterimi (ortalama puan). count verilirse yanina adet yazar.
function stars(ctx, avg, count) {
  const a = Math.round((avg || 0) * 2) / 2; // 0.5 adimli
  let s = '';
  for (let i = 1; i <= 5; i++) {
    if (a >= i) s += '<span class="st full">★</span>';
    else if (a >= i - 0.5) s += '<span class="st half">★</span>';
    else s += '<span class="st">★</span>';
  }
  const label = (count === undefined) ? '' :
    (count > 0 ? `<span class="rcount">${(avg).toFixed(1)} (${count})</span>` : `<span class="rcount muted">${esc(ctx.t('rv_none_short'))}</span>`);
  return `<span class="stars">${s}${label}</span>`;
}

// Kalp (favori) butonu
function favBtn(ctx, pid, cls) {
  const on = ctx.favSet && ctx.favSet.has(pid);
  return `<form action="/favorites/toggle" method="post" class="fav-form ${cls || ''}">
    <input type="hidden" name="product_id" value="${pid}">
    <input type="hidden" name="back" value="${esc(ctx.path)}">
    <button type="submit" class="fav-btn${on ? ' on' : ''}" title="${esc(ctx.t(on ? 'fav_remove' : 'fav_add'))}" aria-label="favori">${on ? '♥' : '♡'}</button>
  </form>`;
}

function productCard(ctx, p, showSeller) {
  const rating = (p.rating_count !== undefined)
    ? `<div class="card-rating">${stars(ctx, p.rating_avg || 0, p.rating_count)}</div>` : '';
  return `<div class="card${p._sponsored ? ' sponsored' : ''}">
    ${p._sponsored ? `<span class="spons-tag">${esc(ctx.t('adv_sponsored'))}</span>` : ''}
    <a href="/product/${p.id}" class="thumb">${thumb(p)}${showSeller ? `<span class="seller-tag">\u{1F3EA} ${esc(p.store_name)}</span>` : ''}</a>
    ${favBtn(ctx, p.id, 'on-card')}
    <div class="cbody">
      <h3><a href="/product/${p.id}">${esc(p.name)}</a></h3>
      ${showSeller ? `<a class="store-link" href="/store/${esc(p.store_slug)}">${esc(p.store_name)}</a>` : ''}
      ${rating}
      <div class="price">${ctx.price(p.price_cents, p.currency)}</div>
      ${p._otherSellers ? `<a class="more-sellers" href="/product/${p.id}">+${p._otherSellers} ${esc(ctx.t('bb_more_sellers'))}</a>` : ''}
      ${p.stock > 0
        ? `<form action="/cart/add" method="post"><input type="hidden" name="product_id" value="${p.id}"><button class="addbtn" type="submit">${esc(ctx.t('add_to_cart'))}</button></form>`
        : `<button class="addbtn" disabled>${esc(ctx.t('soldout'))}</button>`}
    </div></div>`;
}

function soBadge(t, st) {
  if (st === 'teslim') return `<span class="badge ok">${esc(t('st_teslim'))}</span>`;
  if (st === 'kargoda') return `<span class="badge info">${esc(t('st_kargoda'))}</span>`;
  return `<span class="badge warn">${esc(t('st_hazirlaniyor'))}</span>`;
}

// Siparis odeme durumu rozeti
function orderBadge(t, st) {
  if (st === 'odendi') return `<span class="badge ok">${esc(t('paid'))}</span>`;
  if (st === 'iptal') return `<span class="badge off">${esc(t('ord_cancelled'))}</span>`;
  return `<span class="badge warn">${esc(t('ord_pending'))}</span>`;
}

// Tiket kategori etiketi
function tkCat(t, c) {
  const list = ['warranty', 'return', 'payment', 'delivery', 'product', 'other'];
  return t('tk_cat_' + (list.includes(c) ? c : 'other'));
}

// Tiket durum rozeti (genel; tum roller icin ayni mantik)
function tkBadge(ctx, r) {
  const t = ctx.t;
  if (r.status === 'resolved') return `<span class="badge" style="background:#e5e7eb;color:#374151">${esc(t('tk_st_resolved'))}</span>`;
  if (Number(r.is_late)) return `<span class="badge off">${esc(t('tk_st_late'))}</span>`;
  if (r.last_role !== 'seller') return `<span class="badge warn">${esc(t('tk_st_waiting'))}</span>`;
  return `<span class="badge info">${esc(t('tk_st_answered'))}</span>`;
}

// Iade durumu rozeti (tum roller icin ortak)
function rtBadge(ctx, st) {
  const t = ctx.t;
  const map = {
    requested: ['warn', 'rt_st_requested'],
    accepted: ['info', 'rt_st_accepted'],
    approved: ['info', 'rt_st_approved'],
    refunded: ['ok', 'rt_st_refunded'],
    rejected: ['off', 'rt_st_rejected'],
    disputed: ['off', 'rt_st_disputed'],
  };
  const m = map[st] || map.requested;
  return `<span class="badge ${m[0]}">${esc(t(m[1]))}</span>`;
}

// Odeme saglayici/yontem etiketi
function payProviderLabel(m) {
  if (payment.PROVIDERS[m]) return payment.PROVIDERS[m].label;
  if (m === 'simulation') return 'Simülasyon';
  return payment.methodLabel(m || 'card');
}

// Sepet toplamini gosterim para birimine cevirip topla
function totalsLine(ctx, rows) {
  const cents = rows.reduce((s, r) => s + convert(r.price_cents * r.qty, r.currency, ctx.displayCur), 0);
  return money(cents, ctx.displayCur);
}

// Basit inline SVG cubuk grafik (bagimlilik yok). series: [{label, value}]
function miniBarChart(series, color) {
  if (!series || !series.length) return '';
  const W = 600, H = 150, bottom = 20, top = 8;
  const max = Math.max(1, ...series.map(d => d.value));
  const bw = W / series.length;
  const bars = series.map((d, i) => {
    const h = Math.round((d.value / max) * (H - bottom - top));
    const x = i * bw;
    const y = H - bottom - h;
    return `<rect x="${(x + 2).toFixed(1)}" y="${y}" width="${Math.max(1, bw - 4).toFixed(1)}" height="${h}" rx="3" fill="${color || 'var(--brand)'}"><title>${esc(d.label)}: ${esc(d.title || String(d.value))}</title></rect>`;
  }).join('');
  const idx = [...new Set([0, Math.floor(series.length / 2), series.length - 1])];
  const labels = idx.map(i => {
    const x = i * bw + bw / 2;
    return `<text x="${x.toFixed(1)}" y="${H - 5}" font-size="10" fill="#9ca3af" text-anchor="middle">${esc(series[i].label)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="mini-chart" role="img" aria-label="chart">${bars}${labels}</svg>`;
}

// Satis grafik karti (son 14 gun)
function salesChartCard(ctx, series, title) {
  if (!series || !series.length) return '';
  const total = series.reduce((s, d) => s + d.cents, 0);
  const data = series.map(d => ({ label: d.day.slice(5), value: d.cents, title: money(d.cents, 'EUR') }));
  return `<div class="auth-card chart-card" style="max-width:none;margin:0 0 18px">
    <div class="sect-h" style="margin-top:0"><h2>${esc(title)}</h2><span class="muted">${esc(ctx.t('ch_total14'))}: ${money(total, 'EUR')}</span></div>
    ${miniBarChart(data, 'var(--brand)')}
  </div>`;
}

const pages = {
  home(ctx, { products, activeCat, q, sort, instock, min, max, banner }) {
    const t = ctx.t;
    const bannerHtml = banner ? `<a class="ad-banner" href="${esc(banner.target_url || '#')}"${banner.target_url ? ' target="_blank" rel="nofollow noopener"' : ''}>
        <img src="${esc(banner.image)}" alt="reclame" loading="lazy"><span class="ad-banner-tag">${esc(t('adv_sponsored'))}</span></a>` : '';
    const hero = (!q && !activeCat) ? `
      <section class="hero">
        <div><h1>${esc(t('hero1'))}<br>${esc(t('hero2'))}</h1>
        <p>${esc(t('tagline'))}</p>
        <a class="hero-cta" href="/register">${esc(t('hero_cta'))} &rarr;</a></div>
        <div class="hero-badge"><span class="n">${products.length}</span><span>${esc(t('active_products'))}</span></div>
      </section>` : '';
    const heading = q ? `"${esc(q)}" ${esc(t('results'))}`
      : (activeCat ? esc((ctx.categories.find(c => c.slug === activeCat) || {}).name || '') : esc(t('all_products')));

    // Filtre & siralama cubugu
    const sortOpt = (v, label) => `<option value="${v}"${sort === v ? ' selected' : ''}>${label}</option>`;
    const filterBar = `
      <form class="filter-bar" method="get" action="/">
        ${q ? `<input type="hidden" name="q" value="${esc(q)}">` : ''}
        ${activeCat ? `<input type="hidden" name="cat" value="${esc(activeCat)}">` : ''}
        <div class="fb-group">
          <label>${esc(t('f_sort'))}</label>
          <select name="sort" onchange="this.form.submit()">
            ${sortOpt('new', esc(t('f_sort_new')))}
            ${sortOpt('price_asc', esc(t('f_sort_price_asc')))}
            ${sortOpt('price_desc', esc(t('f_sort_price_desc')))}
            ${sortOpt('rating', esc(t('f_sort_rating')))}
            ${sortOpt('name', esc(t('f_sort_name')))}
          </select>
        </div>
        <div class="fb-group">
          <label>${esc(t('f_price'))} (${esc(ctx.displayCur)})</label>
          <div class="fb-price">
            <input type="number" name="min" value="${esc(String(min || ''))}" placeholder="min" min="0" step="0.01">
            <span>-</span>
            <input type="number" name="max" value="${esc(String(max || ''))}" placeholder="max" min="0" step="0.01">
          </div>
        </div>
        <label class="fb-check"><input type="checkbox" name="instock" value="1"${instock ? ' checked' : ''} onchange="this.form.submit()"> ${esc(t('f_instock'))}</label>
        <button class="btn btn-brand" type="submit">${esc(t('f_apply'))}</button>
        ${(q || activeCat || instock || min || max || sort !== 'new') ? `<a class="fb-clear" href="/">${esc(t('f_clear'))}</a>` : ''}
      </form>`;

    const grid = products.length
      ? `<div class="grid">${products.map(p => productCard(ctx, p, true)).join('')}</div>`
      : `<p class="empty">${esc(t('f_no_results'))} <a href="/">${esc(t('f_clear_filters'))} &rarr;</a></p>`;
    // Ana sayfa cilasi: guven seridi + kategori kutulari (yalnizca ana vitrin)
    const catEmoji = { moda: '\u{1F457}', elektronik: '\u{1F4F1}', ev: '\u{1F3E0}', kozmetik: '\u{1F484}', spor: '⚽', market: '\u{1F6D2}' };
    const extras = (!q && !activeCat) ? `
      <div class="trust-strip">
        <div class="trust-item"><span>\u{1F3EA}</span> ${esc(t('trust_multi'))}</div>
        <div class="trust-item"><span>\u{1F512}</span> ${esc(t('trust_pay'))}</div>
        <div class="trust-item"><span>↩️</span> ${esc(t('trust_return'))}</div>
        <div class="trust-item"><span>\u{1F30D}</span> ${esc(t('trust_lang'))}</div>
      </div>
      ${ctx.categories && ctx.categories.length ? `<div class="cat-tiles">
        ${ctx.categories.map(c => `<a class="cat-tile" href="/?cat=${esc(c.slug)}"><span class="ct-emoji">${catEmoji[c.slug] || '\u{1F6CD}️'}</span>${esc(c.name)}</a>`).join('')}
      </div>` : ''}` : '';
    return layout(ctx, `${hero}
      ${bannerHtml}
      ${extras}
      <div class="sect-h"><h2>${heading}</h2><span class="muted">${products.length} ${esc(t('n_products'))}</span></div>
      ${filterBar}
      ${grid}`);
  },

  favorites(ctx, { products }) {
    const grid = products.length
      ? `<div class="grid">${products.map(p => productCard(ctx, p, true)).join('')}</div>`
      : `<p class="empty">${esc(ctx.t('fav_empty'))} <a href="/">${esc(ctx.t('fav_browse'))} &rarr;</a></p>`;
    return layout(ctx, `
      <div class="sect-h"><h2>♥ ${esc(ctx.t('fav_mine'))}</h2><span class="muted">${products.length} ${esc(ctx.t('n_products'))}</span></div>
      ${grid}`);
  },

  product(ctx, { p, agg, reviews, myReview, images, offer, winner, others, isWinner }) {
    const t = ctx.t;
    const avg = agg ? agg.avg : 0, count = agg ? agg.n : 0;
    const canMod = ctx.user && ctx.user.role === 'admin' && ctx.hasPerm && ctx.hasPerm('support');

    // SEO: urun yapisal verisi (JSON-LD) -> Google zengin sonuc
    const ld = {
      '@context': 'https://schema.org', '@type': 'Product',
      name: p.name,
      description: (p.description || p.name).replace(/\s+/g, ' ').trim().slice(0, 300),
      offers: { '@type': 'Offer', price: (p.price_cents / 100).toFixed(2), priceCurrency: p.currency, availability: p.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock' },
    };
    if (images && images.length) ld.image = images;
    if (count > 0) ld.aggregateRating = { '@type': 'AggregateRating', ratingValue: Number(avg).toFixed(1), reviewCount: count };
    const ldScript = `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`;

    // Yorum listesi
    const reviewList = (reviews && reviews.length)
      ? reviews.map(r => `
          <div class="review">
            <div class="rv-head">
              <span class="rv-name">${esc(r.user_name)}</span>
              ${stars(ctx, r.rating)}
              <span class="muted small">${esc((r.created_at || '').slice(0, 10))}</span>
              ${canMod ? `<form action="/admin/reviews/${r.id}/delete" method="post" style="margin-left:auto" onsubmit="return confirm('${esc(t('rv_confirm_del'))}')"><input type="hidden" name="product_id" value="${p.id}"><button class="link-danger" type="submit">${esc(t('rv_delete'))}</button></form>` : ''}
            </div>
            ${r.comment ? `<p class="rv-text">${esc(r.comment)}</p>` : ''}
          </div>`).join('')
      : `<p class="empty">${esc(t('rv_none'))}</p>`;

    // Yorum formu (giris yapmis kullanici)
    let reviewForm;
    if (!ctx.user) {
      reviewForm = `<p class="muted">${esc(t('rv_login_pre'))} <a href="/login">${esc(t('rv_login_link'))}</a>.</p>`;
    } else {
      const cur = myReview ? myReview.rating : 0;
      const radios = [5, 4, 3, 2, 1].map(n =>
        `<input type="radio" id="star${n}" name="rating" value="${n}"${cur === n ? ' checked' : ''}><label for="star${n}" title="${n}">★</label>`
      ).join('');
      reviewForm = `
        <form action="/product/${p.id}/review" method="post" class="review-form">
          <div class="star-input">${radios}</div>
          <textarea name="comment" rows="3" placeholder="${esc(t('rv_ph'))}">${myReview ? esc(myReview.comment) : ''}</textarea>
          <button class="btn btn-brand" type="submit">${myReview ? esc(t('rv_update')) : esc(t('rv_send'))}</button>
        </form>`;
    }

    return layout(ctx, `${ldScript}
      <a class="back" href="/">&larr; ${esc(t('back_store'))}</a>
      <div class="product-detail">
        ${(images && images.length > 1) ? `<div class="pd-gallery">
          <div class="pd-thumb"><img id="pdMain" class="pimg" src="${esc(images[0])}" alt="${esc(p.name)}"></div>
          <div class="pd-thumbs">
            ${images.map((u, i) => `<button type="button" class="pd-tn${i === 0 ? ' active' : ''}" onclick="moozPdPick(this,'${esc(u).replace(/'/g, '&#39;')}')"><img src="${esc(u)}" alt=""></button>`).join('')}
          </div>
          <script>function moozPdPick(btn,u){var m=document.getElementById('pdMain');if(m)m.src=u;document.querySelectorAll('.pd-tn').forEach(function(b){b.classList.remove('active')});btn.classList.add('active');}</script>
        </div>` : `<div class="pd-thumb">${thumb(p)}</div>`}
        <div class="pd-info">
          ${p.cat_name ? `<span class="chip">${esc(p.cat_name)}</span>` : ''}
          <h1>${esc(p.name)}</h1>
          <a class="store-link" href="/store/${esc(p.store_slug)}">\u{1F3EA} ${esc(p.store_name)}</a>
          <div class="pd-rating">${stars(ctx, avg, count)} ${favBtn(ctx, p.id, 'inline')}</div>
          <div class="pd-price">${ctx.price(p.price_cents, p.currency)}</div>
          <p class="pd-desc">${p.description ? esc(p.description) : esc(t('no_desc'))}</p>
          <p class="muted small">${esc(t('stock'))}: ${p.stock}</p>
          ${(others && others.length) ? (isWinner
            ? `<div class="bb-badge win">\u{1F3C6} ${esc(t('bb_winner'))}</div>`
            : `<div class="bb-badge lose">${esc(t('bb_not_winner'))}${winner ? ` — <a href="/product/${winner.product_id}">${esc(t('bb_see_best'))} ${ctx.price(winner.price_cents, winner.currency)}</a>` : ''}</div>`) : ''}
          ${p.stock > 0
            ? `<form action="/cart/add" method="post"><input type="hidden" name="product_id" value="${p.id}"><button class="btn btn-brand big" type="submit">${esc(t('add_to_cart'))}</button></form>`
            : `<button class="btn btn-brand big" disabled>${esc(t('soldout'))}</button>`}
          ${offer && (offer.delivery_days || offer.ship_countries) ? `<p class="muted small" style="margin-top:10px">
            ${offer.delivery_days ? `\u{1F69A} ${esc(t('offer_delivery'))}: ${esc(offer.delivery_days)} ${esc(t('adv_days'))}` : ''}
            ${offer.ship_countries ? ` · \u{1F30D} ${esc(offer.ship_countries)}` : ''}</p>` : ''}
          ${offer && offer.eu_resp_name ? `<div class="gpsr-view">
            <strong>${esc(t('offer_gpsr_title'))}</strong><br>
            <span class="muted small">${esc(offer.eu_resp_name)}${offer.eu_resp_address ? ' · ' + esc(offer.eu_resp_address) : ''}${offer.eu_resp_email ? ' · ' + esc(offer.eu_resp_email) : ''}</span>
          </div>` : ''}
        </div>
      </div>

      ${(others && others.length) ? `<div class="other-sellers">
        <div class="sect-h"><h2>${esc(t('bb_other_sellers'))} (${others.length})</h2></div>
        <div class="table-wrap"><table class="ptable">
          <thead><tr><th>${esc(t('th_store'))}</th><th>${esc(t('offer_price'))}</th><th>${esc(t('offer_condition'))}</th><th>${esc(t('offer_delivery'))}</th><th></th></tr></thead>
          <tbody>${others.map(o => `<tr${winner && o.id === winner.id ? ' class="bb-row"' : ''}>
            <td>${winner && o.id === winner.id ? '\u{1F3C6} ' : ''}${esc(o.store_name)}</td>
            <td><strong>${ctx.price(o.price_cents, o.currency)}</strong></td>
            <td class="small">${esc(o.condition === 'used' ? t('offer_cond_used') : t('offer_cond_new'))}</td>
            <td class="small muted">${o.delivery_days ? esc(o.delivery_days) + ' ' + esc(t('adv_days')) : '—'}</td>
            <td><a class="btn btn-light btn-sm" href="/product/${o.pid}">${esc(t('bb_view'))}</a></td></tr>`).join('')}</tbody>
        </table></div>
      </div>` : ''}

      <div class="reviews-section">
        <div class="sect-h"><h2>${esc(t('rv_title'))} ${count ? `(${count})` : ''}</h2></div>
        <div class="review-box">${reviewForm}</div>
        <div class="review-list">${reviewList}</div>
      </div>`);
  },

  store(ctx, { store, products }) {
    const t = ctx.t;
    const grid = products.length
      ? `<div class="grid">${products.map(p => productCard(ctx, p, false)).join('')}</div>`
      : `<p class="empty">${esc(t('empty_store'))}</p>`;
    return layout(ctx, `
      <section class="store-banner">
        <div class="store-logo">\u{1F3EA}</div>
        <div><h1>${esc(store.name)}</h1>
        <p class="muted">${esc(store.description || (B.name + ' - satici'))}</p>
        <span class="chip">${esc(t('own_store'))}</span></div>
      </section>
      <div class="sect-h"><h2>${esc(t('products'))}</h2><span class="muted">${products.length} ${esc(t('n_products'))}</span></div>
      ${grid}
      <p class="muted small" style="margin-top:20px">${esc(store.slug)}.mooz.store</p>`);
  },

  // Saticinin kendi markali ana sayfasi (alt alan adi: <slug>.mooz.store)
  storeHome(ctx, { store, products, activeCat, q }) {
    const t = ctx.t;
    const heading = q ? `"${esc(q)}" ${esc(t('results'))}`
      : (activeCat ? esc((ctx.categories.find(c => c.slug === activeCat) || {}).name || '') : esc(t('products')));
    const grid = products.length
      ? `<div class="grid">${products.map(p => productCard(ctx, p, false)).join('')}</div>`
      : `<p class="empty">${esc(t('empty_store'))}</p>`;
    return layout(ctx, `
      <section class="store-banner">
        <div class="store-logo">\u{1F3EA}</div>
        <div><h1>${esc(store.name)}</h1>
        <p class="muted">${esc(store.description || '')}</p></div>
      </section>
      <div class="sect-h"><h2>${heading}</h2><span class="muted">${products.length} ${esc(t('n_products'))}</span></div>
      ${grid}`);
  },

  login(ctx) {
    const t = ctx.t;
    return layout(ctx, `
      <div class="auth-card">
        <h1>${esc(t('login'))}</h1>
        <form action="/login" method="post">
          <label>${esc(t('email'))}</label><input type="email" name="email" required>
          <label>${esc(t('password'))}</label><input type="password" name="password" required>
          <button class="btn btn-brand big" type="submit">${esc(t('login'))}</button>
        </form>
        <p class="muted small"><a href="/forgot">${esc(t('fw_link'))}</a></p>
        <p class="muted small">${esc(t('no_account'))} <a href="/register">${esc(t('register'))}</a></p>
        <div class="demo-box"><strong>${esc(t('demo_logins'))}</strong>
          <ul><li>Admin: admin@mooz.store / admin123</li>
          <li>Satici: moda@mooz.store / satici123</li></ul>
        </div>
      </div>`);
  },

  forgot(ctx) {
    const t = ctx.t;
    return layout(ctx, `
      <div class="auth-card">
        <h1>${esc(t('fw_title'))}</h1>
        <p class="muted small">${esc(t('fw_sub'))}</p>
        <form action="/forgot" method="post">
          <label>${esc(t('email'))}</label><input type="email" name="email" required>
          <button class="btn btn-brand big" type="submit">${esc(t('fw_send'))}</button>
        </form>
        <p class="muted small"><a href="/login">&larr; ${esc(t('login'))}</a></p>
      </div>`);
  },

  resetPassword(ctx, { token }) {
    const t = ctx.t;
    return layout(ctx, `
      <div class="auth-card">
        <h1>${esc(t('rp_title'))}</h1>
        <form action="/reset" method="post">
          <input type="hidden" name="token" value="${esc(token)}">
          <label>${esc(t('rp_new_pw'))}</label><input type="password" name="password" minlength="6" required>
          <button class="btn btn-brand big" type="submit">${esc(t('rp_save'))}</button>
        </form>
      </div>`);
  },

  register(ctx) {
    const t = ctx.t;
    return layout(ctx, `
      <div class="auth-card">
        <h1>${esc(t('register'))}</h1>
        <form action="/register" method="post">
          <label>${esc(t('name_store'))}</label><input type="text" name="name" required>
          <label>${esc(t('email'))}</label><input type="email" name="email" required>
          <label>${esc(t('password'))}</label><input type="password" name="password" required>
          <label>${esc(t('account_type'))}</label>
          <div class="radio-row">
            <label class="radio"><input type="radio" name="role" value="buyer" checked> ${esc(t('buyer_opt'))}</label>
            <label class="radio"><input type="radio" name="role" value="seller"> ${esc(t('seller_opt'))}</label>
          </div>
          <button class="btn btn-brand big" type="submit">${esc(t('register'))}</button>
        </form>
        <p class="muted small">${esc(t('have_account'))} <a href="/login">${esc(t('login'))}</a></p>
      </div>`);
  },

  sellerDashboard(ctx, { store, productCount, earnings, salesChart }) {
    const t = ctx.t;
    let notice = '';
    if (!store) notice = `<p class="empty">${esc(t('sp_no_store'))}</p>`;
    else if (store.status === 'pending') notice = `<div class="notice warn">${t('sp_pending')}</div>`;
    else if (store.status === 'suspended') notice = `<div class="notice warn">${t('sp_suspended')}</div>`;
    else notice = `<div class="notice ok">${t('sp_active')} <a href="/store/${esc(store.slug)}">/store/${esc(store.slug)}</a></div>`;
    return layout(ctx, `
      <div class="panel-head seller">
        <div><h1>${esc(t('seller_panel'))}</h1><p class="muted">${esc(t('sp_hello'))} ${esc(ctx.user.name)} &middot; ${esc(t('sp_manage'))}</p></div>
        <a class="btn btn-brand" href="/seller/products/new">+ ${esc(t('sp_new_product'))}</a>
      </div>
      ${notice}
      ${ctx.newOrders ? `<div class="notice neworder">\u{1F514} <strong>${ctx.newOrders} ${esc(t('sp_new_orders'))}</strong> <a href="/seller/orders">${esc(t('sp_see_orders'))} &rarr;</a></div>` : ''}
      ${store ? `<div class="stat-row">
        <div class="stat"><div class="n">${productCount}</div><div class="l">${esc(t('sp_stat_products'))}</div></div>
        <div class="stat${ctx.newOrders ? ' hot' : ''}"><div class="n">${ctx.newOrders}</div><div class="l">${esc(t('sp_stat_neworder'))}</div></div>
        <div class="stat"><div class="n">${esc(store.slug)}</div><div class="l">${esc(t('sp_stat_address'))}</div></div>
      </div>
      ${earnings ? `<div class="sect-h"><h2>${esc(t('sp_earnings'))}</h2></div>
      <div class="stat-row">
        <div class="stat"><div class="n">${money(earnings.pending, 'EUR')}</div><div class="l">${esc(t('sp_earn_pending'))}</div></div>
        <div class="stat"><div class="n">${money(earnings.paid, 'EUR')}</div><div class="l">${esc(t('sp_earn_paid'))}</div></div>
      </div>
      <p class="muted small">${esc(t('sp_earn_note'))}</p>` : ''}
      ${salesChartCard(ctx, salesChart, t('ch_sales_seller'))}
      <div class="panel-links">
        <a class="btn btn-ghost" href="/seller/products">${esc(t('sp_manage_products'))}</a>
        <a class="btn btn-ghost nav-badge-wrap" href="/seller/orders">${esc(t('sp_incoming'))}${ctx.newOrders ? `<span class="nav-badge">${ctx.newOrders}</span>` : ''}</a>
        <a class="btn btn-ghost nav-badge-wrap" href="/seller/tickets">${esc(t('tk_nav'))}${ctx.openTickets ? `<span class="nav-badge">${ctx.openTickets}</span>` : ''}</a>
        <a class="btn btn-ghost nav-badge-wrap" href="/seller/returns">${esc(t('rt_nav'))}${ctx.openReturns ? `<span class="nav-badge">${ctx.openReturns}</span>` : ''}</a>
        <a class="btn btn-ghost" href="/seller/finance">${esc(t('sf_nav'))}</a>
        <a class="btn btn-ghost" href="/seller/ads">${esc(t('adv_nav'))}</a>
        <a class="btn btn-ghost" href="/seller/brands">${esc(t('brand_nav'))}</a>
        ${store.status === 'active' ? `<a class="btn btn-ghost" href="/store/${esc(store.slug)}">${esc(t('sp_view_store'))}</a>` : ''}
      </div>
      <div class="auth-card" style="max-width:none;margin:18px 0 0">
        <h3>\u{1F3E2} ${esc(t('kyc_title'))}</h3>
        <p class="muted small">${esc(t('kyc_desc'))}</p>
        <form action="/seller/kyc" method="post">
          <label>${esc(t('kyc_company'))}</label><input name="company_name" value="${esc(store.company_name || '')}" maxlength="120">
          <div class="form-row">
            <div><label>${esc(t('kyc_kbo'))}</label><input name="kbo" value="${esc(store.kbo || '')}" maxlength="40"></div>
            <div><label>${esc(t('kyc_vat'))}</label><input name="vat_number" value="${esc(store.vat_number || '')}" maxlength="40"></div>
          </div>
          <div class="form-row">
            <div><label>${esc(t('kyc_iban'))}</label><input name="iban" value="${esc(store.iban || '')}" maxlength="40"></div>
            <div><label>${esc(t('kyc_phone'))}</label><input name="phone" value="${esc(store.phone || '')}" maxlength="40"></div>
          </div>
          <button class="btn btn-brand" type="submit" style="margin-top:10px">${esc(t('save'))}</button>
        </form>
      </div>
      ${store.status === 'active' ? `
      <div class="auth-card" style="max-width:none;margin:18px 0 0">
        <h3>\u{1F3EA} ${esc(t('sp_my_site'))}</h3>
        <p class="muted small">${esc(t('sp_my_site_desc'))}</p>
        <ul class="store-urls">
          <li><strong>${esc(t('sp_subdomain'))}</strong> <code>${esc(store.slug)}.mooz.store</code> <span class="muted small">— ${esc(t('sp_when_live'))}</span></li>
          <li><strong>${esc(t('sp_test_now'))}</strong> <a href="http://${esc(store.slug)}.localhost:3000" target="_blank">${esc(store.slug)}.localhost:3000</a></li>
          <li><strong>${esc(t('sp_market_store'))}</strong> <a href="/store/${esc(store.slug)}">/store/${esc(store.slug)}</a></li>
        </ul>
        <form action="/seller/store" method="post">
          <label>${esc(t('sp_store_desc_label'))}</label>
          <textarea name="description" rows="2" placeholder="${esc(t('sp_store_desc_ph'))}">${esc(store.description || '')}</textarea>
          <label style="margin-top:12px">${esc(t('sf_cadence_label'))}</label>
          <p class="muted small" style="margin:2px 0 6px">${esc(t('sf_cadence_desc'))} ${(ctx.allowedDays || []).join(', ')}</p>
          <input name="settlement_days" value="${esc((store.settlement_days || ''))}" placeholder="${(ctx.allowedDays || []).join(',')}" maxlength="60">
          <button class="btn btn-brand" type="submit" style="margin-top:10px">${esc(t('save'))}</button>
        </form>
      </div>` : ''}` : ''}`);
  },

  sellerProducts(ctx, { products }) {
    const t = ctx.t;
    const incomplete = products.filter(p => p.offer_status === 'incomplete').length;
    const rows = products.map(p => {
      const badge = p.offer_status === 'incomplete'
        ? `<span class="badge warn">${esc(t('offer_incomplete'))}</span>`
        : (p.offer_status === 'active' ? `<span class="badge ok">${esc(t('offer_active'))}</span>` : '');
      const offerAct = p.offer_id
        ? `<a class="btn btn-light btn-sm" href="/seller/offers/${p.offer_id}/edit">${p.offer_status === 'incomplete' ? esc(t('offer_complete')) : esc(t('offer_edit'))}</a>`
        : '';
      const bb = p.buybox
        ? `<span class="badge ok" title="${esc(t('bb_win_tip'))}">\u{1F3C6} ${esc(p.buybox_country || t('bb_won'))}</span>`
        : (p.catalog_product_id ? `<span class="muted small">${esc(t('bb_lost'))}</span>` : '');
      return `<tr>
      <td><span class="pemoji">${p.emoji || ''}</span> ${esc(p.name)}${p.ean && !String(p.ean).startsWith('MOOZ-') ? `<br><span class="muted small">EAN ${esc(p.ean)}</span>` : ''}</td>
      <td>${esc(p.cat_name || '-')}</td>
      <td><strong>${money(p.price_cents, p.currency)}</strong></td>
      <td>${p.stock}</td>
      <td>${bb}</td>
      <td>${badge}</td>
      <td class="actions">${offerAct}
        <form action="/seller/products/${p.id}/delete" method="post" style="display:inline" onsubmit="return confirm('Bu urunu sil?')"><button class="link-danger" type="submit">Sil</button></form></td>
    </tr>`;
    }).join('');
    return layout(ctx, `
      <div class="panel-head seller">
        <div><h1>Urunlerim</h1><p class="muted">${products.length} urun</p></div>
        <a class="btn btn-brand" href="/seller/products/new">+ Yeni Urun</a>
      </div>
      ${incomplete ? `<div class="notice warn">${esc(t('offer_incomplete_note').replace('{n}', incomplete))}</div>` : ''}
      ${products.length ? `<div class="table-wrap"><table class="ptable">
        <thead><tr><th>Urun</th><th>Kategori</th><th>Fiyat</th><th>Stok</th><th>${esc(t('bb_col'))}</th><th>${esc(t('offer_col_status'))}</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>`
        : '<p class="empty">Henuz urunun yok. <a href="/seller/products/new">Ilk urununu ekle &rarr;</a></p>'}`);
  },

  // Adim 1: EAN kutusu (once EAN, baska alan yok)
  newProductEan(ctx) {
    const t = ctx.t;
    return layout(ctx, `
      <a class="back" href="/seller/products">&larr; Urunlerim</a>
      <div class="auth-card">
        <h1>${esc(t('ean_step_title'))}</h1>
        <p class="muted">${esc(t('ean_step_desc'))}</p>
        <form action="/seller/products/lookup" method="post">
          <label>EAN / barkod</label>
          <input type="text" name="ean" required placeholder="8712345678901" autofocus inputmode="numeric">
          <button class="btn btn-brand big" type="submit" style="margin-top:10px">${esc(t('ean_continue'))} &rarr;</button>
        </form>
        <p class="muted small" style="margin-top:12px">${esc(t('ean_no_ean'))}
          <a href="/seller/products/new?ean=NONE-${Date.now()}">${esc(t('ean_no_ean_link'))} &rarr;</a></p>
      </div>`);
  },

  // Ortak offer alanlari (GPSR + ulke + teslimat + fiyat/stok/durum) — form ve edit paylasir
  _offerFields(ctx, o) {
    const t = ctx.t;
    o = o || {};
    const cfg = require('./config');
    const curSel = o.currency || 'EUR';
    const cond = o.condition || 'new';
    const ownC = (o.ship_countries || '').split(',').filter(Boolean);
    const dd = o.delivery_days || '';
    const priceVal = o.price_cents ? (o.price_cents / 100).toFixed(2) : '';
    return `
      <div class="form-row">
        <div><label>${esc(t('offer_price'))} *</label><input type="text" name="price" required value="${priceVal}" placeholder="19,99"></div>
        <div><label>${esc(t('offer_stock'))}</label><input type="number" name="stock" value="${o.stock != null ? o.stock : 1}" min="0"></div>
        <div><label>${esc(t('offer_condition'))}</label><select name="condition">
          <option value="new"${cond === 'new' ? ' selected' : ''}>${esc(t('offer_cond_new'))}</option>
          <option value="used"${cond === 'used' ? ' selected' : ''}>${esc(t('offer_cond_used'))}</option></select></div>
      </div>
      <label>${esc(t('offer_countries'))} *</label>
      <div class="chk-row">
        ${cfg.shipCountryOptions.map(c => `<label class="chk"><input type="checkbox" name="ship_${c}" value="1"${ownC.includes(c) ? ' checked' : ''}> ${c}</label>`).join('')}
      </div>
      <label>${esc(t('offer_delivery'))} *</label>
      <select name="delivery_days">
        <option value="">${esc(t('offer_delivery_pick'))}</option>
        ${cfg.deliveryDayOptions.map(d => `<option value="${d}"${dd === d ? ' selected' : ''}>${d} ${esc(t('adv_days'))}</option>`).join('')}
      </select>
      <div class="gpsr-box">
        <h3>\u{1F6E1}\u{FE0F} ${esc(t('offer_gpsr_title'))}</h3>
        <p class="muted small">${esc(t('offer_gpsr_desc'))}</p>
        <label>${esc(t('offer_gpsr_name'))} *</label><input type="text" name="eu_resp_name" value="${esc(o.eu_resp_name || '')}" maxlength="120" placeholder="Orn: Mooz Store BV">
        <label>${esc(t('offer_gpsr_address'))} *</label><input type="text" name="eu_resp_address" value="${esc(o.eu_resp_address || '')}" maxlength="200" placeholder="Voormuide 60, 9000 Gent, BE">
        <div class="form-row">
          <div><label>${esc(t('offer_gpsr_email'))} *</label><input type="email" name="eu_resp_email" value="${esc(o.eu_resp_email || '')}" maxlength="120"></div>
          <div><label>${esc(t('offer_gpsr_phone'))}</label><input type="text" name="eu_resp_phone" value="${esc(o.eu_resp_phone || '')}" maxlength="40"></div>
        </div>
      </div>`;
  },

  // Adim 2: EAN sonucu — katalogda varsa (A) teklif formu, yoksa (C) yeni urun + teklif
  newProductForm(ctx, { ean, cat, cats }) {
    const t = ctx.t;
    const realEan = ean && !ean.startsWith('NONE-');
    const common = cat ? `
      <div class="notice">${esc(t('ean_found'))} <strong>${esc(cat.name)}</strong>${cat.brand ? ' · ' + esc(cat.brand) : ''}</div>
      <input type="hidden" name="catalog_product_id" value="${cat.id}">` : `
      <div class="notice warn">${esc(t('ean_not_found'))}</div>
      <label>${esc(t('offer_name'))} *</label><input type="text" name="name" required placeholder="Orn: Pamuklu Tisort">
      <label>${esc(t('offer_brand'))}</label><input type="text" name="brand" maxlength="80" placeholder="Orn: Mooz">
      <label>${esc(t('offer_category'))}</label>
      <select name="category_id"><option value="">${esc(t('offer_cat_pick'))}</option>
        ${cats.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
      <label>${esc(t('offer_images'))}</label>
      <input type="file" name="image_file" accept="image/png,image/jpeg,image/webp,image/gif">
      <input type="file" name="image_file2" accept="image/png,image/jpeg,image/webp,image/gif" style="margin-top:6px">
      <input type="file" name="image_file3" accept="image/png,image/jpeg,image/webp,image/gif" style="margin-top:6px">
      <label>${esc(t('offer_image_url'))}</label><input type="url" name="image_url" placeholder="https://.../resim.jpg">
      <label>${esc(t('offer_desc'))}</label><textarea name="description" rows="3"></textarea>`;
    return layout(ctx, `
      <a class="back" href="/seller/products/new">&larr; ${esc(t('ean_back'))}</a>
      <div class="auth-card wide">
        <h1>${esc(cat ? t('ean_add_offer') : t('ean_create_new'))}</h1>
        <p class="muted small">EAN: <code>${esc(realEan ? ean : t('ean_none'))}</code></p>
        <form action="/seller/products" method="post" enctype="multipart/form-data">
          <input type="hidden" name="ean" value="${esc(realEan ? ean : '')}">
          ${common}
          <input type="hidden" name="currency" value="EUR">
          ${pages._offerFields(ctx, null)}
          <button class="btn btn-brand big" type="submit" style="margin-top:12px">${esc(t('offer_publish'))}</button>
        </form>
      </div>`);
  },

  // Eksik/duzenlenecek offer formu
  offerEdit(ctx, { o, cp }) {
    const t = ctx.t;
    return layout(ctx, `
      <a class="back" href="/seller/products">&larr; Urunlerim</a>
      <div class="auth-card wide">
        <h1>${esc(t('offer_edit_title'))}</h1>
        <p class="muted">${esc(cp ? cp.name : '')}${cp && cp.ean && !String(cp.ean).startsWith('MOOZ-') ? ' · EAN ' + esc(cp.ean) : ''}</p>
        ${o.status === 'incomplete' ? `<div class="notice warn">${esc(t('offer_incomplete_fill'))}</div>` : ''}
        <form action="/seller/offers/${o.id}/edit" method="post">
          <input type="hidden" name="currency" value="${esc(o.currency || 'EUR')}">
          ${pages._offerFields(ctx, o)}
          <button class="btn btn-brand big" type="submit" style="margin-top:12px">${esc(ctx.t('save'))}</button>
        </form>
      </div>`);
  },

  adminDashboard(ctx, { stores, stats, finance, salesChart }) {
    const t = ctx.t;
    // Yetkiye gore bolum erisim linkleri
    const navLinks = [];
    if (ctx.hasPerm('staff')) navLinks.push(`<a class="btn btn-light" href="/admin/staff">${esc(t('ad_nav_staff'))}</a>`);
    if (ctx.hasPerm('staff')) navLinks.push(`<a class="btn btn-light" href="/admin/catalog">${esc(t('cat_nav'))}</a>`);
    if (ctx.hasPerm('staff')) navLinks.push(`<a class="btn btn-light" href="/admin/brands">${esc(t('brand_admin_nav'))}</a>`);
    if (ctx.hasPerm('marketing')) navLinks.push(`<a class="btn btn-light" href="/admin/coupons">${esc(t('ad_nav_coupons'))}</a>`);
    if (ctx.hasPerm('marketing')) navLinks.push(`<a class="btn btn-light" href="/admin/ads">${esc(t('adv_admin_nav'))}</a>`);
    if (ctx.hasPerm('finance')) navLinks.push(`<a class="btn btn-light" href="/admin/payments">${esc(t('pay_nav'))}</a>`);
    if (ctx.hasPerm('finance')) navLinks.push(`<a class="btn btn-light" href="/admin/payouts">${esc(t('po_nav'))}</a>`);
    if (ctx.hasPerm('finance')) navLinks.push(`<a class="btn btn-light" href="/admin/settlements">${esc(t('st_nav'))}</a>`);
    if (ctx.hasPerm('finance')) navLinks.push(`<a class="btn btn-light" href="/admin/returns">${esc(t('rt_nav'))}</a>`);
    if (ctx.hasPerm('support')) navLinks.push(`<a class="btn btn-light" href="/admin/orders">${esc(t('ao_nav'))}</a>`);
    if (ctx.hasPerm('support')) navLinks.push(`<a class="btn btn-light nav-badge-wrap" href="/admin/tickets">${esc(t('tk_nav'))}${ctx.adminOpenTickets ? `<span class="nav-badge">${ctx.adminOpenTickets}</span>` : ''}</a>`);
    const navBar = navLinks.length ? `<div class="admin-nav">${navLinks.join('')}</div>` : '';

    // Finans ozeti (sadece finance yetkisi)
    const financeBox = finance ? `
      <div class="sect-h"><h2>${esc(t('ad_finance'))}</h2></div>
      <div class="stat-row">
        <div class="stat"><div class="n">${money(finance.sales, 'EUR')}</div><div class="l">${esc(t('ad_revenue'))}</div></div>
        <div class="stat"><div class="n">${money(finance.commission, 'EUR')}</div><div class="l">${esc(t('ad_commission'))}</div></div>
        <div class="stat"><div class="n">${money(finance.payout, 'EUR')}</div><div class="l">${esc(t('ad_payout'))}</div></div>
      </div>` : '';

    // Magazalar (sadece sellers yetkisi)
    let storeBox = '';
    if (stores) {
      const rows = stores.map(s => {
        const badge = s.status === 'active' ? `<span class="badge ok">${esc(t('b_active'))}</span>`
          : s.status === 'pending' ? `<span class="badge warn">${esc(t('b_pending'))}</span>`
          : `<span class="badge off">${esc(t('b_suspended'))}</span>`;
        const actions = `${s.status !== 'active' ? `<form action="/admin/stores/${s.id}/approve" method="post"><button class="link-ok" type="submit">${esc(t('act_approve'))}</button></form>` : ''}${s.status === 'active' ? `<form action="/admin/stores/${s.id}/suspend" method="post"><button class="link-danger" type="submit">${esc(t('act_suspend'))}</button></form>` : ''}`;
        const kycDone = !!((s.company_name || '').trim() && (s.kbo || '').trim() && (s.iban || '').trim());
        const kycBadge = kycDone ? `<span class="badge ok">${esc(t('kyc_ok'))}</span>` : `<span class="badge warn">${esc(t('kyc_missing'))}</span>`;
        const kycDetails = `<details class="kyc-details"><summary class="muted small">${esc(t('kyc_title'))}</summary>
          <div class="muted small" style="padding:4px 0">
            ${esc(t('kyc_company'))}: ${esc(s.company_name || '-')}<br>
            ${esc(t('kyc_kbo'))}: ${esc(s.kbo || '-')} · ${esc(t('kyc_vat'))}: ${esc(s.vat_number || '-')}<br>
            IBAN: ${esc(s.iban || '-')} · ${esc(t('kyc_phone'))}: ${esc(s.phone || '-')}
          </div></details>`;
        return `<tr>
          <td><strong>${esc(s.name)}</strong><br><span class="muted small">/store/${esc(s.slug)}</span>${kycDetails}</td>
          <td class="small">${esc(s.owner_email)}</td>
          <td>${s.product_count}</td>
          <td>${badge}<br>${kycBadge}</td>
          <td class="actions">${actions}</td></tr>`;
      }).join('');
      storeBox = `
        <div class="sect-h"><h2>${esc(t('ad_stores'))}</h2></div>
        <div class="table-wrap"><table class="ptable">
          <thead><tr><th>${esc(t('th_store'))}</th><th>${esc(t('th_owner'))}</th><th>${esc(t('th_product'))}</th><th>${esc(t('status'))}</th><th>${esc(t('th_action'))}</th></tr></thead>
          <tbody>${rows}</tbody></table></div>`;
    }

    return layout(ctx, `
      <div class="panel-head admin"><div><h1>${esc(t('ad_title'))}</h1><p class="muted">${esc(t('ad_sub'))}</p></div></div>
      ${navBar}
      <div class="stat-row">
        <div class="stat"><div class="n">${stats.stores}</div><div class="l">${esc(t('ad_stat_stores'))}</div></div>
        <div class="stat"><div class="n">${stats.sellers}</div><div class="l">${esc(t('ad_stat_sellers'))}</div></div>
        <div class="stat"><div class="n">${stats.buyers}</div><div class="l">${esc(t('ad_stat_buyers'))}</div></div>
        <div class="stat"><div class="n">${stats.products}</div><div class="l">${esc(t('ad_stat_products'))}</div></div>
        <div class="stat"><div class="n">${stats.orders}</div><div class="l">${esc(t('ad_stat_orders'))}</div></div>
        <div class="stat"><div class="n">${money(stats.commission, 'EUR')}</div><div class="l">${esc(t('ad_commission'))}</div></div>
      </div>
      ${financeBox}
      ${salesChartCard(ctx, salesChart, t('ch_sales_admin'))}
      ${storeBox}`);
  },

  adminStaff(ctx, { staff, perms }) {
    const t = ctx.t;
    const permLabel = (key) => t('perm_' + key);
    const checkboxes = (prefix, current) => perms.map(([key]) => {
      const on = current === '*' || (',' + (current || '') + ',').includes(',' + key + ',');
      const dis = current === '*' ? ' disabled' : '';
      return `<label class="perm-chk"><input type="checkbox" name="${prefix}${key}"${on ? ' checked' : ''}${dis}> ${esc(permLabel(key))}</label>`;
    }).join('');

    const rows = staff.map(u => {
      const owner = u.email === 'admin@mooz.store';
      const permText = u.permissions === '*' ? `<span class="badge ok">${esc(t('st_all_owner'))}</span>`
        : (u.permissions ? u.permissions.split(',').filter(Boolean).map(k => esc(permLabel(k))).join(', ') : `<span class="muted">${esc(t('st_no_perms'))}</span>`);
      const editForm = owner ? `<span class="muted small">${esc(t('st_owner_locked'))}</span>` : `
        <form action="/admin/staff/${u.id}/perms" method="post" class="perm-form">
          <div class="perm-grid">${checkboxes('perm_', u.permissions)}</div>
          <button class="btn btn-light small" type="submit">${esc(t('save'))}</button>
        </form>
        <form action="/admin/staff/${u.id}/delete" method="post" onsubmit="return confirm('${esc(t('st_confirm_del'))}')">
          <button class="link-danger" type="submit">${esc(t('delete'))}</button>
        </form>`;
      return `<tr>
        <td><strong>${esc(u.name)}</strong><br><span class="muted small">${esc(u.email)}</span></td>
        <td>${permText}</td>
        <td class="actions">${editForm}</td></tr>`;
    }).join('');

    return layout(ctx, `
      <div class="panel-head admin"><div><h1>${esc(t('st_title'))}</h1><p class="muted">${esc(t('st_sub'))}</p></div>
        <a class="btn btn-light" href="/admin">&larr; ${esc(t('st_back'))}</a></div>

      <div class="sect-h"><h2>${esc(t('st_add'))}</h2></div>
      <form action="/admin/staff" method="post" class="form-card">
        <label>${esc(t('st_fullname'))}<input name="name" required></label>
        <label>${esc(t('email'))}<input name="email" type="email" required></label>
        <label>${esc(t('st_password6'))}<input name="password" type="password" minlength="6" required></label>
        <div class="field"><span class="flabel">${esc(t('st_perms'))}</span><div class="perm-grid">${checkboxes('perm_', '')}</div></div>
        <button class="btn btn-brand" type="submit">${esc(t('st_add_btn'))}</button>
      </form>

      <div class="sect-h"><h2>${esc(t('st_list'))}</h2></div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('th_person'))}</th><th>${esc(t('th_perms'))}</th><th>${esc(t('th_edit'))}</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`);
  },

  adminCoupons(ctx, { coupons }) {
    const t = ctx.t;
    const rows = coupons.length ? coupons.map(c => `<tr>
      <td><strong>${esc(c.code)}</strong></td>
      <td>%${c.percent}</td>
      <td>${c.active ? `<span class="badge ok">${esc(t('b_active'))}</span>` : `<span class="badge off">${esc(t('co_inactive'))}</span>`}</td>
      <td>${c.used_count} ${esc(t('co_times'))}</td>
      <td class="actions">
        <form action="/admin/coupons/${c.id}/toggle" method="post"><button class="link-ok" type="submit">${c.active ? esc(t('co_deactivate')) : esc(t('co_activate'))}</button></form>
        <form action="/admin/coupons/${c.id}/delete" method="post" onsubmit="return confirm('${esc(t('co_confirm_del'))}')"><button class="link-danger" type="submit">${esc(t('delete'))}</button></form>
      </td></tr>`).join('')
      : `<tr><td colspan="5" class="muted">${esc(t('co_none'))}</td></tr>`;

    return layout(ctx, `
      <div class="panel-head admin"><div><h1>${esc(t('co_title'))}</h1><p class="muted">${esc(t('co_sub'))}</p></div>
        <a class="btn btn-light" href="/admin">&larr; ${esc(t('st_back'))}</a></div>

      <div class="sect-h"><h2>${esc(t('co_new'))}</h2></div>
      <form action="/admin/coupons" method="post" class="form-card">
        <label>${esc(t('co_code_label'))}<input name="code" placeholder="HOSGELDIN10" required></label>
        <label>${esc(t('co_pct_label'))}<input name="percent" type="number" min="1" max="90" placeholder="10" required></label>
        <button class="btn btn-brand" type="submit">${esc(t('co_create_btn'))}</button>
      </form>

      <div class="sect-h"><h2>${esc(t('co_existing'))}</h2></div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('th_code'))}</th><th>${esc(t('th_discount'))}</th><th>${esc(t('status'))}</th><th>${esc(t('th_usage'))}</th><th>${esc(t('th_action'))}</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`);
  },

  adminPayments(ctx, { configs, providers }) {
    const t = ctx.t;
    const cards = configs.map(c => {
      const meta = providers[c.provider];
      const configured = meta.needs.every(f => (c[f] || '').trim().length > 0);
      const statusBadges = `
        ${configured ? `<span class="badge ok">${esc(t('pay_configured'))}</span>` : `<span class="badge warn">${esc(t('pay_not_configured'))}</span>`}
        ${c.active ? `<span class="badge ok">${esc(t('pay_active'))}</span>` : `<span class="badge off">${esc(t('pay_inactive'))}</span>`}`;
      // Anahtar alanlari (gizli olanlar bos gosterilir; girilmisse "dolu" ipucu)
      const fields = meta.needs.map(f => {
        const filled = (c[f] || '').trim().length > 0;
        // Metin kutusu (sifre degil): tarayici parola otomatik-doldurmasini onler,
        // ve yapistirdigin anahtari gorebilirsin.
        return `<label>${esc(meta.fieldLabels[f] || f)}${filled ? ` <span class="muted small">(${esc(t('pay_configured'))})</span>` : ''}
          <input type="text" name="${f}" placeholder="${filled ? '•••••••• (dolu)' : ''}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></label>`;
      }).join('');
      const toggleBtn = c.active
        ? `<form action="/admin/payments/${c.provider}/toggle" method="post"><button class="btn btn-light" type="submit">${esc(t('pay_deactivate'))}</button></form>`
        : `<form action="/admin/payments/${c.provider}/toggle" method="post"><button class="btn btn-brand" type="submit"${configured ? '' : ' disabled'}>${esc(t('pay_activate'))}</button></form>`;

      // Ortam degiskeninden yonetiliyorsa: salt-okunur bilgi goster (kalici)
      const body = c._fromEnv
        ? `<div class="notice ok" style="margin-top:12px">✓ ${esc(t('pay_env'))}<br><span class="muted small">${esc(t('pay_mode'))}: ${esc(c.mode === 'live' ? t('pay_mode_live') : t('pay_mode_test'))}</span></div>
           <div class="pay-actions"><a class="muted small" href="${esc(meta.docs)}" target="_blank" rel="noopener">${esc(t('pay_docs'))} ↗</a></div>`
        : `<form action="/admin/payments/${c.provider}/save" method="post" class="pay-form">
             ${fields}
             <label>${esc(t('pay_mode'))}
               <select name="mode">
                 <option value="test"${c.mode !== 'live' ? ' selected' : ''}>${esc(t('pay_mode_test'))}</option>
                 <option value="live"${c.mode === 'live' ? ' selected' : ''}>${esc(t('pay_mode_live'))}</option>
               </select>
             </label>
             <div class="pay-actions"><button class="btn btn-light" type="submit">${esc(t('pay_save'))}</button></div>
           </form>
           <div class="pay-actions">
             ${toggleBtn}
             <a class="muted small" href="${esc(meta.docs)}" target="_blank" rel="noopener">${esc(t('pay_docs'))} ↗</a>
           </div>`;

      return `<div class="pay-card">
        <div class="pay-head">
          <div><h3>${esc(meta.label)}</h3><span class="muted small">${esc(t('pay_region'))}: ${esc(meta.region)} · ${esc(t('pay_currency'))}: ${esc(meta.currencies.join(', '))}</span></div>
          <div class="pay-badges">${statusBadges}</div>
        </div>
        ${body}
      </div>`;
    }).join('');

    return layout(ctx, `
      <div class="panel-head admin"><div><h1>${esc(t('pay_title'))}</h1><p class="muted">${esc(t('pay_sub'))}</p></div>
        <a class="btn btn-light" href="/admin">&larr; ${esc(t('st_back'))}</a></div>
      <div class="notice warn">${esc(t('pay_note'))}</div>
      <p class="muted small">${esc(t('pay_secret_note'))}</p>
      <p class="muted small">${esc(t('pay_multi_note'))}</p>
      <div class="pay-grid">${cards}</div>`);
  },

  adminPayouts(ctx, { stores, history }) {
    const t = ctx.t;
    const active = stores.filter(s => s.pending_net > 0 || s.paid_net > 0 || s.pending_orders > 0);
    const list = active.length ? active : stores;
    const rows = list.map(s => {
      const payBtn = s.pending_net > 0
        ? `<form action="/admin/payouts/${s.id}/pay" method="post" onsubmit="return confirm('${esc(t('po_confirm'))} ${esc(s.name)}: ${money(s.pending_net, 'EUR')}?')" class="payout-form">
             <input type="text" name="note" placeholder="${esc(t('po_note_ph'))}" class="po-note">
             <button class="btn btn-brand" type="submit">${esc(t('po_mark_paid'))}</button>
           </form>`
        : `<span class="muted small">${esc(t('po_nothing'))}</span>`;
      return `<tr>
        <td><strong>${esc(s.name)}</strong><br><span class="muted small">${esc(s.owner_email)}</span></td>
        <td><strong>${money(s.pending_net, 'EUR')}</strong><br><span class="muted small">${s.pending_orders} ${esc(t('po_orders'))}</span></td>
        <td class="muted">${money(s.paid_net, 'EUR')}</td>
        <td class="actions">${payBtn}</td></tr>`;
    }).join('');

    const histRows = history.length ? history.map(h => `<tr>
      <td class="small">${esc((h.created_at || '').slice(0, 16))}</td>
      <td>${esc(h.store_name)}</td>
      <td><strong>${money(h.amount_cents, h.currency)}</strong></td>
      <td class="small muted">${esc(h.note || '')}</td></tr>`).join('')
      : `<tr><td colspan="4" class="muted">${esc(t('po_hist_none'))}</td></tr>`;

    return layout(ctx, `
      <div class="panel-head admin"><div><h1>${esc(t('po_title'))}</h1><p class="muted">${esc(t('po_sub'))}</p></div>
        <a class="btn btn-light" href="/admin">&larr; ${esc(t('st_back'))}</a></div>
      <div class="notice">${esc(t('po_info'))}</div>

      <div class="sect-h"><h2>${esc(t('po_balances'))}</h2></div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('th_store'))}</th><th>${esc(t('po_pending'))}</th><th>${esc(t('po_paid_total'))}</th><th>${esc(t('th_action'))}</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="4" class="muted">${esc(t('po_none'))}</td></tr>`}</tbody></table></div>

      <div class="sect-h"><h2>${esc(t('po_history'))}</h2></div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('po_th_date'))}</th><th>${esc(t('th_store'))}</th><th>${esc(t('po_th_amount'))}</th><th>${esc(t('po_th_note'))}</th></tr></thead>
        <tbody>${histRows}</tbody></table></div>`);
  },

  // Donemsel mahsuplasma + faturalandirma (finance)
  adminSettlements(ctx, { allowed, stores, due, settlements, invoices }) {
    const t = ctx.t;
    const dueRows = due.length ? due.map(s => `<tr>
      <td><strong>${esc(s.name)}</strong></td>
      <td class="small muted">${esc((s.settlement_days || '').trim() || t('st_all_days'))}</td>
      <td class="actions"><form action="/admin/settlements/run/${s.id}" method="post" onsubmit="return confirm('${esc(t('st_confirm_run'))} ${esc(s.name)}?')">
        <button class="btn btn-brand" type="submit">${esc(t('st_run_one'))}</button></form></td></tr>`).join('')
      : `<tr><td colspan="3" class="muted">${esc(t('st_due_none'))}</td></tr>`;

    const setRows = settlements.length ? settlements.map(s => `<tr>
      <td class="small">${esc((s.period_end || '').slice(0, 16))}</td>
      <td>${esc(s.store_name)}</td>
      <td class="small muted">${money(s.gross_cents, 'EUR')} − ${money(s.commission_cents, 'EUR')} − ${money(s.refunds_cents, 'EUR')}${s.ads_cents ? ' − ' + money(s.ads_cents, 'EUR') + ' (rekl.)' : ''}</td>
      <td><strong class="${s.net_cents < 0 ? 'neg' : ''}">${money(s.net_cents, 'EUR')}</strong></td>
      <td>${s.type === 'payout' ? `<span class="badge ok">${esc(t('st_payout'))}</span>` : `<span class="badge warn">${esc(t('st_invoice'))}</span>`}</td></tr>`).join('')
      : `<tr><td colspan="5" class="muted">${esc(t('st_none'))}</td></tr>`;

    const invRows = invoices.length ? invoices.map(i => `<tr>
      <td class="small">#${i.id} · ${esc((i.created_at || '').slice(0, 16))}</td>
      <td>${esc(i.store_name)}</td>
      <td><strong>${money(i.amount_cents, i.currency)}</strong></td>
      <td>${i.status === 'open'
        ? `<form action="/admin/invoices/${i.id}/paid" method="post" onsubmit="return confirm('${esc(t('st_confirm_paid'))}')"><button class="btn btn-light" type="submit">${esc(t('st_mark_paid'))}</button></form>`
        : `<span class="badge ok">${esc(t('st_paid'))} ${esc((i.paid_at || '').slice(0, 10))}</span>`}</td></tr>`).join('')
      : `<tr><td colspan="4" class="muted">${esc(t('st_inv_none'))}</td></tr>`;

    return layout(ctx, `
      <div class="panel-head admin"><div><h1>${esc(t('st_title'))}</h1><p class="muted">${esc(t('st_sub'))}</p></div>
        <a class="btn btn-light" href="/admin">&larr; ${esc(t('st_back'))}</a></div>
      <div class="notice">${esc(t('st_info'))}</div>

      <div class="auth-card" style="max-width:none">
        <h3>${esc(t('st_days_title'))}</h3>
        <p class="muted small">${esc(t('st_days_desc'))}</p>
        <form action="/admin/settlements/days" method="post" style="display:flex;gap:8px;align-items:center">
          <input name="days" value="${esc(allowed)}" placeholder="1,15" maxlength="60" style="max-width:200px">
          <button class="btn btn-brand" type="submit">${esc(t('save'))}</button>
        </form>
      </div>

      <div class="sect-h"><h2>${esc(t('st_due_title'))}</h2>
        ${due.length ? `<form action="/admin/settlements/run" method="post" onsubmit="return confirm('${esc(t('st_confirm_run_all'))}')"><button class="btn btn-brand" type="submit">${esc(t('st_run_all'))} (${due.length})</button></form>` : ''}</div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('th_store'))}</th><th>${esc(t('st_cadence'))}</th><th>${esc(t('th_action'))}</th></tr></thead>
        <tbody>${dueRows}</tbody></table></div>

      <div class="sect-h"><h2>${esc(t('st_inv_title'))}</h2></div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('st_th_invoice'))}</th><th>${esc(t('th_store'))}</th><th>${esc(t('po_th_amount'))}</th><th>${esc(t('th_action'))}</th></tr></thead>
        <tbody>${invRows}</tbody></table></div>

      <div class="sect-h"><h2>${esc(t('st_hist_title'))}</h2></div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('po_th_date'))}</th><th>${esc(t('th_store'))}</th><th>${esc(t('st_breakdown'))}</th><th>${esc(t('st_net'))}</th><th>${esc(t('st_type'))}</th></tr></thead>
        <tbody>${setRows}</tbody></table></div>`);
  },

  // Satici: finans ekstre (bekleyen + mahsuplasma + fatura + odeme)
  sellerFinance(ctx, { pendingNet, settlements, invoices, payouts, days, allowed }) {
    const t = ctx.t;
    const back = `<a class="back" href="/seller">&larr; ${esc(t('seller_panel'))}</a>`;
    const setRows = settlements.length ? settlements.map(s => `<tr>
      <td class="small">${esc((s.period_end || '').slice(0, 16))}</td>
      <td class="small muted">${money(s.gross_cents, 'EUR')} − ${money(s.commission_cents, 'EUR')} − ${money(s.refunds_cents, 'EUR')}${s.ads_cents ? ' − ' + money(s.ads_cents, 'EUR') + ' (rekl.)' : ''}</td>
      <td><strong class="${s.net_cents < 0 ? 'neg' : ''}">${money(s.net_cents, 'EUR')}</strong></td>
      <td>${s.type === 'payout' ? `<span class="badge ok">${esc(t('st_payout'))}</span>` : `<span class="badge warn">${esc(t('st_invoice'))}</span>`}</td></tr>`).join('')
      : `<tr><td colspan="4" class="muted">${esc(t('st_none'))}</td></tr>`;
    const invRows = invoices.length ? invoices.map(i => `<tr>
      <td class="small">#${i.id} · ${esc((i.created_at || '').slice(0, 16))}</td>
      <td><strong>${money(i.amount_cents, i.currency)}</strong></td>
      <td>${i.status === 'open' ? `<span class="badge warn">${esc(t('st_open'))}</span>` : `<span class="badge ok">${esc(t('st_paid'))}</span>`}</td></tr>`).join('')
      : `<tr><td colspan="3" class="muted">${esc(t('st_inv_none'))}</td></tr>`;
    const payRows = payouts.length ? payouts.map(p => `<tr>
      <td class="small">${esc((p.created_at || '').slice(0, 16))}</td>
      <td><strong>${money(p.amount_cents, p.currency)}</strong></td>
      <td class="small muted">${esc(p.note || '')}</td></tr>`).join('')
      : `<tr><td colspan="3" class="muted">${esc(t('po_hist_none'))}</td></tr>`;

    return layout(ctx, `
      ${back}
      <div class="panel-head seller"><div><h1>${esc(t('sf_title'))}</h1><p class="muted">${esc(t('sf_sub'))}</p></div></div>
      <div class="stat-row">
        <div class="stat-box"><div class="stat-k">${esc(t('sf_pending'))}</div><div class="stat-v">${money(pendingNet, 'EUR')}</div></div>
        <div class="stat-box"><div class="stat-k">${esc(t('st_cadence'))}</div><div class="stat-v small">${(days || []).join(', ')}</div></div>
      </div>
      <p class="muted small">${esc(t('sf_cadence_note'))} <a href="/seller">${esc(t('sf_change'))}</a></p>

      <div class="sect-h"><h2>${esc(t('st_inv_title'))}</h2></div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('st_th_invoice'))}</th><th>${esc(t('po_th_amount'))}</th><th>${esc(t('st_status'))}</th></tr></thead>
        <tbody>${invRows}</tbody></table></div>

      <div class="sect-h"><h2>${esc(t('sf_settlements'))}</h2></div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('po_th_date'))}</th><th>${esc(t('st_breakdown'))}</th><th>${esc(t('st_net'))}</th><th>${esc(t('st_type'))}</th></tr></thead>
        <tbody>${setRows}</tbody></table></div>

      <div class="sect-h"><h2>${esc(t('sf_payouts'))}</h2></div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('po_th_date'))}</th><th>${esc(t('po_th_amount'))}</th><th>${esc(t('po_th_note'))}</th></tr></thead>
        <tbody>${payRows}</tbody></table></div>`);
  },

  // ===== REKLAMLAR =====
  adBadge(ctx, st) {
    const t = ctx.t;
    const map = { pending: ['warn', 'ad_st_pending'], active: ['ok', 'ad_st_active'], rejected: ['off', 'ad_st_rejected'], ended: ['info', 'ad_st_ended'] };
    const m = map[st] || map.pending;
    return `<span class="badge ${m[0]}">${esc(t(m[1]))}</span>`;
  },

  // Satici: reklamlarim
  sellerAds(ctx, { rows }) {
    const t = ctx.t;
    const back = `<a class="back" href="/seller">&larr; ${esc(t('seller_panel'))}</a>`;
    const body = rows.length ? rows.map(a => `<tr>
      <td>${a.type === 'banner' ? '\u{1F5BC}\u{FE0F} ' + esc(t('adv_type_banner')) : '\u2B50 ' + esc(t('adv_type_sponsored'))}</td>
      <td>${a.type === 'banner'
        ? (a.image ? `<img src="${esc(a.image)}" alt="" style="height:34px;border-radius:6px">` : '—') + (a.placement === 'category' && a.cat_slug ? ` <span class="muted small">(${esc(a.cat_slug)})</span>` : '')
        : esc(a.product_name || '—')}</td>
      <td class="small">${a.days} ${esc(t('adv_days'))}</td>
      <td><strong>${money(a.price_cents, a.currency)}</strong></td>
      <td>${pages.adBadge(ctx, a.status)}${a.status === 'rejected' && a.reject_note ? `<br><span class="muted small">${esc(a.reject_note)}</span>` : ''}
        ${a.starts_at ? `<br><span class="muted small">${esc((a.starts_at || '').slice(0, 10))} → ${esc((a.ends_at || '').slice(0, 10))}</span>` : ''}</td>
      <td class="actions">${a.status === 'pending'
        ? `<form action="/seller/ads/${a.id}/cancel" method="post" onsubmit="return confirm('${esc(t('adv_confirm_cancel'))}')"><button class="link-danger" type="submit">${esc(t('adv_cancel'))}</button></form>`
        : ''}</td></tr>`).join('')
      : `<tr><td colspan="6" class="muted">${esc(t('adv_none'))}</td></tr>`;
    return layout(ctx, `
      ${back}
      <div class="panel-head seller"><div><h1>${esc(t('adv_title'))}</h1><p class="muted">${esc(t('adv_sub'))}</p></div>
        <a class="btn btn-brand" href="/seller/ads/new">+ ${esc(t('adv_new'))}</a></div>
      <div class="notice">${esc(t('adv_info_seller'))}</div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('adv_col_type'))}</th><th>${esc(t('adv_col_subject'))}</th><th>${esc(t('adv_col_dur'))}</th><th>${esc(t('po_th_amount'))}</th><th>${esc(t('st_status'))}</th><th></th></tr></thead>
        <tbody>${body}</tbody></table></div>`);
  },

  // Satici: yeni reklam formu
  sellerAdNew(ctx, { products, cats, priceSponsored, priceBanner }) {
    const t = ctx.t;
    const back = `<a class="back" href="/seller/ads">&larr; ${esc(t('adv_title'))}</a>`;
    const prodOpts = products.length
      ? products.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')
      : '';
    const catOpts = cats.map(c => `<option value="${esc(c.slug)}">${esc(c.name)}</option>`).join('');
    return layout(ctx, `
      ${back}
      <div class="panel-head seller"><div><h1>${esc(t('adv_new'))}</h1><p class="muted">${esc(t('adv_new_sub'))}</p></div></div>
      <div class="auth-card" style="max-width:none">
        <form action="/seller/ads" method="post" enctype="multipart/form-data" id="adform">
          <label>${esc(t('adv_type'))}</label>
          <div class="ad-type-row">
            <label class="ad-type-opt"><input type="radio" name="type" value="sponsored" checked onchange="adToggle()"> \u2B50 ${esc(t('adv_type_sponsored'))} <span class="muted small">— ${money(priceSponsored, 'EUR')}/${esc(t('adv_day'))}</span></label>
            <label class="ad-type-opt"><input type="radio" name="type" value="banner" onchange="adToggle()"> \u{1F5BC}\u{FE0F} ${esc(t('adv_type_banner'))} <span class="muted small">— ${money(priceBanner, 'EUR')}/${esc(t('adv_day'))}</span></label>
          </div>

          <div id="ad-sponsored">
            <label>${esc(t('adv_pick_product'))}</label>
            ${products.length ? `<select name="product_id">${prodOpts}</select>`
              : `<p class="muted">${esc(t('adv_no_products'))} <a href="/seller/products/new">${esc(t('adv_add_product'))} &rarr;</a></p>`}
          </div>

          <div id="ad-banner" style="display:none">
            <label>${esc(t('adv_image'))}</label>
            <input type="file" name="ad_image" accept="image/*">
            <p class="muted small">${esc(t('adv_image_hint'))}</p>
            <label>${esc(t('adv_target'))}</label>
            <input type="url" name="target_url" placeholder="https://...">
            <label>${esc(t('adv_placement'))}</label>
            <select name="placement" onchange="adCatToggle()" id="ad-placement">
              <option value="home">${esc(t('adv_place_home'))}</option>
              <option value="category">${esc(t('adv_place_cat'))}</option>
            </select>
            <div id="ad-cat" style="display:none">
              <label>${esc(t('adv_category'))}</label>
              <select name="cat_slug">${catOpts}</select>
            </div>
          </div>

          <label style="margin-top:12px">${esc(t('adv_duration'))}</label>
          <input type="number" name="days" id="ad-days" value="7" min="1" max="30" step="1" oninput="adCalc()" style="max-width:140px">
          <p class="ad-total">${esc(t('adv_total'))}: <strong id="ad-total-v">—</strong></p>

          <button class="btn btn-brand" type="submit" style="margin-top:10px">${esc(t('adv_submit'))}</button>
          <p class="muted small" style="margin-top:6px">${esc(t('adv_submit_note'))}</p>
        </form>
      </div>
      <script>
        var AD_SP=${priceSponsored}, AD_BN=${priceBanner};
        function adToggle(){var b=document.querySelector('input[name=type]:checked').value==='banner';
          document.getElementById('ad-banner').style.display=b?'block':'none';
          document.getElementById('ad-sponsored').style.display=b?'none':'block';adCalc();}
        function adCatToggle(){document.getElementById('ad-cat').style.display=document.getElementById('ad-placement').value==='category'?'block':'none';}
        function adCalc(){var b=document.querySelector('input[name=type]:checked').value==='banner';
          var d=parseInt(document.getElementById('ad-days').value)||0;var c=(b?AD_BN:AD_SP)*d;
          document.getElementById('ad-total-v').textContent=(c/100).toFixed(2)+' €';}
        adCalc();
      </script>`);
  },

  // Admin: reklam yonetimi
  adminAds(ctx, { rows, revenue, priceSponsored, priceBanner }) {
    const t = ctx.t;
    const body = rows.length ? rows.map(a => `<tr>
      <td><strong>${esc(a.store_name)}</strong></td>
      <td>${a.type === 'banner' ? '\u{1F5BC}\u{FE0F} ' + esc(t('adv_type_banner')) : '\u2B50 ' + esc(t('adv_type_sponsored'))}</td>
      <td>${a.type === 'banner'
        ? (a.image ? `<img src="${esc(a.image)}" alt="" style="height:38px;border-radius:6px">` : '—') + (a.cat_slug ? ` <span class="muted small">(${esc(a.cat_slug)})</span>` : '')
        : esc(a.product_name || '—')}</td>
      <td class="small">${a.days} ${esc(t('adv_days'))}</td>
      <td><strong>${money(a.price_cents, a.currency)}</strong></td>
      <td>${pages.adBadge(ctx, a.status)}${a.starts_at ? `<br><span class="muted small">${esc((a.starts_at || '').slice(0, 10))} → ${esc((a.ends_at || '').slice(0, 10))}</span>` : ''}</td>
      <td class="actions">${a.status === 'pending'
        ? `<form action="/admin/ads/${a.id}/approve" method="post" style="display:inline"><button class="btn btn-brand" type="submit">${esc(t('adv_approve'))}</button></form>
           <form action="/admin/ads/${a.id}/reject" method="post" style="display:inline" onsubmit="return confirm('${esc(t('adv_confirm_reject'))}')"><input type="hidden" name="note" value="icerik"><button class="link-danger" type="submit">${esc(t('adv_reject'))}</button></form>`
        : a.status === 'active'
        ? `<form action="/admin/ads/${a.id}/stop" method="post" onsubmit="return confirm('${esc(t('adv_confirm_stop'))}')"><button class="link-danger" type="submit">${esc(t('adv_stop'))}</button></form>`
        : ''}</td></tr>`).join('')
      : `<tr><td colspan="7" class="muted">${esc(t('adv_none'))}</td></tr>`;
    return layout(ctx, `
      <div class="panel-head admin"><div><h1>${esc(t('adv_admin_title'))}</h1><p class="muted">${esc(t('adv_admin_sub'))}</p></div>
        <a class="btn btn-light" href="/admin">&larr; ${esc(t('st_back'))}</a></div>
      <div class="stat-row">
        <div class="stat-box"><div class="stat-k">${esc(t('adv_revenue'))}</div><div class="stat-v">${money(revenue, 'EUR')}</div></div>
      </div>
      <div class="auth-card" style="max-width:none">
        <h3>${esc(t('adv_prices_title'))}</h3>
        <p class="muted small">${esc(t('adv_prices_desc'))}</p>
        <form action="/admin/ads/prices" method="post" class="ad-price-form">
          <div><label>${esc(t('adv_type_sponsored'))} (€/${esc(t('adv_day'))})</label>
            <input type="number" name="sponsored" value="${(priceSponsored / 100).toFixed(2)}" min="0" step="0.01"></div>
          <div><label>${esc(t('adv_type_banner'))} (€/${esc(t('adv_day'))})</label>
            <input type="number" name="banner" value="${(priceBanner / 100).toFixed(2)}" min="0" step="0.01"></div>
          <button class="btn btn-brand" type="submit">${esc(t('save'))}</button>
        </form>
      </div>
      <div class="sect-h"><h2>${esc(t('adv_all'))}</h2></div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('th_store'))}</th><th>${esc(t('adv_col_type'))}</th><th>${esc(t('adv_col_subject'))}</th><th>${esc(t('adv_col_dur'))}</th><th>${esc(t('po_th_amount'))}</th><th>${esc(t('st_status'))}</th><th>${esc(t('th_action'))}</th></tr></thead>
        <tbody>${body}</tbody></table></div>`);
  },

  // Katalog gorunurlugu (read-only) — EAN/offer modelinin temeli
  adminCatalog(ctx, { rows, stats }) {
    const t = ctx.t;
    const body = rows.length ? rows.map(cp => `<tr>
      <td class="small"><code>${esc(cp.ean || '—')}</code></td>
      <td><strong>${esc(cp.name)}</strong></td>
      <td class="muted small">${esc(cp.cat_name || '—')}</td>
      <td style="text-align:center">${cp.seller_count}</td>
      <td style="text-align:center">${cp.offer_count}</td></tr>`).join('')
      : `<tr><td colspan="5" class="muted">${esc(t('cat_none'))}</td></tr>`;
    return layout(ctx, `
      <div class="panel-head admin"><div><h1>${esc(t('cat_title'))}</h1><p class="muted">${esc(t('cat_sub'))}</p></div>
        <a class="btn btn-light" href="/admin">&larr; ${esc(t('st_back'))}</a></div>
      <div class="notice">${esc(t('cat_info'))}</div>
      <div class="stat-row">
        <div class="stat-box"><div class="stat-k">${esc(t('cat_stat_catalog'))}</div><div class="stat-v">${stats.catalog}</div></div>
        <div class="stat-box"><div class="stat-k">${esc(t('cat_stat_offers'))}</div><div class="stat-v">${stats.offers}</div></div>
        <div class="stat-box"><div class="stat-k">${esc(t('cat_stat_incomplete'))}</div><div class="stat-v ${stats.incomplete ? 'neg' : ''}">${stats.incomplete}</div></div>
      </div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('cat_col_ean'))}</th><th>${esc(t('cat_col_name'))}</th><th>${esc(t('cat_col_cat'))}</th><th>${esc(t('cat_col_sellers'))}</th><th>${esc(t('cat_col_offers'))}</th></tr></thead>
        <tbody>${body}</tbody></table></div>`);
  },

  // ===== MARKA KAYDI =====
  brandBadge(ctx, st) {
    const t = ctx.t;
    const map = { pending: ['warn', 'brand_st_pending'], approved: ['ok', 'brand_st_approved'], rejected: ['off', 'brand_st_rejected'] };
    const m = map[st] || map.pending;
    return `<span class="badge ${m[0]}">${esc(t(m[1]))}</span>`;
  },

  // Satici: marka basvurularim
  sellerBrands(ctx, { rows }) {
    const t = ctx.t;
    const back = `<a class="back" href="/seller">&larr; ${esc(t('seller_panel'))}</a>`;
    const body = rows.length ? rows.map(b => `<tr>
      <td><strong>${esc(b.name)}</strong></td>
      <td>${pages.brandBadge(ctx, b.status)}</td>
      <td class="small muted">${esc((b.created_at || '').slice(0, 10))}</td></tr>`).join('')
      : `<tr><td colspan="3" class="muted">${esc(t('brand_none'))}</td></tr>`;
    return layout(ctx, `
      ${back}
      <div class="panel-head seller"><div><h1>${esc(t('brand_title'))}</h1><p class="muted">${esc(t('brand_sub'))}</p></div></div>
      <div class="notice">${esc(t('brand_info'))}</div>
      <div class="auth-card" style="max-width:none">
        <h3>${esc(t('brand_apply'))}</h3>
        <form action="/seller/brands" method="post" style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
          <div style="flex:1;min-width:200px"><label>${esc(t('brand_name'))}</label><input name="name" required maxlength="80" placeholder="Orn: Bambi Bet"></div>
          <button class="btn btn-brand" type="submit">${esc(t('brand_apply_btn'))}</button>
        </form>
      </div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('brand_name'))}</th><th>${esc(t('st_status'))}</th><th>${esc(t('po_th_date'))}</th></tr></thead>
        <tbody>${body}</tbody></table></div>`);
  },

  // Admin: marka basvurulari
  adminBrands(ctx, { rows }) {
    const t = ctx.t;
    const body = rows.length ? rows.map(b => `<tr>
      <td><strong>${esc(b.name)}</strong></td>
      <td>${esc(b.store_name || '—')}</td>
      <td>${pages.brandBadge(ctx, b.status)}</td>
      <td style="text-align:center">${b.gated_count || 0}</td>
      <td class="actions">${b.status === 'pending'
        ? `<form action="/admin/brands/${b.id}/approve" method="post" style="display:inline"><button class="btn btn-brand" type="submit">${esc(t('brand_approve'))}</button></form>
           <form action="/admin/brands/${b.id}/reject" method="post" style="display:inline" onsubmit="return confirm('${esc(t('brand_confirm_reject'))}')"><button class="link-danger" type="submit">${esc(t('brand_reject'))}</button></form>`
        : b.status === 'approved'
        ? `<form action="/admin/brands/${b.id}/revoke" method="post" onsubmit="return confirm('${esc(t('brand_confirm_revoke'))}')"><button class="link-danger" type="submit">${esc(t('brand_revoke'))}</button></form>`
        : ''}</td></tr>`).join('')
      : `<tr><td colspan="5" class="muted">${esc(t('brand_none'))}</td></tr>`;
    return layout(ctx, `
      <div class="panel-head admin"><div><h1>${esc(t('brand_admin_title'))}</h1><p class="muted">${esc(t('brand_admin_sub'))}</p></div>
        <a class="btn btn-light" href="/admin">&larr; ${esc(t('st_back'))}</a></div>
      <div class="notice">${esc(t('brand_admin_info'))}</div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('brand_name'))}</th><th>${esc(t('th_store'))}</th><th>${esc(t('st_status'))}</th><th>${esc(t('brand_gated'))}</th><th>${esc(t('th_action'))}</th></tr></thead>
        <tbody>${body}</tbody></table></div>`);
  },

  // Iade yonetimi (finance). Magaza-odakli akis: admin hakem + para (son onay).
  adminReturns(ctx, { rows, autoRefund }) {
    const t = ctx.t;
    const body = rows.length ? rows.map(r => {
      const amount = money(r.subtotal_cents, r.so_currency);
      const provLabel = (r.payment_method === 'mollie' || r.payment_method === 'stripe')
        ? (payment.PROVIDERS[r.payment_method] ? payment.PROVIDERS[r.payment_method].label : r.payment_method)
        : t('rt_manual_src');
      const fullAmt = (r.subtotal_cents / 100).toFixed(2);
      // 'approved' = satici saglam teslim aldi, admin son odemeyi onaylar; 'requested' = admin dogrudan mudahale
      const canRefund = r.status === 'approved' || r.status === 'requested';
      const canReject = ['requested', 'approved', 'disputed'].includes(r.status);
      let actions = '';
      if (canRefund) actions += `
        <form action="/admin/returns/${r.id}/refund" method="post" onsubmit="return confirm('${esc(t('rt_confirm_refund'))}')" class="ret-form">
          <input type="number" name="amount" value="${fullAmt}" min="0.01" max="${fullAmt}" step="0.01" class="po-note" title="${esc(t('rt_amount_hint'))}" style="width:90px">
          <button class="btn btn-brand" type="submit">${esc(t('rt_refund_btn'))}</button>
        </form>`;
      if (canReject) actions += `
        <form action="/admin/returns/${r.id}/reject" method="post" onsubmit="return confirm('${esc(t('rt_confirm_reject'))}')" class="ret-form">
          <button class="btn btn-light" type="submit">${esc(t('rt_reject_btn'))}</button>
        </form>`;
      if (!actions) actions = `<span class="muted small">${r.refund_ref ? esc(t('rt_ref')) + ': ' + esc(r.refund_ref) : ''}${r.admin_note ? ' · ' + esc(r.admin_note) : ''}</span>`;
      if (r.ticket_id) actions += `<a class="btn btn-ghost small" href="/tickets/${r.ticket_id}">${esc(t('rt_view_ticket'))}</a>`;
      const notes = [r.reason ? esc(r.reason) : '', r.seller_note ? '<span class="muted small">\u{1F3EA} ' + esc(r.seller_note) + '</span>' : ''].filter(Boolean).join('<br>');
      return `<tr>
        <td class="small">${esc((r.created_at || '').slice(0, 16))}<br>#${r.order_id}</td>
        <td>${esc(r.store_name)}<br><span class="muted small">${esc(r.buyer_email)}</span></td>
        <td><strong>${amount}</strong><br><span class="muted small">${esc(provLabel)}</span></td>
        <td class="small">${notes || '-'}</td>
        <td>${rtBadge(ctx, r.status)}</td>
        <td class="actions">${actions}</td></tr>`;
    }).join('') : `<tr><td colspan="6" class="muted">${esc(t('rt_none'))}</td></tr>`;

    const toggle = `
      <div class="notice ${autoRefund ? 'ok' : ''}">
        <strong>${esc(t('rt_auto_title'))}:</strong> ${autoRefund ? esc(t('rt_auto_on')) : esc(t('rt_auto_off'))} — ${esc(t('rt_auto_desc'))}
        <form action="/admin/returns/auto-refund" method="post" style="display:inline;margin-left:8px">
          <input type="hidden" name="enabled" value="${autoRefund ? '0' : '1'}">
          <button class="btn ${autoRefund ? 'btn-light' : 'btn-brand'} small" type="submit">${autoRefund ? esc(t('rt_auto_turn_off')) : esc(t('rt_auto_turn_on'))}</button>
        </form>
      </div>`;

    return layout(ctx, `
      <div class="panel-head admin"><div><h1>${esc(t('rt_title'))}</h1><p class="muted">${esc(t('rt_sub'))}</p></div>
        <a class="btn btn-light" href="/admin">&larr; ${esc(t('st_back'))}</a></div>
      ${toggle}
      <div class="notice">${esc(t('rt_info'))}</div>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('po_th_date'))}</th><th>${esc(t('th_store'))} / ${esc(t('th_owner'))}</th><th>${esc(t('po_th_amount'))}</th><th>${esc(t('rt_reason'))}</th><th>${esc(t('status'))}</th><th>${esc(t('th_action'))}</th></tr></thead>
        <tbody>${body}</tbody></table></div>`);
  },

  // Satici: magazaya gelen iade talepleri (kabul/ret/inceleme)
  sellerReturns(ctx, { rows, autoRefund }) {
    const t = ctx.t;
    const back = `<a class="back" href="/seller">&larr; ${esc(t('seller_panel'))}</a>`;
    if (!rows.length) return layout(ctx, `${back}<h1>${esc(t('rt_title'))}</h1><p class="empty">${esc(t('rt_seller_empty'))}</p>`);
    const cards = rows.map(r => {
      const amount = money(r.subtotal_cents, r.so_currency);
      let actions = '';
      if (r.status === 'requested') {
        actions = `
          <form action="/seller/returns/${r.id}/accept" method="post" class="rt-seller-form">
            <div class="muted small">${esc(t('rt_accept_hint'))}</div>
            <input name="return_address" placeholder="${esc(t('rt_return_addr_ph'))}" maxlength="300" required>
            <div class="rt-row">
              <input name="return_carrier" placeholder="${esc(t('rt_carrier_ph'))}" maxlength="60">
              <input name="return_tracking" placeholder="${esc(t('rt_tracking_ph'))}" maxlength="100">
            </div>
            <button class="btn btn-brand" type="submit">${esc(t('rt_accept_btn'))}</button>
          </form>
          <form action="/seller/returns/${r.id}/reject" method="post" class="rt-seller-form" onsubmit="return confirm('${esc(t('rt_confirm_reject'))}')">
            <input name="seller_note" placeholder="${esc(t('rt_reject_reason_ph'))}" maxlength="300" required>
            <button class="btn btn-light" type="submit">${esc(t('rt_reject_btn'))}</button>
          </form>
          <p class="muted small">${esc(t('rt_eu_note'))}</p>`;
      } else if (r.status === 'accepted') {
        actions = `
          <div class="sum-line small"><span>${esc(t('rt_return_addr'))}</span><span>${esc(r.return_address || '-')}</span></div>
          ${r.return_tracking ? `<div class="sum-line small"><span>${esc(t('cargo'))}</span><span>${esc(r.return_carrier || '')} ${esc(r.return_tracking)}</span></div>` : ''}
          <div class="muted small">${esc(t('rt_inspect_hint'))}</div>
          <form action="/seller/returns/${r.id}/intact" method="post" style="display:inline" onsubmit="return confirm('${esc(autoRefund ? t('rt_confirm_intact_auto') : t('rt_confirm_intact'))}')">
            <button class="btn btn-brand" type="submit">${esc(t('rt_intact_btn'))}</button>
          </form>
          <form action="/seller/returns/${r.id}/damaged" method="post" class="rt-seller-form">
            <input name="seller_note" placeholder="${esc(t('rt_damaged_reason_ph'))}" maxlength="500" required>
            <button class="btn btn-light" type="submit">${esc(t('rt_damaged_btn'))}</button>
          </form>`;
      } else {
        actions = `<span class="muted small">${r.seller_note ? esc(r.seller_note) : ''}${r.refund_cents ? ' · ' + esc(t('rt_st_refunded')) + ' ' + money(r.refund_cents, r.so_currency) : ''}</span>
          ${r.ticket_id ? `<a class="btn btn-ghost small" href="/tickets/${r.ticket_id}">${esc(t('rt_view_ticket'))}</a>` : ''}`;
      }
      return `<div class="order-seller">
        <div class="os-head"><strong>#${r.order_id}</strong> · ${esc(r.buyer_name)} · <strong>${amount}</strong> ${rtBadge(ctx, r.status)}</div>
        ${r.reason ? `<div class="sum-line small"><span>${esc(t('rt_reason'))}</span><span>${esc(r.reason)}</span></div>` : ''}
        <div class="rt-actions">${actions}</div>
      </div>`;
    }).join('');
    return layout(ctx, `${back}
      <div class="panel-head seller"><div><h1>${esc(t('rt_title'))}</h1><p class="muted">${esc(t('rt_seller_sub'))}</p></div></div>
      <div class="notice ${autoRefund ? 'ok' : ''}">${esc(autoRefund ? t('rt_auto_seller_on') : t('rt_auto_seller_off'))}</div>
      ${cards}`);
  },

  // Admin siparis yonetimi (support): filtrelenebilir siparis listesi
  adminOrders(ctx, { orders, status, q, counts }) {
    const t = ctx.t;
    const tab = (val, label, n) => `<a class="btn ${status === val ? 'btn-brand' : 'btn-light'}" href="/admin/orders?status=${val}">${esc(label)} (${n})</a>`;
    const rows = orders.length ? orders.map(o => `<tr>
      <td><a href="/orders/${o.id}"><strong>#${o.id}</strong></a><br><span class="muted small">${esc((o.created_at || '').slice(0, 16))}</span></td>
      <td>${esc(o.buyer_name || '')}<br><span class="muted small">${esc(o.buyer_email)}</span></td>
      <td><strong>${money(o.total_cents, o.currency)}</strong></td>
      <td>${esc(payProviderLabel(o.payment_method))}</td>
      <td>${o.seller_count}</td>
      <td>${orderBadge(t, o.status)}</td>
      <td><a class="link-ok" href="/orders/${o.id}">${esc(t('ao_view'))}</a></td></tr>`).join('')
      : `<tr><td colspan="7" class="muted">${esc(t('ao_none'))}</td></tr>`;
    return layout(ctx, `
      <div class="panel-head admin"><div><h1>${esc(t('ao_title'))}</h1><p class="muted">${esc(t('ao_sub'))}</p></div>
        <div style="display:flex;gap:8px"><a class="btn btn-light" href="/admin/orders.csv">⬇ ${esc(t('ao_csv'))}</a><a class="btn btn-light" href="/admin">&larr; ${esc(t('st_back'))}</a></div></div>
      <div class="admin-nav">
        ${tab('', t('ao_all'), counts.all)}
        ${tab('odendi', t('paid'), counts.odendi)}
        ${tab('pending', t('ord_pending'), counts.pending)}
        ${tab('iptal', t('ord_cancelled'), counts.iptal)}
      </div>
      <form action="/admin/orders" method="get" class="coupon-form" style="margin:12px 0">
        ${status ? `<input type="hidden" name="status" value="${esc(status)}">` : ''}
        <input type="text" name="q" value="${esc(q || '')}" placeholder="${esc(t('ao_search_ph'))}" maxlength="80">
        <button class="btn btn-light" type="submit">${esc(t('search'))}</button>
      </form>
      <div class="table-wrap"><table class="ptable">
        <thead><tr><th>${esc(t('order'))}</th><th>${esc(t('th_buyer'))}</th><th>${esc(t('po_th_amount'))}</th><th>${esc(t('pay_nav'))}</th><th>${esc(t('ao_sellers'))}</th><th>${esc(t('status'))}</th><th>${esc(t('th_action'))}</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`);
  },

  cart(ctx, { rows, coupon }) {
    const t = ctx.t;
    if (!rows.length) return layout(ctx, `
      <h1>${esc(t('cart_title'))}</h1>
      <p class="empty">${esc(t('cart_empty'))} <a href="/">${esc(t('start_shopping'))} &rarr;</a></p>`);
    // Satici bazinda grupla
    const byStore = {};
    rows.forEach(r => { (byStore[r.store_id] = byStore[r.store_id] || { name: r.store_name, slug: r.store_slug, items: [] }).items.push(r); });
    const groups = Object.keys(byStore).map(sid => {
      const g = byStore[sid];
      const items = g.items.map(r => `
        <div class="cart-row">
          <div class="cr-thumb">${thumb(r)}</div>
          <div class="cr-main">
            <a href="/product/${r.id}"><strong>${esc(r.name)}</strong></a>
            <div class="muted small">${ctx.price(r.price_cents, r.currency)} / ${esc(t('per_unit'))}</div>
            <form action="/cart/update" method="post" class="qty-form">
              <input type="hidden" name="product_id" value="${r.id}">
              <input type="number" name="qty" value="${r.qty}" min="0" style="width:64px">
              <button class="link-ok" type="submit">${esc(t('update'))}</button>
            </form>
          </div>
          <div class="cr-right">
            <div class="price">${ctx.price(r.price_cents * r.qty, r.currency)}</div>
            <form action="/cart/remove" method="post"><input type="hidden" name="product_id" value="${r.id}"><button class="link-danger" type="submit">${esc(t('remove'))}</button></form>
          </div>
        </div>`).join('');
      return `<div class="cart-group"><h3>\u{1F3EA} ${esc(g.name)}</h3>${items}</div>`;
    }).join('');
    const gross = rows.reduce((s, r) => s + convert(r.price_cents * r.qty, r.currency, ctx.displayCur), 0);
    const percent = coupon ? coupon.percent : 0;
    const net = Math.round(gross * (100 - percent) / 100);
    const discount = gross - net;

    const couponBox = coupon ? `
      <div class="coupon-applied">
        <span>\u{1F3F7} <strong>${esc(coupon.code)}</strong> — %${coupon.percent} ${esc(t('cp_off'))}</span>
        <form action="/cart/coupon/remove" method="post"><button class="link-danger" type="submit">${esc(t('cp_remove'))}</button></form>
      </div>` : `
      <form action="/cart/coupon" method="post" class="coupon-form">
        <input type="text" name="code" placeholder="${esc(t('cp_ph'))}" maxlength="20">
        <button class="btn btn-light" type="submit">${esc(t('cp_apply'))}</button>
      </form>`;

    const payable = coupon ? net : gross;
    const btwPct = Math.round((config.btwRate || 0) * 100);
    const btwLine = config.btwRate ? `<div class="totrow btw"><span>${esc(t('btw_incl_line'))} (${btwPct}%)</span><span>${money(btwOf(payable, config.btwRate), ctx.displayCur)}</span></div>` : '';
    const totalRows = coupon ? `
      <div class="totrow"><span>${esc(t('cp_subtotal'))}</span><span>${money(gross, ctx.displayCur)}</span></div>
      <div class="totrow discount"><span>${esc(t('cp_discount'))} (%${coupon.percent})</span><span>- ${money(discount, ctx.displayCur)}</span></div>
      <div class="totrow big"><span>${esc(t('total'))}</span><span>${money(net, ctx.displayCur)}</span></div>`
      : `<div class="totrow big"><span>${esc(t('total'))}</span><span>${money(gross, ctx.displayCur)}</span></div>`;

    return layout(ctx, `
      <h1>${esc(t('cart_title'))}</h1>
      <div class="cart-list">${groups}</div>
      <div class="cart-summary">
        ${couponBox}
        ${totalRows}
        ${btwLine}
        <a class="btn btn-brand big" href="/checkout">${esc(t('to_checkout'))} &rarr;</a>
      </div>`);
  },

  checkout(ctx, { rows, coupon, providers }) {
    const t = ctx.t;
    const provChoice = (providers && providers.length >= 2) ? `
      <label>${esc(t('pay_provider'))}</label>
      <div class="radio-row">
        ${providers.map((c, i) => `<label class="radio"><input type="radio" name="provider" value="${esc(c.provider)}"${i === 0 ? ' checked' : ''}> ${esc(payment.PROVIDERS[c.provider] ? payment.PROVIDERS[c.provider].label : c.provider)}</label>`).join('')}
      </div>` : '';
    const byStore = {};
    rows.forEach(r => { (byStore[r.store_id] = byStore[r.store_id] || { name: r.store_name, items: [] }).items.push(r); });
    const summary = Object.keys(byStore).map(sid => {
      const g = byStore[sid];
      const lines = g.items.map(r => `<div class="sum-line"><span>${esc(r.name)} × ${r.qty}</span><span>${ctx.price(r.price_cents * r.qty, r.currency)}</span></div>`).join('');
      return `<div class="sum-group"><div class="muted small">\u{1F3EA} ${esc(g.name)}</div>${lines}</div>`;
    }).join('');
    return layout(ctx, `
      <a class="back" href="/cart">&larr; ${esc(t('back_cart'))}</a>
      <h1>${esc(t('checkout_title'))}</h1>
      <div class="checkout-grid">
        <form action="/checkout" method="post" class="auth-card" style="margin:0">
          <h3>${esc(t('delivery'))}</h3>
          <label>${esc(t('f_name'))}</label><input name="name" required>
          <label>${esc(t('f_address'))}</label><input name="address" required>
          <div class="form-row">
            <div><label>${esc(t('f_zip'))}</label><input name="zip"></div>
            <div><label>${esc(t('f_city'))}</label><input name="city"></div>
          </div>
          <label>${esc(t('f_country'))}</label>
          <select name="country" required>
            ${config.shipCountryOptions.map(c => `<option value="${c}"${ctx.country === c ? ' selected' : ''}>${esc(t(c === 'BE' ? 'country_be' : 'country_nl'))}</option>`).join('')}
          </select>
          ${provChoice}
          <label>${esc(t('pay_method'))}</label>
          <div class="radio-row">
            ${Object.keys(payment.METHODS).map((m, i) => `<label class="radio"><input type="radio" name="method" value="${m}"${i === 0 ? ' checked' : ''}> ${esc(payment.METHODS[m])}</label>`).join('')}
          </div>
          <label class="radio terms-check"><input type="checkbox" name="terms" value="1" required> ${esc(t('co_terms_pre'))} <a href="/legal/terms" target="_blank">${esc(t('lg_terms'))}</a> ${esc(t('co_terms_post'))}</label>
          <button class="btn btn-brand big" type="submit">${esc(t('confirm_order'))}</button>
          <p class="muted small" style="margin-top:8px">${esc(t('sim_note'))}</p>
        </form>
        <div class="auth-card" style="margin:0">
          <h3>${esc(t('summary'))}</h3>
          ${summary}
          ${(() => {
            const gross = rows.reduce((s, r) => s + convert(r.price_cents * r.qty, r.currency, ctx.displayCur), 0);
            const percent = coupon ? coupon.percent : 0;
            const net = Math.round(gross * (100 - percent) / 100);
            const payable = coupon ? net : gross;
            const btwRow = config.btwRate ? `<div class="totrow btw"><span>${esc(t('btw_incl_line'))} (${Math.round(config.btwRate * 100)}%)</span><span>${money(btwOf(payable, config.btwRate), ctx.displayCur)}</span></div>` : '';
            if (!coupon) return `<div class="totrow big" style="margin-top:12px"><span>${esc(t('total'))}</span><span>${money(gross, ctx.displayCur)}</span></div>${btwRow}`;
            return `
              <div class="totrow" style="margin-top:12px"><span>${esc(t('cp_subtotal'))}</span><span>${money(gross, ctx.displayCur)}</span></div>
              <div class="totrow discount"><span>\u{1F3F7} ${esc(coupon.code)} (%${coupon.percent})</span><span>- ${money(gross - net, ctx.displayCur)}</span></div>
              <div class="totrow big"><span>${esc(t('total'))}</span><span>${money(net, ctx.displayCur)}</span></div>${btwRow}`;
          })()}
        </div>
      </div>`);
  },

  orders(ctx, { orders }) {
    const t = ctx.t;
    if (!orders.length) return layout(ctx, `<h1>${esc(t('orders'))}</h1><p class="empty">${esc(t('orders_empty'))} <a href="/">${esc(t('start_shopping'))} &rarr;</a></p>`);
    const rows = orders.map(o => `<tr>
      <td><a href="/orders/${o.id}"><strong>#${o.id}</strong></a></td>
      <td class="small">${esc((o.created_at || '').slice(0, 16))}</td>
      <td><strong>${ctx.price(o.total_cents, o.currency)}</strong></td>
      <td>${orderBadge(t, o.status)}</td>
      <td><a class="link-ok" href="/orders/${o.id}">${esc(t('detail'))}</a></td>
    </tr>`).join('');
    return layout(ctx, `<h1>${esc(t('orders'))}</h1>
      <div class="table-wrap"><table class="ptable">
      <thead><tr><th>${esc(t('order'))}</th><th>${esc(t('date'))}</th><th>${esc(t('amount'))}</th><th>${esc(t('status'))}</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>`);
  },

  orderDetail(ctx, { order, sellerOrders }) {
    const t = ctx.t;
    const groups = sellerOrders.map(so => {
      const items = so.items.map(it => `<div class="sum-line"><span>${esc(it.name)} × ${it.qty}</span><span>${ctx.price(it.price_cents * it.qty, it.currency)}</span></div>`).join('');
      const ship = so.tracking_no
        ? `<div class="sum-line"><span>${esc(t('cargo'))}</span><span>${esc(shipping.carrierLabel(so.carrier))} &middot; ${esc(so.tracking_no)}</span></div>`
        : '';
      const rr = so.returnRow;
      let retBlock = '';
      if (so.canReturn) {
        retBlock = `
        <details class="ret-request"><summary>${esc(t('rt_request'))}</summary>
          <form action="/returns" method="post" class="ret-req-form">
            <input type="hidden" name="seller_order_id" value="${so.id}">
            <textarea name="reason" rows="2" placeholder="${esc(t('rt_reason_ph'))}" maxlength="500"></textarea>
            <button class="btn btn-light" type="submit">${esc(t('rt_request_btn'))}</button>
          </form>
        </details>`;
      } else if (rr) {
        // Kabul edilince alici iade adresine kargolar
        const shipBack = rr.status === 'accepted' ? `
          <div class="notice">${esc(t('rt_buyer_ship_back'))}
            <div class="sum-line small"><span>${esc(t('rt_return_addr'))}</span><span>${esc(rr.return_address || '-')}</span></div>
            ${rr.return_tracking ? `<div class="sum-line small"><span>${esc(t('cargo'))}</span><span>${esc(rr.return_carrier || '')} ${esc(rr.return_tracking)}</span></div>` : ''}
          </div>` : '';
        const disp = rr.status === 'disputed' && rr.ticket_id ? ` <a class="link-ok" href="/tickets/${rr.ticket_id}">${esc(t('rt_view_ticket'))}</a>` : '';
        const refunded = rr.status === 'refunded' && rr.refund_cents ? ` <span class="muted small">${ctx.price(rr.refund_cents, so.currency)}</span>` : '';
        retBlock = `<div class="sum-line"><span>${esc(t('rt_status'))}</span><span>${rtBadge(ctx, rr.status)}${refunded}${disp}</span></div>${shipBack}`;
      }
      const tkBlock = `
        <details class="ret-request"><summary>${esc(t('tk_open'))}</summary>
          <form action="/tickets" method="post" class="ret-req-form">
            <input type="hidden" name="seller_order_id" value="${so.id}">
            <select name="category">${['warranty', 'return', 'payment', 'delivery', 'product', 'other'].map(c => `<option value="${c}">${esc(tkCat(t, c))}</option>`).join('')}</select>
            <input name="subject" maxlength="120" placeholder="${esc(t('tk_subject_ph'))}">
            <textarea name="message" rows="2" placeholder="${esc(t('tk_msg_ph'))}" maxlength="2000" required></textarea>
            <button class="btn btn-light" type="submit">${esc(t('tk_open_btn'))}</button>
          </form>
        </details>`;
      return `<div class="order-seller">
        <div class="os-head"><a href="/store/${esc(so.store_slug)}">\u{1F3EA} ${esc(so.store_name)}</a> ${soBadge(t, so.status)}</div>
        ${items}
        ${ship}
        <div class="sum-line muted"><span>${esc(t('subtotal'))}</span><span>${ctx.price(so.subtotal_cents, so.currency)}</span></div>
        ${retBlock}
        ${tkBlock}
      </div>`;
    }).join('');
    return layout(ctx, `
      <a class="back" href="/orders">&larr; ${esc(t('orders'))}</a>
      <h1>${esc(t('order'))} #${order.id}</h1>
      <p class="muted small">${esc((order.created_at || '').slice(0, 16))} &middot; ${esc(order.address || '')}</p>
      <div class="notice ${order.status === 'odendi' ? 'ok' : order.status === 'iptal' ? 'warn' : 'warn'}">${orderBadge(t, order.status)} — ${esc(payProviderLabel(order.payment_method))}${order.payment_ref ? ' (' + esc(order.payment_ref) + ')' : ''} &middot; ${esc(t('split_note'))}</div>
      ${groups}
      <div class="cart-summary"><div class="totrow big"><span>${esc(t('grand_total'))}</span><span>${ctx.price(order.total_cents, order.currency)}</span></div>
      ${config.btwRate ? `<div class="totrow btw"><span>${esc(t('btw_incl_line'))} (${Math.round(config.btwRate * 100)}%)</span><span>${ctx.price(btwOf(order.total_cents, config.btwRate), order.currency)}</span></div>` : ''}</div>`);
  },

  sellerOrders(ctx, { sellerOrders, newCount }) {
    const t = ctx.t;
    if (!sellerOrders.length) return layout(ctx, `
      <div class="panel-head seller"><div><h1>${esc(t('so_title'))}</h1><p class="muted">${esc(t('so_none_head'))}</p></div></div>
      <p class="empty">${esc(t('so_none_body'))}</p>`);
    const cards = sellerOrders.map(so => {
      const items = so.items.map(it => `<div class="sum-line"><span>${esc(it.name)} × ${it.qty}</span><span>${money(it.price_cents * it.qty, it.currency)}</span></div>`).join('');
      const net = so.subtotal_cents - so.commission_cents;
      const btn = (val, label) => `<form action="/seller/orders/${so.id}/status" method="post" style="display:inline"><input type="hidden" name="status" value="${val}"><button class="btn btn-ghost" type="submit"${so.status === val ? ' disabled' : ''}>${label}</button></form>`;
      const retBadge = so.return_status === 'refunded' ? `<span class="badge off">${esc(t('rt_st_refunded'))}</span>`
        : so.return_status === 'rejected' ? `<span class="badge off">${esc(t('rt_st_rejected'))}</span>`
        : so.return_status === 'requested' ? `<span class="badge warn">${esc(t('rt_st_requested'))}</span>` : '';
      return `<div class="order-seller${so.seen ? '' : ' is-new'}">
        <div class="os-head"><strong>${esc(t('order'))} #${so.order_id}</strong> ${so.seen ? '' : `<span class="badge new">${esc(t('so_badge_new'))}</span>`} ${soBadge(ctx.t, so.status)} ${retBadge} <span class="muted small">${esc((so.order_date || '').slice(0, 16))} &middot; ${esc(so.buyer_name)}</span></div>
        <div class="muted small">${esc(t('so_delivery'))}: ${esc(so.address || '-')}</div>
        ${items}
        <div class="sum-line"><span>${esc(t('cp_subtotal'))}</span><span>${money(so.subtotal_cents, so.currency)}</span></div>
        <div class="sum-line muted"><span>${esc(t('so_commission'))} (${Math.round((so.commission_cents / (so.subtotal_cents || 1)) * 100)}%)</span><span>- ${money(so.commission_cents, so.currency)}</span></div>
        <div class="sum-line"><strong>${esc(t('so_earning'))}</strong><strong>${money(net, so.currency)}</strong></div>
        <div class="os-actions">${esc(t('so_status_label'))} ${btn('hazirlaniyor', esc(t('so_preparing')))} ${btn('teslim', esc(t('so_delivered')))}</div>
        <form action="/seller/orders/${so.id}/status" method="post" class="ship-form">
          <input type="hidden" name="status" value="kargoda">
          <select name="carrier"><option value="">${esc(t('so_carrier_ph'))}</option>${Object.keys(shipping.CARRIERS).map(c => `<option value="${c}"${so.carrier === c ? ' selected' : ''}>${esc(shipping.CARRIERS[c].label)} (${shipping.CARRIERS[c].region})</option>`).join('')}</select>
          <input name="tracking_no" placeholder="${esc(t('so_tracking_ph'))}" value="${esc(so.tracking_no || '')}">
          <button class="btn btn-ghost" type="submit">${esc(t('so_ship_now'))}</button>
        </form>
        ${so.tracking_no ? `<div class="muted small">\u{1F4E6} ${esc(shipping.carrierLabel(so.carrier))} &middot; ${esc(t('so_tracking_ph'))}: ${esc(so.tracking_no)}</div>` : ''}
      </div>`;
    }).join('');
    return layout(ctx, `
      <div class="panel-head seller"><div><h1>${esc(t('so_title'))}</h1><p class="muted">${sellerOrders.length} ${esc(t('so_count'))}${newCount ? ` &middot; ${newCount} ${esc(t('so_new'))}` : ''}</p></div></div>
      ${cards}`);
  },

  // Tiket listesi (role: buyer | seller | admin)
  tickets(ctx, { rows, role }) {
    const t = ctx.t;
    const base = role === 'seller' ? '/seller/tickets' : role === 'admin' ? '/admin/tickets' : '/tickets';
    const backLink = role === 'seller' ? `<a class="back" href="/seller">&larr; ${esc(t('seller_panel'))}</a>`
      : role === 'admin' ? `<a class="back" href="/admin">&larr; ${esc(t('admin'))}</a>`
      : `<a class="back" href="/orders">&larr; ${esc(t('orders'))}</a>`;
    if (!rows.length) return layout(ctx, `${backLink}
      <h1>${esc(t('tk_title'))}</h1><p class="empty">${esc(t('tk_empty'))}</p>`);
    const list = rows.map(r => {
      const who = role === 'buyer' ? esc(r.store_name)
        : role === 'seller' ? esc(r.buyer_name)
        : `${esc(r.store_name)} · ${esc(r.buyer_name)}`;
      const subj = r.subject || tkCat(t, r.category);
      return `<div class="tk-row">
        <div>
          <a class="tk-link" href="/tickets/${r.id}">#${r.id} · ${esc(subj)}</a>
          <div class="tk-sub">${who}${r.order_id ? ' · ' + esc(t('order')) + ' #' + r.order_id : ''} · ${esc(tkCat(t, r.category))}</div>
          <div class="tk-sub">${esc((r.last_msg || '').slice(0, 90))}</div>
        </div>
        <div class="tk-side">${tkBadge(ctx, r)}<span class="muted small">${esc((r.updated_at || '').slice(0, 16))}</span></div>
      </div>`;
    }).join('');
    return layout(ctx, `${backLink}
      <div class="panel-head"><div><h1>${esc(t('tk_title'))}</h1><p class="muted">${rows.length} ${esc(t('tk_count'))}</p></div></div>
      <div class="tk-list" data-base="${base}">${list}</div>`);
  },

  // Tiket detayi (sohbet + yanit)
  ticketDetail(ctx, { ticket, messages, viewerRole, meta }) {
    const t = ctx.t;
    const subj = ticket.subject || tkCat(t, ticket.category);
    const roleName = (m) => m.author_role === 'admin'
      ? `${esc(m.author_name)} · ${esc(t('tk_role_admin'))}`
      : m.author_role === 'seller'
        ? `${esc(m.author_name)} · ${esc(t('tk_role_seller'))}`
        : `${esc(m.author_name)} · ${esc(t('tk_role_buyer'))}`;
    const thread = messages.map(m => `
      <div class="tk-msg ${m.author_role}">
        <div class="who">${roleName(m)}</div>
        <div class="body">${esc(m.body)}</div>
        <div class="when">${esc((m.created_at || '').slice(0, 16))}</div>
      </div>`).join('');
    const isOpen = ticket.status === 'open';
    const backLink = viewerRole === 'seller' ? `<a class="back" href="/seller/tickets">&larr; ${esc(t('tk_title'))}</a>`
      : viewerRole === 'admin' ? `<a class="back" href="/admin/tickets">&larr; ${esc(t('tk_title'))}</a>`
      : `<a class="back" href="/tickets">&larr; ${esc(t('tk_title'))}</a>`;
    const adminNote = viewerRole === 'admin' ? `<div class="notice warn">${esc(t('tk_admin_note'))}</div>` : '';
    // Kapat butonu ayri formda (ic ice form gecersiz HTML)
    const replyBlock = isOpen ? `
      <form action="/tickets/${ticket.id}/reply" method="post" class="tk-reply">
        <textarea name="message" rows="3" maxlength="2000" placeholder="${esc(t('tk_reply_ph'))}" required></textarea>
        <button class="btn btn-brand" type="submit" style="margin-top:8px">${esc(t('tk_send'))}</button>
      </form>
      <form action="/tickets/${ticket.id}/close" method="post" style="margin-top:8px">
        <button class="btn btn-ghost" type="submit">${esc(t('tk_close'))}</button>
      </form>` : `<div class="notice ok">${esc(t('tk_is_resolved'))}</div>`;
    return layout(ctx, `${backLink}
      <div class="panel-head"><div>
        <h1>#${ticket.id} · ${esc(subj)}</h1>
        <p class="muted small">${esc(tkCat(t, ticket.category))}${ticket.order_id ? ' · ' + esc(t('order')) + ' #' + ticket.order_id : ''} · \u{1F3EA} ${esc(meta.store_name)} · ${esc(meta.buyer_name)}</p>
      </div><div>${tkBadge(ctx, ticket)}</div></div>
      ${adminNote}
      <div class="tk-thread">${thread}</div>
      ${replyBlock}`);
  },

  notFound(ctx) {
    const t = ctx.t;
    return layout(ctx, `<div class="empty big"><h1>404</h1><p>${esc(t('nf_text'))}</p><a class="btn btn-brand" href="/">${esc(t('home_btn'))}</a></div>`);
  },

  // Hukuki sayfa (Sartlar / Gizlilik / Cerez). doc.html guvenli, sablondan gelir.
  legalPage(ctx, { doc }) {
    const t = ctx.t;
    return layout(ctx, `
      <article class="legal">
        <div class="panel-head"><div><h1>${esc(doc.title)}</h1>
        <p class="muted small">${esc(t('lg_updated'))}: ${esc(doc.updated)}</p></div>
        <a class="btn btn-light" href="/">&larr; ${esc(t('home_btn'))}</a></div>
        <div class="legal-body">${doc.html}</div>
        <p class="muted small legal-links">
          <a href="/legal/terms">${esc(t('lg_terms'))}</a>
          <a href="/legal/privacy">${esc(t('lg_privacy'))}</a>
          <a href="/legal/cookies">${esc(t('lg_cookies'))}</a>
        </p>
      </article>`);
  },
};

module.exports = { layout, pages };
