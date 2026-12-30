/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Append-Only Owner Authorization Audit Log
 *
 * STRICT DISTINCTION BETWEEN THREE INDEPENDENT GATES:
 *   1. SETUP / PROCESS AUTHORIZATION (`setupAndDbAuthorizationGranted`)
 *      -> Owner authorizes recording approval state & provisioning PostgreSQL (Cloud SQL).
 *   2. FINANCIAL CONFIGURATION APPROVAL (`ownerApproved`)
 *      -> Remains FALSE until unresolved reconciliation items (Package C shortage −₹20,590.00,
 *         Package B Direct rate, TDS, GST, Dubai %, Package F split) are formally resolved.
 *   3. PRODUCTION REAL PAYOUT ACTIVATION (`realPayoutsEnabled`)
 *      -> Remains FALSE until BOTH financial reconciliation AND real PostgreSQL
 *         read/write verification pass.
 *
 * NEVER mutate or delete prior audit entries; only append new events.
 */

export type OwnerAuthorizationEventType =
  | 'OWNER_AUTHORIZED_POSTGRESQL_SETUP_AND_APPROVAL_RECORDING'
  | 'OWNER_CONFIRMED_CLOUD_SQL_REGION'
  | 'OWNER_APPROVED_PARTIAL_RULES_IMPLEMENTED'
  | 'FINANCIAL_CONFIG_APPROVED'
  | 'REAL_PAYOUTS_ENABLED'
  | 'REAL_PAYOUTS_LOCKED';

export interface OwnerAuthorizationAuditEntry {
  readonly eventId: string;
  readonly eventType: OwnerAuthorizationEventType;
  readonly timestampUtc: string;
  readonly timestampLocal: string;
  readonly ownerIdentity: string;
  readonly adminRole: string;
  readonly scope: string;
  readonly changedFlags: Readonly<Record<string, boolean | string>>;
  readonly unchangedLockedFlags: Readonly<Record<string, boolean | string>>;
  readonly unresolvedFinancialBlockers: ReadonlyArray<string>;
  readonly backupPreEdit: string;
  readonly backupPostEdit: string;
  readonly notes: string;
}

