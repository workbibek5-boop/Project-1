/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { clothingDb, hashPassword } from '../../db/indexedDb';
import { SerialUserAccount, CustomerCategory } from '../../types';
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
} from 'lucide-react';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeUser?: SerialUserAccount | null;
  onLoginSuccess?: (user: SerialUserAccount) => void;
  onAdminLoginSuccess?: () => void;
  initialMode?: 'login' | 'register' | 'admin' | 'activate' | 'forgot';
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  activeUser,
  onLoginSuccess,
  onAdminLoginSuccess,
  initialMode = 'login',
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'admin' | 'activate' | 'forgot'>(initialMode);

  // Customer Login form state
  const [userNumber, setUserNumber] = useState('C-0001');
  const [password, setPassword] = useState('Wholesale2026!');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Customer Registration form state
  const [regFullName, setRegFullName] = useState('');
  const [regBusinessName, setRegBusinessName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regCategory, setRegCategory] = useState<CustomerCategory>('C');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regError, setRegError] = useState<string | null>(null);
  const [registeredResult, setRegisteredResult] = useState<{
    userNumber: string;
    fourDigitCode: string;
    customerName: string;
    category: CustomerCategory;
  } | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  // Admin Login & Master Setup state
  const [adminPin, setAdminPin] = useState('');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminSuccess, setAdminSuccess] = useState(false);
  const [isPinConfigured, setIsPinConfigured] = useState<boolean>(true);
  const [setupPin, setSetupPin] = useState('');
  const [setupConfirmPin, setSetupConfirmPin] = useState('');

  // Activation form state
  const [actUserNumber, setActUserNumber] = useState('C-10099');
  const [actCode, setActCode] = useState('ACT-9901');
  const [actPassword, setActPassword] = useState('');
  const [actConfirmPassword, setActConfirmPassword] = useState('');
  const [actSuccess, setActSuccess] = useState(false);
  const [actError, setActError] = useState<string | null>(null);

  // Sample users list for reference
  const [sampleUsers, setSampleUsers] = useState<SerialUserAccount[]>([]);

  useEffect(() => {
    if (isOpen) {
      clothingDb.getAllSerialUsers().then(setSampleUsers);
      clothingDb.isOwnerPinConfigured().then(setIsPinConfigured);
      setMode(initialMode);
      setLoginError(null);
      setRegError(null);
      setAdminError(null);
      setRegisteredResult(null);
      setAdminPin('');
      setSetupPin('');
      setSetupConfirmPin('');
    }
  }, [isOpen, initialMode]);

  if (!isOpen) return null;

  // 1. CUSTOMER LOGIN
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setIsSubmitting(true);

    try {
      const trimmedNumber = userNumber.trim().toUpperCase();
      const user = await clothingDb.getSerialUserByNumber(trimmedNumber);

      if (!user) {
        setLoginError(`No account registered with User Number "${trimmedNumber}". Please register or contact Admin.`);
        setIsSubmitting(false);
        return;
      }

      if (user.status === 'revoked' || user.status === 'suspended') {
        setLoginError(`Account access is currently ${user.status.toUpperCase()}. Contact Wholesale Administration.`);
        setIsSubmitting(false);
        return;
      }

      if (user.customerId) {
        const customer = await clothingDb.getCustomer(user.customerId);
        if (customer) {
          const cApproval = String(customer.approvalStatus || '');
          const cStatus = String(customer.status || '');
          if (cApproval === 'pending' || cStatus === 'inactive') {
            setLoginError(`Account "${trimmedNumber}" is pending wholesale admin trade approval. Please wait for an administrator to verify your account.`);
            setIsSubmitting(false);
            return;
          }
          if (cApproval === 'rejected' || cStatus === 'rejected') {
            setLoginError(`Account "${trimmedNumber}" application was not approved. Contact Wholesale Administration.`);
            setIsSubmitting(false);
            return;
          }
          if (cApproval === 'suspended' || cStatus === 'suspended') {
            setLoginError(`Account "${trimmedNumber}" is currently suspended. Contact Wholesale Administration.`);
            setIsSubmitting(false);
            return;
          }
        }
      }

      if (user.status === 'pending_activation') {
        setLoginError(`Account "${trimmedNumber}" is pending wholesale admin trade approval. You can sign in once verified.`);
        setIsSubmitting(false);
        return;
      }

      // Hash password and verify
      const enteredHash = await hashPassword(password, user.salt);
      if (enteredHash !== user.passwordHash) {
        setLoginError('Invalid password. Passwords are case-sensitive.');
        setIsSubmitting(false);
        return;
      }

      // Update last login
      await clothingDb.saveSerialUser({
        ...user,
        lastLogin: new Date().toISOString(),
      });

      if (onLoginSuccess) {
        onLoginSuccess(user);
      }
      onClose();
    } catch (err: any) {
      setLoginError(err?.message || 'Login failed. Please check network/storage connection.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 2. CUSTOMER REGISTRATION
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);

    if (!regFullName.trim()) {
      setRegError('Please provide your Full Name.');
      return;
    }
    if (!regPhone.trim()) {
      setRegError('Please provide a contact phone number.');
      return;
    }
    if (regPassword.length < 6) {
      setRegError('Password must be at least 6 characters long.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setRegError('Passwords do not match. Please verify.');
      return;
    }

    setIsSubmitting(true);
    try {
      // Reuses the sequential serial numbering system (C-0001, B-0001, F-0001)
      // New buyer registrations strictly start in Pending Approval status for admin review
      const res = await clothingDb.createCustomerWithSerial({
        name: regFullName.trim(),
        businessName: regBusinessName.trim() || undefined,
        phone: regPhone.trim(),
        category: regCategory,
        customPassword: regPassword,
        approvalStatus: 'pending',
        status: 'inactive',
      });

      setRegisteredResult({
        userNumber: res.serialNumber,
        fourDigitCode: res.customer.fourDigitCode || '0000',
        customerName: res.customer.name,
        category: res.customer.category,
      });

      // Also refresh sample users
      const allUsers = await clothingDb.getAllSerialUsers();
      setSampleUsers(allUsers);
    } catch (err: any) {
      setRegError(err?.message || 'Registration failed. Please check inputs and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 3A. FIRST-TIME OWNER PIN SETUP (When no PIN configured yet)
  const handleInitialPinSetup = async (e: React.FormEvent) => {
    e.preventDefault();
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

    setIsSubmitting(true);
    try {
      await clothingDb.setOwnerPin(trimmed);
      setIsPinConfigured(true);
      setAdminSuccess(true);
      setTimeout(() => {
        if (onAdminLoginSuccess) {
          onAdminLoginSuccess();
        }
        onClose();
      }, 500);
    } catch (err: any) {
      setAdminError(err?.message || 'Failed to initialize Master Terminal PIN.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 3B. ADMIN LOGIN (When PIN is already configured)
  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    setIsSubmitting(true);

    try {
      const isValid = await clothingDb.verifyOwnerPin(adminPin.trim());

      if (!isValid) {
        setAdminError(
          'Access Denied: Invalid Master Terminal PIN. Access is restricted to authorized wholesale administrators and owners.'
        );
        setIsSubmitting(false);
        return;
      }

      setAdminSuccess(true);
      setTimeout(() => {
        if (onAdminLoginSuccess) {
          onAdminLoginSuccess();
        }
        onClose();
      }, 400);
    } catch (err: any) {
      setAdminError(err?.message || 'Admin authentication failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 4. SET / ACTIVATE PASSWORD
  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setActError(null);

    if (actPassword.length < 6) {
      setActError('Password must be at least 6 characters long.');
      return;
    }

    if (actPassword !== actConfirmPassword) {
      setActError('Passwords do not match. Please re-enter.');
      return;
    }

    setIsSubmitting(true);
    try {
      const trimmedNumber = actUserNumber.trim().toUpperCase();
      const user = await clothingDb.getSerialUserByNumber(trimmedNumber);

      if (!user) {
        setActError(`User Number "${trimmedNumber}" not found. Verify the number issued by Admin.`);
        setIsSubmitting(false);
        return;
      }

      if (user.status === 'revoked') {
        setActError('This account code has been revoked by Admin.');
        setIsSubmitting(false);
        return;
      }

      if (user.activationCode && actCode.trim() && user.activationCode.toUpperCase() !== actCode.trim().toUpperCase()) {
        setActError('Incorrect activation code. Please check the code provided by Admin.');
        setIsSubmitting(false);
        return;
      }

      const newSalt = `salt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const hash = await hashPassword(actPassword, newSalt);

      const updatedUser: SerialUserAccount = {
        ...user,
        passwordHash: hash,
        salt: newSalt,
        status: 'active',
        activationCode: undefined,
        tempResetToken: undefined,
        lastLogin: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await clothingDb.saveSerialUser(updatedUser);
      setActSuccess(true);

      if (onLoginSuccess) {
        onLoginSuccess(updatedUser);
      }
    } catch (err: any) {
      setActError(err?.message || 'Failed to set password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyUserNumber = (num: string) => {
    navigator.clipboard.writeText(num);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/70 backdrop-blur-xs">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
        {/* Header Bar */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center font-bold text-xs">
              B2B
            </div>
            <div>
              <h2 className="text-sm font-bold tracking-tight">Wholesale Storefront & Portal</h2>
              <p className="text-[11px] text-slate-300">Central serial authentication & customer access</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg cursor-pointer transition-colors"
            aria-label="Close authentication modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 flex items-center gap-2 sm:gap-4 bg-slate-50 text-xs font-bold overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setLoginError(null);
            }}
            className={`pb-2.5 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              mode === 'login'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Customer Login</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('register');
              setRegError(null);
              setRegisteredResult(null);
            }}
            className={`pb-2.5 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              mode === 'register'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 text-emerald-600" />
            <span>Register Customer</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('admin');
              setAdminError(null);
            }}
            className={`pb-2.5 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              mode === 'admin'
                ? 'border-amber-500 text-amber-900'
                : 'border-transparent text-slate-500 hover:text-amber-800'
            }`}
            title="Authorized Admin Desk Login"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
            <span>Admin Login</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('activate');
              setActSuccess(false);
              setActError(null);
            }}
            className={`pb-2.5 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              mode === 'activate'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Set Password</span>
          </button>
        </div>

        <div className="p-6">
          {/* 1. CUSTOMER LOGIN */}
          {mode === 'login' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Sign in with User Number</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Enter your unique user number (e.g. C-0001, B-0001, F-0001) and private password.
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
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    System-Generated User ID / Serial Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={userNumber}
                    onChange={(e) => setUserNumber(e.target.value.toUpperCase())}
                    placeholder="e.g. C-0001, B-0001, F-0001"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold uppercase focus:ring-2 focus:ring-slate-900 focus:outline-none"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Category prefix defines your ordering allowance (C: NPR 200k, B: NPR 75k, F: NPR 35k)
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Password *</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter account password"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => setMode('forgot')}
                    className="text-[11px] text-slate-500 hover:text-slate-800 underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setRegError(null);
                      setRegisteredResult(null);
                    }}
                    className="text-[11px] text-emerald-700 hover:text-emerald-900 font-bold underline cursor-pointer"
                  >
                    Need an account? Register here
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 px-4 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-xl transition-colors shadow-sm mt-3 cursor-pointer"
                >
                  {isSubmitting ? 'Verifying Account...' : 'Sign In to Storefront'}
                </button>
              </form>

              {/* Sample demo users for rapid evaluation */}
              {sampleUsers.length > 0 && (
                <div className="pt-3 border-t border-slate-100">
                  <div className="text-[11px] font-bold text-slate-500 mb-1.5 flex items-center justify-between">
                    <span>Quick Select Issued Accounts:</span>
                    <span className="text-[10px] font-mono text-slate-400">Pass: Wholesale2026!</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {sampleUsers.slice(0, 6).map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          setUserNumber(u.userNumber);
                          setPassword('Wholesale2026!');
                        }}
                        className={`text-[10px] font-mono px-2 py-1 rounded-lg border text-left transition-colors cursor-pointer ${
                          userNumber === u.userNumber
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        <strong>{u.userNumber}</strong> ({u.customerName.split(' ')[0]} · Cat {u.category})
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. CUSTOMER REGISTRATION */}
          {mode === 'register' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Wholesale Customer Registration</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Register your business to receive an auto-generated unique User ID & 4-digit customer code.
                </p>
              </div>

              {registeredResult ? (
                <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-4 text-center">
                  <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                  <div>
                    <h4 className="text-base font-bold text-emerald-950">Registration Submitted!</h4>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      Your wholesale buyer profile has been created and submitted to the Admin Approval queue.
                    </p>
                  </div>

                  {/* Generated User ID Display Card */}
                  <div className="bg-white p-4 rounded-xl border border-emerald-300 text-left space-y-2 shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-600">Your Auto-Generated User ID:</span>
                      <button
                        type="button"
                        onClick={() => handleCopyUserNumber(registeredResult.userNumber)}
                        className="text-[10px] text-emerald-700 hover:text-emerald-900 font-bold flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedId ? 'Copied' : 'Copy ID'}</span>
                      </button>
                    </div>
                    <div className="text-xl font-mono font-bold text-slate-900 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200 tracking-wider text-center">
                      {registeredResult.userNumber}
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                      <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                        <span className="text-slate-500 block">4-Digit Customer Code:</span>
                        <strong className="font-mono text-slate-900 font-bold text-xs">{registeredResult.fourDigitCode}</strong>
                      </div>
                      <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                        <span className="text-slate-500 block">Status:</span>
                        <strong className="text-amber-700 font-bold text-xs">Pending Admin Review</strong>
                      </div>
                    </div>

                    <p className="text-[10px] text-slate-600 bg-amber-50/80 p-2 rounded-lg border border-amber-200 text-center pt-1">
                      Please save your User ID ({registeredResult.userNumber}). Your account is currently in the Admin Portal approval queue. Once verified by our team, you can log in to place bulk wholesale orders.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setUserNumber(registeredResult.userNumber);
                      setMode('login');
                      setRegisteredResult(null);
                    }}
                    className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                  >
                    <span>Proceed to Sign In</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  {regError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                      <span>{regError}</span>
                    </div>
                  )}

                  <form onSubmit={handleRegister} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Full Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={regFullName}
                          onChange={(e) => setRegFullName(e.target.value)}
                          placeholder="e.g. Ramesh Karki"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Business / Shop Name
                        </label>
                        <input
                          type="text"
                          value={regBusinessName}
                          onChange={(e) => setRegBusinessName(e.target.value)}
                          placeholder="e.g. New Road Apparel"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Phone Number *
                        </label>
                        <input
                          type="tel"
                          required
                          value={regPhone}
                          onChange={(e) => setRegPhone(e.target.value)}
                          placeholder="98XXXXXXXX"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Assigned Category *
                        </label>
                        <select
                          value={regCategory}
                          onChange={(e) => setRegCategory(e.target.value as CustomerCategory)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-slate-900 focus:outline-none"
                        >
                          <option value="C">Tier C — Large Bulk Wholesale (Limit NPR 200k)</option>
                          <option value="B">Tier B — Medium Retail Boutique (Limit NPR 75k)</option>
                          <option value="F">Tier F — Fast Garment / Starter (Limit NPR 35k)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Create Password *
                        </label>
                        <input
                          type="password"
                          required
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          placeholder="Min 6 characters"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Confirm Password *
                        </label>
                        <input
                          type="password"
                          required
                          value={regConfirmPassword}
                          onChange={(e) => setRegConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-600">
                      <strong>System Allocation:</strong> Upon registration, the sequential generator will allocate the next serial for Category {regCategory} (e.g. {regCategory}-XXXX) and an offline 4-digit code.
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-xl transition-colors shadow-sm mt-2 cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>{isSubmitting ? 'Registering Account...' : 'Register Wholesale Account'}</span>
                    </button>
                  </form>
                </>
              )}
            </div>
          )}

          {/* 3. AUTHORIZED ADMIN LOGIN OR FIRST-TIME SETUP */}
          {mode === 'admin' && (
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-2 text-amber-700">
                  <ShieldCheck className="w-5 h-5" />
                  <h3 className="text-base font-bold text-slate-900">
                    {isPinConfigured ? 'Authorized Admin Verification' : 'First-Time Admin Setup — Create Master PIN'}
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {isPinConfigured
                    ? 'Access restricted to wholesale managers, billing staff, and warehouse inventory controllers.'
                    : 'No Master Terminal PIN is configured. As the business owner, create your private PIN to initialize and protect Admin access.'}
                </p>
              </div>

              {adminSuccess ? (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                  <h4 className="font-bold text-emerald-950 text-sm">
                    {isPinConfigured ? 'Admin Access Authorized' : 'Master Terminal Initialized'}
                  </h4>
                  <p className="text-xs text-emerald-800">Redirecting to wholesale administration workspace...</p>
                </div>
              ) : !isPinConfigured ? (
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
                        Encrypted offline via salted SHA-256 Web Crypto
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
                  {adminError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                      <span>{adminError}</span>
                    </div>
                  )}

                  <form onSubmit={handleAdminLogin} className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Master Terminal / Owner PIN *
                      </label>
                      <input
                        type="password"
                        required
                        value={adminPin}
                        onChange={(e) => setAdminPin(e.target.value)}
                        placeholder="••••••••"
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold tracking-widest text-center text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-400 mt-1 block text-center">
                        Verified securely against offline terminal hash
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

                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-600">
                    <p className="font-semibold text-slate-800 mb-0.5">Security Notice:</p>
                    <p>Customer accounts are strictly prevented from accessing admin controls or modifying wholesale settings.</p>
                  </div>
                </>
              )}
            </div>
          )}

          {/* 4. SET / ACTIVATE PASSWORD */}
          {mode === 'activate' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Activate Account & Set Password</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Received your user number from Admin? Set your private password securely below.
                </p>
              </div>

              {actSuccess ? (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                  <h4 className="font-bold text-emerald-900 text-sm">Password Configured Successfully!</h4>
                  <p className="text-xs text-emerald-800">
                    Your password has been securely hashed and your user number is now active.
                  </p>
                  <button
                    onClick={onClose}
                    className="mt-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl cursor-pointer"
                  >
                    Proceed to Storefront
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
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Issued User Number *
                      </label>
                      <input
                        type="text"
                        required
                        value={actUserNumber}
                        onChange={(e) => setActUserNumber(e.target.value.toUpperCase())}
                        placeholder="e.g. C-10099"
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold uppercase"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        One-Time Activation Code (if provided by Admin)
                      </label>
                      <input
                        type="text"
                        value={actCode}
                        onChange={(e) => setActCode(e.target.value)}
                        placeholder="e.g. ACT-9901"
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono uppercase"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Create Password *</label>
                        <input
                          type="password"
                          required
                          value={actPassword}
                          onChange={(e) => setActPassword(e.target.value)}
                          placeholder="Min 6 characters"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Confirm Password *</label>
                        <input
                          type="password"
                          required
                          value={actConfirmPassword}
                          onChange={(e) => setActConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-xl transition-colors shadow-sm mt-2 cursor-pointer"
                    >
                      {isSubmitting ? 'Saving Password...' : 'Save Password & Activate Account'}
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
