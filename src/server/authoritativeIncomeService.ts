/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Unified Authoritative Income & Internal Token Service
 *
 * Single PostgreSQL-backed service enforcing Owner-approved rules:
 *   - Packages: F (₹7,000 / Entitlement ₹0 / Direct ₹0),
 *               B (₹35,000 / Entitlement ₹8,750 / Direct ₹6,206.44),
 *               C (₹1,01,000 / Entitlement ₹25,250 / Direct ₹17,910.00).
 *   - Product Entitlement is strictly separate from cash income and token balances.
 *   - Level Income (full Package BV): L1=5%, L2=10%, L3=8%, L4=7%, L5=7% (37% default).
 *     L6=6% is DISABLED by default and payable ONLY after explicit Super Admin enablement.
 *     L7 and L8 are excluded from all new calculations.
 *   - L5 Team Business Income: separate 1% of each eligible L5 member's OWN qualifying
 *     Team Business Volume — NEVER split equally.
 *   - Internal Income Credit Token Ledger (`token_balance_ledger`): 1:1 INR-paisa internal
 *     accounting unit (no crypto, no invented conversion).
 *   - Real bank payouts remain STRICTLY DISABLED (`realPayoutsEnabled = false`).
 *   - Zero DDL required on live 50-table schema: L6 toggle persists immutably in `audit_logs`.
 *   - Parameterized SQL only; append-only ledgers with compensating reversals.
 */

import type { Pool, PoolClient } from 'pg';
import {
  AUTHORITATIVE_CATEGORY_RULES,
  AUTHORITATIVE_GPG_DEFAULTS,
  L5_TEAM_BUSINESS_RATE_BPS,
  OPTIONAL_L6_RATE_BPS,
  applyBasisPoints,
  calculateAuthoritativeFeasibilityReport,
  calculateL5TeamBusinessIncome,
  calculatePackageUpgradeDelta,
  evaluateAuthoritativeGpg,
  evaluateGpgLifecycleState,
  getEffectiveLevelRatesBps,
  validateVerifiedTaxConfig,
  verifyCompanyGpgSurplusCoverage,
  type AuthPackageCode,
  type GpgLifecycleState,
  type L5TeamBusinessMemberInput,
} from '../utils/elevaAuthoritativeEngine.ts';
import { CURRENT_APPROVAL_GATE_STATE } from '../config/ownerAuthorizationAudit.ts';
import { generateId } from './crypto.ts';

export type IncomeDataEnv = 'production' | 'sandbox';

export interface L6ControlState {
  environment: IncomeDataEnv;
  enabled: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
  reason: string | null;
  source: 'audit_logs' | 'default_disabled';
}

const L6_CONTROL_ACTION = 'L6_INCOME_CONTROL_CHANGED';

function normalizeEnv(env?: string | null): IncomeDataEnv {
  return env === 'sandbox' ? 'sandbox' : 'production';
}

function safeIntPaise(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}

async function withTx<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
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

// ---------------------------------------------------------------------------
// 1. SUPER ADMIN L6 CONTROL (DISABLED BY DEFAULT, AUDITABLE IN audit_logs)
// ---------------------------------------------------------------------------

export async function getL6ControlSetting(
  pool: Pool | PoolClient,
  environment: IncomeDataEnv,
  asOfTimestamp?: string | Date | null
): Promise<L6ControlState & { effectiveAsOf: string | null }> {
  const env = normalizeEnv(environment);
  const asOfDate = asOfTimestamp ? new Date(asOfTimestamp) : null;
  const hasValidAsOf = Boolean(asOfDate && Number.isFinite(asOfDate.getTime()));
  const res = hasValidAsOf
    ? await pool.query(
        `SELECT actor_id, after_jsonb, created_at
         FROM audit_logs
         WHERE action = $1
           AND entity_type = 'income_feature_control'
           AND entity_id = $2
           AND created_at <= $3::timestamptz
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
        [L6_CONTROL_ACTION, `l6_control::${env}`, asOfDate!.toISOString()]
      )
    : await pool.query(
        `SELECT actor_id, after_jsonb, created_at
         FROM audit_logs
         WHERE action = $1
           AND entity_type = 'income_feature_control'
           AND entity_id = $2
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
        [L6_CONTROL_ACTION, `l6_control::${env}`]
      );
  const effectiveAsOf = hasValidAsOf ? asOfDate!.toISOString() : null;
  if (!res.rows[0]) {
    return {
      environment: env,
      enabled: false,
      updatedBy: null,
      updatedAt: null,
      reason: 'Default policy: L6 (6%) is disabled until explicitly enabled by Super Admin.',
      source: 'default_disabled',
      effectiveAsOf,
    };
  }
  const row = res.rows[0];
  const after = (row.after_jsonb || {}) as { enabled?: boolean; reason?: string };
  return {
    environment: env,
    enabled: after.enabled === true,
    updatedBy: String(row.actor_id || ''),
    updatedAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    reason: typeof after.reason === 'string' ? after.reason : null,
    source: 'audit_logs',
    effectiveAsOf,
  };
}

export async function setL6ControlSetting(
  pool: Pool,
  params: {
    environment: IncomeDataEnv;
    enabled: boolean;
    actorId: string;
    actorRole: string;
    reason: string;
  }
): Promise<
  | { ok: true; data: L6ControlState }
  | { ok: false; status: number; code: string; error: string }
> {
  const env = normalizeEnv(params.environment);
  if (params.actorRole !== 'super_admin') {
    return {
      ok: false,
      status: 403,
      code: 'SUPER_ADMIN_REQUIRED',
      error: 'Only a Super Admin can enable or disable Level 6 (6%) income.',
    };
  }
  const cleanReason = String(params.reason || '').trim();
  if (cleanReason.length < 5) {
    return {
      ok: false,
      status: 400,
      code: 'REASON_REQUIRED',
      error: 'A clear audit reason (minimum 5 characters) is required to change the L6 setting.',
    };
  }

  const nextEnabled = Boolean(params.enabled);
  const saved = await withTx(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`l6_control::${env}`]);
    const prev = await getL6ControlSetting(client, env);
    const ins = await client.query(
      `INSERT INTO audit_logs (
         id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
       ) VALUES ($1, 'admin', $2, 'super_admin', $3, 'income_feature_control', $4, $5::jsonb, $6::jsonb)
       RETURNING created_at`,
      [
        generateId('aud'),
        params.actorId,
        L6_CONTROL_ACTION,
        `l6_control::${env}`,
        JSON.stringify({ environment: env, enabled: prev.enabled, source: prev.source }),
        JSON.stringify({
          environment: env,
          enabled: nextEnabled,
          rateBps: OPTIONAL_L6_RATE_BPS,
          reason: cleanReason,
          bankPayoutsEnabled: false,
        }),
      ]
    );
    return {
      environment: env,
      enabled: nextEnabled,
      updatedBy: params.actorId,
      updatedAt: ins.rows[0]?.created_at ? new Date(ins.rows[0].created_at).toISOString() : new Date().toISOString(),
      reason: cleanReason,
      source: 'audit_logs' as const,
    };
  });

  return { ok: true, data: saved };
}

// ---------------------------------------------------------------------------
// 2. UNIFIED PURCHASE / ACTIVATION INCOME POSTING (L1-L5, OPT L6, DIRECT, NO L7/L8)
// ---------------------------------------------------------------------------

