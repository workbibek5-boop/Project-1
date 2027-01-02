/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import {
  AppSettings,
  clothingDb,
  BillingCounter,
  BACKUP_COLLECTIONS,
  EXTENDED_BACKUP_COLLECTIONS,
  ALL_BACKUP_COLLECTIONS,
  BackupValidationResult,
  RestoreBackupOptions,
} from '../../db/indexedDb';
import { formatNpr } from '../../i18n';
import { safeStorage } from '../../utils/safeStorage';
import {
  ACCEPT_BRAND_IMAGE_ATTR,
  readValidatedImageAsDataUrl,
} from '../../utils/assetValidation';
import { SafeFreshStartPanel } from './SafeFreshStartPanel';
import {
  Settings,
  Building,
  Receipt,
  ShieldCheck,
  Globe,
  Database,
  Activity,
  Check,
  AlertTriangle,
  Lock,
  KeyRound,
  Download,
  Upload,
  RefreshCw,
  Sliders,
  DollarSign,
  Printer,
  UserCheck,
  Info,
  Phone,
  Mail,
  MessageCircle,
  Eye,
  EyeOff,
  Package,
  Layers,
  CreditCard,
  Users,
  ShieldAlert,
  Server,
  Terminal,
  MapPin,
  CheckCircle2,
  Truck,
  Image as ImageIcon,
} from 'lucide-react';
import { CbfOrderManager } from '../admin/CbfOrderManager';
import { AdminAccountSecurityPanel } from '../admin/AdminAccountSecurityPanel';

export type SettingsSubTab =
  | 'business_profile'
  | 'store_appearance'
  | 'product_display'
  | 'customer_approval'
  | 'pricing_rules'
  | 'orders_billing'
  | 'tax_config'
  | 'inventory_pos'
  | 'payment_balances'
  | 'user_roles'
  | 'security_access'
  | 'notifications_contact'
  | 'cloud_offline'
  | 'system_diagnostics';

interface SettingsWorkspaceProps {
  initialSection?: SettingsSubTab;
}

