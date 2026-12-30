/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { formatNpr } from '../../i18n';
import {
  CreditCard,
  Package,
  TrendingUp,
  AlertTriangle,
  Receipt,
  Truck,
  Plus,
  ArrowUpRight,
  Wallet,
  Clock,
  CheckCircle2,
  Users,
  KeyRound,
  ShieldCheck,
  Calendar,
  Filter,
  Eye,
  ShoppingBag,
  ExternalLink,
  Boxes,
  XCircle,
  Database,
  Search,
  Check,
  X,
  Layers,
  ArrowUpDown,
  RefreshCw,
  FileText,
  Phone,
  Building,
  AlertCircle,
  Scissors,
} from 'lucide-react';
import { WholesaleCustomer, CentralOrder, CashSale, CustomerCategory } from '../../db/indexedDb';

interface ExecutiveDashboardProps {
  onNavigate: (tab: string) => void;
  onOpenQuickAddCustomer?: () => void;
}

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({
  onNavigate,
}) => {
  const {
    sales,
    expenses,
    products,
    customers,
    serialUsers,
    centralOrders,
    settings,
    approveCustomer,
    rejectCustomer,
    suspendCustomer,
    reactivateCustomer,
    recordBillPayment,
  } = useClothingWholesale();

  // Exactly Two Main Dashboard Tabs as per PART 1
  const [activeMainTab, setActiveMainTab] = useState<'customers' | 'payments_gsm'>('customers');

  // Date Filter: 'today' | 'week' | 'month' | 'all'
  const [dateFilter, setDateFilter] = useState<'today' | 'week' | 'month' | 'all'>('month');

  // Customer Approval Action Feedback State
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isProcessingApproval, setIsProcessingApproval] = useState<string | null>(null);
  const [selectedCustomerDetails, setSelectedCustomerDetails] = useState<WholesaleCustomer | null>(null);

  // Tab 1 (Customers) Filters & Search
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerStatusFilter, setCustomerStatusFilter] = useState<string>('all');
  const [customerPage, setCustomerPage] = useState(1);
  const customersPerPage = 10;

  // Tab 2 (Payments & Balances) Filters & Payment Record Modal
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentTargetSale, setPaymentTargetSale] = useState<CashSale | null>(null);
  const [payAmountInput, setPayAmountInput] = useState<number>(0);
  const [payRefInput, setPayRefInput] = useState('');
  const [payMethodInput, setPayMethodInput] = useState('fonepay_qr');
  const [payNotesInput, setPayNotesInput] = useState('');
  const [payModalError, setPayModalError] = useState<string | null>(null);
  const [isSubmittingPay, setIsSubmittingPay] = useState(false);

  // In-app Customer Lifecycle Confirmation Modal (Replaces prompt/confirm)
  const [customerLifecycleModal, setCustomerLifecycleModal] = useState<{
    action: 'reject' | 'suspend';
    customer: WholesaleCustomer;
  } | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState(
    'Wholesale application did not meet trading eligibility criteria.'
  );

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

  // 1. Calculations from actual database records
  const filteredSalesForDateRange = useMemo(() => {
    return sales.filter((s) => {
      if (s.status !== 'completed') return false;
      if (dateFilter === 'today') return s.timestamp.slice(0, 10) === todayStr;
      if (dateFilter === 'week') return s.timestamp >= sevenDaysAgo;
      if (dateFilter === 'month') return s.timestamp >= monthStart;
      return true;
    });
  }, [sales, dateFilter, todayStr, sevenDaysAgo, monthStart]);

  const filteredSalesTotal = useMemo(
    () => filteredSalesForDateRange.reduce((acc, s) => acc + s.grandTotal, 0),
    [filteredSalesForDateRange]
  );

  // Collected Payments (strictly collected funds; unpaid invoices are never counted as collected)
  const totalCollectedPayments = useMemo(() => {
    return filteredSalesForDateRange.reduce((acc, s) => {
      if (s.paymentStatus === 'paid') return acc + s.grandTotal;
      return acc + (s.amountPaid || 0);
    }, 0);
  }, [filteredSalesForDateRange]);

  // Outstanding Customer Balances on Issued Invoices
  const totalOutstandingBalance = useMemo(() => {
    return filteredSalesForDateRange.reduce((acc, s) => {
      if (s.paymentStatus === 'paid') return acc;
      const paid = s.amountPaid || 0;
      return acc + Math.max(0, s.grandTotal - paid);
    }, 0);
  }, [filteredSalesForDateRange]);

  // Customer Approvals Queue (Pending registrations from Store Portal or Admin, excluding archived)
  const pendingApprovalCustomers = useMemo(() => {
    return customers.filter(
      (c) =>
        !c.isArchived &&
        (c.approvalStatus === 'pending' || (c.status === 'inactive' && c.approvalStatus !== 'rejected'))
    );
  }, [customers]);

  // Deduplicated Automatic Low-Stock Alerts (unique per product+variant; never duplicates)
  const lowStockAlerts = useMemo(() => {
    const defaultThreshold = settings.defaultLowStockThreshold || 10;
    const dedup = new Map<
      string,
      {
        key: string;
        productId: string;
        productName: string;
        sku: string;
        variantLabel: string;
        currentStock: number;
        minThreshold: number;
        status: 'out' | 'low';
      }
    >();

    for (const prod of products) {
      if (prod.isActive === false) continue;
      if (prod.variants && prod.variants.length > 0) {
        for (const v of prod.variants) {
          const minThreshold = v.lowStockAlert ?? defaultThreshold;
          const stock = Number(v.stock || 0);
          if (stock <= minThreshold) {
            const key = `${prod.id}::${v.id || `${v.size}-${v.color}`}`;
            if (!dedup.has(key)) {
              dedup.set(key, {
                key,
                productId: prod.id,
                productName: prod.name,
                sku: v.sku || prod.sku,
                variantLabel: `${v.size || 'Std'} / ${v.color || 'Std'}`,
                currentStock: stock,
                minThreshold,
                status: stock <= 0 ? 'out' : 'low',
              });
            }
          }
        }
      } else {
        const stock = Number(prod.totalStock || 0);
        if (stock <= defaultThreshold) {
          const key = `${prod.id}::default`;
          if (!dedup.has(key)) {
            dedup.set(key, {
              key,
              productId: prod.id,
              productName: prod.name,
              sku: prod.sku,
              variantLabel: 'Standard',
              currentStock: stock,
              minThreshold: defaultThreshold,
              status: stock <= 0 ? 'out' : 'low',
            });
          }
        }
      }
    }

    return Array.from(dedup.values()).sort((a, b) => a.currentStock - b.currentStock);
  }, [products, settings.defaultLowStockThreshold]);

  // Financial aggregates mapped per customer
  const customerFinancialMap = useMemo(() => {
    const map = new Map<
      string,
      {
        totalBilled: number;
        totalPaid: number;
        balanceDue: number;
        ordersCount: number;
        invoicesCount: number;
        lastOrderDate?: string;
      }
    >();

    customers.forEach((c) => {
      map.set(c.id, {
        totalBilled: 0,
        totalPaid: 0,
        balanceDue: 0,
        ordersCount: 0,
        invoicesCount: 0,
      });
    });

    sales.forEach((s) => {
      if (s.status !== 'completed') return;
      const cust = customers.find(
        (c) =>
          (s.customerId && c.id === s.customerId) ||
          (s.customerSerial && c.serialNumber?.toUpperCase() === s.customerSerial.toUpperCase())
      );
      if (cust) {
        const existing = map.get(cust.id) || {
          totalBilled: 0,
          totalPaid: 0,
          balanceDue: 0,
          ordersCount: 0,
          invoicesCount: 0,
        };
        const paid = s.paymentStatus === 'paid' ? s.grandTotal : s.amountPaid || 0;
        const due = Math.max(0, s.grandTotal - paid);

        map.set(cust.id, {
          ...existing,
          totalBilled: existing.totalBilled + s.grandTotal,
          totalPaid: existing.totalPaid + paid,
          balanceDue: existing.balanceDue + due,
          invoicesCount: existing.invoicesCount + 1,
        });
      }
    });

    centralOrders.forEach((o) => {
      const cust = customers.find(
        (c) =>
          (o.customerId && c.id === o.customerId) ||
          (o.userNumber && c.serialNumber?.toUpperCase() === o.userNumber.toUpperCase())
      );
      if (cust) {
        const existing = map.get(cust.id) || {
          totalBilled: 0,
          totalPaid: 0,
          balanceDue: 0,
          ordersCount: 0,
          invoicesCount: 0,
        };
        map.set(cust.id, {
          ...existing,
          ordersCount: existing.ordersCount + 1,
          lastOrderDate:
            !existing.lastOrderDate || o.submissionDate > existing.lastOrderDate
              ? o.submissionDate
              : existing.lastOrderDate,
        });
      }
    });

    return map;
  }, [customers, sales, centralOrders]);

  // Tab 1 Filtered Customers List
  const filteredCustomersList = useMemo(() => {
    return customers.filter((c) => {
      if (customerStatusFilter === 'archived') {
        if (!c.isArchived) return false;
      } else if (c.isArchived) {
        return false;
      } else if (customerStatusFilter === 'pending') {
        if (c.approvalStatus !== 'pending' && !(c.status === 'inactive' && c.approvalStatus !== 'rejected'))
          return false;
      } else if (customerStatusFilter === 'approved') {
        if (c.status !== 'active' || c.approvalStatus !== 'approved') return false;
      } else if (customerStatusFilter === 'rejected') {
        if (c.approvalStatus !== 'rejected') return false;
      } else if (customerStatusFilter === 'suspended') {
        if (c.status !== 'suspended') return false;
      }

      // Search query
      if (customerSearch.trim()) {
        const q = customerSearch.trim().toLowerCase();
        const matchesName = c.name?.toLowerCase().includes(q);
        const matchesBusiness = c.businessName?.toLowerCase().includes(q);
        const matchesSerial = c.serialNumber?.toLowerCase().includes(q);
        const matchesPhone = c.phone?.toLowerCase().includes(q);
        const matchesCity = c.city?.toLowerCase().includes(q);
        return matchesName || matchesBusiness || matchesSerial || matchesPhone || matchesCity;
      }
      return true;
    });
  }, [customers, customerStatusFilter, customerSearch]);

  const paginatedCustomers = useMemo(() => {
    const start = (customerPage - 1) * customersPerPage;
    return filteredCustomersList.slice(start, start + customersPerPage);
  }, [filteredCustomersList, customerPage]);

  const totalCustomerPages = Math.max(1, Math.ceil(filteredCustomersList.length / customersPerPage));

  // GSM Analysis from Products & Order Specifications
  const gsmAnalytics = useMemo(() => {
    // Categories: Lightweight (< 180 GSM), Midweight (180-260 GSM), Heavyweight (> 260 GSM), Polyfill/Specialty
    const gsmGroups: Record<
      string,
      { label: string; range: string; count: number; totalStock: number; sampleFabrics: string[] }
    > = {
      light: {
        label: 'Lightweight Knits & Cottons',
        range: '140 – 180 GSM',
        count: 0,
        totalStock: 0,
        sampleFabrics: ['100% Combed Compact Cotton, 160 GSM', 'Lawn Cotton', 'Voile'],
      },
      mid: {
        label: 'Midweight Piqué & Casuals',
        range: '190 – 260 GSM',
        count: 0,
        totalStock: 0,
        sampleFabrics: ['100% Combed Cotton Piqué, 220 GSM', 'Oxford Weave', 'Twill'],
      },
      heavy: {
        label: 'Heavyweight Winter Fleece',
        range: '280 – 420 GSM',
        count: 0,
        totalStock: 0,
        sampleFabrics: ['80% Organic Cotton / 20% Poly, 380 GSM Heavy Fleece', 'French Terry'],
      },
      poly: {
        label: 'Outerwear & Polyfill Liners',
        range: '150 – 220 GSM Polyfill',
        count: 0,
        totalStock: 0,
        sampleFabrics: ['Water-Repellent Micro-Poly Shell, 180 GSM Polyfill'],
      },
    };

    products.forEach((p) => {
      const desc = `${p.fabric || ''} ${p.name || ''}`.toLowerCase();
      if (desc.includes('380') || desc.includes('fleece') || desc.includes('heavy') || desc.includes('terry')) {
        gsmGroups.heavy.count += 1;
        gsmGroups.heavy.totalStock += p.totalStock;
      } else if (desc.includes('polyfill') || desc.includes('micro-poly') || desc.includes('jacket')) {
        gsmGroups.poly.count += 1;
        gsmGroups.poly.totalStock += p.totalStock;
      } else if (desc.includes('220') || desc.includes('piqué') || desc.includes('polo') || desc.includes('midweight')) {
        gsmGroups.mid.count += 1;
        gsmGroups.mid.totalStock += p.totalStock;
      } else {
        gsmGroups.light.count += 1;
        gsmGroups.light.totalStock += p.totalStock;
      }
    });

    return Object.values(gsmGroups);
  }, [products]);

  // Approval Handlers
  const handleApprove = async (customer: WholesaleCustomer, category?: CustomerCategory) => {
    setIsProcessingApproval(customer.id);
    try {
      const res = await approveCustomer(customer.id, category || customer.category);
      if (res.success) {
        setActionNotice({
          type: 'success',
          message: `Customer "${customer.name}" (${customer.serialNumber}) approved successfully as verified wholesale buyer!`,
        });
      } else {
        setActionNotice({ type: 'error', message: res.error || 'Failed to approve customer.' });
      }
    } catch (err: any) {
      setActionNotice({ type: 'error', message: err?.message || 'Error approving account.' });
    } finally {
      setIsProcessingApproval(null);
      setTimeout(() => setActionNotice(null), 4000);
    }
  };

  const handleReject = (customer: WholesaleCustomer) => {
    setRejectReasonInput('Wholesale application did not meet trading eligibility criteria.');
    setCustomerLifecycleModal({ action: 'reject', customer });
  };

  const handleSuspend = (customer: WholesaleCustomer) => {
    setCustomerLifecycleModal({ action: 'suspend', customer });
  };

  const executeConfirmedCustomerLifecycle = async () => {
    if (!customerLifecycleModal) return;
    const { action, customer } = customerLifecycleModal;
    setIsProcessingApproval(customer.id);
    try {
      if (action === 'reject') {
        const res = await rejectCustomer(
          customer.id,
          rejectReasonInput.trim() || 'Wholesale application rejected by administration.'
        );
        if (res.success) {
          setActionNotice({
            type: 'success',
            message: `Customer application for "${customer.name}" rejected and access restricted.`,
          });
          setCustomerLifecycleModal(null);
        } else {
          setActionNotice({ type: 'error', message: res.error || 'Failed to reject application.' });
        }
      } else {
        const res = await suspendCustomer(customer.id);
        if (res.success) {
          setActionNotice({
            type: 'success',
            message: `Customer "${customer.name}" has been suspended. Store login & checkout access revoked.`,
          });
          setCustomerLifecycleModal(null);
        } else {
          setActionNotice({ type: 'error', message: res.error || 'Failed to suspend account.' });
        }
      }
    } catch (err: any) {
      setActionNotice({ type: 'error', message: err?.message || 'Error updating customer status.' });
    } finally {
      setIsProcessingApproval(null);
      setTimeout(() => setActionNotice(null), 4000);
    }
  };

  const handleReactivate = async (customer: WholesaleCustomer) => {
    setIsProcessingApproval(customer.id);
    try {
      const res = await reactivateCustomer(customer.id);
      if (res.success) {
        setActionNotice({
          type: 'success',
          message: `Customer "${customer.name}" reactivated and restored to Approved wholesale status.`,
        });
      } else {
        setActionNotice({ type: 'error', message: res.error || 'Failed to reactivate account.' });
      }
    } catch (err: any) {
      setActionNotice({ type: 'error', message: err?.message || 'Error reactivating account.' });
    } finally {
      setIsProcessingApproval(null);
      setTimeout(() => setActionNotice(null), 4000);
    }
  };

  // Payment Recording Handler
  const handleOpenPaymentModal = (sale: CashSale) => {
    const alreadyPaid = sale.paymentStatus === 'paid' ? sale.grandTotal : sale.amountPaid || 0;
    const due = Math.max(0, sale.grandTotal - alreadyPaid);
    setPaymentTargetSale(sale);
    setPayAmountInput(due);
    setPayRefInput('');
    setPayMethodInput('fonepay_qr');
    setPayNotesInput('');
    setPayModalError(null);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayModalError(null);
    if (!paymentTargetSale) return;
    if (!payRefInput.trim()) {
      setPayModalError('Confirmed payment reference / transaction voucher ID is required.');
      return;
    }
    if (payAmountInput <= 0) {
      setPayModalError('Payment amount must be greater than zero.');
      return;
    }

    setIsSubmittingPay(true);
    try {
      const res = await recordBillPayment(paymentTargetSale.id, {
        amount: payAmountInput,
        paymentMethod: payMethodInput,
        reference: payRefInput.trim(),
        notes: payNotesInput.trim(),
        staffName: 'Admin Desk',
      });
      if (res.success) {
        setActionNotice({
          type: 'success',
          message: `Payment of ${formatNpr(payAmountInput)} recorded against Invoice #${paymentTargetSale.invoiceNumber}!`,
        });
        setPaymentTargetSale(null);
      } else {
        setPayModalError(res.error || 'Failed to record bill payment.');
      }
    } catch (err: any) {
      setPayModalError(err?.message || 'Error saving payment.');
    } finally {
      setIsSubmittingPay(false);
      setTimeout(() => setActionNotice(null), 4000);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Executive Top Bar with Date Range Filter */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Executive Business Operations</span>
            <span aria-hidden="true">·</span>
            <span>Real Database Records</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-[#143f2c] mt-0.5">
            {settings.businessName} Control Center
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {new Date().toLocaleDateString('en-GB', {
              weekday: 'long',
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })}{' '}
            · Complete synchronization between Store Portal buyer accounts and Admin approvals.
          </p>
        </div>

        {/* Date Filter Pills */}
        <div className="flex items-center gap-1.5 bg-[#efebe0] border border-[#d8d1c2] p-1 rounded-xl text-xs font-semibold">
          {[
            { id: 'today', label: 'Today' },
            { id: 'week', label: 'Last 7 Days' },
            { id: 'month', label: 'This Month' },
            { id: 'all', label: 'All Time' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setDateFilter(f.id as any)}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                dateFilter === f.id
                  ? 'bg-[#143f2c] text-[#efebe0] font-bold shadow-xs'
                  : 'text-[#143f2c]/80 hover:text-[#143f2c]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Global Action Feedback Notice */}
      {actionNotice && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-3 shadow-2xs transition-all ${
            actionNotice.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{actionNotice.message}</span>
          </div>
          <button
            onClick={() => setActionNotice(null)}
            className="text-slate-500 hover:text-slate-800 text-xs font-bold cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. Primary 4 Financial Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Invoiced Sales */}
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">
              Invoiced Sales ({dateFilter === 'today' ? 'Today' : dateFilter === 'month' ? 'MTD' : dateFilter === 'week' ? '7 Days' : 'All Time'})
            </span>
            <span className="p-1.5 rounded-lg bg-[#efebe0] text-[#143f2c]">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-black text-[#143f2c] mt-2 font-mono">
            {formatNpr(filteredSalesTotal)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
            <span>{filteredSalesForDateRange.length} invoice(s) issued</span>
            <span className="text-[#143f2c] font-semibold font-mono">Realized</span>
          </div>
        </div>

        {/* Card 2: Collected Cash Payments */}
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Realized Collections</span>
            <span className="p-1.5 rounded-lg bg-[#efebe0] text-[#143f2c]">
              <Receipt className="w-4 h-4" />
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-black text-[#143f2c] mt-2 font-mono">
            {formatNpr(totalCollectedPayments)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
            <span className="text-[#8a6d43] font-medium">Verified Receipts</span>
            <button
              onClick={() => setActiveMainTab('payments_gsm')}
              className="text-[#143f2c] hover:underline font-bold inline-flex items-center gap-0.5 cursor-pointer"
            >
              Balances &rarr;
            </button>
          </div>
        </div>

        {/* Card 3: Outstanding Customer Balances */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Outstanding Balances</span>
            <span className="p-1.5 rounded-lg bg-rose-50 text-rose-700">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-black text-rose-700 mt-2 font-mono">
            {formatNpr(totalOutstandingBalance)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
            <span className="text-rose-600 font-medium">Pending Settlement</span>
            <button
              onClick={() => setActiveMainTab('payments_gsm')}
              className="text-rose-700 hover:underline font-bold inline-flex items-center gap-0.5 cursor-pointer"
            >
              Ledger &rarr;
            </button>
          </div>
        </div>

        {/* Card 4: Customer Approvals Queue Status */}
        <div
          className={`border rounded-2xl p-4 shadow-2xs transition-all ${
            pendingApprovalCustomers.length > 0
              ? 'bg-amber-50/80 border-amber-300'
              : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Pending Customer Approvals</span>
            <span
              className={`p-1.5 rounded-lg ${
                pendingApprovalCustomers.length > 0
                  ? 'bg-amber-200/80 text-amber-900'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 mt-2 font-mono flex items-baseline gap-2">
            <span className={pendingApprovalCustomers.length > 0 ? 'text-amber-700' : 'text-slate-900'}>
              {pendingApprovalCustomers.length}
            </span>
            <span className="text-xs font-normal text-slate-500">registrations awaiting verification</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
            <span>{customers.length} total registered accounts</span>
            <button
              onClick={() => {
                setActiveMainTab('customers');
                setCustomerStatusFilter('pending');
              }}
              className="text-amber-800 hover:underline font-bold inline-flex items-center gap-0.5 cursor-pointer"
            >
              Review &rarr;
            </button>
          </div>
        </div>
      </div>

      {/* AUTOMATIC DEDUPLICATED LOW-STOCK ALERTS */}
      {lowStockAlerts.length > 0 && (
        <div className="bg-white border border-amber-300 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#143f2c] flex items-center gap-2">
                  <span>Low-Stock Alerts</span>
                  <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-950 font-mono text-[10px] font-bold">
                    {lowStockAlerts.length} Unique
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  Automatically detected items at or below minimum stock level (deduplicated per SKU/variant).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="px-3.5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-xs font-bold rounded-xl cursor-pointer transition-colors"
            >
              Open Inventory &rarr;
            </button>
          </div>
          <div className="overflow-x-auto border border-[#d8d1c2] rounded-xl">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#efebe0] text-[#143f2c] text-[10px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-2 px-3">Product</th>
                  <th className="py-2 px-3">SKU / Variant</th>
                  <th className="py-2 px-3 text-center">Current Stock</th>
                  <th className="py-2 px-3 text-center">Min Threshold</th>
                  <th className="py-2 px-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lowStockAlerts.slice(0, 8).map((alert) => (
                  <tr key={alert.key} className="hover:bg-[#efebe0]/40">
                    <td className="py-2 px-3 font-semibold text-[#143f2c]">{alert.productName}</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-600">
                      {alert.sku} · {alert.variantLabel}
                    </td>
                    <td className="py-2 px-3 text-center font-mono font-bold text-rose-700">
                      {alert.currentStock} pcs
                    </td>
                    <td className="py-2 px-3 text-center font-mono text-slate-600">
                      {alert.minThreshold} pcs
                    </td>
                    <td className="py-2 px-3 text-right">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          alert.status === 'out'
                            ? 'bg-rose-100 text-rose-800 border border-rose-200'
                            : 'bg-amber-100 text-amber-900 border border-amber-200'
                        }`}
                      >
                        {alert.status === 'out' ? 'Out of Stock' : 'Low Stock'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {lowStockAlerts.length > 8 && (
            <div className="text-[11px] text-slate-500 text-right">
              Showing 8 of {lowStockAlerts.length} low-stock variants — open Inventory to manage all.
            </div>
          )}
        </div>
      )}

      {/* PART 1A — DEDICATED CUSTOMER APPROVAL QUEUE (When there are pending registrations) */}
      {pendingApprovalCustomers.length > 0 && (
        <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent border border-amber-300/80 rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-200 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center font-bold">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span>Storefront Registration Approval Queue</span>
                  <span className="px-2 py-0.2 bg-amber-200 text-amber-900 rounded-full text-[10px] font-mono">
                    {pendingApprovalCustomers.length} Pending
                  </span>
                </h3>
                <p className="text-xs text-slate-600">
                  New wholesale buyer registrations from the Store Portal requiring verified tier assignment and approval before order placement.
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-amber-200 text-slate-600 font-bold uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 px-3">Serial / User #</th>
                  <th className="py-2.5 px-3">Customer / Retail Store</th>
                  <th className="py-2.5 px-3">Contact Phone</th>
                  <th className="py-2.5 px-3">Location</th>
                  <th className="py-2.5 px-3">Applied Tier</th>
                  <th className="py-2.5 px-3 text-right">Admin Verification Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-100">
                {pendingApprovalCustomers.map((cust) => (
                  <tr key={cust.id} className="hover:bg-amber-100/40 transition-colors">
                    <td className="py-3 px-3 font-mono font-bold text-slate-900">
                      {cust.serialNumber}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900">{cust.name}</div>
                      {cust.businessName && (
                        <div className="text-[11px] text-slate-600">{cust.businessName}</div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700">
                      {cust.phone || '—'}
                    </td>
                    <td className="py-3 px-3 text-slate-600">
                      {cust.city || cust.address || '—'}
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded font-mono font-bold text-[10px] bg-slate-900 text-amber-400">
                        Category {cust.category}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setSelectedCustomerDetails(cust)}
                          className="px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          View Details
                        </button>
                        <button
                          disabled={isProcessingApproval === cust.id}
                          onClick={() => handleReject(cust)}
                          className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 rounded-lg text-xs font-bold cursor-pointer"
                        >
                          Reject
                        </button>
                        <button
                          disabled={isProcessingApproval === cust.id}
                          onClick={() => handleApprove(cust)}
                          className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer shadow-2xs flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Approve Account</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PART 1B — EXACTLY TWO PROMINENT DASHBOARD TABS */}
      <div className="space-y-4">
        {/* Large Distinguishable Tab Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-1.5 bg-[#efebe0] rounded-2xl border border-[#d8d1c2] shadow-2xs">
          {/* Tab 1: Customers */}
          <button
            type="button"
            onClick={() => setActiveMainTab('customers')}
            className={`flex items-center justify-center gap-3 py-3.5 px-5 rounded-xl transition-all cursor-pointer ${
              activeMainTab === 'customers'
                ? 'bg-[#143f2c] text-white shadow-md'
                : 'text-[#26364A] hover:text-[#143f2c] hover:bg-white/70'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                activeMainTab === 'customers'
                  ? 'bg-[#c6a87b] text-[#143f2c] font-bold'
                  : 'bg-white text-[#143f2c]'
              }`}
            >
              <Users className="w-5 h-5" />
            </div>
            <div className="text-left">
              <div className="text-sm sm:text-base font-black leading-tight flex items-center gap-2">
                <span>Tab 1: Customers</span>
                <span
                  className={`px-2 py-0.2 rounded-full text-[10px] font-mono ${
                    activeMainTab === 'customers'
                      ? 'bg-white/20 text-[#efebe0]'
                      : 'bg-white text-[#143f2c]'
                  }`}
                >
                  {customers.filter((c) => !c.isArchived).length}
                </span>
              </div>
              <p
                className={`text-[11px] truncate mt-0.5 ${
                  activeMainTab === 'customers' ? 'text-[#efebe0]' : 'text-slate-600'
                }`}
              >
                Approval statuses, buyer profiles, contact details & account orders
              </p>
            </div>
          </button>

          {/* Tab 2: Payments, Balances & GSM */}
          <button
            type="button"
            onClick={() => setActiveMainTab('payments_gsm')}
            className={`flex items-center justify-center gap-3 py-3.5 px-5 rounded-xl transition-all cursor-pointer ${
              activeMainTab === 'payments_gsm'
                ? 'bg-[#143f2c] text-white shadow-md'
                : 'text-[#26364A] hover:text-[#143f2c] hover:bg-white/70'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                activeMainTab === 'payments_gsm'
                  ? 'bg-[#c6a87b] text-[#143f2c] font-bold'
                  : 'bg-white text-[#143f2c]'
              }`}
            >
              <Wallet className="w-5 h-5" />
            </div>
            <div className="text-left">
              <div className="text-sm sm:text-base font-black leading-tight flex items-center gap-2">
                <span>Tab 2: Payments, Balances & GSM</span>
                <span
                  className={`px-2 py-0.2 rounded-full text-[10px] font-mono ${
                    activeMainTab === 'payments_gsm'
                      ? 'bg-white/20 text-[#efebe0]'
                      : 'bg-white text-[#143f2c]'
                  }`}
                >
                  {formatNpr(totalOutstandingBalance)}
                </span>
              </div>
              <p
                className={`text-[11px] truncate mt-0.5 ${
                  activeMainTab === 'payments_gsm' ? 'text-[#efebe0]' : 'text-slate-600'
                }`}
              >
                Payment vouchers, balances, partial receipts & textile GSM density tracking
              </p>
            </div>
          </button>
        </div>

        {/* TAB 1 CONTENT: CUSTOMERS */}
        {activeMainTab === 'customers' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
            {/* Filter and Search Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={customerSearch}
                  onChange={(e) => {
                    setCustomerSearch(e.target.value);
                    setCustomerPage(1);
                  }}
                  placeholder="Search by customer name, serial (e.g. C-0001), phone, or city..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>

              {/* Status Filters */}
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-thin">
                {[
                  {
                    id: 'all',
                    label: 'All Active Directory',
                    count: customers.filter((c) => !c.isArchived).length,
                  },
                  { id: 'pending', label: 'Pending Approval', count: pendingApprovalCustomers.length },
                  {
                    id: 'approved',
                    label: 'Approved',
                    count: customers.filter(
                      (c) => !c.isArchived && c.status === 'active' && c.approvalStatus === 'approved'
                    ).length,
                  },
                  {
                    id: 'suspended',
                    label: 'Suspended',
                    count: customers.filter((c) => !c.isArchived && c.status === 'suspended').length,
                  },
                  {
                    id: 'rejected',
                    label: 'Rejected',
                    count: customers.filter((c) => !c.isArchived && c.approvalStatus === 'rejected').length,
                  },
                  {
                    id: 'archived',
                    label: 'Archived',
                    count: customers.filter((c) => Boolean(c.isArchived)).length,
                  },
                ].map((pill) => (
                  <button
                    key={pill.id}
                    onClick={() => {
                      setCustomerStatusFilter(pill.id);
                      setCustomerPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                      customerStatusFilter === pill.id
                        ? 'bg-[#143f2c] text-white shadow-2xs'
                        : 'bg-[#efebe0] text-[#143f2c] hover:bg-[#143f2c] hover:text-[#efebe0]'
                    }`}
                  >
                    <span>{pill.label}</span>
                    <span className="text-[10px] font-mono opacity-80">({pill.count})</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Customers Table */}
            <div className="overflow-x-auto border border-slate-100 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-3.5">Serial / Code</th>
                    <th className="py-3 px-3.5">Customer & Trading Name</th>
                    <th className="py-3 px-3.5">Contact & City</th>
                    <th className="py-3 px-3.5">Tier / Allowance</th>
                    <th className="py-3 px-3.5">Account Status</th>
                    <th className="py-3 px-3.5 text-right">Invoiced / Bal Due</th>
                    <th className="py-3 px-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        No customer accounts match your current search and filters.
                      </td>
                    </tr>
                  ) : (
                    paginatedCustomers.map((cust) => {
                      const fin = customerFinancialMap.get(cust.id) || {
                        totalBilled: 0,
                        totalPaid: 0,
                        balanceDue: 0,
                        ordersCount: 0,
                        invoicesCount: 0,
                      };

                      return (
                        <tr key={cust.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-3.5">
                            <span className="font-mono font-bold text-slate-900 block">
                              {cust.serialNumber}
                            </span>
                            {cust.fourDigitCode && (
                              <span className="text-[10px] text-slate-400 font-mono block">
                                PIN: {cust.fourDigitCode}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3.5">
                            <div className="font-bold text-slate-900">{cust.name}</div>
                            {cust.businessName && (
                              <div className="text-[11px] text-slate-500">{cust.businessName}</div>
                            )}
                          </td>
                          <td className="py-3 px-3.5">
                            <div className="font-mono text-slate-700">{cust.phone || '—'}</div>
                            <div className="text-[11px] text-slate-500">
                              {cust.city || '—'}
                            </div>
                          </td>
                          <td className="py-3 px-3.5">
                            <span className="px-2 py-0.5 rounded font-mono font-bold text-[10px] bg-slate-100 text-slate-800 border border-slate-200">
                              Tier {cust.category}
                            </span>
                          </td>
                          <td className="py-3 px-3.5">
                            {cust.isArchived ? (
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300 text-[10px] font-bold">
                                Archived
                              </span>
                            ) : cust.approvalStatus === 'pending' || (cust.status === 'inactive' && cust.approvalStatus !== 'rejected') ? (
                              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                Pending Approval
                              </span>
                            ) : cust.status === 'suspended' ? (
                              <span className="px-2 py-0.5 rounded bg-orange-50 text-orange-800 border border-orange-200 text-[10px] font-bold">
                                Suspended
                              </span>
                            ) : cust.approvalStatus === 'rejected' ? (
                              <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 text-[10px] font-bold">
                                Rejected
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold flex items-center gap-1 w-fit">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Approved</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3.5 text-right font-mono">
                            <div className="font-bold text-slate-900">{formatNpr(fin.totalBilled)}</div>
                            <div
                              className={`text-[11px] ${
                                fin.balanceDue > 0 ? 'text-rose-600 font-bold' : 'text-slate-400'
                              }`}
                            >
                              Due: {formatNpr(fin.balanceDue)}
                            </div>
                          </td>
                          <td className="py-3 px-3.5 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => setSelectedCustomerDetails(cust)}
                                className="px-2.5 py-1 bg-white hover:bg-[#efebe0] text-[#143f2c] border border-[#d8d1c2] rounded-lg text-xs font-semibold cursor-pointer"
                              >
                                Profile
                              </button>
                              {cust.approvalStatus === 'pending' || cust.approvalStatus === 'rejected' ? (
                                <button
                                  disabled={isProcessingApproval === cust.id}
                                  onClick={() => handleApprove(cust)}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                  Approve
                                </button>
                              ) : cust.status === 'suspended' ? (
                                <button
                                  disabled={isProcessingApproval === cust.id}
                                  onClick={() => handleReactivate(cust)}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                  Reactivate
                                </button>
                              ) : !cust.isArchived ? (
                                <button
                                  disabled={isProcessingApproval === cust.id}
                                  onClick={() => handleSuspend(cust)}
                                  className="px-2 py-1 text-orange-700 hover:text-rose-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                                  title="Suspend account"
                                >
                                  Suspend
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalCustomerPages > 1 && (
              <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
                <span>
                  Showing {(customerPage - 1) * customersPerPage + 1} to{' '}
                  {Math.min(customerPage * customersPerPage, filteredCustomersList.length)} of{' '}
                  {filteredCustomersList.length} customers
                </span>
                <div className="flex items-center gap-1">
                  <button
                    disabled={customerPage === 1}
                    onClick={() => setCustomerPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 border border-slate-200 rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <span className="px-2 font-mono font-bold text-slate-800">
                    {customerPage} / {totalCustomerPages}
                  </span>
                  <button
                    disabled={customerPage === totalCustomerPages}
                    onClick={() => setCustomerPage((p) => Math.min(totalCustomerPages, p + 1))}
                    className="px-2.5 py-1 border border-slate-200 rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2 CONTENT: PAYMENTS, BALANCES & GSM */}
        {activeMainTab === 'payments_gsm' && (
          <div className="space-y-6">
            {/* Top Row: GSM Textile & Fabric Density Analytics */}
            <div className="bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-2xl p-5 shadow-md border border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-700/80 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-400 text-slate-950 flex items-center justify-center font-bold">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <span>GSM Fabric Density & Textile Weight Management</span>
                      <span className="px-2 py-0.2 bg-amber-400/20 text-amber-300 rounded-full text-[10px] font-mono border border-amber-400/30">
                        Nepal & Regional Mills
                      </span>
                    </h3>
                    <p className="text-xs text-slate-300">
                      Authoritative tracking of garment inventory, customer orders, and receivables categorized by textile GSM specification.
                    </p>
                  </div>
                </div>
              </div>

              {/* 4 GSM Category Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {gsmAnalytics.map((gsm, idx) => (
                  <div
                    key={`gsm-${idx}`}
                    className="bg-slate-800/80 border border-slate-700 rounded-xl p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                        {gsm.range}
                      </span>
                      <span className="px-1.5 py-0.2 bg-slate-700 text-slate-300 text-[10px] font-mono rounded">
                        {gsm.count} styles
                      </span>
                    </div>
                    <div className="text-sm font-bold text-white leading-tight">
                      {gsm.label}
                    </div>
                    <div className="text-xs text-slate-400 flex items-baseline justify-between pt-1 border-t border-slate-700/60 font-mono">
                      <span>In Stock:</span>
                      <strong className="text-white">{gsm.totalStock.toLocaleString()} pcs</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Customer Balances & Payment Records Table */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-emerald-600" />
                    <span>Customer Invoices & Payment Settlement Records</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Realized payments, partial receipts, and unpaid receivables with confirmed transaction vouchers.
                  </p>
                </div>

                <div className="relative max-w-xs w-full">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={paymentSearch}
                    onChange={(e) => setPaymentSearch(e.target.value)}
                    placeholder="Search invoice #, customer..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              {/* Invoices List */}
              <div className="overflow-x-auto border border-slate-100 rounded-xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px] tracking-wider">
                      <th className="py-2.5 px-3">Invoice # / Date</th>
                      <th className="py-2.5 px-3">Customer / Serial</th>
                      <th className="py-2.5 px-3">Grand Total</th>
                      <th className="py-2.5 px-3">Paid Amount</th>
                      <th className="py-2.5 px-3">Balance Due</th>
                      <th className="py-2.5 px-3">Payment Status</th>
                      <th className="py-2.5 px-3">Payment Ref / Voucher</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {sales.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-10 text-center text-slate-400 font-sans">
                          No sales or invoice records found in database.
                        </td>
                      </tr>
                    ) : (
                      sales
                        .filter((s) => {
                          if (!paymentSearch.trim()) return true;
                          const q = paymentSearch.trim().toLowerCase();
                          return (
                            s.invoiceNumber?.toLowerCase().includes(q) ||
                            s.customerName?.toLowerCase().includes(q) ||
                            s.customerSerial?.toLowerCase().includes(q) ||
                            s.paymentReference?.toLowerCase().includes(q)
                          );
                        })
                        .slice(0, 15)
                        .map((sale) => {
                          const alreadyPaid =
                            sale.paymentStatus === 'paid' ? sale.grandTotal : sale.amountPaid || 0;
                          const due = Math.max(0, sale.grandTotal - alreadyPaid);

                          return (
                            <tr key={sale.id} className="hover:bg-slate-50 transition-colors">
                              <td className="py-2.5 px-3">
                                <span className="font-bold text-slate-900 block">{sale.invoiceNumber}</span>
                                <span className="text-[10px] text-slate-400 block">
                                  {new Date(sale.timestamp).toLocaleDateString()}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 font-sans">
                                <span className="font-bold text-slate-900 block truncate max-w-[150px]">
                                  {sale.customerName || 'Walk-in Cash Buyer'}
                                </span>
                                {sale.customerSerial && (
                                  <span className="text-[10px] font-mono text-slate-500 block">
                                    {sale.customerSerial}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-bold text-slate-900">
                                {formatNpr(sale.grandTotal)}
                              </td>
                              <td className="py-2.5 px-3 text-emerald-700 font-bold">
                                {formatNpr(alreadyPaid)}
                              </td>
                              <td
                                className={`py-2.5 px-3 font-bold ${
                                  due > 0 ? 'text-rose-600' : 'text-slate-400'
                                }`}
                              >
                                {formatNpr(due)}
                              </td>
                              <td className="py-2.5 px-3 font-sans">
                                {sale.paymentStatus === 'paid' ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    Paid in Full
                                  </span>
                                ) : sale.paymentStatus === 'partial' ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                    Partial Paid
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                    Unpaid
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                {sale.paymentReference ? (
                                  <span className="text-slate-700 font-mono text-[11px] block truncate max-w-[140px]">
                                    {sale.paymentReference}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-[10px]">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-sans">
                                {due > 0 ? (
                                  <button
                                    onClick={() => handleOpenPaymentModal(sale)}
                                    className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold cursor-pointer"
                                  >
                                    Record Payment
                                  </button>
                                ) : (
                                  <span className="text-emerald-700 text-xs font-semibold">Settled</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: Customer Profile & Order History Drawer */}
      {selectedCustomerDetails && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-5 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider font-mono">
                  {selectedCustomerDetails.serialNumber}
                </span>
                <h3 className="text-lg font-black text-slate-900 mt-0.5">
                  {selectedCustomerDetails.name}
                </h3>
              </div>
              <button
                onClick={() => setSelectedCustomerDetails(null)}
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl">
                <span className="text-slate-400 block text-[10px] uppercase font-bold">Category Tier</span>
                <strong className="text-slate-900 text-sm">Tier {selectedCustomerDetails.category}</strong>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl">
                <span className="text-slate-400 block text-[10px] uppercase font-bold">Phone</span>
                <strong className="text-slate-900 text-sm font-mono">{selectedCustomerDetails.phone || '—'}</strong>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl">
                <span className="text-slate-400 block text-[10px] uppercase font-bold">City / Location</span>
                <strong className="text-slate-900 text-sm">{selectedCustomerDetails.city || 'Kathmandu'}</strong>
              </div>
            </div>

            {/* Financial Overview */}
            {(() => {
              const fin = customerFinancialMap.get(selectedCustomerDetails.id) || {
                totalBilled: 0,
                totalPaid: 0,
                balanceDue: 0,
                ordersCount: 0,
                invoicesCount: 0,
              };
              return (
                <div className="p-4 bg-slate-900 text-white rounded-xl space-y-2">
                  <div className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                    Authoritative Financial Summary
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-xs font-mono pt-1">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Total Billed</span>
                      <strong className="text-base text-white">{formatNpr(fin.totalBilled)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Total Paid</span>
                      <strong className="text-base text-emerald-400">{formatNpr(fin.totalPaid)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Balance Due</span>
                      <strong className="text-base text-rose-400">{formatNpr(fin.balanceDue)}</strong>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Quick Actions */}
            <div className="flex items-center justify-between pt-2 border-t border-[#d8d1c2]">
              <div className="flex flex-wrap items-center gap-2">
                {selectedCustomerDetails.approvalStatus === 'pending' ||
                selectedCustomerDetails.approvalStatus === 'rejected' ? (
                  <button
                    disabled={isProcessingApproval === selectedCustomerDetails.id}
                    onClick={() => {
                      handleApprove(selectedCustomerDetails);
                      setSelectedCustomerDetails(null);
                    }}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Approve Customer
                  </button>
                ) : selectedCustomerDetails.status === 'suspended' ? (
                  <button
                    disabled={isProcessingApproval === selectedCustomerDetails.id}
                    onClick={() => {
                      handleReactivate(selectedCustomerDetails);
                      setSelectedCustomerDetails(null);
                    }}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Reactivate Account
                  </button>
                ) : (
                  <button
                    disabled={isProcessingApproval === selectedCustomerDetails.id}
                    onClick={() => {
                      const target = selectedCustomerDetails;
                      setSelectedCustomerDetails(null);
                      handleSuspend(target);
                    }}
                    className="px-4 py-2 bg-rose-50 text-rose-800 hover:bg-rose-100 border border-rose-200 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Suspend Access
                  </button>
                )}
              </div>
              <button
                onClick={() => setSelectedCustomerDetails(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Record Bill Payment */}
      {paymentTargetSale && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider font-mono">
                  Settle Invoice #{paymentTargetSale.invoiceNumber}
                </span>
                <h3 className="text-base font-bold text-slate-900">Record Confirmed Payment</h3>
              </div>
              <button
                onClick={() => setPaymentTargetSale(null)}
                className="p-1 text-slate-400 hover:text-slate-800 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePayment} className="space-y-3.5 text-xs">
              {payModalError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{payModalError}</span>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Payment Amount (NPR) *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={paymentTargetSale.grandTotal}
                  value={payAmountInput}
                  onChange={(e) => setPayAmountInput(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl font-mono text-slate-900 focus:ring-2 focus:ring-[#143f2c] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Payment Method *
                </label>
                <select
                  value={payMethodInput}
                  onChange={(e) => setPayMethodInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-[#143f2c] focus:outline-none"
                >
                  <option value="fonepay_qr">Fonepay QR (Confirmed Scan)</option>
                  <option value="bank_transfer">Bank Transfer / ConnectIPS</option>
                  <option value="cash">Counter Cash Receipt</option>
                  <option value="cheque">Bank Cheque Voucher</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Payment Reference / Voucher ID *
                </label>
                <input
                  type="text"
                  required
                  value={payRefInput}
                  onChange={(e) => setPayRefInput(e.target.value)}
                  placeholder="e.g. FONEPAY-982312 or CIPS-004812"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-[#143f2c] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Settlement Notes
                </label>
                <input
                  type="text"
                  value={payNotesInput}
                  onChange={(e) => setPayNotesInput(e.target.value)}
                  placeholder="e.g. Received partial 50% advance for festive consignment"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#143f2c] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPaymentTargetSale(null)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPay}
                  className="px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white rounded-xl text-xs font-bold cursor-pointer shadow-xs disabled:opacity-50"
                >
                  {isSubmittingPay ? 'Recording...' : 'Confirm & Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: In-App Reject / Suspend Confirmation (Replaces window.prompt/window.confirm) */}
      {customerLifecycleModal && (
        <div className="fixed inset-0 z-[60] bg-[#143f2c]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-[#d8d1c2]">
            <div className="flex items-start justify-between border-b border-[#d8d1c2] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#143f2c]">
                  {customerLifecycleModal.action === 'reject'
                    ? 'Reject Customer Registration'
                    : 'Suspend Customer Account'}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {customerLifecycleModal.customer.name} ({customerLifecycleModal.customer.serialNumber || '—'})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomerLifecycleModal(null)}
                className="p-1 text-slate-400 hover:text-slate-800 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {customerLifecycleModal.action === 'reject' ? (
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  Rejection Reason (Recorded in Audit Log)
                </label>
                <input
                  type="text"
                  value={rejectReasonInput}
                  onChange={(e) => setRejectReasonInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#d8d1c2] rounded-xl text-slate-900 focus:ring-2 focus:ring-[#143f2c] focus:outline-none"
                />
              </div>
            ) : (
              <p className="text-xs text-slate-600">
                Suspending this account immediately revokes Store Portal sign-in and checkout access without deleting any ledger history. You can reactivate it at any time.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#d8d1c2]">
              <button
                type="button"
                onClick={() => setCustomerLifecycleModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessingApproval === customerLifecycleModal.customer.id}
                onClick={executeConfirmedCustomerLifecycle}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer disabled:opacity-50 ${
                  customerLifecycleModal.action === 'reject'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-orange-600 hover:bg-orange-700'
                }`}
              >
                {isProcessingApproval === customerLifecycleModal.customer.id
                  ? 'Updating...'
                  : customerLifecycleModal.action === 'reject'
                  ? 'Confirm Rejection'
                  : 'Confirm Suspend'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
