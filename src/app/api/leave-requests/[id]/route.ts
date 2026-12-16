import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';

import {
  getLeaveRequestById,
  updateLeaveRequest,
  deleteLeaveRequest,
} from '@/services/leave.service';
import { updateLeaveRequestPayloadSchema } from '@/schemas/leave.schema';
import { prisma } from '@/lib/db';
import { deleteTelegramMessage } from '@/lib/telegram';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  if (!id || id === 'undefined' || id === 'create') {
    return NextResponse.json(
      { success: false, message: 'ID Pengajuan cuti tidak valid' },
      { status: 400 }
    );
  }

  const leaveRequest = await getLeaveRequestById(id, session);

  if (!leaveRequest) {
    return NextResponse.json(
      { success: false, message: 'Pengajuan cuti tidak ditemukan dalam basis data' },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true, data: leaveRequest });
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const text = await request.text();
    const body = text && text.trim().length > 0 ? JSON.parse(text) : {};

    const validated = updateLeaveRequestPayloadSchema.parse(body);

    const result = await updateLeaveRequest(
      id,
      session,
      validated
    );

    return NextResponse.json({
      success: true,
      message: 'Pengajuan cuti berhasil diperbarui',
      data: result,
    });
  } catch (error: any) {
    const issues = Array.isArray(error?.issues)
      ? error.issues
      : Array.isArray(error?.errors)
        ? error.errors
        : null;
    const message =
      issues && issues.length > 0
        ? issues.map((issue: { message?: string }) => issue.message).filter(Boolean).join('; ')
        : error.message || 'Gagal memperbarui pengajuan';
    return NextResponse.json({ success: false, message, issues: issues ?? undefined }, { status: 400 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const existing = await prisma.leaveRequest.findUnique({ where: { id }, select: { telegramMessageId: true } });
    await deleteLeaveRequest(id, session);
    if (existing?.telegramMessageId) {
      await deleteTelegramMessage(existing.telegramMessageId);
    }
    return NextResponse.json({
      success: true,
      message: 'Pengajuan cuti berhasil dihapus',
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Gagal menghapus pengajuan' },
      { status: 400 }
    );
  }
}
