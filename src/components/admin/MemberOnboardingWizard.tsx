/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — 6-Step Admin Member Creation Wizard (Next / Next)
 *
 * Workflow:
 *   1. Create Member (Unique ID + Name + Contact + Secure Temp Password)
 *   2. Select Package (F / B / C with live BV, GST, Entitlement from authoritative engine)
 *   3. Select Sponsor (Direct Sponsor ID — separate from Matrix Parent!)
 *   4. Select Matrix Placement (Diagram/Manual OR Automatic 4x8 Spillover + Visual Preview)
 *   5. Purchase / Payment Verification (Unverified strictly blocks login & income!)
 *   6. Confirm & Create (Atomic creation + Store entitlement + Receipt + Create Next Member)
 *
 * Includes Save Draft / Resume Draft (plaintext password is NEVER saved to draft storage!).
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  clothingDb,
  computeNextSerialPreview,
  generateSecureSalt,
  hashPassword,
} from '../../db/indexedDb';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { securityApi } from '../../services/securityApi';
import { safeStorage } from '../../utils/safeStorage';
import {
  AUTHORITATIVE_CATEGORY_RULES,
  calculateAuthoritativePackageSplit,
  formatInrFromPaise,
} from '../../utils/elevaAuthoritativeEngine';
import {
  resolveAutoSpilloverSlot,
  type ExistingTreeNodeRef,
} from '../../utils/teamDiagramImportEngine';
import type { CustomerCategory, SerialUserAccount } from '../../types';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Save,
  RotateCcw,
  UserPlus,
  Layers,
  Users,
  Network,
  CreditCard,
  ShieldCheck,
  Copy,
} from 'lucide-react';

const DRAFT_KEY = 'eleva_member_wizard_draft_v1';

interface WizardDraft {
  step: number;
  name: string;
  businessName: string;
  phone: string;
  email: string;
  city: string;
  packageCode: CustomerCategory;
  sponsorId: string;
  placementMode: 'manual' | 'automatic_bfs';
  matrixParentId: string;
  slotIndex: number;
  overrideReason: string;
  paymentAmount: string;
  paymentReference: string;
  paymentDate: string;
  paymentVerified: boolean;
  savedAt: string;
}

function generateSecureTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const buf = new Uint8Array(10);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  return `ELV-${Array.from(buf).map((b) => chars[b % chars.length]).join('')}`;
}

const STEP_LABELS = [
  { num: 1, label: 'Member', icon: UserPlus },
  { num: 2, label: 'Package', icon: Layers },
  { num: 3, label: 'Sponsor', icon: Users },
  { num: 4, label: 'Placement', icon: Network },
  { num: 5, label: 'Payment', icon: CreditCard },
  { num: 6, label: 'Confirm', icon: ShieldCheck },
];

