import { getSession } from '@/lib/auth';
import { notifier } from '@/lib/notifier';

/** GET — aliran realtime (SSE) notifikasi milik akun ini. */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return new Response('Unauthorized', { status: 401 });
  return notifier.stream(request, session.id);
}
