'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

type Row = {
  id: string; stage: 'ADMIN' | 'KNOWING' | 'APPROVER'; createdAt: string; totalDays: number;
  user: { name: string; workUnit: string | null };
  knowingSigner: { name: string } | null; approverSigner: { name: string } | null;
  lastAction: { actorName: string; action: string; createdAt: string } | null;
};
type Action = 'RESET' | 'FINISH' | 'STOP';

const STAGE = { ADMIN: 'Menunggu admin', KNOWING: 'Menunggu Mengetahui', APPROVER: 'Menunggu Menyetujui' } as const;
const CONFIRM: Record<Action, string> = {
  RESET: 'Kembalikan ke admin? Penanda tangan dipilih ulang.',
  FINISH: 'Selesaikan pengajuan? Kuota cuti akan terpotong.',
  STOP: 'Hentikan tracking? Pengajuan menjadi Ditolak.',
};

/** Menu superadmin untuk memperbaiki atau menghentikan tracking persetujuan yang tersangkut. */
export default function AdminTrackingPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    fetch('/api/admin/tracking').then(res => res.json())
      .then(json => json.success ? setRows(json.data) : setMessage(json.message || 'Gagal memuat'))
      .catch(() => setMessage('Gagal memuat'));
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (row: Row, action: Action) => {
    if (!window.confirm(`${row.user.name}: ${CONFIRM[action]}`)) return;
    const note = action === 'STOP' ? window.prompt('Alasan (opsional):') ?? undefined : undefined;
    setBusy(row.id);
    const json = await fetch('/api/admin/tracking', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: row.id, action, note }),
    }).then(res => res.json()).catch(() => ({ success: false, message: 'Gagal' }));
    setBusy('');
    setMessage(json.success ? '' : json.message);
    load();
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Perbaiki Tracking Cuti</h1>
        <p className="text-xs text-slate-500">Pengajuan yang masih berjalan. Kembalikan ke admin, selesaikan, atau hentikan.</p>
      </div>
      {message && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{message}</p>}
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr><th className="p-3">Pemohon</th><th className="p-3">Posisi</th><th className="p-3">Mengetahui</th><th className="p-3">Menyetujui</th><th className="p-3">Terakhir</th><th className="p-3 text-right">Aksi</th></tr>
          </thead>
          <tbody>
            {!rows && <tr><td colSpan={6} className="p-4 text-slate-500">Memuat…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={6} className="p-4 text-slate-500">Tidak ada pengajuan yang berjalan.</td></tr>}
            {rows?.map(row => (
              <tr key={row.id} className="border-t border-slate-100">
                <td className="p-3"><p className="font-semibold text-slate-900">{row.user.name}</p><p className="text-slate-500">{row.user.workUnit ?? '—'} · {row.totalDays} hari</p></td>
                <td className="p-3 font-semibold text-amber-700">{STAGE[row.stage]}</td>
                <td className="p-3">{row.knowingSigner?.name ?? '—'}</td>
                <td className="p-3">{row.approverSigner?.name ?? '—'}</td>
                <td className="p-3 text-slate-500">{row.lastAction ? `${row.lastAction.actorName}, ${new Date(row.lastAction.createdAt).toLocaleDateString('id-ID')}` : '—'}</td>
                <td className="p-3">
                  <div className="flex justify-end gap-1.5">
                    {row.stage !== 'ADMIN' && <Button size="sm" variant="outline" disabled={busy === row.id} onClick={() => run(row, 'RESET')}>Ke admin</Button>}
                    <Button size="sm" disabled={busy === row.id} onClick={() => run(row, 'FINISH')}>Selesaikan</Button>
                    <Button size="sm" variant="danger" disabled={busy === row.id} onClick={() => run(row, 'STOP')}>Hentikan</Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
