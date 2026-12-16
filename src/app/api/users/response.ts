import { NextResponse } from 'next/server';
import { normalizeError, isApiError } from '@/lib/api-error';

export function userError(error: number | unknown) {
  if (typeof error === 'number') {
    const message = error === 401 ? 'Unauthorized' : error === 403 ? 'Forbidden' : 'User tidak ditemukan';
    return NextResponse.json({ success: false, message }, { status: error });
  }
  const { message, issues } = normalizeError(error, 'Gagal memproses user');
  return NextResponse.json({ success: false, message, issues }, { status: isApiError(error) ? error.status : 400 });
}
