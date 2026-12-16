import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Prisma } from '@prisma/client';
import { signerScope, requireSignerUnit, checkSignerLinks, libraryUnits, forActor } from './signer-scope';

const manager = { role: 'ADMIN', satkerScope: [' HQ '], adminPermissions: ['SIGNER_MANAGE'] };
const units = { workUnit: { in: ['HQ'], mode: 'insensitive' } };

test('both signer and all linked accounts must belong to assigned units', () => {
  assert.deepEqual(signerScope(manager, true), { ...units, users: { every: { user: units } } });
  assert.deepEqual(signerScope(manager), { OR: [{ ...units, users: { every: { user: units } } }, { users: { some: { user: units } } }] });
  assert.deepEqual(signerScope({ role: 'SUPERADMIN' }), {});
  requireSignerUnit(manager, 'hq');
  for (const unit of [null, '', 'West']) assert.throws(() => requireSignerUnit(manager, unit));
  assert.throws(() => requireSignerUnit({ ...manager, adminPermissions: ['SIGNER_VIEW'] }, 'HQ'));
});

test('document permission grants scoped picker reads but not signer management', () => {
  const actor = { ...manager, adminPermissions: ['SPKL_VIEW'] };
  assert.deepEqual(signerScope(actor, false, 'SPKL_VIEW'), signerScope(manager));
  assert.deepEqual(signerScope(actor, true), signerScope({ ...manager, satkerScope: [] }, true));
});

test('mixed link selection rejected before replacement', async () => {
  const tx = { user: { count: async ({ where }: { where: unknown }) => {
    assert.deepEqual(where, { id: { in: ['one', 'two'] }, deletedAt: null, ...units });
    return 1;
  } } } as unknown as Prisma.TransactionClient;
  await assert.rejects(checkSignerLinks(tx, manager, ['one', 'two']));
});


test('granular Tambah/Ubah grants signer writes; master rows show only own-unit links, read-only', () => {
  const creator = { role: 'ADMIN', satkerScope: ['HQ'], adminPermissions: ['SIGNER_VIEW', 'SIGNER_CREATE'] };
  requireSignerUnit(creator, 'HQ');
  requireSignerUnit({ ...creator, adminPermissions: ['SIGNER_UPDATE'] }, 'HQ');
  assert.deepEqual(libraryUnits(creator), ['HQ']);
  assert.throws(() => libraryUnits({ ...creator, adminPermissions: ['SIGNER_UPDATE'] }));
  assert.throws(() => libraryUnits({ role: 'SUPERADMIN' }));
  const row = { workUnit: 'West', users: [{ user: { workUnit: 'hq' } }, { user: { workUnit: 'West' } }] };
  assert.deepEqual(forActor(creator, row), { workUnit: 'West', users: [{ user: { workUnit: 'hq' } }], canManage: false });
});
