'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import { UserPlus, Edit, Trash2, Key, LogIn } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Role } from '@prisma/client';
import { EmployeeImport } from '@/components/admin/EmployeeImport';
import { QuotaResetFields } from '@/components/admin/QuotaResetFields';
import { WorkScheduleFields } from '@/components/admin/WorkScheduleFields';

import { ADMIN_PERMISSIONS, hasAdminPermission } from '@/lib/admin-permissions';
import { KeyRound, ShieldCheck } from 'lucide-react';

const PERMISSION_MODULES = [
  { key: 'USER', label: 'Pegawai', description: 'Lihat dan kelola data pegawai.' },
  { key: 'CUTI', label: 'Cuti', description: 'Lihat dan proses pengajuan cuti.' },
  { key: 'SPKL', label: 'Surat perintah kerja lembur', description: 'Lihat dan kelola SPKL.' },
  { key: 'LAPORAN', label: 'Laporan', description: 'Lihat dan unduh laporan.' },
  { key: 'SIGNER', label: 'Penanda tangan', description: 'Lihat dan atur penanda tangan.' },
  { key: 'MASTER', label: 'Data induk', description: 'Lihat dan atur data induk.' },
  { key: 'KUOTA', label: 'Kuota cuti', description: 'Lihat dan atur kuota cuti.' },
] as const;

const ACTION_LABELS: Record<string, string> = { VIEW: 'Lihat', CREATE: 'Tambah', UPDATE: 'Ubah', DELETE: 'Hapus' };

interface UserItem {
  satkerScope?: string[];
  adminPermissions?: string[];
  id: string;
  nip?: string;
  position?: string;
  workUnit?: string;
  name: string;
  email: string;
  role: Role;
  gender: 'MALE' | 'FEMALE';
  joinDate?: string | null;
  quotaResetMonth?: number;
  quotaResetDay?: number;
  workType?: 'NON_SHIFT' | 'SHIFT';
  rosterPattern?: string | null;
  rosterStartDate?: string | null;
  totalQuota: number;
  usedQuota: number;
  remainingQuota: number;
  createdAt: string;
}

/** Ambil pesan error yang aman dari nilai `unknown` (catch tanpa `any`). */
function toErrorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Terjadi kesalahan. Coba lagi.';
}

function expandPermissions(adminPermissions: string[]) {
  return ADMIN_PERMISSIONS.filter(key => !key.endsWith('_MANAGE') && hasAdminPermission({ role: 'ADMIN', adminPermissions }, key));
}

