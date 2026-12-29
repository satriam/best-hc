'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Clock, X } from 'lucide-react';
import { cn } from '@/lib/utils';

type Stage = 'ADMIN' | 'KNOWING' | 'APPROVER' | 'FINISHED';
type Signer = { id: string; role: 'KNOWING' | 'APPROVER'; name: string; nip: string | null; position: string | null; accountUserId: string | null; manualSign?: boolean };
type Approval = { id: string; step: Stage; action: 'APPROVE' | 'REJECT'; actorName: string; note: string | null; createdAt: string };
export type Tracking = {
  id: string;
  status: 'ON_PROGRESS' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'DONE';
  stage: Stage;
  createdAt: string;
  user: { name: string; workUnit: string | null };
  knowingSigner: Signer | null;
  approverSigner: Signer | null;
  approvals: Approval[];
  canAct: Exclude<Stage, 'FINISHED'> | null;
  /** Penanda tangan otomatis (dari master) sebelum admin meneruskan. */
  planned: { knowing: Signer | null; approver: Signer | null } | null;
};

const ORDER: Stage[] = ['ADMIN', 'KNOWING', 'APPROVER', 'FINISHED'];
const fmt = (value: string) => new Date(value).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Tracking persetujuan cuti (hanya melihat): pengaju → admin → Mengetahui → Menyetujui. Keputusan di halaman To Do. */
export function LeaveTracking({ requestId, onLoaded }: {
  requestId: string;
  onLoaded?: (tracking: Tracking) => void;
}) {
  const [data, setData] = useState<Tracking | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() =>
    fetch(`/api/leave-approvals/${requestId}`)
      .then(async res => ({ ok: res.ok, json: await res.json().catch(() => null) }))
      .then(({ ok, json }) => {
        if (!ok || !json?.success) { setError(json?.message ?? 'Tracking tidak bisa dimuat'); return; }
        setData(json.data);
        onLoaded?.(json.data);
      }), [requestId, onLoaded]);

  useEffect(() => { load(); }, [load]);

  if (!data) return <p className="text-xs text-slate-500">{error || 'Memuat tracking…'}</p>;

  const rejected = data.status === 'REJECTED';
  const cancelled = data.status === 'CANCELLED';
  const entry = (step: Stage) => [...data.approvals].reverse().find(a => a.step === step);
  const steps = [
    { key: 'SUBMIT', title: 'Pengaju', who: data.user.name, time: data.createdAt, note: null as string | null },
    { key: 'ADMIN', title: 'Admin', who: entry('ADMIN')?.actorName ?? 'Admin satker' },
    { key: 'KNOWING', title: 'Mengetahui', who: (k => k ? `${k.name}${k.manualSign ? ' (cetak manual)' : ''}` : 'Belum ada di master')(data.knowingSigner ?? data.planned?.knowing) },
    { key: 'APPROVER', title: 'Menyetujui', who: (data.knowingSigner ?? data.planned?.knowing)?.manualSign ? 'Cetak manual' : (data.approverSigner ?? data.planned?.approver)?.name ?? 'Belum ada di master' },
  ].map(step => {
    if (step.key === 'SUBMIT') return { ...step, state: 'done' as const };
    const log = entry(step.key as Stage);
    const reached = ORDER.indexOf(data.stage) > ORDER.indexOf(step.key as Stage) || data.status === 'DONE';
    const state = log?.action === 'REJECT' ? 'rejected' as const
      : reached ? 'done' as const
      : data.stage === step.key && !rejected && !cancelled ? 'current' as const : 'todo' as const;
    return { ...step, state, time: log?.createdAt, note: log?.note ?? null };
  });
  const where = cancelled ? 'Dibatalkan pengaju' : rejected ? 'Ditolak' : data.status === 'DONE' ? 'Selesai, cuti disetujui'
    : `Menunggu ${steps.find(s => s.state === 'current')?.title ?? ''}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-black uppercase tracking-wider text-indigo-700">Tracking Persetujuan</h3>
        <span className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-bold',
          data.status === 'DONE' ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
            : rejected || cancelled ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-amber-200 bg-amber-50 text-amber-800')}>
          {where}
        </span>
      </div>

      <ol className="grid gap-3 sm:grid-cols-4">
        {steps.map((step, index) => (
          <li key={step.key} className="relative flex gap-3 sm:flex-col sm:gap-2">
            {index < steps.length - 1 && (
              <span aria-hidden className={cn('absolute left-4 top-9 h-[calc(100%-1.5rem)] w-0.5 sm:left-9 sm:top-4 sm:h-0.5 sm:w-[calc(100%-1.5rem)]',
                step.state === 'done' ? 'bg-emerald-400' : 'bg-slate-200')} />
            )}
            <span className={cn('relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold',
              step.state === 'done' && 'border-emerald-500 bg-emerald-500 text-white',
              step.state === 'current' && 'border-amber-400 bg-amber-50 text-amber-700',
              step.state === 'rejected' && 'border-rose-500 bg-rose-500 text-white',
              step.state === 'todo' && 'border-slate-200 bg-white text-slate-400')}>
              {step.state === 'done' ? <Check className="h-4 w-4" /> : step.state === 'rejected' ? <X className="h-4 w-4" /> : step.state === 'current' ? <Clock className="h-4 w-4" /> : index + 1}
            </span>
            <div className="min-w-0 pb-2">
              <p className="text-xs font-bold text-slate-900">{step.title}</p>
              <p className="truncate text-[11px] text-slate-600" title={step.who}>{step.who}</p>
              <p className="text-[10px] text-slate-400">
                {step.state === 'current' ? 'Menunggu…' : step.time ? fmt(step.time) : '—'}
              </p>
              {step.note && <p className="mt-1 rounded bg-slate-50 px-2 py-1 text-[10px] text-slate-600">“{step.note}”</p>}
            </div>
          </li>
        ))}
      </ol>

    </div>
  );
}
