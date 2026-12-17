import { CutiSignerRole, LeaveStage, LeaveStatus, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { scopedPermission, unitFilter, type AdminActor } from '@/lib/admin-permissions';
import { updateLeaveStatus } from '@/services/leave.service';
import { nipOf, signerWithNip, withAccountIds } from '@/lib/signer-account';

/**
 * Alur persetujuan cuti:
 *   pengaju (ON_PROGRESS, stage ADMIN) → admin teruskan (stage KNOWING)
 *   → penanda tangan Mengetahui setuju (stage APPROVER)
 *   → penanda tangan Menyetujui setuju (status DONE, stage FINISHED, kuota terpotong).
 * Tolak di langkah mana pun → status REJECTED.
 */

type Actor = AdminActor & { id: string };

const OPEN: LeaveStatus[] = [LeaveStatus.ON_PROGRESS, LeaveStatus.APPROVED];
// DONE/REJECTED lewat updateLeaveStatus (urus kuota) atas nama sistem, setelah hak aktor dicek di sini.
const SYSTEM: Actor = { id: 'system', role: 'SUPERADMIN' };

const signerSelect = { id: true, role: true, name: true, nip: true, position: true } as const;
const trackingSelect = {
  id: true, userId: true, status: true, stage: true, createdAt: true,
  user: { select: { name: true, workUnit: true } },
  knowingSigner: { select: signerSelect },
  approverSigner: { select: signerSelect },
  approvals: { select: { id: true, step: true, action: true, actorName: true, note: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.LeaveRequestSelect;
type TrackingRow = Prisma.LeaveRequestGetPayload<{ select: typeof trackingSelect }>;
type Signer = Prisma.CutiSignerGetPayload<{ select: typeof signerSelect }>;

/** Baca pengajuan + akun penanda tangan (dicocokkan lewat NIP). */
async function loadRow(id: string) {
  const row = await prisma.leaveRequest.findFirst({ where: { id, deletedAt: null }, select: trackingSelect });
  if (!row) return null;
  const [knowingSigner, approverSigner] = await withAccountIds<Signer>([row.knowingSigner, row.approverSigner]);
  return { ...row, knowingSigner, approverSigner };
}
type Row = NonNullable<Awaited<ReturnType<typeof loadRow>>>;

/** Admin yang boleh memutuskan langkah ADMIN untuk pengajuan user di satkernya. */
async function adminInScope(actor: Actor, userId: string) {
  if (actor.role === 'SUPERADMIN') return true;
  if (actor.role !== 'ADMIN' || !scopedPermission(actor, 'CUTI_UPDATE')) return false;
  return !!await prisma.user.findFirst({ where: { id: userId, ...unitFilter(actor, 'CUTI_UPDATE') }, select: { id: true } });
}

/** Langkah yang boleh diputuskan aktor sekarang (null = hanya melihat). */
export function actionableStep(row: Pick<Row, 'status' | 'stage' | 'knowingSigner' | 'approverSigner'>, actorId: string, isAdmin: boolean): LeaveStage | null {
  if (!OPEN.includes(row.status)) return null;
  if (row.stage === LeaveStage.ADMIN) return isAdmin ? LeaveStage.ADMIN : null;
  if (row.stage === LeaveStage.KNOWING) return row.knowingSigner?.accountUserId === actorId ? LeaveStage.KNOWING : null;
  if (row.stage === LeaveStage.APPROVER) return row.approverSigner?.accountUserId === actorId ? LeaveStage.APPROVER : null;
  return null;
}

/**
 * Penanda tangan otomatis dari Master Penanda Tangan Cuti, per role:
 * terhubung ke pemohon → default di satker pemohon → default mana pun (semua harus aktif).
 */
export async function resolveSigners(applicantId: string) {
  const applicant = await prisma.user.findUnique({ where: { id: applicantId }, select: { workUnit: true } });
  const unit = applicant?.workUnit?.trim();
  const pick = async (role: CutiSignerRole) =>
    (await prisma.cutiSigner.findFirst({ where: { role, isActive: true, users: { some: { userId: applicantId } } }, select: signerSelect, orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }] })) ??
    (unit ? await prisma.cutiSigner.findFirst({ where: { role, isActive: true, isDefault: true, workUnit: { equals: unit, mode: 'insensitive' } }, select: signerSelect }) : null) ??
    (await prisma.cutiSigner.findFirst({ where: { role, isActive: true, isDefault: true }, select: signerSelect, orderBy: { sortOrder: 'asc' } }));
  const [knowing, approver] = await withAccountIds<Signer>(await Promise.all([pick(CutiSignerRole.KNOWING), pick(CutiSignerRole.APPROVER)]));
  return { knowing, approver };
}

export async function getTracking(id: string, actor: Actor) {
  const row = await loadRow(id);
  if (!row) return null;
  const isAdmin = await adminInScope(actor, row.userId);
  const isSigner = [row.knowingSigner?.accountUserId, row.approverSigner?.accountUserId].includes(actor.id);
  const canView = row.userId === actor.id || isSigner || isAdmin ||
    (actor.role === 'ADMIN' && scopedPermission(actor, 'CUTI_VIEW') && !!await prisma.user.findFirst({ where: { id: row.userId, ...unitFilter(actor, 'CUTI_VIEW') }, select: { id: true } }));
  if (!canView) return null;
  const canAct = actionableStep(row, actor.id, isAdmin);
  // Sebelum diteruskan admin: tampilkan penanda tangan yang akan dipakai (otomatis).
  return { ...row, canAct, planned: row.stage === LeaveStage.ADMIN && OPEN.includes(row.status) ? await resolveSigners(row.userId) : null };
}

export interface DecisionInput {
  approve: boolean;
  note?: string | null;
}

export async function decide(id: string, actor: Actor, input: DecisionInput) {
  const row = await loadRow(id);
  if (!row) throw new Error('Pengajuan cuti tidak ditemukan');
  const step = actionableStep(row, actor.id, await adminInScope(actor, row.userId));
  if (!step) throw new Error('Forbidden: bukan giliran Anda memutuskan pengajuan ini');
  const me = await prisma.user.findUnique({ where: { id: actor.id }, select: { name: true } });
  const note = input.note?.trim() || null;
  const log = (tx: Prisma.TransactionClient, action: 'APPROVE' | 'REJECT') =>
    tx.leaveApproval.create({ data: { leaveRequestId: id, step, action, actorId: actor.id, actorName: me?.name ?? 'Pengguna', note } });

  if (!input.approve) {
    await updateLeaveStatus(id, LeaveStatus.REJECTED, note, SYSTEM);
    await prisma.$transaction(tx => log(tx, 'REJECT'));
    return { status: LeaveStatus.REJECTED, stage: step };
  }

  if (step === LeaveStage.ADMIN) {
    const { knowing, approver } = await resolveSigners(row.userId);
    if (!knowing || !approver) throw new Error(`Penanda tangan ${!knowing ? 'Mengetahui' : 'Menyetujui'} belum ada. Hubungkan pemohon atau tandai default di Master Penanda Tangan Cuti.`);
    for (const signer of [knowing, approver]) if (!signer.accountUserId) throw new Error(`${signer.name} belum punya akun login dengan NIP ${signer.nip ?? '(kosong)'}. Buat user dengan NIP yang sama.`);
    await prisma.$transaction(async (tx) => {
      // where stage = ADMIN: dua klik bersamaan tidak meneruskan dua kali.
      const moved = await tx.leaveRequest.updateMany({ where: { id, stage: LeaveStage.ADMIN, status: { in: OPEN } }, data: { stage: LeaveStage.KNOWING, knowingSignerId: knowing.id, approverSignerId: approver.id } });
      if (!moved.count) throw new Error('Pengajuan sudah diproses');
      await log(tx, 'APPROVE');
    });
    return { status: row.status, stage: LeaveStage.KNOWING };
  }

  const next = step === LeaveStage.KNOWING ? LeaveStage.APPROVER : LeaveStage.FINISHED;
  // where stage = step: dua klik bersamaan tidak memproses dua kali.
  const moved = await prisma.leaveRequest.updateMany({ where: { id, stage: step, status: { in: OPEN } }, data: { stage: next } });
  if (!moved.count) throw new Error('Pengajuan sudah diproses');
  if (next === LeaveStage.FINISHED) {
    try {
      await updateLeaveStatus(id, LeaveStatus.DONE, note, SYSTEM);
    } catch (error) {
      // Kuota gagal dipotong: kembali ke langkah Menyetujui supaya bisa diulang.
      await prisma.leaveRequest.update({ where: { id }, data: { stage: LeaveStage.APPROVER } });
      throw error;
    }
  }
  await prisma.$transaction(tx => log(tx, 'APPROVE'));
  return { status: next === LeaveStage.FINISHED ? LeaveStatus.DONE : row.status, stage: next };
}

/** Filter pengajuan yang boleh diputuskan aktor di langkah ADMIN (null = bukan admin cuti). */
function adminTodoScope(actor: Actor): Prisma.LeaveRequestWhereInput | null {
  if (actor.role === 'SUPERADMIN') return {};
  if (actor.role === 'ADMIN' && scopedPermission(actor, 'CUTI_UPDATE')) return { user: unitFilter(actor, 'CUTI_UPDATE') };
  return null;
}

/** To do persetujuan akun ini: giliran admin satker, Mengetahui, atau Menyetujui. */
export async function myTodo(actor: Actor) {
  const adminScope = adminTodoScope(actor);
  // Akun penanda tangan dikenali lewat NIP akun yang login.
  const nip = await nipOf(actor.id);
  const [rows, signerCount] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: {
        deletedAt: null, status: { in: OPEN },
        OR: [
          ...(nip ? [
            { stage: LeaveStage.KNOWING, knowingSigner: signerWithNip(nip) },
            { stage: LeaveStage.APPROVER, approverSigner: signerWithNip(nip) },
          ] : []),
          ...(adminScope ? [{ stage: LeaveStage.ADMIN, ...adminScope }] : []),
        ],
      },
      select: {
        id: true, stage: true, startDate: true, endDate: true, totalDays: true, reason: true, createdAt: true,
        user: { select: { name: true, nip: true, position: true, workUnit: true } },
        requestTypes: { select: { leaveType: { select: { name: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    nip ? prisma.cutiSigner.count({ where: { ...signerWithNip(nip), isActive: true } }) : 0,
  ]);
  return { data: rows, canApprove: !!adminScope || signerCount > 0 };
}

/** Putuskan banyak pengajuan sekaligus; tiap pengajuan dicek haknya sendiri, hasil per id. */
export async function decideMany(ids: string[], actor: Actor, input: DecisionInput) {
  const results: { id: string; ok: boolean; message?: string }[] = [];
  for (const id of Array.from(new Set(ids))) {
    try {
      await decide(id, actor, input);
      results.push({ id, ok: true });
    } catch (error) {
      results.push({ id, ok: false, message: error instanceof Error ? error.message : 'Gagal' });
    }
  }
  return results;
}
