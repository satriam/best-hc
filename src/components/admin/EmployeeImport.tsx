'use client';

import { useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { ImportField, ImportResult } from '@/lib/employee-import';

const MAX_SIZE = 1024 * 1024;

const statusStyle = (status: string) =>
  status === 'Siap' || status === 'Dibuat'
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : status === 'Pilih ejaan'
      ? 'bg-amber-50 text-amber-700 border-amber-200'
      : 'bg-rose-50 text-rose-700 border-rose-200';

async function toBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function EmployeeImport({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File>();
  const [rows, setRows] = useState<ImportResult[]>([]);
  const [choices, setChoices] = useState<Record<number, Partial<Record<ImportField, string>>>>({});
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false), [error, setError] = useState('');

  const reset = (next?: File) => { setFile(next); setRows([]); setChoices({}); setDone(false); setError(''); };

  async function submit(action: 'preview' | 'confirm') {
    if (!file || busy) return;
    setBusy(true); setError('');
    try {
      if (file.size > MAX_SIZE) throw new Error('File maksimal 1 MB');
      const excel = /\.xlsx$/i.test(file.name);
      const body = { action, choices, ...(excel ? { xlsx: await toBase64(file) } : { csv: await file.text() }) };
      const res = await fetch('/api/users/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Impor gagal');
      setRows(data.results);
      if (action === 'confirm') { setDone(true); if (data.results.some((r: ImportResult) => r.status === 'Dibuat')) onCreated(); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Impor gagal'); } finally { setBusy(false); }
  }

  const ready = rows.filter(r => r.status === 'Siap').length;
  // Baris 'Pilih ejaan' ikut diimpor bila ejaannya sudah dipilih.
  const importable = ready + rows.filter(r => r.status === 'Pilih ejaan' && r.options.workUnit.concat(r.options.position).length > 0 && (['workUnit', 'position'] as const).every(f => !r.options[f].length || choices[r.row]?.[f])).length;
  const created = rows.filter(r => r.status === 'Dibuat').length;

  return (
    <>
      <Button variant="outline" size="sm" className="font-bold" onClick={() => { reset(); setOpen(true); }}>
        <FileSpreadsheet className="w-4 h-4" /> Impor Excel
      </Button>
      <Modal
        isOpen={open}
        onClose={() => !busy && setOpen(false)}
        title="Impor Pegawai dari Excel"
        maxWidth="4xl"
        description="Buat banyak akun USER sekaligus. File berisi password, simpan dengan aman."
      >
        <fieldset disabled={busy} className="space-y-4 text-sm">
          <ol className="grid gap-3 sm:grid-cols-2">
            <li className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-bold text-slate-900">1. Unduh template</p>
              <p className="mt-1 text-[11px] text-slate-500">Sheet &quot;Pegawai&quot; untuk isian, sheet &quot;Master&quot; berisi pilihan satker, jabatan, jenis kelamin, tipe kerja, dan pola roster.</p>
              <a href="/api/users/import" download className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700">
                <Download className="w-3.5 h-3.5" /> Unduh template Excel
              </a>
            </li>
            <li className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-bold text-slate-900">2. Unggah file yang sudah diisi</p>
              <label className="mt-2 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-slate-300 bg-white px-3 py-4 text-center hover:border-indigo-400">
                <Upload className="w-5 h-5 text-slate-400" />
                <span className="text-xs font-semibold text-slate-700">{file ? file.name : 'Pilih file .xlsx'}</span>
                <span className="text-[10px] text-slate-400">Maksimal 100 pegawai, 1 MB</span>
                <input type="file" className="sr-only" aria-label="File Excel pegawai" accept=".xlsx,.csv" onChange={e => reset(e.target.files?.[0])} />
              </label>
            </li>
          </ol>

          {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">{error}</p>}

          {rows.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-900">
                3. Periksa hasil · <span className="text-emerald-700">{done ? `${created} dibuat` : `${ready} siap`}</span> dari {rows.length} baris
              </p>
              <div className="max-h-[45vh] overflow-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-slate-100 text-slate-700">
                    <tr>
                      <th className="px-3 py-2">Baris</th><th className="px-3 py-2">Nama / Email</th><th className="px-3 py-2">NIP</th>
                      <th className="px-3 py-2">Satker</th><th className="px-3 py-2">Jabatan</th><th className="px-3 py-2">Tipe</th><th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {rows.map(r => (
                      <tr key={r.row} className="align-top">
                        <td className="px-3 py-2 text-slate-500">{r.row}</td>
                        <td className="px-3 py-2"><span className="block font-semibold text-slate-900">{r.name || '—'}</span><span className="text-slate-500">{r.email}</span></td>
                        <td className="px-3 py-2 font-mono">{r.nip || '—'}</td>
                        {(['workUnit', 'position'] as const).map(f => (
                          <td key={f} className="px-3 py-2">
                            {!done && r.options[f].length > 0 ? (
                              <select
                                aria-label={`${f === 'workUnit' ? 'Satker' : 'Jabatan'} baris ${r.row}`}
                                value={choices[r.row]?.[f] ?? ''}
                                onChange={e => setChoices({ ...choices, [r.row]: { ...choices[r.row], [f]: e.target.value } })}
                                className="h-8 w-full rounded-lg border border-amber-300 bg-white px-2 text-[11px]"
                              >
                                <option value="">Pilih ejaan</option>
                                {[...new Set([r[f], ...r.options[f]])].map(s => <option key={s} value={s}>{s}{r.options[f].includes(s) ? ' (saran)' : ' (file)'}</option>)}
                              </select>
                            ) : (r[f] || '—')}
                          </td>
                        ))}
                        <td className="px-3 py-2">{r.workType}</td>
                        <td className="px-3 py-2"><span className={`inline-block rounded-full border px-2 py-0.5 font-semibold ${statusStyle(r.status)}`}>{r.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{done ? 'Tutup' : 'Batal'}</Button>
            {!done && (rows.length === 0 ? (
              <Button type="button" disabled={!file} onClick={() => submit('preview')}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />} Pratinjau
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={() => submit('preview')}>Periksa ulang</Button>
                <Button type="button" disabled={!importable} onClick={() => submit('confirm')}>
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Impor {importable} pegawai
                </Button>
              </>
            ))}
          </div>
        </fieldset>
      </Modal>
    </>
  );
}
