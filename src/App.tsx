/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, Suspense } from 'react';
import { WholesaleProvider, useWholesale } from './context/WholesaleContext';
import { ClothingWholesaleProvider, useClothingWholesale } from './context/ClothingWholesaleContext';
import { clothingDb } from './db/indexedDb';
import { securityApi } from './services/securityApi';
import { safeStorage } from './utils/safeStorage';
import { lazyWithRetry, ModuleErrorBoundary } from './utils/lazyWithRetry';
import { SerialUserAccount } from './types';

// Core Eager Shell & Landing Storefront Components
import { OfflineStatusBanner } from './components/common/OfflineStatusBanner';
import { AppSidebar } from './components/layout/AppSidebar';
import type { AdminMainGroup } from './components/admin/AdminPortalWorkspace';
import { CatalogueSection } from './components/public/CatalogueSection';

// Lazy-loaded Admin, Presentation & Secondary Storefront Modules (with retry + stale-chunk recovery)
const PublicCompanyWebsite = lazyWithRetry(() =>
  import('./components/public/PublicCompanyWebsite').then((m) => ({
    default: m.PublicCompanyWebsite,
  }))
);
const CustomerAuthGateway = lazyWithRetry(() =>
  import('./components/public/CustomerAuthGateway').then((m) => ({
    default: m.CustomerAuthGateway,
  }))
);
const ForcePasswordChangeScreen = lazyWithRetry(() =>
  import('./components/public/ForcePasswordChangeScreen').then((m) => ({
    default: m.ForcePasswordChangeScreen,
  }))
);
const AppLockScreen = lazyWithRetry(() =>
  import('./components/common/AppLockScreen').then((m) => ({ default: m.AppLockScreen }))
);
const AdminPortalWorkspace = lazyWithRetry(() =>
  import('./components/admin/AdminPortalWorkspace').then((m) => ({ default: m.AdminPortalWorkspace }))
);
const PresentationPortalWorkspace = lazyWithRetry(() =>
  import('./components/admin/presentation/PresentationPortalWorkspace').then((m) => ({
    default: m.PresentationPortalWorkspace,
  }))
);
const HeroAndFeatures = lazyWithRetry(() =>
  import('./components/public/HeroAndFeatures').then((m) => ({ default: m.HeroAndFeatures }))
);
const WishlistSection = lazyWithRetry(() =>
  import('./components/public/WishlistSection').then((m) => ({ default: m.WishlistSection }))
);
const OrderTrackingSection = lazyWithRetry(() =>
  import('./components/public/OrderTrackingSection').then((m) => ({ default: m.OrderTrackingSection }))
);
const AboutSection = lazyWithRetry(() =>
  import('./components/public/AboutSection').then((m) => ({ default: m.AboutSection }))
);
const NewsAndContactSection = lazyWithRetry(() =>
  import('./components/public/NewsAndContactSection').then((m) => ({ default: m.NewsAndContactSection }))
);
const CartModal = lazyWithRetry(() =>
  import('./components/public/CartModal').then((m) => ({ default: m.CartModal }))
);
const AuthModal = lazyWithRetry(() =>
  import('./components/public/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const CustomerMemberDashboard = lazyWithRetry(() =>
  import('./components/public/CustomerMemberDashboard').then((m) => ({
    default: m.CustomerMemberDashboard,
  }))
);

import {
  Menu,
  Settings,
  Lock,
  Heart,
  User,
  ShoppingBag,
  Sliders,
  ShieldCheck,
  ShieldAlert,
  LogOut,
  LayoutDashboard,
  Layers,
  Package,
  Truck,
} from 'lucide-react';

const PortalLoadingFallback: React.FC<{ label?: string }> = ({ label = 'Loading module...' }) => (
  <div className="eleva-card p-8 text-center">
    <div className="w-7 h-7 border-2 border-[#143f2c]/20 border-t-[#143f2c] rounded-full animate-spin mx-auto mb-3" />
    <p className="text-xs font-semibold text-[#143f2c]">{label}</p>
  </div>
);

const ClothingWholesaleApp: React.FC = () => {
  const { isAppLocked, settings, lockApp, ensureAdminDataLoaded } = useClothingWholesale();
  const { setCurrentCustomer } = useWholesale();

  // Two Primary Portals: Store Portal & Admin Portal
  // Store Portal ALWAYS opens first on startup & refresh across desktop and mobile
  const [activeTab, setActiveTab] = useState<'store_portal' | 'admin_portal'>('store_portal');
  const [adminSectionToOpen, setAdminSectionToOpen] = useState<AdminMainGroup>('dashboard');
  const [adminSubViewToOpen, setAdminSubViewToOpen] = useState<string>('');
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth >= 768 && window.innerWidth < 1024;
  });
  const [isSampleDemoOpen, setIsSampleDemoOpen] = useState(false);

  // Admin Session State: NEVER trusted from localStorage; verified from server HttpOnly session
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(false);
  const [adminAccessDeniedNotice, setAdminAccessDeniedNotice] = useState<string | null>(null);

  // Customer Storefront State
  const [publicView, setPublicView] = useState<string>('catalogue');
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'admin' | 'activate' | 'forgot'>('login');
  const [isGuestBrowsing, setIsGuestBrowsing] = useState<boolean>(false);
  const [showCustomerLogin, setShowCustomerLogin] = useState<boolean>(false);

  // Authenticated Serial User in Storefront
  const [currentSerialUser, setCurrentSerialUser] = useState<SerialUserAccount | null>(null);
  const [welcomeBanner, setWelcomeBanner] = useState<string | null>(null);

  const syncCustomerFromSerialUser = async (user: SerialUserAccount | null) => {
    if (!user) {
      setCurrentCustomer(null);
      return;
    }
    try {
      const cust = user.customerId ? await clothingDb.getCustomer(user.customerId) : undefined;
      if (cust) {
        if (
          cust.isArchived ||
          cust.approvalStatus === 'pending' ||
          cust.approvalStatus === 'rejected' ||
          cust.status === 'rejected'
        ) {
          safeStorage.removeItem('AUTH_SERIAL_USER_NUMBER');
          setCurrentSerialUser(null);
          setCurrentCustomer(null);
          return;
        }
        const mappedStatus =
          cust.status === 'active' || cust.status === 'reactivation_approved'
            ? 'active'
            : 'suspended';
        setCurrentCustomer({
          id: cust.id,
          uid: cust.id,
          name: cust.name,
          email: cust.email || user.email || '',
          phone: cust.phone || user.phone || '',
          businessName: cust.businessName || user.businessName || cust.name,
          businessAddress: cust.address || '',
          category: cust.category || user.category || 'C',
          pricingCategory: cust.pricingCategory || user.pricingCategory,
          packageRank: cust.packageRank || user.packageRank,
          customerCategory: cust.customerCategory || user.customerCategory,
          status: mappedStatus,
          serialNumber: cust.serialNumber || user.userNumber,
          createdAt: cust.createdAt || user.createdAt,
        });
      } else {
        setCurrentCustomer({
          id: user.customerId || user.id,
          uid: user.id,
          name: user.customerName,
          email: user.email || '',
          phone: user.phone || '',
          businessName: user.businessName || user.customerName,
          businessAddress: [user.address, user.city, user.state, user.postalCode].filter(Boolean).join(', '),
          category: user.category || 'C',
          pricingCategory: user.pricingCategory,
          packageRank: user.packageRank,
          customerCategory: user.customerCategory,
          status: user.status === 'active' ? 'active' : user.status === 'suspended' ? 'suspended' : 'pending',
          serialNumber: user.userNumber,
          createdAt: user.createdAt,
        });
      }
    } catch {
      setCurrentCustomer({
        id: user.customerId || user.id,
        uid: user.id,
        name: user.customerName,
        email: user.email || '',
        phone: user.phone || '',
        businessName: user.businessName || user.customerName,
        businessAddress: '',
        category: user.category || 'C',
        pricingCategory: user.pricingCategory,
        packageRank: user.packageRank,
        customerCategory: user.customerCategory,
        status: user.status === 'active' ? 'active' : user.status === 'suspended' ? 'suspended' : 'pending',
        serialNumber: user.userNumber,
        createdAt: user.createdAt,
      });
    }
  };

  useEffect(() => {
    // Clean up legacy localStorage Admin session flags so browser storage is never treated as auth proof
    safeStorage.removeItem('AUTH_ADMIN_SESSION');
    safeStorage.removeItem('AUTH_ADMIN_EXPIRY');

    // Bootstrap active session from authoritative server endpoint first
    (async () => {
      const serverSession = await securityApi.getSession();
      if (serverSession.ok && serverSession.data?.account) {
        const acct = serverSession.data.account;
        if (acct.role === 'admin') {
          setIsAdminAuthenticated(true);
          void ensureAdminDataLoaded();
          return;
        }
        const mustChange = Boolean(serverSession.data.mustChangePassword ?? acct.mustChangePassword);
        const profileCompleted = Boolean(serverSession.data.profileCompleted ?? acct.profileCompleted ?? acct.profileCompletedAt);
        const serialUser: SerialUserAccount = {
          id: acct.id,
          userNumber: acct.userNumber,
          customerId: acct.id,
          customerName: acct.fullName,
          businessName: acct.businessName || acct.department || acct.fullName,
          phone: acct.phone,
          email: acct.email || '',
          address: acct.address || undefined,
          city: acct.city || undefined,
          state: acct.state || undefined,
          postalCode: acct.postalCode || undefined,
          alternatePhone: acct.alternatePhone || undefined,
          nomineeName: acct.nomineeName || undefined,
          profileCompletedAt: acct.profileCompletedAt || undefined,
          profileCompleted: acct.role === 'customer' ? profileCompleted : true,
          category: acct.packageCategory,
          pricingCategory: acct.pricingCategory,
          accountRole: acct.role,
          employeeId: acct.employeeId || undefined,
          username: acct.username || undefined,
          department: acct.department || undefined,
          employeeRole: acct.employeeRole || undefined,
          mustChangePassword: mustChange,
          status:
            mustChange || acct.status === 'active_pending_password_change'
              ? 'active_pending_password_change'
              : acct.status === 'active'
              ? 'active'
              : 'inactive',
          passwordHash: '',
          salt: '',
          paymentVerified: acct.paymentVerified,
          paymentVerifiedAt: acct.paymentVerifiedAt || undefined,
          treeLineHeadCode: acct.treeLineHeadCode || undefined,
          treeLineAlphabet: acct.treeLineAlphabet || undefined,
          createdAt: acct.createdAt || new Date().toISOString(),
          updatedAt: acct.updatedAt || new Date().toISOString(),
        };
        setCurrentSerialUser(serialUser);
        if (!mustChange && acct.role !== 'employee') {
          await syncCustomerFromSerialUser(serialUser);
        }
        return;
      }

      // If backend is configured and explicitly rejected session (401), clear local state
      if (!serverSession.unavailable) {
        safeStorage.removeItem('AUTH_SERIAL_USER_NUMBER');
        setIsAdminAuthenticated(false);
        setCurrentSerialUser(null);
        setCurrentCustomer(null);
        return;
      }

      // Only when backend PostgreSQL is unconfigured (503 DATABASE_NOT_CONFIGURED):
      // preview customer session from IndexedDB (never auto-elevates Admin from localStorage)
      const savedCode = safeStorage.getItem('AUTH_SERIAL_USER_NUMBER');
      if (savedCode) {
        try {
          const user = await clothingDb.getSerialUserByNumber(savedCode);
          if (
            !user ||
            user.status === 'pending_activation' ||
            user.status === 'revoked' ||
            user.status === 'inactive'
          ) {
            safeStorage.removeItem('AUTH_SERIAL_USER_NUMBER');
            setCurrentSerialUser(null);
            setCurrentCustomer(null);
            return;
          }
          if (user.accountRole !== 'employee' && user.customerId) {
            const linked = await clothingDb.getCustomer(user.customerId);
            if (
              linked &&
              (linked.isArchived ||
                linked.approvalStatus === 'pending' ||
                linked.approvalStatus === 'rejected' ||
                linked.status === 'rejected')
            ) {
              safeStorage.removeItem('AUTH_SERIAL_USER_NUMBER');
              setCurrentSerialUser(null);
              setCurrentCustomer(null);
              return;
            }
          }
          setCurrentSerialUser(user);
          if (!user.mustChangePassword && user.accountRole !== 'employee') {
            await syncCustomerFromSerialUser(user);
          }
        } catch {
          setCurrentSerialUser(null);
          setCurrentCustomer(null);
        }
      } else {
        setCurrentCustomer(null);
      }
    })();
  }, []);

  const handleSelectTab = (tab: 'store_portal' | 'admin_portal', subGroup?: string, subView?: string) => {
    if (tab === 'admin_portal' && !isAdminAuthenticated) {
      setAdminAccessDeniedNotice(
        subGroup === 'settings_more'
          ? 'Admin authorization required. Enterprise settings are reserved for wholesale administrators and management.'
          : 'Admin authorization required. This area is reserved for wholesale administrators, billing staff, and management.'
      );
      setAuthModalMode('admin');
      setIsAuthOpen(true);
      return;
    }
    setAdminAccessDeniedNotice(null);
    setIsSampleDemoOpen(false);
    if (tab === 'admin_portal') {
      void ensureAdminDataLoaded();
    }
    if (subGroup) {
      setAdminSectionToOpen(subGroup as AdminMainGroup);
      setAdminSubViewToOpen(subView || '');
    }
    setActiveTab(tab);
  };

  const handleAdminLoginSuccess = () => {
    setIsAdminAuthenticated(true);
    setIsSampleDemoOpen(false);
    // Do NOT store Admin auth flags in localStorage — server HttpOnly cookie is authoritative
    safeStorage.removeItem('AUTH_ADMIN_SESSION');
    safeStorage.removeItem('AUTH_ADMIN_EXPIRY');
    setAdminAccessDeniedNotice(null);
    void ensureAdminDataLoaded();
    if (activeTab === 'store_portal') {
      setActiveTab('admin_portal');
    }
  };

  const handleAdminLogout = () => {
    void securityApi.logout();
    setIsAdminAuthenticated(false);
    safeStorage.removeItem('AUTH_ADMIN_SESSION');
    safeStorage.removeItem('AUTH_ADMIN_EXPIRY');
    setActiveTab('store_portal');
  };

  const handleLoginSuccess = (user: SerialUserAccount) => {
    setCurrentSerialUser(user);
    setIsGuestBrowsing(false);
    setIsSampleDemoOpen(false);
    safeStorage.setItem('AUTH_SERIAL_USER_NUMBER', user.userNumber);
    if (!user.mustChangePassword && user.accountRole !== 'employee') {
      syncCustomerFromSerialUser(user);
    }
  };

  const handleLogoutSerialUser = () => {
    void securityApi.logout();
    setCurrentSerialUser(null);
    setWelcomeBanner(null);
    setIsGuestBrowsing(false);
    safeStorage.removeItem('AUTH_SERIAL_USER_NUMBER');
    setCurrentCustomer(null);
  };

  // Block ALL dashboard/storefront access until temporary password is changed and required profile completed
  const isMustChangePassword = Boolean(
    currentSerialUser &&
      (currentSerialUser.mustChangePassword ||
        currentSerialUser.status === 'active_pending_password_change' ||
        (currentSerialUser.accountRole === 'customer' && currentSerialUser.profileCompleted === false))
  );

  if (isMustChangePassword && currentSerialUser) {
    return (
      <ModuleErrorBoundary fallbackLabel="Password change screen could not load">
        <Suspense fallback={<PortalLoadingFallback label="Loading security setup..." />}>
          <ForcePasswordChangeScreen
            user={currentSerialUser}
            businessName={settings.tradingName || settings.businessName || 'ELEVA TEXTILE PVT LTD'}
            logoUrl={settings.companyLogoUrl}
            slogan={settings.slogan || 'Style. Quality. Elegance.'}
            onPasswordChanged={(updatedUser, successMessage) => {
              setCurrentSerialUser(updatedUser);
              setWelcomeBanner(successMessage);
              if (updatedUser.accountRole !== 'employee') {
                void syncCustomerFromSerialUser(updatedUser);
              }
            }}
            onLogout={handleLogoutSerialUser}
          />
        </Suspense>
      </ModuleErrorBoundary>
    );
  }

  // Header meta for the 2 main portals
  const currentTabMeta =
    activeTab === 'admin_portal'
      ? {
          title: 'Admin Portal',
          icon: Sliders,
          subtitle: 'Enterprise Wholesale Operations · Dashboard, Customers, Products, Purchases, POS, Ledgers & Reports',
        }
      : {
          title: 'Store Portal',
          icon: ShoppingBag,
          subtitle: 'Wholesale catalogue, piece-based ordering, wishlist & order tracking',
        };

  const HeaderIcon = currentTabMeta.icon;
  const isPublicWebsiteLanding =
    activeTab === 'store_portal' &&
    !isSampleDemoOpen &&
    !currentSerialUser &&
    !isGuestBrowsing &&
    !showCustomerLogin;

  return (
    <div className="min-h-screen bg-[#efebe0] text-[#1f2d27] flex font-sans antialiased">
      {/* Left Compact ERP Sidebar (hidden on full-bleed Public Company Website) */}
      {!isPublicWebsiteLanding && (
        <AppSidebar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          isAdminAuthenticated={isAdminAuthenticated}
          adminActiveGroup={adminSectionToOpen}
          adminActiveSubView={adminSubViewToOpen}
          publicView={publicView}
          onSelectPublicView={(v) => setPublicView(v)}
          currentSerialUser={currentSerialUser}
          onLogoutSerialUser={handleLogoutSerialUser}
          onOpenAuthModal={() => {
            setAuthModalMode('login');
            setIsAuthOpen(true);
          }}
          isMobileOpen={isMobileNavOpen}
          onCloseMobile={() => setIsMobileNavOpen(false)}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        />
      )}

      {/* Main Workspace Layout */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ${
          isPublicWebsiteLanding
            ? ''
            : isSidebarCollapsed
            ? 'md:pl-18'
            : 'md:pl-60'
        }`}
      >
        {/* Offline Status Banner */}
        <OfflineStatusBanner />

        {/* Top Header Bar: Compact, single-elevation, zero clutter (hidden on full-bleed Public Company Website) */}
        {!isPublicWebsiteLanding && (
        <header className="sticky top-0 z-30 bg-white border-b border-[#d8d1c2]">
          <div className="px-4 sm:px-6 lg:px-8 h-13 flex items-center justify-between gap-4">
            {/* Left: Mobile Toggle & Portal Title */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setIsMobileNavOpen(true)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center -ml-2 text-[#143f2c] hover:bg-[#efebe0] rounded-lg md:hidden cursor-pointer"
                aria-label="Open navigation drawer"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#efebe0] border border-[#d8d1c2] flex items-center justify-center text-[#143f2c] shrink-0 hidden sm:flex">
                  <HeaderIcon className="w-4 h-4 text-[#143f2c]" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-[#143f2c] truncate leading-tight flex items-center gap-2">
                    <HeaderIcon className="w-4 h-4 text-[#143f2c] sm:hidden" />
                    <span>{currentTabMeta.title}</span>
                  </h2>
                  <p className="text-[11px] text-[#5b6962] truncate hidden md:block">
                    {currentTabMeta.subtitle}
                  </p>
                </div>
              </div>
            </div>

            {/* Right: Actions */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Explicit Admin Portal button always available from top bar */}
              {activeTab === 'store_portal' && (
                <>
                  <button
                    onClick={() => handleSelectTab('admin_portal')}
                    className="sm:hidden min-h-[38px] flex items-center gap-1 px-2.5 py-1.5 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-semibold text-[11px] rounded-xl transition-colors cursor-pointer"
                    title="Open Admin Portal"
                    aria-label="Open Admin Portal"
                  >
                    <Sliders className="w-3.5 h-3.5 text-[#efebe0]" />
                    <span>Admin</span>
                  </button>
                  <button
                    onClick={() => handleSelectTab('admin_portal')}
                    className="hidden sm:flex items-center gap-1.5 px-3.5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-semibold text-xs rounded-xl transition-colors cursor-pointer"
                    title="Open Admin Portal"
                  >
                    <Sliders className="w-3.5 h-3.5 text-[#efebe0]" />
                    <span>Admin Portal</span>
                  </button>
                </>
              )}

              {/* Terminal Screen Lock (Admin only) */}
              {settings.ownerPinHash && isAdminAuthenticated && (
                <button
                  onClick={lockApp}
                  className="p-2 text-slate-500 hover:text-rose-600 hover:bg-[#efebe0] rounded-lg transition-colors cursor-pointer"
                  title="Lock Admin terminal"
                  aria-label="Lock Admin terminal"
                >
                  <Lock className="w-4 h-4" />
                </button>
              )}

              {/* Settings shortcut opens Admin Settings & More */}
              {isAdminAuthenticated && (
                <button
                  onClick={() => {
                    void ensureAdminDataLoaded();
                    setAdminSectionToOpen('settings_more');
                    setActiveTab('admin_portal');
                  }}
                  className="p-2 text-slate-500 hover:text-[#143f2c] hover:bg-[#efebe0] rounded-lg transition-colors cursor-pointer"
                  title="Settings & More"
                  aria-label="Settings & More"
                >
                  <Settings className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </header>
        )}

        {/* Access Denied Notice if customer tried to reach admin */}
        {adminAccessDeniedNotice && (
          <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{adminAccessDeniedNotice}</span>
            </div>
            <button
              onClick={() => {
                setAuthModalMode('admin');
                setIsAuthOpen(true);
              }}
              className="px-2.5 py-1 bg-rose-700 hover:bg-rose-800 text-white font-semibold text-[11px] rounded-lg cursor-pointer shrink-0"
            >
              Sign In as Admin
            </button>
          </div>
        )}

        {/* Main Workspace: 3 Portals strictly in navigation order */}
        <main className={isPublicWebsiteLanding ? 'flex-1' : 'flex-1 px-3 sm:px-6 lg:px-8 py-4 sm:py-5 pb-20 md:pb-6'}>
          {/* PORTAL 1: STORE PORTAL */}
          {activeTab === 'store_portal' && (
            isSampleDemoOpen ? (
              <ModuleErrorBoundary fallbackLabel="Presentation Portal could not load">
                <Suspense fallback={<PortalLoadingFallback label="Loading Presentation Portal..." />}>
                  <PresentationPortalWorkspace
                    isAdminAuthenticated={false}
                    onExitDemo={() => setIsSampleDemoOpen(false)}
                  />
                </Suspense>
              </ModuleErrorBoundary>
            ) : !currentSerialUser && !isGuestBrowsing && !showCustomerLogin ? (
              <ModuleErrorBoundary fallbackLabel="Public website could not load">
                <Suspense fallback={<PortalLoadingFallback label="Loading ELEVA TEXTILE PVT LTD..." />}>
                  <PublicCompanyWebsite
                    onOpenCustomerLogin={() => setShowCustomerLogin(true)}
                    onOpenAdminLogin={() => {
                      setAuthModalMode('admin');
                      setIsAuthOpen(true);
                    }}
                    onTrySamplePreview={() => setIsSampleDemoOpen(true)}
                  />
                </Suspense>
              </ModuleErrorBoundary>
            ) : !currentSerialUser && !isGuestBrowsing ? (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => setShowCustomerLogin(false)}
                  className="text-xs font-semibold text-[#143f2c] hover:underline cursor-pointer"
                >
                  &larr; Back to Public Website
                </button>
                <ModuleErrorBoundary fallbackLabel="Customer login could not load">
                  <Suspense fallback={<PortalLoadingFallback label="Loading sign in..." />}>
                    <CustomerAuthGateway
                      businessName={settings.tradingName || settings.businessName || 'ELEVA TEXTILE PVT LTD'}
                      logoUrl={settings.companyLogoUrl}
                      slogan={settings.slogan || 'Style. Quality. Elegance.'}
                      onLoginSuccess={(u) => {
                        setShowCustomerLogin(false);
                        handleLoginSuccess(u);
                      }}
                      onOpenAdminLogin={() => {
                        setAuthModalMode('admin');
                        setIsAuthOpen(true);
                      }}
                      onBrowseGuest={() => {
                        setShowCustomerLogin(false);
                        setIsGuestBrowsing(true);
                      }}
                      onOpenSampleDemo={() => setIsSampleDemoOpen(true)}
                    />
                  </Suspense>
                </ModuleErrorBoundary>
              </div>
            ) : (
              <div className="space-y-4">
                {welcomeBanner && (
                  <div className="bg-emerald-50 border border-emerald-200 text-[#143f2c] px-4 py-3 rounded-2xl flex items-center justify-between gap-3 text-sm font-medium shadow-2xs">
                    <span>{welcomeBanner}</span>
                    <button
                      type="button"
                      onClick={() => setWelcomeBanner(null)}
                      className="text-xs font-bold underline cursor-pointer shrink-0"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
                {/* Administrator Preview Mode Banner */}
                {isAdminAuthenticated && (
                  <div className="bg-[#efebe0] border border-[#c6a87b]/25 text-[#143f2c] px-4 py-2.5 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs font-semibold shadow-2xs">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#143f2c]" />
                      <span>Admin Session Active · Viewing Store Portal</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          void ensureAdminDataLoaded();
                          setActiveTab('admin_portal');
                        }}
                        className="px-3 py-1.5 bg-[#143f2c] text-white rounded-lg text-xs font-bold hover:bg-[#143f2c]/90 cursor-pointer flex items-center gap-1.5"
                      >
                        <span>Return to Admin Portal &rarr;</span>
                      </button>
                      <button
                        onClick={handleAdminLogout}
                        className="px-2 py-1 text-slate-600 hover:text-rose-600 text-xs font-semibold cursor-pointer underline"
                      >
                        Admin Logout
                      </button>
                    </div>
                  </div>
                )}

                {/* Storefront Navigation Bar & User Status */}
                <div className="eleva-card p-3.5 sm:p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[#143f2c] font-bold tracking-wide text-xs">Store Portal</span>
                      <span className="text-[#d8d1c2]">·</span>
                      <span className="text-[#5b6962]">Piece-based wholesale ordering</span>
                    </div>
                    {currentSerialUser ? (
                      <div className="mt-1.5 flex items-center gap-2 text-[#1f2d27] text-[11px] flex-wrap">
                        <span>Account:</span>
                        <strong className="text-[#143f2c] font-mono bg-[#efebe0] px-2 py-0.5 rounded border border-[#c6a87b]/20 font-semibold">
                          {currentSerialUser.userNumber} {currentSerialUser.customerName && `(${currentSerialUser.customerName})`}
                        </strong>
                        {currentSerialUser.status === 'pending_activation' ? (
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-medium">
                            Pending Admin Review
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
                            Verified Wholesale Buyer
                          </span>
                        )}
                        <button
                          onClick={handleLogoutSerialUser}
                          className="text-slate-500 hover:text-rose-600 font-medium underline ml-2 cursor-pointer flex items-center gap-1"
                          title="Sign out of customer account"
                        >
                          <LogOut className="w-3 h-3" />
                          <span>Sign Out</span>
                        </button>
                      </div>
                    ) : (
                      <div className="mt-1 flex items-center gap-2 text-slate-500 text-[11px]">
                        <span>Browsing as Guest</span>
                        <span className="text-slate-300">·</span>
                        <button
                          onClick={() => setIsGuestBrowsing(false)}
                          className="text-[#143f2c] hover:text-[#143f2c] font-semibold underline cursor-pointer"
                        >
                          Sign In / Register
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {!currentSerialUser ? (
                      <button
                        onClick={() => setIsGuestBrowsing(false)}
                        className="min-h-[40px] px-3.5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer text-xs"
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>Sign In</span>
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() => setPublicView('wishlist')}
                          className="min-h-[40px] px-3 py-2 bg-[#efebe0]/60 hover:bg-[#efebe0] text-[#143f2c] font-semibold rounded-xl border border-[#d8d1c2] flex items-center gap-1.5 cursor-pointer text-xs"
                        >
                          <Heart className="w-3.5 h-3.5 text-rose-500" />
                          <span>Wishlist</span>
                        </button>
                        <button
                          onClick={() => setIsCartOpen(true)}
                          className="min-h-[40px] px-3.5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer text-xs shadow-2xs"
                        >
                          <ShoppingBag className="w-3.5 h-3.5" />
                          <span>View Cart</span>
                        </button>
                      </>
                    )}

                    {isAdminAuthenticated && (
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            void ensureAdminDataLoaded();
                            setActiveTab('admin_portal');
                          }}
                          className="min-h-[40px] px-3 py-2 bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] font-semibold rounded-xl border border-[#d8d1c2] cursor-pointer flex items-center gap-1.5 text-xs"
                          title="Open Admin Portal"
                        >
                          <Sliders className="w-3.5 h-3.5 text-[#143f2c]" />
                          <span>Admin Portal</span>
                        </button>
                        <button
                          onClick={handleAdminLogout}
                          className="px-2 py-1 text-slate-500 hover:text-rose-600 text-[11px] underline cursor-pointer"
                          title="Sign out of Admin session"
                        >
                          Admin Logout
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Sub-view Navigation Tabs: Clean scrollable tabs */}
                <div className="flex gap-1.5 border-b border-[#d8d1c2] pb-2.5 text-xs font-semibold overflow-x-auto eleva-no-scrollbar">
                  {[
                    { id: 'catalogue', label: 'Catalogue' },
                    { id: 'home', label: 'Overview' },
                    { id: 'tracking', label: 'Track Orders' },
                    ...(currentSerialUser ? [{ id: 'my_account', label: 'My Profile & Limits' }] : []),
                    { id: 'about', label: 'About Us' },
                    { id: 'news_contact', label: 'News & Contact' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      onClick={() => setPublicView(item.id)}
                      className={`min-h-[40px] px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        publicView === item.id
                          ? 'bg-[#143f2c] text-[#efebe0]'
                          : 'text-[#1f2d27] hover:text-[#143f2c] hover:bg-[#efebe0]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* Render Storefront Sub-view */}
                <ModuleErrorBoundary fallbackLabel="Store section could not load">
                  <Suspense fallback={<PortalLoadingFallback label="Loading section..." />}>
                    {publicView === 'home' && (
                      <HeroAndFeatures
                        onExploreCatalogue={() => setPublicView('catalogue')}
                        onOpenRegister={() => setIsGuestBrowsing(false)}
                      />
                    )}
                    {publicView === 'catalogue' && <CatalogueSection />}
                    {publicView === 'my_account' && currentSerialUser && (
                      <CustomerMemberDashboard
                        currentUser={currentSerialUser}
                        logoUrl={settings.companyLogoUrl}
                        companyName={settings.tradingName || settings.businessName || 'ELEVA TEXTILE PVT LTD'}
                        slogan={settings.slogan || 'Style. Quality. Elegance.'}
                        onRefreshAccount={() => {
                          void syncCustomerFromSerialUser(currentSerialUser);
                        }}
                      />
                    )}
                    {publicView === 'wishlist' && (
                      <WishlistSection
                        currentUser={currentSerialUser}
                        onOpenAuth={() => setIsGuestBrowsing(false)}
                        onAddToCart={() => setIsCartOpen(true)}
                        onExploreCatalogue={() => setPublicView('catalogue')}
                      />
                    )}
                    {publicView === 'tracking' && (
                      <OrderTrackingSection
                        currentUser={currentSerialUser}
                        onOpenAuth={() => setIsGuestBrowsing(false)}
                        onExploreCatalogue={() => setPublicView('catalogue')}
                      />
                    )}
                    {publicView === 'about' && <AboutSection />}
                    {publicView === 'news_contact' && <NewsAndContactSection />}
                  </Suspense>
                </ModuleErrorBoundary>

                {/* Discreet Storefront Footer with Admin Login */}
                <footer className="mt-12 pt-6 border-t border-[#d8d1c2] flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-3">
                  <div>
                    © {new Date().getFullYear()} {settings.businessName} · Wholesale Apparel Platform. All rights reserved.
                  </div>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setIsSampleDemoOpen(true)}
                      className="text-slate-500 hover:text-[#143f2c] underline cursor-pointer transition-colors"
                    >
                      How It Works (Sample Demo)
                    </button>
                    <span>·</span>
                    <button
                      onClick={() => {
                        setAuthModalMode('admin');
                        setIsAuthOpen(true);
                      }}
                      className="text-slate-500 hover:text-[#143f2c] flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Lock className="w-3 h-3" />
                      <span>Admin Portal Login</span>
                    </button>
                  </div>
                </footer>
              </div>
            )
          )}

          {/* PORTAL 2: ADMIN PORTAL */}
          {activeTab === 'admin_portal' && (
            isAdminAuthenticated ? (
              isAppLocked ? (
                <ModuleErrorBoundary>
                  <Suspense fallback={null}>
                    <AppLockScreen onReturnToStore={() => setActiveTab('store_portal')} />
                  </Suspense>
                </ModuleErrorBoundary>
              ) : (
                <ModuleErrorBoundary fallbackLabel="Admin Portal could not load">
                  <Suspense fallback={<PortalLoadingFallback label="Loading Admin Portal..." />}>
                    <AdminPortalWorkspace
                      initialGroup={adminSectionToOpen}
                      initialSubView={adminSubViewToOpen}
                      isAdminAuthenticated={isAdminAuthenticated}
                      onNavigateToStore={() => setActiveTab('store_portal')}
                      onNavigationChange={(grp, sub) => {
                        setAdminSectionToOpen(grp);
                        setAdminSubViewToOpen(sub || '');
                      }}
                    />
                  </Suspense>
                </ModuleErrorBoundary>
              )
            ) : (
              <div className="max-w-md mx-auto my-12 p-6 bg-white border border-[#d8d1c2] rounded-2xl shadow-sm text-center">
                <ShieldAlert className="w-12 h-12 text-rose-500 mx-auto mb-3" />
                <h3 className="text-base font-bold text-[#143f2c] mb-1">Admin Access Required</h3>
                <p className="text-xs text-slate-500 mb-4">You must be authenticated as an authorized administrator to access this area.</p>
                <div className="flex justify-center gap-2">
                  <button
                    onClick={() => setActiveTab('store_portal')}
                    className="eleva-btn-secondary min-h-[44px]"
                  >
                    Return to Store Portal
                  </button>
                  <button
                    onClick={() => {
                      setAuthModalMode('admin');
                      setIsAuthOpen(true);
                    }}
                    className="eleva-btn-primary min-h-[44px]"
                  >
                    Admin Login
                  </button>
                </div>
              </div>
            )
          )}
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation (compact 52px + safe area, strictly <15% viewport height) */}
      {!isPublicWebsiteLanding && (
        <nav
          aria-label="Mobile quick navigation"
          className="fixed bottom-0 inset-x-0 z-30 md:hidden bg-white border-t border-[#d8d1c2] eleva-safe-bottom print:hidden"
        >
          {activeTab === 'admin_portal' && isAdminAuthenticated ? (
            <div className="grid grid-cols-4 h-[52px]">
              {(
                [
                  { label: 'Dashboard', group: 'dashboard', sub: '', icon: LayoutDashboard },
                  { label: 'Packages', group: 'packages_limits', sub: '', icon: Layers },
                  { label: 'Products', group: 'products_inventory', sub: 'catalog', icon: Package },
                  { label: 'Menu', group: '__menu__', sub: '', icon: Menu },
                ] as Array<{
                  label: string;
                  group: AdminMainGroup | '__menu__';
                  sub: string;
                  icon: React.ComponentType<{ className?: string }>;
                }>
              ).map((item) => {
                const Icon = item.icon;
                const active = item.group !== '__menu__' && adminSectionToOpen === item.group;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      if (item.group === '__menu__') {
                        setIsMobileNavOpen(true);
                      } else {
                        handleSelectTab('admin_portal', item.group, item.sub);
                      }
                    }}
                    className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer ${
                      active ? 'text-[#143f2c]' : 'text-[#5b6962]'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-[#c6a87b]' : 'text-[#5b6962]'}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-4 h-[52px]">
              <button
                type="button"
                onClick={() => setPublicView('catalogue')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer ${
                  publicView === 'catalogue' ? 'text-[#143f2c]' : 'text-[#5b6962]'
                }`}
              >
                <ShoppingBag className={`w-4 h-4 ${publicView === 'catalogue' ? 'text-[#c6a87b]' : ''}`} />
                <span>Catalogue</span>
              </button>
              <button
                type="button"
                onClick={() => setPublicView('tracking')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer ${
                  publicView === 'tracking' ? 'text-[#143f2c]' : 'text-[#5b6962]'
                }`}
              >
                <Truck className={`w-4 h-4 ${publicView === 'tracking' ? 'text-[#c6a87b]' : ''}`} />
                <span>Orders</span>
              </button>
              <button
                type="button"
                onClick={() => (currentSerialUser ? setIsCartOpen(true) : setIsGuestBrowsing(false))}
                className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-[#5b6962] cursor-pointer"
              >
                <User className="w-4 h-4" />
                <span>{currentSerialUser ? 'Cart' : 'Sign In'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsMobileNavOpen(true)}
                className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-[#5b6962] cursor-pointer"
              >
                <Menu className="w-4 h-4" />
                <span>Menu</span>
              </button>
            </div>
          )}
        </nav>
      )}

      {/* Cart Modal */}
      {isCartOpen && (
        <ModuleErrorBoundary>
          <Suspense fallback={null}>
            <CartModal
              isOpen={isCartOpen}
              onClose={() => setIsCartOpen(false)}
              onOpenAuth={() => {
                setAuthModalMode('login');
                setIsAuthOpen(true);
              }}
            />
          </Suspense>
        </ModuleErrorBoundary>
      )}

      {/* Serial User Login / Register / Admin Modal */}
      {isAuthOpen && (
        <ModuleErrorBoundary>
          <Suspense fallback={null}>
            <AuthModal
              isOpen={isAuthOpen}
              onClose={() => setIsAuthOpen(false)}
              initialMode={authModalMode}
              onLoginSuccess={handleLoginSuccess}
              onAdminLoginSuccess={handleAdminLoginSuccess}
              logoUrl={settings.companyLogoUrl}
              companyName={settings.tradingName || settings.businessName || 'ELEVA TEXTILE PVT LTD'}
              slogan={settings.slogan || 'Style. Quality. Elegance.'}
            />
          </Suspense>
        </ModuleErrorBoundary>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <WholesaleProvider>
      <ClothingWholesaleProvider>
        <ClothingWholesaleApp />
      </ClothingWholesaleProvider>
    </WholesaleProvider>
  );
};

export default App;
