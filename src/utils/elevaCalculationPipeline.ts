/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Authoritative End-to-End Calculation & Accounting Pipeline
 * (Pre-PostgreSQL Phase — reusable directly by Express + PostgreSQL later)
 *
 * Implements strictly ONE authoritative flow using elevaAuthoritativeEngine.ts primitives:
 *   Verified Order
 *     -> Approval
 *     -> Billing
 *     -> Actual Eligible Dispatch (partial dispatch supported; duplicates blocked)
 *     -> BV Ledger (append-only; reversals instead of deletion)
 *     -> Sponsor / 4x6 Matrix (separate Sponsor & Placement Parent; multiple Tree-Line Heads)
 *     -> Rolling 3-Month BV (oldest month drops off when a new month enters)
 *     -> Rank / GPG Qualification (₹2,500 personal / ₹4,500 team @ 41%; 1 PC Shirt + 1 PC Pant max)
 *     -> L1–L6 Income ONLY (5/10/8/7/6/6 = 42% on original package amount; L7+ removed; BLOCKED until ownerApproved === true!)
 *     -> Senior S 2% Override (active+present -> Senior; inactive S. Senior -> Company Pool, NO upline transfer)
 *     -> Company Reserve (non-GPG routes 100%; separate from Company Pool; no 5 pp deduction; no double allocation)
 *     -> Pending Income (NEVER marked Paid merely because calculation completed!)
 *     -> Admin Approval
 *     -> Approved Wallet
 *     -> Actual Payment
 *     -> Paid Status
 *
 * Node.js 22 native strip-only TypeScript compatible (no enums, no namespaces).
 */

import {
  APPROVED_LEVEL_RATES_BPS,
  APPROVED_TOTAL_LEVEL_RATE_BPS,
  AUTHORITATIVE_CATEGORY_RULES,
  AUTHORITATIVE_GPG_DEFAULTS,
  CONFIGURATION_APPROVAL_STATUS,
  DEFAULT_INCOME_LEVELS,
  DEFAULT_MATRIX_WIDTH,
  MAX_COMMISSION_LEVEL,
  OWNER_APPROVED,
  applyBasisPoints,
  calculateSeniorOverrides,
  evaluateAuthoritativeGpg,
  evaluateAuthoritativeRank,
  formatInrFromPaise,
  getRankSpec,
  type AuthBps,
  type AuthPackageCode,
  type AuthPaise,
  type ElevaRankCode,
  type SeniorOverrideCandidate,
} from './elevaAuthoritativeEngine.ts';

export const PIPELINE_ENGINE_VERSION = 'eleva-pipeline-v5-l1-l6-42pct-pre-pg';

// ----------------------------------------------------------------------------
// 1. MISSING CONFIGURATION VALIDATION & VERSIONED ADMIN CONFIG AUDIT HISTORY
// ----------------------------------------------------------------------------

export interface CalculationRuleConfig {
  configVersion: string;
  effectiveFrom: string; // YYYY-MM-DD
  approvedBy: string | null;
  ownerApproved: boolean; // MUST remain false until explicit Owner sign-off!
  levelRatesBps: Array<{ level: number; rateBps: AuthBps }> | null;
  levelRatesApproved: boolean;
  optionalL6Enabled: boolean; // Deprecated extra toggle — L6 is now the final active level in L1–L6
  optionalL6RateBps: AuthBps | null;
  optionalL6Approved: boolean;
  tdsRateBps: AuthBps | null;
  tdsApproved: boolean;
  packageGstBps: Partial<Record<AuthPackageCode, AuthBps>> | null;
  packageGstApproved: boolean;
  dubaiRateBps: AuthBps | null;
  dubaiApproved: boolean;
  packageFSplitApproved: boolean;
  packageFDirectBps?: AuthBps | null;
}

export interface MissingConfigItem {
  key: string;
  label: string;
  status: 'PENDING_LOCKED' | 'INVALID';
  reason: string;
}

export interface ConfigValidationReport {
  configVersion: string;
  status: 'READY' | 'PENDING_LOCKED';
  readyForLivePayout: boolean;
  missingConfigs: MissingConfigItem[];
  checkedAt: string;
}

export interface ConfigAuditHistoryEntry {
  auditId: string;
  configVersion: string;
  effectiveFrom: string;
  actorId: string;
  actorRole: string;
  changedKeys: string[];
  reason: string;
  timestamp: string;
  previousSnapshot: CalculationRuleConfig | null;
  nextSnapshot: CalculationRuleConfig;
}

export const DEFAULT_LOCKED_CALCULATION_CONFIG: CalculationRuleConfig = {
  configVersion: 'cfg-locked-l1-l6-2026-12-v2',
  effectiveFrom: '2026-12-01',
  approvedBy: null,
  ownerApproved: OWNER_APPROVED, // Strictly FALSE — pending owner approval
  levelRatesBps: null, // Locked until Owner confirms final config
  levelRatesApproved: false,
  optionalL6Enabled: false,
  optionalL6RateBps: null,
  optionalL6Approved: false,
  tdsRateBps: null, // Pending 10% vs 11.11% decision
  tdsApproved: false,
  packageGstBps: null, // Pending package-specific GST approval
  packageGstApproved: false,
  dubaiRateBps: null, // Pending Dubai % approval
  dubaiApproved: false,
  packageFSplitApproved: false,
  packageFDirectBps: null,
};

/**
 * Edited 6-level commission structure (L1–L6 = 42% on original package amount).
 * NOT marked Owner Approved (`ownerApproved: false`) — for review & reconciliation only.
 */
export const DEFAULT_EDITED_L1_L6_CONFIG: CalculationRuleConfig = {
  configVersion: 'cfg-edited-l1-l6-42pct-2026-12-v1',
  effectiveFrom: '2026-12-01',
  approvedBy: null,
  ownerApproved: OWNER_APPROVED, // Strictly FALSE — do NOT mark Owner Approved!
  levelRatesBps: APPROVED_LEVEL_RATES_BPS.map(({ level, rateBps }) => ({ level, rateBps })),
  levelRatesApproved: false,
  optionalL6Enabled: false,
  optionalL6RateBps: null,
  optionalL6Approved: false,
  tdsRateBps: null,
  tdsApproved: false,
  packageGstBps: null,
  packageGstApproved: false,
  dubaiRateBps: null,
  dubaiApproved: false,
  packageFSplitApproved: false,
  packageFDirectBps: null,
};

export function validateMlmCalculationConfig(
  config: CalculationRuleConfig,
  nowIso: string = new Date().toISOString()
): ConfigValidationReport {
  const missing: MissingConfigItem[] = [];

  // Mandatory Owner Approval gate — live payout blocked until explicitly approved by Owner
  if (!config.ownerApproved) {
    missing.push({
      key: 'OWNER_APPROVAL_PENDING',
      label: 'Owner Final Approval (PENDING_OWNER_APPROVAL)',
      status: 'PENDING_LOCKED',
      reason: 'Edited L1–L6 (42%) configuration is NOT marked Owner Approved. Live payout execution remains blocked.',
    });
  }

  // Mandatory L1–L6 exact payout percentages (L6 is FINAL — reject L7, L8+)
  if (!config.levelRatesApproved || !Array.isArray(config.levelRatesBps)) {
    missing.push({
      key: 'L1_L6_RATES',
      label: 'L1–L6 Commission Percentages (42% Total)',
      status: 'PENDING_LOCKED',
      reason: 'L1–L6 payout percentages (5/10/8/7/6/6 = 42% on original package amount) require explicit Owner approval before live payout.',
    });
  } else if (config.levelRatesBps.length !== MAX_COMMISSION_LEVEL) {
    missing.push({
      key: 'L1_L6_RATES',
      label: 'L1–L6 Commission Percentages (42% Total)',
      status: 'INVALID',
      reason: `Expected strictly ${MAX_COMMISSION_LEVEL} level rates (L1–L6; L7/L8+ removed), received ${config.levelRatesBps.length}.`,
    });
  } else {
    const levelsSeen = new Set<number>();
    let totalBps = 0;
    for (const row of config.levelRatesBps) {
      if (row.level > MAX_COMMISSION_LEVEL) {
        missing.push({
          key: `L${row.level}_FORBIDDEN`,
          label: `Level ${row.level} Forbidden`,
          status: 'INVALID',
          reason: `Level ${row.level} is removed from active calculation. L${MAX_COMMISSION_LEVEL} is the final commission level.`,
        });
      } else if (
        !Number.isInteger(row.level) ||
        row.level < 1 ||
        levelsSeen.has(row.level) ||
        !Number.isInteger(row.rateBps) ||
        row.rateBps < 0 ||
        row.rateBps > 10000
      ) {
        missing.push({
          key: `L${row.level}_RATE`,
          label: `Level ${row.level} Rate`,
          status: 'INVALID',
          reason: `Level ${row.level} must have a unique integer basis-point rate between 0 and 10000.`,
        });
      } else {
        totalBps += row.rateBps;
      }
      levelsSeen.add(row.level);
    }
    if (totalBps > APPROVED_TOTAL_LEVEL_RATE_BPS) {
      missing.push({
        key: 'L1_L6_SUM_EXCEEDED',
        label: 'L1–L6 Total Exceeds 43% Ceiling',
        status: 'INVALID',
        reason: `Sum of L1–L6 rates (${(totalBps / 100).toFixed(2)}%) exceeds confirmed ceiling of ${(APPROVED_TOTAL_LEVEL_RATE_BPS / 100).toFixed(2)}%.`,
      });
    }
  }

  // Legacy extra L6 toggle guard
  if (config.optionalL6Enabled && (!config.optionalL6Approved || config.optionalL6RateBps === null)) {
    missing.push({
      key: 'OPTIONAL_L6_RATE',
      label: 'Extra Level 6 Toggle',
      status: 'INVALID',
      reason: 'L6 is already included in L1–L6 (6%). Do not enable a duplicate L6 toggle.',
    });
  }

  // TDS % (10% vs 11.11% pending)
  if (!config.tdsApproved || config.tdsRateBps === null || !Number.isInteger(config.tdsRateBps) || config.tdsRateBps < 0 || config.tdsRateBps > 5000) {
    missing.push({
      key: 'TDS_RATE',
      label: 'TDS Percentage (10% vs 11.11%)',
      status: config.tdsRateBps !== null && config.tdsApproved ? 'INVALID' : 'PENDING_LOCKED',
      reason: 'Approved TDS percentage is required before releasing any payout.',
    });
  }

  // Package-specific GST
  if (!config.packageGstApproved || !config.packageGstBps) {
    missing.push({
      key: 'PACKAGE_GST',
      label: 'Package-Specific GST Settings',
      status: 'PENDING_LOCKED',
      reason: 'Package-specific GST treatment (C, B, F) requires explicit approval.',
    });
  }

  // Dubai side %
  if (!config.dubaiApproved || config.dubaiRateBps === null) {
    missing.push({
      key: 'DUBAI_SIDE_RATE',
      label: 'Dubai-Side Percentage',
      status: 'PENDING_LOCKED',
      reason: 'Dubai-side percentage remains unapproved; Dubai-side income stays locked at ₹0.00.',
    });
  }

  // Package F split note (never blocks C/B unless F payout attempted, always visible!)
  if (!config.packageFSplitApproved) {
    missing.push({
      key: 'PACKAGE_F_SPLIT',
      label: 'Package F Split (Legacy ₹7,000)',
      status: 'PENDING_LOCKED',
      reason: 'Package F has no approved payout split — F members earn ₹0 until upgraded.',
    });
  }

  // Mandatory live-payout blockers include Owner Approval + L1–L6 + TDS + forbidden levels
  const liveBlockers = missing.filter(
    (m) =>
      m.key === 'OWNER_APPROVAL_PENDING' ||
      m.key === 'L1_L6_RATES' ||
      m.key === 'L1_L6_SUM_EXCEEDED' ||
      (m.key.startsWith('L') && (m.key.endsWith('_RATE') || m.key.endsWith('_FORBIDDEN'))) ||
      m.key === 'TDS_RATE' ||
      m.key === 'OPTIONAL_L6_RATE'
  );

  return {
    configVersion: config.configVersion,
    status: liveBlockers.length === 0 ? 'READY' : 'PENDING_LOCKED',
    readyForLivePayout: liveBlockers.length === 0,
    missingConfigs: missing,
    checkedAt: nowIso,
  };
}

