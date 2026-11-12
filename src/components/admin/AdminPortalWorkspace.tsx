/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { CentralOrder, WholesaleCustomer } from '../../db/indexedDb';
import { ExecutiveDashboard } from '../dashboard/ExecutiveDashboard';
import { CashBillingPos } from '../pos/CashBillingPos';
import { SalesHistoryManager } from '../sales/SalesHistoryManager';
import { BillingWorkstationsManager } from './BillingWorkstationsManager';
import { CbfOrderManager } from './CbfOrderManager';
import { InventoryStockMatrix } from '../inventory/InventoryStockMatrix';
import { ProductCatalogManager } from '../products/ProductCatalogManager';
import { CategoryManager } from '../categories/CategoryManager';
import { FashionCollectionShowcase } from '../fashion/FashionCollectionShowcase';
import { CustomerManager } from '../customers/CustomerManager';
import { CustomerSerialLedger } from '../pos/CustomerSerialLedger';
import { SerialUserManager } from './SerialUserManager';
import { PurchasesAndStockManager } from '../purchases/PurchasesAndStockManager';
import { SupplierManager } from '../suppliers/SupplierManager';
import { ExpenseManager } from '../expenses/ExpenseManager';
import { OfflineReportsDashboard } from '../reports/OfflineReportsDashboard';
import { SettingsWorkspace } from '../settings/SettingsWorkspace';
import { OfflineTestSuite } from '../tests/OfflineTestSuite';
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
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
  Layers,
  History,
  MonitorCheck,
  Package,
  FolderTree,
  Sparkles,
  FileText,
  KeyRound,
  CreditCard,
  DollarSign,
  Database,
  TestTube,
} from 'lucide-react';

export type AdminMainGroup =
  | 'dashboard'
  | 'sales_pos'
  | 'orders'
  | 'products_inventory'
  | 'customers'
  | 'purchases_suppliers'
  | 'accounts_expenses'
  | 'reports'
  | 'settings_more';

interface AdminPortalWorkspaceProps {
  initialGroup?: AdminMainGroup;
  initialSubView?: string;
  onNavigateToStore?: () => void;
}

