import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADMIN_PERMISSIONS,
  canAccessUnit,
  hasAdminPermission,
  isAdminPermission,
} from './admin-permissions';

import { scopedRouteAllowed } from './admin-routes';

test('route policy distinguishes methods, static actions and unresolved modules', () => {
  const viewer = { role: 'ADMIN', satkerScope: ['A'], adminPermissions: ['CUTI_VIEW'] };
  assert.ok(scopedRouteAllowed(viewer, '/api/leave-requests/calculate', 'POST'));
  assert.ok(!scopedRouteAllowed(viewer, '/admin/leave-requests/create', 'GET'));
  const manager = { ...viewer, adminPermissions: ADMIN_PERMISSIONS };
  assert.ok(scopedRouteAllowed(manager, '/admin/leave-requests/create', 'GET'));
  for (const path of ['/api/holidays/sync', '/api/leave-types', '/api/admin/impersonate/other', '/api/cuti-signers/import-spkl']) {
    assert.ok(!scopedRouteAllowed(manager, path, 'POST'), path);
  }
  for (const page of ['/admin/holidays', '/admin/leave-types']) assert.ok(!scopedRouteAllowed(manager, page, 'GET'));
  assert.ok(scopedRouteAllowed(manager, '/api/users/import', 'POST'));
  assert.ok(!scopedRouteAllowed(viewer, '/api/users/import', 'POST'));
  assert.ok(!scopedRouteAllowed(manager, '/api/laporan/defaults', 'PUT'));
  assert.ok(!scopedRouteAllowed({ ...manager, satkerScope: [] }, '/api/quotas', 'GET'));
});

test('SPKL and signer writes require their own management grant and a unit', () => {
  const id = '12345678-1234-1234-1234-123456789abc';
  for (const [method, path, module] of [
    ['GET', '/spkl/create', 'SPKL'], ['GET', `/spkl/${id}/edit`, 'SPKL'], ['GET', '/api/spkl/employees', 'SPKL'],
    ['POST', '/api/spkl', 'SPKL'], ['PATCH', `/api/spkl/${id}/status`, 'SPKL'], ['PATCH', `/api/spkl/${id}`, 'SPKL'], ['DELETE', `/api/spkl/${id}`, 'SPKL'],
    ...['cuti', 'spkl'].flatMap(name => [['POST', `/api/${name}-signers`, 'SIGNER'], ...['PATCH','PUT','DELETE'].map(m => [m, `/api/${name}-signers/${id}`, 'SIGNER'])]),
  ]) {
    for (const key of ['SPKL_VIEW','SPKL_MANAGE','SIGNER_VIEW','SIGNER_MANAGE']) {
      for (const satkerScope of [[], ['HQ']]) assert.equal(scopedRouteAllowed({ role: 'ADMIN', adminPermissions: [key], satkerScope }, path, method), satkerScope.length > 0 && key === `${module}_MANAGE`, `${method} ${path} ${key}`);
    }
  }
});

test('each action grants only itself; legacy management grants every module action', () => {
  for (const key of ADMIN_PERMISSIONS.filter(value => !value.endsWith('_MANAGE'))) {
    const prefix = key.split('_')[0];
    for (const other of ADMIN_PERMISSIONS) {
      assert.equal(hasAdminPermission({ role: 'ADMIN', adminPermissions: [key] }, other), key === other);
      assert.equal(hasAdminPermission({ role: 'ADMIN', adminPermissions: [`${prefix}_MANAGE`] }, other), other.startsWith(`${prefix}_`));
    }
  }
});

test('isAdminPermission rejects unknown / non-string', () => {
  assert.equal(isAdminPermission('CUTI_VIEW'), true);
  assert.equal(isAdminPermission('cUTI_VIEW'), false);
  assert.equal(isAdminPermission('NOPE'), false);
  assert.equal(isAdminPermission(undefined), false);
  assert.equal(isAdminPermission(1), false);
});

test('SUPERADMIN always true and bypasses unit scope', () => {
  const superadmin = { role: 'SUPERADMIN', adminPermissions: [], satkerScope: [] };
  assert.equal(hasAdminPermission(superadmin, 'MASTER_MANAGE'), true);
  assert.equal(canAccessUnit(superadmin, 'FMWR'), true);
  assert.equal(canAccessUnit(superadmin, null), true);
});

test('USER denied everything', () => {
  const user = { role: 'USER', adminPermissions: ['CUTI_VIEW'] };
  assert.equal(hasAdminPermission(user, 'CUTI_VIEW'), false);
  assert.equal(canAccessUnit(user, 'FMWR'), false);
});

test('ADMIN granted only listed permission', () => {
  const admin = { role: 'ADMIN', adminPermissions: ['CUTI_VIEW'] };
  assert.equal(hasAdminPermission(admin, 'CUTI_VIEW'), true);
  assert.equal(hasAdminPermission(admin, 'CUTI_MANAGE'), false);
  assert.equal(hasAdminPermission(admin, 'SPKL_VIEW'), false);
});

test('_MANAGE implies _VIEW, not vice versa', () => {
  const manager = { role: 'ADMIN', adminPermissions: ['SPKL_MANAGE'] };
  assert.equal(hasAdminPermission(manager, 'SPKL_VIEW'), true);
  assert.equal(hasAdminPermission(manager, 'SPKL_MANAGE'), true);

  const viewer = { role: 'ADMIN', adminPermissions: ['SPKL_VIEW'] };
  assert.equal(hasAdminPermission(viewer, 'SPKL_MANAGE'), false);
});

test('unit scope case-insensitive exact match, empty/null denied', () => {
  const admin = { role: 'ADMIN', adminPermissions: [], satkerScope: ['FMWR', '  hcm '] };
  assert.equal(canAccessUnit(admin, 'fmwr'), true);
  assert.equal(canAccessUnit(admin, 'HCM'), true);
  assert.equal(canAccessUnit(admin, 'FM'), false);
  assert.equal(canAccessUnit(admin, ''), false);
  assert.equal(canAccessUnit(admin, null), false);
  assert.equal(canAccessUnit(admin, undefined), false);
});
