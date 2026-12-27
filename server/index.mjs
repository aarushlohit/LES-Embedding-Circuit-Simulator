#!/usr/bin/env node
// LES class-activity server: receives activity metadata from students' LES apps and shows it to the teacher behind a username + password.
// Zero dependencies (Node 22+, built-in node:sqlite). Run it behind an HTTPS reverse proxy. Created by AarushLohit.
//   node server/index.mjs --init                       create the database and print a new ingest key
//   LES_ADMIN_PASSWORD=... node server/index.mjs --create-admin <username>
//   LES_INGEST_KEY=<key> node server/index.mjs         serve (PORT=8787, HOST=127.0.0.1, LES_DB=./les-telemetry.db)
import { pathToFileURL } from 'node:url';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const TYPES = ['signin', 'unlock', 'wrong-code', 'practicum-start', 'record-export', 'example-open', 'exam-start', 'exam-report', 'exam-finish'];
export const CLASSES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
/** Shown to people as Batch 1–7; the letter stays the stored key. */
const batchLabel = (c) => (CLASSES.includes(c) ? `Batch ${CLASSES.indexOf(c) + 1}` : '');
const MAX_BODY = 64 * 1024, MAX_EVENTS = 100, WEEK = 7 * 864e5;

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** Validate one uploaded batch; returns clean rows or throws. Unknown fields are dropped. */
export function cleanBatch(body, now = Date.now()) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.events)) throw new Error('events required');
  const device = String(body.device ?? ''); if (!/^[0-9a-f]{16,64}$/.test(device)) throw new Error('bad device id');
  if (body.events.length > MAX_EVENTS) throw new Error('too many events');
  const rows = [];
  for (const e of body.events) {
    if (!e || typeof e !== 'object') continue;
    const name = typeof e.name === 'string' ? e.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) : '';
    if (!TYPES.includes(e.type) || !name || !Number.isFinite(e.t) || e.t < now - WEEK * 8 || e.t > now + 864e5) continue;
    const cls = CLASSES.includes(e.cls) ? e.cls : '';
    const p = Number.isInteger(e.practicum) && e.practicum >= 1 && e.practicum <= 15 ? e.practicum : null;
    const detail = typeof e.detail === 'string' ? e.detail.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) : '';
    rows.push({ device, t: Math.trunc(e.t), type: e.type, name, cls, practicum: p, detail });
  }
  return rows;
}