export interface PostPurchaseIncomeInput {
  environment: IncomeDataEnv;
  monthKey: string;
  sourceAllocationId: string;
  buyerAccountId: string;
  packageCode: AuthPackageCode;
  bvAmountPaise?: number;
  sponsorAccountId?: string | null;
  sponsorGpgActive?: boolean;
  uplineChain: Array<{
    level: number; // Strictly 1..8 accepted for audit; L7/L8 ALWAYS excluded from calculation!
    accountId: string;
    gpgActive: boolean;
    packageCode?: AuthPackageCode;
  }>;
  treeId?: string | null;
  actorId: string;
  idempotencyKey?: string;
  /** Original transaction timestamp (ISO) so L6 effective-time lookup uses the setting active at transaction time */
  transactionAtIso?: string | null;
}

export async function calculateAndPostPurchaseIncome(
  pool: Pool,
  input: PostPurchaseIncomeInput
) {
  const env = normalizeEnv(input.environment);
  const pkgRule = AUTHORITATIVE_CATEGORY_RULES[input.packageCode];
  const bvPaise = Math.max(0, safeIntPaise(input.bvAmountPaise ?? pkgRule.packagePricePaise));
  const baseIdem =
    input.idempotencyKey?.trim() ||
    `inc_purchase::${env}::${input.sourceAllocationId}::${input.buyerAccountId}`;

  return withTx(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [baseIdem]);

    const l6State = await getL6ControlSetting(client, env, input.transactionAtIso || null);
    const activeRates = getEffectiveLevelRatesBps(l6State.enabled);
    const rateMap = new Map<number, number>(activeRates.map((r) => [r.level, r.rateBps]));

    const entries: Array<{
      idempotencyKey: string;
      entryType: string;
      recipientAccountId: string | null;
      matrixLevel: number | null;
      grossPaise: number;
      netPaise: number;
      visibilityStatus: string;
      blockedReason: string | null;
      reservePaise: number;
      inserted: boolean;
    }> = [];
    const excludedLevels: number[] = [];

    // Helper: append commission_ledger_entries idempotently
    const insertEntry = async (row: {
      idempotencyKey: string;
      entryType: string;
      recipientAccountId: string | null;
      matrixLevel: number | null;
      grossPaise: number;
      netPaise: number;
      visibilityStatus: string;
      blockedReason: string | null;
      presenceStatus?: string | null;
    }): Promise<boolean> => {
      const ins = await client.query(
        `INSERT INTO commission_ledger_entries (
           id, idempotency_key, entry_type, tree_id, source_allocation_id,
           source_account_id, recipient_account_id, matrix_level, presence_status,
           gross_paise, tds_rate_bps, tds_paise, net_paise,
           visibility_status, blocked_reason, month_key, rule_version,
           created_by, environment
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9,
           $10, 0, 0, $11,
           $12, $13, $14, 2,
           $15, $16
         )
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id`,
        [
          generateId('cle'),
          row.idempotencyKey,
          row.entryType,
          input.treeId || null,
          input.sourceAllocationId,
          input.buyerAccountId,
          row.recipientAccountId,
          row.matrixLevel,
          row.presenceStatus || null,
          row.grossPaise,
          row.netPaise,
          row.visibilityStatus,
          row.blockedReason,
          input.monthKey,
          input.actorId,
          env,
        ]
      );
      return Boolean(ins.rows[0]);
    };

    const insertReserve = async (
      keySuffix: string,
      sourceAccountId: string | null,
      sourceType: string,
      amountPaise: number,
      reason: string
    ) => {
      if (amountPaise <= 0) return;
      await client.query(
        `INSERT INTO company_reserve_ledger (
           id, environment, month_key, source_account_id, source_type,
           amount_paise, reason, idempotency_key, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          generateId('crl'),
          env,
          input.monthKey,
          sourceAccountId,
          sourceType,
          amountPaise,
          reason,
          `crl::${baseIdem}::${keySuffix}`,
          input.actorId,
        ]
      );
    };

    // A. Direct Income (F=₹0, B=₹6,206.44, C=₹17,910.00; paid strictly to Direct Sponsor)
    if (pkgRule.directUplinePaise > 0 && input.sponsorAccountId) {
      const directPaise = pkgRule.directUplinePaise;
      const sponsorEligible = input.sponsorGpgActive !== false;
      const directKey = `${baseIdem}::direct::${input.sponsorAccountId}`;
      const inserted = await insertEntry({
        idempotencyKey: directKey,
        entryType: 'direct',
        recipientAccountId: sponsorEligible ? input.sponsorAccountId : null,
        matrixLevel: 1,
        grossPaise: directPaise,
        netPaise: sponsorEligible ? directPaise : 0,
        visibilityStatus: sponsorEligible ? 'PENDING' : 'HOLD',
        blockedReason: sponsorEligible
          ? 'TDS/bank payout pending owner approval; eligible for Internal Token Ledger review.'
          : 'Direct sponsor GPG inactive — routed to Company Reserve.',
        presenceStatus: sponsorEligible ? 'PRESENT' : 'ABSENT',
      });
      if (inserted && !sponsorEligible) {
        await insertReserve(
          `direct_nongpg::${input.sponsorAccountId}`,
          input.sponsorAccountId,
          'non_gpg_reserve',
          directPaise,
          `Direct income for Package ${input.packageCode} routed to Company Reserve (GPG inactive).`
        );
      }
      entries.push({
        idempotencyKey: directKey,
        entryType: 'direct',
        recipientAccountId: sponsorEligible ? input.sponsorAccountId : null,
        matrixLevel: 1,
        grossPaise: directPaise,
        netPaise: sponsorEligible ? directPaise : 0,
        visibilityStatus: sponsorEligible ? 'PENDING' : 'HOLD',
        blockedReason: sponsorEligible ? null : 'GPG_INACTIVE_TO_RESERVE',
        reservePaise: sponsorEligible ? 0 : directPaise,
        inserted,
      });
    }

    // B. Level Income on FULL Package BV (L1-L5 = 5/10/8/7/7 = 37%; L6 = 6% ONLY if enabled at transaction time; L7/L8 EXCLUDED)
    // Owner-approved: Package F purchases GENERATE eligible upline L1-L5 (₹2,590), while F-tier recipients CANNOT RECEIVE until upgraded to B or C.
    if (pkgRule.generatesUplineLevels) {
      const seenLevels = new Set<number>();
      for (const up of input.uplineChain) {
        const lvl = Number(up.level);
        if (!Number.isInteger(lvl) || lvl < 1) continue;
        if (seenLevels.has(lvl)) continue;
        seenLevels.add(lvl);

        // Strictly exclude L7, L8+ (and L6 when disabled at transaction time!)
        if (lvl >= 7) {
          excludedLevels.push(lvl);
          continue;
        }
        const rateBps = rateMap.get(lvl);
        if (!rateBps) {
          excludedLevels.push(lvl);
          continue;
        }

        const gross = applyBasisPoints(bvPaise, rateBps);
        const isFTierRecipient = up.packageCode === 'F';
        const payable = !isFTierRecipient && up.gpgActive && gross > 0;
        const lvlKey = `${baseIdem}::level::L${lvl}::${up.accountId}`;

        const visibilityStatus = payable ? 'PENDING' : 'HOLD';
        const blockedReason = isFTierRecipient
          ? 'Recipient holds Package F — cannot receive commission until upgraded to B or C (no automatic forfeiture).'
          : !up.gpgActive
          ? 'Member GPG inactive — 100% routed to Company Reserve.'
          : 'Pending approval for Internal Token Ledger credit (real bank payout disabled).';
        const shortReason = isFTierRecipient
          ? 'F_TIER_RECIPIENT_LOCKED'
          : !up.gpgActive
          ? 'GPG_INACTIVE_TO_RESERVE'
          : null;

        const inserted = await insertEntry({
          idempotencyKey: lvlKey,
          entryType: `level_l${lvl}`,
          recipientAccountId: payable ? up.accountId : isFTierRecipient ? up.accountId : null,
          matrixLevel: lvl,
          grossPaise: gross,
          netPaise: payable ? gross : 0,
          visibilityStatus,
          blockedReason,
          presenceStatus: isFTierRecipient ? 'HOLD_F_TIER' : up.gpgActive ? 'PRESENT' : 'ABSENT',
        });
        if (inserted && !isFTierRecipient && !up.gpgActive) {
          await insertReserve(
            `lvl_L${lvl}_nongpg::${up.accountId}`,
            up.accountId,
            'non_gpg_reserve',
            gross,
            `L${lvl} (${(rateBps / 100).toFixed(0)}%) level income routed to Company Reserve (GPG inactive).`
          );
        }
        entries.push({
          idempotencyKey: lvlKey,
          entryType: `level_l${lvl}`,
          recipientAccountId: payable ? up.accountId : isFTierRecipient ? up.accountId : null,
          matrixLevel: lvl,
          grossPaise: gross,
          netPaise: payable ? gross : 0,
          visibilityStatus,
          blockedReason: shortReason,
          reservePaise: !isFTierRecipient && !up.gpgActive ? gross : 0,
          inserted,
        });
      }
    }

    const totalInserted = entries.filter((e) => e.inserted).length;
    return {
      environment: env,
      monthKey: input.monthKey,
      sourceAllocationId: input.sourceAllocationId,
      packageCode: input.packageCode,
      bvAmountPaise: bvPaise,
      l6Enabled: l6State.enabled,
      l6EffectiveAsOf: l6State.effectiveAsOf,
      excludedLevels: Array.from(new Set(excludedLevels)).sort((a, b) => a - b),
      idempotentReplay: entries.length > 0 && totalInserted === 0,
      entries,
      realPayoutsEnabled: CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled,
    };
  });
}

// ---------------------------------------------------------------------------
// 3. INDIVIDUAL L5 TEAM BUSINESS 1% (NEVER SPLIT EQUALLY)
// ---------------------------------------------------------------------------

export async function postL5TeamBusinessIncome(
  pool: Pool,
  params: {
    environment: IncomeDataEnv;
    monthKey: string;
    members: L5TeamBusinessMemberInput[];
    actorId: string;
  }
) {
  const env = normalizeEnv(params.environment);
  const calc = calculateL5TeamBusinessIncome({
    environment: env,
    monthKey: params.monthKey,
    members: params.members,
  });

  return withTx(pool, async (client) => {
    const lockKey = `l5_team_biz_batch::${env}::${params.monthKey}`;
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [lockKey]);

    const postedLines: Array<{
      accountId: string;
      ownQualifyingTeamBvPaise: number;
      grossIncomePaise: number;
      payableToMemberPaise: number;
      companyReservePaise: number;
      status: string;
      inserted: boolean;
      idempotencyKey: string;
    }> = [];

    for (const line of calc.lines) {
      if (line.status === 'INELIGIBLE' || line.status === 'OVERLAP_BLOCKED' || line.grossIncomePaise <= 0) {
        postedLines.push({ ...line, inserted: false });
        continue;
      }

      const ins = await client.query(
        `INSERT INTO commission_ledger_entries (
           id, idempotency_key, entry_type, source_account_id, recipient_account_id,
           matrix_level, presence_status, gross_paise, tds_rate_bps, tds_paise, net_paise,
           visibility_status, blocked_reason, month_key, rule_version, created_by, environment
         ) VALUES (
           $1, $2, 'l5_team_business_1pct', $3, $4,
           5, $5, $6, 0, 0, $7,
           $8, $9, $10, 2, $11, $12
         )
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id`,
        [
          generateId('cle'),
          line.idempotencyKey,
          line.accountId,
          line.status === 'PAYABLE' ? line.accountId : null,
          line.status === 'PAYABLE' ? 'PRESENT' : 'ABSENT',
          line.grossIncomePaise,
          line.payableToMemberPaise,
          line.status === 'PAYABLE' ? 'PENDING' : 'HOLD',
          line.reason,
          params.monthKey,
          params.actorId,
          env,
        ]
      );
      const inserted = Boolean(ins.rows[0]);
      if (inserted && line.companyReservePaise > 0) {
        await client.query(
          `INSERT INTO company_reserve_ledger (
             id, environment, month_key, source_account_id, source_type,
             amount_paise, reason, idempotency_key, created_by
           ) VALUES ($1, $2, $3, $4, 'l5_team_biz_nongpg', $5, $6, $7, $8)
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            generateId('crl'),
            env,
            params.monthKey,
            line.accountId,
            line.companyReservePaise,
            line.reason,
            `crl::${line.idempotencyKey}`,
            params.actorId,
          ]
        );
      }
      postedLines.push({ ...line, inserted });
    }

    return {
      environment: env,
      monthKey: params.monthKey,
      rateBps: L5_TEAM_BUSINESS_RATE_BPS,
      splitEqually: false as const,
      overlapBlockedCount: calc.overlapBlockedCount,
      totalGrossPaise: calc.totalGrossPaise,
      totalPayablePaise: calc.totalPayablePaise,
      totalCompanyReservePaise: calc.totalCompanyReservePaise,
      lines: postedLines,
    };
  });
}

