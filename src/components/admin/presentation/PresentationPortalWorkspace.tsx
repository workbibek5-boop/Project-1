/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import { previewCommissionConfig, roundMoney, WholesaleCustomer } from '../../../db/indexedDb';
import { simulateUnifiedBusinessEngine } from '../../../utils/businessEngine';
import {
  MatrixPlacementNode,
  MatrixTreeConfig,
  PresentationVisibilitySettings,
} from '../../../types';
import {
  InteractiveMatrixTreeCanvas,
  MatrixDisplayNode,
  buildDisplayNodes,
} from '../matrix/InteractiveMatrixTreeCanvas';
import {
  Presentation,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Eye,
  Lock,
  Layers,
  GitBranch,
  UserPlus,
  Coins,
  Calculator,
  ArrowUpRight,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  Database,
} from 'lucide-react';

interface PresentationPortalWorkspaceProps {
  isAdminAuthenticated: boolean;
  onExitDemo?: () => void;
}

const formatInr = (val: number) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

// Strictly in-memory Demo / Sample Dataset (never persisted to IndexedDB)
function buildSampleDataset(): {
  treeConfig: MatrixTreeConfig;
  nodes: MatrixPlacementNode[];
  customers: WholesaleCustomer[];
} {
  const now = '2026-01-01T00:00:00.000Z';
  const treeConfig: MatrixTreeConfig = {
    id: 'sample-demo',
    treeName: 'Sample Demonstration Matrix (3-Wide)',
    matrixType: 'ternary_matrix',
    positionsPerParent: 3,
    maxDepth: 5,
    placementMode: 'manual',
    allowAutoSpillover: true,
    sponsorMustBeActive: true,
    sponsorCanDifferFromParent: true,
    branchLabelStyle: 'numeric',
    eligibleCategories: ['C'],
    requireActiveApprovedMember: true,
    headCustomerId: 'demo-head',
    createdAt: now,
    updatedAt: now,
  };

  const rawMembers: Array<{
    id: string;
    serial: string;
    name: string;
    category: 'C' | 'B';
    parentId: string | null;
    sponsorId: string | null;
    posIdx: number;
    depth: number;
    branchPath: string;
    rootBranch: string;
    status: 'active' | 'suspended';
    approval: 'approved' | 'pending';
    isEligible: boolean;
  }> = [
    {
      id: 'demo-head',
      serial: 'DEMO-C001',
      name: 'Head Distributor (Root)',
      category: 'C',
      parentId: null,
      sponsorId: null,
      posIdx: 1,
      depth: 0,
      branchPath: 'ROOT',
      rootBranch: 'Head',
      status: 'active',
      approval: 'approved',
      isEligible: true,
    },
    {
      id: 'demo-b1',
      serial: 'DEMO-C002',
      name: 'Branch 1 Leader',
      category: 'C',
      parentId: 'demo-head',
      sponsorId: 'demo-head',
      posIdx: 1,
      depth: 1,
      branchPath: 'B1',
      rootBranch: 'Branch 1',
      status: 'active',
      approval: 'approved',
      isEligible: true,
    },
    {
      id: 'demo-b2',
      serial: 'DEMO-C003',
      name: 'Branch 2 Partner (Suspended)',
      category: 'C',
      parentId: 'demo-head',
      sponsorId: 'demo-head',
      posIdx: 2,
      depth: 1,
      branchPath: 'B2',
      rootBranch: 'Branch 2',
      status: 'suspended',
      approval: 'approved',
      isEligible: false,
    },
    {
      id: 'demo-b3',
      serial: 'DEMO-C004',
      name: 'Branch 3 Leader',
      category: 'C',
      parentId: 'demo-head',
      sponsorId: 'demo-b1',
      posIdx: 3,
      depth: 1,
      branchPath: 'B3',
      rootBranch: 'Branch 3',
      status: 'active',
      approval: 'approved',
      isEligible: true,
    },
    {
      id: 'demo-b1-1',
      serial: 'DEMO-C005',
      name: 'Member Alpha (Level 2)',
      category: 'C',
      parentId: 'demo-b1',
      sponsorId: 'demo-b1',
      posIdx: 1,
      depth: 2,
      branchPath: 'B1.1',
      rootBranch: 'Branch 1',
      status: 'active',
      approval: 'approved',
      isEligible: true,
    },
    {
      id: 'demo-b1-2',
      serial: 'DEMO-C006',
      name: 'Member Beta (Level 2)',
      category: 'C',
      parentId: 'demo-b1',
      sponsorId: 'demo-head',
      posIdx: 2,
      depth: 2,
      branchPath: 'B1.2',
      rootBranch: 'Branch 1',
      status: 'active',
      approval: 'approved',
      isEligible: true,
    },
    {
      id: 'demo-b2-1',
      serial: 'DEMO-C007',
      name: 'Member Gamma (Level 2 · Collapse Demo)',
      category: 'C',
      parentId: 'demo-b2',
      sponsorId: 'demo-b1',
      posIdx: 1,
      depth: 2,
      branchPath: 'B2.1',
      rootBranch: 'Branch 2',
      status: 'active',
      approval: 'approved',
      isEligible: true,
    },
    {
      id: 'demo-b1-1-1',
      serial: 'DEMO-C008',
      name: 'New Qualifying Member (Level 3)',
      category: 'C',
      parentId: 'demo-b1-1',
      sponsorId: 'demo-b1-1',
      posIdx: 1,
      depth: 3,
      branchPath: 'B1.1.1',
      rootBranch: 'Branch 1',
      status: 'active',
      approval: 'approved',
      isEligible: true,
    },
  ];

  const childrenMap = new Map<string, string[]>();
  for (const m of rawMembers) {
    if (m.parentId) {
      const list = childrenMap.get(m.parentId) || [];
      list.push(m.id);
      childrenMap.set(m.parentId, list);
    }
  }

  const serialById = new Map(rawMembers.map((m) => [m.id, m.serial]));
  const nameById = new Map(rawMembers.map((m) => [m.id, m.name]));

  const nodes: MatrixPlacementNode[] = rawMembers.map((m, idx) => ({
    id: `sample::${m.id}`,
    treeId: 'sample-demo',
    customerId: m.id,
    customerSerial: m.serial,
    customerName: m.name,
    customerCategory: m.category,
    positionNumber: idx + 1,
    positionIndex: m.posIdx,
    parentCustomerId: m.parentId,
    parentSerial: m.parentId ? serialById.get(m.parentId) : undefined,
    parentName: m.parentId ? nameById.get(m.parentId) : undefined,
    sponsorCustomerId: m.sponsorId,
    sponsorSerial: m.sponsorId ? serialById.get(m.sponsorId) : undefined,
    sponsorName: m.sponsorId ? nameById.get(m.sponsorId) : undefined,
    childCustomerIds: childrenMap.get(m.id) || [],
    depth: m.depth,
    branchPath: m.branchPath,
    rootBranchLabel: m.rootBranch,
    isEligible: m.isEligible,
    placedAt: now,
  }));

  // Strictly non-sensitive sample records (no phones, emails, addresses, balances)
  const customers: WholesaleCustomer[] = rawMembers.map((m) => ({
    id: m.id,
    name: m.name,
    category: m.category,
    serialNumber: m.serial,
    status: m.status,
    approvalStatus: m.approval,
    registrationDate: now,
    createdAt: now,
    updatedAt: now,
  }));

  return { treeConfig, nodes, customers };
}

