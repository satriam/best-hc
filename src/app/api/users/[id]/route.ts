import { getSession } from '@/lib/auth';
import { getUserById, updateUser, deleteUser, loadUserAccess } from '@/services/user.service';
import { updateUserSchema } from '@/schemas/user.schema';
import { userError } from '../response';

type Context = { params: Promise<{ id: string }> };
export async function GET(_: Request, { params }: Context) {
  const session = await getSession();
  if (!session) return userError(401);
  const { id } = await params;
  try {
    if (session.role === 'USER' && session.id !== id) return userError(403);
    const actor = session.role === 'USER' ? undefined : await loadUserAccess(session.id, 'USER_VIEW');
    const data = await getUserById(id, actor);
    return data ? Response.json({ success: true, data }) : userError(404);
  } catch (error) { return userError(error); }
}

export async function PUT(request: Request, { params }: Context) {
  const session = await getSession();
  if (!session) return userError(401);
  try {
    const data = await updateUser(session.id, (await params).id, updateUserSchema.parse(await request.json()));
    return Response.json({ success: true, data });
  } catch (error) { return userError(error); }
}

export async function DELETE(_: Request, { params }: Context) {
  const session = await getSession();
  if (!session) return userError(401);
  try {
    await deleteUser(session.id, (await params).id);
    return Response.json({ success: true });
  } catch (error) { return userError(error); }
}
