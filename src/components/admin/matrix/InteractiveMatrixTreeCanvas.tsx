/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  MatrixPlacementNode,
  MatrixTreeConfig,
  PresentationVisibilitySettings,
} from '../../../types';
import { WholesaleCustomer } from '../../../db/indexedDb';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Search,
  ChevronDown,
  ChevronRight,
  GitBranch,
  ArrowUp,
  UserPlus,
  CheckCircle2,
  XCircle,
  Clock,
  PauseCircle,
  Plus,
  Layers,
} from 'lucide-react';

export interface MatrixDisplayNode {
  customerId: string;
  customerSerial: string;
  customerName: string;
  customerCategory: 'C' | 'B' | 'F';
  positionNumber: number;
  positionIndex: number;
  parentCustomerId: string | null;
  parentSerial?: string;
  sponsorCustomerId?: string | null;
  sponsorSerial?: string;
  childCustomerIds: string[];
  depth: number;
  branchPath: string;
  rootBranchLabel: string;
  statusType: 'eligible' | 'ineligible' | 'pending' | 'suspended';
  statusLabel: string;
  isEligible: boolean;
}

interface InteractiveMatrixTreeCanvasProps {
  treeConfig: MatrixTreeConfig;
  nodes: MatrixPlacementNode[];
  customers?: WholesaleCustomer[];
  mode: 'admin' | 'presentation';
  visibility?: PresentationVisibilitySettings;
  isSampleData?: boolean;
  selectedCustomerId?: string | null;
  onSelectNode?: (node: MatrixDisplayNode) => void;
  onSelectEmptySlot?: (parentNode: MatrixDisplayNode, positionIndex: number) => void;
}

export function buildDisplayNodes(
  nodes: MatrixPlacementNode[],
  treeConfig: MatrixTreeConfig,
  customers?: WholesaleCustomer[]
): MatrixDisplayNode[] {
  const custMap = new Map((customers || []).map((c) => [c.id, c]));
  const nodeMap = new Map(nodes.map((n) => [n.customerId, n]));

  return nodes.map((n) => {
    const cust = custMap.get(n.customerId);
    const parent = n.parentCustomerId ? nodeMap.get(n.parentCustomerId) : undefined;
    const sponsor = n.sponsorCustomerId ? nodeMap.get(n.sponsorCustomerId) || custMap.get(n.sponsorCustomerId) : undefined;

    let statusType: MatrixDisplayNode['statusType'] = 'eligible';
    let statusLabel = 'Eligible';

    if (cust) {
      if (cust.approvalStatus === 'pending') {
        statusType = 'pending';
        statusLabel = 'Pending';
      } else if (cust.status === 'suspended') {
        statusType = 'suspended';
        statusLabel = 'Suspended';
      } else if (
        cust.isArchived ||
        cust.approvalStatus === 'rejected' ||
        cust.status !== 'active' ||
        !treeConfig.eligibleCategories.includes(cust.category) ||
        !n.isEligible
      ) {
        statusType = 'ineligible';
        statusLabel = 'Ineligible';
      }
    } else if (!n.isEligible) {
      statusType = 'ineligible';
      statusLabel = 'Ineligible';
    }

    const posIdx = n.positionIndex || 1;
    const branchPath =
      n.branchPath ||
      (n.depth === 0 ? 'ROOT' : `B${posIdx}`);
    const rootBranchLabel =
      n.rootBranchLabel ||
      (n.depth === 0 ? 'Head' : `Branch ${branchPath.split('.')[0].replace(/^B/, '')}`);

    return {
      customerId: n.customerId,
      customerSerial: n.customerSerial,
      customerName: n.customerName,
      customerCategory: n.customerCategory,
      positionNumber: n.positionNumber,
      positionIndex: posIdx,
      parentCustomerId: n.parentCustomerId,
      parentSerial: n.parentSerial || parent?.customerSerial,
      sponsorCustomerId: n.sponsorCustomerId || null,
      sponsorSerial:
        n.sponsorSerial ||
        (sponsor && 'customerSerial' in sponsor
          ? sponsor.customerSerial
          : sponsor && 'serialNumber' in sponsor
          ? sponsor.serialNumber
          : undefined),
      childCustomerIds: n.childCustomerIds || [],
      depth: n.depth,
      branchPath,
      rootBranchLabel,
      statusType,
      statusLabel,
      isEligible: statusType === 'eligible',
    };
  });
}

