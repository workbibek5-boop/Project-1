/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Authoritative Calculation Batch & Wallet Payout Service
 *
 * Enforces:
 *  - Single authoritative calculation path (elevaAuthoritativeEngine.ts)
 *  - Versioned calculation batches with rules snapshot
 *  - Hard block when L1–L5 rates, TDS, or package rules are missing/unconfirmed
 *  - Zero automatic payout release (Approve -> Wallet Credit -> Final Payment)
 *  - Append-only financial ledger persistence with idempotency keys
 */

import type { Pool, PoolClient } from 'pg';
import {
  AUTHORITATIVE_CATEGORY_RULES,
  AUTHORITATIVE_GPG_DEFAULTS,
  DEFAULT_GPG_POLICY,
  DEFAULT_MATRIX_DEPTH,
  DEFAULT_MATRIX_WIDTH,
  calculateAuthoritativeIncomeSheet,
  normalizeRankCode,
  type AuthPackageCode,
} from '../utils/elevaAuthoritativeEngine.ts';
import { generateId, sha256Hex } from './crypto.ts';
import { CURRENT_APPROVAL_GATE_STATE } from '../config/ownerAuthorizationAudit.ts';

export const AUTHORITATIVE_ENGINE_VERSION = 'eleva-authoritative-v3-2026-12';

export interface ApprovalGateState {
  readonly ownerApproved: boolean;
  readonly realPayoutsEnabled: boolean;
}

export interface CalculationBatchServiceOptions {
  /**
   * Optional gate override ONLY for isolated non-production (sandbox) automated tests.
   * For environment === 'production', CURRENT_APPROVAL_GATE_STATE is ALWAYS authoritative
   * and cannot be bypassed by an injected provider or caller input.
   */
  isolatedSandboxGateProvider?: () => ApprovalGateState;
}

export interface CreateCalculationBatchInput {
  environment: 'production' | 'sandbox';
  monthKey: string;
  scopeType: 'all_eligible' | 'single_member' | 'team';
  scopeAccountId?: string | null;
  configVersion?: string | number | null;
  levelRatesBps?: Array<{ level: number; rateBps: number }> | null;
  levelRatesConfirmed?: boolean;
  tdsRateBps?: number | null;
  tdsConfirmed?: boolean;
  actorId: string;
}

export interface BatchMemberPreview {
  accountId: string;
  userNumber: string;
  fullName: string;
  packageCode: AuthPackageCode;
  rankCode: string;
  gpgQualified: boolean;
  rolling3mBvPaise: number;
  grossGeneratedPaise: number;
  companyReservePaise: number;
  seniorOverrideDeductedPaise: number;
  taxDeductedPaise: number;
  netPayablePaise: number;
  excludedReason: string | null;
  levelBreakdown?: Array<{
    level: number;
    bvPaise: number;
    rateBps: number;
    generatedIncomePaise: number;
    payableToMemberPaise: number;
    companyReservePaise: number;
  }>;
  shortfallStatus?: 'PENDING_OWNER_DECISION_B';
}

export function buildDeterministicBatchIdempotencyKey(params: {
  environment: 'production' | 'sandbox';
  monthKey: string;
  scopeType: 'all_eligible' | 'single_member' | 'team';
  scopeAccountId?: string | null;
  engineVersion: string;
  configVersion?: string | number | null;
  levelRatesBps?: Array<{ level: number; rateBps: number }> | null;
  levelRatesConfirmed?: boolean;
  tdsRateBps?: number | null;
  tdsConfirmed?: boolean;
}): string {
  const normalizedRates = Array.isArray(params.levelRatesBps)
    ? [...params.levelRatesBps]
        .map((r) => ({ level: r.level, rateBps: r.rateBps }))
        .sort((a, b) => a.level - b.level)
    : null;
  const canonicalPayload = JSON.stringify({
    engineVersion: params.engineVersion,
    configVersion: String(params.configVersion ?? 'v1').trim() || 'v1',
    matrixWidth: DEFAULT_MATRIX_WIDTH,
    matrixDepth: DEFAULT_MATRIX_DEPTH,
    levelRatesConfirmed: Boolean(params.levelRatesConfirmed),
    levelRatesBps: normalizedRates,
    tdsConfirmed: Boolean(params.tdsConfirmed),
    tdsRateBps: params.tdsRateBps ?? null,
  });
  const digest = sha256Hex(canonicalPayload).slice(0, 16);
  const scopeTarget = (params.scopeAccountId || 'all').trim();
  const cfgVer = String(params.configVersion ?? 'v1').trim() || 'v1';
  return `calc-batch::${params.environment}::${params.monthKey}::${params.scopeType}::${scopeTarget}::${params.engineVersion}::${cfgVer}::${digest}`;
}

