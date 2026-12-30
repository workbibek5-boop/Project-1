/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { formatNpr } from '../../i18n';
import { CompanyBrandMark } from '../common/CompanyBrandMark';
import {
  TrendingUp,
  Package,
  AlertTriangle,
  Calendar,
  Layers,
  ArrowUpRight,
  TrendingDown,
  ShieldCheck,
  FileSpreadsheet,
  Users,
  Wallet,
  Truck,
  Receipt,
  Download,
} from 'lucide-react';

export const OfflineReportsDashboard: React.FC = () => {
  const {
    products,
    sales,
    purchases,
    expenses,
    customers,
    suppliers,
    supplierPayments,
    customerAdvances,
    stockMovements,
    settings,
    exportSalesCsv,
    exportInventoryCsv,
    exportProductsCsv,
  } = useClothingWholesale();

  // 6 Primary Tabs
  const [activeReportTab, setActiveReportTab] = useState<
    'overview' | 'sales' | 'expenses' | 'purchases' | 'customers' | 'inventory'
  >('overview');

  const [dateRangeFilter, setDateRangeFilter] = useState<'today' | '7days' | 'month' | 'all'>('today');
  const [customerReportStatusFilter, setCustomerReportStatusFilter] = useState<
    'ALL' | 'active' | 'pending' | 'suspended' | 'rejected' | 'archived'
  >('ALL');

  const getCustomerLifecycleStatus = (c: (typeof customers)[number]) => {
    if (c.isArchived) {
      return {
        key: 'archived' as const,
        label: 'Archived',
        badgeClass: 'bg-slate-200 text-slate-800 border border-slate-300',
      };
    }
    if (c.approvalStatus === 'rejected') {
      return {
        key: 'rejected' as const,
        label: 'Rejected',
        badgeClass: 'bg-rose-50 text-rose-800 border border-rose-200',
      };
    }
    if (c.approvalStatus === 'pending' || c.status === 'inactive') {
      return {
        key: 'pending' as const,
        label: 'Pending Approval',
        badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200',
      };
    }
    if (c.status === 'suspended') {
      return {
        key: 'suspended' as const,
        label: 'Suspended',
        badgeClass: 'bg-orange-50 text-orange-800 border border-orange-200',
      };
    }
    return {
      key: 'active' as const,
      label: 'Active',
      badgeClass: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    };
  };

  const filteredReportCustomers = useMemo(() => {
    return customers.filter((c) => {
      const life = getCustomerLifecycleStatus(c);
      if (customerReportStatusFilter === 'ALL') return life.key !== 'archived';
      return life.key === customerReportStatusFilter;
    });
  }, [customers, customerReportStatusFilter]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

  // Filter sales based on selected date range
  const filteredSales = useMemo(() => {
    return sales.filter((s) => {
      if (s.status !== 'completed') return false;
      if (dateRangeFilter === 'today') return s.timestamp.startsWith(todayStr);
      if (dateRangeFilter === '7days') return s.timestamp >= sevenDaysAgo;
      if (dateRangeFilter === 'month') return s.timestamp >= monthStart;
      return true;
    });
  }, [sales, dateRangeFilter, todayStr, sevenDaysAgo, monthStart]);

  // Filter expenses based on selected date range
  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      if (dateRangeFilter === 'today') return e.date === todayStr;
      if (dateRangeFilter === '7days') return e.date >= sevenDaysAgo.slice(0, 10);
      if (dateRangeFilter === 'month') return e.date >= monthStart.slice(0, 10);
      return true;
    });
  }, [expenses, dateRangeFilter, todayStr, sevenDaysAgo, monthStart]);

  // Filter supplier disbursements
  const filteredSupplierPayments = useMemo(() => {
    return (supplierPayments || []).filter((sp) => {
      if (dateRangeFilter === 'today') return sp.paymentDate.startsWith(todayStr);
      if (dateRangeFilter === '7days') return sp.paymentDate >= sevenDaysAgo.slice(0, 10);
      if (dateRangeFilter === 'month') return sp.paymentDate >= monthStart.slice(0, 10);
      return true;
    });
  }, [supplierPayments, dateRangeFilter, todayStr, sevenDaysAgo, monthStart]);

  // Invoiced sales (full value of issued bills)
  const totalInvoicedSalesNpr = filteredSales.reduce((sum, s) => sum + s.grandTotal, 0);

  // Actual cash collected from sales (excluding uncollected credit)
  const actualCashReceivedNpr = filteredSales.reduce((sum, s) => {
    if (s.paymentStatus === 'paid') return sum + s.grandTotal;
    return sum + (s.amountPaid || 0);
  }, 0);

  const totalExpensesNpr = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);

  // Supplier cash outflows in period
  const totalSupplierPaidInPeriodNpr = filteredSupplierPayments.reduce(
    (sum, sp) => sum + (sp.amount || 0),
    0
  );

  // Total outstanding accounts payable (A/P) to mills & suppliers
  const totalSupplierPayableNpr = (suppliers || []).reduce((sum, sup) => {
    const opening = Number(sup.openingBalanceNpr) || 0;
    const purchased = Number(sup.totalPurchasedNpr) || 0;
    const paid = Number(sup.totalPaidNpr) || 0;
    return sum + Math.max(0, opening + purchased - paid);
  }, 0);

  // Total customer advances unallocated
  const totalCustomerAdvancesNpr = (customerAdvances || []).reduce(
    (sum, adv) => sum + (adv.remainingAmount ?? (adv.amount - (adv.allocatedAmount || 0))),
    0
  );

  // Total outstanding customer accounts receivable (A/R)
  const totalCustomerReceivablesNpr = customers.reduce((sum, c) => {
    const cSales = sales.filter(
      (s) =>
        s.status === 'completed' &&
        (s.customerId === c.id ||
          (c.serialNumber && s.customerSerial === c.serialNumber) ||
          (s.customerName && s.customerName.toLowerCase() === c.name.toLowerCase()))
    );
    const inv = cSales.reduce((acc, s) => acc + s.grandTotal, 0);
    const paid = cSales.reduce((acc, s) => {
      if (s.paymentStatus === 'paid') return acc + s.grandTotal;
      return acc + (s.amountPaid || 0);
    }, 0);
    const opening = Number(c.openingBalanceNpr) || 0;
    const adv = (customerAdvances || [])
      .filter((a) => a.customerId === c.id || (c.serialNumber && a.customerSerial === c.serialNumber))
      .reduce((acc, a) => acc + (a.remainingAmount ?? (a.amount - (a.allocatedAmount || 0))), 0);
    return sum + Math.max(0, opening + inv - paid - adv);
  }, 0);

  // Total cost of goods sold (COGS)
  let totalCogsNpr = 0;
  filteredSales.forEach((s) => {
    s.items.forEach((item) => {
      totalCogsNpr += (item.purchaseCostAtSale || 0) * item.quantity;
    });
  });

  const estimatedGrossProfitNpr = totalInvoicedSalesNpr - totalCogsNpr;
  const grossProfitMarginPercent =
    totalInvoicedSalesNpr > 0 ? Math.round((estimatedGrossProfitNpr / totalInvoicedSalesNpr) * 100) : 0;
  const estimatedNetProfitNpr = estimatedGrossProfitNpr - totalExpensesNpr;

  // Inventory Totals
  const totalStockPieces = products.reduce((sum, p) => sum + p.totalStock, 0);
  const inventoryValuationCost = products.reduce(
    (sum, p) => sum + p.totalStock * p.purchaseCost,
    0
  );
  const inventoryValuationSelling = products.reduce(
    (sum, p) => sum + p.totalStock * p.sellingPrice,
    0
  );

  // Low stock variants list
  const lowStockVariants: Array<{
    productName: string;
    sku: string;
    size: string;
    color: string;
    stock: number;
    threshold: number;
  }> = [];

  products.forEach((p) => {
    p.variants.forEach((v) => {
      const threshold = v.lowStockAlert ?? settings.defaultLowStockThreshold;
      if (v.stock <= threshold) {
        lowStockVariants.push({
          productName: p.name,
          sku: v.sku,
          size: v.size,
          color: v.color,
          stock: v.stock,
          threshold,
        });
      }
    });
  });

  // Export Expenses to CSV
  const exportExpensesCsv = () => {
    const headers = ['Voucher No', 'Date', 'Category', 'Description', 'Amount (NPR)', 'Payment Method'];
    const rows = filteredExpenses.map((e) => [
      `"${e.voucherNumber || ''}"`,
      `"${e.date}"`,
      `"${e.category}"`,
      `"${e.description.replace(/"/g, '""')}"`,
      e.amount,
      `"${e.paymentMethod}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expense_report_${dateRangeFilter}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Export Purchases to CSV
  const exportPurchasesCsv = () => {
    const headers = ['Invoice / Consignment', 'Date', 'Supplier', 'Items Count', 'Total Cost (NPR)', 'Notes'];
    const rows = purchases.map((p) => [
      `"${p.purchaseNumber}"`,
      `"${p.purchaseDate}"`,
      `"${p.supplierName.replace(/"/g, '""')}"`,
      p.items.reduce((acc, it) => acc + it.quantity, 0),
      p.totalCost,
      `"${(p.notes || '').replace(/"/g, '""')}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `purchases_report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Export Customers to CSV
  const exportCustomersCsv = () => {
    const headers = ['Serial Code', 'Customer Name', 'Category', 'Short Code', 'Phone', 'Status', 'Registered Date'];
    const rows = customers.map((c) => [
      `"${c.serialNumber || ''}"`,
      `"${c.name.replace(/"/g, '""')}"`,
      `"${c.category}"`,
      `"${c.shortCode || ''}"`,
      `"${c.phone || ''}"`,
      `"${getCustomerLifecycleStatus(c).label}"`,
      `"${c.registrationDate || ''}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customers_report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header and Date Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#d8d1c2] pb-5">
        <div>
          <CompanyBrandMark
            logoUrl={settings.companyLogoUrl}
            companyName={settings.tradingName || settings.businessName}
            slogan={settings.slogan}
            variant="light"
            size="sm"
            className="mb-2"
          />
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Offline Local Business Intelligence</span>
            <span aria-hidden="true">·</span>
            <span>India · INR · GST</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#143f2c] mt-1">
            Reports & Profitability Dashboard
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Computed in real time from persistent IndexedDB records on this machine.
          </p>
        </div>

        {/* Date Filter Bar */}
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-semibold">
          {[
            { id: 'today', label: "Today's Sales" },
            { id: '7days', label: 'Last 7 Days' },
            { id: 'month', label: 'This Month' },
            { id: 'all', label: 'All Time' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setDateRangeFilter(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                dateRangeFilter === tab.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 6 Report Sub-Tabs */}
      <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-xl text-xs font-bold w-full overflow-x-auto shadow-2xs">
        {[
          { id: 'overview', label: 'Overview', icon: TrendingUp },
          { id: 'sales', label: `Sales Reports (${filteredSales.length})`, icon: Receipt },
          { id: 'expenses', label: `Expense Reports (${filteredExpenses.length})`, icon: Wallet },
          { id: 'purchases', label: `Purchase Reports (${purchases.length})`, icon: Truck },
          { id: 'customers', label: `Customer Reports (${customers.length})`, icon: Users },
          { id: 'inventory', label: `Inventory Reports (${products.length})`, icon: Package },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveReportTab(tab.id as any)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                activeReportTab === tab.id
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200/60'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4 text-slate-700" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. OVERVIEW TAB */}
      {activeReportTab === 'overview' && (
        <div className="space-y-6">
          {/* KPI Stat Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Invoiced Sales & Cash Collected */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
              <div className="flex justify-between items-start">
                <span className="text-xs font-medium text-slate-500 block">
                  Invoiced Sales ({dateRangeFilter})
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-mono">
                  {filteredSales.length} bills
                </span>
              </div>
              <span className="text-2xl font-bold font-mono text-slate-900 mt-2 block tabular-nums">
                {formatNpr(totalInvoicedSalesNpr)}
              </span>
              <div className="text-[11px] text-emerald-700 font-semibold mt-1">
                Cash Collected: <span className="font-mono">{formatNpr(actualCashReceivedNpr)}</span>
              </div>
              <span className="text-[10px] text-slate-400 mt-0.5 block">
                Excludes uncollected credit / partial dues
              </span>
            </div>

            {/* Estimated Gross Profit */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
              <div className="flex justify-between items-start">
                <span className="text-xs font-medium text-slate-500 block">
                  Estimated Gross Profit
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono">
                  ~{grossProfitMarginPercent}% margin
                </span>
              </div>
              <span className="text-2xl font-bold font-mono text-emerald-700 mt-2 block tabular-nums">
                {formatNpr(estimatedGrossProfitNpr)}
              </span>
              <span className="text-[10px] text-slate-400 mt-1 block">
                Invoiced revenue minus purchase cost of goods sold
              </span>
            </div>

            {/* Operating Expenses */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-medium text-slate-500 block">
                Operating Expenses ({dateRangeFilter})
              </span>
              <span className="text-2xl font-bold font-mono text-slate-900 mt-2 block tabular-nums">
                {formatNpr(totalExpensesNpr)}
              </span>
              <span className="text-[11px] text-slate-500 font-medium mt-1 block">
                {filteredExpenses.length} expense voucher(s) logged
              </span>
            </div>

            {/* Net Cash Profit */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-medium text-slate-500 block">Estimated Net Profit</span>
              <span
                className={`text-2xl font-bold font-mono mt-2 block tabular-nums ${
                  estimatedNetProfitNpr >= 0 ? 'text-slate-900' : 'text-rose-600'
                }`}
              >
                {formatNpr(estimatedNetProfitNpr)}
              </span>
              <span className="text-[10px] text-slate-400 mt-1 block">
                Gross profit minus all recorded operating expenses
              </span>
            </div>
          </div>

          {/* Working Capital & Credit Balances (Receivables & Payables) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Working Capital & Credit Ledger Balances</h3>
                <p className="text-xs text-slate-500">Live reconciliation of wholesale customer credit and supplier liabilities</p>
              </div>
              <span className="text-[11px] font-mono text-slate-400 bg-slate-50 px-2 py-1 rounded border border-slate-200">
                Authoritative Local Ledger
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
              <div className="bg-rose-50/70 p-3.5 rounded-xl border border-rose-200">
                <span className="text-[10px] font-bold text-rose-700 uppercase tracking-wider block">Customer Receivables (A/R)</span>
                <span className="text-lg font-bold font-mono text-rose-950 mt-1 block">
                  {formatNpr(totalCustomerReceivablesNpr)}
                </span>
                <span className="text-[10px] text-rose-600 mt-0.5 block">Net balance owed by buyers</span>
              </div>

              <div className="bg-blue-50/70 p-3.5 rounded-xl border border-blue-200">
                <span className="text-[10px] font-bold text-blue-700 uppercase tracking-wider block">Unallocated Customer Advances</span>
                <span className="text-lg font-bold font-mono text-blue-950 mt-1 block">
                  {formatNpr(totalCustomerAdvancesNpr)}
                </span>
                <span className="text-[10px] text-blue-600 mt-0.5 block">Deposits waiting invoice allocation</span>
              </div>

              <div className="bg-amber-50/70 p-3.5 rounded-xl border border-amber-200">
                <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider block">Supplier Payables (A/P)</span>
                <span className="text-lg font-bold font-mono text-amber-950 mt-1 block">
                  {formatNpr(totalSupplierPayableNpr)}
                </span>
                <span className="text-[10px] text-amber-700 mt-0.5 block">Total liability to garment mills</span>
              </div>

              <div className="bg-emerald-50/70 p-3.5 rounded-xl border border-emerald-200">
                <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider block">Supplier Outflows ({dateRangeFilter})</span>
                <span className="text-lg font-bold font-mono text-emerald-950 mt-1 block">
                  {formatNpr(totalSupplierPaidInPeriodNpr)}
                </span>
                <span className="text-[10px] text-emerald-600 mt-0.5 block">Disbursed to suppliers</span>
              </div>
            </div>
          </div>

          {/* Warehouse Valuation Breakdown */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Warehouse Valuation & Working Capital</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                <span className="text-xs text-slate-500">Total Garment Units</span>
                <span className="text-xl font-bold font-mono text-slate-900 block mt-1">
                  {totalStockPieces.toLocaleString()} pcs
                </span>
              </div>
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                <span className="text-xs text-slate-500">Stock Valuation at Purchase Cost</span>
                <span className="text-xl font-bold font-mono text-slate-900 block mt-1">
                  {formatNpr(inventoryValuationCost)}
                </span>
              </div>
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                <span className="text-xs text-slate-500">Stock Valuation at Retail Price</span>
                <span className="text-xl font-bold font-mono text-emerald-700 block mt-1">
                  {formatNpr(inventoryValuationSelling)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. SALES REPORTS TAB */}
      {activeReportTab === 'sales' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Cash Sales Breakdown & Invoices</h3>
              <p className="text-xs text-slate-500">Showing {filteredSales.length} invoices for {dateRangeFilter}</p>
            </div>
            <button
              onClick={exportSalesCsv}
              className="py-1.5 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              <span>Export Sales CSV</span>
            </button>
          </div>

          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-slate-500 text-[11px] font-semibold">
                <th className="pb-2">Invoice #</th>
                <th className="pb-2">Date & Time</th>
                <th className="pb-2">Customer Name</th>
                <th className="pb-2 text-right">Items</th>
                <th className="pb-2 text-right">Subtotal</th>
                <th className="pb-2 text-right">GST</th>
                <th className="pb-2 text-right">Grand Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSales.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="py-2.5 font-mono font-bold text-slate-900">{s.invoiceNumber}</td>
                  <td className="py-2.5 text-slate-600">{new Date(s.timestamp).toLocaleString('en-GB')}</td>
                  <td className="py-2.5 text-slate-800 font-medium">{s.customerName || 'Walk-in'}</td>
                  <td className="py-2.5 text-right font-mono">{s.items.reduce((acc, it) => acc + it.quantity, 0)}</td>
                  <td className="py-2.5 text-right font-mono">{formatNpr(s.subtotal)}</td>
                  <td className="py-2.5 text-right font-mono">{formatNpr(s.taxAmount)}</td>
                  <td className="py-2.5 text-right font-mono font-bold text-slate-900">{formatNpr(s.grandTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 3. EXPENSES REPORTS TAB */}
      {activeReportTab === 'expenses' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Operating Expenses Breakdown</h3>
              <p className="text-xs text-slate-500">Total: {formatNpr(totalExpensesNpr)} across {filteredExpenses.length} vouchers</p>
            </div>
            <button
              onClick={exportExpensesCsv}
              className="py-1.5 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              <span>Export Expenses CSV</span>
            </button>
          </div>

          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-slate-500 text-[11px] font-semibold">
                <th className="pb-2">Voucher #</th>
                <th className="pb-2">Date</th>
                <th className="pb-2">Category</th>
                <th className="pb-2">Description</th>
                <th className="pb-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredExpenses.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50">
                  <td className="py-2.5 font-mono font-bold text-slate-900">{e.voucherNumber || '—'}</td>
                  <td className="py-2.5 text-slate-600">{e.date}</td>
                  <td className="py-2.5 font-semibold text-slate-800">{e.category}</td>
                  <td className="py-2.5 text-slate-600 max-w-xs truncate">{e.description}</td>
                  <td className="py-2.5 text-right font-mono font-bold text-slate-900">{formatNpr(e.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 4. PURCHASE REPORTS TAB */}
      {activeReportTab === 'purchases' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Inbound Mill Purchases & Consignments</h3>
              <p className="text-xs text-slate-500">
                Purchases maintained in Inventory as primary source of truth ({purchases.length} consignments logged)
              </p>
            </div>
            <button
              onClick={exportPurchasesCsv}
              className="py-1.5 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              <span>Export Purchases CSV</span>
            </button>
          </div>

          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-slate-500 text-[11px] font-semibold">
                <th className="pb-2">Invoice / Consignment #</th>
                <th className="pb-2">Date</th>
                <th className="pb-2">Supplier</th>
                <th className="pb-2 text-right">Total Units</th>
                <th className="pb-2 text-right">Total Inbound Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchases.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="py-2.5 font-mono font-bold text-slate-900">{p.purchaseNumber}</td>
                  <td className="py-2.5 text-slate-600">{p.purchaseDate}</td>
                  <td className="py-2.5 text-slate-800 font-medium">{p.supplierName}</td>
                  <td className="py-2.5 text-right font-mono text-slate-700">
                    {p.items.reduce((acc, it) => acc + it.quantity, 0)} pcs
                  </td>
                  <td className="py-2.5 text-right font-mono font-bold text-slate-900">{formatNpr(p.totalCost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 5. CUSTOMER REPORTS TAB */}
      {activeReportTab === 'customers' && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#d8d1c2] pb-3">
            <div>
              <h3 className="text-sm font-bold text-[#143f2c]">Customer Accounts & Lifecycle Status</h3>
              <p className="text-xs text-slate-600">
                {customers.filter((c) => !c.isArchived).length} active/pending/rejected directory ·{' '}
                {customers.filter((c) => c.isArchived).length} archived · C:{' '}
                {customers.filter((c) => !c.isArchived && c.category === 'C').length} · B:{' '}
                {customers.filter((c) => !c.isArchived && c.category === 'B').length} · F:{' '}
                {customers.filter((c) => !c.isArchived && c.category === 'F').length}
              </p>
            </div>
            <button
              onClick={exportCustomersCsv}
              className="min-h-[40px] py-1.5 px-3 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-2xs shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-[#efebe0]" />
              <span>Export Customers CSV</span>
            </button>
          </div>

          {/* Lifecycle Status Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: 'ALL', label: 'All Directory' },
                { id: 'active', label: 'Active' },
                { id: 'pending', label: 'Pending Approval' },
                { id: 'suspended', label: 'Suspended' },
                { id: 'rejected', label: 'Rejected' },
                { id: 'archived', label: 'Archived' },
              ] as const
            ).map((pill) => {
              const count = customers.filter((c) => {
                const k = getCustomerLifecycleStatus(c).key;
                return pill.id === 'ALL' ? k !== 'archived' : k === pill.id;
              }).length;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setCustomerReportStatusFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                    customerReportStatusFilter === pill.id
                      ? 'bg-[#143f2c] text-white'
                      : 'bg-[#efebe0] text-[#143f2c] hover:bg-[#143f2c] hover:text-[#efebe0]'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span className="text-[10px] font-mono opacity-80">({count})</span>
                </button>
              );
            })}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#d8d1c2] text-[#143f2c] text-[11px] font-semibold">
                  <th className="pb-2">Serial Code</th>
                  <th className="pb-2">Customer Name</th>
                  <th className="pb-2">Category</th>
                  <th className="pb-2">Phone</th>
                  <th className="pb-2">Status</th>
                  <th className="pb-2 text-right">Lifetime Purchases</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredReportCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No customers found for the selected status filter.
                    </td>
                  </tr>
                ) : (
                  filteredReportCustomers.map((c) => {
                    const totalSpent = sales
                      .filter((s) => s.customerId === c.id || s.customerSerial === c.serialNumber)
                      .reduce((acc, s) => acc + s.grandTotal, 0);
                    const life = getCustomerLifecycleStatus(c);

                    return (
                      <tr key={c.id} className="hover:bg-[#efebe0]/30">
                        <td className="py-2.5 font-mono font-bold text-[#143f2c]">{c.serialNumber || '—'}</td>
                        <td className="py-2.5 text-[#26364A] font-medium">{c.name}</td>
                        <td className="py-2.5 font-bold">Category {c.category}</td>
                        <td className="py-2.5 font-mono text-slate-600">{c.phone || '—'}</td>
                        <td className="py-2.5">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${life.badgeClass}`}>
                            {life.label}
                          </span>
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold text-[#143f2c]">
                          {formatNpr(totalSpent)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. INVENTORY REPORTS TAB */}
      {activeReportTab === 'inventory' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Inventory Stock & Valuations</h3>
              <p className="text-xs text-slate-500">
                {products.length} products · {lowStockVariants.length} variants below threshold
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={exportInventoryCsv}
                className="py-1.5 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <Download className="w-3.5 h-3.5 text-amber-400" />
                <span>Export Variants Matrix CSV</span>
              </button>
              <button
                onClick={exportProductsCsv}
                className="py-1.5 px-3 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <span>Export Catalog CSV</span>
              </button>
            </div>
          </div>

          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-slate-500 text-[11px] font-semibold">
                <th className="pb-2">Product Name</th>
                <th className="pb-2">SKU</th>
                <th className="pb-2">Category</th>
                <th className="pb-2 text-right">Variants</th>
                <th className="pb-2 text-right">Total Stock</th>
                <th className="pb-2 text-right">Cost Price</th>
                <th className="pb-2 text-right">Selling Price</th>
                <th className="pb-2 text-right">Stock Valuation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="py-2.5 font-bold text-slate-900">{p.name}</td>
                  <td className="py-2.5 font-mono text-slate-600">{p.sku}</td>
                  <td className="py-2.5 text-slate-700">{p.category}</td>
                  <td className="py-2.5 text-right font-mono">{p.variants.length}</td>
                  <td className="py-2.5 text-right font-mono font-bold text-slate-900">{p.totalStock} pcs</td>
                  <td className="py-2.5 text-right font-mono text-slate-600">{formatNpr(p.purchaseCost)}</td>
                  <td className="py-2.5 text-right font-mono text-slate-900">{formatNpr(p.sellingPrice)}</td>
                  <td className="py-2.5 text-right font-mono font-bold text-slate-900">
                    {formatNpr(p.totalStock * p.sellingPrice)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