// ---------------------------------------------------------------------------
// 4. PACKAGE UPGRADE DIFFERENCE BV (F->B=28k, F->C=94k, B->C=66k)
// ---------------------------------------------------------------------------

export async function postPackageUpgradeDelta(
  pool: Pool,
  params: {
    environment: IncomeDataEnv;
    accountId: string;
    fromPackage: AuthPackageCode;
    toPackage: AuthPackageCode;
    monthKey: string;
    paymentReference: string;
    actorId: string;
  }
) {
  const env = normalizeEnv(params.environment);
  const delta = calculatePackageUpgradeDelta({
    accountId: params.accountId,
    fromPackage: params.fromPackage,
    toPackage: params.toPackage,
  });
  if (!delta.valid) {
    return { ok: false as const, status: 400 as const, code: 'INVALID_UPGRADE_PATH', error: delta.error || 'Invalid upgrade path.' };
  }
  const cleanRef = String(params.paymentReference || '').trim();
  if (cleanRef.length < 4) {
    return { ok: false as const, status: 400 as const, code: 'PAYMENT_REF_REQUIRED', error: 'Verified payment reference is required for upgrade.' };
  }

  return withTx(pool, async (client) => {
    const bvIdem = `bv::upgrade::${env}::${params.accountId}::${params.fromPackage}->${params.toPackage}`;
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [bvIdem]);

    const bvIns = await client.query(
      `INSERT INTO bv_ledger (
         id, tx_ref, environment, account_id, month_key, bv_type,
         amount_paise, eligible_qty, status, idempotency_key, actor_id, notes
       ) VALUES ($1, $2, $3, $4, $5, 'package_upgrade_delta', $6, 0, 'posted', $7, $8, $9)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [
        generateId('bvl'),
        `BV-UPG-${params.fromPackage}${params.toPackage}-${Date.now().toString(36).toUpperCase()}`,
        env,
        params.accountId,
        params.monthKey,
        delta.incrementalBvPaise,
        bvIdem,
        params.actorId,
        `Upgrade ${params.fromPackage}->${params.toPackage} difference BV (ref=${cleanRef}). Prior BV preserved.`,
      ]
    );
    const posted = Boolean(bvIns.rows[0]);

    // Update entitlement delta (separate from cash/token) only on first execution
    if (posted && delta.incrementalProductAllocationPaise > 0) {
      const entDeltaInr = delta.incrementalProductAllocationPaise / 100;
      const existingEnt = await client.query(
        `SELECT id FROM customer_entitlements WHERE account_id = $1 ORDER BY updated_at DESC LIMIT 1 FOR UPDATE`,
        [params.accountId]
      );
      if (existingEnt.rows[0]) {
        await client.query(
          `UPDATE customer_entitlements
           SET package_category = $2,
               approved_limit_amount = approved_limit_amount + $3,
               version = version + 1,
               updated_at = now()
           WHERE id = $1`,
          [existingEnt.rows[0].id, params.toPackage, entDeltaInr]
        );
      } else {
        await client.query(
          `INSERT INTO customer_entitlements (
             id, account_id, package_category, currency_code,
             approved_limit_amount, used_amount, reserved_amount,
             max_total_quantity, used_quantity, reserved_quantity, version
           ) VALUES ($1, $2, $3, 'INR', $4, 0, 0, NULL, 0, 0, 1)`,
          [generateId('ent'), params.accountId, params.toPackage, entDeltaInr]
        );
      }
    }

    return {
      ok: true as const,
      status: posted ? (201 as const) : (200 as const),
      data: {
        environment: env,
        accountId: params.accountId,
        fromPackage: params.fromPackage,
        toPackage: params.toPackage,
        incrementalBvPaise: delta.incrementalBvPaise,
        incrementalProductEntitlementPaise: delta.incrementalProductAllocationPaise,
        incrementalDirectPaise: delta.incrementalDirectPaise,
        idempotentReplay: !posted,
        idempotencyKey: bvIdem,
      },
    };
  });
}

// ---------------------------------------------------------------------------
// 5. GPG RENEWAL & LIFECYCLE SYNC (ACTIVE / GRACE / EXPIRED / LATE RENEWAL)
// ---------------------------------------------------------------------------

export async function recordGpgRenewalAndSync(
  pool: Pool,
  params: {
    environment: IncomeDataEnv;
    accountId: string;
    monthKey: string;
    renewalType: 'personal' | 'team';
    amountPaise?: number;
    paymentReference: string;
    asOfDateIso: string;
    renewedAfterGrace?: boolean;
    actorId: string;
  }
) {
  const env = normalizeEnv(params.environment);
  const targetPaise =
    params.renewalType === 'team'
      ? AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise
      : AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise;
  const amountPaise = Math.max(0, safeIntPaise(params.amountPaise ?? targetPaise));
  const cleanRef = String(params.paymentReference || '').trim();
  if (cleanRef.length < 4) {
    return { ok: false as const, status: 400 as const, code: 'PAYMENT_REF_REQUIRED', error: 'Verified payment reference is required for GPG renewal.' };
  }

  const lifecycle = evaluateGpgLifecycleState({
    monthKey: params.monthKey,
    asOfDateIso: params.asOfDateIso,
    paidWithinPeriod: !params.renewedAfterGrace && amountPaise >= targetPaise,
    renewedAfterGrace: Boolean(params.renewedAfterGrace),
  });

  const idem = `gpg_ren::${env}::${params.accountId}::${params.monthKey}::${params.renewalType}`;
  return withTx(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [idem]);
    const ins = await client.query(
      `INSERT INTO gpg_renewals (
         id, environment, account_id, month_key, renewal_type,
         amount_paise, payment_verified, payment_reference, idempotency_key, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, true, $7, $8, $9)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [
        generateId('grn'),
        env,
        params.accountId,
        params.monthKey,
        params.renewalType,
        amountPaise,
        cleanRef,
        idem,
        params.actorId,
      ]
    );

    // Sync monthly_gpg_evaluations safely (guard against cross-environment overwrite prior to migration 0017)
    const existingMge = await client.query(
      `SELECT environment FROM monthly_gpg_evaluations WHERE account_id = $1 AND month_key = $2 LIMIT 1`,
      [params.accountId, params.monthKey]
    );
    if (existingMge.rows[0] && (existingMge.rows[0].environment || 'production') !== env) {
      throw new Error(
        `ENVIRONMENT_CONFLICT: monthly_gpg_evaluations row already exists for ${params.accountId}/${params.monthKey} in ${existingMge.rows[0].environment}.`
      );
    }

    const personalPaise = params.renewalType === 'personal' ? amountPaise : 0;
    const teamPaise = params.renewalType === 'team' ? amountPaise : 0;
    await client.query(
      `INSERT INTO monthly_gpg_evaluations (
         id, account_id, month_key, team_target_paise, personal_target_paise,
         team_gpg_paise, personal_gpg_paise, is_qualified, qualified_by,
         rule_5221_status, dubai_status, environment, evaluated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'confirmed_no_5pp', 'pending_confirmation', $10, now())
       ON CONFLICT (account_id, month_key) DO UPDATE SET
         team_gpg_paise = GREATEST(monthly_gpg_evaluations.team_gpg_paise, EXCLUDED.team_gpg_paise),
         personal_gpg_paise = GREATEST(monthly_gpg_evaluations.personal_gpg_paise, EXCLUDED.personal_gpg_paise),
         is_qualified = EXCLUDED.is_qualified,
         qualified_by = EXCLUDED.qualified_by,
         evaluated_at = now()
       WHERE monthly_gpg_evaluations.environment = EXCLUDED.environment`,
      [
        generateId('mge'),
        params.accountId,
        params.monthKey,
        AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise,
        AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise,
        teamPaise,
        personalPaise,
        lifecycle.isIncomePayable,
        lifecycle.state === 'active' ? params.renewalType : lifecycle.state,
        env,
      ]
    );

    return {
      ok: true as const,
      status: ins.rows[0] ? (201 as const) : (200 as const),
      data: {
        environment: env,
        accountId: params.accountId,
        monthKey: params.monthKey,
        renewalType: params.renewalType,
        amountPaise,
        gpgGrossIncomePaise: lifecycle.isIncomePayable
          ? applyBasisPoints(targetPaise, AUTHORITATIVE_GPG_DEFAULTS.defaultRateBps)
          : 0,
        lifecycleState: lifecycle.state as GpgLifecycleState,
        lifecycle,
        idempotentReplay: !ins.rows[0],
        idempotencyKey: idem,
      },
    };
  });
}