export function applyAdminConfigUpdate(params: {
  previous: CalculationRuleConfig | null;
  next: CalculationRuleConfig;
  actorId: string;
  actorRole: string;
  canManageRules: boolean;
  reason: string;
  nowIso?: string;
}): { ok: true; config: CalculationRuleConfig; audit: ConfigAuditHistoryEntry } | { ok: false; code: string; error: string } {
  if (!params.canManageRules) {
    return { ok: false, code: 'PERMISSION_DENIED', error: 'Only authorized admins with rules.manage permission can update calculation configurations.' };
  }
  if (!params.reason || params.reason.trim().length < 5) {
    return { ok: false, code: 'REASON_REQUIRED', error: 'An audit reason (minimum 5 characters) is mandatory for configuration updates.' };
  }
  const changedKeys: string[] = [];
  if (params.previous) {
    for (const k of Object.keys(params.next) as Array<keyof CalculationRuleConfig>) {
      if (JSON.stringify(params.previous[k]) !== JSON.stringify(params.next[k])) {
        changedKeys.push(String(k));
      }
    }
  } else {
    changedKeys.push('INITIAL_CONFIG');
  }
  const ts = params.nowIso || new Date().toISOString();
  return {
    ok: true,
    config: { ...params.next },
    audit: {
      auditId: `cfg-audit::${params.next.configVersion}::${ts}`,
      configVersion: params.next.configVersion,
      effectiveFrom: params.next.effectiveFrom,
      actorId: params.actorId,
      actorRole: params.actorRole,
      changedKeys,
      reason: params.reason.trim(),
      timestamp: ts,
      previousSnapshot: params.previous ? { ...params.previous } : null,
      nextSnapshot: { ...params.next },
    },
  };
}

// ----------------------------------------------------------------------------
// 2. ORDER -> APPROVAL -> BILLING -> PARTIAL DISPATCH -> APPEND-ONLY BV LEDGER
// ----------------------------------------------------------------------------

export type PipelineOrderStatus = 'draft' | 'pending_verification' | 'verified' | 'approved' | 'billed' | 'partially_dispatched' | 'dispatched' | 'cancelled' | 'rejected';

export interface PipelineOrderLine {
  sku: string;
  productName: string;
  unitBvPaise: AuthPaise; // Strictly excl. GST
  orderedQty: number;
  alreadyDispatchedQty: number;
}

export interface PipelineOrder {
  orderId: string;
  accountId: string;
  monthKey: string; // YYYY-MM
  status: PipelineOrderStatus;
  paymentVerified: boolean;
  approvedAt: string | null;
  billedAt: string | null;
  lines: PipelineOrderLine[];
}

export interface BvLedgerEntry {
  bvEntryId: string;
  ledgerRef: string;
  idempotencyKey: string;
  entryType: 'dispatch_credit' | 'reversal' | 'carry_forward_adjustment';
  orderId: string;
  accountId: string;
  monthKey: string;
  sku: string;
  qty: number;
  unitBvPaise: AuthPaise;
  amountPaise: AuthPaise; // Positive for credit, negative for reversal
  reversalOfEntryId: string | null;
  reason: string;
  actorId: string;
  timestamp: string;
}

export interface DispatchPostingRequest {
  order: PipelineOrder;
  dispatchItems: Array<{ sku: string; dispatchQty: number }>;
  dispatchSeq: number;
  actorId: string;
  timestamp?: string;
}

export function postOrderDispatchBv(
  existingLedger: ReadonlyArray<BvLedgerEntry>,
  req: DispatchPostingRequest
): {
  ok: true;
  newEntries: BvLedgerEntry[];
  skippedDuplicates: string[];
  postedTotalBvPaise: AuthPaise;
} | {
  ok: false;
  code: string;
  error: string;
} {
  const { order } = req;
  if (order.status === 'cancelled' || order.status === 'rejected') {
    return { ok: false, code: 'ORDER_CANCELLED_OR_REJECTED', error: `Order ${order.orderId} is ${order.status}; zero BV may be posted.` };
  }
  if (!order.paymentVerified) {
    return { ok: false, code: 'PAYMENT_NOT_VERIFIED', error: `Order ${order.orderId} payment is not verified; BV posting blocked.` };
  }
  if (!order.approvedAt || !order.billedAt) {
    return { ok: false, code: 'ORDER_NOT_APPROVED_OR_BILLED', error: `Order ${order.orderId} must be approved and billed before posting dispatch BV.` };
  }
  if (!Array.isArray(req.dispatchItems) || req.dispatchItems.length === 0) {
    return { ok: false, code: 'EMPTY_DISPATCH', error: 'No dispatch items provided.' };
  }

  const existingKeys = new Set(existingLedger.map((e) => e.idempotencyKey));
  const lineMap = new Map(order.lines.map((l) => [l.sku, l]));
  const newEntries: BvLedgerEntry[] = [];
  const skippedDuplicates: string[] = [];
  let postedTotalBvPaise = 0;
  const ts = req.timestamp || new Date().toISOString();

  for (const item of req.dispatchItems) {
    const qty = Math.round(Number(item.dispatchQty) || 0);
    if (qty <= 0) {
      return { ok: false, code: 'INVALID_DISPATCH_QTY', error: `Dispatch quantity for ${item.sku} must be a positive integer.` };
    }
    const line = lineMap.get(item.sku);
    if (!line) {
      return { ok: false, code: 'UNKNOWN_SKU', error: `SKU ${item.sku} is not part of order ${order.orderId}.` };
    }
    const remaining = line.orderedQty - line.alreadyDispatchedQty;
    if (qty > remaining) {
      return { ok: false, code: 'EXCEEDS_ORDERED_QTY', error: `Dispatch qty (${qty}) exceeds remaining qty (${remaining}) for SKU ${item.sku}.` };
    }
    const cumulativeQty = line.alreadyDispatchedQty + qty;
    const idempotencyKey = `bv::order::${order.orderId}::sku::${item.sku}::cumqty::${cumulativeQty}`;
    const seqKey = `bv::order::${order.orderId}::sku::${item.sku}::seq::${req.dispatchSeq}`;
    if (existingKeys.has(idempotencyKey) || existingKeys.has(seqKey)) {
      skippedDuplicates.push(idempotencyKey);
      continue;
    }
    const amountPaise = Math.round(line.unitBvPaise) * qty;
    const entry: BvLedgerEntry = {
      bvEntryId: `bv-${order.orderId}-${item.sku}-${cumulativeQty}`,
      ledgerRef: `BVL-${order.orderId}-${req.dispatchSeq}-${item.sku}`,
      idempotencyKey,
      entryType: 'dispatch_credit',
      orderId: order.orderId,
      accountId: order.accountId,
      monthKey: order.monthKey,
      sku: item.sku,
      qty,
      unitBvPaise: line.unitBvPaise,
      amountPaise,
      reversalOfEntryId: null,
      reason: `Eligible dispatched qty ${qty} (cumulative ${cumulativeQty}/${line.orderedQty}) excl. GST.`,
      actorId: req.actorId,
      timestamp: ts,
    };
    existingKeys.add(idempotencyKey);
    existingKeys.add(seqKey);
    newEntries.push(entry);
    postedTotalBvPaise += amountPaise;
  }

  return { ok: true, newEntries, skippedDuplicates, postedTotalBvPaise };
}

