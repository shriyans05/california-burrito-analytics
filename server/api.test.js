import test from 'node:test';
import assert from 'node:assert';
process.env.NODE_ENV = 'test';
const { app } = await import('./index.js');

test('API totals, filters and pairs', async () => {
  const server = app.listen(0);
  const url = path => `http://localhost:${server.address().port}/api/${path}`;
  const login = password => fetch(url('login'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password }) });
  assert.equal((await fetch(url('dashboard'))).status, 401);
  assert.equal((await fetch(url('export'))).status, 401);
  assert.equal((await login('wrong')).status, 401);
  const headers = { cookie: (await login('admin')).headers.get('set-cookie').split(';')[0] };
  const get = async path => (await fetch(url(path), { headers })).json();
  const all = await get('dashboard');
  assert.equal(all.kpis.records, 300000);
  assert.equal(all.kpis.orders, 110478);
  assert.equal(all.kpis.revenue, 69480952);
  const drinks = await get('dashboard?category=Drinks');
  assert.ok(drinks.kpis.revenue < all.kpis.revenue);
  assert.ok((await get('pairs')).length > 0);
  assert.equal((await get("dashboard?outlet=' OR 1=1 --")).kpis.orders, 0);
  await fetch(url('logout'), { method: 'POST', headers });
  assert.equal((await fetch(url('dashboard'), { headers })).status, 401);
  server.close();
});