// ---------------------------------------------------------------------------
// 5B. GPG 41% MEMBER INCOME POSTING (PERSONAL ₹2,500->₹1,025 | TEAM ₹4,500->₹1,845)
// ---------------------------------------------------------------------------

export async function postGpgMemberIncome(
  pool: Pool,
  params: {
    environment: IncomeDataEnv;
    accountId: string;
    monthKey: string;
    renewalType: 'personal' | 'team';
    asOfDateIso: string;
    paymentReference: string;
    actorId: string;
  }
) {
  const env = normalizeEnv(params.environment);
  const targetPaise =
    params.renewalType === 'team'
      ? AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise
      : AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise;

  const evalResult = evaluateAuthoritativeGpg({
    accountId: params.accountId,
    monthKey: params.monthKey,
    activeGpgType: params.renewalType,
    personalPaidPaise: params.renewalType === 'personal' ? targetPaise : 0,
    teamPaidPaise: params.renewalType === 'team' ? targetPaise : 0,
  });

  const lifecycle = evaluateGpgLifecycleState({
    monthKey: params.monthKey,
    asOfDateIso: params.asOfDateIso,
    paidWithinPeriod: evalResult.isQualified,
    renewedAfterGrace: false,
  });

  if (!evalResult.isQualified || !lifecycle.isIncomePayable) {
    return {
      ok: false as const,
      status: 400 as const,
      code: 'GPG_NOT_ELIGIBLE',
      error: lifecycle.reason,
    };
  }

  const idem = `gpg_inc_41pct::${env}::${params.accountId}::${params.monthKey}::${params.renewalType}`;
  return withTx(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [idem]);
    // Verify a matching verified renewal exists in gpg_renewals
    const renRes = await client.query(
      `SELECT id, amount_paise::text, payment_verified
       FROM gpg_renewals
       WHERE environment = $1 AND account_id = $2 AND month_key = $3 AND renewal_type = $4 AND payment_verified = true
       LIMIT 1`,
      [env, params.accountId, params.monthKey, params.renewalType]
    );
    if (!renRes.rows[0]) {
      return {
        ok: false as const,
        status: 400 as const,
        code: 'GPG_RENEWAL_NOT_VERIFIED',
        error: `No verified ${params.renewalType} GPG renewal found for ${params.accountId} in ${params.monthKey}. Record verified renewal first.`,
      };
    }

    const ins = await client.query(
      `INSERT INTO commission_ledger_entries (
         id, idempotency_key, entry_type, source_allocation_id,
         source_account_id, recipient_account_id, matrix_level, presence_status,
         gross_paise, tds_rate_bps, tds_paise, net_paise,
         visibility_status, blocked_reason, month_key, rule_version,
         created_by, environment
       ) VALUES (
         $1, $2, 'gpg_41pct', $3,
         $4, $4, NULL, 'PRESENT',
         $5, 0, 0, $5,
         'PENDING', $6, $7, 2,
         $8, $9
       )
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [
        generateId('cle'),
        idem,
        renRes.rows[0].id,
        params.accountId,
        evalResult.gpgGrossPaise,
        `GPG ${params.renewalType} (${targetPaise / 100} INR) 41% member income — TDS pending verified tax config; product benefit (${evalResult.shirtEntitlementQty} shirt + ${evalResult.pantEntitlementQty} pant) kept separate.`,
        params.monthKey,
        params.actorId,
        env,
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (
         id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
       ) VALUES ($1, 'admin', $2, 'admin', 'GPG_41PCT_INCOME_POSTED', 'commission_ledger_entries', $3, '{}'::jsonb, $4::jsonb)`,
      [
        generateId('aud'),
        params.actorId,
        idem,
        JSON.stringify({
          environment: env,
          accountId: params.accountId,
          monthKey: params.monthKey,
          renewalType: params.renewalType,
          feePaise: targetPaise,
          grossIncome41PctPaise: evalResult.gpgGrossPaise,
          productBenefitKeptSeparate: true,
          inserted: Boolean(ins.rows[0]),
        }),
      ]
    );

    return {
      ok: true as const,
      status: ins.rows[0] ? (201 as const) : (200 as const),
      data: {
        environment: env,
        accountId: params.accountId,
        monthKey: params.monthKey,
        renewalType: params.renewalType,
        feePaise: targetPaise,
        gpgGrossPaise: evalResult.gpgGrossPaise,
        gpgTdsPaise: 0,
        gpgNetPaise: evalResult.gpgGrossPaise,
        productBenefit: {
          shirtQty: evalResult.shirtEntitlementQty,
          pantQty: evalResult.pantEntitlementQty,
          keptSeparateFromCashAndCompanySurplus: true,
        },
        idempotentReplay: !ins.rows[0],
        idempotencyKey: idem,
      },
    };
  });
}

