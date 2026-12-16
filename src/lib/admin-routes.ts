import { scopedPages, scopedPermission, type AdminActor, type AdminPermission } from './admin-permissions';

const id = '[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}';
const rules: readonly [string, string, ...AdminPermission[]][] = [
  ['GET', '/api/users', 'USER_VIEW'], ['POST', '/api/users', 'USER_CREATE'],
  ['GET', `/api/users/${id}`, 'USER_VIEW'], ['PUT', `/api/users/${id}`, 'USER_UPDATE'], ['DELETE', `/api/users/${id}`, 'USER_DELETE'],
  ['PUT', `/api/users/${id}/features`, 'MASTER_UPDATE'],
  ['GET', `/admin/leave-requests/${id}`, 'CUTI_VIEW'],
  ['GET', '/admin/leave-requests/create', 'CUTI_CREATE'], ['GET', `/admin/leave-requests/${id}/edit`, 'CUTI_UPDATE'],
  ['GET', `/api/leave-requests(?:/${id}|/options)?`, 'CUTI_VIEW'],
  ['POST', '/api/leave-requests/calculate', 'CUTI_VIEW'], ['POST', '/api/leave-requests', 'CUTI_CREATE'],
  ['PUT', `/api/leave-requests/${id}`, 'CUTI_UPDATE'], ['DELETE', `/api/leave-requests/${id}`, 'CUTI_DELETE'], ['PATCH', `/api/leave-requests/${id}/status`, 'CUTI_UPDATE'],
  ['GET', '/api/holidays', 'CUTI_VIEW'], ['GET', '/api/leave-types', 'CUTI_VIEW', 'KUOTA_VIEW'],
  ['GET|POST', '/api/users/import', 'USER_CREATE'],
  ['GET', '/api/(?:quotas|quota-histories)', 'KUOTA_VIEW'], ['PUT', `/api/quotas/${id}`, 'KUOTA_UPDATE'],
  ['POST', '/api/quotas/(?:sync|reset-annual)', 'KUOTA_UPDATE'],
  ['GET', `/spkl/${id}`, 'SPKL_VIEW'], ['GET', `/api/spkl(?:/${id})?`, 'SPKL_VIEW'],
  ['GET', '/api/cuti-signers', 'SIGNER_VIEW', 'CUTI_VIEW'], ['GET', '/api/spkl-signers', 'SIGNER_VIEW', 'SPKL_VIEW'],
  ['GET', `/api/(?:cuti|spkl)-signers/(?:${id}|user-options)`, 'SIGNER_VIEW'],
  ['GET', '/spkl/create', 'SPKL_CREATE'], ['GET', `/spkl/${id}/edit`, 'SPKL_UPDATE'], ['GET', '/api/spkl/employees', 'SPKL_CREATE', 'SPKL_UPDATE'],
  ['POST', '/api/spkl', 'SPKL_CREATE'], ['PATCH', `/api/spkl/${id}(?:/status)?`, 'SPKL_UPDATE'], ['DELETE', `/api/spkl/${id}`, 'SPKL_DELETE'],
  ['GET|POST', '/api/(?:cuti|spkl)-signers/library', 'SIGNER_CREATE'],
  ['POST', '/api/(?:cuti|spkl)-signers', 'SIGNER_CREATE'], ['PUT|PATCH', `/api/(?:cuti|spkl)-signers/${id}`, 'SIGNER_UPDATE'], ['DELETE', `/api/(?:cuti|spkl)-signers/${id}`, 'SIGNER_DELETE'],
  ['GET', '/api/laporan/(?:signers|defaults)', 'LAPORAN_VIEW', 'LAPORAN_CREATE', 'LAPORAN_UPDATE'],
  ['GET', `/laporan/${id}`, 'LAPORAN_VIEW'], ['GET', '/laporan/baru', 'LAPORAN_CREATE'], ['GET', `/laporan/${id}/edit`, 'LAPORAN_UPDATE'],
  ['GET', `/api/laporan(?:/${id}(?:/preview)?)?`, 'LAPORAN_VIEW'],
  ['PUT', `/api/laporan/${id}`, 'LAPORAN_UPDATE'], ['DELETE', `/api/laporan/${id}`, 'LAPORAN_DELETE'],
  ['POST', '/api/laporan/parse', 'LAPORAN_CREATE', 'LAPORAN_UPDATE'], ['POST', '/api/laporan/generate', 'LAPORAN_CREATE'], ['POST', `/api/laporan/${id}/(?:generate|selesai)`, 'LAPORAN_UPDATE'],
];
const compiled = rules.map(([methods, path, ...permissions]) => ({ methods: methods.split('|'), path: new RegExp(`^${path}$`), permissions }));

export function scopedRouteAllowed(actor: AdminActor, pathname: string, method: string) {
  const verb = method === 'HEAD' ? 'GET' : method;
  return (verb === 'GET' && scopedPages.some(([path, key]) => path === pathname && scopedPermission(actor, key))) ||
    compiled.some(rule => rule.methods.includes(verb) && rule.path.test(pathname) && rule.permissions.some(key => scopedPermission(actor, key)));
}
