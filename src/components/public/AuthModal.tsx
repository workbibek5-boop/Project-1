/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { clothingDb, hashPassword } from '../../db/indexedDb';
import { securityApi } from '../../services/securityApi';
import { SerialUserAccount } from '../../types';
import { CompanyBrandMark } from '../common/CompanyBrandMark';
import { AdminOwnerRecoveryResetPanel } from '../admin/AdminOwnerRecoveryResetPanel';
import {
  X,
  Lock,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Building,
  UserCheck,
  HelpCircle,
  Sparkles,
  UserPlus,
  ShieldAlert,
  Phone,
  Copy,
  Check,
  User,
  ArrowRight,
  Eye,
  EyeOff,
} from 'lucide-react';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeUser?: SerialUserAccount | null;
  onLoginSuccess?: (user: SerialUserAccount) => void;
  onAdminLoginSuccess?: () => void;
  initialMode?: 'login' | 'register' | 'admin' | 'activate' | 'forgot';
  logoUrl?: string;
  companyName?: string;
  slogan?: string;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  activeUser,
  onLoginSuccess,
  onAdminLoginSuccess,
  initialMode = 'login',
  logoUrl,
  companyName,
  slogan,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'admin' | 'activate' | 'forgot'>(initialMode);

  // Employee / Customer Login form state
  const [userNumber, setUserNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Customer Registration removed: User IDs are issued by Admin only.

  // Admin Login & Master Setup state
  const [adminUserNumber, setAdminUserNumber] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [showAdminRecovery, setShowAdminRecovery] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminSuccess, setAdminSuccess] = useState(false);
  const [isServerBackendAvailable, setIsServerBackendAvailable] = useState<boolean>(false);
  const [isOwnerClaimAvailable, setIsOwnerClaimAvailable] = useState<boolean>(false);
  const [claimFullName, setClaimFullName] = useState('');
  const [claimEmail, setClaimEmail] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimConfirmPassword, setClaimConfirmPassword] = useState('');
  const [showClaimPassword, setShowClaimPassword] = useState(false);
  const [isPinConfigured, setIsPinConfigured] = useState<boolean>(true);
  const [setupPin, setSetupPin] = useState('');
  const [setupConfirmPin, setSetupConfirmPin] = useState('');

  // Activation / Set Password form state
  const [actUserNumber, setActUserNumber] = useState('');
  const [actRegisteredName, setActRegisteredName] = useState('');
  const [actRegisteredPhone, setActRegisteredPhone] = useState('');
  const [actCode, setActCode] = useState('');
  const [actPassword, setActPassword] = useState('');
  const [actConfirmPassword, setActConfirmPassword] = useState('');
  const [showActPassword, setShowActPassword] = useState(false);
  const [showActConfirmPassword, setShowActConfirmPassword] = useState(false);
  const [actSuccess, setActSuccess] = useState(false);
  const [actError, setActError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      clothingDb.isOwnerPinConfigured().then(setIsPinConfigured);
      setIsOwnerClaimAvailable(false);
      securityApi.getHealth().then(async (res) => {
        const dbReady = Boolean(res.ok && res.data?.database?.status === 'ok');
        setIsServerBackendAvailable(dbReady);
        if (dbReady) {
          const statusRes = await securityApi.getAdminSetupStatus();
          setIsOwnerClaimAvailable(Boolean(statusRes.ok && statusRes.data?.claimAvailable));
        }
      });
      setMode(
        initialMode === 'register' || initialMode === 'forgot'
          ? 'login'
          : initialMode
      );
      setLoginError(null);
      setAdminError(null);
      setAdminSuccess(false);
      setActError(null);
      setActSuccess(false);
      setAdminUserNumber('');
      setAdminPin('');
      setShowAdminRecovery(false);
      setClaimFullName('');
      setClaimEmail('');
      setClaimPassword('');
      setClaimConfirmPassword('');
      setShowClaimPassword(false);
      setSetupPin('');
      setSetupConfirmPin('');
    } else {
      setPassword('');
      setShowPassword(false);
      setAdminUserNumber('');
      setAdminPin('');
      setShowAdminRecovery(false);
      setClaimPassword('');
      setClaimConfirmPassword('');
      setShowClaimPassword(false);
      setSetupPin('');
      setSetupConfirmPin('');
      setActCode('');
      setActPassword('');
      setActConfirmPassword('');
      setShowActPassword(false);
      setShowActConfirmPassword(false);
    }
  }, [isOpen, initialMode]);

  if (!isOpen) return null;

  // 1. EMPLOYEE / CUSTOMER LOGIN
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setLoginError(null);
    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const trimmedId = userNumber.trim();

      // Server-first authentication (authoritative HttpOnly cookie + scrypt check)
      const serverRes = await securityApi.customerLogin(trimmedId, password);
      if (serverRes.ok && serverRes.data?.account) {
        const acct = serverRes.data.account;
        const mustChange = Boolean(serverRes.data.mustChangePassword ?? acct.mustChangePassword);
        const profileCompleted = Boolean(serverRes.data.profileCompleted ?? acct.profileCompleted ?? acct.profileCompletedAt);
        if (onLoginSuccess) {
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
        }
        onClose();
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

      // Only reached when backend PostgreSQL is unconfigured (503 DATABASE_NOT_CONFIGURED)
      const user = await clothingDb.findSerialUserByIdentifier(trimmedId);

      if (!user) {
        setLoginError('Invalid username, Employee ID, or password.');
        return;
      }

      if (user.status === 'revoked' || user.status === 'inactive') {
        setLoginError('This account is deactivated. Contact Administration.');
        return;
      }

      if (user.accountRole !== 'employee' && user.customerId) {
        const customer = await clothingDb.getCustomer(user.customerId);
        if (customer) {
          if (customer.isArchived) {
            setLoginError('This account has been archived by administration and cannot sign in.');
            return;
          }
          const cApproval = String(customer.approvalStatus || '');
          const cStatus = String(customer.status || '');
          if (cApproval === 'pending') {
            setLoginError('This account is pending Admin approval.');
            return;
          }
          if (cApproval === 'rejected' || cStatus === 'rejected') {
            setLoginError('This account was not approved. Contact Wholesale Administration.');
            return;
          }
          if (user.status === 'pending_activation' && cStatus !== 'inactive' && cStatus !== 'deactivated') {
            setLoginError('This account has not been activated yet. Use the "Set Password" tab or contact Administration.');
            return;
          }
          if (customer.paymentVerified === false) {
            setLoginError('Package payment must be verified by Administration before signing in.');
            return;
          }
        }
      } else if (user.accountRole !== 'employee' && (user.status === 'pending_activation' || user.status === 'suspended')) {
        setLoginError('This account is not active. Contact Wholesale Administration.');
        return;
      }

      // Hash password and verify
      const enteredHash = await hashPassword(password, user.salt);
      if (enteredHash !== user.passwordHash) {
        setLoginError('Invalid username, Employee ID, or password.');
        return;
      }

      const now = new Date().toISOString();
      const updatedUser: SerialUserAccount = { ...user, lastLogin: now, lastLoginAt: now };
      clothingDb.saveSerialUser(updatedUser).catch(() => {});

      if (onLoginSuccess) {
        onLoginSuccess(updatedUser);
      }
      onClose();
    } catch (err: any) {
      setLoginError(err?.message || 'Login failed. Please check network/storage connection.');
    } finally {
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  };

  // Public customer self-registration is disabled (Admin-issued User IDs only).

  // 3A. FIRST-TIME OWNER PIN SETUP (When no PIN configured yet)
  const handleInitialPinSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setAdminError(null);

    const trimmed = setupPin.trim();
    if (trimmed.length < 4) {
      setAdminError('Master Terminal PIN must be at least 4 characters/digits.');
      return;
    }
    if (setupPin !== setupConfirmPin) {
      setAdminError('Master Terminal PIN confirmation does not match. Please verify.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await clothingDb.setOwnerPin(trimmed);
      setIsPinConfigured(true);
      setAdminSuccess(true);
      if (onAdminLoginSuccess) {
        onAdminLoginSuccess();
      }
      onClose();
    } catch (err: any) {
      setAdminError(err?.message || 'Failed to initialize Master Terminal PIN.');
    } finally {
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  };

  // 3A-SERVER. ONE-TIME INITIAL OWNER CLAIM (ELEVA-OWNER — permanently locks once claimed)
  const handleOwnerClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setAdminError(null);

    if (claimPassword.length < 10) {
      setAdminError('Owner Admin password must be at least 10 characters long.');
      return;
    }
    if (claimPassword !== claimConfirmPassword) {
      setAdminError('Password confirmation does not match. Please verify.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await securityApi.claimOwnerAdmin({
        userNumber: 'ELEVA-OWNER',
        newPassword: claimPassword,
        confirmPassword: claimConfirmPassword,
        ...(claimFullName.trim() ? { fullName: claimFullName.trim() } : {}),
        ...(claimEmail.trim() ? { email: claimEmail.trim() } : {}),
      });

      if (!res.ok || !res.data?.account) {
        if (res.status === 409) {
          setIsOwnerClaimAvailable(false);
        }
        setAdminError(res.error || 'Could not complete one-time owner setup.');
        return;
      }

      setIsOwnerClaimAvailable(false);
      setClaimPassword('');
      setClaimConfirmPassword('');
      setAdminSuccess(true);
      if (onAdminLoginSuccess) {
        onAdminLoginSuccess();
      }
      onClose();
    } catch (err: any) {
      setAdminError(err?.message || 'Failed to initialize ELEVA-OWNER account.');
    } finally {
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  };

  // 3B. ADMIN LOGIN (Server-first when PostgreSQL backend is active; local PIN only on 503)
  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setAdminError(null);
    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      if (isServerBackendAvailable) {
        const trimmedAdminId = adminUserNumber.trim();
        if (!trimmedAdminId) {
          setAdminError('Please enter your Admin User ID.');
          return;
        }
        const serverRes = await securityApi.adminLogin(trimmedAdminId, adminPin);
        if (serverRes.ok && serverRes.data?.account?.role === 'admin') {
          setAdminSuccess(true);
          if (onAdminLoginSuccess) {
            onAdminLoginSuccess();
          }
          onClose();
          return;
        }
        if (!serverRes.unavailable) {
          setAdminError(serverRes.error || 'Access Denied: Invalid Admin credentials.');
          return;
        }
        // Backend became unavailable — fall through to explicit offline check notice below
        setIsServerBackendAvailable(false);
      }

      // Local offline terminal PIN check (ONLY when backend PostgreSQL is unconfigured)
      const isValid = await clothingDb.verifyOwnerPin(adminPin.trim());

      if (!isValid) {
        setAdminError(
          'Access Denied: Invalid Master Terminal PIN. Access is restricted to authorized wholesale administrators and owners.'
        );
        return;
      }

      setAdminSuccess(true);
      if (onAdminLoginSuccess) {
        onAdminLoginSuccess();
      }
      onClose();
    } catch (err: any) {
      setAdminError(err?.message || 'Admin authentication failed.');
    } finally {
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  };

  // 4. SET / ACTIVATE PASSWORD (shared strict verification path)
  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setActError(null);

    const cleanUserId = actUserNumber.trim().toUpperCase();
    const cleanName = actRegisteredName.trim();
    const cleanPhone = actRegisteredPhone.trim();
    const phoneDigits = cleanPhone.replace(/\D/g, '');
    const cleanCode = actCode.trim().toUpperCase();

    if (cleanUserId.length < 2) {
      setActError('Please enter your Admin-issued User ID.');
      return;
    }
    if (cleanName.length < 2) {
      setActError('Please enter your registered full name.');
      return;
    }
    if (phoneDigits.length < 7) {
      setActError('Please enter your valid registered phone number.');
      return;
    }
    if (actPassword.length < 8) {
      setActError('New password must be at least 8 characters long.');
      return;
    }
    if (actPassword !== actConfirmPassword) {
      setActError('Passwords do not match. Please re-enter to confirm.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const serverSetup = await securityApi.setupPassword({
        userNumber: cleanUserId,
        fullName: cleanName,
        phone: cleanPhone,
        activationCode: cleanCode || undefined,
        newPassword: actPassword,
        confirmPassword: actConfirmPassword,
      });

      if (serverSetup.ok) {
        setActSuccess(true);
        setUserNumber(serverSetup.data?.account?.userNumber || cleanUserId);
        setActPassword('');
        setActConfirmPassword('');
        setActCode('');
        return;
      }
      if (!serverSetup.unavailable) {
        setActError(serverSetup.error || 'Account verification failed.');
        return;
      }

      // Only reached when backend PostgreSQL is unconfigured (503 DATABASE_NOT_CONFIGURED)
      const result = await clothingDb.completeCustomerPasswordSetup({
        userNumber: cleanUserId,
        registeredName: cleanName,
        registeredPhone: cleanPhone,
        activationCode: cleanCode,
        newPassword: actPassword,
        confirmPassword: actConfirmPassword,
      });

      if (!result.success) {
        setActError(result.error || 'Failed to set password.');
        return;
      }

      setActSuccess(true);
      setUserNumber(result.userNumber || cleanUserId);
      setActPassword('');
      setActConfirmPassword('');
      setActCode('');
    } catch (err: any) {
      setActError(err?.message || 'Failed to set password.');
    } finally {
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#143f2c]/65">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden border border-[#d8d1c2]">
        {/* Header Bar */}
        <div className="px-6 py-4 bg-[#143f2c] text-white flex items-center justify-between">
          <div className="min-w-0">
            <CompanyBrandMark
              logoUrl={logoUrl}
              companyName={companyName}
              slogan={slogan}
              variant="dark"
              size="sm"
            />
            <p className="text-[11px] text-[#efebe0]/80 mt-0.5">Central serial authentication &amp; portal access</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[#efebe0]/80 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer transition-colors"
            aria-label="Close authentication modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 pt-3 border-b border-[#d8d1c2] flex items-center gap-2 sm:gap-4 bg-[#efebe0]/60 text-xs font-bold overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setLoginError(null);
            }}
            className={`pb-2.5 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              mode === 'login'
                ? 'border-[#143f2c] text-[#143f2c]'
                : 'border-transparent text-slate-500 hover:text-[#143f2c]'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Sign In</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('activate');
              setActError(null);
            }}
            className={`pb-2.5 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              mode === 'activate'
                ? 'border-[#143f2c] text-[#143f2c]'
                : 'border-transparent text-slate-500 hover:text-[#143f2c]'
            }`}
            title="Activate account or set your personal password"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Set Password</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('admin');
              setAdminError(null);
            }}
            className={`pb-2.5 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              mode === 'admin'
                ? 'border-[#143f2c] text-[#143f2c]'
                : 'border-transparent text-slate-500 hover:text-[#143f2c]'
            }`}
            title="Authorized Admin Desk Login"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Admin Login</span>
          </button>
        </div>

        <div className="p-6">
          {/* 1. EMPLOYEE / CUSTOMER LOGIN */}
          {mode === 'login' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#143f2c]">Sign In</h3>
                <p className="text-xs text-[#5C6672] mt-0.5">
                  Enter your Customer ID, Username, or Employee ID and password provided by Administration.
                </p>
              </div>

              {loginError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{loginError}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-[#143f2c] mb-1">
                    Customer ID, Username, or Employee ID *
                  </label>
                  <input
                    type="text"
                    required
                    value={userNumber}
                    onChange={(e) => setUserNumber(e.target.value)}
                    placeholder="e.g. C-0001, ELV-C-0001, rajesh.sharma, or EMP-0001"
                    autoComplete="username"
                    className="w-full min-h-[42px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-sm text-[#143f2c] focus:bg-white focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#143f2c] mb-1">Password *</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      autoComplete="current-password"
                      className="w-full min-h-[42px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl pl-3 pr-10 py-2 text-sm text-[#143f2c] focus:bg-white focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[34px] min-h-[34px] flex items-center justify-center text-[#5C6672] hover:text-[#143f2c] cursor-pointer rounded-lg"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-[#5C6672] pt-1">
                  First login with a temporary password will prompt you to create your new password immediately.
                </p>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] py-2.5 px-4 text-sm font-bold text-[#efebe0] bg-[#143f2c] hover:bg-[#0f3021] disabled:bg-slate-400 rounded-xl transition-colors shadow-sm mt-2 cursor-pointer"
                >
                  {isSubmitting ? 'Signing In...' : 'Sign In'}
                </button>
              </form>
            </div>
          )}

          {/* Public self-registration disabled: User IDs are issued by Admin only */}

          {/* 3. AUTHORIZED ADMIN LOGIN OR FIRST-TIME SETUP */}
          {mode === 'admin' && (
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-2 text-amber-700">
                  <ShieldCheck className="w-5 h-5" />
                  <h3 className="text-base font-bold text-slate-900">
                    {isServerBackendAvailable && isOwnerClaimAvailable
                      ? 'One-Time Owner Setup — ELEVA-OWNER'
                      : isPinConfigured || isServerBackendAvailable
                        ? 'Authorized Admin Verification'
                        : 'First-Time Admin Setup — Create Master PIN'}
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {isServerBackendAvailable && isOwnerClaimAvailable
                    ? 'No Admin account exists in PostgreSQL yet. Create your private SUPER_ADMIN password for ELEVA-OWNER. This setup locks permanently after submission.'
                    : isPinConfigured || isServerBackendAvailable
                      ? 'Access restricted to authorized wholesale administrators and owners.'
                      : 'No Master Terminal PIN is configured. As the business owner, create your private PIN to initialize and protect Admin access.'}
                </p>
              </div>

              {adminSuccess ? (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                  <h4 className="font-bold text-emerald-950 text-sm">
                    {isPinConfigured || isServerBackendAvailable ? 'Admin Access Authorized' : 'Master Terminal Initialized'}
                  </h4>
                  <p className="text-xs text-emerald-800">Redirecting to wholesale administration workspace...</p>
                </div>
              ) : isServerBackendAvailable && isOwnerClaimAvailable ? (
                <>
                  {adminError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                      <span>{adminError}</span>
                    </div>
                  )}

                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2">
                    <KeyRound className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                    <div>
                      <strong className="block font-bold">One-Time Security Setup (Super Admin)</strong>
                      <span>
                        Creates <span className="font-mono font-bold">ELEVA-OWNER</span> in PostgreSQL with a salted server-side password hash. Once created, this setup screen is permanently disabled.
                      </span>
                    </div>
                  </div>

                  <form onSubmit={handleOwnerClaim} className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Admin User ID (Fixed)
                      </label>
                      <input
                        type="text"
                        readOnly
                        value="ELEVA-OWNER"
                        className="w-full bg-slate-100 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold uppercase text-slate-800 cursor-not-allowed"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Owner Name (Optional)
                        </label>
                        <input
                          type="text"
                          value={claimFullName}
                          onChange={(e) => setClaimFullName(e.target.value)}
                          placeholder="ELEVA Owner"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Email (Optional)
                        </label>
                        <input
                          type="email"
                          value={claimEmail}
                          onChange={(e) => setClaimEmail(e.target.value)}
                          placeholder="owner@elevatextile.com"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Create Owner Password (min 10 chars) *
                      </label>
                      <div className="relative">
                        <input
                          type={showClaimPassword ? 'text' : 'password'}
                          required
                          minLength={10}
                          maxLength={200}
                          value={claimPassword}
                          onChange={(e) => setClaimPassword(e.target.value)}
                          placeholder="Choose a strong password"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 pr-9 text-xs text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowClaimPassword((v) => !v)}
                          aria-label={showClaimPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          {showClaimPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Confirm Owner Password *
                      </label>
                      <input
                        type={showClaimPassword ? 'text' : 'password'}
                        required
                        minLength={10}
                        maxLength={200}
                        value={claimConfirmPassword}
                        onChange={(e) => setClaimConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-500 disabled:bg-slate-300 rounded-xl transition-colors shadow-sm mt-2 cursor-pointer"
                    >
                      {isSubmitting ? 'Creating ELEVA-OWNER...' : 'Create ELEVA-OWNER & Enter Admin'}
                    </button>
                  </form>
                </>
              ) : !isServerBackendAvailable && !isPinConfigured ? (
                <>
                  {adminError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                      <span>{adminError}</span>
                    </div>
                  )}

                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2">
                    <KeyRound className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                    <div>
                      <strong className="block font-bold">Owner Initialization Required</strong>
                      <span>Establish a private Master PIN (4 to 8 characters). This PIN will be required whenever entering the Admin workspace or unlocking POS terminals.</span>
                    </div>
                  </div>

                  <form onSubmit={handleInitialPinSetup} className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Create Master Terminal PIN *
                      </label>
                      <input
                        type="password"
                        required
                        minLength={4}
                        maxLength={8}
                        value={setupPin}
                        onChange={(e) => setSetupPin(e.target.value)}
                        placeholder="••••••••"
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold tracking-widest text-center text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Confirm Master Terminal PIN *
                      </label>
                      <input
                        type="password"
                        required
                        minLength={4}
                        maxLength={8}
                        value={setupConfirmPin}
                        onChange={(e) => setSetupConfirmPin(e.target.value)}
                        placeholder="••••••••"
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold tracking-widest text-center text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-400 mt-1 block text-center">
                        Local preview terminal PIN (server DB not yet configured)
                      </span>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-500 disabled:bg-slate-300 rounded-xl transition-colors shadow-sm mt-3 cursor-pointer"
                    >
                      {isSubmitting ? 'Saving Master PIN...' : 'Save Master PIN & Enter Dashboard'}
                    </button>
                  </form>
                </>
              ) : (
                <>
                  {isServerBackendAvailable && showAdminRecovery ? (
                    <div className="space-y-3">
                      <AdminOwnerRecoveryResetPanel
                        key="owner-recovery-active"
                        compact
                        onResetComplete={() => {
                          setAdminUserNumber('');
                          setAdminPin('');
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setAdminUserNumber('');
                          setAdminPin('');
                          setShowAdminRecovery(false);
                        }}
                        className="w-full min-h-[42px] py-2 px-3 text-xs font-semibold text-[#143f2c] bg-[#efebe0] hover:bg-[#e6dfd0] rounded-xl cursor-pointer"
                      >
                        Back to Admin Sign In
                      </button>
                    </div>
                  ) : (
                    <>
                      {adminError && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                          <span>{adminError}</span>
                        </div>
                      )}

                      <form onSubmit={handleAdminLogin} autoComplete="off" className="space-y-3">
                        {isServerBackendAvailable && (
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              Admin User ID *
                            </label>
                            <input
                              type="text"
                              name="admin_login_id"
                              required
                              autoComplete="off"
                              autoCapitalize="characters"
                              spellCheck={false}
                              data-lpignore="true"
                              data-1p-ignore="true"
                              value={adminUserNumber}
                              onChange={(e) => setAdminUserNumber(e.target.value.toUpperCase())}
                              placeholder="Enter Admin User ID"
                              className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold uppercase text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                            />
                          </div>
                        )}

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            {isServerBackendAvailable ? 'Admin Password *' : 'Master Terminal / Owner PIN *'}
                          </label>
                          <input
                            type="password"
                            name="admin_login_password"
                            required
                            autoComplete="current-password"
                            value={adminPin}
                            onChange={(e) => setAdminPin(e.target.value)}
                            placeholder="••••••••"
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold tracking-widest text-center text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                          />
                          <span className="text-[10px] text-slate-400 mt-1 block text-center">
                            {isServerBackendAvailable
                              ? 'Verified on authoritative backend server with HttpOnly session'
                              : 'Backend database unconfigured — offline preview terminal PIN only'}
                          </span>
                        </div>

                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="w-full py-2.5 px-4 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-500 disabled:bg-slate-300 rounded-xl transition-colors shadow-sm mt-3 cursor-pointer"
                        >
                          {isSubmitting ? 'Verifying Admin Authority...' : 'Verify Admin Access'}
                        </button>
                      </form>

                      {isServerBackendAvailable && (
                        <button
                          type="button"
                          onClick={() => {
                            setAdminError(null);
                            setAdminUserNumber('');
                            setAdminPin('');
                            setShowAdminRecovery(true);
                          }}
                          className="w-full min-h-[40px] text-xs font-semibold text-[#143f2c] hover:underline cursor-pointer"
                        >
                          Owner Recovery Reset (One-Time Terminal Code)
                        </button>
                      )}

                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-600">
                        <p className="font-semibold text-slate-800 mb-0.5">Security Notice:</p>
                        <p>Customer accounts are strictly prevented from accessing admin controls or modifying wholesale settings.</p>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          {/* 4. SET / ACTIVATE PASSWORD */}
          {mode === 'activate' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#143f2c]">Set Up Password (Issued User ID)</h3>
                <p className="text-xs text-slate-500 mt-1">
                  For payment-verified accounts issued by Administration only.
                </p>
              </div>

              {actSuccess ? (
                <div className="p-5 bg-[#efebe0]/70 border border-[#143f2c]/25 rounded-2xl text-center space-y-2.5">
                  <div className="w-11 h-11 rounded-full bg-[#143f2c] text-[#efebe0] flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <h4 className="font-bold text-[#143f2c] text-sm">Account Activated</h4>
                  <p className="text-xs text-[#143f2c]/90 leading-relaxed">
                    Your Eleva Textile account has been activated successfully. You can now log in using your new password.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setActSuccess(false);
                    }}
                    className="mt-2 px-5 py-2.5 bg-[#143f2c] hover:bg-[#143f2c]/90 text-[#efebe0] font-bold text-xs rounded-xl cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <span>Go to Login</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  {actError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                      <span>{actError}</span>
                    </div>
                  )}

                  <form onSubmit={handleActivate} className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-[#143f2c] mb-1">
                        Admin-Issued User ID *
                      </label>
                      <input
                        type="text"
                        required
                        value={actUserNumber}
                        onChange={(e) => setActUserNumber(e.target.value.toUpperCase())}
                        placeholder="Enter issued User ID"
                        autoComplete="username"
                        className="w-full min-h-[40px] bg-[#efebe0]/40 border border-[#d8d1c2] rounded-xl px-3 py-2 text-xs font-mono font-bold uppercase text-[#143f2c] focus:bg-white focus:ring-2 focus:ring-[#c6a87b] focus:border-[#c6a87b] focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#143f2c] mb-1">
                          Registered Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={actRegisteredName}
                          onChange={(e) => setActRegisteredName(e.target.value)}
                          placeholder="Full registered name"
                          autoComplete="name"
                          className="w-full min-h-[40px] bg-[#efebe0]/40 border border-[#d8d1c2] rounded-xl px-3 py-2 text-xs text-[#143f2c] focus:bg-white focus:ring-2 focus:ring-[#c6a87b] focus:border-[#c6a87b] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#143f2c] mb-1">
                          Registered Phone *
                        </label>
                        <input
                          type="tel"
                          required
                          value={actRegisteredPhone}
                          onChange={(e) => setActRegisteredPhone(e.target.value)}
                          placeholder="Registered phone number"
                          autoComplete="tel"
                          className="w-full min-h-[40px] bg-[#efebe0]/40 border border-[#d8d1c2] rounded-xl px-3 py-2 text-xs font-mono text-[#143f2c] focus:bg-white focus:ring-2 focus:ring-[#c6a87b] focus:border-[#c6a87b] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#143f2c] mb-1">
                        One-Time Activation Code{' '}
                        <span className="font-normal text-slate-500">(if provided by Admin)</span>
                      </label>
                      <input
                        type="text"
                        value={actCode}
                        onChange={(e) => setActCode(e.target.value.toUpperCase())}
                        placeholder="Enter activation code if issued"
                        autoComplete="one-time-code"
                        className="w-full min-h-[40px] bg-[#efebe0]/40 border border-[#d8d1c2] rounded-xl px-3 py-2 text-xs font-mono uppercase text-[#143f2c] focus:bg-white focus:ring-2 focus:ring-[#c6a87b] focus:border-[#c6a87b] focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#143f2c] mb-1">New Password *</label>
                        <div className="relative">
                          <input
                            type={showActPassword ? 'text' : 'password'}
                            required
                            minLength={8}
                            value={actPassword}
                            onChange={(e) => setActPassword(e.target.value)}
                            placeholder="Min 8 characters"
                            autoComplete="new-password"
                            className="w-full min-h-[40px] bg-[#efebe0]/40 border border-[#d8d1c2] rounded-xl pl-3 pr-9 py-2 text-xs text-[#143f2c] focus:bg-white focus:ring-2 focus:ring-[#c6a87b] focus:border-[#c6a87b] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowActPassword((v) => !v)}
                            className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 hover:text-[#143f2c] cursor-pointer rounded-lg"
                            aria-label={showActPassword ? 'Hide new password' : 'Show new password'}
                          >
                            {showActPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#143f2c] mb-1">Confirm Password *</label>
                        <div className="relative">
                          <input
                            type={showActConfirmPassword ? 'text' : 'password'}
                            required
                            minLength={8}
                            value={actConfirmPassword}
                            onChange={(e) => setActConfirmPassword(e.target.value)}
                            placeholder="Re-enter password"
                            autoComplete="new-password"
                            className="w-full min-h-[40px] bg-[#efebe0]/40 border border-[#d8d1c2] rounded-xl pl-3 pr-9 py-2 text-xs text-[#143f2c] focus:bg-white focus:ring-2 focus:ring-[#c6a87b] focus:border-[#c6a87b] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowActConfirmPassword((v) => !v)}
                            className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 hover:text-[#143f2c] cursor-pointer rounded-lg"
                            aria-label={showActConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                          >
                            {showActConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full min-h-[42px] py-2.5 px-4 text-xs font-bold text-[#efebe0] bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:bg-slate-400 rounded-xl transition-colors shadow-sm mt-2 cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      <span>{isSubmitting ? 'Verifying & Activating...' : 'Verify Details & Activate Account'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </>
              )}
            </div>
          )}

          {/* 5. FORGOT PASSWORD WORKFLOW */}
          {mode === 'forgot' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Admin-Managed Password Reset</h3>
                <p className="text-xs text-slate-500 mt-1">
                  For maximum security of B2B wholesale trade accounts, credentials are managed directly by authorized Admin staff.
                </p>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs space-y-2 text-slate-700">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>How to reset your wholesale password:</span>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-slate-600 pl-1 leading-relaxed">
                  <li>Contact the Wholesale Desk via telephone or email with your registered business name.</li>
                  <li>Admin will verify your identity and generate a single-use <strong>Reset Token</strong>.</li>
                  <li>Use the <strong>"Set Password"</strong> tab above with your issued user number and token to define a new password.</li>
                </ol>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="px-4 py-2 bg-slate-900 text-white font-bold text-xs rounded-xl hover:bg-slate-800 cursor-pointer"
                >
                  Back to Customer Login
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
