/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { lazyWithRetry, ModuleErrorBoundary } from '../../utils/lazyWithRetry';
import { CompanyBrandMark } from '../common/CompanyBrandMark';
import type { CentralOrder } from '../../db/indexedDb';
import type { MatrixSubView } from './matrix/MatrixManagementWorkspace';
import type { CommissionEngineSubView } from './commission/CommissionEngineWorkspace';
import type { AccountingSectionId } from '../../types';

const ExecutiveDashboard = lazyWithRetry(() =>
  import('../dashboard/ExecutiveDashboard').then((m) => ({ default: m.ExecutiveDashboard }))
);
const CashBillingPos = lazyWithRetry(() =>
  import('../pos/CashBillingPos').then((m) => ({ default: m.CashBillingPos }))
);
const SalesHistoryManager = lazyWithRetry(() =>
  import('../sales/SalesHistoryManager').then((m) => ({ default: m.SalesHistoryManager }))
);
const BillingWorkstationsManager = lazyWithRetry(() =>
  import('./BillingWorkstationsManager').then((m) => ({ default: m.BillingWorkstationsManager }))
);
const CbfOrderManager = lazyWithRetry(() =>
  import('./CbfOrderManager').then((m) => ({ default: m.CbfOrderManager }))
);
const InventoryStockMatrix = lazyWithRetry(() =>
  import('../inventory/InventoryStockMatrix').then((m) => ({ default: m.InventoryStockMatrix }))
);
const ProductCatalogManager = lazyWithRetry(() =>
  import('../products/ProductCatalogManager').then((m) => ({ default: m.ProductCatalogManager }))
);
const CategoryManager = lazyWithRetry(() =>
  import('../categories/CategoryManager').then((m) => ({ default: m.CategoryManager }))
);
const FashionCollectionShowcase = lazyWithRetry(() =>
  import('../fashion/FashionCollectionShowcase').then((m) => ({ default: m.FashionCollectionShowcase }))
);
const CustomerManager = lazyWithRetry(() =>
  import('../customers/CustomerManager').then((m) => ({ default: m.CustomerManager }))
);
const CustomerSerialLedger = lazyWithRetry(() =>
  import('../pos/CustomerSerialLedger').then((m) => ({ default: m.CustomerSerialLedger }))
);
const SerialUserManager = lazyWithRetry(() =>
  import('./SerialUserManager').then((m) => ({ default: m.SerialUserManager }))
);
const PurchasesAndStockManager = lazyWithRetry(() =>
  import('../purchases/PurchasesAndStockManager').then((m) => ({ default: m.PurchasesAndStockManager }))
);
const SupplierManager = lazyWithRetry(() =>
  import('../suppliers/SupplierManager').then((m) => ({ default: m.SupplierManager }))
);
const ExpenseManager = lazyWithRetry(() =>
  import('../expenses/ExpenseManager').then((m) => ({ default: m.ExpenseManager }))
);
const OfflineReportsDashboard = lazyWithRetry(() =>
  import('../reports/OfflineReportsDashboard').then((m) => ({ default: m.OfflineReportsDashboard }))
);
const SettingsWorkspace = lazyWithRetry(() =>
  import('../settings/SettingsWorkspace').then((m) => ({ default: m.SettingsWorkspace }))
);
const OfflineTestSuite = lazyWithRetry(() =>
  import('../tests/OfflineTestSuite').then((m) => ({ default: m.OfflineTestSuite }))
);
const AccountingWorkspace = lazyWithRetry(() =>
  import('./accounting/AccountingWorkspace').then((m) => ({ default: m.AccountingWorkspace }))
);
const MatrixManagementWorkspace = lazyWithRetry(() =>
  import('./matrix/MatrixManagementWorkspace').then((m) => ({ default: m.MatrixManagementWorkspace }))
);
const ElevaIncomeAndGpgWorkspace = lazyWithRetry(() =>
  import('./matrix/ElevaIncomeAndGpgWorkspace').then((m) => ({ default: m.ElevaIncomeAndGpgWorkspace }))
);
const MemberOnboardingWizard = lazyWithRetry(() =>
  import('./MemberOnboardingWizard').then((m) => ({ default: m.MemberOnboardingWizard }))
);
const TeamDiagramImportPanel = lazyWithRetry(() =>
  import('./matrix/TeamDiagramImportPanel').then((m) => ({ default: m.TeamDiagramImportPanel }))
);
const PackageUpgradePanel = lazyWithRetry(() =>
  import('./matrix/PackageUpgradePanel').then((m) => ({ default: m.PackageUpgradePanel }))
);
const CommissionEngineWorkspace = lazyWithRetry(() =>
  import('./commission/CommissionEngineWorkspace').then((m) => ({ default: m.CommissionEngineWorkspace }))
);
const PresentationPortalWorkspace = lazyWithRetry(() =>
  import('./presentation/PresentationPortalWorkspace').then((m) => ({ default: m.PresentationPortalWorkspace }))
);
const PackagesAndLimitsManager = lazyWithRetry(() =>
  import('./PackagesAndLimitsManager').then((m) => ({ default: m.PackagesAndLimitsManager }))
);
const WebsiteFuturePlansManager = lazyWithRetry(() =>
  import('./WebsiteFuturePlansManager').then((m) => ({ default: m.WebsiteFuturePlansManager }))
);
const EmployeeAccountManager = lazyWithRetry(() =>
  import('./EmployeeAccountManager').then((m) => ({ default: m.EmployeeAccountManager }))
);
const AdminStoreOperationsHub = lazyWithRetry(() =>
  import('./AdminStoreOperationsHub').then((m) => ({ default: m.AdminStoreOperationsHub }))
);
const LiveCalculationWorkspace = lazyWithRetry(() =>
  import('./LiveCalculationWorkspace').then((m) => ({ default: m.LiveCalculationWorkspace }))
);
const HowItWorksBilingual = lazyWithRetry(() =>
  import('../public/HowItWorksBilingual').then((m) => ({ default: m.HowItWorksBilingual }))
);
const RealPayoutsManager = lazyWithRetry(() =>
  import('./RealPayoutsManager').then((m) => ({ default: m.RealPayoutsManager }))
);
const AdminTrainingCenter = lazyWithRetry(() =>
  import('./AdminTrainingCenter').then((m) => ({ default: m.AdminTrainingCenter }))
);
import {
  LayoutDashboard,
  Receipt,
  ShoppingCart,
  Boxes,
  Users,
  Truck,
  Landmark,
  TrendingUp,
  Settings,
  ArrowLeft,
  ShieldCheck,
  History,
  MonitorCheck,
  Package,
  FolderTree,
  Sparkles,
  FileText,
  KeyRound,
  DollarSign,
  Database,
  Calculator,
  Network,
  Sliders,
  Presentation,
  Globe,
  Layers,
  GraduationCap,
} from 'lucide-react';

