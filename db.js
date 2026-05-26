const Database = require("better-sqlite3");
const path = require("path");

const db = new Database(path.join(__dirname, "content-spy.db"));

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS analyses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    url TEXT NOT NULL,
    shortcode TEXT,
    platform TEXT DEFAULT 'instagram',
    author_username TEXT,
    author_name TEXT,
    post_type TEXT,
    caption TEXT,
    likes INTEGER DEFAULT 0,
    comments_count INTEGER DEFAULT 0,
    plays INTEGER DEFAULT 0,
    views INTEGER DEFAULT 0,
    duration REAL,
    hashtags TEXT DEFAULT '[]',
    audio_name TEXT,
    thumbnail_url TEXT,
    video_url TEXT,
    score INTEGER,
    ai_analysis TEXT,
    raw_data TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS competitors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    name TEXT,
    platform TEXT DEFAULT 'instagram',
    notes TEXT,
    active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );
`);

module.exports = db;
