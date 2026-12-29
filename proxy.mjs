import { next } from '@vercel/functions/middleware';
import crypto from 'node:crypto';

// Site-wide content gate. The cookie carries the same signed session token the
// app already uses; this middleware verifies it before any page, static asset
// or API request is allowed through.
const COOKIE = 'ptk_session';
const PUBLIC = new Set([
  '/', '/index.html', '/style.css', '/logo.jpg', '/ptk-nav.js', '/ptk-auth.js',
  '/favicon.ico', '/api/login', '/api/logout'
]);

function secret() {
  return process.env.SESSION_SECRET ||
    crypto.createHash('sha256').update('ptk:' + (process.env.UPSTASH_REDIS_REST_TOKEN || '')).digest('hex');
}

function cookieValue(header, name) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0 || part.slice(0, i).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(i + 1).trim()); } catch (e) { return null; }
  }
  return null;
}

function validToken(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return false;
  const good = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return !!(p && p.exp > Date.now());
  } catch (e) { return false; }
}

function isApi(pathname) {
  return pathname === '/api' || pathname.startsWith('/api/');
}

function toLogin(url) {
  const dest = new URL('/index.html', url);
  const back = url.pathname.replace(/^\/+/, '') + url.search;
  if (back) dest.searchParams.set('next', back);
  return Response.redirect(dest, 302);
}

export default function proxy(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (PUBLIC.has(path)) return next();
  if (validToken(cookieValue(request.headers.get('cookie'), COOKIE))) return next();
  if (isApi(path)) {
    return new Response(JSON.stringify({ error: 'Please log in again.', login: true }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
  }
  return toLogin(url);
}
