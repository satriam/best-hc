'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';

export const ResetNotificationsButton: React.FC = () => {
  const [busy, setBusy] = useState(false);
  const reset = async () => {
    if (!window.confirm('Hapus SEMUA notifikasi lonceng milik semua akun? Tidak bisa dibatalkan.')) return;
    setBusy(true);
    const res = await fetch('/api/admin/notifications', { method: 'DELETE' }).catch(() => null);
    setBusy(false);
    const json = await res?.json().catch(() => null);
    window.alert(json?.success ? `${json.data.deleted} notifikasi dihapus.` : 'Gagal mereset notifikasi.');
  };
  return <Button variant="outline" size="sm" onClick={reset} disabled={busy}>{busy ? 'Menghapus...' : 'Reset notifikasi'}</Button>;
};
