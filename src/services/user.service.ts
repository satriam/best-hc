import { prisma } from '@/lib/db';
import bcrypt from 'bcryptjs';
import { Prisma, QuotaHistoryType } from '@prisma/client';
import { CreateUserInput, UpdateUserInput } from '@/schemas/user.schema';
import { ensureUserLeaveQuotas } from '@/services/quota.service';
import { currentPeriodYear, normalizeRule } from '@/lib/quota-period';
import { isValidRosterPattern } from '@/lib/roster';
import { ApiError } from '@/lib/api-error';
import {
  AdminActor,
  AdminPermission,
  canAccessUnit,
  hasAdminPermission,
} from '@/lib/admin-permissions';
import { cleanPermissions, cleanScope, decideCreate, decideManage } from '@/lib/user-management';

/**
 * Aktor minimal untuk manajemen user: id + role selalu ada (dari sesi live),
 * permission/scope dimuat dari DB pemanggil. `id` dipakai untuk cegah aksi ke diri sendiri.
 */
export type UserActor = AdminActor & { id: string };

/** Guard: butuh role ADMIN/SUPERADMIN + permission tertentu (SUPERADMIN selalu lolos). */
export function assertPermission(actor: UserActor, key: AdminPermission): void {
  if (actor.role !== 'ADMIN' && actor.role !== 'SUPERADMIN') {
    throw new ApiError('Forbidden', 403);
  }
  if (!hasAdminPermission(actor, key)) {
    throw new ApiError(`Anda tidak punya izin ${key}`, 403);
  }
}

/**
 * Guard: aktor boleh menyentuh user dengan satker `unit` tertentu.
 * ADMIN wajib punya scope yang cocok (case-insensitive); SUPERADMIN bebas.
 */
export function assertUnitAccess(actor: UserActor, unit: string | null | undefined): void {
  if (actor.role === 'SUPERADMIN') return;
  if (actor.role !== 'ADMIN' || !canAccessUnit(actor, unit)) {
    throw new ApiError('User berada di luar satuan kerja Anda', 403);
  }
}

/** Hitung jumlah SUPERADMIN aktif selain `excludeId` (untuk cegah kehilangan superadmin terakhir). */
async function countOtherActiveSuperadmins(db: Prisma.TransactionClient, excludeId: string): Promise<number> {
  return db.user.count({
    where: { role: 'SUPERADMIN', deletedAt: null, id: { not: excludeId } },
  });
}

/** SUPERADMIN-only: daftar unit kerja yang sudah ada (distinct) untuk dipilih sebagai scope. */
export async function listWorkUnitOptions(db: Prisma.TransactionClient = prisma): Promise<string[]> {
  const rows = await db.user.findMany({
    where: { deletedAt: null, workUnit: { not: null } },
    select: { workUnit: true },
    distinct: ['workUnit'],
  });
  return cleanScope(rows.map((r) => r.workUnit ?? ''))
    .sort((a, b) => a.localeCompare(b));
}

/** Pastikan semua unit di scope valid (persis salah satu unit yang ada). */
async function assertUnitsExist(units: readonly string[], db: Prisma.TransactionClient): Promise<string[]> {
  const clean = cleanScope(units);
  if (clean.length === 0) return clean;
  const existing = new Set((await listWorkUnitOptions(db)).map((u) => u.toUpperCase()));
  const missing = clean.filter((u) => !existing.has(u.toUpperCase()));
  if (missing.length > 0) {
    throw new ApiError(`Satuan kerja tidak dikenal: ${missing.join(', ')}`, 422);
  }
  return clean;
}

/**
 * Validasi penempatan admin pada target:
 * - menurunkan SUPERADMIN terakhir dilarang;
 * - ADMIN non-SUPERADMIN hanya boleh menyentuh USER;
 * - ADMIN harus punya permission manajemen + scope ke satker target;
 * - role/permission/scope HANYA boleh diubah SUPERADMIN (cegah eskalasi).
 */
async function assertManageable(
  db: Prisma.TransactionClient,
  actor: UserActor,
  target: { id: string; role: string; workUnit: string | null },
  changes: { role?: string; adminPermissions?: unknown; satkerScope?: unknown }
): Promise<void> {
  const demoting = target.role === 'SUPERADMIN' && changes.role !== undefined && changes.role !== target.role;
  const others = demoting ? await countOtherActiveSuperadmins(db, target.id) : 1;
  const deny = decideManage(actor, target, changes, others);
  if (deny) throw new ApiError(deny, demoting && !others ? 422 : 403);
}