interface MatrixNodeCardProps {
  node: MatrixDisplayNode;
  mode: 'admin' | 'presentation';
  visibility: PresentationVisibilitySettings;
  isSelected: boolean;
  isMatched: boolean;
  isCollapsed: boolean;
  canHaveChildren: boolean;
  childrenCount: number;
  positionsPerParent: number;
  onSelectNode?: (node: MatrixDisplayNode) => void;
  onToggleCollapse: (customerId: string) => void;
  onBranchRoot: (customerId: string) => void;
  onSelectParent: (parentCustomerId: string) => void;
}

const renderNodeStatusMeta = (
  n: MatrixDisplayNode,
  visibility: PresentationVisibilitySettings
) => {
  if (!visibility.showEligibilityStatus) return null;
  if (n.statusType === 'eligible') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        <span>Eligible</span>
      </span>
    );
  }
  if (n.statusType === 'suspended') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700">
        <PauseCircle className="w-3 h-3 shrink-0" />
        <span>Suspended</span>
      </span>
    );
  }
  if (n.statusType === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
        <Clock className="w-3 h-3 shrink-0" />
        <span>Pending</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
      <XCircle className="w-3 h-3 shrink-0" />
      <span>Ineligible</span>
    </span>
  );
};

const MatrixNodeCard: React.FC<MatrixNodeCardProps> = React.memo(({
  node,
  mode,
  visibility,
  isSelected,
  isMatched,
  isCollapsed,
  canHaveChildren,
  childrenCount,
  positionsPerParent,
  onSelectNode,
  onToggleCollapse,
  onBranchRoot,
  onSelectParent,
}) => {
  const borderTone = isMatched
    ? 'border-amber-500 ring-2 ring-amber-300'
    : isSelected
    ? 'border-[#143f2c] ring-2 ring-[#c6a87b]/30'
    : node.statusType === 'eligible'
    ? 'border-emerald-300'
    : node.statusType === 'suspended'
    ? 'border-rose-300'
    : node.statusType === 'pending'
    ? 'border-amber-300'
    : 'border-slate-300';

  const bgTone =
    node.statusType === 'suspended'
      ? 'bg-rose-50/40'
      : node.statusType === 'pending'
      ? 'bg-amber-50/40'
      : node.statusType === 'ineligible'
      ? 'bg-slate-50'
      : 'bg-white';

  return (
    <div
      onClick={() => onSelectNode?.(node)}
      className={`w-[190px] sm:w-[200px] rounded-xl border ${borderTone} ${bgTone} p-3 text-left transition-colors cursor-pointer hover:border-[#c6a87b] shadow-2xs select-none`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-mono text-xs font-bold text-[#143f2c] truncate tabular-nums">
            {visibility.showMemberSerials ? node.customerSerial : `Member #${node.positionNumber}`}
          </div>
          {visibility.showDisplayNames && (
            <div className="text-xs font-semibold text-[#26364A] truncate mt-0.5">
              {node.customerName}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {canHaveChildren && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCollapse(node.customerId);
              }}
              className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg hover:bg-[#efebe0] text-[#143f2c] cursor-pointer"
              title={isCollapsed ? 'Expand subtree' : 'Collapse subtree'}
              aria-label={isCollapsed ? 'Expand subtree' : 'Collapse subtree'}
            >
              {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Unboxed typographic metadata (no pill sandwiches) */}
      <div className="mt-2 pt-2 border-t border-[#d8d1c2] space-y-1 text-[11px] text-slate-600">
        <div className="flex items-center justify-between gap-1">
          <span className="font-mono tabular-nums">
            L{node.depth} · {node.branchPath}
          </span>
          {visibility.showPackageCategory && mode === 'admin' && (
            <span className="font-mono font-semibold text-[#143f2c]">Pkg {node.customerCategory}</span>
          )}
        </div>

        {visibility.showSponsorAndParent && (
          <div className="truncate font-mono text-[10px] text-slate-500">
            P: {node.parentSerial || 'HEAD'} · S: {node.sponsorSerial || 'Direct'}
          </div>
        )}

        <div className="flex items-center justify-between gap-1 pt-0.5">
          {renderNodeStatusMeta(node, visibility)}
          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
            {childrenCount}/{positionsPerParent} filled
          </span>
        </div>
      </div>

      {/* Quick Branch Focus / Parent Nav */}
      <div className="mt-2 pt-1.5 border-t border-[#d8d1c2] flex items-center justify-between gap-1 text-[10px] font-semibold">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onBranchRoot(node.customerId);
          }}
          className="text-[#143f2c] hover:text-[#143f2c] flex items-center gap-1 cursor-pointer whitespace-nowrap py-0.5"
        >
          <GitBranch className="w-3 h-3" />
          <span>View Branch</span>
        </button>
        {node.parentCustomerId && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectParent(node.parentCustomerId!);
            }}
            className="text-slate-600 hover:text-[#143f2c] flex items-center gap-0.5 cursor-pointer whitespace-nowrap py-0.5"
          >
            <ArrowUp className="w-3 h-3" />
            <span>Parent</span>
          </button>
        )}
      </div>
    </div>
  );
});