export function createBvReversalEntry(
  existingLedger: ReadonlyArray<BvLedgerEntry>,
  params: {
    originalEntryId: string;
    reason: string;
    actorId: string;
    timestamp?: string;
  }
): { ok: true; entry: BvLedgerEntry } | { ok: false; code: string; error: string } {
  const original = existingLedger.find((e) => e.bvEntryId === params.originalEntryId);
  if (!original) {
    return { ok: false, code: 'ORIGINAL_NOT_FOUND', error: `BV entry ${params.originalEntryId} not found.` };
  }
  if (original.entryType === 'reversal') {
    return { ok: false, code: 'CANNOT_REVERSE_REVERSAL', error: 'Cannot reverse an already-reversed entry.' };
  }
  const idem = `bv::reversal::${original.bvEntryId}`;
  if (existingLedger.some((e) => e.idempotencyKey === idem)) {
    return { ok: false, code: 'ALREADY_REVERSED', error: `BV entry ${original.bvEntryId} was already reversed.` };
  }
  const ts = params.timestamp || new Date().toISOString();
  return {
    ok: true,
    entry: {
      bvEntryId: `bv-rev-${original.bvEntryId}`,
      ledgerRef: `BVL-REV-${original.bvEntryId}`,
      idempotencyKey: idem,
      entryType: 'reversal',
      orderId: original.orderId,
      accountId: original.accountId,
      monthKey: original.monthKey,
      sku: original.sku,
      qty: -original.qty,
      unitBvPaise: original.unitBvPaise,
      amountPaise: -original.amountPaise,
      reversalOfEntryId: original.bvEntryId,
      reason: params.reason.trim() || 'Order/dispatch reversal adjustment',
      actorId: params.actorId,
      timestamp: ts,
    },
  };
}

// ----------------------------------------------------------------------------
// 3. PIPELINE MEMBERS, 4x5 MATRIX (SEPARATE SPONSOR & PARENT), MONTHLY RENEWAL
// ----------------------------------------------------------------------------

export interface PipelineMember {
  accountId: string;
  userNumber: string;
  fullName: string;
  packageCode: AuthPackageCode;
  status: 'active' | 'inactive' | 'suspended';
  paymentVerified: boolean;
  isArchived?: boolean;
  isRefunded?: boolean;
  previousRank: ElevaRankCode;
  sponsorAccountId: string | null; // Strictly direct referral sponsor
  placementParentAccountId: string | null; // Strictly 4x5 matrix parent (separate from sponsor!)
  treeLineHeadCode?: string | null; // Supports multiple Tree-Line Heads
  positionIndex?: number; // 1..4
  isSeniorS: boolean;
  isActive: boolean;
  isPresent: boolean;
  carriedForwardBvPaise?: AuthPaise;
  tokenBalancePaise?: AuthPaise;
  withdrawalRequestsPaise?: AuthPaise;
}

export interface MonthlyGpgRenewalRecord {
  renewalId: string;
  accountId: string;
  monthKey: string; // YYYY-MM
  gpgType: 'personal' | 'team';
  paidAmountPaise: AuthPaise;
  paymentVerified: boolean;
  timestamp: string;
}

export interface MatrixHistoryRecord {
  accountId: string;
  sponsorAccountId: string | null;
  placementParentAccountId: string | null;
  treeLineHeadCode: string | null;
  depth: number;
  positionIndex: number;
  recordedAt: string;
}

/** Prevents duplicate monthly GPG renewals for the same member + month */
export function registerMonthlyGpgRenewal(
  existing: ReadonlyArray<MonthlyGpgRenewalRecord>,
  candidate: MonthlyGpgRenewalRecord
): { ok: true; record: MonthlyGpgRenewalRecord } | { ok: false; code: string; error: string } {
  const duplicate = existing.find(
    (r) => r.accountId === candidate.accountId && r.monthKey === candidate.monthKey
  );
  if (duplicate) {
    return {
      ok: false,
      code: 'DUPLICATE_MONTHLY_RENEWAL',
      error: `Member ${candidate.accountId} already has a GPG renewal recorded for ${candidate.monthKey} (${duplicate.renewalId}).`,
    };
  }
  if (!candidate.paymentVerified || candidate.paidAmountPaise <= 0) {
    return {
      ok: false,
      code: 'UNVERIFIED_RENEWAL',
      error: 'Monthly GPG renewal payment must be verified and positive.',
    };
  }
  return { ok: true, record: candidate };
}

/** Returns strictly up to 5 ancestors (4x5 Matrix placement parent chain) */
export function getMatrixAncestors4x5(
  memberMap: Map<string, PipelineMember>,
  accountId: string,
  maxLevels: number = DEFAULT_INCOME_LEVELS
): Array<{ level: number; member: PipelineMember }> {
  const out: Array<{ level: number; member: PipelineMember }> = [];
  const visited = new Set<string>([accountId]);
  let cursor = memberMap.get(accountId)?.placementParentAccountId || null;
  let level = 1;
  while (cursor && level <= maxLevels && !visited.has(cursor)) {
    const parent = memberMap.get(cursor);
    if (!parent) break;
    visited.add(parent.accountId);
    out.push({ level, member: parent });
    cursor = parent.placementParentAccountId;
    level += 1;
  }
  return out;
}

export function validate4x5Placement(
  members: ReadonlyArray<PipelineMember>,
  member: PipelineMember
): { ok: true; depth: number } | { ok: false; code: string; error: string } {
  const memberMap = new Map(members.map((m) => [m.accountId, m]));
  if (member.positionIndex !== undefined && (member.positionIndex < 1 || member.positionIndex > DEFAULT_MATRIX_WIDTH)) {
    return { ok: false, code: 'POSITION_OUT_OF_RANGE', error: `4×5 Matrix slot must be between 1 and ${DEFAULT_MATRIX_WIDTH}.` };
  }
  if (!member.placementParentAccountId) return { ok: true, depth: 0 };
  const parent = memberMap.get(member.placementParentAccountId);
  if (!parent) return { ok: false, code: 'MISSING_PARENT', error: `Placement parent ${member.placementParentAccountId} not found.` };

  const siblings = members.filter(
    (m) => m.placementParentAccountId === member.placementParentAccountId && m.accountId !== member.accountId
  );
  if (siblings.length >= DEFAULT_MATRIX_WIDTH) {
    return { ok: false, code: 'PARENT_FULL', error: `Placement parent ${parent.userNumber} already has ${DEFAULT_MATRIX_WIDTH} direct slots filled.` };
  }
  if (member.positionIndex !== undefined && siblings.some((s) => s.positionIndex === member.positionIndex)) {
    return { ok: false, code: 'SLOT_OCCUPIED', error: `Slot #${member.positionIndex} under ${parent.userNumber} is already occupied.` };
  }

  let depth = 1;
  const seen = new Set<string>([member.accountId, parent.accountId]);
  let up = parent.placementParentAccountId;
  while (up) {
    if (seen.has(up)) return { ok: false, code: 'CIRCULAR_PARENT', error: 'Circular placement hierarchy detected.' };
    seen.add(up);
    depth += 1;
    if (depth > DEFAULT_INCOME_LEVELS) {
      return { ok: false, code: 'MAX_DEPTH_EXCEEDED', error: `4×5 Matrix allows maximum depth L${DEFAULT_INCOME_LEVELS}.` };
    }
    up = memberMap.get(up)?.placementParentAccountId || null;
  }
  return { ok: true, depth };
}

// ----------------------------------------------------------------------------
// 4. AUTHORITATIVE BATCH ENGINE + IMMUTABLE PROVENANCE + RECONCILIATION
// ----------------------------------------------------------------------------

export type LedgerTxType =
  | 'bv_personal'
  | 'bv_team'
  | 'level_income'
  | 'gpg_income'
  | 'senior_override_credit'
  | 'senior_override_deduction'
  | 'company_pool'
  | 'company_reserve'
  | 'tds_deduction'
  | 'wallet_credit'
  | 'actual_payment'
  | 'reversal'
  | 'adjustment';

export type LedgerEntryStatus =
  | 'LOCKED_MISSING_CONFIG'
  | 'RESERVED'
  | 'PENDING'
  | 'APPROVED'
  | 'PAID'
  | 'REJECTED'
  | 'REVERSED'
  | 'EXCLUDED';

export interface ProvenanceLineItem {
  lineId: string;
  ledgerReference: string;
  idempotencyKey: string;
  accountId: string;
  userNumber: string;
  fullName: string;
  packageCode: AuthPackageCode;
  rankCode: ElevaRankCode;
  monthKey: string;
  level: number | null;
  txType: LedgerTxType;
  status: LedgerEntryStatus;
  originalAmountPaise: AuthPaise;
  signedAmountPaise: AuthPaise;
  rateBps: AuthBps | null;
  sourceTransactionId: string;
  formula: string;
  inputs: Record<string, string | number | boolean | null>;
  calculationBatchId: string;
  timestamp: string;
  ruleConfigVersion: string;
  actorOrSource: string;
  notes: string;
}

export interface SeniorOverrideLedgerItem {
  id: string;
  idempotencyKey: string;
  batchId: string;
  monthKey: string;
  sourceMemberAccountId: string;
  seniorAccountId: string;
  originalIncomePaise: AuthPaise;
  rateBps: AuthBps;
  overridePaise: AuthPaise;
  companyPoolPaise: AuthPaise;
  routedTo: 'senior' | 'company_pool' | 'excluded_absent';
  eligible: boolean;
  reason: string;
  timestamp: string;
}

export interface BatchReconciliationReport {
  totalGeneratedIncomePaise: AuthPaise;
  memberAllocationsNetPaise: AuthPaise;
  seniorOverridesPaise: AuthPaise;
  companyPoolPaise: AuthPaise; // Inactive S. Senior income — SEPARATE from Company Reserve!
  companyReservePaise: AuthPaise;
  tdsDeductionsPaise: AuthPaise;
  otherApprovedAllocationsPaise: AuthPaise;
  accountedTotalPaise: AuthPaise;
  unexplainedDifferencePaise: AuthPaise;
  duplicateIdempotencyKeys: string[];
  negativeBalanceViolations: string[];
  unapprovedPayoutViolations: string[];
  doubleDeductionViolations: string[];
  isReconciled: boolean;
}

export interface SettlementPaymentRecord {
  paymentId: string;
  idempotencyKey: string;
  batchId: string;
  accountId: string;
  amountPaise: AuthPaise;
  paymentMethod: string;
  paymentReference: string;
  status: 'paid';
  paidBy: string;
  paidAt: string;
}

