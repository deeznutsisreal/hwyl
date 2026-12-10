import { useBusiness } from '../business/BusinessProvider'

/**
 * What each role may do in the app (see docs/PERMISSIONS.md).
 * This only decides what is SHOWN. The database enforces the same rules,
 * so a hidden button is never the protection.
 */
export type Role = 'owner' | 'manager' | 'staff' | 'cafe_manager'

export type Perm =
  | 'cafe.view'
  | 'sales.view' | 'overview.view' | 'reports.view' | 'settings.manage' | 'team.manage'
  | 'expenses.view' | 'expenses.view_all' | 'expenses.add' | 'expenses.edit_all' | 'expenses.edit_own_amount' | 'expenses.delete'
  | 'expenses.manage_lists' | 'expenses.history' | 'expenses.import'
  | 'inventory.view' | 'inventory.add' | 'inventory.edit' | 'inventory.reduce' | 'inventory.recipes' | 'inventory.settings'
  | 'operations.view' | 'attendance.view' | 'attendance.correct' | 'attendance.network'
  | 'staff.manage' | 'payroll.manage'
  | 'personal.view'

const ADMIN: '*' = '*'
const MATRIX: Record<Role, Perm[] | '*'> = {
  owner: ADMIN,
  manager: ADMIN,
  cafe_manager: [
    'cafe.view',
    'expenses.view', 'expenses.add', 'expenses.edit_own_amount',
    'inventory.view', 'inventory.add',
    'attendance.view',
    'personal.view',
  ],
  // legacy business-member "staff" role (not used by the attendance-only staff logins)
  staff: ['cafe.view', 'personal.view'],
}

export function can(role: Role | null | undefined, perm: Perm): boolean {
  if (!role) return false
  const p = MATRIX[role]
  return p === '*' || p.includes(perm)
}

export const isAdmin = (role: Role | null | undefined) => role === 'owner' || role === 'manager'
export const roleLabel = (role: Role | null | undefined) =>
  role === 'owner' ? 'Owner (Admin)' : role === 'manager' ? 'Admin' : role === 'cafe_manager' ? 'Cafe Manager' : 'Staff'

/** Which permission opens each page. */
export const ROUTE_PERM: Record<string, Perm> = {
  '/': 'cafe.view',
  '/overview': 'overview.view',
  '/sales': 'sales.view',
  '/expenses': 'expenses.view',
  '/inventory': 'inventory.view',
  '/operations': 'attendance.view',
  '/personal': 'personal.view',
  '/reports': 'reports.view',
  '/settings': 'settings.manage',
}

export function usePerms() {
  const { role } = useBusiness()
  return { role: role as Role, can: (p: Perm) => can(role as Role, p), admin: isAdmin(role as Role) }
}
