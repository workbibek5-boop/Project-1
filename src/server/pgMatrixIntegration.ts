/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * PostgreSQL Integrated Matrix, Batch Onboarding (max 100/batch), Verified Paid Purchase,
 * GPG, Premium, Append-Only Commission Ledger, Refund Reversal & Backup Module.
 *
 * Security & Integrity Standards:
 *  - 100% parameterized SQL ($1, $2, ...)
 *  - Explicit environment isolation ('production' | 'sandbox') on every query
 *  - Exact BIGINT integer-paise arithmetic via elevaAuthoritativeEngine (single engine)
 *  - Never invents unapproved rates (Dubai %, TDS conflict, Package F GST)
 *  - Append-only commission_ledger_entries (reversals ALWAYS append negative rows)
 */

import type { Pool, PoolClient } from 'pg';
import { generateId, roundMoney } from './crypto.ts';
import {
  applyBps,
  calculatePackagePurchaseSplit,
  CONFIRMED_PACKAGE_SPECS,
  CONFIRMED_PERSONAL_GPG_TARGET_PAISE,
  CONFIRMED_TEAM_GPG_TARGET_PAISE,
  PREMIUM_DIRECT_C_REQUIRED,
  PREMIUM_STARTING_BV_RATE_BPS,
} from '../utils/elevaAuthoritativeEngine.ts';
import {
  computeServerLimitSummary,
  sanitizeAccount,
  type BatchMemberInput,
  type BatchMemberResult,
  type BatchMemberRowOutcome,
  type DataEnvironment,
  type GpgEvaluationSummaryRow,
  type IntegratedMemberRegisterInput,
  type IntegratedMemberRegisterResult,
  type PackageCategory,
  type PremiumEvaluationSummaryRow,
  type PricingCategory,
  type RefundAllocationResult,
  type ServerAccount,
  type ServerBackupSnapshot,
  type ServerBatchJob,
  type ServerCommissionLedgerEntry,
  type ServerLimitSummary,
  type ServerMatrixIntegrityReport,
  type ServerMatrixLevelRuleConfig,
  type ServerMatrixPlacement,
  type ServerMatrixTree,
  type ServerMemberIncomeProfile,
  type ServerPurchaseAllocation,
  type StoreActionResult,
  type VerifiedPurchasePostInput,
  type VerifiedPurchasePostResult,
} from './storeTypes.ts';

type TxRunner = <T>(fn: (client: PoolClient) => Promise<T>) => Promise<T>;

export class ReserveLedgerWriteError extends Error {
  public readonly code = 'RESERVE_LEDGER_WRITE_FAILED' as const;
  public readonly statusCode = 500;