// ---------------------------------------------------------------------------
// 6. INTERNAL INCOME CREDIT TOKEN LEDGER (1:1 INR-PAISA ACCOUNTING UNIT ONLY)
// ---------------------------------------------------------------------------

export async function creditApprovedIncomeTokens(
  pool: Pool,
  params: {
    environment: IncomeDataEnv;
    accountId: string;
    monthKey: string;
    amountPaise: number;
    category: 'direct' | 'level' | 'l5_team_business' | 'rank' | 'gpg' | 'adjustment';
    sourceRef: string;
    calculationBatchId?: string | null;
    reason: string;
    actorId: string;
  }
) {
  const env = normalizeEnv(params.environment);
  const amountPaise = safeIntPaise(params.amountPaise);
  if (amountPaise === 0) {
    return { ok: false as const, status: 400 as const, code: 'ZERO_AMOUNT', error: 'Token credit amount must be non-zero.' };
  }
  const idem = `tok::${env}::${params.accountId}::${params.category}::${params.sourceRef}`;

  return withTx(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`tok_acc::${env}::${params.accountId}`]);
    const txRef = `TOK-${env === 'sandbox' ? 'SBX' : 'PRD'}-${Date.now().toString(36).toUpperCase()}-${generateId('t').slice(-4).toUpperCase()}`;
    const ins = await client.query(
      `INSERT INTO token_balance_ledger (
         id, tx_ref, environment, account_id, month_key, calculation_batch_id,
         token_delta_paise, status, idempotency_key, actor_id, reason
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'posted', $8, $9, $10)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING *`,
      [
        generateId('tbl'),
        txRef,
        env,
        params.accountId,
        params.monthKey,
        params.calculationBatchId || null,
        amountPaise,
        idem,
        params.actorId,
        `[${params.category.toUpperCase()}] ${params.reason} (Internal Income Credit Token — 1:1 INR-paisa unit, no crypto, bank payout disabled)`,
      ]
    );
    const balRes = await client.query(
      `SELECT COALESCE(SUM(token_delta_paise), 0)::text AS balance_paise
       FROM token_balance_ledger
       WHERE environment = $1 AND account_id = $2`,
      [env, params.accountId]
    );
    return {
      ok: true as const,
      status: ins.rows[0] ? (201 as const) : (200 as const),
      data: {
        environment: env,
        accountId: params.accountId,
        category: params.category,
        creditedPaise: ins.rows[0] ? amountPaise : 0,
        balancePaise: safeIntPaise(balRes.rows[0]?.balance_paise),
        idempotentReplay: !ins.rows[0],
        idempotencyKey: idem,
        bankPayoutEnabled: false,
      },
    };
  });
}

