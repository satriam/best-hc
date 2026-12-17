import { prisma } from '@/lib/db';

/**
 * Akun login penanda tangan cuti = user aktif dengan NIP (nopeg) yang sama.
 * NIP unik per pegawai, jadi tidak perlu memilih akun manual di master.
 */
const key = (nip: string | null | undefined) => nip?.trim().toLowerCase() || null;

export type SignerAccount = { id: string; name: string; email: string };

/** Peta NIP (huruf kecil) → akun aktif. NIP tanpa akun tidak ada di peta. */
export async function accountsByNip(nips: (string | null | undefined)[]) {
  const wanted = Array.from(new Set(nips.map(nip => nip?.trim()).filter((nip): nip is string => !!nip)));
  const map = new Map<string, SignerAccount>();
  if (!wanted.length) return map;
  const users = await prisma.user.findMany({
    where: { deletedAt: null, nip: { in: wanted, mode: 'insensitive' } },
    select: { id: true, name: true, email: true, nip: true },
  });
  for (const { nip, ...user } of users) if (key(nip)) map.set(key(nip)!, user);
  return map;
}

/** Tambahkan `accountUserId` (dari NIP) ke tiap penanda tangan. */
export async function withAccountIds<T extends { nip: string | null }>(signers: (T | null)[]) {
  const map = await accountsByNip(signers.map(signer => signer?.nip));
  return signers.map(signer => signer && { ...signer, accountUserId: map.get(key(signer.nip) ?? '')?.id ?? null });
}

/** NIP akun yang login, untuk mencari penanda tangan miliknya (null = tidak punya NIP). */
export async function nipOf(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { nip: true } });
  return user?.nip?.trim() || null;
}

/** Filter Prisma: penanda tangan dengan NIP ini. */
export const signerWithNip = (nip: string) => ({ nip: { equals: nip, mode: 'insensitive' as const } });
