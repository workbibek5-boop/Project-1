/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Official Cashfree Payouts V2 Adapter (Sandbox-first, zero V1/V1.2 endpoints).
 *
 * Official Base URLs:
 *   - Sandbox:    https://sandbox.cashfree.com/payout
 *   - Production: https://api.cashfree.com/payout
 *
 * Official V2 Endpoints:
 *   - Create Beneficiary: POST /beneficiary
 *   - Get Beneficiary:    GET  /beneficiary?beneficiary_id=<id>
 *   - Standard Transfer:  POST /transfers
 *   - Get Transfer Status: GET /transfers?transfer_id=<id>
 *
 * Official V2 Auth Headers:
 *   - x-client-id
 *   - x-client-secret
 *   - x-api-version (2024-01-01)
 *
 * Safety rules:
 *   - Default environment is strictly `sandbox`. Browser requests cannot override env.
 *   - Never retry POST /transfers blindly on timeout or 5XX — query GET /transfers first.
 *   - Never log client secret or plaintext bank account numbers.
 */

import {
  UnconfiguredPayoutProviderAdapter,
  mapCashfreeV2Status,
  toCashfreeBeneficiaryId,
  toCashfreeTransferId,
  verifyCashfreeWebhookV2Signature,
  type PayoutProviderAdapter,
  type PayoutTransferMethod,
  type PayoutTransferRequest,
  type PayoutTransferResponse,
} from './payoutProviderAdapter.ts';

export const CASHFREE_V2_SANDBOX_BASE_URL = 'https://sandbox.cashfree.com/payout';
export const CASHFREE_V2_PRODUCTION_BASE_URL = 'https://api.cashfree.com/payout';
export const CASHFREE_V2_DEFAULT_API_VERSION = '2024-01-01';

export interface CashfreePayoutV2Config {
  env: 'sandbox' | 'production';
  clientId: string;
  clientSecret: string;
  apiVersion: string;
  webhookSecret?: string;
  webhookSecretPrevious?: string | null;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface CashfreeBeneficiaryInput {
  beneficiaryId: string;
  name: string;
  bankAccountNumber: string;
  bankIfsc: string;
  email?: string;
  phone?: string;
  address?: string;
}

export function validateCashfreeEnvConfig(env: NodeJS.ProcessEnv = process.env): {
  valid: boolean;
  env: 'sandbox' | 'production';
  missing: string[];
  errors: string[];
  apiVersion: string;
} {
  const rawMode = (env.CASHFREE_PAYOUT_ENV || 'sandbox').trim().toLowerCase();
  const errors: string[] = [];
  if (rawMode !== 'sandbox' && rawMode !== 'production') {
    errors.push(`Invalid CASHFREE_PAYOUT_ENV="${rawMode}" (must be "sandbox" or "production").`);
  }
  const missing: string[] = [];
  if (!(env.CASHFREE_CLIENT_ID || '').trim()) missing.push('CASHFREE_CLIENT_ID');
  if (!(env.CASHFREE_CLIENT_SECRET || '').trim()) missing.push('CASHFREE_CLIENT_SECRET');
  const apiVersion = (env.CASHFREE_API_VERSION || CASHFREE_V2_DEFAULT_API_VERSION).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(apiVersion)) {
    errors.push('CASHFREE_API_VERSION must match YYYY-MM-DD (e.g. 2024-01-01).');
  }
  return {
    valid: missing.length === 0 && errors.length === 0,
    env: rawMode === 'production' ? 'production' : 'sandbox',
    missing,
    errors,
    apiVersion,
  };
}

export class CashfreePayoutV2Adapter implements PayoutProviderAdapter {
  readonly providerName = 'cashfree_payouts_v2';
  readonly mode: 'sandbox' | 'production';
  readonly supportedMethods: readonly PayoutTransferMethod[] = ['imps', 'neft', 'rtgs', 'upi', 'bank_transfer'];

