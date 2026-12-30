/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { WholesaleCustomer, CashSale, CentralOrder, CustomerAdvanceRecord, formatSerialNumber } from '../../db/indexedDb';
import { formatNpr } from '../../i18n';
import {
  Search,
  User,
  ShieldCheck,
  CreditCard,
  Receipt,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Printer,
  X,
  Plus,
  Eye,
  Building,
  Phone,
  Calendar,
  DollarSign,
  FileText,
  Lock,
  Wallet,
} from 'lucide-react';

export const CustomerSerialLedger: React.FC = () => {
  const {
    customers,
    sales,
    centralOrders,
    customerAdvances,
    settings,
    recordBillPayment,
    recordCustomerAdvance,
    allocateCustomerAdvance,
  } = useClothingWholesale();

  // Search by Serial Number, Customer Name, or Phone
  const [searchSerial, setSearchSerial] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<WholesaleCustomer | null>(() => {
    return customers.length > 0 ? customers[0] : null;
  });

  // Active view tab inside customer ledger: 'invoices' | 'advances' | 'orders' | 'statement'
  const [activeLedgerTab, setActiveLedgerTab] = useState<'invoices' | 'advances' | 'orders' | 'statement'>('invoices');

  // Payment Recording Modal State
  const [paymentTargetSale, setPaymentTargetSale] = useState<CashSale | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<'cash' | 'fonepay_qr' | 'bank_transfer' | 'cheque'>('fonepay_qr');
  const [payReference, setPayReference] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payStaffName, setPayStaffName] = useState('Admin Desk');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const [paymentSuccessNotice, setPaymentSuccessNotice] = useState<string | null>(null);

  // Advance Deposit Recording Modal State
  const [showAdvanceModal, setShowAdvanceModal] = useState(false);
  const [advanceAmount, setAdvanceAmount] = useState<number>(0);
  const [advanceMethod, setAdvanceMethod] = useState<'fonepay_qr' | 'bank_transfer' | 'cash' | 'cheque'>('bank_transfer');
  const [advanceReference, setAdvanceReference] = useState('');
  const [advanceNotes, setAdvanceNotes] = useState('');
  const [advanceStaff, setAdvanceStaff] = useState('Admin Desk');
  const [isSubmittingAdvance, setIsSubmittingAdvance] = useState(false);
  const [advanceSuccessMsg, setAdvanceSuccessMsg] = useState<string | null>(null);
  const [advanceErrorMsg, setAdvanceErrorMsg] = useState<string | null>(null);

  // Allocate Advance Modal State
  const [invoiceToAllocate, setInvoiceToAllocate] = useState<CashSale | null>(null);
  const [selectedAdvanceId, setSelectedAdvanceId] = useState<string>('');
  const [allocationAmount, setAllocationAmount] = useState<number>(0);
  const [isSubmittingAllocation, setIsSubmittingAllocation] = useState(false);
  const [allocationErrorMsg, setAllocationErrorMsg] = useState<string | null>(null);
  const [ledgerActionNotice, setLedgerActionNotice] = useState<string | null>(null);

  // Statement Print Modal State
  const [showStatementModal, setShowStatementModal] = useState(false);

  // Printable Invoice Modal State
  const [printableSale, setPrintableSale] = useState<CashSale | null>(null);

  // Filtered customer list for quick selection
  const matchingCustomers = useMemo(() => {
    if (!searchSerial.trim()) return customers;
    const q = searchSerial.toLowerCase().trim();
    return customers.filter(
      (c) =>
        (c.serialNumber && c.serialNumber.toLowerCase().includes(q)) ||
        c.name.toLowerCase().includes(q) ||
        (c.businessName && c.businessName.toLowerCase().includes(q)) ||
        (c.phone && c.phone.includes(q))
    );
  }, [customers, searchSerial]);

  // Keep selectedCustomer synced with latest state
  const activeCustomer = useMemo(() => {
    if (!selectedCustomer) return null;
    return customers.find((c) => c.id === selectedCustomer.id) || selectedCustomer;
  }, [customers, selectedCustomer]);

  // Invoices & Sales linked to active customer
  const customerInvoices = useMemo(() => {
    if (!activeCustomer) return [];
    const custId = activeCustomer.id;
    const custSerial = activeCustomer.serialNumber ? activeCustomer.serialNumber.toUpperCase() : '';
    const custName = activeCustomer.name.toLowerCase().trim();

    return sales.filter((s) => {
      if (s.customerId && s.customerId === custId) return true;
      if (s.customerSerial && custSerial && s.customerSerial.toUpperCase() === custSerial) return true;
      if (s.customerName && s.customerName.toLowerCase().includes(custName)) return true;
      return false;
    });
  }, [sales, activeCustomer]);

  // Orders linked to active customer
  const customerOrders = useMemo(() => {
    if (!activeCustomer) return [];
    const custId = activeCustomer.id;
    const custSerial = activeCustomer.serialNumber ? activeCustomer.serialNumber.toUpperCase() : '';

    return centralOrders.filter((o) => {
      if (o.customerId && o.customerId === custId) return true;
      if (o.userNumber && custSerial && o.userNumber.toUpperCase() === custSerial) return true;
      return false;
    });
  }, [centralOrders, activeCustomer]);

  // Financial summary calculations
  const customerOpeningBalNpr = Number(activeCustomer?.openingBalanceNpr) || 0;

  // Active customer's unallocated advances
  const customerAdvancesList = useMemo(() => {
    if (!activeCustomer) return [];
    const custId = activeCustomer.id;
    const custSerial = activeCustomer.serialNumber ? activeCustomer.serialNumber.toUpperCase() : '';
    return customerAdvances.filter(
      (adv) =>
        adv.customerId === custId ||
        (custSerial && adv.customerSerial?.toUpperCase() === custSerial)
    );
  }, [customerAdvances, activeCustomer]);

  const totalUnallocatedAdvanceNpr = useMemo(() => {
    return customerAdvancesList
      .filter((adv) => adv.status !== 'refunded')
      .reduce((sum, adv) => sum + (Number(adv.remainingAmount) || 0), 0);
  }, [customerAdvancesList]);

  const totalInvoicedNpr = useMemo(() => {
    return customerInvoices.reduce((sum, inv) => sum + (inv.status === 'completed' ? inv.grandTotal : 0), 0);
  }, [customerInvoices]);

  const totalPaidNpr = useMemo(() => {
    return customerInvoices.reduce((sum, inv) => {
      if (inv.status !== 'completed') return sum;
      if (inv.paymentStatus === 'paid') return sum + inv.grandTotal;
      return sum + (inv.amountPaid || 0);
    }, 0);
  }, [customerInvoices]);

  const totalOutstandingNpr = Math.max(0, customerOpeningBalNpr + totalInvoicedNpr - totalPaidNpr);
  const netAccountBalanceNpr = customerOpeningBalNpr + totalInvoicedNpr - totalPaidNpr - totalUnallocatedAdvanceNpr;

  // Category spending limit
  const categoryLimit = useMemo(() => {
    if (!activeCustomer) return 200000;
    const cat = activeCustomer.category;
    if (activeCustomer.categoryLimitNpr) return activeCustomer.categoryLimitNpr;
    if (settings.cbfAmounts && settings.cbfAmounts[cat] !== undefined && settings.cbfAmounts[cat] !== null) {
      return settings.cbfAmounts[cat]!;
    }
    const defaultLimits = { C: 200000, B: 75000, F: 35000 };
    return defaultLimits[cat] || 200000;
  }, [activeCustomer, settings]);

  const remainingCategoryAllowance = Math.max(0, categoryLimit - totalOutstandingNpr);

  // Chronological Customer Account Statement
  const customerRunningStatement = useMemo(() => {
    if (!activeCustomer) return { rows: [], openingBalance: 0, totalDebits: 0, totalCredits: 0, closingBalance: 0 };
    const opening = Number(activeCustomer.openingBalanceNpr) || 0;
    const rows: Array<{
      date: string;
      type: 'Opening' | 'Invoice' | 'Payment' | 'Advance Deposit';
      ref: string;
      description: string;
      debit: number;
      credit: number;
      runningBalance: number;
    }> = [];

    let currentBalance = opening;
    rows.push({
      date: (activeCustomer.registrationDate || activeCustomer.createdAt || '2026-01-01').slice(0, 10),
      type: 'Opening',
      ref: 'OPENING-BAL',
      description: 'Opening Balance brought forward',
      debit: opening > 0 ? opening : 0,
      credit: opening < 0 ? Math.abs(opening) : 0,
      runningBalance: currentBalance,
    });

    const events: Array<{
      date: string;
      type: 'Invoice' | 'Payment' | 'Advance Deposit';
      ref: string;
      description: string;
      debit: number;
      credit: number;
    }> = [];

    // Invoices & payments
    for (const inv of customerInvoices) {
      if (inv.status === 'completed') {
        events.push({
          date: inv.timestamp.slice(0, 10),
          type: 'Invoice',
          ref: inv.invoiceNumber,
          description: `Wholesale Bill (${inv.items.length} items)`,
          debit: inv.grandTotal,
          credit: 0,
        });

        if (inv.paymentStatus === 'paid' && inv.grandTotal > 0) {
          events.push({
            date: (inv.paymentConfirmedAt || inv.timestamp).slice(0, 10),
            type: 'Payment',
            ref: inv.paymentReference || `PAY-${inv.invoiceNumber}`,
            description: `Payment for #${inv.invoiceNumber} (${inv.paymentMethodRecorded || 'Cash'})`,
            debit: 0,
            credit: inv.grandTotal,
          });
        } else if ((inv.amountPaid || 0) > 0) {
          events.push({
            date: (inv.paymentConfirmedAt || inv.timestamp).slice(0, 10),
            type: 'Payment',
            ref: inv.paymentReference || `PAY-${inv.invoiceNumber}`,
            description: `Partial payment for #${inv.invoiceNumber}`,
            debit: 0,
            credit: inv.amountPaid || 0,
          });
        }
      }
    }

    // Advance deposits
    for (const adv of customerAdvancesList) {
      if (adv.status !== 'refunded') {
        events.push({
          date: (adv.createdAt || '2026-01-01').slice(0, 10),
          type: 'Advance Deposit',
          ref: adv.reference || adv.id.slice(0, 10),
          description: `Advance Deposit (${adv.paymentMethod})`,
          debit: 0,
          credit: adv.amount,
        });
      }
    }

    events.sort((a, b) => a.date.localeCompare(b.date));

    let totalDebits = opening > 0 ? opening : 0;
    let totalCredits = opening < 0 ? Math.abs(opening) : 0;

    for (const ev of events) {
      currentBalance = currentBalance + ev.debit - ev.credit;
      totalDebits += ev.debit;
      totalCredits += ev.credit;
      rows.push({
        ...ev,
        runningBalance: currentBalance,
      });
    }

    return {
      rows,
      openingBalance: opening,
      totalDebits,
      totalCredits,
      closingBalance: currentBalance,
    };
  }, [activeCustomer, customerInvoices, customerAdvancesList]);

  // Record unallocated customer advance deposit
  const handleRecordAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer) return;
    setAdvanceErrorMsg(null);
    if (advanceAmount <= 0) {
      setAdvanceErrorMsg('Advance deposit amount must be greater than NPR 0.');
      return;
    }
    if (!advanceReference.trim()) {
      setAdvanceErrorMsg('Reference / Transaction ID is mandatory for advance deposit proof.');
      return;
    }

    setIsSubmittingAdvance(true);
    const res = await recordCustomerAdvance({
      customerId: activeCustomer.id,
      customerSerial: activeCustomer.serialNumber || (activeCustomer as any).userNumber || 'C-0000',
      customerName: activeCustomer.name,
      amount: advanceAmount,
      paymentMethod: advanceMethod,
      reference: advanceReference.trim(),
      notes: advanceNotes.trim() || undefined,
      staffName: advanceStaff.trim() || 'Admin Desk',
    });
    setIsSubmittingAdvance(false);
    if (res.success) {
      setAdvanceSuccessMsg(`Advance deposit of ${formatNpr(advanceAmount)} recorded successfully!`);
      setTimeout(() => {
        setShowAdvanceModal(false);
        setAdvanceSuccessMsg(null);
        setAdvanceAmount(0);
        setAdvanceReference('');
        setAdvanceNotes('');
      }, 1200);
    } else {
      setAdvanceErrorMsg(res.error || 'Failed to record customer advance.');
    }
  };

  // Allocate available advance to an outstanding invoice
  const handleAllocateAdvanceToBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceToAllocate || !selectedAdvanceId) return;
    setAllocationErrorMsg(null);
    if (allocationAmount <= 0) {
      setAllocationErrorMsg('Allocation amount must be greater than NPR 0.');
      return;
    }

    setIsSubmittingAllocation(true);
    const res = await allocateCustomerAdvance(selectedAdvanceId, invoiceToAllocate.invoiceNumber, allocationAmount);
    setIsSubmittingAllocation(false);

    if (res.success) {
      const invNum = invoiceToAllocate.invoiceNumber;
      const amt = allocationAmount;
      setInvoiceToAllocate(null);
      setLedgerActionNotice(`Successfully allocated ${formatNpr(amt)} from advance to Invoice #${invNum}!`);
      setTimeout(() => setLedgerActionNotice(null), 4000);
    } else {
      setAllocationErrorMsg(res.error || 'Failed to allocate customer advance.');
    }
  };

  // Open Payment Recording modal
  const handleOpenPayment = (sale: CashSale) => {
    const alreadyPaid = sale.paymentStatus === 'paid' ? sale.grandTotal : sale.amountPaid || 0;
    const balanceDue = Math.max(0, sale.grandTotal - alreadyPaid);

    setPaymentTargetSale(sale);
    setPayAmount(balanceDue);
    setPayMethod('fonepay_qr');
    setPayReference('');
    setPayNotes('');
    setPaymentError(null);
    setPaymentSuccessNotice(null);
  };

  // Submit confirmed payment
  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentError(null);

    if (!paymentTargetSale) return;

    if (!payReference.trim()) {
      setPaymentError(
        'Confirmed payment reference / transaction voucher ID is strictly mandatory. Bills cannot be marked as paid without verified payment proof.'
      );
      return;
    }

    if (payAmount <= 0) {
      setPaymentError('Payment amount must be greater than NPR 0.');
      return;
    }

    const alreadyPaid = paymentTargetSale.paymentStatus === 'paid' ? paymentTargetSale.grandTotal : paymentTargetSale.amountPaid || 0;
    const maxPayable = paymentTargetSale.grandTotal - alreadyPaid;
    if (payAmount > maxPayable) {
      setPaymentError(`Payment amount cannot exceed the remaining balance due of ${formatNpr(maxPayable)}.`);
      return;
    }

    setIsSubmittingPayment(true);
    try {
      const res = await recordBillPayment(paymentTargetSale.id, {
        amount: payAmount,
        paymentMethod: payMethod,
        reference: payReference.trim(),
        notes: payNotes.trim(),
        staffName: payStaffName.trim() || 'Admin Desk',
      });

      if (!res.success) {
        setPaymentError(res.error || 'Failed to record confirmed payment.');
        setIsSubmittingPayment(false);
        return;
      }

      setPaymentSuccessNotice(
        `Payment of ${formatNpr(payAmount)} successfully recorded against Invoice #${paymentTargetSale.invoiceNumber}! Ledger updated.`
      );
      setTimeout(() => {
        setPaymentTargetSale(null);
        setIsSubmittingPayment(false);
      }, 1500);
    } catch (err: any) {
      setPaymentError(err?.message || 'Error executing payment update.');
      setIsSubmittingPayment(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Header & Serial Lookup */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
              <span>Customer Financial Records</span>
              <span aria-hidden="true">·</span>
              <span>Serial Ledger & Category Limits</span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-0.5">
              Customer Serial Ledger & Invoices
            </h2>
            <p className="text-xs text-slate-500">
              Complete transaction history, order records, bill payments, and category balances by Customer Serial Number.
            </p>
            {ledgerActionNotice && (
              <div className="mt-2 p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-center justify-between gap-2">
                <span>{ledgerActionNotice}</span>
                <button
                  type="button"
                  onClick={() => setLedgerActionNotice(null)}
                  className="text-amber-700 font-bold hover:underline cursor-pointer shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>

          {/* Search Input for Serial Number or Customer */}
          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchSerial}
              onChange={(e) => setSearchSerial(e.target.value)}
              placeholder="Search Serial Number (e.g. C-0001)..."
              className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-10 pr-4 py-2 text-xs font-mono uppercase text-slate-900 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-slate-900 transition-colors"
            />
          </div>
        </div>

        {/* Customer Quick Selector Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0">
            Select Customer:
          </span>
          {matchingCustomers.map((cust) => {
            const isSelected = activeCustomer?.id === cust.id;
            return (
              <button
                key={cust.id}
                onClick={() => setSelectedCustomer(cust)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                <span className="font-mono font-bold text-amber-400">
                  {cust.serialNumber || 'N/A'}
                </span>
                <span className="max-w-[120px] truncate">{cust.name}</span>
                <span className="px-1.5 py-0.2 rounded-md bg-white/20 text-[10px] font-mono">
                  {cust.category}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {activeCustomer ? (
        <div className="space-y-6">
          {/* 2. Customer Summary Card & Category Limits */}
          <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-md relative overflow-hidden">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6 relative z-10">
              {/* Profile details */}
              <div className="space-y-1 md:border-r border-slate-800 pr-4">
                <div className="flex items-center gap-2">
                  <span className="text-xl font-bold text-white">{activeCustomer.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 font-bold text-[10px] font-mono">
                    Tier {activeCustomer.category}
                  </span>
                </div>
                {activeCustomer.businessName && (
                  <div className="text-xs text-slate-300 font-medium flex items-center gap-1.5">
                    <Building className="w-3.5 h-3.5 text-slate-400" />
                    <span>{activeCustomer.businessName}</span>
                  </div>
                )}
                <div className="text-xs text-slate-400 font-mono mt-2">
                  Serial Number:{' '}
                  <strong className="text-amber-400 text-sm font-bold">
                    {activeCustomer.serialNumber || 'N/A'}
                  </strong>
                </div>
                {activeCustomer.phone && (
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Phone className="w-3 h-3 text-slate-500" />
                    <span>{activeCustomer.phone}</span>
                  </div>
                )}
              </div>

              {/* Financial: Invoiced vs Paid & Opening */}
              <div className="space-y-1 md:border-r border-slate-800 pr-4">
                <span className="text-[11px] font-medium text-slate-400 block uppercase tracking-wider">
                  Total Purchases & Invoiced
                </span>
                <div className="text-2xl font-bold font-mono text-white">
                  {formatNpr(totalInvoicedNpr)}
                </div>
                <div className="text-xs text-slate-400 flex justify-between">
                  <span>Opening Bal:</span>
                  <span className="font-mono text-slate-200">{formatNpr(customerOpeningBalNpr)}</span>
                </div>
                <div className="text-xs text-emerald-400 font-semibold flex justify-between">
                  <span>Paid to Date:</span>
                  <span className="font-mono">{formatNpr(totalPaidNpr)}</span>
                </div>
              </div>

              {/* Outstanding Due & Advances */}
              <div className="space-y-1 md:border-r border-slate-800 pr-4">
                <span className="text-[11px] font-medium text-slate-400 block uppercase tracking-wider">
                  Net Balance & Advances
                </span>
                <div
                  className={`text-2xl font-bold font-mono ${
                    netAccountBalanceNpr > 0 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {formatNpr(Math.abs(netAccountBalanceNpr))}
                </div>
                <div className="text-xs text-slate-400 flex justify-between">
                  <span>Due on Invoices:</span>
                  <span className="font-mono text-rose-300 font-bold">{formatNpr(totalOutstandingNpr)}</span>
                </div>
                <div className="text-xs text-amber-400 font-medium flex justify-between">
                  <span>Advance Credit Available:</span>
                  <span className="font-mono font-bold">{formatNpr(totalUnallocatedAdvanceNpr)}</span>
                </div>
              </div>

              {/* Category Spending Limit & Actions */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                    Tier {activeCustomer.category} Allowance
                  </span>
                  <span className="text-xs font-mono font-bold text-amber-400">
                    {formatNpr(categoryLimit)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-300 flex justify-between">
                  <span>Available Credit:</span>
                  <strong className="text-white font-mono">{formatNpr(remainingCategoryAllowance)}</strong>
                </div>

                <div className="pt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAdvanceAmount(0);
                      setAdvanceReference('');
                      setAdvanceNotes('');
                      setAdvanceSuccessMsg(null);
                      setShowAdvanceModal(true);
                    }}
                    className="flex-1 px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-[11px] transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Record Advance</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowStatementModal(true)}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white font-semibold rounded-xl text-[11px] transition-colors cursor-pointer flex items-center gap-1.5 border border-slate-700"
                  >
                    <FileText className="w-3.5 h-3.5 text-slate-300" />
                    <span>Statement</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Sub-Tabs: Invoices / Advances / Orders / Statement */}
          <div className="flex items-center gap-2 border-b border-slate-200 pb-2 text-xs font-bold overflow-x-auto">
            <button
              onClick={() => setActiveLedgerTab('invoices')}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeLedgerTab === 'invoices'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Receipt className="w-4 h-4 text-emerald-400" />
              <span>Bills & Invoices ({customerInvoices.length})</span>
            </button>

            <button
              onClick={() => setActiveLedgerTab('advances')}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeLedgerTab === 'advances'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Wallet className="w-4 h-4 text-amber-400" />
              <span>Advance Deposits ({customerAdvancesList.length})</span>
              {totalUnallocatedAdvanceNpr > 0 && (
                <span className="ml-1 text-[10px] bg-amber-500 text-slate-950 px-1.5 py-0.2 rounded-full font-mono">
                  {formatNpr(totalUnallocatedAdvanceNpr)}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveLedgerTab('orders')}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeLedgerTab === 'orders'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <CreditCard className="w-4 h-4 text-indigo-400" />
              <span>Storefront Orders ({customerOrders.length})</span>
            </button>

            <button
              onClick={() => setActiveLedgerTab('statement')}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeLedgerTab === 'statement'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <FileText className="w-4 h-4 text-blue-400" />
              <span>Running Ledger Statement</span>
            </button>
          </div>

          {/* TAB 1: INVOICES & BILL PAYMENT LEDGER */}
          {activeLedgerTab === 'invoices' && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-emerald-600" />
                  <span>Itemized Sales Invoices & Confirmed Payment Records</span>
                </h3>
                <span className="text-xs text-slate-500 font-mono">
                  {customerInvoices.length} total invoice(s)
                </span>
              </div>

              {customerInvoices.length === 0 ? (
                <div className="p-12 text-center text-slate-400 text-xs">
                  No sales invoices generated for this customer yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                      <tr>
                        <th className="py-3 px-4">Invoice #</th>
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Associated Order</th>
                        <th className="py-3 px-4 text-right">Items</th>
                        <th className="py-3 px-4 text-right">Grand Total</th>
                        <th className="py-3 px-4 text-right">Amount Paid</th>
                        <th className="py-3 px-4 text-right">Balance Due</th>
                        <th className="py-3 px-4 text-center">Payment Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {customerInvoices.map((inv) => {
                        const isFullyPaid = inv.paymentStatus === 'paid';
                        const alreadyPaid = isFullyPaid ? inv.grandTotal : inv.amountPaid || 0;
                        const balanceDue = Math.max(0, inv.grandTotal - alreadyPaid);

                        return (
                          <tr key={inv.id} className="hover:bg-slate-50 transition-colors">
                            <td className="py-3 px-4 font-mono font-bold text-slate-900">
                              {inv.invoiceNumber}
                            </td>
                            <td className="py-3 px-4 text-slate-500 font-mono">
                              {new Date(inv.timestamp).toLocaleDateString()}
                            </td>
                            <td className="py-3 px-4 text-slate-600">
                              {inv.orderNumber ? (
                                <span className="font-mono bg-slate-100 px-2 py-0.5 rounded text-[11px] font-semibold">
                                  {inv.orderNumber}
                                </span>
                              ) : (
                                <span className="text-slate-400">Direct POS Sale</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-slate-600">
                              {inv.items.reduce((sum, it) => sum + it.quantity, 0)} pcs
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                              {formatNpr(inv.grandTotal)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-700">
                              {formatNpr(alreadyPaid)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold">
                              <span className={balanceDue > 0 ? 'text-rose-600' : 'text-slate-400'}>
                                {formatNpr(balanceDue)}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center">
                              {isFullyPaid ? (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                  PAID
                                </span>
                              ) : alreadyPaid > 0 ? (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                  PARTIAL
                                </span>
                              ) : (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                                  UNPAID
                                </span>
                              )}
                              {inv.paymentReference && (
                                <span className="block text-[9px] text-slate-400 font-mono mt-0.5 truncate max-w-[100px] mx-auto" title={`Ref: ${inv.paymentReference}`}>
                                  Ref: {inv.paymentReference}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                {balanceDue > 0 && (
                                  <>
                                    {totalUnallocatedAdvanceNpr > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setInvoiceToAllocate(inv);
                                          const availAdv = customerAdvancesList.find((a) => (a.remainingAmount || 0) > 0);
                                          setSelectedAdvanceId(availAdv?.id || '');
                                          setAllocationAmount(Math.min(balanceDue, availAdv?.remainingAmount || totalUnallocatedAdvanceNpr));
                                        }}
                                        className="px-2 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] rounded-lg transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                        title="Allocate customer advance balance to this bill"
                                      >
                                        <Wallet className="w-3 h-3" />
                                        <span>Use Advance</span>
                                      </button>
                                    )}
                                    <button
                                      onClick={() => handleOpenPayment(inv)}
                                      className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] rounded-lg transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                    >
                                      <DollarSign className="w-3 h-3" />
                                      <span>Record Payment</span>
                                    </button>
                                  </>
                                )}
                                <button
                                  onClick={() => setPrintableSale(inv)}
                                  className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors cursor-pointer"
                                  title="Print Official Invoice"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ADVANCE DEPOSITS & CREDIT */}
          {activeLedgerTab === 'advances' && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden space-y-4 p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-amber-500" />
                    <span>Customer Advance Deposits & Unallocated Credit</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Prepaid balances deposited prior to billing. Can be allocated to future or pending invoices.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAdvanceAmount(0);
                    setAdvanceReference('');
                    setAdvanceNotes('');
                    setAdvanceSuccessMsg(null);
                    setShowAdvanceModal(true);
                  }}
                  className="px-3 py-1.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-amber-400" />
                  <span>Record Advance Deposit</span>
                </button>
              </div>

              {customerAdvancesList.length === 0 ? (
                <div className="p-12 text-center text-slate-400 text-xs">
                  No advance deposits recorded for this customer yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                      <tr>
                        <th className="py-3 px-4">Deposit ID</th>
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Method & Reference</th>
                        <th className="py-3 px-4 text-right">Deposited</th>
                        <th className="py-3 px-4 text-right">Allocated</th>
                        <th className="py-3 px-4 text-right">Remaining Balance</th>
                        <th className="py-3 px-4 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {customerAdvancesList.map((adv) => (
                        <tr key={adv.id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-slate-900">{adv.id.slice(0, 14)}</td>
                          <td className="py-3 px-4 font-mono text-slate-500">{adv.createdAt?.slice(0, 10)}</td>
                          <td className="py-3 px-4">
                            <span className="capitalize font-semibold text-slate-800">{adv.paymentMethod.replace('_', ' ')}</span>
                            <span className="block font-mono text-slate-500 text-[10px]">Ref: {adv.reference}</span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900">{formatNpr(adv.amount)}</td>
                          <td className="py-3 px-4 text-right font-mono text-slate-600">{formatNpr(adv.allocatedAmount || 0)}</td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-amber-600">{formatNpr(adv.remainingAmount || 0)}</td>
                          <td className="py-3 px-4 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                adv.status === 'fully_allocated'
                                  ? 'bg-slate-100 text-slate-700'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {adv.status === 'fully_allocated' ? 'Fully Used' : 'Active Credit'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: RUNNING ACCOUNT STATEMENT */}
          {activeLedgerTab === 'statement' && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden space-y-4 p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-blue-600" />
                    <span>Chronological Running Ledger Statement</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Comprehensive audit of all invoices, payments, and advance deposits with running net balances.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowStatementModal(true)}
                  className="px-3.5 py-1.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-amber-400" />
                  <span>Print Formal Statement</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Transaction Type</th>
                      <th className="py-3 px-4">Reference</th>
                      <th className="py-3 px-4">Description</th>
                      <th className="py-3 px-4 text-right">Debit (Invoiced)</th>
                      <th className="py-3 px-4 text-right">Credit (Paid)</th>
                      <th className="py-3 px-4 text-right">Running Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {customerRunningStatement.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50 transition-colors">
                        <td className="py-2.5 px-4 font-mono text-slate-600">{row.date}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-800">{row.type}</td>
                        <td className="py-2.5 px-4 font-mono text-slate-700">{row.ref}</td>
                        <td className="py-2.5 px-4 text-slate-600">{row.description}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-medium text-slate-900">
                          {row.debit > 0 ? formatNpr(row.debit) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-medium text-emerald-700">
                          {row.credit > 0 ? formatNpr(row.credit) : '—'}
                        </td>
                        <td className={`py-2.5 px-4 text-right font-mono font-bold ${row.runningBalance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {formatNpr(Math.abs(row.runningBalance))} {row.runningBalance > 0 ? 'Dr' : 'Cr'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold">
                    <tr>
                      <td colSpan={4} className="py-3 px-4 text-right uppercase text-[10px] text-slate-500">Totals:</td>
                      <td className="py-3 px-4 text-right font-mono text-slate-900">{formatNpr(customerRunningStatement.totalDebits)}</td>
                      <td className="py-3 px-4 text-right font-mono text-emerald-700">{formatNpr(customerRunningStatement.totalCredits)}</td>
                      <td className={`py-3 px-4 text-right font-mono ${customerRunningStatement.closingBalance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {formatNpr(Math.abs(customerRunningStatement.closingBalance))} {customerRunningStatement.closingBalance > 0 ? 'Dr' : 'Cr'}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: STOREFRONT ORDERS */}
          {activeLedgerTab === 'orders' && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-amber-600" />
                  <span>Wholesale Storefront Orders Submitted by this Customer</span>
                </h3>
                <span className="text-xs text-slate-500 font-mono">
                  {customerOrders.length} order(s)
                </span>
              </div>

              {customerOrders.length === 0 ? (
                <div className="p-12 text-center text-slate-400 text-xs">
                  No online orders submitted yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                      <tr>
                        <th className="py-3 px-4">Order #</th>
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Items Summary</th>
                        <th className="py-3 px-4 text-right">Grand Total</th>
                        <th className="py-3 px-4 text-center">Status</th>
                        <th className="py-3 px-4">Invoice Reference</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {customerOrders.map((ord) => (
                        <tr key={ord.id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-slate-900">
                            {ord.orderNumber}
                          </td>
                          <td className="py-3 px-4 text-slate-500 font-mono">
                            {new Date(ord.submissionDate).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-4 text-slate-700">
                            {ord.items.map((it) => `${it.productName} (${it.requestedQuantity} pk)`).join(', ')}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                            {formatNpr(ord.grandTotal)}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                ord.status === 'Pending Approval'
                                  ? 'bg-amber-100 text-amber-800'
                                  : ord.status === 'Approved'
                                  ? 'bg-blue-100 text-blue-800'
                                  : ord.status === 'Billed' || ord.status === 'Completed'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {ord.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-700">
                            {ord.invoiceNumber || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-slate-400 text-xs">
          Please select a customer from the top list or search by Serial Number to view their ledger.
        </div>
      )}

      {/* 4. PAYMENT RECORDING MODAL */}
      {paymentTargetSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden border border-slate-200 animate-fadeIn">
            <div className="bg-slate-900 text-white p-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">Record Confirmed Bill Payment</h3>
                  <p className="text-[11px] text-slate-400">
                    Invoice #{paymentTargetSale.invoiceNumber} · Customer Serial #{activeCustomer?.serialNumber}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setPaymentTargetSale(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmPayment} className="p-6 space-y-4">
              {paymentError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{paymentError}</span>
                </div>
              )}

              {paymentSuccessNotice && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{paymentSuccessNotice}</span>
                </div>
              )}

              {/* Invoice Breakdown */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-3 gap-2 text-center text-xs">
                <div>
                  <span className="text-[10px] text-slate-500 block">Invoice Total</span>
                  <strong className="font-mono text-slate-900 text-sm">
                    {formatNpr(paymentTargetSale.grandTotal)}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Already Paid</span>
                  <strong className="font-mono text-emerald-700 text-sm">
                    {formatNpr(
                      paymentTargetSale.paymentStatus === 'paid'
                        ? paymentTargetSale.grandTotal
                        : paymentTargetSale.amountPaid || 0
                    )}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Balance Due</span>
                  <strong className="font-mono text-rose-600 text-sm font-bold">
                    {formatNpr(
                      Math.max(
                        0,
                        paymentTargetSale.grandTotal -
                          (paymentTargetSale.paymentStatus === 'paid'
                            ? paymentTargetSale.grandTotal
                            : paymentTargetSale.amountPaid || 0)
                      )
                    )}
                  </strong>
                </div>
              </div>

              {/* Amount to Record */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Payment Amount to Confirm (NPR) *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={paymentTargetSale.grandTotal}
                  value={payAmount}
                  onChange={(e) => setPayAmount(Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Payment Method */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Payment Method *
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="fonepay_qr">Fonepay QR Merchant Scan</option>
                  <option value="bank_transfer">Bank Wire / IPS Transfer</option>
                  <option value="cash">Direct Cash at Billing Counter</option>
                  <option value="cheque">Account Payee Cheque</option>
                </select>
              </div>

              {/* STRICT MANDATORY PAYMENT REFERENCE */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-900 flex items-center gap-1">
                    <span>Confirmed Reference / Voucher ID</span>
                    <span className="text-rose-600 font-bold">* (Strictly Required)</span>
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">Proof of Payment</span>
                </div>
                <input
                  type="text"
                  required
                  value={payReference}
                  onChange={(e) => setPayReference(e.target.value)}
                  placeholder="e.g. FONE-9823424, Nabil-Tx-88902, or Cash Receipt #042"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 placeholder:normal-case placeholder:font-normal focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <p className="text-[10px] text-amber-700 mt-1 font-medium">
                  ⚠️ Per wholesale auditing standards: Never mark an invoice as paid without a confirmed payment record.
                </p>
              </div>

              {/* Staff / Operator Attribution */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Recorded By Staff *
                </label>
                <input
                  type="text"
                  required
                  value={payStaffName}
                  onChange={(e) => setPayStaffName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Payment Notes (Optional)
                </label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="e.g. Cleared via Nabil Bank Current Account"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="pt-2 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setPaymentTargetSale(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 text-white text-xs font-bold rounded-xl cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isSubmittingPayment ? 'Recording...' : 'Confirm & Record Payment'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. PRINTABLE INVOICE MODAL */}
      {printableSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <span className="font-mono text-xs font-bold">
                Tax Invoice Preview: {printableSale.invoiceNumber}
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-3 py-1 bg-amber-500 text-slate-950 text-xs font-bold rounded-lg cursor-pointer flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <button
                  onClick={() => setPrintableSale(null)}
                  className="text-slate-400 hover:text-white p-1 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-8 overflow-y-auto space-y-6 text-xs text-slate-800" id="printable-invoice">
              {/* Business & Customer Header */}
              <div className="flex justify-between border-b border-slate-200 pb-6">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">{settings.businessName}</h1>
                  <p className="text-slate-500">{settings.address}</p>
                  <p className="text-slate-500 font-mono">PAN / VAT: {settings.panVatNumber}</p>
                  <p className="text-slate-500">Phone: {settings.phone}</p>
                </div>
                <div className="text-right">
                  <div className="text-base font-bold text-slate-900 font-mono">TAX INVOICE</div>
                  <p className="font-mono text-slate-700">Invoice: {printableSale.invoiceNumber}</p>
                  <p className="text-slate-500 font-mono">
                    Date: {new Date(printableSale.timestamp).toLocaleDateString()}
                  </p>
                  {printableSale.orderNumber && (
                    <p className="text-slate-500 font-mono">Order: {printableSale.orderNumber}</p>
                  )}
                </div>
              </div>

              {/* Bill To */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Billed Wholesale Client:
                </span>
                <strong className="text-sm font-bold text-slate-900 block mt-0.5">
                  {printableSale.customerName || activeCustomer?.name || 'Authorized Buyer'}
                </strong>
                <div className="text-[11px] text-slate-600 font-mono mt-0.5">
                  Customer Serial #{printableSale.customerSerial || activeCustomer?.serialNumber || 'N/A'} · Category {printableSale.customerCategory || activeCustomer?.category}
                </div>
              </div>

              {/* Line Items Table */}
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                  <tr>
                    <th className="py-2 text-left">Item Description</th>
                    <th className="py-2 text-center">Size / Color</th>
                    <th className="py-2 text-right">Qty</th>
                    <th className="py-2 text-right">Wholesale Rate</th>
                    <th className="py-2 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {printableSale.items.map((item, idx) => (
                    <tr key={idx}>
                      <td className="py-2 font-sans font-medium text-slate-900">{item.productName}</td>
                      <td className="py-2 text-center text-slate-600">{item.size} / {item.color}</td>
                      <td className="py-2 text-right">{item.quantity}</td>
                      <td className="py-2 text-right">{formatNpr(item.unitPrice)}</td>
                      <td className="py-2 text-right font-bold">{formatNpr(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Totals */}
              <div className="border-t border-slate-200 pt-4 flex justify-end">
                <div className="w-64 space-y-1.5 text-right font-mono">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal:</span>
                    <span>{formatNpr(printableSale.subtotal)}</span>
                  </div>
                  {printableSale.taxAmount > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>GST / VAT ({printableSale.taxRatePercent}%):</span>
                      <span>{formatNpr(printableSale.taxAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-base font-bold text-slate-900 border-t border-slate-200 pt-1.5">
                    <span>Grand Total:</span>
                    <span>{formatNpr(printableSale.grandTotal)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-emerald-700 font-bold border-t border-slate-100 pt-1">
                    <span>Amount Paid:</span>
                    <span>
                      {formatNpr(
                        printableSale.paymentStatus === 'paid'
                          ? printableSale.grandTotal
                          : printableSale.amountPaid || 0
                      )}
                    </span>
                  </div>
                  {printableSale.paymentReference && (
                    <div className="text-[10px] text-slate-400 font-sans text-right pt-0.5">
                      Confirmed Payment Ref: <strong>{printableSale.paymentReference}</strong>
                    </div>
                  )}
                </div>
              </div>

              {/* Footer Note */}
              <div className="pt-4 border-t border-slate-200 text-center text-[10px] text-slate-400">
                {settings.invoiceFooterNote || 'Thank you for your business. Computer generated invoice.'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 6. ADVANCE DEPOSIT RECORDING MODAL */}
      {/* ========================================================================= */}
      {showAdvanceModal && activeCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-amber-500" />
                  <span>Record Customer Advance Deposit</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Customer: <strong className="text-slate-900">{activeCustomer.name}</strong> ({activeCustomer.serialNumber})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAdvanceModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {advanceSuccessMsg && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>{advanceSuccessMsg}</span>
              </div>
            )}
            {advanceErrorMsg && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-semibold">
                {advanceErrorMsg}
              </div>
            )}

            <form onSubmit={handleRecordAdvance} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Advance Deposit Amount (NPR) *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={advanceAmount || ''}
                  onChange={(e) => setAdvanceAmount(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                  placeholder="0"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Payment Mode *
                </label>
                <select
                  value={advanceMethod}
                  onChange={(e) => setAdvanceMethod(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                >
                  <option value="fonepay_qr">Fonepay QR / Digital Merchant</option>
                  <option value="bank_transfer">Bank Transfer (IPS / ConnectIPS)</option>
                  <option value="cheque">Bank Account Cheque</option>
                  <option value="cash">Counter Cash</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Reference / Transaction ID / Voucher No *
                </label>
                <input
                  type="text"
                  required
                  value={advanceReference}
                  onChange={(e) => setAdvanceReference(e.target.value)}
                  placeholder="e.g. FP-2026-90412 or CHQ-48192"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Staff / Cashier Name
                </label>
                <input
                  type="text"
                  value={advanceStaff}
                  onChange={(e) => setAdvanceStaff(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={advanceNotes}
                  onChange={(e) => setAdvanceNotes(e.target.value)}
                  placeholder="e.g. Bulk order reservation advance"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAdvanceModal(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingAdvance}
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl shadow-xs"
                >
                  {isSubmittingAdvance ? 'Recording...' : 'Save Advance Deposit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 7. ALLOCATE ADVANCE TO INVOICE MODAL */}
      {/* ========================================================================= */}
      {invoiceToAllocate && activeCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-amber-500" />
                  <span>Pay Invoice with Advance Credit</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Invoice #{invoiceToAllocate.invoiceNumber} · Balance Due: {formatNpr(invoiceToAllocate.grandTotal - (invoiceToAllocate.amountPaid || 0))}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInvoiceToAllocate(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAllocateAdvanceToBill} className="space-y-3.5 text-xs">
              {allocationErrorMsg && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-semibold">
                  {allocationErrorMsg}
                </div>
              )}
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Select Advance Deposit Credit Source *
                </label>
                <select
                  value={selectedAdvanceId}
                  onChange={(e) => {
                    setSelectedAdvanceId(e.target.value);
                    const adv = customerAdvancesList.find((a) => a.id === e.target.value);
                    const alreadyPaid = invoiceToAllocate.paymentStatus === 'paid' ? invoiceToAllocate.grandTotal : invoiceToAllocate.amountPaid || 0;
                    const due = invoiceToAllocate.grandTotal - alreadyPaid;
                    if (adv) {
                      setAllocationAmount(Math.min(due, adv.remainingAmount || 0));
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                >
                  {customerAdvancesList
                    .filter((a) => (a.remainingAmount || 0) > 0)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.createdAt?.slice(0, 10)} · Avail: {formatNpr(a.remainingAmount || 0)} (Ref: {a.reference})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Amount to Allocate (NPR) *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={allocationAmount || ''}
                  onChange={(e) => setAllocationAmount(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setInvoiceToAllocate(null)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingAllocation}
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl shadow-xs"
                >
                  {isSubmittingAllocation ? 'Allocating...' : 'Confirm Allocation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 8. PRINTABLE CUSTOMER ACCOUNT STATEMENT MODAL */}
      {/* ========================================================================= */}
      {showStatementModal && activeCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Customer Account Statement / खाता विवरण
              </span>
              <button
                type="button"
                onClick={() => setShowStatementModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="border border-slate-300 rounded-xl p-6 space-y-4 bg-slate-50/20 text-xs font-sans text-slate-800">
              {/* Header */}
              <div className="text-center border-b border-slate-300 pb-3 space-y-1">
                <h2 className="text-lg font-black text-slate-900">{settings.businessName}</h2>
                <p className="text-xs text-slate-600">{settings.tradingName}</p>
                <p className="text-[11px] text-slate-500">{settings.address} · Tel: {settings.phone}</p>
                <p className="text-[11px] text-slate-700 font-bold">PAN / VAT: {settings.panVatNumber}</p>
                <div className="mt-2 inline-block px-3 py-1 bg-slate-900 text-white text-xs font-bold rounded tracking-wider uppercase">
                  STATEMENT OF ACCOUNT / ग्राहक खाता विवरण
                </div>
              </div>

              {/* Customer Info */}
              <div className="grid grid-cols-2 gap-4 bg-white p-3 rounded-lg border border-slate-200 text-xs">
                <div>
                  <span className="text-slate-500 block">Customer Name:</span>
                  <strong className="text-slate-900 text-sm">{activeCustomer.name}</strong>
                  {activeCustomer.businessName && (
                    <span className="text-slate-600 block text-xs">{activeCustomer.businessName}</span>
                  )}
                  <span className="text-slate-500 block text-[11px] mt-1">{activeCustomer.address || activeCustomer.city || 'Nepal'}</span>
                </div>
                <div className="text-right">
                  <span className="text-slate-500 block">Serial Number:</span>
                  <strong className="text-amber-600 font-mono text-sm">{activeCustomer.serialNumber}</strong>
                  <span className="text-slate-500 block text-[11px] mt-1">Tier: {activeCustomer.category}</span>
                  <span className="text-slate-500 block text-[11px]">Statement Date: {new Date().toISOString().slice(0, 10)}</span>
                </div>
              </div>

              {/* Statement Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse font-mono">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300 font-bold uppercase text-[10px] text-slate-600">
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3">Reference</th>
                      <th className="py-2 px-3">Description</th>
                      <th className="py-2 px-3 text-right">Debit</th>
                      <th className="py-2 px-3 text-right">Credit</th>
                      <th className="py-2 px-3 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {customerRunningStatement.rows.map((r, i) => (
                      <tr key={i}>
                        <td className="py-2 px-3">{r.date}</td>
                        <td className="py-2 px-3 font-sans font-semibold">{r.type}</td>
                        <td className="py-2 px-3">{r.ref}</td>
                        <td className="py-2 px-3 font-sans">{r.description}</td>
                        <td className="py-2 px-3 text-right">{r.debit > 0 ? formatNpr(r.debit) : '—'}</td>
                        <td className="py-2 px-3 text-right text-emerald-700">{r.credit > 0 ? formatNpr(r.credit) : '—'}</td>
                        <td className={`py-2 px-3 text-right font-bold ${r.runningBalance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {formatNpr(Math.abs(r.runningBalance))} {r.runningBalance > 0 ? 'Dr' : 'Cr'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-100 border-t-2 border-slate-400 font-bold">
                    <tr>
                      <td colSpan={4} className="py-2.5 px-3 text-right uppercase text-[10px] font-sans">Closing Net Balance:</td>
                      <td className="py-2.5 px-3 text-right">{formatNpr(customerRunningStatement.totalDebits)}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-700">{formatNpr(customerRunningStatement.totalCredits)}</td>
                      <td className={`py-2.5 px-3 text-right ${customerRunningStatement.closingBalance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {formatNpr(Math.abs(customerRunningStatement.closingBalance))} {customerRunningStatement.closingBalance > 0 ? 'Dr (Due)' : 'Cr (Advance)'}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Signatures */}
              <div className="grid grid-cols-2 gap-8 pt-6 text-[10px] text-center font-sans">
                <div className="border-t border-slate-400 pt-1 text-slate-600">
                  Customer Signature / Acknowledgment
                </div>
                <div className="border-t border-slate-400 pt-1 text-slate-600">
                  For {settings.businessName} (Authorized Signatory)
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                <span>Print Statement</span>
              </button>
              <button
                type="button"
                onClick={() => setShowStatementModal(false)}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
