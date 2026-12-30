/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Provider-Independent Payout Adapter Interface & HMAC-SHA256 Webhook Verification.
 *
 * IMPORTANT:
 *  - No live payment provider is configured or selected yet.
 *  - Never hardcode provider credentials or invent production API endpoints.
 *  - In production mode without an approved, configured provider adapter,
 *    transfers are ALWAYS blocked (fail-closed).
 *  - Only sandbox/test mode may use deterministic simulated responses during tests.
 */

import crypto from 'node:crypto';
import { timingSafeEqualHex } from './crypto.ts';

export type PayoutTransferMethod = 'imps' | 'neft' | 'rtgs' | 'upi' | 'bank_transfer';

export type ProviderTransferStatus = 'succeeded' | 'pending' | 'failed' | 'reversed' | 'rejected' | 'timeout' | 'unconfigured';

export type CashfreeNormalizedStatus =
  | 'CREATED'
  | 'PENDING'
  | 'SUCCESS'
  | 'FAILED'
  | 'REVERSED'
  | 'REJECTED'
  | 'UNKNOWN';

export function toCashfreeTransferId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_]/g, '_').replace(/_+/g, '_');
  if (!cleaned) return `ELV_${Date.now()}`.slice(0, 40);
  return cleaned.slice(0, 40);
}

export function toCashfreeBeneficiaryId(accountId: string, bankVersion: number): string {
  const cleaned = `${accountId}_v${bankVersion}`.replace(/[^a-zA-Z0-9\-_|.]/g, '_');
  return cleaned.slice(0, 50);
}

/**
 * Strictly maps Cashfree Payouts V2 statuses to normalized internal states.
 * RECEIVED / APPROVAL_PENDING / SENT_TO_BENEFICIARY / QUEUED NEVER map to SUCCESS.
 */
export function mapCashfreeV2Status(rawStatus: string | null | undefined, statusCode?: string | null): {
  normalized: CashfreeNormalizedStatus;
  internal: ProviderTransferStatus;
} {
  const s = String(rawStatus || '').trim().toUpperCase();
  const c = String(statusCode || '').trim().toUpperCase();
  if (s === 'SUCCESS' && c !== 'SENT_TO_BENEFICIARY') {
    return { normalized: 'SUCCESS', internal: 'succeeded' };
  }
  if (s === 'SUCCESS' && c === 'SENT_TO_BENEFICIARY') {
    return { normalized: 'PENDING', internal: 'pending' };
  }
  if (s === 'FAILED') return { normalized: 'FAILED', internal: 'failed' };
  if (s === 'REVERSED') return { normalized: 'REVERSED', internal: 'reversed' };
  if (s === 'REJECTED') return { normalized: 'REJECTED', internal: 'rejected' };
  if (s === 'CREATED') return { normalized: 'CREATED', internal: 'pending' };
  if (['PENDING', 'RECEIVED', 'APPROVAL_PENDING', 'QUEUED', 'SENT_TO_BENEFICIARY', 'MANUALLY_REJECTED_PENDING'].includes(s)) {
    return { normalized: 'PENDING', internal: 'pending' };
  }
  return { normalized: 'UNKNOWN', internal: 'timeout' };
}

/**
 * Official Cashfree Payouts V2 Webhook Signature Verification:
 *   signedPayload = x-webhook-timestamp + exactRawBody
 *   expected      = Base64(HMAC-SHA256(signedPayload, secret))
 * Compares using constant-time Buffer comparison; supports active + optional previous secret.
 */
