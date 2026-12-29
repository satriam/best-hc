import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/auth';
import { notifier } from '@/lib/notifier';

const noStore = { 'Cache-Control': 'no-store' };

/** GET — notifikasi terbaru milik akun ini dan jumlah yang belum dibaca. */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const [items, unread] = await Promise.all([notifier.list(session.id), notifier.unreadCount(session.id)]);
  return NextResponse.json({ success: true, data: { items, unread } }, { headers: noStore });
}

const readSchema = z.object({ ids: z.array(z.number().int().positive()).max(100).optional() });

/** POST — tandai dibaca: `ids` tertentu, atau semua bila `ids` tidak dikirim. */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const body = readSchema.safeParse(await request.json().catch(() => ({})));
  if (!body.success) return NextResponse.json({ success: false, message: 'Data tidak valid' }, { status: 400 });
  if (body.data.ids) await notifier.markRead(session.id, body.data.ids);
  else await notifier.markAllRead(session.id);
  return NextResponse.json({ success: true }, { headers: noStore });
}
