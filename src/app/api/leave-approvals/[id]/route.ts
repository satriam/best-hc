import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/auth';
import { decide, getTracking } from '@/services/leave-approval.service';

/** GET — tracking persetujuan: posisi sekarang, riwayat, dan apakah akun ini boleh memutuskan. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const data = await getTracking((await params).id, session);
  if (!data) return NextResponse.json({ success: false, message: 'Pengajuan tidak ditemukan' }, { status: 404 });
  return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
}

const decisionSchema = z.object({
  approve: z.boolean(),
  note: z.string().max(1000).nullish(),
}).refine(body => body.approve || !!body.note?.trim(), { message: 'Alasan penolakan wajib diisi', path: ['note'] });

/** POST — Setujui / Tolak langkah yang sedang menjadi giliran akun ini. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const body = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ success: false, message: body.error.issues[0]?.message ?? 'Data tidak valid' }, { status: 400 });
  try {
    const data = await decide((await params).id, session, body.data);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memproses persetujuan';
    return NextResponse.json({ success: false, message }, { status: message.startsWith('Forbidden') ? 403 : 400 });
  }
}
