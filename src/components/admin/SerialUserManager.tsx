/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  clothingDb,
  hashPassword,
  generateSecureSalt,
  generateSecureActivationCode,
  generateSecureHex,
  WholesaleCustomer,
} from '../../db/indexedDb';
import { securityApi } from '../../services/securityApi';
import {
  SerialUserAccount,
  CustomerCategory,
  EntitlementLedgerRecord,
  TreeLineHeadConfig,
} from '../../types';
import { useDebounce } from '../../hooks/useDebounce';
import { readValidatedImageAsDataUrl } from '../../utils/assetValidation';
import { computePurchaseLimitSummary } from '../../utils/purchaseLimitEngine';
import {
  PRICING_CATEGORY_OPTIONS,
  PricingCategoryKey,
  getPricingCategoryLabel,
  normalizePricingCategory,
} from '../../utils/categoryPricing';
import {
  KeyRound,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RotateCcw,
  ShieldCheck,
  Building,
  User,
  Phone,
  Mail,
  Copy,
  Check,
  Lock,
  Layers,
  Network,
  Trash2,
} from 'lucide-react';

export const SerialUserManager: React.FC = () => {
  const [users, setUsers] = useState<SerialUserAccount[]>([]);
  const [customers, setCustomers] = useState<WholesaleCustomer[]>([]);
  const [treeLineConfigs, setTreeLineConfigs] = useState<TreeLineHeadConfig[]>([]);
  const [isTreeLinePanelOpen, setIsTreeLinePanelOpen] = useState(false);
  const [tlHeadCodeInput, setTlHeadCodeInput] = useState('');
  const [tlHeadNameInput, setTlHeadNameInput] = useState('');
  const [tlAllowedAlphabetsInput, setTlAllowedAlphabetsInput] = useState('');
  const [tlConfigError, setTlConfigError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 160);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<'All' | CustomerCategory>('All');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('All');

  // Modal: Generate / Create Serial User
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createCategory, setCreateCategory] = useState<CustomerCategory>('C');
  const [createCustomerName, setCreateCustomerName] = useState('');
  const [createBusinessName, setCreateBusinessName] = useState('');
  const [createPhone, setCreatePhone] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createCustomCode, setCreateCustomCode] = useState('');
  const [createInitialPassword, setCreateInitialPassword] = useState('');
  const [createRequireActivation, setCreateRequireActivation] = useState(true);
  const [createPackageRank, setCreatePackageRank] = useState('Franchise');
  const [createCustomerCategory, setCreateCustomerCategory] = useState('Wholesale');
  const [createPricingCategory, setCreatePricingCategory] = useState<PricingCategoryKey | ''>('');
  const [createTreeLineHeadCode, setCreateTreeLineHeadCode] = useState('');
  const [createTreeLineAlphabet, setCreateTreeLineAlphabet] = useState('');
  const [createPaymentVerified, setCreatePaymentVerified] = useState(false);
  const [createProfilePhotoUrl, setCreateProfilePhotoUrl] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  // Modal: Reset Password
  const [resetTargetUser, setResetTargetUser] = useState<SerialUserAccount | null>(null);
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);

  // Modal: Per-Customer Purchase Limit Configuration
  const [limitTargetUser, setLimitTargetUser] = useState<SerialUserAccount | null>(null);
  const [limitLedger, setLimitLedger] = useState<EntitlementLedgerRecord | null>(null);
  const [limitAmountInput, setLimitAmountInput] = useState<number>(0);
  const [limitQtyInput, setLimitQtyInput] = useState<number>(0);
  const [limitValidFrom, setLimitValidFrom] = useState<string>('');
  const [limitValidUntil, setLimitValidUntil] = useState<string>('');
  const [limitRenewalPeriod, setLimitRenewalPeriod] = useState<'monthly' | 'quarterly' | 'annual' | 'none'>('monthly');
  const [limitPricingCategory, setLimitPricingCategory] = useState<PricingCategoryKey | ''>('');
  const [limitBusy, setLimitBusy] = useState(false);

  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  // One-time display modal for Admin-issued User ID + Temporary Password (shown strictly once)
  const [issuedCredentials, setIssuedCredentials] = useState<{
    userNumber: string;
    fullName: string;
    temporaryPassword: string;
    expiresAt: string;
    notice: string;
  } | null>(null);
  const [dataSourceMode, setDataSourceMode] = useState<'loading' | 'postgres' | 'offline_preview' | 'error'>('loading');
  const [dataSourceError, setDataSourceError] = useState<string | null>(null);
  const [showIssuedPassword, setShowIssuedPassword] = useState(true);

  const loadUsers = async () => {
    const [custList, stgs, serverRes] = await Promise.all([
      clothingDb.getAllCustomers(),
      clothingDb.getSettings(),
      securityApi.adminListCustomers(),
    ]);
    setCustomers(custList);
    setTreeLineConfigs(Array.isArray(stgs.treeLineConfigs) ? stgs.treeLineConfigs : []);

    if (serverRes.ok && serverRes.data?.customers) {
      const localList = await clothingDb.getAllSerialUsers();
      const localById = new Map<string, SerialUserAccount>();
      const localByNum = new Map<string, SerialUserAccount>();
      for (const l of localList) {
        if (l.id) localById.set(l.id, l);
        if (l.customerId) localById.set(l.customerId, l);
        if (l.userNumber) localByNum.set(l.userNumber.toUpperCase(), l);
      }
      const mapped: SerialUserAccount[] = serverRes.data.customers.map((acct) => {
        const local = localById.get(acct.id) || localByNum.get(acct.userNumber.toUpperCase());
        const normalizedStatus: SerialUserAccount['status'] =
          acct.status === 'active' ||
          acct.status === 'pending_activation' ||
          acct.status === 'suspended' ||
          acct.status === 'revoked' ||
          acct.status === 'active_pending_password_change' ||
          acct.status === 'inactive'
            ? acct.status
            : acct.mustChangePassword
            ? 'active_pending_password_change'
            : 'pending_activation';
        return {
          id: acct.id,
          userNumber: acct.userNumber,
          customerId: acct.id,
          customerName: acct.fullName,
          businessName: acct.businessName || local?.businessName || acct.fullName,
          phone: acct.phone,
          email: acct.email || '',
          address: acct.address || undefined,
          city: acct.city || undefined,
          state: acct.state || undefined,
          postalCode: acct.postalCode || undefined,
          alternatePhone: acct.alternatePhone || undefined,
          nomineeName: acct.nomineeName || undefined,
          profileCompletedAt: acct.profileCompletedAt || undefined,
          profileCompleted: Boolean(acct.profileCompleted ?? acct.profileCompletedAt),
          category: acct.packageCategory,
          packageRank: local?.packageRank || `Package ${acct.packageCategory}`,
          customerCategory: local?.customerCategory || 'Wholesale',
          pricingCategory: acct.pricingCategory,
          treeLineHeadId: local?.treeLineHeadId,
          treeLineHeadCode: acct.treeLineHeadCode || local?.treeLineHeadCode || undefined,
          treeLineHeadName: local?.treeLineHeadName,
          treeLineAlphabet: acct.treeLineAlphabet || local?.treeLineAlphabet || undefined,
          paymentVerified: Boolean(acct.paymentVerified),
          paymentVerifiedAt: acct.paymentVerifiedAt || undefined,
          paymentVerifiedBy: local?.paymentVerifiedBy,
          profilePhotoUrl: local?.profilePhotoUrl,
          status: normalizedStatus,
          mustChangePassword: Boolean(acct.mustChangePassword),
          lastLogin: acct.lastLoginAt || undefined,
          passwordHash: '',
          salt: '',
          createdAt: acct.createdAt || new Date().toISOString(),
          updatedAt: acct.updatedAt || new Date().toISOString(),
        };
      });
      setUsers(mapped);
      setDataSourceMode('postgres');
      setDataSourceError(null);
      return;
    }

    if (serverRes.unavailable && !import.meta.env.PROD) {
      const list = await clothingDb.getAllSerialUsers();
      setUsers(list);
      setDataSourceMode('offline_preview');
      setDataSourceError(
        'PostgreSQL is not configured (DATABASE_URL unset). Showing local browser preview records ONLY — members created here cannot log in from another device.'
      );
      return;
    }

    setUsers([]);
    setDataSourceMode('error');
    setDataSourceError(
      serverRes.error ||
        'Could not load customer accounts from the PostgreSQL server. Verify Admin sign-in and DATABASE_URL configuration.'
    );
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const parseAlphabetList = (raw: string): string[] => {
    const tokens = raw
      .split(/[\s,;]+/)
      .map((t) => t.trim().toUpperCase())
      .filter(Boolean);
    const unique: string[] = [];
    for (const token of tokens) {
      if (!/^[A-Z]{1,4}$/.test(token)) {
        throw new Error(`Invalid alphabet "${token}". Use 1 to 4 letters (A–Z) separated by commas.`);
      }
      if (!unique.includes(token)) unique.push(token);
    }
    return unique;
  };

  const selectedTreeLineConfig = useMemo(
    () =>
      treeLineConfigs.find(
        (cfg) => cfg.headCode.toUpperCase() === createTreeLineHeadCode.trim().toUpperCase()
      ),
    [treeLineConfigs, createTreeLineHeadCode]
  );

  const permittedAlphabetsForSelectedHead = useMemo(
    () => selectedTreeLineConfig?.allowedAlphabets || [],
    [selectedTreeLineConfig]
  );

  const treeLineHeadOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ code: string; name: string; source: 'configured' | 'existing' }> = [];
    for (const cfg of treeLineConfigs) {
      const code = cfg.headCode.trim().toUpperCase();
      if (!code || seen.has(code)) continue;
      seen.add(code);
      options.push({
        code,
        name: cfg.headName.trim() || code,
        source: 'configured',
      });
    }
    for (const u of users) {
      const code = u.userNumber.trim().toUpperCase();
      if (!code || seen.has(code)) continue;
      seen.add(code);
      options.push({
        code,
        name: u.businessName || u.customerName || code,
        source: 'existing',
      });
    }
    return options;
  }, [treeLineConfigs, users]);

  const usedAlphabetsForSelectedHead = useMemo(() => {
    const headCode = createTreeLineHeadCode.trim().toUpperCase();
    const used = new Set<string>();
    if (!headCode) return used;
    for (const u of users) {
      if (
        (u.treeLineHeadCode || '').trim().toUpperCase() === headCode &&
        u.treeLineAlphabet
      ) {
        used.add(u.treeLineAlphabet.trim().toUpperCase());
      }
    }
    for (const c of customers) {
      if (
        (c.treeLineHeadCode || '').trim().toUpperCase() === headCode &&
        c.treeLineAlphabet
      ) {
        used.add(c.treeLineAlphabet.trim().toUpperCase());
      }
    }
    return used;
  }, [createTreeLineHeadCode, users, customers]);

  const handleSaveTreeLineConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setTlConfigError(null);
    const code = tlHeadCodeInput.trim().toUpperCase();
    const name = tlHeadNameInput.trim();
    if (!code) {
      setTlConfigError('Please enter a Tree-Line Head Code.');
      return;
    }
    if (!name) {
      setTlConfigError('Please enter a Tree-Line Head Name.');
      return;
    }
    let allowedAlphabets: string[] = [];
    try {
      allowedAlphabets = parseAlphabetList(tlAllowedAlphabetsInput);
    } catch (err: any) {
      setTlConfigError(err?.message || 'Invalid alphabet list.');
      return;
    }
    if (allowedAlphabets.length === 0) {
      setTlConfigError('Please enter at least one permitted alphabet (for example: A, B, C).');
      return;
    }

    const linkedUser = users.find((u) => u.userNumber.toUpperCase() === code);
    const now = new Date().toISOString();
    const existingIdx = treeLineConfigs.findIndex((c) => c.headCode.toUpperCase() === code);
    const updatedList = [...treeLineConfigs];
    const nextRecord: TreeLineHeadConfig = {
      id: existingIdx >= 0 ? updatedList[existingIdx].id : `tlh-${Date.now()}-${generateSecureHex(3)}`,
      headUserId: linkedUser?.customerId || linkedUser?.id,
      headCode: code,
      headName: name,
      allowedAlphabets,
      updatedAt: now,
    };
    if (existingIdx >= 0) {
      updatedList[existingIdx] = nextRecord;
    } else {
      updatedList.push(nextRecord);
    }
    const stgs = await clothingDb.getSettings();
    await clothingDb.saveSettings({ ...stgs, treeLineConfigs: updatedList });
    setTreeLineConfigs(updatedList);
    setTlHeadCodeInput('');
    setTlHeadNameInput('');
    setTlAllowedAlphabetsInput('');
    setNoticeMessage({
      type: 'success',
      text: `Saved Tree-Line Head "${name}" (${code}) with permitted alphabets: ${allowedAlphabets.join(', ')}.`,
    });
    setTimeout(() => setNoticeMessage(null), 4000);
  };

  const handleRemoveTreeLineConfig = async (id: string) => {
    const updatedList = treeLineConfigs.filter((c) => c.id !== id);
    const stgs = await clothingDb.getSettings();
    await clothingDb.saveSettings({ ...stgs, treeLineConfigs: updatedList });
    setTreeLineConfigs(updatedList);
    setNoticeMessage({
      type: 'success',
      text: 'Removed Tree-Line Head configuration. Existing user assignments were preserved.',
    });
    setTimeout(() => setNoticeMessage(null), 4000);
  };

  const handleTogglePaymentVerified = async (user: SerialUserAccount, verified: boolean) => {
    const accountId = user.customerId || user.id;
    const serverRes = await securityApi.adminVerifyPayment(accountId, verified);
    if (!serverRes.unavailable && !serverRes.ok) {
      setNoticeMessage({ type: 'error', text: serverRes.error || 'Server rejected payment verification update.' });
      setTimeout(() => setNoticeMessage(null), 4000);
      return;
    }

    const res = await clothingDb.markCustomerPaymentVerified(user.userNumber, verified, 'Admin');
    if (serverRes.ok || res.success) {
      await loadUsers();
      setNoticeMessage({
        type: 'success',
        text: verified
          ? `Payment verified for ${user.userNumber}. Customer can now complete password setup.`
          : `Payment verification cleared for ${user.userNumber}.`,
      });
    } else {
      setNoticeMessage({ type: 'error', text: res.error || 'Could not update payment status.' });
    }
    setTimeout(() => setNoticeMessage(null), 4000);
  };

  const filteredUsers = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (selectedCategoryFilter !== 'All' && u.category !== selectedCategoryFilter) return false;
      if (selectedStatusFilter !== 'All' && u.status !== selectedStatusFilter) return false;
      if (q) {
        const matchNumber = u.userNumber.toLowerCase().includes(q);
        const matchName = u.customerName.toLowerCase().includes(q);
        const matchBusiness = u.businessName.toLowerCase().includes(q);
        const matchPhone = u.phone.toLowerCase().includes(q);
        const matchEmail = u.email.toLowerCase().includes(q);
        return matchNumber || matchName || matchBusiness || matchPhone || matchEmail;
      }
      return true;
    });
  }, [users, debouncedSearch, selectedCategoryFilter, selectedStatusFilter]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!createBusinessName.trim() || !createCustomerName.trim() || !createPhone.trim()) {
      setModalError('Business name, customer contact name, and phone are required.');
      return;
    }
    if (!createRequireActivation && createInitialPassword.trim().length < 8) {
      setModalError('Initial password must be at least 8 characters (or keep "Issue one-time temporary password" checked).');
      return;
    }

    const normalizedHeadCode = createTreeLineHeadCode.trim().toUpperCase();
    const normalizedAlphabet = createTreeLineAlphabet.trim().toUpperCase();
    const configuredHead = treeLineConfigs.find(
      (cfg) => cfg.headCode.toUpperCase() === normalizedHeadCode
    );
    const selectedHead = users.find((u) => u.userNumber.toUpperCase() === normalizedHeadCode);
    const treeLineHeadId = configuredHead?.headUserId || selectedHead?.customerId || selectedHead?.id;
    const treeLineHeadName = configuredHead
      ? `${configuredHead.headName} (${configuredHead.headCode})`
      : selectedHead
      ? `${selectedHead.businessName || selectedHead.customerName} (${selectedHead.userNumber})`
      : normalizedHeadCode || undefined;

    // Validate Tree-Line Alphabet against Admin-configured permitted list & prevent duplicates
    if (normalizedAlphabet) {
      if (!normalizedHeadCode) {
        setModalError('Please select a Tree-Line Head before choosing a Tree-Line Alphabet.');
        return;
      }
      if (!configuredHead || !configuredHead.allowedAlphabets.includes(normalizedAlphabet)) {
        setModalError(
          `Tree-Line Alphabet "${normalizedAlphabet}" is not configured as permitted for Tree-Line Head "${normalizedHeadCode}".`
        );
        return;
      }
      const duplicateUser = users.find(
        (u) =>
          (u.treeLineHeadCode || '').trim().toUpperCase() === normalizedHeadCode &&
          (u.treeLineAlphabet || '').trim().toUpperCase() === normalizedAlphabet
      );
      const duplicateCust = customers.find(
        (c) =>
          (c.treeLineHeadCode || '').trim().toUpperCase() === normalizedHeadCode &&
          (c.treeLineAlphabet || '').trim().toUpperCase() === normalizedAlphabet
      );
      if (duplicateUser || duplicateCust) {
        const holder = duplicateUser?.userNumber || duplicateCust?.serialNumber || 'another account';
        setModalError(
          `Duplicate Tree-Line assignment blocked: "${normalizedAlphabet}" under "${normalizedHeadCode}" is already assigned to ${holder}.`
        );
        return;
      }
    }

    const resetCreateFields = () => {
      setCreateCustomerName('');
      setCreateBusinessName('');
      setCreatePhone('');
      setCreateEmail('');
      setCreateCustomCode('');
      setCreateInitialPassword('');
      setCreatePackageRank('Franchise');
      setCreateCustomerCategory('Wholesale');
      setCreatePricingCategory('');
      setCreateTreeLineHeadCode('');
      setCreateTreeLineAlphabet('');
      setCreatePaymentVerified(false);
      setCreateProfilePhotoUrl('');
    };

    const customCode = createCustomCode.trim().toUpperCase();
    const resolvedPricingCategory: PricingCategoryKey | undefined = createPricingCategory
      ? normalizePricingCategory(createPricingCategory)
      : undefined;
    const serverPricingCat: 'cat1' | 'cat2' | 'cat3' =
      resolvedPricingCategory === 'cat1' ||
      resolvedPricingCategory === 'cat2' ||
      resolvedPricingCategory === 'cat3'
        ? resolvedPricingCategory
        : createCategory === 'C'
        ? 'cat1'
        : createCategory === 'B'
        ? 'cat2'
        : 'cat3';

    const generateTempPasswordLocal = (): string => {
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$%*!';
      const bytes = new Uint8Array(12);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    };

    const now = new Date().toISOString();

    // 1. SERVER-FIRST CREATION (authoritative PostgreSQL account + scrypt hash)
    if (createPaymentVerified) {
      const serverRes = await securityApi.adminIssueCustomerCredentials({
        userNumber: customCode || undefined,
        fullName: createCustomerName.trim(),
        businessName: createBusinessName.trim(),
        phone: createPhone.trim(),
        email: createEmail.trim() || undefined,
        packageCategory: createCategory,
        pricingCategory: serverPricingCat,
        treeLineHeadCode: normalizedHeadCode || undefined,
        treeLineAlphabet: normalizedAlphabet || undefined,
        paymentVerified: true,
        expiresInHours: 48,
      });

      if (serverRes.ok && serverRes.data) {
        const acct = serverRes.data.account;
        const fourDigitCode = await clothingDb.generateUniqueFourDigitCode();
        // Mirror sanitized profile locally (never stores plaintext password or legacy hash)
        await clothingDb.saveCustomer({
          id: acct.id,
          name: acct.fullName,
          category: acct.packageCategory,
          initialPackageCategory: acct.packageCategory,
          packageRank: createPackageRank.trim() || `Package ${acct.packageCategory}`,
          customerCategory: createCustomerCategory.trim() || 'Wholesale',
          pricingCategory: acct.pricingCategory,
          treeLineHeadId,
          treeLineHeadCode: acct.treeLineHeadCode || normalizedHeadCode || undefined,
          treeLineHeadName,
          treeLineAlphabet: acct.treeLineAlphabet || normalizedAlphabet || undefined,
          paymentVerified: true,
          paymentVerifiedAt: acct.paymentVerifiedAt || now,
          paymentVerifiedBy: 'Admin',
          profilePhotoUrl: createProfilePhotoUrl || undefined,
          serialNumber: acct.userNumber,
          fourDigitCode,
          businessName: acct.businessName || createBusinessName.trim(),
          phone: acct.phone,
          email: acct.email || undefined,
          passwordHash: '',
          salt: '',
          status: 'active',
          approvalStatus: 'approved',
          registrationDate: acct.createdAt || now,
          createdAt: acct.createdAt || now,
          updatedAt: acct.updatedAt || now,
        });
        await clothingDb.saveSerialUser({
          id: acct.id,
          userNumber: acct.userNumber,
          customerId: acct.id,
          customerName: acct.fullName,
          businessName: acct.businessName || createBusinessName.trim(),
          phone: acct.phone,
          email: acct.email || '',
          category: acct.packageCategory,
          packageRank: createPackageRank.trim() || `Package ${acct.packageCategory}`,
          customerCategory: createCustomerCategory.trim() || 'Wholesale',
          pricingCategory: acct.pricingCategory,
          treeLineHeadId,
          treeLineHeadCode: acct.treeLineHeadCode || normalizedHeadCode || undefined,
          treeLineHeadName,
          treeLineAlphabet: acct.treeLineAlphabet || normalizedAlphabet || undefined,
          paymentVerified: true,
          paymentVerifiedAt: acct.paymentVerifiedAt || now,
          paymentVerifiedBy: 'Admin',
          profilePhotoUrl: createProfilePhotoUrl || undefined,
          status: 'active_pending_password_change',
          mustChangePassword: true,
          passwordHash: '',
          salt: '',
          createdAt: acct.createdAt || now,
          updatedAt: acct.updatedAt || now,
        });
        await loadUsers();
        setIsCreateModalOpen(false);
        resetCreateFields();
        setShowIssuedPassword(true);
        setIssuedCredentials({
          userNumber: serverRes.data.userNumber,
          fullName: acct.fullName,
          temporaryPassword: serverRes.data.temporaryPassword,
          expiresAt: serverRes.data.expiresAt,
          notice: serverRes.data.notice,
        });
        return;
      }

      if (!serverRes.unavailable) {
        setModalError(serverRes.error || 'Server rejected account creation. Verify Admin sign-in and inputs.');
        return;
      }
    } else {
      const serverRes = await securityApi.adminCreateCustomer({
        userNumber: customCode || (await clothingDb.generateNextSerialNumber(createCategory)),
        fullName: createCustomerName.trim(),
        businessName: createBusinessName.trim(),
        phone: createPhone.trim(),
        email: createEmail.trim() || undefined,
        packageCategory: createCategory,
        pricingCategory: serverPricingCat,
        treeLineHeadCode: normalizedHeadCode || undefined,
        treeLineAlphabet: normalizedAlphabet || undefined,
      });

      if (serverRes.ok && serverRes.data?.account) {
        const acct = serverRes.data.account;
        const fourDigitCode = await clothingDb.generateUniqueFourDigitCode();
        await clothingDb.saveCustomer({
          id: acct.id,
          name: acct.fullName,
          category: acct.packageCategory,
          initialPackageCategory: acct.packageCategory,
          packageRank: createPackageRank.trim() || `Package ${acct.packageCategory}`,
          customerCategory: createCustomerCategory.trim() || 'Wholesale',
          pricingCategory: acct.pricingCategory,
          treeLineHeadId,
          treeLineHeadCode: acct.treeLineHeadCode || normalizedHeadCode || undefined,
          treeLineHeadName,
          treeLineAlphabet: acct.treeLineAlphabet || normalizedAlphabet || undefined,
          paymentVerified: false,
          profilePhotoUrl: createProfilePhotoUrl || undefined,
          serialNumber: acct.userNumber,
          fourDigitCode,
          businessName: acct.businessName || createBusinessName.trim(),
          phone: acct.phone,
          email: acct.email || undefined,
          passwordHash: '',
          salt: '',
          status: 'inactive',
          approvalStatus: 'pending',
          registrationDate: acct.createdAt || now,
          createdAt: acct.createdAt || now,
          updatedAt: acct.updatedAt || now,
        });
        await clothingDb.saveSerialUser({
          id: acct.id,
          userNumber: acct.userNumber,
          customerId: acct.id,
          customerName: acct.fullName,
          businessName: acct.businessName || createBusinessName.trim(),
          phone: acct.phone,
          email: acct.email || '',
          category: acct.packageCategory,
          packageRank: createPackageRank.trim() || `Package ${acct.packageCategory}`,
          customerCategory: createCustomerCategory.trim() || 'Wholesale',
          pricingCategory: acct.pricingCategory,
          treeLineHeadId,
          treeLineHeadCode: acct.treeLineHeadCode || normalizedHeadCode || undefined,
          treeLineHeadName,
          treeLineAlphabet: acct.treeLineAlphabet || normalizedAlphabet || undefined,
          paymentVerified: false,
          profilePhotoUrl: createProfilePhotoUrl || undefined,
          status: 'pending_activation',
          mustChangePassword: false,
          passwordHash: '',
          salt: '',
          createdAt: acct.createdAt || now,
          updatedAt: acct.updatedAt || now,
        });
        await loadUsers();
        setIsCreateModalOpen(false);
        resetCreateFields();
        setNoticeMessage({
          type: 'success',
          text: `Saved Customer ID ${acct.userNumber} in PostgreSQL (Payment unverified). Verify payment, then click Issue Temp Password to enable first login.`,
        });
        setTimeout(() => setNoticeMessage(null), 7000);
        return;
      }

      if (!serverRes.unavailable) {
        setModalError(serverRes.error || 'Server rejected account creation. Verify Admin sign-in and inputs.');
        return;
      }
    }

    // 2. OFFLINE PREVIEW FALLBACK (BLOCKED in production; dev preview only when PG returns 503)
    if (import.meta.env.PROD) {
      setModalError(
        'PostgreSQL is required to create member accounts in production. Please configure DATABASE_URL and ensure the backend server is running.'
      );
      return;
    }
    const issuedTempPwd =
      createPaymentVerified && createRequireActivation
        ? generateTempPasswordLocal()
        : !createRequireActivation
        ? createInitialPassword.trim()
        : undefined;
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    if (customCode) {
      const existing = await clothingDb.getSerialUserByNumber(customCode);
      if (existing) {
        setModalError(`User Number "${customCode}" is already in use. Please generate a unique number.`);
        return;
      }
      const fourDigitCode = await clothingDb.generateUniqueFourDigitCode();
      const salt = generateSecureSalt(`salt_${customCode.toLowerCase()}`);
      const actCode = createPaymentVerified ? undefined : generateSecureActivationCode();
      const passwordToHash = issuedTempPwd || generateSecureHex(24);
      const passHash = await hashPassword(passwordToHash, salt);
      const customerId = `cust-${Date.now()}-${generateSecureHex(4)}`;
      const paymentVerifiedAt = createPaymentVerified ? now : undefined;
      const paymentVerifiedBy = createPaymentVerified ? 'Admin' : undefined;

      await clothingDb.saveCustomer({
        id: customerId,
        name: createCustomerName.trim(),
        category: createCategory,
        initialPackageCategory: createCategory,
        packageRank: createPackageRank.trim() || `Package ${createCategory}`,
        customerCategory: createCustomerCategory.trim() || 'Wholesale',
        pricingCategory: resolvedPricingCategory,
        treeLineHeadId,
        treeLineHeadCode: normalizedHeadCode || undefined,
        treeLineHeadName,
        treeLineAlphabet: normalizedAlphabet || undefined,
        paymentVerified: createPaymentVerified,
        paymentVerifiedAt,
        paymentVerifiedBy,
        profilePhotoUrl: createProfilePhotoUrl || undefined,
        serialNumber: customCode,
        fourDigitCode,
        businessName: createBusinessName.trim(),
        phone: createPhone.trim(),
        email: createEmail.trim() || undefined,
        passwordHash: passHash,
        salt,
        status: createPaymentVerified ? 'active' : 'inactive',
        approvalStatus: createPaymentVerified ? 'approved' : 'pending',
        registrationDate: now,
        createdAt: now,
        updatedAt: now,
      });

      const newUser: SerialUserAccount = {
        id: `usr-${Date.now()}-${generateSecureHex(4)}`,
        userNumber: customCode,
        customerId,
        customerName: createCustomerName.trim(),
        businessName: createBusinessName.trim(),
        phone: createPhone.trim(),
        email: createEmail.trim() || '',
        category: createCategory,
        packageRank: createPackageRank.trim() || `Package ${createCategory}`,
        customerCategory: createCustomerCategory.trim() || 'Wholesale',
        pricingCategory: resolvedPricingCategory,
        treeLineHeadId,
        treeLineHeadCode: normalizedHeadCode || undefined,
        treeLineHeadName,
        treeLineAlphabet: normalizedAlphabet || undefined,
        paymentVerified: createPaymentVerified,
        paymentVerifiedAt,
        paymentVerifiedBy,
        profilePhotoUrl: createProfilePhotoUrl || undefined,
        status: createPaymentVerified ? 'active_pending_password_change' : 'pending_activation',
        mustChangePassword: createPaymentVerified,
        activationCode: actCode,
        passwordHash: passHash,
        salt,
        createdAt: now,
        updatedAt: now,
      };
      await clothingDb.saveSerialUser(newUser);
      await loadUsers();
      setIsCreateModalOpen(false);
      resetCreateFields();
      if (createPaymentVerified && issuedTempPwd) {
        setShowIssuedPassword(true);
        setIssuedCredentials({
          userNumber: newUser.userNumber,
          fullName: newUser.customerName,
          temporaryPassword: issuedTempPwd,
          expiresAt,
          notice:
            'Shown ONLY ONCE (offline preview mode — PostgreSQL not configured). Copy both credentials and share securely; customer must set their own password on first login.',
        });
      } else {
        setNoticeMessage({
          type: 'success',
          text: `Issued User ID ${newUser.userNumber} (offline preview — Payment Unverified). Verify payment, then issue a temporary password${actCode ? ` · Activation code: ${actCode}` : ''}.`,
        });
        setTimeout(() => setNoticeMessage(null), 8000);
      }
      return;
    }

    const { serialNumber, customer } = await clothingDb.createCustomerWithSerial({
      name: createCustomerName.trim(),
      businessName: createBusinessName.trim(),
      phone: createPhone.trim(),
      category: createCategory,
      pricingCategory: resolvedPricingCategory,
      customPassword: issuedTempPwd,
      requireActivation: !createPaymentVerified,
      paymentVerified: createPaymentVerified,
      paymentVerifiedBy: 'Admin',
      treeLineHeadId,
      treeLineHeadCode: normalizedHeadCode || undefined,
      treeLineHeadName,
      treeLineAlphabet: normalizedAlphabet || undefined,
      status: createPaymentVerified ? 'active' : 'inactive',
      approvalStatus: createPaymentVerified ? 'approved' : 'pending',
    });

    const separatedPatch = {
      packageRank: createPackageRank.trim() || `Package ${createCategory}`,
      customerCategory: createCustomerCategory.trim() || 'Wholesale',
      pricingCategory: resolvedPricingCategory,
      treeLineHeadId,
      treeLineHeadCode: normalizedHeadCode || undefined,
      treeLineHeadName,
      treeLineAlphabet: normalizedAlphabet || undefined,
      paymentVerified: createPaymentVerified,
      paymentVerifiedAt: createPaymentVerified ? now : undefined,
      paymentVerifiedBy: createPaymentVerified ? 'Admin' : undefined,
      profilePhotoUrl: createProfilePhotoUrl || undefined,
    };
    if (customer) {
      await clothingDb.saveCustomer({ ...customer, ...separatedPatch, email: createEmail.trim() || undefined });
    }
    const createdSerialUser = await clothingDb.getSerialUserByNumber(serialNumber);
    if (createdSerialUser) {
      await clothingDb.saveSerialUser({
        ...createdSerialUser,
        ...separatedPatch,
        email: createEmail.trim() || '',
        status: createPaymentVerified ? 'active_pending_password_change' : 'pending_activation',
        mustChangePassword: createPaymentVerified,
        activationCode: createPaymentVerified ? undefined : createdSerialUser.activationCode,
      });
    }

    await loadUsers();
    setIsCreateModalOpen(false);
    resetCreateFields();

    if (createPaymentVerified && issuedTempPwd) {
      setShowIssuedPassword(true);
      setIssuedCredentials({
        userNumber: serialNumber,
        fullName: createCustomerName.trim(),
        temporaryPassword: issuedTempPwd,
        expiresAt,
        notice:
          'Shown ONLY ONCE (offline preview mode — PostgreSQL not configured). Copy both credentials and share securely; customer must set their own password on first login.',
      });
    } else {
      setNoticeMessage({
        type: 'success',
        text: `Issued sequential User ID ${serialNumber} (offline preview — Payment Unverified).${createdSerialUser?.activationCode ? ` Activation code: ${createdSerialUser.activationCode}` : ''}`,
      });
      setTimeout(() => setNoticeMessage(null), 8000);
    }
  };

  const handleOpenLimitModal = async (user: SerialUserAccount) => {
    const custId = user.customerId || user.id;
    const [ent, cust] = await Promise.all([
      clothingDb.ensureCustomerEntitlement(custId, user.category),
      clothingDb.getCustomer(custId),
    ]);
    setLimitTargetUser(user);
    setLimitLedger(ent);
    setLimitAmountInput(ent?.totalValueLimitNpr || 0);
    setLimitQtyInput(ent?.maxTotalQuantity || 0);
    setLimitValidFrom(ent?.validFrom || '');
    setLimitValidUntil(ent?.validUntil || '');
    setLimitRenewalPeriod(ent?.renewalPeriod || 'monthly');
    setLimitPricingCategory(user.pricingCategory || cust?.pricingCategory || '');
  };

  const toIsoDatetimeOrNull = (val: string): string | null => {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  };

  const handleSaveCustomerLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!limitTargetUser) return;
    setLimitBusy(true);
    try {
      const custId = limitTargetUser.customerId || limitTargetUser.id;
      const serverRes = await securityApi.adminConfigureLimit(custId, {
        approvedLimitAmount: Number(limitAmountInput),
        maxTotalQuantity: limitQtyInput > 0 ? Math.floor(limitQtyInput) : null,
        validFrom: toIsoDatetimeOrNull(limitValidFrom),
        validUntil: toIsoDatetimeOrNull(limitValidUntil),
        renewalPeriod: limitRenewalPeriod,
        reason: `Configured in Admin portal for ${limitTargetUser.userNumber}`,
      });
      if (!serverRes.unavailable && !serverRes.ok) {
        setNoticeMessage({
          type: 'error',
          text: serverRes.error || 'Server rejected package limit update.',
        });
        return;
      }

      const res = await clothingDb.saveCustomerEntitlementConfig({
        customerId: custId,
        packageType: limitTargetUser.category,
        totalValueLimitNpr: limitAmountInput,
        maxTotalQuantity: limitQtyInput > 0 ? limitQtyInput : undefined,
        validFrom: limitValidFrom || undefined,
        validUntil: limitValidUntil || undefined,
        renewalPeriod: limitRenewalPeriod,
      });

      const nextPricingCategory: PricingCategoryKey | undefined = limitPricingCategory
        ? normalizePricingCategory(limitPricingCategory)
        : undefined;

      const cust = await clothingDb.getCustomer(custId);
      if (cust && cust.pricingCategory !== nextPricingCategory) {
        await clothingDb.saveCustomer({
          ...cust,
          pricingCategory: nextPricingCategory,
          updatedAt: new Date().toISOString(),
        });
      }
      if (limitTargetUser.pricingCategory !== nextPricingCategory) {
        await clothingDb.saveSerialUser({
          ...limitTargetUser,
          pricingCategory: nextPricingCategory,
          updatedAt: new Date().toISOString(),
        });
      }
      await loadUsers();

      if (serverRes.ok || res.success) {
        setNoticeMessage({
          type: 'success',
          text: `Updated limits & pricing tier for ${limitTargetUser.userNumber} (₹${Number(limitAmountInput).toLocaleString('en-IN')}${limitQtyInput > 0 ? ` / ${limitQtyInput} pcs` : ''} · Rate Tier: ${nextPricingCategory ? getPricingCategoryLabel(nextPricingCategory) : 'Package Default'}).`,
        });
        setLimitTargetUser(null);
      } else {
        setNoticeMessage({ type: 'error', text: res.error || 'Could not save purchase limit.' });
      }
    } finally {
      setLimitBusy(false);
      setTimeout(() => setNoticeMessage(null), 4000);
    }
  };

  const handleProfilePhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const result = await readValidatedImageAsDataUrl(file, 'photo');
    if (!result.success || !result.dataUrl) {
      setModalError(result.error || 'Invalid profile photo file.');
      return;
    }
    setCreateProfilePhotoUrl(result.dataUrl);
  };

  const handleUpdateStatus = async (user: SerialUserAccount, newStatus: SerialUserAccount['status']) => {
    const accountId = user.customerId || user.id;
    const serverTargetStatus: 'active' | 'suspended' | 'inactive' =
      newStatus === 'active'
        ? 'active'
        : newStatus === 'revoked' || newStatus === 'suspended'
        ? 'suspended'
        : 'inactive';

    const serverRes = await securityApi.adminSetCustomerStatus(
      accountId,
      serverTargetStatus,
      `Admin updated status to ${serverTargetStatus}`
    );

    if (serverRes.ok) {
      await loadUsers();
      setNoticeMessage({
        type: 'success',
        text: `Updated account ${user.userNumber} status to ${serverTargetStatus.toUpperCase()} in PostgreSQL${
          serverTargetStatus !== 'active' ? ' (active sessions revoked immediately).' : '.'
        }`,
      });
      setTimeout(() => setNoticeMessage(null), 4000);
      return;
    }

    if (!serverRes.unavailable || import.meta.env.PROD) {
      setNoticeMessage({
        type: 'error',
        text: serverRes.error || 'Could not update account status on the PostgreSQL server.',
      });
      setTimeout(() => setNoticeMessage(null), 5000);
      return;
    }

    await clothingDb.saveSerialUser({
      ...user,
      status: newStatus,
      updatedAt: new Date().toISOString(),
    });
    await loadUsers();
    setNoticeMessage({
      type: 'success',
      text: `Updated offline preview account ${user.userNumber} status to ${newStatus.toUpperCase()}.`,
    });
    setTimeout(() => setNoticeMessage(null), 3000);
  };

  const handleExecuteResetPassword = async () => {
    if (!resetTargetUser) return;
    setResetError(null);

    const accountId = resetTargetUser.customerId || resetTargetUser.id;
    // Standardized single temp-password reset workflow (revokes existing sessions & forces change on next login)
    const serverReset = await securityApi.adminResetCustomerTempPassword(accountId, 48);
    if (serverReset.ok && serverReset.data) {
      const targetName = resetTargetUser.customerName || resetTargetUser.businessName;
      await loadUsers();
      setResetTargetUser(null);
      setNewAdminPassword('');
      setShowIssuedPassword(true);
      setIssuedCredentials({
        userNumber: serverReset.data.userNumber,
        fullName: targetName,
        temporaryPassword: serverReset.data.temporaryPassword,
        expiresAt: serverReset.data.expiresAt,
        notice: serverReset.data.notice,
      });
      return;
    }
    if (!serverReset.ok) {
      setResetError(
        serverReset.unavailable
          ? 'PostgreSQL backend is not connected. Connect the database before resetting customer passwords.'
          : serverReset.error || 'Server rejected temporary password reset request.'
      );
      return;
    }
  };

  const handleIssueTempCredentialsForUser = async (user: SerialUserAccount) => {
    if (!user.paymentVerified) {
      setNoticeMessage({
        type: 'error',
        text: `Verify complete package payment for ${user.userNumber} before issuing temporary login credentials.`,
      });
      setTimeout(() => setNoticeMessage(null), 5000);
      return;
    }
    const accountId = user.customerId || user.id;
    const serverRes = await securityApi.adminResetCustomerTempPassword(accountId, 48);
    if (serverRes.ok && serverRes.data) {
      await loadUsers();
      setShowIssuedPassword(true);
      setIssuedCredentials({
        userNumber: serverRes.data.userNumber,
        fullName: user.customerName || user.businessName,
        temporaryPassword: serverRes.data.temporaryPassword,
        expiresAt: serverRes.data.expiresAt,
        notice: serverRes.data.notice,
      });
      return;
    }
    setNoticeMessage({
      type: 'error',
      text: serverRes.unavailable
        ? 'PostgreSQL backend is not connected. Connect the database before issuing official temporary login credentials.'
        : serverRes.error || 'Could not issue a temporary password.',
    });
    setTimeout(() => setNoticeMessage(null), 5000);
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(text);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Client Authentication & Account Provisioning</span>
            <span aria-hidden="true">·</span>
            <span>C / B / F Strict Logical Separation</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 mt-1">
            Serial Codes & Client Accounts Generator
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Issue unique user serial numbers, assign C/B/F tier permissions, configure passwords, and manage activation access.
          </p>
        </div>

        <button
          onClick={() => setIsCreateModalOpen(true)}
          className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-colors shadow-xs flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4 text-amber-400" />
          <span>Generate Serial User Code</span>
        </button>
      </div>

      {dataSourceMode === 'offline_preview' && dataSourceError && (
        <div className="p-3.5 rounded-xl text-xs bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Offline Browser Preview Mode — PostgreSQL Not Connected</div>
            <div className="mt-0.5 text-amber-900">{dataSourceError}</div>
          </div>
        </div>
      )}

      {dataSourceMode === 'error' && dataSourceError && (
        <div className="p-3.5 rounded-xl text-xs bg-rose-50 border border-rose-300 text-rose-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Unable to Load PostgreSQL Member Accounts</div>
            <div className="mt-0.5">{dataSourceError}</div>
          </div>
        </div>
      )}

      {noticeMessage && (
        <div
          className={`p-3.5 rounded-xl text-xs flex items-center gap-2 ${
            noticeMessage.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border border-rose-200 text-rose-800'
          }`}
        >
          {noticeMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span className="font-semibold">{noticeMessage.text}</span>
        </div>
      )}

      {/* Category Stats Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {(['C', 'B', 'F'] as CustomerCategory[]).map((cat) => {
          const catUsers = users.filter((u) => u.category === cat);
          const activeCount = catUsers.filter((u) => u.status === 'active').length;

          return (
            <div
              key={cat}
              onClick={() => setSelectedCategoryFilter(cat === selectedCategoryFilter ? 'All' : cat)}
              className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                selectedCategoryFilter === cat
                  ? 'bg-slate-900 text-white border-slate-900 shadow-md'
                  : 'bg-white hover:bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                  Category {cat} Accounts
                </span>
                <span
                  className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs ${
                    selectedCategoryFilter === cat ? 'bg-amber-400 text-slate-950' : 'bg-slate-100 text-slate-800'
                  }`}
                >
                  {cat}
                </span>
              </div>
              <div className="mt-2 text-2xl font-bold font-mono">{catUsers.length}</div>
              <div className="mt-1 text-[11px] opacity-75">
                {activeCount} active · {catUsers.length - activeCount} pending/inactive
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 border border-slate-200 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 shadow-2xs">
        <div className="relative w-full sm:w-80">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search serial number, customer, phone..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs focus:bg-white focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
          <div className="flex items-center gap-1 text-xs">
            <span className="text-slate-400 text-[11px] uppercase font-bold mr-1">Category:</span>
            {['All', 'C', 'B', 'F'].map((c) => (
              <button
                key={c}
                onClick={() => setSelectedCategoryFilter(c as any)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  selectedCategoryFilter === c
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 text-xs ml-2">
            <span className="text-slate-400 text-[11px] uppercase font-bold mr-1">Status:</span>
            {['All', 'active', 'active_pending_password_change', 'pending_activation', 'suspended', 'inactive'].map((s) => (
              <button
                key={s}
                onClick={() => setSelectedStatusFilter(s)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold capitalize cursor-pointer transition-colors whitespace-nowrap ${
                  selectedStatusFilter === s
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {s === 'active_pending_password_change' ? 'First Login Pending' : s.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Collapsible Admin Tree-Line Heads & Permitted Alphabets Manager */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <button
          type="button"
          onClick={() => setIsTreeLinePanelOpen((prev) => !prev)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left bg-[#efebe0]/60 hover:bg-[#efebe0] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-[#143f2c]">
            <Network className="w-4 h-4 text-[#143f2c]" />
            <span>Configure Tree-Line Heads &amp; Permitted Alphabets ({treeLineConfigs.length})</span>
          </div>
          <span className="text-[11px] font-semibold text-[#143f2c]">
            {isTreeLinePanelOpen ? 'Hide' : 'Manage'}
          </span>
        </button>

        {isTreeLinePanelOpen && (
          <div className="p-5 border-t border-[#d8d1c2] space-y-4 text-xs">
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Define each Tree-Line Head and the exact alphabets permitted under it. No alphabets are assumed or pre-filled by default.
            </p>

            {tlConfigError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-center gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{tlConfigError}</span>
              </div>
            )}

            <form onSubmit={handleSaveTreeLineConfig} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block font-bold text-[#143f2c] mb-1">Tree-Line Head Code *</label>
                <input
                  type="text"
                  value={tlHeadCodeInput}
                  onChange={(e) => setTlHeadCodeInput(e.target.value.toUpperCase())}
                  placeholder="e.g. C-0001"
                  className="w-full bg-white border border-[#d8d1c2] rounded-xl px-3 py-2 text-xs font-mono uppercase"
                />
              </div>
              <div>
                <label className="block font-bold text-[#143f2c] mb-1">Tree-Line Head Name *</label>
                <input
                  type="text"
                  value={tlHeadNameInput}
                  onChange={(e) => setTlHeadNameInput(e.target.value)}
                  placeholder="Head display name"
                  className="w-full bg-white border border-[#d8d1c2] rounded-xl px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block font-bold text-[#143f2c] mb-1">Permitted Alphabets *</label>
                <input
                  type="text"
                  value={tlAllowedAlphabetsInput}
                  onChange={(e) => setTlAllowedAlphabetsInput(e.target.value.toUpperCase())}
                  placeholder="e.g. A, B, C"
                  className="w-full bg-white border border-[#d8d1c2] rounded-xl px-3 py-2 text-xs font-mono uppercase"
                />
              </div>
              <button
                type="submit"
                className="min-h-[38px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-[#efebe0] font-bold rounded-xl cursor-pointer"
              >
                Save Tree-Line Head
              </button>
            </form>

            {treeLineConfigs.length === 0 ? (
              <div className="p-3 bg-[#efebe0]/40 border border-dashed border-[#d8d1c2] rounded-xl text-[11px] text-slate-600">
                No Tree-Line Heads configured yet. Add a head and its permitted alphabets above before assigning alphabets to new users.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {treeLineConfigs.map((cfg) => (
                  <div
                    key={cfg.id}
                    className="p-3 rounded-xl border border-[#d8d1c2] bg-[#efebe0]/30 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#143f2c] truncate">
                        {cfg.headName}{' '}
                        <span className="font-mono text-[11px] text-slate-600">({cfg.headCode})</span>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {cfg.allowedAlphabets.map((alpha) => (
                          <span
                            key={alpha}
                            className="px-2 py-0.5 rounded bg-[#143f2c] text-[#efebe0] font-mono text-[10px] font-bold"
                          >
                            {alpha}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemoveTreeLineConfig(cfg.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer shrink-0"
                      title="Remove Tree-Line Head configuration"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Accounts Table */}
      <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-xs overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
            <tr>
              <th className="px-5 py-3.5">User Number / Serial</th>
              <th className="px-4 py-3.5">Category &amp; Tree-Line</th>
              <th className="px-4 py-3.5">Customer & Business</th>
              <th className="px-4 py-3.5">Contact Details</th>
              <th className="px-4 py-3.5">Access &amp; Payment</th>
              <th className="px-4 py-3.5">Last Login</th>
              <th className="px-5 py-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-8 text-center text-slate-400 text-xs">
                  No serial user accounts match your search filters.
                </td>
              </tr>
            ) : (
              filteredUsers.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sm text-slate-900 bg-slate-100 px-2 py-0.5 rounded-lg border border-slate-200">
                        {u.userNumber}
                      </span>
                      <button
                        onClick={() => copyToClipboard(u.userNumber)}
                        className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                        title="Copy User Number"
                      >
                        {copiedCode === u.userNumber ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex flex-col items-start gap-1">
                      <span className="px-2 py-0.5 rounded font-bold text-xs bg-[#143f2c] text-[#efebe0]">
                        Package {u.category}
                      </span>
                      <span className="text-[10px] font-semibold text-[#143f2c]/80">
                        {u.pricingCategory
                          ? `Rate: ${getPricingCategoryLabel(u.pricingCategory)}`
                          : 'Rate: Package Default'}
                      </span>
                      {(u.treeLineHeadCode || u.treeLineAlphabet) && (
                        <span className="text-[10px] font-semibold text-[#143f2c] bg-[#efebe0] border border-[#c6a87b]/50 px-1.5 py-0.5 rounded font-mono">
                          {u.treeLineHeadCode || 'Tree-Line'}
                          {u.treeLineAlphabet ? ` · Alpha: ${u.treeLineAlphabet}` : ''}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-bold text-slate-900">{u.businessName}</div>
                    <div className="text-[11px] text-slate-500">{u.customerName}</div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="text-slate-800 font-mono">{u.phone}</div>
                    <div className="text-[11px] text-slate-400">{u.email}</div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex flex-col items-start gap-1">
                      {u.status === 'active' && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                          Active
                        </span>
                      )}
                      {u.status === 'active_pending_password_change' && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800">
                          Active · Temp Password
                        </span>
                      )}
                      {u.status === 'pending_activation' && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                          Pending Activation {u.activationCode ? `(${u.activationCode})` : ''}
                        </span>
                      )}
                      {u.status === 'inactive' && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-700">
                          Inactive
                        </span>
                      )}
                      {u.status === 'revoked' && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">
                          Revoked
                        </span>
                      )}
                      {u.status === 'suspended' && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">
                          Suspended
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-semibold ${
                          u.mustChangePassword ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {u.mustChangePassword ? 'First Login Pending' : 'Password Set'}
                      </span>
                      <span
                        className={`text-[10px] font-semibold ${
                          u.profileCompleted ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {u.profileCompleted ? 'Profile Complete' : 'Profile Pending'}
                      </span>
                      {u.paymentVerified ? (
                        <span className="text-[10px] font-bold text-[#143f2c]">
                          Payment Verified
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-amber-700">
                          Payment Unverified
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-slate-500 font-mono text-[11px]">
                    {u.lastLogin ? u.lastLogin.slice(0, 16).replace('T', ' ') : 'Never'}
                  </td>
                  <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                    {!u.paymentVerified && (
                      <button
                        type="button"
                        onClick={() => void handleTogglePaymentVerified(u, true)}
                        className="px-2.5 py-1 bg-[#c6a87b]/30 hover:bg-[#143f2c] text-[#143f2c] hover:text-[#efebe0] border border-[#c6a87b] font-bold rounded-lg text-[11px] cursor-pointer transition-colors"
                        title="Confirm full payment verified by Admin"
                      >
                        Verify Pay
                      </button>
                    )}
                    <button
                      onClick={() => void handleOpenLimitModal(u)}
                      className="px-2.5 py-1 bg-[#efebe0] hover:bg-[#143f2c] text-[#143f2c] hover:text-[#efebe0] border border-[#d8d1c2] font-bold rounded-lg text-[11px] cursor-pointer transition-colors"
                      title="Configure customer purchase limits (amount & quantity)"
                    >
                      Limits
                    </button>
                    {u.paymentVerified && (
                      <button
                        type="button"
                        onClick={() => void handleIssueTempCredentialsForUser(u)}
                        className="px-2.5 py-1 bg-[#143f2c] hover:bg-[#0f3021] text-[#efebe0] font-bold rounded-lg text-[11px] cursor-pointer transition-colors"
                        title="Generate one-time temporary password (shown once; forces change on first login)"
                      >
                        Issue Temp Pass
                      </button>
                    )}
                    <button
                      onClick={() => setResetTargetUser(u)}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-[11px] cursor-pointer"
                      title="Set or reset client password"
                    >
                      Reset Password
                    </button>
                    {u.status === 'active' ? (
                      <button
                        onClick={() => handleUpdateStatus(u, 'revoked')}
                        className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold rounded-lg text-[11px] cursor-pointer"
                        title="Revoke client access"
                      >
                        Revoke
                      </button>
                    ) : (
                      <button
                        onClick={() => handleUpdateStatus(u, 'active')}
                        className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold rounded-lg text-[11px] cursor-pointer"
                        title="Activate client access"
                      >
                        Activate
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* MODAL: Generate / Create Serial User */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-6 space-y-4 border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-slate-900 font-bold text-base">
                <KeyRound className="w-5 h-5 text-amber-500" />
                <span>Generate Client Serial User Code</span>
              </div>
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3.5 text-xs">
              {modalError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-center gap-2 font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  1. Select Internal Account Category (C, B, or F) *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['C', 'B', 'F'] as CustomerCategory[]).map((cat) => (
                    <button
                      type="button"
                      key={cat}
                      onClick={() => setCreateCategory(cat)}
                      className={`py-2 px-3 rounded-xl border text-center font-bold cursor-pointer transition-colors ${
                        createCategory === cat
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Tier {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Business / Store Name *</label>
                  <input
                    type="text"
                    required
                    value={createBusinessName}
                    onChange={(e) => setCreateBusinessName(e.target.value)}
                    placeholder="e.g. Royal Bespoke Suits"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Contact Person Name *</label>
                  <input
                    type="text"
                    required
                    value={createCustomerName}
                    onChange={(e) => setCreateCustomerName(e.target.value)}
                    placeholder="e.g. Bibek Shrestha"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Phone Number *</label>
                  <input
                    type="tel"
                    required
                    value={createPhone}
                    onChange={(e) => setCreatePhone(e.target.value)}
                    placeholder="e.g. 9841234567"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Email Address</label>
                  <input
                    type="email"
                    value={createEmail}
                    onChange={(e) => setCreateEmail(e.target.value)}
                    placeholder="e.g. store@example.com"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* Separated Classification Fields */}
              <div className="p-3 bg-[#efebe0]/60 border border-[#d8d1c2] rounded-xl space-y-2.5">
                <div className="text-[11px] font-bold text-[#143f2c] uppercase tracking-wider">
                  Separated Profile Fields (Package Rank / Category / Tree-Line Head)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Package Rank</label>
                    <select
                      value={createPackageRank}
                      onChange={(e) => setCreatePackageRank(e.target.value)}
                      className="w-full bg-white border border-[#d8d1c2] rounded-lg px-2.5 py-2 text-xs"
                    >
                      <option value="Franchise">Franchise</option>
                      <option value="Baron">Baron</option>
                      <option value="Count">Count</option>
                      <option value="Premarq">Premarq</option>
                      <option value="Marquis">Marquis</option>
                      <option value="Preduke">Preduke</option>
                      <option value="Duke">Duke</option>
                      <option value="Arc Duke">Arc Duke</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Customer Segment</label>
                    <select
                      value={createCustomerCategory}
                      onChange={(e) => setCreateCustomerCategory(e.target.value)}
                      className="w-full bg-white border border-[#d8d1c2] rounded-lg px-2.5 py-2 text-xs"
                    >
                      <option value="Wholesale">Wholesale</option>
                      <option value="Retail">Retail</option>
                      <option value="Distributor">Distributor</option>
                      <option value="Dealer">Dealer</option>
                      <option value="Boutique">Boutique</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-[#143f2c] mb-1">
                    Pricing Category (Confidential Rate Tier)
                  </label>
                  <select
                    value={createPricingCategory}
                    onChange={(e) => setCreatePricingCategory(e.target.value as PricingCategoryKey | '')}
                    className="w-full bg-white border border-[#c6a87b] rounded-lg px-2.5 py-2 text-xs font-semibold text-[#143f2c]"
                  >
                    <option value="">Use Package {createCategory} Default</option>
                    {PRICING_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-[#143f2c]/70 mt-1">
                    Controls which single product rate this customer sees. Independent from Package Rank (F/B/C).
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Tree-Line Head / Name</label>
                    <select
                      value={createTreeLineHeadCode}
                      onChange={(e) => {
                        setCreateTreeLineHeadCode(e.target.value);
                        setCreateTreeLineAlphabet('');
                      }}
                      className="w-full bg-white border border-[#d8d1c2] rounded-lg px-2.5 py-2 text-xs"
                    >
                      <option value="">None / Direct under Company</option>
                      {treeLineHeadOptions.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.code} — {opt.name}
                          {opt.source === 'configured' ? ' (Configured)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-[#143f2c] mb-1">Tree-Line Alphabet</label>
                    <select
                      value={createTreeLineAlphabet}
                      onChange={(e) => setCreateTreeLineAlphabet(e.target.value)}
                      disabled={!createTreeLineHeadCode || permittedAlphabetsForSelectedHead.length === 0}
                      className="w-full bg-white border border-[#c6a87b] rounded-lg px-2.5 py-2 text-xs font-mono font-bold text-[#143f2c] disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <option value="">
                        {!createTreeLineHeadCode
                          ? 'Select Tree-Line Head first'
                          : permittedAlphabetsForSelectedHead.length === 0
                          ? 'No permitted alphabets configured'
                          : 'Select permitted alphabet'}
                      </option>
                      {permittedAlphabetsForSelectedHead.map((alpha) => {
                        const isUsed = usedAlphabetsForSelectedHead.has(alpha);
                        return (
                          <option key={alpha} value={alpha} disabled={isUsed}>
                            {alpha} {isUsed ? '(Already assigned)' : '(Available)'}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>
                {createTreeLineHeadCode && permittedAlphabetsForSelectedHead.length === 0 && (
                  <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    No permitted alphabets are configured for {createTreeLineHeadCode}. Use "Configure Tree-Line Heads &amp; Permitted Alphabets" above to add them.
                  </p>
                )}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between gap-3">
                    <label className="flex items-center gap-2 font-semibold text-[#143f2c] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createPaymentVerified}
                        onChange={(e) => setCreatePaymentVerified(e.target.checked)}
                        className="rounded border-[#d8d1c2]"
                      />
                      <span>Payment Verified by Admin</span>
                    </label>
                    <label className="text-[11px] font-semibold text-[#143f2c] underline cursor-pointer">
                      <input type="file" accept=".png,.jpg,.jpeg,.webp" onChange={handleProfilePhotoFile} className="hidden" />
                      {createProfilePhotoUrl ? 'Change Photo ✓' : 'Upload Photo (max 5 MB)'}
                    </label>
                  </div>
                  {!createPaymentVerified && (
                    <p className="text-[10px] text-slate-600">
                      Customer cannot complete Set Up Password until Administration marks payment verified.
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Custom User ID (Leave blank to auto-generate)
                </label>
                <input
                  type="text"
                  value={createCustomCode}
                  onChange={(e) => setCreateCustomCode(e.target.value.toUpperCase())}
                  placeholder={`Leave blank to auto-create ${createCategory}-XXXXX`}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono uppercase"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Sequential ID rule stays unchanged until final 2-alphabet mapping is approved by owner.
                </p>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="req-act"
                    checked={createRequireActivation}
                    onChange={(e) => setCreateRequireActivation(e.target.checked)}
                    className="rounded border-slate-300 text-slate-900 cursor-pointer"
                  />
                  <label htmlFor="req-act" className="font-semibold text-slate-700 cursor-pointer">
                    Issue one-time temporary password (user must create their own personal password on first login)
                  </label>
                </div>

                {!createRequireActivation && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Initial Password (min. 8 characters, securely hashed)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={createInitialPassword}
                      onChange={(e) => setCreateInitialPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      autoComplete="new-password"
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono"
                    />
                  </div>
                )}
              </div>

              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl shadow-xs cursor-pointer"
                >
                  Create & Issue User Number
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Reset Password */}
      {resetTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-slate-200 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                <Lock className="w-4 h-4 text-amber-500" />
                <span>Reset Password for User {resetTargetUser.userNumber}</span>
              </div>
              <button
                onClick={() => setResetTargetUser(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </div>

            <p className="text-slate-600">
              Business: <strong>{resetTargetUser.businessName}</strong> ({resetTargetUser.customerName})
            </p>

            {resetError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-center gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{resetError}</span>
              </div>
            )}

            {dataSourceMode === 'offline_preview' ? (
              <div>
                <label className="block font-bold text-slate-700 mb-1">Set Temporary Password (Offline Preview Only, min. 8 chars)</label>
                <input
                  type="password"
                  minLength={8}
                  value={newAdminPassword}
                  placeholder="Enter strong temporary password..."
                  onChange={(e) => setNewAdminPassword(e.target.value)}
                  autoComplete="new-password"
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-mono text-xs"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Stored hashed only. The user will be required to create their own permanent password on next login.
                </span>
              </div>
            ) : (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-950">
                This will generate a secure one-time temporary password (valid for 48 hours), immediately revoke all active sessions for <strong>{resetTargetUser.userNumber}</strong>, and force the member to create a new personal password on their next login.
              </div>
            )}

            <div className="pt-2 flex justify-end gap-2">
              <button
                onClick={() => setResetTargetUser(null)}
                className="px-3.5 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleExecuteResetPassword}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl cursor-pointer"
              >
                Issue One-Time Temp Password
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL: Configure Customer Purchase Limits */}
      {limitTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#143f2c]/65">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-[#d8d1c2] text-xs">
            <div className="flex items-center justify-between border-b border-[#d8d1c2] pb-3">
              <div>
                <h3 className="font-bold text-sm text-[#143f2c]">
                  Purchase Limits — {limitTargetUser.userNumber}
                </h3>
                <p className="text-[11px] text-slate-500">{limitTargetUser.businessName}</p>
              </div>
              <button
                type="button"
                onClick={() => setLimitTargetUser(null)}
                className="p-1 text-slate-400 hover:text-[#143f2c] cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            {limitLedger && (() => {
              const s = computePurchaseLimitSummary(limitLedger);
              return (
                <div className="grid grid-cols-3 gap-2 text-[11px] bg-[#efebe0]/70 p-2.5 rounded-xl border border-[#d8d1c2]">
                  <div>
                    <span className="text-slate-500 block text-[10px]">Used</span>
                    <strong className="font-mono text-[#143f2c]">₹{s.usedAmount.toLocaleString('en-IN')}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Pending</span>
                    <strong className="font-mono text-amber-800">₹{s.pendingAmount.toLocaleString('en-IN')}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Remaining</span>
                    <strong className="font-mono text-emerald-800">₹{s.remainingAmount.toLocaleString('en-IN')}</strong>
                  </div>
                </div>
              );
            })()}

            <form onSubmit={handleSaveCustomerLimits} className="space-y-3">
              <div>
                <label className="block font-bold text-[#143f2c] mb-1">
                  Pricing Category Override (Rate Tier)
                </label>
                <select
                  value={limitPricingCategory}
                  onChange={(e) => setLimitPricingCategory(e.target.value as PricingCategoryKey | '')}
                  className="w-full border border-[#c6a87b] rounded-xl px-3 py-2 font-semibold text-[#143f2c] bg-[#efebe0]/40"
                >
                  <option value="">Use Package {limitTargetUser.category} Default</option>
                  {PRICING_CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-500 mt-1">
                  Changing this changes ONLY this customer&apos;s visible product rate without altering Package {limitTargetUser.category}.
                </p>
              </div>
              <div>
                <label className="block font-bold text-[#143f2c] mb-1">Total Amount Limit (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={limitAmountInput}
                  onChange={(e) => setLimitAmountInput(Number(e.target.value))}
                  className="w-full border border-[#d8d1c2] rounded-xl px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-[#143f2c] mb-1">Total Quantity Limit (pcs, 0 = no cap)</label>
                <input
                  type="number"
                  min={0}
                  value={limitQtyInput}
                  onChange={(e) => setLimitQtyInput(Number(e.target.value))}
                  className="w-full border border-[#d8d1c2] rounded-xl px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-[#143f2c] mb-1">Renewal Period</label>
                <select
                  value={limitRenewalPeriod}
                  onChange={(e) => setLimitRenewalPeriod(e.target.value as 'monthly' | 'quarterly' | 'annual' | 'none')}
                  className="w-full border border-[#d8d1c2] rounded-xl px-3 py-2"
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="annual">Annual</option>
                  <option value="none">No Auto-Reset</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-[#143f2c] mb-1">Valid From</label>
                  <input
                    type="date"
                    value={limitValidFrom}
                    onChange={(e) => setLimitValidFrom(e.target.value)}
                    className="w-full border border-[#d8d1c2] rounded-xl px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#143f2c] mb-1">Valid Until</label>
                  <input
                    type="date"
                    value={limitValidUntil}
                    onChange={(e) => setLimitValidUntil(e.target.value)}
                    className="w-full border border-[#d8d1c2] rounded-xl px-2.5 py-2"
                  />
                </div>
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setLimitTargetUser(null)}
                  className="px-3.5 py-2 border border-[#d8d1c2] rounded-xl text-[#143f2c] hover:bg-[#efebe0] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={limitBusy}
                  className="px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {limitBusy ? 'Saving...' : 'Save Purchase Limit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: One-Time User ID & Temporary Password (Shown Strictly Once) */}
      {issuedCredentials && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-[#c6a87b]">
            <div className="flex items-start justify-between border-b border-[#d8d1c2] pb-3">
              <div>
                <h3 className="font-bold text-base text-[#143f2c]">Customer Credentials Issued</h3>
                <p className="text-[11px] text-slate-600 mt-0.5">{issuedCredentials.fullName}</p>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 bg-amber-100 px-2 py-0.5 rounded">
                Shown Once
              </span>
            </div>

            <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-[11px] text-amber-950">
              {issuedCredentials.notice}
            </div>

            <div className="space-y-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-2xl p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] uppercase font-bold text-slate-500">Official User ID</div>
                  <div className="font-mono text-base font-bold text-[#143f2c]">
                    {issuedCredentials.userNumber}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyToClipboard(issuedCredentials.userNumber)}
                  className="px-3 py-1.5 bg-white border border-[#d8d1c2] rounded-lg text-[11px] font-bold text-[#143f2c] cursor-pointer"
                >
                  {copiedCode === issuedCredentials.userNumber ? 'Copied' : 'Copy ID'}
                </button>
              </div>

              <div className="border-t border-[#d8d1c2] pt-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] uppercase font-bold text-slate-500">One-Time Temporary Password</div>
                  <div className="font-mono text-base font-bold text-[#143f2c]">
                    {showIssuedPassword ? issuedCredentials.temporaryPassword : '••••••••••••'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowIssuedPassword((v) => !v)}
                    className="px-2.5 py-1.5 bg-white border border-[#d8d1c2] rounded-lg text-[11px] font-semibold text-slate-700 cursor-pointer"
                  >
                    {showIssuedPassword ? 'Hide' : 'Show'}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(issuedCredentials.temporaryPassword)}
                    className="px-3 py-1.5 bg-white border border-[#d8d1c2] rounded-lg text-[11px] font-bold text-[#143f2c] cursor-pointer"
                  >
                    {copiedCode === issuedCredentials.temporaryPassword ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <div className="text-[10px] text-slate-500 pt-1">
                Expires: <span className="font-mono">{issuedCredentials.expiresAt.slice(0, 16).replace('T', ' ')} UTC</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  copyToClipboard(
                    `ELEVA TEXTILE Login Credentials\nUser ID: ${issuedCredentials.userNumber}\nTemporary Password: ${issuedCredentials.temporaryPassword}\nNote: You must create a new personal password on first login.`
                  )
                }
                className="flex-1 min-h-[40px] px-4 py-2 bg-[#c6a87b] hover:bg-[#b89768] text-[#143f2c] font-bold rounded-xl text-xs cursor-pointer"
              >
                {copiedCode?.startsWith('ELEVA TEXTILE') ? 'Copied Both Credentials' : 'Copy Both Credentials'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIssuedCredentials(null);
                  setShowIssuedPassword(true);
                }}
                className="min-h-[40px] px-4 py-2 bg-[#143f2c] hover:bg-[#0f3021] text-[#efebe0] font-bold rounded-xl text-xs cursor-pointer"
              >
                Done & Clear
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
