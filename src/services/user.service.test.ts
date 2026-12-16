import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prisma } from '@/lib/db';
import { createUserSchema } from '@/schemas/user.schema';
import { createUser, updateUser, deleteUser, getAllUsers } from './user.service';

const input = createUserSchema.parse({ name: 'Test', email: 'test@example.org', password: 'testing' });
test('management decisions use current assignments; rejected mutations never write', async () => {
  const actor = { id: 'actor', role: 'ADMIN', satkerScope: ['A'], adminPermissions: ['USER_VIEW'] };
  const target = { id: 'target', role: 'USER', workUnit: 'A' };
  const tx = { user: {
    findFirst: async ({ where }: { where: { id: string } }) => where.id === actor.id ? actor : target,
    findMany: async () => [{ workUnit: 'A' }],
    count: async () => 0,
  } };
  const descriptor = Object.getOwnPropertyDescriptor(prisma, '$transaction');
  Object.defineProperty(prisma, '$transaction', { configurable: true, value: (fn: (db: typeof tx) => unknown) => fn(tx) });
  try {
    await assert.rejects(deleteUser(actor.id, target.id), /USER_DELETE/);
    actor.adminPermissions = ['USER_MANAGE'];
    await assert.rejects(createUser(actor.id, { ...input, workUnit: 'B' }), /di luar/);
    await assert.rejects(createUser(actor.id, { ...input, role: 'ADMIN' }), /hanya dapat membuat USER/);
    await assert.rejects(updateUser(actor.id, target.id, { role: 'SUPERADMIN' }), /Hanya SUPERADMIN/);
    await assert.rejects(updateUser(actor.id, target.id, { satkerScope: [] }), /Hanya SUPERADMIN/);
    await assert.rejects(updateUser(actor.id, target.id, { workUnit: 'B' }), /Transfer/);
    actor.role = 'SUPERADMIN'; target.role = 'ADMIN';
    await assert.rejects(updateUser(actor.id, target.id, { satkerScope: ['unknown'] }), /tidak dikenal/);
    target.id = actor.id; target.role = 'SUPERADMIN';
    await assert.rejects(updateUser(actor.id, target.id, { role: 'USER' }), /Minimal satu/);
    await assert.rejects(deleteUser(actor.id, target.id), /Minimal satu/);
  } finally {
    if (descriptor) Object.defineProperty(prisma, '$transaction', descriptor);
    else Reflect.deleteProperty(prisma, '$transaction');
  }
});

test('getAllUsers applies scope + filters, clamps page, escapes search', async () => {
  const actor = { id: 'sa', role: 'SUPERADMIN', satkerScope: [], adminPermissions: ['USER_VIEW'] };
  const captured: { where?: unknown; skip?: number; take?: number } = {};
  const descriptor = Object.getOwnPropertyDescriptor(prisma.user, 'count');
  const manyDescriptor = Object.getOwnPropertyDescriptor(prisma.user, 'findMany');
  Object.defineProperty(prisma.user, 'count', { configurable: true, value: async ({ where }: { where: unknown }) => { captured.where = where; return 30; } });
  Object.defineProperty(prisma.user, 'findMany', { configurable: true, value: async (args: { skip: number; take: number }) => { captured.skip = args.skip; captured.take = args.take; return []; } });
  try {
    const res = await getAllUsers(actor, new URLSearchParams({ page: '2', role: 'ADMIN', unit: 'Keuangan', q: '100%' }));
    assert.deepEqual(res.pagination, { page: 2, pages: 2, total: 30 });
    assert.equal(captured.skip, 25);
    assert.equal(captured.take, 25);
    const and = (captured.where as { AND: unknown[] }).AND;
    assert.deepEqual(and[0], { deletedAt: null });
    assert.deepEqual(and[1], { role: 'ADMIN', workUnit: { equals: 'Keuangan', mode: 'insensitive' }, OR: [{ name: { contains: '100\\%', mode: 'insensitive' } }, { email: { contains: '100\\%', mode: 'insensitive' } }, { nip: { contains: '100\\%', mode: 'insensitive' } }, { position: { contains: '100\\%', mode: 'insensitive' } }] });
    await assert.rejects(getAllUsers(actor, new URLSearchParams({ role: 'HACKER' })), /Peran/);
    await assert.rejects(getAllUsers(actor, new URLSearchParams({ page: '0' })), /Filter/);
  } finally {
    if (descriptor) Object.defineProperty(prisma.user, 'count', descriptor);
    if (manyDescriptor) Object.defineProperty(prisma.user, 'findMany', manyDescriptor);
  }
});
