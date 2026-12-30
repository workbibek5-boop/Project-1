/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Clickable Individual Member Financial Statement
 *
 * Every amount is clickable/expandable to reveal full immutable provenance:
 *   - Source transaction, Formula, Input values, Calculation Batch ID,
 *     Timestamp, Rule/Config version, Actor/Source, and Ledger reference.
 */

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Filter,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatInrFromPaise } from '../../utils/elevaAuthoritativeEngine';
import {
  filterStatementLines,
  type IndividualMemberStatement,
  type LedgerEntryStatus,
  type LedgerTxType,
  type ProvenanceLineItem,
} from '../../utils/elevaCalculationPipeline';

interface IndividualIncomeStatementModalProps {
  statement: IndividualMemberStatement;
  batchCode: string;
  isTestSimulation?: boolean;
  onClose: () => void;
}

const TX_TYPE_OPTIONS: Array<{ value: '' | LedgerTxType; label: string }> = [
  { value: '', label: 'All Types' },
  { value: 'level_income', label: 'Matrix Level Income' },
  { value: 'senior_override_credit', label: 'Senior S Override (+)' },
  { value: 'senior_override_deduction', label: 'Senior S Deduction (-)' },
  { value: 'company_pool', label: 'Company Pool (Inactive S. Senior)' },
  { value: 'company_reserve', label: 'Company Reserve' },
  { value: 'tds_deduction', label: 'TDS Deduction' },
  { value: 'actual_payment', label: 'Actual Payment' },
  { value: 'reversal', label: 'Reversal' },
];

const STATUS_OPTIONS: Array<{ value: '' | LedgerEntryStatus; label: string }> = [
  { value: '', label: 'All Statuses' },
  { value: 'LOCKED_MISSING_CONFIG', label: 'Locked (Missing Config)' },
  { value: 'PENDING', label: 'Pending Approval' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'PAID', label: 'Paid' },
  { value: 'RESERVED', label: 'Company Reserve' },
  { value: 'REJECTED', label: 'Rejected' },
];

function badgeClass(status: LedgerEntryStatus): string {
  switch (status) {
    case 'PAID':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'APPROVED':
      return 'bg-teal-100 text-teal-800 border-teal-200';
    case 'PENDING':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'RESERVED':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    case 'LOCKED_MISSING_CONFIG':
      return 'bg-orange-100 text-orange-800 border-orange-200';
    case 'REJECTED':
    case 'REVERSED':
      return 'bg-red-100 text-red-800 border-red-200';
    default:
      return 'bg-stone-100 text-stone-700 border-stone-200';
  }
}