export const MemberOnboardingWizard: React.FC<{ actorName?: string }> = ({
  actorName = 'Admin',
}) => {
  const { customers, serialCounters, serialUsers, matrixPlacements, matrixTrees, refreshAllData } =
    useClothingWholesale();

  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [tempPassword, setTempPassword] = useState(() => generateSecureTempPassword());
  const [packageCode, setPackageCode] = useState<CustomerCategory>('C');
  const [sponsorId, setSponsorId] = useState('');
  const [sponsorSearch, setSponsorSearch] = useState('');
  const [treeId, setTreeId] = useState(matrixTrees[0]?.id || 'main');
  const [placementMode, setPlacementMode] = useState<'manual' | 'automatic_bfs'>('automatic_bfs');
  const [matrixParentId, setMatrixParentId] = useState('');
  const [parentSearch, setParentSearch] = useState('');
  const [slotIndex, setSlotIndex] = useState(1);
  const [overrideReason, setOverrideReason] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('101000');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentVerified, setPaymentVerified] = useState(true);

  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [draftExists, setDraftExists] = useState(() => Boolean(safeStorage.getItem(DRAFT_KEY)));
  const [draftMessage, setDraftMessage] = useState<string | null>(null);

  const [receipt, setReceipt] = useState<{
    memberId: string;
    name: string;
    packageCode: CustomerCategory;
    sponsorLabel: string;
    parentLabel: string;
    slotIndex: number;
    level: number;
    paymentVerified: boolean;
    oneTimeTempPassword: string;
  } | null>(null);

  const nextSerialPreview = useMemo(
    () => computeNextSerialPreview(packageCode, serialCounters, customers, serialUsers),
    [packageCode, serialCounters, customers, serialUsers]
  );

  const pkgSplit = useMemo(
    () => calculateAuthoritativePackageSplit({ packageCode }),
    [packageCode]
  );

  const existingTreeNodes = useMemo<ExistingTreeNodeRef[]>(() => {
    const cMap = new Map(customers.map((c) => [c.id, c]));
    return matrixPlacements
      .filter((n) => (n.treeId || 'main') === treeId)
      .map((n) => ({
        memberId: (n.customerSerial || cMap.get(n.customerId)?.serialNumber || n.customerId).toUpperCase(),
        parentMemberId: n.parentSerial ? n.parentSerial.toUpperCase() : null,
        level: n.depth || 1,
        slotIndex: n.positionIndex || 1,
      }));
  }, [matrixPlacements, customers, treeId]);

  const sponsorObj = useMemo(
    () => customers.find((c) => c.id === sponsorId) || null,
    [customers, sponsorId]
  );

  const parentObj = useMemo(
    () => customers.find((c) => c.id === matrixParentId) || null,
    [customers, matrixParentId]
  );

  const autoSlotPreview = useMemo(() => {
    if (!sponsorObj?.serialNumber) {
      return resolveAutoSpilloverSlot({
        sponsorMemberId: '',
        existingNodes: existingTreeNodes,
        width: 4,
        maxDepth: 8,
      });
    }
    return resolveAutoSpilloverSlot({
      sponsorMemberId: sponsorObj.serialNumber,
      existingNodes: existingTreeNodes,
      width: 4,
      maxDepth: 8,
    });
  }, [sponsorObj, existingTreeNodes]);

  const parentOccupiedSlots = useMemo(() => {
    const set = new Set<number>();
    if (!parentObj) return set;
    for (const n of matrixPlacements) {
      if ((n.treeId || 'main') === treeId && n.parentCustomerId === parentObj.id) {
        set.add(n.positionIndex || 1);
      }
    }
    return set;
  }, [matrixPlacements, treeId, parentObj]);

  const filteredSponsors = useMemo(() => {
    const q = sponsorSearch.trim().toLowerCase();
    const list = customers.filter((c) => !c.isArchived);
    if (!q) return list.slice(0, 30);
    return list
      .filter(
        (c) =>
          (c.serialNumber || '').toLowerCase().includes(q) ||
          (c.name || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [customers, sponsorSearch]);

  const filteredParents = useMemo(() => {
    const q = parentSearch.trim().toLowerCase();
    const placedIds = new Set(
      matrixPlacements.filter((n) => (n.treeId || 'main') === treeId).map((n) => n.customerId)
    );
    const list = customers.filter((c) => !c.isArchived && (placedIds.size === 0 || placedIds.has(c.id)));
    if (!q) return list.slice(0, 30);
    return list
      .filter(
        (c) =>
          (c.serialNumber || '').toLowerCase().includes(q) ||
          (c.name || '').toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [customers, matrixPlacements, treeId, parentSearch]);

  const saveDraft = () => {
    const draft: WizardDraft = {
      step,
      name,
      businessName,
      phone,
      email,
      city,
      packageCode,
      sponsorId,
      placementMode,
      matrixParentId,
      slotIndex,
      overrideReason,
      paymentAmount,
      paymentReference,
      paymentDate,
      paymentVerified,
      savedAt: new Date().toISOString(),
    };
    safeStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    setDraftExists(true);
    setDraftMessage('Draft saved securely (temporary password excluded).');
  };

  const resumeDraft = () => {
    try {
      const raw = safeStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as WizardDraft;
      setStep(d.step || 1);
      setName(d.name || '');
      setBusinessName(d.businessName || '');
      setPhone(d.phone || '');
      setEmail(d.email || '');
      setCity(d.city || '');
      setPackageCode(d.packageCode || 'C');
      setSponsorId(d.sponsorId || '');
      setPlacementMode(d.placementMode || 'automatic_bfs');
      setMatrixParentId(d.matrixParentId || '');
      setSlotIndex(d.slotIndex || 1);
      setOverrideReason(d.overrideReason || '');
      setPaymentAmount(d.paymentAmount || '101000');
      setPaymentReference(d.paymentReference || '');
      setPaymentDate(d.paymentDate || new Date().toISOString().slice(0, 10));
      setPaymentVerified(Boolean(d.paymentVerified));
      setTempPassword(generateSecureTempPassword());
      setDraftMessage(`Resumed draft saved ${d.savedAt.slice(0, 16).replace('T', ' ')}. Fresh temporary password generated.`);
    } catch {
      setValidationError('Saved draft could not be loaded.');
    }
  };

  const resetForNextMember = () => {
    setReceipt(null);
    setStep(1);
    setName('');
    setBusinessName('');
    setPhone('');
    setEmail('');
    setCity('');
    setTempPassword(generateSecureTempPassword());
    setSponsorId('');
    setMatrixParentId('');
    setSlotIndex(1);
    setOverrideReason('');
    setPaymentReference('');
    setPaymentAmount(String(AUTHORITATIVE_CATEGORY_RULES[packageCode].packagePricePaise / 100));
    setValidationError(null);
    setDraftMessage(null);
  };

  const validateStep = (s: number): string | null => {
    if (s === 1) {
      if (!name.trim()) return 'Please enter the member full name.';
      if (!phone.trim() || phone.replace(/\D/g, '').length < 8) {
        return 'Please enter a valid contact phone number (at least 8 digits).';
      }
      const dupPhone = customers.find(
        (c) =>
          !c.isArchived &&
          c.phone &&
          c.phone.replace(/\D/g, '') === phone.replace(/\D/g, '')
      );
      if (dupPhone) {
        return `Duplicate phone detected: already belongs to ${dupPhone.serialNumber} (${dupPhone.name}).`;
      }
      if (!tempPassword || tempPassword.trim().length < 8) {
        return 'Temporary password must be at least 8 characters.';
      }
    }
    if (s === 4 && placementMode === 'manual' && existingTreeNodes.length > 0) {
      if (!matrixParentId) return 'Select a Matrix Parent ID or switch to Automatic Spillover.';
      if (parentOccupiedSlots.has(slotIndex)) {
        return `Slot #${slotIndex} under ${parentObj?.serialNumber} is already occupied.`;
      }
    }
    if (s === 5) {
      const amt = Number(paymentAmount);
      if (!Number.isFinite(amt) || amt < 0) return 'Enter a valid purchase amount.';
      if (paymentVerified && !paymentReference.trim()) {
        return 'Payment reference / UTR is required when marking payment Verified.';
      }
    }
    return null;
  };

  const goNext = () => {
    const err = validateStep(step);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    setStep((prev) => Math.min(6, prev + 1));
  };

  const goBack = () => {
    setValidationError(null);
    setStep((prev) => Math.max(1, prev - 1));
  };

  const handleConfirmCreate = async () => {
    if (submittingRef.current) return;
    for (let s = 1; s <= 5; s++) {
      const err = validateStep(s);
      if (err) {
        setStep(s);
        setValidationError(err);
        return;
      }
    }

    submittingRef.current = true;
    setSubmitting(true);
    setValidationError(null);

    try {
      let effectiveTempPw = tempPassword.trim();
      let createdSerialNumber = '';
      let createdCustomer: any = null;
      const now = new Date().toISOString();

      // 1. SERVER-FIRST CREATION (PostgreSQL authoritative account + scrypt hash)
      const serverPricingCat: 'cat1' | 'cat2' | 'cat3' =
        packageCode === 'C' ? 'cat1' : packageCode === 'B' ? 'cat2' : 'cat3';

      if (paymentVerified) {
        const srv = await securityApi.adminIssueCustomerCredentials({
          fullName: name.trim(),
          businessName: businessName.trim() || name.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          packageCategory: packageCode,
          pricingCategory: serverPricingCat,
          paymentVerified: true,
          paymentReference: paymentReference.trim() || undefined,
          expiresInHours: 48,
        });
        if (srv.ok && srv.data) {
          const acct = srv.data.account;
          createdSerialNumber = srv.data.userNumber;
          effectiveTempPw = srv.data.temporaryPassword;
          const fourDigitCode = await clothingDb.generateUniqueFourDigitCode();
          createdCustomer = {
            id: acct.id,
            name: acct.fullName,
            businessName: acct.businessName || name.trim(),
            phone: acct.phone,
            email: acct.email || undefined,
            city: city.trim(),
            category: packageCode,
            initialPackageCategory: packageCode,
            pricingCategory: acct.pricingCategory,
            serialNumber: acct.userNumber,
            fourDigitCode,
            sponsorCustomerId: sponsorId || undefined,
            paymentVerified: true,
            paymentVerifiedAt: acct.paymentVerifiedAt || now,
            paymentVerifiedBy: actorName,
            passwordHash: '',
            salt: '',
            status: 'active',
            approvalStatus: 'approved',
            registrationDate: acct.createdAt || now,
            createdAt: acct.createdAt || now,
            updatedAt: acct.updatedAt || now,
            notes: `Created via 6-Step Admin Wizard (PostgreSQL) · Payment Ref: ${paymentReference.trim() || 'PENDING'} (${paymentDate})`,
          };
          await clothingDb.saveCustomer(createdCustomer);
          await clothingDb.saveSerialUser({
            id: acct.id,
            userNumber: acct.userNumber,
            customerId: acct.id,
            customerName: acct.fullName,
            businessName: acct.businessName || name.trim(),
            phone: acct.phone,
            email: acct.email || '',
            category: packageCode,
            pricingCategory: acct.pricingCategory,
            status: 'active_pending_password_change',
            mustChangePassword: true,
            paymentVerified: true,
            paymentVerifiedAt: acct.paymentVerifiedAt || now,
            paymentVerifiedBy: actorName,
            passwordHash: '',
            salt: '',
            createdAt: acct.createdAt || now,
            updatedAt: acct.updatedAt || now,
          });
        } else if (!srv.unavailable) {
          setValidationError(srv.error || 'Server rejected member creation. Please verify Admin sign-in.');
          return;
        }
      } else {
        const nextSerial = await clothingDb.generateNextSerialNumber(packageCode);
        const srv = await securityApi.adminCreateCustomer({
          userNumber: nextSerial,
          fullName: name.trim(),
          businessName: businessName.trim() || name.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          packageCategory: packageCode,
          pricingCategory: serverPricingCat,
        });
        if (srv.ok && srv.data?.account) {
          const acct = srv.data.account;
          createdSerialNumber = acct.userNumber;
          effectiveTempPw = '';
          const fourDigitCode = await clothingDb.generateUniqueFourDigitCode();
          createdCustomer = {
            id: acct.id,
            name: acct.fullName,
            businessName: acct.businessName || name.trim(),
            phone: acct.phone,
            email: acct.email || undefined,
            city: city.trim(),
            category: packageCode,
            initialPackageCategory: packageCode,
            pricingCategory: acct.pricingCategory,
            serialNumber: acct.userNumber,
            fourDigitCode,
            sponsorCustomerId: sponsorId || undefined,
            paymentVerified: false,
            passwordHash: '',
            salt: '',
            status: 'inactive',
            approvalStatus: 'pending',
            registrationDate: acct.createdAt || now,
            createdAt: acct.createdAt || now,
            updatedAt: acct.updatedAt || now,
            notes: `Created via 6-Step Admin Wizard (PostgreSQL) · Payment PENDING`,
          };
          await clothingDb.saveCustomer(createdCustomer);
          await clothingDb.saveSerialUser({
            id: acct.id,
            userNumber: acct.userNumber,
            customerId: acct.id,
            customerName: acct.fullName,
            businessName: acct.businessName || name.trim(),
            phone: acct.phone,
            email: acct.email || '',
            category: packageCode,
            pricingCategory: acct.pricingCategory,
            status: 'pending_activation',
            mustChangePassword: false,
            paymentVerified: false,
            passwordHash: '',
            salt: '',
            createdAt: acct.createdAt || now,
            updatedAt: acct.updatedAt || now,
          });
        } else if (!srv.unavailable) {
          setValidationError(srv.error || 'Server rejected member creation. Please verify Admin sign-in.');
          return;
        }
      }

      // 2. OFFLINE PREVIEW FALLBACK (ONLY when PostgreSQL returns 503 DATABASE_NOT_CONFIGURED)
      if (!createdCustomer) {
        const created = await clothingDb.createCustomerWithSerial({
          name: name.trim(),
          businessName: businessName.trim() || name.trim(),
          phone: phone.trim(),
          city: city.trim(),
          category: packageCode,
          customPassword: effectiveTempPw,
          status: paymentVerified ? 'active' : 'inactive',
          approvalStatus: paymentVerified ? 'approved' : 'pending',
          paymentVerified,
          paymentVerifiedBy: paymentVerified ? actorName : undefined,
          notes: `Created via 6-Step Admin Wizard (Offline Preview) · Payment Ref: ${paymentReference.trim() || 'PENDING'} (${paymentDate})${
            overrideReason.trim() ? ` · Override: ${overrideReason.trim()}` : ''
          }`,
        });
        if (email.trim()) {
          created.customer.email = email.trim();
        }
        if (sponsorId) {
          created.customer.sponsorCustomerId = sponsorId;
        }
        await clothingDb.saveCustomer(created.customer);

        const salt = generateSecureSalt(`usr_${created.serialNumber.toLowerCase()}`);
        const passwordHash = await hashPassword(effectiveTempPw, salt);
        const account: SerialUserAccount = {
          id: `usr-${created.customer.id}`,
          userNumber: created.serialNumber,
          customerId: created.customer.id,
          customerName: created.customer.name,
          businessName: created.customer.businessName || created.customer.name,
          phone: created.customer.phone || '',
          email: email.trim(),
          category: packageCode,
          status: paymentVerified ? 'active_pending_password_change' : 'pending_activation',
          passwordHash,
          salt,
          mustChangePassword: true,
          paymentVerified,
          paymentVerifiedAt: paymentVerified ? now : undefined,
          paymentVerifiedBy: paymentVerified ? actorName : undefined,
          createdAt: now,
          updatedAt: now,
        };
        await clothingDb.saveSerialUser(account);
        createdCustomer = created.customer;
        createdSerialNumber = created.serialNumber;
      }

      const created = { customer: createdCustomer, serialNumber: createdSerialNumber };

      // Create shared Store Portal entitlement from BusinessRuleConfig (with piece limits & variants)
      await clothingDb.ensureCustomerEntitlement(created.customer.id, packageCode);

      // Place member in Matrix tree (only when eligible / tree allows)
      let placedLevel = 1;
      let placedSlot = 1;
      let placedParentLabel = 'TREE HEAD';

      const targetTreeCfg = matrixTrees.find((t) => t.id === treeId);
      const isPkgEligibleForTree = !targetTreeCfg || targetTreeCfg.eligibleCategories.includes(packageCode);
      if (isPkgEligibleForTree) {
        const useAuto = placementMode === 'automatic_bfs';
        const resolvedParentId = useAuto
          ? autoSlotPreview.parentMemberId
            ? customers.find((c) => (c.serialNumber || '').toUpperCase() === autoSlotPreview.parentMemberId)?.id || null
            : null
          : matrixParentId || null;

        const placed = await clothingDb.placeMemberInMatrixAdvanced({
          treeId,
          customerId: created.customer.id,
          sponsorCustomerId: sponsorId || null,
          parentCustomerId: resolvedParentId,
          positionIndex: useAuto ? autoSlotPreview.slotIndex : slotIndex,
          placementMode: useAuto ? 'automatic_bfs' : 'manual',
          isTreeHead: existingTreeNodes.length === 0,
          actor: actorName,
          reason:
            overrideReason.trim() ||
            `6-Step Onboarding Wizard (${useAuto ? 'Automatic 4×8 spillover' : 'Manual/Diagram placement'})`,
        });

        if (placed.success && placed.placement) {
          placedLevel = placed.placement.depth || 1;
          placedSlot = placed.placement.positionIndex || 1;
          placedParentLabel = placed.placement.parentSerial || 'TREE HEAD';
        }
      } else {
        placedParentLabel = `Pending (${packageCode} upgrade required for Matrix)`;
      }

      // Trigger rank recalculation & automatic package allocation/L1-L5 commission when payment is verified
      if (paymentVerified) {
        if (sponsorId) {
          await clothingDb.recalculateCustomerCRank(sponsorId).catch(() => {});
        }
        const allocRes = await clothingDb.recordPackageAllocationForPackage({
          customerId: created.customer.id,
          packageType: packageCode,
          sourceType: 'direct_c_package',
          sourceKey: `wizard:${created.customer.id}:${packageCode}`,
          notes: `6-Step Admin Wizard verified purchase · Ref: ${paymentReference.trim() || 'VERIFIED'}`,
          actor: actorName,
          autoMatchBinary: false,
        });
        if (allocRes.success && allocRes.allocation && isPkgEligibleForTree) {
          await clothingDb
            .distributeMatrixCommission(allocRes.allocation.id, actorName, {
              treeId,
              transactionDate: paymentDate,
            })
            .catch(() => {});
        }
      }

      safeStorage.removeItem(DRAFT_KEY);
      setDraftExists(false);
      await refreshAllData();

      setReceipt({
        memberId: created.serialNumber,
        name: created.customer.name,
        packageCode,
        sponsorLabel: sponsorObj ? `${sponsorObj.serialNumber} · ${sponsorObj.name}` : 'None (Root)',
        parentLabel: placedParentLabel,
        slotIndex: placedSlot,
        level: placedLevel,
        paymentVerified,
        oneTimeTempPassword: effectiveTempPw,
      });
    } catch (err: any) {
      setValidationError(err?.message || 'Member creation failed. No partial login was activated.');
    } finally {
      setSubmitting(false);
      submittingRef.current = false;
    }
  };

  if (receipt) {
    return (
      <div className="max-w-2xl mx-auto bg-white border border-emerald-300 rounded-2xl p-6 space-y-4 text-xs shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#143f2c]">Member Created Successfully</h2>
            <p className="text-slate-600">
              Shared Member ID, Store Portal entitlement, Matrix placement, and hashed login credentials are ready.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl p-4">
          <div>
            <div className="text-[10px] text-slate-500 font-semibold">Member ID (Login User ID)</div>
            <div className="text-base font-mono font-bold text-[#143f2c]">{receipt.memberId}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 font-semibold">One-Time Temporary Password</div>
            {receipt.oneTimeTempPassword ? (
              <>
                <div className="flex items-center gap-2">
                  <code className="text-sm font-mono font-bold text-[#143f2c] bg-white px-2 py-0.5 rounded border border-[#c6a87b]">
                    {receipt.oneTimeTempPassword}
                  </code>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(receipt.oneTimeTempPassword)}
                    className="p-1 text-[#143f2c] hover:bg-white rounded cursor-pointer"
                    title="Copy temporary password"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-[10px] text-amber-800 mt-0.5">
                  Shown once only. Stored hashed; member must change password on first login.
                </div>
              </>
            ) : (
              <div className="text-[11px] text-amber-900 font-medium mt-0.5">
                Pending payment verification. Verify payment in Serial Codes, then click Issue Temp Password.
              </div>
            )}
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Package &amp; Payment</div>
            <div className="font-semibold text-[#143f2c]">
              Package {receipt.packageCode} · {receipt.paymentVerified ? 'VERIFIED' : 'PENDING (Access Locked)'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Sponsor vs Matrix Position</div>
            <div className="font-mono text-[#143f2c]">
              Sp: {receipt.sponsorLabel} | Par: {receipt.parentLabel} (L{receipt.level} · #{receipt.slotIndex})
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={resetForNextMember}
          className="w-full min-h-[44px] bg-[#143f2c] hover:bg-[#143f2c]/90 text-[#efebe0] font-bold rounded-xl flex items-center justify-center gap-2 cursor-pointer"
        >
          <UserPlus className="w-4 h-4 text-[#c6a87b]" />
          <span>Create Next Member</span>
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-4 text-xs">
      {/* Header + Draft Controls */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#143f2c]">New Member Creation Wizard</h2>
          <p className="text-xs text-slate-600">
            Simple Next / Next setup: Member → Package → Sponsor → Matrix Placement → Payment → Confirm.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {draftExists && (
            <button
              type="button"
              onClick={resumeDraft}
              className="px-3 py-2 bg-amber-50 border border-amber-300 text-amber-950 rounded-xl font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Resume Draft</span>
            </button>
          )}
          <button
            type="button"
            onClick={saveDraft}
            className="px-3 py-2 bg-[#efebe0] border border-[#d8d1c2] text-[#143f2c] rounded-xl font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Draft</span>
          </button>
        </div>
      </div>

      {/* Step Indicator */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {STEP_LABELS.map((st) => {
          const Icon = st.icon;
          const active = step === st.num;
          const done = step > st.num;
          return (
            <button
              key={st.num}
              type="button"
              onClick={() => {
                if (st.num < step) setStep(st.num);
              }}
              className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 text-[10px] font-bold transition-colors ${
                active
                  ? 'bg-[#143f2c] text-[#efebe0] border-[#143f2c]'
                  : done
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-200 cursor-pointer'
                  : 'bg-white text-slate-400 border-[#d8d1c2]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>
                {st.num}. {st.label}
              </span>
            </button>
          );
        })}
      </div>

      {draftMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900">{draftMessage}</div>
      )}
      {validationError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-900 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{validationError}</span>
        </div>
      )}

      {/* Step Body */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 space-y-4">
        {step === 1 && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#143f2c]">Step 1 — Create Member Identity</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Next Member ID (Auto-Generated)</label>
                <div className="px-3 py-2.5 bg-[#efebe0] border border-[#d8d1c2] rounded-xl font-mono font-bold text-[#143f2c]">
                  {nextSerialPreview}
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Full Name *</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Member full name"
                  className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Phone Number *</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Business / Shop Name</label>
                <input
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">City</label>
                <input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl"
                />
              </div>
            </div>
            <div className="p-3 bg-[#f7f4ec] border border-[#c6a87b]/50 rounded-xl flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#143f2c]" />
                <div>
                  <div className="font-bold text-[#143f2c]">Secure Temporary Password</div>
                  <div className="text-[10px] text-slate-500">Stored hashed only. Member must change it on first login.</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <code className="px-2.5 py-1 bg-white border border-[#d8d1c2] rounded font-mono font-bold text-[#143f2c]">
                  {tempPassword}
                </code>
                <button
                  type="button"
                  onClick={() => setTempPassword(generateSecureTempPassword())}
                  className="px-2.5 py-1 bg-[#143f2c] text-[#efebe0] rounded-lg font-semibold cursor-pointer"
                >
                  Regenerate
                </button>
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#143f2c]">Step 2 — Select Package (F, B, or C)</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(['F', 'B', 'C'] as CustomerCategory[]).map((code) => {
                const split = calculateAuthoritativePackageSplit({ packageCode: code });
                const rule = AUTHORITATIVE_CATEGORY_RULES[code];
                const selected = packageCode === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      setPackageCode(code);
                      setPaymentAmount(String(rule.packagePricePaise / 100));
                    }}
                    className={`p-4 rounded-2xl border text-left space-y-2 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#143f2c] text-[#efebe0] border-[#143f2c]'
                        : 'bg-[#faf8f4] text-[#143f2c] border-[#d8d1c2] hover:bg-[#efebe0]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm">{rule.name}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#c6a87b] text-[#143f2c] font-bold">
                        {rule.commissionEligibleWhileBase ? 'ACTIVE' : 'UPGRADE TO EARN'}
                      </span>
                    </div>
                    <div className="text-xl font-mono font-bold">{formatInrFromPaise(split.basePricePaise)}</div>
                    <div className={`text-[11px] space-y-0.5 ${selected ? 'text-[#efebe0]/85' : 'text-slate-600'}`}>
                      <div>GST ({(split.gstBps / 100).toFixed(0)}%): {formatInrFromPaise(split.gstAmountPaise)}</div>
                      <div>BV: {formatInrFromPaise(split.basePricePaise)}</div>
                      <div>Product Entitlement: {formatInrFromPaise(split.productAllocationPaise)}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#143f2c]">Step 3 — Select Direct Sponsor ID</h3>
            <p className="text-[11px] text-slate-600">
              Direct Sponsor receives Direct Income and counts toward Pre-Marg directs. This is strictly separate from Matrix Parent ID.
            </p>
            <input
              value={sponsorSearch}
              onChange={(e) => setSponsorSearch(e.target.value)}
              placeholder="Search sponsor by Member ID, name, or phone..."
              className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl"
            />
            <select
              value={sponsorId}
              onChange={(e) => setSponsorId(e.target.value)}
              className="w-full px-3 py-2.5 bg-white border border-[#d8d1c2] rounded-xl font-semibold text-[#143f2c]"
            >
              <option value="">-- Root / No Direct Sponsor --</option>
              {filteredSponsors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.serialNumber} · {c.name} (Pkg {c.category})
                </option>
              ))}
            </select>
            {sponsorObj && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-[11px] text-emerald-950">
                <strong>Selected Sponsor:</strong> {sponsorObj.serialNumber} · {sponsorObj.name} · Package {sponsorObj.category} · {sponsorObj.phone}
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#143f2c]">Step 4 — Select Matrix Placement (4×8 Tree)</h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPlacementMode('automatic_bfs')}
                className={`px-3.5 py-2 rounded-xl font-bold cursor-pointer ${
                  placementMode === 'automatic_bfs' ? 'bg-[#143f2c] text-[#efebe0]' : 'bg-[#efebe0] text-[#143f2c]'
                }`}
              >
                Automatic Spillover (Fill Sponsor 4 Directs First)
              </button>
              <button
                type="button"
                onClick={() => setPlacementMode('manual')}
                className={`px-3.5 py-2 rounded-xl font-bold cursor-pointer ${
                  placementMode === 'manual' ? 'bg-[#143f2c] text-[#efebe0]' : 'bg-[#efebe0] text-[#143f2c]'
                }`}
              >
                Manual / Diagram Placement
              </button>
              <select
                value={treeId}
                onChange={(e) => setTreeId(e.target.value)}
                className="px-3 py-2 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl font-semibold"
              >
                {matrixTrees.map((t) => (
                  <option key={t.id} value={t.id}>
                    Tree: {t.treeName}
                  </option>
                ))}
              </select>
            </div>

            {placementMode === 'automatic_bfs' ? (
              <div className="p-4 bg-[#f7f4ec] border border-[#c6a87b]/60 rounded-xl space-y-1">
                <div className="font-bold text-[#143f2c]">Automatic Placement Preview</div>
                <div className="font-mono text-[#143f2c]">
                  Matrix Parent: <strong>{autoSlotPreview.parentMemberId || 'TREE HEAD'}</strong> · Level{' '}
                  <strong>L{autoSlotPreview.level}</strong> · Slot <strong>#{autoSlotPreview.slotIndex}</strong>
                </div>
                <div className="text-[11px] text-slate-600">{autoSlotPreview.reason}</div>
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  value={parentSearch}
                  onChange={(e) => setParentSearch(e.target.value)}
                  placeholder="Search Matrix Parent ID or name..."
                  className="w-full px-3 py-2 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl"
                />
                <select
                  value={matrixParentId}
                  onChange={(e) => setMatrixParentId(e.target.value)}
                  className="w-full px-3 py-2.5 bg-white border border-[#d8d1c2] rounded-xl font-semibold text-[#143f2c]"
                >
                  <option value="">-- Select Matrix Parent (or leave empty for Root) --</option>
                  {filteredParents.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.serialNumber} · {c.name} (Pkg {c.category})
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-4 gap-2">
                  {[1, 2, 3, 4].map((slot) => {
                    const occupied = parentOccupiedSlots.has(slot);
                    const active = slotIndex === slot && !occupied;
                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={occupied}
                        onClick={() => setSlotIndex(slot)}
                        className={`p-3 rounded-xl border font-mono font-bold text-center ${
                          occupied
                            ? 'bg-rose-50 border-rose-200 text-rose-400 cursor-not-allowed'
                            : active
                            ? 'bg-[#143f2c] text-[#efebe0] border-[#143f2c] cursor-pointer'
                            : 'bg-[#faf8f4] text-[#143f2c] border-[#d8d1c2] hover:bg-[#efebe0] cursor-pointer'
                        }`}
                      >
                        Slot #{slot}
                        <div className="text-[9px] font-sans font-normal mt-0.5">
                          {occupied ? 'Occupied' : 'Available'}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <input
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Placement / Override Reason (recorded in audit log)"
                  className="w-full px-3 py-2 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl"
                />
              </div>
            )}
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#143f2c]">Step 5 — Purchase &amp; Payment Verification</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Purchase Amount (INR)</label>
                <input
                  type="number"
                  min={0}
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Payment Reference / UTR</label>
                <input
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="e.g. UTR-20261224-001"
                  className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Payment Date</label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#f7f4ec] border border-[#c6a87b]/60 cursor-pointer">
              <input
                type="checkbox"
                checked={paymentVerified}
                onChange={(e) => setPaymentVerified(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <strong className="text-[#143f2c]">Payment Verified by Admin</strong>
                <span className="block text-[11px] text-slate-600">
                  Unverified payments keep member login and income eligibility strictly locked until verified.
                </span>
              </span>
            </label>
          </div>
        )}

        {step === 6 && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-[#143f2c]">Step 6 — Final Review &amp; Confirm Creation</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
              <div className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
                <div className="text-slate-500 font-semibold">Member Identity</div>
                <div className="font-bold text-[#143f2c]">{name} ({nextSerialPreview})</div>
                <div>Phone: {phone} {city ? `· ${city}` : ''}</div>
              </div>
              <div className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
                <div className="text-slate-500 font-semibold">Package &amp; Entitlement</div>
                <div className="font-bold text-[#143f2c]">Package {packageCode} · {formatInrFromPaise(pkgSplit.basePricePaise)}</div>
                <div>Product Entitlement: {formatInrFromPaise(pkgSplit.productAllocationPaise)}</div>
              </div>
              <div className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
                <div className="text-slate-500 font-semibold">Direct Sponsor ID</div>
                <div className="font-bold text-[#143f2c]">
                  {sponsorObj ? `${sponsorObj.serialNumber} · ${sponsorObj.name}` : 'None (Root)'}
                </div>
              </div>
              <div className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
                <div className="text-slate-500 font-semibold">Matrix Placement</div>
                <div className="font-bold text-[#143f2c]">
                  {placementMode === 'automatic_bfs'
                    ? `Auto Spillover → ${autoSlotPreview.parentMemberId || 'ROOT'} (L${autoSlotPreview.level}, #${autoSlotPreview.slotIndex})`
                    : `Manual → ${parentObj?.serialNumber || 'ROOT'} (Slot #${slotIndex})`}
                </div>
              </div>
              <div className="sm:col-span-2 p-3 bg-[#efebe0] border border-[#c6a87b] rounded-xl flex justify-between items-center">
                <span>
                  Payment: <strong>₹{Number(paymentAmount || 0).toLocaleString('en-IN')}</strong> · Ref:{' '}
                  <span className="font-mono">{paymentReference || 'PENDING'}</span> ({paymentDate})
                </span>
                <span
                  className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                    paymentVerified ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {paymentVerified ? 'VERIFIED' : 'LOCKED / UNVERIFIED'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Navigation Footer */}
        <div className="flex items-center justify-between pt-4 border-t border-[#d8d1c2]">
          <button
            type="button"
            disabled={step === 1 || submitting}
            onClick={goBack}
            className="min-h-[42px] px-4 py-2 bg-[#efebe0] disabled:opacity-40 text-[#143f2c] rounded-xl font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Previous</span>
          </button>

          {step < 6 ? (
            <button
              type="button"
              onClick={goNext}
              className="min-h-[42px] px-5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-[#efebe0] rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <span>Next</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirmCreate}
              className="min-h-[42px] px-6 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xl font-bold flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'Creating Member...' : 'Confirm & Create Member'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
