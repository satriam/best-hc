import { getSession } from '@/lib/auth';
import { collapseGrants, validGrants } from '@/lib/features';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { assertUnitAccess, loadUserAccess } from '@/services/user.service';
import { ApiError } from '@/lib/api-error';
import { userError } from '../../response';

const schema = z.object({ features: z.array(z.enum(validGrants)) });
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return userError(401);
  try {
    const { id } = await params;
    const { features } = schema.parse(await request.json());
    const data = await prisma.$transaction(async tx => {
      const actor = await loadUserAccess(session.id, 'MASTER_UPDATE', tx);
      const target = await tx.user.findFirst({ where: { id, role: 'USER', deletedAt: null }, select: { workUnit: true } });
      if (!target) throw new ApiError('User tidak ditemukan', 404);
      assertUnitAccess(actor, target.workUnit);
      return tx.user.update({ where: { id }, data: { features: collapseGrants(features) }, select: { id: true, features: true } });
    }, { isolationLevel: 'Serializable' });
    return Response.json({ success: true, data });
  } catch (error) { return userError(error); }
}
