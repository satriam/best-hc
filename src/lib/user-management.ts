import {
  AdminActor,
  AdminPermission,
  canAccessUnit,
  hasAdminPermission,
  isAdminPermission,
} from './admin-permissions';

export type Assignment = { satkerScope: string[]; adminPermissions: AdminPermission[] };
export type ManageTarget = { role: string; workUnit: string | null };
export type ManageChanges = { role?: string; satkerScope?: unknown; adminPermissions?: unknown };

/** Buang duplikat & spasi; pertahankan ejaan asli kemunculan pertama (case-insensitive). */
export function cleanScope(units: readonly string[] | null | undefined): string[] {
  const seen = new Map<string, string>();
  for (const unit of units ?? []) {
    const value = typeof unit === 'string' ? unit.trim() : '';
    if (!value) continue;
    const key = value.toUpperCase();
    if (!seen.has(key)) seen.set(key, value);
  }
  return Array.from(seen.values());
}

export function cleanPermissions(keys: readonly string[] | null | undefined): AdminPermission[] {
  return Array.from(new Set((keys ?? []).filter(isAdminPermission)));
}

const isAdminish = (role: string) => role === 'ADMIN' || role === 'SUPERADMIN';

/** Pesan error bila aktor tidak boleh membuat user baru, atau null bila boleh. */
export function decideCreate(
  actor: AdminActor,
  input: { role: string; workUnit?: string | null; satkerScope?: unknown; adminPermissions?: unknown }
): string | null {
  if (!isAdminish(actor.role)) return 'Forbidden';
  if (!hasAdminPermission(actor, 'USER_CREATE')) return 'Anda tidak punya izin USER_CREATE';
  const hasAssignments = input.satkerScope !== undefined || input.adminPermissions !== undefined;
  if (actor.role !== 'SUPERADMIN') {
    if (input.role !== 'USER') return 'Admin hanya dapat membuat USER';
    if (hasAssignments) return 'Hanya SUPERADMIN yang boleh mengatur peran/izin/scope';
  }
  if (!canAccessUnit(actor, input.workUnit ?? null)) return 'Satuan kerja di luar scope Anda';
  if (input.role !== 'ADMIN' && hasAssignments) return 'Penugasan hanya untuk ADMIN';
  return null;
}

/** Pesan error bila aktor tidak boleh mengubah target, atau null bila boleh. */
export function decideManage(
  actor: AdminActor,
  target: ManageTarget,
  changes: ManageChanges,
  otherSuperadmins: number
): string | null {
  if (!isAdminish(actor.role)) return 'Forbidden';
  if (!hasAdminPermission(actor, 'USER_UPDATE')) return 'Anda tidak punya izin USER_UPDATE';
  if (actor.role === 'ADMIN') {
    if (target.role !== 'USER') return 'Admin hanya dapat mengelola USER';
    if (!canAccessUnit(actor, target.workUnit)) return 'User berada di luar satuan kerja Anda';
  }
  const roleChanged = changes.role !== undefined && changes.role !== target.role;
  const touchesAssignments = roleChanged || changes.adminPermissions !== undefined || changes.satkerScope !== undefined;
  if (touchesAssignments && actor.role !== 'SUPERADMIN') {
    return 'Hanya SUPERADMIN yang boleh mengatur peran/izin/scope';
  }
  if (roleChanged && changes.role !== 'SUPERADMIN' && target.role === 'SUPERADMIN' && otherSuperadmins < 1) {
    return 'Minimal satu SUPERADMIN harus tetap ada';
  }
  return null;
}
