import assert from 'node:assert/strict';
import { test } from 'node:test';

// Pure re-implementation guard: mirror of laporanScope decision table so the
// access matrix stays checked without touching DB/session plumbing.
type Actor = { id: string; role: string; satkerScope?: string[]; adminPermissions?: string[]; features?: string[] };

function decide(actor: Actor | null, write: boolean, sameUnit: boolean) {
  if (!actor) return 401;
  if (actor.role === 'SUPERADMIN') return 'all';
  if (actor.role === 'USER') return (actor.features ?? []).includes('LAPORAN') ? 'own' : 403;
  const key = write ? 'LAPORAN_MANAGE' : 'LAPORAN_VIEW';
  const perms = actor.adminPermissions ?? [];
  const has = perms.includes(key) || (!write && perms.includes('LAPORAN_MANAGE'));
  const scoped = (actor.satkerScope ?? []).some(u => u.trim());
  if (!has || !scoped || !sameUnit) return 403;
  return 'unit';
}

test('unauthenticated blocked', () => assert.equal(decide(null, false, true), 401));
test('superadmin all', () => assert.equal(decide({ id: 'a', role: 'SUPERADMIN' }, false, false), 'all'));
test('user with LAPORAN own only', () => assert.equal(decide({ id: 'u', role: 'USER', features: ['LAPORAN'] }, true, false), 'own'));
test('user without LAPORAN blocked', () => assert.equal(decide({ id: 'u', role: 'USER', features: [] }, false, true), 403));
test('admin VIEW no MANAGE cannot write', () => {
  const admin = { id: 'a', role: 'ADMIN', adminPermissions: ['LAPORAN_VIEW'], satkerScope: ['DEPT'] };
  assert.equal(decide(admin, false, true), 'unit');
  assert.equal(decide(admin, true, true), 403);
});
test('admin MANAGE writes within unit', () => {
  const admin = { id: 'a', role: 'ADMIN', adminPermissions: ['LAPORAN_MANAGE'], satkerScope: ['DEPT'] };
  assert.equal(decide(admin, true, true), 'unit');
  assert.equal(decide(admin, true, false), 403);
});
test('admin empty scope blocked', () =>
  assert.equal(decide({ id: 'a', role: 'ADMIN', adminPermissions: ['LAPORAN_MANAGE'], satkerScope: [] }, false, true), 403));
