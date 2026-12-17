import test from 'node:test';
import assert from 'node:assert';
process.env.NODE_ENV = 'test';
const { app } = await import('./index.js');

test('API totals, filters and pairs', async () => {
  const server = app.listen(0);
  const get = async path => (await fetch(`http://localhost:${server.address().port}/api/${path}`)).json();
  const all = await get('dashboard');
  assert.equal(all.kpis.records, 300000);
  assert.equal(all.kpis.orders, 110478);
  assert.equal(all.kpis.revenue, 69480952);
  const drinks = await get('dashboard?category=Drinks');
  assert.ok(drinks.kpis.revenue < all.kpis.revenue);
  assert.ok((await get('pairs')).length > 0);
  assert.equal((await get("dashboard?outlet=' OR 1=1 --")).kpis.orders, 0);
  server.close();
});
