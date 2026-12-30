/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Production-Grade Real Member Payout Service
 *
 * Covers Phases 1–6 cleanly without fabricating data, credentials, or tax rates:
 *   - Phase 1: Single authoritative PostgreSQL payable calculation (integer paise).
 *   - Phase 2: Encrypted bank account & KYC management with mandatory re-verification on change.
 *   - Phase 3: Maker-checker approval workflow, emergency payout stop, and atomic reservation release.
 *   - Phase 4: Provider-independent dispatch & raw-body HMAC-SHA256 webhook processing (idempotent).
 *   - Phase 5: TDS & compliance hold gate (never invents unapproved tax rates).
 *   - Phase 6: 6-way ledger-to-provider-to-settlement reconciliation with exception flagging.
 *
 * Safety invariants:
 *   - Production ALWAYS enforces CURRENT_APPROVAL_GATE_STATE (ownerApproved & realPayoutsEnabled).
 *   - Never marks a payout succeeded without verified provider confirmation.
 *   - Pending/timeout/unknown provider outcomes remain `pending_confirmation` (never paid).
 *   - Failed/reversed/rejected outcomes release the reservation EXACTLY ONCE.
 *   - Never logs plaintext account numbers, PAN, or secrets.
 */

import type { Pool, PoolClient } from 'pg';
import { CURRENT_APPROVAL_GATE_STATE } from '../config/ownerAuthorizationAudit.ts';
import {
  decryptSensitiveField,
  encryptSensitiveField,
  hashSensitiveIdentifier,
  isValidBankAccountNumber,
  isValidIfsc,
  isValidPan,
  maskAccountNumber,
  maskPan,
} from './bankCrypto.ts';
import { generateId, sha256Hex } from './crypto.ts';
import {
  UnconfiguredPayoutProviderAdapter,
  getRequiredProviderCredentialsReport,
  mapCashfreeV2Status,
  toCashfreeBeneficiaryId,
  toCashfreeTransferId,
  type PayoutProviderAdapter,
  type PayoutTransferMethod,
  type ProviderTransferStatus,
} from './payoutProviderAdapter.ts';

export interface PayoutServiceOptions {
  providerAdapter?: PayoutProviderAdapter;
  encryptionKeyOverride?: Buffer;
  /**
   * Optional gate override ONLY for isolated non-production (sandbox) automated tests.
   * For environment === 'production', CURRENT_APPROVAL_GATE_STATE is ALWAYS authoritative.
   */
  isolatedSandboxGateProvider?: () => { ownerApproved: boolean; realPayoutsEnabled: boolean };
  /**
   * Approved TDS configuration injected ONLY after Owner/CA sign-off.
   * When null/undefined, affected payouts stay on `compliance_hold` (no invented tax rates).
   */
  approvedTdsConfig?: {
    section: string;
    rateBps: number;
    panMissingRateBps?: number;
    approvedByOwner: boolean;
  } | null;
}

export interface AuthoritativePayableBreakdown {
  environment: 'production' | 'sandbox';
  accountId: string;
  currency: 'INR';
  grossEligiblePaise: number;
  levelIncomePaise: {
    l1: number;
    l2: number;
    l3: number;
    l4: number;
    l5: number;
    l6: number;
    total: number;
  };
  seniorOverrideEarnedPaise: number;
  approvedGrossIncomePaise: number;
  approvedAdjustmentsPaise: number;
  tdsDeductedPaise: number;
  otherApprovedDeductionsPaise: number;
  netPayablePaise: number;
  pendingAmountPaise: number;
  reservedAmountPaise: number;
  alreadyPaidPaise: number;
  remainingPayablePaise: number;
  availableForWithdrawalPaise: number;
  shortfallStatus: 'PENDING_OWNER_DECISION_B' | 'RECONCILED';
  formulaCheckPassed: boolean;
  sourceTrace: {
    memberPendingRows: number;
    memberApprovedRows: number;
    seniorOverrideRows: number;
    taxLedgerRows: number;
    openReservationRows: number;
    settledRows: number;
  };
}

export interface BankAccountMaskedView {
  id: string;
  accountId: string;
  bankVersion: number;
  accountHolderName: string;
  bankName: string;
  ifscCode: string;
  accountNumberMasked: string;
  panMasked: string | null;
  kycStatus: 'pending' | 'verified' | 'rejected';
  kycReference: string | null;
  verificationStatus: 'unverified' | 'verified' | 'rejected';
  verificationReference: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  updatedAt: string;
}

export class RealPayoutService {
  private readonly pool: Pool;
  private readonly adapter: PayoutProviderAdapter;
  private readonly encryptionKeyOverride?: Buffer;
  private readonly isolatedSandboxGateProvider?: () => { ownerApproved: boolean; realPayoutsEnabled: boolean };
  private readonly approvedTdsConfig?: PayoutServiceOptions['approvedTdsConfig'];

  constructor(pool: Pool, options?: PayoutServiceOptions) {
    this.pool = pool;
    this.adapter = options?.providerAdapter ?? new UnconfiguredPayoutProviderAdapter();
    this.encryptionKeyOverride = options?.encryptionKeyOverride;
    this.isolatedSandboxGateProvider = options?.isolatedSandboxGateProvider;
    this.approvedTdsConfig = options?.approvedTdsConfig ?? null;
  }

  private resolveGate(environment: 'production' | 'sandbox') {
    if (environment === 'production') {
      return {
        ownerApproved: Boolean(CURRENT_APPROVAL_GATE_STATE.ownerApproved),
        realPayoutsEnabled: Boolean(CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled),
      };
    }
    if (this.isolatedSandboxGateProvider) {
      const g = this.isolatedSandboxGateProvider();
      return { ownerApproved: Boolean(g.ownerApproved), realPayoutsEnabled: Boolean(g.realPayoutsEnabled) };
    }
    return {
      ownerApproved: Boolean(CURRENT_APPROVAL_GATE_STATE.ownerApproved),
      realPayoutsEnabled: Boolean(CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled),
    };
  }

  private async isEmergencyStopActive(client?: PoolClient): Promise<{ active: boolean; reason: string | null }> {
    const q = client ? client.query.bind(client) : this.pool.query.bind(this.pool);
    const res = await q(
      `SELECT is_enabled, reason FROM payout_system_controls WHERE control_key = 'emergency_payout_stop' LIMIT 1`
    );
    const row = res.rows[0];
    return { active: Boolean(row?.is_enabled), reason: row?.reason ? String(row.reason) : null };
  }

  async toggleEmergencyPayoutStop(params: { enabled: boolean; reason: string; actorId: string }) {
    const res = await this.pool.query(
      `INSERT INTO payout_system_controls (control_key, is_enabled, reason, updated_by, updated_at)
       VALUES ('emergency_payout_stop', $1, $2, $3, now())
       ON CONFLICT (control_key) DO UPDATE
         SET is_enabled = EXCLUDED.is_enabled,
             reason = EXCLUDED.reason,
             updated_by = EXCLUDED.updated_by,
             updated_at = now()
       RETURNING *`,
      [params.enabled, params.reason, params.actorId]
    );
    await this.pool.query(
      `INSERT INTO audit_logs (
         id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
       ) VALUES ($1, 'admin', $2, 'admin', 'EMERGENCY_PAYOUT_STOP_UPDATED', 'payout_system_controls', 'emergency_payout_stop', '{}'::jsonb, $3::jsonb)`,
      [
        generateId('aud'),
        params.actorId,
        JSON.stringify({ enabled: params.enabled, reason: params.reason }),
      ]
    );
    return res.rows[0];
  }