export async function getMemberTokenLedger(
  pool: Pool,
  params: { environment: IncomeDataEnv; accountId: string }
) {
  const env = normalizeEnv(params.environment);
  const [balRes, rowsRes] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(token_delta_paise), 0)::text AS balance_paise,
              COALESCE(SUM(CASE WHEN token_delta_paise > 0 THEN token_delta_paise ELSE 0 END), 0)::text AS total_credited_paise,
              COALESCE(SUM(CASE WHEN token_delta_paise < 0 THEN -token_delta_paise ELSE 0 END), 0)::text AS total_debited_paise
       FROM token_balance_ledger
       WHERE environment = $1 AND account_id = $2`,
      [env, params.accountId]
    ),
    pool.query(
      `SELECT id, tx_ref, month_key, token_delta_paise::text, status, idempotency_key, reversal_of_id, reason, created_at
       FROM token_balance_ledger
       WHERE environment = $1 AND account_id = $2
       ORDER BY created_at DESC, id DESC
       LIMIT 100`,
      [env, params.accountId]
    ),
  ]);
  return {
    environment: env,
    accountId: params.accountId,
    unitDescription: 'Internal Income Credit Token (1:1 INR-paisa internal accounting unit; no crypto; no external conversion)',
    balancePaise: safeIntPaise(balRes.rows[0]?.balance_paise),
    totalCreditedPaise: safeIntPaise(balRes.rows[0]?.total_credited_paise),
    totalDebitedPaise: safeIntPaise(balRes.rows[0]?.total_debited_paise),
    realBankPayoutsEnabled: CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled,
    entries: rowsRes.rows.map((r) => ({
      id: r.id,
      txRef: r.tx_ref,
      monthKey: r.month_key,
      tokenDeltaPaise: safeIntPaise(r.token_delta_paise),
      status: r.status,
      reversalOfId: r.reversal_of_id,
      reason: r.reason,
      createdAt: r.created_at,
    })),
  };
}

// ---------------------------------------------------------------------------
// 7. APPEND-ONLY COMPENSATING REVERSAL & RECONCILIATION
// ---------------------------------------------------------------------------

export async function reverseLedgerEntryAppendOnly(
  pool: Pool,
  params: {
    environment: IncomeDataEnv;
    ledger: 'bv_ledger' | 'token_balance_ledger' | 'commission_ledger_entries';
    originalId: string;
    reason: string;
    actorId: string;
  }
) {
  const env = normalizeEnv(params.environment);
  return withTx(pool, async (client) => {
    const revKey = `rev::${params.ledger}::${env}::${params.originalId}`;
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [revKey]);

    if (params.ledger === 'bv_ledger') {
      const origRes = await client.query(
        `SELECT * FROM bv_ledger WHERE id = $1 AND environment = $2 LIMIT 1`,
        [params.originalId, env]
      );
      const orig = origRes.rows[0];
      if (!orig) return { ok: false as const, status: 404 as const, error: 'Original BV row not found in environment.' };
      const ins = await client.query(
        `INSERT INTO bv_ledger (
           id, tx_ref, environment, account_id, order_id, source_allocation_id,
           month_key, bv_type, amount_paise, eligible_qty, status, idempotency_key,
           reversal_of_id, actor_id, notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'reversal', $8, $9, 'reversed', $10, $11, $12, $13)
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id`,
        [
          generateId('bvl'),
          `REV-${orig.tx_ref}`,
          env,
          orig.account_id,
          orig.order_id,
          orig.source_allocation_id,
          orig.month_key,
          -safeIntPaise(orig.amount_paise),
          -Number(orig.eligible_qty || 0),
          revKey,
          orig.id,
          params.actorId,
          params.reason,
        ]
      );
      return { ok: true as const, data: { reversed: Boolean(ins.rows[0]), idempotentReplay: !ins.rows[0], idempotencyKey: revKey } };
    }

    if (params.ledger === 'token_balance_ledger') {
      const origRes = await client.query(
        `SELECT * FROM token_balance_ledger WHERE id = $1 AND environment = $2 LIMIT 1`,
        [params.originalId, env]
      );
      const orig = origRes.rows[0];
      if (!orig) return { ok: false as const, status: 404 as const, error: 'Original token row not found in environment.' };
      const ins = await client.query(
        `INSERT INTO token_balance_ledger (
           id, tx_ref, environment, account_id, month_key, calculation_batch_id,
           token_delta_paise, status, idempotency_key, reversal_of_id, actor_id, reason
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'reversed', $8, $9, $10, $11)
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id`,
        [
          generateId('tbl'),
          `REV-${orig.tx_ref}`,
          env,
          orig.account_id,
          orig.month_key,
          orig.calculation_batch_id,
          -safeIntPaise(orig.token_delta_paise),
          revKey,
          orig.id,
          params.actorId,
          `REVERSAL: ${params.reason}`,
        ]
      );
      return { ok: true as const, data: { reversed: Boolean(ins.rows[0]), idempotentReplay: !ins.rows[0], idempotencyKey: revKey } };
    }

    const origRes = await client.query(
      `SELECT * FROM commission_ledger_entries WHERE id = $1 AND environment = $2 LIMIT 1`,
      [params.originalId, env]
    );
    const orig = origRes.rows[0];
    if (!orig) return { ok: false as const, status: 404 as const, error: 'Original commission row not found in environment.' };
    const ins = await client.query(
      `INSERT INTO commission_ledger_entries (
         id, idempotency_key, entry_type, tree_id, source_allocation_id,
         source_account_id, recipient_account_id, matrix_level, presence_status,
         gross_paise, tds_rate_bps, tds_paise, net_paise, visibility_status,
         blocked_reason, month_key, rule_version, created_by, environment
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ABSENT', $9, 0, 0, $10, 'BLOCKED', $11, $12, 2, $13, $14)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [
        generateId('cle'),
        revKey,
        `${orig.entry_type}_rev`,
        orig.tree_id,
        orig.source_allocation_id,
        orig.source_account_id,
        orig.recipient_account_id,
        orig.matrix_level,
        -safeIntPaise(orig.gross_paise),
        -safeIntPaise(orig.net_paise),
        `REVERSAL: ${params.reason}`,
        orig.month_key,
        params.actorId,
        env,
      ]
    );
    return { ok: true as const, data: { reversed: Boolean(ins.rows[0]), idempotentReplay: !ins.rows[0], idempotencyKey: revKey } };
  });
}

