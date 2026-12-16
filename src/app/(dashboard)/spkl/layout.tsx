import React from 'react';
import { getSession } from '@/lib/auth';
import { scopedPermission } from '@/lib/admin-permissions';
import { notFound } from 'next/navigation';
import { SpklAccessProvider } from '@/components/spkl/SpklAccess';
import { requireFeaturePage } from '@/services/feature.service';

export default async function SpklFeatureLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (session?.role === 'ADMIN') {
    if (!scopedPermission(session, 'SPKL_VIEW')) notFound();
  } else await requireFeaturePage('SPKL');
  if (!session) notFound();
  const decide = scopedPermission(session, 'SPKL_MANAGE');
  return <SpklAccessProvider value={{ write: session.role === 'USER' || decide, decide, id: session.id }}>{children}</SpklAccessProvider>;
}
