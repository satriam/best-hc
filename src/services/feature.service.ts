import { adminHome, scopedPermission, unitFilter, type AdminActor, type AdminPermission } from '@/lib/admin-permissions';
import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { FEATURE_KEYS, FeatureKey, FeatureAction, hasFeature, expandGrants, validGrants, allowsAction } from '@/lib/features';

/** Fitur user dari DB (bukan dari JWT) supaya perubahan admin langsung berlaku. */
export async function getUserFeatures(userId: string): Promise<FeatureKey[]> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { features: true, role: true } });
  if (!user) return [];
  if (user.role === 'SUPERADMIN') return [...FEATURE_KEYS];
  return FEATURE_KEYS.filter(key => user.features.includes(key) || expandGrants(user.features).some(grant => grant.startsWith(`${key}_`)));
}

export async function listUserFeatures(actor: AdminActor) {
  const users = await prisma.user.findMany({
    where: { deletedAt: null, role: 'USER', ...unitFilter(actor, 'MASTER_VIEW') },
    select: { id: true, name: true, email: true, nip: true, workUnit: true, features: true },
    orderBy: { name: 'asc' },
  });
  return users.map((u) => ({ ...u, features: expandGrants(u.features) }));
}

export async function setUserFeatures(userId: string, features: string[]) {
  const clean = Array.from(new Set(features.filter(key => validGrants.includes(key))));
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) throw new Error('User tidak ditemukan');
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { features: clean },
    select: { id: true, features: true },
  });
  return updated;
}

/** Guard halaman: redirect ke /dashboard bila user tidak punya fitur. */
export async function requireFeaturePage(key: FeatureKey) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.role === 'SUPERADMIN') return session;
  if (session.role === 'ADMIN') {
    if (scopedPermission(session, `${key}_VIEW` as AdminPermission)) return session;
    redirect(adminHome(session));
  }
  const features = await getUserFeatures(session.id);
  if (!hasFeature({ role: session.role, features }, key)) redirect('/dashboard');
  return session;
}

/** Guard API: kembalikan response 403 bila user tidak punya fitur, atau null bila boleh. */
export async function featureForbidden(
  session: { id: string; role: string; features?: readonly string[] | null },
  key: FeatureKey,
  action: FeatureAction | readonly FeatureAction[]
): Promise<NextResponse | null> {
  if (session.role === 'SUPERADMIN') return null;
  const actions = typeof action === 'string' ? [action] : action;
  if (session.role === 'USER' && actions.some(a => allowsAction(session.features ?? [], key, a))) return null;
  return NextResponse.json(
    { success: false, message: 'Fitur ini tidak diaktifkan untuk akun Anda' },
    { status: 403 }
  );
}
