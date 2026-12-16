import { libraryHandlers } from '@/app/api/signer-library';

/** GET/POST /api/cuti-signers/library — ADMIN ambil penanda tangan cuti dari master SUPERADMIN. */
export const { GET, POST } = libraryHandlers('cutiSigner');
