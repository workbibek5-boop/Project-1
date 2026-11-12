/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { ClothingProduct, ProductVariant, PurchaseItem, PurchaseRecord, WholesaleSupplier, SupplierPaymentRecord } from '../../db/indexedDb';
import { Pagination } from '../common/Pagination';
import { formatNpr } from '../../i18n';
import {
  Truck,
  Plus,
  AlertCircle,
  FileText,
  History,
  CheckCircle2,
  Trash2,
  ArrowDownRight,
  TrendingDown,
  Building2,
  Printer,
  Receipt,
  Wallet,
  CreditCard,
  Check,
  X,
} from 'lucide-react';

export const PurchasesAndStockManager: React.FC = () => {
  const {
    products,
    purchases,
    suppliers,
    supplierPayments,
    stockMovements,
    settings,
    recordPurchase,
    recordSupplierPayment,
    adjustVariantStock,
  } = useClothingWholesale();

  const [activeTab, setActiveTab] = useState<'purchases' | 'supplier_ap' | 'ledger'>('purchases');

  // Pagination for purchases
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(15);

  // New Purchase Form State
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [supplierName, setSupplierName] = useState('Himalayan Textile Mills');
  const [supplierBillNo, setSupplierBillNo] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('01-4351234');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().split('T')[0]);
  const [purchaseItems, setPurchaseItems] = useState<PurchaseItem[]>([]);
  const [purchaseNotes, setPurchaseNotes] = useState('');
  const [isSubmittingPurchase, setIsSubmittingPurchase] = useState(false);

  // Supplier Payment Form & Modal State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedSupplierForPayment, setSelectedSupplierForPayment] = useState<WholesaleSupplier | null>(null);
  const [supplierPayAmount, setSupplierPayAmount] = useState<number>(0);
  const [supplierPayMethod, setSupplierPayMethod] = useState<'cash' | 'bank_transfer' | 'cheque' | 'fonepay_qr'>('bank_transfer');
  const [supplierPayRef, setSupplierPayRef] = useState('');
  const [supplierPayNotes, setSupplierPayNotes] = useState('');
  const [supplierPayStaff, setSupplierPayStaff] = useState('Admin Desk');
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const [paymentSuccessMsg, setPaymentSuccessMsg] = useState<string | null>(null);

  // Payment Voucher Print Modal
  const [selectedVoucherForPrint, setSelectedVoucherForPrint] = useState<SupplierPaymentRecord | null>(null);

  // Add Item to Purchase Temp Selection
  const [selectedProdId, setSelectedProdId] = useState(products[0]?.id || '');
  const [selectedVarId, setSelectedVarId] = useState('');
  const [inboundQty, setInboundQty] = useState(20);
  const [inboundCost, setInboundCost] = useState(550);

  // Stock Adjustment Form State
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjustProdId, setAdjustProdId] = useState(products[0]?.id || '');
  const [adjustVarId, setAdjustVarId] = useState('');
  const [adjustType, setAdjustType] = useState<'adjustment' | 'damaged' | 'purchase_return'>('damaged');
  const [adjustDelta, setAdjustDelta] = useState(-5);
  const [adjustReason, setAdjustReason] = useState('Water damage during monsoon cargo transit');

  const selectedProd = products.find((p) => p.id === selectedProdId);
  const adjustProd = products.find((p) => p.id === adjustProdId);

  // Accounts Payable ledger calculations per supplier
  const supplierLedgerList = useMemo(() => {
    return suppliers.map((sup) => {
      const opening = Number(sup.openingBalanceNpr) || 0;
      // Inward purchases from this supplier
      const totalPurchased = purchases
        .filter((p) => p.supplierName.trim().toLowerCase() === sup.name.trim().toLowerCase())
        .reduce((sum, p) => sum + p.totalCost, 0);
      // Payments made to this supplier
      const totalPaid = supplierPayments
        .filter(
          (sp) =>
            sp.supplierId === sup.id ||
            sp.supplierName.trim().toLowerCase() === sup.name.trim().toLowerCase()
        )
        .reduce((sum, sp) => sum + sp.amount, 0);

      const netBalanceDue = opening + totalPurchased - totalPaid;

      return {
        supplier: sup,
        opening,
        totalPurchased,
        totalPaid,
        netBalanceDue,
      };
    });
  }, [suppliers, purchases, supplierPayments]);

  const totalApPayableNpr = useMemo(() => {
    return supplierLedgerList.reduce((sum, s) => sum + Math.max(0, s.netBalanceDue), 0);
  }, [supplierLedgerList]);

  const totalPurchasesVolumeNpr = useMemo(() => {
    return purchases.reduce((sum, p) => sum + p.totalCost, 0);
  }, [purchases]);

  const totalSupplierPaymentsOutflowNpr = useMemo(() => {
    return supplierPayments.reduce((sum, sp) => sum + sp.amount, 0);
  }, [supplierPayments]);

  const handleOpenSupplierPayment = (sup: WholesaleSupplier, suggestedAmount?: number) => {
    const entry = supplierLedgerList.find((item) => item.supplier.id === sup.id);
    const balance = entry ? Math.max(0, entry.netBalanceDue) : 0;
    setSelectedSupplierForPayment(sup);
    setSupplierPayAmount(suggestedAmount !== undefined ? suggestedAmount : balance);
    setSupplierPayMethod('bank_transfer');
    setSupplierPayRef('');
    setSupplierPayNotes('');
    setSupplierPayStaff('Admin Desk');
    setPaymentSuccessMsg(null);
    setShowPaymentModal(true);
  };

  const handleConfirmSupplierPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplierForPayment) return;
    if (supplierPayAmount <= 0) {
      alert('Payment amount must be greater than NPR 0.');
      return;
    }
    if (!supplierPayRef.trim()) {
      alert('Reference / Cheque Number is mandatory for supplier payment vouchers.');
      return;
    }

    setIsSubmittingPayment(true);
    const res = await recordSupplierPayment({
      supplierId: selectedSupplierForPayment.id,
      supplierName: selectedSupplierForPayment.name,
      amount: supplierPayAmount,
      paymentDate: new Date().toISOString().slice(0, 10),
      paymentMethod: supplierPayMethod,
      reference: supplierPayRef.trim(),
      notes: supplierPayNotes.trim() || undefined,
      staffName: supplierPayStaff.trim() || 'Admin Desk',
    });

    setIsSubmittingPayment(false);
    if (res.success && res.payment) {
      setPaymentSuccessMsg(`Payment of ${formatNpr(supplierPayAmount)} recorded successfully!`);
      setSelectedVoucherForPrint(res.payment);
      setTimeout(() => {
        setShowPaymentModal(false);
        setPaymentSuccessMsg(null);
      }, 1200);
    } else {
      alert(res.error || 'Failed to record supplier payment.');
    }
  };

  const handleAddItemToPurchase = () => {
    if (!selectedProd) {
      alert('Please select a garment.');
      return;
    }
    if (inboundQty <= 0) {
      alert('Quantity must be at least 1.');
      return;
    }

    const hasVariants = Boolean(selectedProd.variants && selectedProd.variants.length > 0);
    const variant = hasVariants
      ? selectedProd.variants.find((v) => v.id === selectedVarId) || selectedProd.variants[0]
      : null;

    const variantId = variant?.id || `var-${selectedProd.id}-std`;
    const sku = variant?.sku || selectedProd.sku || 'SKU-STD';
    const size = variant?.size || 'Free Size';
    const color = variant?.color || 'Standard';

    const lineTotal = inboundCost * inboundQty;
    const newItem: PurchaseItem = {
      productId: selectedProd.id,
      variantId,
      productName: selectedProd.name,
      sku,
      size,
      color,
      quantity: inboundQty,
      unitCost: inboundCost,
      lineTotal,
    };

    setPurchaseItems([...purchaseItems, newItem]);
  };

  const handleConfirmPurchase = async () => {
    if (purchaseItems.length === 0) {
      alert('Please add at least one item to the purchase receipt.');
      return;
    }
    if (isSubmittingPurchase) return; // Prevent duplicate clicks
    setIsSubmittingPurchase(true);

    const totalCost = purchaseItems.reduce((sum, item) => sum + item.lineTotal, 0);
    const purchaseNumber = `PUR-2026-${String(purchases.length + 101).padStart(5, '0')}`;

    const res = await recordPurchase({
      purchaseNumber,
      supplierName: supplierName.trim(),
      supplierBillNo: supplierBillNo.trim() || undefined,
      supplierPhone: supplierPhone.trim() || undefined,
      purchaseDate,
      items: purchaseItems,
      totalCost,
      notes: purchaseNotes.trim() || undefined,
    });

    setIsSubmittingPurchase(false);

    if (res.success) {
      setShowPurchaseModal(false);
      setPurchaseItems([]);
      setPurchaseNotes('');
    } else {
      alert(`Purchase failed: ${res.error}`);
    }
  };

  const handleConfirmAdjustment = async () => {
    if (!adjustProd) return;
    const variant = adjustProd.variants.find((v) => v.id === adjustVarId) || adjustProd.variants[0];
    if (!variant) return;

    const res = await adjustVariantStock(
      adjustProd.id,
      variant.id,
      adjustDelta,
      adjustType,
      adjustReason
    );

    if (res.success) {
      setShowAdjustModal(false);
    } else {
      alert(`Adjustment failed: ${res.error}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Inbound Inventory & Mill Purchases</span>
            <span aria-hidden="true">·</span>
            <span>Accurate Stock Reconciliation</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 mt-1">
            Purchases, Inbound Stock & Adjustments
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Log raw stock shipments from mills and record damaged items, returns, or audit corrections.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowAdjustModal(true)}
            className="px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 shadow-2xs"
          >
            <TrendingDown className="w-4 h-4 text-rose-600" />
            <span>Stock Adjustment / Damaged</span>
          </button>
          <button
            onClick={() => setShowPurchaseModal(true)}
            className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4 text-amber-400" />
            <span>Record New Purchase</span>
          </button>
        </div>
      </div>

      {/* Sub Tabs */}
      <div className="flex gap-2 border-b border-slate-200 text-xs font-semibold overflow-x-auto">
        <button
          onClick={() => setActiveTab('purchases')}
          className={`pb-2.5 px-3 border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'purchases' ? 'border-slate-900 text-slate-900 font-bold' : 'border-transparent text-slate-500'
          }`}
        >
          Purchase Records ({purchases.length})
        </button>
        <button
          onClick={() => setActiveTab('supplier_ap')}
          className={`pb-2.5 px-3 border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'supplier_ap' ? 'border-slate-900 text-slate-900 font-bold' : 'border-transparent text-slate-500'
          }`}
        >
          <Building2 className="w-3.5 h-3.5 text-amber-500" />
          <span>Supplier Accounts Payable (A/P) ({suppliers.length})</span>
          {totalApPayableNpr > 0 && (
            <span className="ml-1 text-[10px] bg-rose-100 text-rose-800 px-1.5 py-0.5 rounded-full font-mono">
              Due: {formatNpr(totalApPayableNpr)}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('ledger')}
          className={`pb-2.5 px-3 border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'ledger' ? 'border-slate-900 text-slate-900 font-bold' : 'border-transparent text-slate-500'
          }`}
        >
          All Stock Movements Audit ({stockMovements.length})
        </button>
      </div>

      {/* Purchases View */}
      {activeTab === 'purchases' && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase">
                  <th className="py-3 px-4">Purchase No</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4">Bill Ref</th>
                  <th className="py-3 px-4">Garments Received</th>
                  <th className="py-3 px-4 text-right">Total Cost</th>
                  <th className="py-3 px-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchases.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      No purchase entries recorded yet. Click "Record New Purchase" above.
                    </td>
                  </tr>
                ) : (
                  purchases.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage).map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">{p.purchaseNumber}</td>
                      <td className="py-3 px-4 font-mono text-slate-500">{p.purchaseDate}</td>
                      <td className="py-3 px-4 font-semibold text-slate-900">{p.supplierName}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{p.supplierBillNo || '—'}</td>
                      <td className="py-3 px-4 text-slate-700">
                        {p.items.map((i) => `${i.productName} (${i.size}/${i.color} ×${i.quantity})`).join(', ')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {settings.currency} {p.totalCost.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-4 text-slate-500 text-[11px] truncate max-w-xs">{p.notes || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={currentPage}
            totalItems={purchases.length}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={setItemsPerPage}
          />
        </div>
      )}

      {/* Supplier Accounts Payable (A/P) Ledger View */}
      {activeTab === 'supplier_ap' && (
        <div className="space-y-6">
          {/* AP Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
              <span className="text-xs font-semibold text-slate-500">Total Inward Purchases</span>
              <div className="text-xl font-bold font-mono text-slate-900 mt-1">
                {formatNpr(totalPurchasesVolumeNpr)}
              </div>
              <span className="text-[10px] text-slate-400 mt-0.5 block">Recorded mill stock receipts</span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
              <span className="text-xs font-semibold text-slate-500">Total Payments to Suppliers</span>
              <div className="text-xl font-bold font-mono text-emerald-700 mt-1">
                {formatNpr(totalSupplierPaymentsOutflowNpr)}
              </div>
              <span className="text-[10px] text-slate-400 mt-0.5 block">Bank transfers, cheques & cash</span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
              <span className="text-xs font-semibold text-slate-500">Outstanding Accounts Payable</span>
              <div className={`text-xl font-bold font-mono mt-1 ${totalApPayableNpr > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                {formatNpr(totalApPayableNpr)}
              </div>
              <span className="text-[10px] text-slate-400 mt-0.5 block">Net amount due to fabric & garment mills</span>
            </div>
          </div>

          {/* Suppliers Table */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Registered Mill & Fabric Suppliers ({suppliers.length})</h2>
                <p className="text-xs text-slate-500">Individual ledger, purchases volume, payments made, and current balance due.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (suppliers.length > 0) handleOpenSupplierPayment(suppliers[0]);
                }}
                className="px-3.5 py-1.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                <span>Record Supplier Payment</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase">
                    <th className="py-3 px-4">Supplier Name</th>
                    <th className="py-3 px-4">Category & Location</th>
                    <th className="py-3 px-4 text-right">Opening Bal</th>
                    <th className="py-3 px-4 text-right">Total Purchases</th>
                    <th className="py-3 px-4 text-right">Total Paid</th>
                    <th className="py-3 px-4 text-right">Net Payable Due</th>
                    <th className="py-3 px-4 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supplierLedgerList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No suppliers registered yet.
                      </td>
                    </tr>
                  ) : (
                    supplierLedgerList.map((row) => (
                      <tr key={row.supplier.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{row.supplier.name}</div>
                          <div className="text-[11px] text-slate-500 font-mono">{row.supplier.phone} · {row.supplier.contactPerson}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium text-[10px]">
                            {row.supplier.category || 'Garment Mill'}
                          </span>
                          <span className="text-slate-500 block text-[11px] mt-0.5">{row.supplier.city}</span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-600">
                          {formatNpr(row.opening)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-medium text-slate-900">
                          {formatNpr(row.totalPurchased)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-emerald-700 font-medium">
                          {formatNpr(row.totalPaid)}
                        </td>
                        <td className={`py-3 px-4 text-right font-mono font-bold ${row.netBalanceDue > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                          {formatNpr(Math.max(0, row.netBalanceDue))}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenSupplierPayment(row.supplier)}
                              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg font-bold text-[11px] transition-colors cursor-pointer"
                            >
                              Pay Supplier
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Supplier Payment Vouchers Log */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 bg-slate-50/50">
              <h2 className="text-sm font-bold text-slate-900">Supplier Payment Vouchers ({supplierPayments.length})</h2>
              <p className="text-xs text-slate-500">Official payment disbursements, reference numbers, and printable payment receipts.</p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase">
                    <th className="py-3 px-4">Voucher ID</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Supplier</th>
                    <th className="py-3 px-4">Method & Reference</th>
                    <th className="py-3 px-4 text-right">Amount Paid</th>
                    <th className="py-3 px-4">Staff</th>
                    <th className="py-3 px-4 text-center">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supplierPayments.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No supplier payments recorded yet. Click "Record Supplier Payment" above to record a disbursement.
                      </td>
                    </tr>
                  ) : (
                    supplierPayments.map((sp) => (
                      <tr key={sp.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-bold text-slate-900">{sp.id.slice(0, 14)}</td>
                        <td className="py-3 px-4 font-mono text-slate-600">{sp.paymentDate}</td>
                        <td className="py-3 px-4 font-semibold text-slate-900">{sp.supplierName}</td>
                        <td className="py-3 px-4">
                          <span className="capitalize font-semibold text-slate-800">{sp.paymentMethod.replace('_', ' ')}</span>
                          <span className="block font-mono text-slate-500 text-[10px]">Ref: {sp.reference}</span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">
                          {formatNpr(sp.amount)}
                        </td>
                        <td className="py-3 px-4 text-slate-600">{sp.staffName || 'Admin'}</td>
                        <td className="py-3 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => setSelectedVoucherForPrint(sp)}
                            className="px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 rounded-lg font-semibold text-[11px] flex items-center gap-1 mx-auto cursor-pointer"
                          >
                            <Printer className="w-3 h-3 text-slate-600" />
                            <span>Voucher</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Stock Movement Audit View */}
      {activeTab === 'ledger' && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Garment Line</th>
                  <th className="py-3 px-4">Variant (Size/Color)</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Delta</th>
                  <th className="py-3 px-4 text-right">Stock Before</th>
                  <th className="py-3 px-4 text-right">Stock After</th>
                  <th className="py-3 px-4">Reference / Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {stockMovements.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                      {m.timestamp.slice(0, 16).replace('T', ' ')}
                    </td>
                    <td className="py-2.5 px-4 font-sans font-bold text-slate-900">{m.productName}</td>
                    <td className="py-2.5 px-4 text-slate-800 font-bold">{m.size} / {m.color}</td>
                    <td className="py-2.5 px-4 uppercase text-[10px]">
                      <span className={`px-2 py-0.5 rounded font-bold ${
                        m.quantityDelta > 0
                          ? 'bg-emerald-100 text-emerald-800'
                          : m.type === 'damaged'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}>
                        {m.type.replace('_', ' ')}
                      </span>
                    </td>
                    <td className={`py-2.5 px-4 text-right font-bold ${m.quantityDelta > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-500">{m.stockBefore}</td>
                    <td className="py-2.5 px-4 text-right text-slate-900 font-bold">{m.stockAfter}</td>
                    <td className="py-2.5 px-4 font-sans text-slate-600 text-[11px] truncate max-w-xs">{m.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: RECORD NEW INCOMING PURCHASE */}
      {/* ========================================================================= */}
      {showPurchaseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">Record Mill Stock Purchase</h3>
              <button onClick={() => setShowPurchaseModal(false)} className="text-slate-400 hover:text-slate-700 font-bold text-lg">
                &times;
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {suppliers.length > 0 && (
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                    <span>Select Supplier / Mill from Directory (Optional)</span>
                  </label>
                  <select
                    onChange={(e) => {
                      const s = suppliers.find((x) => x.id === e.target.value);
                      if (s) {
                        setSupplierName(s.name);
                        setSupplierPhone(s.phone);
                      }
                    }}
                    defaultValue=""
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs text-slate-900 focus:bg-white"
                  >
                    <option value="">-- Choose Existing Mill / Supplier --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.category}) · {s.city}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Supplier Name *</label>
                  <input
                    type="text"
                    required
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg p-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Supplier Bill / Invoice No</label>
                  <input
                    type="text"
                    value={supplierBillNo}
                    onChange={(e) => setSupplierBillNo(e.target.value)}
                    placeholder="e.g. MILL-INV-9901"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Purchase Date *</label>
                  <input
                    type="date"
                    required
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 font-mono"
                  />
                </div>
              </div>

              {/* Add item bar */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <span className="font-bold text-slate-900 block text-[11px] uppercase">Add Inbound Garment Variant</span>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] text-slate-500">Garment</label>
                    <select
                      value={selectedProdId}
                      onChange={(e) => {
                        const newId = e.target.value;
                        setSelectedProdId(newId);
                        const p = products.find((x) => x.id === newId);
                        if (p) {
                          setInboundCost(p.purchaseCost || 0);
                          if (p.variants && p.variants.length > 0) {
                            setSelectedVarId(p.variants[0].id);
                          } else {
                            setSelectedVarId('');
                          }
                        }
                      }}
                      className="w-full bg-white border border-slate-300 rounded p-1.5"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] text-slate-500">Variant (Size/Color)</label>
                    {selectedProd?.variants && selectedProd.variants.length > 0 ? (
                      <select
                        value={selectedVarId}
                        onChange={(e) => setSelectedVarId(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded p-1.5 font-bold"
                      >
                        {selectedProd.variants.map((v) => (
                          <option key={v.id} value={v.id}>{v.size} - {v.color} (Stock: {v.stock})</option>
                        ))}
                      </select>
                    ) : (
                      <div className="w-full bg-slate-100 border border-slate-200 rounded p-1.5 text-slate-500 italic text-[11px]">
                        Standard Item
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[10px] text-slate-500">Qty to Add</label>
                    <input
                      type="number"
                      min={1}
                      value={inboundQty}
                      onChange={(e) => setInboundQty(parseInt(e.target.value) || 1)}
                      className="w-full bg-white border border-slate-300 rounded p-1.5 font-mono font-bold"
                    />
                  </div>
                </div>

                <div className="flex justify-between items-center pt-1">
                  <div className="text-[11px] text-slate-500">
                    Unit Cost: <strong className="font-mono text-slate-900">{settings.currency} {inboundCost}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddItemToPurchase}
                    className="px-3 py-1 bg-slate-900 text-white rounded font-bold text-[11px] hover:bg-slate-800"
                  >
                    + Add to Purchase List
                  </button>
                </div>
              </div>

              {/* Items on Purchase List */}
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {purchaseItems.map((item, idx) => (
                  <div key={idx} className="p-2 bg-slate-100 rounded flex justify-between items-center">
                    <div>
                      <span className="font-bold">{item.productName}</span> ({item.size}/{item.color}) × {item.quantity} pcs
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold">{settings.currency} {item.lineTotal.toLocaleString('en-IN')}</span>
                      <button
                        type="button"
                        onClick={() => setPurchaseItems(purchaseItems.filter((_, i) => i !== idx))}
                        className="text-rose-600 hover:text-rose-800"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-between items-center font-bold text-sm">
                <span>Total Inbound Cost:</span>
                <span className="font-mono">
                  {settings.currency} {purchaseItems.reduce((s, i) => s + i.lineTotal, 0).toLocaleString('en-IN')}
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPurchaseModal(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSubmittingPurchase || purchaseItems.length === 0}
                  onClick={handleConfirmPurchase}
                  className="px-5 py-2 bg-slate-900 text-white rounded-lg font-bold hover:bg-slate-800 disabled:opacity-50"
                >
                  {isSubmittingPurchase ? 'Recording & Incrementing Stock...' : 'Confirm Inbound Purchase'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: STOCK ADJUSTMENT / DAMAGED GOODS */}
      {/* ========================================================================= */}
      {showAdjustModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Stock Adjustment & Damaged Goods</h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Select Garment</label>
                <select
                  value={adjustProdId}
                  onChange={(e) => setAdjustProdId(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded p-2"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Select Variant (Size/Color)</label>
                <select
                  value={adjustVarId}
                  onChange={(e) => setAdjustVarId(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded p-2 font-bold"
                >
                  {adjustProd?.variants.map((v) => (
                    <option key={v.id} value={v.id}>{v.size} - {v.color} (Current: {v.stock})</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Adjustment Type</label>
                  <select
                    value={adjustType}
                    onChange={(e) => setAdjustType(e.target.value as any)}
                    className="w-full bg-white border border-slate-300 rounded p-2"
                  >
                    <option value="damaged">Damaged Goods</option>
                    <option value="adjustment">Count Correction</option>
                    <option value="purchase_return">Return to Supplier</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Quantity Delta (+/-)</label>
                  <input
                    type="number"
                    value={adjustDelta}
                    onChange={(e) => setAdjustDelta(parseInt(e.target.value) || 0)}
                    className="w-full bg-white border border-slate-300 rounded p-2 font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Reason / Notes *</label>
                <textarea
                  rows={2}
                  required
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded p-2"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdjustModal(false)}
                  className="px-3 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmAdjustment}
                  className="px-4 py-1.5 bg-slate-900 text-white rounded font-bold hover:bg-slate-800"
                >
                  Save Adjustment
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: RECORD SUPPLIER PAYMENT */}
      {/* ========================================================================= */}
      {showPaymentModal && selectedSupplierForPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-amber-500" />
                  <span>Record Supplier Payment</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Payment to: <strong className="text-slate-900">{selectedSupplierForPayment.name}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {paymentSuccessMsg && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>{paymentSuccessMsg}</span>
              </div>
            )}

            <form onSubmit={handleConfirmSupplierPayment} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Payment Amount (NPR) *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={supplierPayAmount || ''}
                  onChange={(e) => setSupplierPayAmount(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                  placeholder="0"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Payment Mode *
                </label>
                <select
                  value={supplierPayMethod}
                  onChange={(e) => setSupplierPayMethod(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                >
                  <option value="bank_transfer">Bank Transfer (IPS / ConnectIPS / Wire)</option>
                  <option value="cheque">Bank Account Cheque</option>
                  <option value="fonepay_qr">Fonepay QR / Digital Merchant</option>
                  <option value="cash">Petty Cash / Counter Cash</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Reference / Cheque Number / Transaction ID *
                </label>
                <input
                  type="text"
                  required
                  value={supplierPayRef}
                  onChange={(e) => setSupplierPayRef(e.target.value)}
                  placeholder="e.g. CHQ-901248 or TRF-NABIL-8912"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Authorizing Staff / Cashier
                </label>
                <input
                  type="text"
                  value={supplierPayStaff}
                  onChange={(e) => setSupplierPayStaff(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Notes / Bill Allocation
                </label>
                <textarea
                  rows={2}
                  value={supplierPayNotes}
                  onChange={(e) => setSupplierPayNotes(e.target.value)}
                  placeholder="e.g. Paid towards cotton fabric lot #412"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl shadow-xs"
                >
                  {isSubmittingPayment ? 'Saving...' : 'Confirm Payment & Generate Voucher'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: PRINTABLE PAYMENT VOUCHER */}
      {/* ========================================================================= */}
      {selectedVoucherForPrint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Official Payment Voucher
              </span>
              <button
                type="button"
                onClick={() => setSelectedVoucherForPrint(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Voucher Sheet for Print */}
            <div className="border border-slate-300 rounded-xl p-5 space-y-4 bg-slate-50/30 text-xs text-slate-800 font-mono">
              <div className="text-center border-b border-slate-300 pb-3 font-sans">
                <h2 className="text-base font-black text-slate-900 tracking-tight">{settings.businessName}</h2>
                <p className="text-[11px] text-slate-600">{settings.tradingName}</p>
                <p className="text-[10px] text-slate-500">{settings.address} · Tel: {settings.phone}</p>
                <p className="text-[10px] text-slate-700 font-bold">PAN / VAT: {settings.panVatNumber}</p>
                <div className="mt-2 inline-block px-3 py-1 bg-slate-900 text-white text-xs font-bold rounded tracking-wider uppercase">
                  SUPPLIER PAYMENT VOUCHER / भुक्तानी भौचर
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div>
                  <span className="text-slate-500">Voucher No: </span>
                  <strong className="text-slate-900">{selectedVoucherForPrint.id}</strong>
                </div>
                <div className="text-right">
                  <span className="text-slate-500">Date: </span>
                  <strong className="text-slate-900">{selectedVoucherForPrint.paymentDate}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Paid To (Supplier): </span>
                  <strong className="text-slate-900 block text-xs">{selectedVoucherForPrint.supplierName}</strong>
                </div>
                <div className="text-right">
                  <span className="text-slate-500">Mode: </span>
                  <strong className="capitalize text-slate-900">{selectedVoucherForPrint.paymentMethod.replace('_', ' ')}</strong>
                </div>
              </div>

              <div className="bg-white p-3 rounded-lg border border-slate-200 space-y-1.5">
                <div className="flex justify-between text-sm font-bold text-slate-900">
                  <span>Amount Paid:</span>
                  <span className="text-emerald-700">{formatNpr(selectedVoucherForPrint.amount)}</span>
                </div>
                <div className="text-[11px] text-slate-600">
                  <span>Reference / Cheque: </span>
                  <strong>{selectedVoucherForPrint.reference}</strong>
                </div>
                {selectedVoucherForPrint.notes && (
                  <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                    <span>Notes: </span>
                    <span>{selectedVoucherForPrint.notes}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-6 pt-6 text-[10px] text-center font-sans">
                <div className="border-t border-slate-400 pt-1 text-slate-600">
                  Receiver's Signature & Stamp
                </div>
                <div className="border-t border-slate-400 pt-1 text-slate-600">
                  Authorized Signatory ({selectedVoucherForPrint.staffName || 'Admin Desk'})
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
                <span>Print Voucher</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedVoucherForPrint(null)}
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
