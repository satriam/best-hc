import { getSession } from '@/lib/auth';
import { assertPermission, getUserOptions } from '@/services/user.service';
import { userError } from '../response';

export async function GET() {
  const session = await getSession();
  if (!session) return userError(401);
  try {
    if (session.role === 'ADMIN') assertPermission(session, 'SPKL_VIEW');
    return Response.json({ success: true, data: await getUserOptions(session) });
  } catch (error) { return userError(error); }
}
