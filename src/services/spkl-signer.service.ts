import type { AdminActor } from '@/lib/admin-permissions';
import { signerScope, requireSignerUnit, checkSignerLinks, signerSearch, forActor } from './signer-scope';
import { prisma } from '@/lib/db';
import { Prisma, SpklSignerRole } from '@prisma/client';
import { SpklSignerInput, UpdateSpklSignerInput } from '@/schemas/spkl.schema';

export interface SpklSignerFilter {
  role?: SpklSignerRole;
  activeOnly?: boolean;
}

/**
 * Bentuk user terhubung yang dipakai API:
 * `{ id: <linkId>, userId, name, email }`.
 */
export interface SpklSignerUserView {
  id: string;
  userId: string;
  name: string;
  email: string;
}

const signerSelect = {
  id: true,
  role: true,
  name: true,
  nip: true,
  position: true,
  department: true,
  workUnit: true,
  isActive: true,
  isDefault: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
  users: {
    select: {
      id: true,
      userId: true,
      user: { select: { id: true, name: true, email: true, workUnit: true } },
    },
  },
} satisfies Prisma.SpklSignerSelect;

export type SpklSignerRow = Prisma.SpklSignerGetPayload<{ select: typeof signerSelect }>;

/**
 * Ratakan relasi pivot menjadi `users[]` (lengkap untuk tampilan) + `userIdList`
 * (praktis untuk form/multi-select di frontend).
 */