export type AdminMainGroup =
  | 'dashboard'
  | 'store_customers'
  | 'packages_limits'
  | 'products_inventory'
  | 'purchases_suppliers'
  | 'sales_pos'
  | 'accounts_payments'
  | 'accounting'
  | 'matrix_management'
  | 'commission_engine'
  | 'presentation_portal'
  | 'website_plans'
  | 'store_income_hub'
  | 'reports'
  | 'settings_more'
  | 'training_center'
  | 'orders'
  | 'customers'
  | 'accounts_expenses';

export type CanonicalAdminGroup =
  | 'dashboard'
  | 'store_customers'
  | 'packages_limits'
  | 'products_inventory'
  | 'purchases_suppliers'
  | 'sales_pos'
  | 'accounts_payments'
  | 'accounting'
  | 'matrix_management'
  | 'commission_engine'
  | 'presentation_portal'
  | 'website_plans'
  | 'store_income_hub'
  | 'reports'
  | 'settings_more'
  | 'training_center';

const normalizeAdminGroup = (group: AdminMainGroup): CanonicalAdminGroup => {
  if (group === 'orders' || group === 'customers') return 'store_customers';
  if (group === 'accounts_expenses') return 'accounts_payments';
  return group;
};

interface AdminPortalWorkspaceProps {
  initialGroup?: AdminMainGroup;
  initialSubView?: string;
  isAdminAuthenticated?: boolean;
  onNavigateToStore?: () => void;
  onNavigationChange?: (group: CanonicalAdminGroup, subView?: string) => void;
}