export const IndividualIncomeStatementModal: React.FC<IndividualIncomeStatementModalProps> = ({
  statement,
  batchCode,
  isTestSimulation = true,
  onClose,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [levelFilter, setLevelFilter] = useState<number | ''>('');
  const [txTypeFilter, setTxTypeFilter] = useState<LedgerTxType | ''>('');
  const [statusFilter, setStatusFilter] = useState<LedgerEntryStatus | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const filteredLines = useMemo<ProvenanceLineItem[]>(
    () =>
      filterStatementLines(statement.lines, {
        level: levelFilter,
        txType: txTypeFilter,
        status: statusFilter,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      }),
    [statement.lines, levelFilter, txTypeFilter, statusFilter, dateFrom, dateTo]
  );

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify({ batchCode, isTestSimulation, statement }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `statement-${statement.userNumber}-${batchCode}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const header = [
      'LineID',
      'LedgerRef',
      'Type',
      'Level',
      'Status',
      'OriginalINR',
      'SignedINR',
      'Formula',
      'SourceTxID',
      'BatchID',
      'RuleVersion',
      'Actor',
      'Timestamp',
    ];
    const rows = filteredLines.map((l) => [
      l.lineId,
      l.ledgerReference,
      l.txType,
      l.level ?? '',
      l.status,
      (l.originalAmountPaise / 100).toFixed(2),
      (l.signedAmountPaise / 100).toFixed(2),
      `"${l.formula.replace(/"/g, '""')}"`,
      l.sourceTransactionId,
      l.calculationBatchId,
      l.ruleConfigVersion,
      l.actorOrSource,
      l.timestamp,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `statement-${statement.userNumber}-${batchCode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const summaryItems: Array<{ label: string; value: string; accent?: string }> = [
    { label: 'Personal BV', value: formatInrFromPaise(statement.personalBvPaise) },
    { label: 'Team BV (Month)', value: formatInrFromPaise(statement.teamBvPaise) },
    { label: 'Monthly Combined BV', value: formatInrFromPaise(statement.monthlyBvPaise) },
    { label: 'Rolling 3-Month BV', value: formatInrFromPaise(statement.rolling3MonthBvPaise) },
    { label: 'Gross Generated', value: formatInrFromPaise(statement.grossGeneratedIncomePaise) },
    { label: 'Senior S Override (+)', value: formatInrFromPaise(statement.seniorOverrideReceivedPaise), accent: 'text-emerald-700' },
    { label: 'Senior S Deducted (−)', value: formatInrFromPaise(statement.seniorOverrideDeductedPaise), accent: 'text-amber-800' },
    { label: 'Company Pool (−)', value: formatInrFromPaise(statement.companyPoolDeductedPaise), accent: 'text-indigo-800' },
    { label: 'Company Reserve', value: formatInrFromPaise(statement.companyReservePaise), accent: 'text-slate-700' },
    { label: 'TDS / Deductions', value: formatInrFromPaise(statement.tdsDeductionsPaise), accent: 'text-red-700' },
    { label: 'Pending Income', value: formatInrFromPaise(statement.pendingIncomePaise) },
    { label: 'Approved Income', value: formatInrFromPaise(statement.approvedIncomePaise) },
    { label: 'Wallet Balance', value: formatInrFromPaise(statement.walletBalancePaise) },
    { label: 'Token Balance', value: formatInrFromPaise(statement.tokenBalancePaise) },
    { label: 'Withdrawal Requests', value: formatInrFromPaise(statement.withdrawalRequestsPaise) },
    { label: 'Actual Payments', value: formatInrFromPaise(statement.actualPaymentsPaise), accent: 'text-emerald-800' },
    { label: 'Reversals / Adj.', value: formatInrFromPaise(statement.reversalsAndAdjustmentsPaise) },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#d8d1c2] bg-[#faf8f3] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#d8d1c2] bg-white px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold text-[#143f2c]">
                Individual Income Statement — {statement.userNumber}
              </h3>
              {isTestSimulation && (
                <span className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold uppercase text-amber-900">
                  [TEST SIMULATION — NO REAL PAYMENT]
                </span>
              )}
              {statement.reconciled && (
                <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Reconciled
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-[#26364A]">
              <span className="font-semibold">{statement.fullName}</span> · Package{' '}
              <span className="font-semibold">{statement.packageCode}</span> ({statement.packageEligibilityLabel}) · Rank{' '}
              <span className="font-semibold">{statement.rankLabel}</span> · Batch{' '}
              <span className="font-mono text-xs">{batchCode}</span>
            </p>
            <p className="mt-0.5 text-xs text-stone-600">
              Sponsor: {statement.sponsorLabel} | Matrix Parent (4×6, L1–L6): {statement.placementParentLabel}
              {statement.treeLineHeadCode ? ` | Tree-Line Head: ${statement.treeLineHeadCode}` : ''} | GPG:{' '}
              {statement.gpgQualified
                ? `QUALIFIED (${statement.activeGpgType.toUpperCase()} — max ${statement.shirtEntitlementQty} PC Shirt + ${statement.pantEntitlementQty} PC Pant)`
                : 'NOT QUALIFIED (payable income -> 100% Company Reserve)'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d8d1c2] bg-white px-3 py-1.5 text-xs font-semibold text-[#143f2c] hover:bg-[#efebe0]"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d8d1c2] bg-white px-3 py-1.5 text-xs font-semibold text-[#143f2c] hover:bg-[#efebe0]"
            >
              <Download className="h-3.5 w-3.5" />
              JSON
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close statement"
              className="rounded-lg border border-[#d8d1c2] bg-white p-1.5 text-stone-600 hover:bg-stone-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Summary Grid */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-4">
            {summaryItems.map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-[#e3ddd0] bg-white px-3.5 py-2.5"
              >
                <div className="text-[11px] font-medium uppercase tracking-wide text-stone-500">
                  {item.label}
                </div>
                <div className={`mt-1 text-sm font-bold ${item.accent || 'text-stone-900'}`}>
                  {item.value}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[#143f2c]/20 bg-[#143f2c] px-5 py-3 text-white">
            <div className="flex items-center gap-2 text-sm font-medium">
              <ShieldCheck className="h-4 w-4" />
              Final Net Payable Amount (Before Actual Payment Release)
            </div>
            <div className="text-lg font-bold">
              {formatInrFromPaise(statement.finalNetPayablePaise)}
            </div>
          </div>

          {/* Filters */}
          <div className="rounded-xl border border-[#d8d1c2] bg-white p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#143f2c]">
              <Filter className="h-3.5 w-3.5" />
              Filter Ledger Entries (Click Any Row for Full Provenance)
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value ? Number(e.target.value) : '')}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              >
                <option value="">All Levels</option>
                {[1, 2, 3, 4, 5, 6].map((lv) => (
                  <option key={lv} value={lv}>
                    Level {lv}
                  </option>
                ))}
              </select>
              <select
                value={txTypeFilter}
                onChange={(e) => setTxTypeFilter(e.target.value as LedgerTxType | '')}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              >
                {TX_TYPE_OPTIONS.map((o) => (
                  <option key={o.value || 'all'} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as LedgerEntryStatus | '')}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              >
                {STATUS_OPTIONS.map((o) => (
                  <option key={o.value || 'all'} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          {/* Clickable Ledger Rows */}
          <div className="overflow-hidden rounded-xl border border-[#d8d1c2] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#d8d1c2] bg-[#efebe0] uppercase text-stone-600">
                  <tr>
                    <th className="px-3 py-2.5"></th>
                    <th className="px-3 py-2.5">Ledger Ref</th>
                    <th className="px-3 py-2.5">Type</th>
                    <th className="px-3 py-2.5">Level</th>
                    <th className="px-3 py-2.5">Formula</th>
                    <th className="px-3 py-2.5 text-right">Amount</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredLines.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-stone-500">
                        No ledger lines match the current filters for this member.
                      </td>
                    </tr>
                  ) : (
                    filteredLines.map((line) => {
                      const isOpen = expandedId === line.lineId;
                      return (
                        <React.Fragment key={line.lineId}>
                          <tr
                            onClick={() => setExpandedId(isOpen ? null : line.lineId)}
                            className="cursor-pointer transition-colors hover:bg-[#faf8f3]"
                          >
                            <td className="px-3 py-2.5 text-stone-500">
                              {isOpen ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </td>
                            <td className="px-3 py-2.5 font-mono font-semibold text-[#143f2c]">
                              {line.ledgerReference}
                            </td>
                            <td className="px-3 py-2.5 capitalize">
                              {line.txType.replace(/_/g, ' ')}
                            </td>
                            <td className="px-3 py-2.5">
                              {line.level ? `L${line.level}` : '—'}
                            </td>
                            <td className="max-w-xs truncate px-3 py-2.5 text-stone-700">
                              {line.formula}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-bold ${
                                line.signedAmountPaise < 0 ? 'text-red-700' : 'text-stone-900'
                              }`}
                            >
                              {formatInrFromPaise(line.signedAmountPaise)}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeClass(line.status)}`}
                              >
                                {line.status.replace(/_/g, ' ')}
                              </span>
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className="bg-[#faf8f3]">
                              <td colSpan={7} className="px-6 py-4">
                                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                                  <div>
                                    <span className="font-semibold text-stone-500">Source Transaction:</span>{' '}
                                    <span className="font-mono text-stone-900">{line.sourceTransactionId}</span>
                                  </div>
                                  <div>
                                    <span className="font-semibold text-stone-500">Calculation Batch ID:</span>{' '}
                                    <span className="font-mono text-stone-900">{line.calculationBatchId}</span>
                                  </div>
                                  <div>
                                    <span className="font-semibold text-stone-500">Rule / Config Version:</span>{' '}
                                    <span className="font-mono text-stone-900">{line.ruleConfigVersion}</span>
                                  </div>
                                  <div>
                                    <span className="font-semibold text-stone-500">Actor / Source:</span>{' '}
                                    <span className="text-stone-900">{line.actorOrSource}</span>
                                  </div>
                                  <div>
                                    <span className="font-semibold text-stone-500">Timestamp:</span>{' '}
                                    <span className="font-mono text-stone-900">{line.timestamp}</span>
                                  </div>
                                  <div>
                                    <span className="font-semibold text-stone-500">Idempotency Key:</span>{' '}
                                    <span className="font-mono text-stone-900">{line.idempotencyKey}</span>
                                  </div>
                                  <div className="sm:col-span-3">
                                    <span className="font-semibold text-stone-500">Exact Formula:</span>{' '}
                                    <span className="font-medium text-[#143f2c]">{line.formula}</span>
                                  </div>
                                  <div className="sm:col-span-3">
                                    <span className="font-semibold text-stone-500">Inputs JSON:</span>{' '}
                                    <span className="font-mono text-[11px] text-stone-800">
                                      {JSON.stringify(line.inputs)}
                                    </span>
                                  </div>
                                  <div className="sm:col-span-3 text-stone-600">
                                    <span className="font-semibold text-stone-500">Audit Note:</span> {line.notes}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
