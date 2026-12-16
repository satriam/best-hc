import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { scopedPermission } from '@/lib/admin-permissions';
import { canSetLeaveStatus, leaveMutationScope } from '@/lib/cuti-access';
import { updateLeaveStatus } from '@/services/leave.service';
import { prisma } from '@/lib/db';
import { updateLeaveStatusSchema } from '@/schemas/leave.schema';
import { deleteTelegramMessage } from '@/lib/telegram';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  if (session.role === 'ADMIN' && !scopedPermission(session, 'CUTI_UPDATE')) return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  const { id } = await params;

  try {
    const text = await request.text();
    const body = text && text.trim().length > 0 ? JSON.parse(text) : {};
    const validated = updateLeaveStatusSchema.parse(body);

    if (!canSetLeaveStatus(session, validated.status)) return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
    // Disetujui/selesai hanya lewat alur persetujuan (admin → Mengetahui → Menyetujui).
    if (validated.status === 'DONE' || validated.status === 'APPROVED') {
      return NextResponse.json({ success: false, message: 'Persetujuan cuti lewat tracking: admin → Mengetahui → Menyetujui.' }, { status: 400 });
    }

    // Undone (DONE → ON_PROGRESS, kuota dikembalikan) hanya untuk SUPERADMIN.
    const current = await prisma.leaveRequest.findUnique({
      where: { id, ...leaveMutationScope(session) },
      select: { status: true, telegramMessageId: true },
    });
    if (current?.status === 'DONE' && session.role !== 'SUPERADMIN') {
      return NextResponse.json(
        { success: false, message: 'Hanya admin yang bisa meng-undone pengajuan DONE' },
        { status: 403 }
      );
    }

    // Allow status updates for all users
    const updated = await updateLeaveStatus(id, validated.status, validated.adminNote, session);

    // Undone: alur persetujuan diulang dari langkah admin.
    if (current?.status === 'DONE') {
      await prisma.leaveRequest.update({ where: { id }, data: { stage: 'ADMIN', knowingSignerId: null, approverSignerId: null } });
    }

    // Pengajuan dibatalkan → hapus pesan notifikasi di channel Telegram.
    if (validated.status === 'CANCELLED' && current?.telegramMessageId) {
      await deleteTelegramMessage(current.telegramMessageId);
    }

    return NextResponse.json({
      success: true,
      message:
        current?.status === 'DONE'
          ? 'Pengajuan di-undone. Status kembali Menunggu Persetujuan dan kuota dikembalikan.'
          : `Status pengajuan berhasil diubah menjadi ${validated.status}`,
      data: updated,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Gagal mengubah status pengajuan' },
      { status: 400 }
    );
  }
}
