import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSetLeaveStatus, leaveMutationScope } from '../lib/cuti-access';

test('employee cancellation stays owner-only; other status transitions require management', () => {
  const employee = { id: 'employee', role: 'USER' };
  assert.deepEqual(leaveMutationScope(employee), { userId: employee.id });
  assert.equal(canSetLeaveStatus(employee, 'CANCELLED'), true);
  for (const status of ['APPROVED', 'DONE', 'REJECTED', 'ON_PROGRESS']) assert.equal(canSetLeaveStatus(employee, status), false);
});

test('manager mutations use assigned units; viewer and empty scopes fail closed', () => {
  const manager = { id: 'manager', role: 'ADMIN', satkerScope: ['HQ'], adminPermissions: ['CUTI_MANAGE'] };
  assert.deepEqual(leaveMutationScope(manager), { user: { workUnit: { in: ['HQ'], mode: 'insensitive' } } });
  assert.equal(canSetLeaveStatus(manager, 'DONE'), true);
  assert.equal(canSetLeaveStatus({ ...manager, satkerScope: [] }, 'DONE'), false);
  assert.equal(canSetLeaveStatus({ ...manager, adminPermissions: ['CUTI_VIEW'] }, 'CANCELLED'), false);
});
