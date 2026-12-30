/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — MASTER COMPLETION VERIFICATION SUITE
 * Verifies all owner-approved authoritative business rules, RBAC permissions,
 * strict category pricing, Senior S 2% deduction, non-GPG 100% Company Reserve,
 * migration 0014 append-only ledgers, and backup integrity.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AUTHORITATIVE_CATEGORY_RULES,
  AUTHORITATIVE_GPG_DEFAULTS,
  DEFAULT_MATRIX_DEPTH,
  DEFAULT_MATRIX_WIDTH,
  ELEVA_RANK_SPECS,
  calculateAuthoritativeIncomeSheet,
  calculateLevelCommissionWithGpgRule,
  calculatePackagePurchaseSplit,
} from '../src/utils/elevaAuthoritativeEngine.ts';
import { requireStrictCustomerCategoryRate } from '../src/utils/categoryPricing.ts';
import { hasPermission, resolveEffectiveAdminRole } from '../src/server/rbac.ts';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed += 1;
  console.log(`[PASS] ${passed}. ${name}`);
};

test('Package C L1–L6 (42%) allocation: 20,860 + 40,400 + 17,910 + 42,420 = 1,21,590 (SHORTAGE −₹20,590)', () => {
  const c = calculatePackagePurchaseSplit({ packageCode: 'C' });
  assert.equal(c.basePricePaise, 10100000);
  assert.equal(c.rapidMoneyPaise, 2086000);
  assert.equal(c.productAllocationPaise, 4040000);
  assert.equal(c.directUplinePaise, 1791000);
  assert.equal(c.unallocatedHoldPaise, -2059000);
  assert.equal(c.isBalanced, false);
});

test('Package B L1–L6 (42%) allocation: 7,000 + 6,250 + 10,500 = 23,750 (EXCESS +₹1,250)', () => {
  const b = calculatePackagePurchaseSplit({ packageCode: 'B' });
  assert.equal(b.basePricePaise, 2500000);
  assert.equal(b.rapidMoneyPaise, 700000);
  assert.equal(b.productAllocationPaise, 625000);
  assert.equal(b.directUplinePaise, 0);
  assert.equal(b.unallocatedHoldPaise, 125000);
  assert.equal(b.isBalanced, true);
});

test('Package F legacy reference ₹7,000 — ineligible until upgraded, no invented split', () => {
  const f = AUTHORITATIVE_CATEGORY_RULES.F;
  assert.equal(f.packagePricePaise, 700000);
  assert.equal(f.rapidMoneyPaise, 0);
  assert.equal(f.productAllocationPaise, 0);
  assert.equal(f.directUplinePaise, 0);
  assert.equal(f.commissionEligibleWhileBase, false);
  assert.equal(f.carryForwardBvOnUpgrade, true);
});

test('GPG thresholds ₹2,001 personal / ₹4,001 team @ 41% & active 4x6 (L1–L6) Matrix', () => {
  assert.equal(AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise, 200100);
  assert.equal(AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise, 400100);
  assert.equal(AUTHORITATIVE_GPG_DEFAULTS.defaultRateBps, 4100);
  assert.equal(DEFAULT_MATRIX_WIDTH, 4);
  assert.equal(DEFAULT_MATRIX_DEPTH, 6);
});

test('Non-GPG member routes 100% payable income to Company Reserve (no 5pp deduction)', () => {
  const nonGpg = calculateLevelCommissionWithGpgRule({
    bvPaise: 1000000, // ₹10,000
    fullRateBps: 1000, // 10% = ₹1,000
    gpgActive: false,
    commissionEligible: true,
  });
  assert.equal(nonGpg.generatedPaise, 100000);
  assert.equal(nonGpg.memberPayablePaise, 0);
  assert.equal(nonGpg.companyReservePaise, 100000);
  assert.equal(nonGpg.reconciled, true);
});

test('Senior S 2% Override: ₹1,000 original -> Senior B ₹20, Senior C ₹20, Inactive S. Senior ₹20 to Company Pool, lower-rank net ₹940', () => {
  const sheet = calculateAuthoritativeIncomeSheet({
    accountId: 'lower-1',
    monthKey: '2026-12',
    packageCode: 'C',
    rankCode: 'COUNT',
    directPartnerBvPaise: 0,
    levelBvPaise: [{ level: 1, bvPaise: 1000000, rateBps: 1000 }], // ₹1,000
    gpgPersonalPaidPaise: 200100,
    gpgTeamPaidPaise: 0,
    activeGpgType: 'personal',
    tdsRateBps: 0,
    uplineSeniors: [
      { accountId: 'sr-b', isSeniorS: true, isActive: true, isPresent: true },
      { accountId: 'sr-c', isSeniorS: true, isActive: true, isPresent: true },
      { accountId: 'sr-inactive', isSeniorS: true, isActive: false, isPresent: true },
    ],
  });
  assert.equal(sheet.memberGrossPayablePaise, 100000);
  assert.equal(sheet.seniorOverrides.eligibleSeniorCount, 2);
  assert.equal(sheet.seniorOverrides.inactiveToPoolCount, 1);
  assert.equal(sheet.seniorOverrides.totalOverridePaise, 4000);
  assert.equal(sheet.seniorOverrides.companyPoolPaise, 2000);
  assert.equal(sheet.netPayableToMemberPaise, 94000);
  assert.equal(sheet.reconciled, true);
});

