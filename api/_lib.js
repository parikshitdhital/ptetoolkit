const crypto = require('crypto');

function getRedis() {
  const url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN missing in Vercel (add them, then redeploy)');
  let Redis;
  try { ({ Redis } = require('@upstash/redis')); }
  catch (e) { throw new Error('Database library not installed: package.json is missing from the repo root'); }
  return new Redis({ url, token });
}

const secret = () => process.env.SESSION_SECRET ||
  crypto.createHash('sha256').update('ptk:' + (process.env.UPSTASH_REDIS_REST_TOKEN || '')).digest('hex');

function hashPw(pw, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(pw, salt, 32).toString('hex') };
}
function checkPw(pw, u) {
  const h = crypto.scryptSync(pw, u.salt, 32), b = Buffer.from(u.hash, 'hex');
  return h.length === b.length && crypto.timingSafeEqual(h, b);
}

function sign(p) {
  const b = Buffer.from(JSON.stringify(p)).toString('base64url');
  return b + '.' + crypto.createHmac('sha256', secret()).update(b).digest('base64url');
}
function verify(t) {
  const [b, s] = String(t).split('.');
  if (!b || !s) return null;
  const good = crypto.createHmac('sha256', secret()).update(b).digest('base64url');
  if (s.length !== good.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good))) return null;
  try { const p = JSON.parse(Buffer.from(b, 'base64url').toString()); return p.exp > Date.now() ? p : null; }
  catch (e) { return null; }
}

// The owner (admin) has no account record: the password is the TEACHER_PASSWORD setting in Vercel.
// The token carries a fingerprint of it, so changing the password logs the owner out everywhere.
const ownerPv = () => crypto.createHmac('sha256', secret()).update('owner:' + (process.env.TEACHER_PASSWORD || '')).digest('hex').slice(0, 16);
function checkOwnerPw(pw) {
  const real = process.env.TEACHER_PASSWORD;
  if (!real) return false;
  const h = s => crypto.createHash('sha256').update(String(s)).digest();
  return crypto.timingSafeEqual(h(pw), h(real));
}
const ownerToken = () => sign({ o: 1, pv: ownerPv(), exp: Date.now() + 7 * 864e5 });
const ownerRecord = () => ({ username: 'owner', name: 'Admin', role: 'owner' });   // "owner" is a reserved username

// Returns the student record if the Bearer token is valid, the account exists, and the password has not changed since
async function getStudent(req, redis) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return null;
  const p = verify(m[1]);
  if (!p) return null;
  if (p.o) return (process.env.TEACHER_PASSWORD && p.pv === ownerPv()) ? ownerRecord() : null;
  const u = await redis.hget('pte:users', p.u);
  return (u && u.hash.slice(0, 12) === p.pv) ? u : null;
}

function cleanUsername(s) {
  s = String(s || '').trim().toLowerCase();
  return /^[a-z0-9._-]{3,30}$/.test(s) ? s : null;
}

// Who is calling? The owner or a logged-in account with a role ('student' by default)
async function getActor(req, redis) {
  const u = await getStudent(req, redis);
  return u ? { role: u.role || 'student', username: u.username, name: u.name } : null;
}
const isOwner = a => !!a && a.role === 'owner';
const canManageContent = a => isOwner(a);                                                // only the owner edits content
const canViewStudents = a => !!a && (a.role === 'owner' || a.role === 'teacher');     // staff teachers may look, not change
// Owners may view any account; staff teachers only student accounts (or themselves).
async function canViewTarget(redis, actor, username) {
  if (!actor || !username) return false;
  if (actor.role === 'owner') return true;
  if (actor.role === 'teacher') {
    if (username === actor.username) return true;
    const u = await redis.hget('pte:users', username);
    return !!u && (u.role || 'student') === 'student';
  }
  return username === actor.username;
}

// The same signed token is also kept in an HttpOnly cookie for the site-wide gate.
const SESSION_COOKIE = 'ptk_session';
function sessionCookie(token) {
  const p = verify(token) || {};
  const maxAge = Math.max(0, Math.floor(((Number(p.exp) || 0) - Date.now()) / 1000));
  return SESSION_COOKIE + '=' + encodeURIComponent(token) + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + maxAge;
}
function clearSessionCookie() {
  return SESSION_COOKIE + '=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
}

// Save a record at the top of a student's list, or replace an existing one (same id) when re-submitting
async function putRecord(redis, key, rec, replaceId, cap) {
  if (replaceId) {
    const list = (await redis.lrange(key, 0, -1)) || [];
    const i = list.findIndex(x => x.id === replaceId);
    if (i >= 0) { list[i] = rec; await redis.del(key); await redis.rpush(key, ...list); return; }
  }
  await redis.lpush(key, rec);
  await redis.ltrim(key, 0, (cap || 200) - 1);
}
async function findRecord(redis, key, id) {
  return ((await redis.lrange(key, 0, -1)) || []).find(x => x.id === id) || null;
}

module.exports = { putRecord, findRecord, getRedis, checkOwnerPw, ownerToken, hashPw, checkPw, sign, verify, getStudent, cleanUsername, getActor, isOwner, canManageContent, canViewStudents, canViewTarget, SESSION_COOKIE, sessionCookie, clearSessionCookie };