export interface PipelineBatchResult {
  batchId: string;
  batchCode: string;
  monthKey: string;
  engineVersion: string;
  configValidation: ConfigValidationReport;
  ownerApproved: boolean;
  configurationApprovalStatus: 'PENDING_OWNER_APPROVAL' | 'OWNER_APPROVED';
  status: 'BLOCKED_MISSING_CONFIG' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'PAID';
  approvedBy: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  createdBy: string;
  createdAt: string;
  ruleConfigVersion: string;
  lines: ProvenanceLineItem[];
  seniorOverrideLedger: SeniorOverrideLedgerItem[];
  walletBalancesByAccountPaise: Record<string, AuthPaise>;
  payments: SettlementPaymentRecord[];
  reconciliation: BatchReconciliationReport;
  ineligibleRecipients: Array<{ accountId: string; userNumber: string; reason: string }>;
  memberSnapshots: Array<{
    accountId: string;
    userNumber: string;
    fullName: string;
    packageCode: AuthPackageCode;
    rankCode: ElevaRankCode;
    rankLabel: string;
    sponsorAccountId: string | null;
    placementParentAccountId: string | null;
    treeLineHeadCode: string | null;
    personalBvPaise: AuthPaise;
    monthlyTeamBvPaise: AuthPaise;
    monthlyBvPaise: AuthPaise;
    rolling3MonthBvPaise: AuthPaise;
    gpgQualified: boolean;
    activeGpgType: 'none' | 'personal' | 'team';
    shirtEntitlementQty: number;
    pantEntitlementQty: number;
    grossGeneratedPaise: AuthPaise;
    memberLevelGrossPayablePaise: AuthPaise;
    seniorOverrideDeductedPaise: AuthPaise;
    seniorOverrideReceivedPaise: AuthPaise;
    companyPoolDeductedPaise: AuthPaise;
    companyReservePaise: AuthPaise;
    tdsDeductedPaise: AuthPaise;
    gpgNetPaise: AuthPaise;
    pendingIncomePaise: AuthPaise;
    approvedIncomePaise: AuthPaise;
    walletBalancePaise: AuthPaise;
    paidAmountPaise: AuthPaise;
    netPayablePaise: AuthPaise;
  }>;
}

