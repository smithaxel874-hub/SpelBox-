import { DatabaseSync } from 'node:sqlite';
export const db = new DatabaseSync(process.env.DB_PATH || 'spelbox.db');
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, pass TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'USER' CHECK(role IN('USER','ADMIN','OWNER')), active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, user_id INTEGER, action TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS anime(id INTEGER PRIMARY KEY, title TEXT NOT NULL, title_ja TEXT, alt TEXT, type TEXT, synopsis TEXT,
  year INTEGER, genres TEXT, studio TEXT, episodes INTEGER, poster TEXT, banner TEXT, status TEXT, search TEXT,
  review INTEGER DEFAULT 0, locked INTEGER DEFAULT 0, synced_at TEXT);
CREATE TABLE IF NOT EXISTS external(source TEXT, ext_id TEXT, anime_id INTEGER REFERENCES anime(id) ON DELETE CASCADE, PRIMARY KEY(source,ext_id));
CREATE INDEX IF NOT EXISTS anime_year ON anime(year);
`);
export const log = (userId, action, detail = '') =>
  db.prepare('INSERT INTO audit(user_id,action,detail) VALUES(?,?,?)').run(userId, action, String(detail));

const cols = db.prepare('PRAGMA table_info(anime)').all().map(c => c.name);
if (!cols.includes('kind')) db.exec("ALTER TABLE anime ADD COLUMN kind TEXT NOT NULL DEFAULT 'anime'");
if (!cols.includes('created_at')) db.exec('ALTER TABLE anime ADD COLUMN created_at TEXT');
db.exec(`
CREATE TABLE IF NOT EXISTS favorites(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, anime_id INTEGER REFERENCES anime(id) ON DELETE CASCADE, PRIMARY KEY(user_id,anime_id));
CREATE TABLE IF NOT EXISTS progress(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, source_id INTEGER REFERENCES videos(id) ON DELETE CASCADE, seconds REAL, at TEXT, PRIMARY KEY(user_id,source_id));
CREATE TABLE IF NOT EXISTS videos(id INTEGER PRIMARY KEY, anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE, label TEXT, url TEXT NOT NULL, licence TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS anime_kind ON anime(kind,review,year);
`);

for (const c of ['season', 'episode']) if (!db.prepare('PRAGMA table_info(videos)').all().some(x => x.name === c)) db.exec(`ALTER TABLE videos ADD COLUMN ${c} INTEGER`);
db.exec(`CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, anime_id INTEGER REFERENCES anime(id) ON DELETE CASCADE, body TEXT NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);`);
export const setting = k => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value;
export const setSetting = (k, v) => db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
db.exec(`CREATE TABLE IF NOT EXISTS resets(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, expires INTEGER);
CREATE TABLE IF NOT EXISTS episodes(anime_id INTEGER REFERENCES anime(id) ON DELETE CASCADE, season INTEGER, episode INTEGER, title TEXT, PRIMARY KEY(anime_id,season,episode));`);
