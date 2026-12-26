// =========================================================================
//  Veritabani - Node'un yerlesik SQLite'i (node:sqlite) ile.
//  Semayi kurar ve bos ise ornek veri (seed) ekler.
// =========================================================================

const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const { hashPassword } = require('./helpers');

// Veritabani konumu: DB_PATH env verilirse oraya (kalici disk icin, orn.
// /var/data/mooz.db), yoksa uygulama klasorune. Boylece Render'da kalici disk
// eklenince TEK env degiskeniyle veritabani kalici olur, kod degismez.
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'mooz.db');
try { fs.mkdirSync(path.dirname(DB_PATH), { recursive: true }); } catch (_) { /* yoksay */ }
const db = new DatabaseSync(DB_PATH);
console.log('[DB] ' + DB_PATH);

// --- Sema ----------------------------------------------------------------
db.exec(`
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'buyer',   -- buyer | seller | admin
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS stores (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id),
    name        TEXT NOT NULL,
    slug        TEXT NOT NULL UNIQUE,
    description TEXT DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'pending',    -- pending | active | suspended
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS categories (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS products (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id    INTEGER NOT NULL REFERENCES stores(id),
    category_id INTEGER REFERENCES categories(id),
    name        TEXT NOT NULL,
    description TEXT DEFAULT '',
    price_cents INTEGER NOT NULL DEFAULT 0,
    currency    TEXT NOT NULL DEFAULT 'EUR',
    emoji       TEXT DEFAULT '\u{1F4E6}',
    stock       INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS cart_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty        INTEGER NOT NULL DEFAULT 1,
    UNIQUE(user_id, product_id)
  );

  CREATE TABLE IF NOT EXISTS orders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    buyer_id    INTEGER NOT NULL REFERENCES users(id),
    total_cents INTEGER NOT NULL DEFAULT 0,
    currency    TEXT NOT NULL DEFAULT 'EUR',
    status      TEXT NOT NULL DEFAULT 'odendi',       -- odendi (simulasyon)
    address     TEXT DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS seller_orders (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id         INTEGER NOT NULL REFERENCES orders(id),
    store_id         INTEGER NOT NULL REFERENCES stores(id),
    subtotal_cents   INTEGER NOT NULL DEFAULT 0,
    commission_cents INTEGER NOT NULL DEFAULT 0,
    currency         TEXT NOT NULL DEFAULT 'EUR',
    status           TEXT NOT NULL DEFAULT 'hazirlaniyor',  -- hazirlaniyor | kargoda | teslim
    created_at       TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    seller_order_id INTEGER NOT NULL REFERENCES seller_orders(id),
    product_id      INTEGER REFERENCES products(id),
    name            TEXT NOT NULL,
    price_cents     INTEGER NOT NULL,
    currency        TEXT NOT NULL DEFAULT 'EUR',
    qty             INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS reviews (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id  INTEGER NOT NULL REFERENCES products(id),
    user_id     INTEGER NOT NULL REFERENCES users(id),
    rating      INTEGER NOT NULL,
    comment     TEXT DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(product_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS favorites (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id),
    product_id  INTEGER NOT NULL REFERENCES products(id),
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, product_id)
  );

  CREATE TABLE IF NOT EXISTS coupons (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    code        TEXT NOT NULL UNIQUE,
    percent     INTEGER NOT NULL,
    active      INTEGER NOT NULL DEFAULT 1,
    used_count  INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS payment_providers (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    provider    TEXT NOT NULL UNIQUE,   -- iyzico | mollie | stripe
    active      INTEGER NOT NULL DEFAULT 0,
    mode        TEXT NOT NULL DEFAULT 'test',   -- test | live
    api_key     TEXT DEFAULT '',
    api_secret  TEXT DEFAULT '',
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS payouts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id    INTEGER NOT NULL REFERENCES stores(id),
    amount_cents INTEGER NOT NULL DEFAULT 0,
    currency    TEXT NOT NULL DEFAULT 'EUR',
    note        TEXT DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS product_images (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id),
    url        TEXT NOT NULL,
    position   INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    token      TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used       INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS returns (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    seller_order_id INTEGER NOT NULL REFERENCES seller_orders(id),
    order_id        INTEGER NOT NULL REFERENCES orders(id),
    buyer_id        INTEGER NOT NULL REFERENCES users(id),
    store_id        INTEGER NOT NULL REFERENCES stores(id),
    reason          TEXT DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'requested',  -- requested | refunded | rejected
    refund_cents    INTEGER DEFAULT 0,
    refund_ref      TEXT DEFAULT '',
    admin_note      TEXT DEFAULT '',
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Destek / anlasmazlik tiketleri (alici <-> satici, admin hakem)
  CREATE TABLE IF NOT EXISTS tickets (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id        INTEGER REFERENCES orders(id),
    seller_order_id INTEGER REFERENCES seller_orders(id),
    store_id        INTEGER NOT NULL REFERENCES stores(id),
    buyer_id        INTEGER NOT NULL REFERENCES users(id),
    subject         TEXT NOT NULL DEFAULT '',
    category        TEXT NOT NULL DEFAULT 'other',   -- warranty|return|payment|delivery|product|other
    status          TEXT NOT NULL DEFAULT 'open',    -- open | resolved
    last_role       TEXT NOT NULL DEFAULT 'buyer',   -- en son yazan: buyer | seller | admin
    due_at          TEXT,                            -- satici yanit SLA'si (dolu ve gecmisse "gec")
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ticket_messages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id   INTEGER NOT NULL REFERENCES tickets(id),
    author_role TEXT NOT NULL,                       -- buyer | seller | admin
    author_id   INTEGER NOT NULL REFERENCES users(id),
    body        TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Platform ayarlari (anahtar/deger): auto_refund vb.
  CREATE TABLE IF NOT EXISTS settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Donemsel mahsuplasma (settlement): bir magazanin bir donemde net hesabi
  CREATE TABLE IF NOT EXISTS settlements (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id         INTEGER NOT NULL REFERENCES stores(id),
    period_start     TEXT,
    period_end       TEXT NOT NULL DEFAULT (datetime('now')),
    gross_cents      INTEGER NOT NULL DEFAULT 0,  -- satislar toplami (komisyon oncesi)
    commission_cents INTEGER NOT NULL DEFAULT 0,  -- platform komisyonu
    refunds_cents    INTEGER NOT NULL DEFAULT 0,  -- musteriye yapilan iadeler
    net_cents        INTEGER NOT NULL DEFAULT 0,  -- net (+ magazaya odeme, - magaza borclu)
    type             TEXT NOT NULL DEFAULT 'payout', -- payout | invoice
    created_at       TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Fatura: net negatifse (magaza platforma borclu) kesilir
  CREATE TABLE IF NOT EXISTS invoices (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id      INTEGER NOT NULL REFERENCES stores(id),
    settlement_id INTEGER REFERENCES settlements(id),
    amount_cents  INTEGER NOT NULL DEFAULT 0,
    currency      TEXT NOT NULL DEFAULT 'EUR',
    status        TEXT NOT NULL DEFAULT 'open',   -- open | paid
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    paid_at       TEXT
  );

  -- Reklamlar: sponsorlu urun + banner (Amazon "Sponsored Products" modeli)
  CREATE TABLE IF NOT EXISTS ads (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id      INTEGER NOT NULL REFERENCES stores(id),
    type          TEXT NOT NULL DEFAULT 'sponsored',  -- sponsored | banner
    product_id    INTEGER REFERENCES products(id),    -- sponsored icin
    placement     TEXT NOT NULL DEFAULT 'home',       -- home | category (banner), sponsored otomatik
    image         TEXT DEFAULT '',                    -- banner gorseli (data URI)
    target_url    TEXT DEFAULT '',                    -- banner hedef linki
    cat_slug      TEXT DEFAULT '',                    -- banner kategori hedefi (bos=tum)
    days          INTEGER NOT NULL DEFAULT 1,
    price_cents   INTEGER NOT NULL DEFAULT 0,         -- toplam ucret (gun x gunluk)
    currency      TEXT NOT NULL DEFAULT 'EUR',
    starts_at     TEXT,                               -- onayda set edilir
    ends_at       TEXT,
    status        TEXT NOT NULL DEFAULT 'pending',    -- pending | active | rejected | ended
    reject_note   TEXT DEFAULT '',
    settled       INTEGER NOT NULL DEFAULT 0,         -- mahsuplasmada borc sayildi mi
    settlement_id INTEGER,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Odeme saglayici satirlarini garanti et (keyler bos; admin panelden girilir)
['iyzico', 'mollie', 'stripe'].forEach(p => {
  db.prepare('INSERT OR IGNORE INTO payment_providers (provider) VALUES (?)').run(p);
});

// --- Seed (sadece bos ise) ----------------------------------------------
function seed() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return;

  console.log('Seed: ornek veri ekleniyor...');

  // Kategoriler
  const cats = [
    ['Moda', 'moda'], ['Elektronik', 'elektronik'], ['Ev & Yasam', 'ev'],
    ['Kozmetik', 'kozmetik'], ['Spor', 'spor'], ['Market', 'market'],
  ];
  const insCat = db.prepare('INSERT INTO categories (name, slug) VALUES (?, ?)');
  cats.forEach(c => insCat.run(c[0], c[1]));

  const insUser = db.prepare(
    'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)');
  const insStore = db.prepare(
    'INSERT INTO stores (user_id, name, slug, description, status) VALUES (?, ?, ?, ?, ?)');
  const insProd = db.prepare(`INSERT INTO products
    (store_id, category_id, name, description, price_cents, currency, emoji, stock)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

  const hash = pw => hashPassword(pw);

  // Admin  (giris: admin@mooz.store / admin123)
  insUser.run('Mooz Admin', 'admin@mooz.store', hash('admin123'), 'admin');

  // Ornek satici 1  (giris: moda@mooz.store / satici123)
  const u1 = insUser.run('Moda Evi', 'moda@mooz.store', hash('satici123'), 'seller').lastInsertRowid;
  const s1 = insStore.run(u1, 'Moda Evi', 'moda-evi', 'Kadin ve erkek giyim', 'active').lastInsertRowid;
  insProd.run(s1, 1, 'Pamuklu Oversize Tisort', 'Rahat kesim, %100 pamuk', 1999, 'EUR', '\u{1F455}', 50);
  insProd.run(s1, 1, 'Deri Spor Ayakkabi', 'Gunluk kullanim', 6499, 'EUR', '\u{1F45F}', 20);

  // Ornek satici 2  (giris: tekno@mooz.store / satici123)
  const u2 = insUser.run('Tekno Dunya', 'tekno@mooz.store', hash('satici123'), 'seller').lastInsertRowid;
  const s2 = insStore.run(u2, 'Tekno Dunya', 'tekno-dunya', 'Elektronik ve aksesuar', 'active').lastInsertRowid;
  insProd.run(s2, 2, 'Kablosuz Kulaklik Pro', 'Aktif gurultu engelleme', 8999, 'EUR', '\u{1F3A7}', 35);
  insProd.run(s2, 2, 'Akilli Saat Series 5', 'Nabiz + bildirim', 14999, 'EUR', '\u{231A}', 15);

  // Ornek satici 3 - onay bekliyor  (giris: guzellik@mooz.store / satici123)
  const u3 = insUser.run('Guzellik Market', 'guzellik@mooz.store', hash('satici123'), 'seller').lastInsertRowid;
  insStore.run(u3, 'Guzellik Market', 'guzellik-market', 'Kozmetik ve bakim', 'pending');

  console.log('Seed tamam.');
}

