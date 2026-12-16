import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/auth';
import { decideMany, myTodo } from '@/services/leave-approval.service';

/** GET /api/leave-approvals — to do persetujuan akun yang login (admin satker / penanda tangan). */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ success: true, ...await myTodo(session) }, { headers: { 'Cache-Control': 'no-store' } });
}

const bulkSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100),
  approve: z.boolean(),
  note: z.string().max(1000).nullish(),
}).refine(body => body.approve || !!body.note?.trim(), { message: 'Alasan penolakan wajib diisi', path: ['note'] });

/** POST /api/leave-approvals — Setujui / Tolak beberapa pengajuan sekaligus. */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const body = bulkSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ success: false, message: body.error.issues[0]?.message ?? 'Data tidak valid' }, { status: 400 });
  const results = await decideMany(body.data.ids, session, { approve: body.data.approve, note: body.data.note });
  return NextResponse.json({ success: true, results });
}
