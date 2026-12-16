/**
 * Fitur menu yang bisa di-assign admin per user (kolom `users.features`).
 * SUPERADMIN selalu melihat semua fitur. Default user baru: CUTI + SPKL.
 */
export const FEATURES = [
  { key: 'CUTI', label: 'Cuti', description: 'Pengajuan dan riwayat cuti', paths: ['/leave-requests'] },
  { key: 'SPKL', label: 'SPKL', description: 'Surat perintah kerja lembur', paths: ['/spkl'] },
  { key: 'LAPORAN', label: 'Laporan Bulanan', description: 'Generate laporan bulanan', paths: ['/laporan'] },
] as const;

export type FeatureKey = (typeof FEATURES)[number]['key'];

export const FEATURE_KEYS = FEATURES.map((f) => f.key) as FeatureKey[];
export const DEFAULT_FEATURES: FeatureKey[] = ['CUTI', 'SPKL'];

export function isFeatureKey(v: string): v is FeatureKey {
  return (FEATURE_KEYS as string[]).includes(v);
}

export const FEATURE_ACTIONS = ['CREATE', 'READ', 'UPDATE', 'DELETE'] as const;
export type FeatureAction = typeof FEATURE_ACTIONS[number];
export const actionGrants = (key: FeatureKey) => FEATURE_ACTIONS.map(action => `${key}_${action}`);
export const validGrants = FEATURE_KEYS.flatMap(key => [key, ...actionGrants(key)]);
export const expandGrants = (grants: string[]) => [...new Set(grants.flatMap(key => isFeatureKey(key) ? actionGrants(key) : validGrants.includes(key) ? [key] : []))];
export function allowsAction(grants: readonly string[], key: string, action: FeatureAction) {
  return grants.includes(key) || grants.includes(`${key}_${action}`);
}
export function collapseGrants(grants: string[]) {
  const expanded = expandGrants(grants);
  return FEATURE_KEYS.flatMap(key => actionGrants(key).every(action => expanded.includes(action)) ? [key] : expanded.filter(grant => grant.startsWith(`${key}_`)));
}

export function employeeRouteAllowed(grants: readonly string[], rawPath: string, method: string) {
  let pathname: string;
  try { pathname = decodeURIComponent(rawPath); } catch { return false; }
  const [, root, ...rest] = pathname.replace(/^\/api\//, '/').split('/');
  const doc = root === 'documents';
  const key = doc ? (rest[0]?.trim().toUpperCase() === 'SPKL' ? 'SPKL' : 'CUTI') :
    ['leave-requests', 'leave-types', 'holidays', 'cuti-signers'].includes(root) ? 'CUTI' :
    ['spkl', 'spkl-signers'].includes(root) ? 'SPKL' : root === 'laporan' ? 'LAPORAN' : null;
  if (!key) return true;
  const can = (action: FeatureAction) => allowsAction(grants, key, action);
  const read = method === 'GET' || method === 'HEAD';
  if (doc) return can(read ? 'READ' : method === 'DELETE' ? 'DELETE' : 'UPDATE');
  if (read && (['holidays', 'leave-types', 'cuti-signers', 'spkl-signers'].includes(root) || ['options', 'signers', 'defaults', 'signature-layout'].includes(rest[0]))) return can('READ') || can('CREATE') || can('UPDATE');
  if (method === 'POST' && ['calculate', 'parse'].includes(rest[0])) return can('CREATE') || can('UPDATE');
  if (read && ['create', 'baru'].includes(rest[0])) return can('CREATE');
  if (read && rest[1] === 'edit') return can('UPDATE');
  if (method === 'POST' && root === 'laporan' && rest[0] === 'generate') return can('CREATE') || can('UPDATE');
  return can(read ? 'READ' : method === 'DELETE' ? 'DELETE' : method === 'POST' && !rest.length ? 'CREATE' : 'UPDATE');
}

export function hasFeature(
  user: { role: string; features?: readonly string[] | null },
  key: FeatureKey
): boolean {
  if (user.role === 'SUPERADMIN') return true;
  return user.role === 'USER' && (user.features ?? []).includes(key);
}
