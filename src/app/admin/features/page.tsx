import { scopedPermission } from '@/lib/admin-permissions';
import { getSession } from '@/lib/auth';
import { notFound } from 'next/navigation';
import React from 'react';
import { listUserFeatures } from '@/services/feature.service';
import { FEATURES } from '@/lib/features';
import { FeatureMatrix } from '@/components/admin/FeatureMatrix';

export const dynamic = 'force-dynamic';

export default async function AdminFeaturesPage() {
  const session = await getSession();
  if (!session || !scopedPermission(session, 'MASTER_VIEW')) notFound();
  const users = await listUserFeatures(session);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Akses Fitur</h1>
        <p className="text-xs text-slate-500 mt-1">
          Lihat akses pengguna dalam cakupan satuan kerja Anda. Pilih pengguna untuk mengatur fitur sekaligus.
        </p>
      </div>
      <FeatureMatrix
        users={users}
        canManage={scopedPermission(session, 'MASTER_UPDATE')}
        features={FEATURES.map(({ key, label, description }) => ({ key, label, description }))}
      />
    </div>
  );
}
