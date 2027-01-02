/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Authoritative PostgreSQL Package Rules,
 * Transactional Customer Activation, Append-Only Wallet Summary,
 * and 16-Column Gross-to-Net CSV Export Service.
 *
 * Owner-Approved Rules (Product Entitlement is SEPARATE from cash income and token balances):
 *   - C / Count:     Price/BV ₹1,01,000 | Product Entitlement ₹25,250 (25%) | Direct ₹17,910
 *   - B / Baron:     Price/BV ₹35,000   | Product Entitlement ₹8,750  (25%) | Direct ₹6,206.44
 *   - F / Franchise: Price/BV ₹7,000    | Product Entitlement ₹0            | Direct ₹0
 *
 * Safety invariants:
 *   - Never invents pending allocation splits, GPG formulas, TDS rates, or bank settlement.
 *   - Package rule updates create NEW immutable versions in `package_rule_versions`
 *     and NEVER overwrite existing `customer_entitlements`.
 *   - Customer activation requires explicit non-placeholder payment reference.
 *   - Wallet summary is strictly append-only (never updates `member_pending_income`).
 *   - CSV export neutralizes spreadsheet formula injection.
 */

import type { Pool, PoolClient } from 'pg';
import { generateId } from './crypto.ts';

export type AuthoritativePkgCode = 'C' | 'B' | 'F';

export interface ApprovedPackageRuleView {
  packageCode: AuthoritativePkgCode;
  name: string;
  version: number;
  effectiveDate: string;
  basePricePaise: number;
  gstPercentBps: number;
  gstAmountPaise: number;
  customerPaymentPaise: number;
  purchaseLimitPaise: number; // GST-exclusive Product Entitlement (separate from cash/token)
  directIncomePaise: number;
  gstConfirmationStatus: 'confirmed' | 'pending_confirmation';
  matrixEligible: boolean;
  commissionLockedUntilPremium: boolean;
  source: 'postgresql' | 'approved_default';
}

export const APPROVED_PACKAGE_DEFAULTS: Record<AuthoritativePkgCode, ApprovedPackageRuleView> = {
  C: {
    packageCode: 'C',
    name: 'Count (Package C)',
    version: 3,
    effectiveDate: '2026-12-31',
    basePricePaise: 10100000, // ₹1,01,000.00 (Purchase Limit, GST-exclusive)
    gstPercentBps: 1200, // 12% GST
    gstAmountPaise: 1212000, // ₹12,120.00 GST
    customerPaymentPaise: 11312000, // ₹1,13,120.00 Invoice Total
    purchaseLimitPaise: 10100000, // ₹1,01,000.00 Purchase Limit (separate from GST)
    directIncomePaise: 1791000, // ₹17,910.00
    gstConfirmationStatus: 'confirmed',
    matrixEligible: true,
    commissionLockedUntilPremium: false,
    source: 'approved_default',
  },
  B: {
    packageCode: 'B',
    name: 'Baron (Package B)',
    version: 3,
    effectiveDate: '2026-12-31',
    basePricePaise: 3500000, // ₹35,000.00 (Purchase Limit, GST-exclusive)
    gstPercentBps: 1200, // 12% GST
    gstAmountPaise: 420000, // ₹4,200.00 GST
    customerPaymentPaise: 3920000, // ₹39,200.00 Invoice Total
    purchaseLimitPaise: 3500000, // ₹35,000.00 Purchase Limit (separate from GST)
    directIncomePaise: 620644, // ₹6,206.44
    gstConfirmationStatus: 'confirmed',
    matrixEligible: true,
    commissionLockedUntilPremium: false,
    source: 'approved_default',
  },
  F: {
    packageCode: 'F',
    name: 'Franchise (Package F)',
    version: 3,
    effectiveDate: '2026-12-31',
    basePricePaise: 700000, // ₹7,000.00 (Purchase Limit, GST-exclusive)
    gstPercentBps: 0, // 0% GST
    gstAmountPaise: 0,
    customerPaymentPaise: 700000, // ₹7,000.00 Invoice Total
    purchaseLimitPaise: 700000, // ₹7,000.00 Purchase Limit (separate from GST)
    directIncomePaise: 0, // ₹0.00
    gstConfirmationStatus: 'confirmed',
    matrixEligible: false,
    commissionLockedUntilPremium: true,
    source: 'approved_default',
  },
};

export function computeGstPaise(basePricePaise: number, gstPercentBps: number): number {
  return Math.round((Math.max(0, basePricePaise) * Math.max(0, gstPercentBps)) / 10000);
}

export async function getEffectivePackageRules(pool: Pool): Promise<{
  source: 'postgresql' | 'approved_default' | 'mixed';
  packages: Record<AuthoritativePkgCode, ApprovedPackageRuleView>;
}> {
  const packages: Record<AuthoritativePkgCode, ApprovedPackageRuleView> = {
    C: { ...APPROVED_PACKAGE_DEFAULTS.C },
    B: { ...APPROVED_PACKAGE_DEFAULTS.B },
    F: { ...APPROVED_PACKAGE_DEFAULTS.F },
  };

  const res = await pool.query(
    `SELECT DISTINCT ON (package_code) *
     FROM package_rule_versions
     WHERE package_code IN ('C', 'B', 'F')
     ORDER BY package_code, version DESC, created_at DESC`
  );

  let pgCount = 0;
  for (const row of res.rows) {
    const code = row.package_code as AuthoritativePkgCode;
    if (code !== 'C' && code !== 'B' && code !== 'F') continue;
    const base = Number(row.base_price_paise || 0);
    const gstBps = Number(row.gst_percent_bps || 0);
    const gstAmt = computeGstPaise(base, gstBps);
    const limitPaise = Number(row.product_allocation_paise || base);
    packages[code] = {
      packageCode: code,
      name: APPROVED_PACKAGE_DEFAULTS[code].name,
      version: Number(row.version || 1),
      effectiveDate: String(row.effective_date || APPROVED_PACKAGE_DEFAULTS[code].effectiveDate),
      basePricePaise: base,
      gstPercentBps: gstBps,
      gstAmountPaise: gstAmt,
      customerPaymentPaise: base + gstAmt,
      purchaseLimitPaise: limitPaise,
      directIncomePaise: APPROVED_PACKAGE_DEFAULTS[code].directIncomePaise,
      gstConfirmationStatus:
        row.gst_confirmation_status === 'confirmed' ? 'confirmed' : 'pending_confirmation',
      matrixEligible: Boolean(row.matrix_eligible),
      commissionLockedUntilPremium: Boolean(row.commission_locked_until_premium),
      source: 'postgresql',
    };
    pgCount += 1;
  }

  const source = pgCount === 3 ? 'postgresql' : pgCount === 0 ? 'approved_default' : 'mixed';
  return { source, packages };
}

