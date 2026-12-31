/* Gives the page its storage, uploads and admin login from this server. */
{
const me = fetch('/api/me').then(r => r.json()).catch(() => ({ admin: false }));
let docs = {}, first; const ready = new Promise(r => first = r), subs = new Set();
const depth = p => p.split('/').length;
const list = c => Object.entries(docs).filter(([k]) => k.startsWith(c + '/') && depth(k) === depth(c) + 1);
const snap = c => ({ docs: list(c).map(([k, v]) => ({ id: k.split('/').pop(), exists: true, data: () => structuredClone(v) })), metadata: { fromCache: false } });
const tell = () => { for (const s of [...subs]) { const now = JSON.stringify(list(s.c)); if (now !== s.was) { s.was = now; s.f(snap(s.c)); } } };
new EventSource('/api/events').onmessage = e => { docs = JSON.parse(e.data); first(); tell(); };
async function call(method, url, body) {
  let r; try { r = await fetch(url, { method, body }); } catch { throw { code: 'unavailable' }; }
  if (r.status === 403) throw { code: 'invalid_argument' };
  const j = await r.json().catch(() => ({})); if (!r.ok) throw { code: 'unavailable', message: j.error }; return j;
}
const at = p => '/api/doc?path=' + encodeURIComponent(p);
const db = {
  doc: p => ({ set: async d => { await call('PUT', at(p), JSON.stringify(d)); docs = { ...docs, [p]: d }; tell(); }, delete: async () => { await call('DELETE', at(p)); docs = { ...docs }; delete docs[p]; tell(); } }),
  collection: c => ({ get: async () => { await ready; return snap(c); }, onSnapshot: f => { const s = { c, f }; ready.then(() => { subs.add(s); s.was = JSON.stringify(list(c)); f(snap(c)); }); return () => { subs.delete(s); s.f = () => {}; }; } })
};
window.claude = { use: async n => n === 'db' ? db
  : n === 'user' ? { can: async () => (await me).admin, canEdit: async () => (await me).admin, isOwner: async () => (await me).admin }
  : n === 'assets' ? ((await me).admin ? { upload: b => call('POST', '/api/upload', b) } : null) : null };

addEventListener('DOMContentLoaded', async () => {
  const { admin } = await me, b = document.createElement('button'), d = document.createElement('dialog');
  b.id = 'adm'; b.textContent = admin ? 'Log out' : 'Admin'; document.querySelector('.bar').append(b);
  d.className = 'box'; d.id = 'login'; d.style.margin = 'auto';
  d.innerHTML = '<h2>Admin login</h2><form><div><label for="au">User name</label><input type="text" id="au" name="username" autocomplete="username" autocapitalize="off" required></div><div><label for="ap">Password</label><input type="password" id="ap" name="password" autocomplete="current-password" required></div><p id="ae" role="alert" hidden></p><div class="row"><button class="b go">Log in</button><button type="button" class="b" id="ax">Cancel</button></div></form>';
  document.body.append(d);
  b.onclick = async () => { if (!admin) return d.showModal(); await call('POST', '/api/logout').catch(() => {}); location.reload(); };
  d.querySelector('#ax').onclick = () => d.close();
  d.querySelector('form').onsubmit = async e => { e.preventDefault(); const err = d.querySelector('#ae');
    try { await call('POST', '/api/login', JSON.stringify({ user: d.querySelector('#au').value, password: d.querySelector('#ap').value })); location.reload(); }
    catch (x) { err.hidden = false; err.textContent = x.message || 'The server can’t be reached. Try again.'; } };
});
}
