import React from 'react';
import { redirect } from 'next/navigation';
import { getSession, getImpersonation } from '@/lib/auth';
import { AppLayout } from '@/components/layout/AppLayout';
import { getUserFeatures } from '@/services/feature.service';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();

  if (!session) {
    redirect('/login');
  }

  const features = session.role === 'USER' ? await getUserFeatures(session.id) : undefined;
  const impersonation = await getImpersonation();

  return (
    <AppLayout user={session} features={features} impersonatedBy={impersonation?.adminName}>
      {children}
    </AppLayout>
  );
}
