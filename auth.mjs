import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { db } from './db.mjs';
const sha = t => createHash('sha256').update(t).digest('hex');
export function hash(password) {
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + scryptSync(password, salt, 64).toString('hex');
}
function verify(password, stored) {
  const [salt, key] = stored.split(':');
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), 64), Buffer.from(key, 'hex'));
}
export function createUser(email, password, role = 'USER') {
  if (!/^\S+@\S+\.\S+$/.test(email || '') || (password || '').length < 10) throw new Error('E-mail invalide ou mot de passe de moins de 10 caractères');
  return db.prepare('INSERT INTO users(email,pass,role) VALUES(?,?,?)').run(email.toLowerCase(), hash(password), role).lastInsertRowid;
}
export function login(email, password) {
  const u = db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(String(email).toLowerCase());
  if (!u || !verify(String(password), u.pass)) return null;
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(sha(token), u.id, Date.now() + 7 * 864e5);
  return { token, user: u };
}
export const userFrom = token => token && db.prepare(
  'SELECT u.id,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1'
).get(sha(token), Date.now());
export const logout = token => token && db.prepare('DELETE FROM sessions WHERE token=?').run(sha(token));