export function hashPassword(pw, salt = randomBytes(16).toString('hex')) { return `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`; }
export function checkPassword(pw, stored) {
  const [salt, h] = String(stored).split(':'); if (!salt || !h) return false;
  const a = scryptSync(pw, salt, 32), b = Buffer.from(h, 'hex'); return a.length === b.length && timingSafeEqual(a, b);
}

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, device TEXT NOT NULL, t INTEGER NOT NULL, type TEXT NOT NULL, name TEXT NOT NULL, cls TEXT NOT NULL, practicum INTEGER, detail TEXT NOT NULL, received INTEGER NOT NULL, UNIQUE(device, t, type, practicum, detail));
    CREATE TABLE IF NOT EXISTS admins (username TEXT PRIMARY KEY, pw TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS ev_cls ON events(cls, name);`);
  return db;
}

export function insertRows(db, rows, now = Date.now()) {
  const st = db.prepare('INSERT OR IGNORE INTO events (device,t,type,name,cls,practicum,detail,received) VALUES (?,?,?,?,?,?,?,?)'); let n = 0;
  for (const r of rows) n += Number(st.run(r.device, r.t, r.type, r.name, r.cls, r.practicum, r.detail, now).changes);
  return n;
}

const page = (title, body) => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{font:14px system-ui;margin:24px;max-width:1200px}table{border-collapse:collapse;width:100%;margin:8px 0 20px}th,td{border-bottom:1px solid #ccc;padding:4px 8px;text-align:left}.cards{display:flex;gap:12px;flex-wrap:wrap}.card{border:1px solid #ccc;border-radius:8px;padding:8px 16px}input,select,button{font:inherit;padding:4px 8px}</style>${body}`;
const LABEL = { signin: 'Signed in', unlock: 'Unlocked practicum', 'wrong-code': 'Wrong code', 'practicum-start': 'Started practicum', 'record-export': 'Exported record', 'example-open': 'Opened lab example', 'exam-start': 'Started exam', 'exam-report': 'Exported exam report', 'exam-finish': 'Finished exam' };

export function dashboardHtml(db, cls) {
  const w = CLASSES.includes(cls) ? 'WHERE cls = ?' : '', a = w ? [cls] : [];
  const one = (sql) => db.prepare(sql.replace('@W', w)).get(...a);
  const tot = one(`SELECT COUNT(*) n, COUNT(DISTINCT cls||'|'||name) s, SUM(type='unlock') u, SUM(type='record-export') r, SUM(type='wrong-code') x FROM events @W`);
  const students = db.prepare(`SELECT cls, name, SUM(type='signin') si, SUM(type='record-export') ex, SUM(type='wrong-code') wr, MAX(t) last, COUNT(DISTINCT device) dev, GROUP_CONCAT(DISTINCT CASE WHEN type='unlock' THEN practicum END) un FROM events ${w} GROUP BY cls, name ORDER BY cls, name`).all(...a);
  const recent = db.prepare(`SELECT * FROM events ${w} ORDER BY t DESC LIMIT 300`).all(...a);
  const opts = ['', ...CLASSES].map((c) => `<option value="${c}"${c === (cls || '') ? ' selected' : ''}>${batchLabel(c) || 'All batches'}</option>`).join('');
  const when = (t) => new Date(t).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  return page('LES class activity', `<h1>LES class activity</h1>
<form method=get action=/><select name=cls onchange=this.form.submit()>${opts}</select> <a href="/export.csv${w ? `?cls=${esc(cls)}` : ''}">Download CSV</a></form>
<div class=cards><div class=card><b>${tot.s ?? 0}</b><br>students</div><div class=card><b>${tot.n ?? 0}</b><br>events</div><div class=card><b>${tot.u ?? 0}</b><br>unlocks</div><div class=card><b>${tot.r ?? 0}</b><br>records exported</div><div class=card><b>${tot.x ?? 0}</b><br>wrong codes</div></div>
<h2>Students</h2><table><tr><th>Batch<th>Name<th>Sign-ins<th>Practicums unlocked<th>Records<th>Wrong codes<th>Devices<th>Last seen</tr>${students.map((s) => `<tr><td>${esc(batchLabel(s.cls) || '—')}<td>${esc(s.name)}<td>${s.si}<td>${esc([...new Set(String(s.un ?? '').split(',').filter(Boolean).map(Number))].sort((x, y) => x - y).join(', ') || '—')}<td>${s.ex}<td>${s.wr}<td>${s.dev}<td>${when(s.last)}</tr>`).join('') || '<tr><td colspan=8>No activity received yet.</tr>'}</table>
<h2>Recent events</h2><table><tr><th>When<th>Batch<th>Name<th>Event<th>Practicum<th>Detail</tr>${recent.map((e) => `<tr><td>${when(e.t)}<td>${esc(batchLabel(e.cls) || '—')}<td>${esc(e.name)}<td>${esc(LABEL[e.type])}<td>${e.practicum ?? ''}<td>${esc(e.detail)}</tr>`).join('')}</table>
<form method=post action=/logout><button>Sign out</button></form>`);
}

export function createApp({ db, ingestKey, secureCookie = false, now = () => Date.now() }) {
  const sessions = new Map(); const fails = new Map(); const ingestFails = new Map();
  const cookieOf = (req) => /(?:^|;\s*)les_sid=([0-9a-f]{64})/.exec(req.headers.cookie ?? '')?.[1];
  const authed = (req) => { const s = cookieOf(req); const e = s && sessions.get(s); if (e && e > now()) return s; if (s) sessions.delete(s); return null; };
  const send = (res, code, body, type = 'text/html; charset=utf-8', extra = {}) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'", ...extra }); res.end(body); };
  const readBody = (req) => new Promise((ok, no) => { let n = 0; const c = []; req.on('data', (d) => { n += d.length; if (n > MAX_BODY) { no(new Error('too large')); req.destroy(); } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c).toString('utf8'))); req.on('error', no); });
  const loginForm = (msg = '') => page('Sign in', `<h1>LES class activity</h1><form method=post action=/login><p>${esc(msg)}<p><label>Username <input name=u autocomplete=username required></label><p><label>Password <input name=p type=password autocomplete=current-password required></label><p><button>Sign in</button></form>`);
  const keyOk = (k) => { const a = Buffer.from(String(k ?? '')), b = Buffer.from(ingestKey); return a.length === b.length && timingSafeEqual(a, b); };
  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x'); const ip = req.socket.remoteAddress ?? '';
      if (req.method === 'POST' && url.pathname === '/v1/events') {
        if ((ingestFails.get(ip) ?? 0) >= 20) return send(res, 429, '{"error":"slow down"}', 'application/json');
        if (!keyOk(req.headers['x-les-key'])) { ingestFails.set(ip, (ingestFails.get(ip) ?? 0) + 1); return send(res, 401, '{"error":"bad key"}', 'application/json'); }
        let rows; try { rows = cleanBatch(JSON.parse(await readBody(req)), now()); } catch (e) { return send(res, 400, JSON.stringify({ error: String(e.message) }), 'application/json'); }
        return send(res, 200, JSON.stringify({ accepted: insertRows(db, rows, now()), received: rows.length }), 'application/json');
      }
      if (req.method === 'POST' && url.pathname === '/login') {
        const f = fails.get(ip) ?? { n: 0, until: 0 }; if (f.until > now()) return send(res, 429, loginForm('Too many attempts. Wait a minute.'));
        const q = new URLSearchParams(await readBody(req)); const row = db.prepare('SELECT pw FROM admins WHERE username = ?').get(q.get('u') ?? '');
        const ok = row ? checkPassword(q.get('p') ?? '', row.pw) : (checkPassword('x', hashPassword('y')), false); // equal work either way
        if (!ok) { f.n++; if (f.n >= 5) { f.until = now() + 60_000 * Math.min(30, 2 ** (f.n - 5)); } fails.set(ip, f); return send(res, 401, loginForm('Wrong username or password.')); }
        fails.delete(ip); const sid = randomBytes(32).toString('hex'); sessions.set(sid, now() + 8 * 3600e3);
        return send(res, 303, '', 'text/plain', { Location: '/', 'Set-Cookie': `les_sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secureCookie ? '; Secure' : ''}` });
      }
      if (req.method === 'POST' && url.pathname === '/logout') { const s = cookieOf(req); if (s) sessions.delete(s); return send(res, 303, '', 'text/plain', { Location: '/', 'Set-Cookie': 'les_sid=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict' }); }
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/export.csv')) {
        if (!authed(req)) return send(res, 200, loginForm());
        const cls = url.searchParams.get('cls') ?? '';
        if (url.pathname === '/') return send(res, 200, dashboardHtml(db, cls));
        const w = CLASSES.includes(cls) ? 'WHERE cls = ?' : '';
        const rows = db.prepare(`SELECT * FROM events ${w} ORDER BY t`).all(...(w ? [cls] : []));
        return send(res, 200, ['time,type,name,batch,practicum,detail,device', ...rows.map((e) => [new Date(e.t).toISOString(), e.type, e.name, batchLabel(e.cls), e.practicum ?? '', e.detail, e.device].map(csvCell).join(','))].join('\n') + '\n', 'text/csv; charset=utf-8', { 'Content-Disposition': 'attachment; filename="les-activity.csv"' });
      }
      send(res, 404, 'not found', 'text/plain');
    } catch (e) { send(res, 500, 'server error', 'text/plain'); console.error(e); }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb(process.env.LES_DB ?? './les-telemetry.db'); const arg = process.argv[2];
  if (arg === '--init') { console.log(`Database ready.\nIngest key (put it in packaging/telemetry.json as "key"; keep it private):\n${randomBytes(24).toString('hex')}`); process.exit(0); }
  if (arg === '--create-admin') {
    const u = process.argv[3], p = process.env.LES_ADMIN_PASSWORD ?? '';
    if (!u || u.length < 3 || p.length < 10) { console.error('usage: LES_ADMIN_PASSWORD=<10+ chars> node server/index.mjs --create-admin <username>'); process.exit(1); }
    db.prepare('INSERT INTO admins (username, pw) VALUES (?, ?) ON CONFLICT(username) DO UPDATE SET pw = excluded.pw').run(u, hashPassword(p)); console.log(`Admin "${u}" saved.`); process.exit(0);
  }
  const key = process.env.LES_INGEST_KEY ?? ''; if (key.length < 16) { console.error('Set LES_INGEST_KEY (16+ chars); run --init to generate one.'); process.exit(1); }
  const host = process.env.HOST ?? '127.0.0.1', port = Number(process.env.PORT ?? 8787);
  http.createServer(createApp({ db, ingestKey: key, secureCookie: process.env.LES_SECURE_COOKIE === '1' })).listen(port, host, () => console.log(`LES class-activity server on http://${host}:${port} (put HTTPS in front of it)`));
}
