# ELEVA TEXTILE PVT LTD — Production Launch Runbook & Blocker Register

**Safety State (Authoritative):**
- `ownerApproved = false` (LOCKED)
- `realPayoutsEnabled = false` (LOCKED)
- Live Cloud SQL (`ai-studio-e6ffc13a`, `asia-southeast1`): **50 tables untouched** (`0015` & `0016` NOT yet applied)
- Latest pre-edit backup: `backups/eleva_backup_pre_prod_readiness_20261228T090302Z.tar.gz` (`b2117e9c8a235e4dd799fb5f99086de351ece033036527dc19463752ccf9eed1`)

---

## 1. Consolidated Blocker Register

| Area | Status | Exact Reason / Evidence Missing | Required Action / Evidence | Responsible |
|---|---|---|---|---|
| Transactional customer activation | **COMPLETE (code)** | Code implemented & tested; `ELV-C-0001` lacks real payment proof/GST/sponsor/placement | Verify genuine payment proof before activating real members | Owner / Operations |
| BV & L1–L6 calculations | **COMPLETE (code)** | Calculation engine, batch idempotency & unit tests pass | Owner sign-off on final rates (Decision A) | Owner |
| Senior Override | **COMPLETE (code)** | Implemented with `accounts.status='active'` check & ledger persistence | Confirm exact S. Pre-Duke rate (Decision C) | Owner |
| Shortfall & funding allocation | **BLOCKED (Owner Decision)** | Package C (`₹1,01,000`) shortfall `−₹20,590.00` under 42% L1–L6 | Written funding/reallocation decision (Decision B) | Owner / Finance |
| Wallet & withdrawal | **COMPLETE (code)** | Append-only wallet, reservations, idempotency & single release tested | Live staging PostgreSQL check | DevOps / Engineering |
| 16-column CSV export | **COMPLETE (code)** | Formula-injection safe INR/GST export verified | None | Engineering |
| Bank verification & KYC | **COMPLETE (code)** | AES-256-GCM encrypted at rest, masked APIs, mandatory re-verification on change | Configure `BANK_ENCRYPTION_KEY` in server secrets | Owner / DevOps |
| TDS & compliance | **BLOCKED (Owner/CA Decision)** | No invented tax rates; payouts stay on `compliance_hold` | Written CA-signed TDS section, rate, threshold & PAN-missing rate (Decision D) | Owner / CA |
| Migrations `0015` & `0016` on Staging PG | **NOT STARTED** | No local PostgreSQL server in build container | Run `scripts/verifyStagingPostgresProductionReadiness.ts` against isolated `STAGING_DATABASE_URL` | DevOps / Engineering |
| Migrations `0015` & `0016` on Live Cloud SQL | **NOT STARTED** | Must follow verified staging run + backup snapshot | Follow Section 3 below | Owner / DevOps |
| Cashfree Payouts V2 integration (code + offline) | **COMPLETE** | Official V2 endpoints, HMAC-SHA256 webhook V2, all 8 events, 10+ offline tests pass | None | Engineering |
| Cashfree Sandbox live E2E | **BLOCKED (Credentials)** | `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_WEBHOOK_SECRET` unset | Provide sandbox keys & run `scripts/verifyCashfreeSandboxE2E.ts` | Owner |
| Cashfree Production onboarding | **NOT STARTED** | Business KYC, payout account activation, fund source, IP whitelist, HTTPS webhook | Complete Section 4 checklist | Owner / Cashfree |
| Production reconciliation & daily report | **COMPLETE (code)** | 6-way reconcile + `GET /api/admin/payouts/daily-report` + `GET /api/admin/payouts/readiness` | Verify with live Cashfree settlement report CSV | Owner / Finance |

---

## 2. Owner Decision Sheet (A–F — Zero Invented Rates)

Record signed written approvals before flipping `ownerApproved = true`:

- **Decision A — Final L1–L6 Level Percentages & Package F Split:** Confirm exact L1–L6 BPS per package (C, B, F) and whether legacy Package F (`₹7,000`) earns `₹0` until upgraded.
- **Decision B — Package C Shortfall (`−₹20,590.00`):** Specify exact funding pool or revised allocation percentages so `gross <= net fundable pool` with zero deficit.
- **Decision C — Package B Direct Rate & Senior S. Pre-Duke Override:** Confirm Package B (`₹25,000`/`₹35,000`) direct upline rate and exact S. Pre-Duke override percentage.
- **Decision D — TDS & Tax Compliance (CA Sign-Off):** Confirm applicable Income Tax section (e.g., 194H/194J/etc. as advised by CA), annual threshold, rate with PAN (`rateBps`), rate without PAN (`panMissingRateBps`), and GPG TDS treatment.
- **Decision E — Package-Specific GST Treatment:** Confirm GST BPS and HSN/SAC for Packages C, B, and F.
- **Decision F — Dubai-Side Allocation Percentage:** Currently locked at `0%`. Confirm whether it stays `0%` or an approved percentage with separate ledger routing.