export function executeAuthoritativeCalculationBatch(params: {
  batchId?: string;
  monthKey: string;
  members: ReadonlyArray<PipelineMember>;
  bvLedger: ReadonlyArray<BvLedgerEntry>;
  renewals: ReadonlyArray<MonthlyGpgRenewalRecord>;
  config: CalculationRuleConfig;
  actorId: string;
  existingIdempotencyKeys?: ReadonlySet<string>;
  nowIso?: string;
}): PipelineBatchResult {
  const ts = params.nowIso || new Date().toISOString();
  const batchId = params.batchId || `CB-${params.monthKey.replace('-', '')}-${ts.replace(/[^0-9]/g, '').slice(-6)}`;
  const batchCode = `ELEVA-BATCH-${params.monthKey}-${batchId.slice(-6).toUpperCase()}`;
  const validation = validateMlmCalculationConfig(params.config, ts);
  const memberMap = new Map(params.members.map((m) => [m.accountId, m]));

  // Aggregate personal BV by (accountId, monthKey) from append-only bvLedger
  const personalBvByMemberMonth = new Map<string, number>();
  const personalBvThisMonth = new Map<string, number>();
  const bvSourcesByMemberThisMonth = new Map<string, string[]>();
  for (const entry of params.bvLedger) {
    const k = `${entry.accountId}::${entry.monthKey}`;
    personalBvByMemberMonth.set(k, (personalBvByMemberMonth.get(k) || 0) + entry.amountPaise);
    if (entry.monthKey === params.monthKey) {
      personalBvThisMonth.set(entry.accountId, (personalBvThisMonth.get(entry.accountId) || 0) + entry.amountPaise);
      const srcs = bvSourcesByMemberThisMonth.get(entry.accountId) || [];
      srcs.push(entry.bvEntryId);
      bvSourcesByMemberThisMonth.set(entry.accountId, srcs);
    }
  }

  // Deduplicated verified monthly renewals map
  const renewalByMember = new Map<string, MonthlyGpgRenewalRecord>();
  for (const r of params.renewals) {
    if (r.monthKey !== params.monthKey || !r.paymentVerified) continue;
    if (!renewalByMember.has(r.accountId)) {
      renewalByMember.set(r.accountId, r);
    }
  }

  // Helper: collect all matrix descendants by depth (for team BV & rolling 3m BV)
  const getDescendants = (rootId: string): Array<{ member: PipelineMember; depth: number }> => {
    const result: Array<{ member: PipelineMember; depth: number }> = [];
    const seen = new Set<string>([rootId]);
    const queue: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const m of params.members) {
        if (m.placementParentAccountId === curr.id && !seen.has(m.accountId)) {
          seen.add(m.accountId);
          result.push({ member: m, depth: curr.depth + 1 });
          queue.push({ id: m.accountId, depth: curr.depth + 1 });
        }
      }
    }
    return result;
  };

  // Determine rolling 3-month window ending at params.monthKey
  const [yStr, mStr] = params.monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const rollingMonths: string[] = [];
  if (Number.isInteger(y) && Number.isInteger(m) && m >= 1 && m <= 12) {
    for (let back = 0; back < 3; back++) {
      rollingMonths.push(new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 7));
    }
  }

  // Evaluate GPG & Rank for every member first
  const gpgByMember = new Map<string, ReturnType<typeof evaluateAuthoritativeGpg>>();
  const rankByMember = new Map<string, ReturnType<typeof evaluateAuthoritativeRank>>();
  const teamBvByMemberThisMonth = new Map<string, number>();

  for (const member of params.members) {
    const renewal = renewalByMember.get(member.accountId);
    const gpg = evaluateAuthoritativeGpg({
      accountId: member.accountId,
      monthKey: params.monthKey,
      activeGpgType: renewal ? renewal.gpgType : 'none',
      personalPaidPaise: renewal?.gpgType === 'personal' ? renewal.paidAmountPaise : 0,
      teamPaidPaise: renewal?.gpgType === 'team' ? renewal.paidAmountPaise : 0,
      gpgRateBps: AUTHORITATIVE_GPG_DEFAULTS.defaultRateBps,
      gpgTdsBps: params.config.tdsApproved && params.config.tdsRateBps !== null ? params.config.tdsRateBps : 0,
    });
    gpgByMember.set(member.accountId, gpg);

    const descendants = getDescendants(member.accountId);
    let monthTeamBv = 0;
    const teamBvByMonth = rollingMonths.map((mk) => {
      let sum = 0;
      for (const d of descendants) {
        sum += Math.max(0, personalBvByMemberMonth.get(`${d.member.accountId}::${mk}`) || 0);
      }
      if (mk === params.monthKey) monthTeamBv = sum;
      return { monthKey: mk, eligibleMixedBvPaise: sum };
    });
    teamBvByMemberThisMonth.set(member.accountId, monthTeamBv);

    // Strictly first-line direct partners by sponsorAccountId (NOT placementParentAccountId!)
    const directs = params.members
      .filter((c) => c.sponsorAccountId === member.accountId)
      .map((c) => ({
        accountId: c.accountId,
        packageCode: c.packageCode,
        isActive: c.isActive && c.status === 'active',
        isArchived: Boolean(c.isArchived),
        paymentVerified: c.paymentVerified,
        isRefunded: Boolean(c.isRefunded),
        rankCode: c.previousRank,
      }));

    const rankEval = evaluateAuthoritativeRank({
      accountId: member.accountId,
      currentCategory: member.packageCode,
      previousRank: member.previousRank,
      directPartners: directs,
      teamBvByMonthPaise: teamBvByMonth,
      targetMonthKey: params.monthKey,
      carriedForwardBvPaise: member.carriedForwardBvPaise || 0,
    });
    rankByMember.set(member.accountId, rankEval);
  }

  // Generate L1–L6 income lines ONLY (no L7/L8+) strictly from verified BV in the matrix
  const levelRatesMap = new Map<number, number>();
  if (validation.readyForLivePayout && params.config.levelRatesBps) {
    for (const r of params.config.levelRatesBps) {
      if (r.level >= 1 && r.level <= MAX_COMMISSION_LEVEL) {
        levelRatesMap.set(r.level, r.rateBps);
      }
    }
  }

  const lines: ProvenanceLineItem[] = [];
  const seniorOverrideLedger: SeniorOverrideLedgerItem[] = [];
  const ineligibleRecipients: Array<{ accountId: string; userNumber: string; reason: string }> = [];
  const seenKeys = new Set<string>(params.existingIdempotencyKeys ? [...params.existingIdempotencyKeys] : []);
  const duplicateIdempotencyKeys: string[] = [];

  const pushLine = (item: ProvenanceLineItem) => {
    if (seenKeys.has(item.idempotencyKey)) {
      duplicateIdempotencyKeys.push(item.idempotencyKey);
      return;
    }
    seenKeys.add(item.idempotencyKey);
    lines.push(item);
  };

  // Track aggregates per member for snapshots
  const memberGrossGen = new Map<string, number>();
  const memberLevelPayable = new Map<string, number>();
  const memberReserve = new Map<string, number>();
  const memberCompanyPoolDeducted = new Map<string, number>();
  const memberSeniorDeducted = new Map<string, number>();
  const memberSeniorReceived = new Map<string, number>();
  const memberTds = new Map<string, number>();

  const addMap = (mp: Map<string, number>, key: string, delta: number) => {
    mp.set(key, (mp.get(key) || 0) + delta);
  };

  // Track ineligible accounts
  for (const m of params.members) {
    if (m.packageCode === 'F') {
      ineligibleRecipients.push({ accountId: m.accountId, userNumber: m.userNumber, reason: 'Package F ineligible until upgraded.' });
    } else if (!m.paymentVerified || m.status !== 'active' || !m.isActive) {
      ineligibleRecipients.push({ accountId: m.accountId, userNumber: m.userNumber, reason: `Account inactive or payment unverified (status=${m.status}).` });
    } else if (!gpgByMember.get(m.accountId)?.isQualified) {
      ineligibleRecipients.push({ accountId: m.accountId, userNumber: m.userNumber, reason: 'Non-GPG month — payable income routes 100% to Company Reserve.' });
    }
  }

  // Distribute BV from each source member up matrix ancestors (STRICTLY L1–L6 ONLY — no L7/L8+)
  for (const srcMember of params.members) {
    const srcBvPaise = personalBvThisMonth.get(srcMember.accountId) || 0;
    if (srcBvPaise <= 0) continue; // Zero BV (or cancelled/reversed to <= 0)
    const srcRefs = (bvSourcesByMemberThisMonth.get(srcMember.accountId) || []).join(',');
    const ancestors = getMatrixAncestors4x5(memberMap, srcMember.accountId, MAX_COMMISSION_LEVEL);

    for (const { level, member: recipient } of ancestors) {
      const rateBps = levelRatesMap.get(level) ?? 0;
      const recipientRank = rankByMember.get(recipient.accountId)!;
      const recipientGpg = gpgByMember.get(recipient.accountId)!;

      // Missing/unapproved configuration lock!
      if (!validation.readyForLivePayout) {
        pushLine({
          lineId: `${batchId}-lock-${srcMember.accountId}-${recipient.accountId}-L${level}`,
          ledgerReference: `LOCK-${batchCode}-L${level}-${recipient.userNumber}-${srcMember.userNumber}`,
          idempotencyKey: `lvl::${batchId}::${srcMember.accountId}::${recipient.accountId}::L${level}`,
          accountId: recipient.accountId,
          userNumber: recipient.userNumber,
          fullName: recipient.fullName,
          packageCode: recipient.packageCode,
          rankCode: recipientRank.achievedRank,
          monthKey: params.monthKey,
          level,
          txType: 'level_income',
          status: 'LOCKED_MISSING_CONFIG',
          originalAmountPaise: 0,
          signedAmountPaise: 0,
          rateBps: null,
          sourceTransactionId: srcRefs || `bv:${srcMember.accountId}:${params.monthKey}`,
          formula: `LOCKED — missing approved L${level} % or TDS configuration`,
          inputs: { sourceMember: srcMember.userNumber, sourceBvPaise: srcBvPaise, level, recipientGpgQualified: recipientGpg.isQualified },
          calculationBatchId: batchId,
          timestamp: ts,
          ruleConfigVersion: params.config.configVersion,
          actorOrSource: params.actorId,
          notes: validation.missingConfigs.map((x) => x.label).join('; '),
        });
        continue;
      }

      if (rateBps <= 0) continue;
      const generatedPaise = applyBasisPoints(srcBvPaise, rateBps);
      addMap(memberGrossGen, recipient.accountId, generatedPaise);

      const packageBlocked = recipient.packageCode === 'F' && getRankSpec(recipientRank.achievedRank).order < getRankSpec('BARON').order;
      const accountInactive = !recipient.paymentVerified || recipient.status !== 'active' || !recipient.isActive;
      const nonGpg = !recipientGpg.isQualified;

      if (packageBlocked || accountInactive || nonGpg) {
        const why = packageBlocked
          ? 'Package F ineligible until upgraded — 100% routed to Company Reserve.'
          : accountInactive
          ? 'Member inactive/unverified — 100% routed to Company Reserve.'
          : 'Non-GPG month — eligible BV counts toward team BV, payable income routes 100% to Company Reserve (no 5 pp deduction).';

        addMap(memberReserve, recipient.accountId, generatedPaise);
        pushLine({
          lineId: `${batchId}-res-${srcMember.accountId}-${recipient.accountId}-L${level}`,
          ledgerReference: `CRL-${batchCode}-L${level}-${recipient.userNumber}-${srcMember.userNumber}`,
          idempotencyKey: `reserve::${params.monthKey}::${srcMember.accountId}::${recipient.accountId}::L${level}`,
          accountId: recipient.accountId,
          userNumber: recipient.userNumber,
          fullName: recipient.fullName,
          packageCode: recipient.packageCode,
          rankCode: recipientRank.achievedRank,
          monthKey: params.monthKey,
          level,
          txType: 'company_reserve',
          status: 'RESERVED',
          originalAmountPaise: generatedPaise,
          signedAmountPaise: generatedPaise,
          rateBps,
          sourceTransactionId: srcRefs || `bv:${srcMember.accountId}:${params.monthKey}`,
          formula: `${formatInrFromPaise(srcBvPaise)} × ${(rateBps / 100).toFixed(2)}% = ${formatInrFromPaise(generatedPaise)} -> 100% Company Reserve`,
          inputs: { sourceMember: srcMember.userNumber, sourceBvPaise: srcBvPaise, rateBps, level, recipientGpgQualified: recipientGpg.isQualified },
          calculationBatchId: batchId,
          timestamp: ts,
          ruleConfigVersion: params.config.configVersion,
          actorOrSource: params.actorId,
          notes: why,
        });
        continue;
      }

      // Eligible member: record original L1–L5 generated income line
      addMap(memberLevelPayable, recipient.accountId, generatedPaise);
      pushLine({
        lineId: `${batchId}-lvl-${srcMember.accountId}-${recipient.accountId}-L${level}`,
        ledgerReference: `MPI-${batchCode}-L${level}-${recipient.userNumber}-${srcMember.userNumber}`,
        idempotencyKey: `lvl::${params.monthKey}::${srcMember.accountId}::${recipient.accountId}::L${level}`,
        accountId: recipient.accountId,
        userNumber: recipient.userNumber,
        fullName: recipient.fullName,
        packageCode: recipient.packageCode,
        rankCode: recipientRank.achievedRank,
        monthKey: params.monthKey,
        level,
        txType: 'level_income',
        status: 'PENDING',
        originalAmountPaise: generatedPaise,
        signedAmountPaise: generatedPaise,
        rateBps,
        sourceTransactionId: srcRefs || `bv:${srcMember.accountId}:${params.monthKey}`,
        formula: `${formatInrFromPaise(srcBvPaise)} × ${(rateBps / 100).toFixed(2)}% = ${formatInrFromPaise(generatedPaise)}`,
        inputs: { sourceMember: srcMember.userNumber, sourceBvPaise: srcBvPaise, rateBps, level },
        calculationBatchId: batchId,
        timestamp: ts,
        ruleConfigVersion: params.config.configVersion,
        actorOrSource: params.actorId,
        notes: `Matrix L${level} commission from verified BV of ${srcMember.userNumber} (pending Admin approval).`,
      });
    }
  }

  // Apply Senior S 2% Override on each member's original payable L1–L5 income
  // Each eligible upline Senior S (isSeniorS && isActive && isPresent) receives 2% of the SAME original income;
  // total aggregate Senior overrides are deducted from the lower-rank member's payout BEFORE TDS.
  const doubleDeductionViolations: string[] = [];
  for (const member of params.members) {
    const origPayable = memberLevelPayable.get(member.accountId) || 0;
    if (origPayable <= 0) continue;

    // Collect upline Senior S candidates via matrix ancestor chain (unlimited depth for Senior override lookup)
    const uplineSeniors: SeniorOverrideCandidate[] = getMatrixAncestors4x5(memberMap, member.accountId, 50)
      .filter((a) => a.member.isSeniorS)
      .map((a) => ({
        accountId: a.member.accountId,
        label: `${a.member.userNumber} (${a.member.fullName})`,
        isSeniorS: a.member.isSeniorS,
        isActive: a.member.isActive && a.member.status === 'active',
        isPresent: a.member.isPresent,
      }));

    const seniorEval = calculateSeniorOverrides({
      originalLowerRankIncomePaise: origPayable,
      uplineSeniors,
      overrideRateBps: AUTHORITATIVE_GPG_DEFAULTS.seniorOverrideRateBps,
    });

    if (seniorEval.totalOverridePaise + seniorEval.companyPoolPaise > origPayable) {
      doubleDeductionViolations.push(`Senior overrides + Company Pool exceed original income for ${member.userNumber}.`);
    }

    for (const sLine of seniorEval.lines) {
      const idem = `senior::${params.monthKey}::${member.accountId}::${sLine.seniorAccountId}`;
      const seniorMember = memberMap.get(sLine.seniorAccountId);
      const ledgerEntry: SeniorOverrideLedgerItem = {
        id: `sol-${batchId}-${member.accountId}-${sLine.seniorAccountId}`,
        idempotencyKey: idem,
        batchId,
        monthKey: params.monthKey,
        sourceMemberAccountId: member.accountId,
        seniorAccountId: sLine.seniorAccountId,
        originalIncomePaise: origPayable,
        rateBps: sLine.rateBps,
        overridePaise: sLine.overrideAmountPaise,
        companyPoolPaise: sLine.companyPoolAmountPaise,
        routedTo: sLine.routedTo,
        eligible: sLine.eligible,
        reason: sLine.ineligibleReason || `2% Senior S override from ${member.userNumber}'s original ${formatInrFromPaise(origPayable)}.`,
        timestamp: ts,
      };
      seniorOverrideLedger.push(ledgerEntry);

      if (sLine.routedTo === 'company_pool' && sLine.companyPoolAmountPaise > 0) {
        addMap(memberCompanyPoolDeducted, member.accountId, sLine.companyPoolAmountPaise);
        pushLine({
          lineId: `${batchId}-cpool-${member.accountId}-${sLine.seniorAccountId}`,
          ledgerReference: `CPL-${batchCode}-${member.userNumber}-${seniorMember?.userNumber || sLine.seniorAccountId}`,
          idempotencyKey: `${idem}::company_pool`,
          accountId: member.accountId,
          userNumber: member.userNumber,
          fullName: member.fullName,
          packageCode: member.packageCode,
          rankCode: rankByMember.get(member.accountId)!.achievedRank,
          monthKey: params.monthKey,
          level: null,
          txType: 'company_pool',
          status: 'RESERVED',
          originalAmountPaise: origPayable,
          signedAmountPaise: -sLine.companyPoolAmountPaise,
          rateBps: sLine.rateBps,
          sourceTransactionId: ledgerEntry.id,
          formula: `${formatInrFromPaise(origPayable)} × 2.00% = ${formatInrFromPaise(sLine.companyPoolAmountPaise)} -> Company Pool (inactive S. Senior ${seniorMember?.userNumber || sLine.seniorAccountId})`,
          inputs: {
            inactiveSenior: seniorMember?.userNumber || sLine.seniorAccountId,
            originalIncomePaise: origPayable,
            rateBps: sLine.rateBps,
            autoUplineTransfer: false,
            separateFromCompanyReserve: true,
          },
          calculationBatchId: batchId,
          timestamp: ts,
          ruleConfigVersion: params.config.configVersion,
          actorOrSource: params.actorId,
          notes: 'Inactive S. Senior income routed strictly to Company Pool (separate from Company Reserve; no automatic upline transfer).',
        });
      } else if (sLine.eligible && sLine.overrideAmountPaise > 0 && seniorMember) {
        addMap(memberSeniorReceived, seniorMember.accountId, sLine.overrideAmountPaise);
        addMap(memberSeniorDeducted, member.accountId, sLine.overrideAmountPaise);

        // Credit line for Senior S
        pushLine({
          lineId: `${batchId}-sr-cr-${member.accountId}-${seniorMember.accountId}`,
          ledgerReference: `SOL-CR-${batchCode}-${seniorMember.userNumber}-${member.userNumber}`,
          idempotencyKey: `${idem}::cr`,
          accountId: seniorMember.accountId,
          userNumber: seniorMember.userNumber,
          fullName: seniorMember.fullName,
          packageCode: seniorMember.packageCode,
          rankCode: rankByMember.get(seniorMember.accountId)!.achievedRank,
          monthKey: params.monthKey,
          level: null,
          txType: 'senior_override_credit',
          status: 'PENDING',
          originalAmountPaise: origPayable,
          signedAmountPaise: sLine.overrideAmountPaise,
          rateBps: sLine.rateBps,
          sourceTransactionId: `member:${member.accountId}:${params.monthKey}`,
          formula: `${formatInrFromPaise(origPayable)} × 2.00% = +${formatInrFromPaise(sLine.overrideAmountPaise)}`,
          inputs: { fromMember: member.userNumber, originalIncomePaise: origPayable, rateBps: sLine.rateBps },
          calculationBatchId: batchId,
          timestamp: ts,
          ruleConfigVersion: params.config.configVersion,
          actorOrSource: params.actorId,
          notes: `Individual Senior S 2% override ledger entry (active & present).`,
        });

        // Deduction line for lower-rank member
        pushLine({
          lineId: `${batchId}-sr-dr-${member.accountId}-${seniorMember.accountId}`,
          ledgerReference: `SOL-DR-${batchCode}-${member.userNumber}-${seniorMember.userNumber}`,
          idempotencyKey: `${idem}::dr`,
          accountId: member.accountId,
          userNumber: member.userNumber,
          fullName: member.fullName,
          packageCode: member.packageCode,
          rankCode: rankByMember.get(member.accountId)!.achievedRank,
          monthKey: params.monthKey,
          level: null,
          txType: 'senior_override_deduction',
          status: 'PENDING',
          originalAmountPaise: origPayable,
          signedAmountPaise: -sLine.overrideAmountPaise,
          rateBps: sLine.rateBps,
          sourceTransactionId: ledgerEntry.id,
          formula: `${formatInrFromPaise(origPayable)} × 2.00% = -${formatInrFromPaise(sLine.overrideAmountPaise)} (to ${seniorMember.userNumber})`,
          inputs: { toSenior: seniorMember.userNumber, originalIncomePaise: origPayable, rateBps: sLine.rateBps },
          calculationBatchId: batchId,
          timestamp: ts,
          ruleConfigVersion: params.config.configVersion,
          actorOrSource: params.actorId,
          notes: `Aggregate Senior S override deducted before TDS.`,
        });
      }
    }

    // Apply confirmed TDS strictly after Senior S override & Company Pool routing
    const afterSenior = Math.max(
      0,
      origPayable -
        (memberSeniorDeducted.get(member.accountId) || 0) -
        (memberCompanyPoolDeducted.get(member.accountId) || 0)
    );
    const tdsRateBps = params.config.tdsApproved && params.config.tdsRateBps !== null ? params.config.tdsRateBps : 0;
    const tdsPaise = applyBasisPoints(afterSenior, tdsRateBps);
    if (tdsPaise > 0) {
      addMap(memberTds, member.accountId, tdsPaise);
      pushLine({
        lineId: `${batchId}-tds-${member.accountId}`,
        ledgerReference: `TDS-${batchCode}-${member.userNumber}`,
        idempotencyKey: `tds::${params.monthKey}::${member.accountId}`,
        accountId: member.accountId,
        userNumber: member.userNumber,
        fullName: member.fullName,
        packageCode: member.packageCode,
        rankCode: rankByMember.get(member.accountId)!.achievedRank,
        monthKey: params.monthKey,
        level: null,
        txType: 'tds_deduction',
        status: 'PENDING',
        originalAmountPaise: afterSenior,
        signedAmountPaise: -tdsPaise,
        rateBps: tdsRateBps,
        sourceTransactionId: `batch:${batchId}:${member.accountId}`,
        formula: `${formatInrFromPaise(afterSenior)} × ${(tdsRateBps / 100).toFixed(2)}% = -${formatInrFromPaise(tdsPaise)}`,
        inputs: { taxableBasePaise: afterSenior, tdsRateBps },
        calculationBatchId: batchId,
        timestamp: ts,
        ruleConfigVersion: params.config.configVersion,
        actorOrSource: params.actorId,
        notes: 'Approved TDS deduction.',
      });
    }
  }

  // Build Member Snapshots & Batch Reconciliation (exact paise proof!)
  let totalGeneratedIncomePaise = 0;
  let memberAllocationsNetPaise = 0;
  let seniorOverridesPaise = 0;
  let companyPoolPaise = 0;
  let companyReservePaise = 0;
  let tdsDeductionsPaise = 0;
  const negativeBalanceViolations: string[] = [];

  const memberSnapshots = params.members.map((member) => {
    const rankEval = rankByMember.get(member.accountId)!;
    const gpg = gpgByMember.get(member.accountId)!;
    const grossGen = memberGrossGen.get(member.accountId) || 0;
    const levelPayable = memberLevelPayable.get(member.accountId) || 0;
    const srDed = memberSeniorDeducted.get(member.accountId) || 0;
    const srRec = memberSeniorReceived.get(member.accountId) || 0;
    const poolDed = memberCompanyPoolDeducted.get(member.accountId) || 0;
    const reserve = memberReserve.get(member.accountId) || 0;
    const tds = memberTds.get(member.accountId) || 0;
    const memberNetFromLevels = levelPayable - srDed - poolDed - tds;
    const personalBv = personalBvThisMonth.get(member.accountId) || 0;
    const monthlyTeamBv = teamBvByMemberThisMonth.get(member.accountId) || 0;

    if (memberNetFromLevels < 0) {
      negativeBalanceViolations.push(`Negative level net income for ${member.userNumber}: ${memberNetFromLevels}`);
    }

    totalGeneratedIncomePaise += grossGen;
    memberAllocationsNetPaise += memberNetFromLevels;
    seniorOverridesPaise += srRec;
    companyPoolPaise += poolDed;
    companyReservePaise += reserve;
    tdsDeductionsPaise += tds;

    const netPayablePaise = memberNetFromLevels + srRec;
    return {
      accountId: member.accountId,
      userNumber: member.userNumber,
      fullName: member.fullName,
      packageCode: member.packageCode,
      rankCode: rankEval.achievedRank,
      rankLabel: getRankSpec(rankEval.achievedRank).label,
      sponsorAccountId: member.sponsorAccountId,
      placementParentAccountId: member.placementParentAccountId,
      treeLineHeadCode: member.treeLineHeadCode || null,
      personalBvPaise: personalBv,
      monthlyTeamBvPaise: monthlyTeamBv,
      monthlyBvPaise: personalBv + monthlyTeamBv,
      rolling3MonthBvPaise: rankEval.rolling3MonthTeamBvPaise,
      gpgQualified: gpg.isQualified,
      activeGpgType: gpg.activeGpgType,
      shirtEntitlementQty: gpg.shirtEntitlementQty,
      pantEntitlementQty: gpg.pantEntitlementQty,
      grossGeneratedPaise: grossGen,
      memberLevelGrossPayablePaise: levelPayable,
      seniorOverrideDeductedPaise: srDed,
      seniorOverrideReceivedPaise: srRec,
      companyPoolDeductedPaise: poolDed,
      companyReservePaise: reserve,
      tdsDeductedPaise: tds,
      gpgNetPaise: gpg.gpgNetPaise,
      pendingIncomePaise: validation.readyForLivePayout ? netPayablePaise : 0,
      approvedIncomePaise: 0,
      walletBalancePaise: 0,
      paidAmountPaise: 0,
      netPayablePaise: validation.readyForLivePayout ? netPayablePaise : 0,
    };
  });

  const accountedTotalPaise =
    memberAllocationsNetPaise + seniorOverridesPaise + companyPoolPaise + companyReservePaise + tdsDeductionsPaise;
  const unexplainedDifferencePaise = totalGeneratedIncomePaise - accountedTotalPaise;

  const reconciliation: BatchReconciliationReport = {
    totalGeneratedIncomePaise,
    memberAllocationsNetPaise,
    seniorOverridesPaise,
    companyPoolPaise,
    companyReservePaise,
    tdsDeductionsPaise,
    otherApprovedAllocationsPaise: 0,
    accountedTotalPaise,
    unexplainedDifferencePaise,
    duplicateIdempotencyKeys,
    negativeBalanceViolations,
    unapprovedPayoutViolations: [],
    doubleDeductionViolations,
    isReconciled:
      unexplainedDifferencePaise === 0 &&
      duplicateIdempotencyKeys.length === 0 &&
      negativeBalanceViolations.length === 0 &&
      doubleDeductionViolations.length === 0,
  };

  return {
    batchId,
    batchCode,
    monthKey: params.monthKey,
    engineVersion: PIPELINE_ENGINE_VERSION,
    configValidation: validation,
    ownerApproved: Boolean(params.config.ownerApproved),
    configurationApprovalStatus: params.config.ownerApproved ? 'OWNER_APPROVED' : CONFIGURATION_APPROVAL_STATUS,
    status: validation.readyForLivePayout ? 'PENDING_APPROVAL' : 'BLOCKED_MISSING_CONFIG',
    approvedBy: null,
    approvedAt: null,
    rejectedBy: null,
    rejectedAt: null,
    rejectionReason: null,
    createdBy: params.actorId,
    createdAt: ts,
    ruleConfigVersion: params.config.configVersion,
    lines,
    seniorOverrideLedger,
    walletBalancesByAccountPaise: {},
    payments: [],
    reconciliation,
    ineligibleRecipients,
    memberSnapshots,
  };
}

