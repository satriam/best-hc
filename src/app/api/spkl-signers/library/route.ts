import { libraryHandlers } from '@/app/api/signer-library';

/** GET/POST /api/spkl-signers/library — ADMIN ambil penanda tangan SPKL dari master SUPERADMIN. */
export const { GET, POST } = libraryHandlers('spklSigner');