export const AdminPortalWorkspace: React.FC<AdminPortalWorkspaceProps> = ({
  initialGroup = 'dashboard',
  initialSubView,
  onNavigateToStore,
}) => {
  const { customers, metrics, centralOrders } = useClothingWholesale();

  const [activeGroup, setActiveGroup] = useState<AdminMainGroup>(initialGroup);
  const [groupHistory, setGroupHistory] = useState<AdminMainGroup[]>([initialGroup]);

  // Contextual Sub-views for groups
  const [salesSubView, setSalesSubView] = useState<'pos' | 'history' | 'workstations'>('pos');
  const [productsSubView, setProductsSubView] = useState<'matrix' | 'catalog' | 'categories' | 'collections'>('matrix');
  const [customersSubView, setCustomersSubView] = useState<'directory' | 'ledger' | 'logins'>('directory');
  const [purchasesSubView, setPurchasesSubView] = useState<'purchases' | 'ap' | 'suppliers'>('purchases');
  const [accountsSubView, setAccountsSubView] = useState<'expenses' | 'advances' | 'supplier_vouchers'>('expenses');
  const [settingsSubView, setSettingsSubView] = useState<'general' | 'diagnostics' | 'audit'>('general');

  // Order routing into POS billing
  const [orderToBill, setOrderToBill] = useState<CentralOrder | null>(null);

  const navigateToGroup = (group: AdminMainGroup, subView?: string, orderParam?: CentralOrder | null) => {
    if (orderParam !== undefined) {
      setOrderToBill(orderParam);
    }
    if (group === 'sales_pos' && subView) {
      setSalesSubView(subView as any);
    } else if (group === 'products_inventory' && subView) {
      setProductsSubView(subView as any);
    } else if (group === 'customers' && subView) {
      setCustomersSubView(subView as any);
    } else if (group === 'purchases_suppliers' && subView) {
      setPurchasesSubView(subView as any);
    } else if (group === 'accounts_expenses' && subView) {
      setAccountsSubView(subView as any);
    } else if (group === 'settings_more' && subView) {
      setSettingsSubView(subView as any);
    }

    if (group !== activeGroup) {
      setGroupHistory((prev) => [...prev, group]);
      setActiveGroup(group);
    }
  };

  const handleBack = () => {
    if (groupHistory.length > 1) {
      const nextHistory = [...groupHistory];
      nextHistory.pop();
      const prev = nextHistory[nextHistory.length - 1];
      setGroupHistory(nextHistory);
      setActiveGroup(prev);
    } else if (activeGroup !== 'dashboard') {
      setActiveGroup('dashboard');
      setGroupHistory(['dashboard']);
    }
  };

  // Badge calculations
  const pendingCustomerCount = customers.filter(
    (c) => c.approvalStatus === 'pending' || c.status === 'inactive'
  ).length;
  const pendingOrdersCount = centralOrders.filter((o) => o.status === 'Pending Approval').length;
  const lowStockCount = metrics.lowStockCount || 0;

  // The 9 Canonical Navigation Groups specified in Section 3
  const navGroups: Array<{
    id: AdminMainGroup;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
    badgeColor?: string;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'sales_pos', label: 'Sales & POS', icon: Receipt },
    {
      id: 'orders',
      label: 'Orders',
      icon: ShoppingCart,
      badge: pendingOrdersCount > 0 ? String(pendingOrdersCount) : undefined,
      badgeColor: 'bg-amber-500 text-slate-950',
    },
    {
      id: 'products_inventory',
      label: 'Products & Inventory',
      icon: Boxes,
      badge: lowStockCount > 0 ? String(lowStockCount) : undefined,
      badgeColor: 'bg-rose-500 text-white',
    },
    {
      id: 'customers',
      label: 'Customers',
      icon: Users,
      badge: pendingCustomerCount > 0 ? String(pendingCustomerCount) : undefined,
      badgeColor: 'bg-blue-500 text-white',
    },
    { id: 'purchases_suppliers', label: 'Purchases & Suppliers', icon: Truck },
    { id: 'accounts_expenses', label: 'Accounts & Expenses', icon: Landmark },
    { id: 'reports', label: 'Reports', icon: TrendingUp },
    { id: 'settings_more', label: 'Settings & More', icon: Settings },
  ];

  const canGoBack = groupHistory.length > 1 || activeGroup !== 'dashboard';

  return (
    <div className="space-y-5">
      {/* Primary 9-Group Admin Navigation Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-2 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-thin py-0.5">
          {/* Back button */}
          <button
            type="button"
            onClick={handleBack}
            disabled={!canGoBack}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer shrink-0 ${
              canGoBack
                ? 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                : 'bg-white text-slate-300 border-slate-100 cursor-not-allowed opacity-40'
            }`}
            title={canGoBack ? 'Back to previous view' : 'At Dashboard root'}
            aria-label="Back to previous view"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back</span>
          </button>

          {/* 9 Main Nav Tabs */}
          {navGroups.map((g) => {
            const Icon = g.icon;
            const isActive = activeGroup === g.id;

            return (
              <button
                key={g.id}
                type="button"
                onClick={() => navigateToGroup(g.id)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                }`}
              >
                <Icon
                  className={`w-4 h-4 ${
                    isActive ? 'text-amber-400' : 'text-slate-400'
                  }`}
                />
                <span>{g.label}</span>

                {g.badge && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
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
            className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-xl transition-colors cursor-pointer shadow-xs"
            title="Open Cash Billing POS Terminal (POS-MAIN-01)"
          >
            <Receipt className="w-3.5 h-3.5 text-slate-950" />
            <span>POS Counter</span>
          </button>
        </div>
      </div>

      {/* Group Contextual Sub-Navigations */}

      {/* 2. SALES & POS Sub-navigation */}
      {activeGroup === 'sales_pos' && (
        <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto">
          <button
            type="button"
            onClick={() => setSalesSubView('pos')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              salesSubView === 'pos'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Receipt className="w-3.5 h-3.5 text-amber-500" />
            <span>Cash Billing POS Counter</span>
          </button>

          <button
            type="button"
            onClick={() => setSalesSubView('history')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              salesSubView === 'history'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5 text-blue-500" />
            <span>Invoiced Sales History</span>
          </button>

          <button
            type="button"
            onClick={() => setSalesSubView('workstations')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              salesSubView === 'workstations'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MonitorCheck className="w-3.5 h-3.5 text-slate-500" />
            <span>Workstation Terminals</span>
          </button>
        </div>
      )}

      {/* 4. PRODUCTS & INVENTORY Sub-navigation */}
      {activeGroup === 'products_inventory' && (
        <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto">
          <button
            type="button"
            onClick={() => setProductsSubView('matrix')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              productsSubView === 'matrix'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Boxes className="w-3.5 h-3.5 text-indigo-500" />
            <span>Stock & Reorder Matrix</span>
          </button>

          <button
            type="button"
            onClick={() => setProductsSubView('catalog')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              productsSubView === 'catalog'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package className="w-3.5 h-3.5 text-emerald-500" />
            <span>Product Catalog & Variants</span>
          </button>

          <button
            type="button"
            onClick={() => setProductsSubView('categories')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              productsSubView === 'categories'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FolderTree className="w-3.5 h-3.5 text-slate-500" />
            <span>Garment Categories</span>
          </button>

          <button
            type="button"
            onClick={() => setProductsSubView('collections')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              productsSubView === 'collections'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-purple-500" />
            <span>Seasonal Collections</span>
          </button>
        </div>
      )}

      {/* 5. CUSTOMERS Sub-navigation */}
      {activeGroup === 'customers' && (
        <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto">
          <button
            type="button"
            onClick={() => setCustomersSubView('directory')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              customersSubView === 'directory'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-blue-500" />
            <span>Customer Directory & Approvals</span>
          </button>

          <button
            type="button"
            onClick={() => setCustomersSubView('ledger')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              customersSubView === 'ledger'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-emerald-500" />
            <span>Customer Account Ledger</span>
          </button>

          <button
            type="button"
            onClick={() => setCustomersSubView('logins')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              customersSubView === 'logins'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 text-slate-500" />
            <span>Portal Logins & Access</span>
          </button>
        </div>
      )}

      {/* 6. PURCHASES & SUPPLIERS Sub-navigation */}
      {activeGroup === 'purchases_suppliers' && (
        <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto">
          <button
            type="button"
            onClick={() => setPurchasesSubView('purchases')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              purchasesSubView === 'purchases'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Truck className="w-3.5 h-3.5 text-emerald-500" />
            <span>Inward Stock Purchases</span>
          </button>

          <button
            type="button"
            onClick={() => setPurchasesSubView('ap')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              purchasesSubView === 'ap'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5 text-indigo-500" />
            <span>Supplier Accounts Payable (A/P)</span>
          </button>

          <button
            type="button"
            onClick={() => setPurchasesSubView('suppliers')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              purchasesSubView === 'suppliers'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-slate-500" />
            <span>Supplier Directory</span>
          </button>
        </div>
      )}

      {/* 7. ACCOUNTS & EXPENSES Sub-navigation */}
      {activeGroup === 'accounts_expenses' && (
        <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto">
          <button
            type="button"
            onClick={() => setAccountsSubView('expenses')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              accountsSubView === 'expenses'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <DollarSign className="w-3.5 h-3.5 text-rose-500" />
            <span>Operating Expense Vouchers</span>
          </button>

          <button
            type="button"
            onClick={() => setAccountsSubView('advances')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              accountsSubView === 'advances'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Landmark className="w-3.5 h-3.5 text-blue-500" />
            <span>Customer Advance Deposits & Credit</span>
          </button>

          <button
            type="button"
            onClick={() => setAccountsSubView('supplier_vouchers')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              accountsSubView === 'supplier_vouchers'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Receipt className="w-3.5 h-3.5 text-amber-500" />
            <span>Supplier Payment Vouchers</span>
          </button>
        </div>
      )}

      {/* 9. SETTINGS & MORE Sub-navigation */}
      {activeGroup === 'settings_more' && (
        <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto">
          <button
            type="button"
            onClick={() => setSettingsSubView('general')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              settingsSubView === 'general'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Settings className="w-3.5 h-3.5 text-slate-600" />
            <span>Company Profile & VAT Settings</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsSubView('diagnostics')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              settingsSubView === 'diagnostics'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Database className="w-3.5 h-3.5 text-indigo-500" />
            <span>Database Backups & Diagnostics</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsSubView('audit')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              settingsSubView === 'audit'
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span>Automated Audit & Verification</span>
          </button>
        </div>
      )}

      {/* Main Content Workspace Rendering */}
      <div>
        {/* GROUP 1: DASHBOARD */}
        {activeGroup === 'dashboard' && (
          <ExecutiveDashboard
            onNavigate={(target) => {
              if (target === 'pos') {
                navigateToGroup('sales_pos', 'pos');
              } else if (target === 'inventory') {
                navigateToGroup('products_inventory', 'matrix');
              } else if (target === 'customers') {
                navigateToGroup('customers', 'directory');
              } else if (target === 'reports') {
                navigateToGroup('reports');
              } else {
                navigateToGroup('sales_pos', 'history');
              }
            }}
          />
        )}

        {/* GROUP 2: SALES & POS */}
        {activeGroup === 'sales_pos' && (
          <>
            {salesSubView === 'pos' && (
              <CashBillingPos initialOrderToBill={orderToBill} />
            )}
            {salesSubView === 'history' && <SalesHistoryManager />}
            {salesSubView === 'workstations' && <BillingWorkstationsManager />}
          </>
        )}

        {/* GROUP 3: ORDERS */}
        {activeGroup === 'orders' && (
          <CbfOrderManager
            onOpenPosWithOrder={(order) => navigateToGroup('sales_pos', 'pos', order)}
          />
        )}

        {/* GROUP 4: PRODUCTS & INVENTORY */}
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

        {/* GROUP 5: CUSTOMERS */}
        {activeGroup === 'customers' && (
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
            {customersSubView === 'ledger' && <CustomerSerialLedger />}
            {customersSubView === 'logins' && <SerialUserManager />}
          </>
        )}

        {/* GROUP 6: PURCHASES & SUPPLIERS */}
        {activeGroup === 'purchases_suppliers' && (
          <>
            {purchasesSubView === 'purchases' && <PurchasesAndStockManager />}
            {purchasesSubView === 'ap' && <PurchasesAndStockManager />}
            {purchasesSubView === 'suppliers' && <SupplierManager />}
          </>
        )}

        {/* GROUP 7: ACCOUNTS & EXPENSES */}
        {activeGroup === 'accounts_expenses' && (
          <>
            {accountsSubView === 'expenses' && <ExpenseManager />}
            {accountsSubView === 'advances' && <CustomerSerialLedger />}
            {accountsSubView === 'supplier_vouchers' && <PurchasesAndStockManager />}
          </>
        )}

        {/* GROUP 8: REPORTS */}
        {activeGroup === 'reports' && <OfflineReportsDashboard />}

        {/* GROUP 9: SETTINGS & MORE */}
        {activeGroup === 'settings_more' && (
          <>
            {settingsSubView === 'general' && (
              <SettingsWorkspace initialSection="business_profile" />
            )}
            {settingsSubView === 'diagnostics' && (
              <SettingsWorkspace initialSection="system_diagnostics" />
            )}
            {settingsSubView === 'audit' && <OfflineTestSuite />}
          </>
        )}
      </div>
    </div>
  );
};
