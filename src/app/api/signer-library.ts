import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/auth';
import { normalizeError } from '@/lib/api-error';
import { linkSignersFromLibrary, listSignerLibrary } from '@/services/signer-scope';

const linkSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(200), userIds: z.array(z.string().uuid()).min(1).max(500) });

export function libraryHandlers(model: 'cutiSigner' | 'spklSigner') {
  return {
    async GET() {
      const session = await getSession();
      if (!session) return NextResponse.json({ success: false }, { status: 401 });
      try {
        return NextResponse.json({ success: true, ...await listSignerLibrary(model, session) });
      } catch {
        return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
      }
    },
    async POST(request: Request) {
      const session = await getSession();
      if (!session) return NextResponse.json({ success: false }, { status: 401 });
      try {
        const { ids, userIds } = linkSchema.parse(await request.json());
        const data = await linkSignersFromLibrary(model, session, ids, userIds);
        const message = `${data.linked} tautan user ditambahkan ke ${data.signers.join(', ')}. Tidak ada baris baru.`;
        return NextResponse.json({ success: true, message, data });
      } catch (error: unknown) {
        const { message, issues } = normalizeError(error, 'Gagal mengambil penanda tangan');
        return NextResponse.json({ success: false, message, issues }, { status: message === 'Forbidden' ? 403 : 400 });
      }
    },
  };
}
