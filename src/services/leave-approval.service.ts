import { CutiSignerRole, LeaveStage, LeaveStatus, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { scopedPermission, unitFilter, type AdminActor } from '@/lib/admin-permissions';
import { updateLeaveStatus } from '@/services/leave.service';
import { nipOf, signerWithNip, withAccountIds } from '@/lib/signer-account';
import { pushNotification, clearPendingNotifications } from '@/lib/notifier';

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

const signerSelect = { id: true, role: true, name: true, nip: true, position: true, manualSign: true } as const;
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

/** Beri tahu admin yang berhak memproses langkah ADMIN bahwa ada pengajuan baru (lonceng). Tidak pernah melempar. */
export async function notifyAdminsOfNewRequest(input: { applicantId: string; applicantName: string; period: string; requestId: string; exceptUserId?: string }) {
  try {
    const admins = await prisma.user.findMany({
      where: { role: { in: ['SUPERADMIN', 'ADMIN'] }, deletedAt: null, id: { not: input.exceptUserId ?? input.applicantId } },
      select: { id: true, role: true, satkerScope: true, adminPermissions: true },
    });
    const eligible = (await Promise.all(admins.map(async admin => (await adminInScope(admin, input.applicantId)) ? admin.id : null))).filter((id): id is string => !!id);
    await Promise.all(eligible.map(id => pushNotification(id, { title: 'Pengajuan cuti baru', body: `${input.applicantName}: ${input.period}`, url: `/approvals?req=${input.requestId}` })));
  } catch (error) {
    console.warn('[notifier] gagal memberi tahu admin', error);
  }
}

/** Langkah yang boleh diputuskan aktor sekarang (null = hanya melihat). */
export function actionableStep(row: Pick<Row, 'status' | 'stage' | 'knowingSigner' | 'approverSigner'>, actorId: string, isAdmin: boolean, isSuperadmin = false): LeaveStage | null {
  if (!OPEN.includes(row.status)) return null;
  if (row.stage === LeaveStage.ADMIN) return isAdmin ? LeaveStage.ADMIN : null;
  // Superadmin boleh memutuskan langkah penanda tangan yang tertahan.
  if (isSuperadmin && (row.stage === LeaveStage.KNOWING || row.stage === LeaveStage.APPROVER)) return row.stage;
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
  const canAct = actionableStep(row, actor.id, isAdmin, actor.role === 'SUPERADMIN');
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
  const step = actionableStep(row, actor.id, await adminInScope(actor, row.userId), actor.role === 'SUPERADMIN');
  if (!step) throw new Error('Forbidden: bukan giliran Anda memutuskan pengajuan ini');
  const me = await prisma.user.findUnique({ where: { id: actor.id }, select: { name: true } });
  const note = input.note?.trim() || null;
  const log = (tx: Prisma.TransactionClient, action: 'APPROVE' | 'REJECT') =>
    tx.leaveApproval.create({ data: { leaveRequestId: id, step, action, actorId: actor.id, actorName: me?.name ?? 'Pengguna', note } });

  if (!input.approve) {
    await updateLeaveStatus(id, LeaveStatus.REJECTED, note, SYSTEM);
    await prisma.$transaction(tx => log(tx, 'REJECT'));
    await clearPendingNotifications(id);
    await pushNotification(row.userId, { title: 'Pengajuan cuti ditolak', body: note ?? undefined, url: `/leave-requests/${id}` });
    return { status: LeaveStatus.REJECTED, stage: step };
  }

  if (step === LeaveStage.ADMIN) {
    const { knowing, approver } = await resolveSigners(row.userId);
    if (!knowing || !approver) throw new Error(`Penanda tangan ${!knowing ? 'Mengetahui' : 'Menyetujui'} belum ada. Hubungkan pemohon atau tandai default di Master Penanda Tangan Cuti.`);
    if (knowing.manualSign) {
      // Mengetahui manual: web berhenti di admin. Cuti langsung selesai (kuota terpotong), formulir dicetak dan ditandatangani manual.
      const moved = await prisma.leaveRequest.updateMany({ where: { id, stage: LeaveStage.ADMIN, status: { in: OPEN } }, data: { stage: LeaveStage.FINISHED, knowingSignerId: knowing.id, approverSignerId: approver.id } });
      if (!moved.count) throw new Error('Pengajuan sudah diproses');
      try {
        await updateLeaveStatus(id, LeaveStatus.DONE, note, SYSTEM);
      } catch (error) {
        await prisma.leaveRequest.update({ where: { id }, data: { stage: LeaveStage.ADMIN } });
        throw error;
      }
      await prisma.$transaction(tx => log(tx, 'APPROVE'));
      await clearPendingNotifications(id);
      await pushNotification(row.userId, { title: 'Pengajuan cuti disetujui, silakan cetak', url: `/leave-requests/${id}` });
      return { status: LeaveStatus.DONE, stage: LeaveStage.FINISHED };
    }
    for (const signer of [knowing, approver]) if (!signer.accountUserId) throw new Error(`${signer.name} belum punya akun login dengan NIP ${signer.nip ?? '(kosong)'}. Buat user dengan NIP yang sama.`);
    await prisma.$transaction(async (tx) => {
      // where stage = ADMIN: dua klik bersamaan tidak meneruskan dua kali.
      const moved = await tx.leaveRequest.updateMany({ where: { id, stage: LeaveStage.ADMIN, status: { in: OPEN } }, data: { stage: LeaveStage.KNOWING, knowingSignerId: knowing.id, approverSignerId: approver.id } });
      if (!moved.count) throw new Error('Pengajuan sudah diproses');
      await log(tx, 'APPROVE');
    });
    await clearPendingNotifications(id);
    await pushNotification(knowing.accountUserId, { title: 'Pengajuan cuti menunggu persetujuan Anda', body: `${row.user.name} (Mengetahui)`, url: `/approvals?req=${id}` });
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
  await clearPendingNotifications(id);
  if (next === LeaveStage.FINISHED) await pushNotification(row.userId, { title: 'Pengajuan cuti disetujui', url: `/leave-requests/${id}` });
  else await pushNotification(row.approverSigner?.accountUserId, { title: 'Pengajuan cuti menunggu persetujuan Anda', body: `${row.user.name} (Menyetujui)`, url: `/approvals?req=${id}` });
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
          ...(actor.role === 'SUPERADMIN' ? [{ stage: { in: [LeaveStage.KNOWING, LeaveStage.APPROVER] } }] : []),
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

/** Superadmin: semua pengajuan yang masih berjalan beserta posisinya (menu Perbaiki Tracking). */
export async function listOpenTracking() {
  const rows = await prisma.leaveRequest.findMany({
    where: { deletedAt: null, status: { in: OPEN } },
    select: { ...trackingSelect, startDate: true, endDate: true, totalDays: true },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map(({ approvals, ...row }) => ({ ...row, lastAction: approvals.at(-1) ?? null }));
}

export type FixAction = 'RESET' | 'FINISH' | 'STOP';

/** Superadmin memperbaiki tracking: RESET kembali ke admin, FINISH selesaikan (kuota terpotong), STOP hentikan (ditolak). */
export async function fixTracking(id: string, actor: Actor, action: FixAction, note?: string | null) {
  if (actor.role !== 'SUPERADMIN') throw new Error('Forbidden: hanya superadmin');
  const row = await prisma.leaveRequest.findFirst({ where: { id, deletedAt: null, status: { in: OPEN } }, select: { id: true, userId: true, stage: true } });
  if (!row) throw new Error('Pengajuan tidak ditemukan atau sudah selesai');
  const me = await prisma.user.findUnique({ where: { id: actor.id }, select: { name: true } });
  const text = note?.trim() || null;
  const log = (step: LeaveStage, kind: 'APPROVE' | 'REJECT') =>
    prisma.leaveApproval.create({ data: { leaveRequestId: id, step, action: kind, actorId: actor.id, actorName: `${me?.name ?? 'Superadmin'} (perbaikan tracking)`, note: text } });

  if (action === 'RESET') {
    await prisma.leaveRequest.update({ where: { id }, data: { stage: LeaveStage.ADMIN, knowingSignerId: null, approverSignerId: null } });
    await clearPendingNotifications(id);
    return { stage: LeaveStage.ADMIN };
  }
  if (action === 'STOP') {
    await updateLeaveStatus(id, LeaveStatus.REJECTED, text ?? 'Tracking dihentikan superadmin', SYSTEM);
    await log(row.stage, 'REJECT');
    await clearPendingNotifications(id);
    await pushNotification(row.userId, { title: 'Pengajuan cuti dihentikan', body: text ?? undefined, url: `/leave-requests/${id}` });
    return { status: LeaveStatus.REJECTED };
  }
  await prisma.leaveRequest.update({ where: { id }, data: { stage: LeaveStage.FINISHED } });
  try {
    await updateLeaveStatus(id, LeaveStatus.DONE, text, SYSTEM);
  } catch (error) {
    await prisma.leaveRequest.update({ where: { id }, data: { stage: row.stage } });
    throw error;
  }
  await log(row.stage === LeaveStage.ADMIN ? LeaveStage.ADMIN : row.stage, 'APPROVE');
  await clearPendingNotifications(id);
  await pushNotification(row.userId, { title: 'Pengajuan cuti disetujui', url: `/leave-requests/${id}` });
  return { status: LeaveStatus.DONE };
}
