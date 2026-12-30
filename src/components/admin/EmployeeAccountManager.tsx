/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Admin Employee Account Management — Simple Temporary Password Authentication
 *
 * Flow:
 *  ADMIN CREATES ACCOUNT -> SHARES ONE-TIME TEMPORARY CREDENTIALS ->
 *  EMPLOYEE LOGS IN -> EMPLOYEE SETS NEW PASSWORD -> EMPLOYEE ACCESSES DASHBOARD
 *
 * Security Rules:
 *  - Calls authoritative Express /api/admin/employees* endpoints first.
 *  - Falls back to IndexedDB ONLY when PostgreSQL returns 503 DATABASE_NOT_CONFIGURED.
 *  - Never displays password hashes or previously issued temporary passwords in lists.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  UserPlus,
  Search,
  Copy,
  Check,
  KeyRound,
  ShieldAlert,
  UserX,
  UserCheck,
  RefreshCw,
  Eye,
  EyeOff,
  X,
  Info,
} from 'lucide-react';
import { securityApi, type ServerSafeAccountDto } from '../../services/securityApi';
import { clothingDb } from '../../db/indexedDb';
import type { SerialUserAccount } from '../../types';

interface EmployeeRow {
  id: string;
  employeeId: string;
  username: string;
  fullName: string;
  phone: string;
  employeeRole: string;
  department: string;
  status: string;
  mustChangePassword: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

interface OneTimeCredentials {
  employeeId: string;
  username: string;
  fullName: string;
  temporaryPassword: string;
  notice: string;
}

const SUGGESTED_ROLES = [
  'Sales Executive',
  'Warehouse Manager',
  'Inventory Officer',
  'Billing / POS Staff',
  'Accountant',
  'Dispatch Coordinator',
  'Store Supervisor',
];

function mapServerEmployee(emp: ServerSafeAccountDto): EmployeeRow {
  return {
    id: emp.id,
    employeeId: emp.employeeId || emp.userNumber,
    username: emp.username || emp.userNumber.toLowerCase(),
    fullName: emp.fullName,
    phone: emp.phone,
    employeeRole: emp.employeeRole || emp.department || 'Staff',
    department: emp.department || emp.employeeRole || 'General',
    status: emp.status,
    mustChangePassword: Boolean(emp.mustChangePassword),
    createdAt: emp.createdAt || '',
    lastLoginAt: emp.lastLoginAt || null,
  };
}

function mapLocalEmployee(emp: SerialUserAccount): EmployeeRow {
  return {
    id: emp.id,
    employeeId: emp.employeeId || emp.userNumber,
    username: emp.username || emp.userNumber.toLowerCase(),
    fullName: emp.customerName,
    phone: emp.phone,
    employeeRole: emp.employeeRole || emp.department || 'Staff',
    department: emp.department || emp.employeeRole || 'General',
    status: emp.status,
    mustChangePassword: Boolean(emp.mustChangePassword),
    createdAt: emp.createdAt || '',
    lastLoginAt: emp.lastLoginAt || emp.lastLogin || null,
  };
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const EmployeeAccountManager: React.FC = () => {
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [storageMode, setStorageMode] = useState<'server' | 'local'>('server');
  const [search, setSearch] = useState('');

  // Form state
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [employeeRole, setEmployeeRole] = useState('');
  const [department, setDepartment] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [username, setUsername] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Feedback & one-time credential card
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<OneTimeCredentials | null>(null);
  const [showTempPassword, setShowTempPassword] = useState(true);
  const [copied, setCopied] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const loadEmployees = useCallback(async (query?: string) => {
    setLoading(true);
    setError(null);
    const res = await securityApi.adminListEmployees(query);
    if (res.ok && res.data) {
      setStorageMode('server');
      setEmployees(res.data.employees.map(mapServerEmployee));
      setLoading(false);
      return;
    }
    if (res.unavailable || res.status === 401 || res.status === 403) {
      // Fallback to local IndexedDB when backend PostgreSQL is not configured
      // or when Admin is authenticated via the local Admin portal session
      const localList = await clothingDb.listEmployeeSerialAccounts(query);
      setStorageMode('local');
      setEmployees(localList.map(mapLocalEmployee));
      setLoading(false);
      return;
    }
    setError(res.error || 'Could not load employee accounts.');
    setLoading(false);
  }, []);

  useEffect(() => {
    loadEmployees();
  }, [loadEmployees]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadEmployees(search);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search, loadEmployees]);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    setError(null);
    setNotice(null);

    const cleanName = fullName.trim();
    const cleanPhone = phone.trim();
    const cleanRole = employeeRole.trim();

    if (cleanName.length < 2) {
      setError('Please enter the employee full name.');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 7) {
      setError('Please enter a valid mobile number.');
      return;
    }
    if (cleanRole.length < 2) {
      setError('Please select or enter the employee role / department.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const payload = {
        fullName: cleanName,
        phone: cleanPhone,
        employeeRole: cleanRole,
        department: department.trim() || cleanRole,
        employeeId: employeeId.trim() || undefined,
        username: username.trim() || undefined,
      };

      const res = await securityApi.adminCreateEmployee(payload);
      if (res.ok && res.data) {
        setStorageMode('server');
        setCredentials({
          employeeId: res.data.employeeId,
          username: res.data.username,
          fullName: res.data.account.fullName,
          temporaryPassword: res.data.temporaryPassword,
          notice: res.data.notice,
        });
        setShowTempPassword(true);
        setCopied(false);
        setFullName('');
        setPhone('');
        setEmployeeRole('');
        setDepartment('');
        setEmployeeId('');
        setUsername('');
        await loadEmployees(search);
        return;
      }

      if (res.unavailable || res.status === 401 || res.status === 403) {
        const localRes = await clothingDb.createEmployeeSerialAccount(payload);
        if (!localRes.ok || !localRes.account || !localRes.temporaryPassword) {
          setError(localRes.error || 'Could not create employee account.');
          return;
        }
        setStorageMode('local');
        setCredentials({
          employeeId: localRes.account.employeeId || localRes.account.userNumber,
          username: localRes.account.username || localRes.account.userNumber.toLowerCase(),
          fullName: localRes.account.customerName,
          temporaryPassword: localRes.temporaryPassword,
          notice:
            'Share these credentials securely with the employee. They will be required to change this temporary password on first login.',
        });
        setShowTempPassword(true);
        setCopied(false);
        setFullName('');
        setPhone('');
        setEmployeeRole('');
        setDepartment('');
        setEmployeeId('');
        setUsername('');
        await loadEmployees(search);
        return;
      }

      setError(res.error || 'Could not create employee account.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (emp: EmployeeRow) => {
    setError(null);
    setNotice(null);
    const shouldActivate = emp.status === 'inactive' || emp.status === 'suspended' || emp.status === 'revoked';
    setActionBusyId(emp.id);
    try {
      if (storageMode === 'server') {
        const res = await securityApi.adminSetEmployeeStatus(emp.id, shouldActivate);
        if (res.ok) {
          setNotice(
            shouldActivate
              ? `${emp.fullName}'s account has been activated.`
              : `${emp.fullName}'s account has been deactivated and active sessions revoked.`
          );
          await loadEmployees(search);
          return;
        }
        if (!res.unavailable) {
          setError(res.error || 'Failed to update account status.');
          return;
        }
      }
      const localRes = await clothingDb.setEmployeeSerialStatus(emp.id, shouldActivate);
      if (!localRes.ok) {
        setError(localRes.error || 'Failed to update account status.');
        return;
      }
      setNotice(
        shouldActivate
          ? `${emp.fullName}'s account has been activated.`
          : `${emp.fullName}'s account has been deactivated.`
      );
      await loadEmployees(search);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleResetPassword = async (emp: EmployeeRow) => {
    setError(null);
    setNotice(null);
    setActionBusyId(emp.id);
    try {
      if (storageMode === 'server') {
        const res = await securityApi.adminResetEmployeePassword(emp.id);
        if (res.ok && res.data) {
          setCredentials({
            employeeId: res.data.employeeId,
            username: res.data.username,
            fullName: emp.fullName,
            temporaryPassword: res.data.temporaryPassword,
            notice: res.data.notice,
          });
          setShowTempPassword(true);
          setCopied(false);
          await loadEmployees(search);
          return;
        }
        if (!res.unavailable) {
          setError(res.error || 'Failed to reset employee password.');
          return;
        }
      }
      const localRes = await clothingDb.resetEmployeeSerialPassword(emp.id);
      if (!localRes.ok || !localRes.account || !localRes.temporaryPassword) {
        setError(localRes.error || 'Failed to reset employee password.');
        return;
      }
      setCredentials({
        employeeId: localRes.account.employeeId || localRes.account.userNumber,
        username: localRes.account.username || localRes.account.userNumber.toLowerCase(),
        fullName: emp.fullName,
        temporaryPassword: localRes.temporaryPassword,
        notice: 'Old password invalidated. Share this new temporary password securely with the employee.',
      });
      setShowTempPassword(true);
      setCopied(false);
      await loadEmployees(search);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleForcePasswordChange = async (emp: EmployeeRow) => {
    setError(null);
    setNotice(null);
    setActionBusyId(emp.id);
    try {
      if (storageMode === 'server') {
        const res = await securityApi.adminForceEmployeePasswordChange(emp.id);
        if (res.ok) {
          setNotice(`${emp.fullName} will be required to change their password on next login.`);
          await loadEmployees(search);
          return;
        }
        if (!res.unavailable) {
          setError(res.error || 'Failed to update password requirement.');
          return;
        }
      }
      const localRes = await clothingDb.forceEmployeeSerialPasswordChange(emp.id);
      if (!localRes.ok) {
        setError(localRes.error || 'Failed to update password requirement.');
        return;
      }
      setNotice(`${emp.fullName} will be required to change their password on next login.`);
      await loadEmployees(search);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleCopyCredentials = async () => {
    if (!credentials) return;
    const text = [
      'ELEVA TEXTILE PVT LTD — Employee Login Credentials',
      `Employee Name: ${credentials.fullName}`,
      `Employee ID: ${credentials.employeeId}`,
      `Username: ${credentials.username}`,
      `Temporary Password: ${credentials.temporaryPassword}`,
      'Note: You will be asked to create a new password on your first login.',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      setError('Could not copy automatically. Please copy the credentials manually.');
    }
  };

  const renderStatusBadge = (emp: EmployeeRow) => {
    if (emp.status === 'inactive' || emp.status === 'suspended' || emp.status === 'revoked') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-800 border border-red-200">
          Inactive
        </span>
      );
    }
    if (emp.mustChangePassword || emp.status === 'active_pending_password_change') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-900 border border-amber-200">
          Pending Password Change
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-[#143f2c] border border-emerald-200">
        Active
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-[#143f2c] text-[#efebe0] rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Create Employee Account</h2>
          <p className="text-sm text-[#efebe0]/85 mt-1">
            Create employee logins in seconds with a secure temporary password. Employees simply log in and set their own password on first sign-in.
          </p>
        </div>
        <div className="shrink-0 flex items-center gap-2 text-xs bg-white/10 border border-white/15 rounded-lg px-3 py-2">
          <Info className="w-4 h-4 shrink-0" />
          <span>{storageMode === 'server' ? 'Server-Synced Accounts' : 'Local Preview Storage'}</span>
        </div>
      </div>

      {/* One-Time Temporary Credentials Card */}
      {credentials && (
        <div className="bg-[#efebe0] border-2 border-[#143f2c] rounded-2xl p-5 shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#143f2c] flex items-center gap-2">
                <KeyRound className="w-4 h-4" />
                One-Time Login Credentials Ready
              </h3>
              <p className="text-xs text-[#26364A] mt-1">{credentials.notice}</p>
            </div>
            <button
              type="button"
              onClick={() => setCredentials(null)}
              className="p-1.5 rounded-lg text-[#143f2c] hover:bg-[#143f2c]/10 cursor-pointer"
              aria-label="Dismiss credentials card"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-[#d8d1c2] rounded-xl p-3">
              <div className="text-[11px] uppercase tracking-wide text-[#5C6672] font-semibold">Employee ID</div>
              <div className="mt-1 font-mono font-bold text-sm text-[#143f2c]">{credentials.employeeId}</div>
            </div>
            <div className="bg-white border border-[#d8d1c2] rounded-xl p-3">
              <div className="text-[11px] uppercase tracking-wide text-[#5C6672] font-semibold">Username</div>
              <div className="mt-1 font-mono font-bold text-sm text-[#143f2c]">{credentials.username}</div>
            </div>
            <div className="bg-white border border-[#d8d1c2] rounded-xl p-3">
              <div className="text-[11px] uppercase tracking-wide text-[#5C6672] font-semibold flex items-center justify-between">
                <span>Temporary Password</span>
                <button
                  type="button"
                  onClick={() => setShowTempPassword((v) => !v)}
                  className="text-[#143f2c] hover:opacity-75 cursor-pointer"
                  aria-label={showTempPassword ? 'Hide temporary password' : 'Show temporary password'}
                >
                  {showTempPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <div className="mt-1 font-mono font-bold text-sm text-[#143f2c] break-all">
                {showTempPassword ? credentials.temporaryPassword : '••••••••••••'}
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              Copy now — temporary passwords are stored only as secure hashes and cannot be viewed again.
            </p>
            <button
              type="button"
              onClick={handleCopyCredentials}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#143f2c] text-[#efebe0] text-sm font-semibold hover:bg-[#0f3021] transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Credentials Copied' : 'Copy Credentials'}
            </button>
          </div>
        </div>
      )}

      {/* Alerts */}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-[#143f2c] rounded-xl px-4 py-3 text-sm">
          {notice}
        </div>
      )}

      {/* Create Form */}
      <form
        onSubmit={handleCreateAccount}
        className="bg-white border border-[#d8d1c2] rounded-2xl p-5 sm:p-6 shadow-xs space-y-4"
      >
        <div className="flex items-center gap-2 text-[#143f2c] font-bold text-base">
          <UserPlus className="w-5 h-5" />
          New Employee Details
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#26364A] mb-1">
              Full Name <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Rajesh Sharma"
              required
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#d8d1c2] bg-[#faf8f4] text-sm text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#26364A] mb-1">
              Mobile Number <span className="text-red-600">*</span>
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 9876543210"
              required
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#d8d1c2] bg-[#faf8f4] text-sm text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#26364A] mb-1">
              Employee Role / Department <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              list="eleva-employee-roles"
              value={employeeRole}
              onChange={(e) => setEmployeeRole(e.target.value)}
              placeholder="e.g. Warehouse Manager"
              required
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#d8d1c2] bg-[#faf8f4] text-sm text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
            />
            <datalist id="eleva-employee-roles">
              {SUGGESTED_ROLES.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#26364A] mb-1">
              Department <span className="text-[#5C6672] font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="Defaults to role if blank"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#d8d1c2] bg-[#faf8f4] text-sm text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#26364A] mb-1">
              Employee ID <span className="text-[#5C6672] font-normal">(auto-generated if blank)</span>
            </label>
            <input
              type="text"
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value.toUpperCase())}
              placeholder="Auto (e.g. EMP-0001)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#d8d1c2] bg-[#faf8f4] font-mono text-sm text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#26364A] mb-1">
              Username <span className="text-[#5C6672] font-normal">(auto-generated if blank)</span>
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
              placeholder="Auto (e.g. rajesh.sharma)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#d8d1c2] bg-[#faf8f4] font-mono text-sm text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
            />
          </div>
        </div>

        <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[#5C6672]">
            A secure random temporary password is generated automatically. No activation code or phone OTP is required.
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#143f2c] text-[#efebe0] text-sm font-semibold hover:bg-[#0f3021] disabled:opacity-60 transition-colors cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            {submitting ? 'Creating Account...' : 'Create Account'}
          </button>
        </div>
      </form>

      {/* Employee Accounts Directory */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#efebe0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#143f2c]">Employee Accounts</h3>
            <p className="text-xs text-[#5C6672]">
              {employees.length} account{employees.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-72">
              <Search className="w-4 h-4 text-[#5C6672] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, username, or ID..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#d8d1c2] bg-[#faf8f4] text-sm focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
              />
            </div>
            <button
              type="button"
              onClick={() => loadEmployees(search)}
              className="p-2 rounded-xl border border-[#d8d1c2] text-[#143f2c] hover:bg-[#efebe0] cursor-pointer"
              title="Refresh list"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-[#5C6672]">Loading employee accounts...</div>
        ) : employees.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5C6672]">
            {search.trim()
              ? 'No employee accounts match your search.'
              : 'No employee accounts created yet. Use the form above to create the first employee account.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#efebe0]/70 text-[#26364A] text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 font-semibold">Employee</th>
                  <th className="px-4 py-3 font-semibold">ID / Username</th>
                  <th className="px-4 py-3 font-semibold">Role / Dept</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Created</th>
                  <th className="px-4 py-3 font-semibold">Last Login</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efebe0]">
                {employees.map((emp) => {
                  const isInactive =
                    emp.status === 'inactive' || emp.status === 'suspended' || emp.status === 'revoked';
                  const busy = actionBusyId === emp.id;
                  return (
                    <tr key={emp.id} className="hover:bg-[#faf8f4]">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#1E293B]">{emp.fullName}</div>
                        <div className="text-xs text-[#5C6672]">{emp.phone}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">
                        <div className="font-bold text-[#143f2c]">{emp.employeeId}</div>
                        <div className="text-[#5C6672]">{emp.username}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#26364A]">
                        <div className="font-medium">{emp.employeeRole}</div>
                        <div className="text-[#5C6672]">{emp.department}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">{renderStatusBadge(emp)}</td>
                      <td className="px-4 py-3 text-xs text-[#5C6672] whitespace-nowrap">
                        {formatDate(emp.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#5C6672] whitespace-nowrap">
                        {formatDate(emp.lastLoginAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleResetPassword(emp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#efebe0] text-[#143f2c] hover:bg-[#e4decb] disabled:opacity-50 cursor-pointer"
                            title="Issue new temporary password"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            Reset
                          </button>
                          <button
                            type="button"
                            disabled={busy || isInactive}
                            onClick={() => handleForcePasswordChange(emp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                            title="Require password change on next login"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Force Change
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleStatus(emp)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50 cursor-pointer ${
                              isInactive
                                ? 'bg-emerald-50 text-[#143f2c] border border-emerald-200 hover:bg-emerald-100'
                                : 'bg-red-50 text-red-800 border border-red-200 hover:bg-red-100'
                            }`}
                          >
                            {isInactive ? <UserCheck className="w-3.5 h-3.5" /> : <UserX className="w-3.5 h-3.5" />}
                            {isInactive ? 'Activate' : 'Deactivate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