  // ---------------------------------------------------------------------------
  // PHASE 1: Authoritative Payable Calculation (integer paise, traceable)
  // ---------------------------------------------------------------------------
  async calculateAuthoritativeMemberPayable(
    environment: 'production' | 'sandbox',
    accountId: string
  ): Promise<AuthoritativePayableBreakdown> {
    const [pendingRes, approvedRes, seniorRes, taxRes, reserveRes, settledRes, levelBatchRes] = await Promise.all([
      this.pool.query(
        `SELECT COUNT(*)::int AS cnt,
                COALESCE(SUM(CASE WHEN a.id IS NULL THEN p.gross_amount_paise ELSE 0 END), 0)::text AS pending_gross,
                COALESCE(SUM(CASE WHEN a.id IS NULL THEN p.net_amount_paise ELSE 0 END), 0)::text AS pending_net,
                COALESCE(SUM(p.senior_override_deducted_paise), 0)::text AS senior_deducted,
                COALESCE(SUM(p.tax_deducted_paise), 0)::text AS tax_deducted_in_pending
         FROM member_pending_income p
         LEFT JOIN member_approved_income a ON a.pending_income_id = p.id
         WHERE p.environment = $1 AND p.account_id = $2`,
        [environment, accountId]
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS cnt,
                COALESCE(SUM(amount_paise), 0)::text AS approved_net_sum
         FROM member_approved_income
         WHERE environment = $1 AND account_id = $2`,
        [environment, accountId]
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS cnt,
                COALESCE(SUM(override_amount_paise), 0)::text AS senior_earned
         FROM senior_override_ledger
         WHERE environment = $1 AND senior_account_id = $2 AND status IN ('approved', 'posted')`,
        [environment, accountId]
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS cnt,
                COALESCE(SUM(tax_amount_paise), 0)::text AS tds_sum
         FROM tax_deduction_ledger
         WHERE environment = $1 AND account_id = $2`,
        [environment, accountId]
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS cnt,
                COALESCE(SUM(r.amount_paise), 0)::text AS reserved_sum
         FROM withdrawal_settlement_ledger r
         WHERE r.environment = $1 AND r.account_id = $2 AND r.status = 'requested'
           AND NOT EXISTS (
             SELECT 1 FROM withdrawal_settlement_ledger c
             WHERE c.reversal_of_id = r.id AND c.status IN ('rejected', 'settled', 'failed', 'reversed')
           )`,
        [environment, accountId]
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS cnt,
                COALESCE(SUM(amount_paise), 0)::text AS paid_sum
         FROM withdrawal_settlement_ledger
         WHERE environment = $1 AND account_id = $2 AND status = 'settled'`,
        [environment, accountId]
      ),
      this.pool.query(
        `SELECT summary_jsonb
         FROM calculation_batches
         WHERE environment = $1 AND status IN ('computed', 'approved', 'paid')
         ORDER BY created_at DESC LIMIT 25`,
        [environment]
      ),
    ]);

    const levels = { l1: 0, l2: 0, l3: 0, l4: 0, l5: 0, l6: 0, total: 0 };
    for (const batchRow of levelBatchRes.rows) {
      const members = Array.isArray(batchRow.summary_jsonb?.members) ? batchRow.summary_jsonb.members : [];
      const me = members.find((m: any) => m?.accountId === accountId);
      if (me && Array.isArray(me.levelBreakdown)) {
        for (const lb of me.levelBreakdown) {
          const lvl = Number(lb.level);
          const amt = Math.max(0, Math.round(Number(lb.payableToMemberPaise || 0)));
          if (lvl >= 1 && lvl <= 6) {
            const key = `l${lvl}` as 'l1' | 'l2' | 'l3' | 'l4' | 'l5' | 'l6';
            levels[key] += amt;
            levels.total += amt;
          }
        }
      }
    }

    const pendingAmountPaise = Math.max(0, Number(pendingRes.rows[0]?.pending_net || 0));
    const pendingGrossPaise = Math.max(0, Number(pendingRes.rows[0]?.pending_gross || 0));
    const approvedIncomeSum = Math.max(0, Number(approvedRes.rows[0]?.approved_net_sum || 0));
    const seniorOverrideEarnedPaise = Math.max(0, Number(seniorRes.rows[0]?.senior_earned || 0));
    const taxLedgerSum = Math.max(0, Number(taxRes.rows[0]?.tds_sum || 0));
    const otherApprovedDeductionsPaise = 0; // Only non-zero when Owner approves explicit deduction entries.
    const approvedAdjustmentsPaise = 0;
    const reservedAmountPaise = Math.max(0, Number(reserveRes.rows[0]?.reserved_sum || 0));
    const alreadyPaidPaise = Math.max(0, Number(settledRes.rows[0]?.paid_sum || 0));

    // Traceable net payable formula:
    // Approved Gross = approvedIncomeSum + seniorOverrideEarnedPaise + taxLedgerSum (since member_approved_income stores post-TDS net, adding back taxLedgerSum shows gross->TDS->net transparently).
    const approvedGrossIncomePaise = approvedIncomeSum + seniorOverrideEarnedPaise + taxLedgerSum + otherApprovedDeductionsPaise;
    const netPayablePaise = Math.max(
      0,
      approvedGrossIncomePaise - taxLedgerSum - otherApprovedDeductionsPaise + approvedAdjustmentsPaise
    );
    const remainingPayablePaise = Math.max(0, netPayablePaise - alreadyPaidPaise);
    const availableForWithdrawalPaise = Math.max(0, netPayablePaise - reservedAmountPaise - alreadyPaidPaise);

    const formulaCheckPassed =
      netPayablePaise === approvedGrossIncomePaise - (taxLedgerSum + otherApprovedDeductionsPaise) + approvedAdjustmentsPaise &&
      availableForWithdrawalPaise >= 0;

    return {
      environment,
      accountId,
      currency: 'INR',
      grossEligiblePaise: approvedGrossIncomePaise + pendingGrossPaise,
      levelIncomePaise: levels,
      seniorOverrideEarnedPaise,
      approvedGrossIncomePaise,
      approvedAdjustmentsPaise,
      tdsDeductedPaise: taxLedgerSum,
      otherApprovedDeductionsPaise,
      netPayablePaise,
      pendingAmountPaise,
      reservedAmountPaise,
      alreadyPaidPaise,
      remainingPayablePaise,
      availableForWithdrawalPaise,
      shortfallStatus: 'PENDING_OWNER_DECISION_B',
      formulaCheckPassed,
      sourceTrace: {
        memberPendingRows: Number(pendingRes.rows[0]?.cnt || 0),
        memberApprovedRows: Number(approvedRes.rows[0]?.cnt || 0),
        seniorOverrideRows: Number(seniorRes.rows[0]?.cnt || 0),
        taxLedgerRows: Number(taxRes.rows[0]?.cnt || 0),
        openReservationRows: Number(reserveRes.rows[0]?.cnt || 0),
        settledRows: Number(settledRes.rows[0]?.cnt || 0),
      },
    };
  }

  // ---------------------------------------------------------------------------
  // PHASE 2: Encrypted Member Bank Account & KYC (mandatory re-verification)
  // ---------------------------------------------------------------------------
  private mapMaskedBank(row: any): BankAccountMaskedView {
    return {
      id: String(row.id),
      accountId: String(row.account_id),
      bankVersion: Number(row.bank_version || 1),
      accountHolderName: String(row.account_holder_name),
      bankName: String(row.bank_name),
      ifscCode: String(row.ifsc_code),
      accountNumberMasked: `XXXXXX${String(row.account_number_last4 || '')}`,
      panMasked: row.pan_last4 ? `XXXXXX${String(row.pan_last4)}` : null,
      kycStatus: row.kyc_status || 'pending',
      kycReference: row.kyc_reference || null,
      verificationStatus: row.verification_status || 'unverified',
      verificationReference: row.verification_reference || null,
      verifiedBy: row.verified_by || null,
      verifiedAt: row.verified_at ? new Date(row.verified_at).toISOString() : null,
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    };
  }

  async getMemberBankAccountMasked(accountId: string): Promise<BankAccountMaskedView | null> {
    const res = await this.pool.query(
      `SELECT id, account_id, bank_version, account_holder_name, bank_name, ifsc_code,
              account_number_last4, pan_last4, kyc_status, kyc_reference,
              verification_status, verification_reference, verified_by, verified_at, updated_at
       FROM member_bank_accounts
       WHERE account_id = $1 AND is_active = true
       LIMIT 1`,
      [accountId]
    );
    return res.rows[0] ? this.mapMaskedBank(res.rows[0]) : null;
  }

  /**
   * Customer creates/updates bank details.
   * Security invariant: ALWAYS encrypts at rest, ALWAYS bumps bank_version, and ALWAYS
   * resets verification_status='unverified' (customers can NEVER self-verify).
   */
  async upsertMemberBankAccount(input: {
    accountId: string;
    accountHolderName: string;
    bankName: string;
    ifscCode: string;
    accountNumber: string;
    pan?: string | null;
    actorId: string;
    actorRole: 'customer' | 'admin';
  }) {
    const cleanIfsc = String(input.ifscCode || '').trim().toUpperCase();
    const cleanAcct = String(input.accountNumber || '').replace(/\s+/g, '');
    const cleanPan = input.pan ? String(input.pan).trim().toUpperCase() : null;

    if (!isValidIfsc(cleanIfsc)) {
      return { ok: false as const, status: 400 as const, code: 'INVALID_IFSC' as const, error: 'Invalid Indian IFSC format (expected e.g. HDFC0001234).' };
    }
    if (!isValidBankAccountNumber(cleanAcct)) {
      return { ok: false as const, status: 400 as const, code: 'INVALID_ACCOUNT_NUMBER' as const, error: 'Bank account number must be 9 to 18 digits.' };
    }
    if (cleanPan && !isValidPan(cleanPan)) {
      return { ok: false as const, status: 400 as const, code: 'INVALID_PAN' as const, error: 'Invalid Indian PAN format (expected e.g. ABCDE1234F).' };
    }

    const encryptedAcct = encryptSensitiveField(cleanAcct, this.encryptionKeyOverride);
    const last4 = cleanAcct.slice(-4);
    const acctHash = hashSensitiveIdentifier(cleanAcct);
    const encryptedPan = cleanPan ? encryptSensitiveField(cleanPan, this.encryptionKeyOverride) : null;
    const panLast4 = cleanPan ? cleanPan.slice(-4) : null;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(
        `SELECT * FROM member_bank_accounts WHERE account_id = $1 LIMIT 1 FOR UPDATE`,
        [input.accountId]
      );
      const existing = existingRes.rows[0];
      const nextVersion = existing ? Number(existing.bank_version || 1) + 1 : 1;

      let savedRow: any;
      if (existing) {
        const upd = await client.query(
          `UPDATE member_bank_accounts
           SET bank_version = $2,
               account_holder_name = $3,
               bank_name = $4,
               ifsc_code = $5,
               account_number_encrypted = $6,
               account_number_last4 = $7,
               account_number_hash = $8,
               pan_encrypted = COALESCE($9, pan_encrypted),
               pan_last4 = COALESCE($10, pan_last4),
               verification_status = 'unverified',
               verification_reference = NULL,
               verified_by = NULL,
               verified_at = NULL,
               kyc_status = CASE WHEN $9 IS NOT NULL THEN 'pending' ELSE kyc_status END,
               updated_by = $11,
               updated_at = now()
           WHERE account_id = $1
           RETURNING *`,
          [
            input.accountId,
            nextVersion,
            input.accountHolderName.trim(),
            input.bankName.trim(),
            cleanIfsc,
            encryptedAcct,
            last4,
            acctHash,
            encryptedPan,
            panLast4,
            input.actorId,
          ]
        );
        savedRow = upd.rows[0];
      } else {
        const ins = await client.query(
          `INSERT INTO member_bank_accounts (
             id, account_id, bank_version, account_holder_name, bank_name, ifsc_code,
             account_number_encrypted, account_number_last4, account_number_hash,
             pan_encrypted, pan_last4, kyc_status, verification_status, updated_by
           ) VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9, $10, 'pending', 'unverified', $11)
           RETURNING *`,
          [
            generateId('mba'),
            input.accountId,
            input.accountHolderName.trim(),
            input.bankName.trim(),
            cleanIfsc,
            encryptedAcct,
            last4,
            acctHash,
            encryptedPan,
            panLast4,
            input.actorId,
          ]
        );
        savedRow = ins.rows[0];
      }

      // Log strictly masked details (never plaintext account number or PAN!).
      await client.query(
        `INSERT INTO audit_logs (
           id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
         ) VALUES ($1, $2, $3, $4, 'BANK_ACCOUNT_UPDATED_REVERIFICATION_REQUIRED', 'member_bank_accounts', $5, $6::jsonb, $7::jsonb)`,
        [
          generateId('aud'),
          input.actorRole,
          input.actorId,
          input.actorRole,
          savedRow.id,
          JSON.stringify({ previousVersion: existing ? Number(existing.bank_version) : 0 }),
          JSON.stringify({
            bankVersion: nextVersion,
            ifscCode: cleanIfsc,
            accountNumberMasked: maskAccountNumber(cleanAcct),
            panMasked: maskPan(cleanPan),
            verificationStatus: 'unverified',
          }),
        ]
      );

      await client.query('COMMIT');
      return { ok: true as const, status: existing ? 200 : 201, bankAccount: this.mapMaskedBank(savedRow) };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async verifyMemberBankAccount(input: {
    accountId: string;
    verificationStatus: 'verified' | 'rejected';
    verificationReference: string;
    kycStatus: 'verified' | 'rejected' | 'pending';
    kycReference?: string | null;
    actorId: string;
  }) {
    if (input.actorId === input.accountId) {
      return {
        ok: false as const,
        status: 403 as const,
        code: 'SELF_VERIFICATION_FORBIDDEN' as const,
        error: 'Members cannot verify their own bank account or KYC.',
      };
    }
    const cleanRef = String(input.verificationReference || '').trim();
    if (cleanRef.length < 4) {
      return { ok: false as const, status: 400 as const, code: 'INVALID_VERIFICATION_REF' as const, error: 'A genuine verification reference is required.' };
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(
        `UPDATE member_bank_accounts
         SET verification_status = $2,
             verification_reference = $3,
             kyc_status = $4,
             kyc_reference = COALESCE($5, kyc_reference),
             verified_by = $6,
             verified_at = now(),
             updated_by = $6,
             updated_at = now()
         WHERE account_id = $1
         RETURNING *`,
        [
          input.accountId,
          input.verificationStatus,
          cleanRef,
          input.kycStatus,
          input.kycReference || null,
          input.actorId,
        ]
      );
      if (!res.rows[0]) {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 404 as const, code: 'BANK_ACCOUNT_NOT_FOUND' as const, error: 'Bank account record not found.' };
      }
      await client.query(
        `INSERT INTO audit_logs (
           id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
         ) VALUES ($1, 'admin', $2, 'admin', 'BANK_ACCOUNT_VERIFICATION_UPDATED', 'member_bank_accounts', $3, '{}'::jsonb, $4::jsonb)`,
        [
          generateId('aud'),
          input.actorId,
          res.rows[0].id,
          JSON.stringify({
            verificationStatus: input.verificationStatus,
            kycStatus: input.kycStatus,
            verificationReference: cleanRef,
            bankVersion: Number(res.rows[0].bank_version || 1),
          }),
        ]
      );
      await client.query('COMMIT');
      return { ok: true as const, status: 200 as const, bankAccount: this.mapMaskedBank(res.rows[0]) };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  // ---------------------------------------------------------------------------
  // PHASE 5: TDS & Compliance Evaluation (never invents tax rates)
  // ---------------------------------------------------------------------------
  evaluateTdsComplianceStatus(grossAmountPaise: number, kycVerified: boolean, hasPan: boolean) {
    if (!this.approvedTdsConfig || !this.approvedTdsConfig.approvedByOwner) {
      return {
        complianceStatus: 'compliance_hold' as const,
        complianceReason: 'PENDING_TDS_COMPLIANCE_APPROVAL: Applicable TDS section, rate, threshold, and CA sign-off are not yet approved by the Owner.',
        tdsAmountPaise: 0,
        netPayoutPaise: grossAmountPaise,
      };
    }
    if (!kycVerified) {
      return {
        complianceStatus: 'compliance_hold' as const,
        complianceReason: 'KYC_NOT_VERIFIED: Member KYC verification must be completed before payout.',
        tdsAmountPaise: 0,
        netPayoutPaise: grossAmountPaise,
      };
    }
    const rateBps = hasPan
      ? this.approvedTdsConfig.rateBps
      : (this.approvedTdsConfig.panMissingRateBps ?? this.approvedTdsConfig.rateBps);
    const tdsAmountPaise = Math.round((Math.max(0, grossAmountPaise) * Math.max(0, rateBps)) / 10000);
    return {
      complianceStatus: 'clear' as const,
      complianceReason: null,
      tdsAmountPaise,
      netPayoutPaise: Math.max(0, grossAmountPaise - tdsAmountPaise),
    };
  }

  // ---------------------------------------------------------------------------
  // PHASE 3: Maker-Checker Payout Instructions & Atomic Dispatch
  // ---------------------------------------------------------------------------
  async submitPayoutInstruction(input: {
    withdrawalRequestId: string;
    makerId: string;
    paymentMethod?: PayoutTransferMethod;
  }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const reqRes = await client.query(
        `SELECT * FROM withdrawal_settlement_ledger WHERE id = $1 LIMIT 1 FOR UPDATE`,
        [input.withdrawalRequestId]
      );
      const wReq = reqRes.rows[0];
      if (!wReq) {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 404 as const, code: 'WITHDRAWAL_NOT_FOUND' as const, error: 'Withdrawal request not found.' };
      }
      if (wReq.status !== 'requested') {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 409 as const, code: 'INVALID_WITHDRAWAL_STATUS' as const, error: `Cannot create instruction from withdrawal in "${wReq.status}" status.` };
      }
      const dupRes = await client.query(
        `SELECT id, instruction_ref FROM payout_instructions WHERE withdrawal_request_id = $1 LIMIT 1`,
        [wReq.id]
      );
      if (dupRes.rows[0]) {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 409 as const, code: 'DUPLICATE_PAYOUT_INSTRUCTION' as const, error: `Payout instruction ${dupRes.rows[0].instruction_ref} already exists for this withdrawal.` };
      }

      const bankRes = await client.query(
        `SELECT * FROM member_bank_accounts WHERE account_id = $1 AND is_active = true LIMIT 1 FOR UPDATE`,
        [wReq.account_id]
      );
      const bank = bankRes.rows[0];
      if (!bank || bank.verification_status !== 'verified') {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 400 as const, code: 'BANK_UNVERIFIED' as const, error: 'Member bank account must be verified before creating a payout instruction.' };
      }

      const grossPaise = Number(wReq.amount_paise);
      const compliance = this.evaluateTdsComplianceStatus(
        grossPaise,
        bank.kyc_status === 'verified',
        Boolean(bank.pan_last4)
      );

      const id = generateId('pi');
      const ref = `PI-${String(wReq.environment === 'sandbox' ? 'SBX' : 'PRD')}-${id.slice(-8).toUpperCase()}`;
      const idempotencyKey = `pi::${wReq.environment}::${wReq.id}::v${bank.bank_version}`;
      const ins = await client.query(
        `INSERT INTO payout_instructions (
           id, instruction_ref, environment, withdrawal_request_id, account_id,
           bank_account_id, bank_version, gross_amount_paise, tds_amount_paise,
           deductions_amount_paise, net_payout_paise, payment_method, provider_name,
           idempotency_key, maker_id, compliance_status, compliance_reason, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11, $12, $13, $14, $15, $16, 'pending_checker')
         RETURNING *`,
        [
          id,
          ref,
          wReq.environment,
          wReq.id,
          wReq.account_id,
          bank.id,
          Number(bank.bank_version || 1),
          grossPaise,
          compliance.tdsAmountPaise,
          compliance.netPayoutPaise,
          input.paymentMethod || wReq.payment_method || 'bank_transfer',
          this.adapter.providerName,
          idempotencyKey,
          input.makerId,
          compliance.complianceStatus,
          compliance.complianceReason,
        ]
      );

      await client.query(
        `INSERT INTO audit_logs (
           id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
         ) VALUES ($1, 'admin', $2, 'admin', 'PAYOUT_INSTRUCTION_CREATED', 'payout_instructions', $3, '{}'::jsonb, $4::jsonb)`,
        [
          generateId('aud'),
          input.makerId,
          id,
          JSON.stringify({
            instructionRef: ref,
            bankVersion: Number(bank.bank_version || 1),
            complianceStatus: compliance.complianceStatus,
            grossPaise,
            tdsPaise: compliance.tdsAmountPaise,
            netPaise: compliance.netPayoutPaise,
          }),
        ]
      );

      await client.query('COMMIT');
      return { ok: true as const, status: 201 as const, instruction: ins.rows[0] };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async approvePayoutInstructionChecker(input: { instructionId: string; checkerId: string }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(
        `SELECT * FROM payout_instructions WHERE id = $1 LIMIT 1 FOR UPDATE`,
        [input.instructionId]
      );
      const pi = res.rows[0];
      if (!pi) {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 404 as const, code: 'NOT_FOUND' as const, error: 'Payout instruction not found.' };
      }
      if (pi.maker_id === input.checkerId || pi.account_id === input.checkerId) {
        await client.query('ROLLBACK');
        return {
          ok: false as const,
          status: 403 as const,
          code: 'SELF_APPROVAL_FORBIDDEN' as const,
          error: 'Maker-checker violation: the maker or recipient cannot approve their own payout instruction.',
        };
      }
      if (pi.status !== 'pending_checker') {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 409 as const, code: 'INVALID_STATUS' as const, error: `Instruction in "${pi.status}" status cannot be checker-approved.` };
      }
      const bankRes = await client.query(
        `SELECT bank_version, verification_status, kyc_status FROM member_bank_accounts WHERE id = $1 LIMIT 1`,
        [pi.bank_account_id]
      );
      const bank = bankRes.rows[0];
      if (!bank || Number(bank.bank_version) !== Number(pi.bank_version) || bank.verification_status !== 'verified') {
        await client.query('ROLLBACK');
        return {
          ok: false as const,
          status: 409 as const,
          code: 'BANK_CHANGED_REVERIFICATION_REQUIRED' as const,
          error: 'Bank account details changed or lost verification after instruction creation. Re-verify and create a new instruction.',
        };
      }

      const upd = await client.query(
        `UPDATE payout_instructions
         SET checker_id = $2, checker_approved_at = now(), status = 'approved', updated_at = now()
         WHERE id = $1 RETURNING *`,
        [pi.id, input.checkerId]
      );
      await client.query(
        `INSERT INTO audit_logs (
           id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
         ) VALUES ($1, 'admin', $2, 'admin', 'PAYOUT_INSTRUCTION_CHECKER_APPROVED', 'payout_instructions', $3, $4::jsonb, $5::jsonb)`,
        [
          generateId('aud'),
          input.checkerId,
          pi.id,
          JSON.stringify({ previousStatus: 'pending_checker' }),
          JSON.stringify({ status: 'approved', makerId: pi.maker_id, checkerId: input.checkerId, payoutDispatched: false }),
        ]
      );
      await client.query('COMMIT');
      return { ok: true as const, status: 200 as const, instruction: upd.rows[0] };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Release reservation EXACTLY ONCE on failed/reversed/rejected payout via append-only child row.
   */
  private async releaseReservationOnce(client: PoolClient, pi: any, reason: string, actorId: string) {
    if (pi.reservation_released_at) return false;
    const relKey = `wrel::${pi.withdrawal_request_id}`;
    const existing = await client.query(
      `SELECT id FROM withdrawal_settlement_ledger WHERE idempotency_key = $1 LIMIT 1`,
      [relKey]
    );
    if (existing.rows[0]) return false;
    await client.query(
      `INSERT INTO withdrawal_settlement_ledger (
         id, tx_ref, environment, account_id, wallet_ledger_id, calculation_batch_id,
         amount_paise, payment_method, payment_reference, status, idempotency_key,
         reversal_of_id, paid_by, notes
       ) VALUES ($1, $2, $3, $4, NULL, NULL, $5, $6, $7, 'rejected', $8, $9, $10, $11)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        generateId('wdr'),
        `WRL-${String(pi.instruction_ref).slice(-10)}`,
        pi.environment,
        pi.account_id,
        String(pi.gross_amount_paise),
        pi.payment_method,
        pi.instruction_ref,
        relKey,
        pi.withdrawal_request_id,
        actorId,
        `Reservation released: ${reason}`,
      ]
    );
    await client.query(
      `UPDATE payout_instructions SET reservation_released_at = now(), updated_at = now() WHERE id = $1`,
      [pi.id]
    );
    return true;
  }