export function verifyCashfreeWebhookV2Signature(params: {
  rawBody: Buffer | string;
  timestampHeader: string;
  signatureHeader: string;
  activeSecret: string;
  previousSecret?: string | null;
  toleranceSeconds?: number;
}): { valid: boolean; matchedSecret?: 'active' | 'previous'; reason?: string } {
  const ts = String(params.timestampHeader || '').trim();
  const providedB64 = String(params.signatureHeader || '').trim();
  if (!ts || !providedB64) {
    return { valid: false, reason: 'MISSING_WEBHOOK_HEADERS' };
  }
  if (!params.activeSecret && !params.previousSecret) {
    return { valid: false, reason: 'WEBHOOK_SECRET_NOT_CONFIGURED' };
  }

  // Optional replay-window enforcement (Cashfree sends millisecond or second epoch timestamps).
  if (params.toleranceSeconds && params.toleranceSeconds > 0 && /^\d+$/.test(ts)) {
    const tsNum = Number(ts);
    const tsSec = tsNum > 1e12 ? Math.floor(tsNum / 1000) : tsNum;
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - tsSec) > params.toleranceSeconds) {
      return { valid: false, reason: 'WEBHOOK_TIMESTAMP_OUT_OF_RANGE' };
    }
  }

  const rawBuf = Buffer.isBuffer(params.rawBody) ? params.rawBody : Buffer.from(String(params.rawBody || ''), 'utf8');
  const signedPayload = Buffer.concat([Buffer.from(ts, 'utf8'), rawBuf]);

  const compare = (secret: string): boolean => {
    const expectedB64 = crypto.createHmac('sha256', secret).update(signedPayload).digest('base64');
    const a = Buffer.from(expectedB64, 'utf8');
    const b = Buffer.from(providedB64, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  };

  if (params.activeSecret && compare(params.activeSecret)) {
    return { valid: true, matchedSecret: 'active' };
  }
  if (params.previousSecret && compare(params.previousSecret)) {
    return { valid: true, matchedSecret: 'previous' };
  }
  return { valid: false, reason: 'SIGNATURE_MISMATCH' };
}

export interface PayoutTransferRequest {
  instructionRef: string;
  idempotencyKey: string;
  environment: 'production' | 'sandbox';
  amountPaise: number;
  currency: 'INR';
  method: PayoutTransferMethod;
  beneficiaryId?: string;
  beneficiary: {
    accountHolderName: string;
    bankName: string;
    ifscCode: string;
    accountNumberMasked: string;
    accountNumberPlaintext?: string; // Passed strictly in-memory over TLS when provider is active; NEVER logged.
  };
  narration: string;
  metadata?: Record<string, string>;
}

export interface PayoutTransferResponse {
  providerName: string;
  providerTxnId: string | null;
  transferId?: string | null;
  utr?: string | null;
  status: ProviderTransferStatus;
  normalizedStatus?: CashfreeNormalizedStatus;
  rawStatusCode?: string;
  errorMessage?: string;
  confirmedByProvider: boolean;
}

export interface PayoutProviderAdapter {
  readonly providerName: string;
  readonly mode: 'sandbox' | 'production' | 'unconfigured';
  readonly supportedMethods: readonly PayoutTransferMethod[];
  isConfigured(): boolean;
  initiateTransfer(req: PayoutTransferRequest): Promise<PayoutTransferResponse>;
  fetchTransferStatus(providerTxnId: string, environment: 'production' | 'sandbox'): Promise<PayoutTransferResponse>;
  verifyWebhookSignature(params: {
    rawBody: Buffer | string;
    signatureHeader: string;
    timestampHeader?: string;
    toleranceSeconds?: number;
  }): { valid: boolean; reason?: string };
}

/**
 * Constant-time HMAC-SHA256 webhook signature verifier with optional replay timestamp check.
 */
export function verifyHmacWebhookSignature(params: {
  rawBody: Buffer | string;
  secret: string;
  signatureHeader: string;
  timestampHeader?: string;
  toleranceSeconds?: number;
}): { valid: boolean; reason?: string } {
  const secret = String(params.secret || '');
  if (!secret) {
    return { valid: false, reason: 'WEBHOOK_SECRET_NOT_CONFIGURED' };
  }
  const providedSig = String(params.signatureHeader || '').trim().replace(/^sha256=/i, '');
  if (!/^[0-9a-f]{64}$/i.test(providedSig)) {
    return { valid: false, reason: 'MALFORMED_SIGNATURE_HEADER' };
  }

  let signingPayload: Buffer;
  const rawBuf = Buffer.isBuffer(params.rawBody) ? params.rawBody : Buffer.from(String(params.rawBody || ''), 'utf8');
  if (params.timestampHeader) {
    const tsNum = Number(params.timestampHeader);
    const tol = params.toleranceSeconds ?? 300;
    if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > tol) {
      return { valid: false, reason: 'WEBHOOK_TIMESTAMP_OUT_OF_RANGE' };
    }
    signingPayload = Buffer.concat([Buffer.from(`${params.timestampHeader}.`, 'utf8'), rawBuf]);
  } else {
    signingPayload = rawBuf;
  }

  const expectedHex = crypto.createHmac('sha256', secret).update(signingPayload).digest('hex');
  const valid = timingSafeEqualHex(expectedHex.toLowerCase(), providedSig.toLowerCase());
  return valid ? { valid: true } : { valid: false, reason: 'SIGNATURE_MISMATCH' };
}

