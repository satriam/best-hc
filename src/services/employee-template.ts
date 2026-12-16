import ExcelJS from 'exceljs';
import { checkRecords, columns, GENDER_LABELS, MAX_IMPORT_ROWS, MONTH_NAMES, WORK_TYPE_LABELS } from '@/lib/employee-import';
import { ROSTER_PRESETS } from '@/lib/roster';

const LAST_ROW = MAX_IMPORT_ROWS + 1;
const col = (index: number) => String.fromCharCode(65 + index);

/**
 * Template impor pegawai: sheet "Pegawai" (isian) + sheet "Master" (pilihan) + "Petunjuk".
 * Kolom pilihan di sheet Pegawai memakai dropdown dari sheet Master.
 */
export async function buildEmployeeTemplate(master: { units: string[]; positions: string[]; strictUnits: boolean }) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Pegawai', { views: [{ state: 'frozen', ySplit: 1 }] });
  const ref = book.addWorksheet('Master');
  const help = book.addWorksheet('Petunjuk');

  sheet.columns = columns.map(label => ({ header: label, width: Math.max(14, label.length + 4) }));
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
  header.alignment = { vertical: 'middle', wrapText: true };
  header.height = 32;
  // Semua kolom teks: NIP dan tanggal tidak berubah jadi angka/format lokal.
  sheet.columns.forEach(column => { column.numFmt = '@'; });

  const lists = {
    'Satuan Kerja': master.units,
    Jabatan: master.positions,
    'Jenis Kelamin': Object.values(GENDER_LABELS),
    'Tipe Kerja': Object.values(WORK_TYPE_LABELS),
    'Pola Roster': ROSTER_PRESETS.map(preset => `${preset.pattern} (${preset.label})`),
    'Bulan Reset': MONTH_NAMES.map((name, index) => `${index + 1} - ${name}`),
  };
  const names = Object.keys(lists) as (keyof typeof lists)[];
  ref.columns = names.map(name => ({ header: name, width: 34 }));
  ref.getRow(1).font = { bold: true };
  names.forEach((name, index) => lists[name].forEach((value, row) => { ref.getCell(row + 2, index + 1).value = value; }));
  const range = (name: keyof typeof lists) => {
    const c = col(names.indexOf(name));
    return `Master!$${c}$2:$${c}$${Math.max(2, lists[name].length + 1)}`;
  };

  // strict = nilai wajib dari daftar; selain itu dropdown hanya bantuan (boleh ketik sendiri).
  const dropdown = (label: (typeof columns)[number], name: keyof typeof lists, strict: boolean) => {
    const c = col(columns.indexOf(label));
    for (let row = 2; row <= LAST_ROW; row++) {
      sheet.getCell(`${c}${row}`).dataValidation = {
        type: 'list', allowBlank: true, formulae: [range(name)],
        showErrorMessage: strict, errorStyle: 'stop', errorTitle: 'Pilihan tidak valid', error: `Pilih dari daftar sheet Master (${name}).`,
      };
    }
  };
  dropdown('Jenis Kelamin *', 'Jenis Kelamin', true);
  dropdown('Satuan Kerja', 'Satuan Kerja', master.strictUnits);
  dropdown('Jabatan', 'Jabatan', false);
  dropdown('Tipe Kerja', 'Tipe Kerja', true);
  dropdown('Pola Roster (K/L)', 'Pola Roster', false);
  dropdown('Reset Kuota Bulan (1-12)', 'Bulan Reset', false);

  help.columns = [{ width: 110 }];
  [
    'Isi data di sheet "Pegawai", satu baris per pegawai (maksimal 100). Jangan ubah baris judul.',
    'Wajib: Nama Lengkap, Email, Password (minimal 6 karakter), Jenis Kelamin.',
    'Kolom berdropdown mengambil pilihan dari sheet "Master".',
    'Kuota Cuti Tahunan kosong = 12. Reset kuota kosong = 1 Januari.',
    'Tanggal ditulis YYYY-MM-DD, contoh 2024-07-01.',
    'Tipe Kerja kosong = Non Shift. Untuk Shift, isi Pola Roster (K = kerja, L = libur) dan Mulai Roster.',
    'Simpan file ini dengan aman karena berisi password.',
  ].forEach((text, index) => { help.getCell(index + 1, 1).value = text; });

  return Buffer.from(await book.xlsx.writeBuffer());
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map(part => part.text).join('');
    if ('text' in value) return String(value.text);
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
    return '';
  }
  return String(value);
}

/** Baca sheet "Pegawai" dari file xlsx → baris data (header dicek). */
export async function readEmployeeWorkbook(buffer: Buffer) {
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new Error('File Excel tidak bisa dibaca');
  }
  const sheet = book.getWorksheet('Pegawai') ?? book.worksheets[0];
  if (!sheet) throw new Error('Sheet "Pegawai" tidak ditemukan');
  const records: string[][] = [];
  for (let row = 1; row <= Math.min(sheet.rowCount, LAST_ROW + 1); row++) {
    const cells = columns.map((_, index) => cellText(sheet.getCell(row, index + 1).value));
    if (cells.some(cell => cell.trim())) records.push(cells);
  }
  if (sheet.rowCount > LAST_ROW + 1) throw new Error(`Isi 1–${MAX_IMPORT_ROWS} pegawai per impor`);
  return checkRecords(records);
}
