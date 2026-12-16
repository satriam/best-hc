import { prisma } from '@/lib/db';
import { scopedPermission, unitFilter } from '@/lib/admin-permissions';
import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { CutiSignerRole } from '@prisma/client';
import { getAllCutiSigners, createCutiSigner, pageCutiSigners } from '@/services/cuti-signer.service';
import { pageParams } from '@/services/signer-scope';
import { cutiSignerSchema } from '@/schemas/cuti-signer.schema';
import { normalizeError } from '@/lib/api-error';

function parseRole(value: string | null): CutiSignerRole | undefined {
  if (!value) return undefined;
  const upper = value.toUpperCase();
  return upper === CutiSignerRole.KNOWING || upper === CutiSignerRole.APPROVER
    ? (upper as CutiSignerRole)
    : undefined;
}

/**
 * GET /api/cuti-signers?role=KNOWING|APPROVER&active=1
 * Daftar aktif boleh dilihat semua user login (dipakai cetak permohonan cuti).
 * `active=0` (termasuk nonaktif) khusus SUPERADMIN.
 */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const role = parseRole(searchParams.get('role'));
  const activeParam = searchParams.get('active');
  const activeOnly = activeParam === '0' ? false : true;

  if (!scopedPermission(session, 'SIGNER_VIEW') && !(activeOnly && (session.role === 'USER' || scopedPermission(session, 'CUTI_VIEW')))) {
    return NextResponse.json({ success: false, message: 'Forbidden: Admin only' }, { status: 403 });
  }

  if (searchParams.get('picker') === 'document' || !scopedPermission(session, 'SIGNER_VIEW')) {
    if (!activeOnly || (session.role !== 'USER' && !scopedPermission(session, 'CUTI_VIEW'))) return NextResponse.json({ success: false }, { status: 403 });
    const requestId = searchParams.get('requestId');
    const applicant = requestId && await prisma.leaveRequest.findFirst({
      where: { id: requestId, deletedAt: null, ...(session.role === 'USER' ? { userId: session.id } : { user: unitFilter(session, 'CUTI_VIEW') }) },
      select: { userId: true },
    });
    const rows = await prisma.cutiSigner.findMany({
      where: { isActive: true, role },
      select: { id: true, role: true, name: true, nip: true, position: true, isDefault: true,
        _count: { select: { users: { where: { userId: applicant ? applicant.userId : session.id } } } },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return NextResponse.json({ success: true, data: rows.map(({ _count, ...signer }) => ({ ...signer, preferred: !!applicant && _count.users > 0 })) });
  }
  // `page` dikirim = halaman master (paginated); tanpa `page` = daftar penuh untuk picker/cetak.
  if (searchParams.has('page')) {
    return NextResponse.json({ success: true, ...await pageCutiSigners({ role, activeOnly }, session, pageParams(searchParams)) });
  }
  const data = await getAllCutiSigners({ role, activeOnly }, session);
  return NextResponse.json({ success: true, data });
}

/** POST /api/cuti-signers — SUPERADMIN only. */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !scopedPermission(session, 'SIGNER_CREATE')) {
    return NextResponse.json({ success: false, message: 'Forbidden: Admin only' }, { status: 403 });
  }

  try {
    const text = await request.text();
    const body = text && text.trim().length > 0 ? JSON.parse(text) : {};
    const validated = cutiSignerSchema.parse(body);

    const created = await createCutiSigner(validated, session);

    return NextResponse.json({
      success: true,
      message: 'Penanda tangan cuti berhasil ditambahkan',
      data: created,
    });
  } catch (error: unknown) {
    const { message, issues } = normalizeError(error, 'Gagal menambahkan penanda tangan cuti');

    return NextResponse.json({ success: false, message, issues }, { status: 400 });
  }
}
