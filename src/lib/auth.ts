import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { Role } from '@prisma/client';
import { prisma } from '@/lib/db';
import { cache } from 'react';

const liveUser = (id: string) => prisma.user.findFirst({
  where: { id, deletedAt: null },
  select: { id: true, name: true, email: true, role: true, features: true, satkerScope: true, adminPermissions: true },
});

function signingKey() {
  if (!process.env.AUTH_SECRET) throw new Error('AUTH_SECRET required');
  return new TextEncoder().encode(process.env.AUTH_SECRET);
}

export interface UserPayload {
  id: string;
  name: string;
  email: string;
  role: Role;
  satkerScope?: string[];
  adminPermissions?: string[];
  features?: string[];
}

const COOKIE_NAME = 'besthcm_session';
const IMPERSONATE_COOKIE_NAME = 'besthcm_impersonate';

export interface ImpersonatePayload {
  adminId: string;
  adminName: string;
  target: UserPayload;
}

export async function createSessionToken(payload: UserPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(signingKey());
}

export async function verifySessionToken(token: string): Promise<UserPayload | null> {
  try {
    const { payload } = await jwtVerify(token, signingKey());
    if (typeof payload.id !== 'string' || !payload.id) return null;
    return {
      id: payload.id,
      name: payload.name as string,
      email: payload.email as string,
      role: payload.role as Role,
    };
  } catch (error) {
    return null;
  }
}

export async function resolveLiveSession(token: string | undefined): Promise<UserPayload | null> {
  if (!token) return null;
  const claims = await verifySessionToken(token);
  if (!claims) return null;
  const user = await liveUser(claims.id);
  if (!user) return null;
  return user;
}

/** Sesi asli dari cookie utama, di-resolve ulang dari DB (fail-closed bila user hilang). */
export const getAdminSession = cache(async (): Promise<UserPayload | null> => {
  const cookieStore = await cookies();
  return resolveLiveSession(cookieStore.get(COOKIE_NAME)?.value);
});

/** true bila request saat ini sedang dalam mode "login as user". */
export async function getImpersonation(): Promise<ImpersonatePayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(IMPERSONATE_COOKIE_NAME)?.value;
  return token ? resolveImpersonation(token, await getAdminSession()) : null;
}

export async function resolveImpersonation(token: string | undefined, admin: UserPayload | null) {
  if (!token || admin?.role !== 'SUPERADMIN') return null;
  try {
    const { payload } = await jwtVerify(token, signingKey());
    const data = payload.data as ImpersonatePayload | undefined;
    if (admin?.role !== 'SUPERADMIN' || data?.adminId !== admin.id || typeof data.target?.id !== 'string') return null;
    const target = await liveUser(data.target.id);
    return target ? { adminId: admin.id, adminName: admin.name, target } : null;
  } catch {
    return null;
  }
}

/**
 * Sesi efektif: bila admin sedang impersonate, kembalikan data user target.
 * Dipakai oleh semua API/halaman yang sebelumnya memanggil getSession().
 */
export const getSession = cache(async (): Promise<UserPayload | null> => {
  const impersonation = await getImpersonation();
  if (impersonation) return impersonation.target;
  return getAdminSession();
});

export async function createImpersonateToken(data: ImpersonatePayload): Promise<string> {
  return new SignJWT({ data: data as unknown as Record<string, unknown> })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(signingKey());
}

export async function setImpersonateCookie(token: string) {
  const cookieStore = await cookies();
  cookieStore.set(IMPERSONATE_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 2 * 60 * 60, // 2 jam
  });
}

export async function clearImpersonateCookie() {
  const cookieStore = await cookies();
  cookieStore.set(IMPERSONATE_COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export async function setSessionCookie(token: string) {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60, // 7 days
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}