export const SettingsWorkspace: React.FC<SettingsWorkspaceProps> = ({
  initialSection = 'business_profile',
}) => {
  const {
    settings,
    updateSettings,
    products,
    sales,
    customers,
    purchases,
    centralOrders,
    expenses,
    isOnline,
    lockApp,
    setOwnerPin,
    removeOwnerPin,
    refreshAllData,
    consolidateDesignatedPosCounter,
    exportJsonBackup,
    validateBackupData,
    restoreJsonBackup,
    detectBackupCollisions,
    exportProductsCsv,
    exportSalesCsv,
    exportInventoryCsv,
  } = useClothingWholesale();

  // Exactly 14 Organized Subtabs as specified in PART 6
  const [activeSection, setActiveSection] = useState<SettingsSubTab>(initialSection);

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
    }
  }, [initialSection]);

  // JSON Restore & Validation State
  const [restoreCandidateData, setRestoreCandidateData] = useState<any | null>(null);
  const [restoreValidationSummary, setRestoreValidationSummary] = useState<BackupValidationResult | null>(null);
  const [restoreErrorMessage, setRestoreErrorMessage] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreSuccessMessage, setRestoreSuccessMessage] = useState<string | null>(null);
  const [restoreCollisions, setRestoreCollisions] = useState<{
    totalCollisions: number;
    storeCollisions: Record<string, { count: number; collidingIds: string[] }>;
  } | null>(null);
  const [lastBackupDownloadIso, setLastBackupDownloadIso] = useState<string | null>(() => {
    return safeStorage.getItem('LAST_BACKUP_DOWNLOAD_TIME') || settings.lastBackupDate || null;
  });

  // Business & Branding form state
  const [businessForm, setBusinessForm] = useState({
    businessName: settings.businessName || '',
    tradingName: settings.tradingName || '',
    manufacturerName: settings.manufacturerName || 'Himalayan Spinning & Weaving Mills',
    factoryLocation: settings.factoryLocation || 'Industrial Estate, Biratnagar & Kathmandu Hub',
    manufacturingCapabilities:
      settings.manufacturingCapabilities ||
      'Direct mill knitting, spinning, 160–380 GSM circular knits, fleece & anti-curl piqué finishing.',
    productSpecialties:
      settings.productSpecialties ||
      'Heavy fleece hoodies, 100% compact combed cotton t-shirts, piqué polos, and winter thermal jackets.',
    companyOverviewText:
      settings.companyOverviewText ||
      'Leading clothing wholesaler and textile manufacturer serving retailers across all 77 districts of Nepal.',
    panVatNumber: settings.panVatNumber || '601234567',
    currency: settings.currency || 'NPR',
    currencySymbol: settings.currencySymbol || 'रू',
    address: settings.address || '',
    phone: settings.phone || '',
    email: settings.email || '',
  });

  // Store Appearance, Branding & Assets
  const [storeAppearanceForm, setStoreAppearanceForm] = useState({
    slogan: settings.slogan || 'Style. Quality. Elegance.',
    companyLogoUrl: settings.companyLogoUrl || '',
    bannerImageUrl:
      settings.bannerImageUrl || '/images/catalogue/eleva_showroom.jpg',
    announcementBanner:
      settings.storefrontSettings?.announcementBanner ||
      'Direct Factory Wholesale Dispatch across India (INR & GST)',
    companyPhotos: settings.companyPhotos || [],
    promotionalBanners: settings.promotionalBanners || [],
  });
  const [assetUploadError, setAssetUploadError] = useState<string | null>(null);
  const [newPhotoTitle, setNewPhotoTitle] = useState('');
  const [newBannerTitle, setNewBannerTitle] = useState('');

  // Product Display & Catalogue
  const [productDisplayForm, setProductDisplayForm] = useState({
    showStockCount: settings.storefrontSettings?.showStockCount !== false,
    storefrontProductsVisible: settings.storefrontProductsVisible !== false,
    defaultLowStockThreshold: settings.defaultLowStockThreshold ?? 15,
  });

  // Customer Registration & Approval
  const [customerApprovalForm, setCustomerApprovalForm] = useState({
    customerRegistrationsEnabled: settings.customerRegistrationsEnabled !== false,
    requireCustomerApproval: settings.storefrontSettings?.requireCustomerApproval !== false,
  });

  // Pricing & Wholesale Rules (Includes PART 6 Tier-Based Pricing Visibility Toggle)
  const [pricingRulesForm, setPricingRulesForm] = useState({
    hideTierPricing: settings.hideTierPricing === true,
    limitC: settings.cbfAmounts?.C ? String(settings.cbfAmounts.C) : '101000',
    limitB: settings.cbfAmounts?.B ? String(settings.cbfAmounts.B) : '35000',
    limitF: settings.cbfAmounts?.F ? String(settings.cbfAmounts.F) : '7000',
  });

  // Orders and Billing
  const [billingForm, setBillingForm] = useState({
    invoicePrefix: settings.invoicePrefix || 'INV-2026-',
    invoiceFooterNote:
      settings.invoiceFooterNote ||
      'Thank you for your business. Wholesale goods sold in cash terms.',
  });

  // GST and Tax Configuration
  const [taxForm, setTaxForm] = useState({
    taxEnabled: settings.taxEnabled ?? true,
    defaultVatPercent: settings.defaultVatPercent ?? 13,
  });

  // Inventory and POS Configuration
  const [inventoryPosForm, setInventoryPosForm] = useState({
    allowNegativeStock: settings.allowNegativeStock ?? false,
    thermalPrinterWidth: settings.thermalPrinterWidth || '80mm',
  });
  const [consolidatingCounter, setConsolidatingCounter] = useState(false);
  const [consolidateNotice, setConsolidateNotice] = useState<string | null>(null);

  // Notifications and Contact Details (PART 10 email & WhatsApp numbers)
  const [contactForm, setContactForm] = useState({
    email: settings.email || 'sales@example.com',
    whatsAppNumber: settings.storefrontSettings?.whatsAppNumber || settings.phone || '+9779841234567',
    businessGreeting:
      settings.storefrontSettings?.businessGreeting ||
      'Hello, I am interested in wholesale trade enquiries regarding your garment collections.',
    phone: settings.phone || '+977-1-4220000',
    address: settings.address || 'New Road Garment Hub, Kathmandu, Nepal',
  });

  // Security and PIN Form
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [pinStatusMessage, setPinStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Global Save Feedback
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);

  const showSuccessNotice = (msg: string) => {
    setSaveSuccessMessage(msg);
    setTimeout(() => setSaveSuccessMessage(null), 3000);
  };

  // Handlers
  const handleSaveBusinessProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      businessName: businessForm.businessName.trim(),
      tradingName: businessForm.tradingName.trim(),
      manufacturerName: businessForm.manufacturerName.trim(),
      factoryLocation: businessForm.factoryLocation.trim(),
      manufacturingCapabilities: businessForm.manufacturingCapabilities.trim(),
      productSpecialties: businessForm.productSpecialties.trim(),
      companyOverviewText: businessForm.companyOverviewText.trim(),
      panVatNumber: businessForm.panVatNumber.trim(),
      currency: businessForm.currency.trim(),
      currencySymbol: businessForm.currencySymbol.trim(),
      address: businessForm.address.trim(),
      phone: businessForm.phone.trim(),
      email: businessForm.email.trim(),
    });
    showSuccessNotice('Business profile & manufacturing identities saved successfully!');
  };

  const handleBrandingAssetUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'logo' | 'photo' | 'banner'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAssetUploadError(null);
    const res = await readValidatedImageAsDataUrl(file, kind);
    e.target.value = '';
    if (!res.success || !res.dataUrl) {
      setAssetUploadError(res.error || 'Invalid image file.');
      return;
    }
    const now = new Date().toISOString();
    if (kind === 'logo') {
      setStoreAppearanceForm((prev) => ({ ...prev, companyLogoUrl: res.dataUrl! }));
      showSuccessNotice('Logo validated and staged. Click "Save Branding & Assets" to apply.');
    } else if (kind === 'photo') {
      const title = newPhotoTitle.trim() || file.name.replace(/\.[^.]+$/, '');
      setStoreAppearanceForm((prev) => ({
        ...prev,
        companyPhotos: [
          ...prev.companyPhotos,
          { id: `cph-${Date.now()}`, title, imageUrl: res.dataUrl!, uploadedAt: now },
        ],
      }));
      setNewPhotoTitle('');
      showSuccessNotice('Company photo staged. Click "Save Branding & Assets" to apply.');
    } else {
      const title = newBannerTitle.trim() || file.name.replace(/\.[^.]+$/, '');
      setStoreAppearanceForm((prev) => ({
        ...prev,
        bannerImageUrl: res.dataUrl!,
        promotionalBanners: [
          ...prev.promotionalBanners,
          { id: `bnr-${Date.now()}`, title, imageUrl: res.dataUrl!, uploadedAt: now },
        ],
      }));
      setNewBannerTitle('');
      showSuccessNotice('Promotional banner staged. Click "Save Branding & Assets" to apply.');
    }
  };

  const handleSaveStoreAppearance = async (e: React.FormEvent) => {
    e.preventDefault();
    setAssetUploadError(null);
    await updateSettings({
      slogan: storeAppearanceForm.slogan.trim() || 'Style. Quality. Elegance.',
      companyLogoUrl: storeAppearanceForm.companyLogoUrl || undefined,
      bannerImageUrl: storeAppearanceForm.bannerImageUrl.trim(),
      companyPhotos: storeAppearanceForm.companyPhotos,
      promotionalBanners: storeAppearanceForm.promotionalBanners,
      storefrontSettings: {
        ...settings.storefrontSettings,
        announcementBanner: storeAppearanceForm.announcementBanner.trim(),
      },
    });
    showSuccessNotice('Company branding, logo, photos, and banners saved successfully!');
  };

  const handleSaveProductDisplay = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      storefrontProductsVisible: productDisplayForm.storefrontProductsVisible,
      defaultLowStockThreshold: Number(productDisplayForm.defaultLowStockThreshold) || 15,
      storefrontSettings: {
        ...settings.storefrontSettings,
        showStockCount: productDisplayForm.showStockCount,
      },
    });
    showSuccessNotice('Product display preferences updated!');
  };

  const handleSaveCustomerApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      customerRegistrationsEnabled: customerApprovalForm.customerRegistrationsEnabled,
      storefrontSettings: {
        ...settings.storefrontSettings,
        requireCustomerApproval: customerApprovalForm.requireCustomerApproval,
      },
    });
    showSuccessNotice('Customer registration & approval policy saved!');
  };

  const handleSavePricingRules = async (e: React.FormEvent) => {
    e.preventDefault();
    const cVal = pricingRulesForm.limitC ? Number(pricingRulesForm.limitC) : 101000;
    const bVal = pricingRulesForm.limitB ? Number(pricingRulesForm.limitB) : 35000;
    const fVal = pricingRulesForm.limitF ? Number(pricingRulesForm.limitF) : 7000;

    await updateSettings({
      hideTierPricing: pricingRulesForm.hideTierPricing,
      cbfAmounts: {
        C: cVal,
        B: bVal,
        F: fVal,
      },
    });
    showSuccessNotice(
      pricingRulesForm.hideTierPricing
        ? 'Tier-based pricing is now HIDDEN across customer-facing Store Portal.'
        : 'Tier-based pricing restored and visible to authorized wholesale customers.'
    );
  };

  const handleSaveBilling = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      invoicePrefix: billingForm.invoicePrefix.trim(),
      invoiceFooterNote: billingForm.invoiceFooterNote.trim(),
    });
    showSuccessNotice('Invoice & billing rules updated!');
  };

  const handleSaveTax = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      taxEnabled: taxForm.taxEnabled,
      defaultVatPercent: Number(taxForm.defaultVatPercent) || 13,
    });
    showSuccessNotice('GST / Tax configuration updated!');
  };

  const handleSaveInventoryPos = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      allowNegativeStock: inventoryPosForm.allowNegativeStock,
      thermalPrinterWidth: inventoryPosForm.thermalPrinterWidth as any,
    });
    showSuccessNotice('Inventory rules & POS thermal printer settings saved!');
  };

  const handleConsolidatePos = async () => {
    setConsolidatingCounter(true);
    setConsolidateNotice(null);
    try {
      const counter = await consolidateDesignatedPosCounter();
      setConsolidateNotice(
        `Successfully verified & designated single POS Counter: ${counter.code} (${counter.name}). All billing and inventory movements strictly map here.`
      );
    } catch (err: any) {
      setConsolidateNotice(`Error consolidating counter: ${err.message}`);
    } finally {
      setConsolidatingCounter(false);
    }
  };

  const handleSaveContactDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      email: contactForm.email.trim(),
      phone: contactForm.phone.trim(),
      address: contactForm.address.trim(),
      storefrontSettings: {
        ...settings.storefrontSettings,
        whatsAppNumber: contactForm.whatsAppNumber.trim(),
        businessGreeting: contactForm.businessGreeting.trim(),
      },
    });
    showSuccessNotice('Contact details & WhatsApp trade inquiry settings saved!');
  };

  const handleUpdatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinStatusMessage(null);

    if (newPinInput.length < 4) {
      setPinStatusMessage({ type: 'error', text: 'PIN must be at least 4 digits.' });
      return;
    }
    if (newPinInput !== confirmPinInput) {
      setPinStatusMessage({ type: 'error', text: 'New PIN and confirm PIN do not match.' });
      return;
    }

    try {
      await setOwnerPin(newPinInput);
      setNewPinInput('');
      setConfirmPinInput('');
      setCurrentPinInput('');
      setPinStatusMessage({ type: 'success', text: 'Terminal Owner PIN set successfully!' });
    } catch (err: any) {
      setPinStatusMessage({ type: 'error', text: err?.message || 'Failed to update PIN.' });
    }
  };

  const [confirmRemovePin, setConfirmRemovePin] = useState(false);

  const handleRemovePin = async () => {
    await removeOwnerPin();
    setConfirmRemovePin(false);
    setPinStatusMessage({ type: 'success', text: 'Master Terminal PIN removed.' });
  };

  const handleDownloadBackup = async () => {
    const nowIso = new Date().toISOString();
    safeStorage.setItem('LAST_BACKUP_DOWNLOAD_TIME', nowIso);
    setLastBackupDownloadIso(nowIso);
    await exportJsonBackup();
  };

  const handleFileSelectForRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const parsed = JSON.parse(text);
        const validation = validateBackupData(parsed);
        if (!validation.valid) {
          setRestoreErrorMessage(validation.error || 'The backup file is corrupt or incompatible.');
          setRestoreCandidateData(null);
          setRestoreValidationSummary(null);
          setRestoreCollisions(null);
        } else {
          setRestoreErrorMessage(null);
          setRestoreCandidateData(parsed);
          setRestoreValidationSummary(validation);
          detectBackupCollisions(parsed).then(setRestoreCollisions).catch(() => setRestoreCollisions(null));
        }
      } catch {
        setRestoreErrorMessage('Invalid JSON format: Unable to read file.');
        setRestoreCandidateData(null);
        setRestoreValidationSummary(null);
        setRestoreCollisions(null);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmRestore = async (mode: 'full' | 'legacy_merge' = 'full') => {
    if (!restoreCandidateData) return;
    setIsRestoring(true);
    setRestoreErrorMessage(null);

    const res = await restoreJsonBackup(JSON.stringify(restoreCandidateData), { mode });
    setIsRestoring(false);

    if (res.success) {
      const restoredCount = res.restoredStores?.length || ALL_BACKUP_COLLECTIONS.length;
      setRestoreCandidateData(null);
      setRestoreValidationSummary(null);
      setRestoreCollisions(null);
      setRestoreSuccessMessage(
        mode === 'legacy_merge'
          ? 'Safe Legacy Import complete! Present collections restored while absent stores were strictly preserved untouched.'
          : `Database successfully restored and reloaded across ${restoredCount} collections!`
      );
      setTimeout(() => setRestoreSuccessMessage(null), 5000);
    } else {
      setRestoreErrorMessage(res.error || 'Failed to restore database.');
    }
  };

  // 14 Subtabs Definition
  const subtabsList: Array<{ id: SettingsSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'business_profile', label: '1. Business Profile & Branding', icon: Building },
    { id: 'store_appearance', label: '2. Store Portal Appearance', icon: Globe },
    { id: 'product_display', label: '3. Product Display & Catalogue', icon: Package },
    { id: 'customer_approval', label: '4. Customer Registration & Approval', icon: UserCheck },
    { id: 'pricing_rules', label: '5. Pricing & Wholesale Rules', icon: DollarSign },
    { id: 'orders_billing', label: '6. Orders & Invoicing', icon: Receipt },
    { id: 'tax_config', label: '7. GST & Tax Configuration', icon: CreditCard },
    { id: 'inventory_pos', label: '8. Inventory & POS Counter', icon: Terminal },
    { id: 'payment_balances', label: '9. Payment & Balance Policy', icon: Receipt },
    { id: 'user_roles', label: '10. User Roles & Permissions', icon: Users },
    { id: 'security_access', label: '11. Security & Terminal Lock', icon: Lock },
    { id: 'notifications_contact', label: '12. Notifications & Contact (Email/WhatsApp)', icon: Phone },
    { id: 'cloud_offline', label: '13. Cloud Sync & Offline Settings', icon: Server },
    { id: 'system_diagnostics', label: '14. Diagnostics & Database Backup', icon: Database },
  ];

  return (
    <div className="space-y-6">
      {/* Workspace Header */}
      <div className="border-b border-slate-200 pb-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
          <span>Enterprise Central Control Panel</span>
          <span aria-hidden="true">·</span>
          <span>Admin & Store Portals</span>
        </div>
        <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 mt-0.5">
          Settings & More — Master Control Panel
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Consolidated administration governing customer approval policies, tier pricing visibility, designated POS counter, branding, and contact channels.
        </p>
      </div>

      {/* Global Success Notification */}
      {saveSuccessMessage && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-bold flex items-center gap-2 shadow-2xs">
          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{saveSuccessMessage}</span>
        </div>
      )}

      {/* 14 Subtabs Grid Navigation */}
      <div className="bg-slate-100 p-1.5 rounded-2xl border border-slate-200/80 shadow-2xs">
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-1">
          {subtabsList.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`flex items-center gap-1.5 p-2 rounded-xl text-xs font-bold transition-all cursor-pointer text-left truncate ${
                  isActive
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
                }`}
                title={tab.label}
              >
                <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-amber-400' : 'text-slate-400'}`} />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 1. BUSINESS PROFILE AND BRANDING */}
      {/* ========================================================================= */}
      {activeSection === 'business_profile' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Building className="w-4 h-4 text-amber-500" />
              <span>Business Profile & Manufacturing Identities</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Supports unified company branding and factory/mill manufacturing branding.
            </p>
          </div>

          <form onSubmit={handleSaveBusinessProfile} className="space-y-4 max-w-3xl text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-700 font-bold mb-1">Company / Enterprise Legal Name *</label>
                <input
                  type="text"
                  required
                  value={businessForm.businessName}
                  onChange={(e) => setBusinessForm({ ...businessForm, businessName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Trading / Brand Name</label>
                <input
                  type="text"
                  value={businessForm.tradingName}
                  onChange={(e) => setBusinessForm({ ...businessForm, tradingName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-700 font-bold mb-1">Manufacturer / Factory Name</label>
                <input
                  type="text"
                  value={businessForm.manufacturerName}
                  onChange={(e) => setBusinessForm({ ...businessForm, manufacturerName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Factory & Mill Location</label>
                <input
                  type="text"
                  value={businessForm.factoryLocation}
                  onChange={(e) => setBusinessForm({ ...businessForm, factoryLocation: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Manufacturing Capabilities</label>
              <textarea
                rows={2}
                value={businessForm.manufacturingCapabilities}
                onChange={(e) => setBusinessForm({ ...businessForm, manufacturingCapabilities: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Product Specialties</label>
              <input
                type="text"
                value={businessForm.productSpecialties}
                onChange={(e) => setBusinessForm({ ...businessForm, productSpecialties: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-slate-700 font-bold mb-1">PAN / VAT Registration #</label>
                <input
                  type="text"
                  value={businessForm.panVatNumber}
                  onChange={(e) => setBusinessForm({ ...businessForm, panVatNumber: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Currency Code</label>
                <input
                  type="text"
                  value={businessForm.currency}
                  onChange={(e) => setBusinessForm({ ...businessForm, currency: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Currency Symbol</label>
                <input
                  type="text"
                  value={businessForm.currencySymbol}
                  onChange={(e) => setBusinessForm({ ...businessForm, currencySymbol: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                Save Business Profile
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. COMPANY BRANDING, ASSETS & STORE PORTAL APPEARANCE */}
      {/* ========================================================================= */}
      {activeSection === 'store_appearance' && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-[#d8d1c2] pb-3">
            <h2 className="text-base font-bold text-[#143f2c] flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#c6a87b]" />
              <span>Company Branding, Assets &amp; Storefront Appearance</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Upload your official logo (max 2 MB), company photographs, and promotional banners (max 5 MB). Only PNG, JPG, JPEG, and WebP images are allowed.
            </p>
          </div>

          {assetUploadError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{assetUploadError}</span>
            </div>
          )}

          <form onSubmit={handleSaveStoreAppearance} className="space-y-6 max-w-3xl text-xs">
            {/* Official Company Logo (Max 2 MB) */}
            <div className="p-4 bg-[#efebe0]/60 border border-[#d8d1c2] rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-[#143f2c]">Official Company Logo</h3>
                  <p className="text-[11px] text-slate-600">
                    Used across Admin Portal, Storefront, Login, Customer Portal, Invoices/Receipts, and Reports. Max 2 MB (PNG, JPG, JPEG, WebP).
                  </p>
                </div>
                <label className="px-3.5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-semibold rounded-xl cursor-pointer inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Logo</span>
                  <input
                    type="file"
                    accept={ACCEPT_BRAND_IMAGE_ATTR}
                    onChange={(e) => void handleBrandingAssetUpload(e, 'logo')}
                    className="hidden"
                  />
                </label>
              </div>
              {storeAppearanceForm.companyLogoUrl ? (
                <div className="flex items-center gap-4 bg-white p-3 rounded-xl border border-[#d8d1c2]">
                  <img
                    src={storeAppearanceForm.companyLogoUrl}
                    alt="Official Company Logo Preview"
                    className="h-14 w-auto max-w-[200px] object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setStoreAppearanceForm((prev) => ({ ...prev, companyLogoUrl: '' }))}
                    className="px-3 py-1.5 border border-rose-200 text-rose-700 hover:bg-rose-50 rounded-lg font-semibold cursor-pointer"
                  >
                    Remove Logo
                  </button>
                </div>
              ) : (
                <div className="bg-white p-3 rounded-xl border border-dashed border-[#c6a87b] text-[#143f2c] font-bold">
                  ELEVA TEXTILE PVT LTD{' '}
                  <span className="font-normal text-slate-500 text-[11px]">
                    (temporary text-based name until official logo is uploaded)
                  </span>
                </div>
              )}
            </div>

            {/* Official Slogan */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[#143f2c] font-bold mb-1">Official Company Slogan</label>
                <input
                  type="text"
                  value={storeAppearanceForm.slogan}
                  onChange={(e) => setStoreAppearanceForm({ ...storeAppearanceForm, slogan: e.target.value })}
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl focus:ring-2 focus:ring-[#143f2c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[#143f2c] font-bold mb-1">Store Announcement Bar Text</label>
                <input
                  type="text"
                  value={storeAppearanceForm.announcementBanner}
                  onChange={(e) => setStoreAppearanceForm({ ...storeAppearanceForm, announcementBanner: e.target.value })}
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl focus:ring-2 focus:ring-[#143f2c] focus:outline-none"
                />
              </div>
            </div>

            {/* Locked Brand Palette Display */}
            <div className="p-3 bg-[#efebe0]/50 border border-[#d8d1c2] rounded-xl">
              <div className="text-[11px] font-bold text-[#143f2c] mb-2">Locked Official Brand Colors</div>
              <div className="flex flex-wrap gap-3 text-[11px] font-mono">
                <span className="inline-flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-lg border border-[#d8d1c2]">
                  <span className="w-3.5 h-3.5 rounded bg-[#143f2c] border border-black/10" /> Forest Green #143f2c
                </span>
                <span className="inline-flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-lg border border-[#d8d1c2]">
                  <span className="w-3.5 h-3.5 rounded bg-[#c6a87b] border border-black/10" /> Warm Gold #c6a87b
                </span>
                <span className="inline-flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-lg border border-[#d8d1c2]">
                  <span className="w-3.5 h-3.5 rounded bg-[#efebe0] border border-black/10" /> Rich Cream #efebe0
                </span>
              </div>
            </div>

            {/* Promotional Banner Upload (Max 5 MB) + URL */}
            <div className="space-y-2">
              <label className="block text-[#143f2c] font-bold">Main Hero / Promotional Banner (URL or Upload max 5 MB)</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  placeholder="Optional banner title"
                  value={newBannerTitle}
                  onChange={(e) => setNewBannerTitle(e.target.value)}
                  className="sm:w-48 px-3 py-2 border border-[#d8d1c2] rounded-xl"
                />
                <input
                  type="url"
                  value={storeAppearanceForm.bannerImageUrl}
                  onChange={(e) => setStoreAppearanceForm({ ...storeAppearanceForm, bannerImageUrl: e.target.value })}
                  className="flex-1 px-3 py-2 border border-[#d8d1c2] rounded-xl focus:ring-2 focus:ring-[#143f2c] focus:outline-none font-mono"
                />
                <label className="px-3.5 py-2 bg-[#c6a87b] hover:bg-[#143f2c] text-[#143f2c] hover:text-[#efebe0] font-semibold rounded-xl cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Banner</span>
                  <input
                    type="file"
                    accept={ACCEPT_BRAND_IMAGE_ATTR}
                    onChange={(e) => void handleBrandingAssetUpload(e, 'banner')}
                    className="hidden"
                  />
                </label>
              </div>
              {storeAppearanceForm.bannerImageUrl && (
                <div className="mt-2 w-full h-32 rounded-xl overflow-hidden border border-[#d8d1c2] bg-slate-100">
                  <img
                    src={storeAppearanceForm.bannerImageUrl}
                    alt="Store Banner Preview"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
              {storeAppearanceForm.promotionalBanners.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2">
                  {storeAppearanceForm.promotionalBanners.map((b) => (
                    <div key={b.id} className="border border-[#d8d1c2] rounded-xl overflow-hidden bg-white">
                      <img src={b.imageUrl} alt={b.title} className="w-full h-20 object-cover" />
                      <div className="p-2 flex items-center justify-between gap-1 text-[10px]">
                        <span className="truncate font-semibold">{b.title}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setStoreAppearanceForm((prev) => ({
                              ...prev,
                              promotionalBanners: prev.promotionalBanners.filter((x) => x.id !== b.id),
                            }))
                          }
                          className="text-rose-600 hover:underline shrink-0 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Company Photographs Gallery (Max 5 MB) */}
            <div className="space-y-2 border-t border-[#d8d1c2] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-[#143f2c] font-bold">Company Photographs (max 5 MB each)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Photo caption"
                    value={newPhotoTitle}
                    onChange={(e) => setNewPhotoTitle(e.target.value)}
                    className="px-3 py-1.5 border border-[#d8d1c2] rounded-lg"
                  />
                  <label className="px-3.5 py-2 bg-[#c6a87b] hover:bg-[#143f2c] text-[#143f2c] hover:text-[#efebe0] font-semibold rounded-xl cursor-pointer inline-flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Add Photo</span>
                    <input
                      type="file"
                      accept={ACCEPT_BRAND_IMAGE_ATTR}
                      onChange={(e) => void handleBrandingAssetUpload(e, 'photo')}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
              {storeAppearanceForm.companyPhotos.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                  {storeAppearanceForm.companyPhotos.map((p) => (
                    <div key={p.id} className="border border-[#d8d1c2] rounded-xl overflow-hidden bg-white">
                      <img src={p.imageUrl} alt={p.title} className="w-full h-24 object-cover" />
                      <div className="p-2 flex items-center justify-between gap-1 text-[10px]">
                        <span className="truncate font-semibold">{p.title}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setStoreAppearanceForm((prev) => ({
                              ...prev,
                              companyPhotos: prev.companyPhotos.filter((x) => x.id !== p.id),
                            }))
                          }
                          className="text-rose-600 hover:underline shrink-0 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">No company photographs uploaded yet.</p>
              )}
            </div>

            <div className="pt-3 border-t border-[#d8d1c2] flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                Save Branding &amp; Assets
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. PRODUCT DISPLAY AND CATALOGUE */}
      {/* ========================================================================= */}
      {activeSection === 'product_display' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Package className="w-4 h-4 text-indigo-600" />
              <span>Product Display & Catalogue Rules</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Control piece counts visibility and inventory alert thresholds for buyers.
            </p>
          </div>

          <form onSubmit={handleSaveProductDisplay} className="space-y-4 max-w-2xl text-xs">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={productDisplayForm.showStockCount}
                  onChange={(e) => setProductDisplayForm({ ...productDisplayForm, showStockCount: e.target.checked })}
                  className="w-4 h-4 rounded text-slate-900"
                />
                <div>
                  <strong className="text-slate-900 block font-semibold">Display Available Stock Pieces to Buyers</strong>
                  <span className="text-slate-500 block text-[11px]">
                    When checked, buyers see the exact stock balance in pieces for each product variant.
                  </span>
                </div>
              </label>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={productDisplayForm.storefrontProductsVisible}
                  onChange={(e) =>
                    setProductDisplayForm({ ...productDisplayForm, storefrontProductsVisible: e.target.checked })
                  }
                  className="w-4 h-4 rounded text-slate-900"
                />
                <div>
                  <strong className="text-slate-900 block font-semibold">Enable Storefront Product Catalogue</strong>
                  <span className="text-slate-500 block text-[11px]">
                    Allows buyers to view the wholesale catalogue.
                  </span>
                </div>
              </label>
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Default Low Stock Alert Threshold (Pieces)</label>
              <input
                type="number"
                min={1}
                value={productDisplayForm.defaultLowStockThreshold}
                onChange={(e) =>
                  setProductDisplayForm({ ...productDisplayForm, defaultLowStockThreshold: Number(e.target.value) })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none max-w-xs"
              />
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                Save Display Rules
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. CUSTOMER REGISTRATION AND APPROVAL */}
      {/* ========================================================================= */}
      {activeSection === 'customer_approval' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-600" />
              <span>Customer Registration & Approval Workflow</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Require administrative approval before newly registered buyers can place bulk orders or view restricted trade data.
            </p>
          </div>

          <form onSubmit={handleSaveCustomerApproval} className="space-y-4 max-w-2xl text-xs">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={customerApprovalForm.requireCustomerApproval}
                  onChange={(e) =>
                    setCustomerApprovalForm({ ...customerApprovalForm, requireCustomerApproval: e.target.checked })
                  }
                  className="w-4 h-4 rounded text-slate-900"
                />
                <div>
                  <strong className="text-slate-900 block font-semibold">
                    Enforce Admin Approval for New Retailers (Mandatory Verification)
                  </strong>
                  <span className="text-slate-500 block text-[11px]">
                    When enabled, new registrations enter the Admin Approval Queue with status Pending Approval. Unapproved accounts cannot place orders.
                  </span>
                </div>
              </label>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={customerApprovalForm.customerRegistrationsEnabled}
                  onChange={(e) =>
                    setCustomerApprovalForm({
                      ...customerApprovalForm,
                      customerRegistrationsEnabled: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded text-slate-900"
                />
                <div>
                  <strong className="text-slate-900 block font-semibold">
                    Accept Public Storefront Registrations
                  </strong>
                  <span className="text-slate-500 block text-[11px]">
                    Allows visiting clothing retailers to submit wholesale buyer applications online.
                  </span>
                </div>
              </label>
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                Save Approval Policy
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 5. PRICING AND WHOLESALE RULES (INCLUDES HIDE TIER-BASED PRICING) */}
      {/* ========================================================================= */}
      {activeSection === 'pricing_rules' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-emerald-600" />
              <span>Pricing & Wholesale Rules (Tier Visibility Control)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Configure wholesale tier parameters and toggle tier pricing visibility for public storefront buyers.
            </p>
          </div>

          <form onSubmit={handleSavePricingRules} className="space-y-4 max-w-2xl text-xs">
            {/* PART 6 CRITICAL REQUIREMENT: HIDE TIER-BASED PRICING */}
            <div className="p-4 bg-amber-50 border border-amber-300 rounded-2xl space-y-2">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {pricingRulesForm.hideTierPricing ? (
                      <EyeOff className="w-4 h-4 text-amber-700" />
                    ) : (
                      <Eye className="w-4 h-4 text-amber-700" />
                    )}
                    <strong className="text-sm text-slate-900 font-bold">
                      Hide Tier-Based Pricing Across Customer Storefront
                    </strong>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    When active, all tier-specific labels, category codes, and internal tier price breakdowns are hidden throughout the customer-facing Store Portal. Existing customer pricing records and database values remain intact and can be restored anytime without rebuilding.
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={pricingRulesForm.hideTierPricing}
                    onChange={(e) =>
                      setPricingRulesForm({ ...pricingRulesForm, hideTierPricing: e.target.checked })
                    }
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
                </label>
              </div>

              <div className="text-[10px] text-amber-800 font-medium">
                Current status:{' '}
                {pricingRulesForm.hideTierPricing ? (
                  <strong className="text-amber-950 font-bold">HIDDEN from customers</strong>
                ) : (
                  <strong className="text-emerald-800 font-bold">VISIBLE to authorized buyers</strong>
                )}
              </div>
            </div>

            {/* Category Order Limits */}
            <div className="border border-slate-200 rounded-xl p-4 space-y-3">
              <h3 className="font-bold text-slate-900">Category Order Allowances (NPR)</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-600 font-bold mb-1">Tier C Limit (NPR)</label>
                  <input
                    type="number"
                    value={pricingRulesForm.limitC}
                    onChange={(e) => setPricingRulesForm({ ...pricingRulesForm, limitC: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 font-bold mb-1">Tier B Limit (NPR)</label>
                  <input
                    type="number"
                    value={pricingRulesForm.limitB}
                    onChange={(e) => setPricingRulesForm({ ...pricingRulesForm, limitB: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 font-bold mb-1">Tier F Limit (NPR)</label>
                  <input
                    type="number"
                    value={pricingRulesForm.limitF}
                    onChange={(e) => setPricingRulesForm({ ...pricingRulesForm, limitF: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                Save Pricing Rules
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 6. ORDERS AND BILLING */}
      {/* ========================================================================= */}
      {activeSection === 'orders_billing' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-emerald-600" />
              <span>Orders, Invoicing & Terms</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Configure sequential invoice numbers and invoice footer notes.
            </p>
          </div>

          <form onSubmit={handleSaveBilling} className="space-y-4 max-w-2xl text-xs">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Invoice Number Prefix *</label>
              <input
                type="text"
                required
                value={billingForm.invoicePrefix}
                onChange={(e) => setBillingForm({ ...billingForm, invoicePrefix: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Invoice Terms & Footer Note</label>
              <textarea
                rows={3}
                value={billingForm.invoiceFooterNote}
                onChange={(e) => setBillingForm({ ...billingForm, invoiceFooterNote: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
              />
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                Save Billing Settings
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 7. GST AND TAX CONFIGURATION */}
      {/* ========================================================================= */}
      {activeSection === 'tax_config' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-purple-600" />
              <span>GST & VAT Tax Rules</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Enable or disable sales taxation and specify standard VAT rate.
            </p>
          </div>

          <form onSubmit={handleSaveTax} className="space-y-4 max-w-2xl text-xs">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={taxForm.taxEnabled}
                  onChange={(e) => setTaxForm({ ...taxForm, taxEnabled: e.target.checked })}
                  className="w-4 h-4 rounded text-slate-900"
                />
                <div>
                  <strong className="text-slate-900 block font-semibold">Enable Sales Tax / VAT Calculation</strong>
                  <span className="text-slate-500 block text-[11px]">
                    When checked, tax is computed on taxable sale line items during POS billing and invoice issuance.
                  </span>
                </div>
              </label>
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Standard VAT / Tax Rate (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={taxForm.defaultVatPercent}
                onChange={(e) => setTaxForm({ ...taxForm, defaultVatPercent: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none max-w-xs"
              />
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                Save Tax Configuration
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 8. INVENTORY AND POS CONFIGURATION (PART 2 SINGLE DESIGNATED POS COUNTER) */}
      {/* ========================================================================= */}
      {activeSection === 'inventory_pos' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-amber-500" />
              <span>Inventory & Designated POS Counter Configuration</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Consolidated single POS counter location to prevent duplicated billing workstations.
            </p>
          </div>

          {/* Single Designated POS Counter Box */}
          <div className="p-4 bg-slate-900 text-white rounded-2xl space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-400">
                <CheckCircle2 className="w-4 h-4" />
                <span>Authoritative Designated POS Location: POS-MAIN-01</span>
              </div>
              <span className="px-2 py-0.5 bg-amber-400 text-slate-950 font-bold rounded text-[10px]">
                Active
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              In accordance with single-counter wholesale operations, all cash sales, invoice deductions, and variant inventory movements reference the designated POS Counter: <strong className="text-white font-mono">POS-MAIN-01 (Kathmandu Showroom Main Desk)</strong>. Accidental duplicate counter records are consolidated.
            </p>

            <div className="pt-2">
              <button
                type="button"
                disabled={consolidatingCounter}
                onClick={handleConsolidatePos}
                className="px-4 py-2 bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs rounded-xl transition-colors cursor-pointer flex items-center gap-2 shadow-xs disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${consolidatingCounter ? 'animate-spin' : ''}`} />
                <span>Verify & Consolidate Single POS Counter</span>
              </button>
            </div>

            {consolidateNotice && (
              <div className="p-2.5 bg-slate-800 text-amber-300 rounded-lg text-xs font-mono">
                {consolidateNotice}
              </div>
            )}
          </div>

          <form onSubmit={handleSaveInventoryPos} className="space-y-4 max-w-2xl text-xs">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={inventoryPosForm.allowNegativeStock}
                  onChange={(e) =>
                    setInventoryPosForm({ ...inventoryPosForm, allowNegativeStock: e.target.checked })
                  }
                  className="w-4 h-4 rounded text-slate-900"
                />
                <div>
                  <strong className="text-slate-900 block font-semibold">Allow Negative Inventory Stock Billing</strong>
                  <span className="text-slate-500 block text-[11px]">
                    Recommended OFF: Prevents sales when stock pieces are insufficient.
                  </span>
                </div>
              </label>
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Thermal Receipt Print Width</label>
              <select
                value={inventoryPosForm.thermalPrinterWidth}
                onChange={(e) =>
                  setInventoryPosForm({ ...inventoryPosForm, thermalPrinterWidth: e.target.value as any })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-slate-900 focus:outline-none max-w-xs"
              >
                <option value="80mm">80mm (Standard Counter POS Printer)</option>
                <option value="58mm">58mm (Compact Mobile POS Printer)</option>
              </select>
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                Save POS Settings
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 9. PAYMENT AND BALANCE CONFIGURATION */}
      {/* ========================================================================= */}
      {activeSection === 'payment_balances' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-emerald-600" />
              <span>Payment Methods & Settlement Policies</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Wholesale payment methods: Fonepay QR, ConnectIPS / Bank Transfer, Cash Receipt, and Cheque.
            </p>
          </div>

          <div className="space-y-3 text-xs max-w-2xl">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <strong className="text-slate-900 block font-bold text-sm">Realized Payment Policy:</strong>
              <p className="text-slate-600 leading-relaxed">
                In strict compliance with commercial wholesale accounting rules:
              </p>
              <ul className="list-disc list-inside space-y-1 text-slate-600">
                <li>Unpaid invoices are strictly classified as Outstanding Receivables, never as collected cash.</li>
                <li>Every recorded payment requires a confirmed transaction voucher ID / reference (e.g. Fonepay ref or bank voucher).</li>
                <li>Partial payments update remaining balances without duplicating invoices or transaction records.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 10. USER ROLES AND PERMISSIONS */}
      {/* ========================================================================= */}
      {activeSection === 'user_roles' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-600" />
              <span>User Roles & Permission Boundaries</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Authorized role boundaries preventing customer accounts from accessing administrative or confidential records.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 bg-slate-900 text-white rounded font-mono font-bold text-[10px]">
                  Owner / Administrator
                </span>
              </div>
              <p className="text-slate-600">
                Full authority: product pricing, purchase costs, inventory valuation, customer approvals, bill payments, and settings.
              </p>
            </div>

            <div className="p-4 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded font-mono font-bold text-[10px]">
                  Billing Staff / POS Desk
                </span>
              </div>
              <p className="text-slate-600">
                POS counter operations, cash receipt billing, order loading, and receipt printing at designated counter.
              </p>
            </div>

            <div className="p-4 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded font-mono font-bold text-[10px]">
                  Inventory & Warehouse Manager
                </span>
              </div>
              <p className="text-slate-600">
                Stock movements, mill stock receiving, variant adjustments, and carton dispatch records.
              </p>
            </div>

            <div className="p-4 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 bg-purple-100 text-purple-800 rounded font-mono font-bold text-[10px]">
                  Wholesale Retailer / Buyer
                </span>
              </div>
              <p className="text-slate-600">
                Customer Store Portal access: order submission (after admin approval), tracking own orders strictly. Restricted from administrative records.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 11. SECURITY AND ACCESS CONTROL */}
      {/* ========================================================================= */}
      {activeSection === 'security_access' && (
        <div className="space-y-6">
          <AdminAccountSecurityPanel />
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Lock className="w-4 h-4 text-rose-600" />
              <span>Security & Terminal Owner PIN</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Secure POS terminal screen lock protecting wholesale pricing and sensitive records.
            </p>
          </div>

          {pinStatusMessage && (
            <div
              className={`p-3 rounded-xl text-xs font-semibold ${
                pinStatusMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}
            >
              {pinStatusMessage.text}
            </div>
          )}

          <div className="max-w-md space-y-4 text-xs">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
              <div className="flex items-center justify-between">
                <strong className="text-slate-900 font-bold">Terminal Lock Status:</strong>
                {settings.ownerPinHash ? (
                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                    PIN Configured
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">
                    No PIN Set
                  </span>
                )}
              </div>
              <p className="text-slate-500 text-[11px]">
                When configured, clicking the Lock icon in the header instantly locks the POS screen.
              </p>
            </div>

            <form onSubmit={handleUpdatePin} className="space-y-3">
              <div>
                <label className="block text-slate-700 font-bold mb-1">New Terminal PIN (min 4 digits) *</label>
                <input
                  type="password"
                  required
                  value={newPinInput}
                  onChange={(e) => setNewPinInput(e.target.value)}
                  placeholder="Enter 4-digit PIN"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono text-center text-sm focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Confirm New PIN *</label>
                <input
                  type="password"
                  required
                  value={confirmPinInput}
                  onChange={(e) => setConfirmPinInput(e.target.value)}
                  placeholder="Re-enter 4-digit PIN"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono text-center text-sm focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl cursor-pointer"
                >
                  Set / Update PIN
                </button>
                {settings.ownerPinHash && (
                  confirmRemovePin ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleRemovePin}
                        className="px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl cursor-pointer"
                      >
                        Confirm Remove PIN
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemovePin(false)}
                        className="px-3 py-2 border border-slate-300 text-slate-600 font-semibold rounded-xl cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRemovePin(true)}
                      className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-bold rounded-xl cursor-pointer"
                    >
                      Remove PIN
                    </button>
                  )
                )}
              </div>
            </form>
          </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 12. NOTIFICATIONS AND CONTACT INFORMATION (EMAIL & WHATSAPP) */}
      {/* ========================================================================= */}
      {activeSection === 'notifications_contact' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Phone className="w-4 h-4 text-emerald-600" />
              <span>Contact Coordinates & Trade Inquiry Buttons</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Configures the Email and WhatsApp links displayed to visiting wholesale buyers.
            </p>
          </div>

          <form onSubmit={handleSaveContactDetails} className="space-y-4 max-w-2xl text-xs">
            <div>
              <label className="block text-slate-700 font-bold mb-1">
                Wholesale Inquiry Email Address (Recipient for "Submit Trade Inquiry via Email") *
              </label>
              <input
                type="email"
                required
                value={contactForm.email}
                onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none"
                placeholder="sales@example.com"
              />
              <span className="text-[10px] text-slate-400 block mt-0.5">
                Clicking the Email trade button opens the buyer's mail composer pre-filling this recipient.
              </span>
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">
                WhatsApp Business Number with Country Code (Recipient for "Submit Trade Inquiry via WhatsApp") *
              </label>
              <input
                type="text"
                required
                value={contactForm.whatsAppNumber}
                onChange={(e) => setContactForm({ ...contactForm, whatsAppNumber: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none"
                placeholder="+9779841234567"
              />
              <span className="text-[10px] text-slate-400 block mt-0.5">
                Format with country code (e.g. +977 for Nepal).
              </span>
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Pre-filled WhatsApp Greeting</label>
              <input
                type="text"
                value={contactForm.businessGreeting}
                onChange={(e) => setContactForm({ ...contactForm, businessGreeting: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-700 font-bold mb-1">Sales Desk Landline / Phone</label>
                <input
                  type="text"
                  value={contactForm.phone}
                  onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Registered Showroom Address</label>
                <input
                  type="text"
                  value={contactForm.address}
                  onChange={(e) => setContactForm({ ...contactForm, address: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                Save Contact Coordinates
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 13. CLOUD SYNCHRONIZATION AND OFFLINE SETTINGS */}
      {/* ========================================================================= */}
      {activeSection === 'cloud_offline' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Server className="w-4 h-4 text-indigo-600" />
              <span>Offline Database & Real-Time Multi-Tab Synchronization</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Robust IndexedDB local persistence with BroadcastChannel instant updates.
            </p>
          </div>

          <div className="space-y-4 max-w-2xl text-xs">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">IndexedDB Health:</span>
                <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded font-bold text-[10px]">
                  Online & Healthy
                </span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                All records (products, orders, invoices, payments, customers) are saved to persistent local storage with atomic transactions preventing partial mutations or inventory sync errors.
              </p>
            </div>

            <div className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-slate-700 font-semibold">Force Refresh In-Memory Data</span>
              <button
                onClick={refreshAllData}
                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-bold cursor-pointer flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reload Stores</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 14. SYSTEM, DIAGNOSTICS & DATABASE BACKUPS */}
      {/* ========================================================================= */}
      {activeSection === 'system_diagnostics' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Database className="w-4 h-4 text-slate-700" />
              <span>Diagnostics, System Backups & CSV Exports</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Full database JSON export/import and spreadsheet downloads.
            </p>
          </div>

          <div className="space-y-4 max-w-2xl text-xs">
            {/* End of Day Backup Reminder Banner */}
            {(!lastBackupDownloadIso || !lastBackupDownloadIso.startsWith(new Date().toISOString().slice(0, 10))) ? (
              <div className="p-4 bg-amber-50 border border-amber-300 rounded-2xl text-amber-950 flex items-start gap-3 shadow-2xs">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <strong className="font-bold text-amber-900 text-sm">Daily End-of-Day Backup Required</strong>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200 text-amber-900">
                      Pending Today
                    </span>
                  </div>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    Today&apos;s business records have not yet been backed up to external storage. Download a complete JSON archive before closing the terminal to safeguard against hardware failure.
                  </p>
                  <p className="text-[11px] text-amber-800 font-mono">
                    Last browser backup download initiated:{' '}
                    <strong>
                      {lastBackupDownloadIso
                        ? new Date(lastBackupDownloadIso).toLocaleString()
                        : 'Never initiated'}
                    </strong>
                  </p>
                  <p className="text-[10px] text-amber-700 italic">
                    Note: Clicking &quot;Download Backup JSON&quot; initiates a browser file download. Please ensure the downloaded file is safely copied to physical external storage (USB / external hard drive).
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-950 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="flex items-center gap-2">
                    <strong className="font-bold text-emerald-900 text-xs">Today&apos;s End-of-Day Backup Initiated</strong>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-200 text-emerald-900">
                      Completed
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-800 font-mono mt-0.5">
                    Last download initiated: {new Date(lastBackupDownloadIso).toLocaleString()}
                  </p>
                  <p className="text-[10px] text-emerald-700 italic mt-0.5">
                    Note: Ensure the downloaded JSON file is safely retained on an external storage drive.
                  </p>
                </div>
              </div>
            )}

            {/* Success and Error Feedback */}
            {restoreSuccessMessage && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{restoreSuccessMessage}</span>
              </div>
            )}

            {restoreErrorMessage && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{restoreErrorMessage}</span>
              </div>
            )}

            {/* JSON Full Backup & Safe Restore */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <strong className="text-slate-900 block font-bold text-sm">
                Full Database JSON Backup &amp; Safe Restore (All 37 Stores)
              </strong>
              <p className="text-slate-600 text-[11px] leading-relaxed">
                Atomic export and restoration protecting all 16 core wholesale stores (products, variants, stock, purchases, sales, customers, orders, suppliers) and all 21 extended stores (commission rules, accounting settings, tax/GST settlements, matrix trees, binary tree, GPG, tokens, entitlements, and system counters).
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Download className="w-3.5 h-3.5 text-amber-400" />
                  <span>Download Backup JSON</span>
                </button>

                <label className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs">
                  <Upload className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Select Backup JSON to Restore...</span>
                  <input
                    type="file"
                    accept=".json"
                    onChange={handleFileSelectForRestore}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {/* CSV Data Exports */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <strong className="text-slate-900 block font-bold text-sm">
                Spreadsheet CSV Exports for Auditing
              </strong>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={exportSalesCsv}
                  className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Receipt className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Export Sales Invoices ({sales.length})</span>
                </button>

                <button
                  type="button"
                  onClick={exportProductsCsv}
                  className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Package className="w-3.5 h-3.5 text-blue-600" />
                  <span>Export Product Catalog ({products.length})</span>
                </button>

                <button
                  type="button"
                  onClick={exportInventoryCsv}
                  className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-purple-600" />
                  <span>Export Stock Matrix</span>
                </button>
              </div>
            </div>

            {/* Admin-Only Safe Fresh Start Reset */}
            <SafeFreshStartPanel />
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: PRE-RESTORE INSPECTION & CONFIRMATION MODAL */}
      {/* ========================================================================= */}
      {restoreCandidateData && restoreValidationSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden my-6">
            <div className="p-5 bg-gradient-to-r from-indigo-900 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center border border-white/10">
                  <Database className="w-5 h-5 text-indigo-400" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Pre-Restore Database Safety Inspection</h3>
                  <p className="text-xs text-indigo-200">
                    File integrity validated · Format Version {restoreValidationSummary.version}
                    {restoreValidationSummary.exportDate && ` · Exported ${new Date(restoreValidationSummary.exportDate).toLocaleString()}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRestoreCandidateData(null);
                  setRestoreValidationSummary(null);
                }}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-indigo-200 hover:text-white cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Validation Status Banner */}
              {restoreValidationSummary.isComplete37Stores ? (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-900 flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block text-emerald-950 font-bold text-sm">
                      Complete 37-Store Enterprise Backup Verified
                    </strong>
                    <p className="text-[11px] leading-relaxed text-emerald-800 mt-0.5">
                      All 37 IndexedDB stores (16 Core Wholesale + 21 Commission, Matrix, Binary, Accounting, Tax &amp; Business Rule stores) are present and structurally verified.
                    </p>
                  </div>
                </div>
              ) : restoreValidationSummary.isLegacy16StoreBackup ? (
                <div className="p-3.5 bg-sky-50 border border-sky-300 rounded-2xl text-sky-950 flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block text-sky-950 font-bold text-sm flex flex-wrap items-center gap-2">
                      <span>Legacy 16-Store Core Backup Detected</span>
                      <span className="px-2 py-0.5 bg-sky-200 text-sky-900 rounded-md text-[10px] font-mono">
                        {restoreValidationSummary.missingExtendedStores?.length ?? 21} Extended Stores Absent
                      </span>
                    </strong>
                    <p className="text-[11px] leading-relaxed text-sky-900 mt-1">
                      All 16 core wholesale stores are present, while {restoreValidationSummary.missingExtendedStores?.length ?? 21} extended stores (commission rules, matrix, binary, accounting, tax &amp; business rules) are not in this legacy file. Restoring will replace only present stores and preserve absent extended stores untouched.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-2xl text-amber-950 flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block text-amber-950 font-bold text-sm flex items-center gap-2">
                      <span>Incomplete / Partial Backup Detected</span>
                      <span className="px-2 py-0.5 bg-amber-200 text-amber-900 rounded-md text-[10px] font-mono">
                        {restoreValidationSummary.missingCoreStores?.length ?? restoreValidationSummary.missingStores?.length ?? 0} Core Collections Missing
                      </span>
                    </strong>
                    <p className="text-[11px] leading-relaxed text-amber-900 mt-1">
                      <strong className="font-semibold text-rose-800">DATA LOSS PREVENTION:</strong> Standard Full Restore is blocked because core wholesale collections are missing ({(restoreValidationSummary.missingCoreStores || restoreValidationSummary.missingStores || []).join(', ') || 'None'}).
                    </p>
                    <p className="text-[11px] leading-relaxed text-amber-950 mt-1 font-medium">
                      Use <strong>Safe Legacy Import</strong> below: it will import present collections while strictly locking and preserving your existing local data in all absent collections.
                    </p>
                  </div>
                </div>
              )}

              {/* Record ID Collision Warning Banner */}
              {restoreCollisions && restoreCollisions.totalCollisions > 0 && (
                <div className="p-3.5 bg-rose-50 border border-rose-300 rounded-2xl text-rose-950 flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block text-rose-950 font-bold text-sm">
                      Warning: {restoreCollisions.totalCollisions} Existing Record Collision(s) Detected
                    </strong>
                    <p className="text-[11px] text-rose-900 mt-1 leading-relaxed">
                      Records already exist in your local database with matching IDs/keys across{' '}
                      <strong>{Object.keys(restoreCollisions.storeCollisions).length} collection(s)</strong> ({Object.entries(restoreCollisions.storeCollisions).map(([store, info]) => `${store}: ${info.count}`).join(', ')}).
                    </p>
                    <p className="text-[11px] text-rose-950 mt-1 font-semibold">
                      Restoring will overwrite these existing local records with the data from the uploaded backup.
                    </p>
                  </div>
                </div>
              )}

              {/* All 37 Collections Breakdown Table */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-700 font-bold px-1">
                  <span>IndexedDB Collections Audit ({ALL_BACKUP_COLLECTIONS.length} Total)</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    {ALL_BACKUP_COLLECTIONS.filter(c => restoreValidationSummary.presentStores?.includes(c.storeName)).length} of {ALL_BACKUP_COLLECTIONS.length} present · Core {BACKUP_COLLECTIONS.filter(c => restoreValidationSummary.presentStores?.includes(c.storeName)).length}/{BACKUP_COLLECTIONS.length} · Extended {EXTENDED_BACKUP_COLLECTIONS.filter(c => restoreValidationSummary.presentStores?.includes(c.storeName)).length}/{EXTENDED_BACKUP_COLLECTIONS.length}
                  </span>
                </div>
                <div className="border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100 max-h-72 overflow-y-auto bg-slate-50/50">
                  <div className="grid grid-cols-12 p-2 bg-slate-100 font-sans font-bold text-slate-700 text-[11px] sticky top-0 z-10">
                    <div className="col-span-6">Collection Entity</div>
                    <div className="col-span-3 text-center">Status</div>
                    <div className="col-span-3 text-right">Records</div>
                  </div>
                  {ALL_BACKUP_COLLECTIONS.map((col, idx) => {
                    const isPresent = restoreValidationSummary.presentStores?.includes(col.storeName) ?? false;
                    const count = restoreValidationSummary.collectionCounts?.[col.storeName] ?? 0;
                    const isExtended = idx >= BACKUP_COLLECTIONS.length;

                    return (
                      <div
                        key={col.storeName}
                        className={`grid grid-cols-12 p-2 text-[11px] items-center transition-colors ${
                          isPresent ? 'bg-white' : 'bg-amber-50/40 text-amber-900'
                        }`}
                      >
                        <div className="col-span-6 flex flex-col">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-slate-800">{col.label}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                isExtended
                                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {isExtended ? 'Extended' : 'Core'}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-400">{col.jsonKey} ({col.storeName})</span>
                        </div>
                        <div className="col-span-3 text-center">
                          {isPresent ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              <Check className="w-3 h-3 text-emerald-600" />
                              <span>Present</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                              <AlertTriangle className="w-3 h-3 text-amber-600" />
                              <span>Absent (Safe)</span>
                            </span>
                          )}
                        </div>
                        <div className="col-span-3 text-right font-mono font-bold text-slate-800">
                          {isPresent ? count.toLocaleString() : '—'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setRestoreCandidateData(null);
                  setRestoreValidationSummary(null);
                }}
                className="px-4 py-2 border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold rounded-xl cursor-pointer"
              >
                Cancel
              </button>

              <div className="flex items-center gap-2">
                {restoreValidationSummary.isLegacyOrPartial ? (
                  <>
                    <button
                      type="button"
                      disabled
                      title="Standard Full Restore is disabled because this backup lacks core collections. Performing a full restore would erase existing data in missing stores."
                      className="px-3.5 py-2 border border-slate-200 bg-slate-100 text-slate-400 font-bold rounded-xl cursor-not-allowed opacity-60"
                    >
                      Full Restore (Blocked)
                    </button>
                    <button
                      type="button"
                      disabled={isRestoring}
                      onClick={() => handleConfirmRestore('legacy_merge')}
                      className="px-5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold rounded-xl cursor-pointer shadow-xs flex items-center gap-1.5"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{isRestoring ? 'Importing Safely...' : 'Safe Legacy Import (Preserve Absent Stores)'}</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={isRestoring}
                    onClick={() => handleConfirmRestore('full')}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold rounded-xl cursor-pointer shadow-xs flex items-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {isRestoring
                        ? 'Restoring Database...'
                        : restoreValidationSummary.isComplete37Stores
                        ? 'Confirm Full Restore (All 37 Stores)'
                        : 'Confirm Legacy 16-Store Restore (Preserve 21 Extended)'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
