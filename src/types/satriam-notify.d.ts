// Tipe untuk @satriam/notify (paket JS tanpa .d.ts). Hapus berkas ini bila paketnya sudah menyertakan tipe.
declare module '@satriam/notify' {
  import type { Pool } from 'pg';

  export interface AppNotification {
    id: number;
    userId: string;
    title: string;
    body: string;
    url: string | null;
    readAt: string | null;
    createdAt: string;
  }

  export function createNotifier(options: { pool: Pool; table?: string }): {
    notify(userId: string, input: { title: string; body?: string; url?: string | null }): Promise<{ notification: AppNotification }>;
    list(userId: string, options?: { limit?: number; before?: number }): Promise<AppNotification[]>;
    unreadCount(userId: string): Promise<number>;
    markRead(userId: string, ids: number[]): Promise<void>;
    markAllRead(userId: string): Promise<void>;
    stream(request: Request, userId: string): Promise<Response>;
    close(): Promise<void>;
  };
}

declare module '@satriam/notify/client' {
  import type { AppNotification } from '@satriam/notify';
  export function subscribe(url: string, onNotification: (n: AppNotification) => void, onError?: (e: Event) => void): () => void;
}
