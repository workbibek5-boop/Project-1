/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import {
  GitFork,
  UserPlus,
  Award,
  Play,
  CheckCircle2,
  AlertCircle,
  Layers,
  RefreshCw,
} from 'lucide-react';

const formatInr = (val: number) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

export const BinaryTreeWorkbench: React.FC = () => {
  const {
    customers,
    binaryNodes,
    binaryMatchLogs,
    packageAllocations,
    businessRuleConfig,
    placeMemberInBinaryTree,
    runBinaryMatchingForPackage,
    recalculateCustomerCRank,
  } = useClothingWholesale();

  const [customerId, setCustomerId] = useState('');
  const [sponsorCustomerId, setSponsorCustomerId] = useState('');
  const [parentNodeId, setParentNodeId] = useState('');
  const [side, setSide] = useState<'ROOT' | 'L' | 'R'>(binaryNodes.length === 0 ? 'ROOT' : 'L');
  const [submittingPlace, setSubmittingPlace] = useState(false);
  const [matchingAllocId, setMatchingAllocId] = useState<string | null>(null);
  const [recalcId, setRecalcId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const unplacedCustomers = useMemo(() => {
    const placedIds = new Set(binaryNodes.map((n) => n.customerId));
    return customers.filter((c) => !c.isArchived && !placedIds.has(c.id));
  }, [customers, binaryNodes]);

  const unMatchedAllocations = useMemo(
    () => packageAllocations.filter((a) => !a.binaryMatched),
    [packageAllocations]
  );

  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const handlePlaceBinary = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!customerId) {
      setFeedback({ type: 'error', text: 'Select an unplaced customer to add to the Binary Tree.' });
      return;
    }
    if (binaryNodes.length > 0 && side !== 'ROOT' && !parentNodeId) {
      setFeedback({ type: 'error', text: 'Select a Placement Parent node for Left or Right leg placement.' });
      return;
    }
    setSubmittingPlace(true);
    try {
      const res = await placeMemberInBinaryTree({
        customerId,
        parentNodeId: binaryNodes.length === 0 || side === 'ROOT' ? null : parentNodeId,
        side: binaryNodes.length === 0 ? 'ROOT' : side,
        sponsorCustomerId: sponsorCustomerId || null,
        actor: 'Admin',
      });
      if (!res.success) {
        setFeedback({ type: 'error', text: res.error || 'Binary placement failed.' });
      } else {
        setFeedback({
          type: 'success',
          text: `Placed ${res.node?.customerSerial} on ${res.node?.side} leg at Tree Depth Level ${res.node?.depth}.`,
        });
        setCustomerId('');
      }
    } finally {
      setSubmittingPlace(false);
    }
  };

  const handleRunMatch = async (allocId: string) => {
    setFeedback(null);
    setMatchingAllocId(allocId);
    try {
      const res = await runBinaryMatchingForPackage(allocId, 'Admin');
      if (!res.success) {
        setFeedback({ type: 'error', text: res.error || 'Binary matching failed.' });
      } else {
        const count = res.matchLogs?.length || 0;
        setFeedback({
          type: 'success',
          text:
            count > 0
              ? `Executed Binary L/R Matching: ${count} ancestor pair match entry(s) credited to Pending Wallets.`
              : 'Updated Left/Right leg BV counts along upline. Additional opposing leg BV needed to trigger a pair match.',
        });
      }
    } finally {
      setMatchingAllocId(null);
    }
  };

  const handleRecalcCRank = async (custId: string) => {
    setRecalcId(custId);
    setFeedback(null);
    try {
      const res = await recalculateCustomerCRank(custId);
      setFeedback({
        type: res.achieved ? 'success' : 'error',
        text: `C Rank Evaluation: ${res.explanation}`,
      });
    } finally {
      setRecalcId(null);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Header Banner */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <GitFork className="w-4 h-4 text-[#143f2c]" />
            <h3 className="text-sm font-bold text-[#143f2c]">
              Binary Left / Right Tree & Permanent C Rank Workbench
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Ratio {businessRuleConfig.binary.pairRatioLeft}:{businessRuleConfig.binary.pairRatioRight} · Pair Bonus{' '}
            {formatInr(businessRuleConfig.binary.bonusPerPairInr)} / {formatInr(businessRuleConfig.binary.bvPerUnitInr)} BV ·{' '}
            {businessRuleConfig.binary.carryForwardUnmatched ? 'Carry-Forward Stronger Leg' : 'No Carry-Forward'} · Daily Cap{' '}
            {formatInr(businessRuleConfig.binary.dailyCapInr)}
          </p>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="px-2.5 py-1 rounded-lg bg-[#efebe0] text-[#143f2c] font-bold">
            Nodes: {binaryNodes.length}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
            Match Logs: {binaryMatchLogs.length}
          </span>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Placement Form */}
      <form
        onSubmit={handlePlaceBinary}
        className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3"
      >
        <div className="flex items-center gap-2 font-bold text-[#143f2c]">
          <UserPlus className="w-4 h-4 text-[#143f2c]" />
          <span>Place Member in Binary Left / Right Tree</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Member to Place *</label>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl bg-white"
            >
              <option value="">-- Select Member ({unplacedCustomers.length}) --</option>
              {unplacedCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.serialNumber} · {c.name} ({c.category})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Sponsor (Separate from Parent)</label>
            <select
              value={sponsorCustomerId}
              onChange={(e) => setSponsorCustomerId(e.target.value)}
              className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl bg-white"
            >
              <option value="">-- Optional Sponsor --</option>
              {customers
                .filter((c) => !c.isArchived && c.id !== customerId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.serialNumber} · {c.name} ({c.category})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Placement Parent Node</label>
            <select
              value={parentNodeId}
              disabled={binaryNodes.length === 0}
              onChange={(e) => setParentNodeId(e.target.value)}
              className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl bg-white disabled:opacity-50"
            >
              <option value="">{binaryNodes.length === 0 ? 'Root Node (First)' : '-- Select Parent --'}</option>
              {binaryNodes.map((n) => (
                <option key={n.id} value={n.customerId}>
                  {n.customerSerial} · {n.customerName} (L:{n.leftChildId ? 'Used' : 'Open'} / R:
                  {n.rightChildId ? 'Used' : 'Open'})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Target Side</label>
            <select
              value={binaryNodes.length === 0 ? 'ROOT' : side}
              disabled={binaryNodes.length === 0}
              onChange={(e) => setSide(e.target.value as 'ROOT' | 'L' | 'R')}
              className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl bg-white disabled:opacity-50"
            >
              {binaryNodes.length === 0 ? (
                <option value="ROOT">ROOT (Tree Head)</option>
              ) : (
                <>
                  <option value="L">Left Leg (L)</option>
                  <option value="R">Right Leg (R)</option>
                </>
              )}
            </select>
          </div>
          <button
            type="submit"
            disabled={submittingPlace || !customerId}
            className="min-h-[38px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-40 text-white font-bold rounded-xl cursor-pointer"
          >
            {submittingPlace ? 'Placing...' : 'Place in Binary'}
          </button>
        </div>
      </form>

      {/* Binary Nodes & Permanent C Rank Table */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-[#d8d1c2] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#143f2c]" />
            <h4 className="text-sm font-bold text-[#143f2c]">
              Binary Leg Ledger & C Rank vs Tree Depth Separation
            </h4>
          </div>
          <span className="text-[11px] text-slate-500">
            Tree Depth Level tracks structural position; Permanent C Rank tracks Option 1 / Option 2 direct sponsor qualification.
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold">
              <tr>
                <th className="px-3 py-2.5">Member</th>
                <th className="px-3 py-2.5">Side / Depth</th>
                <th className="px-3 py-2.5">Permanent C Rank</th>
                <th className="px-3 py-2.5 text-right">Left Leg (Cnt / BV / Carry)</th>
                <th className="px-3 py-2.5 text-right">Right Leg (Cnt / BV / Carry)</th>
                <th className="px-3 py-2.5 text-right">Matched BV</th>
                <th className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {binaryNodes.map((node) => {
                const cust = customerMap.get(node.customerId);
                return (
                  <tr key={node.id} className="hover:bg-[#efebe0]/40">
                    <td className="px-3 py-2.5">
                      <span className="font-mono font-bold text-[#143f2c]">{node.customerSerial}</span> ·{' '}
                      <span className="font-semibold">{node.customerName}</span>
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10px]">
                        Pkg {cust?.category || node.category}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono">
                      <span className="font-bold text-[#143f2c]">{node.side}</span> · Depth Level {node.depth}
                    </td>
                    <td className="px-3 py-2.5">
                      {cust?.cRankAchieved ? (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold inline-flex items-center gap-1">
                          <Award className="w-3 h-3" />
                          <span>Permanent C Rank ({cust.cRankOptionMatched || 'locked'})</span>
                        </span>
                      ) : (
                        <span className="text-slate-500">Not Yet C Rank</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {node.leftLegCount} | {formatInr(node.totalLeftBv)} |{' '}
                      <span className="text-[#143f2c] font-semibold">{formatInr(node.leftCarryBv)}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {node.rightLegCount} | {formatInr(node.totalRightBv)} |{' '}
                      <span className="text-[#143f2c] font-semibold">{formatInr(node.rightCarryBv)}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700 tabular-nums">
                      {formatInr(node.totalMatchedBv)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={recalcId === node.customerId}
                        onClick={() => handleRecalcCRank(node.customerId)}
                        className="px-2.5 py-1 bg-[#efebe0] hover:bg-[#143f2c] hover:text-[#efebe0] text-[#143f2c] font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Evaluate C-Rank</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
              {binaryNodes.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    No Binary Tree nodes placed yet. Use the form above to place the Tree Head (ROOT) first.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pending Binary Matching Allocations + Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-2 font-bold text-[#143f2c]">
            <Play className="w-4 h-4 text-emerald-600" />
            <span>Unmatched Package Allocations ({unMatchedAllocations.length})</span>
          </div>
          {unMatchedAllocations.length === 0 ? (
            <p className="text-slate-500">All recorded package allocations have processed Binary L/R BV matching.</p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {unMatchedAllocations.map((alloc) => (
                <div
                  key={alloc.id}
                  className="p-2.5 border border-[#d8d1c2] rounded-xl flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-mono font-bold text-[#143f2c]">
                      {alloc.allocationNumber} · Pkg {alloc.packageType}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {alloc.customerSerial} · {alloc.customerName} · BV {formatInr(alloc.binaryBvCredit || alloc.commissionPoolAllocation)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={matchingAllocId === alloc.id}
                    onClick={() => handleRunMatch(alloc.id)}
                    className="px-3 py-1.5 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-40 text-white font-semibold rounded-lg cursor-pointer shrink-0"
                  >
                    {matchingAllocId === alloc.id ? 'Matching...' : 'Run Binary Match'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="font-bold text-[#143f2c]">
            Recent Binary L/R Match Logs ({binaryMatchLogs.length})
          </div>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {binaryMatchLogs.slice(0, 20).map((log) => (
              <div key={log.id} className="p-2.5 bg-[#efebe0]/70 border border-[#d8d1c2] rounded-xl space-y-1">
                <div className="flex items-center justify-between font-semibold text-[#143f2c]">
                  <span>
                    {log.beneficiarySerial} · {log.beneficiaryName}
                  </span>
                  <span className="font-mono text-emerald-700">
                    +{formatInr(log.netBonus)} net ({log.pairsMatched} pair)
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  Trigger: {log.triggerSerial} · Matched BV {formatInr(log.matchedBv)} · Carry L:{formatInr(log.leftCarryAfter)} / R:{formatInr(log.rightCarryAfter)}
                  {log.capApplied && <span className="text-amber-700 font-bold"> · CAP APPLIED</span>}
                </div>
              </div>
            ))}
            {binaryMatchLogs.length === 0 && (
              <p className="text-slate-400">No binary pair matches generated yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
