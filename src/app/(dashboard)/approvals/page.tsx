'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, ClipboardCheck, Eye, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';

type Todo = {
  id: string;
  stage: 'ADMIN' | 'KNOWING' | 'APPROVER';
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
  createdAt: string;
  user: { name: string; nip: string | null; position: string | null; workUnit: string | null };
  requestTypes: { leaveType: { name: string } }[];
};
type Result = { id: string; ok: boolean; message?: string };

const ROLE_LABEL = { ADMIN: 'Admin', KNOWING: 'Mengetahui', APPROVER: 'Menyetujui' } as const;
const detailHref = (row: { id: string; stage: string }) => (row.stage === 'ADMIN' ? `/admin/leave-requests/${row.id}` : `/leave-requests/${row.id}`);
const day = (value: string) => new Date(value).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** To do persetujuan cuti: semua giliran akun ini (admin satker / Mengetahui / Menyetujui), bisa diputuskan sekaligus. */
export default function ApprovalsTodoPage() {
  const [rows, setRows] = useState<Todo[] | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [note, setNote] = useState('');
  const [failed, setFailed] = useState<Result[]>([]);
  const [message, setMessage] = useState('');

  const load = useCallback(() => {
    fetch('/api/leave-approvals')
      .then(res => res.json())
      .then(json => {
        if (!json.success) { setError(json.message ?? 'Gagal memuat'); return; }
        setRows(json.data);
        setSelected(current => current.filter(id => json.data.some((row: Todo) => row.id === id)));
      })
      .catch(() => setError('Gagal memuat'));
  }, []);
  useEffect(load, [load]);

  const submit = async (ids: string[], approve: boolean) => {
    if (!ids.length) return;
    setBusy(true); setFailed([]); setMessage('');
    try {
      const res = await fetch('/api/leave-approvals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, approve, note: approve ? null : note }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message ?? 'Gagal memproses');
      const results: Result[] = json.results;
      const done = results.filter(r => r.ok).length;
      setFailed(results.filter(r => !r.ok));
      setMessage(`${done} pengajuan ${approve ? 'disetujui' : 'ditolak'}${done < results.length ? `, ${results.length - done} gagal` : ''}.`);
      setRejectOpen(false); setNote('');
      load();
      window.dispatchEvent(new Event('approvals:changed'));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Gagal memproses');
    } finally {
      setBusy(false);
    }
  };

  const allChecked = !!rows?.length && selected.length === rows.length;
  const toggle = (id: string) => setSelected(current => current.includes(id) ? current.filter(v => v !== id) : [...current, id]);
  const nameOf = (id: string) => rows?.find(r => r.id === id)?.user.name ?? id.slice(0, 8);

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white"><ClipboardCheck className="h-5 w-5" /></span>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">To Do Persetujuan</h1>
          <p className="mt-0.5 text-xs text-slate-500">Pengajuan cuti yang menunggu keputusan Anda sebagai Admin, Mengetahui, atau Menyetujui.</p>
        </div>
      </div>

      {message && (
        <div role="status" className={`rounded-lg border p-3 text-xs font-medium ${failed.length ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {message}
          {failed.length > 0 && <ul className="mt-1 list-disc pl-5">{failed.map(f => <li key={f.id}>{nameOf(f.id)}: {f.message}</li>)}</ul>}
        </div>
      )}

      {!rows ? (
        <p className="flex items-center gap-2 text-xs text-slate-500">{error || <><Loader2 className="h-4 w-4 animate-spin" /> Memuat…</>}</p>
      ) : rows.length === 0 ? (
        <Card className="p-10 text-center text-sm text-slate-500">Tidak ada pengajuan yang menunggu keputusan Anda.</Card>
      ) : (
        <div className="space-y-3">
          {/* Toolbar aksi massal */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input type="checkbox" checked={allChecked} onChange={() => setSelected(allChecked ? [] : rows.map(r => r.id))}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
              Pilih semua
              <span className="font-normal text-slate-500">· {selected.length} dari {rows.length} dipilih</span>
            </label>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={busy || !selected.length} onClick={() => setRejectOpen(true)} className="border-rose-300 text-rose-700 hover:bg-rose-50">
                <X className="h-4 w-4" /> Tolak{selected.length ? ` (${selected.length})` : ''}
              </Button>
              <Button type="button" size="sm" disabled={busy || !selected.length} onClick={() => submit(selected, true)}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Setujui{selected.length ? ` (${selected.length})` : ''}
              </Button>
            </div>
          </div>

          <Card className="overflow-hidden p-0">
            {/* Desktop & tablet: tabel */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs text-slate-600">
                <thead className="border-b border-slate-200 bg-slate-100/70 font-semibold uppercase tracking-wider text-slate-700">
                  <tr>
                    <th className="w-10 px-3 py-3.5"><span className="sr-only">Pilih</span></th>
                    <th className="px-3 py-3.5">Pemohon</th>
                    <th className="px-3 py-3.5">Jenis Cuti</th>
                    <th className="px-3 py-3.5">Periode</th>
                    <th className="px-3 py-3.5 text-right">Durasi</th>
                    <th className="px-3 py-3.5">Peran</th>
                    <th className="px-3 py-3.5 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {rows.map(row => (
                    <tr key={row.id} className={selected.includes(row.id) ? 'bg-indigo-50/60' : 'hover:bg-slate-50/80'}>
                      <td className="px-3 py-4">
                        <input type="checkbox" checked={selected.includes(row.id)} onChange={() => toggle(row.id)} aria-label={`Pilih ${row.user.name}`}
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                      </td>
                      <td className="px-3 py-4">
                        <span className="block font-bold text-slate-900" title={`Alasan: ${row.reason}`}>{row.user.name}</span>
                        <span className="block text-[11px] text-slate-500">{[row.user.nip, row.user.workUnit].filter(Boolean).join(' · ') || '—'}</span>
                      </td>
                      <td className="px-3 py-4">
                        <div className="flex flex-wrap gap-1">
                          {[...new Set(row.requestTypes.map(t => t.leaveType.name))].map(name => (
                            <span key={name} className="whitespace-nowrap rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800">{name}</span>
                          ))}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-4 font-medium text-slate-800">{day(row.startDate)} – {day(row.endDate)}</td>
                      <td className="whitespace-nowrap px-3 py-4 text-right font-bold text-slate-900">{row.totalDays} hari</td>
                      <td className="px-3 py-4">
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">{ROLE_LABEL[row.stage]}</span>
                      </td>
                      <td className="px-3 py-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <Link href={detailHref(row)} title="Lihat detail & tracking" className="rounded-lg p-1.5 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600"><Eye className="h-4 w-4" /></Link>
                          <button type="button" disabled={busy} onClick={() => submit([row.id], true)} title="Setujui" aria-label={`Setujui ${row.user.name}`}
                            className="rounded-lg bg-emerald-600 p-1.5 text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50">
                            <Check className="h-4 w-4" />
                          </button>
                          <button type="button" disabled={busy} onClick={() => { setSelected([row.id]); setRejectOpen(true); }} title="Tolak" aria-label={`Tolak ${row.user.name}`}
                            className="rounded-lg bg-rose-600 p-1.5 text-white shadow-sm hover:bg-rose-700 disabled:opacity-50">
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile: kartu ringkas */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {rows.map(row => (
                <li key={row.id} className={`flex gap-3 p-4 ${selected.includes(row.id) ? 'bg-indigo-50/60' : ''}`}>
                  <input type="checkbox" checked={selected.includes(row.id)} onChange={() => toggle(row.id)} aria-label={`Pilih ${row.user.name}`}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900">{row.user.name}</p>
                      <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">{ROLE_LABEL[row.stage]}</span>
                    </div>
                    <p className="text-xs text-slate-700">
                      {[...new Set(row.requestTypes.map(t => t.leaveType.name))].join(', ')} · <strong>{row.totalDays} hari</strong>
                    </p>
                    <p className="text-[11px] text-slate-500">{day(row.startDate)} – {day(row.endDate)}</p>
                    <div className="flex items-center gap-2 pt-1">
                      <Button type="button" size="sm" disabled={busy} onClick={() => submit([row.id], true)}><Check className="h-4 w-4" /> Setujui</Button>
                      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => { setSelected([row.id]); setRejectOpen(true); }} className="border-rose-300 text-rose-700">
                        <X className="h-4 w-4" /> Tolak
                      </Button>
                      <Link href={detailHref(row)} className="ml-auto text-xs font-semibold text-indigo-700">Detail</Link>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      <Modal isOpen={rejectOpen} onClose={() => !busy && setRejectOpen(false)} title={`Tolak ${selected.length} pengajuan`} description="Alasan dikirim ke semua pengajuan yang dipilih.">
        <div className="space-y-3">
          <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={1000} placeholder="Alasan penolakan (wajib)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRejectOpen(false)} disabled={busy}>Batal</Button>
            <Button type="button" variant="danger" disabled={busy || !note.trim()} onClick={() => submit(selected, false)}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />} Tolak
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