export const OWNER_AUTHORIZATION_AUDIT_LOG: ReadonlyArray<OwnerAuthorizationAuditEntry> = [
  {
    eventId: 'AUTH-OWNER-20261226T130441Z-PG-SETUP',
    eventType: 'OWNER_AUTHORIZED_POSTGRESQL_SETUP_AND_APPROVAL_RECORDING',
    timestampUtc: '2026-12-26T13:04:41Z',
    timestampLocal: '2026-12-26T05:04:41-08:00',
    ownerIdentity: 'workbibek5@gmail.com',
    adminRole: 'OWNER / SUPER_ADMIN',
    scope:
      'Authorized proceeding with owner authorization audit recording and safe PostgreSQL (Cloud SQL Developer Edition) setup preparation.',
    changedFlags: {
      setupAndDbAuthorizationGranted: true,
      postgresSetupAuthorized: true,
      ownerAuthorizationRecorded: true,
    },
    unchangedLockedFlags: {
      ownerApproved: false,
      configurationApprovalStatus: 'PENDING_OWNER_APPROVAL',
      realPayoutsEnabled: false,
      productionPayoutStatus: 'LOCKED_PENDING_RECONCILIATION_AND_DB_VERIFICATION',
      levelRatesOwnerConfirmed: false,
      tdsApproved: false,
      gstApproved: false,
      dubaiApproved: false,
      packageFSplitApproved: false,
    },
    unresolvedFinancialBlockers: [
      'Package C (₹1,01,000) shows SHORTAGE of −₹20,590.00 under L1–L6 (42%) allocation',
      'Package B (₹25,000) Direct Upline rate remains pending confirmation',
      'TDS rate (10% vs 11.11%) and GPG TDS applicability remain pending',
      'Package-specific GST treatment (C, B, F) remains pending',
      'Dubai-side percentage remains locked at 0%',
      'Package F (legacy ₹7,000) split remains unapproved (₹0 until upgraded)',
      'S. Pre-Duke exact rate (~2%) and activation of review-only rank bonuses remain pending',
    ],
    backupPreEdit: 'backups/eleva_backup_pre_l1_l6_42pct_20261226T125419Z.tar.gz',
    backupPostEdit: 'backups/eleva_backup_post_l1_l6_42pct_20261226T130045Z.tar.gz',
    notes:
      'Owner explicitly authorized setup & audit recording ONLY. Financial configuration approval (ownerApproved) and REAL payout execution (realPayoutsEnabled) remain strictly locked.',
  },
  {
    eventId: 'AUTH-OWNER-20261226T130859Z-CLOUDSQL-PROVISIONED',
    eventType: 'OWNER_CONFIRMED_CLOUD_SQL_REGION',
    timestampUtc: '2026-12-26T13:08:59Z',
    timestampLocal: '2026-12-26T05:08:59-08:00',
    ownerIdentity: 'workbibek5@gmail.com',
    adminRole: 'OWNER / SUPER_ADMIN',
    scope:
      'Owner confirmed Cloud SQL for PostgreSQL provisioning in region asia-southeast1 (instance: ai-studio-e6ffc13a, project: sunny-hawk-l4flp).',
    changedFlags: {
      cloudSqlInstanceProvisioned: true,
      cloudSqlRegion: 'asia-southeast1',
      cloudSqlInstanceName: 'ai-studio-e6ffc13a',
    },
    unchangedLockedFlags: {
      ownerApproved: false,
      configurationApprovalStatus: 'PENDING_OWNER_APPROVAL',
      realPayoutsEnabled: false,
      productionPayoutStatus: 'LOCKED_PENDING_RECONCILIATION_AND_DB_VERIFICATION',
    },
    unresolvedFinancialBlockers: [
      'Package C (₹1,01,000) shows SHORTAGE of −₹20,590.00 under L1–L6 (42%) allocation',
      'Package B (₹25,000) Direct Upline rate remains pending confirmation',
      'TDS rate (10% vs 11.11%) and GPG TDS applicability remain pending',
      'Package-specific GST treatment (C, B, F) remains pending',
      'Dubai-side percentage remains locked at 0%',
      'Package F (legacy ₹7,000) split remains unapproved (₹0 until upgraded)',
      'S. Pre-Duke exact rate (~2%) and activation of review-only rank bonuses remain pending',
    ],
    backupPreEdit: 'backups/eleva_backup_pre_l1_l6_42pct_20261226T125419Z.tar.gz',
    backupPostEdit: 'backups/eleva_backup_post_l1_l6_42pct_20261226T130045Z.tar.gz',
    notes:
      'Cloud SQL PostgreSQL instance created. Financial configuration approval and REAL payouts remain strictly locked.',
  },
  {
    eventId: 'AUTH-OWNER-20261230T021500Z-PARTIAL-RULES',
    eventType: 'OWNER_APPROVED_PARTIAL_RULES_IMPLEMENTED',
    timestampUtc: '2026-12-30T10:15:00Z',
    timestampLocal: '2026-12-30T02:15:00-08:00',
    ownerIdentity: 'workbibek5@gmail.com',
    adminRole: 'OWNER / SUPER_ADMIN',
    scope:
      'Owner approved updated Package F/B/C prices, Product Entitlements (separate from cash/token), Direct Income, L1–L5 (5/10/8/7/7 = 37%) with L6 (6%) disabled by default under Super Admin control, L7/L8 excluded, individual L5 Team Business 1%, and Internal Income Credit Token ledger while keeping bank payouts disabled.',
    changedFlags: {
      packagesFbcRulesApproved: true,
      levelIncomeL1ToL5_37PctApproved: true,
      l6DefaultDisabledSuperAdminControlled: true,
      l7AndL8Excluded: true,
      l5TeamBusiness1PctIndividualApproved: true,
      internalTokenCreditLedgerEnabled: true,
    },
    unchangedLockedFlags: {
      ownerApproved: false,
      configurationApprovalStatus: 'PENDING_OWNER_APPROVAL',
      realPayoutsEnabled: false,
      productionPayoutStatus: 'LOCKED_PENDING_RECONCILIATION_AND_DB_VERIFICATION',
      tdsApproved: false,
      gstApproved: false,
      rankFundingApproved: false,
      gpgFundingApproved: false,
      commissionPoolFundingApproved: false,
    },
    unresolvedFinancialBlockers: [
      'Final commission pool funding formula & legacy Rapid Money disposition (C: ₹20,860; B: ₹7,000) remain pending Owner confirmation',
      'Rank Income funding source and overlap rules with L1–L5 remain pending',
      'GPG income funding source and Team GPG coverage rules remain pending',
      'Tax / TDS treatment (rate & GPG applicability) remains pending',
      'Package-specific GST treatment (C, B, F) remains pending',
      'Unconfirmed eligibility conditions & bank settlement integration remain pending (real bank payouts DISABLED)',
      'Database migrations 0015 (append-only triggers), 0016 (real payout tables), and 0017 (env-scoped indexes & L6 control table) await explicit Owner approval before production DDL execution',
    ],
    backupPreEdit: 'preserved_existing_tables_no_destructive_ddl',
    backupPostEdit: 'live_db_production_untouched',
    notes:
      'Real bank payouts remain STRICTLY DISABLED (realPayoutsEnabled=false). Approved credits are recorded only in the Internal Income Credit Token ledger (1:1 INR-paisa internal accounting unit, no crypto, no invented conversion).',
  },
];

export const CURRENT_APPROVAL_GATE_STATE = {
  // CHANGED by owner authorizations above
  setupAndDbAuthorizationGranted: true,
  postgresSetupAuthorized: true,
  cloudSqlInstanceProvisioned: true,
  cloudSqlRegion: 'asia-southeast1',
  cloudSqlInstanceName: 'ai-studio-e6ffc13a',
  latestAuthorizationEventId: 'AUTH-OWNER-20261230T021500Z-PARTIAL-RULES',
  latestAuthorizationAtUtc: '2026-12-30T10:15:00Z',
  latestAuthorizedBy: 'workbibek5@gmail.com',

  // UNCHANGED / STRICTLY LOCKED
  ownerApproved: false,
  configurationApprovalStatus: 'PENDING_OWNER_APPROVAL' as const,
  realPayoutsEnabled: false,
  productionPayoutStatus: 'LOCKED_PENDING_RECONCILIATION_AND_DB_VERIFICATION' as const,
} as const;
