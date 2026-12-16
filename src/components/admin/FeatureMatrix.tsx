'use client';

import React, { useMemo, useState } from 'react';
import { Check, Loader2, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FEATURE_ACTIONS, allowsAction, collapseGrants, expandGrants, type FeatureAction } from '@/lib/features';

interface FeatureDef {
  key: string;
  label: string;
  description: string;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  nip: string | null;
  workUnit: string | null;
  features: string[];
}

const actionLabel: Record<FeatureAction, string> = { CREATE: 'Tambah', READ: 'Lihat', UPDATE: 'Ubah', DELETE: 'Hapus' };

export function FeatureMatrix({ users, features, canManage }: { users: UserRow[]; features: FeatureDef[]; canManage: boolean }) {
  const [rows, setRows] = useState(users);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [bulkGrant, setBulkGrant] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const grants = useMemo(
    () => features.flatMap((f) => FEATURE_ACTIONS.map((action) => ({ key: `${f.key}_${action}`, module: f.key, moduleLabel: f.label, action }))),
    [features]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((u) => {
      if (q && ![u.name, u.email, u.nip ?? '', u.workUnit ?? ''].some((v) => v.toLowerCase().includes(q))) return false;
      if (filter === 'all') return true;
      const [module, action] = filter.split(':') as [string, FeatureAction];
      const on = allowsAction(u.features, module, action);
      return on;
    });
  }, [rows, query, filter]);

  const allSelected = filtered.length > 0 && filtered.every((u) => selected.has(u.id));

  const toggleSelectAll = () =>
    setSelected(allSelected ? new Set() : new Set(filtered.map((u) => u.id)));

  const toggleSelect = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const persist = async (userId: string, next: string[]) => {
    const prev = rows.find((r) => r.id === userId)?.features ?? [];
    setError(null);
    setBusy(userId);
    setRows((rs) => rs.map((r) => (r.id === userId ? { ...r, features: expandGrants(next) } : r)));
    try {
      const res = await fetch(`/api/users/${userId}/features`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ features: next }),
      });
      const r = await res.json();
      if (!res.ok || !r.success) throw new Error(r.message || 'Gagal menyimpan');
      setRows((rs) => rs.map((r2) => (r2.id === userId ? { ...r2, features: expandGrants(r.data.features) } : r2)));
    } catch (e) {
      setRows((rs) => rs.map((r) => (r.id === userId ? { ...r, features: prev } : r)));
      setError(e instanceof Error ? e.message : 'Gagal menyimpan');
    } finally {
      setBusy(null);
    }
  };

  const toggle = (u: UserRow, module: string, action: FeatureAction) => {
    const grant = `${module}_${action}`;
    const on = allowsAction(u.features, module, action);
    const next = on ? u.features.filter((g) => g !== grant) : [...u.features, grant];
    return persist(u.id, collapseGrants(next));
  };

  const applyBulk = async (enable: boolean) => {
    if (!bulkGrant || selected.size === 0) return;
    setBulkBusy(true);
    const [module, action] = bulkGrant.split(':') as [string, FeatureAction];
    const targets = rows.filter((u) => selected.has(u.id));
    for (const u of targets) {
      const on = allowsAction(u.features, module, action);
      if (on === enable) continue;
      const grant = `${module}_${action}`;
      const next = enable ? [...u.features, grant] : u.features.filter((g) => g !== grant);
      await persist(u.id, collapseGrants(next));
    }
    setBulkBusy(false);
  };

  const busyState = busy !== null || bulkBusy;
  const groups = features.map((f) => ({ ...f, grants: FEATURE_ACTIONS.map((action) => `${f.key}_${action}`) }));

  return (
    <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm shadow-slate-100 overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-100 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama, email, NIP, unit..."
              className="w-full h-10 pl-9 pr-3 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Filter akses"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="h-10 px-3 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">Semua akses</option>
              {features.map((f) => (
                <optgroup key={f.key} label={f.label}>
                  {FEATURE_ACTIONS.map((action) => (
                    <option key={action} value={`${f.key}:${action}`}>Punya {f.label} - {actionLabel[action]}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            <p className="text-xs text-slate-500 whitespace-nowrap">{filtered.length} user</p>
          </div>
        </div>

        {canManage && selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-indigo-50 border border-indigo-100">
            <span className="text-xs font-semibold text-indigo-700">{selected.size} dipilih</span>
            <select
              aria-label="Akses untuk pengguna terpilih"
              value={bulkGrant}
              disabled={busyState}
              onChange={(e) => setBulkGrant(e.target.value)}
              className="h-8 px-2 text-xs rounded border border-indigo-200 bg-white"
            >
              <option value="">Pilih akses</option>
              {grants.map((g) => (
                <option key={g.key} value={`${g.module}:${g.action}`}>{g.moduleLabel} - {actionLabel[g.action]}</option>
              ))}
            </select>
            <button type="button" disabled={busyState || !bulkGrant} onClick={() => applyBulk(true)} className="h-8 px-3 text-xs font-semibold rounded bg-indigo-600 text-white disabled:opacity-50">Aktifkan</button>
            <button type="button" disabled={busyState || !bulkGrant} onClick={() => applyBulk(false)} className="h-8 px-3 text-xs font-semibold rounded border border-indigo-300 text-indigo-700 bg-white disabled:opacity-50">Nonaktifkan</button>
            <button type="button" onClick={() => setSelected(new Set())} className="h-8 px-2 text-xs text-indigo-700">Batal</button>
            {bulkBusy && <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />}
          </div>
        )}
      </div>

      {error && (
        <div className="mx-6 mt-4 p-3 rounded-lg border bg-rose-50 border-rose-200 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-600">
          <thead className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider border-b border-slate-200">
            <tr>
              {canManage && (
                <th className="px-4 py-3 w-10">
                  <input type="checkbox" aria-label="Pilih semua" checked={allSelected} onChange={toggleSelectAll} className="rounded border-slate-300" />
                </th>
              )}
              <th className="px-6 py-3">User</th>
              <th className="px-6 py-3">Unit Kerja</th>
              {groups.map((f) => (
                <th key={f.key} colSpan={FEATURE_ACTIONS.length} className="px-4 py-2 text-center border-l border-slate-200" title={f.description}>
                  {f.label}
                </th>
              ))}
              <th className="px-4 py-3 w-10" />
            </tr>
            <tr className="bg-slate-50/80 text-slate-400">
              {canManage && <th className="px-4" />}
              <th className="px-6" />
              <th className="px-6" />
              {groups.map((f) =>
                FEATURE_ACTIONS.map((action) => (
                  <th key={`${f.key}_${action}`} className="px-2 py-1 text-center text-[10px] font-semibold border-l border-slate-200">
                    {actionLabel[action]}
                  </th>
                ))
              )}
              <th className="px-4" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={FEATURE_ACTIONS.length * features.length + (canManage ? 4 : 3)} className="px-6 py-10 text-center text-slate-400">
                  Tidak ada user.
                </td>
              </tr>
            ) : (
              filtered.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/80">
                  {canManage && (
                    <td className="px-4 py-3.5">
                      <input type="checkbox" aria-label={`Pilih ${u.name}`} checked={selected.has(u.id)} onChange={() => toggleSelect(u.id)} className="rounded border-slate-300" />
                    </td>
                  )}
                  <td className="px-6 py-3.5">
                    <p className="font-semibold text-slate-900">{u.name}</p>
                    <p className="text-[11px] text-slate-400">{u.email}</p>
                  </td>
                  <td className="px-6 py-3.5 text-slate-500">{u.workUnit || '-'}</td>
                  {groups.map((f) =>
                    FEATURE_ACTIONS.map((action) => {
                      const on = allowsAction(u.features, f.key, action);
                      return (
                        <td key={`${f.key}_${action}`} className="px-2 py-3.5 text-center border-l border-slate-100">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={on}
                            aria-label={`${f.label} ${actionLabel[action]} untuk ${u.name}`}
                            disabled={!canManage || busy === u.id || bulkBusy}
                            onClick={() => toggle(u, f.key, action)}
                            className={cn(
                              'relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:opacity-50',
                              on ? 'bg-indigo-600' : 'bg-slate-300'
                            )}
                          >
                            <span
                              className={cn(
                                'inline-flex h-4 w-4 items-center justify-center rounded-full bg-white shadow transition-transform',
                                on ? 'translate-x-4' : 'translate-x-0.5'
                              )}
                            >
                              {on && <Check className="w-2.5 h-2.5 text-indigo-600" />}
                            </span>
                          </button>
                        </td>
                      );
                    })
                  )}
                  <td className="px-4 py-3.5">
                    {busy === u.id && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
