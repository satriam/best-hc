import { getSession } from '@/lib/auth';
import { hasAdminPermission } from '@/lib/admin-permissions';
import { assertPermission, createUser, getAllUsers, getUserOptions, listWorkUnitOptions, loadUserAccess } from '@/services/user.service';
import { createUserSchema } from '@/schemas/user.schema';
import { userError } from './response';

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return userError(401);
  try {
    if (new URL(request.url).searchParams.get('forSpkl') === '1') {
      if (session.role === 'ADMIN') assertPermission(session, 'SPKL_VIEW');
      return Response.json({ success: true, data: await getUserOptions(session) });
    }
    const actor = await loadUserAccess(session.id, 'USER_VIEW');
    const superadmin = actor.role === 'SUPERADMIN';
    const units = superadmin ? await listWorkUnitOptions() : actor.satkerScope;
    return Response.json({ success: true, ...await getAllUsers(actor, new URL(request.url).searchParams), access: { superadmin, units, create: hasAdminPermission(actor, 'USER_CREATE'), update: hasAdminPermission(actor, 'USER_UPDATE'), delete: hasAdminPermission(actor, 'USER_DELETE') } });
  } catch (error) { return userError(error); }
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return userError(401);
  try {
    const data = await createUser(session.id, createUserSchema.parse(await request.json()));
    return Response.json({ success: true, data }, { status: 201 });
  } catch (error) { return userError(error); }
}
