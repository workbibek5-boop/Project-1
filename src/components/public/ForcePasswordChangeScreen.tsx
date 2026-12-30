/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Mandatory First-Login Onboarding Screen (2-Step Flow)
 *
 * Step 1: Change Temporary Password (POST /api/auth/change-password)
 * Step 2: Complete Required Personal Information (POST /api/auth/complete-profile) — customers only
 *
 * Security Rules:
 *  - Shown whenever account.mustChangePassword === true OR
 *    (account.accountRole === 'customer' && account.profileCompleted === false).
 *  - In production (import.meta.env.PROD), NEVER silently falls back to IndexedDB.
 *  - In development preview only, falls back to IndexedDB ONLY when PostgreSQL returns
 *    503 DATABASE_NOT_CONFIGURED.
 */

import React, { useState, useRef } from 'react';
import {
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  LogOut,
  ArrowRight,
  UserCheck,
} from 'lucide-react';
import { securityApi } from '../../services/securityApi';
import { clothingDb } from '../../db/indexedDb';
import { CompanyBrandMark } from '../common/CompanyBrandMark';
import type { SerialUserAccount } from '../../types';

interface ForcePasswordChangeScreenProps {
  user: SerialUserAccount;
  businessName?: string;
  logoUrl?: string;
  slogan?: string;
  onPasswordChanged: (updatedUser: SerialUserAccount, successMessage: string) => void;
  onLogout: () => void;
}

const EXACT_SUCCESS_MESSAGE =
  'Your password and profile details have been saved successfully. Welcome to Eleva Textile!';
const STAFF_SUCCESS_MESSAGE =
  'Your password has been updated successfully. Welcome to Eleva Textile!';

