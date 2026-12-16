import { z } from 'zod';
import { getSession } from '@/lib/auth';
import { canAccessUnit } from '@/lib/admin-permissions';
import { importColumns, parseEmployees, suggestions, toUserInput, type ImportKey, type ImportResult } from '@/lib/employee-import';
import { createUserSchema } from '@/schemas/user.schema';
import { createUser, importMasterLists, importReferences, loadUserAccess, uniqueSorted } from '@/services/user.service';
import { buildEmployeeTemplate, readEmployeeWorkbook } from '@/services/employee-template';
import { userError } from '../response';

/** GET /api/users/import — template Excel dengan sheet Master sesuai cakupan satker admin. */
export async function GET() {
  const session = await getSession();
  if (!session) return userError(401);
  try {
    const actor = await loadUserAccess(session.id, 'USER_CREATE');
    const superadmin = actor.role === 'SUPERADMIN';
    const master = await importMasterLists();
    // Admin hanya boleh membuat user di satkernya sendiri, jadi daftarnya = cakupan satker.
    const units = superadmin ? master.units : uniqueSorted(actor.satkerScope);
    const file = await buildEmployeeTemplate({ units, positions: master.positions, strictUnits: !superadmin });
    return new Response(new Uint8Array(file), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="template-impor-pegawai.xlsx"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) { return userError(e); }
}

// xlsx dikirim base64 (maks ~1 MiB file); CSV tetap didukung.
const input = z.strictObject({
  csv: z.string().max(131072).optional(),
  xlsx: z.string().max(1_400_000).optional(),
  action: z.enum(['preview', 'confirm']),
  choices: z.record(z.string(), z.strictObject({ workUnit: z.string().optional(), position: z.string().optional() })).optional(),
}).refine(body => !!body.csv !== !!body.xlsx);

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return userError(401);
  try {
    const actor = await loadUserAccess(session.id, 'USER_CREATE');
    const payload = input.safeParse(await request.json().catch(() => null));
    if (!payload.success) return Response.json({ message: 'Permintaan impor tidak valid' }, { status: 400 });
    const { csv, xlsx, action, choices } = payload.data;
    let records: string[][];
    try { records = xlsx ? await readEmployeeWorkbook(Buffer.from(xlsx, 'base64')) : parseEmployees(csv ?? ''); } catch (e) { return Response.json({ message: (e as Error).message }, { status: 422 }); }
    const refs = await importReferences(actor);
    const emails = new Set(refs.map(r => r.email.toLowerCase()));
    const nips = new Set(refs.map(r => r.nip?.toLowerCase()));
    const results: ImportResult[] = [];
    for (const [i, raw] of records.entries()) {
      const cells = Object.fromEntries(importColumns.map(({ key }, n) => [key, key === 'password' ? raw[n] ?? '' : (raw[n] ?? '').trim()])) as Record<ImportKey, string>;
      const { nip, name, email } = cells;
      const row: ImportResult = { row: i + 2, nip, name, email, gender: cells.gender, workUnit: cells.workUnit, position: cells.position, workType: cells.workType || 'Non Shift', options: { workUnit: [], position: [] }, status: 'Siap' };
      results.push(row);
      if (raw.length !== importColumns.length) { row.status = 'Jumlah kolom salah'; continue; }
      if (emails.has(email.toLowerCase()) || (nip && nips.has(nip.toLowerCase()))) { row.status = 'Duplikat'; continue; }
      emails.add(email.toLowerCase()); if (nip) nips.add(nip.toLowerCase());
      for (const field of ['workUnit', 'position'] as const) {
        row.options[field] = suggestions(row[field], refs.map(r => r[field]));
        if (row.options[field].length) {
          const choice = choices?.[row.row]?.[field];
          if (choice !== undefined && [row[field], ...row.options[field]].includes(choice)) row[field] = choice;
          else row.status = 'Pilih ejaan';
        }
      }
      const parsed = createUserSchema.safeParse({ ...toUserInput(cells), workUnit: row.workUnit || undefined, position: row.position || undefined });
      if (!parsed.success) row.status = parsed.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; ');
      else if (!canAccessUnit(actor, row.workUnit) && !(row.status === 'Pilih ejaan' && row.options.workUnit.length)) row.status = 'Satker di luar cakupan';
      else if (action === 'confirm' && row.status === 'Siap') {
        try { await createUser(actor.id, parsed.data, true); row.status = 'Dibuat'; } catch { row.status = 'Tidak dibuat; periksa data atau akses'; }
      }
    }
    return Response.json({ results }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return userError(e); }
}
