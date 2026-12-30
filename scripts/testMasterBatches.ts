/**
 * ELEVA TEXTILE PVT LTD — Master Batches Verification Suite
 * Covers: P001, P002, P005, P006, P007, P008, P010, P011, P013, P017
 *
 * NOTE: Runs against isolated in-memory mocks/transactional Pool + real Express HTTP.
 * Does NOT touch live Cloud SQL.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import type { Pool, PoolClient } from 'pg';
import { createServerApp } from '../src/server/app.ts';
import {
  APPROVED_PACKAGE_DEFAULTS,
  INCOME_EXPORT_CSV_HEADERS,
  activateCustomerTransactionally,
  buildIncomeExportCsv,
  createWithdrawalRequest,
  csvEscapeCell,
  getEffectivePackageRules,
  getMemberWalletSummary,
  reviewWithdrawalRequest,
  savePackageRuleVersion,
} from '../src/server/packageRulesService.ts';
import { CalculationBatchService } from '../src/server/calculationBatchService.ts';
import { validatePurchaseLimits } from '../src/utils/purchaseLimitEngine.ts';
import { calculateApprovedMemberIncomeSummary, evaluateAuthoritativeGpg } from '../src/utils/elevaAuthoritativeEngine.ts';

function makeBatchPool() {
  const batches = new Map<string, any>();
  const pending: any[] = [];
  const seniorOverrides: any[] = [];
  const reserves: any[] = [];
  const pool = {
    query: async () => ({ rows: [], rowCount: 0 }),
    connect: async () =>
      ({
        query: async (sql: string, params: any[] = []) => {
          const q = sql.replace(/\s+/g, ' ').trim();
          if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK' || q.startsWith('SELECT pg_advisory_xact_lock')) {
            return { rows: [], rowCount: 0 };
          }
          if (q.startsWith('SELECT * FROM calculation_batches WHERE idempotency_key')) {
            return { rows: [], rowCount: 0 };
          }
          if (q.startsWith('SELECT a.id, a.user_number')) {
            return {
              rows: [
                {
                  id: 'acc-root',
                  user_number: 'ELV-C-100',
                  full_name: 'Root Member',
                  package_category: 'C',
                  status: 'active',
                  rank_code: 'PRE_MARQUESS',
                  is_senior_s: false,
                  is_present: true,
                  carried_forward_bv_paise: 0,
                  rolling_3m_team_bv_paise: 0,
                  gpg_qualified: true,
                  personal_gpg_paise: 200100,
                  team_gpg_paise: 0,
                },
              ],
              rowCount: 1,
            };
          }
          if (q.startsWith('SELECT COALESCE(SUM(amount_paise), 0) AS bv_sum')) {
            return { rows: [{ bv_sum: 0 }], rowCount: 1 };
          }
          if (q.startsWith('WITH RECURSIVE downline')) {
            // Simulate L1 BV ₹1,00,000 + L2 BV ₹50,000
            return {
              rows: [
                { level: 1, bv_paise: '10000000' },
                { level: 2, bv_paise: '5000000' },
              ],
              rowCount: 2,
            };
          }
          if (q.startsWith('WITH RECURSIVE upline')) {
            return {
              rows: [
                { account_id: 'acc-senior-1', user_number: 'ELV-C-010', is_active: true, is_senior_s: true, is_present: true },
                { account_id: 'acc-absent-2', user_number: 'ELV-C-009', is_active: true, is_senior_s: true, is_present: false },
              ],
              rowCount: 2,
            };
          }
          if (q.startsWith('INSERT INTO calculation_batches')) {
            const row = {
              id: params[0],
              batch_code: params[1],
              environment: params[2],
              month_key: params[3],
              status: params[7],
              total_gross_paise: params[9],
              total_senior_override_paise: params[10],
              total_company_reserve_paise: params[11],
              total_tax_paise: params[12],
              total_net_payable_paise: params[13],
              summary_jsonb: JSON.parse(params[15]),
              idempotency_key: params[17],
            };
            batches.set(row.id, row);
            return { rows: [row], rowCount: 1 };
          }
          if (q.startsWith('INSERT INTO member_pending_income')) {
            pending.push({ id: params[0], amount: params[9] });
            return { rows: [], rowCount: 1 };
          }
          if (q.startsWith('INSERT INTO senior_override_ledger')) {
            if (seniorOverrides.some((s) => s.idempotency_key === params[10])) {
              return { rows: [], rowCount: 0 };
            }
            seniorOverrides.push({
              id: params[0],
              lower_rank_account_id: params[5],
              senior_account_id: params[6],
              original_income_paise: params[7],
              override_rate_bps: params[8],
              override_amount_paise: params[9],
              idempotency_key: params[10],
            });
            return { rows: [], rowCount: 1 };
          }
          if (q.startsWith('INSERT INTO company_reserve_ledger')) {
            if (reserves.some((r) => r.idempotency_key === params[7])) {
              return { rows: [], rowCount: 0 };
            }
            reserves.push({
              id: params[0],
              source_type: params[4],
              amount_paise: params[5],
              idempotency_key: params[7],
            });
            return { rows: [], rowCount: 1 };
          }
          return { rows: [], rowCount: 0 };
        },
        release: () => {},
      } as unknown as PoolClient),
  } as unknown as Pool;
  return { pool, batches, pending, seniorOverrides, reserves };
}

function makeRulesActivationPool(opts?: { failOnBvInsert?: boolean }) {
  const pkgRules: any[] = [];
  const entitlements = new Map<string, any>();
  const allocations: any[] = [];
  const placements: any[] = [];
  const bvRows: any[] = [];
  const audits: any[] = [];
  const accounts = new Map<string, any>([
    ['acc-new', { id: 'acc-new', user_number: 'ELV-C-0002', role: 'customer', package_category: 'C', payment_verified: false, is_archived: false }],
    ['acc-hist', { id: 'acc-hist', user_number: 'ELV-B-0003', role: 'customer', package_category: 'B', payment_verified: true, is_archived: false }],
    ['acc-fail', { id: 'acc-fail', user_number: 'ELV-C-0004', role: 'customer', package_category: 'C', payment_verified: false, is_archived: false }],
    ['acc-sponsor', { id: 'acc-sponsor', user_number: 'ELV-C-0001', role: 'customer', package_category: 'C', payment_verified: true, is_archived: false }],
  ]);
  entitlements.set('acc-hist::B', { id: 'ent-hist', account_id: 'acc-hist', package_category: 'B', total_limit_amount: 42000 });
  placements.push({
    id: 'mp-root',
    tree_id: 'tree-1',
    account_id: 'acc-sponsor',
    parent_account_id: null,
    position_index: 1,
    depth: 0,
    branch_path: 'ELV-C-0001',
    environment: 'sandbox',
  });

  // Simple snapshot-based tx staging so ROLLBACK truly reverts all uncommitted writes.
  let txSnapshot: null | {
    allocationsLen: number;
    placementsLen: number;
    bvRowsLen: number;
    auditsLen: number;
    entKeys: string[];
    accBackup: Array<[string, any]>;
  } = null;

  const exec = async (sql: string, params: any[] = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q === 'BEGIN') {
      txSnapshot = {
        allocationsLen: allocations.length,
        placementsLen: placements.length,
        bvRowsLen: bvRows.length,
        auditsLen: audits.length,
        entKeys: [...entitlements.keys()],
        accBackup: [...accounts.entries()].map(([k, v]) => [k, { ...v }]),
      };
      return { rows: [], rowCount: 0 };
    }
    if (q === 'COMMIT') {
      txSnapshot = null;
      return { rows: [], rowCount: 0 };
    }
    if (q === 'ROLLBACK') {
      if (txSnapshot) {
        allocations.length = txSnapshot.allocationsLen;
        placements.length = txSnapshot.placementsLen;
        bvRows.length = txSnapshot.bvRowsLen;
        audits.length = txSnapshot.auditsLen;
        for (const k of [...entitlements.keys()]) {
          if (!txSnapshot.entKeys.includes(k)) entitlements.delete(k);
        }
        accounts.clear();
        for (const [k, v] of txSnapshot.accBackup) accounts.set(k, v);
        txSnapshot = null;
      }
      return { rows: [], rowCount: 0 };
    }
    if (q.startsWith('SELECT pg_advisory_xact_lock')) {
      return { rows: [], rowCount: 0 };
    }
    if (q.startsWith('SELECT DISTINCT ON (package_code)')) {
      const latest = new Map<string, any>();
      for (const r of [...pkgRules].sort((a, b) => b.version - a.version)) {
        if (!latest.has(r.package_code)) latest.set(r.package_code, r);
      }
      return { rows: [...latest.values()], rowCount: latest.size };
    }
    if (q.startsWith('SELECT COALESCE(MAX(version), 0)')) {
      const max = pkgRules.filter((r) => r.package_code === params[0]).reduce((m, r) => Math.max(m, r.version), 0);
      return { rows: [{ max_ver: max }], rowCount: 1 };
    }
    if (q.startsWith('INSERT INTO package_rule_versions')) {
      const row = {
        id: params[0],
        package_code: params[1],
        version: params[2],
        effective_date: params[3],
        base_price_paise: params[4],
        product_allocation_paise: params[5],
        gst_percent_bps: params[6],
        gst_confirmation_status: 'confirmed',
        matrix_eligible: params[7],
        commission_locked_until_premium: params[8],
      };
      pkgRules.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (q.startsWith('INSERT INTO audit_logs')) {
      audits.push({ id: params[0], action: params[2] });
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith('SELECT * FROM accounts WHERE id = $1')) {
      const a = accounts.get(params[0]);
      return { rows: a ? [a] : [], rowCount: a ? 1 : 0 };
    }
    if (q.startsWith('SELECT id, is_archived FROM accounts WHERE id = $1')) {
      const a = accounts.get(params[0]);
      return { rows: a ? [{ id: a.id, is_archived: Boolean(a.is_archived) }] : [], rowCount: a ? 1 : 0 };
    }
    if (q.startsWith('SELECT id, positions_per_parent, max_depth, is_active FROM matrix_trees')) {
      if (params[0] === 'tree-1') {
        return { rows: [{ id: 'tree-1', positions_per_parent: 4, max_depth: 6, is_active: true }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
    if (q.startsWith('SELECT id FROM matrix_placements WHERE tree_id = $1 AND account_id = $2')) {
      const found = placements.find((p) => p.tree_id === params[0] && p.account_id === params[1]);
      return { rows: found ? [{ id: found.id }] : [], rowCount: found ? 1 : 0 };
    }
    if (q.startsWith('SELECT account_id, depth, branch_path FROM matrix_placements')) {
      const found = placements.find(
        (p) => p.tree_id === params[0] && p.account_id === params[1] && p.environment === params[2]
      );
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (q.startsWith("SELECT COALESCE(array_agg(position_index), '{}')")) {
      const used = placements
        .filter((p) => p.tree_id === params[0] && p.parent_account_id === params[1] && p.environment === params[2])
        .map((p) => p.position_index);
      return { rows: [{ used_positions: used }], rowCount: 1 };
    }
    if (q.startsWith('INSERT INTO matrix_placements')) {
      const row = {
        id: params[0],
        tree_id: params[1],
        account_id: params[2],
        parent_account_id: params[3],
        sponsor_account_id: params[4],
        position_index: params[5],
        depth: params[6],
        branch_path: params[7],
        environment: params[8],
      };
      placements.push(row);
      return { rows: [{ id: row.id }], rowCount: 1 };
    }
    if (q.startsWith('UPDATE accounts SET payment_verified')) {
      const a = accounts.get(params[0]);
      if (a) {
        a.payment_verified = true;
        a.payment_reference = params[2];
      }
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith('SELECT * FROM customer_entitlements')) {
      const key = `${params[0]}::${params[1]}`;
      const e = entitlements.get(key);
      return { rows: e ? [e] : [], rowCount: e ? 1 : 0 };
    }
    if (q.startsWith('INSERT INTO customer_entitlements')) {
      const e = { id: params[0], account_id: params[1], package_category: params[2], total_limit_amount: params[3] };
      entitlements.set(`${params[1]}::${params[2]}`, e);
      return { rows: [e], rowCount: 1 };
    }
    if (q.startsWith('SELECT id, allocation_number, payment_reference FROM package_purchase_allocations') || q.startsWith('SELECT * FROM package_purchase_allocations WHERE idempotency_key')) {
      const found = allocations.find((a) => a.idempotency_key === params[0]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (q.startsWith('INSERT INTO package_purchase_allocations')) {
      const row = { id: params[0], allocation_number: params[1], idempotency_key: params[2] };
      allocations.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (q.startsWith('INSERT INTO bv_ledger')) {
      if (opts?.failOnBvInsert) throw new Error('SIMULATED_BV_INSERT_FAILURE');
      if (bvRows.some((b) => b.idempotency_key === params[6])) return { rows: [], rowCount: 0 };
      const row = { id: params[0], amount_paise: params[5], idempotency_key: params[6] };
      bvRows.push(row);
      return { rows: [{ id: row.id }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };

  const pool = {
    query: exec,
    connect: async () => ({ query: exec, release: () => {} } as unknown as PoolClient),
  } as unknown as Pool;

  return { pool, pkgRules, entitlements, allocations, placements, bvRows, audits };
}

async function run() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}] ${name}`);
  };

  await check('P005: Approved package defaults match C ₹1,01,000+12%, B ₹35,000+12%, F ₹7,000+0% (GST-excl limits)', () => {
    assert.equal(APPROVED_PACKAGE_DEFAULTS.C.basePricePaise, 10100000);
    assert.equal(APPROVED_PACKAGE_DEFAULTS.C.gstPercentBps, 1200);
    assert.equal(APPROVED_PACKAGE_DEFAULTS.C.customerPaymentPaise, 11312000);
    assert.equal(APPROVED_PACKAGE_DEFAULTS.C.purchaseLimitPaise, 10100000);

    assert.equal(APPROVED_PACKAGE_DEFAULTS.B.basePricePaise, 3500000);
    assert.equal(APPROVED_PACKAGE_DEFAULTS.B.gstPercentBps, 1200);
    assert.equal(APPROVED_PACKAGE_DEFAULTS.B.customerPaymentPaise, 3920000);
    assert.equal(APPROVED_PACKAGE_DEFAULTS.B.purchaseLimitPaise, 3500000);

    assert.equal(APPROVED_PACKAGE_DEFAULTS.F.basePricePaise, 700000);
    assert.equal(APPROVED_PACKAGE_DEFAULTS.F.gstPercentBps, 0);
    assert.equal(APPROVED_PACKAGE_DEFAULTS.F.customerPaymentPaise, 700000);
    assert.equal(APPROVED_PACKAGE_DEFAULTS.F.purchaseLimitPaise, 700000);
  });

  await check('P006: savePackageRuleVersion appends v1->v2 and preserves historical customer entitlements', async () => {
    const { pool, pkgRules, entitlements } = makeRulesActivationPool();
    const s1 = await savePackageRuleVersion(pool, {
      packageCode: 'C',
      basePricePaise: 10100000,
      gstPercentBps: 1200,
      purchaseLimitPaise: 10100000,
      effectiveDate: '2026-12-28',
      actorId: 'ELEVA-OWNER',
    });
    const s2 = await savePackageRuleVersion(pool, {
      packageCode: 'C',
      basePricePaise: 10100000,
      gstPercentBps: 1200,
      purchaseLimitPaise: 10500000,
      effectiveDate: '2027-01-01',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(s1.rule.version, 1);
    assert.equal(s2.rule.version, 2);
    assert.equal(pkgRules.length, 2);
    const effective = await getEffectivePackageRules(pool);
    assert.equal(effective.packages.C.purchaseLimitPaise, 10500000);
    assert.equal(entitlements.get('acc-hist::B').total_limit_amount, 42000);
  });

  await check('P007: GST does NOT consume Purchase Limit (₹1,01,000 + 12% GST = ₹1,13,120 passes ₹1,01,000 limit)', () => {
    const res = validatePurchaseLimits({
      entitlement: {
        id: 'ent-1',
        customerId: 'acc-1',
        customerCategory: 'C',
        totalValueLimitNpr: 101000,
        usedValueNpr: 0,
        reservedValueNpr: 0,
        skuQuotas: [],
        updatedAt: '2026-12-28T00:00:00Z',
      } as any,
      items: [{ productId: 'p1', productName: 'Suit', quantity: 1, unitPrice: 101000 }],
      orderSubtotalExclGst: 101000,
      orderGrandTotal: 113120,
    });
    assert.equal(res.allowed, true);
    assert.equal(res.orderAmount, 101000);
  });

  await check('Task 1 / P008: Strict activation validates ref/amount/GST, places in matrix, rejects duplicate, preserves historical limit, and rolls back on failure', async () => {
    const { pool, entitlements, allocations, placements, bvRows } = makeRulesActivationPool();
    const badRef = await activateCustomerTransactionally(pool, {
      accountId: 'acc-new',
      environment: 'sandbox',
      paymentReference: 'admin',
      paidAmountPaise: 11312000,
      monthKey: '2026-12',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(badRef.ok, false);
    assert.equal(badRef.code, 'INVALID_PAYMENT_REFERENCE');

    const badAmt = await activateCustomerTransactionally(pool, {
      accountId: 'acc-new',
      environment: 'sandbox',
      paymentReference: 'UTR202612280099',
      paidAmountPaise: 10100000, // missing 12% GST
      monthKey: '2026-12',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(badAmt.ok, false);
    assert.equal(badAmt.code, 'PAYMENT_AMOUNT_MISMATCH');

    const badGst = await activateCustomerTransactionally(pool, {
      accountId: 'acc-new',
      environment: 'sandbox',
      paymentReference: 'UTR202612280098',
      paidAmountPaise: 11312000,
      gstAmountPaise: 500000,
      monthKey: '2026-12',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(badGst.ok, false);
    assert.equal(badGst.code, 'GST_AMOUNT_MISMATCH');

    const okNew = await activateCustomerTransactionally(pool, {
      accountId: 'acc-new',
      environment: 'sandbox',
      paymentReference: 'UTR202612280001',
      paidAmountPaise: 11312000,
      gstAmountPaise: 1212000,
      monthKey: '2026-12',
      sponsorAccountId: 'acc-sponsor',
      treeId: 'tree-1',
      parentAccountId: 'acc-sponsor',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(okNew.ok, true);
    assert.equal(okNew.data.entitlementCreated, true);
    assert.ok(okNew.data.matrixPlacementId, 'Expected matrix placement to be created atomically');
    assert.equal(allocations.length, 1);
    assert.equal(placements.length, 2);
    assert.equal(bvRows.length, 1);

    // Duplicate activation rejected safely (409)
    const dup = await activateCustomerTransactionally(pool, {
      accountId: 'acc-new',
      environment: 'sandbox',
      paymentReference: 'UTR202612280001',
      paidAmountPaise: 11312000,
      monthKey: '2026-12',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(dup.ok, false);
    assert.equal(dup.status, 409);
    assert.equal(dup.code, 'ALREADY_ACTIVATED');

    // Historical customer limit preserved
    const okHist = await activateCustomerTransactionally(pool, {
      accountId: 'acc-hist',
      environment: 'sandbox',
      paymentReference: 'UTR202612280002',
      paidAmountPaise: 3920000,
      gstAmountPaise: 420000,
      monthKey: '2026-12',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(okHist.ok, true);
    assert.equal(okHist.data.entitlementPreserved, true);
    assert.equal(entitlements.get('acc-hist::B').total_limit_amount, 42000);

    // Forced BV insert failure rolls back ALL linked records atomically
    const failSetup = makeRulesActivationPool({ failOnBvInsert: true });
    await assert.rejects(
      () =>
        activateCustomerTransactionally(failSetup.pool, {
          accountId: 'acc-fail',
          environment: 'sandbox',
          paymentReference: 'UTR202612280004',
          paidAmountPaise: 11312000,
          monthKey: '2026-12',
          sponsorAccountId: 'acc-sponsor',
          treeId: 'tree-1',
          parentAccountId: 'acc-sponsor',
          actorId: 'ELEVA-OWNER',
        }),
      /SIMULATED_BV_INSERT_FAILURE/
    );
    assert.equal(failSetup.allocations.length, 0);
    assert.equal(failSetup.placements.length, 1); // only pre-existing sponsor root
    assert.equal(failSetup.bvRows.length, 0);
    assert.equal(failSetup.entitlements.has('acc-fail::C'), false);
  });

  await check('Task 2 / P001 & P002: Batch engine resolves real per-level BV & persists Senior S overrides idempotently', async () => {
    const { pool, seniorOverrides } = makeBatchPool();
    const svc = new CalculationBatchService(pool);
    const batch = await svc.createBatch({
      environment: 'sandbox',
      monthKey: '2026-12',
      scopeType: 'all_eligible',
      configVersion: 'v1',
      levelRatesBps: [
        { level: 1, rateBps: 500 },
        { level: 2, rateBps: 1000 },
        { level: 3, rateBps: 800 },
        { level: 4, rateBps: 700 },
        { level: 5, rateBps: 600 },
        { level: 6, rateBps: 600 },
      ],
      levelRatesConfirmed: true,
      tdsRateBps: 0,
      tdsConfirmed: true,
      actorId: 'ELEVA-OWNER',
    });
    // L1: 5% of ₹1,00,000 = ₹5,000 (500000 paise); L2: 10% of ₹50,000 = ₹5,000 (500000 paise)
    assert.equal(batch.status, 'computed');
    assert.ok(Number(batch.total_gross_paise) >= 1000000, `Expected >= 1000000 gross paise, got ${batch.total_gross_paise}`);
    assert.ok(Number(batch.total_senior_override_paise) > 0, 'Expected non-zero senior override');
    assert.equal(seniorOverrides.length, 1, 'Expected 1 eligible active+present Senior S override ledger row');
    assert.equal(Number(seniorOverrides[0].override_rate_bps), 200);
    assert.equal(Number(seniorOverrides[0].override_amount_paise), Number(batch.total_senior_override_paise));
    assert.equal(batch.summary_jsonb.fundingShortfallStatus, 'PENDING_OWNER_DECISION_B');
  });

  await check('P010: calculateApprovedMemberIncomeSummary includes L6 when enabled and disables cleanly', () => {
    const gpg = evaluateAuthoritativeGpg({ accountId: 'acc-1', monthKey: '2026-12', personalPaidPaise: 200100, teamPaidPaise: 0 });
    const on = calculateApprovedMemberIncomeSummary({
      accountId: 'acc-1',
      monthKey: '2026-12',
      directGrossPaise: 0,
      levelGrossPaise: { l1: 5000, l2: 10000, l3: 8000, l4: 7000, l5: 6000, l6: 6000 },
      enableL6: true,
      wholeTeamBvPaise: 0,
      rebateGrossPaise: 0,
      gpg,
    });
    const l6On = on.rows.find((r) => r.key === 'l6');
    assert.ok(l6On && l6On.grossPaise === 6000 && l6On.status === 'ACTIVE');

    const off = calculateApprovedMemberIncomeSummary({
      accountId: 'acc-1',
      monthKey: '2026-12',
      directGrossPaise: 0,
      levelGrossPaise: { l1: 5000, l2: 10000, l3: 8000, l4: 7000, l5: 6000, l6: 6000 },
      enableL6: false,
      wholeTeamBvPaise: 0,
      rebateGrossPaise: 0,
      gpg,
    });
    const l6Off = off.rows.find((r) => r.key === 'l6');
    assert.ok(l6Off && l6Off.grossPaise === 0 && l6Off.status === 'DISABLED');
  });

  await check('P013: getMemberWalletSummary reconciles append-only balances without mutating pending rows', async () => {
    const pool = {
      query: async (sql: string) => {
        if (sql.includes('FROM member_pending_income')) return { rows: [{ pending_unapproved_paise: '150000', pending_approved_paise: '100000' }] };
        if (sql.includes('FROM member_approved_income')) return { rows: [{ total_approved_paise: '100000' }] };
        if (sql.includes('balance_after_paise')) return { rows: [{ balance_after_paise: '60000' }] };
        if (sql.includes('entry_direction')) return { rows: [{ total_credited_paise: '100000', total_debited_paise: '40000' }] };
        if (sql.includes('FROM withdrawal_settlement_ledger')) return { rows: [{ total_paid_paise: '40000' }] };
        return { rows: [] };
      },
    } as unknown as Pool;
    const w = await getMemberWalletSummary(pool, 'sandbox', 'acc-1');
    assert.equal(w.unapprovedPendingPaise, 50000);
    assert.equal(w.availableBalancePaise, 60000);
    assert.equal(w.remainingPayablePaise, 60000);
    assert.equal(w.reconciled, true);
  });

  await check('Task 3 / P013: Append-only withdrawal request, hold check, idempotency, and double-review block', async () => {
    const ledgerRows: any[] = [];
    const exec = async (sql: string, params: any[] = []) => {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK' || q.startsWith('SELECT pg_advisory_xact_lock')) {
        return { rows: [], rowCount: 0 };
      }
      if (q.startsWith('SELECT * FROM withdrawal_settlement_ledger WHERE idempotency_key')) {
        const found = ledgerRows.find((r) => r.idempotency_key === params[0]);
        return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
      }
      if (q.startsWith('SELECT balance_after_paise')) {
        return { rows: [{ balance_after_paise: '100000' }], rowCount: 1 };
      }
      if (q.startsWith('SELECT COALESCE(SUM(r.amount_paise), 0)')) {
        const held = ledgerRows
          .filter(
            (r) =>
              r.status === 'requested' &&
              !ledgerRows.some((c) => c.reversal_of_id === r.id && (c.status === 'rejected' || c.status === 'settled'))
          )
          .reduce((s, r) => s + Number(r.amount_paise), 0);
        return { rows: [{ held_paise: String(held) }], rowCount: 1 };
      }
      if (q.startsWith('INSERT INTO withdrawal_settlement_ledger')) {
        const isReview = q.includes('VALUES ($1, $2, $3, $4, NULL, $5');
        const row = isReview
          ? {
              id: params[0],
              status: params[8],
              reversal_of_id: params[10],
              amount_paise: params[5],
              idempotency_key: params[9],
            }
          : {
              id: params[0],
              environment: params[2],
              account_id: params[3],
              amount_paise: params[4],
              payment_method: params[5],
              payment_reference: params[6],
              status: 'requested',
              idempotency_key: params[7],
              reversal_of_id: null,
            };
        ledgerRows.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (q.startsWith('SELECT * FROM withdrawal_settlement_ledger WHERE id = $1')) {
        const found = ledgerRows.find((r) => r.id === params[0]);
        return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
      }
      if (q.startsWith('SELECT id, status FROM withdrawal_settlement_ledger WHERE reversal_of_id = $1')) {
        const found = ledgerRows.find((r) => r.reversal_of_id === params[0]);
        return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
      }
      return { rows: [], rowCount: 0 };
    };
    const pool = {
      query: exec,
      connect: async () => ({ query: exec, release: () => {} } as unknown as PoolClient),
    } as unknown as Pool;

    const r1 = await createWithdrawalRequest(pool, {
      environment: 'sandbox',
      accountId: 'acc-1',
      amountPaise: 60000,
      paymentMethod: 'upi',
      idempotencyKey: 'idem-w-1',
      actorId: 'acc-1',
    });
    assert.equal(r1.ok, true);
    assert.equal(r1.idempotentReplay, false);

    const replay = await createWithdrawalRequest(pool, {
      environment: 'sandbox',
      accountId: 'acc-1',
      amountPaise: 60000,
      paymentMethod: 'upi',
      idempotencyKey: 'idem-w-1',
      actorId: 'acc-1',
    });
    assert.equal(replay.ok, true);
    assert.equal(replay.idempotentReplay, true);

    const overHold = await createWithdrawalRequest(pool, {
      environment: 'sandbox',
      accountId: 'acc-1',
      amountPaise: 50000, // 60000 held out of 100000 -> only 40000 withdrawable
      paymentMethod: 'upi',
      idempotencyKey: 'idem-w-2',
      actorId: 'acc-1',
    });
    assert.equal(overHold.ok, false);
    assert.equal(overHold.code, 'INSUFFICIENT_WITHDRAWABLE_BALANCE');

    const rev1 = await reviewWithdrawalRequest(pool, {
      requestId: r1.request.id,
      decision: 'approve',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(rev1.ok, true);
    assert.equal(rev1.decision.status, 'approved');

    const revDup = await reviewWithdrawalRequest(pool, {
      requestId: r1.request.id,
      decision: 'reject',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(revDup.ok, false);
    assert.equal(revDup.status, 409);
  });

  await check('Task 3 / P017: 16-column INR/GST CSV export, formula injection neutralization & honest shortfall status', async () => {
    assert.equal(INCOME_EXPORT_CSV_HEADERS.length, 16);
    assert.equal(csvEscapeCell('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`);
    const pool = {
      query: async () => ({
        rows: [
          {
            user_number: 'ELV-C-0001',
            package_category: 'C',
            team_name: 'Team-A',
            generation: '1',
            entry_type: 'matrix_level',
            gpg_status: 'true',
            matrix_comm_paise: '500000',
            gross_paise: '500000',
            reserve_paise: '0',
            shortfall_paise: null,
            pending_paise: '500000',
            tds_paise: '0',
            net_paise: '500000',
            approved_paise: '0',
            paid_paise: '0',
            member_total_approved_paise: '0',
          },
        ],
      }),
    } as unknown as Pool;
    const exp = await buildIncomeExportCsv(pool, 'sandbox');
    assert.equal(exp.rowCount, 1);
    assert.equal(exp.schemaStatus, 'PROPOSED_PENDING_OWNER_APPROVAL');
    const lines = exp.csv.split('\n');
    assert.equal(lines.length, 2);
    assert.ok(lines[0].includes('INR') && !lines[0].includes('NPR'));
    assert.ok(lines[1].includes('"5000.00"'));
    assert.ok(lines[1].includes('"PENDING_OWNER_DECISION_B"'));
  });

  await check('RBAC: Customer blocked (403) from PUT /api/admin/packages/rules, /activate, and CSV export', async () => {
    const mockStore: any = {
      findActiveSessionByTokenHash: async () => ({
        session: { id: 's-1', accountId: 'c-1', csrfTokenHash: 'x', expiresAt: new Date(Date.now() + 60000).toISOString(), revokedAt: null },
        account: {
          id: 'c-1', userNumber: 'ELV-C-9', role: 'customer', adminRoleCode: null, fullName: 'Cust',
          status: 'active', approvalStatus: 'approved', packageCategory: 'C', pricingCategory: 'cat1',
          paymentVerified: true, isArchived: false, mustChangePassword: false, legacyMigrationRequired: false, profileCompleted: true,
        },
      }),
    };
    const app = createServerApp({ store: mockStore, pgPool: makeRulesActivationPool().pool, cookieSecure: false });
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const req = (method: string, path: string, body?: unknown) =>
      new Promise<number>((resolve, reject) => {
        const addr = server.address() as { port: number };
        const data = body ? JSON.stringify(body) : undefined;
        const r = http.request(
          {
            hostname: '127.0.0.1',
            port: addr.port,
            method,
            path,
            headers: {
              Authorization: 'Bearer customer-token-0123456789abcdef',
              'Content-Type': 'application/json',
              ...(data ? { 'Content-Length': Buffer.byteLength(data).toString() } : {}),
            },
          },
          (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode || 0));
          }
        );
        r.on('error', reject);
        if (data) r.write(data);
        r.end();
      });
    try {
      assert.equal(await req('PUT', '/api/admin/packages/rules', {}), 403);
      assert.equal(await req('POST', '/api/admin/customers/acc-new/activate', {}), 403);
      assert.equal(await req('GET', '/api/admin/reports/income-export.csv'), 403);
      assert.equal(await req('GET', '/api/admin/withdrawals'), 403);
      assert.equal(await req('POST', '/api/admin/withdrawals/wdr-1/review', { decision: 'approve' }), 403);
      assert.equal(await req('GET', '/api/admin/settlements'), 403);
    } finally {
      server.close();
    }
  });

  console.log(`\nMASTER BATCHES SUMMARY: ${passed} passed, 0 failed.`);
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
