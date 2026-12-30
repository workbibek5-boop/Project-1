/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useWholesale } from '../../context/WholesaleContext';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { clothingDb } from '../../db/indexedDb';
import { safeStorage } from '../../utils/safeStorage';
import { formatNpr } from '../../i18n';
import { Search, Filter, ShoppingBag, Check, AlertTriangle, ShieldCheck, Phone, Package } from 'lucide-react';
import { Product, CustomerCategory, EntitlementLedgerRecord } from '../../types';
import { validatePurchaseLimits, computePurchaseLimitSummary } from '../../utils/purchaseLimitEngine';
import {
  getPricingCategoryLabel,
  normalizePricingCategory,
  resolveCustomerCategoryRate,
} from '../../utils/categoryPricing';

interface CatalogueSectionProps {
  currentCategory?: CustomerCategory;
  userSerial?: string;
}

interface CatalogueProductCardProps {
  prod: Product;
  lowStockThreshold: number;
  hideTierPricing?: boolean;
  activeSerial: string;
  isAdded: boolean;
  onAddToCart: (prod: Product, qty: number, size: string, color: string) => void;
  onWhatsAppEnquiry: (prod: Product) => void;
}

const CatalogueProductCard: React.FC<CatalogueProductCardProps> = React.memo(({
  prod,
  lowStockThreshold,
  hideTierPricing,
  activeSerial,
  isAdded,
  onAddToCart,
  onWhatsAppEnquiry,
}) => {
  const sizes = useMemo(
    () => (prod.sizeRun ? prod.sizeRun.split(',').map((s) => s.trim()).filter(Boolean) : ['Standard']),
    [prod.sizeRun]
  );
  const colors = useMemo(
    () => (prod.colorVariants && prod.colorVariants.length > 0 ? prod.colorVariants : ['Standard']),
    [prod.colorVariants]
  );

  const [chosenSize, setChosenSize] = useState<string>(sizes[0] || 'Standard');
  const [chosenColor, setChosenColor] = useState<string>(colors[0] || 'Standard');
  const [currentQty, setCurrentQty] = useState<number>(1);
  const [imgFailed, setImgFailed] = useState<boolean>(false);

  const effectiveSize = sizes.includes(chosenSize) ? chosenSize : sizes[0] || 'Standard';
  const effectiveColor = colors.includes(chosenColor) ? chosenColor : colors[0] || 'Standard';

  const selectedVariant = prod.variants?.find(
    (v) =>
      v.size.toLowerCase() === effectiveSize.toLowerCase() &&
      v.color.toLowerCase() === effectiveColor.toLowerCase()
  );
  const variantStock = selectedVariant !== undefined ? selectedVariant.stock : prod.availableStock;
  const isOutOfStock = prod.availableStock <= 0;
  const isLowStock = !isOutOfStock && prod.availableStock <= lowStockThreshold;
  const isVariantOutOfStock = variantStock <= 0;
  const lineTotal = prod.wholesalePriceNpr * currentQty;

  return (
    <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs flex flex-col justify-between hover:border-[#c6a87b]/40 hover:shadow-md transition-colors">
      {/* Product Image & Badges */}
      <div className="relative aspect-[3/4] bg-[#efebe0]/60 overflow-hidden">
        {!imgFailed && prod.images[0] ? (
          <img
            src={prod.images[0]}
            alt={prod.name}
            className="w-full h-full object-cover object-top transition-transform duration-300 hover:scale-[1.02]"
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#efebe0] text-[#143f2c]/60 p-4 text-center">
            <Package className="w-10 h-10 mb-2" />
            <span className="text-xs font-mono font-bold text-[#143f2c]">{prod.sku}</span>
            <span className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">{prod.category}</span>
          </div>
        )}
        <div className="absolute top-3 left-3 bg-[#143f2c]/90 text-white text-[11px] font-mono px-2.5 py-0.5 rounded-lg border border-white/15">
          {prod.sku}
        </div>
        <div className="absolute top-3 right-3 bg-white/95 text-[#143f2c] text-[11px] font-bold px-2 py-0.5 rounded-lg shadow-xs border border-[#d8d1c2]">
          MOQ: {prod.minOrderQuantity} {prod.minOrderQuantity === 1 ? 'pc' : 'pcs'}
        </div>

        {/* Stock Status Badge */}
        <div className="absolute bottom-3 left-3">
          {isOutOfStock ? (
            <span className="px-2.5 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-bold shadow-xs">
              Out of Stock
            </span>
          ) : isLowStock ? (
            <span className="px-2.5 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[10px] font-bold shadow-xs">
              Low Stock ({prod.availableStock} left)
            </span>
          ) : (
            <span className="px-2.5 py-0.5 rounded-md bg-[#143f2c] text-[#efebe0] text-[10px] font-semibold shadow-xs">
              In Stock ({prod.availableStock} pcs)
            </span>
          )}
        </div>
      </div>

      {/* Details */}
      <div className="p-5 flex-1 flex flex-col justify-between">
        <div>
          <div className="text-[11px] font-bold text-[#143f2c] uppercase tracking-wider">
            {prod.category}
          </div>
          <h3 className="mt-1 text-base font-bold text-[#143f2c] leading-snug">
            {prod.name}
          </h3>
          <p className="mt-1.5 text-xs text-slate-500 line-clamp-2 leading-relaxed">
            {prod.description}
          </p>

          <div className="space-y-3 mt-4">
            <div className="p-3 bg-[#efebe0]/70 rounded-xl text-xs space-y-2.5 border border-[#d8d1c2]">
              {/* Sizes */}
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Size: <strong className="text-[#143f2c]">{effectiveSize}</strong>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {sizes.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setChosenSize(s)}
                      className={`min-h-[32px] px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-colors cursor-pointer ${
                        effectiveSize === s
                          ? 'bg-[#143f2c] text-white border-[#143f2c]'
                          : 'bg-white text-[#26364A] border-[#d8d1c2] hover:bg-[#efebe0]'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Colors */}
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Colour: <strong className="text-[#143f2c]">{effectiveColor}</strong>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {colors.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setChosenColor(c)}
                      className={`min-h-[32px] px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer ${
                        effectiveColor === c
                          ? 'bg-[#c6a87b] text-[#143f2c] font-bold border-[#c6a87b]'
                          : 'bg-white text-[#26364A] border-[#d8d1c2] hover:bg-[#efebe0]'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-1.5 border-t border-[#d8d1c2] flex justify-between text-[11px]">
                <span className="text-slate-500">Fabric:</span>
                <span className="text-[#26364A] font-medium text-right truncate max-w-[170px]">
                  {prod.fabricComposition}
                </span>
              </div>
            </div>

            {/* Piece Quantity Stepper */}
            {!isOutOfStock && !isVariantOutOfStock && (
              <div className="flex items-center justify-between gap-2 p-2 bg-[#efebe0]/50 border border-[#d8d1c2] rounded-xl">
                <span className="text-[11px] font-semibold text-[#143f2c]">Quantity (Pieces):</span>
                <div className="flex items-center border border-[#d8d1c2] rounded-lg bg-white overflow-hidden shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setCurrentQty((q) => Math.max(1, q - 1))}
                    className="min-w-[36px] min-h-[36px] px-2.5 py-1 text-[#143f2c] hover:bg-[#efebe0] font-bold text-xs cursor-pointer"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min="1"
                    max={variantStock}
                    value={currentQty}
                    onChange={(e) =>
                      setCurrentQty(Math.max(1, Math.min(variantStock, parseInt(e.target.value, 10) || 1)))
                    }
                    className="w-12 text-center text-xs font-mono font-bold text-[#143f2c] border-x border-[#d8d1c2] py-1.5 focus:outline-none tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setCurrentQty((q) => Math.min(variantStock, q + 1))}
                    className="min-w-[36px] min-h-[36px] px-2.5 py-1 text-[#143f2c] hover:bg-[#efebe0] font-bold text-xs cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>
            )}

            {/* Price & Action */}
            <div className="pt-3 border-t border-[#d8d1c2]">
              <div className="flex items-baseline justify-between mb-3">
                <div>
                  <span className="text-[10px] text-slate-400 block font-medium">Price per Piece</span>
                  {hideTierPricing && !activeSerial ? (
                    <div className="flex items-center gap-1.5 mt-1">
                      <span className="text-xs font-semibold text-[#143f2c] bg-[#efebe0] px-2 py-0.5 rounded-md border border-[#c6a87b]/20">
                        Wholesale Login Required
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-lg sm:text-xl font-bold font-mono text-[#143f2c] tabular-nums">
                        {formatNpr(prod.wholesalePriceNpr)}
                      </span>
                      <span className="text-xs text-slate-500 font-normal">/ piece</span>
                    </div>
                  )}
                </div>
                <div className="text-right text-xs">
                  <span className="text-slate-400 block text-[10px]">
                    {currentQty > 1 ? `Total (${currentQty} pcs)` : `Available (${effectiveSize}/${effectiveColor})`}
                  </span>
                  <span className="font-mono font-bold text-[#143f2c] tabular-nums">
                    {hideTierPricing && !activeSerial
                      ? `${variantStock} pcs`
                      : currentQty > 1 ? formatNpr(lineTotal) : `${variantStock} pcs`}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  onClick={() => onAddToCart(prod, Math.min(currentQty, variantStock), effectiveSize, effectiveColor)}
                  disabled={isOutOfStock || isVariantOutOfStock}
                  className={`w-full min-h-[44px] py-2.5 px-4 text-xs font-bold rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    isAdded
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : isOutOfStock || isVariantOutOfStock
                      ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-[#d8d1c2]'
                      : 'bg-[#143f2c] hover:bg-[#143f2c]/90 text-white shadow-2xs hover:shadow-xs'
                  }`}
                >
                  {isAdded ? (
                    <>
                      <Check className="w-4 h-4 text-white" />
                      <span>Added {currentQty} pc(s) to Cart</span>
                    </>
                  ) : isOutOfStock ? (
                    <span>Currently Sold Out</span>
                  ) : isVariantOutOfStock ? (
                    <span>Sold Out in {effectiveSize} / {effectiveColor}</span>
                  ) : (
                    <>
                      <ShoppingBag className="w-4 h-4 text-[#efebe0]" />
                      <span>Add {currentQty} Piece{currentQty > 1 ? 's' : ''} to Cart ({formatNpr(lineTotal)})</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onWhatsAppEnquiry(prod)}
                  className="w-full min-h-[40px] py-2 px-3 text-[11px] font-semibold text-[#143f2c] hover:bg-[#efebe0] bg-[#efebe0]/50 border border-[#d8d1c2] rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Phone className="w-3 h-3 text-[#143f2c]" />
                  <span>Enquire on WhatsApp</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

const INITIAL_PAGE_SIZE = 18;

export const CatalogueSection: React.FC<CatalogueSectionProps> = ({
  currentCategory: propCategory,
  userSerial: propSerial,
}) => {
  const { addToCart, currentCustomer, cart, getCartTotal } = useWholesale();
  const { products: centralProducts, settings } = useClothingWholesale();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCollection, setSelectedCollection] = useState<'All' | 'Men’s Collection' | 'Women’s Collection'>('All');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [addedItemNotice, setAddedItemNotice] = useState<string | null>(null);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  const [customerEntitlement, setCustomerEntitlement] = useState<EntitlementLedgerRecord | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_PAGE_SIZE);

  // Determine active customer serial and category tier
  const [activeSerial, setActiveSerial] = useState<string>(propSerial || '');
  const [activeCategory, setActiveCategory] = useState<CustomerCategory>(
    propCategory || currentCustomer?.category || 'C'
  );

  useEffect(() => {
    if (!currentCustomer?.id) {
      setCustomerEntitlement(null);
      return;
    }
    let mounted = true;
    const loadEnt = () => {
      clothingDb
        .ensureCustomerEntitlement(currentCustomer.id, currentCustomer.category)
        .then((ent) => {
          if (mounted) setCustomerEntitlement(ent);
        })
        .catch(() => {});
    };
    loadEnt();
    const onDbUpdate = (ev: Event) => {
      const entity = (ev as CustomEvent<{ entity?: string }>)?.detail?.entity;
      if (entity === 'entitlementLedgers' || entity === 'centralOrders' || entity === 'all') loadEnt();
    };
    window.addEventListener('clothing_db_updated', onDbUpdate as EventListener);
    return () => {
      mounted = false;
      window.removeEventListener('clothing_db_updated', onDbUpdate as EventListener);
    };
  }, [currentCustomer?.id, currentCustomer?.category]);

  useEffect(() => {
    const savedSerial = propSerial || safeStorage.getItem('AUTH_SERIAL_USER_NUMBER');
    if (savedSerial) {
      setActiveSerial(savedSerial);
      clothingDb.getSerialUserByNumber(savedSerial).then((user) => {
        if (user && user.category) {
          setActiveCategory(user.category);
        } else {
          clothingDb.getCustomerBySerial(savedSerial).then((cust) => {
            if (cust && cust.category) {
              setActiveCategory(cust.category);
            }
          });
        }
      });
    }
  }, [propSerial]);

  // Reset pagination when filters change
  useEffect(() => {
    setVisibleCount(INITIAL_PAGE_SIZE);
  }, [searchQuery, selectedCategory]);

  // Resolve customer's authoritative pricing category (Admin-assigned only — never switchable by buyer)
  const resolvedPricingCategory = useMemo(
    () =>
      normalizePricingCategory(
        currentCustomer?.pricingCategory || currentCustomer?.customerCategory,
        currentCustomer?.category || activeCategory,
        settings.packageCategoryMap
      ),
    [currentCustomer?.pricingCategory, currentCustomer?.customerCategory, currentCustomer?.category, activeCategory, settings.packageCategoryMap]
  );

  // Convert live central products to storefront product objects with live variant stock & single-category rate isolation
  const liveProducts: Product[] = useMemo(() => {
    return centralProducts
      .filter((cp) => {
        if (!cp.isActive) return false;
        if (
          cp.authorizedCategories &&
          cp.authorizedCategories.length > 0 &&
          !cp.authorizedCategories.includes(activeCategory)
        ) {
          return false;
        }
        return true;
      })
      .map((cp) => {
        const colors = Array.from(new Set(cp.variants.map((v) => v.color).filter(Boolean)));
        const sizes = Array.from(new Set(cp.variants.map((v) => v.size).filter(Boolean)));
        const rateInfo = resolveCustomerCategoryRate(cp, resolvedPricingCategory);
        return {
          id: cp.id,
          sku: cp.sku,
          name: cp.name,
          description:
            [cp.collectionOccasion, cp.department, cp.designStyleCode ? `Code: ${cp.designStyleCode}` : null]
              .filter(Boolean)
              .join(' · ') || 'Premium wholesale garment assortment',
          category: cp.category || 'Garments',
          images: cp.imageUrl
            ? [cp.imageUrl]
            : [],
          // Strictly expose ONLY the customer's assigned category rate — never attach other categories' rates
          wholesalePriceNpr: rateInfo.price,
          availableStock: cp.totalStock,
          minOrderQuantity: cp.packSizePieces || 1,
          maxOrderQuantity: cp.maxOrderQuantity,
          purchaseLimitCap: cp.purchaseLimitCap,
          fabricComposition: cp.fabric || '100% Combed Cotton / High-Grade Fabric',
          sizeRun: sizes.length > 0 ? sizes.join(', ') : 'Assorted S-XXL',
          colorVariants: colors.length > 0 ? colors : ['Assorted'],
          variants: cp.variants,
          isActive: cp.isActive,
          createdAt: cp.createdAt,
          updatedAt: cp.updatedAt,
        };
      });
  }, [centralProducts, activeCategory, resolvedPricingCategory]);

  const menProducts = useMemo(
    () => liveProducts.filter((p) => p.category.toLowerCase().startsWith('men')),
    [liveProducts]
  );
  const womenProducts = useMemo(
    () => liveProducts.filter((p) => p.category.toLowerCase().startsWith('women')),
    [liveProducts]
  );

  const collectionProducts = useMemo(() => {
    if (selectedCollection === 'Men’s Collection') return menProducts;
    if (selectedCollection === 'Women’s Collection') return womenProducts;
    return liveProducts;
  }, [liveProducts, menProducts, womenProducts, selectedCollection]);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(collectionProducts.map((p) => p.category)))],
    [collectionProducts]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return collectionProducts.filter((p) => {
      const matchesCategory = selectedCategory === 'All' || p.category === selectedCategory;
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.fabricComposition.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [collectionProducts, selectedCategory, searchQuery]);

  const displayedProducts = useMemo(
    () => filteredProducts.slice(0, visibleCount),
    [filteredProducts, visibleCount]
  );

  const handleAdd = useCallback(
    (prod: Product, safeQty: number, chosenSize: string, chosenColor: string) => {
      if (safeQty <= 0) return;
      setLimitNotice(null);

      // Validate live purchase limit (amount + quantity + SKU quotas) before adding to cart
      if (
        customerEntitlement &&
        (customerEntitlement.totalValueLimitNpr > 0 ||
          (customerEntitlement.maxTotalQuantity || 0) > 0 ||
          customerEntitlement.skuQuotas.length > 0)
      ) {
        const nextItems = [
          ...cart.map((ci) => ({
            productId: ci.product.id,
            sku: ci.product.sku,
            productName: ci.product.name,
            category: ci.product.category,
            quantity: ci.quantityPieces || ci.quantityPacks || 1,
            unitPrice: ci.product.wholesalePriceNpr,
          })),
          {
            productId: prod.id,
            sku: prod.sku,
            productName: prod.name,
            category: prod.category,
            quantity: safeQty,
            unitPrice: prod.wholesalePriceNpr,
          },
        ];
        const projectedTotal = getCartTotal() + prod.wholesalePriceNpr * safeQty;
        const check = validatePurchaseLimits({
          entitlement: customerEntitlement,
          items: nextItems,
          orderGrandTotal: projectedTotal,
        });
        if (!check.allowed) {
          setLimitNotice(check.reasons[0] || 'This item exceeds your remaining purchase limit.');
          return;
        }
      }

      addToCart(prod, safeQty, chosenSize, chosenColor);
      setAddedItemNotice(prod.id);
      setTimeout(() => setAddedItemNotice(null), 1600);
    },
    [addToCart, cart, customerEntitlement, getCartTotal]
  );

  const lowStockThreshold = settings.defaultLowStockThreshold || 15;
  const limitSummary = useMemo(
    () => (customerEntitlement ? computePurchaseLimitSummary(customerEntitlement) : null),
    [customerEntitlement]
  );

  const handleWhatsAppEnquiry = useCallback(
    (prod?: Product) => {
      const rawNumber = settings.storefrontSettings?.whatsAppNumber || settings.phone || '';
      const cleanNumber = rawNumber.replace(/[^0-9]/g, '');
      const defaultGreeting =
        settings.storefrontSettings?.businessGreeting ||
        'Hello, I am interested in wholesale trade enquiries regarding your garment collections.';
      const text = prod
        ? `${defaultGreeting} Specifically regarding: ${prod.name} (SKU: ${prod.sku}, Price: ₹${prod.wholesalePriceNpr}/pc).`
        : defaultGreeting;
      const url = `https://wa.me/${cleanNumber}?text=${encodeURIComponent(text)}`;
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    },
    [settings.storefrontSettings, settings.phone]
  );

  return (
    <div className="max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-6">
      {/* Header and User Status Banner */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#d8d1c2] pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#143f2c] uppercase tracking-wider">
            <span>Wholesale Apparel Inventory</span>
            <span aria-hidden="true">·</span>
            <span>Ready Stock</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#143f2c] mt-1">
            Product Catalogue & Garment Lines
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Real-time wholesale inventory synchronized directly with central warehouse stock.
          </p>
        </div>

        {/* Customer Status & WhatsApp Trade Action */}
        <div className="flex items-center gap-2 text-xs flex-wrap">
          <button
            type="button"
            onClick={() => handleWhatsAppEnquiry()}
            className="min-h-[40px] px-3.5 py-2 bg-[#c6a87b] hover:bg-[#143f2c] text-[#143f2c] hover:text-[#efebe0] rounded-xl flex items-center gap-1.5 font-semibold shadow-2xs transition-colors cursor-pointer"
            title="Chat directly with wholesale desk on WhatsApp"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Enquire on WhatsApp</span>
          </button>

          <div className="min-h-[40px] px-3.5 py-2 bg-[#143f2c] text-white rounded-xl flex items-center gap-2 font-medium shadow-2xs">
            <ShieldCheck className="w-4 h-4 text-emerald-300" />
            <span>Verified Wholesale Stock</span>
            {activeSerial && (
              <span className="text-[#efebe0] border-l border-white/20 pl-2 font-mono">
                {activeSerial}
              </span>
            )}
            {activeSerial && !settings.hideTierPricing ? (
              <span className="text-[#c6a87b] font-semibold border-l border-white/20 pl-2">
                {getPricingCategoryLabel(resolvedPricingCategory)} Rate
              </span>
            ) : (
              <span className="text-[#efebe0]/80 border-l border-white/20 pl-2 font-medium">
                {activeSerial ? `${getPricingCategoryLabel(resolvedPricingCategory)} Rate` : 'Authorized Buyers Only'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Live Available Purchase Limit Strip for Signed-In Buyers */}
      {currentCustomer && limitSummary && (limitSummary.hasAmountLimit || limitSummary.hasQuantityLimit) && (
        <div className="bg-gradient-to-r from-[#143f2c] to-[#1a5138] text-[#efebe0] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 border border-[#c6a87b]/30 shadow-2xs text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-bold text-[#c6a87b] uppercase tracking-wider text-[10px]">
              Available Purchase Limit
            </span>
            {limitSummary.hasAmountLimit && (
              <span className="font-mono font-bold text-white text-sm">
                {formatNpr(limitSummary.remainingAmount)}
                <span className="text-[11px] font-sans font-normal text-[#efebe0]/75 ml-1.5">
                  of {formatNpr(limitSummary.totalAmountLimit)} (Pending: {formatNpr(limitSummary.pendingAmount)})
                </span>
              </span>
            )}
            {limitSummary.hasQuantityLimit && (
              <span className="font-mono text-[11px] bg-white/10 px-2 py-0.5 rounded-lg border border-white/15">
                {limitSummary.remainingQuantity} / {limitSummary.totalQuantityLimit} pcs left
              </span>
            )}
          </div>
          {limitSummary.isExpired && (
            <span className="px-2 py-0.5 rounded bg-rose-200 text-rose-950 font-bold text-[10px]">
              Limit Expired ({limitSummary.validUntil})
            </span>
          )}
        </div>
      )}

      {limitNotice && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{limitNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setLimitNotice(null)}
            className="text-rose-700 font-bold hover:underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Separate Store Catalogues: All | Men’s | Women’s (live counts from database) */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#d8d1c2] pb-2.5">
        {(['All', 'Men’s Collection', 'Women’s Collection'] as const).map((col) => (
          <button
            key={col}
            type="button"
            onClick={() => {
              setSelectedCollection(col);
              setSelectedCategory('All');
            }}
            className={`min-h-[38px] px-4 py-1.5 text-xs font-bold rounded-xl whitespace-nowrap transition-colors cursor-pointer ${
              selectedCollection === col
                ? 'bg-[#143f2c] text-[#efebe0]'
                : 'bg-white border border-[#d8d1c2] text-[#143f2c] hover:bg-[#efebe0]'
            }`}
          >
            {col === 'All'
              ? `All Catalogues (${liveProducts.length})`
              : col === 'Men’s Collection'
              ? `Men’s Catalogue (${menProducts.length})`
              : `Women’s Catalogue (${womenProducts.length})`}
          </button>
        ))}
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-center gap-3">
        {/* Search Input */}
        <div className="relative w-full sm:w-96">
          <Search className="w-4 h-4 text-[#143f2c] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by SKU, garment name, fabric..."
            className="w-full min-h-[44px] bg-white border border-[#d8d1c2] rounded-xl pl-10 pr-4 py-2 text-xs sm:text-sm text-[#26364A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#c6a87b] focus:border-[#c6a87b]"
          />
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto w-full pb-1 sm:pb-0">
          <Filter className="w-4 h-4 text-slate-400 shrink-0 ml-1 mr-1" />
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-[#143f2c] text-white shadow-xs'
                  : 'bg-white border border-[#d8d1c2] text-[#26364A] hover:bg-[#efebe0]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Product Grid */}
      {filteredProducts.length === 0 ? (
        <div className="text-center py-16 bg-white border border-[#d8d1c2] rounded-2xl p-8 shadow-2xs">
          <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-2" />
          <p className="text-base font-semibold text-[#143f2c]">No garments match your search or category authorization.</p>
          <p className="text-xs text-slate-500 mt-1">Try clearing your search query or selecting a different category filter.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
            {displayedProducts.map((prod) => (
              <CatalogueProductCard
                key={prod.id}
                prod={prod}
                lowStockThreshold={lowStockThreshold}
                hideTierPricing={settings.hideTierPricing}
                activeSerial={activeSerial}
                isAdded={addedItemNotice === prod.id}
                onAddToCart={handleAdd}
                onWhatsAppEnquiry={handleWhatsAppEnquiry}
              />
            ))}
          </div>

          {filteredProducts.length > visibleCount && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + INITIAL_PAGE_SIZE)}
                className="min-h-[44px] px-6 py-2.5 bg-white hover:bg-[#efebe0] text-[#143f2c] font-bold text-xs rounded-xl border border-[#d8d1c2] shadow-2xs cursor-pointer transition-colors"
              >
                Show More Garments ({filteredProducts.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
