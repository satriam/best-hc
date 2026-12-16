'use client';

import React, { useEffect, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { apiErrorMessage } from '@/components/spkl/spkl-ui';
import { UserMultiSelect } from '@/components/spkl/UserMultiSelect';
import type { UserOption } from '@/components/spkl/types';

type LibrarySigner = {
  id: string; role: string; name: string; nip: string | null; position: string | null; workUnit: string | null;
  linkedUsers: { name: string; workUnit: string | null }[];
};

/**
 * Tombol "Ambil dari Master" untuk ADMIN: pilih penanda tangan dari master SUPERADMIN
 * lalu hubungkan user satker sendiri (tanpa baris baru). Tidak tampil untuk SUPERADMIN /
 * admin tanpa izin Tambah.
 */
export function SignerLibraryButton({ endpoint, roleLabels, onDone }: {
  endpoint: string;
  roleLabels: Record<string, string>;
  onDone: (message: string) => void;
}) {
  const [allowed, setAllowed] = useState(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<LibrarySigner[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [userIds, setUserIds] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [response, userResponse] = await Promise.all([fetch(endpoint), fetch('/api/cuti-signers/user-options')]);
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(apiErrorMessage(json, 'Gagal memuat master penanda tangan'));
      const userJson = await userResponse.json();
      setRows(json.data);
      setUsers(userResponse.ok && Array.isArray(userJson.data) ? userJson.data : []);
      setAllowed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat master penanda tangan');
    } finally {
      setLoading(false);
    }
  };

  // Cek izin sekali: endpoint menolak SUPERADMIN dan admin tanpa izin Tambah.
  useEffect(() => {
    fetch(endpoint).then(response => setAllowed(response.ok)).catch(() => setAllowed(false));
  }, [endpoint]);

  if (!allowed) return null;

  const openModal = () => {
    setSelected([]);
    setUserIds([]);
    setSearch('');
    setOpen(true);
    void load();
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selected, userIds }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(apiErrorMessage(json, 'Gagal mengambil penanda tangan'));
      setOpen(false);
      onDone(json.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengambil penanda tangan');
    } finally {
      setSaving(false);
    }
  };

  const keyword = search.trim().toLowerCase();
  const visible = keyword
    ? rows.filter(row => [row.name, row.nip, row.position, row.workUnit].some(value => value?.toLowerCase().includes(keyword)))
    : rows;
  const toggle = (id: string) => setSelected(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);

  return (
    <>
      <Button variant="outline" size="sm" onClick={openModal}>
        <Download className="w-3.5 h-3.5" /> Ambil dari Master
      </Button>
      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Ambil dari Master Penanda Tangan"
        description="Pilih penanda tangan dan user satker Anda. Tidak ada baris baru: user dihubungkan ke data master yang sudah ada."
        maxWidth="xl"
      >
        <div className="space-y-3">
          {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">{error}</div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="text-xs font-semibold text-slate-700">
              <label htmlFor="library-users">Hubungkan ke user</label>
              <div className="mt-1.5">
                <UserMultiSelect inputId="library-users" users={users} value={userIds} onChange={setUserIds} placeholder="Cari user satker Anda…" />
              </div>
            </div>
            <label className="block text-xs font-semibold text-slate-700">
              Cari
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Nama, NIP, jabatan, satker…" className="mt-1.5 w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            </label>
          </div>

          {loading ? (
            <div className="py-8 text-center text-xs text-slate-500">
              <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Memuat...</span>
            </div>
          ) : visible.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">Tidak ada penanda tangan di master.</div>
          ) : (
            <div className="max-h-[55vh] overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
              {visible.map(row => (
                <label key={row.id} className={`flex items-center gap-3 p-3 cursor-pointer ${selected.includes(row.id) ? 'bg-indigo-50/50' : 'bg-white'}`}>
                  <input type="checkbox" checked={selected.includes(row.id)} onChange={() => toggle(row.id)} className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-bold text-slate-900 truncate">{row.name}</span>
                    <span className="block text-[10px] text-slate-500 truncate">
                      {row.nip ? `NIP ${row.nip} · ` : ''}{row.position || 'Jabatan belum diisi'}{row.workUnit ? ` · ${row.workUnit}` : ''}
                    </span>
                    {row.linkedUsers.length > 0 && (
                      <span className="block text-[10px] font-semibold text-indigo-700 truncate">Sudah terhubung: {row.linkedUsers.map(user => user.name).join(', ')}</span>
                    )}
                  </span>
                  <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold border bg-slate-50 text-slate-700 border-slate-200">
                    {roleLabels[row.role] ?? row.role}
                  </span>
                </label>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Batal</Button>
            <Button type="button" onClick={submit} disabled={saving || loading || !selected.length || !userIds.length}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              Hubungkan {selected.length ? `${selected.length} penanda tangan` : ''}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