export async function reconcileEnvironmentLedgers(
  pool: Pool,
  environment: IncomeDataEnv,
  monthKey?: string
) {
  const env = normalizeEnv(environment);
  const mParams: unknown[] = monthKey ? [env, monthKey] : [env];
  const mClause = monthKey ? `AND month_key = $2` : '';

  const [l6State, bvRes, commRes, resRes, tokRes] = await Promise.all([
    getL6ControlSetting(pool, env),
    pool.query(
      `SELECT COALESCE(SUM(amount_paise), 0)::text AS net_bv_paise, COUNT(*)::int AS row_count
       FROM bv_ledger WHERE environment = $1 ${mClause}`,
      mParams
    ),
    pool.query(
      `SELECT entry_type,
              COALESCE(SUM(gross_paise), 0)::text AS gross_paise,
              COALESCE(SUM(net_paise), 0)::text AS net_paise,
              COUNT(*)::int AS row_count
       FROM commission_ledger_entries WHERE environment = $1 ${mClause}
       GROUP BY entry_type ORDER BY entry_type ASC`,
      mParams
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount_paise), 0)::text AS reserve_paise, COUNT(*)::int AS row_count
       FROM company_reserve_ledger WHERE environment = $1 ${mClause}`,
      mParams
    ),
    pool.query(
      `SELECT COALESCE(SUM(token_delta_paise), 0)::text AS token_net_paise, COUNT(*)::int AS row_count
       FROM token_balance_ledger WHERE environment = $1 ${mClause}`,
      mParams
    ),
  ]);

  return {
    environment: env,
    monthKey: monthKey || null,
    l6Control: l6State,
    bvSummary: {
      netBvPaise: safeIntPaise(bvRes.rows[0]?.net_bv_paise),
      rowCount: Number(bvRes.rows[0]?.row_count || 0),
    },
    commissionByCategory: commRes.rows.map((r) => ({
      entryType: r.entry_type,
      grossPaise: safeIntPaise(r.gross_paise),
      netPaise: safeIntPaise(r.net_paise),
      rowCount: Number(r.row_count || 0),
    })),
    companyReserve: {
      reservePaise: safeIntPaise(resRes.rows[0]?.reserve_paise),
      rowCount: Number(resRes.rows[0]?.row_count || 0),
    },
    tokenLedger: {
      netBalancePaise: safeIntPaise(tokRes.rows[0]?.token_net_paise),
      rowCount: Number(tokRes.rows[0]?.row_count || 0),
    },
    feasibility: calculateAuthoritativeFeasibilityReport(),
    approvalGates: CURRENT_APPROVAL_GATE_STATE,
  };
}

// ---------------------------------------------------------------------------
// 8. INDIVIDUAL FINAL PAYOUT STATEMENT & CONSOLIDATED COMPANY RECONCILIATION
// ---------------------------------------------------------------------------

export async function getIndividualFullPayoutStatement(
  pool: Pool,
  environment: IncomeDataEnv,
  accountId: string
) {
  const env = normalizeEnv(environment);
  const [accRes, entRes, commRes, tokRes, wlRes, wdrRes, resRes, taxRes, gpgRes] = await Promise.all([
    pool.query(
      `SELECT id, user_number, full_name, business_name, package_category, role, status
       FROM accounts WHERE id = $1 LIMIT 1`,
      [accountId]
    ),
    pool.query(
      `SELECT package_category, approved_limit_amount::text, used_amount::text, reserved_amount::text, version
       FROM customer_entitlements WHERE account_id = $1 ORDER BY updated_at DESC LIMIT 1`,
      [accountId]
    ),
    pool.query(
      `SELECT id, entry_type, matrix_level, gross_paise::text, tds_paise::text, net_paise::text,
              visibility_status, blocked_reason, month_key, idempotency_key, created_at
       FROM commission_ledger_entries
       WHERE environment = $1 AND recipient_account_id = $2
       ORDER BY created_at DESC, id DESC`,
      [env, accountId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(token_delta_paise), 0)::text AS balance_paise, COUNT(*)::int AS cnt
       FROM token_balance_ledger WHERE environment = $1 AND account_id = $2`,
      [env, accountId]
    ),
    pool.query(
      `SELECT balance_after_paise::text AS balance_after_paise
       FROM wallet_ledger WHERE environment = $1 AND account_id = $2
       ORDER BY created_at DESC, id DESC LIMIT 1`,
      [env, accountId]
    ),
    pool.query(
      `SELECT id, tx_ref, amount_paise::text, status, reversal_of_id, created_at
       FROM withdrawal_settlement_ledger WHERE environment = $1 AND account_id = $2
       ORDER BY created_at DESC, id DESC`,
      [env, accountId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount_paise), 0)::text AS reserve_paise, COUNT(*)::int AS cnt
       FROM company_reserve_ledger WHERE environment = $1 AND source_account_id = $2`,
      [env, accountId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(tax_amount_paise), 0)::text AS tax_paise, COUNT(*)::int AS cnt
       FROM tax_deduction_ledger WHERE environment = $1 AND account_id = $2`,
      [env, accountId]
    ),
    pool.query(
      `SELECT month_key, renewal_type, amount_paise::text, payment_verified, payment_reference, created_at
       FROM gpg_renewals WHERE environment = $1 AND account_id = $2
       ORDER BY month_key DESC, created_at DESC LIMIT 24`,
      [env, accountId]
    ),
  ]);

  let directPaise = 0;
  const levelsPaise = { l1: 0, l2: 0, l3: 0, l4: 0, l5: 0, l6: 0, total: 0 };
  let legacyRapidMoneyPaise = 0;
  let l5TeamBvIncomePaise = 0;
  let rankIncomeSeparatePaise = 0;
  let gpg41PctIncomePaise = 0;
  let adjustmentsPaise = 0;
  let heldPaise = 0;
  let tdsInCommEntries = 0;
  const transactionRefs: string[] = [];

  for (const r of commRes.rows) {
    const et = String(r.entry_type || '');
    const net = safeIntPaise(r.net_paise);
    const gross = safeIntPaise(r.gross_paise);
    const tds = safeIntPaise(r.tds_paise);
    tdsInCommEntries += tds;
    if (transactionRefs.length < 50) transactionRefs.push(String(r.idempotency_key || r.id));

    if (r.visibility_status === 'HOLD' || r.visibility_status === 'BLOCKED') {
      heldPaise += gross;
    }

    if (et.startsWith('direct')) directPaise += net;
    else if (et === 'level_l1' || et === 'level_l1_rev') levelsPaise.l1 += net;
    else if (et === 'level_l2' || et === 'level_l2_rev') levelsPaise.l2 += net;
    else if (et === 'level_l3' || et === 'level_l3_rev') levelsPaise.l3 += net;
    else if (et === 'level_l4' || et === 'level_l4_rev') levelsPaise.l4 += net;
    else if (et === 'level_l5' || et === 'level_l5_rev') levelsPaise.l5 += net;
    else if (et === 'level_l6' || et === 'level_l6_rev') levelsPaise.l6 += net;
    else if (et.startsWith('rapid_money')) legacyRapidMoneyPaise += net;
    else if (et.startsWith('l5_team_business')) l5TeamBvIncomePaise += net;
    else if (et.startsWith('rank_')) rankIncomeSeparatePaise += net;
    else if (et.startsWith('gpg_41pct')) gpg41PctIncomePaise += net;
    else if (et.startsWith('adjustment')) adjustmentsPaise += net;
  }
  levelsPaise.total =
    levelsPaise.l1 + levelsPaise.l2 + levelsPaise.l3 + levelsPaise.l4 + levelsPaise.l5 + levelsPaise.l6;

  // Paid & pending holds from withdrawal_settlement_ledger
  const decidedIds = new Set<string>();
  let previouslyPaidPaise = 0;
  for (const w of wdrRes.rows) {
    if (w.reversal_of_id && ['rejected', 'settled', 'failed', 'reversed'].includes(String(w.status))) {
      decidedIds.add(String(w.reversal_of_id));
    }
    if (w.status === 'settled') previouslyPaidPaise += safeIntPaise(w.amount_paise);
  }
  let openWithdrawalHoldPaise = 0;
  for (const w of wdrRes.rows) {
    if (w.status === 'requested' && !decidedIds.has(String(w.id))) {
      openWithdrawalHoldPaise += safeIntPaise(w.amount_paise);
    }
  }

  const grossIncomePaise =
    directPaise +
    levelsPaise.total +
    legacyRapidMoneyPaise +
    l5TeamBvIncomePaise +
    rankIncomeSeparatePaise +
    gpg41PctIncomePaise;
  const tdsFromLedger = safeIntPaise(taxRes.rows[0]?.tax_paise);
  const verifiedTdsPaise = Math.max(tdsFromLedger, tdsInCommEntries);
  const approvedDeductionsPaise = 0; // No unverified deductions
  const finalNetPayablePaise = Math.max(0, grossIncomePaise - verifiedTdsPaise - approvedDeductionsPaise + adjustmentsPaise);
  const remainingPayablePaise = Math.max(0, finalNetPayablePaise - previouslyPaidPaise);
  const tokenBalancePaise = safeIntPaise(tokRes.rows[0]?.balance_paise);
  const walletLedgerBalancePaise = safeIntPaise(wlRes.rows[0]?.balance_after_paise);

  const ent = entRes.rows[0];
  const approvedLimitPaise = ent ? Math.round(Number(ent.approved_limit_amount || 0) * 100) : 0;
  const usedLimitPaise = ent ? Math.round(Number(ent.used_amount || 0) * 100) : 0;
  const reservedLimitPaise = ent ? Math.round(Number(ent.reserved_amount || 0) * 100) : 0;

  return {
    environment: env,
    member: accRes.rows[0]
      ? {
          accountId: String(accRes.rows[0].id),
          userNumber: accRes.rows[0].user_number,
          fullName: accRes.rows[0].full_name,
          businessName: accRes.rows[0].business_name,
          packageCategory: accRes.rows[0].package_category || 'F',
          status: accRes.rows[0].status,
        }
      : {
          accountId,
          userNumber: null,
          fullName: null,
          businessName: null,
          packageCategory: null,
          status: 'not_found',
        },
    directIncomePaise: directPaise,
    levelIncomePaise: levelsPaise,
    legacyRapidMoneyPaise,
    l5TeamBusinessIncomePaise: l5TeamBvIncomePaise,
    separateRankIncomePaise: rankIncomeSeparatePaise,
    gpg41PctIncomePaise,
    grossIncomePaise,
    heldIncomePaise: heldPaise,
    taxStatus: verifiedTdsPaise > 0 ? 'applied_from_ledger' : 'pending_verified_tax_config',
    verifiedTdsPaise,
    approvedDeductionsPaise,
    adjustmentsPaise,
    // Strictly SEPARATE non-cash Product Benefit Balance
    productBenefitBalance: {
      approvedLimitPaise,
      usedPaise: usedLimitPaise,
      reservedPaise: reservedLimitPaise,
      availablePaise: Math.max(0, approvedLimitPaise - usedLimitPaise - reservedLimitPaise),
      keptSeparateFromCashIncome: true as const,
    },
    companyReserveAllocatedFromMemberPaise: safeIntPaise(resRes.rows[0]?.reserve_paise),
    tokenBalancePaise,
    walletLedgerBalancePaise,
    openWithdrawalHoldPaise,
    previouslyPaidPaise,
    finalNetPayablePaise,
    remainingPayablePaise,
    payoutStatus: CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled
      ? remainingPayablePaise > 0
        ? 'READY_FOR_REVIEW'
        : 'SETTLED'
      : 'REAL_PAYOUTS_DISABLED_INTERNAL_LEDGER_ONLY',
    gpgRenewals: gpgRes.rows,
    auditTransactionRefs: transactionRefs,
    approvalGates: CURRENT_APPROVAL_GATE_STATE,
  };
}

