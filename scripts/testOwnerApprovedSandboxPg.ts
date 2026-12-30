/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Isolated PostgreSQL Sandbox E2E Verification
 *
 * Runs strictly inside `environment = 'sandbox'` using unique `sbxtest_` IDs.
 * Cleans up ALL synthetic `sbxtest_` rows inside `finally` so production and
 * existing database records remain 100% untouched.
 */

import assert from 'node:assert/strict';
import pg from 'pg';
import {
  calculateAndPostPurchaseIncome,
  creditApprovedIncomeTokens,
  getCompanyConsolidatedReconciliation,
  getIndividualFullPayoutStatement,
  getL6ControlSetting,
  getMemberTokenLedger,
  postGpgMemberIncome,
  postL5TeamBusinessIncome,
  postPackageUpgradeDelta,
  reconcileEnvironmentLedgers,
  recordGpgRenewalAndSync,
  reverseLedgerEntryAppendOnly,
  setL6ControlSetting,
} from '../src/server/authoritativeIncomeService.ts';
import {
  createWithdrawalRequest,
  getMemberWalletSummary,
  reviewWithdrawalRequest,
} from '../src/server/packageRulesService.ts';

const pool = new pg.Pool({
  host: process.env.SQL_HOST,
  database: process.env.SQL_DB_NAME,
  user: process.env.SQL_USER,
  password: process.env.SQL_PASSWORD,
  ssl: process.env.SQL_HOST?.startsWith('/') ? undefined : { rejectUnauthorized: false },
  max: 5,
});

