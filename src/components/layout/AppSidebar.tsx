/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { SerialUserAccount } from '../../types';
import {
  Sliders,
  ShoppingBag,
  BookOpen,
  Truck,
  Heart,
  Info,
  PhoneCall,
  User,
  LogOut,
  ChevronLeft,
  ChevronRight,
  X,
  ShieldCheck,
  Lock,
  LayoutDashboard,
  Network,
  UserPlus,
  BarChart3,
  Coins,
  BookOpen as BookLedgerIcon,
  Calculator,
  Presentation,
  Settings,
  Users,
  Boxes,
  Receipt,
  Landmark,
  TrendingUp,
  History,
  Wallet,
  Layers,
  Globe,
  ShoppingCart,
  Package,
  GraduationCap,
} from 'lucide-react';

interface AppSidebarProps {
  activeTab: 'store_portal' | 'admin_portal';
  onSelectTab: (tab: 'store_portal' | 'admin_portal', subGroup?: string, subView?: string) => void;
  isAdminAuthenticated: boolean;
  adminActiveGroup?: string;
  adminActiveSubView?: string;
  publicView?: string;
  onSelectPublicView?: (view: string) => void;
  currentSerialUser?: SerialUserAccount | null;
  onLogoutSerialUser?: () => void;
  onOpenAuthModal?: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  activeTab,
  onSelectTab,
  isAdminAuthenticated,
  adminActiveGroup = 'dashboard',
  adminActiveSubView = '',
  publicView = 'catalogue',
  onSelectPublicView,
  currentSerialUser,
  onLogoutSerialUser,
  onOpenAuthModal,
  isMobileOpen,
  onCloseMobile,
  isCollapsed: controlledCollapsed,
  onToggleCollapse,
}) => {
  const { settings, metrics, isOnline, centralOrders } = useClothingWholesale();
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const isCollapsed = controlledCollapsed !== undefined ? controlledCollapsed : internalCollapsed;

  const handleToggleCollapse = () => {
    if (onToggleCollapse) {
      onToggleCollapse();
    } else {
      setInternalCollapsed(!internalCollapsed);
    }
  };

  const pendingOrdersCount = centralOrders.filter(
    (o) => o.status === 'Pending' || o.status === 'Pending Approval'
  ).length;

  // The user-facing portals (Settings & More is Group 9 inside Admin Portal)
  // Customers must never see admin navigation or controls
  const isCustomerSession = Boolean(currentSerialUser && !isAdminAuthenticated);

  const primaryNavItems = [
    {
      id: 'store_portal' as const,
      label: 'Store Portal',
      icon: ShoppingBag,
      badge: pendingOrdersCount > 0 ? String(pendingOrdersCount) : undefined,
    },
    ...(!isCustomerSession
      ? [
          {
            id: 'admin_portal' as const,
            label: 'Admin Portal',
            icon: Sliders,
            badge: metrics.lowStockCount > 0 ? String(metrics.lowStockCount) : undefined,
          },
        ]
      : []),
  ];

  // Storefront buyer navigation items (Strictly customer-allowed views)
  const customerNavItems = [
    { id: 'catalogue', label: 'Catalogue', icon: BookOpen },
    { id: 'tracking', label: 'Track Orders', icon: Truck },
    ...(currentSerialUser ? [{ id: 'my_account', label: 'My Account & Wallet', icon: Wallet }] : []),
    { id: 'wishlist', label: 'Wishlist', icon: Heart },
    { id: 'about', label: 'About Us', icon: Info },
    { id: 'news_contact', label: 'News & Contact', icon: PhoneCall },
  ];

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isMobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-slate-950/60 md:hidden"
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 bg-[#143f2c] text-[#efebe0] flex flex-col border-r border-white/15 transition-[transform,width] duration-200 select-none ${
          isMobileOpen
            ? 'translate-x-0 w-64'
            : '-translate-x-full md:translate-x-0'
        } ${isCollapsed ? 'md:w-18' : 'md:w-60'}`}
      >
        {/* Brand & Wordmark */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-white/15 shrink-0">
          <div
            onClick={() => {
              if (isAdminAuthenticated) {
                onSelectTab('admin_portal');
              } else {
                onSelectTab('store_portal');
                onSelectPublicView?.('catalogue');
              }
              onCloseMobile();
            }}
            className="flex items-center gap-3 cursor-pointer overflow-hidden"
          >
            {settings.companyLogoUrl ? (
              <img
                src={settings.companyLogoUrl}
                alt={settings.tradingName || settings.businessName || 'ELEVA TEXTILE PVT LTD'}
                className="w-8 h-8 rounded-lg object-contain bg-[#efebe0] p-0.5 shrink-0"
              />
            ) : isCollapsed ? (
              <span className="font-bold text-xs tracking-wider text-[#c6a87b] shrink-0">
                ET
              </span>
            ) : null}
            {!isCollapsed && (
              <div className="overflow-hidden">
                <span className="font-semibold text-sm tracking-tight text-white block truncate">
                  {settings.tradingName || settings.businessName || 'ELEVA TEXTILE PVT LTD'}
                </span>
                <span className="text-[11px] text-[#c6a87b] block truncate">
                  {settings.slogan || 'Style. Quality. Elegance.'}
                </span>
              </div>
            )}
          </div>

          {/* Close button on mobile */}
          <button
            onClick={onCloseMobile}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#efebe0]/80 hover:text-white hover:bg-white/10 rounded-lg md:hidden cursor-pointer"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Section */}
        <nav className="flex-1 overflow-y-auto px-2 py-4 space-y-4 text-xs font-medium scrollbar-thin">
          {/* PRIMARY MAIN NAVIGATION */}
          <div>
            {!isCollapsed && (
              <div className="px-3 py-1.5 text-[10px] font-semibold tracking-wider text-[#efebe0]/70 uppercase">
                Main Navigation
              </div>
            )}

            <div className="space-y-1">
              {primaryNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;

                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onSelectTab(item.id);
                      onCloseMobile();
                    }}
                    className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer text-left ${
                      isActive
                        ? 'bg-[#c6a87b] text-[#143f2c] font-semibold'
                        : 'text-[#efebe0]/85 hover:bg-white/10 hover:text-white'
                    }`}
                    title={isCollapsed ? item.label : undefined}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-[#143f2c]' : 'text-[#c6a87b]'
                      }`}
                    />
                    {!isCollapsed && (
                      <span className="truncate flex-1 text-sm">{item.label}</span>
                    )}
                    {!isCollapsed && item.badge && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-[#efebe0] text-[#143f2c]">
                        {item.badge}
                      </span>
                    )}
                    {!isCollapsed && !isAdminAuthenticated && item.id === 'admin_portal' && (
                      <Lock className="w-3 h-3 text-[#efebe0]/70 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* STORE PORTAL SUB-VIEWS */}
          {activeTab === 'store_portal' && (
            <div className="pt-2 border-t border-white/15">
              {!isCollapsed && (
                <div className="px-3 py-1.5 text-[10px] font-semibold tracking-wider text-[#efebe0]/70 uppercase">
                  Storefront Views
                </div>
              )}

              <div className="space-y-1">
                {customerNavItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = publicView === item.id;

                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        onSelectPublicView?.(item.id);
                        onCloseMobile();
                      }}
                      className={`w-full min-h-[42px] flex items-center gap-2.5 px-3 py-2 rounded-lg transition-colors cursor-pointer text-left ${
                        isActive
                          ? 'bg-[#c6a87b] text-[#143f2c] font-semibold'
                          : 'text-[#efebe0]/85 hover:bg-white/10 hover:text-white'
                      }`}
                      title={isCollapsed ? item.label : undefined}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-[#143f2c]' : 'text-[#c6a87b]/90'
                        }`}
                      />
                      {!isCollapsed && (
                        <span className="truncate flex-1 text-xs">{item.label}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ADMIN PORTAL SUB-NAVIGATION (Strictly Admin Authenticated Sessions Only) */}
          {activeTab === 'admin_portal' && isAdminAuthenticated && !isCustomerSession && (
            <div className="pt-2 border-t border-white/15 space-y-3">
              <div>
                {!isCollapsed && (
                  <div className="px-3 py-1 text-[10px] font-semibold tracking-wider text-[#efebe0]/70 uppercase">
                    Wholesale Operations
                  </div>
                )}
                <div className="space-y-0.5">
                  {[
                    { group: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
                    { group: 'store_customers', sub: 'directory', label: 'Customers & User IDs', icon: Users },
                    { group: 'packages_limits', label: 'Packages & Limits', icon: Layers },
                    { group: 'products_inventory', sub: 'catalog', label: 'Products & Pricing', icon: Package },
                    { group: 'sales_pos', sub: 'pos', label: 'Billing & Payments', icon: Receipt },
                    { group: 'store_customers', sub: 'orders', label: 'Orders & Dispatch', icon: ShoppingCart },
                    { group: 'purchases_suppliers', sub: 'purchases', label: 'Inventory & Alerts', icon: Boxes },
                    { group: 'website_plans', label: 'Website & Future Plans', icon: Globe },
                    { group: 'reports', label: 'Reports & Settings', icon: TrendingUp },
                    { group: 'training_center', label: 'Training Center', icon: GraduationCap },
                  ].map((item) => {
                    const Icon = item.icon;
                    const active =
                      item.group === 'store_customers' && item.sub === 'orders'
                        ? adminActiveGroup === 'store_customers' && adminActiveSubView === 'orders'
                        : item.group === 'store_customers' && item.sub === 'directory'
                        ? adminActiveGroup === 'store_customers' && adminActiveSubView !== 'orders'
                        : adminActiveGroup === item.group;
                    return (
                      <button
                        key={`${item.group}-${item.sub || 'main'}`}
                        type="button"
                        onClick={() => {
                          onSelectTab('admin_portal', item.group, item.sub);
                          onCloseMobile();
                        }}
                        className={`w-full min-h-[38px] flex items-center gap-2.5 px-3 py-1.5 rounded-lg transition-colors cursor-pointer text-left ${
                          active
                            ? 'bg-[#c6a87b] text-[#143f2c] font-semibold'
                            : 'text-[#efebe0]/85 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        {!isCollapsed && <span className="truncate text-xs">{item.label}</span>}
                      </button>
                    );
                  })}

                  {!isCollapsed && (
                    <div className="px-3 pt-2 pb-0.5 text-[10px] font-semibold tracking-wider text-[#efebe0]/60 uppercase">
                      Matrix Management
                    </div>
                  )}
                  {[
                    { sub: 'builder', label: 'Matrix Tree Builder', icon: Network },
                    { sub: 'placement', label: 'Member Placement', icon: UserPlus },
                    { sub: 'structure_config', label: 'Structure Config', icon: Sliders },
                    { sub: 'reports', label: 'Tree Reports', icon: BarChart3 },
                  ].map((item) => {
                    const Icon = item.icon;
                    const active =
                      adminActiveGroup === 'matrix_management' &&
                      (adminActiveSubView === item.sub || (!adminActiveSubView && item.sub === 'builder'));
                    return (
                      <button
                        key={item.sub}
                        type="button"
                        onClick={() => {
                          onSelectTab('admin_portal', 'matrix_management', item.sub);
                          onCloseMobile();
                        }}
                        className={`w-full min-h-[36px] flex items-center gap-2.5 px-3 py-1.5 rounded-xl transition-colors cursor-pointer text-left ${
                          active
                            ? 'bg-[#c6a87b] text-[#143f2c] font-semibold'
                            : 'text-[#efebe0]/80 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        {!isCollapsed && <span className="truncate text-xs">{item.label}</span>}
                      </button>
                    );
                  })}

                  {!isCollapsed && (
                    <div className="px-3 pt-2 pb-0.5 text-[10px] font-semibold tracking-wider text-[#efebe0]/60 uppercase">
                      Commission Engine
                    </div>
                  )}
                  {[
                    { sub: 'config', label: 'Commission Configuration', icon: Coins },
                    { sub: 'history', label: 'Config History', icon: History },
                    { sub: 'ledgers', label: 'Commission Ledgers', icon: BookLedgerIcon },
                  ].map((item) => {
                    const Icon = item.icon;
                    const active =
                      adminActiveGroup === 'commission_engine' &&
                      (adminActiveSubView === item.sub || (!adminActiveSubView && item.sub === 'config'));
                    return (
                      <button
                        key={item.sub}
                        type="button"
                        onClick={() => {
                          onSelectTab('admin_portal', 'commission_engine', item.sub);
                          onCloseMobile();
                        }}
                        className={`w-full min-h-[36px] flex items-center gap-2.5 px-3 py-1.5 rounded-xl transition-colors cursor-pointer text-left ${
                          active
                            ? 'bg-[#c6a87b] text-[#143f2c] font-semibold'
                            : 'text-[#efebe0]/80 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        {!isCollapsed && <span className="truncate text-xs">{item.label}</span>}
                      </button>
                    );
                  })}

                  {!isCollapsed && (
                    <div className="px-3 pt-2 pb-0.5 text-[10px] font-semibold tracking-wider text-[#efebe0]/60 uppercase">
                      Presentation & Finance
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab('admin_portal', 'presentation_portal');
                      onCloseMobile();
                    }}
                    className={`w-full min-h-[36px] flex items-center gap-2.5 px-3 py-1.5 rounded-xl transition-colors cursor-pointer text-left ${
                      adminActiveGroup === 'presentation_portal'
                        ? 'bg-[#c6a87b] text-[#143f2c] font-semibold'
                        : 'text-[#efebe0]/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Presentation className="w-3.5 h-3.5 shrink-0" />
                    {!isCollapsed && <span className="truncate text-xs">How It Works Portal</span>}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab('admin_portal', 'accounting');
                      onCloseMobile();
                    }}
                    className={`w-full min-h-[36px] flex items-center gap-2.5 px-3 py-1.5 rounded-xl transition-colors cursor-pointer text-left ${
                      adminActiveGroup === 'accounting'
                        ? 'bg-[#c6a87b] text-[#143f2c] font-semibold'
                        : 'text-[#efebe0]/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Calculator className="w-3.5 h-3.5 shrink-0" />
                    {!isCollapsed && <span className="truncate text-xs">Accounting</span>}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab('admin_portal', 'settings_more');
                      onCloseMobile();
                    }}
                    className={`w-full min-h-[36px] flex items-center gap-2.5 px-3 py-1.5 rounded-xl transition-colors cursor-pointer text-left ${
                      adminActiveGroup === 'settings_more'
                        ? 'bg-[#c6a87b] text-[#143f2c] font-semibold'
                        : 'text-[#efebe0]/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Settings className="w-3.5 h-3.5 shrink-0" />
                    {!isCollapsed && <span className="truncate text-xs">Settings & More</span>}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Customer Account Box */}
          {!isCollapsed && (
            <div className="pt-3 border-t border-white/15 px-2 space-y-2">
              <div className="text-[10px] uppercase font-bold text-[#efebe0]/70 px-1">
                Customer Account
              </div>
              {currentSerialUser ? (
                <div className="p-2.5 bg-white/10 rounded-xl border border-[#c6a87b]/30 text-xs space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[#efebe0] font-mono font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{currentSerialUser.userNumber}</span>
                  </div>
                  <div className="text-white text-xs truncate font-medium">
                    {currentSerialUser.customerName || 'Wholesale Buyer'}
                  </div>
                  <button
                    onClick={() => {
                      onLogoutSerialUser?.();
                      onCloseMobile();
                    }}
                    className="text-[#efebe0]/80 hover:text-rose-300 text-[11px] flex items-center gap-1 pt-1 underline cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Sign Out</span>
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    onOpenAuthModal?.();
                    onCloseMobile();
                  }}
                  className="w-full min-h-[44px] flex items-center justify-center gap-1.5 py-2 px-3 bg-[#efebe0] hover:bg-white text-[#143f2c] font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Buyer Sign In</span>
                </button>
              )}
            </div>
          )}
        </nav>

        {/* Bottom Utility Footer */}
        <div className="p-3 border-t border-white/15 shrink-0">
          <div className="flex items-center justify-between text-[11px] text-[#efebe0]/80">
            {!isCollapsed && (
              <span className="font-mono text-[11px] flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isOnline ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span>{isOnline ? 'Live' : 'Offline'}</span>
              </span>
            )}
            <button
              onClick={handleToggleCollapse}
              className="p-1.5 hover:text-white rounded hover:bg-white/10 transition-colors ml-auto cursor-pointer"
              title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label="Toggle sidebar collapse"
            >
              {isCollapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