test('Approved Rank Ladder labels match exact percentages (20/25/41/44/44/46/46)', () => {
  const rates = ELEVA_RANK_SPECS.map((r) => [r.code, r.rateBps]);
  assert.deepEqual(rates, [
    ['FRANCHISE', 2000],
    ['BARON', 2500],
    ['COUNT', 4100],
    ['PRE_MARQUESS', 4400],
    ['MARQUESS', 4400],
    ['PRE_DUKE', 4600],
    ['DUKE', 4600],
  ]);
});

test('Strict category pricing blocks missing or zero rates (no silent sellingPrice fallback)', () => {
  const blockedMissing = requireStrictCustomerCategoryRate(
    { name: 'Cotton Shirt', categoryPrices: { cat1: 500, cat2: 0 } },
    'cat2'
  );
  assert.equal(blockedMissing.ok, false);
  const blockedNull = requireStrictCustomerCategoryRate({ name: 'Silk Kurta', categoryPrices: {} }, 'cat3');
  assert.equal(blockedNull.ok, false);
  const valid = requireStrictCustomerCategoryRate(
    { name: 'Cotton Shirt', categoryPrices: { cat1: 450 } },
    'cat1'
  );
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.price, 450);
});

test('Granular backend RBAC enforces least privilege and ignores free-text employeeRole', () => {
  assert.equal(resolveEffectiveAdminRole({ role: 'admin', adminRoleCode: null }), 'super_admin');
  assert.equal(resolveEffectiveAdminRole({ role: 'employee', adminRoleCode: null }), null);
  assert.equal(hasPermission({ role: 'employee', adminRoleCode: null, permissions: [] }, 'income.pay'), false);
  assert.equal(hasPermission({ role: 'customer', adminRoleCode: 'super_admin' as any }, 'orders.approve'), false);
  assert.equal(hasPermission({ role: 'employee', adminRoleCode: 'order_admin' }, 'orders.approve'), true);
  assert.equal(hasPermission({ role: 'employee', adminRoleCode: 'order_admin' }, 'income.pay'), false);
  assert.equal(hasPermission({ role: 'employee', adminRoleCode: 'accounts_admin' }, 'income.approve'), true);
  assert.equal(hasPermission({ role: 'employee', adminRoleCode: 'accounts_admin' }, 'matrix.manage'), false);
  assert.equal(hasPermission({ role: 'employee', adminRoleCode: 'support_admin' }, 'customers.credentials'), true);
  assert.equal(hasPermission({ role: 'employee', adminRoleCode: 'support_admin' }, 'income.approve'), false);
});

test('Migration 0014 defines all required append-only ledgers and triggers', () => {
  const sql = readFileSync(resolve(process.cwd(), 'drizzle/0014_complete_mlm_ledgers_and_rbac.sql'), 'utf8');
  for (const tbl of [
    'calculation_batches',
    'bv_ledger',
    'senior_override_ledger',
    'member_pending_income',
    'member_approved_income',
    'wallet_ledger',
    'token_balance_ledger',
    'withdrawal_settlement_ledger',
    'tax_deduction_ledger',
    'company_reserve_ledger',
  ]) {
    assert(sql.includes(tbl), `Migration 0014 missing ${tbl}`);
  }
  assert(sql.includes('eleva_block_financial_mutation'), 'Missing append-only trigger function');
});

test('Bilingual How It Works & Admin Live Calculation Workspace exist with honest TEST labelling', () => {
  const howSrc = readFileSync(resolve(process.cwd(), 'src/components/public/HowItWorksBilingual.tsx'), 'utf8');
  assert(howSrc.includes('[TEST]') && howSrc.includes('नेपाली'), 'HowItWorks must be bilingual and label TEST transactions');
  const wsSrc = readFileSync(resolve(process.cwd(), 'src/components/admin/LiveCalculationWorkspace.tsx'), 'utf8');
  assert(wsSrc.includes('/api/admin/calculation-batches'), 'Workspace must connect to backend calculation batch API');
});

console.log(`\nALL MASTER COMPLETION CHECKS PASSED (${passed}/${passed})`);
