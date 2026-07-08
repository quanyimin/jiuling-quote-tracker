const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data', 'tracking.db');
require('fs').mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);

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
    clicked_at DATETIME DEFAULT (datetime('now')),
    FOREIGN KEY (session_id) REFERENCES leads(session_id)
  );

  CREATE TABLE IF NOT EXISTS page_visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    ip TEXT,
    referrer TEXT,
    visited_at DATETIME DEFAULT (datetime('now')),
    FOREIGN KEY (session_id) REFERENCES leads(session_id)
  );

  CREATE TABLE IF NOT EXISTS share_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    shared_at DATETIME DEFAULT (datetime('now')),
    FOREIGN KEY (session_id) REFERENCES leads(session_id)
  );
`);

console.log('✔ 数据库初始化完成:', DB_PATH);
db.close();