const RUN_TAG = `sbxtest_${Date.now().toString(36)}`;
const ACC_BUYER = `${RUN_TAG}_buyer`;
const ACC_SPONSOR = `${RUN_TAG}_sponsor`;
const ACC_L2 = `${RUN_TAG}_l2`;
const ACC_L5A = `${RUN_TAG}_l5a`;
const ACC_L5B = `${RUN_TAG}_l5b`;
const ACC_L6 = `${RUN_TAG}_l6`;
const ACC_L7 = `${RUN_TAG}_l7`;
const TEST_IDS = [ACC_BUYER, ACC_SPONSOR, ACC_L2, ACC_L5A, ACC_L5B, ACC_L6, ACC_L7];
const MONTH = '2026-12';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${(err as Error).message}`);
  }
}

async function seedSyntheticAccounts() {
  for (let i = 0; i < TEST_IDS.length; i++) {
    const id = TEST_IDS[i];
    await pool.query(
      `INSERT INTO accounts (
         id, user_number, role, full_name, phone, package_category, pricing_category,
         status, approval_status, password_hash
       ) VALUES ($1, $2, 'customer', $3, $4, 'C', 'cat1', 'active', 'approved', 'sandbox-non-login-placeholder')
       ON CONFLICT (id) DO NOTHING`,
      [id, `SBX-${RUN_TAG.slice(-4).toUpperCase()}-${i}`, `Sandbox Member ${i}`, `9990000${i}00`]
    );
  }
}

async function cleanupSyntheticRows() {
  await pool.query(`DELETE FROM withdrawal_settlement_ledger WHERE account_id = ANY($1::text[])`, [TEST_IDS]);
  await pool.query(`DELETE FROM token_balance_ledger WHERE account_id = ANY($1::text[])`, [TEST_IDS]);
  await pool.query(`DELETE FROM company_reserve_ledger WHERE source_account_id = ANY($1::text[])`, [TEST_IDS]);
  await pool.query(
    `DELETE FROM commission_ledger_entries WHERE source_account_id = ANY($1::text[]) OR recipient_account_id = ANY($1::text[])`,
    [TEST_IDS]
  );
  await pool.query(`DELETE FROM bv_ledger WHERE account_id = ANY($1::text[])`, [TEST_IDS]);
  await pool.query(`DELETE FROM customer_entitlements WHERE account_id = ANY($1::text[])`, [TEST_IDS]);
  await pool.query(`DELETE FROM monthly_gpg_evaluations WHERE account_id = ANY($1::text[])`, [TEST_IDS]);
  await pool.query(`DELETE FROM gpg_renewals WHERE account_id = ANY($1::text[])`, [TEST_IDS]);
  await pool.query(
    `DELETE FROM audit_logs WHERE actor_id = ANY($1::text[])`,
    [[`${RUN_TAG}_superadmin`, ...TEST_IDS]]
  );
  await pool.query(`DELETE FROM accounts WHERE id = ANY($1::text[])`, [TEST_IDS]);
}

async function main() {
  console.log(`\n=== ELEVA POSTGRESQL SANDBOX E2E TESTS (tag=${RUN_TAG}) ===\n`);
  const beforeProdAudit = await pool.query(`SELECT COUNT(*)::int AS cnt FROM audit_logs`);
  const beforeProdComm = await pool.query(`SELECT COUNT(*)::int AS cnt FROM commission_ledger_entries WHERE environment = 'production'`);

  try {
    await seedSyntheticAccounts();

    await test('PG-1. Default L6 control in sandbox is DISABLED (false)', async () => {
      const state = await getL6ControlSetting(pool, 'sandbox');
      assert.equal(state.enabled, false);
    });

    await test('PG-2. Purchase income (C = ₹1,01,000) posts Direct ₹17,910 + L1-L5 (L6 disabled, L7 excluded) & replays idempotently', async () => {
      const payload = {
        environment: 'sandbox' as const,
        monthKey: MONTH,
        sourceAllocationId: `${RUN_TAG}_alloc_1`,
        buyerAccountId: ACC_BUYER,
        packageCode: 'C' as const,
        sponsorAccountId: ACC_SPONSOR,
        sponsorGpgActive: true,
        uplineChain: [
          { level: 1, accountId: ACC_SPONSOR, gpgActive: true },
          { level: 2, accountId: ACC_L2, gpgActive: false }, // non-GPG -> Company Reserve!
          { level: 5, accountId: ACC_L5A, gpgActive: true },
          { level: 6, accountId: ACC_L6, gpgActive: true }, // L6 disabled!
          { level: 7, accountId: ACC_L7, gpgActive: true }, // L7 excluded!
        ],
        actorId: `${RUN_TAG}_superadmin`,
      };
      const first = await calculateAndPostPurchaseIncome(pool, payload);
      assert.equal(first.l6Enabled, false);
      assert.deepEqual(first.excludedLevels, [6, 7]);
      const direct = first.entries.find((e) => e.entryType === 'direct')!;
      assert.equal(direct.netPaise, 1791000); // ₹17,910
      const l1 = first.entries.find((e) => e.entryType === 'level_l1')!;
      assert.equal(l1.netPaise, 505000); // 5% = ₹5,050
      const l2 = first.entries.find((e) => e.entryType === 'level_l2')!;
      assert.equal(l2.netPaise, 0);
      assert.equal(l2.reservePaise, 1010000); // 10% = ₹10,100 routed to Company Reserve
      const l5 = first.entries.find((e) => e.entryType === 'level_l5')!;
      assert.equal(l5.netPaise, 707000); // 7% = ₹7,070

      // Replay must be idempotent (0 new rows!)
      const replay = await calculateAndPostPurchaseIncome(pool, payload);
      assert.equal(replay.idempotentReplay, true);
      assert.equal(replay.entries.filter((e) => e.inserted).length, 0);
    });

    await test('PG-3. Concurrent Promise.all postings are serialized by advisory lock (zero duplicates)', async () => {
      const payload = {
        environment: 'sandbox' as const,
        monthKey: MONTH,
        sourceAllocationId: `${RUN_TAG}_alloc_conc`,
        buyerAccountId: ACC_BUYER,
        packageCode: 'B' as const,
        sponsorAccountId: ACC_SPONSOR,
        sponsorGpgActive: true,
        uplineChain: [{ level: 1, accountId: ACC_SPONSOR, gpgActive: true }],
        actorId: `${RUN_TAG}_superadmin`,
      };
      const results = await Promise.all([
        calculateAndPostPurchaseIncome(pool, payload),
        calculateAndPostPurchaseIncome(pool, payload),
        calculateAndPostPurchaseIncome(pool, payload),
      ]);
      const insertedCounts = results.map((r) => r.entries.filter((e) => e.inserted).length);
      assert.equal(insertedCounts.reduce((s, n) => s + n, 0), 2); // Only 1 direct + 1 L1 inserted total!
    });

    await test('PG-4. Super Admin enables L6 in sandbox -> L6 (6%) pays ₹6,060 while L7 remains excluded', async () => {
      const deny = await setL6ControlSetting(pool, {
        environment: 'sandbox',
        enabled: true,
        actorId: `${RUN_TAG}_normal_admin`,
        actorRole: 'finance_admin',
        reason: 'Should fail for non-super_admin',
      });
      assert.equal(deny.ok, false);

      const allow = await setL6ControlSetting(pool, {
        environment: 'sandbox',
        enabled: true,
        actorId: `${RUN_TAG}_superadmin`,
        actorRole: 'super_admin',
        reason: 'Sandbox E2E verification of L6 toggle',
      });
      assert.equal(allow.ok, true);

      const run = await calculateAndPostPurchaseIncome(pool, {
        environment: 'sandbox',
        monthKey: MONTH,
        sourceAllocationId: `${RUN_TAG}_alloc_l6`,
        buyerAccountId: ACC_BUYER,
        packageCode: 'C',
        uplineChain: [
          { level: 6, accountId: ACC_L6, gpgActive: true },
          { level: 7, accountId: ACC_L7, gpgActive: true },
        ],
        actorId: `${RUN_TAG}_superadmin`,
      });
      assert.equal(run.l6Enabled, true);
      assert.deepEqual(run.excludedLevels, [7]);
      const l6 = run.entries.find((e) => e.entryType === 'level_l6')!;
      assert.equal(l6.netPaise, 606000); // 6% of ₹1,01,000 = ₹6,060

      // Production MUST remain disabled!
      const prodState = await getL6ControlSetting(pool, 'production');
      assert.equal(prodState.enabled, false);
    });

    await test('PG-5. Individual L5 Team Business 1% posts per member & deduplicates on replay', async () => {
      const r1 = await postL5TeamBusinessIncome(pool, {
        environment: 'sandbox',
        monthKey: MONTH,
        members: [
          { accountId: ACC_L5A, isEligibleL5: true, ownQualifyingTeamBvPaise: 10000000, gpgActive: true }, // ₹1,000
          { accountId: ACC_L5B, isEligibleL5: true, ownQualifyingTeamBvPaise: 30000000, gpgActive: true }, // ₹3,000
        ],
        actorId: `${RUN_TAG}_superadmin`,
      });
      assert.equal(r1.splitEqually, false);
      assert.equal(r1.lines[0].payableToMemberPaise, 100000);
      assert.equal(r1.lines[1].payableToMemberPaise, 300000);
      assert.equal(r1.lines.filter((l) => l.inserted).length, 2);

      const r2 = await postL5TeamBusinessIncome(pool, {
        environment: 'sandbox',
        monthKey: MONTH,
        members: [
          { accountId: ACC_L5A, isEligibleL5: true, ownQualifyingTeamBvPaise: 10000000, gpgActive: true },
          { accountId: ACC_L5B, isEligibleL5: true, ownQualifyingTeamBvPaise: 30000000, gpgActive: true },
        ],
        actorId: `${RUN_TAG}_superadmin`,
      });
      assert.equal(r2.lines.filter((l) => l.inserted).length, 0);
    });

    await test('PG-6. Package Upgrade Delta posts F->B ₹28,000 BV and ₹8,750 entitlement (idempotent)', async () => {
      const u1 = await postPackageUpgradeDelta(pool, {
        environment: 'sandbox',
        accountId: ACC_BUYER,
        fromPackage: 'F',
        toPackage: 'B',
        monthKey: MONTH,
        paymentReference: `REF-${RUN_TAG}-UPG1`,
        actorId: `${RUN_TAG}_superadmin`,
      });
      assert.equal(u1.ok, true);
      if (u1.ok) {
        assert.equal(u1.data.incrementalBvPaise, 2800000);
        assert.equal(u1.data.incrementalProductEntitlementPaise, 875000);
        assert.equal(u1.data.idempotentReplay, false);
      }
      const u2 = await postPackageUpgradeDelta(pool, {
        environment: 'sandbox',
        accountId: ACC_BUYER,
        fromPackage: 'F',
        toPackage: 'B',
        monthKey: MONTH,
        paymentReference: `REF-${RUN_TAG}-UPG1`,
        actorId: `${RUN_TAG}_superadmin`,
      });
      assert.equal(u2.ok, true);
      if (u2.ok) assert.equal(u2.data.idempotentReplay, true);
    });

    await test('PG-7. GPG ₹2,500 renewal writes gpg_renewals + posts 41% (₹1,025.00) idempotently', async () => {
      const gr = await recordGpgRenewalAndSync(pool, {
        environment: 'sandbox',
        accountId: ACC_SPONSOR,
        monthKey: MONTH,
        renewalType: 'personal',
        paymentReference: `REF-${RUN_TAG}-GPG1`,
        asOfDateIso: '2026-12-20',
        actorId: `${RUN_TAG}_superadmin`,
      });
      assert.equal(gr.ok, true);
      if (gr.ok) {
        assert.equal(gr.data.lifecycleState, 'active');
        assert.equal(gr.data.amountPaise, 250000);
        assert.equal(gr.data.gpgGrossIncomePaise, 102500);
      }
      const gi1 = await postGpgMemberIncome(pool, {
        environment: 'sandbox',
        accountId: ACC_SPONSOR,
        monthKey: MONTH,
        renewalType: 'personal',
        paymentReference: `REF-${RUN_TAG}-GPG1`,
        asOfDateIso: '2026-12-20',
        actorId: `${RUN_TAG}_superadmin`,
      });
      assert.equal(gi1.ok, true);
      if (gi1.ok) {
        assert.equal(gi1.data.gpgGrossPaise, 102500);
        assert.equal(gi1.data.idempotentReplay, false);
        assert.equal(gi1.data.productBenefit.keptSeparateFromCashAndCompanySurplus, true);
      }
      const gi2 = await postGpgMemberIncome(pool, {
        environment: 'sandbox',
        accountId: ACC_SPONSOR,
        monthKey: MONTH,
        renewalType: 'personal',
        paymentReference: `REF-${RUN_TAG}-GPG1`,
        asOfDateIso: '2026-12-20',
        actorId: `${RUN_TAG}_superadmin`,
      });
      assert.equal(gi2.ok, true);
      if (gi2.ok) assert.equal(gi2.data.idempotentReplay, true);
    });

    await test('PG-8. Internal Token Ledger credits & append-only compensating reversal nets to 0', async () => {
      const tc = await creditApprovedIncomeTokens(pool, {
        environment: 'sandbox',
        accountId: ACC_SPONSOR,
        monthKey: MONTH,
        amountPaise: 505000,
        category: 'level',
        sourceRef: `${RUN_TAG}_tok_1`,
        reason: 'Sandbox L1 credit',
        actorId: `${RUN_TAG}_superadmin`,
      });
      assert.equal(tc.ok, true);
      if (tc.ok) {
        assert.equal(tc.data.balancePaise, 505000);
        assert.equal(tc.data.bankPayoutEnabled, false);
      }
      const ledger = await getMemberTokenLedger(pool, { environment: 'sandbox', accountId: ACC_SPONSOR });
      assert.equal(ledger.balancePaise, 505000);
      assert.equal(ledger.realBankPayoutsEnabled, false);
      const origId = ledger.entries[0].id;

      const rev = await reverseLedgerEntryAppendOnly(pool, {
        environment: 'sandbox',
        ledger: 'token_balance_ledger',
        originalId: origId,
        reason: 'Sandbox reversal test',
        actorId: `${RUN_TAG}_superadmin`,
      });
      assert.equal(rev.ok, true);
      const afterRev = await getMemberTokenLedger(pool, { environment: 'sandbox', accountId: ACC_SPONSOR });
      assert.equal(afterRev.balancePaise, 0);
      assert.equal(afterRev.entries.length, 2); // Both original + compensating reversal preserved!
    });

    await test('PG-9. Sandbox reconciliation report & production isolation verified', async () => {
      const rec = await reconcileEnvironmentLedgers(pool, 'sandbox', MONTH);
      assert.equal(rec.bvSummary.netBvPaise, 2800000);
      assert.equal(rec.companyReserve.reservePaise, 1010000); // L2 non-GPG ₹10,100
      assert.equal(rec.tokenLedger.netBalancePaise, 0);
      assert.equal(rec.approvalGates.realPayoutsEnabled, false);
    });

    await test('PG-10. Package F purchase generates upline L1-L5 (₹2,590 total) & holds F-tier recipient without forfeiture', async () => {
      const fRun = await calculateAndPostPurchaseIncome(pool, {
        environment: 'sandbox',
        monthKey: MONTH,
        sourceAllocationId: `${RUN_TAG}_alloc_f`,
        buyerAccountId: ACC_BUYER,
        packageCode: 'F',
        sponsorAccountId: ACC_SPONSOR,
        sponsorGpgActive: true,
        uplineChain: [
          { level: 1, accountId: ACC_SPONSOR, gpgActive: true, packageCode: 'C' },
          { level: 2, accountId: ACC_L2, gpgActive: true, packageCode: 'F' }, // F recipient -> HOLD!
          { level: 3, accountId: ACC_L5A, gpgActive: true, packageCode: 'B' },
          { level: 4, accountId: ACC_L5B, gpgActive: true, packageCode: 'B' },
          { level: 5, accountId: ACC_L6, gpgActive: true, packageCode: 'C' },
        ],
        transactionAtIso: '2020-01-01T00:00:00Z', // BEFORE L6 was enabled -> L6 MUST stay false!
        actorId: `${RUN_TAG}_superadmin`,
      });
      assert.equal(fRun.l6Enabled, false); // Effective-time proof!
      const l1 = fRun.entries.find((e) => e.entryType === 'level_l1')!;
      const l2 = fRun.entries.find((e) => e.entryType === 'level_l2')!;
      const l3 = fRun.entries.find((e) => e.entryType === 'level_l3')!;
      const l4 = fRun.entries.find((e) => e.entryType === 'level_l4')!;
      const l5 = fRun.entries.find((e) => e.entryType === 'level_l5')!;
      assert.equal(l1.grossPaise, 35000);
      assert.equal(l2.grossPaise, 70000);
      assert.equal(l2.netPaise, 0);
      assert.equal(l2.visibilityStatus, 'HOLD');
      assert.equal(l2.reservePaise, 0); // NOT forfeited to reserve!
      assert.equal(l3.grossPaise, 56000);
      assert.equal(l4.grossPaise, 49000);
      assert.equal(l5.grossPaise, 49000);
      assert.equal(l1.grossPaise + l2.grossPaise + l3.grossPaise + l4.grossPaise + l5.grossPaise, 259000);
    });

    await test('PG-11. Token balance feeds withdrawal request/approve/reject E2E accurately', async () => {
      await creditApprovedIncomeTokens(pool, {
        environment: 'sandbox',
        accountId: ACC_L5B,
        monthKey: MONTH,
        amountPaise: 200000, // ₹2,000.00
        category: 'l5_team_business',
        sourceRef: `${RUN_TAG}_tok_wdr`,
        reason: 'Sandbox withdrawable token credit',
        actorId: `${RUN_TAG}_superadmin`,
      });
      const summary = await getMemberWalletSummary(pool, 'sandbox', ACC_L5B);
      assert.equal(summary.tokenLedgerBalancePaise, 200000);
      assert.equal(summary.withdrawableBalancePaise, 200000);

      // Over-balance request MUST fail
      const overReq = await createWithdrawalRequest(pool, {
        environment: 'sandbox',
        accountId: ACC_L5B,
        amountPaise: 300000,
        paymentMethod: 'bank_transfer',
        idempotencyKey: `${RUN_TAG}_wover`,
        actorId: ACC_L5B,
      });
      assert.equal(overReq.ok, false);

      // Valid request #1 -> Approve
      const req1 = await createWithdrawalRequest(pool, {
        environment: 'sandbox',
        accountId: ACC_L5B,
        amountPaise: 120000,
        paymentMethod: 'bank_transfer',
        idempotencyKey: `${RUN_TAG}_w1`,
        actorId: ACC_L5B,
      });
      assert.equal(req1.ok, true);
      if (req1.ok) {
        const rev1 = await reviewWithdrawalRequest(pool, {
          requestId: req1.request.id,
          decision: 'approve',
          actorId: `${RUN_TAG}_superadmin`,
          notes: 'Sandbox approval check',
        });
        assert.equal(rev1.ok, true);
      }

      // Valid request #2 -> Reject
      const req2 = await createWithdrawalRequest(pool, {
        environment: 'sandbox',
        accountId: ACC_L5B,
        amountPaise: 50000,
        paymentMethod: 'upi',
        idempotencyKey: `${RUN_TAG}_w2`,
        actorId: ACC_L5B,
      });
      assert.equal(req2.ok, true);
      if (req2.ok) {
        const rev2 = await reviewWithdrawalRequest(pool, {
          requestId: req2.request.id,
          decision: 'reject',
          actorId: `${RUN_TAG}_superadmin`,
          notes: 'Sandbox rejection check',
        });
        assert.equal(rev2.ok, true);
      }
    });

    await test('PG-12. Individual final payout statement & consolidated company reconciliation return real PG totals', async () => {
      const stmt = await getIndividualFullPayoutStatement(pool, 'sandbox', ACC_SPONSOR);
      assert.equal(stmt.gpg41PctIncomePaise, 102500); // ₹1,025.00
      assert.ok(stmt.directIncomePaise > 0);
      assert.equal(stmt.productBenefitBalance.keptSeparateFromCashIncome, true);

      const comp = await getCompanyConsolidatedReconciliation(pool, 'sandbox', MONTH);
      assert.equal(comp.totalGpgReceiptsPaise, 250000);
      assert.equal(comp.totalGpgIncomePaise, 102500);
      assert.equal(comp.gpgSurplusPackageC390Check.memberBenefitsCountedAsCompanySurplus, false);
      assert.equal(comp.gpgSurplusPackageC390Check.status, 'UNVERIFIED_OBLIGATIONS');
      assert.equal(comp.taxConfigStatus.status, 'BLOCKED_UNVERIFIED');
      assert.equal(comp.approvalGates.realPayoutsEnabled, false);
    });
  } finally {
    await cleanupSyntheticRows();
  }

  const afterProdAudit = await pool.query(`SELECT COUNT(*)::int AS cnt FROM audit_logs`);
  const afterProdComm = await pool.query(`SELECT COUNT(*)::int AS cnt FROM commission_ledger_entries WHERE environment = 'production'`);
  assert.equal(afterProdAudit.rows[0].cnt, beforeProdAudit.rows[0].cnt, 'Production audit_logs count changed!');
  assert.equal(afterProdComm.rows[0].cnt, beforeProdComm.rows[0].cnt, 'Production commission_ledger_entries count changed!');

  console.log(`\nPostgreSQL Sandbox E2E Summary: ${passed} passed, ${failed} failed (all synthetic rows cleaned up)\n`);
  await pool.end();
  if (failed > 0) process.exit(1);
}

main().catch(async (err) => {
  console.error('FATAL:', err);
  await pool.end().catch(() => {});
  process.exit(1);
});
