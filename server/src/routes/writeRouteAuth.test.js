import test from 'node:test';
import assert from 'node:assert/strict';
import adminPriceResetRoutes from './adminPriceReset.routes.js';
import adminSyncRoutes from './adminSync.routes.js';

// Runs only the guards in front of the controller, so no DB or network is touched.
function runGuards(router, method, path, session) {
  const layer = router.stack.find((l) => l.route?.path === path && l.route.methods[method]);
  assert.ok(layer, `route ${method} ${path} not found`);
  const guards = layer.route.stack.slice(0, -1).map((l) => l.handle);

  let status = null;
  const res = {
    status(code) { status = code; return this; },
    json() { return this; },
  };
  for (const guard of guards) {
    let passed = false;
    guard({ session }, res, () => { passed = true; });
    if (!passed) return status;
  }
  return 'allowed';
}

const manager = (permissions) => ({
  adminUserId: 'u1',
  adminUser: { role: 'manager', permissions },
});

for (const [name, router, method, path, permission] of [
  ['POST /api/admin/sync/:job/run', adminSyncRoutes, 'post', '/:job/run', 'dataOps.run'],
  ['PATCH /api/admin/price-resets/:season', adminPriceResetRoutes, 'patch', '/:season', 'priceResets.edit'],
  ['PUT /api/admin/price-resets/:season/anchors/:uic', adminPriceResetRoutes, 'put', '/:season/anchors/:uic', 'priceResets.edit'],
]) {
  test(`${name} requires the ${permission} permission`, () => {
    assert.equal(runGuards(router, method, path, {}), 401);
    assert.equal(runGuards(router, method, path, manager([permission.replace(/\w+$/, 'view')])), 403);
    assert.equal(runGuards(router, method, path, manager([permission])), 'allowed');
    assert.equal(
      runGuards(router, method, path, { adminUserId: 'o1', adminUser: { role: 'owner' } }),
      'allowed'
    );
  });
}