export class CalculationBatchService {
  private readonly pool: Pool;
  private readonly isolatedSandboxGateProvider?: () => ApprovalGateState;

  constructor(pool: Pool, options?: CalculationBatchServiceOptions) {
    this.pool = pool;
    this.isolatedSandboxGateProvider = options?.isolatedSandboxGateProvider;
  }

  private resolveApprovalGate(environment: 'production' | 'sandbox'): ApprovalGateState {
    // Production ALWAYS uses the authoritative owner gate constants — never overridable.
    if (environment === 'production') {
      return {
        ownerApproved: Boolean(CURRENT_APPROVAL_GATE_STATE.ownerApproved),
        realPayoutsEnabled: Boolean(CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled),
      };
    }
    if (this.isolatedSandboxGateProvider) {
      const provided = this.isolatedSandboxGateProvider();
      return {
        ownerApproved: Boolean(provided.ownerApproved),
        realPayoutsEnabled: Boolean(provided.realPayoutsEnabled),
      };
    }
    return {
      ownerApproved: Boolean(CURRENT_APPROVAL_GATE_STATE.ownerApproved),
      realPayoutsEnabled: Boolean(CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled),
    };
  }

  private async logGateRejection(params: {
    action: 'BATCH_APPROVAL_BLOCKED_BY_GATE' | 'FINAL_PAYMENT_BLOCKED_BY_GATE';
    entityType: 'calculation_batches' | 'withdrawal_settlement_ledger';
    entityId: string;
    actorId: string;
    environment: 'production' | 'sandbox';
    gate: ApprovalGateState;
    missingFlags: string[];
  }): Promise<void> {
    try {
      await this.pool.query(
        `INSERT INTO audit_logs (
           id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
         ) VALUES ($1, 'admin', $2, 'admin', $3, $4, $5, $6::jsonb, $7::jsonb)`,
        [
          generateId('aud'),
          params.actorId,
          params.action,
          params.entityType,
          params.entityId,
          JSON.stringify({ environment: params.environment }),
          JSON.stringify({
            blocked: true,
            environment: params.environment,
            ownerApproved: params.gate.ownerApproved,
            realPayoutsEnabled: params.gate.realPayoutsEnabled,
            missingFlags: params.missingFlags,
          }),
        ]
      );
    } catch (err) {
      // Do not hide the gate denial; log technical persistence issue server-side without secrets.
      console.error('[calculation-batch] Failed to write gate rejection audit log:', (err as Error)?.message || err);
    }
  }

  private async checkPayoutGate(params: {
    environment: 'production' | 'sandbox';
    action: 'BATCH_APPROVAL_BLOCKED_BY_GATE' | 'FINAL_PAYMENT_BLOCKED_BY_GATE';
    entityType: 'calculation_batches' | 'withdrawal_settlement_ledger';
    entityId: string;
    actorId: string;
  }) {
    const gate = this.resolveApprovalGate(params.environment);
    const missingFlags: string[] = [];
    if (!gate.ownerApproved) missingFlags.push('ownerApproved');
    if (!gate.realPayoutsEnabled) missingFlags.push('realPayoutsEnabled');
    if (missingFlags.length > 0) {
      await this.logGateRejection({ ...params, gate, missingFlags });
      return {
        allowed: false as const,
        response: {
          ok: false as const,
          status: 403 as const,
          code: 'PAYOUT_GATE_LOCKED' as const,
          error: `Operation blocked by backend safety gate (${missingFlags.join(', ')} = false). Both ownerApproved and realPayoutsEnabled must be enabled by the owner.`,
        },
      };
    }
    return { allowed: true as const };
  }

  private async withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async listBatches(environment: 'production' | 'sandbox', monthKey?: string) {
    const params: unknown[] = [environment];
    let where = `WHERE environment = $1`;
    if (monthKey) {
      params.push(monthKey);
      where += ` AND month_key = $2`;
    }
    const res = await this.pool.query(
      `SELECT * FROM calculation_batches ${where} ORDER BY created_at DESC LIMIT 100`,
      params
    );
    return res.rows;
  }

