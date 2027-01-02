/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { ClothingProduct, ProductVariant, StockMovement } from '../../db/indexedDb';
import { useDebounce } from '../../hooks/useDebounce';
import { Pagination } from '../common/Pagination';
import { ACCEPT_BRAND_IMAGE_ATTR, readValidatedImageAsDataUrl } from '../../utils/assetValidation';
import {
  Package,
  Plus,
  Search,
  Filter,
  AlertTriangle,
  History,
  FileSpreadsheet,
  Trash2,
  Edit2,
  Check,
  X,
  Layers,
  ArrowUpDown,
  Sparkles,
  Scissors,
  Upload,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  LayoutGrid,
  List,
  Eye,
} from 'lucide-react';
import {
  ALL_FASHION_CATEGORIES,
  FASHION_DEPARTMENTS,
  FASHION_HIERARCHY,
  COMMON_FABRICS,
  FASHION_OCCASIONS,
  FashionDepartment,
} from '../../data/fashionCategories';
import { formatNpr } from '../../i18n';

export const ProductCatalogManager: React.FC = () => {
  const {
    products,
    sales,
    centralOrders,
    stockMovements,
    settings,
    saveProduct,
    deleteProduct,
    exportProductsCsv,
    exportInventoryCsv,
  } = useClothingWholesale();

  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 180);

  const [selectedDepartment, setSelectedDepartment] = useState<string>('All');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedFabric, setSelectedFabric] = useState<string>('All');
  const [filterLowStockOnly, setFilterLowStockOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'showcase'>('table');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(15);

  // Modal: Add or Edit Product
  const [editingProduct, setEditingProduct] = useState<ClothingProduct | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [productModalError, setProductModalError] = useState<string | null>(null);
  const [pendingDeleteProduct, setPendingDeleteProduct] = useState<ClothingProduct | null>(null);

  // Product History Viewer & Preview Modals
  const [historyProduct, setHistoryProduct] = useState<ClothingProduct | null>(null);
  const [previewProduct, setPreviewProduct] = useState<ClothingProduct | null>(null);

  const referencedProductIds = useMemo(() => {
    const ids = new Set<string>();
    for (const s of sales || []) {
      for (const it of (s as any).items || []) {
        if (it?.productId) ids.add(String(it.productId));
      }
    }
    for (const o of centralOrders || []) {
      for (const it of (o as any).items || []) {
        if (it?.productId) ids.add(String(it.productId));
      }
    }
    return ids;
  }, [sales, centralOrders]);

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingProduct) return;
    setProductModalError(null);
    const res = await readValidatedImageAsDataUrl(file, 'product');
    if (!res.success || !res.dataUrl) {
      setProductModalError(res.error || 'Invalid product image file.');
      e.target.value = '';
      return;
    }
    setEditingProduct((prev) => (prev ? { ...prev, imageUrl: res.dataUrl } : null));
  };

  const categories = useMemo(() => {
    return ['All', ...Array.from(new Set(products.map((p) => p.category)))];
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchesDept = selectedDepartment === 'All' || p.department === selectedDepartment;
      const matchesCategory = selectedCategory === 'All' || p.category === selectedCategory;
      const matchesFabric = selectedFabric === 'All' || (p.fabric && p.fabric.toLowerCase().includes(selectedFabric.toLowerCase()));
      const q = debouncedSearch.toLowerCase();
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.department && p.department.toLowerCase().includes(q)) ||
        (p.fabric && p.fabric.toLowerCase().includes(q)) ||
        (p.designStyleCode && p.designStyleCode.toLowerCase().includes(q)) ||
        (p.manufacturer && p.manufacturer.toLowerCase().includes(q)) ||
        (p.collectionOccasion && p.collectionOccasion.toLowerCase().includes(q)) ||
        p.variants.some(
          (v) =>
            v.size.toLowerCase().includes(q) ||
            v.color.toLowerCase().includes(q) ||
            v.sku.toLowerCase().includes(q)
        );

      const isLowStock = p.variants.some(
        (v) => v.stock <= (v.lowStockAlert ?? settings.defaultLowStockThreshold)
      );
      const matchesLowStock = filterLowStockOnly ? isLowStock : true;

      return matchesDept && matchesCategory && matchesFabric && matchesSearch && matchesLowStock;
    });
  }, [products, selectedDepartment, selectedCategory, selectedFabric, debouncedSearch, filterLowStockOnly, settings.defaultLowStockThreshold]);

  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredProducts.slice(start, start + itemsPerPage);
  }, [filteredProducts, currentPage, itemsPerPage]);

  const handleOpenCreate = () => {
    const defaultDept: FashionDepartment =
      selectedDepartment === 'Women’s Collection' ? 'Women’s Collection' : 'Men’s Collection';
    const defaultCat = FASHION_HIERARCHY[defaultDept][0] || 'Three-Piece Formal Suit';
    const newProd: ClothingProduct = {
      id: `prod-${Date.now()}`,
      name: '',
      sku: '',
      barcode: '',
      department: defaultDept,
      category: defaultCat,
      productType: 'Formal',
      description: '',
      brand: settings.businessName,
      supplier: '',
      manufacturer: '',
      designStyleCode: '',
      collectionOccasion: '',
      unit: 'pcs',
      purchaseCost: 0,
      sellingPrice: 0,
      categoryPrices: { cat1: 0, cat2: 0, cat3: 0 },
      maxOrderQuantity: undefined,
      purchaseLimitCap: undefined,
      gstRate: undefined,
      fabric: '',
      variants: [],
      totalStock: 0,
      authorizedCategories: ['C', 'B', 'F'],
      isActive: true,
      isFeatured: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setEditingProduct(newProd);
    setIsCreatingNew(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setProductModalError(null);

    if (!editingProduct.name.trim() || !editingProduct.sku.trim()) {
      setProductModalError('Product name and SKU are required.');
      return;
    }

    // Auto-generate variant SKUs if left empty
    const normalizedVariants = editingProduct.variants.map((v) => ({
      ...v,
      sku: v.sku.trim() || `${editingProduct.sku}-${v.color.slice(0, 3).toUpperCase()}-${v.size.toUpperCase()}`,
      stock: Number(v.stock) || 0,
      lowStockAlert: Number(v.lowStockAlert) || settings.defaultLowStockThreshold,
    }));

    const masterRate = Math.max(0, Math.round((Number(editingProduct.sellingPrice) || 0) * 100) / 100);
    const res = await saveProduct({
      ...editingProduct,
      sellingPrice: masterRate,
      // Mirror unified master rate into legacy categoryPrices map for full compatibility
      categoryPrices: { cat1: masterRate, cat2: masterRate, cat3: masterRate },
      variants: normalizedVariants,
    });

    if (res.success) {
      setEditingProduct(null);
      setIsCreatingNew(false);
    } else {
      setProductModalError(`Failed to save: ${res.error || 'Unknown error'}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Clothing Inventory System</span>
            <span aria-hidden="true">·</span>
            <span>Variant Tracking</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#143f2c] mt-1">
            Products &amp; Master Pricing
          </h1>
          <p className="text-xs text-[#5b6962] mt-0.5">
            Manage approved garments, SKU stock, images, and one unified Master Selling Rate across all packages (F, B, C).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={exportProductsCsv}
            className="px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 shadow-2xs"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>Export Products CSV</span>
          </button>
          <button
            onClick={exportInventoryCsv}
            className="px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 shadow-2xs"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#143f2c]" />
            <span>Export Size/Color CSV</span>
          </button>
          <button
            onClick={handleOpenCreate}
            className="px-4 py-2 bg-[#143f2c] text-[#efebe0] rounded-xl text-xs font-bold hover:bg-[#143f2c]/90 flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4 text-[#c6a87b]" />
            <span>Add New Product</span>
          </button>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full sm:w-auto">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by garment name, SKU, brand, category, or size..."
            className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
          {/* Department Filter */}
          <select
            value={selectedDepartment}
            onChange={(e) => {
              setSelectedDepartment(e.target.value);
              setSelectedCategory('All');
            }}
            className="bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer"
          >
            <option value="All">All Departments</option>
            {FASHION_DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          {/* Category Filter */}
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Categories' : c}
              </option>
            ))}
          </select>

          {/* Fabric Filter */}
          <select
            value={selectedFabric}
            onChange={(e) => setSelectedFabric(e.target.value)}
            className="bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer hidden md:block"
          >
            <option value="All">All Fabrics</option>
            {COMMON_FABRICS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <button
            onClick={() => setFilterLowStockOnly(!filterLowStockOnly)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer ${
              filterLowStockOnly
                ? 'bg-amber-600 text-white'
                : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Low Stock Alerts</span>
          </button>

          {/* View Mode Toggle: Table View vs Visual Showcase Grid */}
          <div className="flex items-center bg-slate-200/80 p-0.5 rounded-xl border border-slate-300">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Table View"
            >
              <List className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Table</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('showcase')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'showcase'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Visual Fashion & Textile Showcase"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Showcase</span>
            </button>
          </div>
        </div>
      </div>

      {/* Products Table with Expanded Variant Rows */}
      {viewMode === 'table' ? (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[#f7f4ec] border-b border-[#d8d1c2] text-[#143f2c] font-semibold uppercase text-[11px]">
                <th className="py-3 px-3 w-14">Photo</th>
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-3">SKU &amp; Type</th>
                <th className="py-3 px-3">Variants</th>
                <th className="py-3 px-3 text-right">Master Rate</th>
                <th className="py-3 px-3 text-right">GST</th>
                <th className="py-3 px-3 text-right">Stock</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-3 text-right">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    No clothing products found matching your filter criteria.
                  </td>
                </tr>
              ) : (
                paginatedProducts.map((p) => {
                  const hasLowStock = p.variants.some(
                    (v) => v.stock <= (v.lowStockAlert ?? settings.defaultLowStockThreshold)
                  );
                  const isOutOfStock = p.totalStock <= 0;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3">
                        <div className="w-11 h-11 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0 shadow-2xs">
                          <img
                            src={p.imageUrl || '/images/catalogue/mens_blazer_shirt.jpg'}
                            alt={p.name}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{p.name}</div>
                        <div className="text-[11px] text-slate-500">{p.brand} · {p.fabric || 'Fabric: Standard'}</div>
                        {p.packSizePieces && p.packSizePieces > 1 && (
                          <div className="text-[10px] text-indigo-600 font-medium">Pack size: {p.packSizePieces} pcs/pack</div>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono">
                        <div className="font-bold text-slate-800">{p.sku}</div>
                        <div className="text-[10px] text-slate-400">{p.category}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap gap-1 max-w-[200px]">
                          {p.variants.slice(0, 4).map((v) => {
                            const isVariantLow = v.stock <= (v.lowStockAlert ?? settings.defaultLowStockThreshold);
                            return (
                              <span
                                key={v.id}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                  v.stock === 0
                                    ? 'bg-rose-50 text-rose-800 border-rose-300 line-through'
                                    : isVariantLow
                                    ? 'bg-amber-50 text-amber-800 border-amber-300 font-bold'
                                    : 'bg-slate-100 text-slate-800 border-slate-200'
                                }`}
                                title={`SKU: ${v.sku} | Barcode: ${v.barcode || 'N/A'}`}
                              >
                                {v.size}/{v.color}: <strong>{v.stock}</strong>
                              </span>
                            );
                          })}
                          {p.variants.length > 4 && (
                            <span className="text-[10px] text-slate-500 font-mono">+{p.variants.length - 4}</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-[#143f2c] tabular-nums whitespace-nowrap">
                        {p.sellingPrice > 0 ? (
                          <span>₹{Number(p.sellingPrice).toLocaleString('en-IN')}</span>
                        ) : (
                          <span className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-sans font-semibold">
                            Unset
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[#5b6962] tabular-nums whitespace-nowrap">
                        {p.gstRate !== undefined ? `${p.gstRate}%` : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                        <span className={isOutOfStock ? 'text-rose-600' : hasLowStock ? 'text-amber-700' : 'text-emerald-700'}>
                          {p.totalStock} {p.unit}
                        </span>
                        {hasLowStock && !isOutOfStock && (
                          <span className="block text-[10px] text-amber-700 font-sans">
                            Low
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {!p.isActive ? (
                          <span className="inline-block px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-600 rounded-full border border-slate-200">
                            Inactive
                          </span>
                        ) : isOutOfStock ? (
                          <span className="inline-block px-2 py-0.5 text-[10px] font-semibold bg-rose-100 text-rose-700 rounded-full border border-rose-200">
                            Out of Stock
                          </span>
                        ) : hasLowStock ? (
                          <span className="inline-block px-2 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-800 rounded-full border border-amber-200">
                            Low Stock
                          </span>
                        ) : (
                          <span className="inline-block px-2 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800 rounded-full border border-emerald-200">
                            In Stock
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right space-x-1">
                        <button
                          onClick={() => setHistoryProduct(p)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded"
                          title="View Stock Movement History"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            setEditingProduct({ ...p, variants: [...p.variants] });
                            setIsCreatingNew(false);
                          }}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded"
                          title="Edit Product, Photos & Variants"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setPendingDeleteProduct(p)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-slate-100 rounded"
                          title="Delete Product"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={currentPage}
          totalItems={filteredProducts.length}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          onItemsPerPageChange={setItemsPerPage}
        />
      </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredProducts.length === 0 ? (
              <div className="col-span-full py-16 text-center text-slate-400 bg-white border border-slate-200 rounded-2xl text-xs">
                No clothing products found matching your filter criteria.
              </div>
            ) : (
              paginatedProducts.map((p) => {
                const isOutOfStock = p.totalStock <= 0;
                const hasLowStock = p.variants.some(
                  (v) => v.stock <= (v.lowStockAlert ?? settings.defaultLowStockThreshold)
                );
                const allColors = Array.from(new Set(p.variants.map((v) => v.color).filter(Boolean)));
                const allSizes = Array.from(new Set(p.variants.map((v) => v.size).filter(Boolean)));

                return (
                  <div
                    key={p.id}
                    className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs hover:shadow-md transition-all flex flex-col group"
                  >
                    <div className="relative aspect-4/3 bg-slate-100 overflow-hidden">
                      <img
                        src={p.imageUrl || '/images/catalogue/mens_blazer_shirt.jpg'}
                        alt={p.name}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-slate-900/90 text-white text-[10px] font-mono font-bold">
                          {p.sku}
                        </span>
                        {p.department && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/90 text-slate-950 text-[10px] font-bold">
                            {p.department}
                          </span>
                        )}
                      </div>
                      <div className="absolute top-2.5 right-2.5">
                        {isOutOfStock ? (
                          <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-bold shadow-xs">
                            Out of Stock
                          </span>
                        ) : hasLowStock ? (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[10px] font-bold shadow-xs">
                            Low Stock
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold shadow-xs">
                            In Stock
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div>
                        <div className="text-[11px] text-slate-500 flex items-center justify-between">
                          <span>{p.category}</span>
                          <span className="font-mono">{p.brand}</span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900 mt-1 leading-snug line-clamp-1">
                          {p.name}
                        </h4>
                        {p.fabric && (
                          <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-1">
                            Fabric: {p.fabric}
                          </p>
                        )}

                        <div className="mt-2.5 space-y-1.5 text-[11px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-slate-400 text-[10px] uppercase font-bold">Sizes:</span>
                            {allSizes.slice(0, 5).map((sz) => (
                              <span key={sz} className="px-1.5 py-0.2 bg-slate-100 rounded text-slate-700 font-mono text-[10px]">
                                {sz}
                              </span>
                            ))}
                            {allSizes.length > 5 && (
                              <span className="text-[10px] text-slate-400 font-mono">+{allSizes.length - 5}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-slate-400 text-[10px] uppercase font-bold">Colors:</span>
                            {allColors.slice(0, 4).map((col) => (
                              <span key={col} className="px-1.5 py-0.2 bg-slate-100 rounded text-slate-700 text-[10px]">
                                {col}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                        <div>
                          <span className="text-[10px] text-slate-400 block uppercase font-bold">Wholesale Price</span>
                          <strong className="text-sm font-mono font-bold text-slate-900">
                            {formatNpr(p.sellingPrice)}
                          </strong>
                          <span className="text-[10px] text-slate-500 block">
                            {p.totalStock.toLocaleString()} pcs in stock
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setHistoryProduct(p)}
                            className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                            title="Stock Movement History"
                          >
                            <History className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => {
                              setEditingProduct({ ...p, variants: [...p.variants] });
                              setIsCreatingNew(false);
                            }}
                            className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1"
                          >
                            <Edit2 className="w-3 h-3 text-amber-400" />
                            <span>Edit</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <Pagination
            currentPage={currentPage}
            totalItems={filteredProducts.length}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={setItemsPerPage}
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT PRODUCT & MULTI-VARIANTS */}
      {/* ========================================================================= */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-5">
            <div className="flex justify-between items-center border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {isCreatingNew ? 'Add New Clothing Product' : `Edit: ${editingProduct.name}`}
              </h3>
              <button
                onClick={() => setEditingProduct(null)}
                className="text-slate-400 hover:text-slate-700 font-bold text-lg"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4 text-xs">
              {productModalError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{productModalError}</span>
                </div>
              )}
              {/* Basic Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={editingProduct.name}
                    onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                    placeholder="e.g. Super 140s Italian Wool Tailored Blazer"
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Product Code / SKU *</label>
                  <input
                    type="text"
                    required
                    value={editingProduct.sku}
                    onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                    placeholder="e.g. BLZ-ITL-01"
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono uppercase focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>
              </div>

              {/* Collection, Category & Classification Type */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Collection (Men / Women)</label>
                  <select
                    value={editingProduct.department || 'Men’s Collection'}
                    onChange={(e) => {
                      const newDept = e.target.value;
                      const subcats = FASHION_HIERARCHY[newDept as FashionDepartment] || [];
                      setEditingProduct({
                        ...editingProduct,
                        department: newDept,
                        category: subcats[0] || editingProduct.category,
                      });
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-bold text-slate-900 cursor-pointer"
                  >
                    {FASHION_DEPARTMENTS.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Approved Category</label>
                  <select
                    value={editingProduct.category}
                    onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold cursor-pointer"
                  >
                    {(FASHION_HIERARCHY[(editingProduct.department as FashionDepartment) || 'Men’s Collection'] || []).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Product Type</label>
                  <select
                    value={editingProduct.productType || 'Formal'}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        productType: e.target.value as 'Formal' | 'Casual' | 'Ethnic',
                      })
                    }
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold cursor-pointer"
                  >
                    <option value="Formal">Formal</option>
                    <option value="Casual">Casual</option>
                    <option value="Ethnic">Ethnic</option>
                  </select>
                </div>
              </div>

              {/* Description + Active / Featured toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Product Description</label>
                  <textarea
                    rows={2}
                    value={editingProduct.description || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value })}
                    placeholder="Concise description displayed on the catalogue and product details..."
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs"
                  />
                </div>
                <div className="space-y-2 pt-5">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingProduct.isActive !== false}
                      onChange={(e) => setEditingProduct({ ...editingProduct, isActive: e.target.checked })}
                    />
                    <span>Active in Catalogue</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingProduct.isFeatured)}
                      onChange={(e) => setEditingProduct({ ...editingProduct, isFeatured: e.target.checked })}
                    />
                    <span>Featured on Homepage</span>
                  </label>
                </div>
              </div>

              {/* Design Code, Brand & Manufacturer */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Design / Style Code</label>
                  <input
                    type="text"
                    value={editingProduct.designStyleCode || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, designStyleCode: e.target.value })}
                    placeholder="e.g. MNR-BLZ-701"
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Brand or Label</label>
                  <input
                    type="text"
                    value={editingProduct.brand}
                    onChange={(e) => setEditingProduct({ ...editingProduct, brand: e.target.value })}
                    placeholder="e.g. Monarch Bespoke"
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Manufacturer / Production House</label>
                  <input
                    type="text"
                    value={editingProduct.manufacturer || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, manufacturer: e.target.value })}
                    placeholder="e.g. Kathmandu Atelier"
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* Fabric, Collection Occasion & Supplier */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Fabric & Material</label>
                  <input
                    type="text"
                    list="fabric-datalist"
                    value={editingProduct.fabric || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, fabric: e.target.value })}
                    placeholder="e.g. Pure Mulberry Silk"
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs"
                  />
                  <datalist id="fabric-datalist">
                    {COMMON_FABRICS.map((fab) => (
                      <option key={fab} value={fab} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Collection / Occasion</label>
                  <input
                    type="text"
                    list="occasion-datalist"
                    value={editingProduct.collectionOccasion || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, collectionOccasion: e.target.value })}
                    placeholder="e.g. Bridal & Trousseau"
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs"
                  />
                  <datalist id="occasion-datalist">
                    {FASHION_OCCASIONS.map((occ) => (
                      <option key={occ} value={occ} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Supplier</label>
                  <input
                    type="text"
                    value={editingProduct.supplier}
                    onChange={(e) => setEditingProduct({ ...editingProduct, supplier: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* Pricing, Unit & GST */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Purchase Cost ({settings.currency}) *</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={editingProduct.purchaseCost}
                    onChange={(e) => setEditingProduct({ ...editingProduct, purchaseCost: parseFloat(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Wholesale Selling Price ({settings.currency}) *</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={editingProduct.sellingPrice}
                    onChange={(e) => setEditingProduct({ ...editingProduct, sellingPrice: parseFloat(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Clothing / Textile Unit</label>
                  <select
                    value={editingProduct.unit}
                    onChange={(e) => setEditingProduct({ ...editingProduct, unit: e.target.value as any })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs cursor-pointer font-semibold"
                  >
                    <option value="pcs">Pieces (Pcs)</option>
                    <option value="metres">Metres (Fabrics)</option>
                    <option value="packs">Packs (e.g. 10 pcs)</option>
                    <option value="cartons">Cartons (Bulk)</option>
                    <option value="rolls">Rolls / Thaans</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">GST Rate (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    value={editingProduct.gstRate ?? settings.defaultVatPercent}
                    onChange={(e) => setEditingProduct({ ...editingProduct, gstRate: parseFloat(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono font-bold"
                  />
                </div>
              </div>

              {/* UNIFIED MASTER RATE & ORDER CAPS */}
              <div className="p-4 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#143f2c]">
                      Unified Master Rate (Same Across F, B &amp; C Packages)
                    </h4>
                    <p className="text-[11px] text-[#5b6962]">
                      Packages control Purchase Limit &amp; eligibility only. Every product uses the Master Selling Rate above.
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-white border border-[#d8d1c2] font-mono text-[11px] font-bold text-[#143f2c] tabular-nums">
                    Active Rate: ₹{Number(editingProduct.sellingPrice || 0).toLocaleString('en-IN')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block font-semibold text-[#143f2c] mb-1">Max Order Quantity Cap (Optional)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingProduct.maxOrderQuantity ?? ''}
                      onChange={(e) =>
                        setEditingProduct({
                          ...editingProduct,
                          maxOrderQuantity: e.target.value === '' ? undefined : parseInt(e.target.value, 10) || 0,
                        })
                      }
                      placeholder="No product qty cap"
                      className="w-full bg-white border border-[#c6a87b]/50 rounded-lg px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#143f2c] mb-1">Product Purchase Value Cap (INR, Optional)</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={editingProduct.purchaseLimitCap ?? ''}
                      onChange={(e) =>
                        setEditingProduct({
                          ...editingProduct,
                          purchaseLimitCap: e.target.value === '' ? undefined : parseFloat(e.target.value) || 0,
                        })
                      }
                      placeholder="No product value cap"
                      className="w-full bg-white border border-[#c6a87b]/50 rounded-lg px-3 py-2 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Product Photo Management & Pack Configuration */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-indigo-600" />
                    Product Photo & Visual Asset
                  </label>
                  {editingProduct.imageUrl && (
                    <button
                      type="button"
                      onClick={() => setEditingProduct({ ...editingProduct, imageUrl: '' })}
                      className="text-[11px] text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Remove Photo
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-4 items-start">
                  {/* Photo Preview Card */}
                  <div className="w-24 h-24 rounded-xl border-2 border-dashed border-slate-300 bg-white flex items-center justify-center overflow-hidden shrink-0 relative group shadow-2xs">
                    {editingProduct.imageUrl ? (
                      <>
                        <img
                          src={editingProduct.imageUrl}
                          alt="Preview"
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <span className="text-[10px] text-white font-semibold">Active</span>
                        </div>
                      </>
                    ) : (
                      <div className="text-center p-2 text-slate-400">
                        <ImageIcon className="w-6 h-6 mx-auto mb-1 stroke-1" />
                        <span className="text-[9px] block">No Photo</span>
                      </div>
                    )}
                  </div>

                  {/* Upload Controls & URL */}
                  <div className="flex-1 w-full space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Photo File</span>
                        <input
                          type="file"
                          accept={ACCEPT_BRAND_IMAGE_ATTR}
                          onChange={handleImageFileUpload}
                          className="hidden"
                        />
                      </label>
                      <span className="text-[11px] text-slate-400">or paste direct image URL below</span>
                    </div>

                    <input
                      type="url"
                      value={editingProduct.imageUrl || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, imageUrl: e.target.value })}
                      placeholder="/images/catalogue/mens_three_piece_suit.jpg or paste image URL"
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-800"
                    />

                    {/* Preset Sample Photos */}
                    <div className="pt-1">
                      <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                        Quick Garment Presets:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {ALL_FASHION_CATEGORIES.map((cat) => (
                          <button
                            key={cat.code}
                            type="button"
                            onClick={() => setEditingProduct({ ...editingProduct, imageUrl: cat.imageUrl })}
                            className="px-2 py-0.5 text-[10px] font-medium bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-md cursor-pointer transition-colors"
                          >
                            + {cat.department.startsWith('Women') ? 'W' : 'M'}: {cat.category}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Pack Size Configuration */}
                <div className="pt-2 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1 text-xs">
                      Pack Size in Pieces (if purchased in packs)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={editingProduct.packSizePieces || 1}
                      onChange={(e) => setEditingProduct({ ...editingProduct, packSizePieces: parseInt(e.target.value) || 1 })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-mono"
                      placeholder="e.g. 10 or 12"
                    />
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center">
                    Wholesale buyers can order individual pieces. If stock is purchased in packs of 10, total inventory will be counted and deducted per piece accurately.
                  </div>
                </div>
              </div>

              {/* Variants Section */}
              <div className="pt-2 border-t border-slate-200">
                <div className="flex justify-between items-center mb-2">
                  <div>
                    <h4 className="font-bold text-slate-900">Sizes, Colours & Stock Quantities</h4>
                    <span className="text-[11px] text-slate-500">Each variant tracks its own individual stock.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const newVar: ProductVariant = {
                        id: `v-${Date.now()}-${editingProduct.variants.length + 1}`,
                        size: 'L',
                        color: 'Black',
                        sku: '',
                        stock: 10,
                        lowStockAlert: 5,
                      };
                      setEditingProduct({
                        ...editingProduct,
                        variants: [...editingProduct.variants, newVar],
                      });
                    }}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded font-semibold text-[11px] flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Variant</span>
                  </button>
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {editingProduct.variants.map((v, idx) => (
                    <div
                      key={v.id}
                      className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center gap-2"
                    >
                      <div className="w-20">
                        <label className="block text-[10px] text-slate-500">Size</label>
                        <input
                          type="text"
                          required
                          value={v.size}
                          onChange={(e) => {
                            const updated = [...editingProduct.variants];
                            updated[idx] = { ...v, size: e.target.value };
                            setEditingProduct({ ...editingProduct, variants: updated });
                          }}
                          placeholder="M, 32..."
                          className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-bold"
                        />
                      </div>

                      <div className="w-28">
                        <label className="block text-[10px] text-slate-500">Colour</label>
                        <input
                          type="text"
                          required
                          value={v.color}
                          onChange={(e) => {
                            const updated = [...editingProduct.variants];
                            updated[idx] = { ...v, color: e.target.value };
                            setEditingProduct({ ...editingProduct, variants: updated });
                          }}
                          placeholder="White, Navy..."
                          className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs"
                        />
                      </div>

                      <div className="w-20">
                        <label className="block text-[10px] text-slate-500">
                          Stock ({editingProduct.unit})
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          required
                          value={v.stock}
                          onChange={(e) => {
                            const updated = [...editingProduct.variants];
                            updated[idx] = { ...v, stock: parseFloat(e.target.value) || 0 };
                            setEditingProduct({ ...editingProduct, variants: updated });
                          }}
                          className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold"
                        />
                      </div>

                      <div className="w-20">
                        <label className="block text-[10px] text-slate-500">Min Alert</label>
                        <input
                          type="number"
                          min={0}
                          value={v.lowStockAlert ?? 5}
                          onChange={(e) => {
                            const updated = [...editingProduct.variants];
                            updated[idx] = { ...v, lowStockAlert: parseInt(e.target.value) || 0 };
                            setEditingProduct({ ...editingProduct, variants: updated });
                          }}
                          className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono"
                        />
                      </div>

                      <div className="flex-1 min-w-[120px]">
                        <label className="block text-[10px] text-slate-500">Variant SKU (Optional)</label>
                        <input
                          type="text"
                          value={v.sku}
                          onChange={(e) => {
                            const updated = [...editingProduct.variants];
                            updated[idx] = { ...v, sku: e.target.value };
                            setEditingProduct({ ...editingProduct, variants: updated });
                          }}
                          placeholder="Auto-generated if empty"
                          className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-[11px] font-mono"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (editingProduct.variants.length <= 1) {
                            setProductModalError('Product must have at least one variant.');
                            return;
                          }
                          setProductModalError(null);
                          setEditingProduct({
                            ...editingProduct,
                            variants: editingProduct.variants.filter((_, i) => i !== idx),
                          });
                        }}
                        className="text-slate-400 hover:text-rose-600 p-1 self-end mb-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap justify-between items-center gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setPreviewProduct(editingProduct)}
                  className="px-3.5 py-2 border border-[#c6a87b] bg-[#efebe0] text-[#143f2c] rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Preview Before Publishing</span>
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingProduct(null)}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-[#143f2c] text-[#efebe0] rounded-lg font-bold hover:bg-[#143f2c]/90"
                  >
                    Save Garment Product
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: STOCK MOVEMENT AUDIT TRAIL */}
      {/* ========================================================================= */}
      {historyProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Stock Movement History</h3>
                <span className="text-xs text-slate-500">{historyProduct.name} ({historyProduct.sku})</span>
              </div>
              <button
                onClick={() => setHistoryProduct(null)}
                className="text-slate-400 hover:text-slate-700 font-bold text-lg"
              >
                &times;
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase">
                    <th className="py-2 px-3">Date/Time</th>
                    <th className="py-2 px-3">Variant</th>
                    <th className="py-2 px-3">Type</th>
                    <th className="py-2 px-3 text-right">Change</th>
                    <th className="py-2 px-3 text-right">After</th>
                    <th className="py-2 px-3">Reason / Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {stockMovements
                    .filter((m) => m.productId === historyProduct.id)
                    .map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                          {m.timestamp.slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="py-2 px-3 font-bold text-slate-900">
                          {m.size} / {m.color}
                        </td>
                        <td className="py-2 px-3 uppercase text-[10px]">
                          <span className={`px-2 py-0.5 rounded font-bold ${
                            m.quantityDelta > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                          }`}>
                            {m.type.replace('_', ' ')}
                          </span>
                        </td>
                        <td className={`py-2 px-3 text-right font-bold ${m.quantityDelta > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-900">{m.stockAfter}</td>
                        <td className="py-2 px-3 font-sans text-slate-600 text-[11px] truncate max-w-xs">
                          {m.reason}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setHistoryProduct(null)}
                className="px-4 py-1.5 bg-slate-900 text-white rounded text-xs font-semibold hover:bg-slate-800"
              >
                Close History
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preview Product Modal */}
      {previewProduct && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs">
          <div className="bg-[#efebe0] border border-[#c6a87b] rounded-2xl max-w-md w-full overflow-hidden shadow-2xl">
            <div className="aspect-[3/4] bg-white overflow-hidden relative">
              {previewProduct.imageUrl ? (
                <img
                  src={previewProduct.imageUrl}
                  alt={previewProduct.name || 'Product preview'}
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs">
                  No product image selected
                </div>
              )}
              <button
                type="button"
                onClick={() => setPreviewProduct(null)}
                className="absolute top-3 right-3 p-1.5 rounded-full bg-white/95 text-[#143f2c] shadow cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#143f2c]/70">
                <span>{previewProduct.department} · {previewProduct.productType || 'Formal'}</span>
                <span className="font-mono">{previewProduct.sku || 'UNSET-SKU'}</span>
              </div>
              <h4 className="text-base font-bold text-[#143f2c]">{previewProduct.name || 'Untitled Garment'}</h4>
              <p className="text-slate-600">{previewProduct.description || 'No description entered yet.'}</p>
              <div className="flex items-center justify-between pt-2 border-t border-[#d8d1c2]">
                <span className="font-mono font-bold text-[#143f2c]">
                  {previewProduct.sellingPrice > 0 ? `₹${previewProduct.sellingPrice.toLocaleString('en-IN')}` : 'Price pending'}
                </span>
                <span className="text-[11px] text-slate-600">
                  GST: {previewProduct.gstRate !== undefined ? `${previewProduct.gstRate}%` : 'Unset'} · Stock: {previewProduct.totalStock} pcs
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal (blocks deletion if referenced by historical orders/invoices) */}
      {pendingDeleteProduct && (() => {
        const isReferenced = referencedProductIds.has(pendingDeleteProduct.id);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
            <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-5 space-y-4 text-xs border border-slate-200">
              <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                <span>
                  {isReferenced
                    ? 'Cannot Delete Referenced Product'
                    : `Delete Garment "${pendingDeleteProduct.name}"?`}
                </span>
              </div>
              <p className="text-slate-600">
                {isReferenced ? (
                  <>
                    SKU <strong>{pendingDeleteProduct.sku}</strong> is linked to historical orders or invoices and cannot be deleted. Mark it <strong>Inactive</strong> instead to hide it from the active catalogue while preserving records.
                  </>
                ) : (
                  <>
                    This removes SKU <strong>{pendingDeleteProduct.sku}</strong> from the active product catalog. Historical invoice items remain intact.
                  </>
                )}
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingDeleteProduct(null)}
                  className="px-3.5 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-semibold"
                >
                  Cancel
                </button>
                {isReferenced ? (
                  <button
                    type="button"
                    onClick={async () => {
                      const prod = pendingDeleteProduct;
                      setPendingDeleteProduct(null);
                      await saveProduct({ ...prod, isActive: false, updatedAt: new Date().toISOString() });
                    }}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold"
                  >
                    Mark Inactive Instead
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      const id = pendingDeleteProduct.id;
                      setPendingDeleteProduct(null);
                      await deleteProduct(id);
                    }}
                    className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold"
                  >
                    Delete Product
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