export default function AdminUsersPage() {
  const router = useRouter();
  const accessDialog = React.useRef<HTMLDialogElement>(null);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loaded, setLoaded] = useState<{ query: object; token: number }>();
  const [query, setQuery] = useState({ q: '', role: '', unit: '', page: '1' });
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [listError, setListError] = useState('');
  const [impersonating, setImpersonating] = useState<string | null>(null);
  const [access, setAccess] = useState<{ superadmin: boolean; units: string[]; create: boolean; update: boolean; delete: boolean }>({ superadmin: false, units: [], create: false, update: false, delete: false });
  const [assigningUser, setAssigningUser] = useState<UserItem | null>(null);
  const [assignment, setAssignment] = useState<{ satkerScope: string[]; adminPermissions: string[] }>({ satkerScope: [], adminPermissions: [] });

  useEffect(() => {
    const dialog = accessDialog.current;
    if (!assigningUser || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [assigningUser]);

  // Modal States
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [resettingUser, setResettingUser] = useState<UserItem | null>(null);
  const [impersonateTarget, setImpersonateTarget] = useState<UserItem | null>(null);

  // Form Inputs
  const [formData, setFormData] = useState({
    nip: '',
    position: '',
    workUnit: '',
    name: '',
    email: '',
    password: '',
    role: 'USER' as Role,
    gender: 'MALE' as 'MALE' | 'FEMALE',
    totalQuota: 12,
    joinDate: '',
    quotaResetMonth: 1,
    quotaResetDay: 1,
    workType: 'NON_SHIFT' as 'NON_SHIFT' | 'SHIFT',
    rosterPattern: '',
    rosterStartDate: '',
  });

  const [newPassword, setNewPassword] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const loading = loaded?.query !== query || loaded?.token !== reloadToken;
  const reload = useCallback(() => setReloadToken((token) => token + 1), []);

  // Muat daftar user; setState hanya terjadi di callback async (pola yang sama
  // dengan halaman daftar SPKL) agar tidak memicu cascading render.
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: query.page });
    if (query.q) params.set('q', query.q);
    if (query.role) params.set('role', query.role);
    if (query.unit) params.set('unit', query.unit);
    const controller = new AbortController();

    fetch(`/api/users?${params}`, { signal: controller.signal })
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success) { setListError(''); setUsers(json.data); setPagination(json.pagination); setAccess(json.access); }
        else { setUsers([]); setAccess({ superadmin: false, units: [], create: false, update: false, delete: false }); setListError(json.message); }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setUsers([]);
        setAccess({ superadmin: false, units: [], create: false, update: false, delete: false });
        setListError(toErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoaded({ query, token: reloadToken });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadToken, query]);

  const openCreateModal = () => {
    setFormData({
      nip: '',
      position: '',
      // Admin dengan satu satker: terisi otomatis.
      workUnit: !access.superadmin && access.units.length === 1 ? access.units[0] : '',
      name: '',
      email: '',
      password: '',
      role: 'USER',
      gender: 'MALE',
      totalQuota: 12,
      joinDate: '',
      quotaResetMonth: 1,
      quotaResetDay: 1,
      workType: 'NON_SHIFT',
      rosterPattern: '',
      rosterStartDate: '',
    });
    setSubmitError(null);
    setIsCreateOpen(true);
  };

  const openEditModal = (u: UserItem) => {
    setEditingUser(u);
    setFormData({
      nip: u.nip && u.nip !== '-' ? u.nip : '',
      position: u.position && u.position !== '-' ? u.position : '',
      workUnit: u.workUnit && u.workUnit !== '-' ? u.workUnit : '',
      name: u.name,
      email: u.email,
      password: '',
      role: u.role,
      gender: u.gender || 'MALE',
      totalQuota: u.totalQuota,
      joinDate: u.joinDate ?? '',
      quotaResetMonth: u.quotaResetMonth ?? 1,
      quotaResetDay: u.quotaResetDay ?? 1,
      workType: u.workType ?? 'NON_SHIFT',
      rosterPattern: u.rosterPattern ?? '',
      rosterStartDate: u.rosterStartDate ?? '',
    });
    setSubmitError(null);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Gagal menambahkan user');
      }

      setIsCreateOpen(false);
      reload();
    } catch (err) {
      setSubmitError(toErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSubmitError(null);
    setSubmitting(true);

    try {
      const res = await fetch(`/api/users/${editingUser.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Gagal mengedit user');
      }

      setEditingUser(null);
      reload();
    } catch (err) {
      setSubmitError(toErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resettingUser) return;
    setSubmitError(null);
    setSubmitting(true);

    try {
      const res = await fetch(`/api/users/${resettingUser.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: newPassword }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Gagal reset password');
      }

      setResettingUser(null);
      setNewPassword('');
      alert('Password berhasil diperbarui');
    } catch (err) {
      setSubmitError(toErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteUser = async (id: string, name: string) => {
    if (!confirm(`Apakah Anda yakin ingin menghapus user "${name}" beserta seluruh data pengajuan cutinya?`)) return;

    try {
      const res = await fetch(`/api/users/${id}`, {
        method: 'DELETE',
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Gagal menghapus user');
      }

      reload();
    } catch (err) {
      alert(toErrorMessage(err));
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningUser) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/users/${assigningUser.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          satkerScope: assignment.satkerScope,
          adminPermissions: assignment.adminPermissions,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Gagal menyimpan penugasan');
      setAssigningUser(null);
      reload();
    } catch (err) {
      setSubmitError(toErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleImpersonate = async () => {
    if (!impersonateTarget) return;
    const id = impersonateTarget.id;
    setImpersonating(id);
    try {
      const res = await fetch(`/api/admin/impersonate/${id}`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Gagal masuk sebagai user');
      }
      router.push(json.data?.redirectTo || '/dashboard');
      router.refresh();
    } catch (err) {
      alert(toErrorMessage(err));
      setImpersonating(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
            Manajemen User Pegawai
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Kelola data pegawai, Nomor Pegawai (NIP), Jabatan / Posisi, Satuan Kerja, hak akses, dan batas kuota cuti.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {access.create && <EmployeeImport onCreated={reload} />}
          <Button disabled={!access.create} onClick={openCreateModal} size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold">
            <UserPlus className="w-4 h-4" /> Tambah User Pegawai Baru
          </Button>
        </div>
      </div>

      <Card className="p-4 border border-slate-200">
        <form
          className="flex flex-col sm:flex-row sm:items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); setQuery((p) => ({ ...p, page: '1' })); }}
        >
          <label className="flex-1 text-xs font-semibold text-slate-600">
            Cari
            <Input
              className="mt-1"
              placeholder="Nama, NIP, email, atau jabatan"
              value={query.q}
              onChange={(e) => setQuery((p) => ({ ...p, q: e.target.value, page: '1' }))}
            />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Peran
            <select
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              value={query.role}
              onChange={(e) => setQuery((p) => ({ ...p, role: e.target.value, page: '1' }))}
            >
              <option value="">Semua</option>
              <option value="USER">Pegawai</option>
              <option value="ADMIN">Admin</option>
              <option value="SUPERADMIN">Superadmin</option>
            </select>
          </label>
          {access.units.length > 0 && (
            <label className="text-xs font-semibold text-slate-600">
              Satuan Kerja
              <select
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                value={query.unit}
                onChange={(e) => setQuery((p) => ({ ...p, unit: e.target.value, page: '1' }))}
              >
                <option value="">Semua</option>
                {access.units.map((unit) => (
                  <option key={unit} value={unit}>{unit}</option>
                ))}
              </select>
            </label>
          )}
          {(query.q || query.role || query.unit) && (
            <Button type="button" size="sm" variant="secondary" onClick={() => setQuery({ q: '', role: '', unit: '', page: '1' })}>
              Reset
            </Button>
          )}
        </form>
        {listError && <p className="mt-3 text-xs font-semibold text-rose-600">{listError}</p>}
      </Card>

      <Card className="p-0 overflow-hidden border border-slate-200">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600">
            <thead className="bg-slate-100/70 text-slate-700 font-semibold uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="px-5 py-3.5">Nomor Pegawai (NIP)</th>
                <th className="px-5 py-3.5">Jabatan / Posisi</th>
                <th className="px-5 py-3.5">Nama Pegawai</th>
                <th className="px-5 py-3.5">Satuan Kerja</th>
                <th className="px-5 py-3.5">Email & Gender</th>
                <th className="px-5 py-3.5 text-center">Peran</th>
                <th className="px-5 py-3.5 text-center">Sisa Kuota</th>
                <th className="px-5 py-3.5 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-6 py-8 text-center text-slate-400">
                    Memuat data pegawai...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-8 text-center text-slate-400">
                    Belum ada data pegawai.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5 font-mono text-slate-900 font-extrabold">
                      {u.nip || '-'}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 font-semibold">
                      {u.position || '-'}
                    </td>
                    <td className="px-5 py-3.5 font-bold text-slate-900">
                      {u.name}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 font-semibold">
                      {u.workUnit || '-'}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-900">{u.email}</div>
                      <span className="text-[10px] font-bold text-indigo-700">
                        {u.gender === 'FEMALE' ? 'Perempuan ♀' : 'Laki-laki ♂'}
                      </span>
                      {u.workType === 'SHIFT' && (
                        <span
                          className="ml-2 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded"
                          title={`Pola roster: ${u.rosterPattern ?? '-'}`}
                        >
                          Shift {u.rosterPattern}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-center">
                      <StatusBadge status={u.role} />
                    </td>
                    <td className="px-5 py-3.5 text-center font-extrabold text-indigo-900">
                      {u.remainingQuota} Hari
                    </td>
                    <td className="px-5 py-3.5 text-center">
                      {(access.update || access.delete || access.superadmin) && <div className="flex items-center justify-center space-x-1.5">
                        {access.superadmin && u.role === 'ADMIN' && <button type="button" aria-haspopup="dialog" aria-label={`Atur akses untuk ${u.name}`} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 font-semibold text-indigo-700 hover:bg-indigo-100 focus-visible:outline-indigo-600" onClick={() => {
                          setAssignment({ satkerScope: u.satkerScope ?? [], adminPermissions: u.adminPermissions ?? [] });
                          setSubmitError(null);
                          setAssigningUser(u);
                        }}><KeyRound className="h-4 w-4" aria-hidden="true" />Atur akses</button>}
                        <button
                          hidden={!access.superadmin}
                          onClick={() => setImpersonateTarget(u)}
                          disabled={impersonating === u.id}
                          title="Login sebagai User"
                          className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-600 transition-colors disabled:opacity-50"
                        >
                          <LogIn className="w-4 h-4" />
                        </button>
                        <button
                          hidden={!access.update}
                          onClick={() => openEditModal(u)}
                          title="Edit User"
                          className="p-1.5 rounded-lg hover:bg-slate-100 text-indigo-600 transition-colors"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button
                          hidden={!access.update}
                          onClick={() => {
                            setResettingUser(u);
                            setNewPassword('');
                            setSubmitError(null);
                          }}
                          title="Reset Password"
                          className="p-1.5 rounded-lg hover:bg-slate-100 text-amber-600 transition-colors"
                        >
                          <Key className="w-4 h-4" />
                        </button>
                        <button
                          hidden={!access.delete}
                          onClick={() => handleDeleteUser(u.id, u.name)}
                          title="Hapus Permanen"
                          className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <nav aria-label="Halaman daftar pegawai" className="flex items-center justify-between gap-2 p-4 text-sm">
          <Button disabled={loading || !!listError || pagination.page <= 1} onClick={() => setQuery(p => ({ ...p, page: String(pagination.page - 1) }))}>Sebelumnya</Button>
          <span role="status">{loading ? 'Memuat…' : !listError && `${pagination.total} pegawai · Halaman ${pagination.page} dari ${pagination.pages}`}</span>
          <Button disabled={loading || !!listError || pagination.page >= pagination.pages} onClick={() => setQuery(p => ({ ...p, page: String(pagination.page + 1) }))}>Berikutnya</Button>
        </nav>
      </Card>

      <datalist id="assigned-units">{access.units.map(unit => <option key={unit} value={unit} />)}</datalist>
      <dialog ref={accessDialog} aria-labelledby="access-title" onCancel={e => {
        e.preventDefault();
        if (!submitting) setAssigningUser(null);
      }} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto overscroll-contain rounded-2xl bg-white text-sm text-slate-800 shadow-xl backdrop:bg-slate-900/55">
        <header className="border-b border-indigo-100 bg-indigo-50 px-5 py-4">
          <h2 id="access-title" className="flex items-center gap-2 text-lg font-bold text-indigo-900"><ShieldCheck aria-hidden="true" />Atur akses admin</h2>
          <p className="mt-1 break-words">{assigningUser?.name} · {assigningUser?.email}</p>
        </header>
        <form onSubmit={handleAssign}>
          <div className="space-y-6 p-5">
            <fieldset disabled={submitting}>
              <legend className="font-bold">Satuan kerja</legend>
              <p className="mb-2 text-slate-600">Pilih satuan kerja yang boleh diakses. Terpilih: {assignment.satkerScope.length}.</p>
              <div className="grid max-h-48 gap-2 overflow-y-auto p-1 sm:grid-cols-2">
                {Array.from(new Set([...access.units, ...(assigningUser?.satkerScope ?? [])])).map(unit => <label key={unit} className="flex items-center gap-2 rounded-lg border border-slate-200 p-2 has-checked:border-indigo-400 has-checked:bg-indigo-50">
                  <input type="checkbox" checked={assignment.satkerScope.includes(unit)} onChange={e => setAssignment({ ...assignment, satkerScope: e.target.checked ? [...assignment.satkerScope, unit] : assignment.satkerScope.filter(value => value !== unit) })} />{unit}
                </label>)}
                {!access.units.length && !assigningUser?.satkerScope?.length && <p>Belum ada satuan kerja.</p>}
              </div>
            </fieldset>
            <section>
              <h3 className="font-bold">Izin per modul</h3>
              {PERMISSION_MODULES.map(({ key, label }) => <fieldset key={key} disabled={submitting} className="flex flex-wrap gap-3 py-2">
                <legend>{label}</legend>
                {ADMIN_PERMISSIONS.filter(grant => grant.startsWith(`${key}_`) && !grant.endsWith('_MANAGE')).map(grant => <label key={grant}>
                  <input type="checkbox" checked={expandPermissions(assignment.adminPermissions).includes(grant)} onChange={e => {
                    const others = assignment.adminPermissions.filter(value => !value.startsWith(`${key}_`));
                    const selected = expandPermissions(assignment.adminPermissions).filter(value => value.startsWith(`${key}_`) && value !== grant);
                    setAssignment({ ...assignment, adminPermissions: [...others, ...selected, ...(e.target.checked ? [grant] : [])] });
                  }} /> {ACTION_LABELS[grant.split('_')[1]]}
                </label>)}
              </fieldset>)}
            </section>
            {submitError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-800">{submitError}</p>}
          </div>
          <footer className="sticky bottom-0 flex justify-end gap-2 border-t border-slate-200 bg-white p-4">
            <Button type="button" variant="outline" disabled={submitting} onClick={() => setAssigningUser(null)}>Batal</Button>
            <Button type="submit" disabled={submitting}>{submitting ? 'Menyimpan...' : 'Simpan akses'}</Button>
          </footer>
        </form>
      </dialog>
      {/* Modal Create User */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="👤 Tambah User Pegawai Baru"
        description="Lengkapi Nomor Pegawai, Satuan Kerja, data identitas, dan kuota cuti awal"
      >
        <form onSubmit={handleCreateUser} className="space-y-4 text-xs">
          {submitError && (
            <div className="p-3 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 font-semibold">
              ⚠️ {submitError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nomor Pegawai (NIP)</label>
              <Input
                placeholder="Contoh: 199208122020011001"
                value={formData.nip}
                onChange={(e) => setFormData({ ...formData, nip: e.target.value })}
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Satuan Kerja / Unit Kerja</label>
              {access.superadmin ? (
                <Input
                  list="assigned-units"
                  placeholder="Satuan kerja"
                  value={formData.workUnit}
                  onChange={(e) => setFormData({ ...formData, workUnit: e.target.value })}
                />
              ) : access.units.length === 1 ? (
                <Input value={access.units[0]} readOnly className="bg-slate-50" />
              ) : (
                <select
                  required
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  value={formData.workUnit}
                  onChange={(e) => setFormData({ ...formData, workUnit: e.target.value })}
                >
                  <option value="">Pilih satuan kerja</option>
                  {access.units.map(unit => <option key={unit} value={unit}>{unit}</option>)}
                </select>
              )}
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Jabatan / Posisi</label>
            <Input
              placeholder="Contoh: VEGETATION MANAGEMENT SEC. HEAD"
              maxLength={200}
              value={formData.position}
              onChange={(e) => setFormData({ ...formData, position: e.target.value })}
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Dipakai otomatis pada kolom Jabatan di SPKL. Maksimal 200 karakter.
            </p>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Nama Lengkap <span className="text-rose-500">*</span></label>
            <Input
              placeholder="Contoh: Budi Santoso"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Email <span className="text-rose-500">*</span></label>
              <Input
                type="email"
                placeholder="budi@besthcm.id"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Password <span className="text-rose-500">*</span></label>
              <Input
                type="password"
                placeholder="Minimal 6 karakter"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Peran System</label>
              <select
                disabled={!access.superadmin}
                value={formData.role}
                onChange={(e) => setFormData({ ...formData, role: e.target.value as Role })}
                className="w-full h-10 px-3 text-xs rounded-lg border border-slate-300 bg-white focus:ring-2 focus:ring-indigo-500"
              >
                <option value="USER">USER (Karyawan)</option>
                {access.superadmin && <option value="ADMIN">ADMIN (HR Admin)</option>}
                {access.superadmin && <option value="SUPERADMIN">SUPERADMIN</option>}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Jenis Kelamin</label>
              <select
                value={formData.gender}
                onChange={(e) => setFormData({ ...formData, gender: e.target.value as 'MALE' | 'FEMALE' })}
                className="w-full h-10 px-3 text-xs rounded-lg border border-slate-300 bg-white focus:ring-2 focus:ring-indigo-500"
              >
                <option value="MALE">Laki-laki</option>
                <option value="FEMALE">Perempuan</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Kuota Cuti Tahunan</label>
              <Input
                type="number"
                min={0}
                value={formData.totalQuota}
                onChange={(e) => setFormData({ ...formData, totalQuota: parseInt(e.target.value, 10) || 0 })}
                required
              />
            </div>
          </div>

          <QuotaResetFields
            value={{
              joinDate: formData.joinDate,
              quotaResetMonth: formData.quotaResetMonth,
              quotaResetDay: formData.quotaResetDay,
            }}
            onChange={(v) => setFormData({ ...formData, ...v })}
          />

          <WorkScheduleFields
            value={{
              workType: formData.workType,
              rosterPattern: formData.rosterPattern,
              rosterStartDate: formData.rosterStartDate,
            }}
            onChange={(v) => setFormData({ ...formData, ...v })}
          />

          <div className="pt-4 flex justify-end gap-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={submitting} className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold">
              {submitting ? 'Menyimpan...' : 'Simpan User Baru'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Edit User */}
      <Modal
        isOpen={!!editingUser}
        onClose={() => setEditingUser(null)}
        title="✏️ Edit Data Pegawai"
        description="Perbarui Nomor Pegawai, Satuan Kerja, atau data profil pegawai"
      >
        <form onSubmit={handleUpdateUser} className="space-y-4 text-xs">
          {submitError && (
            <div className="p-3 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 font-semibold">
              ⚠️ {submitError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nomor Pegawai (NIP)</label>
              <Input
                placeholder="Nomor NIP Pegawai"
                value={formData.nip}
                onChange={(e) => setFormData({ ...formData, nip: e.target.value })}
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Satuan Kerja / Unit Kerja</label>
              <Input
                disabled={!access.superadmin}
                placeholder="Unit Kerja Pegawai"
                value={formData.workUnit}
                onChange={(e) => setFormData({ ...formData, workUnit: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Jabatan / Posisi</label>
            <Input
              placeholder="Contoh: VEGETATION MANAGEMENT SEC. HEAD"
              maxLength={200}
              value={formData.position}
              onChange={(e) => setFormData({ ...formData, position: e.target.value })}
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Dipakai otomatis pada kolom Jabatan di SPKL. Maksimal 200 karakter.
            </p>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Nama Lengkap</label>
            <Input
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Email</label>
              <Input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Password Baru (Opsional)</label>
              <Input
                type="password"
                placeholder="Biarkan kosong jika tidak diubah"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Peran System</label>
              <select
                disabled={!access.superadmin}
                value={formData.role}
                onChange={(e) => setFormData({ ...formData, role: e.target.value as Role })}
                className="w-full h-10 px-3 text-xs rounded-lg border border-slate-300 bg-white focus:ring-2 focus:ring-indigo-500"
              >
                <option value="USER">USER (Karyawan)</option>
                {access.superadmin && <option value="ADMIN">ADMIN (HR Admin)</option>}
                {access.superadmin && <option value="SUPERADMIN">SUPERADMIN</option>}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Jenis Kelamin</label>
              <select
                value={formData.gender}
                onChange={(e) => setFormData({ ...formData, gender: e.target.value as 'MALE' | 'FEMALE' })}
                className="w-full h-10 px-3 text-xs rounded-lg border border-slate-300 bg-white focus:ring-2 focus:ring-indigo-500"
              >
                <option value="MALE">Laki-laki</option>
                <option value="FEMALE">Perempuan</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Kuota Cuti Tahunan</label>
              <Input
                type="number"
                min={0}
                value={formData.totalQuota}
                onChange={(e) => setFormData({ ...formData, totalQuota: parseInt(e.target.value, 10) || 0 })}
                required
              />
            </div>
          </div>

          <QuotaResetFields
            value={{
              joinDate: formData.joinDate,
              quotaResetMonth: formData.quotaResetMonth,
              quotaResetDay: formData.quotaResetDay,
            }}
            onChange={(v) => setFormData({ ...formData, ...v })}
          />

          <WorkScheduleFields
            value={{
              workType: formData.workType,
              rosterPattern: formData.rosterPattern,
              rosterStartDate: formData.rosterStartDate,
            }}
            onChange={(v) => setFormData({ ...formData, ...v })}
          />

          <div className="pt-4 flex justify-end gap-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setEditingUser(null)}>
              Batal
            </Button>
            <Button type="submit" disabled={submitting} className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold">
              {submitting ? 'Menyimpan...' : 'Simpan Perubahan'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Reset Password */}
      <Modal
        isOpen={!!resettingUser}
        onClose={() => setResettingUser(null)}
        title="🔑 Reset Password Pegawai"
        description={`Masukkan password baru untuk pegawai ${resettingUser?.name}`}
      >
        <form onSubmit={handleResetPassword} className="space-y-4 text-xs">
          {submitError && (
            <div className="p-3 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 font-semibold">
              ⚠️ {submitError}
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 mb-1">Password Baru</label>
            <Input
              type="password"
              placeholder="Masukkan password baru"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>

          <div className="pt-4 flex justify-end gap-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setResettingUser(null)}>
              Batal
            </Button>
            <Button type="submit" disabled={submitting} className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold">
              {submitting ? 'Memproses...' : 'Reset Password'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Konfirmasi Login sebagai User */}
      <Modal
        isOpen={!!impersonateTarget}
        onClose={() => setImpersonateTarget(null)}
        title="Login sebagai User"
        maxWidth="sm"
      >
        <div className="text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-emerald-50 flex items-center justify-center">
            <LogIn className="w-7 h-7 text-emerald-600" />
          </div>
          <div>
            <p className="text-sm text-slate-700">
              Anda akan masuk ke akun{' '}
              <span className="font-bold text-slate-900">{impersonateTarget?.name}</span>
            </p>
            <p className="text-xs text-slate-500 mt-1">{impersonateTarget?.email}</p>
          </div>
          <div className="text-left text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Aksi ini tercatat di log audit: siapa admin, jadi siapa, dan kapan.
          </div>
          <div className="flex gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setImpersonateTarget(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              disabled={impersonating === impersonateTarget?.id}
              onClick={handleImpersonate}
            >
              {impersonating === impersonateTarget?.id ? 'Memproses...' : 'Ya, Masuk'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