export interface SavePackageRuleInput {
  packageCode: AuthoritativePkgCode;
  basePricePaise: number;
  gstPercentBps: number;
  purchaseLimitPaise: number; // GST-exclusive
  effectiveDate: string;
  matrixEligible?: boolean;
  commissionLockedUntilPremium?: boolean;
  actorId: string;
  changeNotes?: string;
}

/**
 * Append-only versioned save into `package_rule_versions`.
 * NEVER mutates previous versions or existing `customer_entitlements`.
 */
export async function savePackageRuleVersion(pool: Pool, input: SavePackageRuleInput) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`pkg-rule::${input.packageCode}`]);

    const verRes = await client.query(
      `SELECT COALESCE(MAX(version), 0)::int AS max_ver FROM package_rule_versions WHERE package_code = $1`,
      [input.packageCode]
    );
    const nextVersion = Number(verRes.rows[0]?.max_ver || 0) + 1;
    const id = generateId('prv');
    const defaults = APPROVED_PACKAGE_DEFAULTS[input.packageCode];
    const matrixEligible = input.matrixEligible ?? defaults.matrixEligible;
    const lockedUntilPremium = input.commissionLockedUntilPremium ?? defaults.commissionLockedUntilPremium;

    const ins = await client.query(
      `INSERT INTO package_rule_versions (
         id, package_code, version, effective_date,
         base_price_paise, product_allocation_paise,
         rapid_money_paise, rapid_money_eligible,
         direct_upline_paise, matrix_pool_paise, company_profit_paise, unallocated_hold_paise,
         gst_percent_bps, gst_confirmation_status,
         matrix_eligible, commission_locked_until_premium, created_by
       ) VALUES (
         $1, $2, $3, $4,
         $5, $6,
         0, false,
         0, 0, 0, 0,
         $7, 'confirmed',
         $8, $9, $10
       )
       RETURNING *`,
      [
        id,
        input.packageCode,
        nextVersion,
        input.effectiveDate,
        input.basePricePaise,
        input.purchaseLimitPaise,
        input.gstPercentBps,
        matrixEligible,
        lockedUntilPremium,
        input.actorId,
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (
         id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
       ) VALUES ($1, 'admin', $2, 'admin', 'PACKAGE_RULE_VERSION_CREATED', 'package_rule_versions', $3, $4::jsonb, $5::jsonb)`,
      [
        generateId('aud'),
        input.actorId,
        id,
        JSON.stringify({ packageCode: input.packageCode, previousVersion: nextVersion - 1 }),
        JSON.stringify({
          packageCode: input.packageCode,
          version: nextVersion,
          basePricePaise: input.basePricePaise,
          gstPercentBps: input.gstPercentBps,
          purchaseLimitPaise: input.purchaseLimitPaise,
          effectiveDate: input.effectiveDate,
          appliesTo: 'new_customers_only',
          existingCustomerLimitsOverwritten: false,
          changeNotes: input.changeNotes || null,
        }),
      ]
    );

    await client.query('COMMIT');
    const row = ins.rows[0];
    const gstAmountPaise = computeGstPaise(input.basePricePaise, input.gstPercentBps);
    return {
      ok: true as const,
      rule: {
        id: row.id,
        packageCode: input.packageCode,
        name: defaults.name,
        version: nextVersion,
        effectiveDate: input.effectiveDate,
        basePricePaise: input.basePricePaise,
        gstPercentBps: input.gstPercentBps,
        gstAmountPaise,
        customerPaymentPaise: input.basePricePaise + gstAmountPaise,
        purchaseLimitPaise: input.purchaseLimitPaise,
        gstConfirmationStatus: 'confirmed' as const,
        matrixEligible,
        commissionLockedUntilPremium: lockedUntilPremium,
        source: 'postgresql' as const,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export interface ActivateCustomerInput {
  accountId: string;
  environment: 'production' | 'sandbox';
  paymentReference: string;
  paidAmountPaise: number;
  gstAmountPaise?: number | null;
  monthKey: string;
  sponsorAccountId?: string | null;
  treeId?: string | null;
  parentAccountId?: string | null;
  actorId: string;
}

const DISALLOWED_PAYMENT_REFS = new Set(['admin', 'test', 'na', 'n/a', 'none', 'pending', 'temp']);

/**
 * Task 1 / P008: Strict, idempotent, atomic customer activation workflow.
 * Runs all checks and writes inside a single PostgreSQL transaction:
 *   1. Validate non-placeholder payment reference, exact package amount + GST.
 *   2. Reject duplicate activation safely (409 ALREADY_ACTIVATED).
 *   3. Validate sponsor and matrix placement parent/slot/depth constraints.
 *   4. Activate customer account payment verification.
 *   5. Create GST-exclusive customer entitlement (preserving any historical limit).
 *   6. Create package purchase allocation.
 *   7. Create matrix placement (when treeId supplied and package is matrix-eligible).
 *   8. Post eligible GST-exclusive BV to bv_ledger.
 *   9. Write audit log and COMMIT (full ROLLBACK on any failure).
 */
export async function activateCustomerTransactionally(pool: Pool, input: ActivateCustomerInput) {
  const cleanRef = String(input.paymentReference || '').trim();
  if (cleanRef.length < 4 || DISALLOWED_PAYMENT_REFS.has(cleanRef.toLowerCase())) {
    return {
      ok: false as const,
      status: 400 as const,
      code: 'INVALID_PAYMENT_REFERENCE' as const,
      error: 'A genuine bank/UTR/receipt payment reference is required before activation (placeholder values rejected).',
    };
  }
  if (!Number.isInteger(input.paidAmountPaise) || input.paidAmountPaise <= 0) {
    return {
      ok: false as const,
      status: 400 as const,
      code: 'INVALID_PAYMENT_AMOUNT' as const,
      error: 'Verified paidAmountPaise must be a positive integer in paise.',
    };
  }

  const effectiveRules = await getEffectivePackageRules(pool);
  const client: PoolClient = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`activate::${input.environment}::${input.accountId}`]);

    const accRes = await client.query(`SELECT * FROM accounts WHERE id = $1 FOR UPDATE`, [input.accountId]);
    const acc = accRes.rows[0];
    if (!acc) {
      await client.query('ROLLBACK');
      return { ok: false as const, status: 404 as const, code: 'ACCOUNT_NOT_FOUND' as const, error: 'Customer account not found.' };
    }
    if (acc.role !== 'customer') {
      await client.query('ROLLBACK');
      return { ok: false as const, status: 400 as const, code: 'NOT_CUSTOMER' as const, error: 'Only customer accounts can be activated via this workflow.' };
    }

    const pkgCode: AuthoritativePkgCode =
      acc.package_category === 'C' || acc.package_category === 'B' ? acc.package_category : 'F';
    const rule = effectiveRules.packages[pkgCode];
    const expectedPaymentPaise = rule.basePricePaise + rule.gstAmountPaise;
    if (input.paidAmountPaise !== expectedPaymentPaise) {
      await client.query('ROLLBACK');
      return {
        ok: false as const,
        status: 400 as const,
        code: 'PAYMENT_AMOUNT_MISMATCH' as const,
        error: `Verified payment amount mismatch for Package ${pkgCode}: expected ${expectedPaymentPaise} paise (base ${rule.basePricePaise} + GST ${rule.gstAmountPaise}), received ${input.paidAmountPaise} paise.`,
      };
    }
    if (
      input.gstAmountPaise !== undefined &&
      input.gstAmountPaise !== null &&
      input.gstAmountPaise !== rule.gstAmountPaise
    ) {
      await client.query('ROLLBACK');
      return {
        ok: false as const,
        status: 400 as const,
        code: 'GST_AMOUNT_MISMATCH' as const,
        error: `GST amount mismatch for Package ${pkgCode}: expected ${rule.gstAmountPaise} paise, received ${input.gstAmountPaise} paise.`,
      };
    }

    const idempotencyKey = `cust-activate::${input.environment}::${acc.id}::${pkgCode}`;

    // Reject duplicate activation safely (never double-create entitlement/allocation/placement/BV).
    const dupAllocRes = await client.query(
      `SELECT id, allocation_number, payment_reference FROM package_purchase_allocations
       WHERE idempotency_key = $1 LIMIT 1`,
      [idempotencyKey]
    );
    if (dupAllocRes.rows[0]) {
      await client.query('ROLLBACK');
      return {
        ok: false as const,
        status: 409 as const,
        code: 'ALREADY_ACTIVATED' as const,
        error: `Customer ${acc.user_number} is already activated for Package ${pkgCode} (allocation ${dupAllocRes.rows[0].allocation_number}).`,
      };
    }

    // Validate sponsor (strictly separate from placement parent).
    let validatedSponsorId: string | null = null;
    if (input.sponsorAccountId) {
      if (input.sponsorAccountId === acc.id) {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 400 as const, code: 'INVALID_SPONSOR' as const, error: 'Customer cannot sponsor themselves.' };
      }
      const spRes = await client.query(
        `SELECT id, is_archived FROM accounts WHERE id = $1 LIMIT 1`,
        [input.sponsorAccountId]
      );
      if (!spRes.rows[0] || spRes.rows[0].is_archived) {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 400 as const, code: 'INVALID_SPONSOR' as const, error: 'Sponsor account does not exist or is archived.' };
      }
      validatedSponsorId = String(spRes.rows[0].id);
    }

    // Validate matrix tree & parent placement constraints before mutating any record.
    let placementPlan: {
      treeId: string;
      parentAccountId: string | null;
      positionIndex: number;
      depth: number;
      branchPath: string;
    } | null = null;
    let matrixPlacementSkippedReason: string | null = null;
    if (input.treeId) {
      const treeRes = await client.query(
        `SELECT id, positions_per_parent, max_depth, is_active FROM matrix_trees
         WHERE id = $1 AND environment = $2 LIMIT 1`,
        [input.treeId, input.environment]
      );
      const tree = treeRes.rows[0];
      if (!tree || tree.is_active === false) {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 404 as const, code: 'TREE_NOT_FOUND' as const, error: `Active matrix tree "${input.treeId}" not found in ${input.environment}.` };
      }
      if (!rule.matrixEligible) {
        matrixPlacementSkippedReason = `Package ${pkgCode} is not matrix-eligible until upgraded.`;
      } else {
        const dupPlaceRes = await client.query(
          `SELECT id FROM matrix_placements WHERE tree_id = $1 AND account_id = $2 LIMIT 1`,
          [input.treeId, acc.id]
        );
        if (dupPlaceRes.rows[0]) {
          await client.query('ROLLBACK');
          return { ok: false as const, status: 409 as const, code: 'ALREADY_PLACED' as const, error: `Customer ${acc.user_number} already has a placement in tree "${input.treeId}".` };
        }
        const width = Number(tree.positions_per_parent || 4);
        const maxDepth = Number(tree.max_depth || 6);
        if (input.parentAccountId) {
          if (input.parentAccountId === acc.id) {
            await client.query('ROLLBACK');
            return { ok: false as const, status: 400 as const, code: 'MATRIX_PARENT_INVALID' as const, error: 'Customer cannot be placed under themselves.' };
          }
          const parentPlaceRes = await client.query(
            `SELECT account_id, depth, branch_path FROM matrix_placements
             WHERE tree_id = $1 AND account_id = $2 AND environment = $3 LIMIT 1 FOR UPDATE`,
            [input.treeId, input.parentAccountId, input.environment]
          );
          const parentPlace = parentPlaceRes.rows[0];
          if (!parentPlace) {
            await client.query('ROLLBACK');
            return { ok: false as const, status: 400 as const, code: 'MATRIX_PARENT_INVALID' as const, error: 'Matrix placement parent is not placed in the target tree.' };
          }
          const nextDepth = Number(parentPlace.depth || 0) + 1;
          if (nextDepth > maxDepth) {
            await client.query('ROLLBACK');
            return { ok: false as const, status: 400 as const, code: 'MATRIX_DEPTH_EXCEEDED' as const, error: `Placement depth L${nextDepth} exceeds matrix max depth L${maxDepth}.` };
          }
          const childRes = await client.query(
            `SELECT COALESCE(array_agg(position_index), '{}') AS used_positions
             FROM matrix_placements
             WHERE tree_id = $1 AND parent_account_id = $2 AND environment = $3`,
            [input.treeId, input.parentAccountId, input.environment]
          );
          const used = new Set<number>(
            Array.isArray(childRes.rows[0]?.used_positions)
              ? childRes.rows[0].used_positions.map((x: unknown) => Number(x))
              : []
          );
          let slot = 0;
          for (let i = 1; i <= width; i += 1) {
            if (!used.has(i)) {
              slot = i;
              break;
            }
          }
          if (slot === 0) {
            await client.query('ROLLBACK');
            return { ok: false as const, status: 400 as const, code: 'MATRIX_SLOT_FULL' as const, error: `Matrix parent already has all ${width} child positions occupied.` };
          }
          const parentPath = String(parentPlace.branch_path || parentPlace.account_id);
          placementPlan = {
            treeId: input.treeId,
            parentAccountId: input.parentAccountId,
            positionIndex: slot,
            depth: nextDepth,
            branchPath: `${parentPath}/${acc.user_number}`,
          };
        } else {
          placementPlan = {
            treeId: input.treeId,
            parentAccountId: null,
            positionIndex: 1,
            depth: 0,
            branchPath: String(acc.user_number || acc.id),
          };
        }
      }
    }

    const limitInr = rule.purchaseLimitPaise / 100;

    // 1. Update verified payment reference on account.
    await client.query(
      `UPDATE accounts
       SET payment_verified = true,
           payment_verified_at = COALESCE(payment_verified_at, now()),
           payment_verified_by = COALESCE(payment_verified_by, $2),
           payment_reference = $3,
           updated_at = now()
       WHERE id = $1`,
      [acc.id, input.actorId, cleanRef]
    );

    // 2. Preserve existing historical customer entitlement if present; otherwise create GST-exclusive limit.
    const entCheck = await client.query(
      `SELECT * FROM customer_entitlements WHERE account_id = $1 AND package_category = $2 FOR UPDATE`,
      [acc.id, pkgCode]
    );
    let entitlement = entCheck.rows[0] || null;
    let entitlementCreated = false;
    if (!entitlement) {
      // Uses live PostgreSQL schema columns (approved_limit_amount, max_total_quantity, currency_code).
      const entIns = await client.query(
        `INSERT INTO customer_entitlements (
           id, account_id, package_category, currency_code,
           approved_limit_amount, used_amount, reserved_amount,
           max_total_quantity, used_quantity, reserved_quantity, version
         ) VALUES ($1, $2, $3, 'INR', $4, 0, 0, NULL, 0, 0, 1)
         RETURNING *`,
        [generateId('ent'), acc.id, pkgCode, limitInr]
      );
      entitlement = entIns.rows[0];
      entitlementCreated = true;
    }

    // 3. Create package purchase allocation record.
    const allocId = generateId('ppa');
    const allocNum = `PPA-${input.environment === 'sandbox' ? 'SBX' : 'PRD'}-${input.monthKey.replace('-', '')}-${String(acc.user_number).slice(-6)}`;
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
         $14, 0, 0,
         0, 0, 0,
         $15, true, $16, 'paid', $17,
         $18::jsonb, $19
       )
       RETURNING *`,
      [
        allocId,
        allocNum,
        idempotencyKey,
        input.environment,
        acc.id,
        validatedSponsorId,
        placementPlan?.parentAccountId || null,
        placementPlan?.treeId || input.treeId || null,
        pkgCode,
        rule.basePricePaise,
        rule.gstPercentBps,
        rule.gstAmountPaise,
        expectedPaymentPaise,
        rule.purchaseLimitPaise,
        rule.basePricePaise, // Eligible BV = GST-exclusive base amount
        cleanRef,
        input.monthKey,
        JSON.stringify(['PENDING_OWNER_DECISION_B: Allocation split awaiting Owner approval']),
        input.actorId,
      ]
    );
    const allocation = allocIns.rows[0] || { id: allocId, allocation_number: allocNum };

    // 4. Create matrix placement atomically when treeId supplied and package is matrix-eligible.
    let matrixPlacementId: string | null = null;
    if (placementPlan) {
      const mpId = generateId('mp');
      const mpIns = await client.query(
        `INSERT INTO matrix_placements (
           id, tree_id, account_id, parent_account_id, sponsor_account_id,
           position_index, depth, branch_path, is_eligible, environment, placed_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, $9, $10)
         RETURNING id`,
        [
          mpId,
          placementPlan.treeId,
          acc.id,
          placementPlan.parentAccountId,
          validatedSponsorId,
          placementPlan.positionIndex,
          placementPlan.depth,
          placementPlan.branchPath,
          input.environment,
          input.actorId,
        ]
      );
      matrixPlacementId = String(mpIns.rows[0]?.id || mpId);
    }

    // 5. Post eligible GST-exclusive BV to bv_ledger (idempotent, never double-posts against existing activation BV).
    const existingBvRes = await client.query(
      `SELECT id FROM bv_ledger
       WHERE environment = $1 AND account_id = $2
         AND bv_type = 'package_activation'
         AND reversal_of_id IS NULL
         AND amount_paise = $3
       LIMIT 1`,
      [input.environment, acc.id, rule.basePricePaise]
    );
    let bvPosted = false;
    if (existingBvRes.rows.length === 0) {
      const bvIdem = `bv::activation::${input.environment}::${acc.id}::${pkgCode}`;
      const bvIns = await client.query(
        `INSERT INTO bv_ledger (
           id, tx_ref, environment, month_key, account_id, source_allocation_id,
           bv_type, amount_paise, status, idempotency_key, actor_id, notes
         ) VALUES ($1, $2, $3, $4, $5, $6, 'package_activation', $7, 'posted', $8, $9, $10)
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id`,
        [
          generateId('bvl'),
          `BV-${allocNumSafe(allocation.allocation_number)}`,
          input.environment,
          input.monthKey,
          acc.id,
          allocation.id,
          rule.basePricePaise,
          bvIdem,
          input.actorId,
          `Package ${pkgCode} activation BV (Product Entitlement ${rule.purchaseLimitPaise / 100} INR tracked separately; subsequent entitlement redemptions must not double-post this BV).`,
        ]
      );
      bvPosted = Boolean(bvIns.rows[0]);
    }

    // 6. Write immutable audit log entry.
    await client.query(
      `INSERT INTO audit_logs (
         id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
       ) VALUES ($1, 'admin', $2, 'admin', 'CUSTOMER_ACTIVATED_TRANSACTIONALLY', 'accounts', $3, $4::jsonb, $5::jsonb)`,
      [
        generateId('aud'),
        input.actorId,
        acc.id,
        JSON.stringify({ userNumber: acc.user_number, previousPaymentRef: acc.payment_reference || null }),
        JSON.stringify({
          environment: input.environment,
          packageCode: pkgCode,
          paymentReference: cleanRef,
          basePricePaise: rule.basePricePaise,
          gstAmountPaise: rule.gstAmountPaise,
          paidAmountPaise: expectedPaymentPaise,
          entitlementCreated,
          entitlementPreserved: !entitlementCreated,
          purchaseLimitExclGstPaise: rule.purchaseLimitPaise,
          allocationId: allocation.id,
          sponsorAccountId: validatedSponsorId,
          matrixPlacementId,
          matrixPlacementSkippedReason,
          bvPosted,
          eligibleBvPaise: rule.basePricePaise,
        }),
      ]
    );

    await client.query('COMMIT');
    return {
      ok: true as const,
      status: 200 as const,
      data: {
        accountId: acc.id,
        userNumber: acc.user_number,
        packageCode: pkgCode,
        basePricePaise: rule.basePricePaise,
        gstAmountPaise: rule.gstAmountPaise,
        paidAmountPaise: expectedPaymentPaise,
        purchaseLimitExclGstPaise: rule.purchaseLimitPaise,
        entitlementCreated,
        entitlementPreserved: !entitlementCreated,
        allocationId: allocation.id,
        sponsorAccountId: validatedSponsorId,
        matrixPlacementId,
        matrixPlacementSkippedReason,
        bvPosted,
        eligibleBvPaise: rule.basePricePaise,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function allocNumSafe(raw: unknown): string {
  return String(raw || 'ACT').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
}

/**
 * P013: Append-only member wallet lifecycle summary.
 * Never updates `member_pending_income`; derives approved status via linked `member_approved_income`.
 */
export async function getMemberWalletSummary(
  pool: Pool,
  environment: 'production' | 'sandbox',
  accountId: string
) {
  const [pendRes, appRes, wlBalRes, wlAggRes, settledRes, holdRes, tokRes] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(p.net_amount_paise), 0)::text AS pending_unapproved_paise,
              COALESCE(SUM(CASE WHEN a.id IS NOT NULL THEN p.net_amount_paise ELSE 0 END), 0)::text AS pending_approved_paise
       FROM member_pending_income p
       LEFT JOIN member_approved_income a ON a.pending_income_id = p.id
       WHERE p.environment = $1 AND p.account_id = $2`,
      [environment, accountId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount_paise), 0)::text AS total_approved_paise
       FROM member_approved_income
       WHERE environment = $1 AND account_id = $2`,
      [environment, accountId]
    ),
    pool.query(
      `SELECT balance_after_paise::text AS balance_after_paise
       FROM wallet_ledger
       WHERE environment = $1 AND account_id = $2
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [environment, accountId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(CASE WHEN entry_direction = 'credit' THEN amount_paise ELSE 0 END), 0)::text AS total_credited_paise,
              COALESCE(SUM(CASE WHEN entry_direction = 'debit' THEN amount_paise ELSE 0 END), 0)::text AS total_debited_paise
       FROM wallet_ledger
       WHERE environment = $1 AND account_id = $2`,
      [environment, accountId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount_paise), 0)::text AS total_paid_paise
       FROM withdrawal_settlement_ledger
       WHERE environment = $1 AND account_id = $2 AND status = 'settled'`,
      [environment, accountId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(r.amount_paise), 0)::text AS held_paise
       FROM withdrawal_settlement_ledger r
       WHERE r.environment = $1 AND r.account_id = $2 AND r.status = 'requested'
         AND NOT EXISTS (
           SELECT 1 FROM withdrawal_settlement_ledger c
           WHERE c.reversal_of_id = r.id AND c.status IN ('rejected', 'settled')
         )`,
      [environment, accountId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(token_delta_paise), 0)::text AS token_balance_paise
       FROM token_balance_ledger
       WHERE environment = $1 AND account_id = $2`,
      [environment, accountId]
    ),
  ]);

  const pendingTotal = Number(pendRes.rows[0]?.pending_unapproved_paise || 0);
  const approvedFromPending = Number(pendRes.rows[0]?.pending_approved_paise || 0);
  const unapprovedPendingPaise = Math.max(0, pendingTotal - approvedFromPending);
  const totalApprovedPaise = Number(appRes.rows[0]?.total_approved_paise || 0);
  const totalCreditedPaise = Number(wlAggRes.rows[0]?.total_credited_paise || 0);
  const totalDebitedPaise = Number(wlAggRes.rows[0]?.total_debited_paise || 0);
  const walletLedgerBalancePaise = Number(wlBalRes.rows[0]?.balance_after_paise || 0);
  const tokenLedgerBalancePaise = Number(tokRes.rows[0]?.token_balance_paise || 0);
  // Authoritative unified available balance = wallet_ledger + token_balance_ledger (distinct source tables; zero overlap because token credits write strictly to token_balance_ledger).
  const availableBalancePaise = walletLedgerBalancePaise + Math.max(0, tokenLedgerBalancePaise);
  const totalPaidPaise = Number(settledRes.rows[0]?.total_paid_paise || 0);
  const pendingWithdrawalHoldPaise = Number(holdRes.rows[0]?.held_paise || 0);
  const withdrawableBalancePaise = Math.max(0, availableBalancePaise - pendingWithdrawalHoldPaise);

  return {
    environment,
    accountId,
    currency: 'INR' as const,
    unapprovedPendingPaise,
    totalApprovedPaise,
    totalCreditedPaise,
    totalDebitedPaise,
    walletLedgerBalancePaise,
    tokenLedgerBalancePaise,
    availableBalancePaise,
    pendingWithdrawalHoldPaise,
    withdrawableBalancePaise,
    totalPaidPaise,
    remainingPayablePaise: Math.max(0, totalApprovedPaise - totalPaidPaise),
    reconciled: totalCreditedPaise - totalDebitedPaise === availableBalancePaise,
  };
}

export async function getWalletTransactions(
  pool: Pool,
  environment: 'production' | 'sandbox',
  accountId: string,
  limit = 100
) {
  const safeLimit = Math.min(200, Math.max(1, Math.trunc(limit)));
  const res = await pool.query(
    `SELECT id, tx_ref, environment, account_id, approved_income_id, calculation_batch_id,
            entry_direction, amount_paise::text AS amount_paise,
            balance_after_paise::text AS balance_after_paise,
            status, actor_id, reason, created_at
     FROM wallet_ledger
     WHERE environment = $1 AND account_id = $2
     ORDER BY created_at DESC, id DESC
     LIMIT $3`,
    [environment, accountId, safeLimit]
  );
  return res.rows;
}

export async function getMemberPendingIncomeRows(
  pool: Pool,
  environment: 'production' | 'sandbox',
  accountId: string,
  limit = 100
) {
  const safeLimit = Math.min(200, Math.max(1, Math.trunc(limit)));
  const res = await pool.query(
    `SELECT p.id, p.tx_ref, p.environment, p.month_key, p.account_id, p.calculation_batch_id,
            p.income_type,
            p.gross_amount_paise::text AS gross_amount_paise,
            p.senior_override_deducted_paise::text AS senior_override_deducted_paise,
            p.tax_deducted_paise::text AS tax_deducted_paise,
            p.net_amount_paise::text AS net_amount_paise,
            CASE WHEN a.id IS NOT NULL THEN 'approved' ELSE 'pending' END AS lifecycle_status,
            a.id AS linked_approved_income_id,
            p.created_at
     FROM member_pending_income p
     LEFT JOIN member_approved_income a ON a.pending_income_id = p.id
     WHERE p.environment = $1 AND p.account_id = $2
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT $3`,
    [environment, accountId, safeLimit]
  );
  return res.rows;
}

export async function getMemberApprovedIncomeRows(
  pool: Pool,
  environment: 'production' | 'sandbox',
  accountId: string,
  limit = 100
) {
  const safeLimit = Math.min(200, Math.max(1, Math.trunc(limit)));
  const res = await pool.query(
    `SELECT id, tx_ref, environment, month_key, account_id, pending_income_id,
            calculation_batch_id, amount_paise::text AS amount_paise,
            status, approved_by, created_at
     FROM member_approved_income
     WHERE environment = $1 AND account_id = $2
     ORDER BY created_at DESC, id DESC
     LIMIT $3`,
    [environment, accountId, safeLimit]
  );
  return res.rows;
}

/**
 * Append-only withdrawal request (never mutates historical rows or debits wallet before settlement).
 */
export async function createWithdrawalRequest(
  pool: Pool,
  input: {
    environment: 'production' | 'sandbox';
    accountId: string;
    amountPaise: number;
    paymentMethod: string;
    idempotencyKey: string;
    notes?: string | null;
    actorId: string;
  }
) {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    return { ok: false as const, status: 400 as const, code: 'INVALID_AMOUNT' as const, error: 'Withdrawal amount must be a positive integer in paise.' };
  }
  const cleanKey = String(input.idempotencyKey || '').trim();
  if (cleanKey.length < 4) {
    return { ok: false as const, status: 400 as const, code: 'MISSING_IDEMPOTENCY_KEY' as const, error: 'A valid idempotencyKey is required for withdrawal requests.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`wreq::${input.environment}::${input.accountId}`]);

    const scopedKey = `wreq::${input.environment}::${input.accountId}::${cleanKey}`;
    const existingRes = await client.query(
      `SELECT * FROM withdrawal_settlement_ledger WHERE idempotency_key = $1 LIMIT 1`,
      [scopedKey]
    );
    if (existingRes.rows[0]) {
      await client.query('COMMIT');
      return { ok: true as const, status: 200 as const, idempotentReplay: true, request: existingRes.rows[0] };
    }

    const balRes = await client.query(
      `SELECT balance_after_paise::text AS balance_after_paise
       FROM wallet_ledger
       WHERE environment = $1 AND account_id = $2
       ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`,
      [input.environment, input.accountId]
    );
    const walletBalancePaise = BigInt(balRes.rows[0]?.balance_after_paise || 0);
    const tokBalRes = await client.query(
      `SELECT COALESCE(SUM(token_delta_paise), 0)::text AS token_balance_paise
       FROM token_balance_ledger
       WHERE environment = $1 AND account_id = $2`,
      [input.environment, input.accountId]
    );
    const tokenBalancePaiseRaw = BigInt(tokBalRes.rows[0]?.token_balance_paise || 0);
    const tokenBalancePaise = tokenBalancePaiseRaw > BigInt(0) ? tokenBalancePaiseRaw : BigInt(0);
    const availablePaise = walletBalancePaise + tokenBalancePaise;

    const holdRes = await client.query(
      `SELECT COALESCE(SUM(r.amount_paise), 0)::text AS held_paise
       FROM withdrawal_settlement_ledger r
       WHERE r.environment = $1 AND r.account_id = $2 AND r.status = 'requested'
         AND NOT EXISTS (
           SELECT 1 FROM withdrawal_settlement_ledger c
           WHERE c.reversal_of_id = r.id AND c.status IN ('rejected', 'settled')
         )`,
      [input.environment, input.accountId]
    );
    const heldPaise = BigInt(holdRes.rows[0]?.held_paise || 0);
    const withdrawablePaise = availablePaise > heldPaise ? availablePaise - heldPaise : BigInt(0);
    const requestedPaise = BigInt(input.amountPaise);
    if (requestedPaise > withdrawablePaise) {
      await client.query('ROLLBACK');
      return {
        ok: false as const,
        status: 400 as const,
        code: 'INSUFFICIENT_WITHDRAWABLE_BALANCE' as const,
        error: `Requested amount (${input.amountPaise} paise) exceeds withdrawable wallet balance (${withdrawablePaise.toString()} paise after pending holds).`,
      };
    }

    const reqId = generateId('wdr');
    const reqRef = `WDR-${reqId.slice(-8).toUpperCase()}`;
    const ins = await client.query(
      `INSERT INTO withdrawal_settlement_ledger (
         id, tx_ref, environment, account_id, wallet_ledger_id, calculation_batch_id,
         amount_paise, payment_method, payment_reference, status, idempotency_key,
         reversal_of_id, paid_by, notes
       ) VALUES ($1, $2, $3, $4, NULL, NULL, $5, $6, $7, 'requested', $8, NULL, $9, $10)
       RETURNING *`,
      [
        reqId,
        reqRef,
        input.environment,
        input.accountId,
        requestedPaise.toString(),
        input.paymentMethod,
        `REQ-${reqId.slice(-10).toUpperCase()}`,
        scopedKey,
        input.actorId,
        input.notes || null,
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (
         id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
       ) VALUES ($1, 'customer', $2, 'customer', 'WITHDRAWAL_REQUEST_CREATED', 'withdrawal_settlement_ledger', $3, $4::jsonb, $5::jsonb)`,
      [
        generateId('aud'),
        input.actorId,
        reqId,
        JSON.stringify({ availablePaise: availablePaise.toString(), heldPaise: heldPaise.toString() }),
        JSON.stringify({
          environment: input.environment,
          amountPaise: requestedPaise.toString(),
          paymentMethod: input.paymentMethod,
          status: 'requested',
        }),
      ]
    );

    await client.query('COMMIT');
    return { ok: true as const, status: 201 as const, idempotentReplay: false, request: ins.rows[0] };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function listWithdrawalsAndSettlements(
  pool: Pool,
  environment: 'production' | 'sandbox',
  opts?: { accountId?: string; limit?: number }
) {
  const safeLimit = Math.min(200, Math.max(1, Math.trunc(opts?.limit ?? 100)));
  const params: unknown[] = [environment];
  let accountFilter = '';
  if (opts?.accountId) {
    params.push(opts.accountId);
    accountFilter = ` AND w.account_id = $${params.length}`;
  }
  params.push(safeLimit);
  const res = await pool.query(
    `SELECT w.id, w.tx_ref, w.environment, w.account_id, w.wallet_ledger_id,
            w.calculation_batch_id, w.amount_paise::text AS amount_paise,
            w.payment_method, w.payment_reference, w.status, w.reversal_of_id,
            w.paid_by, w.notes, w.created_at,
            (SELECT c.status FROM withdrawal_settlement_ledger c
             WHERE c.reversal_of_id = w.id
             ORDER BY c.created_at DESC, c.id DESC LIMIT 1) AS latest_lifecycle_status
     FROM withdrawal_settlement_ledger w
     WHERE w.environment = $1${accountFilter}
     ORDER BY w.created_at DESC, w.id DESC
     LIMIT $${params.length}`,
    params
  );
  return res.rows.map((r) => ({
    ...r,
    effective_status: r.latest_lifecycle_status || r.status,
  }));
}

/**
 * Append-only Admin withdrawal review (approve/reject).
 * Does NOT debit wallet or execute real payout; final settlement stays behind owner payout gate.
 */
export async function reviewWithdrawalRequest(
  pool: Pool,
  input: {
    requestId: string;
    decision: 'approve' | 'reject';
    actorId: string;
    notes?: string | null;
  }
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const reqRes = await client.query(
      `SELECT * FROM withdrawal_settlement_ledger WHERE id = $1 LIMIT 1 FOR UPDATE`,
      [input.requestId]
    );
    const baseReq = reqRes.rows[0];
    if (!baseReq) {
      await client.query('ROLLBACK');
      return { ok: false as const, status: 404 as const, code: 'NOT_FOUND' as const, error: 'Withdrawal request not found.' };
    }
    if (baseReq.status !== 'requested') {
      await client.query('ROLLBACK');
      return { ok: false as const, status: 409 as const, code: 'NOT_A_REQUEST' as const, error: `Entry in "${baseReq.status}" status cannot be reviewed as a pending request.` };
    }
    const existingDecisionRes = await client.query(
      `SELECT id, status FROM withdrawal_settlement_ledger WHERE reversal_of_id = $1 LIMIT 1`,
      [baseReq.id]
    );
    if (existingDecisionRes.rows[0]) {
      await client.query('ROLLBACK');
      return {
        ok: false as const,
        status: 409 as const,
        code: 'ALREADY_REVIEWED' as const,
        error: `Withdrawal request already reviewed (${existingDecisionRes.rows[0].status}).`,
      };
    }

    const nextStatus = input.decision === 'approve' ? 'approved' : 'rejected';
    const decisionId = generateId('wdr');
    const decisionKey = `wrev::${baseReq.id}::${nextStatus}`;
    const ins = await client.query(
      `INSERT INTO withdrawal_settlement_ledger (
         id, tx_ref, environment, account_id, wallet_ledger_id, calculation_batch_id,
         amount_paise, payment_method, payment_reference, status, idempotency_key,
         reversal_of_id, paid_by, notes
       ) VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        decisionId,
        `WRV-${decisionId.slice(-8).toUpperCase()}`,
        baseReq.environment,
        baseReq.account_id,
        baseReq.calculation_batch_id || null,
        String(baseReq.amount_paise),
        baseReq.payment_method,
        baseReq.payment_reference,
        nextStatus,
        decisionKey,
        baseReq.id,
        input.actorId,
        input.notes || null,
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (
         id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
       ) VALUES ($1, 'admin', $2, 'admin', 'WITHDRAWAL_REVIEWED', 'withdrawal_settlement_ledger', $3, $4::jsonb, $5::jsonb)`,
      [
        generateId('aud'),
        input.actorId,
        baseReq.id,
        JSON.stringify({ previousStatus: 'requested' }),
        JSON.stringify({
          decisionId,
          status: nextStatus,
          payoutExecuted: false,
          notes: input.notes || null,
        }),
      ]
    );

    await client.query('COMMIT');
    return { ok: true as const, status: 200 as const, decision: ins.rows[0] };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * P017: Neutralize CSV formula injection (Excel/Sheets safe) and double-quote cells.
 */
export function csvEscapeCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const trimmedStart = raw.replace(/^\s+/, '');
  const safe =
    trimmedStart.startsWith('=') ||
    trimmedStart.startsWith('+') ||
    trimmedStart.startsWith('-') ||
    trimmedStart.startsWith('@') ||
    trimmedStart.startsWith('\t') ||
    trimmedStart.startsWith('\r')
      ? `'${raw}`
      : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const INCOME_EXPORT_CSV_HEADERS = [
  'Member ID',
  'Package',
  'Team',
  'Generation',
  'Income Type',
  'GPG Status',
  'Matrix Commission (INR)',
  'Gross Amount (INR)',
  'Reserve (INR)',
  'Shortfall (INR)',
  'Pending (INR)',
  'TDS (INR)',
  'Net Income (INR)',
  'Approved (INR)',
  'Paid (INR)',
  'Remaining Payable (INR)',
] as const;

function paiseToInrStr(paise: unknown): string {
  const n = Number(paise || 0);
  return (n / 100).toFixed(2);
}

/**
 * P017: PostgreSQL-backed 16-column Gross-to-Net Income CSV export (INR / GST).
 */
export async function buildIncomeExportCsv(
  pool: Pool,
  environment: 'production' | 'sandbox',
  monthKey?: string
): Promise<{
  headers: readonly string[];
  rowCount: number;
  csv: string;
  schemaStatus: 'PROPOSED_PENDING_OWNER_APPROVAL';
}> {
  const params: unknown[] = [environment];
  let monthFilter = '';
  if (monthKey) {
    params.push(monthKey);
    monthFilter = ` AND c.month_key = $2`;
  }

  // Anti-fan-out CTE: member-month Approved & member Paid/Remaining appear only on row #1
  // so summing CSV columns reconciles 1:1 with authoritative PostgreSQL ledgers.
  const res = await pool.query(
    `WITH ranked_entries AS (
       SELECT c.id,
              c.recipient_account_id,
              c.month_key,
              c.tree_id,
              c.matrix_level,
              c.entry_type,
              c.visibility_status,
              c.gross_paise,
              c.tds_paise,
              c.net_paise,
              c.created_at,
              ROW_NUMBER() OVER (
                PARTITION BY c.recipient_account_id, c.month_key
                ORDER BY c.created_at ASC, c.id ASC
              ) AS rn_month,
              ROW_NUMBER() OVER (
                PARTITION BY c.recipient_account_id
                ORDER BY c.created_at ASC, c.id ASC
              ) AS rn_member
       FROM commission_ledger_entries c
       WHERE c.environment = $1${monthFilter}
     )
     SELECT a.user_number,
            a.package_category,
            COALESCE(t.tree_name, '') AS team_name,
            COALESCE(r.matrix_level::text, '') AS generation,
            r.entry_type,
            COALESCE(gpg.is_qualified::text, 'unknown') AS gpg_status,
            CASE WHEN r.entry_type = 'matrix_level' THEN r.gross_paise ELSE 0 END AS matrix_comm_paise,
            r.gross_paise,
            CASE WHEN r.entry_type = 'unallocated_reserve' THEN r.gross_paise ELSE 0 END AS reserve_paise,
            NULL::text AS shortfall_paise,
            CASE WHEN r.visibility_status = 'PENDING' THEN r.net_paise ELSE 0 END AS pending_paise,
            r.tds_paise,
            r.net_paise,
            CASE WHEN r.rn_month = 1 THEN COALESCE(mai.approved_paise, 0) ELSE 0 END AS approved_paise,
            CASE WHEN r.rn_member = 1 THEN COALESCE(wsl.paid_paise, 0) ELSE 0 END AS paid_paise,
            CASE WHEN r.rn_member = 1 THEN COALESCE(mai_all.total_approved_paise, 0) ELSE 0 END AS member_total_approved_paise
     FROM ranked_entries r
     LEFT JOIN accounts a ON a.id = r.recipient_account_id
     LEFT JOIN matrix_trees t ON t.id = r.tree_id
     LEFT JOIN monthly_gpg_evaluations gpg
       ON gpg.account_id = r.recipient_account_id
       AND gpg.month_key = r.month_key
       AND gpg.environment = $1
     LEFT JOIN (
       SELECT account_id, month_key, SUM(amount_paise) AS approved_paise
       FROM member_approved_income
       WHERE environment = $1
       GROUP BY account_id, month_key
     ) mai ON mai.account_id = r.recipient_account_id AND mai.month_key = r.month_key
     LEFT JOIN (
       SELECT account_id, SUM(amount_paise) AS total_approved_paise
       FROM member_approved_income
       WHERE environment = $1
       GROUP BY account_id
     ) mai_all ON mai_all.account_id = r.recipient_account_id
     LEFT JOIN (
       SELECT account_id, SUM(amount_paise) AS paid_paise
       FROM withdrawal_settlement_ledger
       WHERE environment = $1 AND status = 'settled'
       GROUP BY account_id
     ) wsl ON wsl.account_id = r.recipient_account_id
     ORDER BY r.created_at ASC, r.id ASC`,
    params
  );

  const lines: string[] = [INCOME_EXPORT_CSV_HEADERS.map(csvEscapeCell).join(',')];
  for (const r of res.rows) {
    const approved = Number(r.approved_paise || 0);
    const paid = Number(r.paid_paise || 0);
    const memberTotalApproved = Number(r.member_total_approved_paise || approved);
    const remaining = Math.max(0, memberTotalApproved - paid);
    const shortfallCell =
      r.shortfall_paise === null || r.shortfall_paise === undefined
        ? 'PENDING_OWNER_DECISION_B'
        : paiseToInrStr(r.shortfall_paise);
    lines.push(
      [
        r.user_number || 'COMPANY_RESERVE',
        r.package_category || '',
        r.team_name || '',
        r.generation || '',
        r.entry_type || '',
        r.gpg_status || 'unknown',
        paiseToInrStr(r.matrix_comm_paise),
        paiseToInrStr(r.gross_paise),
        paiseToInrStr(r.reserve_paise),
        shortfallCell,
        paiseToInrStr(r.pending_paise),
        paiseToInrStr(r.tds_paise),
        paiseToInrStr(r.net_paise),
        paiseToInrStr(approved),
        paiseToInrStr(paid),
        paiseToInrStr(remaining),
      ]
        .map(csvEscapeCell)
        .join(',')
    );
  }

  return {
    headers: INCOME_EXPORT_CSV_HEADERS,
    rowCount: res.rows.length,
    csv: lines.join('\n'),
    schemaStatus: 'PROPOSED_PENDING_OWNER_APPROVAL',
  };
}
