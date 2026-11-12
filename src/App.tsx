/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { WholesaleProvider, useWholesale } from './context/WholesaleContext';
import { ClothingWholesaleProvider, useClothingWholesale } from './context/ClothingWholesaleContext';
import { clothingDb } from './db/indexedDb';
import { safeStorage } from './utils/safeStorage';
import { SerialUserAccount } from './types';

// Core 5 Primary Section Components & Settings
import { OfflineStatusBanner } from './components/common/OfflineStatusBanner';
import { AppLockScreen } from './components/common/AppLockScreen';
import { AppSidebar } from './components/layout/AppSidebar';
import { ExecutiveDashboard } from './components/dashboard/ExecutiveDashboard';
import { CustomerManager } from './components/customers/CustomerManager';
import { InventoryWorkspace } from './components/inventory/InventoryWorkspace';
import { TransactionsWorkspace } from './components/pos/TransactionsWorkspace';
import { OfflineReportsDashboard } from './components/reports/OfflineReportsDashboard';
import { AdminPortalWorkspace, AdminMainGroup } from './components/admin/AdminPortalWorkspace';
import { SettingsWorkspace } from './components/settings/SettingsWorkspace';
import { SettingsMoreModal } from './components/settings/SettingsMoreModal';

// Preserved Public B2B Website & Storefront Modules
import { HeroAndFeatures } from './components/public/HeroAndFeatures';
import { CatalogueSection } from './components/public/CatalogueSection';
import { WishlistSection } from './components/public/WishlistSection';
import { OrderTrackingSection } from './components/public/OrderTrackingSection';
import { AboutSection } from './components/public/AboutSection';
import { NewsAndContactSection } from './components/public/NewsAndContactSection';
import { AnnouncementsSection } from './components/public/AnnouncementsSection';
import { FuturePlansSection } from './components/public/FuturePlansSection';
import { ContactSection } from './components/public/ContactSection';
import { CartModal } from './components/public/CartModal';
import { AuthModal } from './components/public/AuthModal';
import { CustomerAuthGateway } from './components/public/CustomerAuthGateway';

import {
  CreditCard,
  Menu,
  Sparkles,
  Settings,
  Lock,
  Package,
  Boxes,
  Users,
  TrendingUp,
  Globe,
  LayoutDashboard,
  ClipboardCheck,
  KeyRound,
  Heart,
  User,
  ShoppingBag,
  Sliders,
  UserPlus,
  ShieldCheck,
  ShieldAlert,
  LogOut,
} from 'lucide-react';

