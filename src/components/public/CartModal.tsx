/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { useWholesale } from '../../context/WholesaleContext';
import { formatNpr } from '../../i18n';
import { clothingDb } from '../../db/indexedDb';
import { EntitlementLedgerRecord } from '../../types';
import { validatePurchaseLimits } from '../../utils/purchaseLimitEngine';
import { X, Trash2, AlertTriangle, ShieldCheck, ArrowRight, CheckCircle2, ShoppingBag, MessageCircle } from 'lucide-react';

interface CartModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenAuth: () => void;
}

export const CartModal: React.FC<CartModalProps> = ({ isOpen, onClose, onOpenAuth }) => {
  const {
    cart,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    getCartSubtotal,
    getCartVatAmount,
    getCartTotal,
    companySettings,
    currentCustomer,
    submitOrder,
    refreshCartWithLiveProducts,
  } = useWholesale();

  const [shippingAddress, setShippingAddress] = useState(
    currentCustomer?.businessAddress || ''
  );
  const [contactPhone, setContactPhone] = useState(
    currentCustomer?.phone || ''
  );
  const [orderNotes, setOrderNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [orderSuccessId, setOrderSuccessId] = useState<string | null>(null);
  const [cbfLimits, setCbfLimits] = useState<{ C: number | null; B: number | null; F: number | null }>({
    C: 101000,
    B: 35000,
    F: 7000,
  });
  const [liveEntitlement, setLiveEntitlement] = useState<EntitlementLedgerRecord | null>(null);

  useEffect(() => {
    if (isOpen) {
      clothingDb.getCbfAmounts().then(setCbfLimits).catch(console.error);
      refreshCartWithLiveProducts().catch(console.error);
      if (currentCustomer?.id) {
        clothingDb
          .ensureCustomerEntitlement(currentCustomer.id, currentCustomer.category)
          .then(setLiveEntitlement)
          .catch(() => setLiveEntitlement(null));
      } else {
        setLiveEntitlement(null);
      }
    }
  }, [isOpen, currentCustomer?.id, currentCustomer?.category]);

  if (!isOpen) return null;

  const subtotal = getCartSubtotal();
  const vat = getCartVatAmount();
  const total = getCartTotal();

  // Validate stock per item
  const itemsWithStockIssue = cart.filter((item) => {
    const avail = item.availableStock ?? item.product.availableStock ?? 0;
    const requested = item.quantityPieces || item.quantityPacks || 1;
    return item.isAvailable === false || avail < requested;
  });
  const hasStockIssue = itemsWithStockIssue.length > 0;

  const customerCategory = currentCustomer?.category || 'C';
  // Use trusted backend limits from cbfAmounts with fallback
  const backendLimit = cbfLimits[customerCategory];
  const categoryLimit = backendLimit !== undefined && backendLimit !== null
    ? backendLimit
    : (companySettings.categoryLimits[customerCategory] || 101000);

  // P007: Purchase Limit is ALWAYS GST-exclusive (GST never consumes Purchase Limit).
  const evaluationAmount = subtotal;
  const totalCartPieces = cart.reduce((sum, item) => sum + (item.quantityPieces || item.quantityPacks || 1), 0);

  const hasStructuredLimit = Boolean(
    liveEntitlement &&
      (liveEntitlement.totalValueLimitNpr > 0 ||
        (liveEntitlement.maxTotalQuantity || 0) > 0 ||
        liveEntitlement.skuQuotas.length > 0)
  );

  const limitCheck = hasStructuredLimit
    ? validatePurchaseLimits({
        entitlement: liveEntitlement,
        items: cart.map((item) => ({
          productId: item.product.id,
          sku: item.product.sku,
          productName: item.product.name,
          category: item.product.category,
          quantity: item.quantityPieces || item.quantityPacks || 1,
          unitPrice: item.product.wholesalePriceNpr,
        })),
        orderGrandTotal: evaluationAmount,
      })
    : null;

  const isLimitExceeded = limitCheck ? !limitCheck.allowed : evaluationAmount > categoryLimit;
  const remainingLimit = limitCheck
    ? limitCheck.summary.remainingAmount
    : Math.max(0, categoryLimit - evaluationAmount);
  const limitBlockedMessage =
    limitCheck && limitCheck.reasons.length > 0
      ? limitCheck.reasons[0]
      : 'Almost there! Your current selection is above your available purchase limit. Please adjust quantities or contact our team for assistance.';

  const isPendingApproval = currentCustomer?.status === 'pending' || (currentCustomer as any)?.approvalStatus === 'pending';
  const isRejected = currentCustomer?.status === 'rejected' || (currentCustomer as any)?.approvalStatus === 'rejected';
  const cStat = String(currentCustomer?.status || '');
  const isSuspended =
    cStat === 'suspended' ||
    cStat === 'deactivated' ||
    cStat === 'inactive' ||
    cStat === 'reactivation_pending' ||
    (currentCustomer as any)?.approvalStatus === 'suspended';
  const isArchived = Boolean((currentCustomer as any)?.isArchived);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!currentCustomer) {
      onOpenAuth();
      return;
    }

    if (isArchived) {
      setErrorMsg('Your wholesale account has been archived by administration. Please contact our desk to reactivate.');
      return;
    }

    if (isPendingApproval) {
      setErrorMsg('Your wholesale buyer registration is currently pending admin review. You will be able to submit online bulk orders once your account is verified. You can also enquire on WhatsApp in the meantime.');
      return;
    }

    if (isRejected) {
      setErrorMsg('Your wholesale account application was not approved. Please reach out to our administration desk for assistance.');
      return;
    }

    if (isSuspended) {
      setErrorMsg(`Your wholesale buyer account status is currently "${cStat.replace('_', ' ')}". Please submit a reactivation request from your Member Account panel before placing new orders.`);
      return;
    }

    if (hasStockIssue) {
      const issueNames = itemsWithStockIssue.map((i) => i.product.name).join(', ');
      setErrorMsg(`Insufficient stock for: ${issueNames}. Please adjust piece quantities to available stock.`);
      return;
    }

    if (isLimitExceeded) {
      setErrorMsg(limitBlockedMessage);
      return;
    }

    const res = await submitOrder(shippingAddress, contactPhone, orderNotes);
    if (!res.success) {
      setErrorMsg(res.error || 'Failed to submit order');
    } else {
      setOrderSuccessId(res.orderId || 'SUCCESS');
    }
  };

  const handleWhatsAppEnquiry = () => {
    const rawPhone = companySettings.primaryPhone || '';
    const phone = rawPhone.replace(/[^0-9+]/g, '');
    const cleanPhone = phone.startsWith('+') ? phone.slice(1) : phone;
    const lines = [
      `*ELEVA TEXTILE PVT LTD — BULK ORDER INQUIRY*`,
      `Customer: ${currentCustomer?.name || 'Wholesale Buyer'} (${currentCustomer?.businessName || 'Store'})`,
      `Date: ${new Date().toLocaleDateString('en-IN')}`,
      `--------------------------------`,
      ...cart.map((item) => {
        const qty = item.quantityPieces || item.quantityPacks || 1;
        const size = item.selectedSize ? ` [${item.selectedSize}]` : '';
        const color = item.selectedColor ? ` (${item.selectedColor})` : '';
        return `• ${item.product.name}${size}${color} x ${qty} pcs = ₹${(qty * item.product.wholesalePriceNpr).toLocaleString('en-IN')}`;
      }),
      `--------------------------------`,
      `*Total Estimated Value:* ₹${total.toLocaleString('en-IN')}`,
      orderNotes ? `Notes: ${orderNotes}` : '',
    ].filter(Boolean).join('\n');

    const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(lines)}`;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#143f2c]/65">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden border border-[#d8d1c2]">
        {/* Header */}
        <div className="px-6 py-4 bg-[#143f2c] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#efebe0] text-[#143f2c] flex items-center justify-center font-bold">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">Wholesale Garment Cart</h2>
              <p className="text-xs text-[#efebe0]/80">
                Bulk order placement & variant piece selection
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[#efebe0]/80 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer transition-colors"
            aria-label="Close cart"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {orderSuccessId ? (
          <div className="p-8 text-center space-y-4">
            <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h3 className="text-xl font-bold text-slate-900">Wholesale Order Submitted!</h3>
            <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              Your bulk order has been securely registered in the system under order ID: 
              <strong className="block text-slate-900 font-mono mt-1 font-bold">{orderSuccessId}</strong>
            </p>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 max-w-md mx-auto text-left space-y-1">
              <p><strong>Status:</strong> Pending Approval (Awaiting Admin Review)</p>
              <p><strong>Note:</strong> Inventory stock is not deducted until official invoice is generated by Admin desk.</p>
            </div>
            <div className="pt-4 flex justify-center gap-3">
              <button
                onClick={() => {
                  setOrderSuccessId(null);
                  onClose();
                }}
                className="px-6 py-2.5 bg-slate-900 text-white text-xs font-semibold rounded-xl hover:bg-slate-800 cursor-pointer"
              >
                Return to Product Catalogue
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Customer Tier & Limit Banner */}
            <div
              className={`p-4 rounded-xl border text-xs ${
                isPendingApproval || isRejected || isSuspended || isArchived
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : isLimitExceeded
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-[#efebe0] border-[#c6a87b]/20 text-[#143f2c]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#143f2c]" />
                  <span>
                    Wholesale Buyer: <strong>{currentCustomer?.businessName || currentCustomer?.name || 'Verified Partner'}</strong>
                    {currentCustomer?.serialNumber && (
                      <span className="ml-1.5 font-mono text-[11px] bg-white text-[#143f2c] px-1.5 py-0.5 rounded border border-[#d8d1c2] font-bold">
                        {currentCustomer.serialNumber}
                      </span>
                    )}
                  </span>
                </div>
                <div>
                  Wholesale Status:{' '}
                  {isArchived ? (
                    <span className="text-slate-700 font-bold bg-slate-200 px-2 py-0.5 rounded-full text-[10px]">Archived</span>
                  ) : isPendingApproval ? (
                    <span className="text-amber-800 font-bold bg-amber-100 px-2 py-0.5 rounded-full text-[10px]">Pending Admin Review</span>
                  ) : isRejected ? (
                    <span className="text-rose-700 font-bold bg-rose-100 px-2 py-0.5 rounded-full text-[10px]">Verification Declined</span>
                  ) : isSuspended ? (
                    <span className="text-rose-700 font-bold bg-rose-100 px-2 py-0.5 rounded-full text-[10px] capitalize">
                      {cStat.replace('_', ' ')}
                    </span>
                  ) : (
                    <span className="text-emerald-700 font-bold bg-emerald-100 px-2 py-0.5 rounded-full text-[10px]">Verified Buyer</span>
                  )}
                </div>
              </div>

              {isPendingApproval && (
                <div className="mt-2.5 p-2.5 bg-amber-100/80 border border-amber-300 rounded-lg text-amber-900 text-xs">
                  Your buyer account is awaiting administrator approval. You can browse catalogue prices, but order submission will activate once verified.
                </div>
              )}

              {limitCheck && (
                <div className="mt-3 pt-3 border-t border-[#d8d1c2]/80 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-[#d8d1c2]/60">
                    <span className="text-[10px] text-slate-500 block">Total Limit</span>
                    <strong className="font-mono text-[#143f2c]">{formatNpr(limitCheck.summary.totalAmountLimit)}</strong>
                  </div>
                  <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-[#d8d1c2]/60">
                    <span className="text-[10px] text-slate-500 block">Used</span>
                    <strong className="font-mono text-[#143f2c]">{formatNpr(limitCheck.summary.usedAmount)}</strong>
                  </div>
                  <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-[#d8d1c2]/60">
                    <span className="text-[10px] text-slate-500 block">Pending</span>
                    <strong className="font-mono text-amber-800">{formatNpr(limitCheck.summary.pendingAmount)}</strong>
                  </div>
                  <div className="bg-[#143f2c] text-[#efebe0] rounded-lg px-2.5 py-1.5">
                    <span className="text-[10px] text-[#c6a87b] block">Remaining</span>
                    <strong className="font-mono text-white">{formatNpr(remainingLimit)}</strong>
                  </div>
                </div>
              )}

              <div className="mt-3 pt-3 border-t border-[#d8d1c2]/60 flex flex-wrap items-center justify-between gap-2">
                <div>
                  Current Cart:{' '}
                  <strong className="font-mono text-slate-950 font-bold">{formatNpr(evaluationAmount)}</strong>
                  <span className="text-slate-500 ml-1">({totalCartPieces} pcs)</span>
                </div>
                <div>
                  Limit Status:{' '}
                  <strong className={`font-semibold ${isPendingApproval ? 'text-amber-700' : isLimitExceeded ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {isPendingApproval ? 'Verification In Progress' : isLimitExceeded ? 'Exceeds Available Limit' : 'Within Available Limit'}
                  </strong>
                </div>
              </div>

              {limitCheck?.summary.hasQuantityLimit && (
                <div className="mt-1.5 text-[11px] text-[#143f2c]/80">
                  Quantity Limit: <strong>{limitCheck.summary.remainingQuantity} pcs remaining</strong> (Total {limitCheck.summary.totalQuantityLimit} · Used {limitCheck.summary.usedQuantity} · Pending {limitCheck.summary.pendingQuantity})
                </div>
              )}

              {!isPendingApproval && !isRejected && (
                <>
                  {isLimitExceeded ? (
                    <div className="mt-2.5 p-2 bg-rose-100/70 border border-rose-300 rounded-lg text-rose-800 flex items-center gap-2 font-medium">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                      <span>{limitBlockedMessage}</span>
                    </div>
                  ) : cart.length > 0 ? (
                    <div className="mt-2.5 p-2 bg-emerald-100/70 border border-emerald-300 rounded-lg text-emerald-900 flex items-center gap-2 font-medium">
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                      <span>Your selection is within your purchase limit and ready to submit.</span>
                    </div>
                  ) : null}
                </>
              )}
            </div>

            {errorMsg && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Cart Items List */}
            {cart.length === 0 ? (
              <div className="text-center py-12 text-slate-500 text-sm">
                Your wholesale cart is empty. Add garment packs from the catalogue.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex justify-between items-center text-xs font-semibold text-slate-500 uppercase tracking-wider pb-1 border-b border-slate-100">
                  <span>Selected Garments & Variants</span>
                  <button
                    onClick={clearCart}
                    className="text-rose-600 hover:text-rose-700 text-xs font-normal underline cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>

                {cart.map((item, idx) => {
                  const pieceQty = item.quantityPieces || item.quantityPacks || 1;
                  const variantKey = `${item.selectedSize || 'std'}-${item.selectedColor || 'std'}`;
                  const lineTotal = item.product.wholesalePriceNpr * pieceQty;
                  const liveStock = item.availableStock ?? item.product.availableStock ?? 0;
                  const isItemOutOfStock = item.isAvailable === false || liveStock <= 0;
                  const isItemOverStock = pieceQty > liveStock;

                  return (
                    <div
                      key={`${item.product.id}-${variantKey}-${idx}`}
                      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border ${
                        isItemOutOfStock
                          ? 'bg-rose-50/70 border-rose-200'
                          : isItemOverStock
                          ? 'bg-amber-50/70 border-amber-200'
                          : 'bg-slate-50 border-slate-200/70'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={item.product.images?.[0] || '/images/catalogue/mens_blazer_shirt.jpg'}
                          alt={item.product.name}
                          loading="lazy"
                          decoding="async"
                          className="w-12 h-12 object-cover rounded-lg bg-white shrink-0 border border-slate-200"
                          referrerPolicy="no-referrer"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate flex items-center gap-2">
                            <span>{item.product.name}</span>
                            {isItemOutOfStock ? (
                              <span className="text-[10px] bg-rose-100 text-rose-800 border border-rose-300 px-1.5 py-0.2 rounded font-semibold">
                                Out of Stock
                              </span>
                            ) : isItemOverStock ? (
                              <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-0.2 rounded font-semibold">
                                Only {liveStock} pcs available
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-slate-500 flex flex-wrap gap-2 items-center mt-0.5 font-mono">
                            <span>SKU: {item.product.sku}</span>
                            <span>·</span>
                            <span className="bg-white px-1.5 py-0.5 rounded border border-slate-200 text-slate-700 font-sans font-medium text-[10px]">
                              Size: {item.selectedSize || (item as any).size || 'Standard'}
                            </span>
                            <span>·</span>
                            <span className="bg-white px-1.5 py-0.5 rounded border border-slate-200 text-slate-700 font-sans font-medium text-[10px]">
                              Color: {item.selectedColor || (item as any).color || 'Multi'}
                            </span>
                            <span>·</span>
                            <span className="text-slate-500 font-sans text-[10px]">
                              Available: <strong className="font-mono">{liveStock} pcs</strong>
                            </span>
                          </div>
                          <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                            {formatNpr(item.product.wholesalePriceNpr)} <span className="font-normal text-slate-500">per piece</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/60">
                        {/* Piece quantity stepper */}
                        <div className="flex items-center border border-slate-300 rounded-lg bg-white shadow-xs">
                          <button
                            type="button"
                            onClick={() => updateCartQuantity(item.product.id, pieceQty - 1, variantKey)}
                            className="px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                            aria-label="Decrease pieces"
                          >
                            -
                          </button>
                          <span className="px-2.5 py-1 text-xs font-mono font-bold text-slate-900 min-w-8 text-center">
                            {pieceQty} pcs
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQuantity(item.product.id, pieceQty + 1, variantKey)}
                            className="px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                            aria-label="Increase pieces"
                          >
                            +
                          </button>
                        </div>

                        <div className="text-right min-w-20">
                          <div className="text-xs font-mono font-bold text-slate-900">
                            {formatNpr(lineTotal)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            ({pieceQty} {pieceQty === 1 ? 'piece' : 'pieces'})
                          </div>
                        </div>

                        <button
                          onClick={() => removeFromCart(item.product.id, variantKey)}
                          className="text-slate-400 hover:text-rose-600 p-1.5 cursor-pointer rounded-lg hover:bg-rose-50"
                          aria-label="Remove item"
                          title="Remove from cart"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {/* Subtotal & VAT Breakdown */}
                <div className="p-4 bg-slate-100/70 rounded-xl space-y-2 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Wholesale Subtotal (Taxable)</span>
                    <span className="font-mono font-semibold text-slate-900">{formatNpr(subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Applicable Tax ({companySettings.defaultVatPercent}%)</span>
                    <span className="font-mono font-semibold text-slate-900">{formatNpr(vat)}</span>
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-bold text-slate-900">
                    <span>Grand Total Payable</span>
                    <span className="font-mono text-base">{formatNpr(total)}</span>
                  </div>
                </div>

                {/* Shipping & Delivery Form */}
                <form onSubmit={handleSubmit} className="pt-4 border-t border-slate-200 space-y-3">
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Dispatch Delivery Address & Transport Details
                  </h4>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Store Address / Cargo Destination Counter *
                    </label>
                    <input
                      type="text"
                      required
                      value={shippingAddress}
                      onChange={(e) => setShippingAddress(e.target.value)}
                      placeholder="Enter delivery showroom or transport hub address"
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#143f2c]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        Contact Phone for Dispatch *
                      </label>
                      <input
                        type="tel"
                        required
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                        placeholder="Enter contact phone number"
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        Packaging / Transport Instruction
                      </label>
                      <input
                        type="text"
                        value={orderNotes}
                        onChange={(e) => setOrderNotes(e.target.value)}
                        placeholder="e.g. Standard carton packing, transport notes"
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                      />
                    </div>
                  </div>

                  {/* Submission & WhatsApp Action Buttons */}
                  <div className="pt-2 flex flex-col gap-2">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        onClick={onClose}
                        className="min-h-[44px] py-3 px-4 rounded-lg text-xs font-bold border border-[#d8d1c2] text-[#1f2d27] hover:bg-[#efebe0] cursor-pointer"
                      >
                        Continue Shopping
                      </button>

                      <button
                        type="submit"
                        disabled={isPendingApproval || isRejected || isSuspended || isArchived || isLimitExceeded || cart.length === 0 || hasStockIssue}
                        className={`flex-1 min-h-[44px] py-3 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                          isPendingApproval || isRejected || isSuspended || isArchived || isLimitExceeded || cart.length === 0 || hasStockIssue
                            ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                            : 'bg-[#143f2c] hover:bg-[#143f2c]/90 text-white shadow-sm'
                        }`}
                      >
                        <span>
                          {isArchived
                            ? 'Account Archived'
                            : isSuspended
                            ? 'Account Suspended'
                            : isPendingApproval
                            ? 'Awaiting Admin Approval to Order'
                            : isRejected
                            ? 'Account Verification Declined'
                            : hasStockIssue
                            ? 'Adjust Quantities to Match Available Stock'
                            : `Submit Wholesale Order (${formatNpr(total)})`}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleWhatsAppEnquiry}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl text-xs font-bold bg-[#c6a87b] hover:bg-[#143f2c] text-[#143f2c] hover:text-[#efebe0] flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>Inquire / Send Cart Summary via WhatsApp</span>
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