---

## 3. Reviewed Production Migration Plan (`0015` & `0016`)

**Prerequisites:** Both migrations verified green on isolated staging via:
```bash
STAGING_DATABASE_URL="postgres://..." npx tsx scripts/verifyStagingPostgresProductionReadiness.ts
```

1. **Take a verified Cloud SQL snapshot/backup** in GCP Console (`ai-studio-e6ffc13a`) AND verify workspace archive SHA-256.
2. **Enable maintenance / pause admin mutations** (`emergency_payout_stop` once `0016` is present; keep `realPayoutsEnabled = false`).
3. **Apply `drizzle/0015_verified_append_only_triggers.sql`** (idempotent `CREATE OR REPLACE FUNCTION` + `DO $$ ... DROP/CREATE TRIGGER`).
4. **Apply `drizzle/0016_real_payout_foundation.sql`** (creates `member_bank_accounts`, `payout_instructions`, `payout_provider_events`, `payout_reconciliation_records`, `payout_system_controls` — strictly additive; modifies zero existing ledger rows).
5. **Verify post-migration state (read-only):**
   - Trigger count `>= 26` (`trg_append_only_*` / `trg_no_truncate_*`)
   - All 5 new tables present
   - `GET /api/admin/payouts/readiness` confirms `migration0015TriggersCount >= 26` and `migration0016TablesPresent === 5`.
6. **Rollback Procedure:**
   - Because `0016` is purely additive and `0015` adds triggers without altering historical data, rollback does **not** touch historical ledgers:
     - If an issue occurs before any live writes: restore Cloud SQL pre-migration snapshot, OR drop only the newly added empty `0016` tables in reverse FK order (`payout_reconciliation_records`, `payout_provider_events`, `payout_instructions`, `member_bank_accounts`, `payout_system_controls`) and drop the `0015` triggers if necessary. Never truncate existing ledger tables.

---

## 4. Cashfree Production Onboarding Checklist

- [ ] Registered business entity documents & Cashfree Payouts V2 production KYC approved
- [ ] Cashfree Payouts production account activated & approved bank fund source connected
- [ ] Server static egress IP whitelisted in Cashfree Payouts Dashboard
- [ ] Production credentials provisioned in **server-only environment variables** (never in client code or Git):
  - `BANK_ENCRYPTION_KEY` (32-byte key stored in secret manager)
  - `CASHFREE_PAYOUT_ENV=sandbox` first, switched to `production` **only at Phase 7**
  - `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`
  - `CASHFREE_API_VERSION=2024-01-01`
  - `CASHFREE_WEBHOOK_SECRET` (plus optional `CASHFREE_WEBHOOK_SECRET_PREVIOUS` during rotation)
- [ ] HTTPS webhook registered: `https://<production-domain>/api/webhooks/payout/cashfree_payouts_v2`
- [ ] Subscribed to all 8 V2 events: `TRANSFER_ACKNOWLEDGED`, `TRANSFER_SUCCESS`, `TRANSFER_FAILED`, `TRANSFER_REVERSED`, `TRANSFER_REJECTED`, `CREDIT_CONFIRMATION`, `BULK_TRANSFER_REJECTED`, `LOW_BALANCE_ALERT`
- [ ] Live Sandbox E2E verified via `scripts/verifyCashfreeSandboxE2E.ts` + real Cashfree dashboard test webhook (`LOW_BALANCE_ALERT` -> `200 OK`)

---

## 5. Explicit Production Activation Procedure (Phase 7)

Production transfers **cannot** be enabled automatically. Activate only when `GET /api/admin/payouts/readiness` returns `blockerCount: 0` (except the two owner flags) AND the Owner gives explicit written confirmation:

1. Append a signed `FINANCIAL_CONFIG_APPROVED` entry to `OWNER_AUTHORIZATION_AUDIT_LOG` documenting Decisions A–F and CA TDS sign-off; set `ownerApproved: true`.
2. Switch `CASHFREE_PAYOUT_ENV=production` with production credentials and confirm `emergency_payout_stop = false`.
3. Append a signed `REAL_PAYOUTS_ENABLED` entry with timestamp, actor identity, and staging/sandbox verification references; set `realPayoutsEnabled: true`.
4. Run an initial single-member canary payout with independent maker + checker approval, wait for verified Cashfree webhook confirmation + UTR, and reconcile against the Cashfree settlement report.
5. Monitor daily via `GET /api/admin/payouts/daily-report` and keep the emergency stop button ready (`POST /api/admin/payouts/emergency-stop`).
