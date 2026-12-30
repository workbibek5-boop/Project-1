/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Unified Admin Store, Order, Dispatch & Individual Income Hub
 *
 * Extends the existing Admin portal using the SAME card-based, step-by-step visual
 * design as MemberOnboardingWizard and the SAME shared database/member identity.
 *
 * Strict Rules Enforced:
 *  - Separate Men's Products & Women's Products catalogues.
 *  - Permanent Product Balance = Original Entitlement − Total Dispatched Value.
 *  - Orders validate against entitlement; NEVER deduct balance on create/approve.
 *  - Inventory & balance deduct ONLY inside atomic adminDispatchCentralOrder().
 *  - Product order/dispatch NEVER generates package Direct or Level Income.
 *  - Individual Income Statement runs ONLY through elevaAuthoritativeEngine.ts
 *    (via /api/admin/authoritative/calculation-statement with honest fallback preview).
 *  - Optional L6 (6%) is DISABLED by default unless explicitly enabled by Admin.
 *  - Real payouts remain DISABLED; pending/simulated values are never shown as paid.
 */

import React, { useMemo, useState } from 'react';
import {
  Users,
  FolderTree,
  Package,
  Boxes,
  ShoppingCart,
  CheckSquare,
  Truck,
  Wallet,
  Calculator,
  FileSpreadsheet,
  Shield,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Search,
  Lock,
} from 'lucide-react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { clothingDb, type ClothingProduct } from '../../db/indexedDb';
import { securityApi } from '../../services/securityApi';
import {
  AUTHORITATIVE_CATEGORY_RULES,
  AUTHORITATIVE_GPG_DEFAULTS,
  DEFAULT_DEMONSTRATION_TDS_BPS,
  OPTIONAL_L6_RATE_BPS,
  applyBasisPoints,
  calculateAuthoritativePackageSplit,
  calculateGpgFundingReconciliation,
  calculateLevelCommissionWithGpgRule,
  evaluateAuthoritativeGpg,
  formatInrFromPaise,
} from '../../utils/elevaAuthoritativeEngine';
import type { CentralOrder, CentralOrderItem, CustomerCategory } from '../../types';

export type HubSection =
  | 'overview'
  | 'new_order'
  | 'approvals'
  | 'dispatch'
  | 'balances'
  | 'income_generator'
  | 'income_statement'
  | 'company_reserve'
  | 'shortfall_report';

export interface AdminStoreOperationsHubProps {
  actorName?: string;
  onNavigateModule: (target: 'members' | 'categories' | 'catalogue' | 'inventory') => void;
}

