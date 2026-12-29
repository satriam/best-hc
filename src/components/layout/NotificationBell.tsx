'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { id as localeId } from 'date-fns/locale';
import { subscribe } from '@satriam/notify/client';
import type { AppNotification } from '@satriam/notify';

export const NotificationBell: React.FC = () => {
  const router = useRouter();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const unread = items.filter((n) => !n.readAt).length;

  const load = useCallback(() =>
    fetch('/api/notifications')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (json?.success) setItems(json.data.items); })
      .catch(() => {}), []);

  useEffect(() => {
    load();
    // Stream mengirim ulang yang terlewat saat koneksi putus (Last-Event-ID), jadi tidak perlu polling.
    const stop = subscribe('/api/notifications/stream', (n) =>
      setItems((prev) => (prev.some((p) => p.id === n.id) ? prev : [n, ...prev])),
    );
    // Notifikasi yang dihapus server (pengajuan sudah diputuskan) tidak lewat stream: sinkronkan saat tab kembali aktif.
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { stop(); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const markRead = useCallback(async (ids?: number[]) => {
    const now = new Date().toISOString();
    setItems((prev) => prev.map((n) => (!ids || ids.includes(n.id) ? { ...n, readAt: n.readAt ?? now } : n)));
    await fetch('/api/notifications', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ids ? { ids } : {}),
    }).catch(() => {});
  }, []);

  const openItem = async (n: AppNotification) => {
    setOpen(false);
    // Tunggu tersimpan sebelum pindah halaman: layout lain me-mount ulang lonceng dan memuat ulang daftar,
    // jadi tanpa menunggu, notifikasi yang baru diklik bisa muncul lagi sebagai belum dibaca.
    if (!n.readAt) await markRead([n.id]);
    if (n.url) router.push(n.url);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => { if (!open) load(); setOpen((v) => !v); }}
        aria-label={unread ? `Notifikasi, ${unread} belum dibaca` : 'Notifikasi'}
        aria-expanded={open}
        aria-haspopup="true"
        className="relative p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
      >
        <Bell className="w-5 h-5" />
        {unread > 0 && (
          <span className="absolute top-0.5 right-0.5 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-semibold leading-4 text-center">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white shadow-lg z-30">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
            <span className="text-sm font-semibold text-slate-800">Notifikasi</span>
            <button
              type="button"
              onClick={() => markRead()}
              disabled={!unread}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700 disabled:text-slate-400 disabled:cursor-not-allowed"
            >
              Tandai semua dibaca
            </button>
          </div>
          <ul className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {items.length === 0 && <li className="px-4 py-6 text-sm text-center text-slate-500">Belum ada notifikasi</li>}
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => openItem(n)}
                  className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${n.readAt ? '' : 'bg-indigo-50/50'}`}
                >
                  <span className="flex items-start gap-2">
                    {!n.readAt && <span aria-hidden className="mt-1.5 w-2 h-2 rounded-full bg-indigo-500 shrink-0" />}
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-slate-800">{n.title}</span>
                      {n.body && <span className="block text-xs text-slate-600 mt-0.5 break-words">{n.body}</span>}
                      <span className="block text-[11px] text-slate-400 mt-1">
                        {formatDistanceToNow(new Date(n.createdAt), { addSuffix: true, locale: localeId })}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
