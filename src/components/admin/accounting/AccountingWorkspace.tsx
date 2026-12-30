/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { AccountingSectionId } from '../../../types';
import {
  AccountingDashboardView,
  PackageAllocationView,
  CommissionPoolView,
  RapidMoneyView,
  MatrixCommissionView,
} from './AccountingCoreViews';
import {
  GovDeductionView,
  MemberPayablesView,
  GovTaxPayableView,
  CompanyProfitView,
  OperatingExpensesView,
  PaymentSettlementView,
  AccountingReportsView,
  AccountingSettingsView,
} from './AccountingLedgerViews';
import {
  LayoutDashboard,
  Package,
  Coins,
  Zap,
  GitBranch,
  Percent,
  Users,
  Scale,
  TrendingUp,
  Wallet,
  CreditCard,
  FileSpreadsheet,
  Sliders,
  Ticket,
} from 'lucide-react';
import { WalletReleaseAndTokensPanel } from './WalletReleaseAndTokensPanel';

type LocalAccountingTab = AccountingSectionId | 'wallets_tokens';

interface AccountingWorkspaceProps {
  initialSection?: AccountingSectionId;
}

const ACCOUNTING_SECTIONS: Array<{
  id: LocalAccountingTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Accounting Dashboard', icon: LayoutDashboard },
  { id: 'package_allocation', label: 'Package Allocation', icon: Package },
  { id: 'commission_pool', label: 'Commission Pool', icon: Coins },
  { id: 'rapid_money', label: 'Rapid Money', icon: Zap },
  { id: 'matrix_commission', label: 'Matrix Commission', icon: GitBranch },
  { id: 'gov_deduction', label: 'Government Deduction (11.11%)', icon: Percent },
  { id: 'member_payables', label: 'Member Payables', icon: Users },
  { id: 'gov_tax_payable', label: 'Government Tax Payable', icon: Scale },
  { id: 'company_profit', label: 'Company Profit', icon: TrendingUp },
  { id: 'operating_expenses', label: 'Operating Expenses', icon: Wallet },
  { id: 'payment_settlement', label: 'Payment & Settlement', icon: CreditCard },
  { id: 'wallets_tokens', label: 'Wallets, GPG, Tokens & Inquiries', icon: Ticket },
  { id: 'accounting_reports', label: 'Accounting Reports', icon: FileSpreadsheet },
  { id: 'accounting_settings', label: 'Accounting Settings', icon: Sliders },
];

export const AccountingWorkspace: React.FC<AccountingWorkspaceProps> = ({
  initialSection = 'dashboard',
}) => {
  const [activeSection, setActiveSection] = useState<LocalAccountingTab>(initialSection);
  const [presetCustomerId, setPresetCustomerId] = useState<string | undefined>(undefined);

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  const handleNavigateSection = (section: LocalAccountingTab, customerId?: string) => {
    setPresetCustomerId(customerId);
    setActiveSection(section);
  };

  return (
    <div className="space-y-4">
      {/* 13-Section Accounting Sub-Navigation */}
      <div className="bg-[#efebe0] border border-[#d8d1c2] rounded-2xl p-2 flex flex-wrap items-center gap-1.5 text-xs font-medium">
        {ACCOUNTING_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const isActive = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => handleNavigateSection(sec.id)}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-[#143f2c] text-white font-bold shadow-2xs'
                  : 'bg-white/75 text-[#26364A] hover:bg-white hover:text-[#143f2c] border border-transparent hover:border-[#d8d1c2]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-[#efebe0]' : 'text-[#143f2c]'}`} />
              <span>{sec.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Accounting Section */}
      <div>
        {activeSection === 'dashboard' && (
          <AccountingDashboardView onNavigateSection={handleNavigateSection} />
        )}
        {activeSection === 'package_allocation' && (
          <PackageAllocationView onNavigateSection={handleNavigateSection} />
        )}
        {activeSection === 'commission_pool' && (
          <CommissionPoolView onNavigateSection={handleNavigateSection} />
        )}
        {activeSection === 'rapid_money' && (
          <RapidMoneyView onNavigateSection={handleNavigateSection} />
        )}
        {activeSection === 'matrix_commission' && (
          <MatrixCommissionView onNavigateSection={handleNavigateSection} />
        )}
        {activeSection === 'gov_deduction' && (
          <GovDeductionView onNavigateSection={handleNavigateSection} />
        )}
        {activeSection === 'member_payables' && (
          <MemberPayablesView onNavigateSection={handleNavigateSection} />
        )}
        {activeSection === 'gov_tax_payable' && (
          <GovTaxPayableView onNavigateSection={handleNavigateSection} />
        )}
        {activeSection === 'company_profit' && (
          <CompanyProfitView onNavigateSection={handleNavigateSection} />
        )}
        {activeSection === 'operating_expenses' && (
          <OperatingExpensesView onNavigateSection={handleNavigateSection} />
        )}
        {activeSection === 'payment_settlement' && (
          <PaymentSettlementView
            onNavigateSection={handleNavigateSection}
            presetCustomerId={presetCustomerId}
          />
        )}
        {activeSection === 'wallets_tokens' && <WalletReleaseAndTokensPanel />}
        {activeSection === 'accounting_reports' && (
          <AccountingReportsView onNavigateSection={handleNavigateSection} />
        )}
        {activeSection === 'accounting_settings' && (
          <AccountingSettingsView onNavigateSection={handleNavigateSection} />
        )}
      </div>
    </div>
  );
};
