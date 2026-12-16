import { NextResponse } from 'next/server';
import { scopedPermission } from '@/lib/admin-permissions';
import { featureForbidden } from '@/services/feature.service';
import { getSession } from '@/lib/auth';
import { getAllLeaveTypes, createLeaveType } from '@/services/leave-type.service';
import { leaveTypeSchema } from '@/schemas/leave-type.schema';

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ success: false }, { status: 401 });
  const canManage = session.role === 'SUPERADMIN';
  if (!canManage && !scopedPermission(session, 'CUTI_VIEW') && !scopedPermission(session, 'KUOTA_VIEW')) {
    const denied = await featureForbidden(session, 'CUTI', ['READ', 'CREATE', 'UPDATE']);
    if (denied) return denied;
  }
  const types = await getAllLeaveTypes();
  const data = canManage ? types : types.map(({ id, name, category, defaultDays, daysDescription, calculationType }) => ({ id, name, category, defaultDays, daysDescription, calculationType }));
  return NextResponse.json({ success: true, canManage, data });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.role !== 'SUPERADMIN') {
    return NextResponse.json({ success: false, message: 'Forbidden: Admin only' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const validated = leaveTypeSchema.parse(body);

    const created = await createLeaveType(validated);
    return NextResponse.json({
      success: true,
      message: 'Jenis cuti berhasil ditambahkan',
      data: created,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : 'Gagal membuat jenis cuti' },
      { status: 400 }
    );
  }
}