// ----------------------------------------------------------------------------
// 5. ADMIN APPROVAL, REJECTION & ACTUAL PAYMENT TRANSITIONS
// ----------------------------------------------------------------------------

export function approveCalculationBatchState(
  batch: PipelineBatchResult,
  params: { actorId: string; canApprove: boolean; nowIso?: string }
): { ok: true; batch: PipelineBatchResult } | { ok: false; code: string; error: string } {
  if (!params.canApprove) {
    return { ok: false, code: 'PERMISSION_DENIED', error: 'Missing income.approve permission.' };
  }
  if (batch.status === 'BLOCKED_MISSING_CONFIG') {
    return { ok: false, code: 'BATCH_BLOCKED', error: 'Cannot approve a batch with missing/unapproved configuration.' };
  }
  if (!batch.reconciliation.isReconciled) {
    return { ok: false, code: 'UNRECONCILED_BATCH', error: 'Cannot approve an unreconciled batch.' };
  }
  if (batch.status !== 'PENDING_APPROVAL') {
    return { ok: false, code: 'INVALID_STATUS', error: `Batch in status "${batch.status}" cannot be approved.` };
  }
  const ts = params.nowIso || new Date().toISOString();
  const walletBalances: Record<string, AuthPaise> = { ...batch.walletBalancesByAccountPaise };

  const updatedSnapshots = batch.memberSnapshots.map((s) => {
    const credit = Math.max(0, s.pendingIncomePaise);
    if (credit > 0) {
      walletBalances[s.accountId] = (walletBalances[s.accountId] || 0) + credit;
    }
    return {
      ...s,
      pendingIncomePaise: 0,
      approvedIncomePaise: s.approvedIncomePaise + credit,
      walletBalancePaise: walletBalances[s.accountId] || 0,
    };
  });

  const updatedLines = batch.lines.map((l) =>
    l.status === 'PENDING' ? { ...l, status: 'APPROVED' as const } : l
  );

  return {
    ok: true,
    batch: {
      ...batch,
      status: 'APPROVED',
      approvedBy: params.actorId,
      approvedAt: ts,
      lines: updatedLines,
      memberSnapshots: updatedSnapshots,
      walletBalancesByAccountPaise: walletBalances,
    },
  };
}