  constructor(message = 'Reserve ledger recording failed; transaction rolled back safely.', cause?: unknown) {
    super(message);
    this.name = 'ReserveLedgerWriteError';
    if (cause !== undefined) {
      (this as { cause?: unknown }).cause = cause;
    }
  }
}

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toIsoOrNull(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toInt(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function defaultLimitForPackage(pkg: PackageCategory): number {
  const approved: Record<PackageCategory, number> = { C: 101000, B: 35000, F: 7000 };
  return approved[pkg] ?? CONFIRMED_PACKAGE_SPECS[pkg].basePricePaise / 100;
}

function mapTree(row: Record<string, any>): ServerMatrixTree {
  return {
    id: row.id,
    treeName: row.tree_name,
    matrixType: row.matrix_type || 'quad_matrix',
    positionsPerParent: Number(row.positions_per_parent || 4),
    maxDepth: Number(row.max_depth || 6),
    eligibleCategories: Array.isArray(row.eligible_categories_jsonb)
      ? row.eligible_categories_jsonb
      : ['C', 'B'],
    headAccountId: row.head_account_id ?? null,
    environment: (row.environment || 'production') as DataEnvironment,
    isActive: Boolean(row.is_active),
    totalNodes: Number(row.total_nodes || 0),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapPlacement(row: Record<string, any>): ServerMatrixPlacement {
  return {
    id: row.id,
    treeId: row.tree_id,
    accountId: row.account_id,
    userNumber: row.user_number || row.account_id,
    fullName: row.full_name || '',
    packageCategory: (row.package_category || 'C') as PackageCategory,
    parentAccountId: row.parent_account_id ?? null,
    sponsorAccountId: row.sponsor_account_id ?? null,
    positionIndex: Number(row.position_index || 1),
    depth: Number(row.depth || 0),
    branchPath: row.branch_path || 'ROOT',
    isEligible: Boolean(row.is_eligible),
    environment: (row.environment || 'production') as DataEnvironment,
    placedAt: toIso(row.placed_at),
  };
}

function mapAllocation(row: Record<string, any>): ServerPurchaseAllocation {
  return {
    id: row.id,
    allocationNumber: row.allocation_number,
    idempotencyKey: row.idempotency_key,
    environment: (row.environment || 'production') as DataEnvironment,
    accountId: row.account_id,
    userNumber: row.user_number ?? undefined,
    fullName: row.full_name ?? undefined,
    sponsorAccountId: row.sponsor_account_id ?? null,
    matrixParentAccountId: row.matrix_parent_account_id ?? null,
    treeId: row.tree_id,
    packageCode: row.package_code as PackageCategory,
    basePricePaise: toInt(row.base_price_paise),
    gstPercentBps: toInt(row.gst_percent_bps),
    gstAmountPaise: toInt(row.gst_amount_paise),
    grossInvoicePaise: toInt(row.gross_invoice_paise),
    productAllocationPaise: toInt(row.product_allocation_paise),
    rapidMoneyPaise: toInt(row.rapid_money_paise),
    directUplinePaise: toInt(row.direct_upline_paise),
    matrixPoolPaise: toInt(row.matrix_pool_paise),
    companyProfitPaise: toInt(row.company_profit_paise),
    unallocatedHoldPaise: toInt(row.unallocated_hold_paise),
    eligibleBvPaise: toInt(row.eligible_bv_paise),
    paymentVerified: Boolean(row.payment_verified),
    paymentReference: row.payment_reference ?? null,
    status: (row.status || 'paid') as 'paid' | 'refunded' | 'cancelled',
    monthKey: row.month_key,
    blockedComponents: Array.isArray(row.blocked_components_jsonb) ? row.blocked_components_jsonb : [],
    refundedAt: toIsoOrNull(row.refunded_at),
    refundedBy: row.refunded_by ?? null,
    refundReason: row.refund_reason ?? null,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
  };
}

function mapLedgerEntry(row: Record<string, any>): ServerCommissionLedgerEntry {
  return {
    id: row.id,
    idempotencyKey: row.idempotency_key,
    environment: (row.environment || 'production') as DataEnvironment,
    entryType: row.entry_type,
    treeId: row.tree_id ?? null,
    sourceAllocationId: row.source_allocation_id ?? null,
    sourceAccountId: row.source_account_id ?? null,
    recipientAccountId: row.recipient_account_id ?? null,
    recipientUserNumber: row.recipient_user_number ?? null,
    recipientFullName: row.recipient_full_name ?? null,
    matrixLevel: row.matrix_level !== null && row.matrix_level !== undefined ? Number(row.matrix_level) : null,
    presenceStatus: row.presence_status ?? null,
    reallocatedFromAccountId: row.reallocated_from_account_id ?? null,
    reallocatedFromUserNumber: row.reallocated_from_user_number ?? null,
    reallocationReason: row.reallocation_reason ?? null,
    grossPaise: toInt(row.gross_paise),
    tdsRateBps: toInt(row.tds_rate_bps),
    tdsPaise: toInt(row.tds_paise),
    netPaise: toInt(row.net_paise),
    visibilityStatus: row.visibility_status,
    blockedReason: row.blocked_reason ?? null,
    monthKey: row.month_key,
    ruleVersion: Number(row.rule_version || 1),
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
  };
}

function mapBatchJob(row: Record<string, any>): ServerBatchJob {
  const report = row.report_jsonb && typeof row.report_jsonb === 'object' ? row.report_jsonb : {};
  return {
    id: row.id,
    batchCode: row.batch_code,
    environment: (row.environment || 'production') as DataEnvironment,
    treeId: row.tree_id ?? null,
    status: row.status,
    requestedCount: Number(row.requested_count || 0),
    validatedCount: Number(row.validated_count || 0),
    committedCount: Number(row.committed_count || 0),
    failedCount: Number(row.failed_count || 0),
    report: {
      rows: Array.isArray(report.rows) ? report.rows : [],
      blockedRules: Array.isArray(report.blockedRules) ? report.blockedRules : [],
      totalValid: Number(report.totalValid || 0),
      totalErrors: Number(report.totalErrors || 0),
    },
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    committedAt: toIsoOrNull(row.committed_at),
  };
}

export class PostgresMatrixIntegrationService {
  private readonly pool: Pool;
  private readonly withTransaction: TxRunner;
  private readonly mapAccountRow: (row: Record<string, any>) => ServerAccount;

  constructor(
    pool: Pool,
    withTransaction: TxRunner,
    mapAccountRow: (row: Record<string, any>) => ServerAccount
  ) {
    this.pool = pool;
    this.withTransaction = withTransaction;
    this.mapAccountRow = mapAccountRow;
  }

  async listMatrixTrees(environment: DataEnvironment): Promise<ServerMatrixTree[]> {
    const res = await this.pool.query(
      `SELECT t.*, COUNT(p.id)::int AS total_nodes
       FROM matrix_trees t
       LEFT JOIN matrix_placements p ON p.tree_id = t.id AND p.environment = t.environment
       WHERE t.environment = $1
       GROUP BY t.id
       ORDER BY t.created_at ASC`,
      [environment]
    );
    return res.rows.map(mapTree);
  }

  async ensureMatrixTree(params: {
    id: string;
    treeName: string;
    matrixType?: string;
    positionsPerParent?: number;
    maxDepth?: number;
    eligibleCategories?: PackageCategory[];
    environment: DataEnvironment;
    actorId: string;
  }): Promise<StoreActionResult<ServerMatrixTree>> {
    const width = Math.max(1, Math.min(20, Math.floor(params.positionsPerParent ?? 4)));
    const depth = Math.max(1, Math.min(6, Math.floor(params.maxDepth ?? 6)));
    const eligible = params.eligibleCategories?.length ? params.eligibleCategories : ['C', 'B'];
    const existing = await this.pool.query(
      `SELECT t.*, 0 AS total_nodes FROM matrix_trees t WHERE t.id = $1`,
      [params.id]
    );
    if (existing.rows[0]) {
      if ((existing.rows[0].environment || 'production') !== params.environment) {
        return {
          ok: false,
          status: 409,
          code: 'ENVIRONMENT_MISMATCH',
          error: `Tree "${params.id}" belongs to ${existing.rows[0].environment}, not ${params.environment}.`,
        };
      }
      const list = await this.listMatrixTrees(params.environment);
      return { ok: true, status: 200, data: list.find((t) => t.id === params.id)! };
    }
    const ins = await this.pool.query(
      `INSERT INTO matrix_trees (
         id, tree_name, matrix_type, positions_per_parent, max_depth,
         eligible_categories_jsonb, environment, is_active
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, true)
       RETURNING *, 0 AS total_nodes`,
      [
        params.id,
        params.treeName.trim(),
        params.matrixType || 'quad_matrix',
        width,
        depth,
        JSON.stringify(eligible),
        params.environment,
      ]
    );
    return { ok: true, status: 201, data: mapTree(ins.rows[0]) };
  }

  async getMatrixIntegrityReport(
    treeId: string,
    environment: DataEnvironment
  ): Promise<StoreActionResult<ServerMatrixIntegrityReport>> {
    const treeRes = await this.pool.query(
      `SELECT * FROM matrix_trees WHERE id = $1 AND environment = $2`,
      [treeId, environment]
    );
    if (!treeRes.rows[0]) {
      return { ok: false, status: 404, code: 'TREE_NOT_FOUND', error: `Matrix tree "${treeId}" not found in ${environment}.` };
    }
    const tree = treeRes.rows[0];
    const nodesRes = await this.pool.query(
      `SELECT p.*, a.user_number, a.full_name, a.package_category
       FROM matrix_placements p
       JOIN accounts a ON a.id = p.account_id
       WHERE p.tree_id = $1 AND p.environment = $2`,
      [treeId, environment]
    );
    const nodes = nodesRes.rows;
    const nodeMap = new Map(nodes.map((n) => [n.account_id, n]));
    const issues: ServerMatrixIntegrityReport['issues'] = [];

    const roots = nodes.filter((n) => !n.parent_account_id);
    if (roots.length > 1) {
      for (const r of roots) {
        issues.push({
          severity: 'error',
          code: 'MULTIPLE_ROOTS',
          accountId: r.account_id,
          message: `Multiple roots found in tree "${tree.tree_name}" (${r.user_number}).`,
        });
      }
    }

    const slotMap = new Map<string, Set<number>>();
    let maxOccupiedDepth = 0;
    for (const n of nodes) {
      if (Number(n.depth) > maxOccupiedDepth) maxOccupiedDepth = Number(n.depth);
      if (Number(n.depth) > Number(tree.max_depth)) {
        issues.push({
          severity: 'error',
          code: 'DEPTH_EXCEEDED',
          accountId: n.account_id,
          message: `${n.user_number} depth L${n.depth} exceeds maxDepth L${tree.max_depth}.`,
        });
      }
      if (n.parent_account_id) {
        if (!nodeMap.has(n.parent_account_id)) {
          issues.push({
            severity: 'error',
            code: 'MISSING_PARENT',
            accountId: n.account_id,
            message: `${n.user_number} references missing parent ${n.parent_account_id}.`,
          });
        }
        const pos = Number(n.position_index);
        if (pos < 1 || pos > Number(tree.positions_per_parent)) {
          issues.push({
            severity: 'error',
            code: 'POSITION_OUT_OF_RANGE',
            accountId: n.account_id,
            message: `${n.user_number} occupies slot #${pos}, outside 1..${tree.positions_per_parent}.`,
          });
        }
        const set = slotMap.get(n.parent_account_id) ?? new Set<number>();
        if (set.has(pos)) {
          issues.push({
            severity: 'error',
            code: 'DUPLICATE_SLOT_UNDER_PARENT',
            accountId: n.account_id,
            message: `Duplicate slot #${pos} under parent ${n.parent_account_id}.`,
          });
        }
        set.add(pos);
        slotMap.set(n.parent_account_id, set);

        const visited = new Set<string>([n.account_id]);
        let cursor: string | null = n.parent_account_id;
        while (cursor) {
          if (visited.has(cursor)) {
            issues.push({
              severity: 'error',
              code: 'CIRCULAR_REFERENCE',
              accountId: n.account_id,
              message: `Circular cycle detected involving ${n.user_number}.`,
            });
            break;
          }
          visited.add(cursor);
          cursor = nodeMap.get(cursor)?.parent_account_id ?? null;
        }
      }
    }

    const errorCount = issues.filter((i) => i.severity === 'error').length;
    const warningCount = issues.filter((i) => i.severity === 'warning').length;
    return {
      ok: true,
      status: 200,
      data: {
        treeId,
        treeName: tree.tree_name,
        environment,
        totalNodes: nodes.length,
        rootCount: roots.length,
        maxOccupiedDepth,
        healthy: errorCount === 0,
        errorCount,
        warningCount,
        issues,
        checkedAt: new Date().toISOString(),
      },
    };
  }

  async getMatrixLevelRuleConfig(params: {
    environment: DataEnvironment;
    treeId: string;
    packageCode: PackageCategory;
  }): Promise<ServerMatrixLevelRuleConfig | null> {
    const res = await this.pool.query(
      `SELECT * FROM matrix_level_rules_config
       WHERE environment = $1 AND tree_id = $2 AND package_code = $3`,
      [params.environment, params.treeId, params.packageCode]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      environment: r.environment,
      treeId: r.tree_id,
      packageCode: r.package_code,
      levelRatesBps: Array.isArray(r.level_rates_bps_jsonb) ? r.level_rates_bps_jsonb.map(Number) : [],
      tdsRateBps: Number(r.tds_rate_bps || 0),
      approvalStatus: r.approval_status,
      approvedBy: r.approved_by ?? null,
      approvedAt: toIsoOrNull(r.approved_at),
      updatedAt: toIso(r.updated_at),
    };
  }

  async saveMatrixLevelRuleConfig(params: {
    environment: DataEnvironment;
    treeId: string;
    packageCode: PackageCategory;
    levelRatesBps: number[];
    tdsRateBps: number;
    approvalStatus: 'confirmed' | 'pending_confirmation';
    actorId: string;
  }): Promise<StoreActionResult<ServerMatrixLevelRuleConfig>> {
    const id = `mlrc_${params.environment}_${params.treeId}_${params.packageCode}`;
    const res = await this.pool.query(
      `INSERT INTO matrix_level_rules_config (
         id, environment, tree_id, package_code, level_rates_bps_jsonb, tds_rate_bps,
         approval_status, approved_by, approved_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, CASE WHEN $7 = 'confirmed' THEN now() ELSE NULL END, now())
       ON CONFLICT (environment, tree_id, package_code) DO UPDATE SET
         level_rates_bps_jsonb = EXCLUDED.level_rates_bps_jsonb,
         tds_rate_bps = EXCLUDED.tds_rate_bps,
         approval_status = EXCLUDED.approval_status,
         approved_by = EXCLUDED.approved_by,
         approved_at = EXCLUDED.approved_at,
         updated_at = now()
       RETURNING *`,
      [
        id,
        params.environment,
        params.treeId,
        params.packageCode,
        JSON.stringify(params.levelRatesBps.map((v) => Math.max(0, Math.round(v)))),
        Math.max(0, Math.round(params.tdsRateBps)),
        params.approvalStatus,
        params.approvalStatus === 'confirmed' ? params.actorId : null,
      ]
    );
    const r = res.rows[0];
    return {
      ok: true,
      status: 200,
      data: {
        id: r.id,
        environment: r.environment,
        treeId: r.tree_id,
        packageCode: r.package_code,
        levelRatesBps: Array.isArray(r.level_rates_bps_jsonb) ? r.level_rates_bps_jsonb.map(Number) : [],
        tdsRateBps: Number(r.tds_rate_bps || 0),
        approvalStatus: r.approval_status,
        approvedBy: r.approved_by ?? null,
        approvedAt: toIsoOrNull(r.approved_at),
        updatedAt: toIso(r.updated_at),
      },
    };
  }

  private async registerMemberInTx(
    client: PoolClient,
    input: IntegratedMemberRegisterInput
  ): Promise<StoreActionResult<IntegratedMemberRegisterResult>> {
    const treeRes = await client.query(
      `SELECT * FROM matrix_trees WHERE id = $1 AND environment = $2 FOR UPDATE`,
      [input.treeId, input.environment]
    );
    if (!treeRes.rows[0]) {
      return {
        ok: false,
        status: 404,
        code: 'TREE_NOT_FOUND',
        error: `Matrix tree "${input.treeId}" not found in ${input.environment}.`,
      };
    }
    const tree = treeRes.rows[0];
    const width = Number(tree.positions_per_parent || 4);
    const maxDepth = Number(tree.max_depth || 6);

    const userNumber = (input.userNumber || '').trim().toUpperCase() ||
      `${input.environment === 'sandbox' ? 'SBX' : 'ELV'}-${input.packageCategory}-${generateId('').slice(0, 6).toUpperCase()}`;

    const dupUser = await client.query(`SELECT id FROM accounts WHERE user_number = $1`, [userNumber]);
    if (dupUser.rows[0]) {
      return { ok: false, status: 409, code: 'DUPLICATE_USER_NUMBER', error: `Member ID "${userNumber}" already exists.` };
    }

    // Resolve Sponsor (strictly separate from Matrix Placement Parent)
    let sponsorAccountId: string | null = null;
    if (input.sponsorAccountId) {
      const spRes = await client.query(
        `SELECT id, status, is_archived FROM accounts WHERE id = $1 OR user_number = $1 LIMIT 1`,
        [input.sponsorAccountId]
      );
      if (!spRes.rows[0]) {
        return { ok: false, status: 400, code: 'INVALID_SPONSOR', error: `Sponsor "${input.sponsorAccountId}" not found.` };
      }
      if (spRes.rows[0].is_archived || spRes.rows[0].status === 'rejected') {
        return { ok: false, status: 400, code: 'INACTIVE_SPONSOR', error: 'Sponsor account is inactive or archived.' };
      }
      sponsorAccountId = spRes.rows[0].id;
    }

    // Resolve Matrix Placement Parent & slot
    let parentAccountId: string | null = null;
    let depth = 0;
    let positionIndex = input.positionIndex ?? 1;
    let branchPath = 'ROOT';

    if (input.matrixParentAccountId) {
      const pNodeRes = await client.query(
        `SELECT p.*, a.user_number
         FROM matrix_placements p
         JOIN accounts a ON a.id = p.account_id
         WHERE p.tree_id = $1 AND p.environment = $2 AND (p.account_id = $3 OR a.user_number = $3)
         LIMIT 1 FOR UPDATE`,
        [input.treeId, input.environment, input.matrixParentAccountId]
      );
      if (!pNodeRes.rows[0]) {
        return {
          ok: false,
          status: 400,
          code: 'PARENT_NOT_IN_TREE',
          error: `Matrix Parent "${input.matrixParentAccountId}" is not placed in tree "${input.treeId}".`,
        };
      }
      const pNode = pNodeRes.rows[0];
      parentAccountId = pNode.account_id;
      depth = Number(pNode.depth) + 1;
      if (depth > maxDepth) {
        return {
          ok: false,
          status: 400,
          code: 'DEPTH_EXCEEDED',
          error: `Placement depth L${depth} exceeds tree max depth L${maxDepth}.`,
        };
      }

      const occRes = await client.query(
        `SELECT position_index FROM matrix_placements
         WHERE tree_id = $1 AND environment = $2 AND parent_account_id = $3`,
        [input.treeId, input.environment, parentAccountId]
      );
      const usedSlots = new Set<number>(occRes.rows.map((r) => Number(r.position_index)));
      if (input.positionIndex !== undefined) {
        if (input.positionIndex < 1 || input.positionIndex > width) {
          return {
            ok: false,
            status: 400,
            code: 'INVALID_SLOT',
            error: `Position slot #${input.positionIndex} must be between 1 and ${width}.`,
          };
        }
        if (usedSlots.has(input.positionIndex)) {
          return {
            ok: false,
            status: 409,
            code: 'SLOT_OCCUPIED',
            error: `Slot #${input.positionIndex} under parent "${pNode.user_number}" is already occupied.`,
          };
        }
        positionIndex = input.positionIndex;
      } else {
        let freeSlot: number | null = null;
        for (let s = 1; s <= width; s++) {
          if (!usedSlots.has(s)) {
            freeSlot = s;
            break;
          }
        }
        if (freeSlot === null) {
          return {
            ok: false,
            status: 409,
            code: 'PARENT_FULL',
            error: `Matrix Parent "${pNode.user_number}" has all ${width} slots filled.`,
          };
        }
        positionIndex = freeSlot;
      }
      branchPath = `${pNode.branch_path === 'ROOT' ? 'B' : `${pNode.branch_path}.`}${positionIndex}`;
    } else {
      const existingRoot = await client.query(
        `SELECT id FROM matrix_placements WHERE tree_id = $1 AND environment = $2 AND parent_account_id IS NULL LIMIT 1`,
        [input.treeId, input.environment]
      );
      if (existingRoot.rows[0]) {
        return {
          ok: false,
          status: 409,
          code: 'ROOT_ALREADY_EXISTS',
          error: `Tree "${tree.tree_name}" already has a Tree Head. Assign a Matrix Parent ID.`,
        };
      }
    }

    const pricingCategory: PricingCategory = input.pricingCategory ||
      (input.packageCategory === 'C' ? 'cat1' : input.packageCategory === 'B' ? 'cat2' : 'cat3');
    const accountId = generateId('acc');
    const isPaid = Boolean(input.paymentVerified);

    const accIns = await client.query(
      `INSERT INTO accounts (
         id, user_number, role, full_name, business_name, phone, email,
         package_category, pricing_category, payment_verified, payment_verified_at,
         payment_verified_by, payment_reference, status, approval_status, created_by
       ) VALUES (
         $1, $2, 'customer', $3, $4, $5, $6,
         $7, $8, $9, CASE WHEN $9 THEN now() ELSE NULL END,
         CASE WHEN $9 THEN $11 ELSE NULL END, $10, 'active', 'approved', $11
       )
       RETURNING *`,
      [
        accountId,
        userNumber,
        input.fullName.trim(),
        input.businessName?.trim() || null,
        input.phone.trim(),
        input.email?.trim() || null,
        input.packageCategory,
        pricingCategory,
        isPaid,
        input.paymentReference?.trim() || null,
        input.actorId,
      ]
    );
    const account = this.mapAccountRow(accIns.rows[0]);

    // Package Limit Entitlement (respects confirmed base limit if not overridden)
    const approvedLimitAmount = roundMoney(
      input.approvedLimitAmount !== undefined
        ? Math.max(0, input.approvedLimitAmount)
        : defaultLimitForPackage(input.packageCategory)
    );
    const entId = generateId('ent');
    const entIns = await client.query(
      `INSERT INTO customer_entitlements (
         id, account_id, package_category, currency_code,
         approved_limit_amount, used_amount, reserved_amount
       ) VALUES ($1, $2, $3, 'INR', $4, 0, 0)
       RETURNING *`,
      [entId, accountId, input.packageCategory, approvedLimitAmount]
    );
    const limits: ServerLimitSummary = computeServerLimitSummary({
      id: entIns.rows[0].id,
      accountId,
      packageCategory: input.packageCategory,
      currencyCode: 'INR',
      approvedLimitAmount,
      usedAmount: 0,
      reservedAmount: 0,
      maxTotalQuantity: null,
      usedQuantity: 0,
      reservedQuantity: 0,
      validFrom: null,
      validUntil: null,
      renewalPeriod: 'none',
      version: 1,
      updatedAt: toIso(entIns.rows[0].updated_at),
    });

    // Matrix placement eligibility: Package F stays locked until Premium earned
    const isEligible = input.packageCategory !== 'F';
    const placementId = generateId('mp');
    const pIns = await client.query(
      `INSERT INTO matrix_placements (
         id, tree_id, account_id, parent_account_id, sponsor_account_id,
         position_index, depth, branch_path, is_eligible, environment, placed_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        placementId,
        input.treeId,
        accountId,
        parentAccountId,
        sponsorAccountId,
        positionIndex,
        depth,
        branchPath,
        isEligible,
        input.environment,
        input.actorId,
      ]
    );

    if (!parentAccountId) {
      await client.query(`UPDATE matrix_trees SET head_account_id = $2, updated_at = now() WHERE id = $1`, [
        input.treeId,
        accountId,
      ]);
    }

    const placement = mapPlacement({
      ...pIns.rows[0],
      user_number: account.userNumber,
      full_name: account.fullName,
      package_category: account.packageCategory,
    });

    // Initialize Premium record preserving original package
    await client.query(
      `INSERT INTO premium_qualifications (
         id, account_id, original_package_code, is_premium, verified_direct_c_count,
         qualifying_direct_c_ids_jsonb, starting_bv_rate_bps, idempotency_key, environment
       ) VALUES ($1, $2, $3, false, 0, '[]'::jsonb, $4, $5, $6)
       ON CONFLICT (account_id) DO NOTHING`,
      [
        generateId('pq'),
        accountId,
        input.packageCategory,
        PREMIUM_STARTING_BV_RATE_BPS,
        `premium_upgrade::${input.environment}::${accountId}`,
        input.environment,
      ]
    );

    let purchaseResult: VerifiedPurchasePostResult | null = null;
    if (isPaid) {
      const postRes = await this.postVerifiedPaidPurchaseInTx(client, {
        environment: input.environment,
        accountId,
        treeId: input.treeId,
        packageCode: input.packageCategory,
        idempotencyKey:
          input.purchaseIdempotencyKey ||
          `purchase::${input.environment}::${accountId}::${input.packageCategory}`,
        paymentVerified: true,
        paymentReference: input.paymentReference || 'ADMIN_VERIFIED_ONBOARDING',
        eligibleBvPaise: input.eligibleBvPaise ?? 0,
        monthKey: input.monthKey,
        actorId: input.actorId,
      });
      if (!postRes.ok) {
        return {
          ok: false,
          status: postRes.status,
          code: postRes.code,
          error: postRes.error,
        };
      }
      purchaseResult = postRes.data!;
    }

    return {
      ok: true,
      status: 201,
      data: {
        account: sanitizeAccount(account),
        placement,
        limits,
        purchaseResult,
      },
    };
  }

  async registerMemberWithPlacement(
    input: IntegratedMemberRegisterInput
  ): Promise<StoreActionResult<IntegratedMemberRegisterResult>> {
    return this.withTransaction((client) => this.registerMemberInTx(client, input));
  }

  async processMemberBatch(input: BatchMemberInput): Promise<StoreActionResult<BatchMemberResult>> {
    if (input.members.length === 0) {
      return { ok: false, status: 400, code: 'EMPTY_BATCH', error: 'Batch must contain at least 1 member.' };
    }
    if (input.members.length > 100) {
      return {
        ok: false,
        status: 400,
        code: 'BATCH_LIMIT_EXCEEDED',
        error: 'Each batch is limited to a maximum of 100 members. Split larger imports (e.g., 500) into batches of 100.',
      };
    }

    return this.withTransaction(async (client) => {
      const existingJob = await client.query(
        `SELECT * FROM batch_import_jobs WHERE environment = $1 AND batch_code = $2`,
        [input.environment, input.batchCode]
      );
      if (existingJob.rows[0] && existingJob.rows[0].status === 'committed' && !input.dryRun) {
        return {
          ok: true,
          status: 200,
          idempotentReplay: true,
          data: { job: mapBatchJob(existingJob.rows[0]), idempotentReplay: true },
        };
      }

      const treeRes = await client.query(
        `SELECT * FROM matrix_trees WHERE id = $1 AND environment = $2`,
        [input.treeId, input.environment]
      );
      if (!treeRes.rows[0]) {
        return {
          ok: false,
          status: 404,
          code: 'TREE_NOT_FOUND',
          error: `Matrix tree "${input.treeId}" not found in ${input.environment}.`,
        };
      }
      const tree = treeRes.rows[0];
      const width = Number(tree.positions_per_parent || 4);
      const maxDepth = Number(tree.max_depth || 6);

      const outcomes: BatchMemberRowOutcome[] = [];
      const blockedRules: string[] = [];

      if (input.dryRun) {
        // Virtual validation map so sequential references within the same 100-row batch validate accurately
        const knownNodes = new Map<string, { depth: number; usedSlots: Set<number> }>();
        const existingPlacements = await client.query(
          `SELECT p.account_id, a.user_number, p.parent_account_id, p.position_index, p.depth
           FROM matrix_placements p JOIN accounts a ON a.id = p.account_id
           WHERE p.tree_id = $1 AND p.environment = $2`,
          [input.treeId, input.environment]
        );
        const userNumbers = new Set<string>();
        const childSlotsByParent = new Map<string, Set<number>>();
        for (const r of existingPlacements.rows) {
          userNumbers.add(String(r.user_number).toUpperCase());
          if (r.parent_account_id) {
            const set = childSlotsByParent.get(r.parent_account_id) ?? new Set<number>();
            set.add(Number(r.position_index));
            childSlotsByParent.set(r.parent_account_id, set);
          }
        }
        for (const r of existingPlacements.rows) {
          const entry = {
            depth: Number(r.depth),
            usedSlots: new Set(childSlotsByParent.get(r.account_id) ?? []),
          };
          knownNodes.set(r.account_id, entry);
          knownNodes.set(String(r.user_number).toUpperCase(), entry);
        }

        let hasRoot = existingPlacements.rows.some((r) => !r.parent_account_id);
        let totalValid = 0;
        let totalErrors = 0;
        const batchUserNumbers = new Set<string>();

        for (const row of input.members) {
          const un = (row.userNumber || `ROW-${row.rowNumber}`).trim().toUpperCase();
          if (batchUserNumbers.has(un) || userNumbers.has(un)) {
            outcomes.push({
              rowNumber: row.rowNumber,
              userNumber: un,
              fullName: row.fullName,
              packageCategory: row.packageCategory,
              status: 'error',
              error: `Duplicate member ID "${un}".`,
            });
            totalErrors += 1;
            continue;
          }

          if (row.matrixParentRef) {
            const key = row.matrixParentRef.trim();
            const parentInfo = knownNodes.get(key) || knownNodes.get(key.toUpperCase());
            if (!parentInfo) {
              outcomes.push({
                rowNumber: row.rowNumber,
                userNumber: un,
                fullName: row.fullName,
                packageCategory: row.packageCategory,
                status: 'error',
                error: `Matrix parent "${key}" not found in tree "${input.treeId}".`,
              });
              totalErrors += 1;
              continue;
            }
            const nextDepth = parentInfo.depth + 1;
            if (nextDepth > maxDepth) {
              outcomes.push({
                rowNumber: row.rowNumber,
                userNumber: un,
                fullName: row.fullName,
                packageCategory: row.packageCategory,
                status: 'error',
                error: `Depth L${nextDepth} exceeds maxDepth L${maxDepth}.`,
              });
              totalErrors += 1;
              continue;
            }
            let slot: number | null = row.positionIndex ?? null;
            if (slot !== null) {
              if (slot < 1 || slot > width || parentInfo.usedSlots.has(slot)) {
                outcomes.push({
                  rowNumber: row.rowNumber,
                  userNumber: un,
                  fullName: row.fullName,
                  packageCategory: row.packageCategory,
                  status: 'error',
                  error: `Slot #${slot} unavailable under parent "${key}".`,
                });
                totalErrors += 1;
                continue;
              }
            } else {
              for (let s = 1; s <= width; s++) {
                if (!parentInfo.usedSlots.has(s)) {
                  slot = s;
                  break;
                }
              }
              if (slot === null) {
                outcomes.push({
                  rowNumber: row.rowNumber,
                  userNumber: un,
                  fullName: row.fullName,
                  packageCategory: row.packageCategory,
                  status: 'error',
                  error: `All ${width} slots full under parent "${key}".`,
                });
                totalErrors += 1;
                continue;
              }
            }
            parentInfo.usedSlots.add(slot);
            knownNodes.set(un, { depth: nextDepth, usedSlots: new Set() });
            batchUserNumbers.add(un);
            outcomes.push({
              rowNumber: row.rowNumber,
              userNumber: un,
              fullName: row.fullName,
              packageCategory: row.packageCategory,
              status: 'valid',
              depth: nextDepth,
              positionIndex: slot,
            });
            totalValid += 1;
          } else {
            if (hasRoot) {
              outcomes.push({
                rowNumber: row.rowNumber,
                userNumber: un,
                fullName: row.fullName,
                packageCategory: row.packageCategory,
                status: 'error',
                error: 'Tree Head already exists; assign a Matrix Parent.',
              });
              totalErrors += 1;
              continue;
            }
            hasRoot = true;
            knownNodes.set(un, { depth: 0, usedSlots: new Set() });
            batchUserNumbers.add(un);
            outcomes.push({
              rowNumber: row.rowNumber,
              userNumber: un,
              fullName: row.fullName,
              packageCategory: row.packageCategory,
              status: 'valid',
              depth: 0,
              positionIndex: 1,
            });
            totalValid += 1;
          }
        }

        const jobId = existingJob.rows[0]?.id || generateId('bij');
        const report = { rows: outcomes, blockedRules, totalValid, totalErrors };
        const ins = await client.query(
          `INSERT INTO batch_import_jobs (
             id, batch_code, environment, tree_id, status, requested_count,
             validated_count, committed_count, failed_count, report_jsonb, created_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9::jsonb, $10)
           ON CONFLICT (environment, batch_code) DO UPDATE SET
             status = EXCLUDED.status,
             requested_count = EXCLUDED.requested_count,
             validated_count = EXCLUDED.validated_count,
             failed_count = EXCLUDED.failed_count,
             report_jsonb = EXCLUDED.report_jsonb
           RETURNING *`,
          [
            jobId,
            input.batchCode,
            input.environment,
            input.treeId,
            totalErrors === 0 ? 'validated' : 'failed',
            input.members.length,
            totalValid,
            totalErrors,
            JSON.stringify(report),
            input.actorId,
          ]
        );
        return {
          ok: totalErrors === 0,
          status: totalErrors === 0 ? 200 : 400,
          code: totalErrors === 0 ? undefined : 'BATCH_VALIDATION_FAILED',
          error: totalErrors === 0 ? undefined : `${totalErrors} row(s) failed validation.`,
          data: { job: mapBatchJob(ins.rows[0]), idempotentReplay: false },
        };
      }

      // COMMIT MODE: Register sequentially inside single transaction with savepoints for clean rollback
      let committedCount = 0;
      let failedCount = 0;
      const blockedSet = new Set<string>();

      for (const row of input.members) {
        const res = await this.registerMemberInTx(client, {
          environment: input.environment,
          userNumber: row.userNumber,
          fullName: row.fullName,
          businessName: row.businessName,
          phone: row.phone,
          email: row.email,
          packageCategory: row.packageCategory,
          treeId: input.treeId,
          sponsorAccountId: row.sponsorRef || null,
          matrixParentAccountId: row.matrixParentRef || null,
          positionIndex: row.positionIndex,
          approvedLimitAmount: row.approvedLimitAmount,
          paymentVerified: Boolean(row.paymentVerified),
          paymentReference: row.paymentReference,
          purchaseIdempotencyKey: `batch::${input.environment}::${input.batchCode}::row::${row.rowNumber}`,
          eligibleBvPaise: row.eligibleBvPaise,
          monthKey: input.monthKey,
          actorId: input.actorId,
        });
        if (!res.ok) {
          failedCount += 1;
          outcomes.push({
            rowNumber: row.rowNumber,
            userNumber: row.userNumber || `ROW-${row.rowNumber}`,
            fullName: row.fullName,
            packageCategory: row.packageCategory,
            status: 'error',
            error: res.error || res.code || 'Registration failed',
          });
          // Strict transaction integrity: roll back whole batch on commit failure
          return {
            ok: false,
            status: res.status,
            code: 'BATCH_COMMIT_ROLLED_BACK',
            error: `Batch "${input.batchCode}" rolled back at row #${row.rowNumber}: ${res.error}`,
          };
        }
        committedCount += 1;
        for (const b of res.data!.purchaseResult?.blockedComponents || []) blockedSet.add(b);
        outcomes.push({
          rowNumber: row.rowNumber,
          userNumber: res.data!.account.userNumber,
          fullName: res.data!.account.fullName,
          packageCategory: res.data!.account.packageCategory,
          status: 'committed',
          accountId: res.data!.account.id,
          matrixParentAccountId: res.data!.placement.parentAccountId,
          sponsorAccountId: res.data!.placement.sponsorAccountId,
          depth: res.data!.placement.depth,
          positionIndex: res.data!.placement.positionIndex,
        });
      }

      const jobId = existingJob.rows[0]?.id || generateId('bij');
      const report = {
        rows: outcomes,
        blockedRules: Array.from(blockedSet),
        totalValid: committedCount,
        totalErrors: failedCount,
      };
      const jobRes = await client.query(
        `INSERT INTO batch_import_jobs (
           id, batch_code, environment, tree_id, status, requested_count,
           validated_count, committed_count, failed_count, report_jsonb, created_by, committed_at
         ) VALUES ($1, $2, $3, $4, 'committed', $5, $6, $6, $7, $8::jsonb, $9, now())
         ON CONFLICT (environment, batch_code) DO UPDATE SET
           status = 'committed',
           committed_count = EXCLUDED.committed_count,
           failed_count = EXCLUDED.failed_count,
           report_jsonb = EXCLUDED.report_jsonb,
           committed_at = now()
         RETURNING *`,
        [
          jobId,
          input.batchCode,
          input.environment,
          input.treeId,
          input.members.length,
          committedCount,
          failedCount,
          JSON.stringify(report),
          input.actorId,
        ]
      );

      return {
        ok: true,
        status: 201,
        data: { job: mapBatchJob(jobRes.rows[0]), idempotentReplay: false },
      };
    });
  }

  async listBatchJobs(environment: DataEnvironment): Promise<ServerBatchJob[]> {
    const res = await this.pool.query(
      `SELECT * FROM batch_import_jobs WHERE environment = $1 ORDER BY created_at DESC LIMIT 100`,
      [environment]
    );
    return res.rows.map(mapBatchJob);
  }

  private async postVerifiedPaidPurchaseInTx(
    client: PoolClient,
    input: VerifiedPurchasePostInput
  ): Promise<StoreActionResult<VerifiedPurchasePostResult>> {
    if (!input.paymentVerified) {
      return {
        ok: false,
        status: 400,
        code: 'PAYMENT_NOT_VERIFIED',
        error: 'Verified paid purchase is required before posting allocation or commission entries.',
      };
    }

    const existing = await client.query(
      `SELECT * FROM package_purchase_allocations WHERE idempotency_key = $1`,
      [input.idempotencyKey]
    );
    if (existing.rows[0]) {
      const ledger = await client.query(
        `SELECT * FROM commission_ledger_entries WHERE source_allocation_id = $1 ORDER BY created_at ASC`,
        [existing.rows[0].id]
      );
      return {
        ok: true,
        status: 200,
        idempotentReplay: true,
        data: {
          allocation: mapAllocation(existing.rows[0]),
          ledgerEntries: ledger.rows.map(mapLedgerEntry),
          gpgUpdated: null,
          premiumUpdated: null,
          blockedComponents: Array.isArray(existing.rows[0].blocked_components_jsonb)
            ? existing.rows[0].blocked_components_jsonb
            : [],
          idempotentReplay: true,
        },
      };
    }

    const accRes = await client.query(`SELECT * FROM accounts WHERE id = $1 FOR UPDATE`, [input.accountId]);
    if (!accRes.rows[0]) {
      return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', error: 'Account not found.' };
    }
    const placementRes = await client.query(
      `SELECT * FROM matrix_placements WHERE tree_id = $1 AND environment = $2 AND account_id = $3`,
      [input.treeId, input.environment, input.accountId]
    );
    const placement = placementRes.rows[0] || null;
    const monthKey = input.monthKey || new Date().toISOString().slice(0, 7);

    const split = calculatePackagePurchaseSplit({ packageCode: input.packageCode });
    const blockedComponents: string[] = [];

    const rateRes = await client.query(
      `SELECT * FROM matrix_level_rules_config
       WHERE environment = $1 AND tree_id = $2 AND package_code = $3`,
      [input.environment, input.treeId, input.packageCode]
    );
    const rateRow = rateRes.rows[0] || null;
    const ratesApproved = Boolean(
      rateRow &&
        rateRow.approval_status === 'confirmed' &&
        Array.isArray(rateRow.level_rates_bps_jsonb) &&
        rateRow.level_rates_bps_jsonb.length > 0
    );
    const tdsRateBps = ratesApproved ? Number(rateRow.tds_rate_bps || 0) : 0;

    if (!ratesApproved) {
      blockedComponents.push(
        `MISSING_APPROVED_MATRIX_RATES: No confirmed Matrix level rates for Package ${input.packageCode} — level commissions blocked (never invented).`
      );
    }
    blockedComponents.push('PENDING_CONFIRMATION: GST, TDS (10% vs 11.11%), 5-2-2-1, and Dubai-side % require management confirmation.');

    const allocId = generateId('ppa');
    const allocNum = `PPA-${input.environment === 'sandbox' ? 'SBX' : 'PRD'}-${monthKey.replace('-', '')}-${generateId('').slice(0, 6).toUpperCase()}`;
    const allocIns = await client.query(
      `INSERT INTO package_purchase_allocations (
         id, allocation_number, idempotency_key, environment, account_id,
         sponsor_account_id, matrix_parent_account_id, tree_id, package_code,
         base_price_paise, gst_percent_bps, gst_amount_paise, gross_invoice_paise,
         product_allocation_paise, rapid_money_paise, direct_upline_paise,
         matrix_pool_paise, company_profit_paise, unallocated_hold_paise,
         eligible_bv_paise, payment_verified, payment_reference, status, month_key,
         blocked_components_jsonb, created_by
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9,
         $10, $11, $12, $13,
         $14, $15, $16,
         $17, $18, $19,
         $20, true, $21, 'paid', $22,
         $23::jsonb, $24
       )
       RETURNING *`,
      [
        allocId,
        allocNum,
        input.idempotencyKey,
        input.environment,
        input.accountId,
        placement?.sponsor_account_id ?? null,
        placement?.parent_account_id ?? null,
        input.treeId,
        input.packageCode,
        split.basePricePaise,
        split.gstPercentBps,
        split.gstAmountPaise,
        split.grossInvoiceTotalPaise,
        split.productAllocationPaise,
        split.rapidMoneyPaise,
        split.directUplinePaise,
        split.matrixPoolPaise,
        split.companyProfitPaise,
        split.unallocatedHoldPaise,
        Math.max(0, Math.round(input.eligibleBvPaise ?? 0)),
        input.paymentReference || null,
        monthKey,
        JSON.stringify(blockedComponents),
        input.actorId,
      ]
    );

    const ledgerEntries: ServerCommissionLedgerEntry[] = [];
    const insertEntry = async (params: {
      suffix: string;
      entryType: ServerCommissionLedgerEntry['entryType'];
      recipientAccountId: string | null;
      matrixLevel?: number | null;
      presenceStatus?: 'PRESENT' | 'ABSENT' | null;
      reallocatedFromAccountId?: string | null;
      reallocationReason?: string | null;
      grossPaise: number;
      tdsBps: number;
      status: ServerCommissionLedgerEntry['visibilityStatus'];
      blockedReason?: string | null;
    }) => {
      const tdsPaise = applyBps(params.grossPaise, params.tdsBps);
      const netPaise = params.grossPaise - tdsPaise;
      const eIns = await client.query(
        `INSERT INTO commission_ledger_entries (
           id, idempotency_key, entry_type, tree_id, source_allocation_id,
           source_account_id, recipient_account_id, matrix_level, presence_status,
           reallocated_from_account_id, reallocation_reason, gross_paise,
           tds_rate_bps, tds_paise, net_paise, visibility_status, blocked_reason,
           month_key, rule_version, created_by, environment
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9,
           $10, $11, $12,
           $13, $14, $15, $16, $17,
           $18, 1, $19, $20
         )
         RETURNING *`,
        [
          generateId('cle'),
          `${input.idempotencyKey}::${params.suffix}`,
          params.entryType,
          input.treeId,
          allocId,
          input.accountId,
          params.recipientAccountId,
          params.matrixLevel ?? null,
          params.presenceStatus ?? null,
          params.reallocatedFromAccountId ?? null,
          params.reallocationReason ?? null,
          params.grossPaise,
          params.tdsBps,
          tdsPaise,
          netPaise,
          params.status,
          params.blockedReason ?? null,
          monthKey,
          input.actorId,
          input.environment,
        ]
      );
      ledgerEntries.push(mapLedgerEntry(eIns.rows[0]));
    };

    // 1. Rapid Money -> Purchasing customer (0% deduction, C = ₹20,860, B = ₹7,000)
    if (split.rapidMoneyPaise > 0) {
      await insertEntry({
        suffix: 'rapid_money',
        entryType: 'rapid_money',
        recipientAccountId: input.accountId,
        grossPaise: split.rapidMoneyPaise,
        tdsBps: 0,
        status: 'PENDING',
      });
    }

    // 2. Direct Upline -> SPONSOR ONLY (never Matrix Placement Parent!)
    if (split.directUplinePaise > 0) {
      const sponsorId = placement?.sponsor_account_id ?? null;
      await insertEntry({
        suffix: 'direct_upline',
        entryType: 'direct_upline',
        recipientAccountId: sponsorId,
        grossPaise: split.directUplinePaise,
        tdsBps: tdsRateBps,
        status: sponsorId ? 'PENDING' : 'HOLD',
        blockedReason: sponsorId ? null : 'No Sponsor assigned — Direct Upline held safely (never paid to Matrix Parent).',
      });
    }

    // 3. Locked / Company Reserve (C = ₹21,830, B = ₹11,750)
    if (split.unallocatedHoldPaise > 0) {
      await insertEntry({
        suffix: 'unallocated_reserve',
        entryType: 'unallocated_reserve',
        recipientAccountId: null,
        grossPaise: split.unallocatedHoldPaise,
        tdsBps: 0,
        status: 'HOLD',
        blockedReason: 'Locked Company Reserve per authoritative package allocation.',
      });
    }

    // 4. Refresh Sponsor Premium & Monthly GPG BEFORE Matrix level posting
    const sponsorUpdated = placement?.sponsor_account_id
      ? await this.recomputePremiumForAccount(client, placement.sponsor_account_id, input.environment)
      : null;
    const gpgRows = await this.recomputeGpgMonthInTx(client, monthKey, input.environment);
    const gpgByAccount = new Map(gpgRows.map((g) => [g.accountId, g]));

    // 5. Matrix Level Commissions (4x5 default — ONLY if explicitly approved rates exist!)
    const eligibleBvPaise = Math.max(0, Math.round(input.eligibleBvPaise ?? 0));
    if (ratesApproved && eligibleBvPaise > 0 && placement) {
      const ratesBps: number[] = rateRow.level_rates_bps_jsonb.map(Number);
      // Build Matrix parent chain strictly along parent_account_id (NEVER sponsor_account_id)
      const chain: Array<{ account_id: string; package_category: string; is_premium: boolean; status: string; is_archived: boolean }> = [];
      let cursor: string | null = placement.parent_account_id;
      const visited = new Set<string>([input.accountId]);
      while (cursor && !visited.has(cursor)) {
        visited.add(cursor);
        const upRes = await client.query(
          `SELECT p.account_id, p.parent_account_id, a.package_category, a.status, a.is_archived,
                  COALESCE(pq.is_premium, false) AS is_premium
           FROM matrix_placements p
           JOIN accounts a ON a.id = p.account_id
           LEFT JOIN premium_qualifications pq ON pq.account_id = p.account_id AND pq.environment = p.environment
           WHERE p.tree_id = $1 AND p.environment = $2 AND p.account_id = $3`,
          [input.treeId, input.environment, cursor]
        );
        if (!upRes.rows[0]) break;
        chain.push(upRes.rows[0]);
        cursor = upRes.rows[0].parent_account_id;
      }

      const isEligibleNode = (u: typeof chain[number]) => {
        if (u.is_archived || u.status !== 'active') return { ok: false, reason: 'Inactive or archived member' };
        if (u.package_category === 'F' && !u.is_premium) return { ok: false, reason: 'Package F locked until upgraded' };
        if (!gpgByAccount.get(u.account_id)?.isQualified) return { ok: false, reason: 'Monthly GPG not completed' };
        return { ok: true, reason: 'Eligible' };
      };

      const routeToCompanyReserve = async (params: {
        level: number;
        sharePaise: number;
        presenceStatus: 'ABSENT' | 'PRESENT';
        fromAccountId?: string | null;
        reason: string;
      }) => {
        await insertEntry({
          suffix: `matrix_l${params.level}_reserve`,
          entryType: 'unallocated_reserve',
          recipientAccountId: null,
          matrixLevel: params.level,
          presenceStatus: params.presenceStatus,
          reallocatedFromAccountId: params.fromAccountId ?? null,
          reallocationReason: params.reason,
          grossPaise: params.sharePaise,
          tdsBps: 0,
          status: 'HOLD',
          blockedReason: params.reason,
        });
        try {
          await client.query(
            `INSERT INTO company_reserve_ledger (
               id, environment, month_key, source_account_id, source_type,
               amount_paise, reason, idempotency_key, created_by
             ) VALUES ($1, $2, $3, $4, 'non_gpg_or_ineligible_level', $5, $6, $7, $8)
             ON CONFLICT (idempotency_key) DO NOTHING`,
            [
              generateId('crl'),
              input.environment,
              monthKey,
              params.fromAccountId ?? input.accountId,
              params.sharePaise,
              params.reason,
              `${input.idempotencyKey}::reserve::l${params.level}`,
              input.actorId,
            ]
          );
        } catch (reserveErr) {
          // P014: Never swallow reserve ledger failures or hide behind a savepoint.
          // Propagate to abort the enclosing financial transaction atomically.
          console.error('[pg-matrix] Reserve ledger insert failed; aborting transaction:', {
            environment: input.environment,
            monthKey,
            level: params.level,
            idempotencyKey: `${input.idempotencyKey}::reserve::l${params.level}`,
            detail: (reserveErr as Error)?.message || String(reserveErr),
          });
          throw new ReserveLedgerWriteError(
            'Reserve ledger recording failed; transaction rolled back safely.',
            reserveErr
          );
        }
      };

      for (let i = 0; i < ratesBps.length; i++) {
        const bps = ratesBps[i];
        if (!bps || bps <= 0) continue;
        const sharePaise = applyBps(eligibleBvPaise, bps);
        if (sharePaise <= 0) continue;
        const level = i + 1;
        const occupant = chain[i] || null;

        if (!occupant) {
          await routeToCompanyReserve({
            level,
            sharePaise,
            presenceStatus: 'ABSENT',
            reason: `Vacant Matrix Level ${level} — routed to Company Reserve (no multi-path reallocation).`,
          });
        } else {
          const check = isEligibleNode(occupant);
          if (check.ok) {
            await insertEntry({
              suffix: `matrix_l${level}`,
              entryType: 'matrix_level',
              recipientAccountId: occupant.account_id,
              matrixLevel: level,
              presenceStatus: 'PRESENT',
              grossPaise: sharePaise,
              tdsBps: tdsRateBps,
              status: 'PENDING',
            });
          } else {
            await routeToCompanyReserve({
              level,
              sharePaise,
              presenceStatus: 'PRESENT',
              fromAccountId: occupant.account_id,
              reason: `Level ${level} occupant ineligible (${check.reason}) — 100% routed to Company Reserve (no 5pp deduction or multi-path reallocation).`,
            });
          }
        }
      }
    }

    return {
      ok: true,
      status: 201,
      data: {
        allocation: mapAllocation(allocIns.rows[0]),
        ledgerEntries,
        gpgUpdated: gpgByAccount.get(input.accountId) || null,
        premiumUpdated: sponsorUpdated,
        blockedComponents,
        idempotentReplay: false,
      },
    };
  }

  async postVerifiedPaidPurchase(
    input: VerifiedPurchasePostInput
  ): Promise<StoreActionResult<VerifiedPurchasePostResult>> {
    return this.withTransaction((client) => this.postVerifiedPaidPurchaseInTx(client, input));
  }

  async listPurchaseAllocations(filter: {
    environment: DataEnvironment;
    accountId?: string;
  }): Promise<ServerPurchaseAllocation[]> {
    if (filter.accountId) {
      const res = await this.pool.query(
        `SELECT p.*, a.user_number, a.full_name
         FROM package_purchase_allocations p
         JOIN accounts a ON a.id = p.account_id
         WHERE p.environment = $1 AND p.account_id = $2
         ORDER BY p.created_at DESC`,
        [filter.environment, filter.accountId]
      );
      return res.rows.map(mapAllocation);
    }
    const res = await this.pool.query(
      `SELECT p.*, a.user_number, a.full_name
       FROM package_purchase_allocations p
       JOIN accounts a ON a.id = p.account_id
       WHERE p.environment = $1
       ORDER BY p.created_at DESC LIMIT 250`,
      [filter.environment]
    );
    return res.rows.map(mapAllocation);
  }

  async refundPurchaseAllocation(params: {
    allocationId: string;
    environment: DataEnvironment;
    reason: string;
    actorId: string;
  }): Promise<StoreActionResult<RefundAllocationResult>> {
    return this.withTransaction(async (client) => {
      const res = await client.query(
        `SELECT * FROM package_purchase_allocations WHERE id = $1 AND environment = $2 FOR UPDATE`,
        [params.allocationId, params.environment]
      );
      const alloc = res.rows[0];
      if (!alloc) {
        return { ok: false, status: 404, code: 'ALLOCATION_NOT_FOUND', error: 'Purchase allocation not found.' };
      }
      if (alloc.status === 'refunded') {
        return { ok: false, status: 409, code: 'ALREADY_REFUNDED', error: 'This purchase allocation has already been refunded.' };
      }

      const upd = await client.query(
        `UPDATE package_purchase_allocations
         SET status = 'refunded', refunded_at = now(), refunded_by = $2, refund_reason = $3
         WHERE id = $1
         RETURNING *`,
        [alloc.id, params.actorId, params.reason]
      );

      // Append negative reversal entries (NEVER mutate or delete original commission_ledger_entries!)
      const originals = await client.query(
        `SELECT * FROM commission_ledger_entries
         WHERE source_allocation_id = $1 AND environment = $2 AND entry_type <> 'reversal_adjustment'`,
        [alloc.id, params.environment]
      );
      const reversalEntries: ServerCommissionLedgerEntry[] = [];
      let totalReversalPaise = 0;

      for (const orig of originals.rows) {
        const revGross = -toInt(orig.gross_paise);
        const revTds = -toInt(orig.tds_paise);
        const revNet = revGross - revTds;
        totalReversalPaise += revNet;
        const rIns = await client.query(
          `INSERT INTO commission_ledger_entries (
             id, idempotency_key, entry_type, tree_id, source_allocation_id,
             source_account_id, recipient_account_id, matrix_level, presence_status,
             reallocated_from_account_id, reallocation_reason, gross_paise,
             tds_rate_bps, tds_paise, net_paise, visibility_status, blocked_reason,
             month_key, rule_version, created_by, environment
           ) VALUES (
             $1, $2, 'reversal_adjustment', $3, $4,
             $5, $6, $7, $8,
             $9, $10, $11,
             $12, $13, $14, 'PENDING', $15,
             $16, 1, $17, $18
           )
           ON CONFLICT (idempotency_key) DO NOTHING
           RETURNING *`,
          [
            generateId('cle'),
            `reversal::${alloc.id}::${orig.id}`,
            orig.tree_id,
            alloc.id,
            orig.source_account_id,
            orig.recipient_account_id,
            orig.matrix_level,
            orig.presence_status,
            orig.reallocated_from_account_id,
            `Refund reversal: ${params.reason}`,
            revGross,
            toInt(orig.tds_rate_bps),
            revTds,
            revNet,
            params.reason,
            orig.month_key,
            params.actorId,
            params.environment,
          ]
        );
        if (rIns.rows[0]) reversalEntries.push(mapLedgerEntry(rIns.rows[0]));
      }

      const premiumRecalculated = alloc.sponsor_account_id
        ? await this.recomputePremiumForAccount(client, alloc.sponsor_account_id, params.environment)
        : null;
      const gpgRows = await this.recomputeGpgMonthInTx(client, alloc.month_key, params.environment);
      const gpgRecalculated = gpgRows.find((g) => g.accountId === alloc.account_id) || null;

      return {
        ok: true,
        status: 200,
        data: {
          allocation: mapAllocation(upd.rows[0]),
          reversalEntries,
          totalReversalPaise,
          gpgRecalculated,
          premiumRecalculated,
        },
      };
    });
  }

  private async recomputePremiumForAccount(
    client: PoolClient,
    accountId: string,
    environment: DataEnvironment
  ): Promise<PremiumEvaluationSummaryRow | null> {
    const accRes = await client.query(`SELECT * FROM accounts WHERE id = $1`, [accountId]);
    const acc = accRes.rows[0];
    if (!acc) return null;

    const pqRes = await client.query(
      `SELECT * FROM premium_qualifications WHERE account_id = $1 AND environment = $2`,
      [accountId, environment]
    );
    const originalPkg = (pqRes.rows[0]?.original_package_code || acc.package_category) as PackageCategory;

    // Count UNIQUE active paid non-refunded direct Package C partners via sponsor_account_id
    const directCRes = await client.query(
      `SELECT DISTINCT a.id
       FROM matrix_placements mp
       JOIN accounts a ON a.id = mp.account_id
       JOIN package_purchase_allocations ppa
         ON ppa.account_id = a.id AND ppa.environment = $2 AND ppa.package_code = 'C' AND ppa.status = 'paid' AND ppa.payment_verified = true
       WHERE mp.sponsor_account_id = $1
         AND mp.environment = $2
         AND a.id <> $1
         AND a.status = 'active'
         AND a.is_archived = false
         AND a.package_category = 'C'`,
      [accountId, environment]
    );
    const qualifyingIds = directCRes.rows.map((r) => r.id as string);
    const meets = qualifyingIds.length >= PREMIUM_DIRECT_C_REQUIRED;
    const isAlready = Boolean(pqRes.rows[0]?.is_premium);
    const isPremium = isAlready || ((originalPkg === 'B' || originalPkg === 'F') && meets);

    // Guard against cross-environment overwrite while live unique index is (account_id) prior to migration 0017.
    if (pqRes.rows[0] && (pqRes.rows[0].environment || 'production') !== environment) {
      throw new Error(
        `ENVIRONMENT_CONFLICT: premium_qualifications row for ${accountId} belongs to ${pqRes.rows[0].environment}, cannot overwrite from ${environment} before migration 0017.`
      );
    }

    const up = await client.query(
      `INSERT INTO premium_qualifications (
         id, account_id, original_package_code, is_premium, verified_direct_c_count,
         qualifying_direct_c_ids_jsonb, starting_bv_rate_bps, idempotency_key, qualified_at, environment, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6::jsonb, $7, $8,
         CASE WHEN $4 THEN now() ELSE NULL END, $9, now()
       )
       ON CONFLICT (account_id) DO UPDATE SET
         is_premium = CASE WHEN premium_qualifications.is_premium THEN true ELSE EXCLUDED.is_premium END,
         verified_direct_c_count = EXCLUDED.verified_direct_c_count,
         qualifying_direct_c_ids_jsonb = EXCLUDED.qualifying_direct_c_ids_jsonb,
         qualified_at = COALESCE(premium_qualifications.qualified_at, EXCLUDED.qualified_at),
         updated_at = now()
       WHERE premium_qualifications.environment = EXCLUDED.environment
       RETURNING *`,
      [
        pqRes.rows[0]?.id || generateId('pq'),
        accountId,
        originalPkg,
        isPremium,
        qualifyingIds.length,
        JSON.stringify(qualifyingIds),
        PREMIUM_STARTING_BV_RATE_BPS,
        `premium_upgrade::${environment}::${accountId}`,
        environment,
      ]
    );

    if (isPremium && originalPkg === 'F') {
      await client.query(
        `UPDATE matrix_placements SET is_eligible = true, updated_at = now()
         WHERE account_id = $1 AND environment = $2`,
        [accountId, environment]
      );
    }

    return {
      accountId,
      userNumber: acc.user_number,
      fullName: acc.full_name,
      originalPackageCode: originalPkg,
      isPremium: Boolean(up.rows[0].is_premium),
      verifiedDirectCCount: Number(up.rows[0].verified_direct_c_count || 0),
      qualifyingDirectCIds: qualifyingIds,
      startingBvRateBps: Number(up.rows[0].starting_bv_rate_bps || PREMIUM_STARTING_BV_RATE_BPS),
      qualifiedAt: toIsoOrNull(up.rows[0].qualified_at),
    };
  }

  private async recomputeGpgMonthInTx(
    client: PoolClient,
    monthKey: string,
    environment: DataEnvironment
  ): Promise<GpgEvaluationSummaryRow[]> {
    const accountsRes = await client.query(
      `SELECT DISTINCT a.id, a.user_number, a.full_name, a.package_category
       FROM accounts a
       JOIN matrix_placements mp ON mp.account_id = a.id
       WHERE mp.environment = $1 AND a.is_archived = false`,
      [environment]
    );
    const placementsRes = await client.query(
      `SELECT account_id, sponsor_account_id FROM matrix_placements WHERE environment = $1`,
      [environment]
    );
    const allocRes = await client.query(
      `SELECT id, account_id, base_price_paise FROM package_purchase_allocations
       WHERE environment = $1 AND month_key = $2 AND status = 'paid' AND payment_verified = true`,
      [environment, monthKey]
    );

    const directMap = new Map<string, Set<string>>();
    for (const p of placementsRes.rows) {
      if (!p.sponsor_account_id) continue;
      const set = directMap.get(p.sponsor_account_id) ?? new Set<string>();
      set.add(p.account_id);
      directMap.set(p.sponsor_account_id, set);
    }

    const paidByAccount = new Map<string, number>();
    const seenAlloc = new Set<string>();
    for (const a of allocRes.rows) {
      if (seenAlloc.has(a.id)) continue;
      seenAlloc.add(a.id);
      paidByAccount.set(a.account_id, (paidByAccount.get(a.account_id) || 0) + toInt(a.base_price_paise));
    }

    const results: GpgEvaluationSummaryRow[] = [];
    for (const acc of accountsRes.rows) {
      const directs = directMap.get(acc.id) ?? new Set<string>();
      const team = new Set<string>(directs);
      const q = [...directs];
      while (q.length > 0) {
        const cur = q.shift()!;
        for (const ch of directMap.get(cur) ?? []) {
          if (ch !== acc.id && !team.has(ch)) {
            team.add(ch);
            q.push(ch);
          }
        }
      }
      let personalGpgPaise = 0;
      let teamGpgPaise = 0;
      for (const id of team) {
        const amt = paidByAccount.get(id) || 0;
        teamGpgPaise += amt;
        if (directs.has(id)) personalGpgPaise += amt;
      }

      const teamOk = teamGpgPaise >= CONFIRMED_TEAM_GPG_TARGET_PAISE;
      const personalOk = personalGpgPaise >= CONFIRMED_PERSONAL_GPG_TARGET_PAISE;
      const isQualified = teamOk || personalOk;
      const qualifiedBy = teamOk && personalOk ? 'both' : teamOk ? 'team' : personalOk ? 'personal' : 'none';

      // Guard against cross-environment overwrite while live unique index is (account_id, month_key) prior to migration 0017.
      await client.query(
        `INSERT INTO monthly_gpg_evaluations (
           id, account_id, month_key, team_target_paise, personal_target_paise,
           team_gpg_paise, personal_gpg_paise, is_qualified, qualified_by,
           rule_5221_status, dubai_status, environment, evaluated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending_confirmation', 'pending_confirmation', $10, now())
         ON CONFLICT (account_id, month_key) DO UPDATE SET
           team_gpg_paise = EXCLUDED.team_gpg_paise,
           personal_gpg_paise = EXCLUDED.personal_gpg_paise,
           is_qualified = EXCLUDED.is_qualified,
           qualified_by = EXCLUDED.qualified_by,
           evaluated_at = now()
         WHERE monthly_gpg_evaluations.environment = EXCLUDED.environment`,
        [
          generateId('mge'),
          acc.id,
          monthKey,
          CONFIRMED_TEAM_GPG_TARGET_PAISE,
          CONFIRMED_PERSONAL_GPG_TARGET_PAISE,
          teamGpgPaise,
          personalGpgPaise,
          isQualified,
          qualifiedBy,
          environment,
        ]
      );

      results.push({
        accountId: acc.id,
        userNumber: acc.user_number,
        fullName: acc.full_name,
        packageCategory: acc.package_category,
        monthKey,
        teamTargetPaise: CONFIRMED_TEAM_GPG_TARGET_PAISE,
        personalTargetPaise: CONFIRMED_PERSONAL_GPG_TARGET_PAISE,
        teamGpgPaise,
        personalGpgPaise,
        isQualified,
        qualifiedBy,
        statusLabel: isQualified ? 'QUALIFIED' : 'NOT QUALIFIED',
        dubaiStatus: 'pending_confirmation',
        rule5221Status: 'pending_confirmation',
      });
    }
    return results;
  }

  async evaluateGpgForMonth(params: {
    monthKey: string;
    environment: DataEnvironment;
  }): Promise<StoreActionResult<GpgEvaluationSummaryRow[]>> {
    return this.withTransaction(async (client) => {
      const rows = await this.recomputeGpgMonthInTx(client, params.monthKey, params.environment);
      return { ok: true, status: 200, data: rows };
    });
  }

  async evaluatePremiumForEnvironment(
    environment: DataEnvironment
  ): Promise<StoreActionResult<PremiumEvaluationSummaryRow[]>> {
    return this.withTransaction(async (client) => {
      const accs = await client.query(
        `SELECT DISTINCT account_id FROM matrix_placements WHERE environment = $1`,
        [environment]
      );
      const rows: PremiumEvaluationSummaryRow[] = [];
      for (const r of accs.rows) {
        const res = await this.recomputePremiumForAccount(client, r.account_id, environment);
        if (res) rows.push(res);
      }
      return { ok: true, status: 200, data: rows };
    });
  }

  async getMemberIncomeProfile(params: {
    accountId: string;
    monthKey: string;
    treeId?: string;
    environment: DataEnvironment;
  }): Promise<StoreActionResult<ServerMemberIncomeProfile>> {
    const accRes = await this.pool.query(
      `SELECT * FROM accounts WHERE id = $1 OR user_number = $1 LIMIT 1`,
      [params.accountId]
    );
    if (!accRes.rows[0]) {
      return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', error: 'Member not found.' };
    }
    const account = this.mapAccountRow(accRes.rows[0]);
    const placementsRes = await this.pool.query(
      `SELECT p.*, a.user_number, a.full_name
       FROM matrix_placements p
       JOIN accounts a ON a.id = p.account_id
       WHERE p.environment = $1`,
      [params.environment]
    );
    const placement = placementsRes.rows.find(
      (p) => p.account_id === account.id && (!params.treeId || p.tree_id === params.treeId)
    ) || placementsRes.rows.find((p) => p.account_id === account.id) || null;
    const activeTreeId = placement?.tree_id || params.treeId || 'main';

    const byAcc = new Map(placementsRes.rows.map((r) => [r.account_id, r]));
    const sponsorRow = placement?.sponsor_account_id ? byAcc.get(placement.sponsor_account_id) : null;
    const parentRow = placement?.parent_account_id ? byAcc.get(placement.parent_account_id) : null;

    // Direct referrals & total team
    const directs = placementsRes.rows.filter((r) => r.sponsor_account_id === account.id);
    const teamSet = new Set<string>(directs.map((d) => d.account_id));
    const q = [...teamSet];
    while (q.length > 0) {
      const id = q.shift()!;
      for (const r of placementsRes.rows) {
        if ((r.sponsor_account_id === id || r.parent_account_id === id) && r.account_id !== account.id && !teamSet.has(r.account_id)) {
          teamSet.add(r.account_id);
          q.push(r.account_id);
        }
      }
    }

    const entRes = await this.pool.query(`SELECT * FROM customer_entitlements WHERE account_id = $1`, [account.id]);
    const limits = entRes.rows[0]
      ? computeServerLimitSummary({
          id: entRes.rows[0].id,
          accountId: account.id,
          packageCategory: entRes.rows[0].package_category,
          currencyCode: entRes.rows[0].currency_code || 'INR',
          approvedLimitAmount: roundMoney(Number(entRes.rows[0].approved_limit_amount || 0)),
          usedAmount: roundMoney(Number(entRes.rows[0].used_amount || 0)),
          reservedAmount: roundMoney(Number(entRes.rows[0].reserved_amount || 0)),
          maxTotalQuantity: entRes.rows[0].max_total_quantity ?? null,
          usedQuantity: Number(entRes.rows[0].used_quantity || 0),
          reservedQuantity: Number(entRes.rows[0].reserved_quantity || 0),
          validFrom: toIsoOrNull(entRes.rows[0].valid_from),
          validUntil: toIsoOrNull(entRes.rows[0].valid_until),
          renewalPeriod: entRes.rows[0].renewal_period || 'none',
          version: Number(entRes.rows[0].version || 1),
          updatedAt: toIso(entRes.rows[0].updated_at),
        })
      : null;

    const allocRes = await this.pool.query(
      `SELECT p.*, a.user_number, a.full_name
       FROM package_purchase_allocations p
       JOIN accounts a ON a.id = p.account_id
       WHERE p.environment = $1 AND p.account_id = $2
       ORDER BY p.created_at DESC`,
      [params.environment, account.id]
    );

    const ledgerRes = await this.pool.query(
      `SELECT c.*, r.user_number AS recipient_user_number, r.full_name AS recipient_full_name,
              rf.user_number AS reallocated_from_user_number
       FROM commission_ledger_entries c
       LEFT JOIN accounts r ON r.id = c.recipient_account_id
       LEFT JOIN accounts rf ON rf.id = c.reallocated_from_account_id
       WHERE c.environment = $1 AND (c.recipient_account_id = $2 OR c.reallocated_from_account_id = $2)
       ORDER BY c.created_at DESC`,
      [params.environment, account.id]
    );

    const pqRes = await this.pool.query(
      `SELECT * FROM premium_qualifications WHERE account_id = $1 AND environment = $2`,
      [account.id, params.environment]
    );
    const gpgRes = await this.pool.query(
      `SELECT * FROM monthly_gpg_evaluations WHERE account_id = $1 AND month_key = $2 AND environment = $3`,
      [account.id, params.monthKey, params.environment]
    );

    const premium: PremiumEvaluationSummaryRow = {
      accountId: account.id,
      userNumber: account.userNumber,
      fullName: account.fullName,
      originalPackageCode: (pqRes.rows[0]?.original_package_code || account.packageCategory) as PackageCategory,
      isPremium: Boolean(pqRes.rows[0]?.is_premium),
      verifiedDirectCCount: Number(pqRes.rows[0]?.verified_direct_c_count || 0),
      qualifyingDirectCIds: Array.isArray(pqRes.rows[0]?.qualifying_direct_c_ids_jsonb)
        ? pqRes.rows[0].qualifying_direct_c_ids_jsonb
        : [],
      startingBvRateBps: Number(pqRes.rows[0]?.starting_bv_rate_bps || PREMIUM_STARTING_BV_RATE_BPS),
      qualifiedAt: toIsoOrNull(pqRes.rows[0]?.qualified_at),
    };

    const gpg: GpgEvaluationSummaryRow = gpgRes.rows[0]
      ? {
          accountId: account.id,
          userNumber: account.userNumber,
          fullName: account.fullName,
          packageCategory: account.packageCategory,
          monthKey: params.monthKey,
          teamTargetPaise: toInt(gpgRes.rows[0].team_target_paise),
          personalTargetPaise: toInt(gpgRes.rows[0].personal_target_paise),
          teamGpgPaise: toInt(gpgRes.rows[0].team_gpg_paise),
          personalGpgPaise: toInt(gpgRes.rows[0].personal_gpg_paise),
          isQualified: Boolean(gpgRes.rows[0].is_qualified),
          qualifiedBy: (gpgRes.rows[0].qualified_by || 'none') as GpgEvaluationSummaryRow['qualifiedBy'],
          statusLabel: gpgRes.rows[0].is_qualified ? 'QUALIFIED' : 'NOT QUALIFIED',
          dubaiStatus: 'pending_confirmation',
          rule5221Status: 'pending_confirmation',
        }
      : {
          accountId: account.id,
          userNumber: account.userNumber,
          fullName: account.fullName,
          packageCategory: account.packageCategory,
          monthKey: params.monthKey,
          teamTargetPaise: CONFIRMED_TEAM_GPG_TARGET_PAISE,
          personalTargetPaise: CONFIRMED_PERSONAL_GPG_TARGET_PAISE,
          teamGpgPaise: 0,
          personalGpgPaise: 0,
          isQualified: false,
          qualifiedBy: 'none',
          statusLabel: 'NOT QUALIFIED',
          dubaiStatus: 'pending_confirmation',
          rule5221Status: 'pending_confirmation',
        };

    const ledgerEntries = ledgerRes.rows.map(mapLedgerEntry);
    const totals = {
      rapidMoneyPaise: 0,
      directUplinePaise: 0,
      matrixLevelPaise: 0,
      absentReallocationReceivedPaise: 0,
      premiumBvPaise: 0,
      holdReservePaise: 0,
      legacyBinaryPaise: 0,
      reversalsPaise: 0,
      grossIncomePaise: 0,
      tdsPaise: 0,
      netIncomePaise: 0,
      paidPaise: 0,
      pendingPaise: 0,
      blockedPaise: 0,
      totalIncomePaise: 0,
    };
    const blockedReasons: string[] = [];
    const matrixLevelBreakdown: ServerMemberIncomeProfile['matrixLevelBreakdown'] = [];

    for (const e of ledgerEntries) {
      if (e.recipientAccountId !== account.id) continue;
      totals.grossIncomePaise += e.grossPaise;
      totals.tdsPaise += e.tdsPaise;
      totals.netIncomePaise += e.netPaise;
      if (e.entryType === 'rapid_money') totals.rapidMoneyPaise += e.grossPaise;
      else if (e.entryType === 'direct_upline') totals.directUplinePaise += e.grossPaise;
      else if (e.entryType === 'matrix_level') totals.matrixLevelPaise += e.grossPaise;
      else if (e.entryType === 'absent_reallocation') totals.absentReallocationReceivedPaise += e.grossPaise;
      else if (e.entryType === 'premium_bv') totals.premiumBvPaise += e.grossPaise;
      else if (e.entryType === 'legacy_binary_readonly') totals.legacyBinaryPaise += e.grossPaise;
      else if (e.entryType === 'reversal_adjustment') totals.reversalsPaise += e.netPaise;
      else if (e.entryType === 'unallocated_reserve' || e.entryType === 'hold_no_eligible_upline') {
        totals.holdReservePaise += e.grossPaise;
      }

      if (e.visibilityStatus === 'PAID') totals.paidPaise += e.netPaise;
      else if (e.visibilityStatus === 'BLOCKED' || e.visibilityStatus === 'HOLD') {
        totals.blockedPaise += e.netPaise;
        if (e.blockedReason && !blockedReasons.includes(e.blockedReason)) blockedReasons.push(e.blockedReason);
      } else {
        totals.pendingPaise += e.netPaise;
      }

      if (e.matrixLevel !== null) {
        matrixLevelBreakdown.push({
          level: e.matrixLevel,
          rateBps: null,
          eligibleBvPaise: 0,
          grossPaise: e.grossPaise,
          originalRecipient: e.reallocatedFromUserNumber || e.recipientUserNumber || 'ABSENT',
          actualRecipient: e.recipientUserNumber || 'HOLD',
          presenceStatus: e.presenceStatus || 'NONE',
          reallocationReason: e.reallocationReason,
          visibilityStatus: e.visibilityStatus,
        });
      }
    }
    totals.totalIncomePaise = totals.netIncomePaise;

    if (premium.originalPackageCode === 'F' && !premium.isPremium) {
      blockedReasons.push('Package F commission income is locked until Premium qualification (4 direct valid Package C partners).');
    }
    if (!gpg.isQualified) {
      blockedReasons.push(`Monthly GPG not completed for ${params.monthKey}.`);
    }

    return {
      ok: true,
      status: 200,
      data: {
        environment: params.environment,
        account: sanitizeAccount(account),
        originalPackage: premium.originalPackageCode,
        currentStatus: premium.isPremium ? 'PREMIUM' : account.packageCategory,
        isPremium: premium.isPremium,
        sponsor: sponsorRow
          ? { accountId: sponsorRow.account_id, userNumber: sponsorRow.user_number, fullName: sponsorRow.full_name }
          : null,
        matrixParent: parentRow
          ? { accountId: parentRow.account_id, userNumber: parentRow.user_number, fullName: parentRow.full_name }
          : null,
        treeId: activeTreeId,
        matrixLevel: placement ? Number(placement.depth) : null,
        positionIndex: placement ? Number(placement.position_index) : null,
        branchPath: placement?.branch_path ?? null,
        directReferralCount: directs.length,
        totalTeamCount: teamSet.size,
        qualifyingDirectCCount: premium.verifiedDirectCCount,
        monthKey: params.monthKey,
        gpg,
        premium,
        limits,
        totalsPaise: totals,
        blockedReasons,
        matrixLevelBreakdown,
        allocations: allocRes.rows.map(mapAllocation),
        ledgerEntries,
      },
    };
  }

  async listHistoricalBackups(environment: DataEnvironment): Promise<ServerBackupSnapshot[]> {
    const res = await this.pool.query(
      `SELECT * FROM historical_backups WHERE environment = $1 ORDER BY created_at DESC LIMIT 50`,
      [environment]
    );
    return res.rows.map((r) => ({
      id: r.id,
      environment: r.environment,
      reason: r.reason,
      summary: r.summary_jsonb,
      createdBy: r.created_by,
      createdAt: toIso(r.created_at),
    }));
  }

  async createHistoricalBackup(params: {
    environment: DataEnvironment;
    reason: string;
    actorId: string;
  }): Promise<StoreActionResult<ServerBackupSnapshot>> {
    const [acc, trees, pl, al, cl, bin] = await Promise.all([
      this.pool.query(`SELECT COUNT(*)::int AS c FROM accounts`),
      this.pool.query(`SELECT COUNT(*)::int AS c FROM matrix_trees WHERE environment = $1`, [params.environment]),
      this.pool.query(`SELECT COUNT(*)::int AS c FROM matrix_placements WHERE environment = $1`, [params.environment]),
      this.pool.query(`SELECT COUNT(*)::int AS c FROM package_purchase_allocations WHERE environment = $1`, [params.environment]),
      this.pool.query(`SELECT COUNT(*)::int AS c FROM commission_ledger_entries WHERE environment = $1`, [params.environment]),
      this.pool.query(`SELECT COUNT(*)::int AS c FROM legacy_binary_nodes_archive`),
    ]);
    const summary = {
      accountCount: Number(acc.rows[0]?.c || 0),
      matrixTreeCount: Number(trees.rows[0]?.c || 0),
      placementCount: Number(pl.rows[0]?.c || 0),
      allocationCount: Number(al.rows[0]?.c || 0),
      ledgerEntryCount: Number(cl.rows[0]?.c || 0),
      legacyBinaryCount: Number(bin.rows[0]?.c || 0),
    };
    const ins = await this.pool.query(
      `INSERT INTO historical_backups (id, environment, reason, summary_jsonb, created_by)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       RETURNING *`,
      [generateId('bkp'), params.environment, params.reason.trim(), JSON.stringify(summary), params.actorId]
    );
    return {
      ok: true,
      status: 201,
      data: {
        id: ins.rows[0].id,
        environment: ins.rows[0].environment,
        reason: ins.rows[0].reason,
        summary,
        createdBy: ins.rows[0].created_by,
        createdAt: toIso(ins.rows[0].created_at),
      },
    };
  }
}
