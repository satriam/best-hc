import { scopedPermission, unitFilter, canAccessUnit, type AdminActor, type AdminPermission } from '@/lib/admin-permissions';
import { prisma } from '@/lib/db';
import type { Prisma } from '@prisma/client';

/** Izin tulis penanda tangan: centang Tambah/Ubah/Hapus mana pun (route sudah cek aksi spesifiknya). */
function writeKey(actor: AdminActor): AdminPermission {
  return (['SIGNER_CREATE', 'SIGNER_UPDATE', 'SIGNER_DELETE'] as const).find(key => scopedPermission(actor, key)) ?? 'SIGNER_MANAGE';
}

export function signerScope(actor: AdminActor, write = false, picker?: 'SPKL_VIEW' | 'CUTI_VIEW') {
  const key = write ? writeKey(actor) : picker && !scopedPermission(actor, 'SIGNER_VIEW') ? picker : 'SIGNER_VIEW';
  const units = unitFilter(actor, key);
  if (actor.role === 'SUPERADMIN') return {};
  const own = { ...units, users: { every: { user: units } } };
  // Baca: juga penanda tangan master (satker lain) yang terhubung ke user di satker admin.
  return write ? own : { OR: [own, { users: { some: { user: units } } }] };
}

/** ADMIN hanya melihat tautan user di satkernya sendiri; boleh mengelola baris milik satkernya. */
export function forActor<T extends { workUnit: string | null; users: { user: { workUnit: string | null } }[] }>(actor: AdminActor, row: T) {
  if (actor.role !== 'ADMIN') return { ...row, canManage: actor.role === 'SUPERADMIN' };
  return { ...row, users: row.users.filter(link => canAccessUnit(actor, link.user.workUnit)), canManage: canAccessUnit(actor, row.workUnit) };
}

export function requireSignerUnit(actor: AdminActor, unit: string | null | undefined) {
  if (!scopedPermission(actor, writeKey(actor)) || !canAccessUnit(actor, unit)) throw new Error('Forbidden');
}

export async function signerPicker(actor: AdminActor) {
  if (!scopedPermission(actor, 'SIGNER_VIEW')) throw new Error('Forbidden');
  return prisma.user.findMany({ where: { deletedAt: null, ...unitFilter(actor, 'SIGNER_VIEW') }, select: { id: true, name: true, email: true, nip: true, position: true, workUnit: true, role: true }, orderBy: { name: 'asc' } });
}

export async function checkSignerLinks(tx: Prisma.TransactionClient, actor: AdminActor, ids: string[]) {
  if (ids.length && await tx.user.count({ where: { id: { in: ids }, deletedAt: null, ...unitFilter(actor, writeKey(actor)) } }) !== ids.length) throw new Error('User yang dihubungkan tidak ditemukan');
}

/** Filter pencarian daftar penanda tangan (nama, NIP, jabatan, departemen, satker). */
export function signerSearch(q: string | null | undefined) {
  const text = q?.trim();
  if (!text) return {};
  const match = { contains: text.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
  return { OR: [{ name: match }, { nip: match }, { position: match }, { department: match }, { workUnit: match }] };
}

/** page & limit dari query; offset dihitung di server. */
export function pageParams(searchParams: URLSearchParams) {
  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get('limit') ?? '10', 10) || 10));
  return { page, limit, q: searchParams.get('q') ?? '' };
}

// ---------------------------------------------------------------------------
// Ambil dari master SUPERADMIN: ADMIN memakai penanda tangan di luar satkernya
// tanpa membuat baris baru: user satker admin dihubungkan ke baris master itu.
// Baris master tetap milik satkernya (hanya bisa diedit pemiliknya / SUPERADMIN).
// ---------------------------------------------------------------------------

type SignerModel = 'cutiSigner' | 'spklSigner';
const pivotModel = { cutiSigner: 'cutiSignerUser', spklSigner: 'spklSignerUser' } as const;
const inUnits = (units: string[]) => ({ deletedAt: null, workUnit: { in: units, mode: 'insensitive' as const } });
const librarySelect = (units: string[]) => ({
  id: true, role: true, name: true, nip: true, position: true, department: true, workUnit: true,
  users: { where: { user: inUnits(units) }, select: { userId: true, user: { select: { name: true, workUnit: true } } } },
});
type LibrarySigner = {
  id: string; role: string; name: string; nip: string | null; position: string | null; department: string | null; workUnit: string | null;
  users: { userId: string; user: { name: string; workUnit: string | null } }[];
};

// Delegate Prisma cuti/spkl berbeda tipe; keduanya punya kolom yang sama untuk operasi ini.
interface SignerDelegate {
  findMany(args: object): Promise<LibrarySigner[]>;
  findFirst(args: object): Promise<{ id: string } | null>;
  count(args: object): Promise<number>;
  create(args: object): Promise<{ id: string; name: string }>;
}
interface PivotDelegate { createMany(args: object): Promise<{ count: number }> }
const delegate = (db: Prisma.TransactionClient, model: SignerModel) => db[model] as unknown as SignerDelegate;
const pivot = (db: Prisma.TransactionClient, model: SignerModel) => db[pivotModel[model]] as unknown as PivotDelegate;

export function libraryUnits(actor: AdminActor) {
  if (actor.role !== 'ADMIN' || !scopedPermission(actor, 'SIGNER_CREATE')) throw new Error('Forbidden');
  return Array.from(new Set((actor.satkerScope ?? []).map(unit => unit.trim()).filter(Boolean)));
}

/** Penanda tangan aktif di luar satker admin (yang di dalam sudah terlihat di daftar biasa). */
export async function listSignerLibrary(model: SignerModel, actor: AdminActor) {
  const units = libraryUnits(actor);
  const rows = await delegate(prisma, model).findMany({
    where: { isActive: true, OR: [{ workUnit: null }, { NOT: { workUnit: { in: units, mode: 'insensitive' } } }] },
    select: librarySelect(units),
    orderBy: [{ role: 'asc' }, { name: 'asc' }],
  });
  const data = rows.map(({ users, ...row }) => ({ ...row, linkedUsers: users.map(link => ({ name: link.user.name, workUnit: link.user.workUnit })) }));
  return { data, units };
}

/** Pakai penanda tangan master: hubungkan user satker admin ke baris yang sudah ada, tanpa membuat baris baru. */
export async function linkSignersFromLibrary(model: SignerModel, actor: AdminActor, ids: string[], userIds: string[]) {
  libraryUnits(actor);
  const users = Array.from(new Set(userIds));
  return prisma.$transaction(async (tx) => {
    await checkSignerLinks(tx, actor, users);
    const sources = await delegate(tx, model).findMany({ where: { id: { in: Array.from(new Set(ids)) }, isActive: true }, select: librarySelect([]) });
    let linked = 0;
    for (const source of sources) {
      linked += (await pivot(tx, model).createMany({ data: users.map(userId => ({ signerId: source.id, userId })), skipDuplicates: true })).count;
    }
    return { signers: sources.map(source => source.name), linked };
  }, { isolationLevel: 'Serializable' });
}
