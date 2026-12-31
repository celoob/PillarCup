'use strict';
// Gaming Warlords Grand Tourney server. Node only, no packages to install.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 8080;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const USER = process.env.ADMIN_USER || '';
const PASS = process.env.ADMIN_PASSWORD || '';
if (!USER || PASS.length < 8) {
  console.error('Set ADMIN_USER, and ADMIN_PASSWORD with at least 8 characters.');
  process.exit(1);
}

const UP = path.join(DATA, 'uploads'), DB = path.join(DATA, 'db.json'), PUB = path.join(__dirname, 'public');
fs.mkdirSync(UP, { recursive: true });

/* ---------- storage: one JSON file, replaced in one step so a crash can't leave half of it ---------- */
let docs = new Map();
if (fs.existsSync(DB)) docs = new Map(Object.entries(JSON.parse(fs.readFileSync(DB, 'utf8'))));
const all = () => JSON.stringify(Object.fromEntries(docs));
function save(next) {
  fs.writeFileSync(DB + '.tmp', JSON.stringify(Object.fromEntries(next)), { mode: 0o600 });
  fs.renameSync(DB + '.tmp', DB);
  docs = next;
  for (const res of viewers) res.write(`data: ${all()}\n\n`);
}

/* ---------- live updates ---------- */
const viewers = new Set();
setInterval(() => { for (const res of viewers) res.write(': still here\n\n'); }, 25000).unref();

/* ---------- admin login: a signed cookie, void as soon as the user name or password changes ---------- */
const secretFile = path.join(DATA, 'secret');
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const key = crypto.createHash('sha256').update(JSON.stringify([fs.readFileSync(secretFile, 'utf8'), USER, PASS])).digest();
const sign = t => crypto.createHmac('sha256', key).update(t).digest('hex');
const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());
const DAYS = 30;
function isAdmin(req) {
  const m = /(?:^|;\s*)pillar=(\d+)\.([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || '');
  return !!m && same(sign(m[1]), m[2]) && Number(m[1]) > Date.now();
}
const cookie = (req, v, age) => `pillar=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;
const tries = new Map(); // address -> failed logins
setInterval(() => tries.clear(), 5 * 60e3).unref();

/* ---------- helpers ---------- */
const send = (res, code, body, type = 'application/json; charset=utf-8', extra = {}) =>
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra }).end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
class Stop extends Error { constructor(code, msg) { super(msg); this.code = code; } }
async function body(req, max) {
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw new Stop(413, 'Too big'); parts.push(c); }
  return Buffer.concat(parts);
}
const json = async (req, max) => { try { return JSON.parse((await body(req, max)).toString('utf8')); } catch (e) { throw e instanceof Stop ? e : new Stop(400, 'Not valid JSON'); } };
const DOC = /^tournaments\/[\w.-]{1,80}(\/games\/[\w.-]{1,80})?$/;
const kind = b => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'image/png'
  : b.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? 'image/jpeg'
  : /^GIF8[79]a/.test(b.subarray(0, 6).toString('latin1')) ? 'image/gif'
  : b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : null;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png' };
const files = new Map(); // only what ships in public/ can ever be served
(function read(dir, url) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true }))
    if (f.isDirectory()) read(path.join(dir, f.name), url + f.name + '/');
    else files.set(url + f.name, [fs.readFileSync(path.join(dir, f.name)), TYPES[path.extname(f.name)] || 'application/octet-stream']);
})(PUB, '/');
files.set('/', files.get('/index.html'));

/* ---------- routes ---------- */
async function handle(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'");
  const url = new URL(req.url, 'http://x'), p = url.pathname, get = req.method === 'GET' || req.method === 'HEAD';

  if (get) {
    if (files.has(p)) { const [buf, type] = files.get(p); return send(res, 200, buf, type, { 'Cache-Control': type === 'font/woff2' ? 'public, max-age=31536000' : 'no-cache' }); }
    if (p === '/healthz') return send(res, 200, 'ok', 'text/plain');
    if (p === '/api/me') return send(res, 200, { admin: isAdmin(req) });
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      res.write(`retry: 2000\ndata: ${all()}\n\n`);
      viewers.add(res); res.on('close', () => viewers.delete(res));
      return;
    }
    const m = /^\/_blob\/([0-9a-f]{32})$/.exec(p);
    if (m) {
      let buf; try { buf = await fs.promises.readFile(path.join(UP, m[1])); } catch { throw new Stop(404, 'Not found'); }
      return send(res, 200, buf, kind(buf) || 'application/octet-stream', { 'Cache-Control': 'public, max-age=31536000, immutable' });
    }
    throw new Stop(404, 'Not found');
  }

  // Everything below changes something, so it must come from this site.
  if (req.headers.origin) { let h; try { h = new URL(req.headers.origin).host; } catch {} if (h !== (req.headers['x-forwarded-host'] || req.headers.host)) throw new Stop(403, 'Wrong origin'); }

  if (p === '/api/login' && req.method === 'POST') {
    const ip = req.socket.remoteAddress, n = tries.get(ip) || 0;
    if (n >= 10) throw new Stop(429, 'Too many tries. Wait 5 minutes.');
    const b = await json(req, 4096), u = same(b?.user, USER), w = same(b?.password, PASS);
    if (!(u && w)) { tries.set(ip, n + 1); throw new Stop(401, 'Wrong user name or password.'); }
    tries.delete(ip);
    const until = String(Date.now() + DAYS * 864e5);
    return send(res, 200, { admin: true }, undefined, { 'Set-Cookie': cookie(req, `${until}.${sign(until)}`, DAYS * 86400) });
  }
  if (p === '/api/logout' && req.method === 'POST') return send(res, 200, { admin: false }, undefined, { 'Set-Cookie': cookie(req, '', 0) });

  if (!isAdmin(req)) throw new Stop(403, 'Only the admin can change this.');

  if (p === '/api/doc' && (req.method === 'PUT' || req.method === 'DELETE')) {
    const id = url.searchParams.get('path') || '';
    if (!DOC.test(id)) throw new Stop(400, 'Bad path');
    let value;
    if (req.method === 'PUT') { value = await json(req, 256 * 1024); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Stop(400, 'Expected an object'); }
    const next = new Map(docs); // built after the body arrived, so two saves can't undo each other
    if (value) next.set(id, value); else next.delete(id);
    save(next);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/upload' && req.method === 'POST') {
    const buf = await body(req, 8 * 1024 * 1024);
    if (!kind(buf)) throw new Stop(415, 'Use a PNG, JPG, GIF or WebP picture.');
    const id = crypto.randomBytes(16).toString('hex');
    await fs.promises.writeFile(path.join(UP, id), buf);
    return send(res, 200, { id });
  }
  throw new Stop(404, 'Not found');
}

const server = http.createServer((req, res) => handle(req, res).catch(e => {
  if (!(e instanceof Stop)) console.error(e);
  if (res.headersSent) return res.destroy();
  send(res, e instanceof Stop ? e.code : 500, { error: e instanceof Stop ? e.message : 'Something went wrong on the server.' }, undefined, e.code === 413 ? { Connection: 'close' } : {});
}));
server.listen(PORT, () => console.log(`Gaming Warlords Grand Tourney is running on port ${PORT}. Admin user: ${USER}`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(); server.closeAllConnections(); process.exit(0); });