export async function getCompanyConsolidatedReconciliation(
  pool: Pool,
  environment: IncomeDataEnv,
  monthKey?: string
) {
  const env = normalizeEnv(environment);
  const mParams: unknown[] = monthKey ? [env, monthKey] : [env];
  const mClause = monthKey ? `AND month_key = $2` : '';

  const [baseRecon, entRes, gpgRenRes, wdrRes, taxRes] = await Promise.all([
    reconcileEnvironmentLedgers(pool, env, monthKey),
    pool.query(
      `SELECT COALESCE(SUM(ROUND(approved_limit_amount * 100)), 0)::text AS total_entitlement_paise,
              COALESCE(SUM(ROUND(used_amount * 100)), 0)::text AS used_entitlement_paise
       FROM customer_entitlements`
    ),
    pool.query(
      `SELECT renewal_type,
              COALESCE(SUM(amount_paise), 0)::text AS total_receipts_paise,
              COUNT(*)::int AS renewal_count
       FROM gpg_renewals
       WHERE environment = $1 AND payment_verified = true ${mClause}
       GROUP BY renewal_type`,
      mParams
    ),
    pool.query(
      `SELECT status, COALESCE(SUM(amount_paise), 0)::text AS total_paise, COUNT(*)::int AS cnt
       FROM withdrawal_settlement_ledger
       WHERE environment = $1 ${monthKey ? `AND to_char(created_at, 'YYYY-MM') = $2` : ''}
       GROUP BY status`,
      mParams
    ),
    pool.query(
      `SELECT COALESCE(SUM(tax_amount_paise), 0)::text AS total_tax_paise
       FROM tax_deduction_ledger
       WHERE environment = $1 ${monthKey ? `AND to_char(created_at, 'YYYY-MM') = $2` : ''}`,
      mParams
    ),
  ]);

  let totalMemberIncomePaise = 0;
  let totalGpgIncomePaise = 0;
  let totalRankObligationsPaise = 0;
  let totalL5TeamBvPaise = 0;
  let totalDirectPaise = 0;
  let totalLevelsPaise = 0;

  for (const row of baseRecon.commissionByCategory) {
    totalMemberIncomePaise += row.netPaise;
    if (row.entryType.startsWith('gpg_')) totalGpgIncomePaise += row.netPaise;
    else if (row.entryType.startsWith('rank_')) totalRankObligationsPaise += row.netPaise;
    else if (row.entryType.startsWith('l5_team_business')) totalL5TeamBvPaise += row.netPaise;
    else if (row.entryType.startsWith('direct')) totalDirectPaise += row.netPaise;
    else if (row.entryType.startsWith('level_')) totalLevelsPaise += row.netPaise;
  }

  let paidAmountPaise = 0;
  for (const r of wdrRes.rows) {
    if (r.status === 'settled') paidAmountPaise += safeIntPaise(r.total_paise);
  }
  const unpaidAmountPaise = Math.max(0, totalMemberIncomePaise - paidAmountPaise);
  const totalGpgReceiptsPaise = gpgRenRes.rows.reduce((s, r) => s + safeIntPaise(r.total_receipts_paise), 0);
  const protectedGpgMember41Pct = applyBasisPoints(
    totalGpgReceiptsPaise,
    AUTHORITATIVE_GPG_DEFAULTS.defaultRateBps
  );

  // Strict GPG ₹390 Package C funding verifier — never counts member benefits as company surplus!
  const gpgSurplusCheck = verifyCompanyGpgSurplusCoverage({
    verifiedGpgRenewalReceiptsPaise: totalGpgReceiptsPaise,
    protectedMember41PctIncomePaise: Math.max(totalGpgIncomePaise, protectedGpgMember41Pct),
    protectedMemberProductBenefitCostPaise: null, // Exact shirt+pant unit cost not yet verified in DB
    otherGpgObligationsPaise: null, // Unverified other GPG obligations
    targetShortfallToCoverPaise: 39000, // ₹390.00 per Package C (with legacy Rapid ₹20,860 + L1–L5 + Product Obligation)
  });

  const totalPackageBvPaise = baseRecon.bvSummary.netBvPaise;
  const totalProductObligationsPaise = safeIntPaise(entRes.rows[0]?.total_entitlement_paise);
  const usedProductObligationsPaise = safeIntPaise(entRes.rows[0]?.used_entitlement_paise);
  const companyReservePaise = baseRecon.companyReserve.reservePaise;
  const totalTaxesPaise = safeIntPaise(taxRes.rows[0]?.total_tax_paise);

  // Available company funding after member income, taxes, and separate product obligations
  const remainingCashBeforeProductObligationsPaise = totalPackageBvPaise - totalMemberIncomePaise - totalTaxesPaise;
  const remainingSurplusOrShortfallPaise = remainingCashBeforeProductObligationsPaise - totalProductObligationsPaise;

  const taxValidation = validateVerifiedTaxConfig({
    gstPackageBps: { F: 0, B: 0, C: 0 },
    tdsRateBps: 0,
    tdsSection: null,
    gpgTdsApplicable: null,
    effectiveDateIso: null,
    verifiedByOwner: false,
    caSignOffReference: null,
  });

  return {
    environment: env,
    monthKey: monthKey || null,
    l6Control: baseRecon.l6Control,
    totalPackageBvPaise,
    incomeBreakdownPaise: {
      direct: totalDirectPaise,
      levelsL1ToL6: totalLevelsPaise,
      l5TeamBusiness1Pct: totalL5TeamBvPaise,
      gpg41Pct: totalGpgIncomePaise,
      rankSeparate: totalRankObligationsPaise,
      totalMemberIncomePaise,
    },
    totalGpgReceiptsPaise,
    totalGpgIncomePaise,
    totalRankObligationsPaise,
    productObligationsSeparate: {
      totalApprovedPaise: totalProductObligationsPaise,
      usedPaise: usedProductObligationsPaise,
      remainingPaise: Math.max(0, totalProductObligationsPaise - usedProductObligationsPaise),
      keptSeparateFromCashIncome: true as const,
    },
    companyReservePaise,
    totalTaxesPaise,
    paidAmountPaise,
    unpaidAmountPaise,
    tokenLedgerNetPaise: baseRecon.tokenLedger.netBalancePaise,
    availableCompanyFundingCashOnlyPaise: remainingCashBeforeProductObligationsPaise,
    remainingSurplusOrShortfallAfterProductObligationsPaise: remainingSurplusOrShortfallPaise,
    gpgSurplusPackageC390Check: gpgSurplusCheck,
    taxConfigStatus: taxValidation,
    feasibility: baseRecon.feasibility,
    approvalGates: CURRENT_APPROVAL_GATE_STATE,
  };
}

