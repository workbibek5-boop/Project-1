/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { clothingDb, hashPassword, WholesaleCustomer, CustomerCategory } from '../../db/indexedDb';
import { SerialUserAccount } from '../../types';
import {
  User,
  Lock,
  UserPlus,
  LogIn,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  ShoppingBag,
  ArrowRight,
  Sparkles,
} from 'lucide-react';

interface CustomerAuthGatewayProps {
  onLoginSuccess: (user: SerialUserAccount) => void;
  onOpenAdminLogin: () => void;
  onBrowseGuest?: () => void;
  businessName?: string;
}

export const CustomerAuthGateway: React.FC<CustomerAuthGatewayProps> = ({
  onLoginSuccess,
  onOpenAdminLogin,
  onBrowseGuest,
  businessName = 'Himalayan Garment Wholesale',
}) => {
  // Option 1: 'register' (Create Account), Option 2: 'login' (Login)
  const [activeTab, setActiveTab] = useState<'register' | 'login'>('login');

  // Login form state
  const [loginUserId, setLoginUserId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Register form state
  const [regUserId, setRegUserId] = useState('');
  const [regSerialNumber, setRegSerialNumber] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regFullName, setRegFullName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regError, setRegError] = useState<string | null>(null);

  // General loading & success state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // 1. HANDLE LOGIN
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setSuccessMessage(null);

    const trimmedId = loginUserId.trim();
    if (!trimmedId) {
      setLoginError('Please enter your User ID or Customer Serial Number.');
      return;
    }
    if (!loginPassword) {
      setLoginError('Please enter your password.');
      return;
    }

    setIsSubmitting(true);
    try {
      // 1. First look up directly by userNumber / userId
      let user = await clothingDb.getSerialUserByNumber(trimmedId.toUpperCase());

      // 2. If not found, check if entered input is a customer serial number in customers table
      if (!user) {
        const cust = await clothingDb.getCustomerBySerial(trimmedId.toUpperCase());
        if (cust) {
          const allUsers = await clothingDb.getAllSerialUsers();
          user = allUsers.find(
            (u) =>
              u.customerId === cust.id ||
              u.userNumber.toUpperCase() === cust.serialNumber.toUpperCase()
          ) || undefined;

          // If customer has an admin-issued record with password credentials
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
              createdAt: cust.createdAt || new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            await clothingDb.saveSerialUser(user);
          }
        }
      }

      if (!user) {
        setLoginError(`No account found with User ID or Serial Number "${trimmedId}". Please verify or create an account.`);
        setIsSubmitting(false);
        return;
      }

      if (user.status === 'revoked' || user.status === 'suspended') {
        setLoginError(`Your account access is currently ${user.status.toUpperCase()}. Please contact wholesale management.`);
        setIsSubmitting(false);
        return;
      }

      if (user.status === 'pending_activation') {
        setLoginError(`Account "${trimmedId}" is pending wholesale admin trade review. You will be able to sign in once an administrator approves your account.`);
        setIsSubmitting(false);
        return;
      }

      // Check linked customer approval status
      if (user.customerId) {
        const linkedCust = await clothingDb.getCustomer(user.customerId);
        if (linkedCust) {
          const cApproval = String(linkedCust.approvalStatus || '');
          const cStatus = String(linkedCust.status || '');
          if (cApproval === 'pending' || cStatus === 'inactive') {
            setLoginError(`Account "${trimmedId}" is pending wholesale admin trade review. Please wait for an administrator to approve your account.`);
            setIsSubmitting(false);
            return;
          }
          if (cApproval === 'rejected' || cStatus === 'rejected') {
            setLoginError(`Account "${trimmedId}" application was not approved. Contact wholesale administration.`);
            setIsSubmitting(false);
            return;
          }
          if (cApproval === 'suspended' || cStatus === 'suspended') {
            setLoginError(`Account "${trimmedId}" is currently suspended. Contact wholesale administration.`);
            setIsSubmitting(false);
            return;
          }
        }
      }

      // Hash entered password using native Web Crypto SHA-256 + user's salt
      const enteredHash = await hashPassword(loginPassword, user.salt);
      if (enteredHash !== user.passwordHash) {
        setLoginError('Invalid credentials. Passwords are case-sensitive.');
        setIsSubmitting(false);
        return;
      }

      // Update lastLogin timestamp in database
      await clothingDb.saveSerialUser({
        ...user,
        lastLogin: new Date().toISOString(),
      });

      setSuccessMessage(`Welcome back, ${user.customerName || user.userNumber}! Opening storefront...`);
      setTimeout(() => {
        onLoginSuccess(user);
      }, 450);
    } catch (err: any) {
      setLoginError(err?.message || 'Login failed. Please check your storage or network connection.');
      setIsSubmitting(false);
    }
  };

  // 2. HANDLE CREATE ACCOUNT
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    setSuccessMessage(null);

    const cleanUserId = regUserId.trim();
    const cleanSerial = regSerialNumber.trim().toUpperCase();

    // User ID validation
    if (!cleanUserId) {
      setRegError('Please choose a unique User ID.');
      return;
    }
    if (cleanUserId.length < 3) {
      setRegError('User ID must be at least 3 characters long.');
      return;
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(cleanUserId)) {
      setRegError('User ID may only contain letters, numbers, hyphens, and underscores.');
      return;
    }

    // Password validation
    if (regPassword.length < 6) {
      setRegError('Password must be at least 6 characters long.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setRegError('Passwords do not match. Please re-enter to confirm.');
      return;
    }

    setIsSubmitting(true);
    try {
      // 1. Check duplicate User ID (case-insensitive)
      const existingUser = await clothingDb.getSerialUserByNumber(cleanUserId.toUpperCase());
      if (existingUser) {
        setRegError(`The User ID "${cleanUserId}" is already taken. Please choose a different User ID.`);
        setIsSubmitting(false);
        return;
      }

      let linkedCustomer: WholesaleCustomer | undefined = undefined;
      let category: CustomerCategory = 'C';

      // 2. If Customer Serial Number was provided, verify and link to existing WholesaleCustomer
      if (cleanSerial) {
        linkedCustomer = await clothingDb.getCustomerBySerial(cleanSerial);
        if (!linkedCustomer) {
          setRegError(`Serial Number "${cleanSerial}" was not found in our wholesale system. Leave it blank to register as a new client, or check with the wholesale desk.`);
          setIsSubmitting(false);
          return;
        }
        category = linkedCustomer.category;
      }

      let finalUser: SerialUserAccount;

      if (linkedCustomer) {
        // Linked to existing approved customer record
        const now = new Date().toISOString();
        const salt = `salt_${cleanUserId.toLowerCase()}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const passwordHash = await hashPassword(regPassword, salt);
        const finalName = linkedCustomer.name || regFullName.trim() || cleanUserId;

        const updatedCustomer: WholesaleCustomer = {
          ...linkedCustomer,
          passwordHash,
          salt,
          updatedAt: now,
        };
        await clothingDb.saveCustomer(updatedCustomer);

        finalUser = {
          id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userNumber: cleanSerial,
          customerId: linkedCustomer.id,
          customerName: finalName,
          businessName: linkedCustomer.businessName || finalName,
          phone: regPhone.trim() || linkedCustomer.phone || '',
          email: regEmail.trim() || linkedCustomer.email || '',
          category,
          status: linkedCustomer.status === 'active' ? 'active' : 'pending_activation',
          passwordHash,
          salt,
          createdAt: now,
          updatedAt: now,
        };
        await clothingDb.saveSerialUser(finalUser);

        setSuccessMessage(
          `Account verified and linked to Serial #${cleanSerial}! Welcome, ${finalName}. Opening storefront...`
        );
      } else {
        // Register new customer with auto-generated sequential Serial Number (C-00001, etc.)
        const finalName = regFullName.trim() || cleanUserId;
        const regResult = await clothingDb.createCustomerWithSerial({
          name: finalName,
          category: 'C',
          businessName: regFullName.trim() || cleanUserId,
          phone: regPhone.trim() || undefined,
          customPassword: regPassword,
          status: 'inactive',
          approvalStatus: 'pending',
        });

        // Also save an alias login for their chosen cleanUserId if different
        const createdUser = await clothingDb.getSerialUserByNumber(regResult.serialNumber);
        finalUser = createdUser || {
          id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userNumber: regResult.serialNumber,
          customerId: regResult.customer.id,
          customerName: finalName,
          businessName: finalName,
          phone: regPhone.trim() || '',
          email: regEmail.trim() || '',
          category: 'C',
          status: 'pending_activation',
          passwordHash: regResult.customer.passwordHash || '',
          salt: regResult.customer.salt || '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        if (cleanUserId.toUpperCase() !== regResult.serialNumber.toUpperCase()) {
          const aliasUser: SerialUserAccount = {
            ...finalUser,
            id: `usr-alias-${Date.now()}`,
            userNumber: cleanUserId.toUpperCase(),
          };
          await clothingDb.saveSerialUser(aliasUser);
        }

        setSuccessMessage(
          `Account registered under Serial #${regResult.serialNumber}! Your wholesale trade profile has been submitted for admin approval. Once approved by our team, you can sign in with your User ID and password.`
        );

        setTimeout(() => {
          setIsSubmitting(false);
          setActiveTab('login');
          setLoginUserId(cleanUserId);
        }, 3000);
        return;
      }

      setTimeout(() => {
        onLoginSuccess(finalUser);
      }, 700);
    } catch (err: any) {
      setRegError(err?.message || 'Failed to create account. Please try again.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-[82vh] flex items-center justify-center py-8 px-4 sm:px-6">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden">
        {/* Brand Header */}
        <div className="bg-slate-900 text-white p-6 sm:p-7 text-center relative overflow-hidden">
          <div className="absolute -top-12 -right-12 w-32 h-32 bg-amber-500/10 rounded-full blur-xl pointer-events-none" />
          <div className="absolute -bottom-10 -left-10 w-28 h-28 bg-emerald-500/10 rounded-full blur-xl pointer-events-none" />

          <div className="w-12 h-12 bg-amber-500 text-slate-950 font-black text-xl rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-md">
            W
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
            {businessName}
          </h2>
          <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
            Wholesale Garments & Apparel Platform · Customer B2B Storefront
          </p>

          {/* Two Primary Options Tabs: Create Account and Login */}
          <div className="grid grid-cols-2 p-1 bg-slate-800/90 rounded-2xl mt-5 border border-slate-700/60">
            <button
              type="button"
              onClick={() => {
                setActiveTab('login');
                setLoginError(null);
                setRegError(null);
              }}
              className={`py-2 px-3 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'login'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/50'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Login</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('register');
                setLoginError(null);
                setRegError(null);
              }}
              className={`py-2 px-3 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'register'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/50'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Create Account</span>
            </button>
          </div>
        </div>

        {/* Form Body */}
        <div className="p-6 sm:p-7 space-y-4">
          {/* Global Success Banner */}
          {successMessage && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-300 rounded-2xl text-xs text-emerald-900 flex items-center gap-2.5 font-medium animate-fadeIn">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* OPTION 1: LOGIN */}
          {activeTab === 'login' && !successMessage && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Sign in to your account</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Enter your unique User ID and password to access the storefront.
                </p>
              </div>

              {loginError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{loginError}</span>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    User ID or Customer Serial Number *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      required
                      autoFocus
                      value={loginUserId}
                      onChange={(e) => setLoginUserId(e.target.value)}
                      placeholder="e.g. C-0001, B-20045, or your username"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 focus:outline-none transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Password *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-10 py-2 text-xs font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 focus:outline-none transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword(!showLoginPassword)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                      title={showLoginPassword ? 'Hide password' : 'Show password'}
                    >
                      {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white font-bold text-xs rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer mt-2"
              >
                <span>{isSubmitting ? 'Authenticating...' : 'Sign In to Storefront'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('register');
                    setLoginError(null);
                  }}
                  className="text-xs text-amber-700 hover:text-amber-900 font-semibold underline cursor-pointer"
                >
                  Don't have an account yet? Create Account
                </button>
              </div>
            </form>
          )}

          {/* OPTION 2: CREATE ACCOUNT */}
          {activeTab === 'register' && !successMessage && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <h3 className="text-base font-bold text-slate-900">Create your customer account</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Choose your own User ID and password. Email and phone are optional.
                </p>
              </div>

              {regError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{regError}</span>
                </div>
              )}

              <div className="space-y-3">
                {/* Unique User ID */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700">
                      Unique User ID *
                    </label>
                    <span className="text-[10px] text-slate-400 font-mono">Letters & numbers only</span>
                  </div>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      required
                      autoFocus
                      value={regUserId}
                      onChange={(e) => setRegUserId(e.target.value)}
                      placeholder="e.g. fashion_hub or john99"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 focus:outline-none transition-colors"
                    />
                  </div>
                </div>

                {/* Customer Serial Number (Admin-generated link) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700">
                      Customer Serial Number <span className="font-normal text-slate-400">(Optional)</span>
                    </label>
                    <span className="text-[10px] text-amber-600 font-medium">Admin-issued (e.g. C-0001)</span>
                  </div>
                  <div className="relative">
                    <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={regSerialNumber}
                      onChange={(e) => setRegSerialNumber(e.target.value.toUpperCase())}
                      placeholder="e.g. C-0001 or B-20045"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-mono uppercase text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 focus:outline-none transition-colors"
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    If wholesale management assigned you a serial number, enter it to link your account tier.
                  </p>
                </div>

                {/* Password & Confirm */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Password *
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type={showRegPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Min 6 chars"
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-8 py-2 text-xs font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 focus:outline-none transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword(!showRegPassword)}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                        title={showRegPassword ? 'Hide password' : 'Show password'}
                      >
                        {showRegPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Confirm Password *
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type={showRegPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 focus:outline-none transition-colors"
                      />
                    </div>
                  </div>
                </div>

                {/* Name or Business Name (Optional) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Full Name / Business Name <span className="font-normal text-slate-400">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                    placeholder="e.g. Ramesh Shrestha or New Road Boutique"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 focus:outline-none transition-colors"
                  />
                </div>

                {/* Phone & Email (Optional per requirement) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Phone Number <span className="font-normal text-slate-400">(Optional)</span>
                    </label>
                    <input
                      type="tel"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="98XXXXXXXX"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 focus:outline-none transition-colors"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Email Address <span className="font-normal text-slate-400">(Optional)</span>
                    </label>
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 focus:outline-none transition-colors"
                    />
                  </div>
                </div>
              </div>

              <div className="p-2.5 bg-slate-50 rounded-xl text-[11px] text-slate-500 border border-slate-200">
                🔒 Passwords are cryptographically hashed using SHA-256 Web Crypto. Plaintext is never stored.
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 text-white font-bold text-xs rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer mt-2"
              >
                <span>{isSubmitting ? 'Creating Account...' : 'Create Account & Enter Storefront'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('login');
                    setRegError(null);
                  }}
                  className="text-xs text-amber-700 hover:text-amber-900 font-semibold underline cursor-pointer"
                >
                  Already have an account? Login here
                </button>
              </div>
            </form>
          )}

          {/* Guest Browsing Option (Optional) */}
          {onBrowseGuest && !successMessage && (
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-400 text-[11px]">Just looking around?</span>
              <button
                type="button"
                onClick={onBrowseGuest}
                className="text-slate-600 hover:text-slate-900 font-semibold underline text-xs cursor-pointer"
              >
                Browse Storefront as Guest &rarr;
              </button>
            </div>
          )}
        </div>

        {/* Footer with Discreet Admin Login */}
        <div className="p-3.5 bg-slate-50 border-t border-slate-200 text-center flex items-center justify-between px-6 text-xs text-slate-500">
          <span className="text-[11px]">© {new Date().getFullYear()} {businessName}</span>
          <button
            type="button"
            onClick={onOpenAdminLogin}
            className="text-[11px] text-slate-500 hover:text-slate-900 font-semibold flex items-center gap-1 cursor-pointer transition-colors"
          >
            <ShieldCheck className="w-3 h-3 text-amber-600" />
            <span>Admin Staff Login</span>
          </button>
        </div>
      </div>
    </div>
  );
};
