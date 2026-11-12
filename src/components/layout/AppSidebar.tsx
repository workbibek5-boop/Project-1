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
  Settings,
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
} from 'lucide-react';

interface AppSidebarProps {
  activeTab: 'store_portal' | 'admin_portal';
  onSelectTab: (tab: 'store_portal' | 'admin_portal', subGroup?: string) => void;
  isAdminAuthenticated: boolean;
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

  const pendingOrdersCount = centralOrders.filter((o) => o.status === 'Pending Approval').length;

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
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-xs md:hidden"
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 bg-slate-900 text-slate-300 flex flex-col border-r border-slate-800 transition-all duration-200 select-none ${
          isMobileOpen
            ? 'translate-x-0 w-64'
            : '-translate-x-full md:translate-x-0'
        } ${isCollapsed ? 'md:w-18' : 'md:w-60'}`}
      >
        {/* Brand & Wordmark: Vanguard Wholesale */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-slate-800 shrink-0">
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
            <div className="w-8 h-8 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center font-bold text-sm shrink-0">
              V
            </div>
            {!isCollapsed && (
              <div className="overflow-hidden">
                <span className="font-semibold text-sm tracking-tight text-white block truncate">
                  {settings.tradingName || settings.businessName || 'Vanguard Wholesale'}
                </span>
                <span className="text-[11px] text-slate-400 block truncate font-mono">
                  {isAdminAuthenticated ? 'Admin Management' : 'Wholesale B2B'}
                </span>
              </div>
            )}
          </div>

          {/* Close button on mobile */}
          <button
            onClick={onCloseMobile}
            className="p-1.5 text-slate-400 hover:text-white rounded-md md:hidden cursor-pointer"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Section */}
        <nav className="flex-1 overflow-y-auto px-2 py-4 space-y-4 text-xs font-medium scrollbar-thin">
          {/* PRIMARY MAIN NAVIGATION: 3 Options strictly in order */}
          <div>
            {!isCollapsed && (
              <div className="px-3 py-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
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
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors cursor-pointer text-left ${
                      isActive
                        ? 'bg-slate-800 text-white font-semibold'
                        : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                    }`}
                    title={isCollapsed ? item.label : undefined}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-amber-400' : 'text-slate-400'
                      }`}
                    />
                    {!isCollapsed && (
                      <span className="truncate flex-1 text-sm">{item.label}</span>
                    )}
                    {!isCollapsed && item.badge && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-amber-400/20 text-amber-300">
                        {item.badge}
                      </span>
                    )}
                    {!isCollapsed && !isAdminAuthenticated && item.id === 'admin_portal' && (
                      <Lock className="w-3 h-3 text-slate-500 shrink-0" />
                    )}
                  </button>
                );
              })}

              {/* Direct Shortcut to Admin Group 9: Settings & More (Admin only) */}
              {!isCustomerSession && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectTab('admin_portal', 'settings_more');
                    onCloseMobile();
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer text-left ${
                    activeTab === 'admin_portal'
                      ? 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                      : 'text-slate-500 hover:bg-slate-800/40 hover:text-slate-300'
                  }`}
                  title={isCollapsed ? 'Settings & More (Admin)' : undefined}
                >
                  <Settings className="w-4 h-4 text-slate-500 shrink-0" />
                  {!isCollapsed && (
                    <span className="truncate flex-1 text-xs">Settings & More</span>
                  )}
                  {!isCollapsed && !isAdminAuthenticated && (
                    <Lock className="w-3 h-3 text-slate-600 shrink-0" />
                  )}
                </button>
              )}
            </div>
          </div>

          {/* STORE PORTAL SUB-VIEWS (Rendered when in Store Portal or browsing storefront) */}
          {activeTab === 'store_portal' && (
            <div className="pt-2 border-t border-slate-800">
              {!isCollapsed && (
                <div className="px-3 py-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Storefront Views
                </div>
              )}

              <div className="space-y-0.5">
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
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg transition-colors cursor-pointer text-left ${
                        isActive
                          ? 'bg-slate-800/80 text-amber-300 font-medium'
                          : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                      }`}
                      title={isCollapsed ? item.label : undefined}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-amber-400' : 'text-slate-500'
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

          {/* Customer Account Box */}
          {!isCollapsed && (
            <div className="pt-3 border-t border-slate-800 px-2 space-y-2">
              <div className="text-[10px] uppercase font-bold text-slate-500 px-1">
                Customer Account
              </div>
              {currentSerialUser ? (
                <div className="p-2.5 bg-slate-800/60 rounded-xl border border-slate-800 text-xs space-y-1.5">
                  <div className="flex items-center gap-1.5 text-amber-400 font-mono font-semibold">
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
                    className="text-slate-400 hover:text-rose-400 text-[11px] flex items-center gap-1 pt-1 underline cursor-pointer"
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
                  className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Buyer Sign In</span>
                </button>
              )}
            </div>
          )}
        </nav>

        {/* Bottom Utility Footer */}
        <div className="p-3 border-t border-slate-800 shrink-0">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            {!isCollapsed && (
              <span className="font-mono text-[11px] flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isOnline ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span>{isOnline ? 'Live' : 'Offline'}</span>
              </span>
            )}
            <button
              onClick={handleToggleCollapse}
              className="p-1.5 hover:text-white rounded hover:bg-slate-800 transition-colors ml-auto cursor-pointer"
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
