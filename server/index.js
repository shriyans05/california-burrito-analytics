import express from 'express';
import compression from 'compression';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';

const db = new Database(process.env.DB_PATH || 'data/analytics.db', { readonly: true, fileMustExist: true });
const all = (sql, p = {}) => db.prepare(sql).all(p);

// Every user value is a bound parameter; only fixed SQL fragments are concatenated.
function filters(q) {
  const where = [], p = {};
  const add = (key, sql) => {
    if (typeof q[key] === 'string' && q[key]) { where.push(sql); p[key] = q[key]; }
  };
  add('from', 'o.day >= @from'); add('to', 'o.day <= @to');
  add('outlet', 'o.outlet = @outlet'); add('channel', 'o.channel = @channel');
  add('settlement', 'o.settlement = @settlement');
  const category = typeof q.category === 'string' ? q.category : '';
  if (category) p.category = category;
  return { p, category, where: where.length ? 'WHERE ' + where.join(' AND ') : 'WHERE 1' };
}
const catSql = f => (f.category ? ' AND i.category = @category' : '');
const lineFrom = f => `FROM orders o JOIN lines l ON l.bill = o.bill JOIN items i ON i.id = l.item_id ${f.where}${catSql(f)}`;
// Order-grain rows. With a category filter, revenue and quantity cover only that category.
const orderSrc = f => f.category
  ? `(SELECT o.bill, o.outlet, o.channel, o.settlement, o.day, o.hour, SUM(l.price*l.qty) revenue, SUM(l.qty) qty, COUNT(*) n ${lineFrom(f)} GROUP BY o.bill)`
  : `(SELECT o.* FROM orders o ${f.where})`;

function dashboard(q) {
  const f = filters(q), src = orderSrc(f);
  const group = col => all(`SELECT ${col} name, ROUND(SUM(revenue)) revenue, COUNT(*) orders FROM ${src} GROUP BY ${col}`, f.p);
  const days = group('day');
  const items = all(`SELECT i.name, i.category, SUM(l.qty) qty, SUM(l.price*l.qty) revenue, COUNT(*) records ${lineFrom(f)} GROUP BY i.id ORDER BY revenue DESC`, f.p);
  const sum = (a, k) => a.reduce((s, r) => s + r[k], 0);
  const revenue = sum(items, 'revenue'), orders = sum(days, 'orders'), units = sum(items, 'qty');
  const categories = Object.values(items.reduce((m, r) => {
    (m[r.category] ||= { name: r.category, revenue: 0 }).revenue += r.revenue; return m;
  }, {})).sort((a, b) => b.revenue - a.revenue);
  return {
    kpis: { records: sum(items, 'records'), orders, revenue, units, aov: orders ? revenue / orders : 0, itemsPerOrder: orders ? units / orders : 0 },
    days, categories, items: items.slice(0, 10),
    outlets: group('outlet').sort((a, b) => b.revenue - a.revenue),
    channels: group('channel'), settlements: group('settlement'), hours: group('hour'),
  };
}

// Basket pairing: which items share a bill more often than chance (lift > 1).
function pairs(q) {
  const f = filters(q);
  const noCat = { ...f, category: '' };
  const { category, ...base } = f.p;
  const total = db.prepare(`SELECT COUNT(*) n FROM orders o ${f.where}`).get(base).n;
  const counts = new Map(all(`SELECT i.id, i.name, i.category, COUNT(DISTINCT o.bill) n ${lineFrom(noCat)} GROUP BY i.id`, base).map(r => [r.id, r]));
  const raw = all(`WITH b AS MATERIALIZED (SELECT DISTINCT l.bill, l.item_id FROM orders o JOIN lines l ON l.bill = o.bill ${f.where})
    SELECT x.item_id a, y.item_id b, COUNT(*) n FROM b x JOIN b y ON x.bill = y.bill AND x.item_id < y.item_id
    GROUP BY 1, 2 HAVING n >= 30`, base);
  return raw.map(r => {
    const a = counts.get(r.a), b = counts.get(r.b);
    return { a: a.name, b: b.name, categories: [a.category, b.category], together: r.n,
      lift: (r.n * total) / (a.n * b.n), attachAB: r.n / a.n, attachBA: r.n / b.n };
  }).filter(r => !category || r.categories.includes(category))
    .sort((x, y) => y.lift - x.lift || y.together - x.together).slice(0, 10);
}