const ClothingWholesaleApp: React.FC = () => {
  const { isAppLocked, settings, lockApp } = useClothingWholesale();
  const { setCurrentCustomer } = useWholesale();

  // Two Primary Portals: Store Portal & Admin Portal (Settings & More is Group 9 inside Admin Portal)
  // Store Portal must ALWAYS open first on startup as mandated by Phase 1 Safe Implementation
  const [activeTab, setActiveTab] = useState<'store_portal' | 'admin_portal'>('store_portal');
  const [adminSectionToOpen, setAdminSectionToOpen] = useState<AdminMainGroup>('dashboard');
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Admin Session State with 8-Hour Expiry Window
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(() => {
    const isAuthed = safeStorage.getItem('AUTH_ADMIN_SESSION') === 'true';
    const expiry = safeStorage.getItem('AUTH_ADMIN_EXPIRY');
    if (isAuthed) {
      if (expiry && Date.now() > Number(expiry)) {
        safeStorage.removeItem('AUTH_ADMIN_SESSION');
        safeStorage.removeItem('AUTH_ADMIN_EXPIRY');
        return false;
      }
      return true;
    }
    return false;
  });
  const [adminAccessDeniedNotice, setAdminAccessDeniedNotice] = useState<string | null>(null);

  // Customer Storefront State
  const [publicView, setPublicView] = useState<string>('catalogue');
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'admin' | 'activate' | 'forgot'>('login');
  const [isGuestBrowsing, setIsGuestBrowsing] = useState<boolean>(false);

  // Authenticated Serial User in Storefront
  const [currentSerialUser, setCurrentSerialUser] = useState<SerialUserAccount | null>(null);

  const syncCustomerFromSerialUser = async (user: SerialUserAccount | null) => {
    if (!user) {
      setCurrentCustomer(null);
      return;
    }
    try {
      const cust = user.customerId ? await clothingDb.getCustomer(user.customerId) : undefined;
      if (cust) {
        setCurrentCustomer({
          id: cust.id,
          uid: cust.id,
          name: cust.name,
          email: cust.email || user.email || '',
          phone: cust.phone || user.phone || '',
          businessName: cust.businessName || user.businessName || cust.name,
          businessAddress: cust.address || '',
          category: cust.category || user.category || 'C',
          status: cust.status === 'active' ? 'active' : cust.status === 'suspended' ? 'suspended' : 'pending',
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
          businessAddress: '',
          category: user.category || 'C',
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
        status: user.status === 'active' ? 'active' : user.status === 'suspended' ? 'suspended' : 'pending',
        serialNumber: user.userNumber,
        createdAt: user.createdAt,
      });
    }
  };

  useEffect(() => {
    // Check if an active customer was previously authenticated across page refreshes
    const savedCode = safeStorage.getItem('AUTH_SERIAL_USER_NUMBER');
    if (savedCode) {
      clothingDb.getSerialUserByNumber(savedCode).then((user) => {
        if (user && user.status === 'active') {
          setCurrentSerialUser(user);
          syncCustomerFromSerialUser(user);
        } else {
          safeStorage.removeItem('AUTH_SERIAL_USER_NUMBER');
          setCurrentSerialUser(null);
          setCurrentCustomer(null);
        }
      });
    } else {
      setCurrentCustomer(null);
    }
  }, []);

  const handleSelectTab = (tab: 'store_portal' | 'admin_portal', subGroup?: string) => {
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
    if (subGroup) {
      setAdminSectionToOpen(subGroup as AdminMainGroup);
    }
    setActiveTab(tab);
  };

  const handleAdminLoginSuccess = () => {
    setIsAdminAuthenticated(true);
    safeStorage.setItem('AUTH_ADMIN_SESSION', 'true');
    safeStorage.setItem('AUTH_ADMIN_EXPIRY', String(Date.now() + 8 * 60 * 60 * 1000)); // 8-hour expiry
    setAdminAccessDeniedNotice(null);
    if (activeTab === 'store_portal') {
      setActiveTab('admin_portal');
    }
  };

  const handleAdminLogout = () => {
    setIsAdminAuthenticated(false);
    safeStorage.removeItem('AUTH_ADMIN_SESSION');
    safeStorage.removeItem('AUTH_ADMIN_EXPIRY');
    setActiveTab('store_portal');
  };

  const handleLoginSuccess = (user: SerialUserAccount) => {
    setCurrentSerialUser(user);
    setIsGuestBrowsing(false);
    safeStorage.setItem('AUTH_SERIAL_USER_NUMBER', user.userNumber);
    syncCustomerFromSerialUser(user);
  };

  const handleLogoutSerialUser = () => {
    setCurrentSerialUser(null);
    setIsGuestBrowsing(false);
    safeStorage.removeItem('AUTH_SERIAL_USER_NUMBER');
    setCurrentCustomer(null);
  };

  // If local owner PIN lock is active, show lock screen
  if (isAppLocked) {
    return <AppLockScreen />;
  }

  // Header meta for the 2 main portals (Settings & More is Group 9 inside Admin Portal)
  const currentTabMeta =
    activeTab === 'admin_portal'
      ? {
          title: 'Admin Portal',
          icon: Sliders,
          subtitle: '9-Group Enterprise Management: POS, Orders, Inventory, Customers, Suppliers, Ledgers, Reports & Settings',
        }
      : {
          title: 'Store Portal',
          icon: ShoppingBag,
          subtitle: 'Wholesale catalogue, piece-based ordering, wishlist & order tracking',
        };

  const HeaderIcon = currentTabMeta.icon;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex font-sans antialiased">
      {/* Left Compact ERP Sidebar */}
      <AppSidebar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        isAdminAuthenticated={isAdminAuthenticated}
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

      {/* Main Workspace Layout */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${
          isSidebarCollapsed ? 'md:pl-18' : 'md:pl-60'
        }`}
      >
        {/* Offline Status Banner */}
        <OfflineStatusBanner />

        {/* Top Header Bar: Clean, minimal, zero emojis */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 shadow-2xs">
          <div className="px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
            {/* Left: Mobile Toggle & Portal Title */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setIsMobileNavOpen(true)}
                className="p-1.5 -ml-1 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 md:hidden cursor-pointer"
                aria-label="Open navigation drawer"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0 hidden sm:flex">
                  <HeaderIcon className="w-4 h-4 text-slate-700" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-semibold text-slate-900 truncate leading-tight flex items-center gap-2">
                    <HeaderIcon className="w-4 h-4 text-slate-700 sm:hidden" />
                    <span>{currentTabMeta.title}</span>
                  </h2>
                  <p className="text-[11px] text-slate-500 truncate hidden md:block">
                    {currentTabMeta.subtitle}
                  </p>
                </div>
              </div>
            </div>

            {/* Right: Actions */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Quick Jump to Admin Portal when authenticated */}
              {activeTab === 'store_portal' && isAdminAuthenticated && (
                <button
                  onClick={() => setActiveTab('admin_portal')}
                  className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs rounded-lg transition-colors cursor-pointer"
                  title="Open Admin Portal"
                >
                  <Sliders className="w-3.5 h-3.5 text-amber-400" />
                  <span>Admin Portal</span>
                </button>
              )}

              {/* Terminal Screen Lock (Admin only) */}
              {settings.ownerPinHash && isAdminAuthenticated && (
                <button
                  onClick={lockApp}
                  className="p-2 text-slate-500 hover:text-rose-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  title="Lock terminal now"
                  aria-label="Lock terminal"
                >
                  <Lock className="w-4 h-4" />
                </button>
              )}

              {/* Settings shortcut opens Admin Group 9 (Settings & More) */}
              {isAdminAuthenticated && (
                <button
                  onClick={() => {
                    setAdminSectionToOpen('settings_more');
                    setActiveTab('admin_portal');
                  }}
                  className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  title="Settings & More (Admin Group 9)"
                  aria-label="Settings & More"
                >
                  <Settings className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </header>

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
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5">
          {/* PORTAL 1: STORE PORTAL */}
          {activeTab === 'store_portal' && (
            !currentSerialUser && !isGuestBrowsing ? (
              <CustomerAuthGateway
                businessName={settings.tradingName || settings.businessName || 'Vanguard Wholesale'}
                onLoginSuccess={handleLoginSuccess}
                onOpenAdminLogin={() => {
                  setAuthModalMode('admin');
                  setIsAuthOpen(true);
                }}
                onBrowseGuest={() => setIsGuestBrowsing(true)}
              />
            ) : (
              <div className="space-y-4">
                {/* Administrator Preview Mode Banner */}
                {isAdminAuthenticated && (
                  <div className="bg-amber-50 border border-amber-300 text-amber-950 px-4 py-2.5 rounded-2xl flex items-center justify-between text-xs font-semibold shadow-2xs">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-amber-600" />
                      <span>Admin Preview Mode · Viewing customer storefront directly</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setActiveTab('admin_portal')}
                        className="px-3 py-1 bg-slate-900 text-white rounded-lg text-xs font-bold hover:bg-slate-800 cursor-pointer flex items-center gap-1.5"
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
                {/* Storefront Header Bar: Clean white card, subtle border */}
                <div className="bg-white border border-slate-200 p-3.5 rounded-xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 text-xs shadow-2xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-900 font-semibold tracking-wide text-xs">Store Portal</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-500">Piece-based wholesale ordering</span>
                    </div>
                    {currentSerialUser ? (
                      <div className="mt-1 flex items-center gap-2 text-slate-600 text-[11px] flex-wrap">
                        <span>Account:</span>
                        <strong className="text-slate-900 font-mono bg-slate-100 px-2 py-0.5 rounded border border-slate-200 font-semibold">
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
                          className="text-amber-600 hover:text-amber-700 font-medium underline cursor-pointer"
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
                        className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg flex items-center gap-1.5 cursor-pointer text-xs"
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>Sign In</span>
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() => setPublicView('wishlist')}
                          className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium rounded-lg border border-slate-200 flex items-center gap-1.5 cursor-pointer text-xs"
                        >
                          <Heart className="w-3.5 h-3.5 text-rose-500" />
                          <span>Wishlist</span>
                        </button>
                        <button
                          onClick={() => setIsCartOpen(true)}
                          className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer text-xs shadow-2xs"
                        >
                          <ShoppingBag className="w-3.5 h-3.5" />
                          <span>View Cart</span>
                        </button>
                      </>
                    )}

                    {isAdminAuthenticated && (
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => setActiveTab('admin_portal')}
                          className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-medium rounded-lg border border-slate-200 cursor-pointer flex items-center gap-1.5 text-xs"
                          title="Open Admin Portal"
                        >
                          <Sliders className="w-3.5 h-3.5 text-slate-600" />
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

                {/* Sub-view Navigation Tabs: Exactly 5 clean storefront views */}
                <div className="flex gap-1.5 border-b border-slate-200 pb-2 text-xs font-medium overflow-x-auto">
                  {[
                    { id: 'catalogue', label: 'Catalogue' },
                    { id: 'home', label: 'Overview' },
                    { id: 'tracking', label: 'Track Orders' },
                    { id: 'about', label: 'About Us' },
                    { id: 'news_contact', label: 'News & Contact' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      onClick={() => setPublicView(item.id)}
                      className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                        publicView === item.id
                          ? 'bg-slate-900 text-white font-semibold'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* Render Storefront Sub-view */}
                <div>
                  {publicView === 'home' && (
                    <HeroAndFeatures
                      onExploreCatalogue={() => setPublicView('catalogue')}
                      onOpenRegister={() => setIsGuestBrowsing(false)}
                    />
                  )}
                  {publicView === 'catalogue' && <CatalogueSection />}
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
                </div>

                {/* Discreet Storefront Footer with Admin Login */}
                <footer className="mt-12 pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-3">
                  <div>
                    © {new Date().getFullYear()} {settings.businessName} · Wholesale Apparel Platform. All rights reserved.
                  </div>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => {
                        setAuthModalMode('admin');
                        setIsAuthOpen(true);
                      }}
                      className="text-slate-400 hover:text-slate-700 flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Lock className="w-3 h-3" />
                      <span>Authorized Admin Login</span>
                    </button>
                    <span>·</span>
                    <span>Kathmandu, Nepal</span>
                  </div>
                </footer>
              </div>
            )
          )}

          {/* PORTAL 2: ADMIN PORTAL (Settings & More is Group 9 inside Admin Portal) */}
          {activeTab === 'admin_portal' && (
            isAdminAuthenticated ? (
              <AdminPortalWorkspace
                initialGroup={adminSectionToOpen}
                onNavigateToStore={() => setActiveTab('store_portal')}
              />
            ) : (
              <div className="max-w-md mx-auto my-12 p-6 bg-white border border-slate-200 rounded-2xl shadow-sm text-center">
                <ShieldAlert className="w-12 h-12 text-rose-500 mx-auto mb-3" />
                <h3 className="text-base font-bold text-slate-900 mb-1">Admin Access Required</h3>
                <p className="text-xs text-slate-500 mb-4">You must be authenticated as an authorized administrator to access this area.</p>
                <div className="flex justify-center gap-2">
                  <button
                    onClick={() => setActiveTab('store_portal')}
                    className="px-4 py-2 border border-slate-200 text-xs font-semibold rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Return to Store Portal
                  </button>
                  <button
                    onClick={() => {
                      setAuthModalMode('admin');
                      setIsAuthOpen(true);
                    }}
                    className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    Admin Login
                  </button>
                </div>
              </div>
            )
          )}
        </main>
      </div>

      {/* Cart Modal */}
      <CartModal
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        onOpenAuth={() => {
          setAuthModalMode('login');
          setIsAuthOpen(true);
        }}
      />

      {/* Serial User Login / Register / Admin Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        initialMode={authModalMode}
        onLoginSuccess={handleLoginSuccess}
        onAdminLoginSuccess={handleAdminLoginSuccess}
      />

      {/* Settings / More Modal */}
      <SettingsMoreModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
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
