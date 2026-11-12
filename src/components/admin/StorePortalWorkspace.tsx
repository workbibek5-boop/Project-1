/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { CbfOrderManager } from './CbfOrderManager';
import { formatNpr } from '../../i18n';
import {
  ShoppingBag,
  Globe,
  ExternalLink,
  Copy,
  Check,
  ClipboardCheck,
  Truck,
  Receipt,
  Users,
  ShieldCheck,
  AlertTriangle,
  Package,
  Layers,
} from 'lucide-react';

interface StorePortalWorkspaceProps {
  onOpenStorefrontPreview: () => void;
}

export const StorePortalWorkspace: React.FC<StorePortalWorkspaceProps> = ({
  onOpenStorefrontPreview,
}) => {
  const { centralOrders, settings, serialUsers, products } = useClothingWholesale();

  const [activeTab, setActiveTab] = useState<'orders' | 'access' | 'overview'>('orders');
  const [copiedLink, setCopiedLink] = useState(false);

  const sharedStorefrontUrl = window.location.origin + window.location.pathname;

  // Order Counts
  const pendingOrders = centralOrders.filter((o) => o.status === 'Pending Approval');
  const approvedOrders = centralOrders.filter((o) => o.status === 'Approved');
  const dispatchedOrders = centralOrders.filter((o) => o.status === 'Dispatched');
  const completedOrders = centralOrders.filter((o) => o.status === 'Billed' || o.status === 'Completed');
  const rejectedOrders = centralOrders.filter((o) => o.status === 'Rejected');

  const handleCopyLink = () => {
    navigator.clipboard.writeText(sharedStorefrontUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* 1. Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Customer Store Portal Management</span>
            <span aria-hidden="true">·</span>
            <span>B2B Orders & Storefront Control</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Store Portal Desk
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Review customer orders, check variant stock, approve with reasons, record dispatch tracking, and convert orders to invoices.
          </p>
        </div>

        {/* Storefront Live Link & Preview Actions */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleCopyLink}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl transition-colors cursor-pointer shadow-2xs"
            title="Copy shared customer storefront link"
          >
            {copiedLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700">Link Copied!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-slate-500" />
                <span>Copy Storefront URL</span>
              </>
            )}
          </button>

          <button
            onClick={onOpenStorefrontPreview}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold rounded-xl transition-colors cursor-pointer shadow-2xs"
            title="Open customer storefront view using the same shared URL"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Preview Storefront</span>
            <ExternalLink className="w-3 h-3 text-slate-900 ml-0.5" />
          </button>
        </div>
      </div>

      {/* 2. Order KPI Metrics Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {/* Pending Review */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Pending Review</span>
            <span
              className={`p-1 rounded-md ${
                pendingOrders.length > 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-black text-slate-900 mt-1 font-mono">
            {pendingOrders.length}
          </div>
          <span className="text-[10px] text-slate-400 mt-0.5 block">Requires stock verification</span>
        </div>

        {/* Approved & In Progress */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Approved</span>
            <span className="p-1 rounded-md bg-blue-50 text-blue-700">
              <Check className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-black text-slate-900 mt-1 font-mono">
            {approvedOrders.length}
          </div>
          <span className="text-[10px] text-slate-400 mt-0.5 block">Ready for packing / billing</span>
        </div>

        {/* Dispatched */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Dispatched</span>
            <span className="p-1 rounded-md bg-purple-50 text-purple-700">
              <Truck className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-black text-slate-900 mt-1 font-mono">
            {dispatchedOrders.length}
          </div>
          <span className="text-[10px] text-slate-400 mt-0.5 block">With transporter tracking</span>
        </div>

        {/* Billed / Completed */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Billed / Invoiced</span>
            <span className="p-1 rounded-md bg-emerald-50 text-emerald-700">
              <Receipt className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-black text-slate-900 mt-1 font-mono">
            {completedOrders.length}
          </div>
          <span className="text-[10px] text-slate-400 mt-0.5 block">Converted to cash sale</span>
        </div>

        {/* Registered Store Customers */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Storefront Buyers</span>
            <span className="p-1 rounded-md bg-slate-100 text-slate-700">
              <Users className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-black text-slate-900 mt-1 font-mono">
            {serialUsers.length}
          </div>
          <span className="text-[10px] text-slate-400 mt-0.5 block">Unique User IDs</span>
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl text-xs font-bold w-full overflow-x-auto shadow-2xs">
        <button
          onClick={() => setActiveTab('orders')}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'orders'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
          }`}
        >
          <span className="text-sm select-none">📋</span>
          <ClipboardCheck className="w-3.5 h-3.5 text-amber-400" />
          <span>Customer Orders Review Desk</span>
          {pendingOrders.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 font-bold text-[10px]">
              {pendingOrders.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('access')}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'access'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
          }`}
        >
          <span className="text-sm select-none">👥</span>
          <Users className="w-3.5 h-3.5 text-slate-400" />
          <span>Storefront Customer Accounts ({serialUsers.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('overview')}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'overview'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
          }`}
        >
          <span className="text-sm select-none">🌐</span>
          <Globe className="w-3.5 h-3.5 text-slate-400" />
          <span>Storefront Information & Shared Link</span>
        </button>
      </div>

      {/* TAB CONTENT 1: Orders Review Desk */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <CbfOrderManager />
        </div>
      )}

      {/* TAB CONTENT 2: Storefront Customer Accounts */}
      {activeTab === 'access' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
          <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">Registered Storefront Customers</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Customers who signed up or received login credentials for the shared storefront portal.
              </p>
            </div>
            <span className="text-xs font-mono bg-slate-100 px-2.5 py-1 rounded-lg text-slate-700">
              Total Accounts: {serialUsers.length}
            </span>
          </div>

          {serialUsers.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-xs">
              No customer storefront accounts registered yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 font-bold">
                    <th className="py-2.5 px-3">User ID</th>
                    <th className="py-2.5 px-3">Customer Name</th>
                    <th className="py-2.5 px-3">Phone</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Created</th>
                    <th className="py-2.5 px-3">Security</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {serialUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{u.userNumber}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-800">{u.customerName || '—'}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{u.phone || '—'}</td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          Tier {u.category}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            u.status === 'active'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-rose-50 text-rose-800 border border-rose-200'
                          }`}
                        >
                          {u.status === 'active' ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px]">
                        {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="text-[10px] text-slate-400 font-mono flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 text-emerald-600" />
                          <span>Salted SHA-256</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT 3: Storefront Overview & Link */}
      {activeTab === 'overview' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900">Shared Storefront Link & Configuration</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every customer uses the same shared storefront URL. Their access is customized dynamically based on their authenticated User ID.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <span className="text-xs font-bold text-slate-700 block">Shared Storefront URL:</span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={sharedStorefrontUrl}
                className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-xl text-slate-800 select-all"
              />
              <button
                onClick={handleCopyLink}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl cursor-pointer flex items-center gap-1.5 shrink-0"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="border border-slate-200 rounded-xl p-4 space-y-2">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Security Architecture</span>
              </h3>
              <p className="text-slate-600 text-[11px] leading-relaxed">
                Customers cannot access the Admin Panel under any circumstances. Even if they alter URL parameters or local storage, all administrative endpoints and workspaces require cryptographic Master Terminal PIN verification.
              </p>
            </div>

            <div className="border border-slate-200 rounded-xl p-4 space-y-2">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-blue-600" />
                <span>Order-to-Stock Consistency</span>
              </h3>
              <p className="text-slate-600 text-[11px] leading-relaxed">
                When a customer places an order on the storefront, inventory stock is NOT deducted immediately. Stock is deducted atomically when you review, approve, and convert the order into a finalized invoice on this desk.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
