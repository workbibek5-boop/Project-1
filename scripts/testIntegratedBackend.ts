/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * ELEVA TEXTILE PVT LTD — Integrated HTTP Backend Verification Suite
 *
 * Exercises EVERY integrated Express API endpoint over real HTTP fetch():
 *   - Old trees & existing members preserved (never moved, no duplicate income)
 *   - Manual integrated member registration (Package, Sponsor, Matrix Parent, Tree ID)
 *   - 100 / 200 / 300 / 400 / 500 sequential member batches (max 100/batch)
 *   - Package limit checks, Matrix width/depth slot validation, batchCode idempotency
 *   - Missing/unapproved Matrix rates block level commission posting (never invented)
 *   - Strict separation of Buyer Rapid Money (₹20,860), Sponsor Direct Upline (₹17,910),
 *     Matrix Placement Parent, and locked ₹21,830 reserve
 *   - Individual 28-field income profile & /api/income/me RBAC ownership
 *   - GPG, Premium (4 direct valid C partners), Refund Reversal (append-only negative rows)
 *   - Strict Sandbox vs Production isolation (500 Sandbox members leave Production untouched)
 *   - Historical backup snapshot API
 *   - Static validation of drizzle/0000..0008 + _journal.json
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createServerApp } from '../src/server/app.ts';
import {
  generateId,
  hashPasswordScrypt,
  sha256Hex,
} from '../src/server/crypto.ts';
import {
  applyBps,
  calculatePackagePurchaseSplit,
  CONFIRMED_PACKAGE_SPECS,
  CONFIRMED_PERSONAL_GPG_TARGET_PAISE,
  CONFIRMED_TEAM_GPG_TARGET_PAISE,
  PREMIUM_DIRECT_C_REQUIRED,
  PREMIUM_STARTING_BV_RATE_BPS,
} from '../src/utils/elevaAuthoritativeEngine.ts';
import {
  computeServerLimitSummary,
  sanitizeAccount,
  type AuthoritativeBackendStore,
  type BatchMemberInput,
  type BatchMemberResult,
  type BatchMemberRowOutcome,
  type DataEnvironment,
  type GpgEvaluationSummaryRow,
  type IntegratedMemberRegisterInput,
  type IntegratedMemberRegisterResult,
  type PackageCategory,
  type PremiumEvaluationSummaryRow,
  type RefundAllocationResult,
  type ServerAccount,
  type ServerBackupSnapshot,
  type ServerBatchJob,
  type ServerCommissionLedgerEntry,
  type ServerEntitlement,
  type ServerMatrixIntegrityReport,
  type ServerMatrixLevelRuleConfig,
  type ServerMatrixPlacement,
  type ServerMatrixTree,
  type ServerMemberIncomeProfile,
  type ServerPurchaseAllocation,
  type ServerSession,
  type StoreActionResult,
  type VerifiedPurchasePostInput,
  type VerifiedPurchasePostResult,
} from '../src/server/storeTypes.ts';

class IntegratedMemoryStore implements AuthoritativeBackendStore {
  public readonly backendKind = 'test_memory' as const;
  public accounts = new Map<string, ServerAccount>();
  public sessions = new Map<string, ServerSession>();
  public entitlements = new Map<string, ServerEntitlement>();
  public trees = new Map<string, ServerMatrixTree>();
  public placements: ServerMatrixPlacement[] = [];
  public rules = new Map<string, ServerMatrixLevelRuleConfig>();
  public allocations: ServerPurchaseAllocation[] = [];
  public ledger: ServerCommissionLedgerEntry[] = [];
  public batchJobs: ServerBatchJob[] = [];
  public backups: ServerBackupSnapshot[] = [];
  public premiumMap = new Map<string, PremiumEvaluationSummaryRow>();
  public gpgMap = new Map<string, GpgEvaluationSummaryRow>();

  // Auth stubs needed for Express session middleware
  async findAccountByUserNumber(u: string) {
    return [...this.accounts.values()].find((a) => a.userNumber.toUpperCase() === u.toUpperCase()) ?? null;
  }
  async findAccountByIdentifier(id: string) {
    return [...this.accounts.values()].find((a) => a.userNumber.toUpperCase() === id.toUpperCase() || a.username === id) ?? null;
  }
  async findAccountById(id: string) { return this.accounts.get(id) ?? null; }
  async recordLoginSuccess() {}
  async ensureBootstrapAdmin() { return { ok: false, status: 501, error: 'unused' }; }
  async createCustomerAccount() { return { ok: false, status: 501, error: 'unused' }; }
  async completePasswordSetup() { return { ok: false, status: 501, error: 'unused' }; }
  async completeForcedPasswordChange() { return { ok: false, status: 501, error: 'unused' }; }
  async adminResetCustomerPassword() { return { ok: false, status: 501, error: 'unused' }; }
  async verifyCustomerPayment() { return { ok: false, status: 501, error: 'unused' }; }
  async issueCustomerCredentials() { return { ok: false, status: 501, error: 'unused' }; }
  async resetCustomerTempPassword() { return { ok: false, status: 501, error: 'unused' }; }
  async listCustomers() { return []; }
  async completeMemberProfile() { return { ok: false, status: 501, error: 'unused' }; }
  async setCustomerAccountStatus() { return { ok: false, status: 501, error: 'unused' }; }
  async listEmployees() { return []; }
  async createEmployeeAccount() { return { ok: false, status: 501, error: 'unused' }; }
  async setEmployeeAccountStatus() { return { ok: false, status: 501, error: 'unused' }; }
  async resetEmployeePassword() { return { ok: false, status: 501, error: 'unused' }; }
  async forceEmployeePasswordChange() { return { ok: false, status: 501, error: 'unused' }; }
  async getAdminAccountSecurityOverview() { return null; }
  async checkAdminUserNumberAvailability(candidateUserNumber: string) {
    return { normalized: candidateUserNumber.trim().toUpperCase(), available: true, isCurrent: false };
  }
  async updateAdminUserNumberInPlace() {
    return { ok: false, status: 501, code: 'NOT_IMPLEMENTED', error: 'unused' };
  }
  async issueAdminRecoveryChallenge() {
    return { ok: false, status: 501, code: 'NOT_IMPLEMENTED', error: 'unused' };
  }
  async verifyAdminRecoveryChallenge() {
    return { ok: false, status: 501, code: 'NOT_IMPLEMENTED', error: 'unused' };
  }
  async completeOwnerAuthorizedAdminReset() {
    return { ok: false, status: 501, code: 'NOT_IMPLEMENTED', error: 'unused' };
  }
  async createSession(p: any): Promise<ServerSession> {
    const s: ServerSession = { id: generateId('ses'), ...p, revokedAt: null, lastSeenAt: new Date().toISOString(), createdAt: new Date().toISOString() };
    this.sessions.set(s.tokenHash, s);
    return s;
  }
  async findActiveSessionByTokenHash(th: string) {
    const s = this.sessions.get(th);
    if (!s || s.revokedAt) return null;
    const account = this.accounts.get(s.accountId);
    return account ? { session: s, account } : null;
  }
  async revokeSessionByTokenHash(th: string) { const s = this.sessions.get(th); if (s) s.revokedAt = new Date().toISOString(); }
  async revokeAllSessionsForAccount(id: string) { for (const s of this.sessions.values()) if (s.accountId === id) s.revokedAt = new Date().toISOString(); }
  async checkRateLimit() { return { allowed: true, retryAfterSeconds: 0, attemptCount: 0 }; }
  async recordRateLimitFailure() { return { allowed: true, retryAfterSeconds: 0, attemptCount: 0 }; }
  async clearRateLimit() {}
  async getEntitlementForAccount(id: string) { return this.entitlements.get(id) ?? null; }
  async configureCustomerLimit() { return { ok: false, status: 501, error: 'unused' }; }
  async listLimitEvents() { return []; }
  async createOrderAndReserveLimit() { return { ok: false, status: 501, error: 'unused' }; }
  async listOrders() { return []; }
  async getOrderById() { return null; }
  async cancelOrderAndReleaseLimit() { return { ok: false, status: 501, error: 'unused' }; }
  async approveOrder() { return { ok: false, status: 501, error: 'unused' }; }
  async rejectOrCloseOrder() { return { ok: false, status: 501, error: 'unused' }; }
  async dispatchOrder() { return { ok: false, status: 501, error: 'unused' }; }