const fmtInr = (n: number) =>
  `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function isMensProduct(p: ClothingProduct): boolean {
  const hay = `${p.department || ''} ${p.category || ''}`.toLowerCase();
  return hay.includes('men') && !hay.includes('women');
}

function isWomensProduct(p: ClothingProduct): boolean {
  const hay = `${p.department || ''} ${p.category || ''}`.toLowerCase();
  return hay.includes('women') || hay.includes('saree') || hay.includes('lehenga') || hay.includes('kurta');
}

function getOriginalEntitlementInr(pkg: CustomerCategory, configuredLimit?: number): number {
  if (typeof configuredLimit === 'number' && configuredLimit > 0) return configuredLimit;
  const paise = AUTHORITATIVE_CATEGORY_RULES[pkg]?.productAllocationPaise || 0;
  return Math.round(paise) / 100;
}

function orderStageLabel(order: CentralOrder): 'PENDING' | 'APPROVED' | 'PACKED' | 'DISPATCHED' | 'DELIVERED' | 'REJECTED' | 'CANCELLED' {
  if (order.status === 'Rejected') return 'REJECTED';
  if (order.status === 'Cancelled') return 'CANCELLED';
  if (order.status === 'Completed') return 'DELIVERED';
  if (order.status === 'Dispatched' || order.status === 'Partially Dispatched' || order.dispatchDeducted) return 'DISPATCHED';
  if (order.status === 'Ready for Dispatch') return 'PACKED';
  if (order.status === 'Approved' || order.status === 'Billed') return 'APPROVED';
  return 'PENDING';
}

export const AdminStoreOperationsHub: React.FC<AdminStoreOperationsHubProps> = ({
  actorName = 'Main Admin',
  onNavigateModule,
}) => {
  const {
    customers,
    products,
    centralOrders,
    entitlementLedgers,
    stockMovements,
    refreshAllData,
  } = useClothingWholesale();

  const [section, setSection] = useState<HubSection>('overview');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // New Order Step-by-Step State
  const [orderStep, setOrderStep] = useState(1);
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [selectedCatalog, setSelectedCatalog] = useState<'men' | 'women'>('men');
  const [productSearch, setProductSearch] = useState('');
  const [selectedCart, setSelectedCart] = useState<
    Array<{ product: ClothingProduct; variantId: string; size: string; color: string; quantity: number; unitPrice: number }>
  >([]);
  const [createdOrderReceipt, setCreatedOrderReceipt] = useState<{
    orderNumber: string;
    total: number;
    memberName: string;
    memberId: string;
  } | null>(null);

  // Individual Income Generator State
  const [incMemberId, setIncMemberId] = useState('');
  const [incPkg, setIncPkg] = useState<CustomerCategory>('C');
  const [incPurchaseRef, setIncPurchaseRef] = useState(`PUR-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-001`);
  const [incMonthKey, setIncMonthKey] = useState(() => new Date().toISOString().slice(0, 7));
  const [incDirectPartner, setIncDirectPartner] = useState(true);
  const [incEnableL6, setIncEnableL6] = useState(false); // Strictly OFF by default!
  const [incGpgType, setIncGpgType] = useState<'none' | 'personal' | 'team'>('personal');
  const [statementResult, setStatementResult] = useState<{
    source: 'backend_authoritative' | 'local_preview_only';
    realPayoutsEnabled: boolean;
    incomeStatus: string;
    statement: any;
    pendingOwnerDecisions: Array<{ code: string; message: string }>;
  } | null>(null);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 6000);
  };

  // Deduplicated member balances: ALWAYS keyed by canonical customer.id
  const memberBalanceRows = useMemo(() => {
    const ledgerByCustomer = new Map(entitlementLedgers.map((e) => [e.customerId, e]));
    return customers
      .filter((c) => !c.isArchived)
      .map((c) => {
        const ledger = ledgerByCustomer.get(c.id);
        const memberOrders = centralOrders.filter(
          (o) => o.customerId === c.id && o.status !== 'Rejected' && o.status !== 'Cancelled'
        );
        const dispatchedValue = memberOrders
          .filter((o) => o.dispatchDeducted || o.status === 'Dispatched' || o.status === 'Completed')
          .reduce((s, o) => s + Number(o.dispatchedAmount || o.grandTotal || 0), 0);
        const pendingOrderValue = memberOrders
          .filter((o) => !o.dispatchDeducted && o.status !== 'Dispatched' && o.status !== 'Completed')
          .reduce((s, o) => s + Number(o.grandTotal || 0), 0);

        const originalEntitlement = getOriginalEntitlementInr(c.category, ledger?.totalValueLimitNpr);
        // Permanent Product Balance formula: Original Entitlement − Total Successfully Dispatched Value
        const availableBalance = Math.max(0, originalEntitlement - dispatchedValue);
        return {
          customer: c,
          memberId: c.serialNumber || c.id,
          packageCode: c.category,
          originalEntitlement,
          dispatchedValue,
          pendingOrderValue,
          availableBalance,
          orderCount: memberOrders.length,
        };
      });
  }, [customers, centralOrders, entitlementLedgers]);

  const selectedBalanceRow = useMemo(
    () => memberBalanceRows.find((r) => r.customer.id === selectedMemberId) || null,
    [memberBalanceRows, selectedMemberId]
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return memberBalanceRows.slice(0, 20);
    return memberBalanceRows.filter(
      (r) =>
        r.memberId.toLowerCase().includes(q) ||
        r.customer.name.toLowerCase().includes(q) ||
        (r.customer.businessName || '').toLowerCase().includes(q)
    );
  }, [memberBalanceRows, memberSearch]);

  const catalogProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.isActive) return false;
      const matchCat = selectedCatalog === 'men' ? isMensProduct(p) : isWomensProduct(p);
      if (!matchCat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, selectedCatalog, productSearch]);

  const cartTotal = useMemo(
    () => selectedCart.reduce((s, item) => s + item.unitPrice * item.quantity, 0),
    [selectedCart]
  );

  const pendingOrders = useMemo(
    () => centralOrders.filter((o) => orderStageLabel(o) === 'PENDING'),
    [centralOrders]
  );
  const dispatchQueue = useMemo(
    () =>
      centralOrders.filter((o) =>
        ['APPROVED', 'PACKED', 'DISPATCHED'].includes(orderStageLabel(o))
      ),
    [centralOrders]
  );

  const addToCart = (product: ClothingProduct, variantId: string, size: string, color: string) => {
    setSelectedCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id && i.variantId === variantId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        { product, variantId, size, color, quantity: 1, unitPrice: product.sellingPrice },
      ];
    });
  };

  const handleSubmitNewOrder = async () => {
    if (!selectedBalanceRow) {
      showNotice('error', 'Please select a valid Member ID first.');
      return;
    }
    if (selectedCart.length === 0) {
      showNotice('error', 'Please add at least one product to the order.');
      return;
    }
    if (cartTotal > selectedBalanceRow.availableBalance) {
      showNotice(
        'error',
        `Order value (${fmtInr(cartTotal)}) exceeds member available product balance (${fmtInr(selectedBalanceRow.availableBalance)}).`
      );
      return;
    }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const items: CentralOrderItem[] = selectedCart.map((c, idx) => ({
        id: `item-${Date.now()}-${idx}`,
        productId: c.product.id,
        variantId: c.variantId,
        productName: c.product.name,
        sku: c.product.sku,
        size: c.size,
        color: c.color,
        unit: c.product.unit,
        requestedQuantity: c.quantity,
        approvedQuantity: c.quantity,
        billedQuantity: 0,
        unitPrice: c.unitPrice,
        lineTotal: c.unitPrice * c.quantity,
      }));
      const res = await clothingDb.submitPendingCentralOrder({
        id: `ord-${Date.now()}`,
        idempotencyKey: `admin-hub::${selectedBalanceRow.customer.id}::${items.map((i) => `${i.productId}:${i.variantId}:${i.requestedQuantity}`).join('|')}::${new Date().toISOString().slice(0, 16)}`,
        customerId: selectedBalanceRow.customer.id,
        userNumber: selectedBalanceRow.memberId,
        customerName: selectedBalanceRow.customer.name,
        businessName: selectedBalanceRow.customer.businessName || selectedBalanceRow.customer.name,
        customerCategory: selectedBalanceRow.packageCode,
        submissionDate: now,
        shippingAddress: selectedBalanceRow.customer.address || 'To be confirmed on dispatch',
        contactPhone: selectedBalanceRow.customer.phone || '',
        items,
        subtotal: cartTotal,
        gstPercent: 0,
        gstAmount: 0,
        grandTotal: cartTotal,
        auditTrail: [
          {
            timestamp: now,
            action: 'Admin Hub Order Submitted (Pending)',
            performedBy: actorName,
            details: `Pending order submitted for ${selectedBalanceRow.memberId} (${selectedBalanceRow.packageCode} package). Stock and permanent balance are NOT deducted until dispatch confirmation.`,
          },
        ],
      });
      if (!res.success || !res.order) {
        showNotice('error', res.error || 'Could not submit order.');
        return;
      }
      await refreshAllData();
      setCreatedOrderReceipt({
        orderNumber: res.order.orderNumber,
        total: res.order.grandTotal,
        memberName: selectedBalanceRow.customer.name,
        memberId: selectedBalanceRow.memberId,
      });
      setSelectedCart([]);
      setOrderStep(4);
      showNotice(
        'success',
        `Order ${res.order.orderNumber} submitted as PENDING. Product balance is NOT deducted until physical dispatch confirmation.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleApproveOrder = async (order: CentralOrder) => {
    setBusy(true);
    try {
      const res = await clothingDb.adminApproveCentralOrder({
        orderId: order.id,
        actor: actorName,
        roleLock: 'main_admin',
      });
      if (!res.success) {
        showNotice('error', res.error || 'Approval rejected.');
        return;
      }
      await refreshAllData();
      showNotice(
        'success',
        `Order ${res.order?.orderNumber || order.orderNumber} APPROVED. Ready for packing (stock & balance NOT deducted yet).`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRejectOrder = async (order: CentralOrder) => {
    setBusy(true);
    try {
      const res = await clothingDb.adminCancelOrRejectOrder({
        orderId: order.id,
        status: 'Rejected',
        actor: actorName,
        roleLock: 'main_admin',
        reason: 'Rejected by Admin during order review',
      });
      if (!res.success) {
        showNotice('error', res.error || 'Could not reject order.');
        return;
      }
      await refreshAllData();
      showNotice('success', `Order ${order.orderNumber} rejected cleanly.`);
    } finally {
      setBusy(false);
    }
  };

  const handleMarkPacked = async (order: CentralOrder) => {
    setBusy(true);
    try {
      const now = new Date().toISOString();
      await clothingDb.saveCentralOrder({
        ...order,
        status: 'Ready for Dispatch',
        auditTrail: [
          ...(order.auditTrail || []),
          {
            timestamp: now,
            action: 'Marked Packed / Ready for Dispatch',
            performedBy: actorName,
            details: 'Order packed. Inventory and permanent member balance remain untouched until physical dispatch confirmation.',
          },
        ],
      });
      await refreshAllData();
      showNotice(
        'success',
        `Order ${order.orderNumber} marked PACKED. Inventory & balance remain untouched until physical dispatch confirmation.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDispatch = async (order: CentralOrder) => {
    setBusy(true);
    try {
      const res = await clothingDb.adminDispatchCentralOrder({
        orderId: order.id,
        roleLock: 'main_admin',
        staffName: actorName,
      });
      if (!res.success) {
        showNotice('error', res.error || 'Dispatch failed — stock and member balance were NOT modified.');
        return;
      }
      await refreshAllData();
      showNotice(
        'success',
        `Dispatch confirmed for ${order.orderNumber} by ${actorName}. Inventory & permanent member balance deducted atomically.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleMarkDelivered = async (order: CentralOrder) => {
    setBusy(true);
    try {
      const now = new Date().toISOString();
      await clothingDb.saveCentralOrder({
        ...order,
        status: 'Completed',
        auditTrail: [
          ...(order.auditTrail || []),
          {
            timestamp: now,
            action: 'Marked Delivered',
            performedBy: actorName,
            details: 'Delivery confirmed by Admin.',
          },
        ],
      });
      await refreshAllData();
      showNotice('success', `Order ${order.orderNumber} marked DELIVERED.`);
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateIncomeStatement = async () => {
    setBusy(true);
    const gpgPersonalPaidPaise = incGpgType === 'personal' ? AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise : 0;
    const gpgTeamPaidPaise = incGpgType === 'team' ? AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise : 0;
    const targetMemberId = incMemberId || memberBalanceRows[0]?.memberId || 'PREVIEW-MEMBER';

    try {
      const apiRes = await securityApi.adminGenerateCalculationStatement({
        purchaseReference: incPurchaseRef.trim() || 'PUR-PREVIEW-001',
        accountId: targetMemberId,
        monthKey: incMonthKey,
        packageCode: incPkg,
        isDirectPartnerPurchase: incDirectPartner,
        enableOptionalL6: incEnableL6,
        activeGpgType: incGpgType,
        gpgPersonalPaidPaise,
        gpgTeamPaidPaise,
      });
      if (apiRes.ok && apiRes.data) {
        setStatementResult({
          source: 'backend_authoritative',
          realPayoutsEnabled: apiRes.data.realPayoutsEnabled,
          incomeStatus: apiRes.data.incomeStatus,
          statement: apiRes.data.statement,
          pendingOwnerDecisions: apiRes.data.pendingOwnerDecisions,
        });
        setSection('income_statement');
        return;
      }

      if (!apiRes.unavailable) {
        showNotice('error', apiRes.error || 'Server rejected income statement request.');
        return;
      }

      // Honest local calculation preview (uses the exact SAME authoritative engine, clearly flagged!)
      const split = calculateAuthoritativePackageSplit({ packageCode: incPkg });
      const gpg = evaluateAuthoritativeGpg({
        accountId: targetMemberId,
        monthKey: incMonthKey,
        activeGpgType: incGpgType,
        personalPaidPaise: gpgPersonalPaidPaise,
        teamPaidPaise: gpgTeamPaidPaise,
        gpgTdsBps: 0,
      });
      const directPaise = split.commissionEligible && incDirectPartner ? split.directUplinePaise : 0;
      const directPayable = directPaise;
      const directReserve = 0;
      const l1ToL5 = split.levelBreakdownPaise.map((r) => {
        const gs = calculateLevelCommissionWithGpgRule({
          bvPaise: split.basePricePaise,
          fullRateBps: r.rateBps,
          gpgActive: gpg.isQualified,
          commissionEligible: split.commissionEligible,
        });
        return {
          level: r.level,
          rateBps: r.rateBps,
          eligibleBvPaise: split.basePricePaise,
          generatedPaise: gs.generatedPaise,
          payablePaise: gs.memberPayablePaise,
          companyReservePaise: gs.companyReservePaise,
          status: split.commissionEligible ? 'approved_rate' : 'ineligible_package',
        };
      });
      const l6Active = split.commissionEligible && incEnableL6;
      const l6Split = calculateLevelCommissionWithGpgRule({
        bvPaise: split.basePricePaise,
        fullRateBps: l6Active ? OPTIONAL_L6_RATE_BPS : 0,
        gpgActive: gpg.isQualified,
        commissionEligible: l6Active,
      });
      const optionalL6 = {
        level: 6,
        rateBps: l6Active ? OPTIONAL_L6_RATE_BPS : 0,
        eligibleBvPaise: split.basePricePaise,
        generatedPaise: l6Split.generatedPaise,
        payablePaise: l6Split.memberPayablePaise,
        companyReservePaise: l6Split.companyReservePaise,
        status: !split.commissionEligible ? 'ineligible_package' : incEnableL6 ? 'admin_enabled_optional' : 'pending_configuration',
      };
      const levelPayable = l1ToL5.reduce((s, r) => s + r.payablePaise, 0) + optionalL6.payablePaise;
      const levelReserve = l1ToL5.reduce((s, r) => s + r.companyReservePaise, 0) + optionalL6.companyReservePaise;
      // P009: split.fundingDeltaPaise already accounts for L1–L6 (42%); do NOT subtract L6 twice.
      const effectiveDelta = split.fundingDeltaPaise;
      const shortfallPaise = effectiveDelta < 0 ? -effectiveDelta : 0;
      const gpgFundRec = calculateGpgFundingReconciliation({
        gpgFundingAvailablePaise: gpg.renewalAmountPaise,
        packageShortfallPaise: shortfallPaise,
        approvedShortfallCoveragePaise: 0,
      });
      const commissionGross = directPayable + levelPayable;
      const commissionTds = applyBasisPoints(commissionGross, DEFAULT_DEMONSTRATION_TDS_BPS.levels);
      const finalNet = commissionGross - commissionTds + gpg.gpgGrossPaise + split.rapidMoneyPaise;
      const totalReserve = levelReserve + directReserve + gpgFundRec.unusedToCompanyReservePaise;

      const decisions: Array<{ code: string; message: string }> = [
        { code: 'BACKEND_PREVIEW_ONLY', message: 'PostgreSQL backend is not connected in this session — preview computed via the single elevaAuthoritativeEngine.ts and NOT saved as a paid ledger record.' },
        { code: 'GPG_TDS_TREATMENT_PENDING', message: 'PENDING_OWNER_APPROVAL: Whether TDS applies to the 41% GPG balance awaits tax-advisor confirmation.' },
      ];
      if (shortfallPaise > 0) decisions.push({ code: 'PACKAGE_FUNDING_SHORTFALL', message: `PENDING_OWNER_DECISION_B: Package ${incPkg} shows calculated allocation deficit of ${(shortfallPaise / 100).toFixed(2)} INR against base price.` });

      setStatementResult({
        source: 'local_preview_only',
        realPayoutsEnabled: false,
        incomeStatus: 'SIMULATED_NOT_SAVED',
        statement: {
          purchaseReference: incPurchaseRef.trim() || 'PUR-PREVIEW-001',
          accountId: targetMemberId,
          monthKey: incMonthKey,
          packageCode: incPkg,
          packageAllocation: {
            basePricePaise: split.basePricePaise,
            gstAmountPaise: split.gstAmountPaise,
            productAllocationPaise: split.productAllocationPaise,
            rebatePaise: split.rapidMoneyPaise,
            shortfallPaise,
          },
          directIncome: {
            isDirectPartnerPurchase: incDirectPartner,
            generatedPaise: directPaise,
            payablePaise: directPayable,
            companyReservePaise: directReserve,
          },
          levelIncome: { optionalL6Enabled: incEnableL6, l1ToL5, optionalL6, payableTotalPaise: levelPayable },
          gpgBalance: {
            activeGpgType: gpg.activeGpgType,
            renewalAmountPaise: gpg.renewalAmountPaise,
            rateBps: gpg.isQualified ? 4100 : 0,
            calculated41PercentPaise: gpg.gpgGrossPaise,
            tdsStatus: 'pending_confirmation',
          },
          companyReserve: { permanentLedgerPaise: totalReserve, reclaimableAfterGpgReactivation: false },
          shortfallPaise,
          tds: { commissionTdsPaise: commissionTds, totalTdsPaise: commissionTds, approvalStatus: 'pending_confirmation' },
          finalNetIncomePaise: finalNet,
        },
        pendingOwnerDecisions: decisions,
      });
      setSection('income_statement');
    } finally {
      setBusy(false);
    }
  };

  const navCards: Array<{
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
    action: () => void;
  }> = [
    { title: 'Member Management', desc: 'Create & manage shared Member IDs', icon: Users, badge: `${memberBalanceRows.length} members`, action: () => onNavigateModule('members') },
    { title: 'Product Categories', desc: 'Men’s & Women’s category setup', icon: FolderTree, action: () => onNavigateModule('categories') },
    { title: 'Product Catalogue', desc: 'SKU, size, color, images & rates', icon: Package, badge: `${products.filter((p) => p.isActive).length} active`, action: () => onNavigateModule('catalogue') },
    { title: 'Inventory', desc: 'Stock matrix & movement history', icon: Boxes, badge: `${stockMovements.length} logs`, action: () => onNavigateModule('inventory') },
    { title: 'New Order', desc: 'Step-by-step member order builder', icon: ShoppingCart, action: () => { setCreatedOrderReceipt(null); setOrderStep(1); setSection('new_order'); } },
    { title: 'Order Approval', desc: 'Approve or reject pending orders', icon: CheckSquare, badge: pendingOrders.length > 0 ? `${pendingOrders.length} pending` : undefined, action: () => setSection('approvals') },
    { title: 'Dispatch Management', desc: 'Pack, confirm dispatch & deliver', icon: Truck, badge: dispatchQueue.length > 0 ? `${dispatchQueue.length} active` : undefined, action: () => setSection('dispatch') },
    { title: 'Member Product Balance', desc: 'Permanent entitlement ledger', icon: Wallet, action: () => setSection('balances') },
    { title: 'Individual Income Generator', desc: 'L1–L5 + optional L6 (Admin toggle)', icon: Calculator, action: () => setSection('income_generator') },
    { title: 'Income Statements', desc: 'Full transparent member breakdown', icon: FileSpreadsheet, action: () => setSection('income_statement') },
    { title: 'Company Reserve', desc: 'Permanent non-reclaimable reserve', icon: Shield, action: () => setSection('company_reserve') },
    { title: 'Shortfall Report', desc: 'Funding deltas & owner decisions', icon: AlertTriangle, action: () => setSection('shortfall_report') },
  ];

  const pkgCSplit = useMemo(() => calculateAuthoritativePackageSplit({ packageCode: 'C' }), []);
  const pkgBSplit = useMemo(() => calculateAuthoritativePackageSplit({ packageCode: 'B' }), []);

  return (
    <div className="space-y-5">
      {/* Header matching MemberOnboardingWizard style */}
      <div className="bg-[#143f2c] text-[#efebe0] rounded-3xl p-5 sm:p-6 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#c6a87b]">
            <Lock className="w-3.5 h-3.5" />
            <span>Real Payouts Disabled · Single Authoritative Engine</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold mt-1">
            Admin Store, Order, Dispatch &amp; Income Hub
          </h2>
          <p className="text-xs text-[#efebe0]/80 mt-0.5">
            Shared Member IDs · Men’s &amp; Women’s Catalogues · Atomic Dispatch Deductions · Permanent Balance Ledger
          </p>
        </div>
        {section !== 'overview' && (
          <button
            type="button"
            onClick={() => setSection('overview')}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All 12 Modules</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 12 NAVIGATION CARDS */}
      {section === 'overview' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {navCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.title}
                type="button"
                onClick={card.action}
                className="text-left bg-white hover:bg-[#faf8f4] border border-[#d8d1c2] hover:border-[#143f2c] rounded-2xl p-4 shadow-2xs transition-all cursor-pointer flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="w-10 h-10 rounded-xl bg-[#efebe0] text-[#143f2c] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  {card.badge && (
                    <span className="px-2 py-0.5 rounded-full bg-[#143f2c]/10 text-[#143f2c] text-[10px] font-bold">
                      {card.badge}
                    </span>
                  )}
                </div>
                <div>
                  <div className="font-bold text-sm text-[#143f2c]">{card.title}</div>
                  <div className="text-[11px] text-slate-600 mt-0.5">{card.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* NEW ORDER (Step-by-step workflow matching Member Entry wizard) */}
      {section === 'new_order' && (
        <div className="bg-white border border-[#d8d1c2] rounded-3xl p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d8d1c2] pb-3">
            <h3 className="text-base font-bold text-[#143f2c]">Create Member Product Order (Step {orderStep} of 4)</h3>
            <span className="text-[11px] text-slate-600">
              Balance is deducted ONLY after physical dispatch confirmation.
            </span>
          </div>

          {orderStep === 1 && (
            <div className="space-y-3">
              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search Member ID, name or business..."
                  className="w-full bg-[#faf8f4] border border-[#d8d1c2] rounded-xl pl-9 pr-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto">
                {filteredMembers.map((r) => (
                  <button
                    key={r.customer.id}
                    type="button"
                    onClick={() => {
                      setSelectedMemberId(r.customer.id);
                      setOrderStep(2);
                    }}
                    className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                      selectedMemberId === r.customer.id
                        ? 'bg-[#efebe0] border-[#143f2c]'
                        : 'bg-white hover:bg-[#faf8f4] border-[#d8d1c2]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-xs text-[#143f2c]">{r.memberId}</span>
                      <span className="px-2 py-0.5 rounded bg-[#143f2c] text-[#efebe0] text-[10px] font-bold">
                        Package {r.packageCode}
                      </span>
                    </div>
                    <div className="font-semibold text-sm text-slate-900 mt-1">{r.customer.name}</div>
                    <div className="text-[11px] text-slate-600 mt-1">
                      Available Balance: <strong className="text-emerald-800">{fmtInr(r.availableBalance)}</strong> / {fmtInr(r.originalEntitlement)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {orderStep === 2 && selectedBalanceRow && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-[#efebe0]/70 border border-[#d8d1c2] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <strong className="text-[#143f2c]">{selectedBalanceRow.customer.name}</strong> ({selectedBalanceRow.memberId}) · Package {selectedBalanceRow.packageCode}
                </div>
                <div className="font-bold text-emerald-900">
                  Available Balance: {fmtInr(selectedBalanceRow.availableBalance)}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(['men', 'women'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCatalog(cat)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                      selectedCatalog === cat ? 'bg-[#143f2c] text-[#efebe0]' : 'bg-[#efebe0] text-[#143f2c]'
                    }`}
                  >
                    {cat === 'men' ? 'Men’s Products' : 'Women’s Products'}
                  </button>
                ))}
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Filter name or SKU..."
                  className="bg-[#faf8f4] border border-[#d8d1c2] rounded-xl px-3 py-2 text-xs ml-auto"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-96 overflow-y-auto">
                {catalogProducts.map((p) => {
                  const firstVariant = p.variants[0];
                  return (
                    <div key={p.id} className="border border-[#d8d1c2] rounded-2xl p-3.5 flex flex-col justify-between gap-2 text-xs">
                      <div>
                        <div className="font-bold text-[#143f2c]">{p.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{p.sku} · Stock: {p.totalStock}</div>
                        <div className="font-bold text-slate-900 mt-1">{fmtInr(p.sellingPrice)}</div>
                      </div>
                      <button
                        type="button"
                        disabled={!firstVariant || p.totalStock <= 0}
                        onClick={() =>
                          firstVariant &&
                          addToCart(p, firstVariant.id, firstVariant.size || 'Std', firstVariant.color || 'Default')
                        }
                        className="w-full py-1.5 rounded-xl bg-[#143f2c] hover:bg-[#0f3021] disabled:opacity-40 text-[#efebe0] font-bold cursor-pointer"
                      >
                        {p.totalStock > 0 ? 'Add to Order' : 'Out of Stock'}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[#d8d1c2]">
                <button
                  type="button"
                  onClick={() => setOrderStep(1)}
                  className="px-4 py-2 rounded-xl border border-[#d8d1c2] text-xs font-bold cursor-pointer"
                >
                  Back
                </button>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold text-[#143f2c]">
                    {selectedCart.reduce((s, i) => s + i.quantity, 0)} items · {fmtInr(cartTotal)}
                  </span>
                  <button
                    type="button"
                    disabled={selectedCart.length === 0}
                    onClick={() => setOrderStep(3)}
                    className="px-4 py-2 rounded-xl bg-[#143f2c] disabled:opacity-40 text-[#efebe0] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Review &amp; Validate</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {orderStep === 3 && selectedBalanceRow && (
            <div className="space-y-4 text-xs">
              <div className="divide-y divide-slate-100 border border-[#d8d1c2] rounded-2xl overflow-hidden">
                {selectedCart.map((item) => (
                  <div key={`${item.product.id}-${item.variantId}`} className="p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-[#143f2c]">{item.product.name}</div>
                      <div className="text-[11px] text-slate-500">
                        SKU: {item.product.sku} · {item.size} / {item.color}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono">{item.quantity} × {fmtInr(item.unitPrice)}</span>
                      <span className="font-bold">{fmtInr(item.unitPrice * item.quantity)}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div
                className={`p-3.5 rounded-2xl border ${
                  cartTotal <= selectedBalanceRow.availableBalance
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                Order Total: <strong>{fmtInr(cartTotal)}</strong> vs Available Balance:{' '}
                <strong>{fmtInr(selectedBalanceRow.availableBalance)}</strong> —{' '}
                {cartTotal <= selectedBalanceRow.availableBalance
                  ? 'VALID (Within Entitlement)'
                  : 'BLOCKED (Exceeds Available Product Balance)'}
              </div>
              <div className="flex justify-between">
                <button type="button" onClick={() => setOrderStep(2)} className="px-4 py-2 rounded-xl border border-[#d8d1c2] font-bold cursor-pointer">
                  Back
                </button>
                <button
                  type="button"
                  disabled={busy || cartTotal > selectedBalanceRow.availableBalance}
                  onClick={() => void handleSubmitNewOrder()}
                  className="px-5 py-2 rounded-xl bg-[#143f2c] disabled:opacity-40 text-[#efebe0] font-bold cursor-pointer"
                >
                  {busy ? 'Submitting...' : 'Submit Pending Order & Generate Invoice'}
                </button>
              </div>
            </div>
          )}

          {orderStep === 4 && createdOrderReceipt && (
            <div className="p-6 text-center space-y-3">
              <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
              <div className="text-lg font-bold text-[#143f2c]">Order {createdOrderReceipt.orderNumber} Created</div>
              <p className="text-xs text-slate-600">
                Member: <strong>{createdOrderReceipt.memberName}</strong> ({createdOrderReceipt.memberId}) · Total: <strong>{fmtInr(createdOrderReceipt.total)}</strong> · Status: <strong>PENDING</strong>
              </p>
              <div className="flex justify-center gap-2 pt-2">
                <button type="button" onClick={() => setSection('approvals')} className="px-4 py-2 rounded-xl bg-[#143f2c] text-[#efebe0] text-xs font-bold cursor-pointer">
                  Go to Order Approval
                </button>
                <button type="button" onClick={() => { setCreatedOrderReceipt(null); setOrderStep(1); }} className="px-4 py-2 rounded-xl border border-[#d8d1c2] text-xs font-bold cursor-pointer">
                  Create Another Order
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ORDER APPROVAL */}
      {section === 'approvals' && (
        <div className="bg-white border border-[#d8d1c2] rounded-3xl p-5 space-y-3 shadow-xs">
          <h3 className="text-base font-bold text-[#143f2c]">Order Approval Queue ({pendingOrders.length})</h3>
          {pendingOrders.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">No pending orders awaiting approval.</div>
          ) : (
            pendingOrders.map((o) => (
              <div key={o.id} className="border border-[#d8d1c2] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-mono font-bold text-[#143f2c]">{o.orderNumber} · {o.customerName}</div>
                  <div className="text-[11px] text-slate-600">
                    {o.items.length} items · {fmtInr(o.grandTotal)} · Status: <strong>PENDING</strong>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={() => void handleApproveOrder(o)} className="px-3 py-1.5 rounded-xl bg-[#143f2c] text-[#efebe0] font-bold cursor-pointer">
                    Approve
                  </button>
                  <button type="button" disabled={busy} onClick={() => void handleRejectOrder(o)} className="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-bold cursor-pointer">
                    Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* DISPATCH MANAGEMENT */}
      {section === 'dispatch' && (
        <div className="bg-white border border-[#d8d1c2] rounded-3xl p-5 space-y-3 shadow-xs">
          <h3 className="text-base font-bold text-[#143f2c]">
            Dispatch Management — PENDING → APPROVED → PACKED → DISPATCHED → DELIVERED
          </h3>
          {dispatchQueue.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">No approved/packed orders in dispatch queue.</div>
          ) : (
            dispatchQueue.map((o) => {
              const stage = orderStageLabel(o);
              return (
                <div key={o.id} className="border border-[#d8d1c2] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-mono font-bold text-[#143f2c]">{o.orderNumber} · {o.customerName} ({o.userNumber || o.customerId})</div>
                    <div className="text-[11px] text-slate-600">
                      Value: {fmtInr(o.grandTotal)} · Stage: <strong>{stage}</strong>
                      {o.dispatchDeducted ? ` · Deducted (${o.dispatchDeductedAt?.slice(0, 10) || 'recorded'})` : ' · Not yet deducted'}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {stage === 'APPROVED' && (
                      <button type="button" disabled={busy} onClick={() => void handleMarkPacked(o)} className="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 font-bold cursor-pointer">
                        Mark Packed
                      </button>
                    )}
                    {stage === 'PACKED' && (
                      <button type="button" disabled={busy || o.dispatchDeducted} onClick={() => void handleConfirmDispatch(o)} className="px-3 py-1.5 rounded-xl bg-[#143f2c] text-[#efebe0] font-bold cursor-pointer">
                        Confirm Physical Dispatch
                      </button>
                    )}
                    {stage === 'DISPATCHED' && (
                      <button type="button" disabled={busy} onClick={() => void handleMarkDelivered(o)} className="px-3 py-1.5 rounded-xl bg-emerald-700 text-white font-bold cursor-pointer">
                        Mark Delivered
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* MEMBER PRODUCT BALANCE LEDGER */}
      {section === 'balances' && (
        <div className="bg-white border border-[#d8d1c2] rounded-3xl overflow-hidden shadow-xs overflow-x-auto">
          <div className="p-4 border-b border-[#d8d1c2] bg-[#faf8f4] text-xs font-bold text-[#143f2c]">
            Permanent Product Balance = Original Entitlement − Total Dispatched Value (Carries Forward Indefinitely)
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Member ID</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Package</th>
                <th className="px-4 py-3 text-right">Original Entitlement</th>
                <th className="px-4 py-3 text-right">Dispatched Value</th>
                <th className="px-4 py-3 text-right">Pending Orders</th>
                <th className="px-4 py-3 text-right">Available Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {memberBalanceRows.map((r) => (
                <tr key={r.customer.id}>
                  <td className="px-4 py-3 font-mono font-bold text-[#143f2c]">{r.memberId}</td>
                  <td className="px-4 py-3">{r.customer.name}</td>
                  <td className="px-4 py-3 font-bold">Package {r.packageCode}</td>
                  <td className="px-4 py-3 text-right font-mono">{fmtInr(r.originalEntitlement)}</td>
                  <td className="px-4 py-3 text-right font-mono text-rose-700">{fmtInr(r.dispatchedValue)}</td>
                  <td className="px-4 py-3 text-right font-mono text-amber-700">{fmtInr(r.pendingOrderValue)}</td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-emerald-800">{fmtInr(r.availableBalance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* INDIVIDUAL INCOME GENERATOR */}
      {section === 'income_generator' && (
        <div className="bg-white border border-[#d8d1c2] rounded-3xl p-5 sm:p-6 space-y-4 text-xs shadow-xs max-w-2xl">
          <h3 className="text-base font-bold text-[#143f2c]">Individual Income Statement Generator</h3>
          <p className="text-slate-600">
            Uses ONLY the authoritative engine (elevaAuthoritativeEngine.ts). Product orders/dispatch NEVER generate commission.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-[#143f2c] mb-1">Member ID</label>
              <input value={incMemberId} onChange={(e) => setIncMemberId(e.target.value)} placeholder="e.g. C-0001" className="w-full border border-[#d8d1c2] rounded-xl px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-bold text-[#143f2c] mb-1">Package</label>
              <select value={incPkg} onChange={(e) => setIncPkg(e.target.value as CustomerCategory)} className="w-full border border-[#d8d1c2] rounded-xl px-3 py-2">
                <option value="C">Package C (₹1,01,000)</option>
                <option value="B">Package B (₹35,000)</option>
                <option value="F">Package F (₹7,000 — ₹0 Commission)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-[#143f2c] mb-1">Purchase Reference</label>
              <input value={incPurchaseRef} onChange={(e) => setIncPurchaseRef(e.target.value)} className="w-full border border-[#d8d1c2] rounded-xl px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-bold text-[#143f2c] mb-1">Month</label>
              <input type="month" value={incMonthKey} onChange={(e) => setIncMonthKey(e.target.value)} className="w-full border border-[#d8d1c2] rounded-xl px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-bold text-[#143f2c] mb-1">GPG Option (Mutually Exclusive)</label>
              <select value={incGpgType} onChange={(e) => setIncGpgType(e.target.value as 'none' | 'personal' | 'team')} className="w-full border border-[#d8d1c2] rounded-xl px-3 py-2">
                <option value="none">None (Income → Company Reserve)</option>
                <option value="personal">Personal GPG (₹2,500 × 41% = ₹1,025)</option>
                <option value="team">Team GPG (₹4,500 × 41% = ₹1,845)</option>
              </select>
            </div>
          </div>
          <div className="space-y-2 pt-2">
            <label className="flex items-center gap-2 cursor-pointer font-semibold">
              <input type="checkbox" checked={incDirectPartner} onChange={(e) => setIncDirectPartner(e.target.checked)} />
              <span>Qualifying Direct Partner Purchase (enables Upline Direct Income)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer font-semibold text-amber-900">
              <input type="checkbox" checked={incEnableL6} onChange={(e) => setIncEnableL6(e.target.checked)} />
              <span>Enable Optional Level 6 (6% — Admin-controlled, OFF by default)</span>
            </label>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGenerateIncomeStatement()}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#143f2c] text-[#efebe0] font-bold cursor-pointer"
          >
            {busy ? 'Calculating...' : 'Generate Individual Income Statement'}
          </button>
        </div>
      )}

      {/* INDIVIDUAL INCOME STATEMENT */}
      {section === 'income_statement' && (
        <div className="bg-white border border-[#d8d1c2] rounded-3xl p-5 space-y-4 shadow-xs text-xs">
          {!statementResult ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-slate-600">Generate a statement from the Individual Income Generator first.</p>
              <button type="button" onClick={() => setSection('income_generator')} className="px-4 py-2 rounded-xl bg-[#143f2c] text-[#efebe0] font-bold cursor-pointer">
                Open Generator
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d8d1c2] pb-3">
                <div>
                  <h3 className="text-base font-bold text-[#143f2c]">
                    Individual Income Statement — {statementResult.statement.accountId} ({statementResult.statement.packageCode})
                  </h3>
                  <div className="text-[11px] text-slate-600">
                    Ref: {statementResult.statement.purchaseReference} · Status: <strong>{statementResult.incomeStatus}</strong> (NOT Paid)
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900">
                  {statementResult.source === 'backend_authoritative' ? 'Backend Authoritative' : 'Offline Preview Only'}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border border-[#d8d1c2]">
                  <thead className="bg-[#faf8f4] text-[10px] uppercase text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Income Component</th>
                      <th className="px-3 py-2 text-right">Eligible BV</th>
                      <th className="px-3 py-2 text-right">Rate</th>
                      <th className="px-3 py-2 text-right">Gross</th>
                      <th className="px-3 py-2 text-right">Member Amount</th>
                      <th className="px-3 py-2 text-right">Company Reserve</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    <tr>
                      <td className="px-3 py-2 font-sans font-semibold">Product Rebate Money</td>
                      <td className="px-3 py-2 text-right">{formatInrFromPaise(statementResult.statement.packageAllocation.basePricePaise)}</td>
                      <td className="px-3 py-2 text-right">—</td>
                      <td className="px-3 py-2 text-right">{formatInrFromPaise(statementResult.statement.packageAllocation.rebatePaise)}</td>
                      <td className="px-3 py-2 text-right">{formatInrFromPaise(statementResult.statement.packageAllocation.rebatePaise)}</td>
                      <td className="px-3 py-2 text-right">₹0.00</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-sans font-semibold">Upline Direct Income</td>
                      <td className="px-3 py-2 text-right">{formatInrFromPaise(statementResult.statement.packageAllocation.basePricePaise)}</td>
                      <td className="px-3 py-2 text-right">{statementResult.statement.directIncome.isDirectPartnerPurchase ? 'Direct' : 'Non-direct'}</td>
                      <td className="px-3 py-2 text-right">{formatInrFromPaise(statementResult.statement.directIncome.generatedPaise)}</td>
                      <td className="px-3 py-2 text-right">{formatInrFromPaise(statementResult.statement.directIncome.payablePaise)}</td>
                      <td className="px-3 py-2 text-right">{formatInrFromPaise(statementResult.statement.directIncome.companyReservePaise)}</td>
                    </tr>
                    {[...statementResult.statement.levelIncome.l1ToL5, statementResult.statement.levelIncome.optionalL6].map((r: any) => (
                      <tr key={`L${r.level}`}>
                        <td className="px-3 py-2 font-sans">
                          Level {r.level} Income {r.level === 6 ? (statementResult.statement.levelIncome.optionalL6Enabled ? '(Optional — ON)' : '(Optional — OFF)') : ''}
                        </td>
                        <td className="px-3 py-2 text-right">{formatInrFromPaise(r.eligibleBvPaise)}</td>
                        <td className="px-3 py-2 text-right">{((r.rateBps || 0) / 100).toFixed(2)}%</td>
                        <td className="px-3 py-2 text-right">{formatInrFromPaise(r.generatedPaise)}</td>
                        <td className="px-3 py-2 text-right">{formatInrFromPaise(r.payablePaise)}</td>
                        <td className="px-3 py-2 text-right">{formatInrFromPaise(r.companyReservePaise)}</td>
                      </tr>
                    ))}
                    <tr className="bg-emerald-50/50">
                      <td className="px-3 py-2 font-sans font-semibold">GPG Funding Contribution ({statementResult.statement.gpgBalance.activeGpgType.toUpperCase()})</td>
                      <td className="px-3 py-2 text-right">{formatInrFromPaise(statementResult.statement.gpgBalance.renewalAmountPaise)}</td>
                      <td className="px-3 py-2 text-right">{((statementResult.statement.gpgBalance.rateBps || 0) / 100).toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right">{formatInrFromPaise(statementResult.statement.gpgBalance.calculated41PercentPaise)}</td>
                      <td className="px-3 py-2 text-right">{formatInrFromPaise(statementResult.statement.gpgBalance.calculated41PercentPaise)}</td>
                      <td className="px-3 py-2 text-right">₹0.00</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-sans font-semibold text-amber-900">Company Reserve (Permanent)</td>
                      <td colSpan={4} />
                      <td className="px-3 py-2 text-right font-bold text-amber-900">{formatInrFromPaise(statementResult.statement.companyReserve.permanentLedgerPaise)}</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-sans font-semibold text-rose-800">Shortfall</td>
                      <td colSpan={4} />
                      <td className="px-3 py-2 text-right font-bold text-rose-800">{formatInrFromPaise(statementResult.statement.shortfallPaise)}</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-sans font-semibold">Tax / TDS (Pending Approval)</td>
                      <td colSpan={3} />
                      <td className="px-3 py-2 text-right text-rose-700">−{formatInrFromPaise(statementResult.statement.tds.totalTdsPaise)}</td>
                      <td />
                    </tr>
                    <tr className="bg-[#143f2c] text-[#efebe0] font-bold">
                      <td className="px-3 py-2.5 font-sans">Final Net Income (Pending — NOT Paid)</td>
                      <td colSpan={3} />
                      <td className="px-3 py-2.5 text-right">{formatInrFromPaise(statementResult.statement.finalNetIncomePaise)}</td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>

              {statementResult.pendingOwnerDecisions.length > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl space-y-1">
                  <div className="font-bold text-amber-950">Pending Owner Confirmations</div>
                  {statementResult.pendingOwnerDecisions.map((d) => (
                    <div key={d.code} className="text-[11px] text-amber-900">• {d.message}</div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* COMPANY RESERVE */}
      {section === 'company_reserve' && (
        <div className="bg-white border border-[#d8d1c2] rounded-3xl p-5 space-y-3 text-xs shadow-xs">
          <h3 className="text-base font-bold text-[#143f2c]">Company Reserve (Permanent Non-Reclaimable Ledger)</h3>
          <p className="text-slate-600">
            When GPG is inactive on L1–L6, exactly <strong>5 percentage points</strong> are permanently routed to Company Reserve (the remaining rate stays payable to the member). Unused GPG funding after approved shortfall coverage also routes permanently to Company Reserve. Direct Income is never diverted entirely to Reserve.
          </p>
          <div className="p-4 rounded-2xl bg-[#faf8f4] border border-[#d8d1c2]">
            {statementResult ? (
              <div className="font-mono font-bold text-[#143f2c]">
                Latest Calculated Statement Reserve: {formatInrFromPaise(statementResult.statement.companyReserve.permanentLedgerPaise)} (Reclaimable: NO)
              </div>
            ) : (
              <div className="text-slate-500">Run the Individual Income Generator to inspect a statement’s exact permanent reserve allocation. Live persisted PostgreSQL reserve entries require DATABASE_URL connection.</div>
            )}
          </div>
        </div>
      )}

      {/* SHORTFALL REPORT */}
      {section === 'shortfall_report' && (
        <div className="bg-white border border-[#d8d1c2] rounded-3xl p-5 space-y-3 text-xs shadow-xs">
          <h3 className="text-base font-bold text-[#143f2c]">Package Funding &amp; Shortfall Report</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50/70 space-y-1">
              <div className="font-bold text-rose-900">Package C (₹1,01,000 BV · Rebate ₹20,810.00) — {pkgCSplit.fundingStatus}</div>
              <div>Remaining before 1% WTBV: <strong>{formatInrFromPaise(pkgCSplit.remainingBeforeWholeTeamBonusPaise)}</strong></div>
              <div>1% WTBV liability: <strong>{formatInrFromPaise(pkgCSplit.wholeTeamBonusContributionPaise)}</strong></div>
              <div>Open Shortfall: <strong className="text-rose-800">{formatInrFromPaise(pkgCSplit.fundingDeltaPaise)}</strong> (PENDING_OWNER_APPROVAL)</div>
            </div>
            <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/70 space-y-1">
              <div className="font-bold text-amber-950">Package B (₹35,000 BV · Approved Rebate ₹7,211.00) — {pkgBSplit.fundingStatus}</div>
              <div>Remaining before 1% WTBV: <strong>{formatInrFromPaise(pkgBSplit.remainingBeforeWholeTeamBonusPaise)}</strong></div>
              <div>1% WTBV liability: <strong>{formatInrFromPaise(pkgBSplit.wholeTeamBonusContributionPaise)}</strong></div>
              <div>Open Shortfall: <strong className="text-rose-800">{formatInrFromPaise(pkgBSplit.fundingDeltaPaise)}</strong> (PENDING_OWNER_APPROVAL)</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
