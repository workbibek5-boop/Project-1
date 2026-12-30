/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Bilingual "How It Works" (English + Nepali)
 *
 * Powered strictly by elevaAuthoritativeEngine.ts with clearly labelled [TEST]
 * transactions. Never represents sample values as live customer records.
 */

import React, { useMemo, useState } from 'react';
import { BookOpen, Globe } from 'lucide-react';
import {
  AUTHORITATIVE_CATEGORY_RULES,
  AUTHORITATIVE_GPG_DEFAULTS,
  calculateAuthoritativeIncomeSheet,
  calculatePackagePurchaseSplit,
  formatInrFromPaise,
} from '../../utils/elevaAuthoritativeEngine';

interface StepSpec {
  number: number;
  titleEn: string;
  titleNe: string;
  input: string;
  formula: string;
  result: string;
  ledgerRef: string;
  nextAction: string;
}

export const HowItWorksBilingual: React.FC = () => {
  const [lang, setLang] = useState<'en' | 'ne' | 'both'>('both');

  const steps: StepSpec[] = useMemo(() => {
    const pkgC = calculatePackagePurchaseSplit({ packageCode: 'C' });
    const pkgB = calculatePackagePurchaseSplit({ packageCode: 'B' });
    const seniorDemo = calculateAuthoritativeIncomeSheet({
      accountId: 'TEST-MEMBER-01',
      monthKey: '2026-12',
      packageCode: 'C',
      rankCode: 'COUNT',
      directPartnerBvPaise: 100000,
      levelBvPaise: [{ level: 1, bvPaise: 1000000, rateBps: 1000 }], // ₹1,000 test income
      gpgPersonalPaidPaise: AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise,
      gpgTeamPaidPaise: 0,
      activeGpgType: 'personal',
      tdsRateBps: 0,
      uplineSeniors: [
        { accountId: 'TEST-SR-B', label: 'Senior B [TEST]', isSeniorS: true, isActive: true, isPresent: true },
        { accountId: 'TEST-SR-C', label: 'Senior C [TEST]', isSeniorS: true, isActive: true, isPresent: true },
      ],
    });

    return [
      {
        number: 1,
        titleEn: 'Member ID Creation',
        titleNe: 'सदस्य आईडी सिर्जना',
        input: '[TEST] Payment verified by Accounts Admin for applicant.',
        formula: 'Verify Payment -> Generate Official User ID + One-Time Scrypt Temporary Password',
        result: '[TEST] ID C-9001 issued; forced password change active on first login.',
        ledgerRef: 'accounts / audit_logs',
        nextAction: 'Customer logs in and sets permanent password.',
      },
      {
        number: 2,
        titleEn: 'Sponsor & 4x6 Matrix Placement (L1–L6 Only)',
        titleNe: 'प्रायोजक र ४×६ म्याट्रिक्स स्थान (L1–L6 मात्र)',
        input: '[TEST] Sponsor = C-0001, Placement Parent = C-0002, Slot 1.',
        formula: 'Sponsor ≠ Placement Parent; active commission levels = L1–L6 (42% total, L7+ removed).',
        result: '[TEST] Member linked separately to Sponsor (direct) and Placement Parent (matrix).',
        ledgerRef: 'matrix_placements',
        nextAction: 'Record verified package purchase.',
      },
      {
        number: 3,
        titleEn: 'Package Purchase',
        titleNe: 'प्याकेज खरिद',
        input: `[TEST] Package C = ${formatInrFromPaise(pkgC.basePricePaise)} | Package B = ${formatInrFromPaise(pkgB.basePricePaise)} | Package F = ${formatInrFromPaise(AUTHORITATIVE_CATEGORY_RULES.F.packagePricePaise)}`,
        formula: 'C: 20,860 + 40,400 + 17,910 + 21,830 = 1,01,000 | B: 7,000 + 6,250 + 11,750 = 25,000',
        result: `[TEST] C Balanced: ${pkgC.isBalanced ? 'YES' : 'NO'} | B Balanced: ${pkgB.isBalanced ? 'YES' : 'NO'}`,
        ledgerRef: 'package_purchase_allocations',
        nextAction: 'Allocate product entitlement limit.',
      },
      {
        number: 4,
        titleEn: 'Product Entitlement',
        titleNe: 'उत्पादन अधिकार सीमा',
        input: '[TEST] Approved Limit = ₹1,00,000 | Used = ₹30,000 | Reserved = ₹20,000',
        formula: 'Available = Approved − Used Dispatched − Reserved Pending',
        result: '[TEST] Available Limit = ₹50,000 (orders exceeding ₹50,000 are blocked).',
        ledgerRef: 'customer_entitlements / package_limit_events',
        nextAction: 'Member places category-priced order.',
      },
      {
        number: 5,
        titleEn: 'Rebate (Rapid Money) Calculation',
        titleNe: 'रिबेट (रैपिड मनी) गणना',
        input: '[TEST] Package C or B verified purchase.',
        formula: 'C = ₹20,860 | B = ₹7,000 | F = ₹0',
        result: `[TEST] C Rapid Money = ${formatInrFromPaise(pkgC.rapidMoneyPaise)} | B Rapid Money = ${formatInrFromPaise(pkgB.rapidMoneyPaise)}`,
        ledgerRef: 'commission_ledger_entries (rapid_money)',
        nextAction: 'Post Sponsor direct income.',
      },
      {
        number: 6,
        titleEn: 'Direct Income',
        titleNe: 'प्रत्यक्ष आय (स्पोन्सर)',
        input: '[TEST] Package C paid purchase with valid Sponsor.',
        formula: 'Direct Upline goes strictly to Sponsor (never Matrix Placement Parent).',
        result: `[TEST] Package C Direct = ${formatInrFromPaise(pkgC.directUplinePaise)} | B Direct = Pending Confirmation`,
        ledgerRef: 'commission_ledger_entries (direct_upline)',
        nextAction: 'Verify order dispatch for BV.',
      },
      {
        number: 7,
        titleEn: 'BV Generation',
        titleNe: 'BV (बिजनेस भोल्युम) उत्पादन',
        input: '[TEST] Verified Order dispatched (excl. GST).',
        formula: 'Order Approved -> Billed -> Actual Dispatch -> Unique BV Entry',
        result: '[TEST] Partial dispatch posts only dispatched portion; duplicate BV blocked by order_id + seq.',
        ledgerRef: 'bv_ledger',
        nextAction: 'Update 3-month rolling BV.',
      },
      {
        number: 8,
        titleEn: 'Three-Month Rolling BV',
        titleNe: 'तीन महिने रोलिङ BV',
        input: '[TEST] Calendar months M, M-1, M-2 eligible team BV.',
        formula: 'Rolling 3M BV = SUM(eligible bv_ledger entries across 3 calendar months)',
        result: '[TEST] Marquess threshold >= ₹15,50,000 eligible mixed team BV.',
        ledgerRef: 'member_rank_states',
        nextAction: 'Evaluate rank qualification.',
      },
      {
        number: 9,
        titleEn: 'Rank Qualification',
        titleNe: 'रैंक योग्यता',
        input: '[TEST] Franchise 20% | Baron 25% | Count 41% | Pre-Marquess 44% | Marquess 44% | Pre-Duke 46% | Duke 46%',
        formula: 'Pre-Marquess = 4 unique direct C partners at Count 41%. Rank labels ≠ L1–L5 payout splits.',
        result: '[TEST] Qualification recorded without changing historical payout rules.',
        ledgerRef: 'member_rank_states',
        nextAction: 'Check monthly GPG renewal.',
      },
      {
        number: 10,
        titleEn: 'GPG Renewal',
        titleNe: 'GPG मासिक नवीकरण',
        input: '[TEST] Personal threshold = ₹2,500 | Team threshold = ₹4,500 | Rate = 41%.',
        formula: 'Monthly renewal checked strictly per calendar month; duplicates rejected.',
        result: `[TEST] Active Personal GPG threshold = ${formatInrFromPaise(AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise)} | Team = ${formatInrFromPaise(AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise)}`,
        ledgerRef: 'monthly_gpg_evaluations / gpg_renewals',
        nextAction: 'Filter recipients before L1–L5 payout.',
      },
      {
        number: 11,
        titleEn: 'Level Income (L1–L5)',
        titleNe: 'लेभल आय (L1–L5)',
        input: '[TEST] Confirmed versioned L1–L5 rates required.',
        formula: 'Level Share = Eligible BV × Approved Level Rate (L6 disabled by default).',
        result: '[TEST] Batch blocks automatically if L1–L5 % splits are missing or unconfirmed.',
        ledgerRef: 'matrix_level_rules_config / commission_ledger_entries',
        nextAction: 'Evaluate WTBV & Senior Override.',
      },
      {
        number: 12,
        titleEn: 'Whole Team BV Bonus (WTBV)',
        titleNe: 'होल टिम BV बोनस (WTBV)',
        input: '[TEST] Whole team eligible BV pool.',
        formula: 'Option A = Whole Team BV × approved rate (funding-gated).',
        result: '[TEST] Live release stays blocked until funding source is approved.',
        ledgerRef: 'calculation_batches',
        nextAction: 'Apply Senior S 2% Override.',
      },
      {
        number: 13,
        titleEn: 'Senior S 2% Override',
        titleNe: 'सिनियर S २% ओभरराइड',
        input: '[TEST] Original lower-rank income = ₹1,000.00 | 2 eligible Senior S (Active + Present).',
        formula: 'Senior B = 2% (₹20) | Senior C = 2% (₹20) | Member Net = ₹1,000 − ₹20 − ₹20',
        result: `[TEST] Seniors Total = ${formatInrFromPaise(seniorDemo.seniorOverrides.totalOverridePaise)} | Lower-Rank Net = ${formatInrFromPaise(seniorDemo.netPayableToMemberPaise)} (before TDS).`,
        ledgerRef: 'senior_override_ledger',
        nextAction: 'Route ineligible/non-GPG income to Company Reserve.',
      },
      {
        number: 14,
        titleEn: 'Company Reserve',
        titleNe: 'कम्पनी रिजर्भ',
        input: '[TEST] Non-GPG member or locked Package C (₹21,830) / Package B (₹11,750).',
        formula: 'Non-GPG payable income routes 100% to Company Reserve (NO 5 pp deduction).',
        result: '[TEST] Zero multi-path reallocation; balanced double-entry trail.',
        ledgerRef: 'company_reserve_ledger',
        nextAction: 'Compute member net income.',
      },
      {
        number: 15,
        titleEn: 'Net Income',
        titleNe: 'खुद आय (Net Income)',
        input: '[TEST] Gross Payable − Senior S Overrides − Confirmed TDS.',
        formula: 'TDS (10% vs 11.11%) remains configurable until tax sign-off.',
        result: '[TEST] Net income posted as PENDING (never auto-paid).',
        ledgerRef: 'tax_deduction_ledger / member_pending_income',
        nextAction: 'Admin generates calculation batch.',
      },
      {
        number: 16,
        titleEn: 'Admin Calculation Batch',
        titleNe: 'एडमिन गणना ब्याच',
        input: '[TEST] Payout month, scope, and rule snapshot.',
        formula: 'Versioned deterministic batch using elevaAuthoritativeEngine.',
        result: '[TEST] Inspect gross, deductions, reserve, excluded members, and warnings.',
        ledgerRef: 'calculation_batches',
        nextAction: 'Authorized Admin reviews and approves.',
      },
      {
        number: 17,
        titleEn: 'Admin Approval',
        titleNe: 'एडमिन स्वीकृति',
        input: '[TEST] Accounts Admin / Super Admin explicit approval.',
        formula: 'status: computed -> approved (blocked batches cannot be approved).',
        result: '[TEST] Pending income moved to member_approved_income.',
        ledgerRef: 'member_approved_income',
        nextAction: 'Credit approved member wallet.',
      },
      {
        number: 18,
        titleEn: 'Wallet Credit',
        titleNe: 'वालेट क्रेडिट',
        input: '[TEST] Approved income amount.',
        formula: 'New Balance = Previous Balance + Approved Credit (append-only).',
        result: '[TEST] Idempotent wallet credit prevents double-crediting.',
        ledgerRef: 'wallet_ledger',
        nextAction: 'Execute audited final payment.',
      },
      {
        number: 19,
        titleEn: 'Final Cash / Bank Payment',
        titleNe: 'अन्तिम नगद / बैंक भुक्तानी',
        input: '[TEST] Authorized payment action with bank/cash reference.',
        formula: 'Wallet Debit + Settlement Record (blocks overpayment).',
        result: '[TEST] Fully audited settlement recorded; duplicate reference blocked.',
        ledgerRef: 'withdrawal_settlement_ledger',
        nextAction: 'Cycle complete — archived permanently.',
      },
    ];
  }, []);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-stone-900">
              <BookOpen className="h-5 w-5 text-stone-700" />
              How It Works — English &amp; नेपाली
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              All examples below are clearly labelled <strong>[TEST]</strong> walkthrough calculations powered by the authoritative ELEVA TEXTILE PVT LTD engine — never live customer records.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-stone-50 p-1 text-xs font-semibold">
            <Globe className="ml-1.5 mr-1 h-3.5 w-3.5 text-stone-500" />
            {(['en', 'ne', 'both'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setLang(m)}
                className={`rounded px-2.5 py-1 ${
                  lang === m ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-200'
                }`}
              >
                {m === 'en' ? 'English' : m === 'ne' ? 'नेपाली' : 'Both'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {steps.map((s) => (
          <div key={s.number} className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-stone-900 text-xs font-bold text-white">
                {s.number}
              </span>
              <h3 className="text-sm font-bold text-stone-900">
                {lang === 'en' && s.titleEn}
                {lang === 'ne' && s.titleNe}
                {lang === 'both' && `${s.titleEn} / ${s.titleNe}`}
              </h3>
            </div>
            <dl className="mt-3 space-y-1.5 text-xs text-stone-700">
              <div><dt className="inline font-semibold text-stone-900">Input: </dt><dd className="inline">{s.input}</dd></div>
              <div><dt className="inline font-semibold text-stone-900">Formula: </dt><dd className="inline">{s.formula}</dd></div>
              <div><dt className="inline font-semibold text-stone-900">Actual Result: </dt><dd className="inline text-emerald-800">{s.result}</dd></div>
              <div><dt className="inline font-semibold text-stone-900">Ledger Ref: </dt><dd className="inline font-mono">{s.ledgerRef}</dd></div>
              <div><dt className="inline font-semibold text-stone-900">Next Action: </dt><dd className="inline">{s.nextAction}</dd></div>
            </dl>
          </div>
        ))}
      </div>
    </div>
  );
};
