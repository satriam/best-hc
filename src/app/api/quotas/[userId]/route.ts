import { scopedPermission, unitFilter } from '@/lib/admin-permissions';
import { prisma } from '@/lib/db';
import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { isApiError, isZodError, normalizeError, normalizeZodError } from '@/lib/api-error';
import { getUserQuotas, updateUserQuotaByMode } from '@/services/quota.service';
import { updateQuotaSchema } from '@/schemas/quota.schema';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ userId: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  const { userId } = await params;
  if (session.role !== 'SUPERADMIN' && session.id !== userId && (!scopedPermission(session, 'KUOTA_VIEW') || !await prisma.user.findFirst({ where: { id: userId, deletedAt: null, ...unitFilter(session, 'KUOTA_VIEW') }, select: { id: true } }))) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const yearStr = searchParams.get('year');
  const year = yearStr ? parseInt(yearStr, 10) : new Date().getFullYear();

  const quotas = await getUserQuotas(userId, year);
  return NextResponse.json({ success: true, data: quotas });
}

/**
 * Ubah kuota cuti user.
 *
 * Body baru : `{ leaveTypeId?, year?, mode: 'TOTAL' | 'USED' | 'REMAINING', value }`
 * Body lama : `{ totalQuota, leaveTypeId?, year? }` → otomatis `mode = 'TOTAL'`.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ userId: string }> }
) {
  const session = await getSession();
  if (!session || !scopedPermission(session, 'KUOTA_UPDATE')) {
    return NextResponse.json({ success: false, message: 'Forbidden: Admin only' }, { status: 403 });
  }

  const { userId } = await params;

  try {
    const text = await request.text();
    const body = text && text.trim().length > 0 ? JSON.parse(text) : {};
    const validated = updateQuotaSchema.parse(body);

    const year = validated.year ?? new Date().getFullYear();
    const mode = validated.mode ?? 'TOTAL';
    const value = mode === 'TOTAL' && validated.mode === undefined
      ? (validated.totalQuota as number)
      : (validated.value as number);

    const updated = await updateUserQuotaByMode(userId, {
      mode,
      value,
      year,
      leaveTypeId: validated.leaveTypeId,
    }, session);

    return NextResponse.json({
      success: true,
      message: `Kuota cuti ${updated.leaveTypeName} berhasil diperbarui (mode ${mode}).`,
      data: {
        ...updated,
        totalQuota: updated.totalQuota,
        usedQuota: updated.usedQuota,
        remainingQuota: updated.remainingQuota,
      },
    });
  } catch (error) {
    if (isApiError(error)) {
      return NextResponse.json(
        { success: false, message: error.message, errors: error.details },
        { status: error.status }
      );
    }

    // Body tidak sesuai skema → 422 (validasi), bukan 400.
    if (isZodError(error)) {
      const { message, issues } = normalizeZodError(error, 'Gagal memperbarui kuota');
      return NextResponse.json(
        { success: false, message, errors: issues },
        { status: 422 }
      );
    }

    return NextResponse.json(
      { success: false, message: normalizeError(error, 'Gagal memperbarui kuota').message },
      { status: 400 }
    );
  }
}
