import { getSession } from '@/lib/auth';
import { scopedPermission } from '@/lib/admin-permissions';
import { signerPicker } from '@/services/signer-scope';

export async function GET() {
  const actor = await getSession();
  if (!actor || !scopedPermission(actor, 'SIGNER_VIEW')) return Response.json({ success: false }, { status: actor ? 403 : 401 });
  return Response.json({ success: true, data: await signerPicker(actor) });
}
