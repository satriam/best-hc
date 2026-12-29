import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { scopedPermission, unitFilter } from '@/lib/admin-permissions';
import { getLeaveRequests, createLeaveRequest } from '@/services/leave.service';
import { createLeaveRequestPayloadSchema } from '@/schemas/leave.schema';
import { LeaveStatus } from '@prisma/client';
import { featureForbidden } from '@/services/feature.service';
import { prisma } from '@/lib/db';
import { formatDateId } from '@/schemas/leave.schema';
import { notifyLeaveCreated } from '@/lib/telegram';
import { notifyAdminsOfNewRequest } from '@/services/leave-approval.service';

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status') as LeaveStatus | null;
  const leaveTypeId = searchParams.get('leaveTypeId') || undefined;
  const startDate = searchParams.get('startDate') || undefined;
  const endDate = searchParams.get('endDate') || undefined;
  const searchUser = searchParams.get('searchUser') || undefined;

  const userIdFilter =
    session.role === 'USER' ? session.id : searchParams.get('userId') || undefined;
  if (session.role === 'ADMIN' && !scopedPermission(session, 'CUTI_VIEW')) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  const data = await getLeaveRequests(
    {
      userId: userIdFilter,
      leaveTypeId,
      status: status || undefined,
      startDate,
      endDate,
      searchUser,
    },
    session.role === 'ADMIN' ? session : undefined
  );

  return NextResponse.json({ success: true, data });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  if (session.role === 'ADMIN' && !scopedPermission(session, 'CUTI_CREATE')) return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  const denied = session.role === 'ADMIN' ? null : await featureForbidden(session, 'CUTI', 'CREATE');
  if (denied) return denied;

  try {
    const text = await request.text();
    const body = text && text.trim().length > 0 ? JSON.parse(text) : {};

    const validatedData = createLeaveRequestPayloadSchema.parse(body);

    // SUPERADMIN can create leave requests on behalf of another user
    const targetUserId =
      session.role !== 'USER' && validatedData.userId ? validatedData.userId : session.id;
    // Admin boleh mengajukan untuk dirinya sendiri; untuk orang lain harus USER di satkernya.
    if (session.role === 'ADMIN' && targetUserId !== session.id && !await prisma.user.findFirst({ where: { id: targetUserId, role: 'USER', deletedAt: null, ...unitFilter(session, 'CUTI_CREATE') }, select: { id: true } })) return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });

    const result = await createLeaveRequest(targetUserId, validatedData);

    const owner = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { name: true, nip: true, position: true, workUnit: true },
    });
    const telegramMessageId = await notifyLeaveCreated({
      requestId: result.id,
      employeeName: owner?.name ?? 'Karyawan',
      nip: owner?.nip,
      position: owner?.position,
      workUnit: owner?.workUnit,
      leaveTypeNames: result.requestTypes.map((rt) => rt.leaveType.name),
      startDate: formatDateId(result.startDate),
      endDate: formatDateId(result.endDate),
      totalDays: result.totalDays,
      reason: result.reason,
      submittedAt: new Date().toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    });
    if (telegramMessageId) {
      await prisma.leaveRequest.update({ where: { id: result.id }, data: { telegramMessageId } });
    }
    await notifyAdminsOfNewRequest({
      requestId: result.id,
      applicantId: targetUserId,
      applicantName: owner?.name ?? 'Karyawan',
      period: `${formatDateId(result.startDate)} - ${formatDateId(result.endDate)}`,
      exceptUserId: session.id,
    });

    return NextResponse.json({
      success: true,
      message: 'Pengajuan cuti berhasil dibuat',
      data: result,
    });
  } catch (error: any) {
    // zod v4: daftar issue ada di `error.issues` (bukan `errors`)
    const issues = Array.isArray(error?.issues) ? error.issues : Array.isArray(error?.errors) ? error.errors : null;
    const message =
      issues && issues.length > 0
        ? issues.map((issue: { message?: string }) => issue.message).filter(Boolean).join('; ')
        : error.message || 'Gagal mengajukan cuti';
    return NextResponse.json(
      { success: false, message, issues: issues ?? undefined },
      { status: 400 }
    );
  }
}
