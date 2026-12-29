import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { db, log, setting, setSetting } from './db.mjs';
import { createUser, login, logout, userFrom, hash } from './auth.mjs';
import { syncAll, norm, importEpisodes } from './sync.mjs';

const fail = (status, message) => Object.assign(new Error(message), { status });
const attempts = new Map();
const routes = [];
const route = (method, path, roles, fn) => routes.push({ method, re: new RegExp(`^${path}$`), roles, fn });
const ADMIN = ['ADMIN', 'OWNER'];
const USER = ['USER', ...ADMIN];
const ALLOWED_KINDS = ['anime', 'film', 'serie', 'documentaire', 'musique', 'image'];

function limit(key, max = 10, windowMs = 9e5) {
  const now = Date.now(), a = attempts.get(key);
  if (!a || now - a.t > windowMs) return attempts.set(key, { n: 1, t: now });
  if (++a.n > max) throw fail(429, 'Trop de tentatives, réessayez plus tard');
}

function near(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return false;
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length] <= max;
}

function https(v) {
  if (v && !/^https:\/\/\S+$/.test(v)) throw fail(400, 'URL https requise');
  return v || null;
}

function start(res, email, password) {
  const s = login(email, password);
  if (!s) throw fail(401, 'Identifiants incorrects');
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${s.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}`);
  return { role: s.user.role, redirect: s.user.role === 'USER' ? '/' : '/admin' };
}

route('POST', '/api/register', null, ({ body, res, ip }) => {
  limit('r' + ip);
  if (setting('registration') === 'closed') throw fail(403, 'Inscriptions fermées');
  createUser(body.email, body.password);
  return start(res, body.email, body.password);
});

route('POST', '/api/login', null, ({ body, res, ip }) => {
  limit('l' + ip);
  return start(res, body.email, body.password);
});

route('POST', '/api/logout', null, ({ token }) => {
  logout(token);
  return {};
});

route('GET', '/api/me', USER, ({ user }) => user);

route('GET', '/api/anime', null, ({ url }) => {
  const p = url.searchParams, page = Math.max(1, parseInt(p.get('page')) || 1);
  const qNorm = norm(p.get('q'));
  const where = ['review=0', 'search LIKE ?'], args = [`%${qNorm}%`];
  if (p.get('kind')) { where.push('kind=?'); args.push(p.get('kind')); }
  if (p.get('year')) { where.push('year=?'); args.push(Number(p.get('year'))); }
  if (p.get('genre')) { where.push('genres LIKE ?'); args.push(`%${p.get('genre')}%`); }
  const sql = w => `SELECT id,title,type,kind,year,poster,status FROM anime WHERE ${w.join(' AND ')} ORDER BY year DESC,id DESC LIMIT 24 OFFSET ?`;
  const found = db.prepare(sql(where)).all(...args, (page - 1) * 24);
  if (!found.length && page === 1 && qNorm.length >= 2) {
    db.prepare('INSERT INTO telemetry(kind,detail) VALUES(?,?)').run('zero_search', qNorm.slice(0, 80));
  }
  const q = qNorm.slice(0, 60);
  if (found.length || page > 1 || q.length < 4) return found;
  const max = q.length > 7 ? 2 : 1;
  const ids = db.prepare(`SELECT id,search FROM anime WHERE ${where.filter((_, i) => i !== 1).join(' AND ')}`).all(...args.slice(1))
    .filter(r => r.search.split('|').some(t => near(q, t, max) || t.split(' ').some(w => near(q, w, max))))
    .slice(0, 24).map(r => r.id);
  return ids.length ? db.prepare(sql([`id IN (${ids.map(Number)})`])).all(0) : [];
});

const visible = id => {
  if (!db.prepare('SELECT 1 FROM anime WHERE id=? AND review=0').get(id)) throw fail(404, 'Introuvable');
  return id;
};
const card = 'a.id,a.title,a.type,a.year,a.poster';

route('GET', '/api/favorites', USER, ({ user }) =>
  db.prepare(`SELECT ${card} FROM favorites f JOIN anime a ON a.id=f.anime_id WHERE f.user_id=? AND a.review=0`).all(user.id));

route('PUT', '/api/favorites/(\d+)', USER, ({ user, params }) => {
  db.prepare('INSERT OR IGNORE INTO favorites VALUES(?,?)').run(user.id, visible(params[0]));
  return {};
});

route('DELETE', '/api/favorites/(\d+)', USER, ({ user, params }) => {
  db.prepare('DELETE FROM favorites WHERE user_id=? AND anime_id=?').run(user.id, params[0]);
  return {};
});

route('GET', '/api/history', USER, ({ user }) =>
  db.prepare(`SELECT ${card},p.seconds FROM progress p JOIN videos v ON v.id=p.source_id JOIN anime a ON a.id=v.anime_id WHERE p.user_id=? AND a.review=0 ORDER BY p.at DESC LIMIT 50`).all(user.id));

route('GET', '/api/videos/(\d+)', USER, ({ user, params }) =>
  db.prepare('SELECT v.id,v.label,v.url,v.season,v.episode,p.seconds FROM videos v LEFT JOIN progress p ON p.source_id=v.id AND p.user_id=? WHERE v.anime_id=? ORDER BY v.season,v.episode,v.id').all(user.id, visible(params[0])));

route('PUT', '/api/progress/(\d+)', USER, ({ user, params, body }) => {
  db.prepare("INSERT INTO progress VALUES(?,?,?,datetime('now')) ON CONFLICT DO UPDATE SET seconds=excluded.seconds,at=excluded.at")
    .run(user.id, params[0], Math.max(0, Number(body.seconds) || 0));
  return {};
});

route('POST', '/api/admin/videos', ADMIN, ({ body, user }) => {
  if (!String(body.licence || '').trim() || !body.url) throw fail(400, 'URL et justificatif de droits obligatoires');
  db.prepare('INSERT INTO videos(anime_id,label,url,licence,season,episode) VALUES(?,?,?,?,?,?)')
    .run(body.anime_id, body.label || 'Média', https(body.url), String(body.licence).trim(), Number(body.season) || null, Number(body.episode) || null);
  log(user.id, 'video_add', body.anime_id);
  return {};
});

route('DELETE', '/api/admin/videos/(\d+)', ADMIN, ({ params, user }) => {
  db.prepare('DELETE FROM videos WHERE id=?').run(params[0]);
  log(user.id, 'video_delete', params[0]);
  return {};
});

route('POST', '/api/admin/anime', ADMIN, ({ body, user }) => {
  if (!body.title || !ALLOWED_KINDS.includes(body.kind)) throw fail(400, 'Titre et catégorie requis');
  const id = db.prepare("INSERT INTO anime(title,kind,year,genres,synopsis,poster,search,locked,created_at) VALUES(?,?,?,?,?,?,?,1,datetime('now'))")
    .run(body.title, body.kind, Number(body.year) || null, body.genres || null, body.synopsis || null, https(body.poster), `|${norm(body.title)}|`).lastInsertRowid;
  log(user.id, 'anime_add', id);
  return { id: Number(id) };
});

route('GET', '/api/anime/(\d+)', null, ({ params }) =>
  db.prepare('SELECT * FROM anime WHERE id=? AND review=0').get(params[0]) || Promise.reject(fail(404, 'Introuvable')));

route('GET', '/api/admin/stats', ADMIN, () => ({
  total: db.prepare('SELECT count(*) n FROM anime').get().n,
  nouveaux24h: db.prepare("SELECT count(*) n FROM anime WHERE created_at>datetime('now','-1 day')").get().n,
  aValider: db.prepare('SELECT id,title,year,type FROM anime WHERE review=1 LIMIT 100').all(),
  sources: db.prepare('SELECT source,count(*) n FROM external GROUP BY source').all(),
  journal: db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 50').all()
}));

route('POST', '/api/admin/sync', ADMIN, ({ user }) => {
  log(user.id, 'sync_manual');
  syncAll();
  return { started: true };
});

route('PATCH', '/api/admin/anime/(\d+)', ADMIN, ({ params, body, user }) => {
  const keys = ['title', 'synopsis', 'poster', 'banner', 'review'].filter(k => k in body);
  if (!keys.length) throw fail(400, 'Rien à modifier');
  https(body.poster);
  https(body.banner);
  if ('title' in body) db.prepare('UPDATE anime SET search=? WHERE id=?').run(`|${norm(body.title)}|`, params[0]);
  db.prepare(`UPDATE anime SET ${keys.map(k => k + '=?').join(',')},locked=1 WHERE id=?`).run(...keys.map(k => body[k]), params[0]);
  log(user.id, 'anime_update', params[0]);
  return {};
});

route('DELETE', '/api/admin/anime/(\d+)', ADMIN, ({ params, user }) => {
  db.prepare('DELETE FROM anime WHERE id=?').run(params[0]);
  log(user.id, 'anime_delete', params[0]);
  return {};
});

route('GET', '/api/admin/users', ADMIN, () =>
  db.prepare('SELECT id,email,role,active FROM users').all());

route('PATCH', '/api/owner/users/(\d+)', ['OWNER'], ({ params, body, user }) => {
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(params[0]);
  if (!target || target.role === 'OWNER') throw fail(403, 'Modification interdite');
  const role = ['USER', 'ADMIN'].includes(body.role) ? body.role : target.role;
  const active = 'active' in body ? Number(!!body.active) : target.active;
  db.prepare('UPDATE users SET role=?,active=? WHERE id=?').run(role, active, target.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
  log(user.id, 'user_update', `${target.id} ${role} actif=${active}`);
  return {};
});

route('POST', '/api/password', USER, ({ user, body, res }) => {
  limit('p' + user.id);
  if (!login(user.email, body.current)) throw fail(403, 'Mot de passe actuel incorrect');
  if (String(body.password || '').length < 10) throw fail(400, '10 caractères minimum');
  db.prepare('UPDATE users SET pass=? WHERE id=?').run(hash(body.password), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
  return start(res, user.email, body.password);
});

route('POST', '/api/owner/users/(\d+)/reset', ['OWNER'], ({ params, user }) => {
  const t = db.prepare("SELECT id FROM users WHERE id=? AND role<>'OWNER'").get(params[0]);
  if (!t) throw fail(403, 'Modification interdite');
  const password = randomBytes(9).toString('base64url');
  db.prepare('UPDATE users SET pass=? WHERE id=?').run(hash(password), t.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(t.id);
  log(user.id, 'password_reset', t.id);
  return { password };
});

route('GET', '/api/comments/(\d+)', null, ({ params, user }) =>
  db.prepare("SELECT c.id,c.body,c.at,substr(u.email,1,instr(u.email,'@')-1) author,c.user_id=? mine FROM comments c JOIN users u ON u.id=c.user_id WHERE c.anime_id=? ORDER BY c.id DESC LIMIT 50")
    .all(user?.id ?? 0, visible(params[0])));

route('POST', '/api/comments/(\d+)', USER, ({ params, user, body }) => {
  const text = String(body.body || '').trim().slice(0, 1000);
  if (!text) throw fail(400, 'Commentaire vide');
  limit('c' + user.id);
  db.prepare('INSERT INTO comments(user_id,anime_id,body) VALUES(?,?,?)').run(user.id, visible(params[0]), text);
  return {};
});

route('DELETE', '/api/comments/(\d+)', USER, ({ params, user }) => {
  const r = db.prepare('DELETE FROM comments WHERE id=? AND (user_id=? OR ?)').run(params[0], user.id, Number(user.role !== 'USER'));
  if (!r.changes) throw fail(403, 'Suppression interdite');
  log(user.id, 'comment_delete', params[0]);
  return {};
});

route('GET', '/api/settings', null, () => ({
  announcement: setting('announcement') || '',
  registration: setting('registration') || 'open'
}));

route('PUT', '/api/owner/settings', ['OWNER'], ({ body, user }) => {
  if ('announcement' in body) setSetting('announcement', String(body.announcement).slice(0, 300));
  if (['open', 'closed'].includes(body.registration)) setSetting('registration', body.registration);
  log(user.id, 'settings');
  return {};
});

route('GET', '/api/admin/usage', ADMIN, () => ({
  ...db.prepare('SELECT (SELECT count(*) FROM users) comptes,(SELECT count(*) FROM favorites) favoris,(SELECT count(*) FROM comments) commentaires,(SELECT count(*) FROM progress) lectures').get(),
  top: db.prepare('SELECT a.title,count(DISTINCT p.user_id) n FROM progress p JOIN videos v ON v.id=p.source_id JOIN anime a ON a.id=v.anime_id GROUP BY a.id ORDER BY n DESC LIMIT 5').all()
}));

// DMCA / Signalement de retrait
route('POST', '/api/takedowns', null, ({ body, ip }) => {
  limit('dmca' + ip, 5, 36e5);
  const email = String(body.email || '').trim().slice(0, 180);
  const reason = String(body.reason || '').trim().slice(0, 2000);
  const animeId = body.anime_id ? Number(body.anime_id) : null;
  if (!/^\S+@\S+\.\S+$/.test(email) || reason.length < 10) throw fail(400, 'E-mail valide et motif requis');
  const r = db.prepare('INSERT INTO takedowns(anime_id,requester_email,reason) VALUES(?,?,?)').run(animeId, email, reason);
  log(null, 'dmca_submit', `id=${r.lastInsertRowid} anime=${animeId || ''}`);
  return { id: Number(r.lastInsertRowid) };
});

route('GET', '/api/admin/takedowns', ADMIN, () =>
  db.prepare('SELECT * FROM takedowns ORDER BY id DESC LIMIT 100').all());

route('PATCH', '/api/admin/takedowns/(\d+)', ADMIN, ({ params, body, user }) => {
  const status = body.status;
  if (!['resolved', 'rejected'].includes(status)) throw fail(400, 'Statut invalide');
  const row = db.prepare('SELECT * FROM takedowns WHERE id=?').get(params[0]);
  if (!row) throw fail(404, 'Demande introuvable');
  db.prepare("UPDATE takedowns SET status=?,resolved_at=datetime('now') WHERE id=?").run(status, row.id);
  if (status === 'resolved' && body.hide_anime && row.anime_id) {
    db.prepare('UPDATE anime SET review=1,locked=1 WHERE id=?').run(row.anime_id);
  }
  log(user.id, 'dmca_update', `${row.id} -> ${status}`);
  return {};
});

// Télémétrie (HLS errors, TTFF, recherches sans résultat)
route('POST', '/api/telemetry', null, ({ body, ip }) => {
  limit('tel' + ip, 120, 60e3);
  const kind = String(body.kind || '').slice(0, 40);
  if (!['hls_error', 'ttff', 'zero_search'].includes(kind)) throw fail(400, 'Type invalide');
  const detail = String(body.detail || '').slice(0, 300);
  db.prepare('INSERT INTO telemetry(kind,detail) VALUES(?,?)').run(kind, detail);
  return {};
});

route('GET', '/api/admin/telemetry', ADMIN, () => ({
  counts: db.prepare("SELECT kind,count(*) n FROM telemetry WHERE at>datetime('now','-7 days') GROUP BY kind").all(),
  recent: db.prepare('SELECT * FROM telemetry ORDER BY id DESC LIMIT 50').all()
}));

const sha = t => createHash('sha256').update(String(t)).digest('hex');

route('POST', '/api/forgot', null, ({ body, ip }) => {
  limit('f' + ip);
  const { RESEND_API_KEY: key, MAIL_FROM: from, PUBLIC_URL: site } = process.env;
  if (!key || !from || !site) throw fail(503, 'Envoi d’e-mails non configuré');
  const u = db.prepare('SELECT id,email FROM users WHERE email=? AND active=1').get(String(body.email).toLowerCase());
  if (u) {
    const token = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM resets WHERE user_id=? OR expires<?').run(u.id, Date.now());
    db.prepare('INSERT INTO resets VALUES(?,?,?)').run(sha(token), u.id, Date.now() + 36e5);
    fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: u.email, subject: 'SB : nouveau mot de passe',
        text: `Lien valable 1 heure : ${site}/#reset=${token}`
      })
    }).then(r => {
      if (!r.ok) log(u.id, 'mail_error', r.status);
    }).catch(e => log(u.id, 'mail_error', e.message));
  }
  return {};
});