/**
 * Normalisasi setelan kerja. SHIFT wajib punya pola roster valid + tanggal mulai;
 * NON_SHIFT mengosongkan data roster.
 */
function resolveWorkSettings(
  input: { workType?: 'NON_SHIFT' | 'SHIFT'; rosterPattern?: string | null; rosterStartDate?: string | null },
  current?: { workType: 'NON_SHIFT' | 'SHIFT'; rosterPattern: string | null; rosterStartDate: Date | null }
): { workType: 'NON_SHIFT' | 'SHIFT'; rosterPattern: string | null; rosterStartDate: Date | null } | null {
  if (input.workType === undefined && input.rosterPattern === undefined && input.rosterStartDate === undefined) {
    return null;
  }
  const workType = input.workType ?? current?.workType ?? 'NON_SHIFT';
  if (workType === 'NON_SHIFT') return { workType, rosterPattern: null, rosterStartDate: null };

  const pattern =
    input.rosterPattern !== undefined
      ? input.rosterPattern?.trim().toUpperCase() || null
      : current?.rosterPattern ?? null;
  const start =
    input.rosterStartDate !== undefined
      ? input.rosterStartDate
        ? new Date(input.rosterStartDate)
        : null
      : current?.rosterStartDate ?? null;
  if (!isValidRosterPattern(pattern)) throw new Error('Karyawan shift wajib punya pola roster kerja');
  if (!start || isNaN(start.getTime())) throw new Error('Karyawan shift wajib punya tanggal mulai roster');
  return { workType, rosterPattern: pattern, rosterStartDate: start };
}

