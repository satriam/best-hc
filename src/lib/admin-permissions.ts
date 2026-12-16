export const ADMIN_PERMISSIONS = [
  'USER_VIEW', 'USER_MANAGE', 'CUTI_VIEW', 'CUTI_MANAGE',
  'SPKL_VIEW', 'SPKL_MANAGE', 'LAPORAN_VIEW', 'LAPORAN_MANAGE',
  'SIGNER_VIEW', 'SIGNER_MANAGE', 'MASTER_VIEW', 'MASTER_MANAGE',
  'KUOTA_VIEW', 'KUOTA_MANAGE', 'KUOTA_UPDATE', 'MASTER_UPDATE',
  'USER_CREATE', 'USER_UPDATE', 'USER_DELETE',
  'CUTI_CREATE', 'CUTI_UPDATE', 'CUTI_DELETE',
  'SPKL_CREATE', 'SPKL_UPDATE', 'SPKL_DELETE',
  'LAPORAN_CREATE', 'LAPORAN_UPDATE', 'LAPORAN_DELETE',
  'SIGNER_CREATE', 'SIGNER_UPDATE', 'SIGNER_DELETE',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];
export type AdminActor = {
  role: string;
  adminPermissions?: readonly string[] | null;
  satkerScope?: readonly string[] | null;
};

export function isAdminPermission(key: unknown): key is AdminPermission {
  return ADMIN_PERMISSIONS.some(permission => permission === key);
}

export function hasAdminPermission(actor: AdminActor, key: AdminPermission): boolean {
  if (!isAdminPermission(key)) return false;
  if (actor.role === 'SUPERADMIN') return true;
  if (actor.role !== 'ADMIN' || !Array.isArray(actor.adminPermissions)) return false;
  return actor.adminPermissions.includes(key) ||
    actor.adminPermissions.includes(key.replace(/_[A-Z]+$/, '_MANAGE'));
}

export function scopedPermission(actor: AdminActor, key: AdminPermission) {
  return hasAdminPermission(actor, key) && (actor.role === 'SUPERADMIN' ||
    actor.satkerScope?.some(unit => typeof unit === 'string' && !!unit.trim()) === true);
}

export const scopedPages = [
  ['/admin/leave-requests', 'CUTI_VIEW', 'Pengajuan Cuti'],
  ['/admin/quotas', 'KUOTA_VIEW', 'Kuota Cuti'],
  ['/admin/quota-histories', 'KUOTA_VIEW', 'Histori Kuota'],
  ['/admin/features', 'MASTER_VIEW', 'Akses Fitur'],
  ['/laporan', 'LAPORAN_VIEW', 'Laporan Bulanan'],
  ['/spkl', 'SPKL_VIEW', 'SPKL'],
  ['/admin/cuti-signers', 'SIGNER_VIEW', 'Penanda Tangan Cuti'],
  ['/admin/spkl-signers', 'SIGNER_VIEW', 'Penanda Tangan SPKL'],
  ['/admin/users', 'USER_VIEW', 'Users'],
] as const;

export function adminHome(actor: AdminActor) {
  if (actor.role === 'SUPERADMIN') return '/admin/dashboard';
  return scopedPages.find(([, key]) => scopedPermission(actor, key))?.[0] ?? '/admin/dashboard';
}

export function unitFilter(actor: AdminActor, key: AdminPermission) {
  if (actor.role === 'SUPERADMIN') return {};
  return { workUnit: { in: scopedPermission(actor, key) ? (actor.satkerScope ?? []).flatMap(u => typeof u === 'string' && u.trim() ? [u.trim()] : []) : [], mode: 'insensitive' as const } };
}

export function canAccessUnit(actor: AdminActor, unit: string | null | undefined): boolean {
  if (actor.role === 'SUPERADMIN') return true;
  const target = unit?.trim().toUpperCase();
  return actor.role === 'ADMIN' && !!target && Array.isArray(actor.satkerScope) &&
    actor.satkerScope.some(value => typeof value === 'string' && value.trim().toUpperCase() === target);
}