export const InteractiveMatrixTreeCanvas: React.FC<InteractiveMatrixTreeCanvasProps> = ({
  treeConfig,
  nodes,
  customers,
  mode,
  visibility = {
    showMemberSerials: true,
    showDisplayNames: true,
    showSponsorAndParent: true,
    showEligibilityStatus: true,
    showPackageCategory: mode === 'admin',
    showCommissionBreakdown: true,
  },
  isSampleData = false,
  selectedCustomerId,
  onSelectNode,
  onSelectEmptySlot,
}) => {
  const isCompactViewport = typeof window !== 'undefined' && window.innerWidth < 640;

  const [zoom, setZoom] = useState<number>(isCompactViewport ? 0.85 : 1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const canvasContentRef = useRef<HTMLDivElement | null>(null);
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const zoomRef = useRef<number>(isCompactViewport ? 0.85 : 1);
  const rafIdRef = useRef<number | null>(null);
  const dragStartRef = useRef<{ pointerId: number; x: number; y: number; origX: number; origY: number } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [branchRootId, setBranchRootId] = useState<string | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [maxVisibleLevel, setMaxVisibleLevel] = useState<number>(() =>
    Math.min(Math.max(1, treeConfig.maxDepth), isCompactViewport ? 2 : 3)
  );
  const [showEmptySlots, setShowEmptySlots] = useState<boolean>(
    () => !isCompactViewport && nodes.length <= 30
  );

  const displayNodes = useMemo(
    () => buildDisplayNodes(nodes, treeConfig, customers),
    [nodes, treeConfig, customers]
  );

  const nodeMap = useMemo(
    () => new Map(displayNodes.map((n) => [n.customerId, n])),
    [displayNodes]
  );

  useEffect(() => {
    zoomRef.current = zoom;
    if (canvasContentRef.current && !dragStartRef.current) {
      canvasContentRef.current.style.transform = `translate3d(${panRef.current.x}px, ${panRef.current.y}px, 0) scale(${zoom})`;
    }
  }, [zoom]);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
    };
  }, []);

  useEffect(() => {
    setBranchRootId(null);
    setCollapsedIds(new Set());
    setMaxVisibleLevel(Math.min(Math.max(1, treeConfig.maxDepth), isCompactViewport ? 2 : 3));
  }, [treeConfig.id, isCompactViewport, treeConfig.maxDepth]);

  useEffect(() => {
    setMaxVisibleLevel((prev) => Math.min(Math.max(1, treeConfig.maxDepth), Math.max(1, prev)));
  }, [treeConfig.maxDepth]);

  useEffect(() => {
    if (branchRootId && !nodeMap.has(branchRootId)) {
      setBranchRootId(null);
    }
  }, [branchRootId, nodeMap]);

  const treeHeadNode = useMemo(() => {
    if (displayNodes.length === 0) return null;
    if (treeConfig.headCustomerId && nodeMap.has(treeConfig.headCustomerId)) {
      return nodeMap.get(treeConfig.headCustomerId)!;
    }
    return displayNodes.find((n) => n.parentCustomerId === null) || displayNodes[0];
  }, [displayNodes, treeConfig.headCustomerId, nodeMap]);

  const effectiveRootNode = useMemo(() => {
    if (branchRootId && nodeMap.has(branchRootId)) {
      return nodeMap.get(branchRootId)!;
    }
    return treeHeadNode;
  }, [branchRootId, nodeMap, treeHeadNode]);

  const matchedIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    const set = new Set<string>();
    for (const n of displayNodes) {
      if (
        n.customerSerial.toLowerCase().includes(q) ||
        n.customerName.toLowerCase().includes(q) ||
        n.branchPath.toLowerCase().includes(q)
      ) {
        set.add(n.customerId);
      }
    }
    return set;
  }, [displayNodes, searchQuery]);

  // Level-by-level metrics
  const levelStats = useMemo(() => {
    const stats = new Map<number, { total: number; eligible: number; ineligible: number }>();
    for (const n of displayNodes) {
      const curr = stats.get(n.depth) || { total: 0, eligible: 0, ineligible: 0 };
      curr.total += 1;
      if (n.statusType === 'eligible') curr.eligible += 1;
      else curr.ineligible += 1;
      stats.set(n.depth, curr);
    }
    return Array.from(stats.entries()).sort((a, b) => a[0] - b[0]);
  }, [displayNodes]);

  const toggleCollapse = useCallback((customerId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(customerId)) next.delete(customerId);
      else next.add(customerId);
      return next;
    });
  }, []);

  const handleBranchRoot = useCallback((customerId: string) => {
    setBranchRootId(customerId);
  }, []);

  const handleSelectParent = useCallback(
    (parentCustomerId: string) => {
      const parentNode = nodeMap.get(parentCustomerId);
      if (parentNode) onSelectNode?.(parentNode);
    },
    [nodeMap, onSelectNode]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, select')) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
    setIsDragging(true);
    dragStartRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      origX: panRef.current.x,
      origY: panRef.current.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current || dragStartRef.current.pointerId !== e.pointerId) return;
    const nextX = dragStartRef.current.origX + (e.clientX - dragStartRef.current.x);
    const nextY = dragStartRef.current.origY + (e.clientY - dragStartRef.current.y);
    panRef.current = { x: nextX, y: nextY };
    if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
    rafIdRef.current = requestAnimationFrame(() => {
      if (canvasContentRef.current) {
        canvasContentRef.current.style.transform = `translate3d(${panRef.current.x}px, ${panRef.current.y}px, 0) scale(${zoomRef.current})`;
      }
      rafIdRef.current = null;
    });
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    dragStartRef.current = null;
    setIsDragging(false);
    setPan({ x: panRef.current.x, y: panRef.current.y });
  };

  const positionsPerParent = Math.max(1, treeConfig.positionsPerParent || 4);

  const getSlotLabel = (slotIndex: number) =>
    treeConfig.branchLabelStyle === 'alphabetical'
      ? String.fromCharCode(64 + slotIndex)
      : String(slotIndex);

  const renderTreeSubtree = (node: MatrixDisplayNode, relativeDepth = 0): React.ReactNode => {
    const isCollapsed = collapsedIds.has(node.customerId);
    const hasReachedVisibleDepth = node.depth >= maxVisibleLevel;
    const isSelected = selectedCustomerId === node.customerId;
    const isMatched = matchedIds.has(node.customerId);

    const childrenList = (node.childCustomerIds || [])
      .map((cid) => nodeMap.get(cid))
      .filter((x): x is MatrixDisplayNode => Boolean(x));

    // Map exact slots 1..positionsPerParent dynamically based on Admin config
    const slots: Array<{ slotIndex: number; child: MatrixDisplayNode | null }> = [];
    const assignedIds = new Set<string>();
    for (let slot = 1; slot <= positionsPerParent; slot++) {
      const exactChild =
        childrenList.find((c) => c.positionIndex === slot && !assignedIds.has(c.customerId)) ||
        childrenList.find((c) => !c.positionIndex && !assignedIds.has(c.customerId)) ||
        null;
      if (exactChild) assignedIds.add(exactChild.customerId);
      slots.push({ slotIndex: slot, child: exactChild });
    }

    const canHaveChildren = node.depth < treeConfig.maxDepth;
    const shouldRenderChildrenRow =
      canHaveChildren && !isCollapsed && !hasReachedVisibleDepth && (childrenList.length > 0 || showEmptySlots);

    return (
      <div key={`${node.customerId}-${relativeDepth}`} className="flex flex-col items-center shrink-0">
        <MatrixNodeCard
          node={node}
          mode={mode}
          visibility={visibility}
          isSelected={isSelected}
          isMatched={isMatched}
          isCollapsed={isCollapsed}
          canHaveChildren={canHaveChildren}
          childrenCount={childrenList.length}
          positionsPerParent={positionsPerParent}
          onSelectNode={onSelectNode}
          onToggleCollapse={toggleCollapse}
          onBranchRoot={handleBranchRoot}
          onSelectParent={handleSelectParent}
        />

        {/* Children / Empty Slot Row */}
        {shouldRenderChildrenRow && (
          <>
            <div className="w-px h-5 bg-[#c6a87b]/40" />
            <div className="relative flex items-start gap-4 pt-4 border-t border-[#c6a87b]/40">
              {slots.map(({ slotIndex, child }) => (
                <div key={slotIndex} className="flex flex-col items-center relative">
                  <div className="w-px h-4 bg-[#c6a87b]/40 -mt-4" />
                  <div className="text-[10px] font-mono text-slate-500 mb-1">
                    Pos {getSlotLabel(slotIndex)}
                  </div>
                  {child ? (
                    renderTreeSubtree(child, relativeDepth + 1)
                  ) : (
                    <button
                      type="button"
                      disabled={!onSelectEmptySlot}
                      onClick={() => onSelectEmptySlot?.(node, slotIndex)}
                      className={`w-[164px] min-h-[82px] rounded-xl border border-dashed p-2.5 flex flex-col items-center justify-center text-center transition-colors ${
                        onSelectEmptySlot
                          ? 'border-[#c6a87b]/50 bg-[#efebe0]/40 hover:bg-[#efebe0] hover:border-[#143f2c] cursor-pointer'
                          : 'border-slate-300 bg-slate-50/70 cursor-default'
                      }`}
                    >
                      <div className="flex items-center gap-1 text-[11px] font-semibold text-[#143f2c]">
                        {onSelectEmptySlot ? <Plus className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5 opacity-60" />}
                        <span>Empty Position</span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 mt-0.5">
                        Under {visibility.showMemberSerials ? node.customerSerial : `#${node.positionNumber}`} · #{slotIndex}
                      </span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {(isCollapsed || hasReachedVisibleDepth) && childrenList.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (hasReachedVisibleDepth) {
                setMaxVisibleLevel((lvl) => Math.min(treeConfig.maxDepth, lvl + 2));
              }
              if (isCollapsed) toggleCollapse(node.customerId);
            }}
            className="mt-1.5 text-[11px] font-semibold text-[#143f2c] hover:underline cursor-pointer"
          >
            + Expand {childrenList.length} child node(s)
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs flex flex-col">
      {/* Toolbar: Search, Level Depth, Zoom, Pan Reset, Branch Reset */}
      <div className="p-3.5 border-b border-[#d8d1c2] bg-[#efebe0]/50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search serial, name, branch..."
              className="w-full sm:w-56 min-h-[38px] pl-8 pr-3 py-1.5 bg-white border border-[#d8d1c2] rounded-xl text-xs focus:outline-none focus:border-[#c6a87b]"
            />
          </div>

          {matchedIds.size > 0 && (
            <span className="text-xs font-mono text-[#143f2c] font-semibold">
              {matchedIds.size} match(es)
            </span>
          )}

          {branchRootId && (
            <button
              type="button"
              onClick={() => setBranchRootId(null)}
              className="min-h-[38px] px-3 py-1.5 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
            >
              Return to Complete Tree
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {isSampleData && (
            <span className="px-2.5 py-1 bg-amber-100 border border-amber-300 text-amber-900 font-bold rounded-lg text-[11px]">
              SAMPLE STRUCTURE
            </span>
          )}

          <label className="flex items-center gap-1.5 text-slate-600 font-medium">
            <Layers className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Levels:</span>
            <select
              value={maxVisibleLevel}
              onChange={(e) => setMaxVisibleLevel(Number(e.target.value))}
              className="min-h-[36px] px-2 py-1 bg-white border border-[#d8d1c2] rounded-lg font-mono text-xs"
            >
              {Array.from({ length: Math.max(1, treeConfig.maxDepth) }, (_, idx) => idx + 1).map((lvl) => (
                <option key={lvl} value={lvl}>
                  0–{lvl}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => setShowEmptySlots(!showEmptySlots)}
            className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap ${
              showEmptySlots
                ? 'bg-white border-[#c6a87b] text-[#143f2c]'
                : 'bg-white border-[#d8d1c2] text-slate-600'
            }`}
          >
            {showEmptySlots ? 'Hide Empty Slots' : 'Show Empty Slots'}
          </button>

          <div className="flex items-center bg-white border border-[#d8d1c2] rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.1).toFixed(2))))}
              className="min-w-[34px] min-h-[34px] flex items-center justify-center hover:bg-[#efebe0] rounded-lg text-[#143f2c] cursor-pointer"
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono text-[11px] tabular-nums text-[#143f2c]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.1).toFixed(2))))}
              className="min-w-[34px] min-h-[34px] flex items-center justify-center hover:bg-[#efebe0] rounded-lg text-[#143f2c] cursor-pointer"
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const defaultZoom = isCompactViewport ? 0.85 : 1;
                panRef.current = { x: 0, y: 0 };
                zoomRef.current = defaultZoom;
                setZoom(defaultZoom);
                setPan({ x: 0, y: 0 });
                if (canvasContentRef.current) {
                  canvasContentRef.current.style.transform = `translate3d(0px, 0px, 0) scale(${defaultZoom})`;
                }
              }}
              className="min-w-[34px] min-h-[34px] flex items-center justify-center hover:bg-[#efebe0] rounded-lg text-slate-600 cursor-pointer"
              title="Reset zoom & pan"
              aria-label="Reset zoom and pan"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Level Distribution Strip (Unboxed typographic counters) */}
      <div className="px-4 py-2 border-b border-[#d8d1c2] bg-[#efebe0]/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
          <span className="font-semibold text-[#143f2c]">
            Config: {positionsPerParent}-wide · {treeConfig.maxDepth} levels max
          </span>
          <span>·</span>
          {levelStats.length === 0 ? (
            <span>0 nodes placed</span>
          ) : (
            levelStats.map(([lvl, s]) => (
              <span key={lvl}>
                L{lvl}: {s.total} ({s.eligible} Elig / {s.ineligible} Inelig)
              </span>
            ))
          )}
        </div>
        <div className="text-[11px] text-slate-500">Touch or drag canvas to pan · Tap node for details</div>
      </div>

      {/* Interactive Pannable / Zoomable Viewport */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        className={`relative min-h-[380px] sm:min-h-[420px] max-h-[68vh] sm:max-h-[680px] overflow-auto bg-[#efebe0]/40 p-4 sm:p-6 touch-none select-none ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {!effectiveRootNode ? (
          <div className="py-16 text-center space-y-2">
            <div className="text-sm font-bold text-[#143f2c]">Matrix Tree Is Empty</div>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              Assign a Tree Head / Root Member or add a new member to build the hierarchy under {treeConfig.treeName}.
            </p>
          </div>
        ) : (
          <div
            ref={canvasContentRef}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: 'top center',
              transition: isDragging ? 'none' : 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1)',
              willChange: isDragging ? 'transform' : 'auto',
            }}
            className="inline-flex min-w-full justify-center pb-8"
          >
            {renderTreeSubtree(effectiveRootNode, 0)}
          </div>
        )}
      </div>
    </div>
  );
};
