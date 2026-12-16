import { getSession } from '@/lib/auth';
import { scopedPermission, unitFilter, type AdminPermission } from '@/lib/admin-permissions';
import { ApiError } from '@/lib/api-error';
import { prisma } from '@/lib/db';
import { getUserFeatures } from '@/services/feature.service';

type LaporanKey = Extract<AdminPermission, `LAPORAN_${string}`>;

export async function laporanScope(key: LaporanKey = 'LAPORAN_VIEW') {
  const actor = await getSession();
  if (!actor) throw new ApiError('Unauthorized', 401);
  if (actor.role === 'SUPERADMIN') return {};
  if (actor.role === 'USER' && (await getUserFeatures(actor.id)).includes('LAPORAN')) {
    return { createdById: actor.id };
  }
  if (!scopedPermission(actor, key)) throw new ApiError('Forbidden', 403);
  const creators = await prisma.user.findMany({ where: { deletedAt: null, ...unitFilter(actor, key) }, select: { id: true } });
  return { createdById: { in: creators.map(user => user.id) } };
}
