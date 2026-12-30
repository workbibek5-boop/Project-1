/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import { formatInr, formatNpr } from '../../../i18n';
import { AccountingSectionId, AccountingSettlementTarget, MatrixLevelRateConfig } from '../../../types';
import { Pagination } from '../../common/Pagination';
import {
  ShieldCheck,
  Users,
  Scale,
  TrendingUp,
  Wallet,
  CreditCard,
  FileSpreadsheet,
  Sliders,
  CheckCircle2,
  AlertCircle,
  Download,
  Plus,
} from 'lucide-react';

interface LedgerSectionProps {
  onNavigateSection: (section: AccountingSectionId, presetCustomerId?: string) => void;
  presetCustomerId?: string;
}

// ============================================================================
// 6. GOVERNMENT DEDUCTION (11.11%)
// ============================================================================
export const GovDeductionView: React.FC<LedgerSectionProps> = () => {
  const { accountingMetrics: m, memberPayables, accountingSettings } = useClothingWholesale();
  const [govPage, setGovPage] = useState(1);
  const [govPageSize, setGovPageSize] = useState(15);
  const safeGovPage = Math.min(govPage, Math.max(1, Math.ceil(memberPayables.length / govPageSize)));

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-amber-50 text-amber-700 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#143f2c]">
              Government Deduction ({accountingSettings.govDeductionPercent}%)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Calculated <strong className="text-[#143f2c]">individually per member</strong> on Gross Matrix Commission:{' '}
              <span className="font-mono bg-[#efebe0] px-1.5 py-0.5 rounded text-[#143f2c]">
                Deduction = Gross Matrix × {accountingSettings.govDeductionPercent}%
              </span>
              ,{' '}
              <span className="font-mono bg-[#efebe0] px-1.5 py-0.5 rounded text-[#143f2c]">
                Net Payable = Gross − Deduction
              </span>
              . Rapid Money ({formatInr(accountingSettings.rapidMoneyAmount)}) is{' '}
              <strong className="text-emerald-700">exempt</strong>. All deducted funds accrue strictly to Government Tax Payable and are never treated as company profit.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-[#d8d1c2]">
            <div className="text-slate-500">Gross Matrix Commission</div>
            <div className="text-lg font-bold text-[#143f2c] font-mono tabular-nums mt-0.5">
              {formatInr(m.grossMatrixCommission)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-amber-800 font-semibold">Total {accountingSettings.govDeductionPercent}% Gov Deduction</div>
            <div className="text-lg font-bold text-amber-800 font-mono tabular-nums mt-0.5">
              {formatInr(m.totalGovDeduction)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-800 font-semibold">Net Matrix Payable (After Deduction)</div>
            <div className="text-lg font-bold text-emerald-700 font-mono tabular-nums mt-0.5">
              {formatInr(m.grossMatrixCommission - m.totalGovDeduction)}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-[#d8d1c2]">
          <h3 className="text-sm font-bold text-[#143f2c]">Per-Member Individual Deduction Schedule</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
              <tr>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4 text-right">Rapid Money (0% Exempt)</th>
                <th className="py-3 px-4 text-right">Gross Matrix</th>
                <th className="py-3 px-4 text-right">Gov Deduction ({accountingSettings.govDeductionPercent}%)</th>
                <th className="py-3 px-4 text-right">Net Matrix Payable</th>
                <th className="py-3 px-4 text-right">Total Net Payable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {memberPayables.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No commission deductions recorded yet.
                  </td>
                </tr>
              ) : (
                memberPayables
                  .slice((safeGovPage - 1) * govPageSize, safeGovPage * govPageSize)
                  .map((row) => (
                  <tr key={row.customerId} className="hover:bg-[#efebe0]/50">
                    <td className="py-3 px-4 font-semibold text-[#143f2c]">
                      {row.customerSerial} · {row.customerName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatInr(row.rapidMoneyGross)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatInr(row.matrixGross)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-amber-700">
                      {formatInr(row.govDeductionTotal)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatInr(row.matrixGross - row.govDeductionTotal)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#143f2c]">
                      {formatInr(row.netPayableTotal)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={safeGovPage}
          totalItems={memberPayables.length}
          itemsPerPage={govPageSize}
          onPageChange={setGovPage}
          onItemsPerPageChange={setGovPageSize}
          pageSizeOptions={[10, 15, 25, 50]}
        />
      </div>
    </div>
  );
};

// ============================================================================
// 7. MEMBER PAYABLES
// ============================================================================
export const MemberPayablesView: React.FC<LedgerSectionProps> = ({ onNavigateSection }) => {
  const { memberPayables, accountingMetrics: m } = useClothingWholesale();
  const [mpPage, setMpPage] = useState(1);
  const [mpPageSize, setMpPageSize] = useState(15);
  const safeMpPage = Math.min(mpPage, Math.max(1, Math.ceil(memberPayables.length / mpPageSize)));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#d8d1c2] rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">Total Member Net Payable</div>
          <div className="text-2xl font-bold text-[#143f2c] font-mono tabular-nums mt-1">
            {formatInr(m.memberNetPayable)}
          </div>
        </div>
        <div className="bg-white border border-[#d8d1c2] rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">Settled to Members</div>
          <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {formatInr(memberPayables.reduce((s, r) => s + r.settledTotal, 0))}
          </div>
        </div>
        <div className="bg-white border border-[#d8d1c2] rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">Pending Member Balance</div>
          <div className="text-2xl font-bold text-amber-700 font-mono tabular-nums mt-1">
            {formatInr(memberPayables.reduce((s, r) => s + r.pendingPayable, 0))}
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-[#d8d1c2] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#143f2c] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#143f2c]" />
            <span>Member Payable Ledger ({memberPayables.length})</span>
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
              <tr>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4 text-right">Rapid Money</th>
                <th className="py-3 px-4 text-right">Matrix Gross</th>
                <th className="py-3 px-4 text-right">11.11% Ded.</th>
                <th className="py-3 px-4 text-right">Net Payable</th>
                <th className="py-3 px-4 text-right">Paid</th>
                <th className="py-3 px-4 text-right">Pending</th>
                <th className="py-3 px-4">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {memberPayables.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No member payables generated yet.
                  </td>
                </tr>
              ) : (
                memberPayables
                  .slice((safeMpPage - 1) * mpPageSize, safeMpPage * mpPageSize)
                  .map((mp) => (
                  <tr key={mp.customerId} className="hover:bg-[#efebe0]/50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#143f2c]">{mp.customerName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {mp.customerSerial} · {mp.commissionCount} entries
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatInr(mp.rapidMoneyGross)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatInr(mp.matrixGross)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                      -{formatInr(mp.govDeductionTotal)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#143f2c]">
                      {formatInr(mp.netPayableTotal)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatInr(mp.settledTotal)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-rose-700">
                      {formatInr(mp.pendingPayable)}
                    </td>
                    <td className="py-3 px-4">
                      {mp.pendingPayable > 0.01 ? (
                        <button
                          type="button"
                          onClick={() => onNavigateSection('payment_settlement', mp.customerId)}
                          className="px-2.5 py-1 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-[11px] font-semibold rounded-lg cursor-pointer"
                        >
                          Settle
                        </button>
                      ) : (
                        <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded text-[11px] font-semibold">
                          Paid
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={safeMpPage}
          totalItems={memberPayables.length}
          itemsPerPage={mpPageSize}
          onPageChange={setMpPage}
          onItemsPerPageChange={setMpPageSize}
          pageSizeOptions={[10, 15, 25, 50]}
        />
      </div>
    </div>
  );
};

// ============================================================================
// 8. GOVERNMENT TAX PAYABLE
// ============================================================================
export const GovTaxPayableView: React.FC<LedgerSectionProps> = ({ onNavigateSection }) => {
  const { accountingMetrics: m, accountingSettlements, accountingSettings } = useClothingWholesale();
  const [taxPage, setTaxPage] = useState(1);
  const [taxPageSize, setTaxPageSize] = useState(15);

  const taxRemittances = useMemo(
    () =>
      accountingSettlements.filter(
        (s) => s.targetType === 'gov_deduction_tax' || s.targetType === 'gov_gst_remittance'
      ),
    [accountingSettlements]
  );
  const safeTaxPage = Math.min(taxPage, Math.max(1, Math.ceil(taxRemittances.length / taxPageSize)));

  const deductionRemitted = m.totalGovDeduction - m.govTaxPayable;
  const gstPending = Math.max(0, m.govGstCollected - m.govGstRemitted);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#143f2c] uppercase tracking-wider">
              {accountingSettings.govDeductionPercent}% Matrix Deduction Tax Payable
            </span>
            <Scale className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-[#143f2c] font-mono tabular-nums">{formatInr(m.govTaxPayable)}</div>
          <div className="text-xs text-slate-600">
            Total Withheld: {formatInr(m.totalGovDeduction)} · Remitted: {formatInr(deductionRemitted)}
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection('payment_settlement')}
            className="mt-2 px-3 py-1.5 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-xs font-semibold rounded-xl cursor-pointer"
          >
            Remit Withholding Tax
          </button>
        </div>

        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#143f2c] uppercase tracking-wider">
              Package GST Collected ({accountingSettings.gstPercent}%)
            </span>
            <Scale className="w-4 h-4 text-[#143f2c]" />
          </div>
          <div className="text-2xl font-bold text-[#143f2c] font-mono tabular-nums">{formatInr(gstPending)}</div>
          <div className="text-xs text-slate-600">
            Total GST Collected: {formatInr(m.govGstCollected)} · Remitted: {formatInr(m.govGstRemitted)}
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection('payment_settlement')}
            className="mt-2 px-3 py-1.5 bg-[#c6a87b] hover:bg-[#143f2c] text-[#143f2c] hover:text-[#efebe0] text-xs font-semibold rounded-xl cursor-pointer"
          >
            Remit GST Treasury
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-[#d8d1c2]">
          <h3 className="text-sm font-bold text-[#143f2c]">Government Tax & GST Remittance Vouchers</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
              <tr>
                <th className="py-3 px-4">Voucher #</th>
                <th className="py-3 px-4">Tax Head</th>
                <th className="py-3 px-4">Challan / Ref #</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4 text-right">Amount Remitted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {taxRemittances.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No government tax remittances recorded yet.
                  </td>
                </tr>
              ) : (
                taxRemittances
                  .slice((safeTaxPage - 1) * taxPageSize, safeTaxPage * taxPageSize)
                  .map((r) => (
                  <tr key={r.id} className="hover:bg-[#efebe0]/50">
                    <td className="py-3 px-4 font-mono font-bold text-[#143f2c]">{r.voucherNumber}</td>
                    <td className="py-3 px-4">
                      {r.targetType === 'gov_deduction_tax' ? '11.11% Gov Deduction Tax' : 'Package GST Treasury'}
                    </td>
                    <td className="py-3 px-4 font-mono">{r.referenceNumber}</td>
                    <td className="py-3 px-4 font-mono text-slate-500">
                      {new Date(r.settledAt).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {formatInr(r.amount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={safeTaxPage}
          totalItems={taxRemittances.length}
          itemsPerPage={taxPageSize}
          onPageChange={setTaxPage}
          onItemsPerPageChange={setTaxPageSize}
          pageSizeOptions={[10, 15, 25, 50]}
        />
      </div>
    </div>
  );
};

// ============================================================================
// 9. COMPANY PROFIT
// ============================================================================
export const CompanyProfitView: React.FC<LedgerSectionProps> = ({ onNavigateSection }) => {
  const { accountingMetrics: m, packageAllocations, expenses, accountingSettings } = useClothingWholesale();

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#143f2c]">Company Profit & Net Profit Statement</h2>
            <p className="text-xs text-slate-600">
              Company Profit strictly equals {formatInr(accountingSettings.companyProfitAllocation)} allocation per C Package minus real Operating Expenses. 11.11% Gov Deduction, GST, and Commission Pool are excluded.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection('operating_expenses')}
            className="px-3.5 py-2 bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] text-xs font-semibold rounded-xl border border-[#d8d1c2] cursor-pointer shrink-0"
          >
            Manage Operating Expenses →
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-[#efebe0] border border-[#d8d1c2]">
            <div className="text-xs font-semibold text-[#143f2c]">Company Profit Allocation</div>
            <div className="text-2xl font-bold text-[#143f2c] font-mono tabular-nums mt-1">
              {formatInr(m.companyProfitAllocation)}
            </div>
            <div className="text-[11px] text-slate-600 mt-1">{packageAllocations.length} C-Package(s)</div>
          </div>
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200">
            <div className="text-xs font-semibold text-rose-800">Operating Expenses (DB)</div>
            <div className="text-2xl font-bold text-rose-700 font-mono tabular-nums mt-1">
              -{formatInr(m.operatingExpenses)}
            </div>
            <div className="text-[11px] text-rose-700 mt-1">{expenses.length} recorded voucher(s)</div>
          </div>
          <div
            className={`p-4 rounded-xl border ${
              m.actualNetProfit >= 0 ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-200'
            }`}
          >
            <div className="text-xs font-semibold text-slate-700">Actual Net Profit</div>
            <div
              className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                m.actualNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatInr(m.actualNetProfit)}
            </div>
            <div className="text-[11px] text-slate-600 mt-1">Company Profit Allocation − Operating Expenses</div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs text-xs space-y-2">
        <div className="font-bold text-[#143f2c] flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-[#143f2c]" />
          <span>Compliance Verification Summary</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          <div className="p-3 rounded-xl bg-slate-50 border border-[#d8d1c2]">
            <div className="text-slate-500">Product / Stock Cost Excluded</div>
            <div className="font-mono font-bold text-[#143f2c] mt-0.5">{formatInr(m.productStockCost)}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-[#d8d1c2]">
            <div className="text-slate-500">Commission Pool Excluded</div>
            <div className="font-mono font-bold text-[#143f2c] mt-0.5">{formatInr(m.totalCommissionPool)}</div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-amber-800">11.11% Gov Deduction Excluded</div>
            <div className="font-mono font-bold text-amber-800 mt-0.5">{formatInr(m.totalGovDeduction)}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 10. OPERATING EXPENSES (CONNECTED TO REAL EXISTING 'expenses' STORE)
// ============================================================================
export const OperatingExpensesView: React.FC<LedgerSectionProps> = () => {
  const { expenses, saveExpense, accountingMetrics: m } = useClothingWholesale();

  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState('Shop Rent');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [voucherNumber, setVoucherNumber] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [expPage, setExpPage] = useState(1);
  const [expPageSize, setExpPageSize] = useState(15);
  const safeExpPage = Math.min(expPage, Math.max(1, Math.ceil(expenses.length / expPageSize)));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const num = Number(amount);
    if (!description.trim() || !num || num <= 0) {
      setFeedback({ type: 'error', text: 'Enter a valid description and positive expense amount.' });
      return;
    }
    const res = await saveExpense({
      id: `exp-${Date.now()}`,
      date,
      category,
      amount: num,
      description: description.trim(),
      voucherNumber: voucherNumber.trim() || undefined,
      paymentMethod: 'cash',
      createdAt: new Date().toISOString(),
    });
    if (res.success) {
      setFeedback({ type: 'success', text: `Saved expense voucher (${formatInr(num)}). Net Profit updated automatically.` });
      setAmount('');
      setDescription('');
      setVoucherNumber('');
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to save expense.' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#143f2c]">Operating Expenses (Live IndexedDB Ledger)</h2>
          <p className="text-xs text-slate-600">
            Connected directly to the existing <span className="font-mono">expenses</span> store. All vouchers feed directly into Actual Net Profit.
          </p>
        </div>
        <div className="text-right">
          <div className="text-[11px] text-slate-500">Total Operating Expenses</div>
          <div className="text-xl font-bold text-rose-700 font-mono tabular-nums">{formatInr(m.operatingExpenses)}</div>
        </div>
      </div>

      <form onSubmit={handleAdd} className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
        <h3 className="text-sm font-bold text-[#143f2c] flex items-center gap-1.5">
          <Plus className="w-4 h-4 text-[#143f2c]" />
          <span>Record Operating Expense Voucher</span>
        </h3>
        {feedback && (
          <div
            className={`p-3 rounded-xl text-xs border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
          >
            <option>Shop Rent</option>
            <option>Cargo / Freight</option>
            <option>Staff Salaries</option>
            <option>Electricity & Utilities</option>
            <option>Packaging Materials</option>
            <option>Miscellaneous</option>
          </select>
          <input
            type="number"
            min="1"
            step="0.01"
            placeholder="Amount (₹)"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
          />
          <input
            type="text"
            placeholder="Voucher # (Optional)"
            value={voucherNumber}
            onChange={(e) => setVoucherNumber(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
          />
          <button
            type="submit"
            className="min-h-[38px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold rounded-xl cursor-pointer"
          >
            Add Expense
          </button>
        </div>
        <input
          type="text"
          placeholder="Expense description (e.g., Office rent, Staff payroll, Logistics)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full px-3 py-2 text-xs bg-slate-50 border border-[#d8d1c2] rounded-xl"
        />
      </form>

      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
              <tr>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4">Voucher #</th>
                <th className="py-3 px-4 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {expenses.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No operating expenses recorded.
                  </td>
                </tr>
              ) : (
                expenses
                  .slice((safeExpPage - 1) * expPageSize, safeExpPage * expPageSize)
                  .map((exp) => (
                  <tr key={exp.id} className="hover:bg-[#efebe0]/50">
                    <td className="py-3 px-4 font-mono">{exp.date}</td>
                    <td className="py-3 px-4 font-semibold text-[#143f2c]">{exp.category}</td>
                    <td className="py-3 px-4 text-slate-700">{exp.description}</td>
                    <td className="py-3 px-4 font-mono text-slate-500">{exp.voucherNumber || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-rose-700">
                      {formatInr(exp.amount)}
                      <div className="text-[10px] font-normal text-slate-400">{formatNpr(exp.amount)}</div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={safeExpPage}
          totalItems={expenses.length}
          itemsPerPage={expPageSize}
          onPageChange={setExpPage}
          onItemsPerPageChange={setExpPageSize}
          pageSizeOptions={[10, 15, 25, 50]}
        />
      </div>
    </div>
  );
};

// ============================================================================
// 11. PAYMENT & SETTLEMENT
// ============================================================================
export const PaymentSettlementView: React.FC<LedgerSectionProps> = ({ presetCustomerId }) => {
  const {
    memberPayables,
    accountingMetrics: m,
    accountingSettlements,
    recordAccountingSettlement,
  } = useClothingWholesale();

  const [targetType, setTargetType] = useState<AccountingSettlementTarget>('member_payable');
  const [customerId, setCustomerId] = useState<string>(presetCustomerId || '');
  const [amount, setAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'bank_transfer' | 'cash' | 'fonepay_qr' | 'cheque' | 'tax_challan'>(
    'bank_transfer'
  );
  const [referenceNumber, setReferenceNumber] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [settlePage, setSettlePage] = useState(1);
  const [settlePageSize, setSettlePageSize] = useState(15);
  const safeSettlePage = Math.min(settlePage, Math.max(1, Math.ceil(accountingSettlements.length / settlePageSize)));

  useEffect(() => {
    if (presetCustomerId) {
      setTargetType('member_payable');
      setCustomerId(presetCustomerId);
      const mp = memberPayables.find((x) => x.customerId === presetCustomerId);
      if (mp && mp.pendingPayable > 0) {
        setAmount(String(mp.pendingPayable));
      }
    }
  }, [presetCustomerId, memberPayables]);

  const pendingMembers = useMemo(() => memberPayables.filter((mp) => mp.pendingPayable > 0.01), [memberPayables]);

  const maxAllowable = useMemo(() => {
    if (targetType === 'member_payable') {
      return pendingMembers.find((mp) => mp.customerId === customerId)?.pendingPayable || 0;
    }
    if (targetType === 'gov_deduction_tax') {
      return m.govTaxPayable;
    }
    return Math.max(0, m.govGstCollected - m.govGstRemitted);
  }, [targetType, customerId, pendingMembers, m]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsSubmitting(true);
    const res = await recordAccountingSettlement({
      targetType,
      customerId: targetType === 'member_payable' ? customerId : undefined,
      amount: Number(amount),
      paymentMethod,
      referenceNumber,
      notes: notes.trim() || undefined,
      actor: 'Admin',
    });
    setIsSubmitting(false);

    if (res.success && res.settlement) {
      setFeedback({
        type: 'success',
        text: `Recorded settlement voucher ${res.settlement.voucherNumber} for ${formatInr(res.settlement.amount)}.`,
      });
      setAmount('');
      setReferenceNumber('');
      setNotes('');
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to record settlement.' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-[#d8d1c2] rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">Pending Payments (Member + Gov Tax)</div>
          <div className="text-2xl font-bold text-amber-700 font-mono tabular-nums mt-1">
            {formatInr(m.pendingPayments)}
          </div>
        </div>
        <div className="bg-white border border-[#d8d1c2] rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">Completed Payments</div>
          <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {formatInr(m.completedPayments)}
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
        <h3 className="text-sm font-bold text-[#143f2c] flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-[#143f2c]" />
          <span>Process Payment / Tax Settlement (Overpayment & Duplicate Protected)</span>
        </h3>

        {feedback && (
          <div
            className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Settlement Target</label>
            <select
              value={targetType}
              onChange={(e) => {
                setTargetType(e.target.value as AccountingSettlementTarget);
                setAmount('');
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
            >
              <option value="member_payable">Member Net Payable ({pendingMembers.length} pending)</option>
              <option value="gov_deduction_tax">11.11% Government Deduction Tax</option>
              <option value="gov_gst_remittance">Government GST Remittance</option>
            </select>
          </div>

          {targetType === 'member_payable' && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Member Account</label>
              <select
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  const found = pendingMembers.find((x) => x.customerId === e.target.value);
                  if (found) setAmount(String(found.pendingPayable));
                }}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
              >
                <option value="">-- Select Member with Pending Balance --</option>
                {pendingMembers.map((mp) => (
                  <option key={mp.customerId} value={mp.customerId}>
                    {mp.customerSerial} · {mp.customerName} (Due: {formatInr(mp.pendingPayable)})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Amount (Max: {formatInr(maxAllowable)})
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={String(maxAllowable || 0)}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Payment Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as any)}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
            >
              <option value="bank_transfer">Bank Transfer / NEFT / RTGS</option>
              <option value="fonepay_qr">Digital QR / UPI</option>
              <option value="cheque">Account Payee Cheque</option>
              <option value="cash">Cash Counter</option>
              <option value="tax_challan">Government Tax Challan</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Reference / UTR / Challan #</label>
            <input
              type="text"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="e.g., UTR-998812"
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional settlement note"
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-[40px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer"
          >
            {isSubmitting ? 'Settling...' : 'Confirm Settlement Voucher'}
          </button>
        </div>
      </form>

      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-[#d8d1c2]">
          <h3 className="text-sm font-bold text-[#143f2c]">Completed Settlement Vouchers ({accountingSettlements.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
              <tr>
                <th className="py-3 px-4">Voucher #</th>
                <th className="py-3 px-4">Recipient</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Method & Ref</th>
                <th className="py-3 px-4 text-right">Amount Settled</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {accountingSettlements.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No settlement vouchers recorded yet.
                  </td>
                </tr>
              ) : (
                accountingSettlements
                  .slice((safeSettlePage - 1) * settlePageSize, safeSettlePage * settlePageSize)
                  .map((s) => (
                  <tr key={s.id} className="hover:bg-[#efebe0]/50">
                    <td className="py-3 px-4 font-mono font-bold text-[#143f2c]">{s.voucherNumber}</td>
                    <td className="py-3 px-4 font-semibold">{s.recipientName}</td>
                    <td className="py-3 px-4 font-mono text-[11px]">{s.targetType}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {s.paymentMethod} · <span className="font-mono">{s.referenceNumber}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {formatInr(s.amount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={safeSettlePage}
          totalItems={accountingSettlements.length}
          itemsPerPage={settlePageSize}
          onPageChange={setSettlePage}
          onItemsPerPageChange={setSettlePageSize}
          pageSizeOptions={[10, 15, 25, 50]}
        />
      </div>
    </div>
  );
};

// ============================================================================
// 12. ACCOUNTING REPORTS & AUDIT TRAIL
// ============================================================================
export const AccountingReportsView: React.FC<LedgerSectionProps> = () => {
  const {
    accountingMetrics: m,
    packageAllocations,
    accountingCommissions,
    accountingSettlements,
    accountingAuditLogs,
    memberPayables,
  } = useClothingWholesale();

  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(20);
  const safeAuditPage = Math.min(auditPage, Math.max(1, Math.ceil(accountingAuditLogs.length / auditPageSize)));

  const downloadCsv = (filename: string, headers: string[], rows: Array<Array<string | number>>) => {
    const escape = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#143f2c] flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-[#143f2c]" />
              <span>Accounting Reports & CSV Exports</span>
            </h2>
            <p className="text-xs text-slate-600">
              Export reconciled ledger statements directly from live IndexedDB tables.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  'accounting-package-allocations.csv',
                  ['Allocation#', 'MemberSerial', 'MemberName', 'BasePrice', 'GST', 'StockCost', 'CommissionPool', 'CompanyProfit', 'CreatedAt'],
                  packageAllocations.map((a) => [
                    a.allocationNumber,
                    a.customerSerial,
                    a.customerName,
                    a.basePriceBeforeGst,
                    a.gstAmount,
                    a.stockCostAllocation,
                    a.commissionPoolAllocation,
                    a.companyProfitAllocation,
                    a.createdAt,
                  ])
                )
              }
              className="px-3 py-2 bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Allocations CSV</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  'accounting-commissions-and-deductions.csv',
                  ['Type', 'Allocation#', 'RecipientSerial', 'RecipientName', 'Level', 'Gross', 'GovDeduction%', 'GovDeductionAmount', 'NetPayable', 'PassUpReason'],
                  accountingCommissions.map((c) => [
                    c.commissionType,
                    c.allocationNumber,
                    c.recipientCustomerSerial,
                    c.recipientCustomerName,
                    c.matrixLevel || 'RapidMoney',
                    c.grossAmount,
                    c.govDeductionPercent,
                    c.govDeductionAmount,
                    c.netPayableAmount,
                    c.passedUpReason || '',
                  ])
                )
              }
              className="px-3 py-2 bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Commissions & 11.11% CSV</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  'accounting-member-payables.csv',
                  ['Serial', 'Name', 'RapidMoney', 'MatrixGross', 'GovDeduction', 'NetPayable', 'Settled', 'Pending'],
                  memberPayables.map((mp) => [
                    mp.customerSerial,
                    mp.customerName,
                    mp.rapidMoneyGross,
                    mp.matrixGross,
                    mp.govDeductionTotal,
                    mp.netPayableTotal,
                    mp.settledTotal,
                    mp.pendingPayable,
                  ])
                )
              }
              className="px-3 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Member Payables CSV</span>
            </button>
          </div>
        </div>

        {/* Reconciliation Summary Table */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2">
          <div className="p-3 rounded-xl bg-slate-50 border border-[#d8d1c2]">
            <div className="text-slate-500">Package Sales + GST</div>
            <div className="font-mono font-bold text-[#143f2c] mt-0.5">
              {formatInr(m.totalPackageSales)} + {formatInr(m.totalGst)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-[#d8d1c2]">
            <div className="text-slate-500">Pool Disbursed / Remaining</div>
            <div className="font-mono font-bold text-[#143f2c] mt-0.5">
              {formatInr(m.rapidMoneyPaid + m.grossMatrixCommission)} / {formatInr(m.remainingCommissionPool)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-[#d8d1c2]">
            <div className="text-slate-500">Gov Tax Withheld / Payable</div>
            <div className="font-mono font-bold text-amber-700 mt-0.5">
              {formatInr(m.totalGovDeduction)} / {formatInr(m.govTaxPayable)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-[#d8d1c2]">
            <div className="text-slate-500">Settlements Recorded</div>
            <div className="font-mono font-bold text-emerald-700 mt-0.5">
              {accountingSettlements.length} ({formatInr(m.completedPayments)})
            </div>
          </div>
        </div>
      </div>

      {/* Audit Log */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-[#d8d1c2]">
          <h3 className="text-sm font-bold text-[#143f2c]">
            Immutable Financial Audit Log ({accountingAuditLogs.length})
          </h3>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
              <tr>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {accountingAuditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-500">
                    No audit entries yet.
                  </td>
                </tr>
              ) : (
                accountingAuditLogs
                  .slice((safeAuditPage - 1) * auditPageSize, safeAuditPage * auditPageSize)
                  .map((log) => (
                  <tr key={log.id} className="hover:bg-[#efebe0]/50">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] font-bold text-[#143f2c]">{log.action}</td>
                    <td className="py-2.5 px-4 text-slate-600">{log.actor}</td>
                    <td className="py-2.5 px-4 text-slate-700">{log.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={safeAuditPage}
          totalItems={accountingAuditLogs.length}
          itemsPerPage={auditPageSize}
          onPageChange={setAuditPage}
          onItemsPerPageChange={setAuditPageSize}
          pageSizeOptions={[10, 20, 50, 100]}
        />
      </div>
    </div>
  );
};

// ============================================================================
// 13. ACCOUNTING SETTINGS
// ============================================================================
export const AccountingSettingsView: React.FC<LedgerSectionProps> = () => {
  const { accountingSettings, saveAccountingSettings } = useClothingWholesale();

  const [basePrice, setBasePrice] = useState(String(accountingSettings.cPackagePriceBeforeGst));
  const [stockCost, setStockCost] = useState(String(accountingSettings.productStockCostAllocation));
  const [poolAlloc, setPoolAlloc] = useState(String(accountingSettings.commissionPoolAllocation));
  const [profitAlloc, setProfitAlloc] = useState(String(accountingSettings.companyProfitAllocation));
  const [gstPercent, setGstPercent] = useState(String(accountingSettings.gstPercent));
  const [rapidMoney, setRapidMoney] = useState(String(accountingSettings.rapidMoneyAmount));
  const [govDeduction, setGovDeduction] = useState(String(accountingSettings.govDeductionPercent));
  const [maxDirect, setMaxDirect] = useState(String(accountingSettings.matrixMaxDirectPositions));
  const [passUpMissing, setPassUpMissing] = useState(accountingSettings.passUpMissingLevelsToUpperEligible);
  const [passUpBeyondRoot, setPassUpBeyondRoot] = useState(
    accountingSettings.passUpUnreachedBeyondRootToTopEligible
  );
  const [rates, setRates] = useState<MatrixLevelRateConfig[]>(accountingSettings.matrixLevelRates);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setBasePrice(String(accountingSettings.cPackagePriceBeforeGst));
    setStockCost(String(accountingSettings.productStockCostAllocation));
    setPoolAlloc(String(accountingSettings.commissionPoolAllocation));
    setProfitAlloc(String(accountingSettings.companyProfitAllocation));
    setGstPercent(String(accountingSettings.gstPercent));
    setRapidMoney(String(accountingSettings.rapidMoneyAmount));
    setGovDeduction(String(accountingSettings.govDeductionPercent));
    setMaxDirect(String(accountingSettings.matrixMaxDirectPositions));
    setPassUpMissing(accountingSettings.passUpMissingLevelsToUpperEligible);
    setPassUpBeyondRoot(accountingSettings.passUpUnreachedBeyondRootToTopEligible);
    setRates(accountingSettings.matrixLevelRates);
  }, [accountingSettings]);

  const activeMatrixTotal = rates.reduce((s, r) => s + (r.isActive ? Number(r.amount) || 0 : 0), 0);
  const matrixBudget = Math.max(0, (Number(poolAlloc) || 0) - (Number(rapidMoney) || 0));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsSaving(true);
    const res = await saveAccountingSettings(
      {
        cPackagePriceBeforeGst: Number(basePrice),
        productStockCostAllocation: Number(stockCost),
        commissionPoolAllocation: Number(poolAlloc),
        companyProfitAllocation: Number(profitAlloc),
        gstPercent: Number(gstPercent),
        rapidMoneyAmount: Number(rapidMoney),
        govDeductionPercent: Number(govDeduction),
        matrixMaxDirectPositions: Number(maxDirect),
        passUpMissingLevelsToUpperEligible: passUpMissing,
        passUpUnreachedBeyondRootToTopEligible: passUpBeyondRoot,
        matrixLevelRates: rates,
      },
      'Admin'
    );
    setIsSaving(false);
    if (res.success) {
      setFeedback({ type: 'success', text: 'Accounting settings saved to IndexedDB successfully.' });
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to save accounting settings.' });
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-5">
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
        <div>
          <h2 className="text-lg font-bold text-[#143f2c] flex items-center gap-2">
            <Sliders className="w-5 h-5 text-[#143f2c]" />
            <span>Accounting Rules & Matrix Configuration</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            All rates are persisted in IndexedDB (<span className="font-mono">accountingSettings</span>) and automatically synchronized as a versioned snapshot into the Commission Engine and Main Matrix Tree width (single source of truth).
          </p>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">C Package Base Price (₹)</label>
            <input
              type="number"
              value={basePrice}
              onChange={(e) => setBasePrice(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Product / Stock Cost (₹)</label>
            <input
              type="number"
              value={stockCost}
              onChange={(e) => setStockCost(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Commission Pool (₹)</label>
            <input
              type="number"
              value={poolAlloc}
              onChange={(e) => setPoolAlloc(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Company Profit Allocation (₹)</label>
            <input
              type="number"
              value={profitAlloc}
              onChange={(e) => setProfitAlloc(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">GST % (Separate)</label>
            <input
              type="number"
              step="0.01"
              value={gstPercent}
              onChange={(e) => setGstPercent(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Rapid Money Amount (₹, 0% tax)</label>
            <input
              type="number"
              value={rapidMoney}
              onChange={(e) => setRapidMoney(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Government Deduction % (Matrix)</label>
            <input
              type="number"
              step="0.01"
              value={govDeduction}
              onChange={(e) => setGovDeduction(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Matrix Direct Positions</label>
            <input
              type="number"
              min="1"
              max="10"
              value={maxDirect}
              onChange={(e) => setMaxDirect(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-4 pt-2 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={passUpMissing}
              onChange={(e) => setPassUpMissing(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Pass missing/ineligible level commissions upward to upper eligible member</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={passUpBeyondRoot}
              onChange={(e) => setPassUpBeyondRoot(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Pass unreached levels beyond root depth up to topmost eligible member</span>
          </label>
        </div>
      </div>

      {/* Configurable Level 1-8 Commission Schedule */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#143f2c]">Configurable Matrix Level 1–8 Commission Rates (₹)</h3>
            <p className="text-xs text-slate-500">
              Active Matrix Total: <span className="font-mono font-bold text-[#143f2c]">{formatInr(activeMatrixTotal)}</span>{' '}
              / Available Matrix Pool per Package: <span className="font-mono font-bold text-emerald-700">{formatInr(matrixBudget)}</span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {rates.map((r, idx) => (
            <div key={r.level} className="p-3 rounded-xl bg-slate-50 border border-[#d8d1c2] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#143f2c]">Level {r.level}</span>
                <label className="flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={r.isActive}
                    onChange={(e) => {
                      const next = [...rates];
                      next[idx] = { ...r, isActive: e.target.checked };
                      setRates(next);
                    }}
                  />
                  <span>Active</span>
                </label>
              </div>
              <input
                type="number"
                min="0"
                step="1"
                value={r.amount}
                onChange={(e) => {
                  const next = [...rates];
                  next[idx] = { ...r, amount: Math.max(0, Number(e.target.value) || 0) };
                  setRates(next);
                }}
                className="w-full px-3 py-1.5 bg-white border border-[#d8d1c2] rounded-lg font-mono"
              />
            </div>
          ))}
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={isSaving}
            className="min-h-[40px] px-5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer"
          >
            {isSaving ? 'Saving Rules...' : 'Save Accounting Settings'}
          </button>
        </div>
      </div>
    </form>
  );
};
