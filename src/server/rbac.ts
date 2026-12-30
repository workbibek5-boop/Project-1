/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Backend-Enforced Granular RBAC
 *
 * Roles:
 *  - super_admin (also accepts legacy account.role === 'admin')
 *  - accounts_admin
 *  - order_admin
 *  - matrix_commission_admin
 *  - inventory_admin
 *  - support_admin
 *  - customer (self-scoped only)
 *  - employee (legacy label ONLY — zero admin access unless adminRoleCode is explicitly assigned!)
 */

import type { SafeAccountProfile, ServerAccount } from './storeTypes.ts';

export type AdminRoleCode =
  | 'super_admin'
  | 'accounts_admin'
  | 'order_admin'
  | 'matrix_commission_admin'
  | 'inventory_admin'
  | 'support_admin';

export type ElevaPermission =
  | 'rbac.manage'
  | 'customers.read'
  | 'customers.manage'
  | 'customers.payment_verify'
  | 'customers.credentials'
  | 'employees.manage'
  | 'orders.read'
  | 'orders.approve'
  | 'orders.reject'
  | 'orders.dispatch'
  | 'limits.read'
  | 'limits.manage'
  | 'inventory.read'
  | 'inventory.manage'
  | 'matrix.read'
  | 'matrix.manage'
  | 'purchases.read'
  | 'purchases.post'
  | 'purchases.refund'
  | 'gpg.manage'
  | 'income.read'
  | 'income.calculate'
  | 'income.approve'
  | 'income.pay'
  | 'rules.read'
  | 'rules.manage'
  | 'backups.manage'
  | 'audit.read';

export const ADMIN_ROLE_LABELS: Record<AdminRoleCode, string> = {
  super_admin: 'Super Admin',
  accounts_admin: 'Accounts Admin',
  order_admin: 'Order Admin',
  matrix_commission_admin: 'Matrix / Commission Admin',
  inventory_admin: 'Inventory Admin',
  support_admin: 'Support Admin',
};

const ALL_PERMISSIONS: ReadonlyArray<ElevaPermission> = [
  'rbac.manage',
  'customers.read',
  'customers.manage',
  'customers.payment_verify',
  'customers.credentials',
  'employees.manage',
  'orders.read',
  'orders.approve',
  'orders.reject',
  'orders.dispatch',
  'limits.read',
  'limits.manage',
  'inventory.read',
  'inventory.manage',
  'matrix.read',
  'matrix.manage',
  'purchases.read',
  'purchases.post',
  'purchases.refund',
  'gpg.manage',
  'income.read',
  'income.calculate',
  'income.approve',
  'income.pay',
  'rules.read',
  'rules.manage',
  'backups.manage',
  'audit.read',
];

export const ROLE_PERMISSION_MATRIX: Record<AdminRoleCode, ReadonlyArray<ElevaPermission>> = {
  super_admin: ALL_PERMISSIONS,
  accounts_admin: [
    'customers.read',
    'customers.payment_verify',
    'limits.read',
    'orders.read',
    'purchases.read',
    'purchases.post',
    'purchases.refund',
    'income.read',
    'income.calculate',
    'income.approve',
    'income.pay',
    'rules.read',
    'audit.read',
  ],
  order_admin: [
    'customers.read',
    'orders.read',
    'orders.approve',
    'orders.reject',
    'orders.dispatch',
    'limits.read',
    'limits.manage',
    'inventory.read',
    'audit.read',
  ],
  matrix_commission_admin: [
    'customers.read',
    'matrix.read',
    'matrix.manage',
    'purchases.read',
    'gpg.manage',
    'income.read',
    'income.calculate',
    'rules.read',
    'audit.read',
  ],
  inventory_admin: [
    'inventory.read',
    'inventory.manage',
    'orders.read',
    'orders.dispatch',
    'audit.read',
  ],
  support_admin: [
    'customers.read',
    'customers.credentials',
    'orders.read',
    'limits.read',
    'audit.read',
  ],
};

export function isAdminRoleCode(val: unknown): val is AdminRoleCode {
  return typeof val === 'string' && Object.prototype.hasOwnProperty.call(ROLE_PERMISSION_MATRIX, val);
}

/**
 * Resolves the authoritative admin role for backend authorization.
 * - Legacy `role === 'admin'` defaults to `super_admin` if no narrower `adminRoleCode` is set.
 * - `employeeRole` free-text labels are NEVER trusted for authorization.
 * - `role === 'employee'` receives permissions ONLY if `adminRoleCode` is explicitly set to a valid AdminRoleCode.
 * - `role === 'customer'` NEVER receives admin permissions.
 */
export function resolveEffectiveAdminRole(
  account: Pick<ServerAccount | SafeAccountProfile, 'role' | 'adminRoleCode'> | null | undefined
): AdminRoleCode | null {
  if (!account) return null;
  if (account.role === 'customer') return null;
  if (account.role === 'admin') {
    if (isAdminRoleCode(account.adminRoleCode)) return account.adminRoleCode;
    return 'super_admin';
  }
  if (account.role === 'employee' && isAdminRoleCode(account.adminRoleCode)) {
    return account.adminRoleCode;
  }
  return null;
}

export function getEffectivePermissions(
  account: Pick<ServerAccount | SafeAccountProfile, 'role' | 'adminRoleCode' | 'permissions'> | null | undefined
): ReadonlySet<ElevaPermission> {
  const effectiveRole = resolveEffectiveAdminRole(account);
  if (!effectiveRole) return new Set<ElevaPermission>();
  const perms = new Set<ElevaPermission>(ROLE_PERMISSION_MATRIX[effectiveRole]);
  // Explicit per-account permission additions are honored only if already valid permission codes
  if (Array.isArray(account?.permissions)) {
    for (const p of account.permissions) {
      if ((ALL_PERMISSIONS as ReadonlyArray<string>).includes(p)) {
        perms.add(p as ElevaPermission);
      }
    }
  }
  return perms;
}

export function hasPermission(
  account: Pick<ServerAccount | SafeAccountProfile, 'role' | 'adminRoleCode' | 'permissions'> | null | undefined,
  required: ElevaPermission | ReadonlyArray<ElevaPermission>
): boolean {
  const perms = getEffectivePermissions(account);
  if (perms.size === 0) return false;
  if (Array.isArray(required)) {
    return required.some((p) => perms.has(p));
  }
  return perms.has(required as ElevaPermission);
}
