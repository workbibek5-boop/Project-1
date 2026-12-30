/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import { previewCommissionConfig, resolveEffectiveCommissionSnapshot } from '../../../db/indexedDb';
import { formatInr } from '../../../i18n';
import { AccountingSectionId, PackageAllocationRecord } from '../../../types';
import { Pagination } from '../../common/Pagination';
import {
  LayoutDashboard,
  Package,
  Coins,
  Zap,
  GitBranch,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
  Plus,
  Users,
  ShieldCheck,
  TrendingUp,
  Receipt,
  Scale,
  Wallet,
  Clock,
  CheckCheck,
  Layers,
} from 'lucide-react';

interface CoreSectionProps {
  onNavigateSection: (section: AccountingSectionId, presetCustomerId?: string) => void;
}

// ============================================================================
// 1. ACCOUNTING DASHBOARD (ALL 15 REQUIRED KPI CARDS FROM REAL DB RECORDS)
// ============================================================================
export const AccountingDashboardView: React.FC<CoreSectionProps> = ({ onNavigateSection }) => {
  const {
    accountingMetrics: m,
    accountingSettings,
    packageAllocations,
    matrixPlacements,
    accountingAuditLogs,
  } = useClothingWholesale();

  const kpiCards: Array<{
    title: string;
    value: string;
    subtitle: string;
    section: AccountingSectionId;
    tone: 'navy' | 'emerald' | 'amber' | 'rose' | 'blue' | 'slate';
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      title: '1. Total Package Sales',
      value: formatInr(m.totalPackageSales),
      subtitle: `${m.totalPackageCount} C-Package(s) before GST`,
      section: 'package_allocation',
      tone: 'navy',
      icon: Package,
    },
    {
      title: '2. Total GST',
      value: formatInr(m.totalGst),
      subtitle: `Recorded separately (${accountingSettings.gstPercent}% GST)`,
      section: 'gov_tax_payable',
      tone: 'blue',
      icon: Receipt,
    },
    {
      title: '3. Product / Stock Cost',
      value: formatInr(m.productStockCost),
      subtitle: `${formatInr(accountingSettings.productStockCostAllocation)} / package allocation`,
      section: 'package_allocation',
      tone: 'slate',
      icon: Layers,
    },
    {
      title: '4. Total Commission Pool',
      value: formatInr(m.totalCommissionPool),
      subtitle: `${formatInr(accountingSettings.commissionPoolAllocation)} / package inflow`,
      section: 'commission_pool',
      tone: 'navy',
      icon: Coins,
    },
    {
      title: '5. Rapid Money Paid',
      value: formatInr(m.rapidMoneyPaid),
      subtitle: `One-time ${formatInr(accountingSettings.rapidMoneyAmount)} (0% tax exempt)`,
      section: 'rapid_money',
      tone: 'emerald',
      icon: Zap,
    },
    {
      title: '6. Remaining Commission Pool',
      value: formatInr(m.remainingCommissionPool),
      subtitle: 'Pool minus Rapid Money & Matrix',
      section: 'commission_pool',
      tone: 'blue',
      icon: Scale,
    },
    {
      title: '7. Gross Matrix Commission',
      value: formatInr(m.grossMatrixCommission),
      subtitle: 'Before 11.11% Gov Deduction',
      section: 'matrix_commission',
      tone: 'navy',
      icon: GitBranch,
    },
    {
      title: '8. Total Government Deduction',
      value: formatInr(m.totalGovDeduction),
      subtitle: `${accountingSettings.govDeductionPercent}% on Matrix only (not profit)`,
      section: 'gov_deduction',
      tone: 'amber',
      icon: ShieldCheck,
    },
    {
      title: '9. Government Tax Payable',
      value: formatInr(m.govTaxPayable),
      subtitle: `Pending 11.11% tax (+ ${formatInr(m.govGstCollected - m.govGstRemitted)} GST)`,
      section: 'gov_tax_payable',
      tone: 'rose',
      icon: Scale,
    },
    {
      title: '10. Member Net Payable',
      value: formatInr(m.memberNetPayable),
      subtitle: 'Rapid Money + Net Matrix Commission',
      section: 'member_payables',
      tone: 'emerald',
      icon: Users,
    },
    {
      title: '11. Company Profit Allocation',
      value: formatInr(m.companyProfitAllocation),
      subtitle: `${formatInr(accountingSettings.companyProfitAllocation)} / package allocation`,
      section: 'company_profit',
      tone: 'navy',
      icon: TrendingUp,
    },
    {
      title: '12. Operating Expenses',
      value: formatInr(m.operatingExpenses),
      subtitle: 'Live total from Expenses store',
      section: 'operating_expenses',
      tone: 'rose',
      icon: Wallet,
    },
    {
      title: '13. Actual Net Profit',
      value: formatInr(m.actualNetProfit),
      subtitle: 'Company Profit Allocation − Expenses',
      section: 'company_profit',
      tone: m.actualNetProfit >= 0 ? 'emerald' : 'rose',
      icon: TrendingUp,
    },
    {
      title: '14. Pending Payments',
      value: formatInr(m.pendingPayments),
      subtitle: 'Unsettled Member & Gov Tax balance',
      section: 'payment_settlement',
      tone: 'amber',
      icon: Clock,
    },
    {
      title: '15. Completed Payments',
      value: formatInr(m.completedPayments),
      subtitle: 'Total settled member & tax vouchers',
      section: 'payment_settlement',
      tone: 'emerald',
      icon: CheckCheck,
    },
  ];

  const toneClasses: Record<string, string> = {
    navy: 'bg-[#efebe0] text-[#143f2c]',
    emerald: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
    blue: 'bg-sky-50 text-[#143f2c]',
    slate: 'bg-slate-100 text-slate-700',
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#143f2c] uppercase tracking-wider">
            <LayoutDashboard className="w-3.5 h-3.5" />
            <span>CommissionOS Financial Engine · IndexedDB Live</span>
          </div>
          <h2 className="text-xl font-bold text-[#143f2c] mt-1">Accounting Overview & 15 Live KPIs</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            C Package ({formatInr(accountingSettings.cPackagePriceBeforeGst)} + {accountingSettings.gstPercent}% GST):{' '}
            {formatInr(accountingSettings.productStockCostAllocation)} Stock Cost ·{' '}
            {formatInr(accountingSettings.commissionPoolAllocation)} Commission Pool ·{' '}
            {formatInr(accountingSettings.companyProfitAllocation)} Company Profit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateSection('package_allocation')}
            className="min-h-[40px] px-3.5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Allocate C Package</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection('matrix_commission')}
            className="min-h-[40px] px-3.5 py-2 bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] border border-[#d8d1c2] text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>Matrix ({matrixPlacements.length} placed)</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection('payment_settlement')}
            className="min-h-[40px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Settle Payments</span>
          </button>
        </div>
      </div>

      {/* 15 KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.title}
              type="button"
              onClick={() => onNavigateSection(card.section)}
              className="text-left bg-white border border-[#d8d1c2] hover:border-[#c6a87b]/50 rounded-xl p-4 shadow-2xs transition-all group cursor-pointer flex flex-col justify-between"
            >
              <div className="flex items-start justify-between gap-2 w-full">
                <span className="text-[11px] font-semibold text-slate-600 leading-snug">
                  {card.title}
                </span>
                <span className={`p-1.5 rounded-lg shrink-0 ${toneClasses[card.tone]}`}>
                  <Icon className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="mt-2.5">
                <div className="text-lg sm:text-xl font-bold text-[#143f2c] font-mono tabular-nums">
                  {card.value}
                </div>
                <div className="flex items-center justify-between gap-1 mt-1 text-[11px] text-slate-500">
                  <span className="truncate">{card.subtitle}</span>
                  <ArrowUpRight className="w-3 h-3 text-[#143f2c] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Recent Allocations & Audit Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-[#143f2c]">Recent Package Allocations</h3>
            <button
              type="button"
              onClick={() => onNavigateSection('package_allocation')}
              className="text-xs font-semibold text-[#143f2c] hover:underline cursor-pointer"
            >
              View All
            </button>
          </div>
          {packageAllocations.length === 0 ? (
            <div className="text-xs text-slate-500 py-8 text-center bg-[#efebe0]/60 rounded-xl border border-dashed border-[#d8d1c2]">
              No C Package allocations recorded yet. Click &ldquo;Allocate C Package&rdquo; to post the first entry from a customer sale or enrollment.
            </div>
          ) : (
            <div className="space-y-2">
              {packageAllocations.slice(0, 5).map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#efebe0]/50 border border-[#d8d1c2] text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#143f2c] truncate">
                      {a.allocationNumber} · {a.customerSerial} ({a.customerName})
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      Stock {formatInr(a.stockCostAllocation)} · Pool {formatInr(a.commissionPoolAllocation)} · Profit {formatInr(a.companyProfitAllocation)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-[#143f2c] tabular-nums">
                      {formatInr(a.basePriceBeforeGst)}
                    </div>
                    <div className="text-[10px] text-slate-500">+ {formatInr(a.gstAmount)} GST</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-[#143f2c]">Recent Accounting Audit Trail</h3>
            <button
              type="button"
              onClick={() => onNavigateSection('accounting_reports')}
              className="text-xs font-semibold text-[#143f2c] hover:underline cursor-pointer"
            >
              Full Audit Log
            </button>
          </div>
          {accountingAuditLogs.length === 0 ? (
            <div className="text-xs text-slate-500 py-8 text-center bg-[#efebe0]/60 rounded-xl border border-dashed border-[#d8d1c2]">
              Financial actions, pass-ups, deductions, and settlements will appear here automatically.
            </div>
          ) : (
            <div className="space-y-2">
              {accountingAuditLogs.slice(0, 5).map((log) => (
                <div key={log.id} className="p-2.5 rounded-xl bg-slate-50 border border-[#d8d1c2] text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#efebe0] text-[#143f2c]">
                      {log.action}
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      {new Date(log.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-slate-700 mt-1 text-[11px] leading-snug">{log.details}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. PACKAGE ALLOCATION
// ============================================================================
export const PackageAllocationView: React.FC<CoreSectionProps> = ({ onNavigateSection }) => {
  const {
    customers,
    sales,
    centralOrders,
    accountingSettings,
    packageAllocations,
    recordPackageAllocation,
    issueRapidMoney,
    distributeMatrixCommission,
  } = useClothingWholesale();

  const cCustomers = useMemo(
    () =>
      customers.filter(
        (c) => !c.isArchived && c.approvalStatus !== 'rejected' && c.status === 'active' && c.category === 'C'
      ),
    [customers]
  );

  const [sourceMode, setSourceMode] = useState<'direct_c_package' | 'cash_sale' | 'central_order'>('direct_c_package');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [selectedSaleId, setSelectedSaleId] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [allocPage, setAllocPage] = useState(1);
  const [allocPageSize, setAllocPageSize] = useState(15);

  const allocatedSourceKeys = useMemo(
    () => new Set(packageAllocations.map((a) => a.sourceKey)),
    [packageAllocations]
  );

  const eligibleSales = useMemo(
    () =>
      sales.filter(
        (s) =>
          s.status === 'completed' &&
          s.customerCategory === 'C' &&
          Boolean(s.customerId) &&
          !allocatedSourceKeys.has(`sale:${s.id}`)
      ),
    [sales, allocatedSourceKeys]
  );

  const eligibleOrders = useMemo(
    () =>
      centralOrders.filter(
        (o) =>
          o.customerCategory === 'C' &&
          (o.status === 'Billed' || o.status === 'Completed' || o.status === 'Approved') &&
          !allocatedSourceKeys.has(`order:${o.id}`)
      ),
    [centralOrders, allocatedSourceKeys]
  );

  const gstAmt =
    Math.round(((accountingSettings.cPackagePriceBeforeGst * accountingSettings.gstPercent) / 100) * 100) / 100;
  const grossWithGst = accountingSettings.cPackagePriceBeforeGst + gstAmt;

  const handleAllocate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    let customerId = selectedCustomerId;
    let saleId: string | undefined;
    let invoiceNumber: string | undefined;
    let orderId: string | undefined;
    let orderNumber: string | undefined;
    let sourceKey: string | undefined;

    if (sourceMode === 'cash_sale') {
      const s = sales.find((x) => x.id === selectedSaleId);
      if (!s || !s.customerId) {
        setFeedback({ type: 'error', text: 'Select a completed Tier-C Cash Sale invoice first.' });
        return;
      }
      customerId = s.customerId;
      saleId = s.id;
      invoiceNumber = s.invoiceNumber;
      sourceKey = `sale:${s.id}`;
    } else if (sourceMode === 'central_order') {
      const o = centralOrders.find((x) => x.id === selectedOrderId);
      if (!o) {
        setFeedback({ type: 'error', text: 'Select an eligible Tier-C Central Order first.' });
        return;
      }
      customerId = o.customerId;
      orderId = o.id;
      orderNumber = o.orderNumber;
      sourceKey = `order:${o.id}`;
    } else {
      if (!customerId) {
        setFeedback({ type: 'error', text: 'Select an active Tier-C customer.' });
        return;
      }
    }

    setIsSubmitting(true);
    const res = await recordPackageAllocation({
      customerId,
      sourceType: sourceMode,
      saleId,
      invoiceNumber,
      orderId,
      orderNumber,
      sourceKey,
      notes: notes.trim() || undefined,
      actor: 'Admin',
    });
    setIsSubmitting(false);

    if (res.success && res.allocation) {
      setFeedback({
        type: 'success',
        text: `Recorded ${res.allocation.allocationNumber} for ${res.allocation.customerSerial} (${res.allocation.customerName}).`,
      });
      setNotes('');
      setSelectedSaleId('');
      setSelectedOrderId('');
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to record package allocation.' });
    }
  };

  const handleQuickRapidMoney = async (a: PackageAllocationRecord) => {
    setFeedback(null);
    const res = await issueRapidMoney(a.customerId, a.id, 'Admin');
    if (res.success) {
      setFeedback({
        type: 'success',
        text: `Issued Rapid Money ${formatInr(res.commission?.netPayableAmount || 0)} (0% tax) to ${a.customerSerial}.`,
      });
    } else {
      setFeedback({ type: 'error', text: res.error || 'Could not issue Rapid Money.' });
    }
  };

  const handleQuickMatrixDistribute = async (a: PackageAllocationRecord) => {
    setFeedback(null);
    const res = await distributeMatrixCommission(a.id, 'Admin');
    if (res.success) {
      setFeedback({
        type: 'success',
        text: `Distributed ${res.commissions?.length || 0} Matrix commission line(s) for ${a.allocationNumber}.`,
      });
    } else {
      setFeedback({ type: 'error', text: res.error || 'Could not distribute Matrix commission.' });
    }
  };

  return (
    <div className="space-y-5">
      {/* Split Rule Banner */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#d8d1c2] pb-4 mb-4">
          <div>
            <h2 className="text-lg font-bold text-[#143f2c]">C Package Allocation & GST Split</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Immutable package split connected directly to Customer Directory, Sales Invoices, and Orders.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection('accounting_settings')}
            className="text-xs font-semibold text-[#143f2c] hover:underline cursor-pointer self-start md:self-auto"
          >
            Edit Rates in Accounting Settings →
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[#efebe0] border border-[#d8d1c2]">
            <div className="text-slate-600 font-medium">Base Package</div>
            <div className="text-base font-bold text-[#143f2c] font-mono tabular-nums mt-0.5">
              {formatInr(accountingSettings.cPackagePriceBeforeGst)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-[#d8d1c2]">
            <div className="text-slate-600 font-medium">Product / Stock Cost</div>
            <div className="text-base font-bold text-[#143f2c] font-mono tabular-nums mt-0.5">
              {formatInr(accountingSettings.productStockCostAllocation)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-sky-50 border border-sky-200">
            <div className="text-sky-800 font-medium">Commission Pool</div>
            <div className="text-base font-bold text-[#143f2c] font-mono tabular-nums mt-0.5">
              {formatInr(accountingSettings.commissionPoolAllocation)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-800 font-medium">Company Profit</div>
            <div className="text-base font-bold text-emerald-700 font-mono tabular-nums mt-0.5">
              {formatInr(accountingSettings.companyProfitAllocation)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-amber-800 font-medium">GST ({accountingSettings.gstPercent}%)</div>
            <div className="text-base font-bold text-amber-800 font-mono tabular-nums mt-0.5">
              {formatInr(gstAmt)} <span className="text-[10px] font-normal">({formatInr(grossWithGst)} gross)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Record Package Allocation Form */}
      <form
        onSubmit={handleAllocate}
        className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4"
      >
        <h3 className="text-sm font-bold text-[#143f2c]">Record New C Package Allocation</h3>

        {feedback && (
          <div
            className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Allocation Source</label>
            <select
              value={sourceMode}
              onChange={(e) => setSourceMode(e.target.value as any)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-[#d8d1c2] rounded-xl text-[#143f2c]"
            >
              <option value="direct_c_package">Direct C Package Member Enrollment</option>
              <option value="cash_sale">Link Completed POS Cash Sale Invoice ({eligibleSales.length})</option>
              <option value="central_order">Link Tier-C Central Order ({eligibleOrders.length})</option>
            </select>
          </div>

          {sourceMode === 'direct_c_package' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Active Tier-C Member ({cCustomers.length})
              </label>
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-[#d8d1c2] rounded-xl text-[#143f2c]"
              >
                <option value="">-- Select C Package Member --</option>
                {cCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.serialNumber} · {c.name} ({c.businessName || c.city || 'Active'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {sourceMode === 'cash_sale' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Completed Tier-C Invoice</label>
              <select
                value={selectedSaleId}
                onChange={(e) => setSelectedSaleId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-[#d8d1c2] rounded-xl text-[#143f2c]"
              >
                <option value="">-- Select Unallocated Invoice --</option>
                {eligibleSales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.invoiceNumber} · {s.customerSerial} · {s.customerName}
                  </option>
                ))}
              </select>
            </div>
          )}

          {sourceMode === 'central_order' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tier-C Central Order</label>
              <select
                value={selectedOrderId}
                onChange={(e) => setSelectedOrderId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-[#d8d1c2] rounded-xl text-[#143f2c]"
              >
                <option value="">-- Select Unallocated Order --</option>
                {eligibleOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} · {o.userNumber} · {o.customerName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Allocation Notes (Optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., C Package Batch #1"
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-[#d8d1c2] rounded-xl text-[#143f2c]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-[40px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer"
          >
            {isSubmitting ? 'Posting Allocation...' : 'Post C Package Allocation'}
          </button>
        </div>
      </form>

      {/* Allocation Ledger Table */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-[#d8d1c2] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#143f2c]">Package Allocation Ledger ({packageAllocations.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
              <tr>
                <th className="py-3 px-4">Allocation #</th>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4">Source</th>
                <th className="py-3 px-4 text-right">Base</th>
                <th className="py-3 px-4 text-right">GST</th>
                <th className="py-3 px-4 text-right">Stock</th>
                <th className="py-3 px-4 text-right">Pool</th>
                <th className="py-3 px-4 text-right">Profit</th>
                <th className="py-3 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {packageAllocations.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No C Package allocations found.
                  </td>
                </tr>
              ) : (
                packageAllocations
                  .slice(
                    (Math.min(allocPage, Math.max(1, Math.ceil(packageAllocations.length / allocPageSize))) - 1) * allocPageSize,
                    Math.min(allocPage, Math.max(1, Math.ceil(packageAllocations.length / allocPageSize))) * allocPageSize
                  )
                  .map((a) => (
                  <tr key={a.id} className="hover:bg-[#efebe0]/50">
                    <td className="py-3 px-4 font-mono font-bold text-[#143f2c]">{a.allocationNumber}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#143f2c]">{a.customerName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{a.customerSerial}</div>
                    </td>
                    <td className="py-3 px-4 text-[11px] text-slate-600">
                      {a.invoiceNumber || a.orderNumber || 'Direct C Package'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatInr(a.basePriceBeforeGst)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                      {formatInr(a.gstAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatInr(a.stockCostAllocation)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#143f2c] font-semibold">
                      {formatInr(a.commissionPoolAllocation)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      {formatInr(a.companyProfitAllocation)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1.5">
                        {!a.rapidMoneyIssued ? (
                          <button
                            type="button"
                            onClick={() => handleQuickRapidMoney(a)}
                            className="px-2 py-1 text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg cursor-pointer"
                          >
                            + Rapid Money
                          </button>
                        ) : (
                          <span className="px-2 py-1 text-[10px] font-semibold bg-slate-100 text-slate-600 rounded-lg">
                            RM Issued
                          </span>
                        )}
                        {!a.matrixDistributed ? (
                          <button
                            type="button"
                            onClick={() => handleQuickMatrixDistribute(a)}
                            className="px-2 py-1 text-[11px] font-semibold bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] border border-[#d8d1c2] rounded-lg cursor-pointer"
                          >
                            + Matrix
                          </button>
                        ) : (
                          <span className="px-2 py-1 text-[10px] font-semibold bg-slate-100 text-slate-600 rounded-lg">
                            Matrix Done
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={Math.min(allocPage, Math.max(1, Math.ceil(packageAllocations.length / allocPageSize)))}
          totalItems={packageAllocations.length}
          itemsPerPage={allocPageSize}
          onPageChange={setAllocPage}
          onItemsPerPageChange={setAllocPageSize}
          pageSizeOptions={[10, 15, 25, 50]}
        />
      </div>
    </div>
  );
};

// ============================================================================
// 3. COMMISSION POOL
// ============================================================================
export const CommissionPoolView: React.FC<CoreSectionProps> = ({ onNavigateSection }) => {
  const { accountingMetrics: m, packageAllocations, accountingCommissions } = useClothingWholesale();
  const [poolPage, setPoolPage] = useState(1);
  const [poolPageSize, setPoolPageSize] = useState(15);
  const safePoolPage = Math.min(poolPage, Math.max(1, Math.ceil(packageAllocations.length / poolPageSize)));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#d8d1c2] rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">Total Pool Inflow</div>
          <div className="text-2xl font-bold text-[#143f2c] font-mono tabular-nums mt-1">
            {formatInr(m.totalCommissionPool)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">{packageAllocations.length} package allocation(s)</div>
        </div>
        <div className="bg-white border border-[#d8d1c2] rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">Rapid Money Allocated</div>
          <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {formatInr(m.rapidMoneyPaid)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">0% Gov deduction exempt</div>
        </div>
        <div className="bg-white border border-[#d8d1c2] rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">Gross Matrix Allocated</div>
          <div className="text-2xl font-bold text-[#143f2c] font-mono tabular-nums mt-1">
            {formatInr(m.grossMatrixCommission)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Includes {formatInr(m.totalGovDeduction)} Gov withholding</div>
        </div>
        <div className="bg-white border border-[#d8d1c2] rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">Remaining Commission Pool</div>
          <div className="text-2xl font-bold text-[#143f2c] font-mono tabular-nums mt-1">
            {formatInr(m.remainingCommissionPool)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Available unallocated reserve</div>
        </div>
      </div>

      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-[#d8d1c2] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#143f2c]">Pool Allocation & Disbursement Waterfall</h3>
            <p className="text-xs text-slate-500">Every rupee moving in and out of the ₹60,000/package Commission Pool.</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection('package_allocation')}
            className="text-xs font-semibold text-[#143f2c] hover:underline cursor-pointer"
          >
            Package Allocations →
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
              <tr>
                <th className="py-3 px-4">Allocation #</th>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4 text-right">Pool Inflow</th>
                <th className="py-3 px-4 text-right">Rapid Money</th>
                <th className="py-3 px-4 text-right">Matrix Gross</th>
                <th className="py-3 px-4 text-right">Remaining From Pkg</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {packageAllocations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No Commission Pool movements yet.
                  </td>
                </tr>
              ) : (
                packageAllocations
                  .slice((safePoolPage - 1) * poolPageSize, safePoolPage * poolPageSize)
                  .map((a) => {
                  const pkgComms = accountingCommissions.filter((c) => c.packageAllocationId === a.id);
                  const rm = pkgComms
                    .filter((c) => c.commissionType === 'rapid_money')
                    .reduce((s, c) => s + c.grossAmount, 0);
                  const mx = pkgComms
                    .filter((c) => c.commissionType === 'matrix')
                    .reduce((s, c) => s + c.grossAmount, 0);
                  const rem = a.commissionPoolAllocation - rm - mx;
                  return (
                    <tr key={a.id} className="hover:bg-[#efebe0]/50">
                      <td className="py-3 px-4 font-mono font-bold text-[#143f2c]">{a.allocationNumber}</td>
                      <td className="py-3 px-4">
                        {a.customerSerial} · {a.customerName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatInr(a.commissionPoolAllocation)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {formatInr(rm)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#143f2c]">
                        {formatInr(mx)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#143f2c]">
                        {formatInr(rem)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={safePoolPage}
          totalItems={packageAllocations.length}
          itemsPerPage={poolPageSize}
          onPageChange={setPoolPage}
          onItemsPerPageChange={setPoolPageSize}
          pageSizeOptions={[10, 15, 25, 50]}
        />
      </div>
    </div>
  );
};

// ============================================================================
// 4. RAPID MONEY (₹20,860 ONCE ONLY PER ELIGIBLE C MEMBER, 0% DEDUCTION EXEMPT)
// ============================================================================
export const RapidMoneyView: React.FC<CoreSectionProps> = ({ onNavigateSection }) => {
  const {
    accountingSettings,
    packageAllocations,
    accountingCommissions,
    issueRapidMoney,
  } = useClothingWholesale();

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [rmPage, setRmPage] = useState(1);
  const [rmPageSize, setRmPageSize] = useState(15);

  const rapidMoneyComms = useMemo(
    () => accountingCommissions.filter((c) => c.commissionType === 'rapid_money'),
    [accountingCommissions]
  );
  const safeRmPage = Math.min(rmPage, Math.max(1, Math.ceil(rapidMoneyComms.length / rmPageSize)));
  const membersWithRapidMoney = useMemo(
    () => new Set(rapidMoneyComms.map((c) => c.recipientCustomerId)),
    [rapidMoneyComms]
  );

  // One eligible unissued allocation per unique C member
  const pendingEligibleAllocations = useMemo(() => {
    const seen = new Set<string>();
    const list: PackageAllocationRecord[] = [];
    for (const a of packageAllocations) {
      if (!membersWithRapidMoney.has(a.customerId) && !seen.has(a.customerId)) {
        seen.add(a.customerId);
        list.push(a);
      }
    }
    return list;
  }, [packageAllocations, membersWithRapidMoney]);

  const handleIssue = async (a: PackageAllocationRecord) => {
    setFeedback(null);
    const res = await issueRapidMoney(a.customerId, a.id, 'Admin');
    if (res.success) {
      setFeedback({
        type: 'success',
        text: `Issued one-time Rapid Money ${formatInr(accountingSettings.rapidMoneyAmount)} (0% deduction) to ${a.customerSerial} (${a.customerName}).`,
      });
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to issue Rapid Money.' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#143f2c]">Rapid Money Payout Engine</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Fixed {formatInr(accountingSettings.rapidMoneyAmount)} drawn from the Commission Pool · Paid{' '}
            <strong className="text-[#143f2c]">only once</strong> per eligible Tier-C member ·{' '}
            <strong className="text-emerald-700">100% exempt</strong> from 11.11% Government Deduction.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigateSection('payment_settlement')}
          className="min-h-[40px] px-3.5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-xs font-semibold rounded-xl cursor-pointer shrink-0"
        >
          Go to Payment & Settlement
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Pending Eligible Members */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
        <h3 className="text-sm font-bold text-[#143f2c]">
          Eligible Tier-C Members Pending Rapid Money ({pendingEligibleAllocations.length})
        </h3>
        {pendingEligibleAllocations.length === 0 ? (
          <div className="text-xs text-slate-500 py-5 text-center bg-[#efebe0]/50 rounded-xl border border-dashed border-[#d8d1c2]">
            No pending Tier-C members awaiting Rapid Money. Record a C Package Allocation first.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingEligibleAllocations.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#d8d1c2] bg-[#efebe0]/50 text-xs"
              >
                <div>
                  <div className="font-bold text-[#143f2c]">
                    {a.customerSerial} · {a.customerName}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Qualifying Allocation: {a.allocationNumber} · Net Rapid Money:{' '}
                    <span className="font-mono font-bold text-emerald-700">
                      {formatInr(accountingSettings.rapidMoneyAmount)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleIssue(a)}
                  className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl cursor-pointer shrink-0"
                >
                  Issue Once
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Issued Rapid Money Ledger */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-[#d8d1c2]">
          <h3 className="text-sm font-bold text-[#143f2c]">
            Issued Rapid Money History ({rapidMoneyComms.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
              <tr>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4">Allocation #</th>
                <th className="py-3 px-4 text-right">Gross Rapid Money</th>
                <th className="py-3 px-4 text-right">Gov Deduction</th>
                <th className="py-3 px-4 text-right">Net Payable</th>
                <th className="py-3 px-4">Settlement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {rapidMoneyComms.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No Rapid Money commissions issued yet.
                  </td>
                </tr>
              ) : (
                rapidMoneyComms
                  .slice((safeRmPage - 1) * rmPageSize, safeRmPage * rmPageSize)
                  .map((c) => (
                  <tr key={c.id} className="hover:bg-[#efebe0]/50">
                    <td className="py-3 px-4 font-semibold text-[#143f2c]">
                      {c.recipientCustomerSerial} · {c.recipientCustomerName}
                    </td>
                    <td className="py-3 px-4 font-mono">{c.allocationNumber}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatInr(c.grossAmount)}</td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-700">₹0 (Exempt)</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#143f2c]">
                      {formatInr(c.netPayableAmount)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          c.settlementStatus === 'settled'
                            ? 'bg-emerald-100 text-emerald-800'
                            : c.settlementStatus === 'partially_settled'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {c.settlementStatus === 'settled'
                          ? 'Settled'
                          : c.settlementStatus === 'partially_settled'
                          ? `Partial (${formatInr(c.settledAmount)})`
                          : 'Pending'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={safeRmPage}
          totalItems={rapidMoneyComms.length}
          itemsPerPage={rmPageSize}
          onPageChange={setRmPage}
          onItemsPerPageChange={setRmPageSize}
          pageSizeOptions={[10, 15, 25, 50]}
        />
      </div>
    </div>
  );
};

// ============================================================================
// 5. MATRIX COMMISSION (4-WIDE BFS SPILLOVER + LEVEL 1-8 + PASS-UP)
// ============================================================================
export const MatrixCommissionView: React.FC<CoreSectionProps> = ({ onNavigateSection }) => {
  const {
    customers,
    accountingSettings,
    matrixPlacements,
    matrixTrees,
    commissionRuleConfig,
    commissionConfigHistory,
    packageAllocations,
    accountingCommissions,
    placeMemberInMatrixAdvanced,
    distributeMatrixCommission,
  } = useClothingWholesale();

  const [distTreeId, setDistTreeId] = useState<string>('main');
  const [txDate, setTxDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [selectedSponsorId, setSelectedSponsorId] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [nodesPage, setNodesPage] = useState(1);
  const [nodesPageSize, setNodesPageSize] = useState(20);
  const [commPage, setCommPage] = useState(1);
  const [commPageSize, setCommPageSize] = useState(20);

  const selectedTreeConfig = useMemo(
    () => matrixTrees.find((t) => t.id === distTreeId) || matrixTrees[0],
    [matrixTrees, distTreeId]
  );

  const treePlacements = useMemo(
    () =>
      matrixPlacements
        .filter((p) => (p.treeId || 'main') === distTreeId)
        .sort((a, b) => a.positionNumber - b.positionNumber),
    [matrixPlacements, distTreeId]
  );

  const effectiveRuleSnapshot = useMemo(
    () => resolveEffectiveCommissionSnapshot(txDate, commissionRuleConfig, commissionConfigHistory) || commissionRuleConfig,
    [txDate, commissionRuleConfig, commissionConfigHistory]
  );

  const effectivePreview = useMemo(
    () => previewCommissionConfig(effectiveRuleSnapshot),
    [effectiveRuleSnapshot]
  );

  const effectiveLevelLines = useMemo(
    () => effectivePreview.lines.filter((l) => l.category === 'level'),
    [effectivePreview]
  );

  const placedIds = useMemo(() => new Set(treePlacements.map((p) => p.customerId)), [treePlacements]);
  const unplacedCMembers = useMemo(
    () =>
      customers.filter(
        (c) =>
          !c.isArchived &&
          c.approvalStatus !== 'rejected' &&
          c.status === 'active' &&
          (selectedTreeConfig?.eligibleCategories || ['C']).includes(c.category) &&
          !placedIds.has(c.id)
      ),
    [customers, placedIds, selectedTreeConfig]
  );

  const placementMap = useMemo(
    () => new Map(treePlacements.map((p) => [p.customerId, p])),
    [treePlacements]
  );

  const pendingMatrixAllocations = useMemo(
    () => packageAllocations.filter((a) => !a.matrixDistributed && placedIds.has(a.customerId)),
    [packageAllocations, placedIds]
  );

  const matrixComms = useMemo(
    () =>
      accountingCommissions.filter(
        (c) => c.commissionType === 'matrix' && (!c.treeId || c.treeId === distTreeId)
      ),
    [accountingCommissions, distTreeId]
  );

  const hasConfiguredRates = effectiveLevelLines.some((r) => r.isEnabled && r.expectedAmount > 0);

  const handlePlace = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!selectedMemberId) {
      setFeedback({ type: 'error', text: 'Select an active Tier-C member to place into the Matrix.' });
      return;
    }
    const res = await placeMemberInMatrixAdvanced({
      treeId: distTreeId,
      customerId: selectedMemberId,
      sponsorCustomerId: selectedSponsorId || null,
      placementMode: 'automatic_bfs',
      isTreeHead: treePlacements.length === 0,
      actor: 'Admin',
    });
    if (res.success && res.placement) {
      setFeedback({
        type: 'success',
        text: `Placed ${res.placement.customerSerial} in ${selectedTreeConfig?.treeName || distTreeId} at Position #${res.placement.positionNumber} (Level ${res.placement.depth}).`,
      });
      setSelectedMemberId('');
    } else {
      setFeedback({ type: 'error', text: res.error || 'Matrix placement failed.' });
    }
  };

  const handleDistribute = async (allocId: string) => {
    setFeedback(null);
    const res = await distributeMatrixCommission(allocId, 'Admin', {
      treeId: distTreeId,
      transactionDate: txDate,
    });
    if (res.success) {
      setFeedback({
        type: 'success',
        text: `Distributed ${res.commissions?.length || 0} Matrix commission line(s) under Rule v${effectiveRuleSnapshot.version} (Eff. ${effectiveRuleSnapshot.effectiveDate}) with ${effectiveRuleSnapshot.govDeductionPercent}% Gov Deduction.`,
      });
    } else {
      setFeedback({ type: 'error', text: res.error || 'Matrix distribution failed.' });
    }
  };

  const displayWidth = selectedTreeConfig?.positionsPerParent || accountingSettings.matrixMaxDirectPositions;

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#143f2c]">
            {selectedTreeConfig?.treeName || 'Matrix'} Commission Execution ({displayWidth}-Wide)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Active Rule <span className="font-mono font-bold text-[#143f2c]">v{effectiveRuleSnapshot.version}</span> (Eff.{' '}
            <span className="font-mono">{effectiveRuleSnapshot.effectiveDate}</span>) · Missing-level pass-up{' '}
            {effectiveRuleSnapshot.collapseMissingLevels ? 'Enabled' : 'Disabled'} ·{' '}
            {effectiveRuleSnapshot.govDeductionPercent}% Gov Deduction applied per member.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={distTreeId}
            onChange={(e) => {
              setDistTreeId(e.target.value);
              setSelectedMemberId('');
              setSelectedSponsorId('');
              setNodesPage(1);
              setCommPage(1);
            }}
            className="px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl text-xs font-semibold text-[#143f2c]"
            title="Select Matrix Tree for Placement & Distribution"
          >
            {matrixTrees.map((t) => (
              <option key={t.id} value={t.id}>
                {t.treeName} ({t.positionsPerParent}×{t.maxDepth})
              </option>
            ))}
          </select>
          <input
            type="date"
            value={txDate}
            onChange={(e) => setTxDate(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl text-xs font-mono text-[#143f2c]"
            title="Transaction Effective Date"
          />
          <button
            type="button"
            onClick={() => onNavigateSection('accounting_settings')}
            className="px-3.5 py-2 bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] text-xs font-semibold rounded-xl border border-[#d8d1c2] cursor-pointer shrink-0"
          >
            Configure Level Rates
          </button>
        </div>
      </div>

      {!hasConfiguredRates && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
          <span>
            Active Matrix level commission amounts for {txDate} are currently set to ₹0. Configure Level rates in Accounting Settings or the Commission Engine before distributing.
          </span>
          <button
            type="button"
            onClick={() => onNavigateSection('accounting_settings')}
            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg cursor-pointer shrink-0"
          >
            Set Rates
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Effective Commission Engine Level Schedule Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {effectiveLevelLines.map((r) => (
          <div
            key={r.ruleId}
            className={`p-2.5 rounded-xl border text-center text-xs ${
              r.isEnabled && r.expectedAmount > 0
                ? 'bg-white border-[#c6a87b]/40 text-[#143f2c]'
                : 'bg-slate-50 border-[#d8d1c2] text-slate-400'
            }`}
          >
            <div className="font-semibold text-[11px]">{r.name}</div>
            <div className="font-mono font-bold tabular-nums mt-0.5">{formatInr(r.expectedAmount)}</div>
          </div>
        ))}
      </div>

      {/* Place Member Form + Distribute Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handlePlace} className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <h3 className="text-sm font-bold text-[#143f2c]">Place Tier-C Member in {selectedTreeConfig?.treeName || 'Matrix'}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Unplaced Eligible Member ({unplacedCMembers.length})
              </label>
              <select
                value={selectedMemberId}
                onChange={(e) => setSelectedMemberId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-[#d8d1c2] rounded-xl text-[#143f2c]"
              >
                <option value="">-- Select Member --</option>
                {unplacedCMembers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.serialNumber} · {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sponsor (Optional)</label>
              <select
                value={selectedSponsorId}
                onChange={(e) => setSelectedSponsorId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-[#d8d1c2] rounded-xl text-[#143f2c]"
              >
                <option value="">Auto Spillover (BFS)</option>
                {treePlacements.map((p) => (
                  <option key={p.customerId} value={p.customerId}>
                    #{p.positionNumber} · {p.customerSerial} · {p.customerName}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="submit"
            className="min-h-[38px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-xs font-bold rounded-xl cursor-pointer"
          >
            Place Using BFS Spillover
          </button>
        </form>

        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <h3 className="text-sm font-bold text-[#143f2c]">
            Pending Matrix Commission Distributions ({pendingMatrixAllocations.length})
          </h3>
          {pendingMatrixAllocations.length === 0 ? (
            <div className="text-xs text-slate-500 py-5 text-center bg-[#efebe0]/50 rounded-xl border border-dashed border-[#d8d1c2]">
              No pending placed allocations awaiting Matrix distribution in {selectedTreeConfig?.treeName || distTreeId}.
            </div>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {pendingMatrixAllocations.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#efebe0]/50 border border-[#d8d1c2] text-xs"
                >
                  <div>
                    <div className="font-bold text-[#143f2c]">
                      {a.allocationNumber} · {a.customerSerial} ({a.customerName})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Pool: {formatInr(a.commissionPoolAllocation)} · Rule v{effectiveRuleSnapshot.version}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDistribute(a.id)}
                    className="px-3 py-1.5 bg-[#c6a87b] hover:bg-[#143f2c] text-[#143f2c] hover:text-[#efebe0] font-bold rounded-lg cursor-pointer"
                  >
                    Distribute Levels
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Matrix Tree Nodes Table */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-[#d8d1c2]">
          <h3 className="text-sm font-bold text-[#143f2c]">
            Matrix Placement Tree ({treePlacements.length} Member Nodes)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
              <tr>
                <th className="py-3 px-4">Pos #</th>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4">Depth</th>
                <th className="py-3 px-4">Parent Spillover Slot</th>
                <th className="py-3 px-4">Direct Positions ({displayWidth} Max)</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {treePlacements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Matrix is empty. Place the first Tier-C member to initialize Root Position #1.
                  </td>
                </tr>
              ) : (
                treePlacements
                  .slice(
                    (Math.min(nodesPage, Math.max(1, Math.ceil(treePlacements.length / nodesPageSize))) - 1) * nodesPageSize,
                    Math.min(nodesPage, Math.max(1, Math.ceil(treePlacements.length / nodesPageSize))) * nodesPageSize
                  )
                  .map((node) => {
                  const parent = node.parentCustomerId ? placementMap.get(node.parentCustomerId) : null;
                  return (
                    <tr key={node.customerId} className="hover:bg-[#efebe0]/50">
                      <td className="py-3 px-4 font-mono font-bold text-[#143f2c]">#{node.positionNumber}</td>
                      <td className="py-3 px-4 font-semibold text-[#143f2c]">
                        {node.customerSerial} · {node.customerName}
                      </td>
                      <td className="py-3 px-4 font-mono">Depth {node.depth}</td>
                      <td className="py-3 px-4 text-slate-600 font-mono">
                        {parent ? `#${parent.positionNumber} (${parent.customerSerial})` : 'ROOT'}
                      </td>
                      <td className="py-3 px-4 font-mono">
                        {node.childCustomerIds.length} / {displayWidth}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            node.isEligible ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {node.isEligible ? 'Eligible' : 'Ineligible'}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={Math.min(nodesPage, Math.max(1, Math.ceil(treePlacements.length / nodesPageSize)))}
          totalItems={treePlacements.length}
          itemsPerPage={nodesPageSize}
          onPageChange={setNodesPage}
          onItemsPerPageChange={setNodesPageSize}
          pageSizeOptions={[10, 20, 50, 100]}
        />
      </div>

      {/* Distributed Matrix Commissions Log */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-[#d8d1c2]">
          <h3 className="text-sm font-bold text-[#143f2c]">
            Matrix Commission Distribution Ledger ({matrixComms.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
              <tr>
                <th className="py-3 px-4">Allocation #</th>
                <th className="py-3 px-4">Source Member</th>
                <th className="py-3 px-4">Level</th>
                <th className="py-3 px-4">Recipient Member</th>
                <th className="py-3 px-4 text-right">Gross</th>
                <th className="py-3 px-4 text-right">11.11% Gov Tax</th>
                <th className="py-3 px-4 text-right">Net Payable</th>
                <th className="py-3 px-4">Pass-Up Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {matrixComms.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No Matrix commissions distributed yet.
                  </td>
                </tr>
              ) : (
                matrixComms
                  .slice(
                    (Math.min(commPage, Math.max(1, Math.ceil(matrixComms.length / commPageSize))) - 1) * commPageSize,
                    Math.min(commPage, Math.max(1, Math.ceil(matrixComms.length / commPageSize))) * commPageSize
                  )
                  .map((c) => (
                  <tr key={c.id} className="hover:bg-[#efebe0]/50">
                    <td className="py-3 px-4 font-mono">{c.allocationNumber}</td>
                    <td className="py-3 px-4">{c.sourceCustomerSerial}</td>
                    <td className="py-3 px-4 font-mono font-bold text-[#143f2c]">L{c.matrixLevel}</td>
                    <td className="py-3 px-4 font-semibold text-[#143f2c]">
                      {c.recipientCustomerSerial} · {c.recipientCustomerName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatInr(c.grossAmount)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                      -{formatInr(c.govDeductionAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {formatInr(c.netPayableAmount)}
                    </td>
                    <td className="py-3 px-4 text-[11px] text-slate-600">{c.passedUpReason || 'Direct Level Match'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={Math.min(commPage, Math.max(1, Math.ceil(matrixComms.length / commPageSize)))}
          totalItems={matrixComms.length}
          itemsPerPage={commPageSize}
          onPageChange={setCommPage}
          onItemsPerPageChange={setCommPageSize}
          pageSizeOptions={[10, 20, 50, 100]}
        />
      </div>
    </div>
  );
};