// --- Kucuk gocler (mevcut DB'ye eksik sutun ekle) ------------------------
function ensureColumn(table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.find(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
ensureColumn('orders', 'payment_method', "TEXT DEFAULT ''");
ensureColumn('orders', 'payment_ref', "TEXT DEFAULT ''");
ensureColumn('seller_orders', 'carrier', "TEXT DEFAULT ''");
ensureColumn('seller_orders', 'tracking_no', "TEXT DEFAULT ''");
ensureColumn('products', 'image_url', "TEXT DEFAULT ''");
ensureColumn('users', 'permissions', "TEXT DEFAULT ''");
ensureColumn('orders', 'discount_cents', 'INTEGER DEFAULT 0');
ensureColumn('orders', 'coupon_code', "TEXT DEFAULT ''");
ensureColumn('seller_orders', 'seen', 'INTEGER DEFAULT 0');
ensureColumn('seller_orders', 'payout_status', "TEXT DEFAULT 'pending'");  // pending | paid
ensureColumn('seller_orders', 'return_status', "TEXT DEFAULT 'none'");     // none | requested | accepted | approved | refunded | rejected | disputed
// Magaza-odakli iade: satici alanlari
ensureColumn('returns', 'return_address', "TEXT DEFAULT ''");   // satici iade adresi
ensureColumn('returns', 'return_tracking', "TEXT DEFAULT ''");  // iade kargo takip no
ensureColumn('returns', 'return_carrier', "TEXT DEFAULT ''");   // iade kargo firmasi
ensureColumn('returns', 'inspection', "TEXT DEFAULT ''");       // '' | intact | damaged
ensureColumn('returns', 'seller_note', "TEXT DEFAULT ''");      // satici notu (ret/hasar sebebi)
ensureColumn('returns', 'ticket_id', 'INTEGER');               // anlasmazlikta acilan tiket
ensureColumn('returns', 'settled', 'INTEGER DEFAULT 0');       // mahsuplasmada sayildi mi
ensureColumn('returns', 'settlement_id', 'INTEGER');           // hangi mahsuplasmada
ensureColumn('seller_orders', 'settlement_id', 'INTEGER');     // hangi mahsuplasmada kapatildi
ensureColumn('stores', 'settlement_days', "TEXT DEFAULT ''");  // magazanin sectigi kapatma gunleri (CSV, bos=tum izinli gunler)
ensureColumn('settlements', 'ads_cents', 'INTEGER DEFAULT 0'); // donemde tahsil edilen reklam ucreti
// Satici KYC / isletme bilgileri
ensureColumn('stores', 'company_name', "TEXT DEFAULT ''");
ensureColumn('stores', 'kbo', "TEXT DEFAULT ''");          // ondernemingsnummer
ensureColumn('stores', 'vat_number', "TEXT DEFAULT ''");   // BTW no
ensureColumn('stores', 'iban', "TEXT DEFAULT ''");
ensureColumn('stores', 'phone', "TEXT DEFAULT ''");

seed();

// Ana sahip admin'e tum yetkiler (*). Personel adminler kendi yetkileriyle kalir.
db.exec("UPDATE users SET permissions='*' WHERE email='admin@mooz.store' AND (permissions IS NULL OR permissions='')");

module.exports = db;