export function rejectCalculationBatchState(
  batch: PipelineBatchResult,
  params: { actorId: string; canApprove: boolean; reason: string; nowIso?: string }
): { ok: true; batch: PipelineBatchResult } | { ok: false; code: string; error: string } {
  if (!params.canApprove) {
    return { ok: false, code: 'PERMISSION_DENIED', error: 'Missing income.approve permission.' };
  }
  if (batch.status === 'APPROVED' || batch.status === 'PAID') {
    return { ok: false, code: 'CANNOT_REJECT_APPROVED', error: 'Approved or Paid batches cannot be rejected. Post reversal entries instead.' };
  }
  if (!params.reason || params.reason.trim().length < 5) {
    return { ok: false, code: 'REASON_REQUIRED', error: 'Rejection reason (minimum 5 characters) is mandatory.' };
  }
  const ts = params.nowIso || new Date().toISOString();
  return {
    ok: true,
    batch: {
      ...batch,
      status: 'REJECTED',
      rejectedBy: params.actorId,
      rejectedAt: ts,
      rejectionReason: params.reason.trim(),
      lines: batch.lines.map((l) => (l.status === 'PENDING' ? { ...l, status: 'REJECTED' as const } : l)),
      memberSnapshots: batch.memberSnapshots.map((s) => ({ ...s, pendingIncomePaise: 0 })),
    },
  };
}

export function recordActualPaymentState(
  batch: PipelineBatchResult,
  params: {
    accountId: string;
    amountPaise: AuthPaise;
    paymentMethod: string;
    paymentReference: string;
    actorId: string;
    canPay: boolean;
    nowIso?: string;
  }
): { ok: true; batch: PipelineBatchResult; payment: SettlementPaymentRecord } | { ok: false; code: string; error: string } {
  if (!params.canPay) {
    return { ok: false, code: 'PERMISSION_DENIED', error: 'Missing income.pay permission.' };
  }
  if (batch.status !== 'APPROVED' && batch.status !== 'PAID') {
    return { ok: false, code: 'APPROVAL_REQUIRED', error: 'Actual payment requires prior Admin batch approval. Never pay pending or blocked batches.' };
  }
  if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
    return { ok: false, code: 'INVALID_AMOUNT', error: 'Payment amount must be a positive integer in paise.' };
  }
  const idem = `pay::${batch.batchId}::${params.accountId}::${params.paymentReference.trim()}`;
  if (batch.payments.some((p) => p.idempotencyKey === idem)) {
    return { ok: false, code: 'DUPLICATE_PAYMENT', error: `Duplicate payment reference ${params.paymentReference} rejected.` };
  }
  const currentWallet = batch.walletBalancesByAccountPaise[params.accountId] || 0;
  if (params.amountPaise > currentWallet) {
    return {
      ok: false,
      code: 'INSUFFICIENT_WALLET_BALANCE',
      error: `Payment (${formatInrFromPaise(params.amountPaise)}) exceeds approved wallet balance (${formatInrFromPaise(currentWallet)}).`,
    };
  }
  const ts = params.nowIso || new Date().toISOString();
  const payment: SettlementPaymentRecord = {
    paymentId: `PAY-${batch.batchCode}-${params.paymentReference.trim()}`,
    idempotencyKey: idem,
    batchId: batch.batchId,
    accountId: params.accountId,
    amountPaise: params.amountPaise,
    paymentMethod: params.paymentMethod,
    paymentReference: params.paymentReference.trim(),
    status: 'paid',
    paidBy: params.actorId,
    paidAt: ts,
  };

  const walletBalances = { ...batch.walletBalancesByAccountPaise, [params.accountId]: currentWallet - params.amountPaise };
  const member = batch.memberSnapshots.find((s) => s.accountId === params.accountId);
  const payLine: ProvenanceLineItem = {
    lineId: `${batch.batchId}-pay-${payment.paymentReference}`,
    ledgerReference: `WSL-${payment.paymentReference}`,
    idempotencyKey: `line::${idem}`,
    accountId: params.accountId,
    userNumber: member?.userNumber || params.accountId,
    fullName: member?.fullName || params.accountId,
    packageCode: member?.packageCode || 'C',
    rankCode: member?.rankCode || 'FRANCHISE',
    monthKey: batch.monthKey,
    level: null,
    txType: 'actual_payment',
    status: 'PAID',
    originalAmountPaise: params.amountPaise,
    signedAmountPaise: -params.amountPaise,
    rateBps: null,
    sourceTransactionId: payment.paymentId,
    formula: `Wallet ${formatInrFromPaise(currentWallet)} − Payment ${formatInrFromPaise(params.amountPaise)} = ${formatInrFromPaise(currentWallet - params.amountPaise)}`,
    inputs: { method: params.paymentMethod, reference: params.paymentReference.trim(), walletBeforePaise: currentWallet },
    calculationBatchId: batch.batchId,
    timestamp: ts,
    ruleConfigVersion: batch.ruleConfigVersion,
    actorOrSource: params.actorId,
    notes: `Actual payout settled via ${params.paymentMethod}.`,
  };

  const updatedSnapshots = batch.memberSnapshots.map((s) =>
    s.accountId === params.accountId
      ? { ...s, walletBalancePaise: walletBalances[s.accountId], paidAmountPaise: s.paidAmountPaise + params.amountPaise }
      : s
  );
  const allWalletsZero = Object.values(walletBalances).every((v) => v === 0);

  return {
    ok: true,
    payment,
    batch: {
      ...batch,
      status: allWalletsZero ? 'PAID' : 'APPROVED',
      lines: [...batch.lines, payLine],
      payments: [...batch.payments, payment],
      memberSnapshots: updatedSnapshots,
      walletBalancesByAccountPaise: walletBalances,
    },
  };
}

// ----------------------------------------------------------------------------
// 6. INDIVIDUAL MEMBER FINANCIAL STATEMENT & FILTERING
// ----------------------------------------------------------------------------

export interface IndividualMemberStatement {
  accountId: string;
  userNumber: string;
  fullName: string;
  packageCode: AuthPackageCode;
  packageEligibilityLabel: string;
  rankCode: ElevaRankCode;
  rankLabel: string;
  sponsorLabel: string;
  placementParentLabel: string;
  treeLineHeadCode: string | null;
  personalBvPaise: AuthPaise;
  teamBvPaise: AuthPaise;
  monthlyBvPaise: AuthPaise;
  rolling3MonthBvPaise: AuthPaise;
  gpgQualified: boolean;
  activeGpgType: 'none' | 'personal' | 'team';
  shirtEntitlementQty: number;
  pantEntitlementQty: number;
  grossGeneratedIncomePaise: AuthPaise;
  seniorOverrideReceivedPaise: AuthPaise;
  seniorOverrideDeductedPaise: AuthPaise;
  companyPoolDeductedPaise: AuthPaise;
  companyReservePaise: AuthPaise;
  tdsDeductionsPaise: AuthPaise;
  pendingIncomePaise: AuthPaise;
  approvedIncomePaise: AuthPaise;
  walletBalancePaise: AuthPaise;
  tokenBalancePaise: AuthPaise;
  withdrawalRequestsPaise: AuthPaise;
  actualPaymentsPaise: AuthPaise;
  reversalsAndAdjustmentsPaise: AuthPaise;
  finalNetPayablePaise: AuthPaise;
  reconciled: boolean;
  lines: ProvenanceLineItem[];
  payments: SettlementPaymentRecord[];
}

