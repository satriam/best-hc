import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/auth';
import { fixTracking, listOpenTracking } from '@/services/leave-approval.service';

/** GET: pengajuan yang masih berjalan. POST: perbaiki / hentikan tracking. Hanya SUPERADMIN. */
export async function GET() {
  const session = await getSession();
  if (session?.role !== 'SUPERADMIN') return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  return NextResponse.json({ success: true, data: await listOpenTracking() }, { headers: { 'Cache-Control': 'no-store' } });
}

const bodySchema = z.object({ id: z.string().uuid(), action: z.enum(['RESET', 'FINISH', 'STOP']), note: z.string().max(1000).nullish() });

export async function POST(request: Request) {
  const session = await getSession();
  if (session?.role !== 'SUPERADMIN') return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ success: false, message: 'Data tidak valid' }, { status: 400 });
  try {
    return NextResponse.json({ success: true, data: await fixTracking(body.data.id, session, body.data.action, body.data.note) });
  } catch (error) {
    return NextResponse.json({ success: false, message: error instanceof Error ? error.message : 'Gagal' }, { status: 400 });
  }
}