/** Date → 'YYYY-MM-DD' (tanggal tersimpan sebagai tengah malam UTC). */
function toDateOnly(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

/**
 * Kolom `users` yang aman dikirim ke klien.
 *
 * `password` (hash bcrypt) SENGAJA tidak ada di sini: dipakai allow-list `select`,
 * bukan blacklist, supaya kolom sensitif baru di kemudian hari tidak otomatis ikut
 * terkirim lewat respons API.
 */
const publicUserSelect = {
  id: true,
  nip: true,
  position: true,
  workUnit: true,
  name: true,
  email: true,
  role: true,
  gender: true,
  joinDate: true,
  quotaResetMonth: true,
  quotaResetDay: true,
  workType: true,
  rosterPattern: true,
  rosterStartDate: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const satisfies Prisma.UserSelect;

/** Sama seperti `publicUserSelect` + relasi `quota` (dipakai `createUser`). */
const publicUserWithQuotaSelect = {
  ...publicUserSelect,
  quota: true,
} as const satisfies Prisma.UserSelect;

export async function loadUserAccess(id: string, key: AdminPermission, db: Prisma.TransactionClient = prisma) {
  const actor = await db.user.findFirst({ where: { id, deletedAt: null }, select: { id: true, role: true, satkerScope: true, adminPermissions: true } });
  if (!actor) throw new ApiError('Unauthorized', 401);
  assertPermission(actor, key);
  if (actor.role === 'ADMIN' && !cleanScope(actor.satkerScope).length) throw new ApiError('Satker belum ditetapkan', 403);
  return actor;
}

async function scopedWhere(actor: UserActor, db: Prisma.TransactionClient = prisma): Promise<Prisma.UserWhereInput> {
  if (actor.role === 'SUPERADMIN') return { deletedAt: null };
  const units = await db.user.findMany({ where: { deletedAt: null, role: 'USER' }, distinct: ['workUnit'], select: { workUnit: true } });
  return { deletedAt: null, role: 'USER', workUnit: { in: units.flatMap(({ workUnit }) => workUnit && canAccessUnit(actor, workUnit) ? [workUnit] : []) } };
}

export async function getAllUsers(actor: UserActor, params: URLSearchParams) {
  assertPermission(actor, 'USER_VIEW');
  const scope = await scopedWhere(actor);
  const requested = Number(params.get('page') ?? 1);
  const role = params.get('role');
  const unit = params.get('unit')?.trim();
  const q = params.get('q')?.trim();
  if (!Number.isSafeInteger(requested) || requested < 1 || (q?.length ?? 0) > 200 || (unit?.length ?? 0) > 500) throw new ApiError('Filter tidak valid', 400);
  const filters: Prisma.UserWhereInput = {};
  if (role) {
    if (role !== 'USER' && role !== 'ADMIN' && role !== 'SUPERADMIN') throw new ApiError('Peran tidak valid', 400);
    filters.role = role;
  }
  if (unit) filters.workUnit = { equals: unit, mode: 'insensitive' };
  if (q) {
    const match = { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
    filters.OR = [{ name: match }, { email: match }, { nip: match }, { position: match }];
  }
  const where = { AND: [scope, filters] };
  const total = await prisma.user.count({ where });
  const take = 25;
  const pages = Math.max(1, Math.ceil(total / take));
  const page = Math.min(requested, pages);
  const users = await prisma.user.findMany({
    where, take, skip: (page - 1) * take,
    select: { ...publicUserWithQuotaSelect, satkerScope: true, adminPermissions: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });

  const data = users.map((u) => ({
    id: u.id,
    nip: u.nip || '-',
    position: u.position || '-',
    workUnit: u.workUnit || '-',
    name: u.name,
    email: u.email,
    role: u.role,
    ...(actor.role === 'SUPERADMIN' && { satkerScope: u.satkerScope, adminPermissions: u.adminPermissions }),
    gender: u.gender,
    joinDate: toDateOnly(u.joinDate),
    quotaResetMonth: u.quotaResetMonth,
    quotaResetDay: u.quotaResetDay,
    workType: u.workType,
    rosterPattern: u.rosterPattern,
    rosterStartDate: toDateOnly(u.rosterStartDate),
    totalQuota: u.quota?.totalQuota ?? 12,
    usedQuota: u.quota?.usedQuota ?? 0,
    remainingQuota: (u.quota?.totalQuota ?? 12) - (u.quota?.usedQuota ?? 0),
    createdAt: u.createdAt,
  }));
  return { data, pagination: { page, pages, total } };
}

export async function getUserById(id: string, actor?: UserActor) {
  if (actor) assertPermission(actor, 'USER_VIEW');
  const user = await prisma.user.findFirst({
    where: { ...(actor ? await scopedWhere(actor) : { deletedAt: null }), id },
    include: { quota: true },
  });

  if (!user) return null;

  return {
    id: user.id,
    nip: user.nip || '-',
    position: user.position || '-',
    workUnit: user.workUnit || '-',
    name: user.name,
    email: user.email,
    emailVerifiedAt: user.emailVerifiedAt,
    role: user.role,
    gender: user.gender,
    joinDate: toDateOnly(user.joinDate),
    quotaResetMonth: user.quotaResetMonth,
    quotaResetDay: user.quotaResetDay,
    workType: user.workType,
    rosterPattern: user.rosterPattern,
    rosterStartDate: toDateOnly(user.rosterStartDate),
    totalQuota: user.quota?.totalQuota ?? 12,
    usedQuota: user.quota?.usedQuota ?? 0,
    remainingQuota: (user.quota?.totalQuota ?? 12) - (user.quota?.usedQuota ?? 0),
    createdAt: user.createdAt,
  };
}

/**
 * Daftar user ringan untuk form SPKL (auto-isi NIK/nama/jabatan).
 *
 * SENGAJA hanya mengembalikan kolom yang dibutuhkan form: `id`, `name`, `nip`,
 * `position`, `workUnit`. Tidak ada `email`, `role`, apalagi `password`.
 */
export async function getUserOptions(actor: UserActor) {
  const access = actor.role === 'USER' ? null : await loadUserAccess(actor.id, 'USER_VIEW');
  const users = await prisma.user.findMany({
    where: access ? await scopedWhere(access) : { deletedAt: null },
    select: { id: true, name: true, nip: true, position: true, workUnit: true },
    orderBy: { name: 'asc' },
  });

  return users.map((u) => ({
    id: u.id,
    name: u.name,
    nip: u.nip ?? null,
    position: u.position ?? null,
    workUnit: u.workUnit ?? null,
  }));
}

/** Buang kosong & duplikat (beda huruf besar/spasi dianggap sama), urut abjad. */
export function uniqueSorted(values: (string | null | undefined)[]) {
  const seen = new Map<string, string>();
  for (const value of values) {
    const text = value?.trim().replace(/\s+/g, ' ');
    if (text && !seen.has(text.toLowerCase())) seen.set(text.toLowerCase(), text);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** Sumber sheet Master template impor: semua satker & jabatan yang pernah dipakai di aplikasi. */
export async function importMasterLists() {
  const notDeleted = { deletedAt: null };
  const [users, cuti, spkl, laporan, spkls, items] = await Promise.all([
    prisma.user.findMany({ where: notDeleted, select: { workUnit: true, position: true }, distinct: ['workUnit', 'position'] }),
    prisma.cutiSigner.findMany({ select: { workUnit: true, position: true }, distinct: ['workUnit', 'position'] }),
    prisma.spklSigner.findMany({ select: { workUnit: true, position: true }, distinct: ['workUnit', 'position'] }),
    prisma.laporanSigner.findMany({ select: { position: true }, distinct: ['position'] }),
    prisma.spkl.findMany({ select: { workUnit: true }, distinct: ['workUnit'] }),
    prisma.spklItem.findMany({ select: { workerPosition: true }, distinct: ['workerPosition'] }),
  ]);
  return {
    units: uniqueSorted([...users, ...cuti, ...spkl, ...spkls].map(row => row.workUnit)),
    positions: uniqueSorted([...users, ...cuti, ...spkl, ...laporan].map(row => row.position).concat(items.map(row => row.workerPosition))),
  };
}

export async function importReferences(actor: UserActor) {
  assertPermission(actor, 'USER_CREATE');
  return prisma.user.findMany({ where: { ...await scopedWhere(actor), role: 'USER' }, select: { email: true, nip: true, workUnit: true, position: true } });
}

export async function createUser(actorId: string, input: CreateUserInput, importing = false) {
  return prisma.$transaction(async (tx) => {
  const actor = await loadUserAccess(actorId, 'USER_CREATE', tx);
  const role = input.role ?? 'USER';
  const deny = decideCreate(actor, { ...input, role });
  if (deny) throw new ApiError(deny, 403);
  const assignment = {
    satkerScope: actor.role === 'SUPERADMIN' ? await assertUnitsExist(input.satkerScope ?? [], tx) : [],
    adminPermissions: actor.role === 'SUPERADMIN' ? cleanPermissions(input.adminPermissions) : [],
  };

  const existing = await tx.user.findFirst({ where: importing ? { OR: [
    { email: { equals: input.email, mode: 'insensitive' } },
    ...(input.nip ? [{ nip: { equals: input.nip, mode: 'insensitive' as const } }] : []),
  ] } : { email: input.email, deletedAt: null } });

  if (existing) {
    throw new ApiError('Email sudah terdaftar', 422);
  }

  const hashedPassword = await bcrypt.hash(input.password, 10);
  const rule = normalizeRule({ resetMonth: input.quotaResetMonth, resetDay: input.quotaResetDay });
  const periodYear = currentPeriodYear(rule);
  const work = resolveWorkSettings(input) ?? { workType: 'NON_SHIFT' as const, rosterPattern: null, rosterStartDate: null };

    const newUser = await tx.user.create({
      data: {
        nip: input.nip || null,
        position: input.position?.trim() || null,
        workUnit: input.workUnit || null,
        name: input.name,
        email: input.email,
        password: hashedPassword,
        role,
        ...assignment,
        gender: input.gender,
        joinDate: input.joinDate ? new Date(input.joinDate) : null,
        quotaResetMonth: rule.resetMonth,
        quotaResetDay: rule.resetDay,
        lastQuotaResetYear: periodYear,
        ...work,
        quota: {
          create: {
            totalQuota: input.totalQuota,
            usedQuota: 0,
          },
        },
      },
      select: publicUserWithQuotaSelect,
    });

    await tx.leaveQuotaHistory.create({
      data: {
        userId: newUser.id,
        previousQuota: 0,
        changeAmount: input.totalQuota,
        newQuota: input.totalQuota,
        type: QuotaHistoryType.INITIAL_QUOTA,
        description: `Penetapan kuota awal oleh Admin (${input.totalQuota} Hari)`,
      },
    });

    await ensureUserLeaveQuotas(newUser.id, periodYear, tx);

    return newUser;
  }, { isolationLevel: 'Serializable' });
}

export async function updateUser(actorId: string, id: string, input: UpdateUserInput) {
  return prisma.$transaction(async (tx) => {
  const actor = await loadUserAccess(actorId, 'USER_UPDATE', tx);
  const user = await tx.user.findFirst({
    where: { ...await scopedWhere(actor, tx), id },
    include: { quota: true },
  });

  if (!user) throw new ApiError('User tidak ditemukan', 404);
  await assertManageable(tx, actor, user, input);
  if (actor.role === 'ADMIN' && input.workUnit !== undefined && input.workUnit !== user.workUnit) throw new ApiError('Transfer satker tidak diizinkan', 403);

  if (input.email && input.email !== user.email) {
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw new Error('Email sudah digunakan user lain');
  }

  const dataToUpdate: Prisma.UserUpdateInput = {};
  if ((input.role ?? user.role) !== 'ADMIN') {
    if (input.satkerScope || input.adminPermissions) throw new ApiError('Penugasan hanya untuk ADMIN', 422);
    if (user.role === 'ADMIN') Object.assign(dataToUpdate, { satkerScope: [], adminPermissions: [] });
  } else {
    if (input.satkerScope) dataToUpdate.satkerScope = await assertUnitsExist(input.satkerScope, tx);
    if (input.adminPermissions) dataToUpdate.adminPermissions = cleanPermissions(input.adminPermissions);
  }
  if (input.nip !== undefined) dataToUpdate.nip = input.nip || null;
  if (input.position !== undefined) dataToUpdate.position = input.position?.trim() || null;
  if (input.workUnit !== undefined) dataToUpdate.workUnit = input.workUnit || null;
  if (input.name) dataToUpdate.name = input.name;
  if (input.email) dataToUpdate.email = input.email;
  if (input.role) dataToUpdate.role = input.role;
  if (input.gender) dataToUpdate.gender = input.gender;
  if (input.password && input.password.trim().length > 0) {
    dataToUpdate.password = await bcrypt.hash(input.password, 10);
  }
  if (input.joinDate !== undefined) {
    dataToUpdate.joinDate = input.joinDate ? new Date(input.joinDate) : null;
  }
  const work = resolveWorkSettings(input, user);
  if (work) Object.assign(dataToUpdate, work);

  // Tanggal reset berubah → periode berjalan dihitung ulang dengan aturan baru dan
  // dianggap sudah di-reset, supaya cron tidak langsung me-reset di luar jadwal.
  const newRule = normalizeRule({
    resetMonth: input.quotaResetMonth ?? user.quotaResetMonth,
    resetDay: input.quotaResetDay ?? user.quotaResetDay,
  });
  const ruleChanged =
    newRule.resetMonth !== user.quotaResetMonth || newRule.resetDay !== user.quotaResetDay;
  if (ruleChanged) {
    dataToUpdate.quotaResetMonth = newRule.resetMonth;
    dataToUpdate.quotaResetDay = newRule.resetDay;
    dataToUpdate.lastQuotaResetYear = currentPeriodYear(newRule);
  }

    const updated = await tx.user.update({
      where: { id },
      data: dataToUpdate,
      select: publicUserSelect,
    });

    if (ruleChanged) {
      await ensureUserLeaveQuotas(id, currentPeriodYear(newRule), tx);
    }

    if (input.totalQuota !== undefined && user.quota) {
      const oldTotal = user.quota.totalQuota;
      const newTotal = input.totalQuota;
      const diff = newTotal - oldTotal;

      if (diff !== 0) {
        await tx.leaveQuota.update({
          where: { userId: id },
          data: { totalQuota: newTotal },
        });

        // Samakan jatah Cuti Tahunan periode berjalan (halaman Kuota Cuti membaca tabel ini).
        const periodYear = currentPeriodYear(newRule);
        await ensureUserLeaveQuotas(id, periodYear, tx);
        await tx.userLeaveQuota.updateMany({
          where: { userId: id, year: periodYear, leaveType: { name: 'Cuti Tahunan' } },
          data: { totalQuota: newTotal },
        });

        const oldRemaining = oldTotal - user.quota.usedQuota;
        const newRemaining = newTotal - user.quota.usedQuota;

        await tx.leaveQuotaHistory.create({
          data: {
            userId: id,
            previousQuota: oldRemaining,
            changeAmount: diff,
            newQuota: newRemaining,
            type: QuotaHistoryType.ADMIN_MANUAL_ADJUSTMENT,
            description: `Penyesuaian total kuota oleh admin (${diff > 0 ? '+' : ''}${diff} Hari)`,
          },
        });
      }
    }

    return updated;
  }, { isolationLevel: 'Serializable' });
}

export async function deleteUser(actorId: string, id: string) {
  return prisma.$transaction(async tx => {
    const actor = await loadUserAccess(actorId, 'USER_DELETE', tx);
    const target = await tx.user.findFirst({ where: { ...await scopedWhere(actor, tx), id }, select: { role: true } });
    if (!target) throw new ApiError('User tidak ditemukan', 404);
    if (target.role === 'SUPERADMIN' && !await countOtherActiveSuperadmins(tx, id)) throw new ApiError('Minimal satu SUPERADMIN harus tetap ada', 422);
    await tx.user.delete({ where: { id } });
  }, { isolationLevel: 'Serializable' });
}
