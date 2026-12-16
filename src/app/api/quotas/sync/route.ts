import { scopedPermission } from '@/lib/admin-permissions';
import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { isApiError, isZodError, normalizeError, normalizeZodError } from '@/lib/api-error';
import { quotaSyncSchema } from '@/schemas/quota.schema';
import { syncUserQuotasBulk } from '@/services/quota.service';

/**
 * `POST /api/quotas/sync` — sinkronisasi massal kuota cuti (SUPERADMIN only).
 *
 * Body: `{ year?, mode: 'USED' | 'REMAINING', rows: [{ userId? | userEmail?,
 * leaveTypeId? | leaveTypeName?, value }] }` (maks 500 baris).
 *
 * All-or-nothing: satu baris tidak valid → 422 dan tidak ada perubahan ditulis.
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !scopedPermission(session, 'KUOTA_UPDATE')) {
    return NextResponse.json({ success: false, message: 'Forbidden: Admin only' }, { status: 403 });
  }

  try {
    const text = await request.text();
    const body = text && text.trim().length > 0 ? JSON.parse(text) : {};
    const validated = quotaSyncSchema.parse(body);

    const result = await syncUserQuotasBulk(session, {
      mode: validated.mode,
      year: validated.year,
      rows: validated.rows,
    });

    return NextResponse.json({
      success: true,
      message: `Sinkronisasi kuota selesai: ${result.applied} baris diterapkan, ${result.skipped} baris dilewati.`,
      year: result.year,
      mode: result.mode,
      applied: result.applied,
      skipped: result.skipped,
      rows: result.rows,
      skippedRows: result.skippedRows,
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
      const { message, issues } = normalizeZodError(error, 'Gagal menyinkronkan kuota');
      return NextResponse.json(
        { success: false, message, errors: issues },
        { status: 422 }
      );
    }

    return NextResponse.json(
      { success: false, message: normalizeError(error, 'Gagal menyinkronkan kuota').message },
      { status: 400 }
    );
  }
}
