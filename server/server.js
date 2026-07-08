const express = require('express');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

// --- Config ---
const PORT = process.env.PORT || 3001;
const DB_PATH = path.join(__dirname, 'data', 'tracking.db');
const PUBLIC_DIR = path.join(__dirname, '..'); // serve parent (workspace root)

// Ensure data dir
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

// --- DB Setup ---
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT UNIQUE NOT NULL,
    phone TEXT,
    ip TEXT,
    country TEXT,
    region TEXT,
    city TEXT,
    isp TEXT,
    user_agent TEXT,
    first_visit_at DATETIME DEFAULT (datetime('now')),
    last_visit_at DATETIME DEFAULT (datetime('now')),
    visit_count INTEGER DEFAULT 1,
    share_count INTEGER DEFAULT 0,
    phone_submitted_at DATETIME,
    created_at DATETIME DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS product_clicks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    product_no INTEGER,
    product_name TEXT,
    clicked_at DATETIME DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS page_visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    ip TEXT,
    referrer TEXT,
    visited_at DATETIME DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS share_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    shared_at DATETIME DEFAULT (datetime('now'))
  );
`);

// --- Helpers ---
function getOrCreateLead(sessionId, ip, ua) {
  const existing = db.prepare('SELECT id FROM leads WHERE session_id = ?').get(sessionId);
  if (existing) {
    db.prepare(`UPDATE leads SET visit_count = visit_count + 1, last_visit_at = datetime('now'), ip = COALESCE(NULLIF(?,''),ip), user_agent = COALESCE(NULLIF(?,''),user_agent) WHERE session_id = ?`)
      .run(ip, ua, sessionId);
  } else {
    db.prepare('INSERT OR IGNORE INTO leads (session_id, ip, user_agent) VALUES (?, ?, ?)')
      .run(sessionId, ip, ua);
  }
}

function geoLookup(ip) {
  // Use ip-api.com free API (no key needed, limited to 45 req/min)
  // For local/private IPs, return empty
  if (!ip || ip === '127.0.0.1' || ip === '::1' || ip.startsWith('192.168.') || ip.startsWith('10.') || ip.startsWith('172.16.')) {
    return Promise.resolve({ country: '', region: '', city: '', isp: '' });
  }
  const https = require('https');
  return new Promise((resolve) => {
    https.get(`http://ip-api.com/json/${ip}?fields=country,regionName,city,isp`, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const j = JSON.parse(data);
          resolve({ country: j.country || '', region: j.regionName || '', city: j.city || '', isp: j.isp || '' });
        } catch(e) { resolve({ country: '', region: '', city: '', isp: '' }); }
      });
    }).on('error', () => resolve({ country: '', region: '', city: '', isp: '' }));
  });
}

// --- Middleware ---
const app = express();
app.use(express.json());

// CORS for local dev
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  next();
});

// --- API Routes ---

// Track: page visit
app.post('/api/track/visit', async (req, res) => {
  const { session_id, referrer } = req.body || {};
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || '';
  const ua = req.headers['user-agent'] || '';
  if (!session_id) return res.json({ ok: false });

  getOrCreateLead(session_id, ip, ua);

  db.prepare('INSERT INTO page_visits (session_id, ip, referrer) VALUES (?, ?, ?)')
    .run(session_id, ip, referrer || '');

  // Async geo update
  geoLookup(ip).then(geo => {
    db.prepare('UPDATE leads SET country=?, region=?, city=?, isp=? WHERE session_id=?')
      .run(geo.country, geo.region, geo.city, geo.isp, session_id);
  });

  res.json({ ok: true });
});

// Track: phone submit
app.post('/api/track/phone', (req, res) => {
  const { session_id, phone } = req.body || {};
  if (!session_id || !phone) return res.json({ ok: false });

  const existingPhone = db.prepare('SELECT phone FROM leads WHERE session_id = ?').get(session_id);
  if (existingPhone && existingPhone.phone) {
    // Phone already submitted - update if different
    db.prepare(`UPDATE leads SET phone = ?, phone_submitted_at = datetime('now') WHERE session_id = ?`)
      .run(phone, session_id);
  } else {
    db.prepare(`UPDATE leads SET phone = ?, phone_submitted_at = datetime('now') WHERE session_id = ?`)
      .run(phone, session_id);
  }
  res.json({ ok: true });
});

// Track: product click
app.post('/api/track/product', (req, res) => {
  const { session_id, product_no, product_name } = req.body || {};
  if (!session_id) return res.json({ ok: false });
  db.prepare('INSERT INTO product_clicks (session_id, product_no, product_name) VALUES (?, ?, ?)')
    .run(session_id, product_no || 0, product_name || '');
  res.json({ ok: true });
});

// Track: share
app.post('/api/track/share', (req, res) => {
  const { session_id } = req.body || {};
  if (!session_id) return res.json({ ok: false });
  db.prepare('INSERT INTO share_events (session_id) VALUES (?)').run(session_id);
  db.prepare('UPDATE leads SET share_count = share_count + 1 WHERE session_id = ?').run(session_id);
  res.json({ ok: true });
});

// Admin: get leads data
app.get('/api/leads', (req, res) => {
  const leads = db.prepare(`
    SELECT l.*,
      (SELECT GROUP_CONCAT(product_name, ' | ') FROM product_clicks WHERE session_id = l.session_id ORDER BY clicked_at DESC) AS products_viewed,
      (SELECT COUNT(*) FROM share_events WHERE session_id = l.session_id) AS total_shares
    FROM leads l
    ORDER BY l.last_visit_at DESC
  `).all();

  const stats = db.prepare(`
    SELECT
      COUNT(*) AS total_visitors,
      COUNT(CASE WHEN phone IS NOT NULL AND phone != '' THEN 1 END) AS phone_submitted,
      COUNT(CASE WHEN visit_count > 1 THEN 1 END) AS returning_visitors,
      (SELECT COUNT(*) FROM share_events) AS total_shares,
      (SELECT COUNT(*) FROM product_clicks) AS total_clicks
    FROM leads
  `).get();

  res.json({ leads, stats });
});

// Serve static files (the quote page)
app.use(express.static(PUBLIC_DIR));

// Admin dashboard
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

// 404
app.use((req, res) => {
  res.status(404).send('Not found');
});

// --- Start ---
app.listen(PORT, () => {
  console.log(`🚀 九夌报价跟踪系统运行中`);
  console.log(`📄 报价页: http://localhost:${PORT}/九夌产品报价2026.html`);
  console.log(`🔐 后台:    http://localhost:${PORT}/admin`);
});