export const AdminPortalWorkspace: React.FC<AdminPortalWorkspaceProps> = ({
  initialGroup = 'dashboard',
  initialSubView,
  isAdminAuthenticated = true,
  onNavigationChange,
}) => {
  const { customers, metrics, centralOrders, settings, isAdminDataLoaded, ensureAdminDataLoaded } =
    useClothingWholesale();

  useEffect(() => {
    if (!isAdminDataLoaded) {
      void ensureAdminDataLoaded();
    }
  }, [isAdminDataLoaded, ensureAdminDataLoaded]);

  const [activeGroup, setActiveGroup] = useState<CanonicalAdminGroup>(() =>
    normalizeAdminGroup(initialGroup)
  );
  const [groupHistory, setGroupHistory] = useState<CanonicalAdminGroup[]>([
    normalizeAdminGroup(initialGroup),
  ]);

  // Sub-views across consolidated groups
  const [customersSubView, setCustomersSubView] = useState<'directory' | 'orders' | 'logins' | 'employees'>(
    initialGroup === 'orders' ? 'orders' : 'directory'
  );
  const [productsSubView, setProductsSubView] = useState<'matrix' | 'catalog' | 'categories' | 'collections'>('catalog');
  const [purchasesSubView, setPurchasesSubView] = useState<'purchases' | 'suppliers'>('purchases');
  const [salesSubView, setSalesSubView] = useState<'pos' | 'history' | 'workstations'>('pos');
  const [accountsSubView, setAccountsSubView] = useState<'ledger' | 'expenses' | 'real_payouts'>('ledger');
  const [accountingSubView, setAccountingSubView] = useState<AccountingSectionId>('dashboard');
  const [matrixSubView, setMatrixSubView] = useState<MatrixSubView>('builder');
  const [showIncomeGpgPanel, setShowIncomeGpgPanel] = useState(false);
  const [matrixExtraPanel, setMatrixExtraPanel] = useState<'none' | 'wizard' | 'diagram_import' | 'upgrade' | 'live_batches'>('none');
  const [incomeInspectCustomerId, setIncomeInspectCustomerId] = useState<string | null>(null);
  const [commissionSubView, setCommissionSubView] = useState<CommissionEngineSubView>('config');
  const [settingsSubView, setSettingsSubView] = useState<'general' | 'diagnostics' | 'audit'>('general');

  const [orderToBill, setOrderToBill] = useState<CentralOrder | null>(null);

  useEffect(() => {
    const target = normalizeAdminGroup(initialGroup);
    if (initialGroup === 'orders') {
      setCustomersSubView('orders');
    }
    if (target === 'store_customers' && initialSubView) {
      setCustomersSubView(initialSubView as 'directory' | 'orders' | 'logins');
    } else if (target === 'products_inventory' && initialSubView) {
      setProductsSubView(initialSubView as 'matrix' | 'catalog' | 'categories' | 'collections');
    } else if (target === 'purchases_suppliers' && initialSubView) {
      setPurchasesSubView(initialSubView as 'purchases' | 'suppliers');
    } else if (target === 'sales_pos' && initialSubView) {
      setSalesSubView(initialSubView as 'pos' | 'history' | 'workstations');
    } else if (target === 'accounts_payments' && initialSubView) {
      setAccountsSubView(initialSubView as 'ledger' | 'expenses');
    } else if (target === 'matrix_management' && initialSubView) {
      setMatrixSubView(initialSubView as MatrixSubView);
    } else if (target === 'commission_engine' && initialSubView) {
      setCommissionSubView(initialSubView as CommissionEngineSubView);
    } else if (target === 'accounting' && initialSubView) {
      setAccountingSubView(initialSubView as AccountingSectionId);
    } else if (target === 'settings_more' && initialSubView) {
      setSettingsSubView(initialSubView as 'general' | 'diagnostics' | 'audit');
    }
    setActiveGroup(target);
  }, [initialGroup, initialSubView]);

  const navigateToGroup = (group: AdminMainGroup, subView?: string, orderParam?: CentralOrder | null) => {
    const canonical = normalizeAdminGroup(group);
    if (orderParam !== undefined) {
      setOrderToBill(orderParam);
    }
    if (canonical === 'sales_pos' && subView) {
      setSalesSubView(subView as 'pos' | 'history' | 'workstations');
    } else if (canonical === 'products_inventory' && subView) {
      setProductsSubView(subView as 'matrix' | 'catalog' | 'categories' | 'collections');
    } else if (canonical === 'store_customers' && subView) {
      setCustomersSubView(subView as 'directory' | 'orders' | 'logins');
    } else if (group === 'orders' && !subView) {
      setCustomersSubView('orders');
    } else if (canonical === 'purchases_suppliers' && subView) {
      setPurchasesSubView(subView as 'purchases' | 'suppliers');
    } else if (canonical === 'accounts_payments' && subView) {
      setAccountsSubView(subView as 'ledger' | 'expenses');
    } else if (canonical === 'accounting') {
      setAccountingSubView((subView as AccountingSectionId) || 'dashboard');
    } else if (canonical === 'matrix_management' && subView) {
      setMatrixSubView(subView as MatrixSubView);
    } else if (canonical === 'commission_engine' && subView) {
      setCommissionSubView(subView as CommissionEngineSubView);
    } else if (canonical === 'settings_more' && subView) {
      setSettingsSubView(subView as 'general' | 'diagnostics' | 'audit');
    }

    if (canonical !== activeGroup) {
      setGroupHistory((prev) => [...prev, canonical]);
      setActiveGroup(canonical);
    }
    onNavigationChange?.(canonical, subView);
  };

  const handleBack = () => {
    if (groupHistory.length > 1) {
      const nextHistory = [...groupHistory];
      nextHistory.pop();
      const prev = nextHistory[nextHistory.length - 1];
      setGroupHistory(nextHistory);
      setActiveGroup(prev);
      onNavigationChange?.(prev);
    } else if (activeGroup !== 'dashboard') {
      setActiveGroup('dashboard');
      setGroupHistory(['dashboard']);
      onNavigationChange?.('dashboard');
    }
  };

  const { pendingCustomerCount, pendingOrdersCount, storeAttentionCount, lowStockCount } = useMemo(() => {
    const pendingCustomers = customers.filter(
      (c) =>
        !c.isArchived &&
        (c.approvalStatus === 'pending' || (c.status === 'inactive' && c.approvalStatus !== 'rejected'))
    ).length;
    const pendingOrders = centralOrders.filter((o) => o.status === 'Pending Approval').length;
    return {
      pendingCustomerCount: pendingCustomers,
      pendingOrdersCount: pendingOrders,
      storeAttentionCount: pendingCustomers + pendingOrders,
      lowStockCount: metrics.lowStockCount || 0,
    };
  }, [customers, centralOrders, metrics.lowStockCount]);

  // Consolidated into 10 unified Admin modules (legacy deep links preserved via normalizeAdminGroup & sub-tabs)
  const navGroups: Array<{
    id: CanonicalAdminGroup;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    subView?: string;
    matchGroups?: CanonicalAdminGroup[];
    badge?: string;
    badgeColor?: string;
  }> = useMemo(
    () => [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      {
        id: 'store_customers',
        label: 'Customers & User IDs',
        icon: Users,
        subView: 'directory',
        badge: pendingCustomerCount > 0 ? String(pendingCustomerCount) : undefined,
        badgeColor: 'bg-[#c6a87b] text-[#143f2c]',
      },
      { id: 'packages_limits', label: 'Packages & Limits', icon: Layers },
      {
        id: 'products_inventory',
        label: 'Products & Pricing',
        icon: Package,
        subView: 'catalog',
      },
      {
        id: 'sales_pos',
        label: 'Billing & Payments',
        icon: Receipt,
        matchGroups: ['sales_pos', 'accounts_payments', 'accounting'],
      },
      {
        id: 'store_customers',
        label: 'Orders & Dispatch',
        icon: ShoppingCart,
        subView: 'orders',
        badge: pendingOrdersCount > 0 ? String(pendingOrdersCount) : undefined,
        badgeColor: 'bg-amber-500 text-slate-950',
      },
      {
        id: 'purchases_suppliers',
        label: 'Inventory & Alerts',
        icon: Boxes,
        badge: lowStockCount > 0 ? String(lowStockCount) : undefined,
        badgeColor: 'bg-rose-500 text-white',
      },
      {
        id: 'matrix_management',
        label: 'Matrix & Commission',
        icon: Network,
        matchGroups: ['matrix_management', 'commission_engine', 'presentation_portal'],
      },
      { id: 'store_income_hub', label: 'Store & Income Hub', icon: Layers },
      { id: 'website_plans', label: 'Website & Future Plans', icon: Globe },
      {
        id: 'reports',
        label: 'Reports & Settings',
        icon: TrendingUp,
        matchGroups: ['reports', 'settings_more'],
      },
      { id: 'training_center', label: 'Training Center', icon: GraduationCap },
    ],
    [pendingCustomerCount, pendingOrdersCount, lowStockCount]
  );

  const canGoBack = groupHistory.length > 1 || activeGroup !== 'dashboard';

  return (
    <div className="space-y-5">
      {/* Official Brand Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <CompanyBrandMark
          logoUrl={settings.companyLogoUrl}
          companyName={settings.tradingName || settings.businessName}
          slogan={settings.slogan}
          variant="light"
          size="sm"
        />
        <span className="text-[11px] font-semibold text-[#143f2c]/70 uppercase tracking-wider">
          Admin Operations · India (INR &amp; GST)
        </span>
      </div>

      {/* Primary Admin Navigation Bar */}
      <div className="bg-white border border-[#d8d1c2] rounded-xl p-2 flex flex-col md:flex-row md:items-center justify-between gap-2.5 print:hidden">
        <div className="flex items-center gap-1 overflow-x-auto eleva-no-scrollbar py-0.5">
          <button
            type="button"
            onClick={handleBack}
            disabled={!canGoBack}
            className={`min-h-[42px] flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer shrink-0 ${
              canGoBack
                ? 'bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] border-[#d8d1c2]'
                : 'bg-white text-slate-300 border-slate-100 cursor-not-allowed opacity-40'
            }`}
            title={canGoBack ? 'Back to previous view' : 'At Dashboard root'}
            aria-label="Back to previous view"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back</span>
          </button>

          {navGroups.map((g) => {
            const Icon = g.icon;
            const isActive = g.matchGroups
              ? g.matchGroups.includes(activeGroup)
              : g.id === 'store_customers' && g.subView === 'orders'
              ? activeGroup === 'store_customers' && customersSubView === 'orders'
              : g.id === 'store_customers' && g.subView === 'directory'
              ? activeGroup === 'store_customers' && customersSubView !== 'orders'
              : activeGroup === g.id;

            return (
              <button
                key={`${g.id}-${g.subView || 'main'}`}
                type="button"
                onClick={() => navigateToGroup(g.id, g.subView)}
                className={`min-h-[42px] flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#143f2c] text-[#efebe0]'
                    : 'text-[#1f2d27] hover:text-[#143f2c] hover:bg-[#efebe0]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 ${
                    isActive ? 'text-[#c6a87b]' : 'text-[#143f2c]'
                  }`}
                />
                <span>{g.label}</span>

                {g.badge && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                      g.badgeColor || 'bg-slate-200 text-slate-800'
                    }`}
                  >
                    {g.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Quick-Action: Launch POS Terminal */}
        <div className="flex items-center gap-2 shrink-0 self-end md:self-auto">
          <button
            type="button"
            onClick={() => navigateToGroup('sales_pos', 'pos')}
            className="min-h-[42px] flex items-center gap-1.5 px-4 py-2 bg-[#c6a87b] hover:bg-[#143f2c] text-[#143f2c] hover:text-[#efebe0] font-bold text-xs rounded-lg transition-colors cursor-pointer"
            title="Open Cash Billing POS Terminal (POS-MAIN-01)"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>POS Counter</span>
          </button>
        </div>
      </div>

      {/* Group 2: STORE & CUSTOMERS Sub-navigation */}
      {activeGroup === 'store_customers' && (
        <div className="bg-[#efebe0] border border-[#d8d1c2] rounded-lg p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto eleva-no-scrollbar">
          <button
            type="button"
            onClick={() => setCustomersSubView('directory')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              customersSubView === 'directory'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Customer Directory & Status</span>
            {pendingCustomerCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-amber-100 text-amber-900 font-bold">
                {pendingCustomerCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setCustomersSubView('orders')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              customersSubView === 'orders'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Storefront Orders Queue</span>
            {pendingOrdersCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-amber-100 text-amber-900 font-bold">
                {pendingOrdersCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setCustomersSubView('logins')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              customersSubView === 'logins'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Portal Logins & Access</span>
          </button>

          <button
            type="button"
            onClick={() => setCustomersSubView('employees')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              customersSubView === 'employees'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Create Employee Account</span>
          </button>
        </div>
      )}

      {/* Group 3: PRODUCTS & INVENTORY Sub-navigation */}
      {activeGroup === 'products_inventory' && (
        <div className="bg-[#efebe0] border border-[#d8d1c2] rounded-lg p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto eleva-no-scrollbar">
          <button
            type="button"
            onClick={() => setProductsSubView('matrix')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              productsSubView === 'matrix'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Boxes className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Stock & Reorder Matrix</span>
          </button>

          <button
            type="button"
            onClick={() => setProductsSubView('catalog')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              productsSubView === 'catalog'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Package className="w-3.5 h-3.5 text-emerald-600" />
            <span>Product Catalog & Variants</span>
          </button>

          <button
            type="button"
            onClick={() => setProductsSubView('categories')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              productsSubView === 'categories'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <FolderTree className="w-3.5 h-3.5 text-slate-600" />
            <span>Garment Categories</span>
          </button>

          <button
            type="button"
            onClick={() => setProductsSubView('collections')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              productsSubView === 'collections'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-purple-600" />
            <span>Seasonal Collections</span>
          </button>
        </div>
      )}

      {/* Group 4: PURCHASES & SUPPLIERS Sub-navigation */}
      {activeGroup === 'purchases_suppliers' && (
        <div className="bg-[#efebe0] border border-[#d8d1c2] rounded-lg p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto eleva-no-scrollbar">
          <button
            type="button"
            onClick={() => setPurchasesSubView('purchases')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              purchasesSubView === 'purchases'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Truck className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Inbound Stock Purchases & Supplier A/P</span>
          </button>

          <button
            type="button"
            onClick={() => setPurchasesSubView('suppliers')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              purchasesSubView === 'suppliers'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-slate-600" />
            <span>Supplier Directory</span>
          </button>
        </div>
      )}

      {/* Group 5: SALES & POS Sub-navigation */}
      {activeGroup === 'sales_pos' && (
        <div className="bg-[#efebe0] border border-[#d8d1c2] rounded-lg p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto eleva-no-scrollbar">
          <button
            type="button"
            onClick={() => setSalesSubView('pos')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              salesSubView === 'pos'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Receipt className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Cash Billing POS Counter</span>
          </button>

          <button
            type="button"
            onClick={() => setSalesSubView('history')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              salesSubView === 'history'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <History className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Invoiced Sales History</span>
          </button>

          <button
            type="button"
            onClick={() => setSalesSubView('workstations')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              salesSubView === 'workstations'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <MonitorCheck className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Workstation Terminals</span>
          </button>

          <button
            type="button"
            onClick={() => navigateToGroup('accounts_payments', 'ledger')}
            className="min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap text-[#1f2d27] hover:text-[#143f2c]"
          >
            <Landmark className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Customer Ledger & Payments</span>
          </button>

          <button
            type="button"
            onClick={() => navigateToGroup('accounting', 'dashboard')}
            className="min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap text-[#1f2d27] hover:text-[#143f2c]"
          >
            <Calculator className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Accounting & GST</span>
          </button>
        </div>
      )}

      {/* Group 6: ACCOUNTS & PAYMENTS Sub-navigation */}
      {activeGroup === 'accounts_payments' && (
        <div className="bg-[#efebe0] border border-[#d8d1c2] rounded-lg p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto eleva-no-scrollbar">
          <button
            type="button"
            onClick={() => navigateToGroup('sales_pos', 'pos')}
            className="min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap text-[#1f2d27] hover:text-[#143f2c]"
          >
            <Receipt className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Cash Billing POS</span>
          </button>

          <button
            type="button"
            onClick={() => setAccountsSubView('ledger')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              accountsSubView === 'ledger'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Customer Ledger & Advance Deposits</span>
          </button>

          <button
            type="button"
            onClick={() => setAccountsSubView('expenses')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              accountsSubView === 'expenses'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <DollarSign className="w-3.5 h-3.5 text-rose-600" />
            <span>Operating Expense Vouchers</span>
          </button>

          <button
            type="button"
            onClick={() => setAccountsSubView('real_payouts')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              accountsSubView === 'real_payouts'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Landmark className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Bank Payouts (Cashfree V2)</span>
          </button>

          <button
            type="button"
            onClick={() => navigateToGroup('accounting', 'dashboard')}
            className="min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap text-[#1f2d27] hover:text-[#143f2c]"
          >
            <Calculator className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Accounting & GST</span>
          </button>
        </div>
      )}

      {/* Unified Switcher: Matrix & Commission */}
      {(activeGroup === 'matrix_management' || activeGroup === 'commission_engine' || activeGroup === 'presentation_portal') && (
        <div className="bg-[#efebe0] border border-[#d8d1c2] rounded-lg p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto eleva-no-scrollbar">
          <button
            type="button"
            onClick={() => {
              setShowIncomeGpgPanel(false);
              setMatrixExtraPanel('none');
              navigateToGroup('matrix_management', 'builder');
            }}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              activeGroup === 'matrix_management' && !showIncomeGpgPanel && matrixExtraPanel === 'none'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Network className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Matrix Tree & Placement</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowIncomeGpgPanel(false);
              setMatrixExtraPanel('wizard');
              navigateToGroup('matrix_management', 'builder');
            }}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              activeGroup === 'matrix_management' && matrixExtraPanel === 'wizard'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>New Member Wizard</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowIncomeGpgPanel(false);
              setMatrixExtraPanel('diagram_import');
              navigateToGroup('matrix_management', 'builder');
            }}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              activeGroup === 'matrix_management' && matrixExtraPanel === 'diagram_import'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <FolderTree className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Diagram Import</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowIncomeGpgPanel(false);
              setMatrixExtraPanel('upgrade');
              navigateToGroup('matrix_management', 'builder');
            }}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              activeGroup === 'matrix_management' && matrixExtraPanel === 'upgrade'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Package Upgrade</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMatrixExtraPanel('none');
              setShowIncomeGpgPanel(true);
              navigateToGroup('matrix_management', 'builder');
            }}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              activeGroup === 'matrix_management' && showIncomeGpgPanel
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Calculator className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Income, GPG & Calculator</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowIncomeGpgPanel(false);
              setMatrixExtraPanel('live_batches');
              navigateToGroup('matrix_management', 'builder');
            }}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              activeGroup === 'matrix_management' && matrixExtraPanel === 'live_batches'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Database className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Live Calc Batches</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowIncomeGpgPanel(false);
              setMatrixExtraPanel('none');
              navigateToGroup('commission_engine', 'config');
            }}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              activeGroup === 'commission_engine'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Commission Engine & Rules</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowIncomeGpgPanel(false);
              setMatrixExtraPanel('none');
              navigateToGroup('presentation_portal');
            }}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              activeGroup === 'presentation_portal'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Presentation className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>How It Works</span>
          </button>
        </div>
      )}

      {/* Unified Switcher: Reports & Settings */}
      {activeGroup === 'reports' && (
        <div className="bg-[#efebe0] border border-[#d8d1c2] rounded-lg p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto eleva-no-scrollbar">
          <button
            type="button"
            onClick={() => navigateToGroup('reports')}
            className="min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap bg-white text-[#143f2c] font-bold"
          >
            <TrendingUp className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Business Reports & Exports</span>
          </button>
          <button
            type="button"
            onClick={() => navigateToGroup('settings_more', 'general')}
            className="min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap text-[#1f2d27] hover:text-[#143f2c]"
          >
            <Settings className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Company Settings, Backups & Diagnostics</span>
          </button>
        </div>
      )}

      {/* Group 8: SETTINGS & MORE Sub-navigation */}
      {activeGroup === 'settings_more' && (
        <div className="bg-[#efebe0] border border-[#d8d1c2] rounded-lg p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto eleva-no-scrollbar">
          <button
            type="button"
            onClick={() => setSettingsSubView('general')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              settingsSubView === 'general'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Settings className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Company Profile, Branding &amp; GST Settings</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsSubView('diagnostics')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              settingsSubView === 'diagnostics'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <Database className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Database Backups & Diagnostics</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsSubView('audit')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              settingsSubView === 'audit'
                ? 'bg-white text-[#143f2c] font-bold'
                : 'text-[#1f2d27] hover:text-[#143f2c]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Automated Audit & Verification</span>
          </button>
        </div>
      )}

      {/* Main Content Workspace Rendering (Single mount per module) */}
      <ModuleErrorBoundary fallbackLabel="Admin module could not load">
        <Suspense
          fallback={
            <div className="eleva-card p-8 text-center">
              <div className="w-7 h-7 border-2 border-[#143f2c]/20 border-t-[#143f2c] rounded-full animate-spin mx-auto mb-2.5" />
              <p className="text-xs font-semibold text-[#143f2c]">Loading Admin module...</p>
            </div>
          }
        >
        {/* GROUP 1: DASHBOARD */}
        {activeGroup === 'dashboard' && (
          <ExecutiveDashboard
            onNavigate={(target) => {
              if (target === 'pos') {
                navigateToGroup('sales_pos', 'pos');
              } else if (target === 'inventory') {
                navigateToGroup('products_inventory', 'matrix');
              } else if (target === 'customers') {
                navigateToGroup('store_customers', 'directory');
              } else if (target === 'reports') {
                navigateToGroup('reports');
              } else {
                navigateToGroup('sales_pos', 'history');
              }
            }}
          />
        )}

        {/* GROUP 2: STORE & CUSTOMERS */}
        {activeGroup === 'store_customers' && (
          <>
            {customersSubView === 'directory' && (
              <CustomerManager
                onStartSaleForCustomer={(orderOrName) => {
                  if (typeof orderOrName === 'object' && orderOrName !== null) {
                    navigateToGroup('sales_pos', 'pos', orderOrName as CentralOrder);
                  } else {
                    navigateToGroup('sales_pos', 'pos');
                  }
                }}
              />
            )}
            {customersSubView === 'orders' && (
              <CbfOrderManager
                onOpenPosWithOrder={(order) => navigateToGroup('sales_pos', 'pos', order)}
              />
            )}
            {customersSubView === 'logins' && <SerialUserManager />}
            {customersSubView === 'employees' && <EmployeeAccountManager />}
          </>
        )}

        {/* GROUP 3: PACKAGES & PURCHASE LIMITS (Dedicated Module) */}
        {activeGroup === 'packages_limits' && <PackagesAndLimitsManager />}

        {/* GROUP 4: PRODUCTS & CATEGORY PRICING */}
        {activeGroup === 'products_inventory' && (
          <>
            {productsSubView === 'matrix' && <InventoryStockMatrix />}
            {productsSubView === 'catalog' && <ProductCatalogManager />}
            {productsSubView === 'categories' && <CategoryManager />}
            {productsSubView === 'collections' && (
              <FashionCollectionShowcase
                onOpenPos={() => navigateToGroup('sales_pos', 'pos')}
              />
            )}
          </>
        )}

        {/* GROUP 4: PURCHASES & SUPPLIERS (Single PurchasesAndStockManager mount) */}
        {activeGroup === 'purchases_suppliers' && (
          <>
            {purchasesSubView === 'purchases' && <PurchasesAndStockManager />}
            {purchasesSubView === 'suppliers' && <SupplierManager />}
          </>
        )}

        {/* GROUP 5: SALES & POS */}
        {activeGroup === 'sales_pos' && (
          <>
            {salesSubView === 'pos' && (
              <CashBillingPos initialOrderToBill={orderToBill} />
            )}
            {salesSubView === 'history' && <SalesHistoryManager />}
            {salesSubView === 'workstations' && <BillingWorkstationsManager />}
          </>
        )}

        {/* GROUP 6: ACCOUNTS & PAYMENTS (Single CustomerSerialLedger mount) */}
        {activeGroup === 'accounts_payments' && (
          <>
            {accountsSubView === 'ledger' && <CustomerSerialLedger />}
            {accountsSubView === 'expenses' && <ExpenseManager />}
            {accountsSubView === 'real_payouts' && <RealPayoutsManager />}
          </>
        )}

        {/* ACCOUNTING MODULE (C-Package, Commission Pool, Rapid Money, Matrix, 11.11% Gov Deduction) */}
        {activeGroup === 'accounting' && (
          <AccountingWorkspace initialSection={accountingSubView} />
        )}

        {/* MATRIX TREE BUILDER, MEMBER PLACEMENT, INCOME PROFILE, GPG & CALCULATOR */}
        {activeGroup === 'matrix_management' &&
          (matrixExtraPanel === 'wizard' ? (
            <MemberOnboardingWizard />
          ) : matrixExtraPanel === 'diagram_import' ? (
            <TeamDiagramImportPanel />
          ) : matrixExtraPanel === 'upgrade' ? (
            <PackageUpgradePanel />
          ) : matrixExtraPanel === 'live_batches' ? (
            <LiveCalculationWorkspace />
          ) : showIncomeGpgPanel ? (
            <ElevaIncomeAndGpgWorkspace initialCustomerId={incomeInspectCustomerId} />
          ) : (
            <MatrixManagementWorkspace
              initialSubView={matrixSubView}
              onInspectIncomeProfile={(cid) => {
                setIncomeInspectCustomerId(cid);
                setMatrixExtraPanel('none');
                setShowIncomeGpgPanel(true);
              }}
            />
          ))}

        {/* CONFIGURABLE COMMISSION ENGINE */}
        {activeGroup === 'commission_engine' && (
          <CommissionEngineWorkspace initialSubView={commissionSubView} />
        )}

        {/* HOW IT WORKS / PRESENTATION PORTAL */}
        {activeGroup === 'presentation_portal' && (
          <div className="space-y-6">
            <HowItWorksBilingual />
            <PresentationPortalWorkspace isAdminAuthenticated={isAdminAuthenticated} />
          </div>
        )}

        {/* GROUP 9: UNIFIED STORE, ORDER, DISPATCH & INDIVIDUAL INCOME HUB */}
        {activeGroup === 'store_income_hub' && (
          <AdminStoreOperationsHub
            onNavigateModule={(target) => {
              if (target === 'members') navigateToGroup('store_customers', 'directory');
              else if (target === 'categories') navigateToGroup('products_inventory', 'categories');
              else if (target === 'catalogue') navigateToGroup('products_inventory', 'catalog');
              else navigateToGroup('products_inventory', 'matrix');
            }}
          />
        )}

        {/* GROUP 10: COMPANY WEBSITE & FUTURE PLANS CMS */}
        {activeGroup === 'website_plans' && <WebsiteFuturePlansManager />}

        {/* GROUP 10: REPORTS */}
        {activeGroup === 'reports' && <OfflineReportsDashboard />}

        {/* GROUP 10: SETTINGS & MORE (Single SettingsWorkspace mount) */}
        {activeGroup === 'settings_more' && (
          <>
            {settingsSubView === 'audit' ? (
              <OfflineTestSuite />
            ) : (
              <SettingsWorkspace
                initialSection={
                  settingsSubView === 'diagnostics' ? 'system_diagnostics' : 'business_profile'
                }
              />
            )}
          </>
        )}

        {/* GROUP 11: ADMIN TRAINING CENTER */}
        {activeGroup === 'training_center' && <AdminTrainingCenter />}
        </Suspense>
      </ModuleErrorBoundary>
    </div>
  );
};