route('POST', '/api/reset', null, ({ body }) => {
  const r = db.prepare('SELECT user_id FROM resets WHERE token=? AND expires>?').get(sha(body.token), Date.now());
  if (!r) throw fail(400, 'Lien invalide ou expiré');
  if (String(body.password || '').length < 10) throw fail(400, '10 caractères minimum');
  db.prepare('UPDATE users SET pass=? WHERE id=?').run(hash(body.password), r.user_id);
  for (const t of ['sessions', 'resets']) db.prepare(`DELETE FROM ${t} WHERE user_id=?`).run(r.user_id);
  return {};
});

route('GET', '/api/episodes/(\d+)', null, ({ params }) =>
  db.prepare('SELECT season,episode,title FROM episodes WHERE anime_id=? ORDER BY season,episode').all(visible(params[0])));

route('POST', '/api/admin/episodes/(\d+)', ADMIN, async ({ params, user }) => {
  const count = await importEpisodes(Number(visible(params[0]))).catch(() => {
    throw fail(502, 'Source indisponible');
  });
  log(user.id, 'episodes_import', `${params[0]} : ${count}`);
  return { count };
});

export const server = http.createServer(async (req, res) => {
  const send = (code, data) => {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify(data));
  };

  try {
    const url = new URL(req.url, 'http://x');
    const token = /(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1];
    const user = userFrom(token);

    for (const r of routes) {
      const m = r.method === req.method && r.re.exec(url.pathname);
      if (!m) continue;
      if (r.roles && !user) throw fail(401, 'Connexion requise');
      if (r.roles && !r.roles.includes(user.role)) throw fail(403, 'Accès refusé');

      let body = {};
      if (req.method !== 'GET') {
        if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415, 'JSON requis');
        let raw = '';
        for await (const c of req) if ((raw += c).length > 1e5) throw fail(413, 'Trop volumineux');
        body = JSON.parse(raw || '{}') || {};
      }

      return send(200, await r.fn({
        req, res, url, body, user, token,
        params: m.slice(1),
        ip: (process.env.TRUST_PROXY && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress
      }));
    }

    const files = {
      '/app.js': { type: 'text/javascript', cache: 'public, max-age=3600' },
      '/manifest.webmanifest': { type: 'application/manifest+json', cache: 'public, max-age=86400' },
      '/sw.js': { type: 'text/javascript', cache: 'no-cache' }
    };

    if (req.method === 'GET' && files[url.pathname]) {
      const meta = files[url.pathname];
      res.writeHead(200, {
        'Content-Type': meta.type + '; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': meta.cache
      });
      return res.end(await readFile(new URL('.' + url.pathname, import.meta.url)));
    }

    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-cache'
      });
      return res.end(await readFile(new URL('./index.html', import.meta.url)));
    }

    throw fail(404, 'Introuvable');
  } catch (e) {
    send(e.status || 400, { error: e.status ? e.message : 'Requête invalide' });
  }
});

if (process.argv[1]?.endsWith('server.mjs')) {
  server.listen(process.env.PORT || 3000, () => console.log('SB prêt'));
  db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
  syncAll();
  setInterval(syncAll, 6 * 3600e3);
}
