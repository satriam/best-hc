import { getSession } from '@/lib/auth';
import { scopedPermission, unitFilter } from '@/lib/admin-permissions';
import { prisma } from '@/lib/db';

export async function GET() {
  const actor = await getSession();
  if (!actor || !scopedPermission(actor, 'SPKL_MANAGE')) return Response.json({ success: false }, { status: actor ? 403 : 401 });
  const data = await prisma.user.findMany({
    where: { deletedAt: null, ...(actor.role === 'ADMIN' ? { role: 'USER', ...unitFilter(actor, 'SPKL_MANAGE') } : {}) },
    select: { id: true, name: true, nip: true, position: true, workUnit: true }, orderBy: { name: 'asc' },
  });
  return Response.json({ success: true, data });
}
