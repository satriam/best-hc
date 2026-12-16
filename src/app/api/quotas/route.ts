import { scopedPermission } from '@/lib/admin-permissions';
import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getAllUserQuotas } from '@/services/quota.service';

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  if (!scopedPermission(session, 'KUOTA_VIEW')) return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const yearStr = searchParams.get('year');
  const year = yearStr ? parseInt(yearStr, 10) : new Date().getFullYear();
  const pageStr = searchParams.get('page');
  const pageSizeStr = searchParams.get('pageSize');

  try {
    // `page` dikirim → paginasi di database (hanya user halaman itu yang dimuat).
    const data = await getAllUserQuotas(session, year, {
      page: pageStr ? parseInt(pageStr, 10) || 1 : undefined,
      pageSize: pageSizeStr ? parseInt(pageSizeStr, 10) || 10 : undefined,
      q: searchParams.get('q') ?? undefined,
    });
    return NextResponse.json({ success: true, data, canManage: scopedPermission(session, 'KUOTA_UPDATE') });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Gagal memuat data kuota' },
      { status: 400 }
    );
  }
}