// The database is read-only, so cached results never go stale until the next deploy.
const cache = new Map();
const cached = fn => (req, res) => {
  const key = req.originalUrl;
  if (!cache.has(key)) {
    if (cache.size >= 200) cache.delete(cache.keys().next().value);
    cache.set(key, fn(req.query));
  }
  res.json(cache.get(key));
};

export const app = express();
app.use(compression());
app.get('/api/health', (req, res) => res.json({ ok: true }));

// Sign-in: an HttpOnly session cookie guards every /api route below. Sessions live in memory.
const USER = process.env.DASHBOARD_USER || 'admin';
const PASSWORD = process.env.DASHBOARD_PASSWORD || 'admin';
const sessions = new Set();
const token = req => /(?:^|;\s*)session=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1];
const cookie = req => ({ httpOnly: true, sameSite: 'strict', secure: req.secure });
app.set('trust proxy', 1);
app.post('/api/login', express.json(), (req, res) => {
  const { username, password } = req.body || {};
  if (username !== USER || password !== PASSWORD) return res.status(401).json({ ok: false });
  if (sessions.size >= 1000) sessions.delete(sessions.values().next().value);
  const id = randomBytes(32).toString('hex');
  sessions.add(id);
  res.cookie('session', id, { ...cookie(req), maxAge: 8 * 3600 * 1000 }).json({ ok: true });
});
app.use('/api', (req, res, next) => (sessions.has(token(req)) ? next() : res.status(401).json({ ok: false })));
app.get('/api/session', (req, res) => res.json({ ok: true }));
app.post('/api/logout', (req, res) => {
  sessions.delete(token(req));
  res.clearCookie('session', cookie(req)).json({ ok: true });
});
app.get('/api/meta', cached(() => {
  const list = sql => all(sql).map(r => r.v);
  return {
    ...db.prepare('SELECT MIN(day) min, MAX(day) max FROM orders').get(),
    outlet: list('SELECT DISTINCT outlet v FROM orders ORDER BY 1'),
    channel: list('SELECT DISTINCT channel v FROM orders ORDER BY 1'),
    settlement: list('SELECT DISTINCT settlement v FROM orders ORDER BY 1'),
    category: list('SELECT DISTINCT category v FROM items ORDER BY 1'),
  };
}));
app.get('/api/dashboard', cached(dashboard));
app.get('/api/pairs', cached(pairs));
app.get('/api/export', async (req, res) => {
  const f = filters(req.query);
  res.attachment('orders-export.csv');
  res.write('BillNo,Outlet,DateTime,Category,Item,Price,Quantity,OrderType,Settlement,Brand\n');
  const cell = v => { const s = String(v); return /^[=+\-@]|[",\n]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replaceAll('"', '""')}"` : s; };
  // Keyset pages keep memory flat and let other requests run between chunks.
  const page = db.prepare(`SELECT l.rowid id, o.bill, o.outlet, o.ts, i.category, i.name, l.price, l.qty, o.channel, o.settlement, o.brand
    FROM lines l CROSS JOIN orders o ON o.bill = l.bill CROSS JOIN items i ON i.id = l.item_id ${f.where}${catSql(f)} AND l.rowid > @last ORDER BY l.rowid LIMIT 5000`);
  let last = 0;
  while (!res.destroyed) {
    const rows = page.all({ ...f.p, last });
    if (!rows.length) break;
    last = rows.at(-1).id;
    const ok = res.write(rows.map(({ id, ...r }) => Object.values(r).map(cell).join(',')).join('\n') + '\n');
    await new Promise(done => {
      if (ok) return setImmediate(done);
      const next = () => { res.off('drain', next); res.off('close', next); done(); };
      res.on('drain', next); res.on('close', next);
    });
  }
  res.end();
});
if (fs.existsSync('dist')) app.use(express.static('dist'));

if (process.env.NODE_ENV !== 'test') {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log('Listening on ' + port));
}
