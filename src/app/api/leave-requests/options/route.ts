import { getSession } from '@/lib/auth';
import { scopedPermission, unitFilter } from '@/lib/admin-permissions';
import { prisma } from '@/lib/db';
import { getUserQuotas } from '@/services/quota.service';

export async function GET(request: Request) {
  const actor = await getSession();
  if (!actor) return Response.json({ success: false }, { status: 401 });
  const query = new URL(request.url).searchParams;
  const id = query.get('userId');
  const permission = id ? 'CUTI_VIEW' : 'CUTI_CREATE';
  if (!scopedPermission(actor, permission) && !(actor.role === 'USER' && id === actor.id)) return Response.json({ success: false }, { status: 403 });
  const where = { deletedAt: null, ...(actor.role === 'ADMIN' ? { role: 'USER' as const, ...unitFilter(actor, permission) } : {}) };
  if (id) {
    if (!await prisma.user.findFirst({ where: id === actor.id ? { id, deletedAt: null } : { ...where, id }, select: { id: true } })) return Response.json({ success: false }, { status: 404 });
    const year = Number(query.get('year') ?? new Date().getFullYear());
    if (!Number.isInteger(year) || year < 1900 || year > 9999) return Response.json({ success: false }, { status: 400 });
    return Response.json({ success: true, data: await getUserQuotas(id, year) });
  }
  const data = await prisma.user.findMany({ where, orderBy: { name: 'asc' }, select: { id: true, name: true, gender: true, email: true, quota: { select: { totalQuota: true, usedQuota: true } } } });
  return Response.json({ success: true, data: data.map(({ quota, ...user }) => ({ ...user, remainingQuota: (quota?.totalQuota ?? 0) - (quota?.usedQuota ?? 0) })) });
}