/**
 * Fail-closed default adapter used when Cashfree V2 credentials are absent.
 */
export class UnconfiguredPayoutProviderAdapter implements PayoutProviderAdapter {
  readonly providerName = 'cashfree_v2_unconfigured';
  readonly mode = 'unconfigured' as const;
  readonly supportedMethods: readonly PayoutTransferMethod[] = ['imps', 'neft', 'rtgs', 'upi', 'bank_transfer'];

  isConfigured(): boolean {
    return false;
  }

  async initiateTransfer(_req: PayoutTransferRequest): Promise<PayoutTransferResponse> {
    return {
      providerName: this.providerName,
      providerTxnId: null,
      status: 'unconfigured',
      normalizedStatus: 'UNKNOWN',
      rawStatusCode: 'CASHFREE_CREDENTIALS_MISSING',
      errorMessage: 'Cashfree Payouts V2 sandbox credentials are not configured (set CASHFREE_CLIENT_ID, CASHFREE_CLIENT_SECRET, CASHFREE_API_VERSION).',
      confirmedByProvider: false,
    };
  }

  async fetchTransferStatus(_providerTxnId: string): Promise<PayoutTransferResponse> {
    return {
      providerName: this.providerName,
      providerTxnId: null,
      status: 'unconfigured',
      normalizedStatus: 'UNKNOWN',
      rawStatusCode: 'CASHFREE_CREDENTIALS_MISSING',
      errorMessage: 'Cashfree Payouts V2 credentials are not configured.',
      confirmedByProvider: false,
    };
  }

  verifyWebhookSignature(params: {
    rawBody: Buffer | string;
    signatureHeader: string;
    timestampHeader?: string;
    toleranceSeconds?: number;
  }): { valid: boolean; reason?: string } {
    return verifyCashfreeWebhookV2Signature({
      rawBody: params.rawBody,
      timestampHeader: params.timestampHeader || '',
      signatureHeader: params.signatureHeader,
      activeSecret: process.env.CASHFREE_WEBHOOK_SECRET || process.env.CASHFREE_CLIENT_SECRET || '',
      previousSecret: process.env.CASHFREE_WEBHOOK_SECRET_PREVIOUS || null,
      toleranceSeconds: params.toleranceSeconds,
    });
  }
}

export function getRequiredProviderCredentialsReport() {
  const envMode = (process.env.CASHFREE_PAYOUT_ENV || 'sandbox').trim().toLowerCase();
  const clientIdSet = Boolean((process.env.CASHFREE_CLIENT_ID || '').trim());
  const clientSecretSet = Boolean((process.env.CASHFREE_CLIENT_SECRET || '').trim());
  const apiVersion = (process.env.CASHFREE_API_VERSION || '2024-01-01').trim();
  const webhookSecretSet = Boolean((process.env.CASHFREE_WEBHOOK_SECRET || '').trim() || clientSecretSet);
  return {
    selectedProvider: 'cashfree_payouts_v2',
    mode: envMode === 'production' ? 'production' : 'sandbox',
    apiVersion,
    baseUrl: envMode === 'production' ? 'https://api.cashfree.com/payout' : 'https://sandbox.cashfree.com/payout',
    configured: clientIdSet && clientSecretSet,
    credentialsPresent: {
      CASHFREE_PAYOUT_ENV: envMode,
      CASHFREE_CLIENT_ID: clientIdSet,
      CASHFREE_CLIENT_SECRET: clientSecretSet,
      CASHFREE_API_VERSION: Boolean(apiVersion),
      CASHFREE_WEBHOOK_SECRET: webhookSecretSet,
      BANK_ENCRYPTION_KEY: Boolean((process.env.BANK_ENCRYPTION_KEY || '').trim()),
    },
    requiredEnvVars: [
      'BANK_ENCRYPTION_KEY',
      'CASHFREE_PAYOUT_ENV',
      'CASHFREE_CLIENT_ID',
      'CASHFREE_CLIENT_SECRET',
      'CASHFREE_API_VERSION',
      'CASHFREE_WEBHOOK_SECRET',
    ],
    note: 'Production transfers remain strictly disabled by ownerApproved=false and realPayoutsEnabled=false.',
  };
}
