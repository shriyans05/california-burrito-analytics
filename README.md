# Burger Town Business Analytics Dashboard

**Live URL:** [https://burger-analytics.onrender.com](https://burger-analytics.onrender.com)

React + Recharts dashboard, Express API, SQLite. One service serves both.

## Run locally (Node 22+)
```bash
npm ci
npm run build   # loads data/data.xlsx into SQLite, then builds the UI
npm start       # http://localhost:3000 (sign in: admin / admin)
npm test        # needs the database from the build step
```
For UI development run `npm run dev:api` and `npm run dev:web` in two terminals.

## Deploy (Render)
1. Push this folder to a public GitHub repository.
2. In Render choose New > Blueprint and select the repository (`render.yaml` and `Dockerfile` do the rest).
3. Put the URL at the top of this file and push again.

Free instances sleep when idle, so open the URL shortly before anyone reviews it. Any Docker host works; the app reads `PORT`.

## Sign in
Username `admin`, password `admin`. To change them, set the `DASHBOARD_USER` and `DASHBOARD_PASSWORD` environment variables.

The server checks the login and issues an HttpOnly session cookie that lasts up to 8 hours. All data routes, including CSV export, require it; only the health check and login are open. Sessions are held in memory, so a restart or redeploy signs everyone out.

## Features
- Chart tooltips show each figure with its percentage of the total plotted in that chart. In the trend chart this is the month's (or day's) share of the selected period.
- Sign-in and sign-out.
- KPIs: records, orders, revenue, average order value, items sold, items per order.
- Charts: revenue trend (monthly/daily), outlet, category, order type, payment, hour of day, top items.
- Filters: date range, outlet (the region), category, order type, payment. Filters are kept in the URL, so a view can be shared.
- PDF report of the filtered dashboard (see below).
- CSV export of the filtered line items, plain-rule written findings, mobile layout, caching, CI.

## PDF report
**Download PDF report** saves the current view as an A4 PDF: applied filters, generation time, KPIs, written findings, every chart, the top items and the combo finder. Because a PDF has no hover, the report also prints each chart's figures and percentage shares as a table (the trend table appears in monthly view only).

It is built in the browser with html2canvas and jsPDF, so the server does no extra work and the report matches the screen. The libraries load only when first used. The trade-off is that pages are images: text cannot be selected or searched.

## Added feature: Combo finder
Not requested. It lists item pairs that share a bill, with **lift** (observed frequency / frequency expected by chance) and attach rate, under the current filters. It helps decide which combos or counter upsells to test.

On the full data the top pair has a lift of only about 1.1, so item choices are close to independent. The dashboard labels such pairs "Weak" and does not recommend them. Pairs need at least 30 shared bills; with many pairs tested, small lifts can be noise.

## Data analysis
| Fact | Value |
|---|---|
| Line items / orders | 300,000 / 110,478 |
| Gross revenue (price x quantity) | ₹6,94,80,952 |
| Period | 17 Jun 2025 to 16 Jun 2026 |
| Outlets / brands / items / categories | 6 / 1 / 45 / 7 |
| Missing values / exact duplicate rows | none / none |

- Outlet, time, order type and payment are constant within a bill, so they belong to the order.
- Each item has one price and one category.
- There is one brand, so a brand filter would do nothing and was left out.
- Some dips are priced at 0 and 591 bills total ₹0. They are kept and counted as orders, which slightly lowers average order value.
- SwiggyPay and ZomatoPay occur only on Delivery.
- The first and last months are partial.

## Architecture and decisions
`data.xlsx -> ingest.js (ETL) -> analytics.db -> Express API -> React`

**Why a database:** parsing the workbook on each request is far too slow and holding 300k objects in memory wastes a small server. SQLite needs no separate service, suits read-only data and fits in one file (about 23 MB).

**ETL:** rows are streamed, validated and written in one transaction to `orders`, `items` and `lines`. The build writes to a temporary file and renames it, so a failed load never leaves a half-built database. It runs at build time, so startup is instant.

**Performance:** SQL does the aggregation and the browser receives only summaries. `orders` stores precomputed totals, covering indexes support joins, responses are gzipped and cached in memory, and export reads 5,000 rows at a time. Uncached dashboard and pair requests took about 0.4 to 0.6 s on the development machine; free hosting will be slower.

**Security:** filter values are bound parameters, the database is opened read-only and CSV cells are guarded against spreadsheet formulas.

## Assumptions and trade-offs
- Revenue is gross; the data has no tax or discount fields.
- With a category filter, revenue, units and order values cover only that category's lines.
- Timestamps are treated as outlet local time.
- SQLite queries here are synchronous and block the process briefly. That is acceptable for a few users; heavier traffic would call for worker threads or PostgreSQL.
- New data needs a redeploy.
- The findings are fixed rules, not AI-generated.
- Authentication is a single shared account. The default `admin` / `admin` is for assessment review only, and there is no limit on login attempts. Real use needs per-user accounts, strong passwords and rate limiting.
- The frontend is one bundle (about 200 KB gzipped); code splitting was not done.

## Structure
```
server/  ingest.js, index.js (API), api.test.js
src/     main.jsx, styles.css
data/    data.xlsx (the database is generated)
```

AI coding assistance was used, as the assessment permits.
