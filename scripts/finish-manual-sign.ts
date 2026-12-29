/**
 * Selesaikan pengajuan cuti yang tertahan di langkah Mengetahui milik penanda tangan "Tanda tangan manual".
 *
 *   set -a && . ./.env.development && set +a
 *   ./node_modules/.bin/tsx scripts/finish-manual-sign.ts          # lihat daftar saja
 *   ./node_modules/.bin/tsx scripts/finish-manual-sign.ts --apply  # jadikan DONE (kuota terpotong)
 */
import 'dotenv/config';
import { LeaveStage, LeaveStatus } from '@prisma/client';
import { prisma } from '@/lib/db';
import { updateLeaveStatus } from '@/services/leave.service';

async function main() {
  const apply = process.argv.includes('--apply');
  const rows = await prisma.leaveRequest.findMany({
    where: { deletedAt: null, status: { in: [LeaveStatus.ON_PROGRESS, LeaveStatus.APPROVED] }, stage: LeaveStage.KNOWING, knowingSigner: { manualSign: true } },
    select: { id: true, user: { select: { name: true } }, knowingSigner: { select: { name: true } } },
  });
  console.log(`${rows.length} pengajuan tertahan di Mengetahui manual`);
  rows.forEach(r => console.log(`- ${r.id} ${r.user.name} (${r.knowingSigner?.name})`));
  if (!apply) return;
  const admin = await prisma.user.findFirst({ where: { role: 'SUPERADMIN', deletedAt: null }, select: { id: true } });
  if (!admin) throw new Error('Tidak ada SUPERADMIN');
  for (const r of rows) {
    try {
      await prisma.leaveRequest.update({ where: { id: r.id }, data: { stage: LeaveStage.FINISHED } });
      await updateLeaveStatus(r.id, LeaveStatus.DONE, null, { id: admin.id, role: 'SUPERADMIN' });
      await prisma.leaveApproval.create({ data: { leaveRequestId: r.id, step: LeaveStage.KNOWING, action: 'APPROVE', actorId: null, actorName: 'Selesai (tanda tangan manual)' } });
      console.log('DONE', r.id);
    } catch (e) {
      await prisma.leaveRequest.update({ where: { id: r.id }, data: { stage: LeaveStage.KNOWING } });
      console.error('GAGAL', r.id, e instanceof Error ? e.message : e);
    }
  }
}

main().finally(() => prisma.$disconnect());
