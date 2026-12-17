import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from 'recharts';
import { downloadReport } from './report';
import './styles.css';

const COLORS = ['#b3361f', '#1f5c48', '#d89a1e', '#4a6fa5'];
const num = n => Math.round(n).toLocaleString('en-IN');
const inr = n => '₹' + num(n);
const short = n => new Intl.NumberFormat('en-IN', { notation: 'compact' }).format(n);
const pct = (n, total) => (total ? (100 * n / total).toFixed(1) : 0) + '%';

function useApi(url) {
  const [state, set] = useState({ loading: true });
  useEffect(() => {
    const ctrl = new AbortController();
    set(s => ({ ...s, loading: true, error: null }));
    fetch(url, { signal: ctrl.signal })
      .then(r => { if (r.status === 401) location.reload(); if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(data => set({ data }))
      .catch(e => { if (e.name !== 'AbortError') set({ error: true }); });
    return () => ctrl.abort();
  }, [url]);
  return state;
}

// Tooltip text: the figure plus its share of everything plotted in that chart.
const withShare = (format, rows, key = 'revenue') => {
  const total = rows.reduce((sum, r) => sum + r[key], 0);
  return value => `${format(value)} (${pct(value, total)})`;
};

const Figures = ({ rows, field = 'revenue', heading = 'Revenue', format = inr }) => {
  const share = withShare(format, rows, field);
  return <table className="report-only"><thead><tr><th>Name</th><th>{heading} (share)</th></tr></thead>
    <tbody>{rows.map(r => <tr key={r.name}><td>{r.name}</td><td>{share(r[field])}</td></tr>)}</tbody></table>;
};

const Panel = ({ title, wide, children }) => <section className={wide ? 'panel wide' : 'panel'}><h2>{title}</h2>{children}</section>;
const Chart = ({ children }) => <ResponsiveContainer width="100%" height={260}>{children}</ResponsiveContainer>;
const Bars = ({ data, x }) => (
  <Chart><BarChart data={data}><CartesianGrid vertical={false} stroke="#e3e8e4" />
    <XAxis dataKey={x} fontSize={12} /><YAxis tickFormatter={short} fontSize={12} width={48} />
    <Tooltip formatter={withShare(inr, data)} /><Bar dataKey="revenue" name="Revenue" fill={COLORS[1]} /></BarChart></Chart>
);

// Plain rules over the current numbers (not a language model).
function findings({ kpis, outlets, hours, channels, items }) {
  const top = outlets[0], low = outlets.at(-1);
  const peak = [...hours].sort((a, b) => b.orders - a.orders)[0];
  const delivery = channels.find(c => c.name === 'Delivery');
  return [
    outlets.length > 1 && `${top.name} leads with ${pct(top.revenue, kpis.revenue)} of revenue; ${low.name} is lowest at ${pct(low.revenue, kpis.revenue)}.`,
    peak && `The busiest hour starts at ${peak.name}:00, with ${pct(peak.orders, kpis.orders)} of orders.`,
    delivery && channels.length > 1 && `Delivery brings ${pct(delivery.revenue, kpis.revenue)} of revenue.`,
    items[0] && `${items[0].name} is the highest-earning item at ${inr(items[0].revenue)}.`,
  ].filter(Boolean);
}

function Pairs({ query }) {
  const { data, loading, error } = useApi('/api/pairs?' + query);
  return (
    <Panel title="Combo finder: what sells together" wide>
      <p className="note">Lift compares how often two items share a bill with what chance would predict. 1.0 is chance; treat anything under 1.2 as weak evidence for a new combo.</p>
      {error ? <p>Could not load pairs. Change a filter or reload.</p> : loading ? <p data-loading>Finding pairs…</p> : !data.length ? <p>No pair appears on 30 or more bills. Widen the filters.</p> :
        <div className="scroll"><table><thead><tr><th>Pair</th><th>Bills together</th><th>Lift</th><th>Attach rate</th><th>Signal</th></tr></thead><tbody>
          {data.map(p => <tr key={p.a + p.b}><td>{p.a} + {p.b}</td><td>{num(p.together)}</td><td>{p.lift.toFixed(2)}</td>
            <td>{pct(p.attachAB, 1)} of {p.a} bills</td><td>{p.lift >= 1.5 ? 'Strong' : p.lift >= 1.2 ? 'Moderate' : 'Weak'}</td></tr>)}
        </tbody></table></div>}
    </Panel>
  );
}

function App() {
  const meta = useApi('/api/meta');
  const [filters, setFilters] = useState(() => Object.fromEntries(new URLSearchParams(location.search)));
  const [monthly, setMonthly] = useState(true);
  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const { data, loading, error } = useApi('/api/dashboard?' + query);
  useEffect(() => history.replaceState(null, '', query ? '?' + query : location.pathname), [query]);
  const [exporting, setExporting] = useState(false);
  const exportPdf = async () => {
    if (document.querySelector('[data-loading]')) return alert('The combo finder is still loading. Try again in a moment.');
    setExporting(true);
    try { await downloadReport(); } catch { alert('Could not create the PDF. Please try again.'); }
    setExporting(false);
  };
  const applied = [['from', 'From'], ['to', 'To'], ['outlet', 'Outlet'], ['category', 'Category'], ['channel', 'Order type'], ['settlement', 'Payment']]
    .filter(([k]) => filters[k]).map(([k, label]) => `${label}: ${filters[k]}`);
  const set = k => e => setFilters({ ...filters, [k]: e.target.value });
  const trend = !data ? [] : !monthly ? data.days : Object.values(data.days.reduce((m, d) => {
    const k = d.name.slice(0, 7); (m[k] ||= { name: k, revenue: 0 }).revenue += d.revenue; return m;
  }, {}));

  return (
    <main>
      <header><h1>Burger Town sales</h1>
        <p>{meta.data && `Order data from ${meta.data.min} to ${meta.data.max}`}</p></header>
      <div className="filters">
        {['from', 'to'].map(k => <label key={k}>{k === 'from' ? 'From' : 'To'}
          <input type="date" min={meta.data?.min} max={meta.data?.max} value={filters[k] || ''} onChange={set(k)} /></label>)}
        {[['outlet', 'Outlet'], ['category', 'Category'], ['channel', 'Order type'], ['settlement', 'Payment']].map(([k, label]) =>
          <label key={k}>{label}<select value={filters[k] || ''} onChange={set(k)}><option value="">All</option>
            {meta.data?.[k].map(v => <option key={v}>{v}</option>)}</select></label>)}
        <button onClick={() => setFilters({})}>Reset filters</button>
        <a className="button" href={'/api/export?' + query}>Export CSV</a>
        <button onClick={exportPdf} disabled={exporting || loading || !data?.kpis.records}>{exporting ? 'Preparing report…' : 'Download PDF report'}</button>
        <button onClick={() => fetch('/api/logout', { method: 'POST' }).then(() => location.reload())}>Sign out</button>
      </div>
      {error && <p role="alert">Could not load the data. Check your connection and reload.</p>}
      {!data ? !error && <p>Loading sales…</p> : !data.kpis.records ? <p>No sales match these filters. Reset or widen them.</p> :
        <div className={loading ? 'stale' : ''} aria-busy={loading}>
          <div className="report-meta report-only">
            <p>Filters: {applied.length ? applied.join('; ') : 'none (all data)'}</p>
            <p>Generated {new Date().toLocaleString('en-IN')}</p>
          </div>
          <dl className="kpis">
            {[['Revenue', inr(data.kpis.revenue)], ['Orders', num(data.kpis.orders)], ['Average order value', inr(data.kpis.aov)],
              ['Items sold', num(data.kpis.units)], ['Items per order', data.kpis.itemsPerOrder.toFixed(2)], ['Records', num(data.kpis.records)]]
              .map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          <ul className="findings">{findings(data).map(t => <li key={t}>{t}</li>)}</ul>
          <div className="grid">
            <Panel title="Revenue trend" wide>
              <button aria-pressed={monthly} onClick={() => setMonthly(!monthly)}>{monthly ? 'Show daily' : 'Show monthly'}</button>
              {monthly && <p className="note">The first and last months may be partial, so compare them with care.</p>}
              <Chart><LineChart data={trend}><CartesianGrid vertical={false} stroke="#e3e8e4" /><XAxis dataKey="name" fontSize={12} minTickGap={24} />
                <YAxis tickFormatter={short} fontSize={12} width={48} /><Tooltip formatter={withShare(inr, trend)} />
                <Line dataKey="revenue" name="Revenue" stroke={COLORS[0]} strokeWidth={2} dot={false} /></LineChart></Chart>
              {monthly && <Figures rows={trend} />}
            </Panel>
            <Panel title="Revenue by outlet"><Bars data={data.outlets} x="name" /><Figures rows={data.outlets} /></Panel>
            <Panel title="Revenue by category"><Bars data={data.categories} x="name" /><Figures rows={data.categories} /></Panel>
            {[['Order type share', data.channels], ['Payment share', data.settlements]].map(([title, rows]) =>
              <Panel title={title} key={title}><Chart><PieChart><Pie data={rows} dataKey="revenue" nameKey="name" innerRadius={55} outerRadius={90}>
                {rows.map((r, i) => <Cell key={r.name} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip formatter={withShare(inr, rows)} /><Legend /></PieChart></Chart><Figures rows={rows} /></Panel>)}
            <Panel title="Orders by hour of day" wide><Chart><BarChart data={data.hours}><XAxis dataKey="name" fontSize={12} /><YAxis tickFormatter={short} fontSize={12} width={48} />
              <Tooltip formatter={withShare(num, data.hours, 'orders')} /><Bar dataKey="orders" name="Orders" fill={COLORS[2]} /></BarChart></Chart>
              <Figures rows={data.hours} field="orders" heading="Orders" format={num} /></Panel>
            <Panel title="Top 10 items by revenue" wide><div className="scroll"><table><thead><tr><th>Item</th><th>Category</th><th>Quantity</th><th>Revenue</th></tr></thead>
              <tbody>{data.items.map(i => <tr key={i.name}><td>{i.name}</td><td>{i.category}</td><td>{num(i.qty)}</td><td>{inr(i.revenue)}</td></tr>)}</tbody></table></div></Panel>
            <Pairs query={query} />
          </div>
        </div>}
    </main>
  );
}
function Root() {
  const [signedIn, setSignedIn] = useState(null);
  const [message, setMessage] = useState('');
  useEffect(() => { fetch('/api/session').then(r => setSignedIn(r.ok)).catch(() => setSignedIn(false)); }, []);
  const signIn = async e => {
    e.preventDefault();
    const body = JSON.stringify(Object.fromEntries(new FormData(e.target)));
    try {
      const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      if (r.ok) setSignedIn(true);
      else setMessage(r.status === 401 ? 'Wrong username or password.' : 'Sign in failed. Try again.');
    } catch { setMessage('Could not reach the server. Try again.'); }
  };
  if (signedIn === null) return <main><p>Loading…</p></main>;
  if (signedIn) return <App />;
  return (
    <main className="login">
      <form className="panel" onSubmit={signIn}>
        <h1>Burger Town sales</h1>
        <label>Username<input name="username" autoComplete="username" required autoFocus /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="button">Sign in</button>
        {message && <p role="alert">{message}</p>}
      </form>
    </main>
  );
}
createRoot(document.getElementById('root')).render(<Root />);
