import type { AdminActor } from '@/lib/admin-permissions';
import { signerScope, requireSignerUnit, checkSignerLinks, signerSearch, forActor } from './signer-scope';
import { prisma } from '@/lib/db';
import { accountsByNip } from '@/lib/signer-account';
import { Prisma, CutiSignerRole } from '@prisma/client';
import {
  CutiSignerInput,
  UpdateCutiSignerInput,
  ImportCutiSignerFromSpklInput,
} from '@/schemas/cuti-signer.schema';

export interface CutiSignerFilter {
  role?: CutiSignerRole;
  activeOnly?: boolean;
}

/** Bentuk user terhubung yang dipakai API: `{ id: <linkId>, userId, name, email }`. */
export interface CutiSignerUserView {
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
  manualSign: true,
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
} satisfies Prisma.CutiSignerSelect;

export type CutiSignerRow = Prisma.CutiSignerGetPayload<{ select: typeof signerSelect }>;

/** Ratakan pivot menjadi `users[]` (untuk tampilan) + `userIdList` (untuk form). */
export function serializeCutiSigner(signer: CutiSignerRow) {
  const users: CutiSignerUserView[] = signer.users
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
export async function pageCutiSigners(
  filter: CutiSignerFilter,
  actor: AdminActor & { id?: string },
  { q, page: requested, limit }: { q: string; page: number; limit: number }
) {
  const scope = { AND: [signerScope(actor, false, filter.activeOnly ? 'CUTI_VIEW' : undefined), signerSearch(q), filter.activeOnly ? { isActive: true } : {}] };
  const where = { AND: [scope, filter.role ? { role: filter.role } : {}] };
  const [total, groups] = await Promise.all([
    prisma.cutiSigner.count({ where }),
    prisma.cutiSigner.groupBy({ by: ['role'], where: scope, _count: { _all: true } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requested, pages);
  const rows = await prisma.cutiSigner.findMany({
    where, take: limit, skip: (page - 1) * limit,
    select: signerSelect,
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
  });
  return {
    data: await withAccount(rows.map(row => serializeCutiSigner(forActor(actor, row)))),
    pagination: { page, pages, total, limit },
    counts: Object.fromEntries(groups.map(group => [group.role, group._count._all])),
  };
}

/** Akun login penanda tangan dicari lewat NIP yang sama (tampil di master). */
async function withAccount<T extends { nip: string | null }>(rows: T[]) {
  const map = await accountsByNip(rows.map(row => row.nip));
  return rows.map(row => ({ ...row, account: map.get(row.nip?.trim().toLowerCase() ?? '') ?? null }));
}

export async function getAllCutiSigners(filter: CutiSignerFilter, actor: AdminActor & { id?: string }) {
  const rows = await prisma.cutiSigner.findMany({
    where: {
      ...(actor.role === 'USER' ? { isActive: true } : signerScope(actor, false, filter.activeOnly ? 'CUTI_VIEW' : undefined)),
      ...(filter.role ? { role: filter.role } : {}),
      ...(filter.activeOnly ? { isActive: true } : {}),
    },
    select: signerSelect,
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });

  if (actor.role === 'USER') rows.forEach(row => { row.users = row.users.filter(link => link.userId === actor.id); });
  return withAccount(rows.map(row => serializeCutiSigner(forActor(actor, row))));
}

export async function getCutiSignerById(id: string, actor: AdminActor & { id?: string }) {
  const row = await prisma.cutiSigner.findFirst({ where: { id, ...(actor.role === 'USER' ? { isActive: true } : signerScope(actor)) }, select: signerSelect });
  if (row && actor.role === 'USER') row.users = row.users.filter(link => link.userId === actor.id);
  return row ? (await withAccount([serializeCutiSigner(forActor(actor, row))]))[0] : null;
}

/**
 * Penanda tangan default per role — dipakai blok tanda tangan pada cetak
 * permohonan cuti. Bila belum ada yang ditandai default, pakai baris aktif
 * pertama sesuai `sortOrder` supaya cetak tidak kosong.
 */
export async function getDefaultCutiSigners(actor: AdminActor): Promise<{
  knowing: ReturnType<typeof serializeCutiSigner> | null;
  approver: ReturnType<typeof serializeCutiSigner> | null;
}> {
  const rows = await getAllCutiSigners({ activeOnly: true }, actor);

  const pick = (role: CutiSignerRole) =>
    rows.find((row) => row.role === role && row.isDefault) ??
    rows.find((row) => row.role === role) ??
    null;

  return {
    knowing: pick(CutiSignerRole.KNOWING),
    approver: pick(CutiSignerRole.APPROVER),
  };
}

/** NIP harus unik per role dalam satu satker (bila diisi). */
async function assertNipUnique(role: CutiSignerRole, nip: string | null | undefined, workUnit: string | null | undefined, excludeId?: string) {
  const normalized = nip?.trim();
  if (!normalized) return;

  const duplicate = await prisma.cutiSigner.findFirst({
    where: {
      role,
      nip: normalized,
      workUnit: workUnit?.trim() ? { equals: workUnit.trim(), mode: 'insensitive' } : null,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true, name: true },
  });

  if (duplicate) {
    throw new Error(
      `NIP ${normalized} sudah dipakai penanda tangan lain pada role dan satker yang sama`
    );
  }
}

/** Pastikan SEMUA user yang akan dihubungkan benar-benar ada (satu query). */
export async function createCutiSigner(input: CutiSignerInput, actor: AdminActor) {
  const userIds = normalizeUserIds(input.userIds);

  await assertNipUnique(input.role, input.nip, input.workUnit);
  requireSignerUnit(actor, input.workUnit);

  return prisma.$transaction(async (tx) => {
    await checkSignerLinks(tx, actor, userIds);
    if (input.isDefault) {
      await tx.cutiSigner.updateMany({
        where: { role: input.role, workUnit: input.workUnit ? { equals: input.workUnit.trim(), mode: 'insensitive' } : null, isDefault: true, AND: signerScope(actor, true) },
        data: { isDefault: false },
      });
    }

    const created = await tx.cutiSigner.create({
      data: {
        role: input.role,
        name: input.name.trim(),
        nip: input.nip?.trim() || null,
        position: input.position?.trim() || null,
        department: input.department?.trim() || null,
        workUnit: input.workUnit?.trim() || null,
        isActive: input.isActive ?? true,
        isDefault: input.isDefault ?? false,
        manualSign: input.manualSign ?? false,
        sortOrder: input.sortOrder ?? 0,
        ...(userIds.length > 0
          ? { users: { create: userIds.map((userId) => ({ userId })) } }
          : {}),
      },
      select: signerSelect,
    });

    return serializeCutiSigner(created);
  }, { isolationLevel: 'Serializable' });
}

/**
 * Update HANYA field yang benar-benar dikirim klien.
 * Relasi user: `userIds` dikirim (walau `[]`) → seluruh tautan diganti;
 * tidak dikirim → tautan lama dibiarkan.
 */
export async function updateCutiSigner(id: string, input: UpdateCutiSignerInput, actor: AdminActor) {
  return prisma.$transaction(async (tx) => {
  const existing = await tx.cutiSigner.findFirst({
    where: { id, ...signerScope(actor, true) },
    select: { id: true, role: true, workUnit: true, isDefault: true },
  });
  if (!existing) throw new Error('Penanda tangan tidak ditemukan');

  const has = (key: keyof UpdateCutiSignerInput) =>
    Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;

  const role = has('role') ? (input.role as CutiSignerRole) : existing.role;
  const replaceUsers = has('userIds');
  const userIds = replaceUsers ? normalizeUserIds(input.userIds) : [];

  const unit = has('workUnit') ? input.workUnit : existing.workUnit;
  if (has('nip') || has('workUnit')) {
    await assertNipUnique(role, has('nip') ? input.nip : undefined, unit, id);
  }
  requireSignerUnit(actor, unit);
  await checkSignerLinks(tx, actor, userIds);

  const data: Prisma.CutiSignerUncheckedUpdateInput = {};
  if (has('role') && input.role !== undefined) data.role = input.role;
  if (has('name') && input.name !== undefined) data.name = input.name.trim();
  if (has('nip')) data.nip = input.nip?.trim() || null;
  if (has('position')) data.position = input.position?.trim() || null;
  if (has('department')) data.department = input.department?.trim() || null;
  if (has('workUnit')) data.workUnit = input.workUnit?.trim() || null;
  if (has('isActive') && input.isActive !== undefined) data.isActive = input.isActive;
  if (has('isDefault') && input.isDefault !== undefined) data.isDefault = input.isDefault;
  if (has('manualSign') && input.manualSign !== undefined) data.manualSign = input.manualSign;
  if (has('sortOrder') && input.sortOrder !== undefined) data.sortOrder = input.sortOrder;

  if (Object.keys(data).length === 0 && !replaceUsers) {
    throw new Error('Tidak ada data yang diubah');
  }

    // Hanya satu default per role.
    if ((input.isDefault ?? existing.isDefault) && (input.isDefault || role !== existing.role || unit !== existing.workUnit)) {
      await tx.cutiSigner.updateMany({
        where: { AND: signerScope(actor, true), role, workUnit: unit ? { equals: unit.trim(), mode: 'insensitive' } : null, isDefault: true, id: { not: id } },
        data: { isDefault: false },
      });
    }

    if (replaceUsers) {
      await tx.cutiSignerUser.deleteMany({ where: { signerId: id } });
      if (userIds.length > 0) {
        await tx.cutiSignerUser.createMany({
          data: userIds.map((userId) => ({ signerId: id, userId })),
        });
      }
    }

    const updated = await tx.cutiSigner.update({
      where: { id },
      data,
      select: signerSelect,
    });

    return serializeCutiSigner(updated);
  }, { isolationLevel: 'Serializable' });
}

/**
 * Hapus penanda tangan cuti (hard delete).
 * Belum ada tabel yang menyimpan referensi signer cuti — cetak selalu memakai
 * data master terbaru — jadi tidak perlu soft delete seperti SPKL.
 */
export async function deleteCutiSigner(id: string, actor: AdminActor) {
  return prisma.$transaction(async (tx) => {
  const existing = await tx.cutiSigner.findFirst({ where: { id, ...signerScope(actor, true) }, select: { id: true } });
  if (!existing) throw new Error('Penanda tangan tidak ditemukan');

  await tx.cutiSigner.delete({ where: { id } });
  return { id };
  }, { isolationLevel: 'Serializable' });
}

export interface ImportFromSpklResult {
  copied: { id: string; role: CutiSignerRole; name: string }[];
  skipped: { name: string; role: CutiSignerRole; reason: string }[];
}

/**
 * Salin data master penanda tangan SPKL ke master penanda tangan cuti.
 *
 * - Role tujuan ditentukan pemanggil (PIC SPKL biasanya → KNOWING, APPROVER → APPROVER).
 * - Duplikat dilewati: role tujuan sama DAN (NIP sama, atau nama sama bila NIP kosong).
 * - Tautan user akun ikut disalin.
 * - Default: bila role tujuan belum punya default, baris pertama yang disalin otomatis
 *   jadi default supaya cetak cuti tidak kosong.
 */
export async function importCutiSignersFromSpkl(
  input: ImportCutiSignerFromSpklInput, actor: AdminActor
): Promise<ImportFromSpklResult> {
  return prisma.$transaction(async (tx) => {
  const targetIds = Array.from(new Set(input.items.map((item) => item.spklSignerId)));

  const spklSigners = await tx.spklSigner.findMany({
    where: { id: { in: targetIds }, ...signerScope(actor, true) },
    select: {
      id: true,
      role: true,
      name: true,
      nip: true,
      position: true,
      department: true,
      workUnit: true,
      users: { select: { userId: true } },
    },
  });
  const byId = new Map(spklSigners.map((signer) => [signer.id, signer]));

  const result: ImportFromSpklResult = { copied: [], skipped: [] };

  for (const item of input.items) {
    const source = byId.get(item.spklSignerId);
    if (!source) {
      result.skipped.push({
        name: item.spklSignerId,
        role: item.role,
        reason: 'Penanda tangan SPKL tidak ditemukan',
      });
      continue;
    }

    requireSignerUnit(actor, source.workUnit);
    const workUnit = source.workUnit ? { equals: source.workUnit, mode: 'insensitive' as const } : null;
    const duplicate = await tx.cutiSigner.findFirst({
      where: {
        role: item.role,
        workUnit,
        OR: [
          ...(source.nip ? [{ nip: source.nip }] : []),
          { name: source.name },
        ],
      },
      select: { id: true },
    });

    if (duplicate) {
      result.skipped.push({
        name: source.name,
        role: item.role,
        reason: 'Sudah ada di master cuti (role + NIP/nama sama)',
      });
      continue;
    }

    const makeDefault = item.isDefault === true || !(await tx.cutiSigner.count({ where: { role: item.role, workUnit, isDefault: true } }));
    const userIds = Array.from(new Set(source.users.map((link) => link.userId)));

    await checkSignerLinks(tx, actor, userIds);
      if (makeDefault) {
        await tx.cutiSigner.updateMany({
          where: { AND: signerScope(actor, true), role: item.role, workUnit, isDefault: true },
          data: { isDefault: false },
        });
      }

      const created = await tx.cutiSigner.create({
        data: {
          role: item.role,
          name: source.name,
          nip: source.nip,
          position: source.position,
          department: source.department,
          workUnit: source.workUnit,
          isActive: true,
          isDefault: makeDefault,
          sortOrder: 0,
          ...(userIds.length > 0
            ? { users: { create: userIds.map((userId) => ({ userId })) } }
            : {}),
        },
        select: { id: true, role: true, name: true },
      });

    result.copied.push({ id: created.id, role: created.role, name: created.name });
  }

  return result;
  }, { isolationLevel: 'Serializable' });
}