const PRESENTATION_STEPS = [
  { id: 'overview', title: '1. C Package Breakdown', short: 'Package Split' },
  { id: 'join', title: '2. How Members Join', short: 'Registration' },
  { id: 'placement', title: '3. Sponsor vs Placement', short: 'Tree Structure' },
  { id: 'tree', title: '4. Interactive Matrix Tree', short: 'Live Matrix' },
  { id: 'calculator', title: '5. Commission Calculation', short: 'Payout Sim' },
  { id: 'collapse', title: '6. Collapse & Pass-Up Rules', short: 'Collapse Rules' },
] as const;

export const PresentationPortalWorkspace: React.FC<PresentationPortalWorkspaceProps> = ({
  isAdminAuthenticated,
  onExitDemo,
}) => {
  const {
    matrixTrees,
    matrixPlacements,
    customers,
    commissionRuleConfig,
    businessRuleConfig,
  } = useClothingWholesale();

  const [stepIndex, setStepIndex] = useState<number>(0);
  const [theaterMode, setTheaterMode] = useState<boolean>(false);
  const [dataMode, setDataMode] = useState<'sample' | 'actual'>('sample');
  const [selectedActualTreeId, setSelectedActualTreeId] = useState<string>('main');
  const [selectedNode, setSelectedNode] = useState<MatrixDisplayNode | null>(null);
  const [showVisibilityPanel, setShowVisibilityPanel] = useState<boolean>(false);

  // Admin Presentation Field Visibility Controls
  const [visibility, setVisibility] = useState<PresentationVisibilitySettings>({
    showMemberSerials: true,
    showDisplayNames: true,
    showSponsorAndParent: true,
    showEligibilityStatus: true,
    showPackageCategory: false, // Hidden by default for external guests
    showCommissionBreakdown: isAdminAuthenticated,
  });

  useEffect(() => {
    setVisibility((prev) => ({
      ...prev,
      showCommissionBreakdown: isAdminAuthenticated,
    }));
  }, [isAdminAuthenticated]);

  // Step 5 In-Memory Simulation Controls (Never saves to DB)
  const [simMethod, setSimMethod] = useState<'percentage' | 'fixed_amount'>('percentage');
  const [simPackagePrice, setSimPackagePrice] = useState<number>(
    isAdminAuthenticated ? (businessRuleConfig.packages.C.priceBeforeGst || 101000) : 10000
  );
  const [simLevelRates, setSimLevelRates] = useState<[number, number, number, number]>([
    10, 6, 4, 2,
  ]);
  const [simLevelFixed, setSimLevelFixed] = useState<[number, number, number, number]>([
    1000, 600, 400, 200,
  ]);

  // Step 6 Collapse Demo Toggle
  const [demoCollapseEnabled, setDemoCollapseEnabled] = useState<boolean>(true);

  useEffect(() => {
    if (!isAdminAuthenticated && dataMode === 'actual') {
      setDataMode('sample');
    }
  }, [isAdminAuthenticated, dataMode]);

  const sampleDataset = useMemo(() => buildSampleDataset(), []);

  // Strict PII Stripping: Even when Admin loads Actual Structure, only non-sensitive display metadata passes to canvas
  const sanitizedActualCustomers = useMemo<WholesaleCustomer[]>(
    () =>
      customers.map((c) => ({
        id: c.id,
        name: c.name,
        category: c.category,
        serialNumber: c.serialNumber,
        status: c.status,
        approvalStatus: c.approvalStatus,
        isArchived: c.isArchived,
        registrationDate: c.registrationDate,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
    [customers]
  );

  const activeTreeConfig = useMemo(() => {
    if (dataMode === 'sample' || !isAdminAuthenticated) {
      return sampleDataset.treeConfig;
    }
    return matrixTrees.find((t) => t.id === selectedActualTreeId) || matrixTrees[0];
  }, [dataMode, isAdminAuthenticated, sampleDataset, matrixTrees, selectedActualTreeId]);

  const activeNodes = useMemo(() => {
    if (dataMode === 'sample' || !isAdminAuthenticated) {
      return sampleDataset.nodes;
    }
    return matrixPlacements
      .filter((n) => (n.treeId || 'main') === activeTreeConfig.id)
      .sort((a, b) => a.positionNumber - b.positionNumber);
  }, [dataMode, isAdminAuthenticated, sampleDataset, matrixPlacements, activeTreeConfig.id]);

  const activeCustomers =
    dataMode === 'sample' || !isAdminAuthenticated
      ? sampleDataset.customers
      : sanitizedActualCustomers;

  const displayNodes = useMemo(
    () => buildDisplayNodes(activeNodes, activeTreeConfig, activeCustomers),
    [activeNodes, activeTreeConfig, activeCustomers]
  );

  // Level-wise and Branch-wise summary for visual analytics
  const structureStats = useMemo(() => {
    const byLevel = new Map<number, number>();
    const byBranch = new Map<string, number>();
    let eligible = 0;
    let ineligible = 0;
    for (const n of displayNodes) {
      byLevel.set(n.depth, (byLevel.get(n.depth) || 0) + 1);
      byBranch.set(n.rootBranchLabel, (byBranch.get(n.rootBranchLabel) || 0) + 1);
      if (n.statusType === 'eligible') eligible += 1;
      else ineligible += 1;
    }
    return {
      total: displayNodes.length,
      eligible,
      ineligible,
      levels: Array.from(byLevel.entries()).sort((a, b) => a[0] - b[0]),
      branches: Array.from(byBranch.entries()),
    };
  }, [displayNodes]);

  const activePreview = useMemo(() => previewCommissionConfig(commissionRuleConfig), [commissionRuleConfig]);
  const unifiedEngineSim = useMemo(
    () =>
      simulateUnifiedBusinessEngine({
        packageType: 'C',
        businessRules: businessRuleConfig,
        commissionConfig: commissionRuleConfig,
      }),
    [businessRuleConfig, commissionRuleConfig]
  );

  // Simulation calculation for Step 5 (Strictly illustrative when !isAdminAuthenticated)
  const simCalculations = useMemo(() => {
    const govPct = Number(commissionRuleConfig.govDeductionPercent ?? 11.11);
    const rapidAmt = isAdminAuthenticated ? (commissionRuleConfig.rapidMoneyAmount || 0) : 0;
    const basePoolRatio = isAdminAuthenticated
      ? (businessRuleConfig.packages.C.commissionPoolAllocation / Math.max(1, businessRuleConfig.packages.C.priceBeforeGst))
      : 0.5;
    const poolAmt = roundMoney(simPackagePrice * basePoolRatio);
    const levels = [1, 2, 3, 4].map((lvl, idx) => {
      const gross =
        simMethod === 'percentage'
          ? roundMoney((simPackagePrice * (simLevelRates[idx] || 0)) / 100)
          : roundMoney(simLevelFixed[idx] || 0);
      const gov = roundMoney((gross * govPct) / 100);
      const net = roundMoney(gross - gov);
      return {
        level: lvl,
        rateOrFixed: simMethod === 'percentage' ? `${simLevelRates[idx]}%` : formatInr(simLevelFixed[idx]),
        gross,
        gov,
        net,
      };
    });
    const totalMatrixGross = roundMoney(levels.reduce((s, l) => s + l.gross, 0));
    const totalPoolUsed = roundMoney(totalMatrixGross + rapidAmt);
    const remainingPool = roundMoney(poolAmt - totalPoolUsed);
    return {
      poolAmt,
      rapidAmt,
      govPct,
      levels,
      totalMatrixGross,
      totalPoolUsed,
      remainingPool,
    };
  }, [simPackagePrice, simMethod, simLevelRates, simLevelFixed, commissionRuleConfig, businessRuleConfig, isAdminAuthenticated]);

  const currentStep = PRESENTATION_STEPS[stepIndex];

  return (
    <div
      className={`${
        theaterMode
          ? 'fixed inset-0 z-50 bg-[#efebe0] overflow-y-auto p-4 sm:p-6'
          : 'space-y-4'
      }`}
    >
      {/* Top Presentation Header Bar */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Presentation className="w-5 h-5 text-[#143f2c]" />
            <h2 className="text-base font-bold text-[#143f2c]">
              How It Works — Matrix & Commission Presentation Portal
            </h2>
            <span
              className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold ${
                dataMode === 'sample'
                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                  : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
              }`}
            >
              {dataMode === 'sample' ? 'SAMPLE DATA · IN-MEMORY DEMO' : 'ACTUAL STRUCTURE (PRIVACY FILTERED)'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Visual demonstration portal explaining member join workflow, sponsor vs placement structure, dynamic matrix levels, and commission calculations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Demo vs Actual Structure Switcher (Admin Only for Actual) */}
          <div className="flex items-center bg-[#efebe0] p-1 rounded-xl border border-[#d8d1c2]">
            <button
              type="button"
              onClick={() => {
                setDataMode('sample');
                setSelectedNode(null);
              }}
              className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer whitespace-nowrap ${
                dataMode === 'sample'
                  ? 'bg-[#143f2c] text-white'
                  : 'text-[#26364A] hover:text-[#143f2c]'
              }`}
            >
              Demo / Sample Structure
            </button>
            {isAdminAuthenticated ? (
              <button
                type="button"
                onClick={() => {
                  setDataMode('actual');
                  setSelectedNode(null);
                }}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer whitespace-nowrap ${
                  dataMode === 'actual'
                    ? 'bg-[#143f2c] text-white'
                    : 'text-[#26364A] hover:text-[#143f2c]'
                }`}
              >
                Actual Structure (Admin)
              </button>
            ) : (
              <span
                className="px-2.5 py-1.5 text-slate-400 flex items-center gap-1 cursor-not-allowed"
                title="Admin authorization required for Actual Structure"
              >
                <Lock className="w-3 h-3" />
                <span>Actual Locked</span>
              </span>
            )}
          </div>

          {dataMode === 'actual' && isAdminAuthenticated && (
            <select
              value={selectedActualTreeId}
              onChange={(e) => setSelectedActualTreeId(e.target.value)}
              className="px-3 py-2 border border-[#d8d1c2] rounded-xl text-xs font-semibold text-[#143f2c] bg-white"
            >
              {matrixTrees.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.treeName} ({t.positionsPerParent}-wide)
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setShowVisibilityPanel((s) => !s)}
            className="px-3 py-2 bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Field Visibility</span>
          </button>

          <button
            type="button"
            onClick={() => setTheaterMode((m) => !m)}
            className="px-3 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {theaterMode ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Theater</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Presentation Mode</span>
              </>
            )}
          </button>

          {onExitDemo && (
            <button
              type="button"
              onClick={onExitDemo}
              className="px-3 py-2 bg-white hover:bg-[#efebe0] text-[#143f2c] border border-[#d8d1c2] font-semibold rounded-xl cursor-pointer whitespace-nowrap"
            >
              &larr; Back to Store Portal
            </button>
          )}
        </div>
      </div>

      {/* Admin Visibility Controls Drawer */}
      {showVisibilityPanel && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[#143f2c] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#143f2c]" />
              <span>Admin Demonstration Field Visibility Controls</span>
            </h3>
            <span className="text-[11px] text-slate-500">
              Private PII (passwords, phones, addresses, bank details, and individual ledger settlements) are strictly blocked in Presentation Mode.
            </span>
          </div>
          <div className="flex flex-wrap gap-4 pt-1">
            {(
              [
                ['showMemberSerials', 'Show Member Serials'],
                ['showDisplayNames', 'Show Display Names'],
                ['showSponsorAndParent', 'Show Sponsor & Placement Parent'],
                ['showEligibilityStatus', 'Show Eligibility Status'],
                ['showPackageCategory', 'Show Package Category Tier'],
                ['showCommissionBreakdown', 'Show Commission % & Amounts'],
              ] as Array<[keyof PresentationVisibilitySettings, string]>
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 cursor-pointer text-[#26364A]">
                <input
                  type="checkbox"
                  checked={visibility[key]}
                  onChange={(e) =>
                    setVisibility((prev) => ({ ...prev, [key]: e.target.checked }))
                  }
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Audience Stepper Bar */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-2 shadow-2xs flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {PRESENTATION_STEPS.map((st, idx) => {
            const active = idx === stepIndex;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setStepIndex(idx)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#143f2c] text-white shadow-2xs'
                    : 'bg-[#efebe0]/60 text-[#26364A] hover:bg-[#efebe0] hover:text-[#143f2c]'
                }`}
              >
                {st.title}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 pl-2 border-l border-[#d8d1c2]">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            className="min-h-[36px] px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg text-xs font-semibold text-[#143f2c] disabled:opacity-40 cursor-pointer flex items-center gap-1"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Prev</span>
          </button>
          <button
            type="button"
            disabled={stepIndex === PRESENTATION_STEPS.length - 1}
            onClick={() => setStepIndex((i) => Math.min(PRESENTATION_STEPS.length - 1, i + 1))}
            className="min-h-[36px] px-2.5 py-1.5 bg-[#c6a87b] text-[#143f2c] rounded-lg text-xs font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1"
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* STEP 1: PACKAGE BREAKDOWN */}
      {currentStep.id === 'overview' && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-5">
          {!isAdminAuthenticated ? (
            <>
              <div>
                <h3 className="text-base font-bold text-[#143f2c]">
                  How Wholesale Package Distribution Works (Concept Overview)
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Every wholesale package separates inventory fulfillment, partner reward pool, operating margin, and statutory tax compliance. Exact company rates &amp; package values are restricted to authorized Admin sessions.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-[#efebe0]/60 border border-[#d8d1c2]">
                  <div className="text-xs font-semibold text-slate-500">1. Product Stock Cost</div>
                  <div className="text-lg font-bold text-[#143f2c] mt-1">Physical Garments</div>
                  <p className="text-[11px] text-slate-600 mt-1">Covers factory garment fulfillment &amp; packaging.</p>
                </div>
                <div className="p-4 rounded-2xl bg-[#efebe0] border border-[#c6a87b]/25">
                  <div className="text-xs font-semibold text-[#143f2c]">2. Partner Reward Pool</div>
                  <div className="text-lg font-bold text-[#143f2c] mt-1">Tree &amp; Matching Pool</div>
                  <p className="text-[11px] text-slate-600 mt-1">Funds Matrix uplines &amp; member incentives.</p>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-[#d8d1c2]">
                  <div className="text-xs font-semibold text-slate-500">3. Company Operating Margin</div>
                  <div className="text-lg font-bold text-emerald-700 mt-1">Enterprise Margin</div>
                  <p className="text-[11px] text-slate-600 mt-1">Recognized wholesale business reserve prior to expenses.</p>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-[#d8d1c2]">
                  <div className="text-xs font-semibold text-slate-500">4. Statutory GST</div>
                  <div className="text-lg font-bold text-amber-700 mt-1">Separate Tax Compliance</div>
                  <p className="text-[11px] text-slate-600 mt-1">Calculated separately and remitted directly to tax authorities.</p>
                </div>
              </div>
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Sign in as Admin to inspect live Package F / B / C rupee splits and C Rank qualification simulation.</span>
              </div>
            </>
          ) : (
            <>
              <div>
                <h3 className="text-base font-bold text-[#143f2c]">
                  Live Package C Split ({formatInr(businessRuleConfig.packages.C.priceBeforeGst)} Base · Rule v{businessRuleConfig.version})
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Synchronized 1:1 with the Single Source of Truth Admin Business Rules across Packages F, B, and C.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-[#efebe0]/60 border border-[#d8d1c2]">
                  <div className="text-xs font-semibold text-slate-500">Product / Stock Cost</div>
                  <div className="text-xl font-mono font-bold text-[#143f2c] mt-1 tabular-nums">
                    {formatInr(businessRuleConfig.packages.C.stockCostAllocation)}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1">Covers physical wholesale apparel fulfillment.</p>
                </div>

                <div className="p-4 rounded-2xl bg-[#efebe0] border border-[#c6a87b]/25">
                  <div className="text-xs font-semibold text-[#143f2c]">Commission Pool</div>
                  <div className="text-xl font-mono font-bold text-[#143f2c] mt-1 tabular-nums">
                    {formatInr(businessRuleConfig.packages.C.commissionPoolAllocation)}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1">
                    Rapid Money: {formatInr(commissionRuleConfig.rapidMoneyAmount)}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-[#d8d1c2]">
                  <div className="text-xs font-semibold text-slate-500">Company Margin Allocation</div>
                  <div className="text-xl font-mono font-bold text-emerald-700 mt-1 tabular-nums">
                    {formatInr(businessRuleConfig.packages.C.companyProfitAllocation)}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1">Recognized company revenue prior to operating expenses.</p>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-[#d8d1c2]">
                  <div className="text-xs font-semibold text-slate-500">
                    Separate GST ({businessRuleConfig.packages.C.gstPercent}%)
                  </div>
                  <div className="text-xl font-mono font-bold text-amber-700 mt-1 tabular-nums">
                    {formatInr(unifiedEngineSim.gstAmount)}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1">
                    Gross Invoice Total: {formatInr(unifiedEngineSim.grossTotalWithGst)}
                  </p>
                </div>
              </div>

              {visibility.showCommissionBreakdown && (
                <div className="p-4 bg-[#efebe0]/50 border border-[#d8d1c2] rounded-2xl space-y-2">
                  <div className="text-xs font-bold text-[#143f2c]">
                    Active Single Source of Truth Preview (Rule v{businessRuleConfig.version})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500">Pool Budget:</span>{' '}
                      <strong className="font-mono text-[#143f2c]">{formatInr(activePreview.commissionPoolAmount)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Unallocated Matrix Buffer:</span>{' '}
                      <strong className="font-mono text-emerald-700">{formatInr(activePreview.remainingCommissionPool)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Gov Deduction TDS (Pending Confirmation):</span>{' '}
                      <strong className="font-mono text-rose-700">{commissionRuleConfig.govDeductionPercent ?? 11.11}%</strong>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* STEP 2: HOW A NEW MEMBER JOINS */}
      {currentStep.id === 'join' && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
          <h3 className="text-base font-bold text-[#143f2c]">
            Step-by-Step: How a New Member Joins & Qualifies
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            {[
              {
                step: 'Step 1',
                title: 'Registration & Serial ID',
                desc: 'Admin registers or approves the buyer and assigns a unique Category Serial Number (e.g., C-0045).',
                icon: UserPlus,
              },
              {
                step: 'Step 2',
                title: 'Sponsor Attribution',
                desc: 'Records who introduced the buyer (Sponsor), separate from where the buyer sits structurally in the Matrix.',
                icon: GitBranch,
              },
              {
                step: 'Step 3',
                title: 'Placement in Matrix Tree',
                desc: 'Admin selects the exact parent & empty slot (or uses Auto BFS) inside the configured N-wide matrix tree.',
                icon: Layers,
              },
              {
                step: 'Step 4',
                title: 'Qualifying Purchase Triggers Payouts',
                desc: 'Placement alone generates ₹0. Only a verified Package Allocation triggers Rapid Money & Matrix Level distributions.',
                icon: Coins,
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.step}
                  className="p-4 rounded-2xl bg-[#efebe0]/50 border border-[#d8d1c2] space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-bold text-[#143f2c] uppercase">
                      {card.step}
                    </span>
                    <Icon className="w-4 h-4 text-[#143f2c]" />
                  </div>
                  <div className="font-bold text-[#143f2c] text-sm">{card.title}</div>
                  <p className="text-slate-600 leading-relaxed">{card.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* STEP 3: SPONSOR VS PLACEMENT */}
      {currentStep.id === 'placement' && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
          <h3 className="text-base font-bold text-[#143f2c]">
            Sponsor Relationship vs Matrix Placement Parent
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-2xl bg-[#efebe0]/50 border border-[#d8d1c2] space-y-2">
              <div className="font-bold text-sm text-[#143f2c]">1. Direct Sponsor (Enroller)</div>
              <p className="text-slate-600">
                Represents who invited or enrolled the member into Vanguard Wholesale. Even when spillover occurs because a parent&apos;s direct slots are full, the original Sponsor credit remains preserved on the node.
              </p>
              <div className="p-2.5 bg-white rounded-xl border border-[#d8d1c2] font-mono text-[11px] text-[#143f2c]">
                Example: DEMO-C001 sponsors DEMO-C006 &rarr; Sponsor = DEMO-C001
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#efebe0]/50 border border-[#d8d1c2] space-y-2">
              <div className="font-bold text-sm text-[#143f2c]">2. Placement Parent & Matrix Capacity</div>
              <p className="text-slate-600">
                Represents structural position under a parent in an N-wide matrix (currently{' '}
                <strong>{activeTreeConfig.positionsPerParent} positions per parent</strong>,{' '}
                <strong>{activeTreeConfig.maxDepth} max depth levels</strong>). Upline matrix payouts walk upward through Placement Parents Level 1, Level 2, ..., Level N.
              </p>
              <div className="p-2.5 bg-white rounded-xl border border-[#d8d1c2] font-mono text-[11px] text-[#143f2c]">
                Example: Placed in Branch 1, Slot 2 under DEMO-C002 &rarr; Path = B1.2
              </div>
            </div>
          </div>

          {/* Head, Branch & Level Summary */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xl border border-[#d8d1c2]">
              <div className="font-bold text-[#143f2c] mb-1.5">Active Structure Stats</div>
              <div className="space-y-1 text-slate-600">
                <div>Total Members: <strong className="font-mono text-[#143f2c]">{structureStats.total}</strong></div>
                <div>Eligible Nodes: <strong className="font-mono text-emerald-700">{structureStats.eligible}</strong></div>
                <div>Ineligible / Suspended: <strong className="font-mono text-rose-600">{structureStats.ineligible}</strong></div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[#d8d1c2]">
              <div className="font-bold text-[#143f2c] mb-1.5">Level Distribution</div>
              <div className="flex flex-wrap gap-1.5">
                {structureStats.levels.map(([lvl, cnt]) => (
                  <span key={lvl} className="px-2 py-0.5 bg-[#efebe0] rounded font-mono text-[11px] text-[#143f2c]">
                    L{lvl}: {cnt}
                  </span>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[#d8d1c2]">
              <div className="font-bold text-[#143f2c] mb-1.5">Branch-Wise Breakdown</div>
              <div className="flex flex-wrap gap-1.5">
                {structureStats.branches.map(([br, cnt]) => (
                  <span key={br} className="px-2 py-0.5 bg-[#efebe0] rounded font-mono text-[11px] text-[#143f2c]">
                    {br}: {cnt}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: LIVE INTERACTIVE MATRIX TREE */}
      {currentStep.id === 'tree' && (
        <div className="space-y-3">
          <InteractiveMatrixTreeCanvas
            treeConfig={activeTreeConfig}
            nodes={activeNodes}
            customers={activeCustomers}
            mode="presentation"
            visibility={visibility}
            isSampleData={dataMode === 'sample' || !isAdminAuthenticated}
            selectedCustomerId={selectedNode?.customerId}
            onSelectNode={(n) => setSelectedNode(n)}
          />

          {selectedNode && (
            <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">Member</div>
                <div className="font-bold text-[#143f2c]">
                  {visibility.showMemberSerials ? selectedNode.customerSerial : 'Serial Hidden'}
                </div>
                {visibility.showDisplayNames && (
                  <div className="text-slate-600">{selectedNode.customerName}</div>
                )}
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Level & Branch</div>
                <div className="font-mono font-semibold text-[#143f2c]">
                  Level {selectedNode.depth} · {selectedNode.branchPath}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Sponsor & Placement</div>
                <div className="font-mono text-[#26364A]">
                  {visibility.showSponsorAndParent
                    ? `Sp: ${selectedNode.sponsorSerial || 'Head'} / Pr: ${selectedNode.parentSerial || 'Root'}`
                    : 'Hidden'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Eligibility Status</div>
                <div className="font-semibold text-[#143f2c]">
                  {visibility.showEligibilityStatus ? selectedNode.statusLabel : 'Hidden'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Package Tier</div>
                <div className="font-mono font-semibold text-[#143f2c]">
                  {visibility.showPackageCategory ? `Category ${selectedNode.customerCategory}` : 'Admin Restricted'}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 5: EXAMPLE COMMISSION CALCULATOR */}
      {currentStep.id === 'calculator' && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#143f2c] flex items-center gap-2">
                <Calculator className="w-4 h-4 text-[#143f2c]" />
                <span>Interactive Commission Payout Simulator (In-Memory Demo)</span>
              </h3>
              <p className="text-xs text-slate-500">
                Adjust package amount or switch between Percentage (%) and Fixed Amount (₹) to demonstrate payouts to clients without modifying database rules.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
            <div className="lg:col-span-5 p-4 bg-[#efebe0]/50 border border-[#d8d1c2] rounded-2xl space-y-3">
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">
                  Simulated Package Base (₹)
                </label>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  value={simPackagePrice}
                  onChange={(e) => setSimPackagePrice(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono bg-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">
                  Calculation Method
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSimMethod('percentage')}
                    className={`flex-1 py-2 rounded-xl font-semibold cursor-pointer ${
                      simMethod === 'percentage'
                        ? 'bg-[#143f2c] text-white'
                        : 'bg-white border border-[#d8d1c2] text-[#26364A]'
                    }`}
                  >
                    Percentage (%)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimMethod('fixed_amount')}
                    className={`flex-1 py-2 rounded-xl font-semibold cursor-pointer ${
                      simMethod === 'fixed_amount'
                        ? 'bg-[#143f2c] text-white'
                        : 'bg-white border border-[#d8d1c2] text-[#26364A]'
                    }`}
                  >
                    Fixed Amount (₹)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx}>
                    <label className="block font-semibold text-[#26364A] mb-1">
                      Level {idx + 1} {simMethod === 'percentage' ? '(%)' : '(₹)'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={simMethod === 'percentage' ? simLevelRates[idx] : simLevelFixed[idx]}
                      onChange={(e) => {
                        const v = Math.max(0, Number(e.target.value) || 0);
                        if (simMethod === 'percentage') {
                          const next: [number, number, number, number] = [...simLevelRates] as any;
                          next[idx] = v;
                          setSimLevelRates(next);
                        } else {
                          const next: [number, number, number, number] = [...simLevelFixed] as any;
                          next[idx] = v;
                          setSimLevelFixed(next);
                        }
                      }}
                      className="w-full px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg font-mono bg-white"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 space-y-3">
              {visibility.showCommissionBreakdown ? (
                <>
                  <div className="overflow-x-auto border border-[#d8d1c2] rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#efebe0] text-[#143f2c] font-semibold">
                        <tr>
                          <th className="px-3 py-2">Upline Level</th>
                          <th className="px-3 py-2">Configured Rate</th>
                          <th className="px-3 py-2 text-right">Gross (₹)</th>
                          <th className="px-3 py-2 text-right">Gov TDS ({simCalculations.govPct}%)</th>
                          <th className="px-3 py-2 text-right">Net Member Payout</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#d8d1c2]">
                        <tr className="bg-emerald-50/40">
                          <td className="px-3 py-2 font-semibold text-[#143f2c]">
                            Rapid Money (Joining Member)
                          </td>
                          <td className="px-3 py-2 font-mono">Exempt (0% TDS)</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatInr(simCalculations.rapidAmt)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">₹0</td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700 tabular-nums">
                            {formatInr(simCalculations.rapidAmt)}
                          </td>
                        </tr>
                        {simCalculations.levels.map((l) => (
                          <tr key={l.level}>
                            <td className="px-3 py-2 font-semibold text-[#143f2c]">
                              Matrix Level {l.level} Upline
                            </td>
                            <td className="px-3 py-2 font-mono">{l.rateOrFixed}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {formatInr(l.gross)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-rose-600 tabular-nums">
                              -{formatInr(l.gov)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-[#143f2c] tabular-nums">
                              {formatInr(l.net)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-3 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2]">
                      <div className="text-[11px] text-slate-500">Est. Pool Budget</div>
                      <div className="font-mono font-bold text-[#143f2c]">
                        {formatInr(simCalculations.poolAmt)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2]">
                      <div className="text-[11px] text-slate-500">Total Committed</div>
                      <div className="font-mono font-bold text-[#143f2c]">
                        {formatInr(simCalculations.totalPoolUsed)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-[#d8d1c2]">
                      <div className="text-[11px] text-slate-500">Remaining Pool</div>
                      <div
                        className={`font-mono font-bold ${
                          simCalculations.remainingPool < 0 ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {formatInr(simCalculations.remainingPool)}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-6 border border-[#d8d1c2] rounded-2xl text-center text-slate-500">
                  Commission amounts are currently hidden by Admin Field Visibility settings.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* STEP 6: COLLAPSE & PASS-UP RULES */}
      {currentStep.id === 'collapse' && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#143f2c]">
                Missing / Ineligible Member Collapse & Pass-Up Flow
              </h3>
              <p className="text-xs text-slate-500">
                Demonstrates how commissions behave when an upline parent in the matrix path is Suspended, Rejected, Pending, or Ineligible.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#143f2c] cursor-pointer bg-[#efebe0] px-3 py-2 rounded-xl border border-[#d8d1c2]">
              <input
                type="checkbox"
                checked={demoCollapseEnabled}
                onChange={(e) => setDemoCollapseEnabled(e.target.checked)}
              />
              <span>Collapse / Pass-Up Rule Enabled</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center text-xs">
            <div className="p-4 rounded-2xl bg-[#efebe0]/60 border border-[#d8d1c2] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-[#143f2c]">DEMO-C007</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="font-bold text-[#143f2c]">Member Gamma (Sale Origin)</div>
              <p className="text-slate-600">
                Purchases a qualifying Category C Package at Level 2 (Branch B2.1).
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-rose-800">DEMO-C003 (Level 1 Upline)</span>
                <XCircle className="w-4 h-4 text-rose-600" />
              </div>
              <div className="font-bold text-rose-900">Status: Suspended / Ineligible</div>
              <p className="text-rose-800">
                {demoCollapseEnabled
                  ? 'Skipped automatically. Level 1 reward collapses upward to next eligible ancestor.'
                  : 'Collapse is OFF: Level 1 commission is forfeited back into remaining Commission Pool.'}
              </p>
            </div>

            <div
              className={`p-4 rounded-2xl border space-y-1.5 ${
                demoCollapseEnabled
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-[#143f2c]">DEMO-C001 (Root Head)</span>
                <ArrowUpRight className="w-4 h-4 text-emerald-700" />
              </div>
              <div className="font-bold text-[#143f2c]">Next Eligible Upline</div>
              <p className="text-slate-700">
                {demoCollapseEnabled
                  ? 'Receives the collapsed Level 1 payout with audit badge "Passed up from L1 (DEMO-C003)".'
                  : 'Receives only its normal Level 2 payout; unallocated L1 stays in pool.'}
              </p>
            </div>
          </div>

          <div className="p-3 bg-[#efebe0]/50 border border-[#d8d1c2] rounded-xl text-[11px] text-[#26364A] flex items-center gap-2">
            <Database className="w-4 h-4 text-[#143f2c] shrink-0" />
            <span>
              In live operations, the Commission Engine enforces these exact checks automatically against Customer Approval Status, Active Status, Category Eligibility, and Versioned Rule Collapse flags.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
