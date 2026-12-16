import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scopedPermission, unitFilter } from '../lib/admin-permissions';

import { requesterScope } from './spkl.service';

test('detail and edit scope constrain document, requester and every worker, not signers', () => {
  const actor = { id: 'admin', role: 'ADMIN' as const, satkerScope: ['HQ'], adminPermissions: ['SPKL_MANAGE'] };
  const units = unitFilter(actor, 'SPKL_MANAGE');
  const user = { deletedAt: null, ...units };
  for (const write of [false, true]) {
    assert.deepEqual(requesterScope(actor, write), { requester: user, ...units, items: { every: { userId: { not: null }, user } } });
  }
});

test('SPKL viewer cannot manage; manager reads assigned units only', () => {
  const viewer = { role: 'ADMIN', satkerScope: ['HQ'], adminPermissions: ['SPKL_VIEW'] };
  assert.equal(scopedPermission(viewer, 'SPKL_MANAGE'), false);
  const manager = { ...viewer, adminPermissions: ['SPKL_MANAGE'] };
  assert.deepEqual(unitFilter(manager, 'SPKL_VIEW'), { workUnit: { in: ['HQ'], mode: 'insensitive' } });
  assert.equal(scopedPermission({ ...manager, satkerScope: [] }, 'SPKL_MANAGE'), false);
});
