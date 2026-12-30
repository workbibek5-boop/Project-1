/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import { previewCommissionConfig, roundMoney } from '../../../db/indexedDb';
import { Pagination } from '../../common/Pagination';
import {
  CommissionRuleConfig,
  CommissionRuleItem,
  CommissionCalculationMethod,
  CommissionCalculationBase,
  CommissionRuleCategory,
} from '../../../types';
import {
  Sliders,
  History,
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Plus,
  GitBranch,
  Layers,
  ShieldCheck,
  Coins,
  Calculator,
  Calendar,
  Trash2,
  Clock,
  Settings2,
} from 'lucide-react';
import { UnifiedBusinessRulesPanel } from './UnifiedBusinessRulesPanel';

export type CommissionEngineSubView = 'config' | 'unified_rules' | 'history' | 'ledgers';

interface CommissionEngineWorkspaceProps {
  initialSubView?: CommissionEngineSubView;
}

const formatInr = (val: number) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

const BASE_LABELS: Record<CommissionCalculationBase, string> = {
  package_price_before_gst: 'Package Base (Pre-GST)',
  commission_pool: 'Commission Pool',
  gross_sale: 'Gross Sale (Incl. GST)',
  custom_base: 'Custom Base Amount',
};

export const CommissionEngineWorkspace: React.FC<CommissionEngineWorkspaceProps> = ({
  initialSubView = 'config',
}) => {
  const {
    commissionRuleConfig,
    commissionConfigHistory,
    accountingCommissions,
    packageAllocations,
    matrixTrees,
    matrixPlacements,
    saveCommissionRuleConfig,
    distributeMatrixCommission,
  } = useClothingWholesale();

  const [subView, setSubView] = useState<CommissionEngineSubView>(initialSubView);
  const [draft, setDraft] = useState<CommissionRuleConfig>(() => commissionRuleConfig);
  const [effectiveDate, setEffectiveDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [changeReason, setChangeReason] = useState<string>('');
  const [ackPoolOverflow, setAckPoolOverflow] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Selected tree for Matrix distribution from Ledger tab
  const [distTreeId, setDistTreeId] = useState<string>('main');
  const [distDateOverride, setDistDateOverride] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [distributingId, setDistributingId] = useState<string | null>(null);
  const [histPage, setHistPage] = useState(1);
  const [histPageSize, setHistPageSize] = useState(15);
  const [undistPage, setUndistPage] = useState(1);
  const [undistPageSize, setUndistPageSize] = useState(15);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(20);

  // Add custom level/rule inline form
  const [showAddRuleForm, setShowAddRuleForm] = useState(false);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleCategory, setNewRuleCategory] = useState<CommissionRuleCategory>('level');
  const [newRuleLevel, setNewRuleLevel] = useState<number>(9);
  const [newRuleMethod, setNewRuleMethod] = useState<CommissionCalculationMethod>('percentage');
  const [newRuleBase, setNewRuleBase] = useState<CommissionCalculationBase>('package_price_before_gst');

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  useEffect(() => {
    setDraft(commissionRuleConfig);
    setAckPoolOverflow(false);
  }, [commissionRuleConfig]);

  const preview = useMemo(() => previewCommissionConfig(draft), [draft]);

  const todayStr = new Date().toISOString().slice(0, 10);

  const nextVersionNumber = useMemo(() => {
    const maxHist = commissionConfigHistory.reduce((m, h) => Math.max(m, h.version || 0), 0);
    return Math.max(commissionRuleConfig.version || 1, maxHist) + 1;
  }, [commissionRuleConfig.version, commissionConfigHistory]);

  const scheduledFutureConfigs = useMemo(() => {
    const byVer = new Map<number, { version: number; effectiveDate: string; reason: string; changedBy: string; changedAt: string }>();
    for (const h of commissionConfigHistory) {
      if (h.effectiveDate > todayStr && h.snapshotConfig && !byVer.has(h.version)) {
        byVer.set(h.version, {
          version: h.version,
          effectiveDate: h.effectiveDate,
          reason: h.reason,
          changedBy: h.changedBy,
          changedAt: h.changedAt,
        });
      }
    }
    return Array.from(byVer.values()).sort((a, b) =>
      a.effectiveDate !== b.effectiveDate
        ? a.effectiveDate.localeCompare(b.effectiveDate)
        : a.version - b.version
    );
  }, [commissionConfigHistory, todayStr]);

  const activeTreeConfig = useMemo(
    () => matrixTrees.find((t) => t.id === distTreeId) || matrixTrees[0],
    [matrixTrees, distTreeId]
  );

  const handleDeleteRule = (ruleId: string) => {
    setDraft((prev) => ({
      ...prev,
      rules: prev.rules.filter((r) => r.id !== ruleId),
    }));
  };

  const handleRulePatch = (ruleId: string, patch: Partial<CommissionRuleItem>) => {
    setDraft((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => {
        if (r.id !== ruleId) return r;
        const next = { ...r, ...patch };
        if (patch.calculationMethod === 'percentage' && !next.allowCombinedMode) {
          next.fixedAmount = 0;
        } else if (patch.calculationMethod === 'fixed_amount' && !next.allowCombinedMode) {
          next.percentage = 0;
        }
        return next;
      }),
    }));
  };

  const handleGlobalRapidSync = (amount: number) => {
    const val = Math.max(0, Number(amount) || 0);
    setDraft((prev) => ({
      ...prev,
      rapidMoneyAmount: val,
      rules: prev.rules.map((r) =>
        r.category === 'rapid_money'
          ? {
              ...r,
              calculationMethod: 'fixed_amount',
              fixedAmount: val,
              percentage: r.allowCombinedMode ? r.percentage : 0,
            }
          : r
      ),
    }));
  };

  const handleGpgSync = (
    method: CommissionCalculationMethod,
    pct: number,
    fixed: number
  ) => {
    setDraft((prev) => ({
      ...prev,
      gpgMethod: method,
      gpgPercentage: method === 'percentage' ? pct : 0,
      gpgFixedAmount: method === 'fixed_amount' ? fixed : 0,
      rules: prev.rules.map((r) =>
        r.category === 'gpg'
          ? {
              ...r,
              calculationMethod: method,
              percentage: method === 'percentage' ? pct : 0,
              fixedAmount: method === 'fixed_amount' ? fixed : 0,
              isEnabled: (method === 'percentage' ? pct : fixed) > 0 || r.isEnabled,
            }
          : r
      ),
    }));
  };

  const handleSyncLevelsToTreeDepth = () => {
    const targetDepth = Math.max(1, Math.min(20, activeTreeConfig?.maxDepth || 8));
    setDraft((prev) => {
      const existingLevels = new Set(
        prev.rules.filter((r) => r.category === 'level' && r.level).map((r) => r.level as number)
      );
      const added: CommissionRuleItem[] = [];
      for (let lvl = 1; lvl <= targetDepth; lvl++) {
        if (!existingLevels.has(lvl)) {
          added.push({
            id: `rule-lvl-${lvl}-${Date.now()}`,
            code: `LVL_${lvl}`,
            name: `Level ${lvl} Matrix Commission`,
            category: 'level',
            level: lvl,
            calculationMethod: 'fixed_amount',
            percentage: 0,
            fixedAmount: 0,
            calculationBase: 'package_price_before_gst',
            effectiveDate,
            isEnabled: true,
          });
        }
      }
      if (added.length === 0) return prev;
      return { ...prev, rules: [...prev.rules, ...added] };
    });
    setFeedback({
      type: 'success',
      text: `Level rules synchronized up to Tree Max Depth (${targetDepth} levels).`,
    });
  };

  const handleAddCustomRule = () => {
    const name = newRuleName.trim() || `Custom ${newRuleCategory.toUpperCase()} Rule`;
    const code =
      newRuleCategory === 'level'
        ? `LVL_${newRuleLevel}`
        : `${newRuleCategory.toUpperCase()}_${Date.now().toString().slice(-4)}`;
    const item: CommissionRuleItem = {
      id: `rule-custom-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      code,
      name,
      category: newRuleCategory,
      level: newRuleCategory === 'level' ? Math.max(1, newRuleLevel) : undefined,
      calculationMethod: newRuleMethod,
      percentage: 0,
      fixedAmount: 0,
      calculationBase: newRuleBase,
      effectiveDate,
      isEnabled: true,
    };
    setDraft((prev) => ({ ...prev, rules: [...prev.rules, item] }));
    setNewRuleName('');
    setShowAddRuleForm(false);
  };

  const handleSaveConfig = async () => {
    setFeedback(null);
    if (!changeReason.trim()) {
      setFeedback({
        type: 'error',
        text: 'Enter an audit reason for this commission configuration version before saving.',
      });
      return;
    }
    setSaving(true);
    try {
      const { id: _id, version: _ver, updatedAt: _u, updatedBy: _ub, ...payload } = draft;
      const res = await saveCommissionRuleConfig({
        config: {
          ...payload,
          effectiveDate,
          changeReason: changeReason.trim(),
        },
        effectiveDate,
        reason: changeReason.trim(),
        actor: 'Admin',
        acknowledgePoolOverflow: ackPoolOverflow,
      });

      if (!res.success) {
        setFeedback({ type: 'error', text: res.error || 'Failed to save commission rules.' });
      } else {
        setChangeReason('');
        setAckPoolOverflow(false);
        const isFuture = effectiveDate > todayStr;
        setFeedback({
          type: 'success',
          text: isFuture
            ? `Scheduled future Commission Rule v${res.config?.version} for ${effectiveDate}. Today's active rules (v${commissionRuleConfig.version}) remain unchanged until ${effectiveDate}.`
            : `Saved & activated Commission Configuration v${res.config?.version} (Effective ${effectiveDate}). Historical commission records remain untouched.`,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDistribute = async (allocationId: string) => {
    setFeedback(null);
    setDistributingId(allocationId);
    try {
      const res = await distributeMatrixCommission(allocationId, 'Admin', {
        treeId: distTreeId,
        transactionDate: distDateOverride,
      });
      if (!res.success) {
        setFeedback({ type: 'error', text: res.error || 'Commission distribution failed.' });
      } else {
        setFeedback({
          type: 'success',
          text: `Distributed ${res.commissions?.length || 0} commission ledger entries under active tree "${activeTreeConfig?.treeName || distTreeId}" using rule effective ${distDateOverride}.`,
        });
      }
    } finally {
      setDistributingId(null);
    }
  };

  const undistributedAllocations = useMemo(
    () => packageAllocations.filter((a) => !a.matrixDistributed),
    [packageAllocations]
  );

  const sortedRules = useMemo(() => {
    const orderWeight = (r: CommissionRuleItem) => {
      if (r.category === 'rapid_money') return 1;
      if (r.category === 'gpg') return 2;
      if (r.category === 'level') return 10 + (r.level || 0);
      if (r.category === 'package') return 50;
      if (r.category === 'rank') return 60;
      if (r.category === 'branch') return 70;
      return 80;
    };
    return [...draft.rules].sort((a, b) => orderWeight(a) - orderWeight(b));
  }, [draft.rules]);

  return (
    <div className="space-y-4">
      {/* Header & Sub-Navigation */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-[#143f2c]">
              Configurable Commission Engine
            </h2>
            <span className="px-2 py-0.5 rounded bg-[#efebe0] text-[#143f2c] font-mono text-[11px] font-bold">
              v{commissionRuleConfig.version}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure percentage or fixed rupee rules, GPG, Rapid Money, collapse & branch rules with live pool preview and versioned history.
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-[#efebe0] p-1 rounded-xl border border-[#d8d1c2] overflow-x-auto">
          {[
            { id: 'config' as const, label: 'Commission Configuration', icon: Sliders },
            { id: 'unified_rules' as const, label: 'F/B/C & Release Rules', icon: Settings2 },
            { id: 'history' as const, label: `Config History (${commissionConfigHistory.length})`, icon: History },
            { id: 'ledgers' as const, label: `Commission Ledgers (${accountingCommissions.length})`, icon: BookOpen },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubView(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#143f2c] text-white shadow-2xs'
                    : 'text-[#26364A] hover:bg-white hover:text-[#143f2c]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: COMMISSION CONFIGURATION + LIVE PREVIEW */}
      {subView === 'config' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left 8 Cols: Rules Editor */}
          <div className="xl:col-span-8 space-y-4">
            {/* Global Base, Pool & Policy Controls */}
            <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d8d1c2] pb-3">
                <div className="flex items-center gap-2">
                  <Coins className="w-4 h-4 text-[#143f2c]" />
                  <h3 className="text-sm font-bold text-[#143f2c]">
                    Global Pool, GPG & Deduction Parameters
                  </h3>
                </div>
                <span className="text-[11px] text-slate-500">
                  Last saved by {commissionRuleConfig.updatedBy} · Effective {commissionRuleConfig.effectiveDate}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-[#26364A] mb-1">
                    Package Base (Pre-GST ₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={draft.packageBaseAmount}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, packageBaseAmount: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono text-xs bg-white focus:outline-none focus:border-[#c6a87b]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#26364A] mb-1">
                    Commission Pool (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={draft.commissionPoolAmount}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, commissionPoolAmount: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono text-xs bg-white focus:outline-none focus:border-[#c6a87b]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#26364A] mb-1">
                    Rapid Money Amount (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={draft.rapidMoneyAmount}
                    onChange={(e) => handleGlobalRapidSync(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono text-xs bg-white focus:outline-none focus:border-[#c6a87b]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#26364A] mb-1">
                    Gov Deduction (%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={100}
                    value={draft.govDeductionPercent}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, govDeductionPercent: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono text-xs bg-white focus:outline-none focus:border-[#c6a87b]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-1">
                <div>
                  <label className="block font-semibold text-[#26364A] mb-1">
                    GPG Method
                  </label>
                  <select
                    value={draft.gpgMethod}
                    onChange={(e) =>
                      handleGpgSync(
                        e.target.value as CommissionCalculationMethod,
                        draft.gpgPercentage,
                        draft.gpgFixedAmount
                      )
                    }
                    className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl text-xs bg-white"
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed_amount">Fixed Amount (₹)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#26364A] mb-1">
                    {draft.gpgMethod === 'percentage' ? 'GPG Rate (%)' : 'GPG Fixed (₹)'}
                  </label>
                  {draft.gpgMethod === 'percentage' ? (
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={100}
                      value={draft.gpgPercentage}
                      onChange={(e) =>
                        handleGpgSync('percentage', Number(e.target.value) || 0, 0)
                      }
                      className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono text-xs bg-white"
                    />
                  ) : (
                    <input
                      type="number"
                      min={0}
                      value={draft.gpgFixedAmount}
                      onChange={(e) =>
                        handleGpgSync('fixed_amount', 0, Number(e.target.value) || 0)
                      }
                      className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono text-xs bg-white"
                    />
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-[#26364A] mb-1">
                    Expense Deduction (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={draft.expenseDeductionPercent}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, expenseDeductionPercent: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono text-xs bg-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#26364A] mb-1">
                    Branch Distribution Rule
                  </label>
                  <select
                    value={draft.branchDistributionMode}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        branchDistributionMode: e.target.value as CommissionRuleConfig['branchDistributionMode'],
                      }))
                    }
                    className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl text-xs bg-white"
                  >
                    <option value="upline_chain">Upline Placement Chain</option>
                    <option value="branch_equal_split">Branch Equal Split</option>
                    <option value="head_override">Branch Head Override</option>
                  </select>
                </div>
              </div>

              {/* Collapse / Pass-up Toggles */}
              <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#d8d1c2] text-xs">
                <label className="flex items-center gap-2 cursor-pointer text-[#26364A]">
                  <input
                    type="checkbox"
                    checked={draft.collapseMissingLevels}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, collapseMissingLevels: e.target.checked }))
                    }
                    className="rounded border-slate-300"
                  />
                  <span>Collapse / Pass-Up Missing or Ineligible Upline Levels</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer text-[#26364A]">
                  <input
                    type="checkbox"
                    checked={draft.collapseToUpperEligible}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, collapseToUpperEligible: e.target.checked }))
                    }
                    className="rounded border-slate-300"
                  />
                  <span>Pass Unreached Levels Above Root to Top Eligible Head</span>
                </label>
              </div>
            </div>

            {/* Dynamic Commission Rules Matrix Table */}
            <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#143f2c]">
                    Rule-by-Rule Commission Schedule
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Each rule uses either Percentage (%) OR Fixed Amount (₹) to prevent double payouts unless Combined Mode is explicitly enabled.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSyncLevelsToTreeDepth}
                    className="px-3 py-1.5 bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Sync Depth ({activeTreeConfig?.maxDepth || 8} Levels)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddRuleForm((s) => !s)}
                    className="px-3 py-1.5 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Rule</span>
                  </button>
                </div>
              </div>

              {showAddRuleForm && (
                <div className="p-3 bg-[#efebe0]/70 border border-[#d8d1c2] rounded-xl grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs items-end">
                  <div>
                    <label className="block font-semibold text-[#143f2c] mb-1">Category</label>
                    <select
                      value={newRuleCategory}
                      onChange={(e) => setNewRuleCategory(e.target.value as CommissionRuleCategory)}
                      className="w-full px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg bg-white"
                    >
                      <option value="level">Matrix Level</option>
                      <option value="package">Package Rule</option>
                      <option value="rank">Rank Bonus</option>
                      <option value="branch">Branch Rule</option>
                      <option value="eligibility">Eligibility Rule</option>
                    </select>
                  </div>
                  {newRuleCategory === 'level' && (
                    <div>
                      <label className="block font-semibold text-[#143f2c] mb-1">Level #</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={newRuleLevel}
                        onChange={(e) => setNewRuleLevel(Number(e.target.value) || 1)}
                        className="w-full px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg bg-white font-mono"
                      />
                    </div>
                  )}
                  <div className={newRuleCategory === 'level' ? '' : 'sm:col-span-2'}>
                    <label className="block font-semibold text-[#143f2c] mb-1">Rule Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Level 9 Bonus"
                      value={newRuleName}
                      onChange={(e) => setNewRuleName(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#143f2c] mb-1">Method</label>
                    <select
                      value={newRuleMethod}
                      onChange={(e) => setNewRuleMethod(e.target.value as CommissionCalculationMethod)}
                      className="w-full px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg bg-white"
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="fixed_amount">Fixed (₹)</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={newRuleBase}
                      onChange={(e) => setNewRuleBase(e.target.value as CommissionCalculationBase)}
                      className="w-full px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg bg-white"
                    >
                      <option value="package_price_before_gst">Package Base</option>
                      <option value="commission_pool">Pool</option>
                      <option value="gross_sale">Gross Sale</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleAddCustomRule}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg cursor-pointer shrink-0"
                    >
                      Add
                    </button>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto border border-[#d8d1c2] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#efebe0] text-[#143f2c] font-semibold">
                    <tr>
                      <th className="px-3 py-2.5">Rule</th>
                      <th className="px-3 py-2.5">Active</th>
                      <th className="px-3 py-2.5">Method</th>
                      <th className="px-3 py-2.5">Combined (%+₹)</th>
                      <th className="px-3 py-2.5">Percentage (%)</th>
                      <th className="px-3 py-2.5">Fixed Amount (₹)</th>
                      <th className="px-3 py-2.5">Calculation Base</th>
                      <th className="px-3 py-2.5 text-right">Expected Payout</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#d8d1c2]">
                    {sortedRules.map((rule) => {
                      const line = preview.lines.find((l) => l.ruleId === rule.id);
                      const isPayableInLedger = line ? line.isPayableInLedger !== false : true;
                      const isCombined = Boolean(rule.allowCombinedMode);
                      const isPctDisabled =
                        !isPayableInLedger || (!isCombined && rule.calculationMethod !== 'percentage');
                      const isFixedDisabled =
                        !isPayableInLedger || (!isCombined && rule.calculationMethod !== 'fixed_amount');
                      const isDeletable = rule.id.startsWith('rule-custom-') || (rule.category === 'level' && (rule.level || 0) > 8);

                      return (
                        <tr
                          key={rule.id}
                          className={
                            !isPayableInLedger
                              ? 'bg-amber-50/40'
                              : rule.isEnabled
                              ? 'bg-white'
                              : 'bg-slate-50/70 opacity-75'
                          }
                        >
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-[#143f2c]">{rule.name}</span>
                              {!isPayableInLedger && (
                                <span
                                  className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-bold"
                                  title={line?.unavailableReason}
                                >
                                  Unavailable in Auto-Ledger
                                </span>
                              )}
                              {isDeletable && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRule(rule.id)}
                                  className="text-slate-400 hover:text-rose-600 cursor-pointer p-0.5"
                                  title="Remove custom rule"
                                  aria-label={`Remove ${rule.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">
                              {rule.code} · {rule.category}
                            </div>
                            {!isPayableInLedger && line?.unavailableReason && (
                              <div className="text-[10px] text-amber-800 mt-0.5 max-w-xs">
                                {line.unavailableReason}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={rule.isEnabled}
                              onChange={(e) =>
                                handleRulePatch(rule.id, { isEnabled: e.target.checked })
                              }
                              aria-label={`Enable ${rule.name}`}
                              className="cursor-pointer"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <select
                              disabled={!isPayableInLedger}
                              value={rule.calculationMethod}
                              onChange={(e) =>
                                handleRulePatch(rule.id, {
                                  calculationMethod: e.target.value as CommissionCalculationMethod,
                                })
                              }
                              className="px-2 py-1 border border-[#d8d1c2] rounded-lg bg-white text-xs disabled:opacity-50"
                            >
                              <option value="percentage">Percentage (%)</option>
                              <option value="fixed_amount">Fixed (₹)</option>
                            </select>
                          </td>
                          <td className="px-3 py-2 text-center">
                            {isPayableInLedger ? (
                              <input
                                type="checkbox"
                                checked={isCombined}
                                onChange={(e) =>
                                  handleRulePatch(rule.id, { allowCombinedMode: e.target.checked })
                                }
                                aria-label={`Allow combined % and fixed for ${rule.name}`}
                                title="Allow % and ₹ Fixed simultaneously"
                                className="cursor-pointer"
                              />
                            ) : (
                              <span className="text-[10px] text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              max={100}
                              disabled={isPctDisabled}
                              value={isPctDisabled ? 0 : rule.percentage}
                              onChange={(e) =>
                                handleRulePatch(rule.id, {
                                  percentage: Number(e.target.value) || 0,
                                })
                              }
                              className={`w-24 px-2 py-1 border rounded-lg font-mono text-xs tabular-nums ${
                                isPctDisabled
                                  ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                  : 'bg-white border-[#d8d1c2] text-[#143f2c]'
                              }`}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              step="10"
                              min={0}
                              disabled={isFixedDisabled}
                              value={isFixedDisabled ? 0 : rule.fixedAmount}
                              onChange={(e) =>
                                handleRulePatch(rule.id, {
                                  fixedAmount: Number(e.target.value) || 0,
                                })
                              }
                              className={`w-28 px-2 py-1 border rounded-lg font-mono text-xs tabular-nums ${
                                isFixedDisabled
                                  ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                  : 'bg-white border-[#d8d1c2] text-[#143f2c]'
                              }`}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <select
                              disabled={!isPayableInLedger}
                              value={rule.calculationBase}
                              onChange={(e) =>
                                handleRulePatch(rule.id, {
                                  calculationBase: e.target.value as CommissionCalculationBase,
                                })
                              }
                              className="px-2 py-1 border border-[#d8d1c2] rounded-lg bg-white text-xs disabled:opacity-50"
                            >
                              <option value="package_price_before_gst">Package Base (Pre-GST)</option>
                              <option value="commission_pool">Commission Pool</option>
                              <option value="gross_sale">Gross Sale</option>
                              <option value="custom_base">Custom Base</option>
                            </select>
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-[#143f2c] tabular-nums">
                            {isPayableInLedger ? (
                              formatInr(line?.expectedAmount || 0)
                            ) : (
                              <span className="text-[11px] font-normal text-amber-700">Excluded (₹0)</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right 4 Cols: Live Commission Preview & Versioned Save */}
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
              <div className="flex items-center gap-2 border-b border-[#d8d1c2] pb-2.5">
                <Calculator className="w-4 h-4 text-[#143f2c]" />
                <h3 className="text-sm font-bold text-[#143f2c]">Live Commission Preview</h3>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2]">
                  <div className="text-[11px] text-slate-500">Package Base</div>
                  <div className="font-mono font-bold text-[#143f2c] text-sm tabular-nums mt-0.5">
                    {formatInr(preview.packageBaseAmount)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2]">
                  <div className="text-[11px] text-slate-500">Commission Pool</div>
                  <div className="font-mono font-bold text-[#143f2c] text-sm tabular-nums mt-0.5">
                    {formatInr(preview.commissionPoolAmount)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white border border-[#d8d1c2]">
                  <div className="text-[11px] text-slate-500">Total Allocated</div>
                  <div
                    className={`font-mono font-bold text-sm tabular-nums mt-0.5 ${
                      preview.exceedsPool ? 'text-rose-600' : 'text-emerald-700'
                    }`}
                  >
                    {formatInr(preview.totalAllocatedAmount)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white border border-[#d8d1c2]">
                  <div className="text-[11px] text-slate-500">Remaining Pool</div>
                  <div
                    className={`font-mono font-bold text-sm tabular-nums mt-0.5 ${
                      preview.exceedsPool ? 'text-rose-600' : 'text-[#143f2c]'
                    }`}
                  >
                    {formatInr(preview.remainingCommissionPool)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-white border border-[#d8d1c2]">
                  <div className="text-[11px] text-slate-500">Est. Matrix Gov TDS</div>
                  <div className="font-mono font-bold text-rose-700 text-sm tabular-nums mt-0.5">
                    -{formatInr(preview.govDeductionEstimate || 0)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <div className="text-[11px] text-emerald-800">Net Member Payout</div>
                  <div className="font-mono font-bold text-emerald-800 text-sm tabular-nums mt-0.5">
                    {formatInr(preview.netPayableEstimate ?? preview.totalAllocatedAmount)}
                  </div>
                </div>
              </div>

              {preview.warnings.length > 0 && !preview.exceedsPool && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 space-y-1">
                  {preview.warnings.map((w, idx) => (
                    <div key={idx} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {preview.exceedsPool && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 space-y-2">
                  <div className="flex items-start gap-2 font-semibold">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>
                      Pool Overflow Warning: Total allocated ({formatInr(preview.totalAllocatedAmount)}) exceeds Commission Pool ({formatInr(preview.commissionPoolAmount)}) by {formatInr(Math.abs(preview.remainingCommissionPool))}.
                    </span>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer text-[11px]">
                    <input
                      type="checkbox"
                      checked={ackPoolOverflow}
                      onChange={(e) => setAckPoolOverflow(e.target.checked)}
                    />
                    <span>I explicitly authorize exceeding the commission pool limit</span>
                  </label>
                </div>
              )}

              <div className="max-h-56 overflow-y-auto divide-y divide-[#d8d1c2] border border-[#d8d1c2] rounded-xl text-xs">
                {preview.lines
                  .filter((l) => l.isEnabled && l.countsAgainstPool && l.expectedAmount > 0)
                  .map((l) => (
                    <div key={l.ruleId} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#143f2c] truncate">{l.name}</div>
                        <div className="text-[10px] text-slate-500">
                          {l.allowCombinedMode
                            ? `${l.percentage}% + Fixed ${formatInr(l.fixedAmount)}`
                            : l.calculationMethod === 'percentage'
                            ? `${l.percentage}% of ${BASE_LABELS[l.calculationBase]}`
                            : `Fixed ${formatInr(l.fixedAmount)}`}
                        </div>
                      </div>
                      <div className="font-mono font-bold text-[#143f2c] tabular-nums shrink-0">
                        {formatInr(l.expectedAmount)}
                      </div>
                    </div>
                  ))}
                {preview.lines.filter((l) => l.isEnabled && l.countsAgainstPool && l.expectedAmount > 0).length === 0 && (
                  <div className="px-3 py-4 text-center text-slate-400">
                    All payable rules currently evaluate to ₹0. Enter percentage or fixed amounts to preview payouts.
                  </div>
                )}
              </div>

              {/* Effective Date & Audit Save Box */}
              <div className="pt-2 border-t border-[#d8d1c2] space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-[#26364A] mb-1 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#143f2c]" />
                    <span>Effective Date</span>
                  </label>
                  <input
                    type="date"
                    value={effectiveDate}
                    onChange={(e) => setEffectiveDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono text-xs bg-white"
                  />
                  {effectiveDate > todayStr && (
                    <div className="text-[11px] text-[#143f2c] font-medium mt-1">
                      Future date selected: this revision will be scheduled for {effectiveDate} without altering today&apos;s active rules.
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-[#26364A] mb-1">
                    Audit Reason for Change (Required)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Updated Level 1-3 payout % for Q4 plan"
                    value={changeReason}
                    onChange={(e) => setChangeReason(e.target.value)}
                    className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl text-xs bg-white"
                  />
                </div>

                <div className="p-2.5 bg-[#efebe0]/60 border border-[#d8d1c2] rounded-xl text-[11px] text-[#26364A]">
                  <strong>Immutability Guarantee:</strong> Saving creates Commission Rule v{nextVersionNumber}. Past commissions keep their original recorded version and never recalculate retroactively.
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveConfig}
                  className="w-full min-h-[42px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-50 text-white font-bold text-xs rounded-xl cursor-pointer transition-colors"
                >
                  {saving
                    ? 'Saving Version...'
                    : effectiveDate > todayStr
                    ? `Schedule Future Rules v${nextVersionNumber}`
                    : `Save Commission Rules v${nextVersionNumber}`}
                </button>
              </div>
            </div>

            {scheduledFutureConfigs.length > 0 && (
              <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-2.5 text-xs">
                <div className="flex items-center gap-2 font-bold text-[#143f2c]">
                  <Clock className="w-4 h-4 text-[#143f2c]" />
                  <span>Scheduled / Upcoming Versions ({scheduledFutureConfigs.length})</span>
                </div>
                <div className="space-y-2">
                  {scheduledFutureConfigs.map((sc) => (
                    <div
                      key={sc.version}
                      className="p-2.5 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2] space-y-0.5"
                    >
                      <div className="flex items-center justify-between font-mono font-bold text-[#143f2c]">
                        <span>v{sc.version}</span>
                        <span>Effective {sc.effectiveDate}</span>
                      </div>
                      <div className="text-[11px] text-slate-600 truncate">{sc.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: VERSIONED COMMISSION CONFIGURATION HISTORY */}
      {subView === 'history' && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#143f2c]">
                Versioned Commission Configuration Audit History
              </h3>
              <p className="text-xs text-slate-500">
                Tracks every % and ₹ rule modification, method change, effective date, actor, and full configuration snapshot.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#d8d1c2] rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#efebe0] text-[#143f2c] font-semibold">
                <tr>
                  <th className="px-3 py-2.5">Ver</th>
                  <th className="px-3 py-2.5">Effective Date</th>
                  <th className="px-3 py-2.5">Rule</th>
                  <th className="px-3 py-2.5">Method</th>
                  <th className="px-3 py-2.5">Previous &rarr; New %</th>
                  <th className="px-3 py-2.5">Previous &rarr; New ₹</th>
                  <th className="px-3 py-2.5">Changed By</th>
                  <th className="px-3 py-2.5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#d8d1c2]">
                {commissionConfigHistory
                  .slice(
                    (Math.min(histPage, Math.max(1, Math.ceil(commissionConfigHistory.length / histPageSize))) - 1) * histPageSize,
                    Math.min(histPage, Math.max(1, Math.ceil(commissionConfigHistory.length / histPageSize))) * histPageSize
                  )
                  .map((h) => (
                  <tr key={h.id} className="hover:bg-[#efebe0]/30">
                    <td className="px-3 py-2 font-mono font-bold text-[#143f2c]">v{h.version}</td>
                    <td className="px-3 py-2 font-mono text-slate-700">{h.effectiveDate}</td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[#143f2c]">{h.ruleName}</div>
                      <div className="text-[11px] font-mono text-slate-500">{h.ruleCode}</div>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">
                      {h.previousMethod} &rarr; {h.newMethod}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums">
                      {h.previousPercentage}% &rarr; <strong>{h.newPercentage}%</strong>
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums">
                      {formatInr(h.previousAmount)} &rarr; <strong>{formatInr(h.newAmount)}</strong>
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[#26364A]">{h.changedBy}</div>
                      <div className="text-[10px] text-slate-400">
                        {new Date(h.changedAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-[#26364A] max-w-xs">{h.reason}</td>
                  </tr>
                ))}
                {commissionConfigHistory.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                      No configuration revisions saved yet. Saving rules in Commission Configuration creates versioned audit records.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            currentPage={Math.min(histPage, Math.max(1, Math.ceil(commissionConfigHistory.length / histPageSize)))}
            totalItems={commissionConfigHistory.length}
            itemsPerPage={histPageSize}
            onPageChange={setHistPage}
            onItemsPerPageChange={setHistPageSize}
            pageSizeOptions={[10, 15, 25, 50]}
          />
        </div>
      )}

      {/* TAB 3: TREE-INTEGRATED COMMISSION LEDGERS */}
      {subView === 'ledgers' && (
        <div className="space-y-4">
          {/* Distribution Runner (Connects Qualifying Package Allocations to Active Matrix Tree & Versioned Rules) */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#143f2c] flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-[#143f2c]" />
                  <span>Distribute Pending Matrix Commissions via Active Tree</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Commissions are generated exclusively from verified Package Allocations using the active Matrix placement lineage and rule version matching Transaction Date.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={distTreeId}
                  onChange={(e) => setDistTreeId(e.target.value)}
                  className="px-3 py-2 border border-[#d8d1c2] rounded-xl bg-white text-xs font-semibold text-[#143f2c]"
                >
                  {matrixTrees.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.treeName} ({t.positionsPerParent}-wide · {t.maxDepth} lvls)
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={distDateOverride}
                  onChange={(e) => setDistDateOverride(e.target.value)}
                  className="px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono text-xs bg-white"
                  title="Transaction Effective Date"
                />
              </div>
            </div>

            {undistributedAllocations.length > 0 ? (
              <div className="overflow-x-auto border border-[#d8d1c2] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#efebe0] text-[#143f2c] font-semibold">
                    <tr>
                      <th className="px-3 py-2">Allocation #</th>
                      <th className="px-3 py-2">Member</th>
                      <th className="px-3 py-2">Pool Budget</th>
                      <th className="px-3 py-2">Placement in Selected Tree</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#d8d1c2]">
                    {undistributedAllocations
                      .slice(
                        (Math.min(undistPage, Math.max(1, Math.ceil(undistributedAllocations.length / undistPageSize))) - 1) * undistPageSize,
                        Math.min(undistPage, Math.max(1, Math.ceil(undistributedAllocations.length / undistPageSize))) * undistPageSize
                      )
                      .map((alloc) => {
                      const placed = matrixPlacements.find(
                        (p) => (p.treeId || 'main') === distTreeId && p.customerId === alloc.customerId
                      );
                      return (
                        <tr key={alloc.id}>
                          <td className="px-3 py-2 font-mono font-bold text-[#143f2c]">
                            {alloc.allocationNumber}
                          </td>
                          <td className="px-3 py-2">
                            <span className="font-mono font-semibold text-[#143f2c]">
                              {alloc.customerSerial}
                            </span>{' '}
                            · {alloc.customerName}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums">
                            {formatInr(alloc.commissionPoolAllocation)}
                          </td>
                          <td className="px-3 py-2">
                            {placed ? (
                              <span className="text-emerald-700 font-semibold">
                                Level {placed.depth} · {placed.branchPath || 'ROOT'}
                              </span>
                            ) : (
                              <span className="text-rose-600 font-semibold">
                                Not placed in selected tree
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              disabled={!placed || distributingId === alloc.id}
                              onClick={() => handleDistribute(alloc.id)}
                              className="px-3 py-1.5 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-40 text-white font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              {distributingId === alloc.id ? 'Distributing...' : 'Distribute Matrix Commission'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <Pagination
                  currentPage={Math.min(undistPage, Math.max(1, Math.ceil(undistributedAllocations.length / undistPageSize)))}
                  totalItems={undistributedAllocations.length}
                  itemsPerPage={undistPageSize}
                  onPageChange={setUndistPage}
                  onItemsPerPageChange={setUndistPageSize}
                  pageSizeOptions={[10, 15, 25, 50]}
                />
              </div>
            ) : (
              <div className="p-3 bg-[#efebe0]/50 border border-[#d8d1c2] rounded-xl text-xs text-slate-600 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>All qualifying Package Allocations have been processed. Record new C Packages in Accounting &rarr; Package Allocation.</span>
              </div>
            )}
          </div>

          {/* Commission Ledgers Table */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
            <h3 className="text-sm font-bold text-[#143f2c]">
              Recorded Commission Ledger Entries (Immutable Audit Snapshot)
            </h3>
            <div className="overflow-x-auto border border-[#d8d1c2] rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#efebe0] text-[#143f2c] font-semibold">
                  <tr>
                    <th className="px-3 py-2.5">Type / Level</th>
                    <th className="px-3 py-2.5">Allocation</th>
                    <th className="px-3 py-2.5">Source &rarr; Recipient</th>
                    <th className="px-3 py-2.5">Tree / Branch</th>
                    <th className="px-3 py-2.5">Rule Ver / Method</th>
                    <th className="px-3 py-2.5 text-right">Gross (₹)</th>
                    <th className="px-3 py-2.5 text-right">Gov Ded. (₹)</th>
                    <th className="px-3 py-2.5 text-right">Net Payable (₹)</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#d8d1c2]">
                  {accountingCommissions
                    .slice(
                      (Math.min(ledgerPage, Math.max(1, Math.ceil(accountingCommissions.length / ledgerPageSize))) - 1) * ledgerPageSize,
                      Math.min(ledgerPage, Math.max(1, Math.ceil(accountingCommissions.length / ledgerPageSize))) * ledgerPageSize
                    )
                    .map((c) => (
                    <tr key={c.id} className="hover:bg-[#efebe0]/25">
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#143f2c]">
                          {c.commissionType === 'rapid_money'
                            ? 'Rapid Money'
                            : `Matrix L${c.matrixLevel}`}
                        </div>
                        {c.passedUpFromLevel && (
                          <div className="text-[10px] text-amber-700">
                            Passed up from L{c.passedUpFromLevel}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono">{c.allocationNumber}</td>
                      <td className="px-3 py-2">
                        <span className="font-mono text-slate-500">{c.sourceCustomerSerial}</span> &rarr;{' '}
                        <span className="font-mono font-bold text-[#143f2c]">
                          {c.recipientCustomerSerial}
                        </span>{' '}
                        ({c.recipientCustomerName})
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                        {c.treeId || 'main'} · {c.branchPath || '—'}
                      </td>
                      <td className="px-3 py-2 text-[11px]">
                        <span className="font-mono font-semibold text-[#143f2c]">
                          v{c.ruleVersion || 1}
                        </span>{' '}
                        · {c.calculationMethod === 'percentage' ? `${c.percentageApplied}%` : 'Fixed'}
                        <div className="text-[10px] text-slate-400">
                          Eff: {c.effectiveDateApplied || c.createdAt.slice(0, 10)}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {formatInr(c.grossAmount)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-rose-600 tabular-nums">
                        {formatInr(c.govDeductionAmount)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700 tabular-nums">
                        {formatInr(c.netPayableAmount)}
                      </td>
                      <td className="px-3 py-2 capitalize">{c.settlementStatus.replace('_', ' ')}</td>
                    </tr>
                  ))}
                  {accountingCommissions.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                        No commission ledger records recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              <Pagination
                currentPage={Math.min(ledgerPage, Math.max(1, Math.ceil(accountingCommissions.length / ledgerPageSize)))}
                totalItems={accountingCommissions.length}
                itemsPerPage={ledgerPageSize}
                onPageChange={setLedgerPage}
                onItemsPerPageChange={setLedgerPageSize}
                pageSizeOptions={[10, 20, 50, 100]}
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: UNIFIED BUSINESS RULES (PACKAGES F/B/C, C RANK, BINARY L/R, GPG, TOKENS, RELEASE) */}
      {subView === 'unified_rules' && <UnifiedBusinessRulesPanel />}
    </div>
  );
};
