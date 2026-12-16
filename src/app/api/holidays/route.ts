import { NextResponse } from 'next/server';
import { scopedPermission } from '@/lib/admin-permissions';
import { featureForbidden } from '@/services/feature.service';
import { getSession } from '@/lib/auth';
import { getAllHolidays, createHoliday } from '@/services/holiday.service';

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ success: false }, { status: 401 });
  const canManage = session.role === 'SUPERADMIN';
  if (!canManage && !scopedPermission(session, 'CUTI_VIEW')) {
    const denied = await featureForbidden(session, 'CUTI', ['READ', 'CREATE', 'UPDATE']);
    if (denied) return denied;
  }
  const holidays = await getAllHolidays();
  return NextResponse.json({ success: true, canManage, data: canManage ? holidays : holidays.map(({ date, name }) => ({ date, name })) });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.role !== 'SUPERADMIN') {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { date, name } = body;

    if (!date || !name) {
      return NextResponse.json(
        { success: false, message: 'Tanggal dan nama hari libur wajib diisi' },
        { status: 400 }
      );
    }

    const created = await createHoliday(date, name);
    return NextResponse.json({
      success: true,
      message: 'Hari libur nasional berhasil ditambahkan',
      data: created,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : 'Gagal menambahkan hari libur' },
      { status: 400 }
    );
  }
}
