/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Simplified Employee & Customer Login Gateway
 *
 * Supports:
 *  - Username, Employee ID, or User ID + Password
 *  - Admin-created employee accounts with temporary passwords (automatically routed
 *    to "Create Your New Password" on first login)
 *  - Existing Admin-issued customer accounts
 *  - Zero self-registration, zero activation-code friction, zero Forgot Password bypass
 */

import React, { useState, useRef } from 'react';
import { clothingDb, hashPassword } from '../../db/indexedDb';
import { securityApi } from '../../services/securityApi';
import type { SerialUserAccount } from '../../types';
import { CompanyBrandMark } from '../common/CompanyBrandMark';
import {
  User,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';

interface CustomerAuthGatewayProps {
  onLoginSuccess: (user: SerialUserAccount) => void;
  onOpenAdminLogin: () => void;
  onBrowseGuest?: () => void;
  onOpenSampleDemo?: () => void;
  businessName?: string;
  logoUrl?: string;
  slogan?: string;
}

export const CustomerAuthGateway: React.FC<CustomerAuthGatewayProps> = ({
  onLoginSuccess,
  onOpenAdminLogin,
  onBrowseGuest,
  onOpenSampleDemo,
  businessName = 'ELEVA TEXTILE PVT LTD',
  logoUrl,
  slogan = 'Style. Quality. Elegance.',
}) => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setLoginError(null);

    const trimmedId = identifier.trim();
    if (!trimmedId) {
      setLoginError('Please enter your Member ID, Username, or Employee ID.');
      return;
    }
    if (!password) {
      setLoginError('Please enter your password.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      // 1. Authoritative server-side login (HttpOnly cookie + scrypt check)
      const serverRes = await securityApi.customerLogin(trimmedId, password);
      if (serverRes.ok && serverRes.data?.account) {
        const acct = serverRes.data.account;
        const mustChange = Boolean(serverRes.data.mustChangePassword ?? acct.mustChangePassword);
        const profileCompleted = Boolean(serverRes.data.profileCompleted ?? acct.profileCompleted ?? acct.profileCompletedAt);
        onLoginSuccess({
          id: acct.id,
          userNumber: acct.userNumber,
          customerId: acct.id,
          customerName: acct.fullName,
          businessName: acct.businessName || acct.department || acct.fullName,
          phone: acct.phone,
          email: acct.email || '',
          address: acct.address || undefined,
          city: acct.city || undefined,
          state: acct.state || undefined,
          postalCode: acct.postalCode || undefined,
          alternatePhone: acct.alternatePhone || undefined,
          nomineeName: acct.nomineeName || undefined,
          profileCompletedAt: acct.profileCompletedAt || undefined,
          profileCompleted: acct.role === 'customer' ? profileCompleted : true,
          category: acct.packageCategory,
          pricingCategory: acct.pricingCategory,
          accountRole: acct.role,
          employeeId: acct.employeeId || undefined,
          username: acct.username || undefined,
          department: acct.department || undefined,
          employeeRole: acct.employeeRole || undefined,
          mustChangePassword: mustChange,
          status:
            mustChange || acct.status === 'active_pending_password_change'
              ? 'active_pending_password_change'
              : acct.status === 'active'
              ? 'active'
              : 'inactive',
          passwordHash: '',
          salt: '',
          paymentVerified: acct.paymentVerified,
          paymentVerifiedAt: acct.paymentVerifiedAt || undefined,
          treeLineHeadCode: acct.treeLineHeadCode || undefined,
          treeLineAlphabet: acct.treeLineAlphabet || undefined,
          createdAt: acct.createdAt || new Date().toISOString(),
          updatedAt: acct.updatedAt || new Date().toISOString(),
          lastLogin: new Date().toISOString(),
          lastLoginAt: acct.lastLoginAt || new Date().toISOString(),
        });
        return;
      }

      if (!serverRes.unavailable) {
        setLoginError(serverRes.error || 'Invalid username, ID, or password.');
        return;
      }
      if (import.meta.env.PROD) {
        setLoginError('Authentication database is not configured. Please contact Administration.');
        return;
      }

      // 2. Local preview fallback (ONLY when PostgreSQL returns 503 DATABASE_NOT_CONFIGURED)
      let user = await clothingDb.findSerialUserByIdentifier(trimmedId);

      if (!user) {
        const cust = await clothingDb.getCustomerBySerial(trimmedId.toUpperCase());
        if (cust) {
          const allUsers = await clothingDb.getAllSerialUsers();
          user =
            allUsers.find(
              (u) =>
                u.customerId === cust.id ||
                u.userNumber.toUpperCase() === cust.serialNumber.toUpperCase()
            ) || undefined;

          if (!user && cust.passwordHash && cust.salt) {
            user = {
              id: `usr-${cust.id}`,
              userNumber: cust.serialNumber,
              customerId: cust.id,
              customerName: cust.name,
              businessName: cust.businessName || cust.name,
              phone: cust.phone || '',
              email: cust.email || '',
              category: cust.category,
              status: cust.status === 'active' ? 'active' : 'suspended',
              passwordHash: cust.passwordHash,
              salt: cust.salt,
              paymentVerified: cust.paymentVerified,
              paymentVerifiedAt: cust.paymentVerifiedAt,
              paymentVerifiedBy: cust.paymentVerifiedBy,
              treeLineHeadId: cust.treeLineHeadId,
              treeLineHeadCode: cust.treeLineHeadCode,
              treeLineHeadName: cust.treeLineHeadName,
              treeLineAlphabet: cust.treeLineAlphabet,
              createdAt: cust.createdAt || new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            await clothingDb.saveSerialUser(user);
          }
        }
      }

      if (!user) {
        setLoginError('Invalid username, Employee ID, or password.');
        return;
      }

      if (user.status === 'revoked' || user.status === 'inactive') {
        setLoginError('This account is deactivated. Please contact Administration.');
        return;
      }

      if (user.status === 'suspended') {
        setLoginError('Your account is currently suspended. Please contact Administration.');
        return;
      }

      if (user.accountRole !== 'employee' && user.status === 'pending_activation') {
        setLoginError('This account has not been activated yet. Please contact Administration.');
        return;
      }

      if (user.accountRole !== 'employee' && user.customerId) {
        const linkedCust = await clothingDb.getCustomer(user.customerId);
        if (linkedCust) {
          if (linkedCust.isArchived) {
            setLoginError('This account has been archived by Administration and cannot sign in.');
            return;
          }
          const cApproval = String(linkedCust.approvalStatus || '');
          const cStatus = String(linkedCust.status || '');
          if (cApproval === 'pending') {
            setLoginError('This account is pending Admin approval.');
            return;
          }
          if (cApproval === 'rejected' || cStatus === 'rejected') {
            setLoginError('This account is not approved for sign-in. Contact Administration.');
            return;
          }
          if (linkedCust.paymentVerified === false) {
            setLoginError('Package payment must be verified by Administration before signing in.');
            return;
          }
        }
      }

      const enteredHash = await hashPassword(password, user.salt);
      if (enteredHash !== user.passwordHash) {
        setLoginError('Invalid username, Employee ID, or password.');
        return;
      }

      const now = new Date().toISOString();
      const updatedUser: SerialUserAccount = {
        ...user,
        lastLogin: now,
        lastLoginAt: now,
      };
      clothingDb.saveSerialUser(updatedUser).catch(() => {});
      onLoginSuccess(updatedUser);
    } catch (err: any) {
      setLoginError(err?.message || 'Sign-in failed. Please try again.');
    } finally {
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  };

  return (
    <div className="min-h-[82vh] flex items-center justify-center py-8 px-4 sm:px-6">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-lg border border-[#d8d1c2] overflow-hidden">
        {/* Brand Header */}
        <div className="bg-[#143f2c] text-white p-6 sm:p-7 text-center">
          <div className="flex justify-center">
            <CompanyBrandMark
              logoUrl={logoUrl}
              companyName={businessName}
              slogan={slogan}
              variant="dark"
              size="lg"
            />
          </div>
          <p className="text-[11px] text-[#efebe0]/85 mt-2 max-w-xs mx-auto tracking-wide">
            Official Employee &amp; Store Portal
          </p>

          <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/20 border border-[#c6a87b]/35 text-[11px] text-[#efebe0]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#c6a87b]" />
            <span>Admin-Issued Account Access</span>
          </div>
        </div>

        {/* Simple Login Form */}
        <div className="p-6 sm:p-7 space-y-5">
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <h3 className="text-lg font-bold text-[#143f2c]">Sign In</h3>
              <p className="text-xs text-[#5C6672] mt-0.5">
                Enter your Admin-issued Customer ID, Username, or Employee ID and password. First-time users will be asked to create a personal password.
              </p>
            </div>

            {loginError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{loginError}</span>
              </div>
            )}

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-[#143f2c] mb-1">
                  Customer ID, Username, or Employee ID
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#5C6672] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. C-0001, ELV-C-0001, rajesh.sharma, or EMP-0001"
                    autoComplete="username"
                    className="w-full min-h-[44px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl pl-9 pr-3 py-2 text-sm text-[#143f2c] focus:bg-white focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c] focus:outline-none transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#143f2c] mb-1">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#5C6672] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    className="w-full min-h-[44px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl pl-9 pr-11 py-2 text-sm text-[#143f2c] focus:bg-white focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c] focus:outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] flex items-center justify-center text-[#5C6672] hover:text-[#143f2c] cursor-pointer rounded-lg"
                    title={showPassword ? 'Hide password' : 'Show password'}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[44px] py-2.5 px-4 bg-[#143f2c] hover:bg-[#0f3021] disabled:bg-slate-400 text-[#efebe0] font-bold text-sm rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>{isSubmitting ? 'Signing In...' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="p-3 bg-[#efebe0]/60 border border-[#d8d1c2] rounded-xl text-[11px] text-[#26364A] leading-relaxed text-center">
              First time logging in? Sign in with the temporary password shared by Admin — you will be asked to create your new password right away.
            </div>

            <div className="text-center text-[11px] text-[#5C6672]">
              Forgot your password or need an account? Please contact your Eleva Textile Administrator.
            </div>
          </form>

          {/* Guest Browsing & Sample Demo */}
          {(onBrowseGuest || onOpenSampleDemo) && (
            <div className="pt-3 border-t border-[#d8d1c2] space-y-2 text-xs">
              {onBrowseGuest && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-400 text-[11px]">Just looking around?</span>
                  <button
                    type="button"
                    onClick={onBrowseGuest}
                    className="text-[#143f2c] font-semibold underline text-xs cursor-pointer"
                  >
                    Browse Storefront as Guest &rarr;
                  </button>
                </div>
              )}
              {onOpenSampleDemo && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-400 text-[11px]">New to wholesale structure?</span>
                  <button
                    type="button"
                    onClick={onOpenSampleDemo}
                    className="text-[#143f2c] font-semibold underline text-[11px] cursor-pointer"
                  >
                    View How It Works (Sample Demo) &rarr;
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer with Explicit Admin Portal Login */}
        <div className="p-3.5 bg-[#efebe0]/70 border-t border-[#d8d1c2] text-center flex items-center justify-between px-6 text-xs text-slate-500">
          <span className="text-[11px]">
            © {new Date().getFullYear()} {businessName}
          </span>
          <button
            type="button"
            onClick={onOpenAdminLogin}
            className="text-[11px] text-[#143f2c] font-semibold flex items-center gap-1 cursor-pointer hover:underline"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Admin Portal Login</span>
          </button>
        </div>
      </div>
    </div>
  );
};
