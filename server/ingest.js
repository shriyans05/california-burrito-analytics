// ETL: stream the workbook row by row (flat memory) into a normalised SQLite file.
import ExcelJS from 'exceljs';
import Database from 'better-sqlite3';
import fs from 'node:fs';

const SRC = process.env.XLSX_PATH || 'data/data.xlsx';
const OUT = process.env.DB_PATH || 'data/analytics.db';
const TMP = OUT + '.tmp';
const COLS = ['BillNo','Outlet_Name','Order_Datetime','Group','Order_Type','Item','Price','Quantity','Settlement','Brand'];
fs.rmSync(TMP, { force: true });
const db = new Database(TMP);
db.exec(`
CREATE TABLE orders(bill INTEGER PRIMARY KEY, outlet TEXT, brand TEXT, ts TEXT, day TEXT, hour INT,
  channel TEXT, settlement TEXT, revenue REAL DEFAULT 0, qty INT DEFAULT 0);
CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT, category TEXT, UNIQUE(name, category));
CREATE TABLE lines(bill INT, item_id INT, price REAL, qty INT);`);
const order = db.prepare('INSERT OR IGNORE INTO orders(bill,outlet,brand,ts,day,hour,channel,settlement) VALUES(?,?,?,?,?,?,?,?)');
const line = db.prepare('INSERT INTO lines VALUES(?,?,?,?)');
const addItem = db.prepare('INSERT INTO items(name,category) VALUES(?,?)');
const ids = new Map();
let header, count = 0, skipped = 0;

const reader = new ExcelJS.stream.xlsx.WorkbookReader(SRC, { sharedStrings: 'cache', worksheets: 'emit', styles: 'cache' });
db.exec('BEGIN');
for await (const sheet of reader) {
  for await (const row of sheet) {
    const v = row.values.slice(1);
    if (!header) {
      header = v;
      const missing = COLS.filter(c => !header.includes(c));
      if (missing.length) throw new Error('Missing columns: ' + missing.join(', '));
      continue;
    }
    const r = Object.fromEntries(header.map((h, i) => [h, v[i]]));
    const d = r.Order_Datetime, bill = Number(r.BillNo), price = Number(r.Price), qty = Number(r.Quantity);
    if (!(d instanceof Date) || !bill || !(price >= 0) || !(qty > 0)) { skipped++; continue; }
    const ts = new Date(Math.round(d.getTime() / 1000) * 1000).toISOString().slice(0, 19).replace('T', ' ');
    const key = r.Item + '|' + r.Group;
    if (!ids.has(key)) ids.set(key, addItem.run(r.Item, r.Group).lastInsertRowid);
    order.run(bill, r.Outlet_Name, r.Brand, ts, ts.slice(0, 10), Number(ts.slice(11, 13)), r.Order_Type, r.Settlement);
    line.run(bill, ids.get(key), price, qty);
    count++;
  }
  break; // first sheet only
}
db.exec(`COMMIT;
CREATE INDEX lines_bill ON lines(bill, item_id, price, qty);
CREATE INDEX orders_day ON orders(day);
UPDATE orders SET (revenue, qty) = (SELECT SUM(price*qty), SUM(qty) FROM lines WHERE lines.bill = orders.bill);
ANALYZE;`);
db.close();
if (!count) throw new Error('No valid rows found');
fs.renameSync(TMP, OUT);
console.log(`Ingested ${count} rows (${skipped} skipped) into ${OUT}`);
