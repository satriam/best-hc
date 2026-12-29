// Notifikasi lonceng belum aktif (paket @satriam/notify belum dipasang). Fungsi dibiarkan no-op
// supaya pemanggil di alur cuti tidak berubah; isi ulang dengan notifier saat paketnya siap.
type Input = { title: string; body?: string; url?: string };

export async function pushNotification(_userId: string | null | undefined, _input: Input) {}

export async function clearPendingNotifications(_requestId: string) {}
