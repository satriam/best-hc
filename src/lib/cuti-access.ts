import { scopedPermission, unitFilter, type AdminActor } from './admin-permissions';

export function leaveMutationScope(actor: AdminActor & { id: string }, key: 'CUTI_UPDATE' | 'CUTI_DELETE' = 'CUTI_UPDATE') {
  return actor.role === 'USER' ? { userId: actor.id } : { user: unitFilter(actor, key) };
}

export function canSetLeaveStatus(actor: AdminActor, status: string) {
  return actor.role === 'USER' ? status === 'CANCELLED' : scopedPermission(actor, 'CUTI_UPDATE');
}