  private readonly baseUrl: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly apiVersion: string;
  private readonly webhookSecret: string;
  private readonly webhookSecretPrevious: string | null;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: CashfreePayoutV2Config) {
    if (!config.clientId?.trim() || !config.clientSecret?.trim()) {
      throw new Error('CASHFREE_CONFIG_INVALID: clientId and clientSecret are required.');
    }
    this.mode = config.env === 'production' ? 'production' : 'sandbox';
    this.baseUrl =
      this.mode === 'production' ? CASHFREE_V2_PRODUCTION_BASE_URL : CASHFREE_V2_SANDBOX_BASE_URL;
    this.clientId = config.clientId.trim();
    this.clientSecret = config.clientSecret.trim();
    this.apiVersion = (config.apiVersion || CASHFREE_V2_DEFAULT_API_VERSION).trim();
    this.webhookSecret = (config.webhookSecret || this.clientSecret).trim();
    this.webhookSecretPrevious = config.webhookSecretPrevious?.trim() || null;
    this.timeoutMs = config.timeoutMs ?? 15000;
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
  }

  isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret);
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'x-client-id': this.clientId,
      'x-client-secret': this.clientSecret,
      'x-api-version': this.apiVersion,
    };
  }

  private mapTransferMode(method: PayoutTransferMethod): string {
    switch (method) {
      case 'imps':
        return 'imps';
      case 'neft':
        return 'neft';
      case 'rtgs':
        return 'rtgs';
      case 'upi':
        return 'upi';
      default:
        return 'banktransfer';
    }
  }

  private async requestJson(path: string, init: RequestInit): Promise<{
    ok: boolean;
    status: number;
    data: any;
    timedOut: boolean;
    networkError?: string;
  }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers: { ...this.headers(), ...(init.headers as Record<string, string> | undefined) },
        signal: controller.signal,
      });
      const text = await resp.text();
      let data: any = {};
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = { rawText: text.slice(0, 300) };
        }
      }
      return { ok: resp.ok, status: resp.status, data, timedOut: false };
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError' || String(err?.message || '').toLowerCase().includes('timeout');
      return { ok: false, status: 0, data: null, timedOut: true, networkError: isAbort ? 'REQUEST_TIMEOUT' : (err?.message || 'NETWORK_ERROR') };
    } finally {
      clearTimeout(timer);
    }
  }

  async createBeneficiary(input: CashfreeBeneficiaryInput) {
    const beneficiaryId = toCashfreeBeneficiaryId(input.beneficiaryId, 1);
    const body = {
      beneficiary_id: beneficiaryId,
      beneficiary_name: input.name.trim(),
      beneficiary_instrument_details: {
        bank_account_number: input.bankAccountNumber.trim(),
        bank_ifsc: input.bankIfsc.trim().toUpperCase(),
      },
      beneficiary_contact_details: {
        ...(input.email ? { beneficiary_email: input.email.trim() } : {}),
        ...(input.phone ? { beneficiary_phone: input.phone.trim() } : {}),
        ...(input.address ? { beneficiary_address: input.address.trim() } : {}),
      },
    };
    const res = await this.requestJson('/beneficiary', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (res.ok) {
      return { ok: true as const, status: res.status, beneficiaryId: String(res.data?.beneficiary_id || beneficiaryId), data: res.data };
    }
    return {
      ok: false as const,
      status: res.status,
      code: String(res.data?.code || res.networkError || 'BENEFICIARY_CREATE_FAILED'),
      error: String(res.data?.message || res.networkError || `Cashfree beneficiary creation failed (HTTP ${res.status}).`),
    };
  }

  async getBeneficiary(beneficiaryId: string) {
    const cleanId = encodeURIComponent(String(beneficiaryId || '').trim());
    const res = await this.requestJson(`/beneficiary?beneficiary_id=${cleanId}`, { method: 'GET' });
    if (res.ok) {
      return { ok: true as const, found: true as const, status: res.status, data: res.data };
    }
    if (res.status === 404) {
      return { ok: true as const, found: false as const, status: 404, data: null };
    }
    return {
      ok: false as const,
      found: false as const,
      status: res.status,
      code: String(res.data?.code || res.networkError || 'BENEFICIARY_LOOKUP_FAILED'),
      error: String(res.data?.message || res.networkError || `Cashfree beneficiary lookup failed (HTTP ${res.status}).`),
    };
  }

  async fetchTransferStatus(transferIdOrCfId: string, _environment: 'production' | 'sandbox'): Promise<PayoutTransferResponse> {
    const clean = toCashfreeTransferId(transferIdOrCfId);
    const res = await this.requestJson(`/transfers?transfer_id=${encodeURIComponent(clean)}`, { method: 'GET' });
    if (!res.ok) {
      return {
        providerName: this.providerName,
        providerTxnId: null,
        transferId: clean,
        status: res.status === 404 ? 'pending' : 'timeout',
        normalizedStatus: 'UNKNOWN',
        rawStatusCode: String(res.data?.code || res.networkError || `HTTP_${res.status}`),
        errorMessage: String(res.data?.message || res.networkError || 'Unable to verify transfer status with Cashfree.'),
        confirmedByProvider: false,
      };
    }

    const mapped = mapCashfreeV2Status(res.data?.status, res.data?.status_code);
    const cfTransferId = res.data?.cf_transfer_id ? String(res.data.cf_transfer_id) : null;
    const utr = res.data?.transfer_utr ? String(res.data.transfer_utr) : res.data?.utr ? String(res.data.utr) : null;
    return {
      providerName: this.providerName,
      providerTxnId: cfTransferId,
      transferId: String(res.data?.transfer_id || clean),
      utr,
      status: mapped.internal,
      normalizedStatus: mapped.normalized,
      rawStatusCode: String(res.data?.status_code || res.data?.status || ''),
      errorMessage: mapped.internal === 'failed' || mapped.internal === 'rejected' || mapped.internal === 'reversed'
        ? String(res.data?.status_description || res.data?.message || mapped.normalized)
        : undefined,
      confirmedByProvider: mapped.normalized === 'SUCCESS' && Boolean(cfTransferId),
    };
  }

  async initiateTransfer(req: PayoutTransferRequest): Promise<PayoutTransferResponse> {
    // Hard safety: never route a production transfer through a sandbox adapter or vice versa.
    if (req.environment !== this.mode) {
      return {
        providerName: this.providerName,
        providerTxnId: null,
        status: 'unconfigured',
        normalizedStatus: 'UNKNOWN',
        rawStatusCode: 'ENV_MISMATCH_BLOCKED',
        errorMessage: `Environment mismatch blocked: adapter mode is "${this.mode}" but request environment is "${req.environment}".`,
        confirmedByProvider: false,
      };
    }
    if (!Number.isInteger(req.amountPaise) || req.amountPaise <= 0) {
      return {
        providerName: this.providerName,
        providerTxnId: null,
        status: 'rejected',
        normalizedStatus: 'REJECTED',
        rawStatusCode: 'INVALID_AMOUNT',
        errorMessage: 'Transfer amount must be a positive integer in paise.',
        confirmedByProvider: false,
      };
    }

    const transferId = toCashfreeTransferId(req.instructionRef);
    const beneficiaryId = req.beneficiaryId || toCashfreeBeneficiaryId(req.instructionRef, 1);

    // Ensure beneficiary exists when plaintext bank details are supplied in-memory.
    if (req.beneficiary.accountNumberPlaintext) {
      const lookup = await this.getBeneficiary(beneficiaryId);
      if (lookup.ok && !lookup.found) {
        const created = await this.createBeneficiary({
          beneficiaryId,
          name: req.beneficiary.accountHolderName,
          bankAccountNumber: req.beneficiary.accountNumberPlaintext,
          bankIfsc: req.beneficiary.ifscCode,
        });
        if (!created.ok) {
          return {
            providerName: this.providerName,
            providerTxnId: null,
            transferId,
            status: 'failed',
            normalizedStatus: 'FAILED',
            rawStatusCode: created.code,
            errorMessage: created.error,
            confirmedByProvider: false,
          };
        }
      }
    }

    const payload = {
      transfer_id: transferId,
      transfer_amount: Number((req.amountPaise / 100).toFixed(2)),
      transfer_mode: this.mapTransferMode(req.method),
      beneficiary_details: { beneficiary_id: beneficiaryId },
      transfer_remarks: req.narration.slice(0, 70),
    };

    const res = await this.requestJson('/transfers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    // CRITICAL: On timeout or 5XX, NEVER blindly retry POST /transfers! Query status first.
    if (res.timedOut || res.status >= 500) {
      return this.fetchTransferStatus(transferId, req.environment);
    }

    if (!res.ok) {
      const isAuthErr = res.status === 401 || res.status === 403;
      const isDup = res.status === 409;
      if (isDup) {
        return this.fetchTransferStatus(transferId, req.environment);
      }
      return {
        providerName: this.providerName,
        providerTxnId: null,
        transferId,
        status: isAuthErr ? 'failed' : 'rejected',
        normalizedStatus: isAuthErr ? 'FAILED' : 'REJECTED',
        rawStatusCode: String(res.data?.code || `HTTP_${res.status}`),
        errorMessage: String(res.data?.message || `Cashfree transfer rejected (HTTP ${res.status}).`),
        confirmedByProvider: false,
      };
    }

    const mapped = mapCashfreeV2Status(res.data?.status, res.data?.status_code);
    const cfTransferId = res.data?.cf_transfer_id ? String(res.data.cf_transfer_id) : null;
    const utr = res.data?.transfer_utr ? String(res.data.transfer_utr) : null;
    return {
      providerName: this.providerName,
      providerTxnId: cfTransferId,
      transferId: String(res.data?.transfer_id || transferId),
      utr,
      status: mapped.internal,
      normalizedStatus: mapped.normalized,
      rawStatusCode: String(res.data?.status_code || res.data?.status || ''),
      // Initiation response RECEIVED is NEVER marked confirmedByProvider=true.
      confirmedByProvider: mapped.normalized === 'SUCCESS' && Boolean(cfTransferId),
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
      activeSecret: this.webhookSecret,
      previousSecret: this.webhookSecretPrevious,
      toleranceSeconds: params.toleranceSeconds,
    });
  }
}

export function createCashfreeAdapterFromEnv(env: NodeJS.ProcessEnv = process.env): PayoutProviderAdapter {
  const check = validateCashfreeEnvConfig(env);
  if (!check.valid) {
    return new UnconfiguredPayoutProviderAdapter();
  }
  return new CashfreePayoutV2Adapter({
    env: check.env,
    clientId: String(env.CASHFREE_CLIENT_ID),
    clientSecret: String(env.CASHFREE_CLIENT_SECRET),
    apiVersion: check.apiVersion,
    webhookSecret: env.CASHFREE_WEBHOOK_SECRET || env.CASHFREE_CLIENT_SECRET,
    webhookSecretPrevious: env.CASHFREE_WEBHOOK_SECRET_PREVIOUS || null,
  });
}
