import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { prisma } from '@/lib/db';

/** DELETE — reset lonceng: hapus semua notifikasi semua akun. Hanya SUPERADMIN. */
export async function DELETE() {
  const session = await getSession();
  if (!session || session.role !== 'SUPERADMIN') return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  const { count } = await prisma.notification.deleteMany();
  return NextResponse.json({ success: true, data: { deleted: count } }, { headers: { 'Cache-Control': 'no-store' } });
}