  async dispatchPayoutToProvider(input: { instructionId: string; actorId: string }) {
    const client = await this.pool.connect();
    let pi: any;
    let bank: any;
    try {
      await client.query('BEGIN');
      const emergency = await this.isEmergencyStopActive(client);
      if (emergency.active) {
        await client.query('ROLLBACK');
        return {
          ok: false as const,
          status: 503 as const,
          code: 'EMERGENCY_PAYOUT_STOP_ACTIVE' as const,
          error: `Emergency payout suspension is active: ${emergency.reason || 'All disbursements paused.'}`,
        };
      }

      const res = await client.query(
        `SELECT * FROM payout_instructions WHERE id = $1 LIMIT 1 FOR UPDATE`,
        [input.instructionId]
      );
      pi = res.rows[0];
      if (!pi) {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 404 as const, code: 'NOT_FOUND' as const, error: 'Payout instruction not found.' };
      }

      const env: 'production' | 'sandbox' = pi.environment === 'sandbox' ? 'sandbox' : 'production';
      const gate = this.resolveGate(env);
      if (!gate.ownerApproved || !gate.realPayoutsEnabled) {
        await client.query('ROLLBACK');
        return {
          ok: false as const,
          status: 403 as const,
          code: 'PAYOUT_GATE_LOCKED' as const,
          error: 'Backend payout gate is locked (ownerApproved & realPayoutsEnabled must both be true).',
        };
      }
      if (pi.status !== 'approved') {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 409 as const, code: 'INVALID_STATUS' as const, error: `Instruction in "${pi.status}" status cannot be dispatched.` };
      }
      if (!pi.checker_id || pi.checker_id === pi.maker_id) {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 403 as const, code: 'MAKER_CHECKER_REQUIRED' as const, error: 'Independent checker approval is required before dispatch.' };
      }
      if (pi.compliance_status !== 'clear') {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 409 as const, code: 'COMPLIANCE_HOLD' as const, error: pi.compliance_reason || 'Instruction is on TDS/KYC compliance hold.' };
      }

      const bankRes = await client.query(
        `SELECT * FROM member_bank_accounts WHERE id = $1 LIMIT 1`,
        [pi.bank_account_id]
      );
      bank = bankRes.rows[0];
      if (!bank || Number(bank.bank_version) !== Number(pi.bank_version) || bank.verification_status !== 'verified') {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 409 as const, code: 'BANK_CHANGED_REVERIFICATION_REQUIRED' as const, error: 'Bank details changed or unverified after approval. Dispatch aborted.' };
      }

      await client.query(`UPDATE payout_instructions SET status = 'processing', updated_at = now() WHERE id = $1`, [pi.id]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    // Call provider strictly outside DB transaction lock.
    let decryptedAcct: string | undefined;
    try {
      if (this.adapter.isConfigured()) {
        decryptedAcct = decryptSensitiveField(bank.account_number_encrypted, this.encryptionKeyOverride);
      }
    } catch {
      decryptedAcct = undefined;
    }

    let providerResp;
    try {
      providerResp = await this.adapter.initiateTransfer({
        instructionRef: pi.instruction_ref,
        idempotencyKey: pi.idempotency_key,
        environment: pi.environment,
        amountPaise: Number(pi.net_payout_paise),
        currency: 'INR',
        method: pi.payment_method,
        beneficiaryId: toCashfreeBeneficiaryId(pi.account_id, Number(pi.bank_version || 1)),
        beneficiary: {
          accountHolderName: bank.account_holder_name,
          bankName: bank.bank_name,
          ifscCode: bank.ifsc_code,
          accountNumberMasked: `XXXXXX${bank.account_number_last4}`,
          accountNumberPlaintext: decryptedAcct,
        },
        narration: `ELEVA payout ${pi.instruction_ref}`,
      });
    } catch (err: any) {
      providerResp = {
        providerName: this.adapter.providerName,
        providerTxnId: null,
        status: 'timeout' as const,
        errorMessage: err?.message || 'Provider network timeout',
        confirmedByProvider: false,
      };
    }

    // Never mark succeeded without verified provider confirmation!
    return this.applyProviderOutcome(pi.id, providerResp, input.actorId);
  }

  private async applyProviderOutcome(
    instructionId: string,
    providerResp: {
      providerName: string;
      providerTxnId: string | null;
      utr?: string | null;
      status: ProviderTransferStatus;
      errorMessage?: string;
      confirmedByProvider: boolean;
    },
    actorId: string
  ) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const piRes = await client.query(`SELECT * FROM payout_instructions WHERE id = $1 LIMIT 1 FOR UPDATE`, [instructionId]);
      const pi = piRes.rows[0];
      if (!pi) {
        await client.query('ROLLBACK');
        return { ok: false as const, status: 404 as const, code: 'NOT_FOUND' as const, error: 'Instruction not found.' };
      }
      // Prevent duplicate confirmation OR out-of-order pending/timeout from downgrading a settled payout.
      if (
        pi.status === 'succeeded' &&
        (providerResp.status === 'succeeded' || providerResp.status === 'pending' || providerResp.status === 'timeout')
      ) {
        await client.query('COMMIT');
        return { ok: true as const, status: 200 as const, idempotentReplay: true, instruction: pi, providerStatus: pi.status };
      }

      if (providerResp.status === 'succeeded' && providerResp.confirmedByProvider && providerResp.providerTxnId) {
        const balRes = await client.query(
          `SELECT balance_after_paise::text AS balance_after_paise FROM wallet_ledger
           WHERE environment = $1 AND account_id = $2
           ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`,
          [pi.environment, pi.account_id]
        );
        const prevBal = BigInt(balRes.rows[0]?.balance_after_paise || 0);
        const debitAmt = BigInt(pi.gross_amount_paise);
        const nextBal = prevBal >= debitAmt ? prevBal - debitAmt : BigInt(0);
        const wlId = generateId('wl');
        await client.query(
          `INSERT INTO wallet_ledger (
             id, tx_ref, environment, account_id, entry_direction, amount_paise,
             balance_after_paise, status, idempotency_key, actor_id, reason
           ) VALUES ($1, $2, $3, $4, 'debit', $5, $6, 'posted', $7, $8, $9)
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            wlId,
            `WL-DR-${pi.instruction_ref}`,
            pi.environment,
            pi.account_id,
            debitAmt.toString(),
            nextBal.toString(),
            `wl::pi::${pi.id}`,
            actorId,
            `Confirmed provider payout ${providerResp.providerTxnId} (${pi.instruction_ref})`,
          ]
        );
        const wslId = generateId('wsl');
        const utrSuffix = providerResp.utr ? ` UTR: ${providerResp.utr}.` : '';
        await client.query(
          `INSERT INTO withdrawal_settlement_ledger (
             id, tx_ref, environment, account_id, wallet_ledger_id, amount_paise,
             payment_method, payment_reference, status, idempotency_key, reversal_of_id, paid_by, notes
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'settled', $9, $10, $11, $12)
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            wslId,
            `WSL-${pi.instruction_ref}`,
            pi.environment,
            pi.account_id,
            wlId,
            String(pi.gross_amount_paise),
            pi.payment_method,
            providerResp.providerTxnId,
            `wsl::pi::${pi.id}`,
            pi.withdrawal_request_id,
            actorId,
            `Provider confirmed net ${pi.net_payout_paise} paise (TDS ${pi.tds_amount_paise} paise).${utrSuffix}`,
          ]
        );
        const upd = await client.query(
          `UPDATE payout_instructions
           SET status = 'succeeded', provider_txn_id = $2, wallet_debit_ledger_id = $3,
               settlement_ledger_id = $4, updated_at = now()
           WHERE id = $1 RETURNING *`,
          [pi.id, providerResp.providerTxnId, wlId, wslId]
        );
        await client.query('COMMIT');
        return { ok: true as const, status: 200 as const, instruction: upd.rows[0], providerStatus: 'succeeded' };
      }

      if (providerResp.status === 'failed' || providerResp.status === 'reversed' || providerResp.status === 'rejected') {
        const released = await this.releaseReservationOnce(
          client,
          pi,
          providerResp.errorMessage || `Provider status: ${providerResp.status}`,
          actorId
        );
        const upd = await client.query(
          `UPDATE payout_instructions
           SET status = $2, provider_txn_id = COALESCE($3, provider_txn_id),
               failure_reason = $4, updated_at = now()
           WHERE id = $1 RETURNING *`,
          [pi.id, providerResp.status, providerResp.providerTxnId, providerResp.errorMessage || providerResp.status]
        );
        await client.query('COMMIT');
        return { ok: true as const, status: 200 as const, instruction: upd.rows[0], providerStatus: providerResp.status, reservationReleased: released };
      }

      // pending / timeout / unconfigured -> NEVER mark paid!
      const nextStatus = providerResp.status === 'unconfigured' ? 'approved' : 'pending_confirmation';
      const upd = await client.query(
        `UPDATE payout_instructions
         SET status = $2, provider_txn_id = COALESCE($3, provider_txn_id),
             failure_reason = $4, updated_at = now()
         WHERE id = $1 RETURNING *`,
        [pi.id, nextStatus, providerResp.providerTxnId, providerResp.errorMessage || 'Awaiting verified provider confirmation']
      );
      await client.query('COMMIT');
      return { ok: true as const, status: 202 as const, instruction: upd.rows[0], providerStatus: providerResp.status };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  private async resolveInstructionIdForCashfree(transferId: string | null, cfTransferId: string | null): Promise<string | null> {
    if (!transferId && !cfTransferId) return null;
    if (transferId || cfTransferId) {
      const exact = await this.pool.query(
        `SELECT id FROM payout_instructions
         WHERE id = $1 OR instruction_ref = $1 OR ($2::text IS NOT NULL AND provider_txn_id = $2)
         LIMIT 1`,
        [transferId || '', cfTransferId]
      );
      if (exact.rows[0]?.id) return String(exact.rows[0].id);
    }
    if (transferId) {
      const normalizedTarget = toCashfreeTransferId(transferId);
      const candidates = await this.pool.query(
        `SELECT id, instruction_ref FROM payout_instructions ORDER BY created_at DESC LIMIT 500`
      );
      const matched = candidates.rows.find(
        (r: any) => toCashfreeTransferId(String(r.instruction_ref || '')) === normalizedTarget
      );
      if (matched?.id) return String(matched.id);
    }
    return null;
  }

  private parseWebhookPayload(event: any, payloadHash: string): {
    ok: true;
    format: 'cashfree_v2' | 'generic';
    eventId: string;
    eventType: string;
    informationalOnly: boolean;
    instructionIdHint: string | null;
    transferId: string | null;
    providerTxnId: string | null;
    utr: string | null;
    status: ProviderTransferStatus | 'informational';
    reason?: string;
  } | { ok: false; error: string } {
    // Official Cashfree Payouts V2 webhook format: { type, event_time, data: { ... } }
    if (typeof event?.type === 'string' && event.type.trim().length > 0 && event?.data && typeof event.data === 'object') {
      const cfType = event.type.trim().toUpperCase();
      const eventTime = String(event.event_time || '').trim();
      const data = event.data;
      const transferId = data.transfer_id ? String(data.transfer_id).trim() : null;
      const cfTransferId = data.cf_transfer_id ? String(data.cf_transfer_id).trim() : null;
      const utr = data.transfer_utr ? String(data.transfer_utr).trim() : data.utr ? String(data.utr).trim() : null;
      const statusCode = data.status_code ? String(data.status_code).trim().toUpperCase() : null;
      const reason = data.status_description ? String(data.status_description) : data.reason ? String(data.reason) : undefined;
      const eventId = String(
        event.event_id ||
          event.eventId ||
          `cf_evt_${cfType}_${eventTime || 'no_ts'}_${cfTransferId || transferId || payloadHash.slice(0, 16)}`
      ).slice(0, 192);

      switch (cfType) {
        case 'TRANSFER_ACKNOWLEDGED':
          // Never mark paid on acknowledgement!
          return {
            ok: true,
            format: 'cashfree_v2',
            eventId,
            eventType: cfType,
            informationalOnly: false,
            instructionIdHint: null,
            transferId,
            providerTxnId: cfTransferId,
            utr,
            status: 'pending',
            reason: reason || 'TRANSFER_ACKNOWLEDGED (awaiting final bank confirmation)',
          };
        case 'TRANSFER_SUCCESS': {
          // If status_code is SENT_TO_BENEFICIARY, mapCashfreeV2Status strictly keeps it 'pending'.
          const mapped = mapCashfreeV2Status(data.status || 'SUCCESS', statusCode);
          return {
            ok: true,
            format: 'cashfree_v2',
            eventId,
            eventType: cfType,
            informationalOnly: false,
            instructionIdHint: null,
            transferId,
            providerTxnId: cfTransferId,
            utr,
            status: mapped.internal,
            reason: mapped.internal === 'pending' ? (reason || `Awaiting final bank credit (${statusCode || 'PENDING'})`) : reason,
          };
        }
        case 'TRANSFER_FAILED':
          return {
            ok: true,
            format: 'cashfree_v2',
            eventId,
            eventType: cfType,
            informationalOnly: false,
            instructionIdHint: null,
            transferId,
            providerTxnId: cfTransferId,
            utr,
            status: 'failed',
            reason: reason || statusCode || 'TRANSFER_FAILED',
          };
        case 'TRANSFER_REVERSED':
          return {
            ok: true,
            format: 'cashfree_v2',
            eventId,
            eventType: cfType,
            informationalOnly: false,
            instructionIdHint: null,
            transferId,
            providerTxnId: cfTransferId,
            utr,
            status: 'reversed',
            reason: reason || statusCode || 'TRANSFER_REVERSED',
          };
        case 'TRANSFER_REJECTED':
          return {
            ok: true,
            format: 'cashfree_v2',
            eventId,
            eventType: cfType,
            informationalOnly: false,
            instructionIdHint: null,
            transferId,
            providerTxnId: cfTransferId,
            utr,
            status: 'rejected',
            reason: reason || statusCode || 'TRANSFER_REJECTED',
          };
        case 'CREDIT_CONFIRMATION': {
          if (!transferId && !cfTransferId) {
            return {
              ok: true,
              format: 'cashfree_v2',
              eventId,
              eventType: cfType,
              informationalOnly: true,
              instructionIdHint: null,
              transferId: null,
              providerTxnId: null,
              utr,
              status: 'informational',
              reason: reason || 'Fund/account credit confirmation received',
            };
          }
          const mapped = data.status ? mapCashfreeV2Status(data.status, statusCode) : { normalized: 'SUCCESS' as const, internal: 'succeeded' as const };
          return {
            ok: true,
            format: 'cashfree_v2',
            eventId,
            eventType: cfType,
            informationalOnly: false,
            instructionIdHint: null,
            transferId,
            providerTxnId: cfTransferId,
            utr,
            status: mapped.internal,
            reason: reason || 'CREDIT_CONFIRMATION',
          };
        }
        case 'BULK_TRANSFER_REJECTED':
        case 'LOW_BALANCE_ALERT':
          return {
            ok: true,
            format: 'cashfree_v2',
            eventId,
            eventType: cfType,
            informationalOnly: true,
            instructionIdHint: null,
            transferId,
            providerTxnId: cfTransferId,
            utr: null,
            status: 'informational',
            reason: reason || cfType,
          };
        default:
          return {
            ok: true,
            format: 'cashfree_v2',
            eventId,
            eventType: cfType,
            informationalOnly: true,
            instructionIdHint: null,
            transferId,
            providerTxnId: cfTransferId,
            utr,
            status: 'informational',
            reason: `Unhandled Cashfree V2 event logged safely: ${cfType}`,
          };
      }
    }

    // Legacy generic normalized webhook format (backward compatibility for existing tests)
    const eventId = String(event?.eventId || '').trim();
    const instructionId = String(event?.instructionId || '').trim();
    const status = String(event?.status || '').trim().toLowerCase();
    const providerTxnId = event?.providerTxnId ? String(event.providerTxnId) : null;
    if (!eventId || !instructionId || !['succeeded', 'failed', 'pending', 'reversed', 'rejected'].includes(status)) {
      return { ok: false, error: 'Webhook missing eventId, instructionId, or valid status (or Cashfree V2 type/data).' };
    }
    return {
      ok: true,
      format: 'generic',
      eventId,
      eventType: `payout.${status}`,
      informationalOnly: false,
      instructionIdHint: instructionId,
      transferId: null,
      providerTxnId,
      utr: event?.utr ? String(event.utr) : null,
      status: status as ProviderTransferStatus,
      reason: event?.reason ? String(event.reason) : undefined,
    };
  }

  // ---------------------------------------------------------------------------
  // PHASE 4: Signed Webhook Processing (idempotent + replay-safe)
  // ---------------------------------------------------------------------------
  async processProviderWebhook(input: {
    providerName: string;
    rawBody: Buffer | string;
    signatureHeader: string;
    timestampHeader?: string;
  }) {
    const sigCheck = this.adapter.verifyWebhookSignature({
      rawBody: input.rawBody,
      signatureHeader: input.signatureHeader,
      timestampHeader: input.timestampHeader,
    });
    if (!sigCheck.valid) {
      return {
        ok: false as const,
        status: 401 as const,
        code: 'INVALID_WEBHOOK_SIGNATURE' as const,
        error: `Webhook signature rejected (${sigCheck.reason || 'mismatch'}).`,
      };
    }

    const rawStr = Buffer.isBuffer(input.rawBody) ? input.rawBody.toString('utf8') : String(input.rawBody || '');
    const payloadHash = sha256Hex(rawStr);
    let event: any;
    try {
      event = JSON.parse(rawStr);
    } catch {
      return { ok: false as const, status: 400 as const, code: 'INVALID_JSON' as const, error: 'Webhook payload is not valid JSON.' };
    }

    const parsed = this.parseWebhookPayload(event, payloadHash);
    if (!parsed.ok) {
      return { ok: false as const, status: 400 as const, code: 'INVALID_WEBHOOK_EVENT' as const, error: parsed.error };
    }

    const dupRes = await this.pool.query(
      `SELECT id, processing_outcome FROM payout_provider_events
       WHERE provider_name = $1 AND provider_event_id = $2 LIMIT 1`,
      [input.providerName, parsed.eventId]
    );
    if (dupRes.rows[0]) {
      return { ok: true as const, status: 200 as const, duplicate: true, outcome: dupRes.rows[0].processing_outcome };
    }

    if (parsed.informationalOnly || parsed.status === 'informational') {
      await this.pool.query(
        `INSERT INTO payout_provider_events (
           id, provider_name, provider_event_id, instruction_id, event_type,
           signature_valid, payload_sha256, payload_jsonb, processing_outcome
         ) VALUES ($1, $2, $3, NULL, $4, true, $5, $6::jsonb, $7)
         ON CONFLICT (provider_name, provider_event_id) DO NOTHING`,
        [
          generateId('ppe'),
          input.providerName,
          parsed.eventId,
          parsed.eventType,
          payloadHash,
          rawStr,
          'logged_informational',
        ]
      );
      await this.pool.query(
        `INSERT INTO audit_logs (
           id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb
         ) VALUES ($1, 'webhook', $2, 'system', 'PAYOUT_PROVIDER_ALERT', 'payout_provider_events', $3, '{}'::jsonb, $4::jsonb)`,
        [
          generateId('aud'),
          `webhook:${input.providerName}`,
          parsed.eventId,
          JSON.stringify({ eventType: parsed.eventType, reason: parsed.reason || null }),
        ]
      );
      return { ok: true as const, status: 200 as const, duplicate: false, eventType: parsed.eventType, outcome: 'logged_informational' };
    }

    const instructionId =
      parsed.instructionIdHint ||
      (await this.resolveInstructionIdForCashfree(parsed.transferId, parsed.providerTxnId));

    if (!instructionId) {
      await this.pool.query(
        `INSERT INTO payout_provider_events (
           id, provider_name, provider_event_id, instruction_id, event_type,
           signature_valid, payload_sha256, payload_jsonb, processing_outcome
         ) VALUES ($1, $2, $3, NULL, $4, true, $5, $6::jsonb, 'instruction_not_found')
         ON CONFLICT (provider_name, provider_event_id) DO NOTHING`,
        [generateId('ppe'), input.providerName, parsed.eventId, parsed.eventType, payloadHash, rawStr]
      );
      return {
        ok: true as const,
        status: 200 as const,
        duplicate: false,
        eventType: parsed.eventType,
        outcome: 'instruction_not_found',
      };
    }

    const outcome = await this.applyProviderOutcome(
      instructionId,
      {
        providerName: input.providerName,
        providerTxnId: parsed.providerTxnId,
        utr: parsed.utr,
        status: parsed.status,
        errorMessage: parsed.reason,
        confirmedByProvider: parsed.status === 'succeeded' && Boolean(parsed.providerTxnId),
      },
      `webhook:${input.providerName}`
    );

    await this.pool.query(
      `INSERT INTO payout_provider_events (
         id, provider_name, provider_event_id, instruction_id, event_type,
         signature_valid, payload_sha256, payload_jsonb, processing_outcome
       ) VALUES ($1, $2, $3, $4, $5, true, $6, $7::jsonb, $8)
       ON CONFLICT (provider_name, provider_event_id) DO NOTHING`,
      [
        generateId('ppe'),
        input.providerName,
        parsed.eventId,
        instructionId,
        parsed.eventType,
        payloadHash,
        rawStr,
        outcome.ok ? parsed.status : outcome.code,
      ]
    );

    return { ok: true as const, status: 200 as const, duplicate: false, eventType: parsed.eventType, outcome };
  }

  // ---------------------------------------------------------------------------
  // PHASE 6: 6-Way Reconciliation Engine
  // ---------------------------------------------------------------------------
  async reconcilePayoutLifecycle(input: {
    environment: 'production' | 'sandbox';
    actorId: string;
    settlementReportRows?: Array<{ providerTxnId: string; settledAmountPaise: number; status: string }>;
  }) {
    const runId = `REC-${Date.now()}`;
    const reportMap = new Map<string, { settledAmountPaise: number; status: string }>();
    for (const r of input.settlementReportRows || []) {
      reportMap.set(String(r.providerTxnId), { settledAmountPaise: Number(r.settledAmountPaise), status: String(r.status) });
    }

    const instRes = await this.pool.query(
      `SELECT * FROM payout_instructions WHERE environment = $1 ORDER BY created_at ASC`,
      [input.environment]
    );

    const results: any[] = [];
    for (const pi of instRes.rows) {
      const payable = await this.calculateAuthoritativeMemberPayable(input.environment, pi.account_id);
      const report = pi.provider_txn_id ? reportMap.get(String(pi.provider_txn_id)) : undefined;

      let matchStatus: 'matched' | 'pending_provider' | 'exception_mismatch' | 'exception_missing_settlement' | 'exception_unconfirmed' = 'pending_provider';
      let exceptionReason: string | null = null;

      if (pi.status === 'succeeded') {
        if (!pi.provider_txn_id || !pi.wallet_debit_ledger_id || !pi.settlement_ledger_id) {
          matchStatus = 'exception_unconfirmed';
          exceptionReason = 'Instruction marked succeeded without complete provider txn ID, wallet debit, and settlement ledger links.';
        } else if (report && report.settledAmountPaise !== Number(pi.net_payout_paise)) {
          matchStatus = 'exception_mismatch';
          exceptionReason = `Provider settlement amount (${report.settledAmountPaise} paise) differs from instruction net (${pi.net_payout_paise} paise).`;
        } else if (input.settlementReportRows && input.settlementReportRows.length > 0 && !report) {
          matchStatus = 'exception_missing_settlement';
          exceptionReason = `Provider txn ${pi.provider_txn_id} missing from uploaded settlement report.`;
        } else {
          matchStatus = 'matched';
        }
      } else if (pi.status === 'pending_confirmation' || pi.status === 'processing') {
        matchStatus = 'pending_provider';
        exceptionReason = 'Awaiting verified provider confirmation.';
      } else if (pi.status === 'failed' || pi.status === 'reversed' || pi.status === 'rejected') {
        matchStatus = pi.reservation_released_at ? 'matched' : 'exception_mismatch';
        if (!pi.reservation_released_at) {
          exceptionReason = 'Failed/reversed/rejected instruction has not yet released its withdrawal reservation.';
        }
      }

      const recRow = {
        id: generateId('prr'),
        reconciliationRunId: runId,
        environment: input.environment,
        instructionId: pi.id,
        accountId: pi.account_id,
        approvedPayablePaise: payable.netPayablePaise,
        reservedPaise: payable.reservedAmountPaise,
        instructionNetPaise: Number(pi.net_payout_paise),
        providerStatus: pi.status,
        settlementReportPaise: report ? report.settledAmountPaise : null,
        walletSettledPaise: payable.alreadyPaidPaise,
        matchStatus,
        exceptionReason,
      };
      await this.pool.query(
        `INSERT INTO payout_reconciliation_records (
           id, reconciliation_run_id, environment, instruction_id, account_id,
           approved_payable_paise, reserved_paise, instruction_net_paise,
           provider_status, settlement_report_paise, wallet_settled_paise,
           match_status, exception_reason, reconciled_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          recRow.id,
          runId,
          input.environment,
          recRow.instructionId,
          recRow.accountId,
          recRow.approvedPayablePaise,
          recRow.reservedPaise,
          recRow.instructionNetPaise,
          recRow.providerStatus,
          recRow.settlementReportPaise,
          recRow.walletSettledPaise,
          recRow.matchStatus,
          recRow.exceptionReason,
          input.actorId,
        ]
      );
      results.push(recRow);
    }

    return {
      reconciliationRunId: runId,
      environment: input.environment,
      totalChecked: results.length,
      matchedCount: results.filter((r) => r.matchStatus === 'matched').length,
      pendingCount: results.filter((r) => r.matchStatus === 'pending_provider').length,
      exceptionCount: results.filter((r) => r.matchStatus.startsWith('exception_')).length,
      records: results,
    };
  }

  // ---------------------------------------------------------------------------
  // PHASE 6/7: Daily Payout Report & Live Production Readiness Evaluation
  // ---------------------------------------------------------------------------
  async getDailyPayoutReport(input: { environment: 'production' | 'sandbox'; dateIso?: string }) {
    const rawDate = (input.dateIso || new Date().toISOString().slice(0, 10)).trim();
    const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : new Date().toISOString().slice(0, 10);
    const startUtc = `${dateKey}T00:00:00.000Z`;
    const endUtc = `${dateKey}T23:59:59.999Z`;

    const res = await this.pool.query(
      `SELECT id, instruction_ref, account_id, status, compliance_status,
              gross_amount_paise::text AS gross_amount_paise,
              tds_amount_paise::text AS tds_amount_paise,
              net_payout_paise::text AS net_payout_paise,
              provider_txn_id, failure_reason, reservation_released_at, created_at, updated_at
       FROM payout_instructions
       WHERE environment = $1
         AND created_at >= $2::timestamptz
         AND created_at <= $3::timestamptz
       ORDER BY created_at ASC`,
      [input.environment, startUtc, endUtc]
    );

    const byStatus: Record<string, { count: number; grossPaise: number; tdsPaise: number; netPaise: number }> = {
      pending_checker: { count: 0, grossPaise: 0, tdsPaise: 0, netPaise: 0 },
      approved: { count: 0, grossPaise: 0, tdsPaise: 0, netPaise: 0 },
      processing: { count: 0, grossPaise: 0, tdsPaise: 0, netPaise: 0 },
      pending_confirmation: { count: 0, grossPaise: 0, tdsPaise: 0, netPaise: 0 },
      succeeded: { count: 0, grossPaise: 0, tdsPaise: 0, netPaise: 0 },
      failed: { count: 0, grossPaise: 0, tdsPaise: 0, netPaise: 0 },
      rejected: { count: 0, grossPaise: 0, tdsPaise: 0, netPaise: 0 },
      reversed: { count: 0, grossPaise: 0, tdsPaise: 0, netPaise: 0 },
    };

    let complianceHoldCount = 0;
    let totalGrossPaise = 0;
    let totalTdsPaise = 0;
    let totalNetDisbursedPaise = 0;
    let totalUnreleasedFailureCount = 0;

    for (const row of res.rows) {
      const st = String(row.status || 'pending_checker');
      const gross = Math.max(0, Number(row.gross_amount_paise || 0));
      const tds = Math.max(0, Number(row.tds_amount_paise || 0));
      const net = Math.max(0, Number(row.net_payout_paise || 0));
      if (!byStatus[st]) {
        byStatus[st] = { count: 0, grossPaise: 0, tdsPaise: 0, netPaise: 0 };
      }
      byStatus[st].count += 1;
      byStatus[st].grossPaise += gross;
      byStatus[st].tdsPaise += tds;
      byStatus[st].netPaise += net;
      totalGrossPaise += gross;
      totalTdsPaise += tds;
      if (row.compliance_status === 'compliance_hold') complianceHoldCount += 1;
      if (st === 'succeeded') totalNetDisbursedPaise += net;
      if ((st === 'failed' || st === 'rejected' || st === 'reversed') && !row.reservation_released_at) {
        totalUnreleasedFailureCount += 1;
      }
    }

    return {
      environment: input.environment,
      reportDateUtc: dateKey,
      currency: 'INR' as const,
      totalInstructions: res.rows.length,
      totalGrossPaise,
      totalTdsPaise,
      totalNetDisbursedPaise,
      complianceHoldCount,
      unreleasedFailureCount: totalUnreleasedFailureCount,
      byStatus,
      generatedAtUtc: new Date().toISOString(),
      realPayoutsEnabled: Boolean(CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled),
    };
  }

  async getProductionReadinessReport(environment: 'production' | 'sandbox' = 'production') {
    const providerReport = getRequiredProviderCredentialsReport();
    const ownerApproved = Boolean(CURRENT_APPROVAL_GATE_STATE.ownerApproved);
    const realPayoutsEnabled = Boolean(CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled);
    const tdsApproved = Boolean(this.approvedTdsConfig && this.approvedTdsConfig.approvedByOwner);

    const required0016Tables = [
      'member_bank_accounts',
      'payout_instructions',
      'payout_provider_events',
      'payout_reconciliation_records',
      'payout_system_controls',
    ];

    let tablesPresentCount = 0;
    let triggerCount = 0;
    let emergencyStopActive = false;
    let reconciliationExceptions = 0;

    try {
      const tblRes = await this.pool.query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
        [required0016Tables]
      );
      tablesPresentCount = tblRes.rows.length;
    } catch {
      tablesPresentCount = 0;
    }

    try {
      const trgRes = await this.pool.query(
        `SELECT count(*)::int AS cnt FROM pg_trigger t
         JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND NOT t.tgisinternal
           AND (t.tgname LIKE 'trg_append_only_%' OR t.tgname LIKE 'trg_no_truncate_%')`
      );
      triggerCount = Number(trgRes.rows[0]?.cnt || 0);
    } catch {
      triggerCount = 0;
    }

    if (tablesPresentCount === required0016Tables.length) {
      try {
        const stop = await this.isEmergencyStopActive();
        emergencyStopActive = stop.active;
        const excRes = await this.pool.query(
          `SELECT count(*)::int AS cnt FROM payout_reconciliation_records
           WHERE environment = $1 AND match_status LIKE 'exception_%'`,
          [environment]
        );
        reconciliationExceptions = Number(excRes.rows[0]?.cnt || 0);
      } catch {
        // Leave conservative defaults if table empty/inaccessible in current state
      }
    }

    const checks = [
      { key: 'owner_approved', passed: ownerApproved, blocker: 'Owner Decisions A–F and formal ownerApproved sign-off are pending.' },
      { key: 'real_payouts_enabled', passed: realPayoutsEnabled, blocker: 'realPayoutsEnabled remains locked false until explicit launch authorization.' },
      { key: 'tds_compliance_approved', passed: tdsApproved, blocker: 'Approved TDS section, rate, threshold, and CA sign-off are pending.' },
      { key: 'bank_encryption_key', passed: Boolean(providerReport.credentialsPresent.BANK_ENCRYPTION_KEY), blocker: 'BANK_ENCRYPTION_KEY is unset.' },
      { key: 'cashfree_credentials', passed: providerReport.configured, blocker: 'CASHFREE_CLIENT_ID / CASHFREE_CLIENT_SECRET are unset.' },
      { key: 'cashfree_webhook_secret', passed: Boolean(providerReport.credentialsPresent.CASHFREE_WEBHOOK_SECRET), blocker: 'CASHFREE_WEBHOOK_SECRET is unset.' },
      { key: 'migration_0015_triggers', passed: triggerCount >= 26, blocker: `Expected >=26 append-only/truncate triggers on target DB; found ${triggerCount}.` },
      { key: 'migration_0016_tables', passed: tablesPresentCount === required0016Tables.length, blocker: `Migration 0016 incomplete: ${tablesPresentCount}/${required0016Tables.length} tables present.` },
      { key: 'emergency_stop_clear', passed: !emergencyStopActive, blocker: 'Emergency payout stop is currently ACTIVE.' },
      { key: 'zero_reconciliation_exceptions', passed: reconciliationExceptions === 0, blocker: `${reconciliationExceptions} unresolved payout reconciliation exception(s).` },
    ];

    const blockingItems = checks.filter((c) => !c.passed);

    return {
      environment,
      readyForRealPayouts: blockingItems.length === 0,
      ownerApproved,
      realPayoutsEnabled,
      provider: providerReport,
      migrationStatus: {
        migration0015TriggersCount: triggerCount,
        migration0016TablesPresent: tablesPresentCount,
        migration0016TablesRequired: required0016Tables.length,
      },
      emergencyStopActive,
      reconciliationExceptions,
      checks,
      blockerCount: blockingItems.length,
      blockingReasons: blockingItems.map((b) => `${b.key}: ${b.blocker}`),
      evaluatedAtUtc: new Date().toISOString(),
    };
  }

  private safeCsvCell(value: unknown): string {
    const raw = String(value ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${neutralized.replace(/"/g, '""')}"`;
  }

  private paiseToInrString(paise: unknown): string {
    const n = Number(paise || 0);
    if (!Number.isFinite(n)) return '0.00';
    return (n / 100).toFixed(2);
  }

  async listMemberBankAccountsMasked(limit = 200): Promise<BankAccountMaskedView[]> {
    const safeLimit = Math.min(500, Math.max(1, Math.trunc(limit)));
    const res = await this.pool.query(
      `SELECT id, account_id, bank_version, account_holder_name, bank_name, ifsc_code,
              account_number_last4, pan_last4, kyc_status, kyc_reference,
              verification_status, verification_reference, verified_by, verified_at, updated_at
       FROM member_bank_accounts
       WHERE is_active = true
       ORDER BY updated_at DESC
       LIMIT $1`,
      [safeLimit]
    );
    return res.rows.map((r) => this.mapMaskedBank(r));
  }

  async listWithdrawalRequests(environment: 'production' | 'sandbox', limit = 200) {
    const safeLimit = Math.min(500, Math.max(1, Math.trunc(limit)));
    const res = await this.pool.query(
      `SELECT w.id, w.tx_ref, w.environment, w.account_id, w.amount_paise::text AS amount_paise,
              w.payment_method, w.payment_reference, w.status, w.reversal_of_id, w.notes, w.created_at,
              pi.id AS instruction_id, pi.instruction_ref, pi.status AS instruction_status
       FROM withdrawal_settlement_ledger w
       LEFT JOIN payout_instructions pi ON pi.withdrawal_request_id = w.id
       WHERE w.environment = $1
       ORDER BY w.created_at DESC
       LIMIT $2`,
      [environment, safeLimit]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      txRef: String(r.tx_ref),
      environment: String(r.environment),
      accountId: String(r.account_id),
      amountPaise: Number(r.amount_paise || 0),
      paymentMethod: String(r.payment_method || 'bank_transfer'),
      paymentReference: r.payment_reference ? String(r.payment_reference) : null,
      status: String(r.status),
      reversalOfId: r.reversal_of_id ? String(r.reversal_of_id) : null,
      notes: r.notes ? String(r.notes) : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
      instructionId: r.instruction_id ? String(r.instruction_id) : null,
      instructionRef: r.instruction_ref ? String(r.instruction_ref) : null,
      instructionStatus: r.instruction_status ? String(r.instruction_status) : null,
    }));
  }

  async listPayoutInstructions(environment: 'production' | 'sandbox', limit = 200) {
    const safeLimit = Math.min(500, Math.max(1, Math.trunc(limit)));
    const res = await this.pool.query(
      `SELECT pi.id, pi.instruction_ref, pi.environment, pi.withdrawal_request_id, pi.account_id,
              pi.bank_version, pi.gross_amount_paise::text AS gross_amount_paise,
              pi.tds_amount_paise::text AS tds_amount_paise,
              pi.deductions_amount_paise::text AS deductions_amount_paise,
              pi.net_payout_paise::text AS net_payout_paise,
              pi.payment_method, pi.provider_name, pi.provider_txn_id,
              pi.maker_id, pi.checker_id, pi.checker_approved_at,
              pi.compliance_status, pi.compliance_reason, pi.status, pi.failure_reason,
              pi.reservation_released_at, pi.created_at, pi.updated_at,
              mba.account_holder_name, mba.bank_name, mba.ifsc_code, mba.account_number_last4,
              mba.verification_status, mba.kyc_status
       FROM payout_instructions pi
       LEFT JOIN member_bank_accounts mba ON mba.id = pi.bank_account_id
       WHERE pi.environment = $1
       ORDER BY pi.created_at DESC
       LIMIT $2`,
      [environment, safeLimit]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      instructionRef: String(r.instruction_ref),
      environment: String(r.environment),
      withdrawalRequestId: String(r.withdrawal_request_id),
      accountId: String(r.account_id),
      bankVersion: Number(r.bank_version || 1),
      grossAmountPaise: Number(r.gross_amount_paise || 0),
      tdsAmountPaise: Number(r.tds_amount_paise || 0),
      deductionsAmountPaise: Number(r.deductions_amount_paise || 0),
      netPayoutPaise: Number(r.net_payout_paise || 0),
      paymentMethod: String(r.payment_method || 'bank_transfer'),
      providerName: String(r.provider_name || 'cashfree_payouts_v2'),
      providerTxnId: r.provider_txn_id ? String(r.provider_txn_id) : null,
      makerId: String(r.maker_id),
      checkerId: r.checker_id ? String(r.checker_id) : null,
      checkerApprovedAt: r.checker_approved_at ? new Date(r.checker_approved_at).toISOString() : null,
      complianceStatus: String(r.compliance_status || 'compliance_hold'),
      complianceReason: r.compliance_reason ? String(r.compliance_reason) : null,
      status: String(r.status),
      failureReason: r.failure_reason ? String(r.failure_reason) : null,
      reservationReleasedAt: r.reservation_released_at ? new Date(r.reservation_released_at).toISOString() : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
      bankMasked: r.account_number_last4 ? `XXXXXX${String(r.account_number_last4)}` : null,
      bankName: r.bank_name ? String(r.bank_name) : null,
      ifscCode: r.ifsc_code ? String(r.ifsc_code) : null,
      accountHolderName: r.account_holder_name ? String(r.account_holder_name) : null,
      bankVerificationStatus: r.verification_status ? String(r.verification_status) : null,
      kycStatus: r.kyc_status ? String(r.kyc_status) : null,
    }));
  }

  async buildDailyPayoutReportCsv(input: { environment: 'production' | 'sandbox'; dateIso?: string }) {
    const rawDate = (input.dateIso || new Date().toISOString().slice(0, 10)).trim();
    const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : new Date().toISOString().slice(0, 10);
    const startUtc = `${dateKey}T00:00:00.000Z`;
    const endUtc = `${dateKey}T23:59:59.999Z`;

    const res = await this.pool.query(
      `SELECT pi.instruction_ref, pi.environment, pi.account_id, pi.status, pi.compliance_status,
              pi.gross_amount_paise::text AS gross_amount_paise,
              pi.tds_amount_paise::text AS tds_amount_paise,
              pi.net_payout_paise::text AS net_payout_paise,
              pi.payment_method, pi.provider_name, pi.provider_txn_id,
              pi.maker_id, pi.checker_id, pi.failure_reason, pi.reservation_released_at,
              pi.created_at, pi.updated_at, mba.ifsc_code, mba.account_number_last4
       FROM payout_instructions pi
       LEFT JOIN member_bank_accounts mba ON mba.id = pi.bank_account_id
       WHERE pi.environment = $1
         AND pi.created_at >= $2::timestamptz
         AND pi.created_at <= $3::timestamptz
       ORDER BY pi.created_at ASC`,
      [input.environment, startUtc, endUtc]
    );

    const headers = [
      'Date (UTC)', 'Environment', 'Instruction Ref', 'Account ID', 'Status',
      'Compliance Status', 'Gross (INR)', 'TDS (INR)', 'Net Payout (INR)',
      'Method', 'Bank Masked', 'IFSC', 'Provider', 'Provider Txn ID',
      'Maker ID', 'Checker ID', 'Reservation Released At', 'Failure/Hold Reason',
      'Created At', 'Updated At',
    ];
    const lines = [headers.map((h) => this.safeCsvCell(h)).join(',')];
    for (const r of res.rows) {
      lines.push([
        dateKey,
        r.environment,
        r.instruction_ref,
        r.account_id,
        r.status,
        r.compliance_status,
        this.paiseToInrString(r.gross_amount_paise),
        this.paiseToInrString(r.tds_amount_paise),
        this.paiseToInrString(r.net_payout_paise),
        r.payment_method,
        r.account_number_last4 ? `XXXXXX${r.account_number_last4}` : '',
        r.ifsc_code || '',
        r.provider_name || '',
        r.provider_txn_id || '',
        r.maker_id || '',
        r.checker_id || '',
        r.reservation_released_at ? new Date(r.reservation_released_at).toISOString() : '',
        r.failure_reason || '',
        r.created_at ? new Date(r.created_at).toISOString() : '',
        r.updated_at ? new Date(r.updated_at).toISOString() : '',
      ].map((v) => this.safeCsvCell(v)).join(','));
    }
    return { dateKey, rowCount: res.rows.length, csv: lines.join('\r\n') + '\r\n' };
  }

  async buildMemberPayoutStatementCsv(input: { environment: 'production' | 'sandbox'; accountId: string }) {
    const payable = await this.calculateAuthoritativeMemberPayable(input.environment, input.accountId);
    const instRes = await this.pool.query(
      `SELECT instruction_ref, status, compliance_status,
              gross_amount_paise::text AS gross_amount_paise,
              tds_amount_paise::text AS tds_amount_paise,
              net_payout_paise::text AS net_payout_paise,
              payment_method, provider_name, provider_txn_id,
              failure_reason, created_at, updated_at
       FROM payout_instructions
       WHERE environment = $1 AND account_id = $2
       ORDER BY created_at DESC
       LIMIT 200`,
      [input.environment, input.accountId]
    );

    const headers = [
      'Section', 'Environment', 'Account ID', 'Instruction Ref', 'Status',
      'Compliance', 'Gross / Summary (INR)', 'TDS (INR)', 'Net (INR)',
      'Method', 'Provider Txn ID', 'Note', 'Timestamp (UTC)',
    ];
    const lines = [headers.map((h) => this.safeCsvCell(h)).join(',')];
    lines.push([
      'AUTHORITATIVE_SUMMARY', input.environment, input.accountId, '-',
      payable.shortfallStatus, payable.formulaCheckPassed ? 'FORMULA_OK' : 'CHECK_REQUIRED',
      this.paiseToInrString(payable.approvedGrossIncomePaise),
      this.paiseToInrString(payable.tdsDeductedPaise),
      this.paiseToInrString(payable.netPayablePaise),
      'INR', '-',
      `Pending=${this.paiseToInrString(payable.pendingAmountPaise)} Reserved=${this.paiseToInrString(payable.reservedAmountPaise)} Paid=${this.paiseToInrString(payable.alreadyPaidPaise)} Available=${this.paiseToInrString(payable.availableForWithdrawalPaise)}`,
      new Date().toISOString(),
    ].map((v) => this.safeCsvCell(v)).join(','));

    for (const r of instRes.rows) {
      lines.push([
        'PAYOUT_INSTRUCTION', input.environment, input.accountId, r.instruction_ref,
        r.status, r.compliance_status,
        this.paiseToInrString(r.gross_amount_paise),
        this.paiseToInrString(r.tds_amount_paise),
        this.paiseToInrString(r.net_payout_paise),
        r.payment_method, r.provider_txn_id || '', r.failure_reason || '',
        r.updated_at ? new Date(r.updated_at).toISOString() : '',
      ].map((v) => this.safeCsvCell(v)).join(','));
    }
    return { rowCount: instRes.rows.length, csv: lines.join('\r\n') + '\r\n' };
  }
}
