import { NextResponse, type NextRequest } from 'next/server';
import { resolveLiveSession, resolveImpersonation } from '@/lib/auth';
import { employeeRouteAllowed } from '@/lib/features';
import { adminHome } from '@/lib/admin-permissions';
import { scopedRouteAllowed } from '@/lib/admin-routes';

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const admin = await resolveLiveSession(request.cookies.get('besthcm_session')?.value);
  const impersonation = await resolveImpersonation(request.cookies.get('besthcm_impersonate')?.value, admin);
  const user = impersonation?.target ?? admin;
  const redirect = (path: string) => NextResponse.redirect(new URL(path, request.url));
  const forbidden = () => NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  if (pathname === '/' || pathname === '/login') {
    if (!user) return pathname === '/' ? redirect('/login') : NextResponse.next();
    return redirect(user.role === 'USER' ? '/dashboard' : adminHome(user));
  }
  if (!user && pathname.startsWith('/api/') && !pathname.startsWith('/api/auth/') && !pathname.startsWith('/api/cron/')) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  if (user?.role === 'USER' && !employeeRouteAllowed(user.features ?? [], pathname, request.method)) return forbidden();
  if (user?.role === 'ADMIN') {
    const read = ['GET', 'HEAD'].includes(request.method);
    if ((pathname === '/api/auth/logout' && request.method === 'POST') || (pathname === '/api/auth/me' && read)) return NextResponse.next();
    // Persetujuan cuti: hak dicek di service (akun penanda tangan / admin satker), bukan izin modul.
    if (/^\/(api\/leave-approvals(\/[^/]+)?|approvals)$/.test(pathname)) return NextResponse.next();
    // Lonceng notifikasi: setiap akun hanya mengakses notifikasinya sendiri (disaring per sesi di route).
    if (/^\/api\/notifications(\/stream)?$/.test(pathname)) return NextResponse.next();
    if (pathname === '/api/admin/impersonate/stop' && request.method === 'POST' && admin?.role === 'SUPERADMIN') return NextResponse.next();
    if (read && ['/dashboard', '/admin', '/admin/dashboard'].includes(pathname)) {
      const home = adminHome(user);
      return pathname === home ? NextResponse.next() : redirect(home);
    }
    return scopedRouteAllowed(user, pathname, request.method) ? NextResponse.next() : forbidden();
  }
  if (/^\/(admin|dashboard|profile|leave-requests|spkl|laporan|approvals)(\/|$)/.test(pathname)) {
    if (!user) return redirect('/login');
    if (pathname.startsWith('/admin') && user.role !== 'SUPERADMIN') return redirect('/dashboard');
  }
  return NextResponse.next();
}

export const config = { matcher: ['/((?!_next/static/|_next/image$|favicon.ico$|icon.svg$).*)'] };
