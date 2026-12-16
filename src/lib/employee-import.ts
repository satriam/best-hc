/** Kolom template impor, urut sama dengan form Tambah User Pegawai. Header = label. */
export const importColumns = [
  { key: 'nip', label: 'NIP' },
  { key: 'name', label: 'Nama Lengkap *' },
  { key: 'email', label: 'Email *' },
  { key: 'password', label: 'Password *' },
  { key: 'gender', label: 'Jenis Kelamin *' },
  { key: 'workUnit', label: 'Satuan Kerja' },
  { key: 'position', label: 'Jabatan' },
  { key: 'totalQuota', label: 'Kuota Cuti Tahunan' },
  { key: 'joinDate', label: 'Tanggal Masuk (YYYY-MM-DD)' },
  { key: 'quotaResetDay', label: 'Reset Kuota Tanggal (1-28)' },
  { key: 'quotaResetMonth', label: 'Reset Kuota Bulan (1-12)' },
  { key: 'workType', label: 'Tipe Kerja' },
  { key: 'rosterPattern', label: 'Pola Roster (K/L)' },
  { key: 'rosterStartDate', label: 'Mulai Roster (YYYY-MM-DD)' },
] as const;
export const columns = importColumns.map(column => column.label);
export type ImportKey = (typeof importColumns)[number]['key'];
export type ImportField = 'workUnit' | 'position';
export type ImportResult = { row: number; name: string; nip: string; email: string; gender: string; workUnit: string; position: string; workType: string; options: Record<ImportField, string[]>; status: string };

export const GENDER_LABELS = { MALE: 'Laki-laki', FEMALE: 'Perempuan' } as const;
export const WORK_TYPE_LABELS = { NON_SHIFT: 'Non Shift', SHIFT: 'Shift' } as const;
export const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const MAX_IMPORT_ROWS = 100;

/** Cocokkan baris header lalu kembalikan baris data (1–100). */
export function checkRecords(records: string[][]) {
  const header = records.shift()?.map(cell => cell.trim());
  if (header?.join('\0') !== columns.join('\0')) throw new Error('Gunakan header dari template terbaru');
  if (!records.length || records.length > MAX_IMPORT_ROWS) throw new Error(`Isi 1–${MAX_IMPORT_ROWS} pegawai per impor`);
  return records;
}

export function parseEmployees(text: string) {
  const records: string[][] = [];
  let record: string[] = [], value = '', quoted = false, closed = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === undefined) throw new Error('Kutip CSV tidak ditutup');
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === ',' || c === '\n' || c === '\r' || c === undefined) {
      record.push(value); value = ''; closed = false;
      if (c !== ',') {
        if (record.length > 1 || record[0]) records.push(record);
        record = [];
        if (c === '\r' && text[i + 1] === '\n') i++;
      }
    } else if (c === '"' && !value && !closed) quoted = true;
    else if (closed || c === '"') throw new Error('Format kutip CSV tidak valid');
    else value += c;
  }
  return checkRecords(records);
}

const pick = <T extends string>(labels: Record<T, string>, value: string) => {
  const key = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
  const entry = (Object.entries(labels) as [T, string][]).find(([code, label]) => code === key || label.toUpperCase() === value.trim().toUpperCase());
  return entry?.[0] ?? (value.trim() || undefined);
};
// "3", "3 - Maret" atau "Maret" → 3.
const toMonth = (value: string) => {
  const number = Number.parseInt(value, 10);
  if (Number.isInteger(number)) return number;
  const index = MONTH_NAMES.findIndex(name => name.toLowerCase() === value.trim().toLowerCase());
  return index >= 0 ? index + 1 : undefined;
};
const toInt = (value: string) => (value.trim() ? Number(value) : undefined);
// Excel kadang menyimpan tanggal sebagai nomor seri (44931 = 2023-01-05).
const toDate = (value: string) => {
  const text = value.trim();
  if (!/^\d{5}(\.\d+)?$/.test(text)) return text || undefined;
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 86400000).toISOString().slice(0, 10);
};

/** Satu baris template → input `createUserSchema` (validasi tetap di schema). */
export function toUserInput(cells: Record<ImportKey, string>) {
  return {
    nip: cells.nip || undefined,
    name: cells.name,
    email: cells.email.toLowerCase(),
    password: cells.password,
    gender: pick(GENDER_LABELS, cells.gender),
    workUnit: cells.workUnit || undefined,
    position: cells.position || undefined,
    totalQuota: toInt(cells.totalQuota),
    joinDate: toDate(cells.joinDate),
    quotaResetDay: toInt(cells.quotaResetDay),
    quotaResetMonth: cells.quotaResetMonth.trim() ? toMonth(cells.quotaResetMonth) : undefined,
    workType: pick(WORK_TYPE_LABELS, cells.workType),
    rosterPattern: cells.rosterPattern.split(/\s/)[0] || undefined,
    rosterStartDate: toDate(cells.rosterStartDate),
  };
}

export function suggestions(value: string, existing: (string | null)[]) {
  const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const counts = new Map<string, number>();
  for (const s of existing) if (s && key(value) && key(s) === key(value)) counts.set(s, (counts.get(s) ?? 0) + 1);
  const max = Math.max(0, ...counts.values());
  const best = [...counts.keys()].filter(s => counts.get(s) === max).sort();
  return best.length === 1 && best[0] === value ? [] : best;
}
