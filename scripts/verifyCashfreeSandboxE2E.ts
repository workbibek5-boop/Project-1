/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Official Cashfree Payouts V2 Live Sandbox E2E Script (Phase 5)
 *
 * SAFETY:
 *   - Strictly sandbox-only (`CASHFREE_PAYOUT_ENV=sandbox`). Refuses `production`.
 *   - Exits cleanly with BLOCKED status if sandbox credentials are not set.
 *   - Uses official Cashfree test beneficiary placeholders only (never real member bank data).
 *
 * Usage:
 *   CASHFREE_PAYOUT_ENV=sandbox CASHFREE_CLIENT_ID=... CASHFREE_CLIENT_SECRET=... \
 *   CASHFREE_WEBHOOK_SECRET=... npx tsx scripts/verifyCashfreeSandboxE2E.ts
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  CashfreePayoutV2Adapter,
  validateCashfreeEnvConfig,
} from '../src/server/cashfreePayoutV2Adapter.ts';
import {
  toCashfreeBeneficiaryId,
  toCashfreeTransferId,
  verifyCashfreeWebhookV2Signature,
} from '../src/server/payoutProviderAdapter.ts';

async function main() {
  const check = validateCashfreeEnvConfig(process.env);
  if (check.env !== 'sandbox') {
    console.error('BLOCKED: Refusing to run live E2E script outside sandbox mode.');
    process.exit(2);
  }
  if (!check.valid) {
    console.error(`BLOCKED: Cashfree sandbox credentials missing (${check.missing.join(', ')}).`);
    console.error('Set CASHFREE_PAYOUT_ENV=sandbox, CASHFREE_CLIENT_ID, CASHFREE_CLIENT_SECRET, CASHFREE_API_VERSION=2024-01-01, and CASHFREE_WEBHOOK_SECRET.');
    process.exit(2);
  }

  const adapter = new CashfreePayoutV2Adapter({
    env: 'sandbox',
    clientId: String(process.env.CASHFREE_CLIENT_ID),
    clientSecret: String(process.env.CASHFREE_CLIENT_SECRET),
    apiVersion: check.apiVersion,
    webhookSecret: process.env.CASHFREE_WEBHOOK_SECRET || process.env.CASHFREE_CLIENT_SECRET,
    webhookSecretPrevious: process.env.CASHFREE_WEBHOOK_SECRET_PREVIOUS || null,
  });

  const tag = Date.now().toString(36).toUpperCase();
  const beneficiaryId = toCashfreeBeneficiaryId(`ELV_SBX_${tag}`, 1);
  const transferId = toCashfreeTransferId(`ELV_SBX_TX_${tag}`);

  console.log(`Starting live Cashfree Payouts V2 SANDBOX E2E (${check.apiVersion})...`);

  // 1. Create official sandbox test beneficiary
  const created = await adapter.createBeneficiary({
    beneficiaryId,
    name: 'Cashfree Test Beneficiary',
    bankAccountNumber: process.env.CASHFREE_TEST_BANK_ACCOUNT || '000000000000',
    bankIfsc: process.env.CASHFREE_TEST_BANK_IFSC || 'YESB0000001',
    email: 'sandbox-test@elevatextile.example',
    phone: '9999999999',
    address: 'Sandbox Verification',
  });
  assert.equal(created.ok, true, `Beneficiary creation failed: ${created.ok ? '' : created.error}`);
  console.log(`PASS [1] Created sandbox beneficiary: ${created.beneficiaryId}`);

  // 2. Fetch beneficiary back
  const fetched = await adapter.getBeneficiary(created.beneficiaryId);
  assert.equal(fetched.ok, true);
  assert.equal(fetched.found, true);
  console.log('PASS [2] Verified GET /beneficiary response.');

  // 3. Initiate ₹1.00 (100 paise) sandbox IMPS transfer
  const initResp = await adapter.initiateTransfer({
    instructionRef: transferId,
    idempotencyKey: `sbx::${transferId}`,
    environment: 'sandbox',
    amountPaise: 100,
    currency: 'INR',
    method: 'imps',
    beneficiaryId: created.beneficiaryId,
    beneficiary: {
      accountHolderName: 'Cashfree Test Beneficiary',
      bankName: 'Sandbox Test Bank',
      ifscCode: process.env.CASHFREE_TEST_BANK_IFSC || 'YESB0000001',
      accountNumberMasked: 'XXXXXX0000',
    },
    narration: 'ELEVA Sandbox E2E',
  });
  assert.notEqual(initResp.status, 'unconfigured');
  console.log(`PASS [3] POST /transfers returned normalized=${initResp.normalizedStatus} internal=${initResp.status} (cf_id=${initResp.providerTxnId || 'pending'}).`);

  // 4. Poll GET /transfers status
  const statusResp = await adapter.fetchTransferStatus(transferId, 'sandbox');
  console.log(`PASS [4] GET /transfers returned normalized=${statusResp.normalizedStatus} internal=${statusResp.status} confirmed=${statusResp.confirmedByProvider}.`);

  // 5. Local signed webhook verification test using configured sandbox webhook secret
  const ts = String(Date.now());
  const sampleBody = JSON.stringify({
    type: 'LOW_BALANCE_ALERT',
    event_time: new Date().toISOString(),
    data: { current_balance: 1000 },
  });
  const secret = process.env.CASHFREE_WEBHOOK_SECRET || String(process.env.CASHFREE_CLIENT_SECRET);
  const sig = crypto.createHmac('sha256', secret).update(ts + sampleBody).digest('base64');
  const sigCheck = verifyCashfreeWebhookV2Signature({
    rawBody: sampleBody,
    timestampHeader: ts,
    signatureHeader: sig,
    activeSecret: secret,
  });
  assert.equal(sigCheck.valid, true);
  console.log('PASS [5] Webhook V2 HMAC-SHA256 signature verification succeeded with configured sandbox secret.');

  console.log('\nSANDBOX E2E SCRIPT COMPLETE. Next step: verify incoming Cashfree dashboard webhook delivery to /api/webhooks/payout/cashfree_payouts_v2.');
}

main().catch((err) => {
  console.error('SANDBOX E2E FAILED:', err);
  process.exit(1);
});
