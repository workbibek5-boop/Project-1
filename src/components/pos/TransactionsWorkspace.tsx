/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { CashBillingPos } from './CashBillingPos';
import { SalesHistoryManager } from '../sales/SalesHistoryManager';
import { CustomerSerialLedger } from './CustomerSerialLedger';
import { ExpenseManager } from '../expenses/ExpenseManager';
import { PurchasesAndStockManager } from '../purchases/PurchasesAndStockManager';
import { formatNpr } from '../../i18n';
import { CentralOrder } from '../../db/indexedDb';
import {
  CreditCard,
  Receipt,
  Wallet,
  Truck,
  TrendingUp,
  User,
  ArrowRight,
  PlusCircle,
  FileSpreadsheet,
  CheckCircle2,
  DollarSign,
  Layers,
} from 'lucide-react';

interface TransactionsWorkspaceProps {
  initialSubTab?: 'sales' | 'pos' | 'ledger' | 'purchases' | 'expenses';
  initialOrderToBill?: CentralOrder | null;
  onNavigateToPurchases?: () => void;
}

export const TransactionsWorkspace: React.FC<TransactionsWorkspaceProps> = ({
  initialSubTab = 'pos',
  initialOrderToBill,
}) => {
  const { metrics, sales, purchases, expenses } = useClothingWholesale();
  const [activeSubTab, setActiveSubTab] = useState<'pos' | 'expenses' | 'sales' | 'ledger' | 'purchases'>(
    initialSubTab
  );

  // Accounting Integrity: Strictly separate Sales Revenue, Collections, and Operating Expenses
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayCompletedSales = sales.filter(
    (s) => s.status === 'completed' && s.timestamp.slice(0, 10) === todayStr
  );
  const todaySalesRevenue = todayCompletedSales.reduce((acc, s) => acc + s.grandTotal, 0);
  const todayExpensesAmount = expenses
    .filter((e) => e.date === todayStr)
    .reduce((acc, e) => acc + e.amount, 0);

  const totalOutstandingReceivables = sales.reduce((acc, s) => {
    if (s.status !== 'completed' || s.paymentStatus === 'paid') return acc;
    return acc + Math.max(0, s.grandTotal - (s.amountPaid || 0));
  }, 0);

  return (
    <div className="space-y-6">
      {/* Workspace Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Financial Operations & Cashier Desk</span>
            <span aria-hidden="true">·</span>
            <span>Designated Counter: POS-MAIN-01</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 mt-0.5">
            Transactions & Financial Management
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Direct access to Point-of-Sale counter billing, operating expenses, sales history, customer ledgers, and mill purchases.
          </p>
        </div>

        {/* Clear Financial Distinction Badges */}
        <div className="flex items-center gap-2 flex-wrap text-xs font-semibold">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 shadow-2xs">
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Today's Sales Revenue:</span>
            <strong className="font-mono">{formatNpr(todaySalesRevenue)}</strong>
          </div>

          <div className="flex items-center gap-2 px-3 py-1.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 shadow-2xs">
            <Wallet className="w-3.5 h-3.5" />
            <span>Today's Operating Expenses:</span>
            <strong className="font-mono">{formatNpr(todayExpensesAmount)}</strong>
          </div>

          <div className="flex items-center gap-2 px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-slate-700 shadow-2xs">
            <span>Outstanding Due:</span>
            <strong className="text-rose-600 font-mono">{formatNpr(totalOutstandingReceivables)}</strong>
          </div>
        </div>
      </div>

      {/* PART 3 REQUIREMENT: HIGHLIGHT POS BILLING AND OPERATING EXPENSES */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Prominent Option 1: POS Billing */}
        <div
          onClick={() => setActiveSubTab('pos')}
          className={`p-5 rounded-2xl border transition-all cursor-pointer shadow-2xs flex items-center justify-between group ${
            activeSubTab === 'pos'
              ? 'bg-slate-900 text-white border-slate-900 ring-2 ring-amber-400'
              : 'bg-white hover:bg-slate-50 text-slate-900 border-slate-200'
          }`}
        >
          <div className="flex items-center gap-4">
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                activeSubTab === 'pos' ? 'bg-amber-400 text-slate-950 font-bold' : 'bg-amber-50 text-amber-700'
              }`}
            >
              <CreditCard className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm sm:text-base font-black">1. POS Counter Billing</span>
                <span className="px-2 py-0.2 bg-amber-400/20 text-amber-400 border border-amber-400/30 rounded text-[10px] font-mono">
                  Primary POS
                </span>
              </div>
              <p
                className={`text-xs mt-0.5 ${
                  activeSubTab === 'pos' ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                Fast walk-in billing, piece-level multi-variant deduction, order loading & receipt printing.
              </p>
            </div>
          </div>
          <ArrowRight
            className={`w-5 h-5 transition-transform group-hover:translate-x-1 shrink-0 ${
              activeSubTab === 'pos' ? 'text-amber-400' : 'text-slate-400'
            }`}
          />
        </div>

        {/* Prominent Option 2: Operating Expenses */}
        <div
          onClick={() => setActiveSubTab('expenses')}
          className={`p-5 rounded-2xl border transition-all cursor-pointer shadow-2xs flex items-center justify-between group ${
            activeSubTab === 'expenses'
              ? 'bg-slate-900 text-white border-slate-900 ring-2 ring-emerald-400'
              : 'bg-white hover:bg-slate-50 text-slate-900 border-slate-200'
          }`}
        >
          <div className="flex items-center gap-4">
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                activeSubTab === 'expenses' ? 'bg-emerald-400 text-slate-950 font-bold' : 'bg-rose-50 text-rose-700'
              }`}
            >
              <Wallet className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm sm:text-base font-black">2. Operating Expenses</span>
                <span className="px-2 py-0.2 bg-emerald-400/20 text-emerald-400 border border-emerald-400/30 rounded text-[10px] font-mono">
                  {expenses.length} Entries
                </span>
              </div>
              <p
                className={`text-xs mt-0.5 ${
                  activeSubTab === 'expenses' ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                Record cargo freight, shop rent, staff meals, utilities & packaging with voucher audit trail.
              </p>
            </div>
          </div>
          <ArrowRight
            className={`w-5 h-5 transition-transform group-hover:translate-x-1 shrink-0 ${
              activeSubTab === 'expenses' ? 'text-emerald-400' : 'text-slate-400'
            }`}
          />
        </div>
      </div>

      {/* Secondary Functions & Subtabs */}
      <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-xl text-xs font-bold w-full overflow-x-auto shadow-2xs scrollbar-thin">
        <button
          onClick={() => setActiveSubTab('pos')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
            activeSubTab === 'pos'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
          }`}
        >
          <CreditCard className="w-4 h-4 text-amber-400" />
          <span>POS Billing Desk</span>
        </button>

        <button
          onClick={() => setActiveSubTab('expenses')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
            activeSubTab === 'expenses'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
          }`}
        >
          <Wallet className="w-4 h-4 text-rose-400" />
          <span>Operating Expenses ({expenses.length})</span>
        </button>

        <button
          onClick={() => setActiveSubTab('sales')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
            activeSubTab === 'sales'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
          }`}
        >
          <Receipt className="w-4 h-4 text-emerald-400" />
          <span>Transaction History & Invoices ({sales.length})</span>
        </button>

        <button
          onClick={() => setActiveSubTab('ledger')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
            activeSubTab === 'ledger'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
          }`}
        >
          <User className="w-4 h-4 text-purple-400" />
          <span>Customer Serial Ledger</span>
        </button>

        <button
          onClick={() => setActiveSubTab('purchases')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
            activeSubTab === 'purchases'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
          }`}
        >
          <Truck className="w-4 h-4 text-blue-400" />
          <span>Mill Purchases & Receiving ({purchases.length})</span>
        </button>
      </div>

      {/* Tab Panes */}
      {activeSubTab === 'pos' && <CashBillingPos initialOrderToBill={initialOrderToBill} />}
      {activeSubTab === 'expenses' && <ExpenseManager />}
      {activeSubTab === 'sales' && <SalesHistoryManager />}
      {activeSubTab === 'ledger' && <CustomerSerialLedger />}
      {activeSubTab === 'purchases' && <PurchasesAndStockManager />}
    </div>
  );
};