export function serializeSigner(signer: SpklSignerRow) {
  const users: SpklSignerUserView[] = signer.users
    .map((link) => ({
      id: link.id,
      userId: link.user.id,
      name: link.user.name,
      email: link.user.email,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    ...signer,
    users,
    userIdList: users.map((user) => user.userId),
  };
}

/** Buang duplikat + entri kosong supaya `@@unique([signerId, userId])` tidak pecah. */
function normalizeUserIds(userIds: string[] | undefined | null): string[] {
  if (!userIds || userIds.length === 0) return [];
  return Array.from(new Set(userIds.map((id) => id.trim()).filter((id) => id.length > 0)));
}

/** Halaman daftar admin: pencarian + pagination server-side, plus jumlah per role untuk tab. */
export async function pageSpklSigners(
  filter: SpklSignerFilter,
  actor: AdminActor & { id?: string },
  { q, page: requested, limit }: { q: string; page: number; limit: number }
) {
  const scope = { AND: [signerScope(actor, false, filter.activeOnly ? 'SPKL_VIEW' : undefined), signerSearch(q), filter.activeOnly ? { isActive: true } : {}] };
  const where = { AND: [scope, filter.role ? { role: filter.role } : {}] };
  const [total, groups] = await Promise.all([
    prisma.spklSigner.count({ where }),
    prisma.spklSigner.groupBy({ by: ['role'], where: scope, _count: { _all: true } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requested, pages);
  const rows = await prisma.spklSigner.findMany({
    where, take: limit, skip: (page - 1) * limit,
    select: signerSelect,
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
  });
  return {
    data: rows.map(row => serializeSigner(forActor(actor, row))),
    pagination: { page, pages, total, limit },
    counts: Object.fromEntries(groups.map(group => [group.role, group._count._all])),
  };
}

export async function getAllSpklSigners(filter: SpklSignerFilter, actor: AdminActor & { id?: string }) {
  const rows = await prisma.spklSigner.findMany({
    where: {
      ...(actor.role === 'USER' ? { isActive: true } : signerScope(actor, false, filter.activeOnly ? 'SPKL_VIEW' : undefined)),
      ...(filter.role ? { role: filter.role } : {}),
      ...(filter.activeOnly ? { isActive: true } : {}),
    },
    select: signerSelect,
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });

  if (actor.role === 'USER') rows.forEach(row => { row.users = row.users.filter(link => link.userId === actor.id); });
  return rows.map(row => serializeSigner(forActor(actor, row)));
}

export async function getSpklSignerById(id: string, actor: AdminActor & { id?: string }) {
  const row = await prisma.spklSigner.findFirst({
    where: { id, ...(actor.role === 'USER' ? { isActive: true } : signerScope(actor)) },
    select: signerSelect,
  });

  if (row && actor.role === 'USER') row.users = row.users.filter(link => link.userId === actor.id);
  return row ? serializeSigner(forActor(actor, row)) : null;
}

/**
 * ID signer (APPROVER) yang terhubung ke user tertentu.
 * Dipakai untuk memberi hak lihat/approve SPKL kepada semua user yang
 * dihubungkan ke penyetuju tersebut.
 */
export async function getSignerIdsForUser(userId: string): Promise<string[]> {
  const links = await prisma.spklSignerUser.findMany({
    where: { userId, signer: { role: SpklSignerRole.APPROVER } },
    select: { signerId: true },
  });

  return Array.from(new Set(links.map((link) => link.signerId)));
}

/** NIP harus unik per role dalam satu satker (bila diisi). */
async function assertNipUnique(role: SpklSignerRole, nip: string | null | undefined, workUnit: string | null | undefined, excludeId?: string) {
  const normalized = nip?.trim();
  if (!normalized) return;

  const duplicate = await prisma.spklSigner.findFirst({
    where: {
      role,
      nip: normalized,
      workUnit: workUnit?.trim() ? { equals: workUnit.trim(), mode: 'insensitive' } : null,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true, name: true },
  });

  if (duplicate) {
    throw new Error(`NIP ${normalized} sudah dipakai penanda tangan lain pada role dan satker yang sama`);
  }
}

/**
 * Buat penanda tangan.
 */
export async function createSpklSigner(input: SpklSignerInput, actor: AdminActor) {
  const userIds = normalizeUserIds(input.userIds);

  await assertNipUnique(input.role, input.nip, input.workUnit);
  requireSignerUnit(actor, input.workUnit);

  return prisma.$transaction(async (tx) => {
    await checkSignerLinks(tx, actor, userIds);
    if (input.isDefault) {
      await tx.spklSigner.updateMany({
        where: { AND: signerScope(actor, true), role: input.role, workUnit: input.workUnit ? { equals: input.workUnit.trim(), mode: 'insensitive' } : null, isDefault: true },
        data: { isDefault: false },
      });
    }

    const created = await tx.spklSigner.create({
      data: {
        role: input.role,
        name: input.name.trim(),
        nip: input.nip?.trim() || null,
        position: input.position?.trim() || null,
        department: input.department?.trim() || null,
        workUnit: input.workUnit?.trim() || null,
        isActive: input.isActive ?? true,
        isDefault: input.isDefault ?? false,
        sortOrder: input.sortOrder ?? 0,
        ...(userIds.length > 0
          ? { users: { create: userIds.map((userId) => ({ userId })) } }
          : {}),
      },
      select: signerSelect,
    });

    return serializeSigner(created);
  }, { isolationLevel: 'Serializable' });
}

/**
 * Bangun payload `update` HANYA dari key yang benar-benar dikirim klien.
 * Penting: jangan pakai pola `input.field ?? <default>` di sini — itu akan menimpa
 * field lain saat klien hanya mengirim satu field (mis. `{ "position": "..." }`).
 *
 * Relasi user:
 * - `userIds` dikirim (walau `[]`) → seluruh tautan diganti.
 * - `userIds` tidak dikirim         → tautan lama tidak disentuh sama sekali.
 */
export async function updateSpklSigner(id: string, input: UpdateSpklSignerInput, actor: AdminActor) {
  return prisma.$transaction(async (tx) => {
  const existing = await tx.spklSigner.findFirst({ where: { id, ...signerScope(actor, true) }, select: { id: true, role: true, workUnit: true, isDefault: true } });
  if (!existing) throw new Error('Penanda tangan tidak ditemukan');

  const has = (key: keyof UpdateSpklSignerInput) =>
    Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;

  const role = has('role') ? (input.role as SpklSignerRole) : existing.role;
  const replaceUsers = has('userIds');
  const userIds = replaceUsers ? normalizeUserIds(input.userIds) : [];

  const unit = has('workUnit') ? input.workUnit : existing.workUnit;
  if (has('nip') || has('workUnit')) {
    await assertNipUnique(role, has('nip') ? input.nip : undefined, unit, id);
  }
  requireSignerUnit(actor, unit);
  await checkSignerLinks(tx, actor, userIds);

  const data: Prisma.SpklSignerUncheckedUpdateInput = {};
  if (has('role') && input.role !== undefined) data.role = input.role;
  if (has('name') && input.name !== undefined) data.name = input.name.trim();
  if (has('nip')) data.nip = input.nip?.trim() || null;
  if (has('position')) data.position = input.position?.trim() || null;
  if (has('department')) data.department = input.department?.trim() || null;
  if (has('workUnit')) data.workUnit = input.workUnit?.trim() || null;
  if (has('isActive') && input.isActive !== undefined) data.isActive = input.isActive;
  if (has('isDefault') && input.isDefault !== undefined) data.isDefault = input.isDefault;
  if (has('sortOrder') && input.sortOrder !== undefined) data.sortOrder = input.sortOrder;

  if (Object.keys(data).length === 0 && !replaceUsers) {
    throw new Error('Tidak ada data yang diubah');
  }

    // Hanya satu default per role: bila signer ini dijadikan default, lepaskan yang lain.
    if ((input.isDefault ?? existing.isDefault) && (input.isDefault || role !== existing.role || unit !== existing.workUnit)) {
      await tx.spklSigner.updateMany({
        where: { AND: signerScope(actor, true), role, workUnit: unit ? { equals: unit.trim(), mode: 'insensitive' } : null, isDefault: true, id: { not: id } },
        data: { isDefault: false },
      });
    }

    if (replaceUsers) {
      // Ganti seluruh relasi: `[]` berarti lepas semua tautan.
      await tx.spklSignerUser.deleteMany({ where: { signerId: id } });
      if (userIds.length > 0) {
        await tx.spklSignerUser.createMany({
          data: userIds.map((userId) => ({ signerId: id, userId })),
        });
      }
    }

    const updated = await tx.spklSigner.update({
      where: { id },
      data,
      select: signerSelect,
    });

    return serializeSigner(updated);
  }, { isolationLevel: 'Serializable' });
}

/**
 * Hapus penanda tangan.
 * - Sudah dipakai SPKL → soft delete (`isActive = false`) supaya riwayat tetap utuh.
 * - Belum dipakai → hapus permanen.
 */
export async function deleteSpklSigner(id: string, actor: AdminActor): Promise<{ mode: 'soft' | 'hard'; data: { id: string } | null }> {
  return prisma.$transaction(async (tx) => {
  const existing = await tx.spklSigner.findFirst({ where: { id, ...signerScope(actor, true) }, select: { id: true } });
  if (!existing) throw new Error('Penanda tangan tidak ditemukan');

  const usedCount = await tx.spkl.count({
    where: { OR: [{ picId: id }, { approverId: id }] },
  });

  if (usedCount > 0) {
    const updated = await tx.spklSigner.update({
      where: { id },
      data: { isActive: false, isDefault: false },
      select: { id: true },
    });
    return { mode: 'soft' as const, data: updated };
  }

  await tx.spklSigner.delete({ where: { id } });
  return { mode: 'hard' as const, data: { id } };
  }, { isolationLevel: 'Serializable' });
}
