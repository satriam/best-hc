import { Pool } from 'pg';
import { createNotifier } from '@satriam/notify';

const g = globalThis as unknown as { __notifier?: ReturnType<typeof createNotifier>; __notifyPool?: Pool };

// Satu notifier per proses (aman terhadap HMR). Tabel `notifications` dibuat oleh migrasi Prisma,
// jadi notifier.migrate() sengaja tidak dipanggil.
const pool = (g.__notifyPool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 3 }));
export const notifier = (g.__notifier ??= createNotifier({ pool }));

/** Kirim notifikasi lonceng. Tidak pernah melempar: kegagalan tidak boleh menggagalkan aksi utama. */
export async function pushNotification(userId: string | null | undefined, input: { title: string; body?: string; url?: string }) {
  if (!userId) return;
  try {
    await notifier.notify(userId, input);
  } catch (error) {
    console.warn('[notifier] gagal mengirim notifikasi', error);
  }
}

/** Hapus notifikasi "menunggu" (tautan /approvals?req=<id>) untuk satu pengajuan setelah diputuskan. Tidak pernah melempar. */
export async function clearPendingNotifications(requestId: string) {
  try {
    await pool.query('DELETE FROM notifications WHERE url = $1', [`/approvals?req=${requestId}`]);
  } catch (error) {
    console.warn('[notifier] gagal menghapus notifikasi', error);
  }
}