export function buildIndividualMemberStatement(params: {
  batch: PipelineBatchResult;
  member: PipelineMember;
  allMembers: ReadonlyArray<PipelineMember>;
  bvReversals?: ReadonlyArray<BvLedgerEntry>;
}): IndividualMemberStatement | null {
  const snap = params.batch.memberSnapshots.find((s) => s.accountId === params.member.accountId);
  if (!snap) return null;

  const memberMap = new Map(params.allMembers.map((m) => [m.accountId, m]));
  const sponsor = params.member.sponsorAccountId ? memberMap.get(params.member.sponsorAccountId) : undefined;
  const parent = params.member.placementParentAccountId ? memberMap.get(params.member.placementParentAccountId) : undefined;
  const memberLines = params.batch.lines.filter((l) => l.accountId === params.member.accountId);
  const memberPayments = params.batch.payments.filter((p) => p.accountId === params.member.accountId);

  const reversalsPaise = (params.bvReversals || [])
    .filter((r) => r.accountId === params.member.accountId && r.entryType === 'reversal')
    .reduce((sum, r) => sum + r.amountPaise, 0);

  const pkgRule = AUTHORITATIVE_CATEGORY_RULES[params.member.packageCode];
  const pkgEligibility = pkgRule.commissionEligibleWhileBase
    ? params.member.paymentVerified && params.member.isActive
      ? 'ELIGIBLE'
      : 'BLOCKED (Inactive / Unverified)'
    : 'INELIGIBLE (Package F until upgraded)';

  const expectedNet =
    snap.memberLevelGrossPayablePaise -
    snap.seniorOverrideDeductedPaise -
    snap.companyPoolDeductedPaise -
    snap.tdsDeductedPaise +
    snap.seniorOverrideReceivedPaise;

  const reconciled =
    params.batch.status === 'BLOCKED_MISSING_CONFIG' ||
    snap.grossGeneratedPaise ===
      snap.memberLevelGrossPayablePaise + snap.companyReservePaise &&
      (params.batch.status === 'REJECTED' ||
        snap.pendingIncomePaise + snap.approvedIncomePaise === expectedNet);

  return {
    accountId: params.member.accountId,
    userNumber: params.member.userNumber,
    fullName: params.member.fullName,
    packageCode: params.member.packageCode,
    packageEligibilityLabel: pkgEligibility,
    rankCode: snap.rankCode,
    rankLabel: snap.rankLabel,
    sponsorLabel: sponsor ? `${sponsor.userNumber} — ${sponsor.fullName}` : 'None (Root)',
    placementParentLabel: parent ? `${parent.userNumber} — ${parent.fullName}` : 'None (Root)',
    treeLineHeadCode: params.member.treeLineHeadCode || null,
    personalBvPaise: snap.personalBvPaise,
    teamBvPaise: snap.monthlyTeamBvPaise,
    monthlyBvPaise: snap.monthlyBvPaise,
    rolling3MonthBvPaise: snap.rolling3MonthBvPaise,
    gpgQualified: snap.gpgQualified,
    activeGpgType: snap.activeGpgType,
    shirtEntitlementQty: snap.shirtEntitlementQty,
    pantEntitlementQty: snap.pantEntitlementQty,
    grossGeneratedIncomePaise: snap.grossGeneratedPaise,
    seniorOverrideReceivedPaise: snap.seniorOverrideReceivedPaise,
    seniorOverrideDeductedPaise: snap.seniorOverrideDeductedPaise,
    companyPoolDeductedPaise: snap.companyPoolDeductedPaise,
    companyReservePaise: snap.companyReservePaise,
    tdsDeductionsPaise: snap.tdsDeductedPaise,
    pendingIncomePaise: snap.pendingIncomePaise,
    approvedIncomePaise: snap.approvedIncomePaise,
    walletBalancePaise: snap.walletBalancePaise,
    tokenBalancePaise: params.member.tokenBalancePaise || 0,
    withdrawalRequestsPaise: params.member.withdrawalRequestsPaise || 0,
    actualPaymentsPaise: snap.paidAmountPaise,
    reversalsAndAdjustmentsPaise: reversalsPaise,
    finalNetPayablePaise: snap.netPayablePaise,
    reconciled,
    lines: memberLines,
    payments: memberPayments,
  };
}

export interface StatementFilterCriteria {
  accountId?: string;
  dateFrom?: string;
  dateTo?: string;
  packageCode?: AuthPackageCode | '';
  rankCode?: ElevaRankCode | '';
  level?: number | '';
  txType?: LedgerTxType | '';
  status?: LedgerEntryStatus | '';
}

export function filterStatementLines(
  lines: ReadonlyArray<ProvenanceLineItem>,
  filter: StatementFilterCriteria
): ProvenanceLineItem[] {
  return lines.filter((l) => {
    if (filter.accountId && l.accountId !== filter.accountId) return false;
    const d = l.timestamp.slice(0, 10);
    if (filter.dateFrom && d < filter.dateFrom) return false;
    if (filter.dateTo && d > filter.dateTo) return false;
    if (filter.packageCode && l.packageCode !== filter.packageCode) return false;
    if (filter.rankCode && l.rankCode !== filter.rankCode) return false;
    if (filter.level !== '' && filter.level !== undefined && l.level !== filter.level) return false;
    if (filter.txType && l.txType !== filter.txType) return false;
    if (filter.status && l.status !== filter.status) return false;
    return true;
  });
}

// ----------------------------------------------------------------------------
// 7. SAFE PRE-POSTGRESQL [TEST] SAMPLE FIXTURE (EXPLICITLY LABELLED SIMULATION)
// ----------------------------------------------------------------------------

export function createPrePgTestSimulationFixture() {
  const monthKey = '2026-12';
  // Full 6-level matrix chain (L1–L6 = 42%) + Inactive S. Senior (Company Pool) + Non-GPG (Company Reserve)
  const members: PipelineMember[] = [
    {
      accountId: 'test-sr-c',
      userNumber: 'ET-TEST-001',
      fullName: '[TEST] L6 Active S. Senior Head',
      packageCode: 'C',
      status: 'active',
      paymentVerified: true,
      previousRank: 'COUNT',
      sponsorAccountId: null,
      placementParentAccountId: null,
      treeLineHeadCode: 'HEAD-A',
      isSeniorS: true,
      isActive: true,
      isPresent: true,
    },
    {
      accountId: 'test-sr-inactive',
      userNumber: 'ET-TEST-002',
      fullName: '[TEST] L5 Inactive S. Senior (Pool)',
      packageCode: 'C',
      status: 'inactive',
      paymentVerified: true,
      previousRank: 'BARON',
      sponsorAccountId: 'test-sr-c',
      placementParentAccountId: 'test-sr-c',
      positionIndex: 1,
      isSeniorS: true,
      isActive: false,
      isPresent: true,
    },
    {
      accountId: 'test-sr-b',
      userNumber: 'ET-TEST-003',
      fullName: '[TEST] L4 Active S. Senior',
      packageCode: 'C',
      status: 'active',
      paymentVerified: true,
      previousRank: 'BARON',
      sponsorAccountId: 'test-sr-c',
      placementParentAccountId: 'test-sr-inactive',
      positionIndex: 1,
      isSeniorS: true,
      isActive: true,
      isPresent: true,
    },
    {
      accountId: 'test-active-m',
      userNumber: 'ET-TEST-004',
      fullName: '[TEST] L3 Active Member GPG',
      packageCode: 'C',
      status: 'active',
      paymentVerified: true,
      previousRank: 'COUNT',
      sponsorAccountId: 'test-sr-c',
      placementParentAccountId: 'test-sr-b',
      positionIndex: 1,
      isSeniorS: false,
      isActive: true,
      isPresent: true,
    },
    {
      accountId: 'test-l2-m',
      userNumber: 'ET-TEST-005',
      fullName: '[TEST] L2 Active Member GPG',
      packageCode: 'B',
      status: 'active',
      paymentVerified: true,
      previousRank: 'BARON',
      sponsorAccountId: 'test-sr-b',
      placementParentAccountId: 'test-active-m',
      positionIndex: 1,
      isSeniorS: false,
      isActive: true,
      isPresent: true,
    },
    {
      accountId: 'test-nongpg-m',
      userNumber: 'ET-TEST-006',
      fullName: '[TEST] L1 Non-GPG (Reserve)',
      packageCode: 'B',
      status: 'active',
      paymentVerified: true,
      previousRank: 'BARON',
      sponsorAccountId: 'test-sr-b',
      placementParentAccountId: 'test-l2-m',
      positionIndex: 1,
      isSeniorS: false,
      isActive: true,
      isPresent: true,
    },
    {
      accountId: 'test-buyer-f',
      userNumber: 'ET-TEST-007',
      fullName: '[TEST] Package F Buyer',
      packageCode: 'F',
      status: 'active',
      paymentVerified: true,
      previousRank: 'FRANCHISE',
      sponsorAccountId: 'test-active-m',
      placementParentAccountId: 'test-nongpg-m',
      positionIndex: 1,
      isSeniorS: false,
      isActive: true,
      isPresent: true,
    },
  ];

  const bvLedger: BvLedgerEntry[] = [
    {
      bvEntryId: 'bv-test-001',
      ledgerRef: 'BVL-TEST-ORD-101',
      idempotencyKey: 'bv::order::ORD-TEST-101::sku::ET-C-SET::cumqty::1',
      entryType: 'dispatch_credit',
      orderId: 'ORD-TEST-101',
      accountId: 'test-buyer-f',
      monthKey,
      sku: 'ET-C-SET',
      qty: 1,
      unitBvPaise: 10100000, // ₹1,01,000.00 Package C original amount (excl. GST)
      amountPaise: 10100000,
      reversalOfEntryId: null,
      reason: '[TEST] Eligible Package C ₹1,01,000 excl. GST',
      actorId: 'test-admin',
      timestamp: '2026-12-10T09:00:00.000Z',
    },
  ];

  const renewals: MonthlyGpgRenewalRecord[] = [
    { renewalId: 'rn-001', accountId: 'test-sr-c', monthKey, gpgType: 'team', paidAmountPaise: 450000, paymentVerified: true, timestamp: '2026-12-05T10:00:00.000Z' },
    { renewalId: 'rn-002', accountId: 'test-sr-b', monthKey, gpgType: 'personal', paidAmountPaise: 250000, paymentVerified: true, timestamp: '2026-12-05T10:05:00.000Z' },
    { renewalId: 'rn-003', accountId: 'test-active-m', monthKey, gpgType: 'personal', paidAmountPaise: 250000, paymentVerified: true, timestamp: '2026-12-05T10:10:00.000Z' },
    { renewalId: 'rn-004', accountId: 'test-l2-m', monthKey, gpgType: 'personal', paidAmountPaise: 250000, paymentVerified: true, timestamp: '2026-12-05T10:15:00.000Z' },
  ];

  return { monthKey, members, bvLedger, renewals };
}
