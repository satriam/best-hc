import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';

import { FEATURE_ACTIONS, FEATURE_KEYS, employeeRouteAllowed } from './lib/features';

test('employee CRUD grants are independent; legacy modules enable all four', () => {
  for (const [i, path] of ['/api/leave-requests', '/api/spkl', '/api/laporan'].entries()) {
    const key = FEATURE_KEYS[i];
    const routes = [[i === 2 ? '/laporan/baru' : path, i === 2 ? 'GET' : 'POST'], [path, 'GET'], [`${path}/record`, 'PATCH'], [`${path}/record`, 'DELETE']];
    for (const [j, [url, method]] of routes.entries()) {
      assert.ok(employeeRouteAllowed([key], url, method));
      for (const action of FEATURE_ACTIONS) assert.equal(employeeRouteAllowed([`${key}_${action}`], url, method), action === FEATURE_ACTIONS[j]);
    }
  }
});

process.env.AUTH_SECRET = 'local-test-only';
const SECRET = new TextEncoder().encode(process.env.AUTH_SECRET);
const claims = { id: 'actor', name: 'Admin', email: 'actor@example.test' };

let live = { id: 'actor', name: 'Admin', email: 'actor@example.test', role: 'ADMIN', satkerScope: ['A'], adminPermissions: ['USER_VIEW'] };
import { prisma } from './lib/db';
import { proxy } from './proxy';
Object.defineProperty(prisma, 'user', { configurable: true, value: { findFirst: async () => live } });

async function cookies(role: string) {
  const session = await new SignJWT({ ...claims, role }).setProtectedHeader({ alg: 'HS256' }).sign(SECRET);
  const imp = await new SignJWT({ data: { adminId: 'actor', adminName: 'Admin', target: { ...claims, id: 'other', role: 'USER' } } }).setProtectedHeader({ alg: 'HS256' }).sign(SECRET);
  return `besthcm_session=${session}; besthcm_impersonate=${imp}`;
}

test('old global claims and impersonation cannot override current scoped role', async () => {
  const request = async (path: string, method = 'GET') => proxy(new NextRequest(`http://localhost${path}`, { method, headers: { cookie: await cookies('SUPERADMIN') } }));
  for (const path of ['/api/laporan', '/admin/features', '/api/admin/impersonate/other']) assert.equal((await request(path)).status, 403, path);
  assert.equal((await request('/api/users')).status, 200);
  assert.equal((await request('/api/users', 'POST')).status, 403);
  assert.equal((await request('/admin/dashboard')).headers.get('location'), 'http://localhost/admin/users');
  live = { ...live, role: 'USER', adminPermissions: [] };
  assert.equal((await request('/dashboard')).status, 200);
});
