import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prisma } from '@/lib/db';
import { ApiError } from '@/lib/api-error';
import { getQuotaHistories, syncUserQuotasBulk } from './quota.service';

const scopedAdmin = { role: 'ADMIN', adminPermissions: ['KUOTA_MANAGE', 'KUOTA_VIEW'], satkerScope: ['A'] };
const superadmin = { role: 'SUPERADMIN' };

test('scoped bulk sync: out-of-scope rows never resolve or write', async () => {
  const seen: { workUnit?: { in?: string[] } }[] = [];
  const tx = {
    user: {
      findMany: async ({ where }: { where: { workUnit?: { in?: string[] } } }) => {
        seen.push(where);
        return [{ id: 'u-a', email: 'a@x.id' }];
      },
    },
    leaveType: { findMany: async () => [{ id: 'lt', name: 'Cuti Tahunan' }] },
  };
  const descriptor = Object.getOwnPropertyDescriptor(prisma, '$transaction');
  Object.defineProperty(prisma, '$transaction', {
    configurable: true,
    value: (fn: (db: typeof tx) => unknown) => fn(tx),
  });
  try {
    await assert.rejects(
      syncUserQuotasBulk(scopedAdmin, {
        mode: 'REMAINING',
        year: 2026,
        rows: [{ userEmail: 'b@x.id', leaveTypeName: 'Cuti Tahunan', value: 5 }],
      }),
      (error: unknown) => error instanceof ApiError && error.status === 422,
    );
    assert.deepEqual(seen[0].workUnit?.in, ['A']);
  } finally {
    if (descriptor) Object.defineProperty(prisma, '$transaction', descriptor);
    else Reflect.deleteProperty(prisma, '$transaction');
  }
});

test('scoped history is limited to in-scope users', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(prisma.leaveQuotaHistory, 'findMany');
  let captured: { user?: { workUnit?: { in?: string[] } } } | undefined;
  Object.defineProperty(prisma.leaveQuotaHistory, 'findMany', {
    configurable: true,
    value: async (args: { where: { user?: { workUnit?: { in?: string[] } } } }) => {
      captured = args.where;
      return [];
    },
  });
  try {
    await getQuotaHistories(undefined, scopedAdmin);
    assert.deepEqual(captured?.user?.workUnit?.in, ['A']);
  } finally {
    if (descriptor) Object.defineProperty(prisma.leaveQuotaHistory, 'findMany', descriptor);
  }
});

test('superadmin history is global (no unit filter)', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(prisma.leaveQuotaHistory, 'findMany');
  let captured: { user?: unknown } | undefined;
  Object.defineProperty(prisma.leaveQuotaHistory, 'findMany', {
    configurable: true,
    value: async (args: { where: { user?: unknown } }) => {
      captured = args.where;
      return [];
    },
  });
  try {
    await getQuotaHistories(undefined, superadmin);
    assert.equal(captured?.user, undefined);
  } finally {
    if (descriptor) Object.defineProperty(prisma.leaveQuotaHistory, 'findMany', descriptor);
  }
});
