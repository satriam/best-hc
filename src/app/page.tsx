import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { adminHome } from '@/lib/admin-permissions';

export default async function HomePage() {
  const session = await getSession();

  if (!session) {
    redirect('/login');
  }

  redirect(session.role === 'USER' ? '/dashboard' : adminHome(session));
}
