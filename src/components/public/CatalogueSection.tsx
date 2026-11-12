/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useWholesale } from '../../context/WholesaleContext';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { clothingDb } from '../../db/indexedDb';
import { formatNpr } from '../../i18n';
import { Search, Filter, ShoppingBag, Check, AlertTriangle, ShieldCheck, Tag, Phone } from 'lucide-react';
import { Product, CustomerCategory } from '../../types';

interface CatalogueSectionProps {
  currentCategory?: CustomerCategory;
  userSerial?: string;
}

export const CatalogueSection: React.FC<CatalogueSectionProps> = ({
  currentCategory: propCategory,
  userSerial: propSerial,
}) => {
  const { addToCart, currentCustomer } = useWholesale();
  const { products: centralProducts, settings } = useClothingWholesale();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [addedItemNotice, setAddedItemNotice] = useState<string | null>(null);

  // Determine active customer serial and category tier
  const [activeSerial, setActiveSerial] = useState<string>(propSerial || '');
  const [activeCategory, setActiveCategory] = useState<CustomerCategory>(
    propCategory || currentCustomer?.category || 'C'
  );

  useEffect(() => {
    const savedSerial = propSerial || localStorage.getItem('AUTH_SERIAL_USER_NUMBER');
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

  // Convert live central products to storefront product objects with live variant stock & category filtering
  const liveProducts: Product[] = useMemo(() => {
    return centralProducts
      .filter((cp) => {
        if (!cp.isActive) return false;
        // Category permission check: If product specifies authorizedCategories, customer must be authorized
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
            : ['https://images.unsplash.com/photo-1594938298603-c8148c4dae35?auto=format&fit=crop&q=80&w=800'],
          wholesalePriceNpr: cp.sellingPrice,
          costPriceNpr: cp.purchaseCost,
          availableStock: cp.totalStock,
          minOrderQuantity: cp.packSizePieces || 1,
          fabricComposition: cp.fabric || '100% Combed Cotton / High-Grade Fabric',
          sizeRun: sizes.length > 0 ? sizes.join(', ') : 'Assorted S-XXL',
          colorVariants: colors.length > 0 ? colors : ['Assorted'],
          variants: cp.variants,
          isActive: cp.isActive,
          createdAt: cp.createdAt,
          updatedAt: cp.updatedAt,
        };
      });
  }, [centralProducts, activeCategory]);

  const categories = ['All', ...Array.from(new Set(liveProducts.map((p) => p.category)))];

  const filteredProducts = useMemo(() => {
    return liveProducts.filter((p) => {
      const matchesCategory = selectedCategory === 'All' || p.category === selectedCategory;
      const matchesSearch =
        !searchQuery.trim() ||
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.sku.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.fabricComposition.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.category.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCategory && matchesSearch;
    });
  }, [liveProducts, selectedCategory, searchQuery]);

  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [selectedSizes, setSelectedSizes] = useState<Record<string, string>>({});
  const [selectedColors, setSelectedColors] = useState<Record<string, string>>({});

  const handleAdd = (prod: Product) => {
    const qty = quantities[prod.id] || 1;
    const sizes = prod.sizeRun ? prod.sizeRun.split(',').map((s) => s.trim()).filter(Boolean) : ['Standard'];
    const colors = prod.colorVariants && prod.colorVariants.length > 0 ? prod.colorVariants : ['Standard'];
    const chosenSize = selectedSizes[prod.id] || sizes[0] || 'Standard';
    const chosenColor = selectedColors[prod.id] || colors[0] || 'Standard';

    const selectedVariant = prod.variants?.find(
      (v) =>
        v.size.toLowerCase() === chosenSize.toLowerCase() &&
        v.color.toLowerCase() === chosenColor.toLowerCase()
    );
    const variantStock = selectedVariant !== undefined ? selectedVariant.stock : prod.availableStock;
    if (variantStock <= 0) {
      return;
    }
    const safeQty = Math.min(qty, variantStock);

    addToCart(prod, safeQty, chosenSize, chosenColor);
    setAddedItemNotice(prod.id);
    setTimeout(() => setAddedItemNotice(null), 1800);
  };

  const lowStockThreshold = settings.defaultLowStockThreshold || 15;

  const handleWhatsAppEnquiry = (prod?: Product) => {
    const rawNumber = settings.storefrontSettings?.whatsAppNumber || settings.phone || '+9779841234567';
    const cleanNumber = rawNumber.replace(/[^0-9]/g, '');
    const defaultGreeting =
      settings.storefrontSettings?.businessGreeting ||
      'Hello, I am interested in wholesale trade enquiries regarding your garment collections.';
    const text = prod
      ? `${defaultGreeting} Specifically regarding: ${prod.name} (SKU: ${prod.sku}, Price: NPR ${prod.wholesalePriceNpr}/pc).`
      : defaultGreeting;
    const url = `https://wa.me/${cleanNumber}?text=${encodeURIComponent(text)}`;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header and User Status Banner */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Wholesale Apparel Inventory</span>
            <span aria-hidden="true">·</span>
            <span>Kathmandu Ready Stock</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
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
            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl flex items-center gap-1.5 font-medium shadow-2xs transition-colors cursor-pointer"
            title="Chat directly with wholesale desk on WhatsApp"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Enquire on WhatsApp</span>
          </button>

          <div className="px-3 py-1.5 bg-slate-900 text-white rounded-xl flex items-center gap-2 font-medium shadow-2xs">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Verified Wholesale Stock</span>
            {activeSerial && (
              <span className="text-slate-400 border-l border-slate-700 pl-2 font-mono">
                Serial #{activeSerial}
              </span>
            )}
            {!settings.hideTierPricing ? (
              <span className="bg-amber-400/20 text-amber-300 px-2 py-0.5 rounded text-[10px] font-mono font-bold">
                Tier {activeCategory}
              </span>
            ) : (
              <span className="bg-slate-800 text-slate-300 px-2 py-0.5 rounded text-[10px] font-medium">
                Standard Wholesale
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-center gap-4">
        {/* Search Input */}
        <div className="relative w-full sm:w-96">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by SKU, garment name, fabric..."
            className="w-full bg-white border border-slate-300 rounded-xl pl-10 pr-4 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-slate-900"
          />
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto w-full pb-1 sm:pb-0 scrollbar-thin">
          <Filter className="w-4 h-4 text-slate-400 shrink-0 ml-1 mr-1" />
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Product Grid */}
      {filteredProducts.length === 0 ? (
        <div className="text-center py-16 bg-white border border-slate-200 rounded-2xl p-8 shadow-2xs">
          <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-2" />
          <p className="text-base font-semibold text-slate-800">No garments match your search or category authorization.</p>
          <p className="text-xs text-slate-500 mt-1">Try clearing your search query or selecting a different category filter.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredProducts.map((prod) => {
            const isOutOfStock = prod.availableStock === 0;
            const isLowStock = !isOutOfStock && prod.availableStock <= lowStockThreshold;

            return (
              <div
                key={prod.id}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs flex flex-col justify-between hover:border-slate-300 hover:shadow-sm transition-all"
              >
                {/* Product Image & Badges */}
                <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                  <img
                    src={prod.images[0]}
                    alt={prod.name}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                    loading="lazy"
                  />
                  <div className="absolute top-3 left-3 bg-slate-950/85 backdrop-blur-xs text-white text-[11px] font-mono px-2.5 py-0.5 rounded-lg border border-white/10">
                    {prod.sku}
                  </div>
                  <div className="absolute top-3 right-3 bg-white/95 backdrop-blur-xs text-slate-800 text-[11px] font-bold px-2 py-0.5 rounded-lg shadow-xs">
                    MOQ: {prod.minOrderQuantity} {prod.minOrderQuantity === 1 ? 'pack' : 'packs'}
                  </div>

                  {/* Stock Status Badge */}
                  <div className="absolute bottom-3 left-3">
                    {isOutOfStock ? (
                      <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-bold shadow-xs">
                        Out of Stock
                      </span>
                    ) : isLowStock ? (
                      <span className="px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[10px] font-bold shadow-xs">
                        Low Stock ({prod.availableStock} left)
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-semibold shadow-xs">
                        In Stock ({prod.availableStock} packs)
                      </span>
                    )}
                  </div>
                </div>

                {/* Details */}
                <div className="p-5 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">
                      {prod.category}
                    </div>
                    <h3 className="mt-1 text-base font-bold text-slate-900 leading-snug">
                      {prod.name}
                    </h3>
                    <p className="mt-1.5 text-xs text-slate-500 line-clamp-2 leading-relaxed">
                      {prod.description}
                    </p>

                    {/* Variant Selectors: Size & Color */}
                    {(() => {
                      const sizes = prod.sizeRun ? prod.sizeRun.split(',').map((s) => s.trim()).filter(Boolean) : ['Standard'];
                      const colors = prod.colorVariants && prod.colorVariants.length > 0 ? prod.colorVariants : ['Standard'];
                      const chosenSize = selectedSizes[prod.id] || sizes[0] || 'Standard';
                      const chosenColor = selectedColors[prod.id] || colors[0] || 'Standard';
                      const currentQty = quantities[prod.id] || 1;
                      const lineTotal = prod.wholesalePriceNpr * currentQty;

                      const selectedVariant = prod.variants?.find(
                        (v) =>
                          v.size.toLowerCase() === chosenSize.toLowerCase() &&
                          v.color.toLowerCase() === chosenColor.toLowerCase()
                      );
                      const variantStock = selectedVariant !== undefined ? selectedVariant.stock : prod.availableStock;
                      const isVariantOutOfStock = variantStock <= 0;

                      return (
                        <div className="space-y-3 mt-4">
                          <div className="p-3 bg-slate-50 rounded-xl text-xs space-y-2.5 border border-slate-100">
                            {/* Sizes */}
                            <div>
                              <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                                Size: <strong className="text-slate-900">{chosenSize}</strong>
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {sizes.map((s) => (
                                  <button
                                    key={s}
                                    type="button"
                                    onClick={() => setSelectedSizes({ ...selectedSizes, [prod.id]: s })}
                                    className={`px-2 py-0.5 text-[11px] font-bold rounded-md border transition-colors cursor-pointer ${
                                      chosenSize === s
                                        ? 'bg-slate-900 text-white border-slate-900'
                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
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
                                Colour: <strong className="text-slate-900">{chosenColor}</strong>
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {colors.map((c) => (
                                  <button
                                    key={c}
                                    type="button"
                                    onClick={() => setSelectedColors({ ...selectedColors, [prod.id]: c })}
                                    className={`px-2 py-0.5 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                                      chosenColor === c
                                        ? 'bg-amber-500 text-slate-950 font-bold border-amber-600'
                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                    }`}
                                  >
                                    {c}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="pt-1.5 border-t border-slate-200/60 flex justify-between text-[11px]">
                              <span className="text-slate-500">Fabric:</span>
                              <span className="text-slate-800 font-medium text-right truncate max-w-[170px]">
                                {prod.fabricComposition}
                              </span>
                            </div>
                          </div>

                          {/* Piece Quantity Stepper */}
                          {!isOutOfStock && !isVariantOutOfStock && (
                            <div className="flex items-center justify-between gap-2 p-2 bg-slate-50 border border-slate-200/80 rounded-xl">
                              <span className="text-[11px] font-semibold text-slate-700">Quantity (Pieces):</span>
                              <div className="flex items-center border border-slate-300 rounded-lg bg-white overflow-hidden shadow-2xs">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQuantities({
                                      ...quantities,
                                      [prod.id]: Math.max(1, currentQty - 1),
                                    })
                                  }
                                  className="px-2.5 py-1 text-slate-600 hover:bg-slate-100 font-bold text-xs cursor-pointer"
                                >
                                  -
                                </button>
                                <input
                                  type="number"
                                  min="1"
                                  max={variantStock}
                                  value={currentQty}
                                  onChange={(e) =>
                                    setQuantities({
                                      ...quantities,
                                      [prod.id]: Math.max(1, Math.min(variantStock, parseInt(e.target.value) || 1)),
                                    })
                                  }
                                  className="w-12 text-center text-xs font-mono font-bold text-slate-900 border-x border-slate-200 py-1 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQuantities({
                                      ...quantities,
                                      [prod.id]: Math.min(variantStock, currentQty + 1),
                                    })
                                  }
                                  className="px-2.5 py-1 text-slate-600 hover:bg-slate-100 font-bold text-xs cursor-pointer"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Price & Action */}
                          <div className="pt-3 border-t border-slate-100">
                            <div className="flex items-baseline justify-between mb-3">
                              <div>
                                <span className="text-[10px] text-slate-400 block font-medium">Price per Piece</span>
                                {settings.hideTierPricing && !activeSerial ? (
                                  <div className="flex items-center gap-1.5 mt-1">
                                    <span className="text-xs font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                                      Wholesale Login Required
                                    </span>
                                  </div>
                                ) : (
                                  <div className="flex items-baseline gap-1.5">
                                    <span className="text-lg sm:text-xl font-bold font-mono text-slate-900 tabular-nums">
                                      {formatNpr(prod.wholesalePriceNpr)}
                                    </span>
                                    <span className="text-xs text-slate-500 font-normal">/ piece</span>
                                  </div>
                                )}
                              </div>
                              <div className="text-right text-xs">
                                <span className="text-slate-400 block text-[10px]">
                                  {currentQty > 1 ? `Total (${currentQty} pcs)` : `Available (${chosenSize}/${chosenColor})`}
                                </span>
                                <span className="font-mono font-bold text-slate-900">
                                  {settings.hideTierPricing && !activeSerial
                                    ? `${variantStock} pcs`
                                    : currentQty > 1 ? formatNpr(lineTotal) : `${variantStock} pcs`}
                                </span>
                              </div>
                            </div>

                            <div className="space-y-2">
                              <button
                                onClick={() => handleAdd(prod)}
                                disabled={isOutOfStock || isVariantOutOfStock}
                                className={`w-full py-2.5 px-4 text-xs font-bold rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer ${
                                  addedItemNotice === prod.id
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : isOutOfStock || isVariantOutOfStock
                                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                                    : 'bg-slate-900 hover:bg-slate-800 text-white shadow-2xs hover:shadow-xs'
                                }`}
                              >
                                {addedItemNotice === prod.id ? (
                                  <>
                                    <Check className="w-4 h-4 text-white" />
                                    <span>Added {currentQty} pc(s) to Cart!</span>
                                  </>
                                ) : isOutOfStock ? (
                                  <span>Currently Sold Out</span>
                                ) : isVariantOutOfStock ? (
                                  <span>Sold Out in {chosenSize} / {chosenColor}</span>
                                ) : (
                                  <>
                                    <ShoppingBag className="w-4 h-4 text-amber-400" />
                                    <span>Add {currentQty} Piece{currentQty > 1 ? 's' : ''} to Cart ({formatNpr(lineTotal)})</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleWhatsAppEnquiry(prod)}
                                className="w-full py-2 px-3 text-[11px] font-semibold text-emerald-800 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100/80 border border-emerald-200/90 rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <Phone className="w-3 h-3 text-emerald-600" />
                                <span>Enquire on WhatsApp</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
