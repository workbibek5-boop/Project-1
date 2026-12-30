/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { CashSale, SaleLineItem } from '../../db/indexedDb';
import { formatNpr } from '../../i18n';
import { useDebounce } from '../../hooks/useDebounce';
import { Pagination } from '../common/Pagination';
import {
  Receipt,
  Search,
  Calendar,
  Printer,
  RotateCcw,
  Eye,
  CheckCircle2,
  AlertTriangle,
  X,
  FileText,
  Package,
  Shirt,
  User,
  ShieldCheck,
  Tag,
  CreditCard,
  Building,
} from 'lucide-react';

export const SalesHistoryManager: React.FC = () => {
  const { sales, settings, reverseSale } = useClothingWholesale();

  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 200);

  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'cancelled'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'pos_cash' | 'order_billing'>('all');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(15);

  // Selected invoice for detail modal
  const [selectedSale, setSelectedSale] = useState<CashSale | null>(null);

  // Reversal confirmation modal
  const [reversalTarget, setReversalTarget] = useState<CashSale | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [reversalError, setReversalError] = useState<string | null>(null);
  const [isSubmittingReversal, setIsSubmittingReversal] = useState(false);

  // Filtered sales
  const filteredSales = useMemo(() => {
    let result = sales;

    // Date filter
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);

    if (dateFilter === 'today') {
      result = result.filter((s) => s.timestamp.slice(0, 10) === todayStr);
    } else if (dateFilter === 'week') {
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      result = result.filter((s) => s.timestamp >= sevenDaysAgo);
    } else if (dateFilter === 'month') {
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
      result = result.filter((s) => s.timestamp >= thirtyDaysAgo);
    }

    // Status filter
    if (statusFilter !== 'all') {
      result = result.filter((s) => s.status === statusFilter);
    }

    // Type filter
    if (typeFilter === 'order_billing') {
      result = result.filter((s) => Boolean(s.orderId || s.orderNumber));
    } else if (typeFilter === 'pos_cash') {
      result = result.filter((s) => !s.orderId && !s.orderNumber);
    }

    // Search query
    if (debouncedSearch.trim()) {
      const q = debouncedSearch.toLowerCase();
      result = result.filter(
        (s) =>
          s.invoiceNumber.toLowerCase().includes(q) ||
          (s.customerName && s.customerName.toLowerCase().includes(q)) ||
          (s.customerPhone && s.customerPhone.includes(q)) ||
          (s.customerSerial && s.customerSerial.toLowerCase().includes(q)) ||
          (s.orderNumber && s.orderNumber.toLowerCase().includes(q)) ||
          s.items.some(
            (it) =>
              it.productName.toLowerCase().includes(q) ||
              it.sku.toLowerCase().includes(q) ||
              it.size.toLowerCase().includes(q) ||
              it.color.toLowerCase().includes(q)
          )
      );
    }

    return result;
  }, [sales, dateFilter, statusFilter, typeFilter, debouncedSearch]);

  // Paginated sales
  const paginatedSales = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredSales.slice(start, start + itemsPerPage);
  }, [filteredSales, currentPage, itemsPerPage]);

  // Total summary for current view
  const summary = useMemo(() => {
    let completedCount = 0;
    let totalRevenue = 0;
    let reversedCount = 0;

    for (const s of filteredSales) {
      if (s.status === 'completed') {
        completedCount++;
        totalRevenue += s.grandTotal;
      } else {
        reversedCount++;
      }
    }

    return { completedCount, totalRevenue, reversedCount };
  }, [filteredSales]);

  const handlePrint = () => {
    window.print();
  };

  const handleExecuteReversal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversalTarget) return;

    if (!reversalReason.trim()) {
      setReversalError('Please provide a specific reason for the cancellation/refund.');
      return;
    }

    setIsSubmittingReversal(true);
    setReversalError(null);

    const res = await reverseSale(reversalTarget.id, reversalReason.trim());
    setIsSubmittingReversal(false);

    if (res.success) {
      setReversalTarget(null);
      if (selectedSale?.id === reversalTarget.id) {
        setSelectedSale(null);
      }
    } else {
      setReversalError(res.error || 'Failed to reverse sale transaction.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Sales History & Invoicing</span>
            <span aria-hidden="true">·</span>
            <span>Cash Sales Ledger & Order Billings</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 mt-1">
            Transactions & Invoicing Ledger
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Audit completed cash transactions with product photos, reprint invoices, or execute controlled inventory refunds.
          </p>
        </div>

        {/* Financial Summary Badges */}
        <div className="flex items-center gap-3 bg-white p-2.5 px-4 rounded-xl border border-slate-200 shadow-2xs text-xs font-mono">
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-sans font-semibold">Completed Volume</div>
            <div className="font-bold text-slate-900 text-sm">{formatNpr(summary.totalRevenue)}</div>
          </div>
          <div className="h-6 w-px bg-slate-200" />
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-sans font-semibold">Paid Bills</div>
            <div className="font-bold text-emerald-700 text-sm">{summary.completedCount}</div>
          </div>
          {summary.reversedCount > 0 && (
            <>
              <div className="h-6 w-px bg-slate-200" />
              <div>
                <div className="text-[10px] text-slate-400 uppercase font-sans font-semibold">Cancelled</div>
                <div className="font-bold text-rose-700 text-sm">{summary.reversedCount}</div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder="Search invoice #, User ID, customer, order #, SKU..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
          />
        </div>

        <div>
          <select
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value as any);
              setCurrentPage(1);
            }}
            className="w-full py-1.5 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 font-medium"
          >
            <option value="all">All Dates</option>
            <option value="today">Today Only</option>
            <option value="week">Past 7 Days</option>
            <option value="month">Past 30 Days</option>
          </select>
        </div>

        <div>
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as any);
              setCurrentPage(1);
            }}
            className="w-full py-1.5 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 font-medium"
          >
            <option value="all">All Transaction Types</option>
            <option value="pos_cash">Direct Cash POS Bills</option>
            <option value="order_billing">Central Order Billings</option>
          </select>
        </div>

        <div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as any);
              setCurrentPage(1);
            }}
            className="w-full py-1.5 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 font-medium"
          >
            <option value="all">All Statuses</option>
            <option value="completed">Completed Sales Only</option>
            <option value="cancelled">Cancelled / Refunded Only</option>
          </select>
        </div>
      </div>

      {/* Sales Transactions Table with Photos & Details */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-3">Item Photo</th>
                <th className="py-3 px-3">Invoice & Order</th>
                <th className="py-3 px-3">Date & Time</th>
                <th className="py-3 px-3">Customer & User ID</th>
                <th className="py-3 px-3">Products & Variants</th>
                <th className="py-3 px-3 text-center">Type / Counter</th>
                <th className="py-3 px-3 text-right">Subtotal & Tax</th>
                <th className="py-3 px-3 text-right">Grand Total</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedSales.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-xs text-slate-500">
                    No cash sale records found matching your query.
                  </td>
                </tr>
              ) : (
                paginatedSales.map((s) => {
                  const firstItem = s.items[0];
                  const hasPhoto = Boolean(firstItem?.imageUrl);

                  return (
                    <tr key={s.id} className="hover:bg-slate-50/80 transition-colors">
                      {/* Product Photo Thumbnail */}
                      <td className="py-2.5 px-3">
                        {hasPhoto ? (
                          <img
                            src={firstItem.imageUrl}
                            alt={firstItem.productName}
                            className="w-10 h-10 object-cover rounded-lg border border-slate-200 bg-white shrink-0"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0" title="Neutral product placeholder">
                            <Shirt className="w-5 h-5 text-slate-400" />
                          </div>
                        )}
                      </td>

                      {/* Invoice & Order ID */}
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-bold text-slate-900">{s.invoiceNumber}</div>
                        {s.orderNumber ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold bg-amber-50 text-amber-900 border border-amber-200 px-1.5 py-0.2 rounded mt-0.5">
                            <FileText className="w-2.5 h-2.5" />
                            <span>{s.orderNumber}</span>
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400 font-mono">Direct POS</span>
                        )}
                      </td>

                      {/* Date & Time */}
                      <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px] whitespace-nowrap">
                        {s.timestamp.slice(0, 16).replace('T', ' ')}
                      </td>

                      {/* Customer Name & User ID */}
                      <td className="py-2.5 px-3 max-w-[170px]">
                        <div className="font-semibold text-slate-800 truncate">
                          {s.customerName || 'Walk-in Cash Buyer'}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 flex items-center gap-1 mt-0.5">
                          {s.customerSerial && (
                            <span className="bg-slate-100 px-1 rounded font-bold text-slate-700">
                              {s.customerSerial}
                            </span>
                          )}
                          {s.customerPhone && <span>{s.customerPhone}</span>}
                        </div>
                      </td>

                      {/* Products & Variants */}
                      <td className="py-2.5 px-3 max-w-[200px]">
                        <div className="font-medium text-slate-900 truncate">
                          {firstItem?.productName || 'Garment Pack'}
                          {s.items.length > 1 && (
                            <span className="text-[10px] text-slate-500 font-normal ml-1">
                              (+{s.items.length - 1} more)
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono truncate">
                          {firstItem ? `${firstItem.size} / ${firstItem.color}` : 'Standard'} · {s.items.reduce((sum, it) => sum + it.quantity, 0)} pcs total
                        </div>
                      </td>

                      {/* Type & Counter */}
                      <td className="py-2.5 px-3 text-center">
                        <span className="block text-[11px] font-semibold text-slate-700">
                          {s.orderId ? 'Order Billing' : 'Counter POS'}
                        </span>
                        <span className="block text-[10px] font-mono text-slate-400">
                          {s.billingCounterId || 'COUNTER-01'}
                        </span>
                      </td>

                      {/* Subtotal & Tax */}
                      <td className="py-2.5 px-3 text-right font-mono">
                        <div className="text-slate-600">{formatNpr(s.subtotal)}</div>
                        {s.taxAmount > 0 && (
                          <div className="text-[10px] text-slate-400">
                            VAT ({s.taxRatePercent}%): {formatNpr(s.taxAmount)}
                          </div>
                        )}
                      </td>

                      {/* Grand Total */}
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 text-sm whitespace-nowrap">
                        {formatNpr(s.grandTotal)}
                      </td>

                      {/* Status */}
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            s.status === 'completed'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          onClick={() => setSelectedSale(s)}
                          className="py-1 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold transition-colors inline-flex items-center gap-1 text-[11px] cursor-pointer"
                          title="View Invoice & Photos"
                        >
                          <Eye className="w-3 h-3 text-slate-600" />
                          <span>View</span>
                        </button>

                        {s.status === 'completed' && (
                          <button
                            onClick={() => {
                              setReversalTarget(s);
                              setReversalReason('');
                              setReversalError(null);
                            }}
                            className="py-1 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold transition-colors inline-flex items-center gap-1 text-[11px] cursor-pointer"
                            title="Reverse sale & restore variant stock"
                          >
                            <RotateCcw className="w-3 h-3 text-rose-600" />
                            <span>Refund</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {filteredSales.length > 0 && (
          <div className="p-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
            <Pagination
              currentPage={currentPage}
              totalItems={filteredSales.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
            />
            <div className="text-xs text-slate-500 font-mono">
              Showing {paginatedSales.length} of {filteredSales.length} transactions
            </div>
          </div>
        )}
      </div>

      {/* FULL TRANSACTION & INVOICE DETAIL MODAL WITH PHOTOS */}
      {selectedSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-2xl w-full border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="bg-slate-900 text-white p-4 px-6 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Receipt className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="font-bold text-sm">Invoice #{selectedSale.invoiceNumber}</h3>
                  <p className="text-[11px] text-slate-300">
                    {selectedSale.timestamp.slice(0, 16).replace('T', ' ')} · Payment: CASH
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrint}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  title="Print official receipt"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Receipt</span>
                </button>
                <button
                  onClick={() => setSelectedSale(null)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="p-6 space-y-5 overflow-y-auto flex-1 text-xs text-slate-800">
              {/* Business & Customer Header */}
              <div className="flex flex-col sm:flex-row justify-between border-b border-slate-200 pb-4 gap-4">
                <div>
                  {settings.companyLogoUrl && (
                    <img
                      src={settings.companyLogoUrl}
                      alt={settings.businessName}
                      className="h-10 w-auto max-w-[160px] object-contain mb-1.5"
                    />
                  )}
                  <h4 className="font-bold text-[#143f2c] text-base">{settings.businessName}</h4>
                  <p className="text-[#c6a87b] text-[10px] font-semibold tracking-wide">
                    {settings.slogan || 'Style. Quality. Elegance.'}
                  </p>
                  <p className="text-slate-500 text-[11px]">{settings.tradingName}</p>
                  <p className="text-slate-500 text-[11px]">{settings.address}</p>
                  <p className="text-slate-500 text-[11px]">GSTIN / Tax ID: {settings.panVatNumber}</p>
                  {selectedSale.billingCounterId && (
                    <p className="text-slate-400 text-[10px] font-mono mt-1">
                      Counter: {selectedSale.billingCounterId} · Staff: {selectedSale.staffName || 'Admin Desk'}
                    </p>
                  )}
                </div>

                <div className="sm:text-right">
                  <div className="text-[10px] text-slate-400 font-semibold uppercase">Billed To Customer</div>
                  <div className="font-bold text-slate-900">{selectedSale.customerName || 'Walk-in Cash Buyer'}</div>
                  {selectedSale.customerSerial && (
                    <div className="text-slate-700 font-mono text-[11px]">
                      User ID: <strong>{selectedSale.customerSerial}</strong>
                    </div>
                  )}
                  {selectedSale.customerPhone && (
                    <div className="text-slate-500 text-[11px]">{selectedSale.customerPhone}</div>
                  )}
                  {selectedSale.orderNumber && (
                    <div className="mt-1">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-mono font-bold">
                        <FileText className="w-3 h-3" />
                        <span>Source Order: #{selectedSale.orderNumber}</span>
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Items Table with Product Thumbnails */}
              <div>
                <h5 className="font-bold text-slate-900 mb-2 uppercase tracking-wider text-[10px]">
                  Billed Line Items ({selectedSale.items.length})
                </h5>
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold text-[11px]">
                        <th className="py-2.5 px-3">Item Photo</th>
                        <th className="py-2.5 px-3">Garment Description</th>
                        <th className="py-2.5 px-3 text-center">Variant (Size/Color)</th>
                        <th className="py-2.5 px-3 text-right">Unit Price</th>
                        <th className="py-2.5 px-3 text-right">Qty</th>
                        <th className="py-2.5 px-3 text-right">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedSale.items.map((it, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/50">
                          <td className="py-2 px-3">
                            {it.imageUrl ? (
                              <img
                                src={it.imageUrl}
                                alt={it.productName}
                                className="w-9 h-9 object-cover rounded-md border border-slate-200 bg-white"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                                <Shirt className="w-4 h-4 text-slate-400" />
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900">{it.productName}</div>
                            <div className="text-[10px] text-slate-400 font-mono">SKU: {it.sku}</div>
                          </td>
                          <td className="py-2 px-3 text-center text-slate-700 font-mono">
                            <span className="font-semibold">{it.size}</span> / <span>{it.color}</span>
                            {it.design && <span className="block text-[10px] text-slate-400">{it.design}</span>}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-slate-700">
                            {formatNpr(it.unitPrice)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                            {it.quantity} {it.unit || 'pcs'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                            {formatNpr(it.lineTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Totals Calculation */}
              <div className="border-t border-slate-200 pt-3 space-y-1.5 text-xs bg-slate-50 p-4 rounded-xl border">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal:</span>
                  <span className="font-mono font-semibold">{formatNpr(selectedSale.subtotal)}</span>
                </div>
                {selectedSale.discountTotal > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Discount:</span>
                    <span className="font-mono text-rose-600">-{formatNpr(selectedSale.discountTotal)}</span>
                  </div>
                )}
                {selectedSale.taxAmount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>VAT ({selectedSale.taxRatePercent}%):</span>
                    <span className="font-mono font-semibold">{formatNpr(selectedSale.taxAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-bold text-slate-900 border-t border-slate-200 pt-2">
                  <span>Grand Total (Cash):</span>
                  <span className="font-mono text-lg">{formatNpr(selectedSale.grandTotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600 pt-1">
                  <span>Cash Received:</span>
                  <span className="font-mono">{formatNpr(selectedSale.cashReceived)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Change Returned:</span>
                  <span className="font-mono font-bold text-emerald-700">{formatNpr(selectedSale.changeReturned)}</span>
                </div>
              </div>

              {selectedSale.status === 'cancelled' && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    <span>Transaction Reversed & Inventory Restored</span>
                  </div>
                  <p className="text-[11px]">
                    Reversed at: {selectedSale.reversedAt?.slice(0, 16).replace('T', ' ')}
                  </p>
                  <p className="text-[11px]">
                    Reason: {selectedSale.reversalReason || 'No reason recorded.'}
                  </p>
                </div>
              )}

              {/* Footer Note */}
              <div className="text-center text-[11px] text-slate-400 border-t border-slate-100 pt-3">
                {settings.invoiceFooterNote}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reversal Confirmation Modal */}
      {reversalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in duration-150">
            <div className="bg-rose-900 text-white p-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-5 h-5 text-amber-300" />
                <h3 className="font-bold text-sm">Reverse Cash Sale {reversalTarget.invoiceNumber}</h3>
              </div>
              <button
                onClick={() => setReversalTarget(null)}
                className="text-rose-200 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleExecuteReversal} className="p-5 space-y-4 text-xs">
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl text-xs space-y-1">
                <strong>Attention: Controlled Reversal</strong>
                <p className="text-[11px] leading-relaxed">
                  Reversing this invoice ({formatNpr(reversalTarget.grandTotal)}) will automatically restore all
                  item quantities ({reversalTarget.items.reduce((s, it) => s + it.quantity, 0)} pieces) back into the
                  corresponding variant inventory and log an audit movement.
                </p>
              </div>

              {reversalError && (
                <div className="p-3 bg-rose-100 border border-rose-300 text-rose-900 rounded-xl">
                  {reversalError}
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Reason for Cancellation / Return <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                  placeholder="e.g. Buyer exchange, defective stitching, billing quantity typo"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReversalTarget(null)}
                  className="px-3 py-1.5 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 cursor-pointer font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingReversal}
                  className="px-4 py-1.5 bg-rose-600 text-white rounded-xl font-bold hover:bg-rose-700 disabled:bg-slate-400 cursor-pointer"
                >
                  {isSubmittingReversal ? 'Restoring Stock...' : 'Confirm Reversal & Restore Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