  async createBatch(input: CreateCalculationBatchInput & { enableL6?: boolean }) {
    const blockedReasons: string[] = [];
    const enableL6 = input.enableL6 === true;
    const expectedLevels = enableL6 ? 6 : 5;
    const hasValidLevelRates =
      Boolean(input.levelRatesConfirmed) &&
      Array.isArray(input.levelRatesBps) &&
      input.levelRatesBps.length === expectedLevels &&
      input.levelRatesBps.every(
        (r) =>
          Number.isInteger(r.level) &&
          r.level >= 1 &&
          r.level <= expectedLevels &&
          Number.isFinite(r.rateBps) &&
          r.rateBps >= 0
      );

    if (!hasValidLevelRates) {
      blockedReasons.push(
        enableL6
          ? 'MISSING_APPROVED_L1_L6_RATES: Confirmed L1–L6 percentage splits are required when L6 is enabled.'
          : 'MISSING_APPROVED_L1_L5_RATES: Confirmed L1–L5 percentage splits (5/10/8/7/7 = 37%) are required. L6 is disabled by default and L7/L8 are excluded.'
      );
    }
    if (!input.tdsConfirmed || input.tdsRateBps === null || input.tdsRateBps === undefined) {
      blockedReasons.push(
        'PENDING_TDS_CONFIRMATION: TDS rate must be confirmed before executing a live payout batch.'
      );
    }

    const configVersion = String(input.configVersion ?? 'v1').trim() || 'v1';
    const rulesSnapshot = {
      engineVersion: AUTHORITATIVE_ENGINE_VERSION,
      configVersion,
      matrixWidth: DEFAULT_MATRIX_WIDTH,
      matrixDepth: DEFAULT_MATRIX_DEPTH,
      categories: AUTHORITATIVE_CATEGORY_RULES,
      gpgDefaults: AUTHORITATIVE_GPG_DEFAULTS,
      gpgPolicy: DEFAULT_GPG_POLICY,
      levelRatesBps: input.levelRatesBps ?? null,
      levelRatesConfirmed: Boolean(input.levelRatesConfirmed),
      tdsRateBps: input.tdsRateBps ?? null,
      tdsConfirmed: Boolean(input.tdsConfirmed),
    };

    const idempotencyKey = buildDeterministicBatchIdempotencyKey({
      environment: input.environment,
      monthKey: input.monthKey,
      scopeType: input.scopeType,
      scopeAccountId: input.scopeAccountId,
      engineVersion: AUTHORITATIVE_ENGINE_VERSION,
      configVersion,
      levelRatesBps: input.levelRatesBps,
      levelRatesConfirmed: input.levelRatesConfirmed,
      tdsRateBps: input.tdsRateBps,
      tdsConfirmed: input.tdsConfirmed,
    });
    const batchId = generateId('cb');
    const batchCode = `CB-${input.environment === 'sandbox' ? 'SBX' : 'PRD'}-${input.monthKey.replace('-', '')}-${idempotencyKey.slice(-8).toUpperCase()}`;

    return this.withTx(async (client) => {
      // Serialize concurrent requests targeting the same logical batch key.
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [idempotencyKey]);
      const existingRes = await client.query(
        `SELECT * FROM calculation_batches WHERE idempotency_key = $1 LIMIT 1`,
        [idempotencyKey]
      );
      if (existingRes.rows[0]) {
        return { ...existingRes.rows[0], idempotentReplay: true };
      }

      // Load real member accounts and posted BV from bv_ledger
      const envValue = input.environment === 'sandbox' ? 'sandbox' : 'production';
      const accParams: unknown[] = [envValue, input.monthKey];
      let accWhere = `WHERE a.role = 'customer' AND a.is_archived = false`;
      if (input.scopeType === 'single_member' && input.scopeAccountId) {
        accParams.push(input.scopeAccountId);
        accWhere += ` AND a.id = $3`;
      }
      const accRes = await client.query(
        `SELECT a.id, a.user_number, a.full_name, a.package_category, a.status,
                COALESCE(mrs.rank_code, 'FRANCHISE') AS rank_code,
                COALESCE(mrs.is_senior_s, false) AS is_senior_s,
                COALESCE(mrs.is_present, true) AS is_present,
                COALESCE(mrs.carried_forward_bv_paise, 0) AS carried_forward_bv_paise,
                COALESCE(mrs.rolling_3m_team_bv_paise, 0) AS rolling_3m_team_bv_paise,
                COALESCE(gpg.is_qualified, false) AS gpg_qualified,
                COALESCE(gpg.personal_gpg_paise, 0) AS personal_gpg_paise,
                COALESCE(gpg.team_gpg_paise, 0) AS team_gpg_paise
         FROM accounts a
         LEFT JOIN member_rank_states mrs
           ON mrs.account_id = a.id AND mrs.environment = $1
         LEFT JOIN monthly_gpg_evaluations gpg
           ON gpg.account_id = a.id AND gpg.month_key = $2
           AND gpg.environment = $1
         ${accWhere}
         ORDER BY a.user_number ASC`,
        accParams
      );

      // Compute authoritative preview for each member using elevaAuthoritativeEngine
      const memberRows: BatchMemberPreview[] = [];
      let totalGrossPaise = 0;
      let totalSeniorOverridePaise = 0;
      let totalCompanyReservePaise = 0;
      let totalTaxPaise = 0;
      let totalNetPayablePaise = 0;
      const pendingSeniorOverrides: Array<{
        lowerAccountId: string;
        lowerUserNumber: string;
        seniorAccountId: string;
        originalIncomePaise: number;
        overrideRateBps: number;
        overrideAmountPaise: number;
      }> = [];
      const pendingReserveEntries: Array<{
        sourceAccountId: string;
        sourceType: 'non_gpg_reserve' | 'package_f_reserve' | 'inactive_senior_pool';
        amountPaise: number;
        keySuffix: string;
        reason: string;
      }> = [];

      for (const row of accRes.rows) {
        const bvRes = await client.query(
          `SELECT COALESCE(SUM(amount_paise), 0) AS bv_sum
           FROM bv_ledger
           WHERE environment = $1 AND account_id = $2 AND month_key = $3`,
          [input.environment, row.id, input.monthKey]
        );
        const monthBvPaise = Number(bvRes.rows[0]?.bv_sum || 0);
        const pkg = (row.package_category === 'B' || row.package_category === 'F' ? row.package_category : 'C') as AuthPackageCode;

        // P001: Resolve real eligible BV per matrix level (L1–L6) from matrix_placements + bv_ledger.
        const levelBvMap = new Map<number, number>();
        if (hasValidLevelRates) {
          const levelBvRes = await client.query(
            `WITH RECURSIVE downline AS (
               SELECT mp.account_id, 1 AS lvl
               FROM matrix_placements mp
               WHERE mp.environment = $1 AND mp.parent_account_id = $2
               UNION ALL
               SELECT c.account_id, d.lvl + 1
               FROM matrix_placements c
               JOIN downline d ON c.parent_account_id = d.account_id
               WHERE c.environment = $1 AND d.lvl < $4
             )
             SELECT d.lvl AS level, COALESCE(SUM(b.amount_paise), 0)::text AS bv_paise
             FROM downline d
             JOIN bv_ledger b
               ON b.account_id = d.account_id
              AND b.environment = $1
              AND b.month_key = $3
             GROUP BY d.lvl`,
            [input.environment, row.id, input.monthKey, DEFAULT_MATRIX_DEPTH]
          );
          for (const lv of levelBvRes.rows) {
            levelBvMap.set(Number(lv.level), Math.max(0, Number(lv.bv_paise || 0)));
          }
        }

        // P002: Resolve eligible upline seniors along matrix_placements + accounts + member_rank_states.
        const seniorRes = await client.query(
          `WITH RECURSIVE upline AS (
             SELECT mp.parent_account_id AS account_id, 1 AS hop
             FROM matrix_placements mp
             WHERE mp.environment = $1 AND mp.account_id = $2 AND mp.parent_account_id IS NOT NULL
             UNION ALL
             SELECT p.parent_account_id, u.hop + 1
             FROM matrix_placements p
             JOIN upline u ON p.account_id = u.account_id
             WHERE p.environment = $1 AND p.parent_account_id IS NOT NULL AND u.hop < $3
           )
           SELECT u.account_id,
                  sa.user_number,
                  COALESCE(sa.status = 'active', false) AS is_active,
                  COALESCE(mrs.is_senior_s, false) AS is_senior_s,
                  COALESCE(mrs.is_present, true) AS is_present
           FROM upline u
           LEFT JOIN accounts sa ON sa.id = u.account_id
           LEFT JOIN member_rank_states mrs
             ON mrs.account_id = u.account_id AND mrs.environment = $1
           ORDER BY u.hop ASC`,
          [input.environment, row.id, DEFAULT_MATRIX_DEPTH]
        );
        const uplineSeniors = seniorRes.rows
          .filter((s: any) => Boolean(s.is_senior_s))
          .map((s: any) => ({
            accountId: String(s.account_id),
            label: String(s.user_number || s.account_id),
            isSeniorS: true,
            isActive: Boolean(s.is_active),
            isPresent: Boolean(s.is_present),
          }));

        const sheet = calculateAuthoritativeIncomeSheet({
          accountId: row.id,
          monthKey: input.monthKey,
          packageCode: pkg,
          rankCode: normalizeRankCode(row.rank_code),
          directPartnerBvPaise: monthBvPaise,
          levelBvPaise: hasValidLevelRates
            ? input.levelRatesBps!.map((r) => ({
                level: r.level,
                bvPaise: levelBvMap.get(r.level) ?? 0,
                rateBps: r.rateBps,
              }))
            : [],
          gpgPersonalPaidPaise: Number(row.personal_gpg_paise || 0),
          gpgTeamPaidPaise: Number(row.team_gpg_paise || 0),
          tdsRateBps: input.tdsConfirmed ? Number(input.tdsRateBps || 0) : 0,
          enableL6,
          uplineSeniors,
          carriedForwardBvPaise: Number(row.carried_forward_bv_paise || 0),
        });

        let excludedReason: string | null = null;
        if (row.status !== 'active') excludedReason = `Member status is ${row.status}`;
        else if (pkg === 'F') excludedReason = 'Package F ineligible until upgraded';
        else if (!row.gpg_qualified) excludedReason = 'Non-GPG month — payable income routes to Company Reserve';

        totalGrossPaise += sheet.grossGeneratedIncomePaise;
        totalSeniorOverridePaise += sheet.seniorOverrides.totalOverridePaise;
        totalCompanyReservePaise += sheet.companyReserveRedirectedPaise;
        totalTaxPaise += sheet.deductionsPaise;
        totalNetPayablePaise += sheet.netPayableToMemberPaise;

        // Queue append-only Senior S 2% override & Company Pool / Reserve ledger writes.
        for (const sLine of sheet.seniorOverrides.lines) {
          if (sLine.routedTo === 'senior' && sLine.overrideAmountPaise > 0) {
            pendingSeniorOverrides.push({
              lowerAccountId: row.id,
              lowerUserNumber: row.user_number,
              seniorAccountId: sLine.seniorAccountId,
              originalIncomePaise: sLine.originalLowerIncomePaise,
              overrideRateBps: sLine.rateBps,
              overrideAmountPaise: sLine.overrideAmountPaise,
            });
          } else if (sLine.routedTo === 'company_pool' && sLine.companyPoolAmountPaise > 0) {
            pendingReserveEntries.push({
              sourceAccountId: row.id,
              sourceType: 'inactive_senior_pool',
              amountPaise: sLine.companyPoolAmountPaise,
              keySuffix: `pool::${row.id}::${sLine.seniorAccountId}`,
              reason: `Inactive S. Senior (${sLine.label}) 2% share routed to Company Pool from ${row.user_number} (no automatic upline transfer).`,
            });
          }
        }
        if (sheet.companyReserveRedirectedPaise > 0) {
          pendingReserveEntries.push({
            sourceAccountId: row.id,
            sourceType: pkg === 'F' ? 'package_f_reserve' : 'non_gpg_reserve',
            amountPaise: sheet.companyReserveRedirectedPaise,
            keySuffix: `res::${row.id}`,
            reason:
              pkg === 'F'
                ? `Package F member ${row.user_number} income routed to Company Reserve until upgrade.`
                : `Non-GPG member ${row.user_number} income routed to Company Reserve.`,
          });
        }

        memberRows.push({
          accountId: row.id,
          userNumber: row.user_number,
          fullName: row.full_name,
          packageCode: pkg,
          rankCode: sheet.rankCode,
          gpgQualified: Boolean(row.gpg_qualified),
          rolling3mBvPaise: Number(row.rolling_3m_team_bv_paise || 0),
          grossGeneratedPaise: sheet.grossGeneratedIncomePaise,
          companyReservePaise: sheet.companyReserveRedirectedPaise,
          seniorOverrideDeductedPaise: sheet.seniorOverrides.totalOverridePaise,
          taxDeductedPaise: sheet.deductionsPaise,
          netPayablePaise: sheet.netPayableToMemberPaise,
          excludedReason,
          levelBreakdown: sheet.levelBreakdown.map((lb) => ({
            level: lb.level,
            bvPaise: lb.bvPaise,
            rateBps: lb.rateBps,
            generatedIncomePaise: lb.generatedIncomePaise,
            payableToMemberPaise: lb.payableToMemberPaise,
            companyReservePaise: lb.companyReservePaise,
          })),
          shortfallStatus: 'PENDING_OWNER_DECISION_B',
        });
      }

      const status = blockedReasons.length > 0 ? 'blocked' : 'computed';
      const ins = await client.query(
        `INSERT INTO calculation_batches (
           id, batch_code, environment, month_key, engine_version, scope_type, scope_account_id,
           status, total_members, total_gross_paise, total_senior_override_paise,
           total_company_reserve_paise, total_tax_paise, total_net_payable_paise,
           rules_snapshot_jsonb, summary_jsonb, blocked_reasons_jsonb, idempotency_key, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11,
           $12, $13, $14,
           $15::jsonb, $16::jsonb, $17::jsonb, $18, $19
         )
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING *`,
        [
          batchId,
          batchCode,
          input.environment,
          input.monthKey,
          AUTHORITATIVE_ENGINE_VERSION,
          input.scopeType,
          input.scopeAccountId || null,
          status,
          memberRows.length,
          totalGrossPaise,
          totalSeniorOverridePaise,
          totalCompanyReservePaise,
          totalTaxPaise,
          totalNetPayablePaise,
          JSON.stringify(rulesSnapshot),
          JSON.stringify({
            members: memberRows,
            fundingShortfallStatus: 'PENDING_OWNER_DECISION_B',
          }),
          JSON.stringify(blockedReasons),
          idempotencyKey,
          input.actorId,
        ]
      );

      if (!ins.rows[0]) {
        const winnerRes = await client.query(
          `SELECT * FROM calculation_batches WHERE idempotency_key = $1 LIMIT 1`,
          [idempotencyKey]
        );
        if (winnerRes.rows[0]) {
          return { ...winnerRes.rows[0], idempotentReplay: true };
        }
        throw new Error('Calculation batch conflict detected without an existing persisted record.');
      }

      // If NOT blocked, post pending income rows (never auto-releasing to wallet!)
      if (status === 'computed') {
        for (const m of memberRows) {
          if (m.netPayablePaise <= 0) continue;
          await client.query(
            `INSERT INTO member_pending_income (
               id, tx_ref, environment, month_key, account_id, calculation_batch_id,
               income_type, gross_amount_paise, senior_override_deducted_paise,
               tax_deducted_paise, net_amount_paise, status, idempotency_key, actor_id
             ) VALUES ($1, $2, $3, $4, $5, $6, 'monthly_batch', $7, $8, $9, $10, 'pending', $11, $12)
             ON CONFLICT (idempotency_key) DO NOTHING`,
            [
              generateId('mpi'),
              `MPI-${batchCode}-${m.userNumber}`,
              input.environment,
              input.monthKey,
              m.accountId,
              batchId,
              m.grossGeneratedPaise,
              m.seniorOverrideDeductedPaise,
              m.taxDeductedPaise,
              m.netPayablePaise,
              `mpi::${batchId}::${m.accountId}`,
              input.actorId,
            ]
          );
        }

        // Append-only Senior S override credits (always calculated from original eligible income base).
        for (const so of pendingSeniorOverrides) {
          await client.query(
            `INSERT INTO senior_override_ledger (
               id, tx_ref, environment, month_key, calculation_batch_id,
               lower_rank_account_id, senior_account_id, original_income_paise,
               override_rate_bps, override_amount_paise, status, idempotency_key, actor_id
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending', $11, $12)
             ON CONFLICT (idempotency_key) DO NOTHING`,
            [
              generateId('sol'),
              `SOL-${batchCode}-${so.lowerUserNumber}-${so.seniorAccountId.slice(-6)}`,
              input.environment,
              input.monthKey,
              batchId,
              so.lowerAccountId,
              so.seniorAccountId,
              so.originalIncomePaise,
              so.overrideRateBps,
              so.overrideAmountPaise,
              `sol::${batchId}::${so.lowerAccountId}::${so.seniorAccountId}`,
              input.actorId,
            ]
          );
        }

        // Append-only Company Reserve / Inactive Senior Pool entries (never silently dropped).
        for (const cr of pendingReserveEntries) {
          await client.query(
            `INSERT INTO company_reserve_ledger (
               id, environment, month_key, source_account_id, source_type,
               amount_paise, reason, idempotency_key, created_by
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (idempotency_key) DO NOTHING`,
            [
              generateId('crl'),
              input.environment,
              input.monthKey,
              cr.sourceAccountId,
              cr.sourceType,
              cr.amountPaise,
              cr.reason,
              `crl::${batchId}::${cr.keySuffix}`,
              input.actorId,
            ]
          );
        }
      }

      return { ...ins.rows[0], idempotentReplay: false };
    });
  }

  async approveBatch(params: { batchId: string; actorId: string }) {
    return this.withTx(async (client) => {
      const res = await client.query(`SELECT * FROM calculation_batches WHERE id = $1 FOR UPDATE`, [params.batchId]);
      const batch = res.rows[0];
      if (!batch) return { ok: false as const, status: 404, code: 'NOT_FOUND', error: 'Calculation batch not found.' };
      const env: 'production' | 'sandbox' = batch.environment === 'sandbox' ? 'sandbox' : 'production';
      const gateCheck = await this.checkPayoutGate({
        environment: env,
        action: 'BATCH_APPROVAL_BLOCKED_BY_GATE',
        entityType: 'calculation_batches',
        entityId: String(batch.id),
        actorId: params.actorId,
      });
      if (!gateCheck.allowed) return gateCheck.response;
      if (batch.status === 'blocked') {
        return {
          ok: false as const,
          status: 400,
          code: 'BATCH_BLOCKED',
          error: 'Cannot approve a blocked calculation batch. Resolve missing approved rates/TDS first.',
        };
      }
      if (batch.status !== 'computed') {
        return { ok: false as const, status: 409, code: 'INVALID_STATUS', error: `Batch in "${batch.status}" status cannot be approved.` };
      }

      // P013: Keep member_pending_income strictly append-only; skip any row already linked in member_approved_income.
      const pendingRes = await client.query(
        `SELECT p.* FROM member_pending_income p
         WHERE p.calculation_batch_id = $1
           AND p.status = 'pending'
           AND NOT EXISTS (
             SELECT 1 FROM member_approved_income mai WHERE mai.pending_income_id = p.id
           )`,
        [batch.id]
      );
      for (const p of pendingRes.rows) {
        const maiId = generateId('mai');
        await client.query(
          `INSERT INTO member_approved_income (
             id, tx_ref, environment, month_key, account_id, pending_income_id,
             calculation_batch_id, amount_paise, status, idempotency_key, approved_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'approved', $9, $10)
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            maiId,
            `MAI-${batch.batch_code}-${p.account_id}`,
            batch.environment,
            batch.month_key,
            p.account_id,
            p.id,
            batch.id,
            p.net_amount_paise,
            `mai::${p.id}`,
            params.actorId,
          ]
        );
        // Credit wallet atomically (append-only running balance)
        const balRes = await client.query(
          `SELECT balance_after_paise FROM wallet_ledger
           WHERE environment = $1 AND account_id = $2
           ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`,
          [batch.environment, p.account_id]
        );
        const prevBal = BigInt(balRes.rows[0]?.balance_after_paise || 0);
        const creditAmt = BigInt(p.net_amount_paise);
        const nextBal = prevBal + creditAmt;
        await client.query(
          `INSERT INTO wallet_ledger (
             id, tx_ref, environment, account_id, approved_income_id, calculation_batch_id,
             entry_direction, amount_paise, balance_after_paise, status, idempotency_key, actor_id, reason
           ) VALUES ($1, $2, $3, $4, $5, $6, 'credit', $7, $8, 'posted', $9, $10, $11)
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            generateId('wl'),
            `WL-CR-${batch.batch_code}-${p.account_id}`,
            batch.environment,
            p.account_id,
            maiId,
            batch.id,
            creditAmt.toString(),
            nextBal.toString(),
            `wl::credit::${p.id}`,
            params.actorId,
            `Approved payout batch ${batch.batch_code} credited to wallet.`,
          ]
        );
      }

      const upd = await client.query(
        `UPDATE calculation_batches
         SET status = 'approved', approved_by = $2, approved_at = now()
         WHERE id = $1 RETURNING *`,
        [batch.id, params.actorId]
      );
      return { ok: true as const, status: 200, batch: upd.rows[0] };
    });
  }

  async rejectBatch(params: { batchId: string; actorId: string; reason: string }) {
    return this.withTx(async (client) => {
      const res = await client.query(`SELECT * FROM calculation_batches WHERE id = $1 FOR UPDATE`, [params.batchId]);
      const batch = res.rows[0];
      if (!batch) return { ok: false as const, status: 404, code: 'NOT_FOUND', error: 'Calculation batch not found.' };
      if (batch.status === 'approved' || batch.status === 'paid') {
        return { ok: false as const, status: 409, code: 'INVALID_STATUS', error: 'Approved or paid batch cannot be rejected directly. Use reversal entries.' };
      }
      const upd = await client.query(
        `UPDATE calculation_batches
         SET status = 'rejected', rejected_by = $2, rejected_at = now(), rejection_reason = $3
         WHERE id = $1 RETURNING *`,
        [batch.id, params.actorId, params.reason]
      );
      return { ok: true as const, status: 200, batch: upd.rows[0] };
    });
  }

  async recordFinalPayment(params: {
    environment: 'production' | 'sandbox';
    accountId: string;
    amountPaise: number;
    paymentMethod: string;
    paymentReference: string;
    calculationBatchId?: string;
    actorId: string;
    notes?: string;
  }) {
    if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
      return { ok: false as const, status: 400, code: 'INVALID_AMOUNT', error: 'Payment amount must be a positive integer in paise.' };
    }
    const gateCheck = await this.checkPayoutGate({
      environment: params.environment,
      action: 'FINAL_PAYMENT_BLOCKED_BY_GATE',
      entityType: 'withdrawal_settlement_ledger',
      entityId: `${params.accountId}::${params.paymentReference}`,
      actorId: params.actorId,
    });
    if (!gateCheck.allowed) return gateCheck.response;
    return this.withTx(async (client) => {
      const balRes = await client.query(
        `SELECT balance_after_paise FROM wallet_ledger
         WHERE environment = $1 AND account_id = $2
         ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`,
        [params.environment, params.accountId]
      );
      const prevBal = BigInt(balRes.rows[0]?.balance_after_paise || 0);
      const debitAmt = BigInt(params.amountPaise);
      if (debitAmt > prevBal) {
        return {
          ok: false as const,
          status: 400,
          code: 'INSUFFICIENT_WALLET_BALANCE',
          error: 'Payment exceeds available approved wallet balance.',
        };
      }
      const nextBal = prevBal - debitAmt;
      const wlId = generateId('wl');
      const idempotencyKey = `pay::${params.environment}::${params.accountId}::${params.paymentReference}`;
      await client.query(
        `INSERT INTO wallet_ledger (
           id, tx_ref, environment, account_id, calculation_batch_id,
           entry_direction, amount_paise, balance_after_paise, status, idempotency_key, actor_id, reason
         ) VALUES ($1, $2, $3, $4, $5, 'debit', $6, $7, 'posted', $8, $9, $10)`,
        [
          wlId,
          `WL-DR-${params.paymentReference}`,
          params.environment,
          params.accountId,
          params.calculationBatchId || null,
          debitAmt.toString(),
          nextBal.toString(),
          `wl::${idempotencyKey}`,
          params.actorId,
          `Final settlement payout via ${params.paymentMethod} (${params.paymentReference})`,
        ]
      );
      const wslIns = await client.query(
        `INSERT INTO withdrawal_settlement_ledger (
           id, tx_ref, environment, account_id, wallet_ledger_id, calculation_batch_id,
           amount_paise, payment_method, payment_reference, status, idempotency_key, paid_by, notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'settled', $10, $11, $12)
         RETURNING *`,
        [
          generateId('wsl'),
          `WSL-${params.paymentReference}`,
          params.environment,
          params.accountId,
          wlId,
          params.calculationBatchId || null,
          debitAmt.toString(),
          params.paymentMethod,
          params.paymentReference,
          idempotencyKey,
          params.actorId,
          params.notes || null,
        ]
      );
      return { ok: true as const, status: 201, settlement: wslIns.rows[0], balanceAfterPaise: nextBal.toString() };
    });
  }
}
