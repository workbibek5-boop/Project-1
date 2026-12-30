/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import { computeNextSerialPreview } from '../../../db/indexedDb';
import { Pagination } from '../../common/Pagination';
import { CompanyBrandMark } from '../../common/CompanyBrandMark';
import {
  CustomerCategory,
  MatrixPlacementNode,
  MatrixStructureType,
  MatrixPlacementMode,
  MatrixTreeConfig,
} from '../../../types';
import {
  InteractiveMatrixTreeCanvas,
  MatrixDisplayNode,
  buildDisplayNodes,
} from './InteractiveMatrixTreeCanvas';
import {
  Network,
  UserPlus,
  Sliders,
  BarChart3,
  Plus,
  CheckCircle2,
  AlertCircle,
  GitBranch,
  ArrowRight,
  Move,
  History,
  Layers,
  ShieldCheck,
  Crown,
  Search,
  Download,
  Printer,
  X,
} from 'lucide-react';

export type MatrixSubView = 'builder' | 'placement' | 'structure_config' | 'reports';

interface MatrixManagementWorkspaceProps {
  initialSubView?: MatrixSubView;
  onInspectIncomeProfile?: (customerId: string) => void;
  actorName?: string;
}

export const MatrixManagementWorkspace: React.FC<MatrixManagementWorkspaceProps> = ({
  initialSubView = 'builder',
  onInspectIncomeProfile,
  actorName = 'Admin',
}) => {
  const {
    customers,
    serialUsers,
    serialCounters,
    matrixPlacements,
    matrixTrees,
    matrixPlacementHistory,
    settings,
    saveMatrixTreeConfig,
    placeMemberInMatrixAdvanced,
    moveMemberPlacement,
    reassignTreeHead,
    createMemberAndPlaceInTree,
  } = useClothingWholesale();

  const [subView, setSubView] = useState<MatrixSubView>(initialSubView);
  const [activeTreeId, setActiveTreeId] = useState<string>('main');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [histPage, setHistPage] = useState(1);
  const [histPageSize, setHistPageSize] = useState(20);
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [showEmptyLevels, setShowEmptyLevels] = useState(false);

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  const activeTreeConfig: MatrixTreeConfig = useMemo(() => {
    return matrixTrees.find((t) => t.id === activeTreeId) || matrixTrees[0];
  }, [matrixTrees, activeTreeId]);

  const treeNodes = useMemo(
    () =>
      matrixPlacements
        .filter((n) => (n.treeId || 'main') === activeTreeConfig.id)
        .sort((a, b) => a.positionNumber - b.positionNumber),
    [matrixPlacements, activeTreeConfig.id]
  );

  const displayNodes = useMemo(
    () => buildDisplayNodes(treeNodes, activeTreeConfig, customers),
    [treeNodes, activeTreeConfig, customers]
  );

  // Selected Node Inspector & Authorized Edit Placement State
  const [selectedNode, setSelectedNode] = useState<MatrixDisplayNode | null>(null);
  const [isMoveOpen, setIsMoveOpen] = useState(false);
  const [moveNewParentId, setMoveNewParentId] = useState<string>('');
  const [moveNewPosIdx, setMoveNewPosIdx] = useState<number>(1);
  const [moveNewSponsorId, setMoveNewSponsorId] = useState<string>('__KEEP__');
  const [moveReason, setMoveReason] = useState<string>('');
  const [moveAuthConfirmed, setMoveAuthConfirmed] = useState<boolean>(false);

  // Create New Tree Modal/Panel state
  const [isNewTreeOpen, setIsNewTreeOpen] = useState(false);
  const [newTreeName, setNewTreeName] = useState('');
  const [newTreeWidth, setNewTreeWidth] = useState(4);
  const [newTreeDepth, setNewTreeDepth] = useState(8);
  const [newTreeType, setNewTreeType] = useState<MatrixStructureType>('quad_matrix');

  // Authorized Set / Reassign Tree Head Panel state
  const [isHeadModalOpen, setIsHeadModalOpen] = useState(false);
  const [headCandidateId, setHeadCandidateId] = useState('');
  const [headReason, setHeadReason] = useState('');
  const [headAuthConfirmed, setHeadAuthConfirmed] = useState(false);

  // Placement Tab States: New Member Wizard vs Existing Member Placement
  const [placementModeTab, setPlacementModeTab] = useState<'new_member' | 'existing_member'>('new_member');

  // New Member Form
  const [newName, setNewName] = useState('');
  const [newBusiness, setNewBusiness] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newCategory, setNewCategory] = useState<CustomerCategory>('C');
  const [newSponsorId, setNewSponsorId] = useState<string>('');
  const [newPlacementMethod, setNewPlacementMethod] = useState<'manual' | 'automatic_bfs'>('manual');
  const [newParentId, setNewParentId] = useState<string>('');
  const [newSlotIndex, setNewSlotIndex] = useState<number>(1);
  const [isNewReviewOpen, setIsNewReviewOpen] = useState<boolean>(false);

  // Existing Member Form
  const [exCustomerId, setExCustomerId] = useState<string>('');
  const [exSponsorId, setExSponsorId] = useState<string>('');
  const [exPlacementMethod, setExPlacementMethod] = useState<'manual' | 'automatic_bfs'>('manual');
  const [exParentId, setExParentId] = useState<string>('');
  const [exSlotIndex, setExSlotIndex] = useState<number>(1);

  // Structure Config Form
  const [cfgName, setCfgName] = useState(activeTreeConfig.treeName);
  const [cfgType, setCfgType] = useState<MatrixStructureType>(activeTreeConfig.matrixType);
  const [cfgWidth, setCfgWidth] = useState<number>(activeTreeConfig.positionsPerParent);
  const [cfgDepth, setCfgDepth] = useState<number>(activeTreeConfig.maxDepth);
  const [cfgPlacementMode, setCfgPlacementMode] = useState<MatrixPlacementMode>(activeTreeConfig.placementMode);
  const [cfgAutoSpill, setCfgAutoSpill] = useState<boolean>(activeTreeConfig.allowAutoSpillover);
  const [cfgLabelStyle, setCfgLabelStyle] = useState<'numeric' | 'alphabetical'>(activeTreeConfig.branchLabelStyle);
  const [cfgEligibleCats, setCfgEligibleCats] = useState<CustomerCategory[]>(activeTreeConfig.eligibleCategories);
  const [cfgSponsorActive, setCfgSponsorActive] = useState<boolean>(activeTreeConfig.sponsorMustBeActive);

  useEffect(() => {
    setCfgName(activeTreeConfig.treeName);
    setCfgType(activeTreeConfig.matrixType);
    setCfgWidth(activeTreeConfig.positionsPerParent);
    setCfgDepth(activeTreeConfig.maxDepth);
    setCfgPlacementMode(activeTreeConfig.placementMode);
    setCfgAutoSpill(activeTreeConfig.allowAutoSpillover);
    setCfgLabelStyle(activeTreeConfig.branchLabelStyle);
    setCfgEligibleCats(activeTreeConfig.eligibleCategories);
    setCfgSponsorActive(activeTreeConfig.sponsorMustBeActive);
  }, [activeTreeConfig]);

  const placedCustomerIds = useMemo(() => new Set(treeNodes.map((n) => n.customerId)), [treeNodes]);

  const unplacedEligibleCustomers = useMemo(
    () =>
      customers.filter(
        (c) =>
          !c.isArchived &&
          c.status === 'active' &&
          c.approvalStatus !== 'rejected' &&
          activeTreeConfig.eligibleCategories.includes(c.category) &&
          !placedCustomerIds.has(c.id)
      ),
    [customers, activeTreeConfig.eligibleCategories, placedCustomerIds]
  );

  const activeMembersForSponsor = useMemo(
    () => customers.filter((c) => !c.isArchived && c.status === 'active' && c.approvalStatus !== 'rejected'),
    [customers]
  );

  const getOccupiedSlotsForParent = (parentId: string, excludeCustomerId?: string): Set<number> => {
    const parent = treeNodes.find((n) => n.customerId === parentId);
    const occupied = new Set<number>();
    if (!parent) return occupied;
    const nodeMap = new Map(treeNodes.map((n) => [n.customerId, n]));
    (parent.childCustomerIds || []).forEach((cid, idx) => {
      if (cid === excludeCustomerId) return;
      const child = nodeMap.get(cid);
      if (child) {
        occupied.add(child.positionIndex || idx + 1);
      }
    });
    return occupied;
  };

  // Compute descendant set for currently selected node to prevent circular move options in UI
  const selectedDescendants = useMemo(() => {
    const descendants = new Set<string>();
    if (!selectedNode) return descendants;
    const queue = [selectedNode.customerId];
    const childrenById = new Map(treeNodes.map((n) => [n.customerId, n.childCustomerIds || []]));
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const cid of childrenById.get(curr) || []) {
        if (!descendants.has(cid)) {
          descendants.add(cid);
          queue.push(cid);
        }
      }
    }
    return descendants;
  }, [selectedNode, treeNodes]);

  const headEligibleMembers = useMemo(
    () =>
      customers.filter(
        (c) =>
          !c.isArchived &&
          c.status === 'active' &&
          c.approvalStatus !== 'rejected' &&
          activeTreeConfig.eligibleCategories.includes(c.category)
      ),
    [customers, activeTreeConfig.eligibleCategories]
  );

  // Next auto-generated serial preview (synchronized with serialCounters + customers + serialUsers)
  const nextSerialPreview = useMemo(
    () => computeNextSerialPreview(newCategory, serialCounters, customers, serialUsers),
    [newCategory, serialCounters, customers, serialUsers]
  );

  const handleEmptySlotClicked = (parentNode: MatrixDisplayNode, slotIdx: number) => {
    setPlacementModeTab('new_member');
    setNewPlacementMethod('manual');
    setNewParentId(parentNode.customerId);
    setNewSlotIndex(slotIdx);
    setExPlacementMethod('manual');
    setExParentId(parentNode.customerId);
    setExSlotIndex(slotIdx);
    setSubView('placement');
    setFeedback({
      type: 'success',
      text: `Selected empty Position #${slotIdx} under ${parentNode.customerSerial} (${parentNode.customerName}). Complete new or existing member placement below.`,
    });
  };

  const handleCreateNewTree = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveMatrixTreeConfig({
      id: `tree-${Date.now()}`,
      treeName: newTreeName.trim(),
      matrixType: newTreeType,
      positionsPerParent: newTreeWidth,
      maxDepth: newTreeDepth,
      placementMode: 'manual',
      allowAutoSpillover: true,
      sponsorMustBeActive: false,
      sponsorCanDifferFromParent: true,
      branchLabelStyle: 'numeric',
      eligibleCategories: ['C'],
      requireActiveApprovedMember: true,
      headCustomerId: null,
    });
    if (res.success && res.tree) {
      setActiveTreeId(res.tree.id);
      setIsNewTreeOpen(false);
      setNewTreeName('');
      setFeedback({ type: 'success', text: `Created new matrix tree "${res.tree.treeName}".` });
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to create matrix tree.' });
    }
  };

  const handleCreateAndPlaceNewMember = async () => {
    if (!newName.trim()) {
      setFeedback({ type: 'error', text: 'Member full name is required.' });
      return;
    }
    const res = await createMemberAndPlaceInTree({
      name: newName.trim(),
      category: newCategory,
      businessName: newBusiness.trim() || undefined,
      phone: newPhone.trim() || undefined,
      city: newCity.trim() || undefined,
      treeId: activeTreeConfig.id,
      sponsorCustomerId: newSponsorId || null,
      parentCustomerId: treeNodes.length === 0 ? null : newPlacementMethod === 'manual' ? newParentId || null : null,
      positionIndex: newPlacementMethod === 'manual' ? newSlotIndex : null,
      placementMode: newPlacementMethod,
      isTreeHead: treeNodes.length === 0,
      actor: actorName,
    });

    if (res.success && res.placement) {
      setFeedback({
        type: 'success',
        text: `Created ${res.serialNumber} (${res.customer?.name}) and placed at Level ${res.placement.depth}, Position #${res.placement.positionIndex || 1} (${res.placement.branchPath}).`,
      });
      setNewName('');
      setNewBusiness('');
      setNewPhone('');
      setNewCity('');
      setIsNewReviewOpen(false);
      setSelectedNode(null);
      setSubView('builder');
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to create & place member.' });
    }
  };

  const handlePlaceExistingMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exCustomerId) {
      setFeedback({ type: 'error', text: 'Select a customer to place.' });
      return;
    }
    const res = await placeMemberInMatrixAdvanced({
      treeId: activeTreeConfig.id,
      customerId: exCustomerId,
      sponsorCustomerId: exSponsorId || null,
      parentCustomerId: treeNodes.length === 0 ? null : exPlacementMethod === 'manual' ? exParentId || null : null,
      positionIndex: exPlacementMethod === 'manual' ? exSlotIndex : null,
      placementMode: exPlacementMethod,
      isTreeHead: treeNodes.length === 0,
      actor: actorName,
      reason: 'Manual Admin placement from Matrix Management',
    });
    if (res.success && res.placement) {
      setFeedback({
        type: 'success',
        text: `Placed ${res.placement.customerSerial} at Level ${res.placement.depth}, ${res.placement.branchPath} (Pos #${res.placement.positionIndex || 1}).`,
      });
      setExCustomerId('');
      setSubView('builder');
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to place member.' });
    }
  };

  const handleConfirmMovePlacement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNode) return;
    const res = await moveMemberPlacement({
      treeId: activeTreeConfig.id,
      customerId: selectedNode.customerId,
      newParentCustomerId: moveNewParentId || null,
      newPositionIndex: moveNewPosIdx,
      newSponsorCustomerId:
        moveNewSponsorId === '__KEEP__'
          ? undefined
          : moveNewSponsorId === '__CLEAR__'
          ? null
          : moveNewSponsorId || undefined,
      reason: moveReason,
      actor: actorName,
      authorizationConfirmed: moveAuthConfirmed,
    });
    if (res.success && res.placement) {
      setFeedback({
        type: 'success',
        text: `Updated placement for ${res.placement.customerSerial} to ${res.placement.branchPath} (Pos #${res.placement.positionIndex}). Logged in audit history.`,
      });
      setIsMoveOpen(false);
      setMoveReason('');
      setMoveAuthConfirmed(false);
      setSelectedNode(null);
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to move placement.' });
    }
  };

  const handleConfirmReassignHead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!headCandidateId) {
      setFeedback({ type: 'error', text: 'Select an eligible active member to assign as Tree Head.' });
      return;
    }
    const res = await reassignTreeHead({
      treeId: activeTreeConfig.id,
      newHeadCustomerId: headCandidateId,
      reason: headReason,
      actor: actorName,
      authorizationConfirmed: headAuthConfirmed,
    });
    if (res.success && res.headNode) {
      setFeedback({
        type: 'success',
        text: `Tree Head for "${activeTreeConfig.treeName}" assigned to ${res.headNode.customerSerial} (${res.headNode.customerName}). Audit history updated.`,
      });
      setIsHeadModalOpen(false);
      setHeadCandidateId('');
      setHeadReason('');
      setHeadAuthConfirmed(false);
      setSelectedNode(null);
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to assign or reassign Tree Head.' });
    }
  };

  const handleSaveStructureConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const safeEligibleCats: CustomerCategory[] =
      cfgEligibleCats.length > 0 ? Array.from(new Set(cfgEligibleCats)) : ['C'];
    const res = await saveMatrixTreeConfig({
      id: activeTreeConfig.id,
      treeName: cfgName,
      matrixType: cfgType,
      positionsPerParent: cfgWidth,
      maxDepth: cfgDepth,
      placementMode: cfgPlacementMode,
      allowAutoSpillover: cfgAutoSpill,
      sponsorMustBeActive: cfgSponsorActive,
      sponsorCanDifferFromParent: true,
      branchLabelStyle: cfgLabelStyle,
      eligibleCategories: safeEligibleCats,
      requireActiveApprovedMember: true,
      headCustomerId: activeTreeConfig.headCustomerId,
      createdAt: activeTreeConfig.createdAt,
    });
    if (res.success) {
      setFeedback({
        type: 'success',
        text: `Saved structure config (${cfgWidth} positions per member, ${cfgDepth} max levels). Tree updated immediately.`,
      });
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to update matrix structure.' });
    }
  };

  // Lookup map for search enrichment (phone / businessName)
  const customerById = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers]
  );

  // Member Search across active tree nodes
  const searchResults = useMemo(() => {
    const q = memberSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return displayNodes.filter((n) => {
      const cust = customerById.get(n.customerId);
      const haystack = [
        n.customerSerial,
        n.customerName,
        cust?.businessName || '',
        cust?.phone || '',
        n.branchPath || '',
        n.rootBranchLabel || '',
        `level ${n.depth}`,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [displayNodes, customerById, memberSearchQuery]);

  // Helper to safely compute theoretical level capacity without overflow
  const computeLevelCapacity = (width: number, level: number): { value: number | null; label: string } => {
    const safeWidth = Math.max(1, width);
    const raw = Math.pow(safeWidth, level);
    if (Number.isSafeInteger(raw) && raw <= 1_000_000_000_000) {
      return { value: raw, label: raw.toLocaleString('en-IN') };
    }
    return { value: null, label: 'Exceeds display limit' };
  };

  // Tree Reports Aggregations: Levels, Occupancy, Availability & Parent Completion
  const levelBreakdown = useMemo(() => {
    const width = Math.max(1, activeTreeConfig.positionsPerParent);
    const configuredMaxDepth = Math.max(0, Math.min(20, activeTreeConfig.maxDepth));
    const highestPopulated = displayNodes.reduce((max, n) => Math.max(max, n.depth), 0);
    const upperLevel = showEmptyLevels ? configuredMaxDepth : Math.max(highestPopulated, 0);

    const map = new Map<
      number,
      {
        level: number;
        total: number;
        eligible: number;
        ineligible: number;
        completeParents: number;
        incompleteParents: number;
        openDirectSlots: number;
        maxCapacityValue: number | null;
        maxTheoreticalLabel: string;
        availableValue: number | null;
        availableLabel: string;
      }
    >();

    for (let lvl = 0; lvl <= upperLevel; lvl++) {
      const cap = computeLevelCapacity(width, lvl);
      map.set(lvl, {
        level: lvl,
        total: 0,
        eligible: 0,
        ineligible: 0,
        completeParents: 0,
        incompleteParents: 0,
        openDirectSlots: 0,
        maxCapacityValue: cap.value,
        maxTheoreticalLabel: cap.label,
        availableValue: cap.value,
        availableLabel: cap.label,
      });
    }

    for (const n of displayNodes) {
      let row = map.get(n.depth);
      if (!row) {
        const cap = computeLevelCapacity(width, n.depth);
        row = {
          level: n.depth,
          total: 0,
          eligible: 0,
          ineligible: 0,
          completeParents: 0,
          incompleteParents: 0,
          openDirectSlots: 0,
          maxCapacityValue: cap.value,
          maxTheoreticalLabel: cap.label,
          availableValue: cap.value,
          availableLabel: cap.label,
        };
        map.set(n.depth, row);
      }
      row.total += 1;
      if (n.isEligible) row.eligible += 1;
      else row.ineligible += 1;

      if (n.depth < activeTreeConfig.maxDepth) {
        const childCount = (n.childCustomerIds || []).length;
        if (childCount >= width) {
          row.completeParents += 1;
        } else {
          row.incompleteParents += 1;
          row.openDirectSlots += Math.max(0, width - childCount);
        }
      }
    }

    return Array.from(map.values())
      .map((row) => {
        if (row.maxCapacityValue !== null) {
          const avail = Math.max(0, row.maxCapacityValue - row.total);
          return {
            ...row,
            availableValue: avail,
            availableLabel: avail.toLocaleString('en-IN'),
          };
        }
        return row;
      })
      .sort((a, b) => a.level - b.level);
  }, [displayNodes, activeTreeConfig.positionsPerParent, activeTreeConfig.maxDepth, showEmptyLevels]);

  const positionSummary = useMemo(() => {
    const width = Math.max(1, activeTreeConfig.positionsPerParent);
    const maxDepth = Math.max(0, Math.min(20, activeTreeConfig.maxDepth));

    let totalCapacity: number | null = 0;
    for (let lvl = 0; lvl <= maxDepth; lvl++) {
      const cap = computeLevelCapacity(width, lvl);
      if (cap.value === null || totalCapacity === null || totalCapacity + cap.value > 1_000_000_000_000) {
        totalCapacity = null;
        break;
      }
      totalCapacity += cap.value;
    }

    const occupied = displayNodes.length;
    const available = totalCapacity !== null ? Math.max(0, totalCapacity - occupied) : null;

    let completeParents = 0;
    let incompleteParents = 0;
    let openDirectSlots = 0;
    for (const n of displayNodes) {
      if (n.depth < activeTreeConfig.maxDepth) {
        const count = (n.childCustomerIds || []).length;
        if (count >= width) completeParents += 1;
        else {
          incompleteParents += 1;
          openDirectSlots += Math.max(0, width - count);
        }
      }
    }

    return {
      totalCapacity,
      totalCapacityLabel: totalCapacity !== null ? totalCapacity.toLocaleString('en-IN') : 'Exceeds display limit',
      occupied,
      availableLabel: available !== null ? available.toLocaleString('en-IN') : 'Exceeds display limit',
      completeParents,
      incompleteParents,
      openDirectSlots,
    };
  }, [displayNodes, activeTreeConfig.positionsPerParent, activeTreeConfig.maxDepth]);

  const branchBreakdown = useMemo(() => {
    const map = new Map<string, { branch: string; total: number; eligible: number; ineligible: number }>();
    for (const n of displayNodes) {
      const key = n.rootBranchLabel || 'Head';
      const existing = map.get(key) || { branch: key, total: 0, eligible: 0, ineligible: 0 };
      existing.total += 1;
      if (n.isEligible) existing.eligible += 1;
      else existing.ineligible += 1;
      map.set(key, existing);
    }
    return Array.from(map.values());
  }, [displayNodes]);

  const filteredTreeHistory = useMemo(
    () => matrixPlacementHistory.filter((h) => h.treeId === activeTreeConfig.id),
    [matrixPlacementHistory, activeTreeConfig.id]
  );

  // Neutralize spreadsheet formula injection characters before CSV quoting
  const safeCsvCell = (value: unknown): string => {
    const raw = String(value ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };

  const handleExportMatrixCsv = () => {
    const lines: string[] = [];
    lines.push(
      [
        safeCsvCell('ELEVA TEXTILE PVT LTD — Matrix Plan Report'),
        safeCsvCell(`Tree: ${activeTreeConfig.treeName}`),
        safeCsvCell(`Structure: ${activeTreeConfig.positionsPerParent}x${activeTreeConfig.maxDepth}`),
        safeCsvCell(`Generated: ${new Date().toISOString()}`),
      ].join(',')
    );
    lines.push('');
    lines.push(
      [
        'Level',
        'Max Capacity',
        'Occupied',
        'Available',
        'Eligible',
        'Ineligible',
        'Complete Parents',
        'Incomplete Parents',
        'Open Direct Slots',
      ]
        .map(safeCsvCell)
        .join(',')
    );
    for (const row of levelBreakdown) {
      lines.push(
        [
          `Level ${row.level}`,
          row.maxTheoreticalLabel,
          row.total,
          row.availableLabel,
          row.eligible,
          row.ineligible,
          row.completeParents,
          row.incompleteParents,
          row.openDirectSlots,
        ]
          .map(safeCsvCell)
          .join(',')
      );
    }
    lines.push('');
    lines.push(
      [
        'Serial ID',
        'Member Name',
        'Business Name',
        'Category',
        'Level',
        'Branch Path',
        'Position Slot',
        'Qualification Status',
        'Commission Eligibility',
        'Children Filled',
        'Direct Sponsor',
      ]
        .map(safeCsvCell)
        .join(',')
    );
    for (const n of displayNodes) {
      const cust = customerById.get(n.customerId);
      const commissionEligibility = n.isEligible
        ? 'Eligible (Qualifying Transaction Required)'
        : 'Ineligible / Locked';
      lines.push(
        [
          n.customerSerial,
          n.customerName,
          cust?.businessName || '',
          n.customerCategory,
          n.depth,
          n.branchPath || '',
          n.positionIndex || 1,
          n.statusLabel,
          commissionEligibility,
          `${(n.childCustomerIds || []).length}/${activeTreeConfig.positionsPerParent}`,
          n.sponsorSerial || 'None',
        ]
          .map(safeCsvCell)
          .join(',')
      );
    }

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeName = (activeTreeConfig.treeName || 'matrix').replace(/[^a-zA-Z0-9_-]/g, '_');
    link.download = `matrix_report_${safeName}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePrintMatrixReport = () => {
    window.print();
  };

  const handleSelectMatrixNode = (n: MatrixDisplayNode) => {
    setSelectedNode(n);
    setMoveNewParentId(n.parentCustomerId || '');
    setMoveNewPosIdx(n.positionIndex || 1);
    setMoveNewSponsorId(n.sponsorCustomerId || '');
    setIsMoveOpen(false);
  };

  return (
    <div className="space-y-4">
      {/* Top Bar: Active Tree Selector & Create Tree + 4 Matrix Management Tabs */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="text-base font-bold text-[#143f2c] flex items-center gap-2">
              <Network className="w-4 h-4 text-[#143f2c]" />
              <span>Matrix Management & Tree Builder</span>
            </h2>
            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2 font-mono tabular-nums">
              <span>{treeNodes.length} Member(s)</span>
              <span>·</span>
              <span>{activeTreeConfig.positionsPerParent} Positions/Node</span>
              <span>·</span>
              <span>{activeTreeConfig.maxDepth} Levels Max</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={activeTreeConfig.id}
              onChange={(e) => {
                setActiveTreeId(e.target.value);
                setSelectedNode(null);
                setHistPage(1);
              }}
              className="px-3 py-2 bg-[#efebe0]/60 border border-[#d8d1c2] rounded-xl text-xs font-semibold text-[#143f2c]"
            >
              {matrixTrees.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.treeName} ({t.positionsPerParent}×{t.maxDepth})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setIsHeadModalOpen(!isHeadModalOpen);
                setIsNewTreeOpen(false);
              }}
              className="min-h-[38px] px-3 py-1.5 bg-[#efebe0] hover:bg-[#ebe4d4] border border-[#d8d1c2] text-[#143f2c] text-xs font-semibold rounded-xl flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Crown className="w-3.5 h-3.5 text-amber-600" />
              <span>Set / Reassign Head</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsNewTreeOpen(!isNewTreeOpen);
                setIsHeadModalOpen(false);
              }}
              className="min-h-[38px] px-3 py-1.5 bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] text-xs font-semibold rounded-xl flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Tree</span>
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 bg-[#efebe0] p-1 rounded-xl print:hidden">
          {(
            [
              { id: 'builder', label: 'Matrix Tree Builder', icon: Network },
              { id: 'placement', label: 'Member Placement', icon: UserPlus },
              { id: 'structure_config', label: 'Structure Config', icon: Sliders },
              { id: 'reports', label: 'Tree Reports & History', icon: BarChart3 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubView(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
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

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs flex items-center justify-between gap-3 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline font-semibold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Optional New Tree Creator Form */}
      {isNewTreeOpen && (
        <form
          onSubmit={handleCreateNewTree}
          className="bg-white border border-[#c6a87b]/30 rounded-2xl p-4 shadow-2xs grid grid-cols-1 md:grid-cols-5 gap-3 items-end text-xs"
        >
          <div className="md:col-span-2">
            <label className="block font-semibold text-[#143f2c] mb-1">New Tree Name</label>
            <input
              type="text"
              required
              value={newTreeName}
              onChange={(e) => setNewTreeName(e.target.value)}
              placeholder="e.g., 3x6 Primary Matrix Tree"
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#143f2c] mb-1">Matrix Type</label>
            <select
              value={newTreeType}
              onChange={(e) => setNewTreeType(e.target.value as MatrixStructureType)}
              className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
            >
              <option value="ternary_matrix">Ternary Matrix</option>
              <option value="quad_matrix">Quad (4-Wide) Matrix</option>
              <option value="forced_matrix">Forced Matrix</option>
              <option value="unilevel">Unilevel</option>
              <option value="custom">Custom Structure</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Width (1–12)</label>
              <input
                type="number"
                min={1}
                max={12}
                value={newTreeWidth}
                onChange={(e) => setNewTreeWidth(Number(e.target.value))}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Levels</label>
              <input
                type="number"
                min={1}
                max={20}
                value={newTreeDepth}
                onChange={(e) => setNewTreeDepth(Number(e.target.value))}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 min-h-[38px] px-3 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-semibold rounded-xl cursor-pointer"
            >
              Create Tree
            </button>
            <button
              type="button"
              onClick={() => setIsNewTreeOpen(false)}
              className="min-h-[38px] px-3 py-2 border border-[#d8d1c2] text-slate-600 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Optional Authorized Set / Reassign Tree Head Form */}
      {isHeadModalOpen && (
        <form
          onSubmit={handleConfirmReassignHead}
          className="bg-white border border-amber-300 rounded-2xl p-4 shadow-2xs space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <div className="font-bold text-[#143f2c] flex items-center gap-2">
              <Crown className="w-4 h-4 text-amber-600" />
              <span>Authorized Set / Reassign Tree Head ({activeTreeConfig.treeName})</span>
            </div>
            <button
              type="button"
              onClick={() => setIsHeadModalOpen(false)}
              className="text-slate-400 hover:text-slate-700 font-semibold cursor-pointer"
            >
              Close
            </button>
          </div>
          <p className="text-[11px] text-slate-600">
            Assign an unplaced eligible member as the new root head (or swap positions with an existing placed node without orphaning children).
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Select New Tree Head Member *</label>
              <select
                value={headCandidateId}
                onChange={(e) => setHeadCandidateId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
              >
                <option value="">-- Select Active Member --</option>
                {headEligibleMembers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.serialNumber} · {c.name} {c.id === activeTreeConfig.headCustomerId ? '(Current Head)' : placedCustomerIds.has(c.id) ? '(Placed — Swap)' : '(Unplaced)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Audit Reason *</label>
              <input
                type="text"
                required
                value={headReason}
                onChange={(e) => setHeadReason(e.target.value)}
                placeholder="e.g., Leadership assignment approved by owner"
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
              />
            </div>
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={headAuthConfirmed}
                  onChange={(e) => setHeadAuthConfirmed(e.target.checked)}
                />
                <span>Confirm Admin Authorization</span>
              </label>
              <button
                type="submit"
                disabled={!headAuthConfirmed || !headCandidateId}
                className="min-h-[38px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold rounded-xl cursor-pointer"
              >
                Confirm Tree Head
              </button>
            </div>
          </div>
        </form>
      )}

      {/* =================================================================== */}
      {/* SUBVIEW 1: INTERACTIVE MATRIX TREE BUILDER                           */}
      {/* =================================================================== */}
      {subView === 'builder' && (
        <div className="space-y-4">
          {/* Position Summary Strip + Member Search */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="bg-white border border-[#d8d1c2] rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Occupied Positions</div>
              <div className="text-lg font-bold font-mono text-[#143f2c] tabular-nums">
                {positionSummary.occupied.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="bg-white border border-[#d8d1c2] rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Available (Tree)</div>
              <div className="text-lg font-bold font-mono text-[#143f2c] tabular-nums">
                {positionSummary.availableLabel}
              </div>
            </div>
            <div className="bg-white border border-[#d8d1c2] rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Open Direct Slots</div>
              <div className="text-lg font-bold font-mono text-amber-700 tabular-nums">
                {positionSummary.openDirectSlots.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="bg-white border border-[#d8d1c2] rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Complete Parents</div>
              <div className="text-lg font-bold font-mono text-emerald-700 tabular-nums">
                {positionSummary.completeParents.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="bg-white border border-[#d8d1c2] rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Incomplete Parents</div>
              <div className="text-lg font-bold font-mono text-slate-700 tabular-nums">
                {positionSummary.incompleteParents.toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-3 shadow-2xs space-y-2 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberSearchQuery}
                  onChange={(e) => setMemberSearchQuery(e.target.value)}
                  placeholder="Search placed members by name, Serial ID, business name, phone, or branch path..."
                  className="w-full pl-9 pr-8 py-2 bg-[#efebe0]/40 border border-[#d8d1c2] rounded-xl text-xs focus:bg-white focus:outline-none focus:border-[#143f2c]"
                />
                {memberSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setMemberSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#143f2c] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <span className="text-[11px] text-slate-500 font-mono whitespace-nowrap">
                {memberSearchQuery.trim()
                  ? `${searchResults.length} match(es)`
                  : `${displayNodes.length} total placed`}
              </span>
            </div>

            {memberSearchQuery.trim() && (
              <div className="max-h-48 overflow-y-auto divide-y divide-[#d8d1c2]/60 border border-[#d8d1c2] rounded-xl bg-[#efebe0]/20">
                {searchResults.length === 0 ? (
                  <div className="p-3 text-center text-slate-500">
                    No placed members match &ldquo;{memberSearchQuery.trim()}&rdquo;.
                  </div>
                ) : (
                  searchResults.map((n) => (
                    <button
                      key={n.customerId}
                      type="button"
                      onClick={() => handleSelectMatrixNode(n)}
                      className="w-full text-left px-3 py-2 hover:bg-[#efebe0] flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                    >
                      <div>
                        <span className="font-mono font-bold text-[#143f2c]">{n.customerSerial}</span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="font-semibold text-slate-800">{n.customerName}</span>
                        {customerById.get(n.customerId)?.businessName && (
                          <span className="text-slate-500 ml-1.5">
                            ({customerById.get(n.customerId)?.businessName})
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-slate-600">
                        L{n.depth} · {n.branchPath} · {(n.childCustomerIds || []).length}/{activeTreeConfig.positionsPerParent} filled
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-4 gap-4 items-start">
          <div className={selectedNode ? 'xl:col-span-3' : 'xl:col-span-4'}>
            <InteractiveMatrixTreeCanvas
              treeConfig={activeTreeConfig}
              nodes={treeNodes}
              customers={customers}
              mode="admin"
              selectedCustomerId={selectedNode?.customerId}
              onSelectNode={handleSelectMatrixNode}
              onSelectEmptySlot={handleEmptySlotClicked}
            />
          </div>

          {/* Right Node Inspector & Placement Editor Panel */}
          {selectedNode && (
            <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-4 text-xs">
              <div className="flex items-start justify-between gap-2 border-b border-[#d8d1c2] pb-3">
                <div>
                  <div className="font-mono font-bold text-sm text-[#143f2c]">
                    {selectedNode.customerSerial}
                  </div>
                  <div className="font-semibold text-[#26364A]">{selectedNode.customerName}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                    Package {selectedNode.customerCategory} · {selectedNode.statusLabel}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedNode(null)}
                  className="text-slate-400 hover:text-slate-700 font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Level / Depth</span>
                  <span className="font-mono font-semibold">Level {selectedNode.depth}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Branch & Path</span>
                  <span className="font-mono font-semibold">
                    {selectedNode.rootBranchLabel} ({selectedNode.branchPath})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Position Slot</span>
                  <span className="font-mono font-semibold">#{selectedNode.positionIndex}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Placement Parent</span>
                  <span className="font-mono font-semibold text-[#143f2c]">
                    {selectedNode.parentSerial || 'TREE HEAD (Root)'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Direct Sponsor</span>
                  <span className="font-mono font-semibold text-[#143f2c]">
                    {selectedNode.sponsorSerial || 'None / Root'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Direct Children</span>
                  <span className="font-mono font-semibold">
                    {selectedNode.childCustomerIds.length} / {activeTreeConfig.positionsPerParent}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 border-t border-[#d8d1c2] space-y-2">
                {selectedNode.childCustomerIds.length < activeTreeConfig.positionsPerParent && (
                  <button
                    type="button"
                    onClick={() => {
                      const occupied = getOccupiedSlotsForParent(selectedNode.customerId);
                      let firstOpen = 1;
                      for (let s = 1; s <= activeTreeConfig.positionsPerParent; s++) {
                        if (!occupied.has(s)) {
                          firstOpen = s;
                          break;
                        }
                      }
                      handleEmptySlotClicked(selectedNode, firstOpen);
                    }}
                    className="w-full min-h-[38px] px-3 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-semibold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add Member Under {selectedNode.customerSerial}</span>
                  </button>
                )}

                {onInspectIncomeProfile && (
                  <button
                    type="button"
                    onClick={() => onInspectIncomeProfile(selectedNode.customerId)}
                    className="w-full min-h-[38px] px-3 py-2 bg-[#c6a87b] hover:bg-[#b89768] text-[#143f2c] font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>View Income Profile ({selectedNode.customerSerial})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsMoveOpen(!isMoveOpen)}
                  className="w-full min-h-[38px] px-3 py-2 bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] font-semibold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Move className="w-3.5 h-3.5" />
                  <span>Edit Placement (Authorized)</span>
                </button>
              </div>

              {/* Authorized Edit Placement Form */}
              {isMoveOpen && (
                <form onSubmit={handleConfirmMovePlacement} className="pt-3 border-t border-[#d8d1c2] space-y-3">
                  <div className="font-bold text-[#143f2c] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#143f2c]" />
                    <span>Edit Member Placement</span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">New Placement Parent</label>
                    <select
                      value={moveNewParentId}
                      onChange={(e) => {
                        const nextParentId = e.target.value;
                        setMoveNewParentId(nextParentId);
                        if (nextParentId) {
                          const occupied = getOccupiedSlotsForParent(nextParentId, selectedNode.customerId);
                          for (let s = 1; s <= activeTreeConfig.positionsPerParent; s++) {
                            if (!occupied.has(s)) {
                              setMoveNewPosIdx(s);
                              break;
                            }
                          }
                        }
                      }}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                    >
                      <option value="">-- Root / Head (if empty) --</option>
                      {treeNodes
                        .filter((n) => n.customerId !== selectedNode.customerId && !selectedDescendants.has(n.customerId))
                        .map((n) => (
                          <option key={n.customerId} value={n.customerId}>
                            {n.customerSerial} · {n.customerName} (L{n.depth}, {n.branchPath})
                          </option>
                        ))}
                    </select>
                  </div>

                  {moveNewParentId && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Position Under New Parent</label>
                      <select
                        value={moveNewPosIdx}
                        onChange={(e) => setMoveNewPosIdx(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
                      >
                        {Array.from({ length: activeTreeConfig.positionsPerParent }, (_, i) => i + 1).map((slot) => {
                          const occupied = getOccupiedSlotsForParent(moveNewParentId, selectedNode.customerId);
                          const isTaken = occupied.has(slot);
                          return (
                            <option key={slot} value={slot} disabled={isTaken}>
                              Position #{slot} {isTaken ? '(Occupied)' : '(Available)'}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Sponsor Relationship</label>
                    <select
                      value={moveNewSponsorId}
                      onChange={(e) => setMoveNewSponsorId(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                    >
                      <option value="__KEEP__">-- Keep Existing Sponsor --</option>
                      <option value="__CLEAR__">-- Clear Sponsor (None) --</option>
                      {activeMembersForSponsor
                        .filter((c) => c.id !== selectedNode.customerId)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.serialNumber} · {c.name}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Audit Reason *</label>
                    <input
                      type="text"
                      required
                      value={moveReason}
                      onChange={(e) => setMoveReason(e.target.value)}
                      placeholder="e.g., Branch correction approved by owner"
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                    />
                  </div>

                  <label className="flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={moveAuthConfirmed}
                      onChange={(e) => setMoveAuthConfirmed(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>I confirm Admin authorization to modify placement and record audit trail.</span>
                  </label>

                  <button
                    type="submit"
                    disabled={!moveAuthConfirmed || !moveReason.trim()}
                    className="w-full min-h-[38px] px-3 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold rounded-xl cursor-pointer"
                  >
                    Confirm & Save Placement Move
                  </button>
                </form>
              )}
            </div>
          )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUBVIEW 2: MEMBER PLACEMENT & ADD NEW MEMBER TO TREE                 */}
      {/* =================================================================== */}
      {subView === 'placement' && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d8d1c2] pb-4">
            <div>
              <h3 className="text-sm font-bold text-[#143f2c]">Member Creation & Matrix Placement</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Sponsor and Placement Parent are stored independently. Adding a member to the tree never generates a commission without a qualifying transaction.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#efebe0] rounded-xl">
              <button
                type="button"
                onClick={() => setPlacementModeTab('new_member')}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer whitespace-nowrap ${
                  placementModeTab === 'new_member' ? 'bg-white text-[#143f2c] shadow-2xs' : 'text-slate-600'
                }`}
              >
                Add New Member & Place in Tree
              </button>
              <button
                type="button"
                onClick={() => setPlacementModeTab('existing_member')}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer whitespace-nowrap ${
                  placementModeTab === 'existing_member' ? 'bg-white text-[#143f2c] shadow-2xs' : 'text-slate-600'
                }`}
              >
                Place Existing Member ({unplacedEligibleCustomers.length})
              </button>
            </div>
          </div>

          {placementModeTab === 'new_member' ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g., Aarav Maharjan"
                    className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Business / Boutique Name</label>
                  <input
                    type="text"
                    value={newBusiness}
                    onChange={(e) => setNewBusiness(e.target.value)}
                    placeholder="e.g., Eleva Partner Silk House"
                    className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="98XXXXXXXX"
                    className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">City / Region</label>
                  <input
                    type="text"
                    value={newCity}
                    onChange={(e) => setNewCity(e.target.value)}
                    placeholder="Surat"
                    className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Package / Category *</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as CustomerCategory)}
                    className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-semibold"
                  >
                    {activeTreeConfig.eligibleCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        Package {cat} (Eligible for {activeTreeConfig.treeName})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Auto-Generated Unique Serial</label>
                  <input
                    type="text"
                    readOnly
                    value={nextSerialPreview}
                    className="w-full px-3 py-2 bg-[#efebe0] border border-[#d8d1c2] rounded-xl font-mono font-bold text-[#143f2c]"
                  />
                </div>
              </div>

              {/* Separate Sponsor & Placement Parent Controls */}
              <div className="pt-4 border-t border-[#d8d1c2] grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Sponsor (Stored Separately from Parent)
                  </label>
                  <select
                    value={newSponsorId}
                    onChange={(e) => setNewSponsorId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                  >
                    <option value="">-- Direct / No Sponsor --</option>
                    {activeMembersForSponsor.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.serialNumber} · {c.name} (Pkg {c.category})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Placement Rule</label>
                  <select
                    value={newPlacementMethod}
                    onChange={(e) => setNewPlacementMethod(e.target.value as 'manual' | 'automatic_bfs')}
                    disabled={treeNodes.length === 0}
                    className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                  >
                    <option value="manual">Manual Parent & Exact Position</option>
                    <option value="automatic_bfs">Automatic Next Available Slot (BFS)</option>
                  </select>
                </div>

                {treeNodes.length === 0 ? (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Tree Position</label>
                    <div className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl font-semibold text-emerald-800">
                      First Member · Will Become Tree Head (Level 0)
                    </div>
                  </div>
                ) : newPlacementMethod === 'manual' ? (
                  <>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Placement Parent *</label>
                      <select
                        value={newParentId}
                        onChange={(e) => {
                          setNewParentId(e.target.value);
                          const occupied = getOccupiedSlotsForParent(e.target.value);
                          for (let s = 1; s <= activeTreeConfig.positionsPerParent; s++) {
                            if (!occupied.has(s)) {
                              setNewSlotIndex(s);
                              break;
                            }
                          }
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                      >
                        <option value="">-- Select Placement Parent --</option>
                        {treeNodes.map((n) => (
                          <option key={n.customerId} value={n.customerId}>
                            {n.customerSerial} · {n.customerName} (L{n.depth}, {n.childCustomerIds.length}/{activeTreeConfig.positionsPerParent} used)
                          </option>
                        ))}
                      </select>
                    </div>

                    {newParentId && (
                      <div className="md:col-span-3">
                        <label className="block font-semibold text-slate-700 mb-2">
                          Available & Occupied Positions Under {treeNodes.find((n) => n.customerId === newParentId)?.customerSerial}
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {Array.from({ length: activeTreeConfig.positionsPerParent }, (_, idx) => idx + 1).map((slot) => {
                            const occupied = getOccupiedSlotsForParent(newParentId).has(slot);
                            const active = newSlotIndex === slot && !occupied;
                            return (
                              <button
                                key={slot}
                                type="button"
                                disabled={occupied}
                                onClick={() => setNewSlotIndex(slot)}
                                className={`px-3.5 py-2 rounded-xl border font-mono text-xs font-semibold transition-colors ${
                                  occupied
                                    ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                    : active
                                    ? 'bg-[#143f2c] border-[#143f2c] text-white cursor-pointer'
                                    : 'bg-white border-[#d8d1c2] text-[#143f2c] hover:border-[#c6a87b] cursor-pointer'
                                }`}
                              >
                                Pos #{slot} · {occupied ? 'Occupied' : 'Empty'}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Auto-Placement Target</label>
                    <div className="px-3 py-2 bg-[#efebe0] border border-[#d8d1c2] rounded-xl text-[#143f2c] font-medium">
                      Automatic first empty BFS slot ({activeTreeConfig.positionsPerParent}-wide)
                    </div>
                  </div>
                )}
              </div>

              {/* Step 8: Review Placement Before Saving */}
              {!isNewReviewOpen ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      if (!newName.trim()) {
                        setFeedback({ type: 'error', text: 'Enter member name before reviewing placement.' });
                        return;
                      }
                      if (treeNodes.length > 0 && newPlacementMethod === 'manual' && !newParentId) {
                        setFeedback({ type: 'error', text: 'Select a Placement Parent or switch to Automatic BFS.' });
                        return;
                      }
                      setIsNewReviewOpen(true);
                    }}
                    className="min-h-[40px] px-5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Review Member & Placement</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-[#efebe0]/70 border border-[#c6a87b]/30 space-y-3">
                  <div className="font-bold text-[#143f2c]">Pre-Creation Placement Review</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono text-[11px]">
                    <div>
                      <span className="text-slate-500 block">Member</span>
                      <strong>
                        {nextSerialPreview} · {newName}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Package</span>
                      <strong>Tier {newCategory}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Sponsor</span>
                      <strong>
                        {newSponsorId
                          ? activeMembersForSponsor.find((c) => c.id === newSponsorId)?.serialNumber
                          : 'Direct'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Placement Target</span>
                      <strong>
                        {treeNodes.length === 0
                          ? 'TREE HEAD (Level 0)'
                          : newPlacementMethod === 'automatic_bfs'
                          ? 'Auto BFS First Open Slot'
                          : `${treeNodes.find((n) => n.customerId === newParentId)?.customerSerial} -> Pos #${newSlotIndex}`}
                      </strong>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsNewReviewOpen(false)}
                      className="px-4 py-2 border border-[#d8d1c2] bg-white rounded-xl font-semibold cursor-pointer"
                    >
                      Back to Edit
                    </button>
                    <button
                      type="button"
                      onClick={handleCreateAndPlaceNewMember}
                      className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl cursor-pointer"
                    >
                      Confirm, Create Member & View in Tree
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handlePlaceExistingMember} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Select Unplaced Eligible Member *</label>
                  <select
                    value={exCustomerId}
                    onChange={(e) => setExCustomerId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                  >
                    <option value="">-- Select Member --</option>
                    {unplacedEligibleCustomers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.serialNumber} · {c.name} (Pkg {c.category})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Sponsor (Separate from Parent)</label>
                  <select
                    value={exSponsorId}
                    onChange={(e) => setExSponsorId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                  >
                    <option value="">-- Direct / None --</option>
                    {activeMembersForSponsor
                      .filter((c) => c.id !== exCustomerId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.serialNumber} · {c.name}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Placement Mode</label>
                  <select
                    value={exPlacementMethod}
                    onChange={(e) => setExPlacementMethod(e.target.value as 'manual' | 'automatic_bfs')}
                    disabled={treeNodes.length === 0}
                    className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                  >
                    <option value="manual">Manual Parent & Slot</option>
                    <option value="automatic_bfs">Automatic BFS Spillover</option>
                  </select>
                </div>

                {treeNodes.length > 0 && exPlacementMethod === 'manual' && (
                  <>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Placement Parent *</label>
                      <select
                        value={exParentId}
                        onChange={(e) => {
                          setExParentId(e.target.value);
                          const occ = getOccupiedSlotsForParent(e.target.value);
                          for (let s = 1; s <= activeTreeConfig.positionsPerParent; s++) {
                            if (!occ.has(s)) {
                              setExSlotIndex(s);
                              break;
                            }
                          }
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                      >
                        <option value="">-- Select Placement Parent --</option>
                        {treeNodes.map((n) => (
                          <option key={n.customerId} value={n.customerId}>
                            {n.customerSerial} · {n.customerName} (L{n.depth}, {n.childCustomerIds.length}/{activeTreeConfig.positionsPerParent})
                          </option>
                        ))}
                      </select>
                    </div>

                    {exParentId && (
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Exact Position Slot</label>
                        <select
                          value={exSlotIndex}
                          onChange={(e) => setExSlotIndex(Number(e.target.value))}
                          className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
                        >
                          {Array.from({ length: activeTreeConfig.positionsPerParent }, (_, idx) => idx + 1).map((slot) => {
                            const occupied = getOccupiedSlotsForParent(exParentId).has(slot);
                            return (
                              <option key={slot} value={slot} disabled={occupied}>
                                Position #{slot} {occupied ? '(Occupied)' : '(Empty)'}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="min-h-[40px] px-5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold rounded-xl cursor-pointer"
                >
                  {treeNodes.length === 0 ? 'Assign as Tree Head (Root)' : 'Place Member in Matrix'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUBVIEW 3: CONFIGURABLE MATRIX STRUCTURE                             */}
      {/* =================================================================== */}
      {subView === 'structure_config' && (
        <form
          onSubmit={handleSaveStructureConfig}
          className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-5 text-xs"
        >
          <div>
            <h3 className="text-sm font-bold text-[#143f2c]">Configurable Matrix Structure Rules</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tree width (positions per parent), depth, placement strategy, branch labels, and package eligibility follow Admin settings without any hardcoded layout.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tree Name</label>
              <input
                type="text"
                value={cfgName}
                onChange={(e) => setCfgName(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Matrix Type</label>
              <select
                value={cfgType}
                onChange={(e) => setCfgType(e.target.value as MatrixStructureType)}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
              >
                <option value="ternary_matrix">Ternary Matrix (e.g. 3 positions)</option>
                <option value="quad_matrix">Quad Matrix (e.g. 4 positions)</option>
                <option value="forced_matrix">Forced Single-Line Spillover</option>
                <option value="unilevel">Unilevel</option>
                <option value="custom">Custom Configurable Matrix</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Positions Under Each Member (1–12)</label>
              <input
                type="number"
                min={1}
                max={12}
                value={cfgWidth}
                onChange={(e) => setCfgWidth(Number(e.target.value))}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Maximum Tree Depth / Levels (1–20)</label>
              <input
                type="number"
                min={1}
                max={20}
                value={cfgDepth}
                onChange={(e) => setCfgDepth(Number(e.target.value))}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Default Placement Mode</label>
              <select
                value={cfgPlacementMode}
                onChange={(e) => setCfgPlacementMode(e.target.value as MatrixPlacementMode)}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
              >
                <option value="manual">Manual Admin Placement</option>
                <option value="automatic_bfs">Automatic BFS Spillover</option>
                <option value="hybrid">Hybrid (Manual Default + Optional Auto)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Branch Identification Style</label>
              <select
                value={cfgLabelStyle}
                onChange={(e) => setCfgLabelStyle(e.target.value as 'numeric' | 'alphabetical')}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
              >
                <option value="numeric">Numeric (Branch 1, B1.2...)</option>
                <option value="alphabetical">Alphabetical (Branch A, BA.B...)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-2">
            <div>
              <span className="font-semibold text-slate-700 block mb-1.5">Eligible Member Packages</span>
              <div className="flex flex-wrap gap-3">
                {(['C', 'B', 'F'] as CustomerCategory[]).map((cat) => {
                  const isLocked = cat === 'F';
                  const isChecked = cfgEligibleCats.includes(cat);
                  return (
                    <label
                      key={cat}
                      className={`flex items-center gap-1.5 font-semibold ${
                        isLocked ? 'opacity-55 cursor-not-allowed text-slate-500' : 'cursor-pointer text-[#143f2c]'
                      }`}
                      title={
                        isLocked
                          ? 'Package F commission remains locked until Premium qualification (4 direct valid Package C partners)'
                          : undefined
                      }
                    >
                      <input
                        type="checkbox"
                        disabled={isLocked}
                        checked={isChecked}
                        onChange={(e) => {
                          if (isLocked) return;
                          if (e.target.checked) {
                            setCfgEligibleCats((prev) => Array.from(new Set([...prev, cat])));
                          } else {
                            setCfgEligibleCats((prev) => {
                              const next = prev.filter((x) => x !== cat);
                              return next.length > 0 ? next : ['C'];
                            });
                          }
                        }}
                      />
                      <span>
                        Package {cat}
                        {cat === 'F' ? ' (Locked until Premium)' : ' (Matrix Eligible)'}
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Package C (₹1,01,000) and Package B (₹35,000) are Matrix eligible. Package F (₹7,000) receives no Matrix commission until earning Premium status (4 direct active paid Package C partners).
              </p>
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgAutoSpill}
                onChange={(e) => setCfgAutoSpill(e.target.checked)}
              />
              <span className="font-medium text-slate-700">Allow optional automatic BFS spillover</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgSponsorActive}
                onChange={(e) => setCfgSponsorActive(e.target.checked)}
              />
              <span className="font-medium text-slate-700">Require Sponsor to be Active/Approved</span>
            </label>
          </div>

          <div className="flex justify-end pt-3 border-t border-[#d8d1c2]">
            <button
              type="submit"
              className="min-h-[40px] px-5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold rounded-xl cursor-pointer"
            >
              Save Matrix Structure Settings
            </button>
          </div>
        </form>
      )}

      {/* =================================================================== */}
      {/* SUBVIEW 4: TREE REPORTS & PLACEMENT HISTORY AUDIT LOG                */}
      {/* =================================================================== */}
      {subView === 'reports' && (
        <div className="space-y-5 text-xs">
          {/* Print-only Branded Report Header */}
          <div className="hidden print:flex items-center justify-between border-b-2 border-[#143f2c] pb-3 mb-2">
            <CompanyBrandMark
              logoUrl={settings.companyLogoUrl}
              companyName={settings.tradingName || settings.businessName}
              slogan={settings.slogan}
              variant="print"
              size="md"
            />
            <div className="text-right text-[11px] text-slate-600">
              <div className="font-bold text-[#143f2c]">Matrix Plan Report — {activeTreeConfig.treeName}</div>
              <div>Structure: {activeTreeConfig.positionsPerParent} positions/node × {activeTreeConfig.maxDepth} levels</div>
              <div>Printed: {new Date().toLocaleString('en-IN')}</div>
            </div>
          </div>

          {/* Export / Print Toolbar & Occupancy Summary */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#143f2c]">
                  Matrix Position Summary — {activeTreeConfig.treeName}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Live occupancy, completion, and availability computed from configured {activeTreeConfig.positionsPerParent}×{activeTreeConfig.maxDepth} rules.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer mr-1">
                  <input
                    type="checkbox"
                    checked={showEmptyLevels}
                    onChange={(e) => setShowEmptyLevels(e.target.checked)}
                  />
                  <span>Show empty configured levels</span>
                </label>
                <button
                  type="button"
                  onClick={handleExportMatrixCsv}
                  className="min-h-[36px] px-3 py-1.5 bg-[#efebe0] hover:bg-[#c6a87b]/25 border border-[#d8d1c2] text-[#143f2c] font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintMatrixReport}
                  className="min-h-[36px] px-3 py-1.5 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Report</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="p-3 rounded-xl bg-[#efebe0]/50 border border-[#d8d1c2]">
                <div className="text-[11px] text-slate-500">Total Capacity</div>
                <div className="font-mono font-bold text-[#143f2c] text-sm tabular-nums mt-0.5">
                  {positionSummary.totalCapacityLabel}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#efebe0]/50 border border-[#d8d1c2]">
                <div className="text-[11px] text-slate-500">Occupied</div>
                <div className="font-mono font-bold text-[#143f2c] text-sm tabular-nums mt-0.5">
                  {positionSummary.occupied.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#efebe0]/50 border border-[#d8d1c2]">
                <div className="text-[11px] text-slate-500">Available</div>
                <div className="font-mono font-bold text-[#143f2c] text-sm tabular-nums mt-0.5">
                  {positionSummary.availableLabel}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                <div className="text-[11px] text-amber-800">Open Direct Slots</div>
                <div className="font-mono font-bold text-amber-900 text-sm tabular-nums mt-0.5">
                  {positionSummary.openDirectSlots.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <div className="text-[11px] text-emerald-800">Complete Parents</div>
                <div className="font-mono font-bold text-emerald-900 text-sm tabular-nums mt-0.5">
                  {positionSummary.completeParents.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-600">Incomplete Parents</div>
                <div className="font-mono font-bold text-slate-900 text-sm tabular-nums mt-0.5">
                  {positionSummary.incompleteParents.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            {positionSummary.openDirectSlots > 0 && (
              <div className="p-3.5 rounded-xl bg-[#efebe0]/75 border border-[#c6a87b]/60 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold text-[#143f2c]">
                    Empty Position Alerts: {positionSummary.openDirectSlots.toLocaleString('en-IN')} open direct slot{positionSummary.openDirectSlots === 1 ? '' : 's'} across {positionSummary.incompleteParents.toLocaleString('en-IN')} parent node{positionSummary.incompleteParents === 1 ? '' : 's'}
                  </div>
                  <p className="text-[11px] text-[#143f2c]/75 mt-0.5">
                    Empty positions never generate projected or imaginary income. Review top incomplete parents below:
                  </p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {displayNodes
                      .filter(
                        (n) =>
                          n.depth < activeTreeConfig.maxDepth &&
                          (n.childCustomerIds || []).length < activeTreeConfig.positionsPerParent
                      )
                      .slice(0, 6)
                      .map((n) => {
                        const open = activeTreeConfig.positionsPerParent - (n.childCustomerIds || []).length;
                        return (
                          <span
                            key={n.customerId}
                            className="px-2 py-0.5 rounded bg-white border border-[#c6a87b]/40 font-mono text-[10px] text-[#143f2c]"
                          >
                            {n.customerSerial} · L{n.depth} ({open} open)
                          </span>
                        );
                      })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Level-wise + Branch-wise Breakdown */}
          <div className="grid grid-cols-1 gap-4">
            <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
              <div className="p-4 border-b border-[#d8d1c2] flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#143f2c]" />
                <h3 className="text-sm font-bold text-[#143f2c]">Level-Wise Occupancy & Completion Report</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
                    <tr>
                      <th className="py-2.5 px-3">Level</th>
                      <th className="py-2.5 px-3 text-right">Max Slots</th>
                      <th className="py-2.5 px-3 text-right">Occupied</th>
                      <th className="py-2.5 px-3 text-right">Available</th>
                      <th className="py-2.5 px-3 text-right">Eligible</th>
                      <th className="py-2.5 px-3 text-right">Ineligible</th>
                      <th className="py-2.5 px-3 text-right">Complete</th>
                      <th className="py-2.5 px-3 text-right">Incomplete</th>
                      <th className="py-2.5 px-3 text-right">Open Direct</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#d8d1c2]">
                    {levelBreakdown.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-6 text-center text-slate-500">
                          No levels configured yet.
                        </td>
                      </tr>
                    ) : (
                      levelBreakdown.map((row) => (
                        <tr key={row.level} className="hover:bg-[#efebe0]/50">
                          <td className="py-2.5 px-3 font-mono font-bold text-[#143f2c]">Level {row.level}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {row.maxTheoreticalLabel}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#143f2c]">
                            {row.total.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {row.availableLabel}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                            {row.eligible.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700 font-semibold">
                            {row.ineligible.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                            {row.completeParents.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                            {row.incompleteParents.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#143f2c]">
                            {row.openDirectSlots.toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
              <div className="p-4 border-b border-[#d8d1c2] flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-[#143f2c]" />
                <h3 className="text-sm font-bold text-[#143f2c]">Branch-Wise Structure Summary</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
                    <tr>
                      <th className="py-2.5 px-4">Branch / Root</th>
                      <th className="py-2.5 px-4 text-right">Total Members</th>
                      <th className="py-2.5 px-4 text-right">Eligible</th>
                      <th className="py-2.5 px-4 text-right">Ineligible</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#d8d1c2]">
                    {branchBreakdown.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-slate-500">
                          No branches active yet.
                        </td>
                      </tr>
                    ) : (
                      branchBreakdown.map((b) => (
                        <tr key={b.branch} className="hover:bg-[#efebe0]/50">
                          <td className="py-2.5 px-4 font-semibold text-[#143f2c]">{b.branch}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">{b.total}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                            {b.eligible}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-700 font-semibold">
                            {b.ineligible}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
              <div className="p-4 border-b border-[#d8d1c2] flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#143f2c]">
                  Member Qualification &amp; Commission Eligibility ({displayNodes.length})
                </h3>
                <span className="text-[11px] text-slate-500">
                  Commissions require qualifying verified transactions; empty positions never earn income.
                </span>
              </div>
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2] sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">User ID</th>
                      <th className="py-2.5 px-3">Member</th>
                      <th className="py-2.5 px-3">Level</th>
                      <th className="py-2.5 px-3">Package</th>
                      <th className="py-2.5 px-3 text-right">Slots Filled</th>
                      <th className="py-2.5 px-3">Qualification Status</th>
                      <th className="py-2.5 px-3">Commission Eligibility</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#d8d1c2]">
                    {displayNodes.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-slate-500">
                          No matrix members placed yet.
                        </td>
                      </tr>
                    ) : (
                      displayNodes.slice(0, 100).map((n) => (
                        <tr key={n.customerId} className="hover:bg-[#efebe0]/50">
                          <td className="py-2 px-3 font-mono font-bold text-[#143f2c]">
                            {n.customerSerial}
                          </td>
                          <td className="py-2 px-3 font-semibold text-[#143f2c]">
                            {n.customerName}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums">L{n.depth}</td>
                          <td className="py-2 px-3 font-mono font-semibold">{n.customerCategory}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">
                            {(n.childCustomerIds || []).length}/{activeTreeConfig.positionsPerParent}
                          </td>
                          <td className="py-2 px-3 text-slate-700">{n.statusLabel}</td>
                          <td className="py-2 px-3 font-semibold">
                            {n.isEligible ? (
                              <span className="text-emerald-800">Eligible</span>
                            ) : (
                              <span className="text-rose-700">Ineligible / Locked</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Placement Audit History Log */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
            <div className="p-4 border-b border-[#d8d1c2] flex items-center gap-2">
              <History className="w-4 h-4 text-[#143f2c]" />
              <h3 className="text-sm font-bold text-[#143f2c]">
                Placement History & Authorization Trail ({filteredTreeHistory.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#d8d1c2]">
                  <tr>
                    <th className="py-2.5 px-4">Date & Time</th>
                    <th className="py-2.5 px-4">Member</th>
                    <th className="py-2.5 px-4">Action</th>
                    <th className="py-2.5 px-4">Previous Branch / Pos</th>
                    <th className="py-2.5 px-4">New Branch / Pos</th>
                    <th className="py-2.5 px-4">Reason & Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#d8d1c2]">
                  {filteredTreeHistory.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        No placement history entries recorded yet.
                      </td>
                    </tr>
                  ) : (
                    filteredTreeHistory
                      .slice(
                        (Math.min(histPage, Math.max(1, Math.ceil(filteredTreeHistory.length / histPageSize))) - 1) * histPageSize,
                        Math.min(histPage, Math.max(1, Math.ceil(filteredTreeHistory.length / histPageSize))) * histPageSize
                      )
                      .map((h) => (
                      <tr key={h.id} className="hover:bg-[#efebe0]/50">
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 tabular-nums">
                          {new Date(h.timestamp).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-[#143f2c]">
                          <span className="font-mono">{h.customerSerial}</span> · {h.customerName}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px]">{h.action}</td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">
                          {h.previousBranchPath ? `${h.previousBranchPath} (Pos #${h.previousPositionIndex || '-'})` : 'Unplaced'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] font-semibold text-[#143f2c]">
                          {h.newBranchPath} (L{h.newLevel}, Pos #{h.newPositionIndex || 1})
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {h.reason} <span className="font-mono text-slate-400">· {h.performedBy}</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={Math.min(histPage, Math.max(1, Math.ceil(filteredTreeHistory.length / histPageSize)))}
              totalItems={filteredTreeHistory.length}
              itemsPerPage={histPageSize}
              onPageChange={setHistPage}
              onItemsPerPageChange={setHistPageSize}
              pageSizeOptions={[10, 20, 50, 100]}
            />
          </div>
        </div>
      )}
    </div>
  );
};