export const ForcePasswordChangeScreen: React.FC<ForcePasswordChangeScreenProps> = ({
  user,
  businessName = 'ELEVA TEXTILE PVT LTD',
  logoUrl,
  slogan = 'Style. Quality. Elegance.',
  onPasswordChanged,
  onLogout,
}) => {
  const isCustomer = !user.accountRole || user.accountRole === 'customer';
  const startsOnProfileStep =
    user.mustChangePassword === false && isCustomer && user.profileCompleted === false;

  const [step, setStep] = useState<'password' | 'profile' | 'done'>(
    startsOnProfileStep ? 'profile' : 'password'
  );

  // Step 1: Password change fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // Step 2: Member profile completion fields
  const [fullName, setFullName] = useState(user.customerName || '');
  const [businessNameInput, setBusinessNameInput] = useState(user.businessName || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [email, setEmail] = useState(user.email || '');
  const [address, setAddress] = useState(user.address || '');
  const [city, setCity] = useState(user.city || '');
  const [stateRegion, setStateRegion] = useState(user.state || '');
  const [postalCode, setPostalCode] = useState(user.postalCode || '');
  const [alternatePhone, setAlternatePhone] = useState(user.alternatePhone || '');
  const [nomineeName, setNomineeName] = useState(user.nomineeName || '');

  const [error, setError] = useState<string | null>(null);
  const [updatedAccount, setUpdatedAccount] = useState<SerialUserAccount | null>(
    startsOnProfileStep ? user : null
  );
  const [completionMessage, setCompletionMessage] = useState(EXACT_SUCCESS_MESSAGE);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);

    if (!currentPassword) {
      setError('Please enter your current temporary password.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirm password do not match.');
      return;
    }
    if (currentPassword === newPassword) {
      setError('Please choose a new password different from your temporary password.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const serverRes = await securityApi.changePassword({
        currentPassword,
        newPassword,
        confirmPassword,
      });

      if (serverRes.ok && serverRes.data?.account) {
        const acct = serverRes.data.account;
        const profileDone = Boolean(serverRes.data.profileCompleted ?? acct.profileCompleted ?? acct.profileCompletedAt);
        const nextUser: SerialUserAccount = {
          ...user,
          id: acct.id,
          userNumber: acct.userNumber,
          customerName: acct.fullName,
          businessName: acct.businessName || user.businessName,
          phone: acct.phone || user.phone,
          email: acct.email || user.email,
          address: acct.address || user.address,
          city: acct.city || user.city,
          state: acct.state || user.state,
          postalCode: acct.postalCode || user.postalCode,
          alternatePhone: acct.alternatePhone || user.alternatePhone,
          nomineeName: acct.nomineeName || user.nomineeName,
          profileCompletedAt: acct.profileCompletedAt || undefined,
          profileCompleted: profileDone,
          accountRole: acct.role,
          employeeId: acct.employeeId || undefined,
          username: acct.username || undefined,
          department: acct.department || undefined,
          employeeRole: acct.employeeRole || undefined,
          mustChangePassword: false,
          status: 'active',
          passwordHash: '',
          salt: '',
          updatedAt: new Date().toISOString(),
        };
        setUpdatedAccount(nextUser);
        setFullName(nextUser.customerName || '');
        setBusinessNameInput(nextUser.businessName || '');
        setPhone(nextUser.phone || '');
        setEmail(nextUser.email || '');
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');

        if (acct.role === 'customer' && !profileDone) {
          setStep('profile');
        } else {
          setCompletionMessage(acct.role === 'customer' ? EXACT_SUCCESS_MESSAGE : STAFF_SUCCESS_MESSAGE);
          setStep('done');
        }
        return;
      }

      if (!serverRes.unavailable) {
        setError(serverRes.error || 'Could not update your password. Please try again.');
        return;
      }

      if (import.meta.env.PROD) {
        setError(
          'The central PostgreSQL authentication server is currently unavailable. Please contact administration.'
        );
        return;
      }

      // Development-only offline preview fallback when PostgreSQL is unconfigured (503)
      const localRes = await clothingDb.changeSerialUserPassword({
        userId: user.id || user.userNumber,
        currentPassword,
        newPassword,
        confirmPassword,
      });
      if (!localRes.ok || !localRes.account) {
        setError(localRes.error || 'Could not update your password. Please try again.');
        return;
      }
      const nextLocal: SerialUserAccount = {
        ...localRes.account,
        mustChangePassword: false,
        status: 'active',
        profileCompleted: Boolean(localRes.account.profileCompleted),
      };
      setUpdatedAccount(nextLocal);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (isCustomer && !nextLocal.profileCompleted) {
        setStep('profile');
      } else {
        setCompletionMessage(isCustomer ? EXACT_SUCCESS_MESSAGE : STAFF_SUCCESS_MESSAGE);
        setStep('done');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (phone.trim().length < 7) {
      setError('Please enter a valid phone number.');
      return;
    }
    if (address.trim().length < 5) {
      setError('Please enter your full street address.');
      return;
    }
    if (city.trim().length < 2) {
      setError('Please enter your city.');
      return;
    }
    if (stateRegion.trim().length < 2) {
      setError('Please enter your state or province.');
      return;
    }
    if (postalCode.trim().length < 3) {
      setError('Please enter your postal / PIN code.');
      return;
    }

    const baseUser = updatedAccount || user;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const serverRes = await securityApi.completeProfile({
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        businessName: businessNameInput.trim() || undefined,
        address: address.trim(),
        city: city.trim(),
        state: stateRegion.trim(),
        postalCode: postalCode.trim(),
        alternatePhone: alternatePhone.trim() || undefined,
        nomineeName: nomineeName.trim() || undefined,
      });

      if (serverRes.ok && serverRes.data?.account) {
        const acct = serverRes.data.account;
        const nextUser: SerialUserAccount = {
          ...baseUser,
          id: acct.id,
          userNumber: acct.userNumber,
          customerName: acct.fullName,
          businessName: acct.businessName || businessNameInput.trim(),
          phone: acct.phone,
          email: acct.email || '',
          address: acct.address || address.trim(),
          city: acct.city || city.trim(),
          state: acct.state || stateRegion.trim(),
          postalCode: acct.postalCode || postalCode.trim(),
          alternatePhone: acct.alternatePhone || alternatePhone.trim() || undefined,
          nomineeName: acct.nomineeName || nomineeName.trim() || undefined,
          profileCompletedAt: acct.profileCompletedAt || new Date().toISOString(),
          profileCompleted: true,
          mustChangePassword: false,
          status: 'active',
          passwordHash: '',
          salt: '',
          updatedAt: new Date().toISOString(),
        };
        setUpdatedAccount(nextUser);
        setCompletionMessage(EXACT_SUCCESS_MESSAGE);
        setStep('done');
        return;
      }

      if (!serverRes.unavailable) {
        setError(serverRes.error || 'Could not save your personal details. Please try again.');
        return;
      }

      if (import.meta.env.PROD) {
        setError(
          'The central PostgreSQL server is currently unavailable. Please contact administration.'
        );
        return;
      }

      // Development-only offline preview fallback when PostgreSQL is unconfigured (503)
      const nowIso = new Date().toISOString();
      const nextLocal: SerialUserAccount = {
        ...baseUser,
        customerName: fullName.trim(),
        businessName: businessNameInput.trim() || baseUser.businessName,
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        city: city.trim(),
        state: stateRegion.trim(),
        postalCode: postalCode.trim(),
        alternatePhone: alternatePhone.trim() || undefined,
        nomineeName: nomineeName.trim() || undefined,
        profileCompletedAt: nowIso,
        profileCompleted: true,
        mustChangePassword: false,
        status: 'active',
        updatedAt: nowIso,
      };
      await clothingDb.saveSerialUser(nextLocal);
      if (baseUser.customerId) {
        const cust = await clothingDb.getCustomer(baseUser.customerId);
        if (cust) {
          await clothingDb.saveCustomer({
            ...cust,
            name: fullName.trim(),
            businessName: businessNameInput.trim() || cust.businessName,
            phone: phone.trim(),
            email: email.trim() || undefined,
            address: address.trim(),
            updatedAt: nowIso,
          });
        }
      }
      setUpdatedAccount(nextLocal);
      setCompletionMessage(EXACT_SUCCESS_MESSAGE);
      setStep('done');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#efebe0] flex items-center justify-center p-4 sm:p-6">
      <div
        className={`w-full ${
          step === 'profile' ? 'max-w-xl' : 'max-w-md'
        } bg-white border border-[#d8d1c2] rounded-3xl shadow-xl overflow-hidden`}
      >
        {/* Header */}
        <div className="bg-[#143f2c] text-[#efebe0] p-6 sm:p-7 text-center">
          <div className="flex justify-center">
            <CompanyBrandMark
              logoUrl={logoUrl}
              companyName={businessName}
              slogan={slogan}
              variant="dark"
              size="lg"
            />
          </div>
          <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/20 border border-[#c6a87b]/35 text-[11px] text-[#efebe0]">
            {step === 'profile' ? (
              <UserCheck className="w-3.5 h-3.5 text-[#c6a87b]" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-[#c6a87b]" />
            )}
            <span>
              {step === 'password'
                ? isCustomer
                  ? 'Step 1 of 2 · Create Your Personal Password'
                  : 'First-Login Security Step'
                : step === 'profile'
                ? 'Step 2 of 2 · Complete Personal Information'
                : 'Account Setup Complete'}
            </span>
          </div>

          {isCustomer && step !== 'done' && (
            <div className="mt-3 flex items-center justify-center gap-2 text-[10px] font-semibold">
              <span
                className={`px-2.5 py-0.5 rounded-full ${
                  step === 'password'
                    ? 'bg-[#c6a87b] text-[#143f2c]'
                    : 'bg-emerald-500/25 text-emerald-100'
                }`}
              >
                1. Password
              </span>
              <span className="text-[#efebe0]/40">→</span>
              <span
                className={`px-2.5 py-0.5 rounded-full ${
                  step === 'profile'
                    ? 'bg-[#c6a87b] text-[#143f2c]'
                    : 'bg-white/10 text-[#efebe0]/70'
                }`}
              >
                2. Personal Details
              </span>
            </div>
          )}
        </div>

        <div className="p-6 sm:p-7 space-y-5">
          {step === 'done' && updatedAccount ? (
            <div className="text-center space-y-4 py-2">
              <div className="w-14 h-14 rounded-full bg-[#143f2c] text-[#efebe0] flex items-center justify-center mx-auto shadow-sm">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h2 className="text-xl font-bold text-[#143f2c]">Setup Complete</h2>
              <p className="text-sm text-[#26364A] leading-relaxed">{completionMessage}</p>
              <button
                type="button"
                onClick={() => onPasswordChanged(updatedAccount, completionMessage)}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#143f2c] hover:bg-[#0f3021] text-[#efebe0] text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>Continue to Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : step === 'profile' ? (
            <form onSubmit={handleProfileSubmit} className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-[#143f2c]">Complete Your Profile</h2>
                <p className="text-xs text-[#5C6672] mt-1">
                  Member ID:{' '}
                  <span className="font-mono font-bold text-[#143f2c]">
                    {updatedAccount?.userNumber || user.userNumber}
                  </span>
                  . Please fill in your required personal information before entering your dashboard.
                </p>
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#143f2c] mb-1">
                    Full Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full legal name"
                    className="w-full min-h-[40px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-sm text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#143f2c] mb-1">
                    Phone Number <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Primary mobile number"
                    className="w-full min-h-[40px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-sm font-mono text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#143f2c] mb-1">
                    Business / Store Name
                  </label>
                  <input
                    type="text"
                    value={businessNameInput}
                    onChange={(e) => setBusinessNameInput(e.target.value)}
                    placeholder="Optional business name"
                    className="w-full min-h-[40px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-sm text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#143f2c] mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[40px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-sm text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#143f2c] mb-1">
                  Street Address <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="House/shop number, street, locality"
                  className="w-full min-h-[40px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-sm text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#143f2c] mb-1">
                    City <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="City"
                    className="w-full min-h-[40px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-sm text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#143f2c] mb-1">
                    State / Province <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={stateRegion}
                    onChange={(e) => setStateRegion(e.target.value)}
                    placeholder="State"
                    className="w-full min-h-[40px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-sm text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#143f2c] mb-1">
                    Postal Code <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="PIN / ZIP"
                    className="w-full min-h-[40px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-sm font-mono text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#143f2c] mb-1">
                    Alternate Phone (Optional)
                  </label>
                  <input
                    type="tel"
                    value={alternatePhone}
                    onChange={(e) => setAlternatePhone(e.target.value)}
                    placeholder="Backup contact number"
                    className="w-full min-h-[40px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-sm font-mono text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#143f2c] mb-1">
                    Nominee Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={nomineeName}
                    onChange={(e) => setNomineeName(e.target.value)}
                    placeholder="Nominee full name"
                    className="w-full min-h-[40px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-sm text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#143f2c] hover:bg-[#0f3021] disabled:opacity-60 text-[#efebe0] text-sm font-semibold transition-colors cursor-pointer"
              >
                {submitting ? 'Saving Personal Details...' : 'Save & Continue to Dashboard'}
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="w-full py-2 text-xs font-medium text-[#5C6672] hover:text-[#143f2c] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-[#143f2c]">Create Your New Password</h2>
                <p className="text-xs text-[#5C6672] mt-1">
                  Signed in as{' '}
                  <span className="font-semibold text-[#143f2c]">
                    {user.customerName} ({user.username || user.employeeId || user.userNumber})
                  </span>
                  . Please replace your temporary password before accessing the dashboard.
                </p>
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#143f2c] mb-1">
                  Current Temporary Password <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#5C6672] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Enter temporary password"
                    autoComplete="current-password"
                    className="w-full min-h-[42px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl pl-9 pr-11 py-2 text-sm text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#5C6672] hover:text-[#143f2c] cursor-pointer rounded-lg"
                    aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                  >
                    {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#143f2c] mb-1">
                  New Password <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#5C6672] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showNew ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    autoComplete="new-password"
                    className="w-full min-h-[42px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl pl-9 pr-11 py-2 text-sm text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#5C6672] hover:text-[#143f2c] cursor-pointer rounded-lg"
                    aria-label={showNew ? 'Hide new password' : 'Show new password'}
                  >
                    {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#143f2c] mb-1">
                  Confirm New Password <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#5C6672] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showConfirm ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    autoComplete="new-password"
                    className="w-full min-h-[42px] bg-[#faf8f4] border border-[#d8d1c2] rounded-xl pl-9 pr-11 py-2 text-sm text-[#1E293B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 focus:border-[#143f2c]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#5C6672] hover:text-[#143f2c] cursor-pointer rounded-lg"
                    aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                  >
                    {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#143f2c] hover:bg-[#0f3021] disabled:opacity-60 text-[#efebe0] text-sm font-semibold transition-colors cursor-pointer"
              >
                {submitting
                  ? 'Saving New Password...'
                  : isCustomer
                  ? 'Save New Password & Continue'
                  : 'Save New Password'}
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="w-full py-2 text-xs font-medium text-[#5C6672] hover:text-[#143f2c] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