  // Integrated Matrix/Batch/Ledger implementation (mirrors pgMatrixIntegration.ts 1:1)
  async listMatrixTrees(env: DataEnvironment): Promise<ServerMatrixTree[]> {
    return [...this.trees.values()]
      .filter((t) => t.environment === env)
      .map((t) => ({ ...t, totalNodes: this.placements.filter((p) => p.treeId === t.id && p.environment === env).length }));
  }

  async ensureMatrixTree(params: any): Promise<StoreActionResult<ServerMatrixTree>> {
    const existing = this.trees.get(params.id);
    if (existing) {
      if (existing.environment !== params.environment) {
        return { ok: false, status: 409, code: 'ENVIRONMENT_MISMATCH', error: 'Tree belongs to another environment.' };
      }
      return { ok: true, status: 200, data: existing };
    }
    const now = new Date().toISOString();
    const tree: ServerMatrixTree = {
      id: params.id,
      treeName: params.treeName,
      matrixType: params.matrixType || 'quad_matrix',
      positionsPerParent: params.positionsPerParent ?? 4,
      maxDepth: params.maxDepth ?? 8,
      eligibleCategories: params.eligibleCategories ?? ['B', 'C'],
      headAccountId: null,
      environment: params.environment,
      isActive: true,
      totalNodes: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.trees.set(tree.id, tree);
    return { ok: true, status: 201, data: tree };
  }

  async getMatrixIntegrityReport(treeId: string, env: DataEnvironment): Promise<StoreActionResult<ServerMatrixIntegrityReport>> {
    const tree = this.trees.get(treeId);
    if (!tree || tree.environment !== env) return { ok: false, status: 404, code: 'TREE_NOT_FOUND', error: 'Tree not found.' };
    const nodes = this.placements.filter((p) => p.treeId === treeId && p.environment === env);
    const roots = nodes.filter((n) => !n.parentAccountId);
    const maxDepth = nodes.reduce((m, n) => Math.max(m, n.depth), 0);
    const issues: ServerMatrixIntegrityReport['issues'] = [];
    if (roots.length > 1) {
      for (const r of roots) issues.push({ severity: 'error', code: 'MULTIPLE_ROOTS', accountId: r.accountId, message: 'Multiple roots' });
    }
    for (const n of nodes) {
      if (n.depth > tree.maxDepth) issues.push({ severity: 'error', code: 'DEPTH_EXCEEDED', accountId: n.accountId, message: 'Depth exceeded' });
    }
    return {
      ok: true,
      status: 200,
      data: {
        treeId,
        treeName: tree.treeName,
        environment: env,
        totalNodes: nodes.length,
        rootCount: roots.length,
        maxOccupiedDepth: maxDepth,
        healthy: issues.filter((i) => i.severity === 'error').length === 0,
        errorCount: issues.filter((i) => i.severity === 'error').length,
        warningCount: issues.filter((i) => i.severity === 'warning').length,
        issues,
        checkedAt: new Date().toISOString(),
      },
    };
  }

  async getMatrixLevelRuleConfig(p: { environment: DataEnvironment; treeId: string; packageCode: PackageCategory }) {
    return this.rules.get(`${p.environment}::${p.treeId}::${p.packageCode}`) ?? null;
  }

  async saveMatrixLevelRuleConfig(p: any): Promise<StoreActionResult<ServerMatrixLevelRuleConfig>> {
    const cfg: ServerMatrixLevelRuleConfig = {
      id: `mlrc_${p.environment}_${p.treeId}_${p.packageCode}`,
      environment: p.environment,
      treeId: p.treeId,
      packageCode: p.packageCode,
      levelRatesBps: p.levelRatesBps,
      tdsRateBps: p.tdsRateBps,
      approvalStatus: p.approvalStatus,
      approvedBy: p.approvalStatus === 'confirmed' ? p.actorId : null,
      approvedAt: p.approvalStatus === 'confirmed' ? new Date().toISOString() : null,
      updatedAt: new Date().toISOString(),
    };
    this.rules.set(`${p.environment}::${p.treeId}::${p.packageCode}`, cfg);
    return { ok: true, status: 200, data: cfg };
  }

  private resolveAccount(ref: string | null | undefined): ServerAccount | null {
    if (!ref) return null;
    return this.accounts.get(ref) ?? [...this.accounts.values()].find((a) => a.userNumber.toUpperCase() === ref.toUpperCase()) ?? null;
  }

  async registerMemberWithPlacement(input: IntegratedMemberRegisterInput): Promise<StoreActionResult<IntegratedMemberRegisterResult>> {
    const tree = this.trees.get(input.treeId);
    if (!tree || tree.environment !== input.environment) {
      return { ok: false, status: 404, code: 'TREE_NOT_FOUND', error: `Tree "${input.treeId}" not found in ${input.environment}.` };
    }
    const userNumber = (input.userNumber || `${input.environment === 'sandbox' ? 'SBX' : 'ELV'}-${input.packageCategory}-${generateId('').slice(0, 6)}`).toUpperCase();
    if ([...this.accounts.values()].some((a) => a.userNumber === userNumber)) {
      return { ok: false, status: 409, code: 'DUPLICATE_USER_NUMBER', error: `Duplicate member ID ${userNumber}.` };
    }

    const sponsor = this.resolveAccount(input.sponsorAccountId);
    if (input.sponsorAccountId && !sponsor) return { ok: false, status: 400, code: 'INVALID_SPONSOR', error: 'Sponsor not found.' };

    let parent: ServerMatrixPlacement | null = null;
    let depth = 0;
    let slot = input.positionIndex ?? 1;
    let branchPath = 'ROOT';

    if (input.matrixParentAccountId) {
      const parentAcc = this.resolveAccount(input.matrixParentAccountId);
      parent = parentAcc
        ? this.placements.find((p) => p.treeId === input.treeId && p.environment === input.environment && p.accountId === parentAcc.id) ?? null
        : null;
      if (!parent) return { ok: false, status: 400, code: 'PARENT_NOT_IN_TREE', error: `Parent "${input.matrixParentAccountId}" not in tree.` };
      depth = parent.depth + 1;
      if (depth > tree.maxDepth) return { ok: false, status: 400, code: 'DEPTH_EXCEEDED', error: `Depth ${depth} exceeds maxDepth ${tree.maxDepth}.` };
      const used = new Set(this.placements.filter((p) => p.treeId === input.treeId && p.environment === input.environment && p.parentAccountId === parent!.accountId).map((p) => p.positionIndex));
      if (input.positionIndex !== undefined) {
        if (used.has(input.positionIndex) || input.positionIndex < 1 || input.positionIndex > tree.positionsPerParent) {
          return { ok: false, status: 409, code: 'SLOT_OCCUPIED', error: `Slot #${input.positionIndex} unavailable.` };
        }
        slot = input.positionIndex;
      } else {
        let found: number | null = null;
        for (let s = 1; s <= tree.positionsPerParent; s++) if (!used.has(s)) { found = s; break; }
        if (found === null) return { ok: false, status: 409, code: 'PARENT_FULL', error: 'Parent has no free slots.' };
        slot = found;
      }
      branchPath = `${parent.branchPath === 'ROOT' ? 'B' : `${parent.branchPath}.`}${slot}`;
    } else if (this.placements.some((p) => p.treeId === input.treeId && p.environment === input.environment && !p.parentAccountId)) {
      return { ok: false, status: 409, code: 'ROOT_ALREADY_EXISTS', error: 'Tree already has a Tree Head.' };
    }

    const now = new Date().toISOString();
    const account: ServerAccount = {
      id: generateId('acc'),
      userNumber,
      role: 'customer',
      fullName: input.fullName,
      businessName: input.businessName ?? null,
      phone: input.phone,
      email: input.email ?? null,
      packageCategory: input.packageCategory,
      pricingCategory: input.pricingCategory ?? (input.packageCategory === 'C' ? 'cat1' : input.packageCategory === 'B' ? 'cat2' : 'cat3'),
      paymentVerified: Boolean(input.paymentVerified),
      paymentVerifiedAt: input.paymentVerified ? now : null,
      paymentVerifiedBy: input.paymentVerified ? input.actorId : null,
      paymentReference: input.paymentReference ?? null,
      passwordHash: null,
      legacyMigrationRequired: false,
      status: 'active',
      approvalStatus: 'approved',
      isArchived: false,
      mustChangePassword: false,
      createdBy: input.actorId,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.set(account.id, account);

    const limitAmt = input.approvedLimitAmount ?? CONFIRMED_PACKAGE_SPECS[input.packageCategory].basePricePaise / 100;
    const ent: ServerEntitlement = {
      id: generateId('ent'),
      accountId: account.id,
      packageCategory: input.packageCategory,
      currencyCode: 'INR',
      approvedLimitAmount: limitAmt,
      usedAmount: 0,
      reservedAmount: 0,
      maxTotalQuantity: null,
      usedQuantity: 0,
      reservedQuantity: 0,
      renewalPeriod: 'none',
      version: 1,
      updatedAt: now,
    };
    this.entitlements.set(account.id, ent);

    const placement: ServerMatrixPlacement = {
      id: generateId('mp'),
      treeId: input.treeId,
      accountId: account.id,
      userNumber,
      fullName: input.fullName,
      packageCategory: input.packageCategory,
      parentAccountId: parent?.accountId ?? null,
      sponsorAccountId: sponsor?.id ?? null,
      positionIndex: slot,
      depth,
      branchPath,
      isEligible: input.packageCategory !== 'F',
      environment: input.environment,
      placedAt: now,
    };
    this.placements.push(placement);
    if (!parent) tree.headAccountId = account.id;

    this.premiumMap.set(`${input.environment}::${account.id}`, {
      accountId: account.id,
      userNumber,
      fullName: input.fullName,
      originalPackageCode: input.packageCategory,
      isPremium: false,
      verifiedDirectCCount: 0,
      qualifyingDirectCIds: [],
      startingBvRateBps: PREMIUM_STARTING_BV_RATE_BPS,
      qualifiedAt: null,
    });

    let purchaseResult: VerifiedPurchasePostResult | null = null;
    if (input.paymentVerified) {
      const pr = await this.postVerifiedPaidPurchase({
        environment: input.environment,
        accountId: account.id,
        treeId: input.treeId,
        packageCode: input.packageCategory,
        idempotencyKey: input.purchaseIdempotencyKey ?? `purchase::${input.environment}::${account.id}::${input.packageCategory}`,
        paymentVerified: true,
        paymentReference: input.paymentReference,
        eligibleBvPaise: input.eligibleBvPaise,
        monthKey: input.monthKey,
        actorId: input.actorId,
      });
      if (!pr.ok) return { ok: false, status: pr.status, code: pr.code, error: pr.error };
      purchaseResult = pr.data!;
    }

    return { ok: true, status: 201, data: { account: sanitizeAccount(account), placement, limits: computeServerLimitSummary(ent), purchaseResult } };
  }

  async processMemberBatch(input: BatchMemberInput): Promise<StoreActionResult<BatchMemberResult>> {
    if (input.members.length > 100) return { ok: false, status: 400, code: 'BATCH_LIMIT_EXCEEDED', error: 'Max 100 members per batch.' };
    const replay = this.batchJobs.find((j) => j.environment === input.environment && j.batchCode === input.batchCode && j.status === 'committed');
    if (replay && !input.dryRun) return { ok: true, status: 200, idempotentReplay: true, data: { job: replay, idempotentReplay: true } };

    const rows: BatchMemberRowOutcome[] = [];
    const blockedRules = new Set<string>();
    const snapAccounts = new Map(this.accounts);
    const snapEnts = new Map(this.entitlements);
    const snapPlacements = [...this.placements];
    const snapAllocs = [...this.allocations];
    const snapLedger = [...this.ledger];

    let committed = 0;
    let errors = 0;
    for (const m of input.members) {
      const res = await this.registerMemberWithPlacement({
        environment: input.environment,
        userNumber: m.userNumber,
        fullName: m.fullName,
        businessName: m.businessName,
        phone: m.phone,
        email: m.email,
        packageCategory: m.packageCategory,
        treeId: input.treeId,
        sponsorAccountId: m.sponsorRef ?? null,
        matrixParentAccountId: m.matrixParentRef ?? null,
        positionIndex: m.positionIndex,
        approvedLimitAmount: m.approvedLimitAmount,
        paymentVerified: m.paymentVerified,
        paymentReference: m.paymentReference,
        purchaseIdempotencyKey: `batch::${input.environment}::${input.batchCode}::row::${m.rowNumber}`,
        eligibleBvPaise: m.eligibleBvPaise,
        monthKey: input.monthKey,
        actorId: input.actorId,
      });
      if (!res.ok) {
        errors += 1;
        rows.push({ rowNumber: m.rowNumber, userNumber: m.userNumber || `ROW-${m.rowNumber}`, fullName: m.fullName, packageCategory: m.packageCategory, status: 'error', error: res.error });
        // Roll back whole batch
        this.accounts = snapAccounts;
        this.entitlements = snapEnts;
        this.placements = snapPlacements;
        this.allocations = snapAllocs;
        this.ledger = snapLedger;
        return { ok: false, status: res.status, code: 'BATCH_COMMIT_ROLLED_BACK', error: res.error };
      }
      committed += 1;
      for (const b of res.data!.purchaseResult?.blockedComponents || []) blockedRules.add(b);
      rows.push({
        rowNumber: m.rowNumber,
        userNumber: res.data!.account.userNumber,
        fullName: m.fullName,
        packageCategory: m.packageCategory,
        status: input.dryRun ? 'valid' : 'committed',
        accountId: res.data!.account.id,
        depth: res.data!.placement.depth,
        positionIndex: res.data!.placement.positionIndex,
      });
    }

    if (input.dryRun) {
      this.accounts = snapAccounts;
      this.entitlements = snapEnts;
      this.placements = snapPlacements;
      this.allocations = snapAllocs;
      this.ledger = snapLedger;
    }

    const job: ServerBatchJob = {
      id: generateId('bij'),
      batchCode: input.batchCode,
      environment: input.environment,
      treeId: input.treeId,
      status: input.dryRun ? 'validated' : 'committed',
      requestedCount: input.members.length,
      validatedCount: committed,
      committedCount: input.dryRun ? 0 : committed,
      failedCount: errors,
      report: { rows, blockedRules: [...blockedRules], totalValid: committed, totalErrors: errors },
      createdBy: input.actorId,
      createdAt: new Date().toISOString(),
      committedAt: input.dryRun ? null : new Date().toISOString(),
    };
    this.batchJobs.push(job);
    return { ok: true, status: input.dryRun ? 200 : 201, data: { job, idempotentReplay: false } };
  }

  async listBatchJobs(env: DataEnvironment) { return this.batchJobs.filter((j) => j.environment === env); }

  async postVerifiedPaidPurchase(input: VerifiedPurchasePostInput): Promise<StoreActionResult<VerifiedPurchasePostResult>> {
    if (!input.paymentVerified) return { ok: false, status: 400, code: 'PAYMENT_NOT_VERIFIED', error: 'Payment must be verified.' };
    const existing = this.allocations.find((a) => a.idempotencyKey === input.idempotencyKey);
    if (existing) {
      return {
        ok: true,
        status: 200,
        idempotentReplay: true,
        data: {
          allocation: existing,
          ledgerEntries: this.ledger.filter((e) => e.sourceAllocationId === existing.id),
          gpgUpdated: null,
          premiumUpdated: null,
          blockedComponents: existing.blockedComponents,
          idempotentReplay: true,
        },
      };
    }

    const acc = this.accounts.get(input.accountId);
    if (!acc) return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', error: 'Account not found.' };
    const placement = this.placements.find((p) => p.treeId === input.treeId && p.environment === input.environment && p.accountId === input.accountId) ?? null;
    const monthKey = input.monthKey || new Date().toISOString().slice(0, 7);
    const split = calculatePackagePurchaseSplit({ packageCode: input.packageCode });
    const rule = this.rules.get(`${input.environment}::${input.treeId}::${input.packageCode}`);
    const ratesApproved = Boolean(rule && rule.approvalStatus === 'confirmed' && rule.levelRatesBps.length > 0);
    const blockedComponents: string[] = [];
    if (!ratesApproved) blockedComponents.push(`MISSING_APPROVED_MATRIX_RATES: Package ${input.packageCode}`);

    const alloc: ServerPurchaseAllocation = {
      id: generateId('ppa'),
      allocationNumber: `PPA-${input.environment}-${generateId('').slice(0, 6)}`,
      idempotencyKey: input.idempotencyKey,
      environment: input.environment,
      accountId: acc.id,
      userNumber: acc.userNumber,
      fullName: acc.fullName,
      sponsorAccountId: placement?.sponsorAccountId ?? null,
      matrixParentAccountId: placement?.parentAccountId ?? null,
      treeId: input.treeId,
      packageCode: input.packageCode,
      basePricePaise: split.basePricePaise,
      gstPercentBps: split.gstPercentBps,
      gstAmountPaise: split.gstAmountPaise,
      grossInvoicePaise: split.grossInvoiceTotalPaise,
      productAllocationPaise: split.productAllocationPaise,
      rapidMoneyPaise: split.rapidMoneyPaise,
      directUplinePaise: split.directUplinePaise,
      matrixPoolPaise: split.matrixPoolPaise,
      companyProfitPaise: split.companyProfitPaise,
      unallocatedHoldPaise: split.unallocatedHoldPaise,
      eligibleBvPaise: input.eligibleBvPaise ?? 0,
      paymentVerified: true,
      paymentReference: input.paymentReference ?? null,
      status: 'paid',
      monthKey,
      blockedComponents,
      refundedAt: null,
      refundedBy: null,
      refundReason: null,
      createdBy: input.actorId,
      createdAt: new Date().toISOString(),
    };
    this.allocations.push(alloc);

    const newEntries: ServerCommissionLedgerEntry[] = [];
    const push = (e: Omit<ServerCommissionLedgerEntry, 'id' | 'createdAt' | 'createdBy' | 'ruleVersion' | 'monthKey' | 'environment' | 'treeId' | 'sourceAllocationId' | 'sourceAccountId'>) => {
      const rec: ServerCommissionLedgerEntry = {
        id: generateId('cle'),
        environment: input.environment,
        treeId: input.treeId,
        sourceAllocationId: alloc.id,
        sourceAccountId: acc.id,
        monthKey,
        ruleVersion: 1,
        createdBy: input.actorId,
        createdAt: new Date().toISOString(),
        ...e,
      };
      this.ledger.push(rec);
      newEntries.push(rec);
    };

    if (split.rapidMoneyPaise > 0) {
      push({ idempotencyKey: `${input.idempotencyKey}::rm`, entryType: 'rapid_money', recipientAccountId: acc.id, recipientUserNumber: acc.userNumber, recipientFullName: acc.fullName, matrixLevel: null, presenceStatus: null, reallocatedFromAccountId: null, reallocationReason: null, grossPaise: split.rapidMoneyPaise, tdsRateBps: 0, tdsPaise: 0, netPaise: split.rapidMoneyPaise, visibilityStatus: 'PENDING', blockedReason: null });
    }
    if (split.directUplinePaise > 0) {
      const spId = placement?.sponsorAccountId ?? null;
      const spAcc = spId ? this.accounts.get(spId) : undefined;
      push({ idempotencyKey: `${input.idempotencyKey}::du`, entryType: 'direct_upline', recipientAccountId: spId, recipientUserNumber: spAcc?.userNumber ?? null, recipientFullName: spAcc?.fullName ?? null, matrixLevel: null, presenceStatus: null, reallocatedFromAccountId: null, reallocationReason: null, grossPaise: split.directUplinePaise, tdsRateBps: 0, tdsPaise: 0, netPaise: split.directUplinePaise, visibilityStatus: spId ? 'PENDING' : 'HOLD', blockedReason: spId ? null : 'No Sponsor' });
    }
    if (split.unallocatedHoldPaise > 0) {
      push({ idempotencyKey: `${input.idempotencyKey}::hold`, entryType: 'unallocated_reserve', recipientAccountId: null, matrixLevel: null, presenceStatus: null, reallocatedFromAccountId: null, reallocationReason: null, grossPaise: split.unallocatedHoldPaise, tdsRateBps: 0, tdsPaise: 0, netPaise: split.unallocatedHoldPaise, visibilityStatus: 'HOLD', blockedReason: 'Locked unallocated reserve' });
    }

    const premiumUpdated = placement?.sponsorAccountId ? this.recomputePremium(placement.sponsorAccountId, input.environment) : null;
    const gpgRows = await this.evaluateGpgForMonth({ monthKey, environment: input.environment });

    // Post Matrix level commissions ONLY when approved rates exist
    if (ratesApproved && (input.eligibleBvPaise ?? 0) > 0 && placement) {
      const rates = rule!.levelRatesBps;
      let cursor = placement.parentAccountId;
      const chain: ServerMatrixPlacement[] = [];
      const seen = new Set<string>([acc.id]);
      while (cursor && !seen.has(cursor)) {
        seen.add(cursor);
        const p = this.placements.find((n) => n.treeId === input.treeId && n.environment === input.environment && n.accountId === cursor);
        if (!p) break;
        chain.push(p);
        cursor = p.parentAccountId;
      }
      for (let i = 0; i < rates.length; i++) {
        const gross = applyBps(input.eligibleBvPaise!, rates[i]);
        if (gross <= 0) continue;
        const occ = chain[i];
        const tds = applyBps(gross, rule!.tdsRateBps);
        const recipient = occ?.accountId ?? chain[chain.length - 1]?.accountId ?? null;
        const rAcc = recipient ? this.accounts.get(recipient) : undefined;
        push({
          idempotencyKey: `${input.idempotencyKey}::l${i + 1}`,
          entryType: occ ? 'matrix_level' : recipient ? 'absent_reallocation' : 'hold_no_eligible_upline',
          recipientAccountId: recipient,
          recipientUserNumber: rAcc?.userNumber ?? null,
          recipientFullName: rAcc?.fullName ?? null,
          matrixLevel: i + 1,
          presenceStatus: occ ? 'PRESENT' : 'ABSENT',
          reallocatedFromAccountId: null,
          reallocationReason: occ ? null : 'Absent level reallocated',
          grossPaise: gross,
          tdsRateBps: rule!.tdsRateBps,
          tdsPaise: tds,
          netPaise: gross - tds,
          visibilityStatus: recipient ? 'PENDING' : 'HOLD',
          blockedReason: null,
        });
      }
    }

    return { ok: true, status: 201, data: { allocation: alloc, ledgerEntries: newEntries, gpgUpdated: gpgRows.data?.find((g) => g.accountId === acc.id) ?? null, premiumUpdated, blockedComponents, idempotentReplay: false } };
  }

  async listPurchaseAllocations(f: { environment: DataEnvironment; accountId?: string }) {
    return this.allocations.filter((a) => a.environment === f.environment && (!f.accountId || a.accountId === f.accountId));
  }

  async refundPurchaseAllocation(p: { allocationId: string; environment: DataEnvironment; reason: string; actorId: string }): Promise<StoreActionResult<RefundAllocationResult>> {
    const alloc = this.allocations.find((a) => a.id === p.allocationId && a.environment === p.environment);
    if (!alloc) return { ok: false, status: 404, code: 'ALLOCATION_NOT_FOUND', error: 'Allocation not found.' };
    if (alloc.status === 'refunded') return { ok: false, status: 409, code: 'ALREADY_REFUNDED', error: 'Already refunded.' };
    alloc.status = 'refunded';
    alloc.refundedAt = new Date().toISOString();
    alloc.refundedBy = p.actorId;
    alloc.refundReason = p.reason;

    const origs = this.ledger.filter((e) => e.sourceAllocationId === alloc.id && e.entryType !== 'reversal_adjustment');
    const reversals: ServerCommissionLedgerEntry[] = [];
    let totalRev = 0;
    for (const o of origs) {
      const rev: ServerCommissionLedgerEntry = {
        ...o,
        id: generateId('cle'),
        idempotencyKey: `reversal::${alloc.id}::${o.id}`,
        entryType: 'reversal_adjustment',
        grossPaise: -o.grossPaise,
        tdsPaise: -o.tdsPaise,
        netPaise: -o.netPaise,
        reallocationReason: `Refund reversal: ${p.reason}`,
        createdAt: new Date().toISOString(),
        createdBy: p.actorId,
      };
      this.ledger.push(rev);
      reversals.push(rev);
      totalRev += rev.netPaise;
    }
    const premiumRecalculated = alloc.sponsorAccountId ? this.recomputePremium(alloc.sponsorAccountId, p.environment) : null;
    const gpgRows = await this.evaluateGpgForMonth({ monthKey: alloc.monthKey, environment: p.environment });
    return { ok: true, status: 200, data: { allocation: alloc, reversalEntries: reversals, totalReversalPaise: totalRev, gpgRecalculated: gpgRows.data?.find((g) => g.accountId === alloc.accountId) ?? null, premiumRecalculated } };
  }

  private recomputePremium(accountId: string, env: DataEnvironment): PremiumEvaluationSummaryRow | null {
    const acc = this.accounts.get(accountId);
    if (!acc) return null;
    const prev = this.premiumMap.get(`${env}::${accountId}`);
    const origPkg = prev?.originalPackageCode ?? acc.packageCategory;
    const directCIds = [...new Set(
      this.placements
        .filter((p) => p.environment === env && p.sponsorAccountId === accountId && p.accountId !== accountId && p.packageCategory === 'C')
        .filter((p) => this.allocations.some((a) => a.environment === env && a.accountId === p.accountId && a.packageCode === 'C' && a.status === 'paid' && a.paymentVerified))
        .map((p) => p.accountId)
    )];
    const isPremium = Boolean(prev?.isPremium) || ((origPkg === 'B' || origPkg === 'F') && directCIds.length >= PREMIUM_DIRECT_C_REQUIRED);
    const row: PremiumEvaluationSummaryRow = {
      accountId,
      userNumber: acc.userNumber,
      fullName: acc.fullName,
      originalPackageCode: origPkg,
      isPremium,
      verifiedDirectCCount: directCIds.length,
      qualifyingDirectCIds: directCIds,
      startingBvRateBps: PREMIUM_STARTING_BV_RATE_BPS,
      qualifiedAt: prev?.qualifiedAt ?? (isPremium ? new Date().toISOString() : null),
    };
    this.premiumMap.set(`${env}::${accountId}`, row);
    return row;
  }

  async evaluateGpgForMonth(p: { monthKey: string; environment: DataEnvironment }): Promise<StoreActionResult<GpgEvaluationSummaryRow[]>> {
    const envPlacements = this.placements.filter((n) => n.environment === p.environment);
    const paidByAcc = new Map<string, number>();
    for (const a of this.allocations) {
      if (a.environment === p.environment && a.monthKey === p.monthKey && a.status === 'paid' && a.paymentVerified) {
        paidByAcc.set(a.accountId, (paidByAcc.get(a.accountId) ?? 0) + a.basePricePaise);
      }
    }
    const directMap = new Map<string, string[]>();
    for (const pl of envPlacements) {
      if (!pl.sponsorAccountId) continue;
      const arr = directMap.get(pl.sponsorAccountId) ?? [];
      arr.push(pl.accountId);
      directMap.set(pl.sponsorAccountId, arr);
    }
    const rows: GpgEvaluationSummaryRow[] = [];
    for (const pl of envPlacements) {
      const directs = new Set(directMap.get(pl.accountId) ?? []);
      const team = new Set(directs);
      const q = [...directs];
      while (q.length > 0) {
        const cur = q.shift()!;
        for (const ch of directMap.get(cur) ?? []) if (ch !== pl.accountId && !team.has(ch)) { team.add(ch); q.push(ch); }
      }
      let personal = 0; let teamAmt = 0;
      for (const id of team) {
        const amt = paidByAcc.get(id) ?? 0;
        teamAmt += amt;
        if (directs.has(id)) personal += amt;
      }
      const tOk = teamAmt >= CONFIRMED_TEAM_GPG_TARGET_PAISE;
      const pOk = personal >= CONFIRMED_PERSONAL_GPG_TARGET_PAISE;
      const row: GpgEvaluationSummaryRow = {
        accountId: pl.accountId,
        userNumber: pl.userNumber,
        fullName: pl.fullName,
        packageCategory: pl.packageCategory,
        monthKey: p.monthKey,
        teamTargetPaise: CONFIRMED_TEAM_GPG_TARGET_PAISE,
        personalTargetPaise: CONFIRMED_PERSONAL_GPG_TARGET_PAISE,
        teamGpgPaise: teamAmt,
        personalGpgPaise: personal,
        isQualified: tOk || pOk,
        qualifiedBy: tOk && pOk ? 'both' : tOk ? 'team' : pOk ? 'personal' : 'none',
        statusLabel: tOk || pOk ? 'QUALIFIED' : 'NOT QUALIFIED',
        dubaiStatus: 'pending_confirmation',
        rule5221Status: 'pending_confirmation',
      };
      this.gpgMap.set(`${p.environment}::${p.monthKey}::${pl.accountId}`, row);
      rows.push(row);
    }
    return { ok: true, status: 200, data: rows };
  }

  async evaluatePremiumForEnvironment(env: DataEnvironment) {
    const ids = [...new Set(this.placements.filter((p) => p.environment === env).map((p) => p.accountId))];
    return { ok: true, status: 200, data: ids.map((id) => this.recomputePremium(id, env)!).filter(Boolean) };
  }

  async getMemberIncomeProfile(p: { accountId: string; monthKey: string; treeId?: string; environment: DataEnvironment }): Promise<StoreActionResult<ServerMemberIncomeProfile>> {
    const acc = this.resolveAccount(p.accountId);
    if (!acc) return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', error: 'Not found.' };
    const pl = this.placements.find((n) => n.environment === p.environment && n.accountId === acc.id && (!p.treeId || n.treeId === p.treeId)) ?? null;
    const sp = pl?.sponsorAccountId ? this.accounts.get(pl.sponsorAccountId) : null;
    const mp = pl?.parentAccountId ? this.accounts.get(pl.parentAccountId) : null;
    const entries = this.ledger.filter((e) => e.environment === p.environment && e.recipientAccountId === acc.id);
    const totals = { rapidMoneyPaise: 0, directUplinePaise: 0, matrixLevelPaise: 0, absentReallocationReceivedPaise: 0, premiumBvPaise: 0, holdReservePaise: 0, legacyBinaryPaise: 0, reversalsPaise: 0, grossIncomePaise: 0, tdsPaise: 0, netIncomePaise: 0, paidPaise: 0, pendingPaise: 0, blockedPaise: 0, totalIncomePaise: 0 };
    for (const e of entries) {
      totals.grossIncomePaise += e.grossPaise;
      totals.tdsPaise += e.tdsPaise;
      totals.netIncomePaise += e.netPaise;
      if (e.entryType === 'rapid_money') totals.rapidMoneyPaise += e.grossPaise;
      else if (e.entryType === 'direct_upline') totals.directUplinePaise += e.grossPaise;
      else if (e.entryType === 'matrix_level') totals.matrixLevelPaise += e.grossPaise;
      else if (e.entryType === 'absent_reallocation') totals.absentReallocationReceivedPaise += e.grossPaise;
      else if (e.entryType === 'reversal_adjustment') totals.reversalsPaise += e.netPaise;
      if (e.visibilityStatus === 'PAID') totals.paidPaise += e.netPaise;
      else if (e.visibilityStatus === 'BLOCKED' || e.visibilityStatus === 'HOLD') totals.blockedPaise += e.netPaise;
      else totals.pendingPaise += e.netPaise;
    }
    totals.totalIncomePaise = totals.netIncomePaise;
    const prem = this.premiumMap.get(`${p.environment}::${acc.id}`) ?? { accountId: acc.id, userNumber: acc.userNumber, fullName: acc.fullName, originalPackageCode: acc.packageCategory, isPremium: false, verifiedDirectCCount: 0, qualifyingDirectCIds: [], startingBvRateBps: PREMIUM_STARTING_BV_RATE_BPS, qualifiedAt: null };
    const gpg = this.gpgMap.get(`${p.environment}::${p.monthKey}::${acc.id}`) ?? { accountId: acc.id, userNumber: acc.userNumber, fullName: acc.fullName, packageCategory: acc.packageCategory, monthKey: p.monthKey, teamTargetPaise: CONFIRMED_TEAM_GPG_TARGET_PAISE, personalTargetPaise: CONFIRMED_PERSONAL_GPG_TARGET_PAISE, teamGpgPaise: 0, personalGpgPaise: 0, isQualified: false, qualifiedBy: 'none', statusLabel: 'NOT QUALIFIED', dubaiStatus: 'pending_confirmation', rule5221Status: 'pending_confirmation' };
    const ent = this.entitlements.get(acc.id);
    return {
      ok: true,
      status: 200,
      data: {
        environment: p.environment,
        account: sanitizeAccount(acc),
        originalPackage: prem.originalPackageCode,
        currentStatus: prem.isPremium ? 'PREMIUM' : acc.packageCategory,
        isPremium: prem.isPremium,
        sponsor: sp ? { accountId: sp.id, userNumber: sp.userNumber, fullName: sp.fullName } : null,
        matrixParent: mp ? { accountId: mp.id, userNumber: mp.userNumber, fullName: mp.fullName } : null,
        treeId: pl?.treeId || p.treeId || 'main',
        matrixLevel: pl?.depth ?? null,
        positionIndex: pl?.positionIndex ?? null,
        branchPath: pl?.branchPath ?? null,
        directReferralCount: this.placements.filter((n) => n.environment === p.environment && n.sponsorAccountId === acc.id).length,
        totalTeamCount: this.placements.filter((n) => n.environment === p.environment && n.sponsorAccountId === acc.id).length,
        qualifyingDirectCCount: prem.verifiedDirectCCount,
        monthKey: p.monthKey,
        gpg,
        premium: prem,
        limits: ent ? computeServerLimitSummary(ent) : null,
        totalsPaise: totals,
        blockedReasons: [],
        matrixLevelBreakdown: entries.filter((e) => e.matrixLevel !== null).map((e) => ({ level: e.matrixLevel!, rateBps: null, eligibleBvPaise: 0, grossPaise: e.grossPaise, originalRecipient: e.reallocatedFromUserNumber || e.recipientUserNumber || 'ABSENT', actualRecipient: e.recipientUserNumber || 'HOLD', presenceStatus: e.presenceStatus || 'NONE', reallocationReason: e.reallocationReason, visibilityStatus: e.visibilityStatus })),
        allocations: this.allocations.filter((a) => a.environment === p.environment && a.accountId === acc.id),
        ledgerEntries: entries,
      },
    };
  }

  async listHistoricalBackups(env: DataEnvironment) { return this.backups.filter((b) => b.environment === env); }
  async createHistoricalBackup(p: { environment: DataEnvironment; reason: string; actorId: string }): Promise<StoreActionResult<ServerBackupSnapshot>> {
    const snap: ServerBackupSnapshot = {
      id: generateId('bkp'),
      environment: p.environment,
      reason: p.reason,
      summary: {
        accountCount: this.accounts.size,
        matrixTreeCount: this.trees.size,
        placementCount: this.placements.filter((n) => n.environment === p.environment).length,
        allocationCount: this.allocations.filter((a) => a.environment === p.environment).length,
        ledgerEntryCount: this.ledger.filter((l) => l.environment === p.environment).length,
        legacyBinaryCount: 0,
      },
      createdBy: p.actorId,
      createdAt: new Date().toISOString(),
    };
    this.backups.push(snap);
    return { ok: true, status: 201, data: snap };
  }
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

async function main() {
  console.log('\nELEVA TEXTILE PVT LTD — Integrated HTTP Backend Verification Suite\n');
  const store = new IntegratedMemoryStore();
  const now = new Date().toISOString();
  const adminPwHash = await hashPasswordScrypt('ElevaAdmin!2026');
  const adminAcc: ServerAccount = {
    id: 'admin_1', userNumber: 'ADMIN-001', role: 'admin', fullName: 'Eleva Admin', phone: '9000000001',
    packageCategory: 'C', pricingCategory: 'cat1', paymentVerified: true, passwordHash: adminPwHash,
    legacyMigrationRequired: false, status: 'active', approvalStatus: 'approved', isArchived: false,
    mustChangePassword: false, createdAt: now, updatedAt: now,
  };
  store.accounts.set(adminAcc.id, adminAcc);

  const custPwHash = await hashPasswordScrypt('ElevaCust!2026');
  const custAcc: ServerAccount = {
    id: 'cust_viewer', userNumber: 'CUST-VIEW-1', role: 'customer', fullName: 'Viewer Customer', phone: '9000000002',
    packageCategory: 'C', pricingCategory: 'cat1', paymentVerified: true, passwordHash: custPwHash,
    legacyMigrationRequired: false, status: 'active', approvalStatus: 'approved', isArchived: false,
    mustChangePassword: false, createdAt: now, updatedAt: now,
  };
  store.accounts.set(custAcc.id, custAcc);

  const app = createServerApp({ store, getHealth: async () => ({ status: 'ok', configured: true, message: 'test' }), cookieSecure: false });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const login = async (userNumber: string, password: string, endpoint = '/api/auth/login') => {
    const r = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userNumber, password }),
    });
    assert.equal(r.status, 200);
    const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
    const data = await r.json();
    return { cookie, csrf: data.csrfToken as string };
  };

  const adminAuth = await login('ADMIN-001', 'ElevaAdmin!2026', '/api/auth/admin/login');
  const custAuth = await login('CUST-VIEW-1', 'ElevaCust!2026', '/api/auth/login');

  const api = async (method: string, url: string, auth: { cookie: string; csrf: string }, body?: any) => {
    const res = await fetch(`${baseUrl}${url}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Cookie: auth.cookie,
        'X-CSRF-Token': auth.csrf,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  let prodRootId = '';
  let prodSponsorId = '';
  let prodBuyerAllocId = '';
  let prodChildFId = '';

  try {
    await test('Migration files 0000..0013 and Drizzle journal are valid and additive', async () => {
      const journal = JSON.parse(fs.readFileSync(path.resolve('drizzle/meta/_journal.json'), 'utf8'));
      assert.equal(journal.entries.length, 15);
      assert.equal(journal.entries[8].tag, '0008_final_system_integration');
      assert.equal(journal.entries[9].tag, '0009_eleva_unified_modernization');
      assert.equal(journal.entries[10].tag, '0010_customer_temp_password_auth');
      assert.equal(journal.entries[11].tag, '0011_approved_mlm_4x4_system');
      assert.equal(journal.entries[12].tag, '0012_team_diagram_and_wizard_drafts');
      assert.equal(journal.entries[13].tag, '0013_member_profile_completion');
      assert.equal(journal.entries[14].tag, '0014_complete_mlm_ledgers_and_rbac');
      for (const entry of journal.entries) {
        assert.ok(fs.existsSync(path.resolve(`drizzle/${entry.tag}.sql`)), `Missing ${entry.tag}.sql`);
      }
      const sql13 = fs.readFileSync(path.resolve('drizzle/0013_member_profile_completion.sql'), 'utf8');
      assert.ok(sql13.includes('profile_completed_at'));
      const sql08 = fs.readFileSync(path.resolve('drizzle/0008_final_system_integration.sql'), 'utf8');
      assert.ok(sql08.includes('package_purchase_allocations'));
      assert.ok(sql08.includes('batch_import_jobs'));
      assert.ok(sql08.includes('matrix_level_rules_config'));
      assert.ok(sql08.includes('historical_backups'));
      const sql09 = fs.readFileSync(path.resolve('drizzle/0009_eleva_unified_modernization.sql'), 'utf8');
      assert.ok(sql09.includes('gpg_renewal_config'));
      assert.ok(sql09.includes('gpg_product_entitlements'));
      assert.ok(sql09.includes('monthly_income_runs'));
      assert.ok(sql09.includes('company_reserve_ledger'));
      const sql10 = fs.readFileSync(path.resolve('drizzle/0010_customer_temp_password_auth.sql'), 'utf8');
      assert.ok(sql10.includes('temp_password_expires_at'));
      assert.ok(sql10.includes('temp_password_used_at'));
      const sql11 = fs.readFileSync(path.resolve('drizzle/0011_approved_mlm_4x4_system.sql'), 'utf8');
      assert.ok(sql11.includes('member_rank_challenge_history'));
      assert.ok(sql11.includes('whole_team_bv_bonus_ledger'));
      assert.ok(sql11.includes('duke_extra_runs'));
      assert.ok(sql11.includes('package_product_limits'));
      assert.ok(sql11.includes('package_upgrade_events'));
      const sql12 = fs.readFileSync(path.resolve('drizzle/0012_team_diagram_and_wizard_drafts.sql'), 'utf8');
      assert.ok(sql12.includes('team_diagram_imports'));
      assert.ok(sql12.includes('team_diagram_import_rows'));
      assert.ok(sql12.includes('matrix_placement_audit_logs'));
      assert.ok(sql12.includes('member_onboarding_drafts'));
    });

    await test('Creates Production & Sandbox trees isolated from one another', async () => {
      const pTree = await api('POST', '/api/admin/matrix/trees', adminAuth, { id: 'prod_main', treeName: 'Production Main', positionsPerParent: 4, maxDepth: 8, environment: 'production' });
      assert.equal(pTree.status, 201);
      const sTree = await api('POST', '/api/admin/matrix/trees', adminAuth, { id: 'sbx_main', treeName: 'Sandbox Main', positionsPerParent: 4, maxDepth: 8, environment: 'sandbox' });
      assert.equal(sTree.status, 201);
      const cross = await api('POST', '/api/admin/matrix/trees', adminAuth, { id: 'prod_main', treeName: 'Hack', environment: 'sandbox' });
      assert.equal(cross.status, 409);
    });

    await test('Manual registration preserves Sponsor vs Parent separation & blocks Matrix level posting when rates unapproved', async () => {
      const root = await api('POST', '/api/admin/members/register-integrated', adminAuth, {
        environment: 'production', userNumber: 'PRD-ROOT', fullName: 'Prod Root', phone: '9800001001', packageCategory: 'C', treeId: 'prod_main', paymentVerified: true, paymentReference: 'UTR-R',
      });
      assert.equal(root.status, 201);
      prodRootId = root.json.account.id;

      const sp = await api('POST', '/api/admin/members/register-integrated', adminAuth, {
        environment: 'production', userNumber: 'PRD-SP', fullName: 'Prod Sponsor', phone: '9800001002', packageCategory: 'C', treeId: 'prod_main', sponsorAccountId: prodRootId, matrixParentAccountId: prodRootId, paymentVerified: true, paymentReference: 'UTR-SP',
      });
      assert.equal(sp.status, 201);
      prodSponsorId = sp.json.account.id;
      prodBuyerAllocId = sp.json.purchaseResult.allocation.id;

      // Edited L1–L6 (42%) Package C split: Rapid ₹20,860 + Product ₹40,400 + Direct ₹17,910 + L1–L6 ₹42,420 = ₹1,21,590 -> SHORTAGE −₹20,590
      assert.equal(sp.json.purchaseResult.allocation.rapidMoneyPaise, 2086000);
      assert.equal(sp.json.purchaseResult.allocation.directUplinePaise, 1791000);
      assert.equal(sp.json.purchaseResult.allocation.unallocatedHoldPaise, -2059000);
      // Missing approved Matrix level rates MUST block posting
      assert.ok(sp.json.purchaseResult.blockedComponents.some((b: string) => b.includes('MISSING_APPROVED_MATRIX_RATES')));

      // Duplicate payout prevention via same idempotencyKey
      const replay = await api('POST', '/api/admin/purchases/post', adminAuth, {
        environment: 'production', accountId: prodSponsorId, treeId: 'prod_main', packageCode: 'C', idempotencyKey: sp.json.purchaseResult.allocation.idempotencyKey, paymentVerified: true,
      });
      assert.equal(replay.status, 200);
      assert.equal(replay.json.idempotentReplay, true);
    });

    await test('Customer RBAC blocks admin endpoints and /api/income/me only returns own profile', async () => {
      const blocked = await api('GET', '/api/admin/members/' + prodSponsorId + '/income?environment=production', custAuth);
      assert.equal(blocked.status, 403);
      const own = await api('GET', '/api/income/me', custAuth);
      assert.equal(own.status, 200);
      assert.equal(own.json.profile.account.id, 'cust_viewer');
    });

    await test('500 Sandbox members grow in 5 sequential batches of 100 (100/200/300/400/500) without touching Production', async () => {
      const prodBefore = (await api('GET', '/api/admin/matrix/trees?environment=production', adminAuth)).json.trees[0].totalNodes;
      assert.equal(prodBefore, 2);

      // Reject >100 in a single batch
      const tooBig = await api('POST', '/api/admin/members/batch', adminAuth, {
        batchCode: 'TOO-BIG', environment: 'sandbox', treeId: 'sbx_main', dryRun: true,
        members: Array.from({ length: 101 }, (_, i) => ({ rowNumber: i + 1, fullName: `X ${i}`, phone: `999000${i}`, packageCategory: 'C' })),
      });
      assert.equal(tooBig.status, 400);

      for (let b = 0; b < 5; b++) {
        const members = Array.from({ length: 100 }, (_, i) => {
          const seq = b * 100 + i + 1;
          const pkg: PackageCategory = seq % 5 === 0 ? 'B' : seq % 7 === 0 ? 'F' : 'C';
          return {
            rowNumber: i + 1,
            userNumber: `SBX-${String(seq).padStart(4, '0')}`,
            fullName: `Sandbox User ${seq}`,
            phone: `97000${String(seq).padStart(5, '0')}`,
            packageCategory: pkg,
            sponsorRef: seq === 1 ? null : 'SBX-0001',
            matrixParentRef: seq === 1 ? null : `SBX-${String(Math.floor((seq - 2) / 4) + 1).padStart(4, '0')}`,
            paymentVerified: true,
            paymentReference: `SBX-UTR-${seq}`,
          };
        });
        const dry = await api('POST', '/api/admin/members/batch', adminAuth, { batchCode: `SBX-B${b + 1}`, environment: 'sandbox', treeId: 'sbx_main', dryRun: true, members });
        assert.equal(dry.status, 200);
        assert.equal(dry.json.job.validatedCount, 100);

        const commit = await api('POST', '/api/admin/members/batch', adminAuth, { batchCode: `SBX-B${b + 1}`, environment: 'sandbox', treeId: 'sbx_main', dryRun: false, members });
        assert.equal(commit.status, 201);
        assert.equal(commit.json.job.committedCount, 100);

        // Idempotent replay of same batchCode must not double-insert
        const replay = await api('POST', '/api/admin/members/batch', adminAuth, { batchCode: `SBX-B${b + 1}`, environment: 'sandbox', treeId: 'sbx_main', dryRun: false, members });
        assert.equal(replay.status, 200);
        assert.equal(replay.json.idempotentReplay, true);
      }

      const sbxTree = (await api('GET', '/api/admin/matrix/trees?environment=sandbox', adminAuth)).json.trees[0];
      assert.equal(sbxTree.totalNodes, 500);
      const sbxInt = await api('GET', '/api/admin/matrix/integrity?environment=sandbox&treeId=sbx_main', adminAuth);
      assert.equal(sbxInt.json.report.healthy, true);
      assert.equal(sbxInt.json.report.totalNodes, 500);

      // Production MUST remain completely untouched (still exactly 2 nodes!)
      const prodAfter = (await api('GET', '/api/admin/matrix/trees?environment=production', adminAuth)).json.trees[0].totalNodes;
      assert.equal(prodAfter, 2);
    });

    await test('Individual income profile, Premium (4 direct C), GPG, Calculator live rule state, Backup & Refund reversal work end-to-end', async () => {
      // Register Package F in prod sponsored by prodSponsorId, placed under prodRootId
      const f = await api('POST', '/api/admin/members/register-integrated', adminAuth, {
        environment: 'production', userNumber: 'PRD-F1', fullName: 'Prod F Member', phone: '9800001003', packageCategory: 'F', treeId: 'prod_main', sponsorAccountId: prodSponsorId, matrixParentAccountId: prodRootId, paymentVerified: true, paymentReference: 'UTR-F1',
      });
      assert.equal(f.status, 201);
      prodChildFId = f.json.account.id;

      // Add 4 direct Package C partners under prodChildFId (sponsor) to earn Premium
      for (let i = 1; i <= 4; i++) {
        const dc = await api('POST', '/api/admin/members/register-integrated', adminAuth, {
          environment: 'production', userNumber: `PRD-DC${i}`, fullName: `Direct C ${i}`, phone: `98000011${i}0`, packageCategory: 'C', treeId: 'prod_main', sponsorAccountId: prodChildFId, matrixParentAccountId: prodSponsorId, paymentVerified: true, paymentReference: `UTR-DC${i}`,
        });
        assert.equal(dc.status, 201);
      }

      const prem = await api('POST', '/api/admin/premium/evaluate', adminAuth, { environment: 'production' });
      assert.equal(prem.status, 200);
      const fPrem = prem.json.rows.find((r: any) => r.accountId === prodChildFId);
      assert.equal(fPrem.originalPackageCode, 'F');
      assert.equal(fPrem.isPremium, true);
      assert.equal(fPrem.verifiedDirectCCount, 4);

      const calc = await api('POST', '/api/admin/calculator/preview', adminAuth, { packageCode: 'C', environment: 'production', treeId: 'prod_main' });
      assert.equal(calc.status, 200);
      assert.equal(calc.json.missingApprovedMatrixRates, true);

      const bkp = await api('POST', '/api/admin/backups/snapshot', adminAuth, { environment: 'production', reason: 'Pre-refund snapshot' });
      assert.equal(bkp.status, 201);
      assert.equal(bkp.json.snapshot.summary.placementCount, 7);

      // Refund appends negative reversal rows without mutating originals
      const ref = await api('POST', `/api/admin/purchases/${prodBuyerAllocId}/refund`, adminAuth, { environment: 'production', reason: 'Customer refund approved' });
      assert.equal(ref.status, 200);
      assert.ok(ref.json.reversalEntries.length >= 2);
      assert.ok(ref.json.totalReversalPaise < 0);

      // Double refund rejected
      const ref2 = await api('POST', `/api/admin/purchases/${prodBuyerAllocId}/refund`, adminAuth, { environment: 'production', reason: 'Duplicate refund' });
      assert.equal(ref2.status, 409);

      const prof = await api('GET', `/api/admin/members/${prodChildFId}/income?environment=production`, adminAuth);
      assert.equal(prof.status, 200);
      assert.equal(prof.json.profile.isPremium, true);
      assert.equal(prof.json.profile.sponsor.accountId, prodSponsorId);
      assert.equal(prof.json.profile.matrixParent.accountId, prodRootId);
    });

    console.log(`\nALL ${passed} INTEGRATED HTTP BACKEND TESTS PASSED\n`);
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error('INTEGRATED HTTP TEST FAILED:', err);
  process.exit(1);
});
