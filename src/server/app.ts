/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Hardened Express API Factory for ELEVA TEXTILE PVT LTD
 *
 * Security Controls:
 *  - Server-managed opaque sessions (HttpOnly; SameSite=None; Secure; Partitioned cookie OR Bearer)
 *  - Scrypt password hashing & constant-time verification (legacy browser hashes rejected)
 *  - Strict CSRF protection on cookie-authenticated state-changing requests (Origin + X-CSRF-Token)
 *  - Brute-force rate limiting & lockout on login and password setup routes
 *  - Strict Zod input validation rejecting client-supplied price, GST, limit, or status tampering
 *  - Zero public self-registration and zero customer self-service Forgot Password routes
 *  - Honest 503 DATABASE_NOT_CONFIGURED when PostgreSQL is unconfigured (no fake in-memory fallback)
 */

import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  generateOpaqueToken,
  generateTemporaryPassword,
  hashActivationCode,
  hashPasswordScrypt,
  sha256Hex,
  timingSafeEqualHex,
  verifyActivationCode,
  verifyAdminRecoveryCode,
  verifyPasswordScrypt,
} from './crypto.ts';
import type {
  AuthoritativeBackendStore,
  ServerAccount,
  ServerSession,
} from './storeTypes.ts';
import {
  computeServerLimitSummary,
  sanitizeAccount,
} from './storeTypes.ts';
import {
  ADMIN_ROLE_LABELS,
  ROLE_PERMISSION_MATRIX,
  hasPermission,
  resolveEffectiveAdminRole,
  type ElevaPermission,
} from './rbac.ts';
import {
  parseTeamDiagramCsv,
  resolveAutoSpilloverSlot,
  validateTeamDiagramRows,
} from '../utils/teamDiagramImportEngine.ts';
import {
  CURRENT_APPROVAL_GATE_STATE,
  OWNER_AUTHORIZATION_AUDIT_LOG,
} from '../config/ownerAuthorizationAudit.ts';
import {
  APPROVED_LEVEL_RATES_BPS,
  APPROVED_TOTAL_LEVEL_RATE_BPS,
  AUTHORITATIVE_CATEGORY_RULES,
  AUTHORITATIVE_GPG_DEFAULTS,
  CONFIGURATION_APPROVAL_STATUS,
  CONFIRMED_PACKAGE_SPECS,
  CONFIRMED_PERSONAL_GPG_TARGET_PAISE,
  CONFIRMED_TEAM_GPG_TARGET_PAISE,
  DEFAULT_DEMONSTRATION_TDS_BPS,
  DEFAULT_GPG_POLICY,
  DEFAULT_INCOME_LEVELS,
  DEFAULT_MATRIX_DEPTH,
  DEFAULT_MATRIX_STRUCTURAL_DEPTH,
  DEFAULT_MATRIX_WIDTH,
  ELEVA_RANK_SPECS,
  INACTIVE_GPG_DEDUCTION_BPS,
  MAX_COMMISSION_LEVEL,
  OPTIONAL_L6_RATE_BPS,
  OWNER_APPROVED,
  PREMIUM_DIRECT_C_REQUIRED,
  PREMIUM_STARTING_BV_RATE_BPS,
  RANK_QUALIFICATION_RULES,
  REVIEW_ONLY_RANK_BENEFITS,
  applyBasisPoints,
  buildMonthlyRunIdempotencyKey,
  calculateApprovedMemberIncomeSummary,
  calculateAuthoritativeIncomeSheet,
  calculateAuthoritativePackageSplit,
  calculateDukeExtra,
  calculateGpgFundingReconciliation,
  calculateLevelCommissionWithGpgRule,
  calculatePackagePurchaseSplit,
  calculatePackageUpgradeDelta,
  calculateWholeTeamBvBonus,
  calculateAuthoritativeFeasibilityReport,
  canGenerateMonthlyToken,
  evaluateAuthoritativeGpg,
  normalizeRankCode,
  validateVerifiedTaxConfig,
} from '../utils/elevaAuthoritativeEngine.ts';

import type { Pool } from 'pg';
import {
  APPROVED_PACKAGE_DEFAULTS,
  activateCustomerTransactionally,
  buildIncomeExportCsv,
  createWithdrawalRequest,
  getEffectivePackageRules,
  getMemberApprovedIncomeRows,
  getMemberPendingIncomeRows,
  getMemberWalletSummary,
  getWalletTransactions,
  listWithdrawalsAndSettlements,
  reviewWithdrawalRequest,
  savePackageRuleVersion,
} from './packageRulesService.ts';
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
} from './authoritativeIncomeService.ts';
import { createCashfreeAdapterFromEnv } from './cashfreePayoutV2Adapter.ts';
import { getRequiredProviderCredentialsReport } from './payoutProviderAdapter.ts';
import { RealPayoutService } from './realPayoutService.ts';

const SESSION_COOKIE_NAME = 'eleva_sid';
const DEFAULT_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const RATE_MAX_ATTEMPTS = 5;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LOCK_MS = 15 * 60 * 1000;

export interface CreateServerAppOptions {
  store: AuthoritativeBackendStore | null;
  getHealth?: () => Promise<{ status: 'unconfigured' | 'ok' | 'error'; configured: boolean; message: string }>;
  sessionTtlMs?: number;
  cookieSecure?: boolean;
  allowedOrigins?: string[];
  adminUserNumber?: string;
  adminPassword?: string;
  trustProxy?: boolean;
  calculationBatchService?: import('./calculationBatchService.ts').CalculationBatchService | null;
  realPayoutService?: RealPayoutService | null;
  pgPool?: Pool | null;
}

interface AuthedRequest extends Request {
  auth?: {
    session: ServerSession;
    account: ServerAccount;
    authSource: 'cookie' | 'bearer';
    rawToken: string;
  };
}

function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

function buildSessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attrs.push('Secure', 'Partitioned');
  }
  return attrs.join('; ');
}

function buildClearSessionCookie(secure: boolean): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attrs.push('Secure', 'Partitioned');
  }
  return attrs.join('; ');
}

function getClientIp(req: Request): string {
  return String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function isOriginAllowed(req: Request, allowedOrigins: string[]): boolean {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return true; // Non-browser/same-origin curl without Origin header
  try {
    const parsedOrigin = new URL(origin);
    if (allowedOrigins.includes(origin)) return true;
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const hostHeader = forwardedHost || String(req.headers.host || '').trim();
    if (hostHeader && parsedOrigin.host.toLowerCase() === hostHeader.toLowerCase()) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function asyncHandler<T extends Request>(
  fn: (req: T, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: T, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function generateActivationCode(length = 10): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  while (out.length < length) {
    const raw = generateOpaqueToken(16);
    for (let i = 0; i < raw.length && out.length < length; i++) {
      const ch = raw[i].toUpperCase();
      if (alphabet.includes(ch)) out += ch;
    }
  }
  return out;
}

// Strict schemas: reject unknown/tampered fields explicitly!
const loginSchema = z
  .object({
    identifier: z.string().trim().min(2).max(64).optional(),
    userNumber: z.string().trim().min(2).max(64).optional(),
    username: z.string().trim().min(2).max(64).optional(),
    password: z.string().min(1).max(200),
  })
  .strict()
  .refine((v) => Boolean(v.identifier || v.userNumber || v.username), {
    message: 'Please enter your username, Employee ID, or User ID.',
    path: ['identifier'],
  });

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(200),
    newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(200),
    confirmPassword: z.string().min(8).max(200),
  })
  .strict()
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'New password and confirm password do not match.',
    path: ['confirmPassword'],
  });

const createEmployeeSchema = z
  .object({
    fullName: z.string().trim().min(2).max(160),
    phone: z.string().trim().min(7).max(32),
    employeeRole: z.string().trim().min(2).max(100),
    department: z.string().trim().max(100).optional(),
    employeeId: z.string().trim().max(64).optional(),
    username: z.string().trim().max(64).optional(),
  })
  .strict();

const employeeStatusSchema = z
  .object({
    active: z.boolean(),
  })
  .strict();

const adminLoginSchema = z
  .object({
    userNumber: z.string().trim().min(1).max(64),
    password: z.string().min(1).max(200),
  })
  .strict();

const adminOwnerClaimSchema = z
  .object({
    userNumber: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => v === 'ELEVA-OWNER', {
        message: 'Initial owner setup is restricted to Admin User ID ELEVA-OWNER.',
      }),
    newPassword: z.string().min(10, 'Admin password must be at least 10 characters long.').max(200),
    confirmPassword: z.string().min(10).max(200),
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(7).max(32).optional(),
    email: z.string().trim().email().max(128).optional().or(z.literal('')),
  })
  .strict()
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

const passwordSetupSchema = z
  .object({
    userNumber: z.string().trim().min(2).max(64),
    fullName: z.string().trim().min(2).max(160),
    phone: z.string().trim().min(7).max(32),
    activationCode: z.string().trim().max(64).optional(),
    newPassword: z.string().min(8).max(200),
    confirmPassword: z.string().min(8).max(200),
  })
  .strict()
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

const completeProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(160),
    phone: z.string().trim().min(7).max(32),
    email: z.string().trim().email().max(128).optional().or(z.literal('')),
    businessName: z.string().trim().max(160).optional(),
    address: z.string().trim().min(5, 'Please enter your complete address.').max(500),
    city: z.string().trim().min(2, 'Please enter your city.').max(120),
    state: z.string().trim().min(2, 'Please enter your state/province.').max(120),
    postalCode: z.string().trim().min(3, 'Please enter a valid postal/PIN code.').max(24),
    alternatePhone: z.string().trim().max(32).optional(),
    nomineeName: z.string().trim().max(160).optional(),
  })
  .strict();

const orderItemInputSchema = z
  .object({
    productId: z.string().trim().min(1).max(128),
    variantId: z.string().trim().min(1).max(128).optional(),
    quantity: z.number().int().positive().max(100000),
  })
  .strict();

const createOrderSchema = z
  .object({
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
    shippingAddress: z.string().trim().min(3).max(500),
    contactPhone: z.string().trim().min(7).max(32),
    customerNotes: z.string().trim().max(1000).optional(),
    items: z.array(orderItemInputSchema).min(1).max(200),
  })
  .strict();

const cancelOrderSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const approveOrderSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            itemId: z.string().trim().min(1).max(128),
            approvedQty: z.number().int().positive().max(100000),
          })
          .strict()
      )
      .optional(),
  })
  .strict();

const rejectOrderSchema = z
  .object({
    reason: z.string().trim().min(2).max(500),
  })
  .strict();

const dispatchOrderSchema = z
  .object({
    partialItems: z
      .array(
        z
          .object({
            productId: z.string().trim().min(1).max(128),
            variantId: z.string().trim().min(1).max(128).optional(),
            dispatchQuantity: z.number().int().min(0).max(100000),
          })
          .strict()
      )
      .optional(),
  })
  .strict();

const configureLimitSchema = z
  .object({
    approvedLimitAmount: z.number().finite().min(0).max(1_000_000_000),
    maxTotalQuantity: z.number().int().positive().max(10_000_000).nullable().optional(),
    validFrom: z.string().datetime().nullable().optional(),
    validUntil: z.string().datetime().nullable().optional(),
    renewalPeriod: z.enum(['monthly', 'quarterly', 'annual', 'none']).optional(),
    reason: z.string().trim().min(2).max(300).optional(),
  })
  .strict();

const verifyPaymentSchema = z
  .object({
    verified: z.boolean(),
    paymentReference: z.string().trim().max(160).optional(),
  })
  .strict();

const createCustomerSchema = z
  .object({
    userNumber: z.string().trim().min(2).max(64),
    fullName: z.string().trim().min(2).max(160),
    businessName: z.string().trim().max(200).optional(),
    phone: z.string().trim().min(7).max(32),
    email: z.string().email().max(128).optional(),
    packageCategory: z.enum(['C', 'B', 'F']),
    pricingCategory: z.enum(['cat1', 'cat2', 'cat3']),
    treeLineHeadCode: z.string().trim().max(64).optional(),
    treeLineAlphabet: z.string().trim().max(8).optional(),
    activationCode: z.string().trim().min(6).max(64).optional(),
  })
  .strict();

const issueCustomerCredentialsSchema = z
  .object({
    accountId: z.string().trim().min(1).max(128).optional(),
    userNumber: z.string().trim().min(2).max(64).optional(),
    fullName: z.string().trim().min(2).max(160).optional(),
    businessName: z.string().trim().max(200).optional(),
    phone: z.string().trim().min(7).max(32).optional(),
    email: z.string().email().max(128).optional(),
    packageCategory: z.enum(['C', 'B', 'F']).optional(),
    pricingCategory: z.enum(['cat1', 'cat2', 'cat3']).optional(),
    treeLineHeadCode: z.string().trim().max(64).optional(),
    treeLineAlphabet: z.string().trim().max(8).optional(),
    paymentVerified: z.literal(true, {
      message: 'Complete package payment must be verified before issuing credentials.',
    }),
    paymentReference: z.string().trim().max(160).optional(),
    expiresInHours: z.number().int().min(1).max(168).optional(),
  })
  .strict();

const resetTempPasswordSchema = z
  .object({
    expiresInHours: z.number().int().min(1).max(168).optional(),
  })
  .strict();

const customerStatusSchema = z
  .object({
    status: z.enum(['active', 'suspended', 'inactive']),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

function cleanEnvConfigValue(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^MY_[A-Z0-9_]+$/i.test(trimmed)) return '';
  return trimmed;
}

export function createServerApp(options: CreateServerAppOptions): express.Express {
  const app = express();
  const sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
  const cookieSecure = options.cookieSecure ?? process.env.COOKIE_SECURE !== 'false';
  const allowedOrigins = options.allowedOrigins ?? (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const envAdminUser = cleanEnvConfigValue(options.adminUserNumber ?? process.env.ADMIN_USER_NUMBER);
  const envAdminPassword = cleanEnvConfigValue(options.adminPassword ?? process.env.ADMIN_PASSWORD);
  const envAdminPasswordValid = envAdminPassword.length >= 8;
  const store = options.store;

  if (options.trustProxy !== false) {
    app.set('trust proxy', 1);
  }
  app.disable('x-powered-by');
  app.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        // Capture raw body bytes strictly for HMAC-SHA256 webhook signature verification.
        (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    })
  );

  // Baseline security headers (iframe-safe: NO X-Frame-Options)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    if (cookieSecure && (req.secure || req.headers['x-forwarded-proto'] === 'https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Origin check for all API mutations (blocks cross-site form/fetch CSRF)
  const checkOrigin = (req: Request, res: Response, next: NextFunction) => {
    if (!isOriginAllowed(req, allowedOrigins)) {
      res.status(403).json({ code: 'CSRF_ORIGIN_DENIED', error: 'Cross-origin request denied.' });
      return;
    }
    next();
  };

  // Ensure authoritative store is actually configured
  const requireStore = (_req: Request, res: Response, next: NextFunction) => {
    if (!store) {
      res.status(503).json({
        code: 'DATABASE_NOT_CONFIGURED',
        error: 'Authoritative backend PostgreSQL database is not configured yet.',
      });
      return;
    }
    next();
  };

  // Authenticate session via HttpOnly cookie OR Authorization: Bearer token
  const requireAuth = asyncHandler(async (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!store) {
      res.status(503).json({
        code: 'DATABASE_NOT_CONFIGURED',
        error: 'Authoritative backend PostgreSQL database is not configured yet.',
      });
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    const authHeader = req.headers.authorization;
    let rawToken = '';
    let authSource: 'cookie' | 'bearer' = 'cookie';

    if (authHeader && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice(7).trim();
      authSource = 'bearer';
    } else if (cookieToken) {
      rawToken = cookieToken;
      authSource = 'cookie';
    }

    if (!rawToken || rawToken.length < 20) {
      res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Authentication required.' });
      return;
    }

    const tokenHash = sha256Hex(rawToken);
    const found = await store.findActiveSessionByTokenHash(tokenHash);
    if (!found) {
      res.status(401).json({ code: 'SESSION_INVALID', error: 'Session is invalid, expired, or revoked.' });
      return;
    }

    // CSRF validation for cookie-authenticated state-changing requests
    if (
      authSource === 'cookie' &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())
    ) {
      if (!isOriginAllowed(req, allowedOrigins)) {
        res.status(403).json({ code: 'CSRF_ORIGIN_DENIED', error: 'Cross-origin request denied.' });
        return;
      }
      const csrfHeader = String(req.headers['x-csrf-token'] || '');
      const hasValidCsrf =
        Boolean(csrfHeader) && timingSafeEqualHex(sha256Hex(csrfHeader), found.session.csrfTokenHash);
      if (!hasValidCsrf) {
        res.status(403).json({ code: 'CSRF_TOKEN_INVALID', error: 'Missing or invalid CSRF token.' });
        return;
      }
    }

    // Enforce forced password change server-side before ANY dashboard/API access
    const allowedWhilePendingPwdChange = [
      '/api/auth/session',
      '/api/auth/logout',
      '/api/auth/change-password',
    ];
    if (
      found.account.mustChangePassword &&
      !allowedWhilePendingPwdChange.includes(req.path)
    ) {
      res.status(403).json({
        code: 'PASSWORD_CHANGE_REQUIRED',
        error: 'You must create a new password before accessing the dashboard.',
      });
      return;
    }

    req.auth = { session: found.session, account: found.account, authSource, rawToken };
    next();
  });

  const requireAdmin = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const effRole = resolveEffectiveAdminRole(req.auth?.account);
    if (!req.auth || !effRole) {
      res.status(403).json({ code: 'ADMIN_REQUIRED', error: 'Admin authorization required.' });
      return;
    }
    next();
  };

  const requirePermission = (permission: ElevaPermission | ReadonlyArray<ElevaPermission>) => {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      if (!req.auth || !hasPermission(req.auth.account, permission)) {
        res.status(403).json({
          code: 'PERMISSION_DENIED',
          error: `Insufficient permission. Required: ${Array.isArray(permission) ? permission.join(' or ') : permission}.`,
        });
        return;
      }
      next();
    };
  };

  const issueSession = async (req: Request, res: Response, account: ServerAccount) => {
    const rawToken = generateOpaqueToken(32);
    const csrfToken = generateOpaqueToken(24);
    const expiresAt = new Date(Date.now() + sessionTtlMs).toISOString();
    await store!.createSession({
      accountId: account.id,
      role: account.role,
      tokenHash: sha256Hex(rawToken),
      csrfTokenHash: sha256Hex(csrfToken),
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 250),
      expiresAt,
    });
    res.setHeader(
      'Set-Cookie',
      buildSessionCookie(rawToken, Math.floor(sessionTtlMs / 1000), cookieSecure)
    );
    return { expiresAt, csrfToken };
  };

  // --- HEALTH ---
  app.get('/api/health', asyncHandler(async (_req, res) => {
    const dbHealth = options.getHealth
      ? await options.getHealth()
      : store
      ? { status: 'ok' as const, configured: true, message: 'Backend store attached.' }
      : { status: 'unconfigured' as const, configured: false, message: 'PostgreSQL is not configured.' };
    res.status(dbHealth.status === 'error' ? 503 : 200).json({
      server: 'ok',
      database: dbHealth,
      adminEnvConfigured: Boolean(envAdminUser && envAdminPasswordValid),
    });
  }));

  // --- CUSTOMER & EMPLOYEE LOGIN ---
  app.post('/api/auth/login', checkOrigin, requireStore, asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Please enter a valid username or ID and password.' });
      return;
    }
    const loginIdentifier = (parsed.data.identifier || parsed.data.username || parsed.data.userNumber || '').trim();
    const { password } = parsed.data;
    const bucketKey = `cust_login:${getClientIp(req)}:${loginIdentifier.toUpperCase()}`;
    const rl = await store!.checkRateLimit(bucketKey, RATE_MAX_ATTEMPTS, RATE_WINDOW_MS, RATE_LOCK_MS);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: `Too many failed sign-in attempts. Try again in ${rl.retryAfterSeconds} seconds.`,
      });
      return;
    }

    const account = await store!.findAccountByIdentifier(loginIdentifier);
    if (!account || (account.role !== 'customer' && account.role !== 'employee')) {
      await store!.recordRateLimitFailure(bucketKey, RATE_MAX_ATTEMPTS, RATE_WINDOW_MS, RATE_LOCK_MS);
      res.status(401).json({ code: 'INVALID_CREDENTIALS', error: 'Invalid username, ID, or password.' });
      return;
    }

    if (account.role === 'customer') {
      if (account.legacyMigrationRequired) {
        res.status(403).json({
          code: 'LEGACY_REVERIFICATION_REQUIRED',
          error: 'Your account requires one-time server password setup before signing in.',
        });
        return;
      }
      if (!account.paymentVerified) {
        res.status(403).json({
          code: 'PAYMENT_NOT_VERIFIED',
          error: 'Full package payment must be verified by Admin before sign-in.',
        });
        return;
      }
      if (account.isArchived || account.approvalStatus !== 'approved') {
        res.status(403).json({
          code: 'ACCOUNT_INACTIVE',
          error: 'Account is not active. Please contact Administration.',
        });
        return;
      }
      if (account.status === 'suspended') {
        res.status(403).json({
          code: 'ACCOUNT_SUSPENDED',
          error: 'Your account is suspended. Please contact Administration.',
        });
        return;
      }
      const allowedCustomerStatus =
        account.status === 'active' ||
        (account.status === 'active_pending_password_change' && Boolean(account.mustChangePassword));
      if (!allowedCustomerStatus) {
        res.status(403).json({
          code: 'ACCOUNT_INACTIVE',
          error: 'Account is not active. Please contact Administration.',
        });
        return;
      }
      if (account.mustChangePassword) {
        if (account.tempPasswordUsedAt) {
          res.status(403).json({
            code: 'TEMP_PASSWORD_ALREADY_USED',
            error: 'This temporary password has already been used. Contact Administration for a reset.',
          });
          return;
        }
        if (account.tempPasswordExpiresAt && Date.now() > Date.parse(account.tempPasswordExpiresAt)) {
          res.status(403).json({
            code: 'TEMP_PASSWORD_EXPIRED',
            error: 'This temporary password has expired. Please request a new temporary password from Administration.',
          });
          return;
        }
      }
    } else {
      // Employee account: allow 'active' or 'active_pending_password_change'; block deactivated/suspended
      if (
        account.isArchived ||
        (account.status !== 'active' && account.status !== 'active_pending_password_change')
      ) {
        res.status(403).json({
          code: 'ACCOUNT_INACTIVE',
          error: 'This employee account is deactivated. Please contact Administration.',
        });
        return;
      }
    }

    const ok = await verifyPasswordScrypt(password, account.passwordHash);
    if (!ok) {
      await store!.recordRateLimitFailure(bucketKey, RATE_MAX_ATTEMPTS, RATE_WINDOW_MS, RATE_LOCK_MS);
      res.status(401).json({ code: 'INVALID_CREDENTIALS', error: 'Invalid username, ID, or password.' });
      return;
    }

    await store!.clearRateLimit(bucketKey);
    await store!.recordLoginSuccess(account.id);
    const refreshedAccount = { ...account, lastLoginAt: new Date().toISOString() };
    const { expiresAt, csrfToken } = await issueSession(req, res, refreshedAccount);
    const ent = account.role === 'customer' ? await store!.getEntitlementForAccount(account.id) : null;
    res.status(200).json({
      account: sanitizeAccount(refreshedAccount),
      limits: ent ? computeServerLimitSummary(ent) : null,
      mustChangePassword: Boolean(refreshedAccount.mustChangePassword),
      profileCompleted: Boolean(refreshedAccount.profileCompletedAt),
      csrfToken,
      expiresAt,
    });
  }));

  // --- ONE-TIME INITIAL OWNER SETUP STATUS (strictly read-only; no credentials exposed) ---
  app.get('/api/auth/admin/setup-status', requireStore, asyncHandler(async (_req, res) => {
    if (!store!.countAdminAccounts) {
      res.status(200).json({
        claimAvailable: false,
        ownerUserNumber: 'ELEVA-OWNER',
        reason: 'ADMIN_ALREADY_EXISTS',
      });
      return;
    }
    const adminCount = await store!.countAdminAccounts();
    const envConfigured = Boolean(envAdminUser && envAdminPassword);
    const claimAvailable = adminCount === 0 && !envConfigured;
    res.status(200).json({
      claimAvailable,
      ownerUserNumber: 'ELEVA-OWNER',
      reason: claimAvailable
        ? 'NO_ADMIN_ACCOUNT'
        : envConfigured && adminCount === 0
          ? 'ENV_BOOTSTRAP_CONFIGURED'
          : 'ADMIN_ALREADY_EXISTS',
    });
  }));

  // --- ONE-TIME INITIAL OWNER CLAIM (permanently locked once >= 1 admin exists or env secret is set) ---
  app.post('/api/auth/admin/claim-owner', checkOrigin, requireStore, asyncHandler(async (req, res) => {
    if (!store!.countAdminAccounts || !store!.claimInitialOwnerAdmin) {
      res.status(501).json({
        code: 'OWNER_CLAIM_UNAVAILABLE',
        error: 'One-time owner setup is not available on this backend store.',
      });
      return;
    }
    const bucketKey = `admin_claim:${getClientIp(req)}`;
    const rl = await store!.checkRateLimit(bucketKey, RATE_MAX_ATTEMPTS, RATE_WINDOW_MS, RATE_LOCK_MS);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: `Too many setup attempts. Try again in ${rl.retryAfterSeconds} seconds.`,
      });
      return;
    }

    // Refuse immediately if env bootstrap credentials are configured
    if (envAdminUser && envAdminPassword) {
      res.status(409).json({
        code: 'ENV_BOOTSTRAP_ACTIVE',
        error: 'Initial owner web setup is disabled because server bootstrap credentials are configured.',
      });
      return;
    }

    // Fast-path lock check before parsing/hashing (re-checked under advisory lock inside transaction)
    const existingAdminCount = await store!.countAdminAccounts();
    if (existingAdminCount > 0) {
      res.status(409).json({
        code: 'ADMIN_ALREADY_CLAIMED',
        error: 'One-time owner setup is permanently locked because an Admin account already exists.',
      });
      return;
    }

    const parsed = adminOwnerClaimSchema.safeParse(req.body);
    if (!parsed.success) {
      await store!.recordRateLimitFailure(bucketKey, RATE_MAX_ATTEMPTS, RATE_WINDOW_MS, RATE_LOCK_MS);
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: parsed.error.issues[0]?.message || 'Please check all required owner setup fields.',
      });
      return;
    }

    const { userNumber, newPassword, fullName, phone, email } = parsed.data;
    const passwordHash = await hashPasswordScrypt(newPassword);
    const claimRes = await store!.claimInitialOwnerAdmin({
      userNumber,
      passwordHash,
      fullName: fullName || undefined,
      phone: phone || undefined,
      email: email || undefined,
      ipAddress: getClientIp(req),
    });

    if (!claimRes.ok || !claimRes.data) {
      if (claimRes.status === 400) {
        await store!.recordRateLimitFailure(bucketKey, RATE_MAX_ATTEMPTS, RATE_WINDOW_MS, RATE_LOCK_MS);
      }
      res.status(claimRes.status || 409).json({
        code: claimRes.code || 'ADMIN_CLAIM_REJECTED',
        error: claimRes.error || 'Could not initialize ELEVA-OWNER account.',
      });
      return;
    }

    await store!.clearRateLimit(bucketKey);
    await store!.recordLoginSuccess(claimRes.data.account.id);
    const { expiresAt, csrfToken } = await issueSession(req, res, claimRes.data.account);
    res.status(201).json({
      account: sanitizeAccount(claimRes.data.account),
      csrfToken,
      expiresAt,
      setupLocked: true,
    });
  }));

  // --- ADMIN LOGIN (Server-verified via server scrypt DB account; env fallback strictly bootstrap-only) ---
  app.post('/api/auth/admin/login', checkOrigin, requireStore, asyncHandler(async (req, res) => {
    const parsed = adminLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid Admin login request.' });
      return;
    }
    const { userNumber, password } = parsed.data;
    const bucketKey = `admin_login:${getClientIp(req)}:${userNumber.toUpperCase()}`;
    const rl = await store!.checkRateLimit(bucketKey, RATE_MAX_ATTEMPTS, RATE_WINDOW_MS, RATE_LOCK_MS);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: `Too many failed Admin sign-in attempts. Try again in ${rl.retryAfterSeconds} seconds.`,
      });
      return;
    }

    let adminAccount: ServerAccount | null = null;
    const dbAccount = await store!.findAccountByUserNumber(userNumber);
    if (dbAccount) {
      // Existing DB accounts MUST authenticate strictly against their stored salted scrypt hash.
      // ADMIN_PASSWORD env fallback can NEVER bypass an existing DB admin password hash.
      if (dbAccount.role === 'admin' && dbAccount.status === 'active' && !dbAccount.isArchived) {
        const ok = await verifyPasswordScrypt(password, dbAccount.passwordHash);
        if (ok) adminAccount = dbAccount;
      }
    } else if (envAdminUser && envAdminPassword) {
      // Idempotent bootstrap-only fallback when NO DB account exists for ADMIN_USER_NUMBER
      const userMatch = timingSafeEqualHex(
        sha256Hex(userNumber.trim().toUpperCase()),
        sha256Hex(envAdminUser.toUpperCase())
      );
      const passMatch = timingSafeEqualHex(sha256Hex(password), sha256Hex(envAdminPassword));
      if (userMatch && passMatch) {
        if (!envAdminPasswordValid) {
          res.status(503).json({
            code: 'ADMIN_ENV_MISCONFIGURED',
            error: 'ADMIN_PASSWORD must be at least 8 characters long before bootstrapping Admin access.',
          });
          return;
        }
        const bootstrapHash = await hashPasswordScrypt(envAdminPassword);
        const bootResult = await store!.ensureBootstrapAdmin({
          userNumber: envAdminUser.toUpperCase(),
          passwordHash: bootstrapHash,
        });
        if (bootResult.ok && bootResult.data) {
          adminAccount = bootResult.data.account;
        } else if (bootResult.status === 409) {
          res.status(401).json({ code: 'INVALID_CREDENTIALS', error: 'Invalid Admin credentials.' });
          return;
        } else {
          res.status(bootResult.status || 500).json({
            code: bootResult.code || 'ADMIN_BOOTSTRAP_FAILED',
            error: bootResult.error || 'Could not initialize Admin account.',
          });
          return;
        }
      }
    }

    if (!adminAccount) {
      await store!.recordRateLimitFailure(bucketKey, RATE_MAX_ATTEMPTS, RATE_WINDOW_MS, RATE_LOCK_MS);
      res.status(401).json({ code: 'INVALID_CREDENTIALS', error: 'Invalid Admin credentials.' });
      return;
    }

    await store!.clearRateLimit(bucketKey);
    await store!.recordLoginSuccess(adminAccount.id);
    const { expiresAt, csrfToken } = await issueSession(req, res, adminAccount);
    res.status(200).json({
      account: sanitizeAccount(adminAccount),
      csrfToken,
      expiresAt,
    });
  }));

  // --- CUSTOMER PASSWORD SETUP (Strict onboarding flow; NO open self-registration) ---
  app.post('/api/auth/password-setup', checkOrigin, requireStore, asyncHandler(async (req, res) => {
    const parsed = passwordSetupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: parsed.error.issues[0]?.message || 'Please check all required password setup fields.',
      });
      return;
    }
    const { userNumber, fullName, phone, activationCode, newPassword } = parsed.data;
    const bucketKey = `pwd_setup:${getClientIp(req)}:${userNumber.toUpperCase()}`;
    const rl = await store!.checkRateLimit(bucketKey, RATE_MAX_ATTEMPTS, RATE_WINDOW_MS, RATE_LOCK_MS);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: `Too many password setup attempts. Try again in ${rl.retryAfterSeconds} seconds.`,
      });
      return;
    }

    const newHash = await hashPasswordScrypt(newPassword);
    const result = await store!.completePasswordSetup({
      userNumber,
      fullName,
      phone,
      activationCode,
      newPasswordHash: newHash,
      verifyActivationCodeFn: verifyActivationCode,
    });
    if (!result.ok) {
      await store!.recordRateLimitFailure(bucketKey, RATE_MAX_ATTEMPTS, RATE_WINDOW_MS, RATE_LOCK_MS);
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    await store!.clearRateLimit(bucketKey);
    res.status(200).json({
      success: true,
      account: result.data,
      notice: 'Password saved securely on the server. Note: phone number matching confirms account details, not SMS OTP ownership.',
    });
  }));

  // --- CHANGE PASSWORD (First-login forced change & authenticated password update) ---
  app.post('/api/auth/change-password', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: parsed.error.issues[0]?.message || 'Please check your password fields.',
      });
      return;
    }
    const { currentPassword, newPassword } = parsed.data;
    if (currentPassword === newPassword) {
      res.status(400).json({
        code: 'PASSWORD_REUSE_FORBIDDEN',
        error: 'Please choose a new password different from your temporary password.',
      });
      return;
    }

    const fullAccount = await store!.findAccountById(req.auth!.account.id);
    if (!fullAccount) {
      res.status(404).json({ code: 'NOT_FOUND', error: 'Account not found.' });
      return;
    }
    if (fullAccount.mustChangePassword) {
      if (fullAccount.tempPasswordUsedAt) {
        res.status(403).json({
          code: 'TEMP_PASSWORD_ALREADY_USED',
          error: 'This temporary password has already been used. Please request a new one from Administration.',
        });
        return;
      }
      if (fullAccount.tempPasswordExpiresAt && Date.now() > Date.parse(fullAccount.tempPasswordExpiresAt)) {
        res.status(403).json({
          code: 'TEMP_PASSWORD_EXPIRED',
          error: 'This temporary password has expired. Please request a new one from Administration.',
        });
        return;
      }
    }
    const validCurrent = await verifyPasswordScrypt(currentPassword, fullAccount.passwordHash);
    if (!validCurrent) {
      res.status(401).json({
        code: 'INVALID_CURRENT_PASSWORD',
        error: 'Current temporary password is incorrect.',
      });
      return;
    }

    if (fullAccount.role === 'admin') {
      const classes = [
        /[a-z]/.test(newPassword),
        /[A-Z]/.test(newPassword),
        /[0-9]/.test(newPassword),
        /[^A-Za-z0-9]/.test(newPassword),
      ].filter(Boolean).length;
      if (newPassword.length < 10 || classes < 3) {
        res.status(400).json({
          code: 'WEAK_ADMIN_PASSWORD',
          error: 'Admin password must be at least 10 characters and include at least 3 of: uppercase, lowercase, number, symbol.',
        });
        return;
      }
    }

    const newHash = await hashPasswordScrypt(newPassword);
    const result = await store!.completeForcedPasswordChange({
      accountId: fullAccount.id,
      newPasswordHash: newHash,
      actorId: fullAccount.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }

    // Issue a brand-new authenticated session (old sessions were revoked in DB)
    const updatedForSession: ServerAccount = {
      ...fullAccount,
      passwordHash: newHash,
      mustChangePassword: false,
      status: 'active',
      approvalStatus: 'approved',
    };
    const { expiresAt, csrfToken } = await issueSession(req, res, updatedForSession);
    res.status(200).json({
      success: true,
      message: 'Your password has been updated successfully. Welcome to Eleva Textile!',
      account: result.data,
      mustChangePassword: false,
      profileCompleted: Boolean(result.data?.profileCompletedAt),
      csrfToken,
      expiresAt,
    });
  }));

  // --- ADMIN ACCOUNT & SECURITY SETTINGS (Super Admin self-service; preserves immutable account.id) ---
  const changeAdminUserIdSchema = z
    .object({
      newUserNumber: z
        .string()
        .trim()
        .min(3, 'Admin User ID must be at least 3 characters.')
        .max(64, 'Admin User ID must be 64 characters or fewer.')
        .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/, 'Use only letters, numbers, hyphens, or underscores.'),
      currentPassword: z.string().min(1, 'Current password is required to change Admin User ID.').max(200),
    })
    .strict();

  app.get('/api/admin/account/security', requireAuth, requireAdmin, asyncHandler(async (req: AuthedRequest, res) => {
    const overview = await store!.getAdminAccountSecurityOverview(req.auth!.account.id);
    if (!overview) {
      res.status(404).json({ code: 'NOT_FOUND', error: 'Admin account not found.' });
      return;
    }
    res.status(200).json({
      account: {
        ...overview.account,
        adminRoleCode: resolveEffectiveAdminRole(req.auth!.account),
      },
      passwordUpdatedAt: overview.passwordUpdatedAt,
      recovery: {
        mode: 'trusted_terminal_challenge' as const,
        emailOtpConfigured: false,
        publicUserIdResetAllowed: false,
        cliCommand: 'npm run db:issue-admin-recovery',
        note: 'Manual credential reset without the old password requires a short-lived, single-use recovery code generated on the trusted server terminal (npm run db:issue-admin-recovery). Email OTP is not configured, and unauthenticated User-ID-only reset is disabled.',
      },
      history: overview.history,
    });
  }));

  app.get('/api/admin/account/check-user-id', requireAuth, requireAdmin, asyncHandler(async (req: AuthedRequest, res) => {
    if (resolveEffectiveAdminRole(req.auth!.account) !== 'super_admin') {
      res.status(403).json({ code: 'SUPER_ADMIN_REQUIRED', error: 'Only Super Admin can change the Admin User ID.' });
      return;
    }
    const rawCandidate = String(req.query.userNumber || '').trim();
    const normalized = rawCandidate.toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{2,63}$/.test(normalized)) {
      res.status(200).json({
        normalized,
        available: false,
        isCurrent: false,
        validFormat: false,
        message: 'Use 3–64 characters: letters, numbers, hyphens, or underscores.',
      });
      return;
    }
    const check = await store!.checkAdminUserNumberAvailability(normalized, req.auth!.account.id);
    res.status(200).json({
      ...check,
      validFormat: true,
      message: check.isCurrent
        ? 'This is your current Admin User ID.'
        : check.available
        ? 'User ID is available.'
        : 'That User ID is already in use by another account.',
    });
  }));

  app.post('/api/admin/account/change-user-id', requireAuth, requireAdmin, asyncHandler(async (req: AuthedRequest, res) => {
    if (resolveEffectiveAdminRole(req.auth!.account) !== 'super_admin') {
      res.status(403).json({ code: 'SUPER_ADMIN_REQUIRED', error: 'Only Super Admin can change the Admin User ID.' });
      return;
    }
    const parsed = changeAdminUserIdSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: parsed.error.issues[0]?.message || 'Invalid User ID or password input.',
      });
      return;
    }
    const fullAccount = await store!.findAccountById(req.auth!.account.id);
    if (!fullAccount) {
      res.status(404).json({ code: 'NOT_FOUND', error: 'Admin account not found.' });
      return;
    }
    const validCurrent = await verifyPasswordScrypt(parsed.data.currentPassword, fullAccount.passwordHash);
    if (!validCurrent) {
      res.status(401).json({
        code: 'INVALID_CURRENT_PASSWORD',
        error: 'Current password is incorrect.',
      });
      return;
    }

    const result = await store!.updateAdminUserNumberInPlace({
      accountId: fullAccount.id,
      newUserNumber: parsed.data.newUserNumber,
      actorId: fullAccount.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }

    const { account: updatedAccount, previousUserNumber } = result.data!;
    const { expiresAt, csrfToken } = await issueSession(req, res, updatedAccount);
    res.status(200).json({
      success: true,
      message: `Admin User ID updated from ${previousUserNumber} to ${updatedAccount.userNumber}. Existing account identity preserved.`,
      previousUserNumber,
      account: {
        id: updatedAccount.id,
        userNumber: updatedAccount.userNumber,
        role: updatedAccount.role,
        fullName: updatedAccount.fullName,
        businessName: updatedAccount.businessName,
        phone: updatedAccount.phone,
        email: updatedAccount.email,
        packageCategory: updatedAccount.packageCategory,
        pricingCategory: updatedAccount.pricingCategory,
        paymentVerified: updatedAccount.paymentVerified,
        status: updatedAccount.status,
        approvalStatus: updatedAccount.approvalStatus,
        legacyMigrationRequired: updatedAccount.legacyMigrationRequired,
        lastLoginAt: updatedAccount.lastLoginAt,
        createdAt: updatedAccount.createdAt,
        updatedAt: updatedAccount.updatedAt,
      },
      csrfToken,
      expiresAt,
    });
  }));

  // --- OWNER-CONTROLLED MANUAL ADMIN CREDENTIAL RESET (One-time trusted-terminal challenge) ---
  const RECOVERY_RATE_MAX = 5;
  const RECOVERY_RATE_WINDOW_MS = 15 * 60 * 1000;
  const RECOVERY_RATE_LOCK_MS = 15 * 60 * 1000;

  const verifyAdminRecoverySchema = z
    .object({
      currentUserNumber: z.string().trim().min(2).max(64),
      recoveryCode: z.string().trim().min(16, 'Enter the complete one-time recovery code.').max(64),
    })
    .strict();

  const completeAdminRecoverySchema = z
    .object({
      currentUserNumber: z.string().trim().min(2).max(64),
      recoveryCode: z.string().trim().min(16, 'Enter the complete one-time recovery code.').max(64),
      newUserNumber: z
        .string()
        .trim()
        .min(3, 'New Admin User ID must be at least 3 characters.')
        .max(64, 'New Admin User ID must be 64 characters or fewer.')
        .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/, 'Use only letters, numbers, hyphens, or underscores.'),
      newPassword: z.string().min(12, 'New Admin password must be at least 12 characters.').max(200),
      confirmPassword: z.string().min(12, 'Please confirm your new Admin password.').max(200),
      confirmed: z.literal(true, {
        message: 'Explicit confirmation is required before resetting Admin credentials.',
      }),
    })
    .strict()
    .refine((v) => v.newPassword === v.confirmPassword, {
      message: 'New password and confirm password do not match.',
      path: ['confirmPassword'],
    });

  function isStrongRecoveryAdminPassword(pw: string): boolean {
    if (pw.length < 12) return false;
    return (
      /[A-Z]/.test(pw) &&
      /[a-z]/.test(pw) &&
      /[0-9]/.test(pw) &&
      /[^A-Za-z0-9]/.test(pw)
    );
  }

  app.post('/api/auth/admin/recovery/verify-challenge', checkOrigin, requireStore, asyncHandler(async (req, res) => {
    const parsed = verifyAdminRecoverySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: parsed.error.issues[0]?.message || 'Enter your current Admin User ID and one-time recovery code.',
      });
      return;
    }

    const bucketKey = `admin_recovery_verify:${getClientIp(req)}:${parsed.data.currentUserNumber.trim().toUpperCase()}`;
    const rl = await store!.checkRateLimit(bucketKey, RECOVERY_RATE_MAX, RECOVERY_RATE_WINDOW_MS, RECOVERY_RATE_LOCK_MS);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: `Too many recovery verification attempts. Try again in ${rl.retryAfterSeconds} seconds.`,
      });
      return;
    }

    const result = await store!.verifyAdminRecoveryChallenge({
      userNumber: parsed.data.currentUserNumber,
      recoveryCode: parsed.data.recoveryCode,
      verifyChallengeFn: verifyAdminRecoveryCode,
    });
    if (!result.ok || !result.data) {
      await store!.recordRateLimitFailure(bucketKey, RECOVERY_RATE_MAX, RECOVERY_RATE_WINDOW_MS, RECOVERY_RATE_LOCK_MS);
      res.status(401).json({
        code: 'INVALID_RECOVERY_CHALLENGE',
        error: 'Invalid or expired one-time recovery challenge.',
      });
      return;
    }

    const rawId = result.data.accountId;
    const maskedId = rawId.length > 10 ? `${rawId.slice(0, 6)}…${rawId.slice(-4)}` : rawId;
    res.status(200).json({
      verified: true,
      currentUserNumber: result.data.userNumber,
      role: result.data.adminRoleCode,
      immutableAccountIdMasked: maskedId,
      expiresAt: result.data.expiresAt,
    });
  }));

  app.post('/api/auth/admin/recovery/complete-reset', checkOrigin, requireStore, asyncHandler(async (req, res) => {
    const parsed = completeAdminRecoverySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: parsed.error.issues[0]?.message || 'Please check all manual reset fields.',
      });
      return;
    }
    if (!isStrongRecoveryAdminPassword(parsed.data.newPassword)) {
      res.status(400).json({
        code: 'WEAK_ADMIN_PASSWORD',
        error: 'New Admin password must be at least 12 characters and include uppercase, lowercase, a number, and a symbol.',
      });
      return;
    }

    const bucketKey = `admin_recovery_reset:${getClientIp(req)}:${parsed.data.currentUserNumber.trim().toUpperCase()}`;
    const rl = await store!.checkRateLimit(bucketKey, RECOVERY_RATE_MAX, RECOVERY_RATE_WINDOW_MS, RECOVERY_RATE_LOCK_MS);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: `Too many recovery reset attempts. Try again in ${rl.retryAfterSeconds} seconds.`,
      });
      return;
    }

    const newPasswordHash = await hashPasswordScrypt(parsed.data.newPassword);
    const result = await store!.completeOwnerAuthorizedAdminReset({
      currentUserNumber: parsed.data.currentUserNumber,
      recoveryCode: parsed.data.recoveryCode,
      newUserNumber: parsed.data.newUserNumber,
      newPasswordHash,
      verifyChallengeFn: verifyAdminRecoveryCode,
    });
    if (!result.ok || !result.data) {
      if (result.status === 401) {
        await store!.recordRateLimitFailure(bucketKey, RECOVERY_RATE_MAX, RECOVERY_RATE_WINDOW_MS, RECOVERY_RATE_LOCK_MS);
      }
      res.status(result.status).json({
        code: result.code || 'RECOVERY_RESET_FAILED',
        error: result.error || 'Could not complete owner-authorized credential reset.',
      });
      return;
    }

    // Clear session cookie so a fresh login with the new credentials is strictly required
    res.setHeader('Set-Cookie', buildClearSessionCookie(cookieSecure));
    res.status(200).json({
      success: true,
      message: `Super Admin credentials updated (${result.data.previousUserNumber} → ${result.data.newUserNumber}). All previous sessions and recovery codes were revoked. Please sign in with your new credentials.`,
      previousUserNumber: result.data.previousUserNumber,
      newUserNumber: result.data.newUserNumber,
      revokedSessionCount: result.data.revokedSessionCount,
      requiresFreshLogin: true,
    });
  }));

  // --- COMPLETE MEMBER PERSONAL PROFILE (First-login step after password change) ---
  app.post('/api/auth/complete-profile', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = completeProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: parsed.error.issues[0]?.message || 'Please complete all required personal profile fields.',
      });
      return;
    }
    const result = await store!.completeMemberProfile({
      accountId: req.auth!.account.id,
      fullName: parsed.data.fullName,
      phone: parsed.data.phone,
      email: parsed.data.email || undefined,
      businessName: parsed.data.businessName,
      address: parsed.data.address,
      city: parsed.data.city,
      state: parsed.data.state,
      postalCode: parsed.data.postalCode,
      alternatePhone: parsed.data.alternatePhone,
      nomineeName: parsed.data.nomineeName,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({
      success: true,
      message: 'Your personal profile has been saved. Welcome to Eleva Textile!',
      account: result.data,
      profileCompleted: true,
    });
  }));

  // --- LOGOUT (Revokes server session) ---
  app.post('/api/auth/logout', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    await store!.revokeSessionByTokenHash(sha256Hex(req.auth!.rawToken));
    res.setHeader('Set-Cookie', buildClearSessionCookie(cookieSecure));
    res.status(200).json({ success: true });
  }));

  // --- CURRENT SESSION ---
  app.get('/api/auth/session', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const ent =
      req.auth!.account.role === 'customer'
        ? await store!.getEntitlementForAccount(req.auth!.account.id)
        : null;
    res.status(200).json({
      account: sanitizeAccount(req.auth!.account),
      limits: ent ? computeServerLimitSummary(ent) : null,
      mustChangePassword: Boolean(req.auth!.account.mustChangePassword),
      profileCompleted: Boolean(req.auth!.account.profileCompletedAt),
      expiresAt: req.auth!.session.expiresAt,
    });
  }));

  // --- CUSTOMER OWN PACKAGE LIMIT ---
  app.get('/api/limits/me', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const ent = await store!.getEntitlementForAccount(req.auth!.account.id);
    const history = await store!.listLimitEvents({ accountId: req.auth!.account.id });
    res.status(200).json({
      limits: ent ? computeServerLimitSummary(ent) : null,
      history,
    });
  }));

  // --- ACCOUNT PACKAGE LIMIT (Owner or Admin ONLY) ---
  app.get('/api/customers/:accountId/limits', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const targetId = String(req.params.accountId);
    if (req.auth!.account.role !== 'admin' && req.auth!.account.id !== targetId) {
      res.status(403).json({ code: 'FORBIDDEN', error: 'You cannot access another customer limit.' });
      return;
    }
    const ent = await store!.getEntitlementForAccount(targetId);
    if (!ent) {
      res.status(404).json({ code: 'NOT_FOUND', error: 'Package limit record not found.' });
      return;
    }
    const history = await store!.listLimitEvents({ accountId: targetId });
    res.status(200).json({ limits: computeServerLimitSummary(ent), history });
  }));

  // --- CREATE ORDER (Server prices/GST, atomic limit reservation, idempotent) ---
  app.post('/api/orders', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (req.auth!.account.role !== 'customer') {
      res.status(403).json({ code: 'CUSTOMER_ONLY', error: 'Orders must be submitted from a verified customer session.' });
      return;
    }
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      const hasUnrecognized = parsed.error.issues.some((i) => i.code === 'unrecognized_keys');
      res.status(400).json({
        code: hasUnrecognized ? 'UNTRUSTED_ORDER_FIELD_REJECTED' : 'INVALID_INPUT',
        error: hasUnrecognized
          ? 'Client-supplied price, GST, discount, or limit fields are not accepted by the server.'
          : parsed.error.issues[0]?.message || 'Invalid order request.',
      });
      return;
    }
    const result = await store!.createOrderAndReserveLimit({
      accountId: req.auth!.account.id,
      idempotencyKey: parsed.data.idempotencyKey,
      shippingAddress: parsed.data.shippingAddress,
      contactPhone: parsed.data.contactPhone,
      customerNotes: parsed.data.customerNotes,
      items: parsed.data.items,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    const ent = await store!.getEntitlementForAccount(req.auth!.account.id);
    res.status(result.status).json({
      order: result.data,
      idempotentReplay: Boolean(result.idempotentReplay),
      limits: ent ? computeServerLimitSummary(ent) : null,
    });
  }));

  // --- LIST ORDERS (Own only for customers, all for Admin) ---
  app.get('/api/orders', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const orders =
      req.auth!.account.role === 'admin'
        ? await store!.listOrders({})
        : await store!.listOrders({ accountId: req.auth!.account.id });
    res.status(200).json({ orders });
  }));

  // --- GET SINGLE ORDER (Owner or Admin ONLY) ---
  app.get('/api/orders/:orderId', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const order = await store!.getOrderById(String(req.params.orderId));
    if (!order) {
      res.status(404).json({ code: 'NOT_FOUND', error: 'Order not found.' });
      return;
    }
    if (req.auth!.account.role !== 'admin' && order.accountId !== req.auth!.account.id) {
      res.status(403).json({ code: 'FORBIDDEN', error: 'You cannot access another customer order.' });
      return;
    }
    res.status(200).json({ order });
  }));

  // --- CANCEL ORDER (Owner while Pending or Admin) ---
  app.post('/api/orders/:orderId/cancel', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = cancelOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid cancellation request.' });
      return;
    }
    const result = await store!.cancelOrderAndReleaseLimit({
      orderId: String(req.params.orderId),
      actorId: req.auth!.account.id,
      actorRole: req.auth!.account.role,
      reason: parsed.data.reason || 'Cancelled prior to dispatch',
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ order: result.data });
  }));

  // --- ADMIN: RBAC ROLES & PERMISSIONS MATRIX ---
  app.get('/api/admin/rbac/roles', requireAuth, requirePermission('audit.read'), (_req, res) => {
    res.status(200).json({
      roles: Object.entries(ROLE_PERMISSION_MATRIX).map(([code, permissions]) => ({
        code,
        label: ADMIN_ROLE_LABELS[code as keyof typeof ADMIN_ROLE_LABELS],
        permissions,
      })),
    });
  });

  // --- ADMIN: APPROVE ORDER ---
  app.post('/api/admin/orders/:orderId/approve', requireAuth, requirePermission('orders.approve'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = approveOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid approval payload.' });
      return;
    }
    const result = await store!.approveOrder({
      orderId: String(req.params.orderId),
      actorId: req.auth!.account.id,
      items: parsed.data.items,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ order: result.data });
  }));

  // --- ADMIN: REJECT OR CLOSE PARTIALLY DISPATCHED REMAINDER ---
  app.post('/api/admin/orders/:orderId/reject', requireAuth, requirePermission('orders.reject'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = rejectOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Please provide a rejection or close reason.' });
      return;
    }
    const result = await store!.rejectOrCloseOrder({
      orderId: String(req.params.orderId),
      actorId: req.auth!.account.id,
      reason: parsed.data.reason,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ order: result.data });
  }));

  // --- ADMIN: FULL OR PARTIAL DISPATCH ---
  app.post('/api/admin/orders/:orderId/dispatch', requireAuth, requirePermission('orders.dispatch'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = dispatchOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid dispatch payload.' });
      return;
    }
    const result = await store!.dispatchOrder({
      orderId: String(req.params.orderId),
      actorId: req.auth!.account.id,
      partialItems: parsed.data.partialItems,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ order: result.data });
  }));

  // --- ADMIN: CONFIGURE PACKAGE LIMIT ---
  app.put('/api/admin/customers/:accountId/limits', requireAuth, requirePermission('limits.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = configureLimitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid limit configuration payload.' });
      return;
    }
    const result = await store!.configureCustomerLimit({
      accountId: String(req.params.accountId),
      approvedLimitAmount: parsed.data.approvedLimitAmount,
      maxTotalQuantity: parsed.data.maxTotalQuantity,
      validFrom: parsed.data.validFrom,
      validUntil: parsed.data.validUntil,
      renewalPeriod: parsed.data.renewalPeriod,
      actorId: req.auth!.account.id,
      reason: parsed.data.reason || 'Updated by Admin',
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ limits: result.data });
  }));

  // --- ADMIN: VERIFY PAYMENT ---
  app.post('/api/admin/customers/:accountId/payment-verify', requireAuth, requirePermission('customers.payment_verify'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = verifyPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid payment verification payload.' });
      return;
    }
    const result = await store!.verifyCustomerPayment({
      accountId: String(req.params.accountId),
      verified: parsed.data.verified,
      paymentReference: parsed.data.paymentReference,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ account: result.data });
  }));

  // --- ADMIN: LIST AUTHORITATIVE CUSTOMER ACCOUNTS ---
  app.get('/api/admin/customers', requireAuth, requirePermission('customers.read'), asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const customers = await store!.listCustomers({ search, status });
    res.status(200).json({ customers });
  }));

  // --- ADMIN: CREATE CUSTOMER ACCOUNT ---
  app.post('/api/admin/customers', requireAuth, requirePermission('customers.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = createCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid customer creation payload.' });
      return;
    }
    const activationCodeHash = parsed.data.activationCode
      ? await hashActivationCode(parsed.data.activationCode)
      : null;
    const result = await store!.createCustomerAccount({
      ...parsed.data,
      activationCodeHash,
      activationExpiresAt: activationCodeHash
        ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
        : null,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(201).json({ account: result.data });
  }));

  // --- ADMIN: CONTROLLED PASSWORD RESET (Legacy activation-code path — deprecated in favor of reset-temp-password) ---
  app.post('/api/admin/customers/:accountId/password-reset', requireAuth, requirePermission('customers.credentials'), asyncHandler(async (req: AuthedRequest, res) => {
    const activationCode = generateActivationCode(10);
    const activationCodeHash = await hashActivationCode(activationCode);
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const result = await store!.adminResetCustomerPassword({
      accountId: String(req.params.accountId),
      activationCodeHash,
      activationExpiresAt: expiresAt,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({
      accountId: result.data!.accountId,
      activationCode,
      expiresAt,
      deprecated: true,
      notice: 'Legacy activation code flow is deprecated. Prefer POST /api/admin/customers/:accountId/reset-temp-password.',
    });
  }));

  // --- ADMIN: ISSUE USER ID & ONE-TIME TEMPORARY PASSWORD (After Payment Verified) ---
  app.post('/api/admin/customers/issue-credentials', requireAuth, requirePermission('customers.credentials'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = issueCustomerCredentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: parsed.error.issues[0]?.message || 'Complete package payment verification and valid customer details are required.',
      });
      return;
    }
    const hours = parsed.data.expiresInHours ?? 48;
    const temporaryPassword = generateTemporaryPassword(12);
    const tempPasswordHash = await hashPasswordScrypt(temporaryPassword);
    const tempPasswordExpiresAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();

    const result = await store!.issueCustomerCredentials({
      accountId: parsed.data.accountId,
      userNumber: parsed.data.userNumber,
      fullName: parsed.data.fullName,
      businessName: parsed.data.businessName,
      phone: parsed.data.phone,
      email: parsed.data.email,
      packageCategory: parsed.data.packageCategory,
      pricingCategory: parsed.data.pricingCategory,
      treeLineHeadCode: parsed.data.treeLineHeadCode,
      treeLineAlphabet: parsed.data.treeLineAlphabet,
      paymentReference: parsed.data.paymentReference,
      tempPasswordHash,
      tempPasswordExpiresAt,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    // Returned strictly ONCE — only the scrypt hash is stored in PostgreSQL
    res.status(result.status).json({
      account: result.data,
      userNumber: result.data!.userNumber,
      temporaryPassword,
      expiresAt: tempPasswordExpiresAt,
      shownOnce: true,
      notice: 'Shown ONLY ONCE. Share this User ID and temporary password securely with the customer. They must create a new personal password on first login.',
    });
  }));

  // --- ADMIN: RE-ISSUE REPLACEMENT TEMPORARY PASSWORD (Invalidates old password & sessions) ---
  app.post('/api/admin/customers/:accountId/reset-temp-password', requireAuth, requirePermission('customers.credentials'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = resetTempPasswordSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid expiry configuration.' });
      return;
    }
    const hours = parsed.data.expiresInHours ?? 48;
    const temporaryPassword = generateTemporaryPassword(12);
    const tempPasswordHash = await hashPasswordScrypt(temporaryPassword);
    const tempPasswordExpiresAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();

    const result = await store!.resetCustomerTempPassword({
      accountId: String(req.params.accountId),
      tempPasswordHash,
      tempPasswordExpiresAt,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({
      account: result.data,
      userNumber: result.data!.userNumber,
      temporaryPassword,
      expiresAt: tempPasswordExpiresAt,
      shownOnce: true,
      notice: 'Previous password and all active sessions were invalidated. Shown ONLY ONCE — share securely with the customer.',
    });
  }));

  // --- ADMIN: SUSPEND / REACTIVATE CUSTOMER ACCOUNT ---
  app.patch('/api/admin/customers/:accountId/status', requireAuth, requirePermission('customers.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = customerStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid customer status payload.' });
      return;
    }
    const result = await store!.setCustomerAccountStatus({
      accountId: String(req.params.accountId),
      status: parsed.data.status,
      reason: parsed.data.reason,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ account: result.data });
  }));

  // --- ADMIN: EMPLOYEE ACCOUNT MANAGEMENT (Temporary Password Auth) ---
  app.get('/api/admin/employees', requireAuth, requirePermission('employees.manage'), asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const employees = await store!.listEmployees({ search });
    res.status(200).json({ employees });
  }));

  app.post('/api/admin/employees', requireAuth, requirePermission('employees.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = createEmployeeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: parsed.error.issues[0]?.message || 'Please complete all required employee fields.',
      });
      return;
    }
    const temporaryPassword = generateTemporaryPassword(12);
    const passwordHash = await hashPasswordScrypt(temporaryPassword);
    const result = await store!.createEmployeeAccount({
      fullName: parsed.data.fullName,
      phone: parsed.data.phone,
      employeeRole: parsed.data.employeeRole,
      department: parsed.data.department,
      employeeId: parsed.data.employeeId,
      username: parsed.data.username,
      passwordHash,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    // One-time credential response — never stored in plaintext or returned by list endpoints
    res.status(201).json({
      account: result.data,
      employeeId: result.data!.employeeId || result.data!.userNumber,
      username: result.data!.username,
      temporaryPassword,
      notice: 'Share these credentials securely with the employee. They will be required to change this temporary password on first login.',
    });
  }));

  app.patch('/api/admin/employees/:accountId/status', requireAuth, requirePermission('employees.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = employeeStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid account status payload.' });
      return;
    }
    const result = await store!.setEmployeeAccountStatus({
      accountId: String(req.params.accountId),
      active: parsed.data.active,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ account: result.data });
  }));

  app.post('/api/admin/employees/:accountId/reset-password', requireAuth, requirePermission('employees.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const temporaryPassword = generateTemporaryPassword(12);
    const tempPasswordHash = await hashPasswordScrypt(temporaryPassword);
    const result = await store!.resetEmployeePassword({
      accountId: String(req.params.accountId),
      tempPasswordHash,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({
      account: result.data,
      employeeId: result.data!.employeeId || result.data!.userNumber,
      username: result.data!.username,
      temporaryPassword,
      notice: 'Old password and active sessions were invalidated. Share this new temporary password securely.',
    });
  }));

  app.post('/api/admin/employees/:accountId/force-password-change', requireAuth, requirePermission('employees.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const result = await store!.forceEmployeePasswordChange({
      accountId: String(req.params.accountId),
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ account: result.data });
  }));

  // --- ADMIN: IMMUTABLE LIMIT AUDIT LOGS ---
  app.get('/api/admin/limits/audit', requireAuth, requirePermission('audit.read'), asyncHandler(async (req, res) => {
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : undefined;
    const orderId = typeof req.query.orderId === 'string' ? req.query.orderId : undefined;
    const events = await store!.listLimitEvents({ accountId, orderId });
    res.status(200).json({ events });
  }));

  // --- MATRIX-ONLY PACKAGE RULES, MEMBER GROWTH, PURCHASES, REFUNDS, GPG, PREMIUM & LEDGER ---
  const envEnum = z.enum(['production', 'sandbox']);
  const resolveEnv = (val: unknown): 'production' | 'sandbox' =>
    val === 'sandbox' ? 'sandbox' : 'production';

  const calculatorPreviewSchema = z
    .object({
      packageCode: z.enum(['B', 'C', 'F']),
      customBasePricePaise: z.number().int().positive().max(100_000_000_00).optional(),
      customGstPercentBps: z.number().int().min(0).max(10000).optional(),
      customProductAllocationBps: z.number().int().min(0).max(10000).optional(),
      environment: envEnum.optional(),
      treeId: z.string().trim().min(1).max(64).optional(),
    })
    .strict();

  const monthKeySchema = z
    .object({
      monthKey: z.string().regex(/^\d{4}-\d{2}$/, 'monthKey must be YYYY-MM'),
      environment: envEnum.optional(),
    })
    .strict();

  const ensureTreeSchema = z
    .object({
      id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid tree ID'),
      treeName: z.string().trim().min(2).max(120),
      matrixType: z.string().trim().max(32).optional(),
      positionsPerParent: z.number().int().min(1).max(20).optional(),
      maxDepth: z.number().int().min(1).max(20).optional(),
      eligibleCategories: z.array(z.enum(['B', 'C', 'F'])).min(1).optional(),
      environment: envEnum.optional(),
    })
    .strict();

  const matrixRuleConfigSchema = z
    .object({
      environment: envEnum.optional(),
      treeId: z.string().trim().min(1).max(64),
      packageCode: z.enum(['B', 'C', 'F']),
      levelRatesBps: z.array(z.number().int().min(0).max(5000)).max(20),
      tdsRateBps: z.number().int().min(0).max(5000),
      approvalStatus: z.enum(['confirmed', 'pending_confirmation']),
    })
    .strict();

  const integratedMemberRegisterSchema = z
    .object({
      environment: envEnum.optional(),
      userNumber: z.string().trim().min(2).max(64).optional(),
      fullName: z.string().trim().min(2).max(120),
      businessName: z.string().trim().max(160).optional(),
      phone: z.string().trim().min(6).max(24),
      email: z.string().trim().email().optional().or(z.literal('')),
      packageCategory: z.enum(['B', 'C', 'F']),
      pricingCategory: z.enum(['cat1', 'cat2', 'cat3']).optional(),
      treeId: z.string().trim().min(1).max(64),
      sponsorAccountId: z.string().trim().max(64).nullable().optional(),
      matrixParentAccountId: z.string().trim().max(64).nullable().optional(),
      positionIndex: z.number().int().min(1).max(20).optional(),
      approvedLimitAmount: z.number().min(0).max(100_000_000).optional(),
      paymentVerified: z.boolean().optional(),
      paymentReference: z.string().trim().max(128).optional(),
      purchaseIdempotencyKey: z.string().trim().max(192).optional(),
      eligibleBvPaise: z.number().int().min(0).max(100_000_000_00).optional(),
      monthKey: z.string().regex(/^\d{4}-\d{2}$/).optional(),
    })
    .strict();

  const batchMemberRowSchema = z
    .object({
      rowNumber: z.number().int().min(1).max(100000),
      userNumber: z.string().trim().min(2).max(64).optional(),
      fullName: z.string().trim().min(2).max(120),
      businessName: z.string().trim().max(160).optional(),
      phone: z.string().trim().min(6).max(24),
      email: z.string().trim().email().optional().or(z.literal('')),
      packageCategory: z.enum(['B', 'C', 'F']),
      sponsorRef: z.string().trim().max(64).nullable().optional(),
      matrixParentRef: z.string().trim().max(64).nullable().optional(),
      positionIndex: z.number().int().min(1).max(20).optional(),
      approvedLimitAmount: z.number().min(0).max(100_000_000).optional(),
      paymentVerified: z.boolean().optional(),
      paymentReference: z.string().trim().max(128).optional(),
      eligibleBvPaise: z.number().int().min(0).max(100_000_000_00).optional(),
    })
    .strict();

  const batchMemberSchema = z
    .object({
      batchCode: z.string().trim().min(2).max(64).regex(/^[a-zA-Z0-9._-]+$/, 'Invalid batchCode'),
      environment: envEnum.optional(),
      treeId: z.string().trim().min(1).max(64),
      dryRun: z.boolean(),
      monthKey: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      members: z.array(batchMemberRowSchema).min(1).max(100),
    })
    .strict();

  const postPurchaseSchema = z
    .object({
      environment: envEnum.optional(),
      accountId: z.string().trim().min(1).max(64),
      treeId: z.string().trim().min(1).max(64),
      packageCode: z.enum(['B', 'C', 'F']),
      idempotencyKey: z.string().trim().min(4).max(192),
      paymentVerified: z.boolean(),
      paymentReference: z.string().trim().max(128).optional(),
      eligibleBvPaise: z.number().int().min(0).max(100_000_000_00).optional(),
      monthKey: z.string().regex(/^\d{4}-\d{2}$/).optional(),
    })
    .strict();

  const refundSchema = z
    .object({
      environment: envEnum.optional(),
      reason: z.string().trim().min(3).max(500),
    })
    .strict();

  const backupSchema = z
    .object({
      environment: envEnum.optional(),
      reason: z.string().trim().min(3).max(300),
    })
    .strict();

  app.get('/api/admin/packages/rules', requireAuth, requirePermission('rules.read'), asyncHandler(async (_req, res) => {
    const authoritative = options.pgPool
      ? await getEffectivePackageRules(options.pgPool)
      : { source: 'approved_default' as const, packages: APPROVED_PACKAGE_DEFAULTS };
    res.status(200).json({
      activeNetworkPlan: 'matrix',
      binaryPlanStatus: 'retired_read_only',
      source: authoritative.source,
      approvedPackages: authoritative.packages,
      packages: CONFIRMED_PACKAGE_SPECS,
      gpgTargets: {
        teamTargetPaise: CONFIRMED_TEAM_GPG_TARGET_PAISE,
        personalTargetPaise: CONFIRMED_PERSONAL_GPG_TARGET_PAISE,
        ruleMode: 'OR',
      },
      premiumRule: {
        requiredDirectPackageC: PREMIUM_DIRECT_C_REQUIRED,
        startingBvRateBps: PREMIUM_STARTING_BV_RATE_BPS,
        gpgAddsExtraFivePercent: false,
      },
      pendingConfirmations: DEFAULT_GPG_POLICY,
    });
  }));

  const savePackageRuleSchema = z.object({
    packageCode: z.enum(['C', 'B', 'F']),
    basePricePaise: z.number().int().positive(),
    gstPercentBps: z.number().int().min(0).max(2800),
    purchaseLimitPaise: z.number().int().nonnegative(),
    effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    matrixEligible: z.boolean().optional(),
    commissionLockedUntilPremium: z.boolean().optional(),
    changeNotes: z.string().trim().max(500).optional(),
  }).strict();

  // P006: Authoritative Admin-only append-only package rule persistence (new customers only).
  app.put('/api/admin/packages/rules', requireAuth, requirePermission('rules.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is required to save authoritative package rules.' });
      return;
    }
    const parsed = savePackageRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid package rule payload.' });
      return;
    }
    const saved = await savePackageRuleVersion(options.pgPool, {
      ...parsed.data,
      actorId: req.auth!.account.id,
    });
    res.status(201).json({
      ...saved,
      appliesTo: 'new_customers_only',
      existingCustomerLimitsOverwritten: false,
    });
  }));

  const activateCustomerSchema = z.object({
    environment: envEnum.optional(),
    paymentReference: z.string().trim().min(4).max(128),
    paidAmountPaise: z.number().int().positive(),
    gstAmountPaise: z.number().int().nonnegative().optional().nullable(),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    sponsorAccountId: z.string().trim().min(1).max(128).optional().nullable(),
    treeId: z.string().trim().min(1).max(128).optional().nullable(),
    parentAccountId: z.string().trim().min(1).max(128).optional().nullable(),
  }).strict();

  // Task 1 / P008: Strict transactional customer activation (payment+GST -> entitlement -> allocation -> placement -> BV).
  app.post('/api/admin/customers/:accountId/activate', requireAuth, requirePermission('customers.payment_verify'), asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is required for customer activation.' });
      return;
    }
    const parsed = activateCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid activation payload.' });
      return;
    }
    const result = await activateCustomerTransactionally(options.pgPool, {
      accountId: String(req.params.accountId),
      environment: resolveEnv(parsed.data.environment),
      paymentReference: parsed.data.paymentReference,
      paidAmountPaise: parsed.data.paidAmountPaise,
      gstAmountPaise: parsed.data.gstAmountPaise ?? null,
      monthKey: parsed.data.monthKey,
      sponsorAccountId: parsed.data.sponsorAccountId ?? null,
      treeId: parsed.data.treeId ?? null,
      parentAccountId: parsed.data.parentAccountId ?? null,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json(result.data);
  }));

  // Task 3 / P013: Append-only Member & Admin Wallet, Income, Withdrawal & Settlement APIs.
  const withdrawalRequestSchema = z.object({
    environment: envEnum.optional(),
    amountPaise: z.number().int().positive(),
    paymentMethod: z.enum(['bank_transfer', 'upi', 'neft', 'rtgs', 'imps']),
    idempotencyKey: z.string().trim().min(4).max(128),
    notes: z.string().trim().max(500).optional().nullable(),
  }).strict();

  const withdrawalReviewSchema = z.object({
    decision: z.enum(['approve', 'reject']),
    notes: z.string().trim().max(500).optional().nullable(),
  }).strict();

  app.get('/api/wallet/me', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const summary = await getMemberWalletSummary(options.pgPool, environment, req.auth!.account.id);
    res.status(200).json({ wallet: summary });
  }));

  app.get('/api/wallet/me/transactions', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const transactions = await getWalletTransactions(options.pgPool, environment, req.auth!.account.id, Number(req.query.limit || 100));
    res.status(200).json({ transactions });
  }));

  app.get('/api/wallet/me/pending-income', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const items = await getMemberPendingIncomeRows(options.pgPool, environment, req.auth!.account.id, Number(req.query.limit || 100));
    res.status(200).json({ pendingIncome: items });
  }));

  app.get('/api/wallet/me/approved-income', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const items = await getMemberApprovedIncomeRows(options.pgPool, environment, req.auth!.account.id, Number(req.query.limit || 100));
    res.status(200).json({ approvedIncome: items });
  }));

  app.post('/api/wallet/me/withdrawals', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const parsed = withdrawalRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid withdrawal request.' });
      return;
    }
    const result = await createWithdrawalRequest(options.pgPool, {
      environment: resolveEnv(parsed.data.environment),
      accountId: req.auth!.account.id,
      amountPaise: parsed.data.amountPaise,
      paymentMethod: parsed.data.paymentMethod,
      idempotencyKey: parsed.data.idempotencyKey,
      notes: parsed.data.notes ?? null,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(result.status).json({ request: result.request, idempotentReplay: result.idempotentReplay });
  }));

  app.get('/api/wallet/me/settlements', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const settlements = await listWithdrawalsAndSettlements(options.pgPool, environment, {
      accountId: req.auth!.account.id,
      limit: Number(req.query.limit || 100),
    });
    res.status(200).json({ settlements });
  }));

  app.get('/api/admin/wallet/:accountId', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const summary = await getMemberWalletSummary(options.pgPool, environment, String(req.params.accountId));
    res.status(200).json({ wallet: summary });
  }));

  app.get('/api/admin/wallet/:accountId/transactions', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const transactions = await getWalletTransactions(options.pgPool, environment, String(req.params.accountId), Number(req.query.limit || 100));
    res.status(200).json({ transactions });
  }));

  app.get('/api/admin/wallet/:accountId/pending-income', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const pendingIncome = await getMemberPendingIncomeRows(options.pgPool, environment, String(req.params.accountId), Number(req.query.limit || 100));
    res.status(200).json({ pendingIncome });
  }));

  app.get('/api/admin/wallet/:accountId/approved-income', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const approvedIncome = await getMemberApprovedIncomeRows(options.pgPool, environment, String(req.params.accountId), Number(req.query.limit || 100));
    res.status(200).json({ approvedIncome });
  }));

  app.get('/api/admin/withdrawals', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : undefined;
    const withdrawals = await listWithdrawalsAndSettlements(options.pgPool, environment, {
      accountId,
      limit: Number(req.query.limit || 100),
    });
    res.status(200).json({ withdrawals });
  }));

  app.post('/api/admin/withdrawals/:requestId/review', requireAuth, requirePermission('income.approve'), asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const parsed = withdrawalReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid review payload.' });
      return;
    }
    const result = await reviewWithdrawalRequest(options.pgPool, {
      requestId: String(req.params.requestId),
      decision: parsed.data.decision,
      actorId: req.auth!.account.id,
      notes: parsed.data.notes ?? null,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ decision: result.decision, payoutExecuted: false });
  }));

  app.get('/api/admin/settlements', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : undefined;
    const settlements = await listWithdrawalsAndSettlements(options.pgPool, environment, {
      accountId,
      limit: Number(req.query.limit || 100),
    });
    res.status(200).json({ settlements });
  }));

  // Task 3 / P017: Unified PostgreSQL-backed 16-column Gross-to-Net Income CSV export (INR / GST).
  app.get('/api/admin/reports/income-export.csv', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const monthKey = typeof req.query.monthKey === 'string' && /^\d{4}-\d{2}$/.test(req.query.monthKey)
      ? req.query.monthKey
      : undefined;
    const exported = await buildIncomeExportCsv(options.pgPool, environment, monthKey);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="eleva-income-${environment}${monthKey ? `-${monthKey}` : ''}.csv"`);
    res.setHeader('X-Export-Row-Count', String(exported.rowCount));
    res.setHeader('X-Export-Schema-Status', exported.schemaStatus);
    res.status(200).send(exported.csv);
  }));

  // =========================================================================
  // OWNER-APPROVED INCOME, SUPER ADMIN L6 CONTROL, TOKENS & READ ROUTES
  // =========================================================================

  app.get('/api/admin/income/l6-setting', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const state = await getL6ControlSetting(options.pgPool, environment);
    res.status(200).json({ l6Control: state });
  }));

  const l6ToggleSchema = z.object({
    environment: z.enum(['production', 'sandbox']).default('production'),
    enabled: z.boolean(),
    reason: z.string().trim().min(5).max(500),
  }).strict();

  app.put('/api/admin/income/l6-setting', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const effectiveRole = resolveEffectiveAdminRole(req.auth!.account);
    if (effectiveRole !== 'super_admin') {
      res.status(403).json({
        code: 'SUPER_ADMIN_REQUIRED',
        error: 'Only a Super Admin can enable or disable Level 6 (6%) income.',
      });
      return;
    }
    const parsed = l6ToggleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid L6 toggle payload.' });
      return;
    }
    const result = await setL6ControlSetting(options.pgPool, {
      environment: parsed.data.environment,
      enabled: parsed.data.enabled,
      actorId: req.auth!.account.id,
      actorRole: effectiveRole,
      reason: parsed.data.reason,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ l6Control: result.data });
  }));

  app.get('/api/admin/income/feasibility', requireAuth, requirePermission('income.read'), asyncHandler(async (_req, res) => {
    res.status(200).json({
      feasibility: calculateAuthoritativeFeasibilityReport(),
      realPayoutsEnabled: CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled,
      ownerApproved: CURRENT_APPROVAL_GATE_STATE.ownerApproved,
    });
  }));

  const postPurchaseIncomeSchema = z.object({
    environment: z.enum(['production', 'sandbox']).default('production'),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    sourceAllocationId: z.string().min(1).max(128),
    buyerAccountId: z.string().min(1).max(128),
    packageCode: z.enum(['F', 'B', 'C']),
    bvAmountPaise: z.number().int().positive().optional(),
    sponsorAccountId: z.string().min(1).max(128).nullable().optional(),
    sponsorGpgActive: z.boolean().optional(),
    uplineChain: z.array(z.object({
      level: z.number().int().min(1).max(12),
      accountId: z.string().min(1).max(128),
      gpgActive: z.boolean(),
      packageCode: z.enum(['F', 'B', 'C']).optional(),
    })).default([]),
    treeId: z.string().min(1).max(128).nullable().optional(),
    idempotencyKey: z.string().min(4).max(180).optional(),
    transactionAtIso: z.string().datetime({ offset: true }).optional().nullable(),
  }).strict();

  app.post('/api/admin/income/post-purchase', requireAuth, requirePermission('income.calculate'), asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const parsed = postPurchaseIncomeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid income payload.' });
      return;
    }
    const data = await calculateAndPostPurchaseIncome(options.pgPool, {
      ...parsed.data,
      actorId: req.auth!.account.id,
    });
    res.status(data.idempotentReplay ? 200 : 201).json(data);
  }));

  const l5TeamBizSchema = z.object({
    environment: z.enum(['production', 'sandbox']).default('production'),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    members: z.array(z.object({
      accountId: z.string().min(1).max(128),
      isEligibleL5: z.boolean(),
      ownQualifyingTeamBvPaise: z.number().int().nonnegative(),
      gpgActive: z.boolean(),
      bvSourceIds: z.array(z.string().min(1).max(128)).max(500).optional(),
    })).min(1).max(500),
  }).strict();

  app.post('/api/admin/income/l5-team-business/run', requireAuth, requirePermission('income.calculate'), asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const parsed = l5TeamBizSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid L5 Team Business payload.' });
      return;
    }
    const result = await postL5TeamBusinessIncome(options.pgPool, {
      ...parsed.data,
      actorId: req.auth!.account.id,
    });
    res.status(200).json(result);
  }));

  const upgradeDeltaSchema = z.object({
    environment: z.enum(['production', 'sandbox']).default('production'),
    accountId: z.string().min(1).max(128),
    fromPackage: z.enum(['F', 'B', 'C']),
    toPackage: z.enum(['F', 'B', 'C']),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    paymentReference: z.string().trim().min(4).max(128),
  }).strict();

  app.post('/api/admin/income/upgrade', requireAuth, requirePermission('income.calculate'), asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const parsed = upgradeDeltaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid upgrade payload.' });
      return;
    }
    const result = await postPackageUpgradeDelta(options.pgPool, {
      ...parsed.data,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(result.status).json(result.data);
  }));

  const gpgRenewalSchema = z.object({
    environment: z.enum(['production', 'sandbox']).default('production'),
    accountId: z.string().min(1).max(128),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    renewalType: z.enum(['personal', 'team']),
    amountPaise: z.number().int().positive().optional(),
    paymentReference: z.string().trim().min(4).max(128),
    asOfDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    renewedAfterGrace: z.boolean().optional(),
  }).strict();

  app.post('/api/admin/gpg/renewals', requireAuth, requirePermission('income.calculate'), asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const parsed = gpgRenewalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid GPG renewal payload.' });
      return;
    }
    const result = await recordGpgRenewalAndSync(options.pgPool, {
      ...parsed.data,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(result.status).json(result.data);
  }));

  app.get('/api/wallet/me/tokens', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const ledger = await getMemberTokenLedger(options.pgPool, {
      environment,
      accountId: req.auth!.account.id,
    });
    res.status(200).json(ledger);
  }));

  app.get('/api/admin/wallet/:accountId/tokens', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const ledger = await getMemberTokenLedger(options.pgPool, {
      environment,
      accountId: String(req.params.accountId),
    });
    res.status(200).json(ledger);
  }));

  const tokenCreditSchema = z.object({
    environment: z.enum(['production', 'sandbox']).default('production'),
    accountId: z.string().min(1).max(128),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    amountPaise: z.number().int().refine((v) => v !== 0, 'Amount must be non-zero'),
    category: z.enum(['direct', 'level', 'l5_team_business', 'rank', 'gpg', 'adjustment']),
    sourceRef: z.string().trim().min(2).max(128),
    calculationBatchId: z.string().min(1).max(128).nullable().optional(),
    reason: z.string().trim().min(3).max(400),
  }).strict();

  app.post('/api/admin/tokens/credit-approved', requireAuth, requirePermission('income.approve'), asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const parsed = tokenCreditSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid token credit payload.' });
      return;
    }
    const result = await creditApprovedIncomeTokens(options.pgPool, {
      ...parsed.data,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(result.status).json(result.data);
  }));

  app.post('/api/admin/income/reconcile', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.body?.environment ?? req.query.environment);
    const monthKey = typeof req.body?.monthKey === 'string' && /^\d{4}-\d{2}$/.test(req.body.monthKey)
      ? req.body.monthKey
      : undefined;
    const report = await reconcileEnvironmentLedgers(options.pgPool, environment, monthKey);
    res.status(200).json(report);
  }));

  const gpgPostIncomeSchema = z.object({
    environment: z.enum(['production', 'sandbox']).default('production'),
    accountId: z.string().min(1).max(128),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    renewalType: z.enum(['personal', 'team']),
    asOfDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    paymentReference: z.string().trim().min(4).max(128),
  }).strict();

  app.post('/api/admin/gpg/post-income', requireAuth, requirePermission('income.calculate'), asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const parsed = gpgPostIncomeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid GPG income payload.' });
      return;
    }
    const result = await postGpgMemberIncome(options.pgPool, {
      ...parsed.data,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(result.status).json(result.data);
  }));

  app.get('/api/wallet/me/full-statement', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const statement = await getIndividualFullPayoutStatement(options.pgPool, environment, req.auth!.account.id);
    res.status(200).json({ statement });
  }));

  app.get('/api/admin/income/member-statement/:accountId', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const statement = await getIndividualFullPayoutStatement(options.pgPool, environment, String(req.params.accountId));
    res.status(200).json({ statement });
  }));

  app.get('/api/admin/income/company-reconciliation', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const monthKey = typeof req.query.monthKey === 'string' && /^\d{4}-\d{2}$/.test(req.query.monthKey)
      ? req.query.monthKey
      : undefined;
    const reconciliation = await getCompanyConsolidatedReconciliation(options.pgPool, environment, monthKey);
    res.status(200).json({ reconciliation });
  }));

  const reverseLedgerSchema = z.object({
    environment: z.enum(['production', 'sandbox']).default('production'),
    ledger: z.enum(['bv_ledger', 'token_balance_ledger', 'commission_ledger_entries']),
    originalId: z.string().min(2).max(128),
    reason: z.string().trim().min(5).max(400),
  }).strict();

  app.post('/api/admin/income/reverse', requireAuth, requirePermission('income.approve'), asyncHandler(async (req: AuthedRequest, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const parsed = reverseLedgerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid reversal payload.' });
      return;
    }
    const result = await reverseLedgerEntryAppendOnly(options.pgPool, {
      ...parsed.data,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: 'REVERSAL_NOT_FOUND', error: result.error });
      return;
    }
    res.status(200).json(result.data);
  }));

  const taxValidateSchema = z.object({
    gstPackageBps: z.object({
      F: z.number().int().min(0).max(2800),
      B: z.number().int().min(0).max(2800),
      C: z.number().int().min(0).max(2800),
    }),
    tdsRateBps: z.number().int().min(0).max(3000),
    tdsSection: z.string().trim().max(64).nullable(),
    gpgTdsApplicable: z.boolean().nullable(),
    effectiveDateIso: z.string().trim().max(16).nullable(),
    verifiedByOwner: z.boolean(),
    caSignOffReference: z.string().trim().max(128).nullable(),
  }).strict();

  app.post('/api/admin/tax-config/validate', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const parsed = taxValidateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid tax config payload.' });
      return;
    }
    const validation = validateVerifiedTaxConfig(parsed.data);
    res.status(200).json({
      validation,
      activationBlocked: !validation.canActivate || !CURRENT_APPROVAL_GATE_STATE.ownerApproved,
      ownerApproved: CURRENT_APPROVAL_GATE_STATE.ownerApproved,
      realPayoutsEnabled: CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled,
    });
  }));

  // PostgreSQL-backed read endpoints fixing split-brain 404s for categories & admin orders
  app.get('/api/categories', requireAuth, asyncHandler(async (_req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const result = await options.pgPool.query(
      `SELECT id, name, slug, description, parent_id, is_active, sort_order, created_at, updated_at
       FROM categories
       ORDER BY sort_order ASC, name ASC`
    );
    res.status(200).json({ categories: result.rows, source: 'postgresql' });
  }));

  app.get('/api/admin/orders', requireAuth, requirePermission('orders.read'), asyncHandler(async (req, res) => {
    if (!options.pgPool) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const statusFilter = typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : null;
    const params: unknown[] = [];
    let where = '';
    if (statusFilter) {
      params.push(statusFilter);
      where = `WHERE o.status = $1`;
    }
    const result = await options.pgPool.query(
      `SELECT o.id, o.order_number, o.account_id, o.package_category, o.pricing_category,
              o.status, o.subtotal_amount, o.gst_amount, o.grand_total_amount,
              o.reserved_amount, o.dispatched_amount, o.reserved_quantity, o.dispatched_quantity,
              o.shipping_address, o.contact_phone, o.created_at, o.dispatched_at,
              a.user_number, a.full_name, a.business_name
       FROM central_orders o
       LEFT JOIN accounts a ON a.id = o.account_id
       ${where}
       ORDER BY o.created_at DESC
       LIMIT 200`,
      params
    );
    res.status(200).json({ orders: result.rows, source: 'postgresql' });
  }));

  // ---------------------------------------------------------------------------
  // REAL MEMBER BANK PAYOUT SYSTEM (Phases 1–6)
  // ---------------------------------------------------------------------------
  const getPayoutSvc = () =>
    options.realPayoutService ??
    (options.pgPool
      ? new RealPayoutService(options.pgPool, { providerAdapter: createCashfreeAdapterFromEnv() })
      : null);

  const bankUpsertSchema = z.object({
    accountHolderName: z.string().trim().min(2).max(120),
    bankName: z.string().trim().min(2).max(120),
    ifscCode: z.string().trim().regex(/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/, 'Invalid Indian IFSC code.'),
    accountNumber: z.string().trim().regex(/^\d{9,18}$/, 'Account number must be 9–18 digits.'),
    pan: z.string().trim().regex(/^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/, 'Invalid Indian PAN format.').optional().nullable(),
  }).strict();

  const bankVerifySchema = z.object({
    verificationStatus: z.enum(['verified', 'rejected']),
    verificationReference: z.string().trim().min(4).max(128),
    kycStatus: z.enum(['verified', 'rejected', 'pending']),
    kycReference: z.string().trim().max(128).optional().nullable(),
  }).strict();

  const emergencyStopSchema = z.object({
    enabled: z.boolean(),
    reason: z.string().trim().min(4).max(300),
  }).strict();

  const reconcileSchema = z.object({
    environment: envEnum.optional(),
    settlementReportRows: z.array(z.object({
      providerTxnId: z.string().trim().min(1).max(128),
      settledAmountPaise: z.number().int().nonnegative(),
      status: z.string().trim().min(1).max(40),
    }).strict()).max(1000).optional(),
  }).strict();

  app.get('/api/wallet/me/payable-breakdown', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const breakdown = await svc.calculateAuthoritativeMemberPayable(resolveEnv(req.query.environment), req.auth!.account.id);
    res.status(200).json({ payable: breakdown });
  }));

  app.get('/api/wallet/me/payout-statement.csv', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const environment = resolveEnv(req.query.environment);
    try {
      const exported = await svc.buildMemberPayoutStatementCsv({ environment, accountId: req.auth!.account.id });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="eleva-payout-statement-${req.auth!.account.id}-${environment}.csv"`);
      res.setHeader('X-Export-Row-Count', String(exported.rowCount));
      res.status(200).send(exported.csv);
    } catch (err: any) {
      if (err?.code === '42P01') {
        res.status(503).json({ code: 'MIGRATION_0016_PENDING', error: 'Payout tables are not yet migrated on this database.' });
        return;
      }
      throw err;
    }
  }));

  app.get('/api/admin/wallet/:accountId/payable-breakdown', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const breakdown = await svc.calculateAuthoritativeMemberPayable(resolveEnv(req.query.environment), String(req.params.accountId));
    res.status(200).json({ payable: breakdown });
  }));

  app.get('/api/admin/wallet/:accountId/payout-statement.csv', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const environment = resolveEnv(req.query.environment);
    const accountId = String(req.params.accountId);
    try {
      const exported = await svc.buildMemberPayoutStatementCsv({ environment, accountId });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="eleva-payout-statement-${accountId}-${environment}.csv"`);
      res.setHeader('X-Export-Row-Count', String(exported.rowCount));
      res.status(200).send(exported.csv);
    } catch (err: any) {
      if (err?.code === '42P01') {
        res.status(503).json({ code: 'MIGRATION_0016_PENDING', error: 'Payout tables are not yet migrated on this database.' });
        return;
      }
      throw err;
    }
  }));

  app.get('/api/bank-account/me', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const bankAccount = await svc.getMemberBankAccountMasked(req.auth!.account.id);
    res.status(200).json({ bankAccount });
  }));

  app.put('/api/bank-account/me', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const parsed = bankUpsertSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid bank details.' }); return; }
    try {
      const result = await svc.upsertMemberBankAccount({
        accountId: req.auth!.account.id,
        ...parsed.data,
        pan: parsed.data.pan ?? null,
        actorId: req.auth!.account.id,
        actorRole: req.auth!.account.role === 'admin' ? 'admin' : 'customer',
      });
      if (!result.ok) { res.status(result.status).json({ code: result.code, error: result.error }); return; }
      res.status(result.status).json({ bankAccount: result.bankAccount });
    } catch (err: any) {
      if (String(err?.message || '').includes('BANK_ENCRYPTION_KEY')) {
        res.status(503).json({ code: 'ENCRYPTION_NOT_CONFIGURED', error: 'Bank encryption key is not configured on the server.' });
        return;
      }
      throw err;
    }
  }));

  app.get('/api/admin/bank-accounts/:accountId', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const bankAccount = await svc.getMemberBankAccountMasked(String(req.params.accountId));
    res.status(200).json({ bankAccount });
  }));

  app.post('/api/admin/bank-accounts/:accountId/verify', requireAuth, requirePermission('customers.payment_verify'), asyncHandler(async (req: AuthedRequest, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const parsed = bankVerifySchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid verification payload.' }); return; }
    const result = await svc.verifyMemberBankAccount({
      accountId: String(req.params.accountId),
      ...parsed.data,
      kycReference: parsed.data.kycReference ?? null,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) { res.status(result.status).json({ code: result.code, error: result.error }); return; }
    res.status(200).json({ bankAccount: result.bankAccount });
  }));

  app.get('/api/admin/payouts/provider-status', requireAuth, requirePermission('income.read'), asyncHandler(async (_req, res) => {
    res.status(200).json({
      payoutGate: {
        ownerApproved: Boolean(CURRENT_APPROVAL_GATE_STATE.ownerApproved),
        realPayoutsEnabled: Boolean(CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled),
      },
      provider: getRequiredProviderCredentialsReport(),
    });
  }));

  app.post('/api/admin/payouts/emergency-stop', requireAuth, requirePermission('income.approve'), asyncHandler(async (req: AuthedRequest, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const parsed = emergencyStopSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid emergency stop payload.' }); return; }
    const control = await svc.toggleEmergencyPayoutStop({ ...parsed.data, actorId: req.auth!.account.id });
    res.status(200).json({ control });
  }));

  app.post('/api/admin/payouts/instructions/:withdrawalId', requireAuth, requirePermission('income.calculate'), asyncHandler(async (req: AuthedRequest, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const result = await svc.submitPayoutInstruction({
      withdrawalRequestId: String(req.params.withdrawalId),
      makerId: req.auth!.account.id,
    });
    if (!result.ok) { res.status(result.status).json({ code: result.code, error: result.error }); return; }
    res.status(result.status).json({ instruction: result.instruction });
  }));

  app.post('/api/admin/payouts/instructions/:instructionId/approve', requireAuth, requirePermission('income.approve'), asyncHandler(async (req: AuthedRequest, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const result = await svc.approvePayoutInstructionChecker({
      instructionId: String(req.params.instructionId),
      checkerId: req.auth!.account.id,
    });
    if (!result.ok) { res.status(result.status).json({ code: result.code, error: result.error }); return; }
    res.status(result.status).json({ instruction: result.instruction });
  }));

  app.post('/api/admin/payouts/instructions/:instructionId/dispatch', requireAuth, requirePermission('income.pay'), asyncHandler(async (req: AuthedRequest, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const result = await svc.dispatchPayoutToProvider({
      instructionId: String(req.params.instructionId),
      actorId: req.auth!.account.id,
    });
    if (!result.ok) { res.status(result.status).json({ code: result.code, error: result.error }); return; }
    res.status(result.status).json(result);
  }));

  app.post('/api/admin/payouts/reconcile', requireAuth, requirePermission('income.read'), asyncHandler(async (req: AuthedRequest, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const parsed = reconcileSchema.safeParse(req.body || {});
    if (!parsed.success) { res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid reconciliation payload.' }); return; }
    const report = await svc.reconcilePayoutLifecycle({
      environment: resolveEnv(parsed.data.environment),
      actorId: req.auth!.account.id,
      settlementReportRows: parsed.data.settlementReportRows,
    });
    res.status(200).json(report);
  }));

  app.get('/api/admin/payouts/readiness', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const report = await svc.getProductionReadinessReport(resolveEnv(req.query.environment));
    res.status(200).json(report);
  }));

  app.get('/api/admin/bank-accounts', requireAuth, requirePermission('income.read'), asyncHandler(async (_req, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    try {
      const bankAccounts = await svc.listMemberBankAccountsMasked();
      res.status(200).json({ bankAccounts });
    } catch (err: any) {
      if (err?.code === '42P01') {
        res.status(503).json({ code: 'MIGRATION_0016_PENDING', error: 'Migration 0016 has not been applied to this database yet.' });
        return;
      }
      throw err;
    }
  }));

  app.get('/api/admin/payouts/withdrawals', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    try {
      const withdrawals = await svc.listWithdrawalRequests(resolveEnv(req.query.environment));
      res.status(200).json({ withdrawals });
    } catch (err: any) {
      if (err?.code === '42P01') {
        res.status(503).json({ code: 'MIGRATION_0016_PENDING', error: 'Migration 0016 has not been applied to this database yet.' });
        return;
      }
      throw err;
    }
  }));

  app.get('/api/admin/payouts/instructions', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    try {
      const instructions = await svc.listPayoutInstructions(resolveEnv(req.query.environment));
      res.status(200).json({ instructions });
    } catch (err: any) {
      if (err?.code === '42P01') {
        res.status(503).json({ code: 'MIGRATION_0016_PENDING', error: 'Migration 0016 has not been applied to this database yet.' });
        return;
      }
      throw err;
    }
  }));

  app.get('/api/admin/payouts/daily-report', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const dateParam = typeof req.query.date === 'string' ? req.query.date.trim() : undefined;
    try {
      const report = await svc.getDailyPayoutReport({
        environment: resolveEnv(req.query.environment),
        dateIso: dateParam,
      });
      res.status(200).json(report);
    } catch (err: any) {
      if (err?.code === '42P01') {
        res.status(503).json({ code: 'MIGRATION_0016_PENDING', error: 'Migration 0016 has not been applied to this database yet.' });
        return;
      }
      throw err;
    }
  }));

  app.get('/api/admin/payouts/daily-report.csv', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const environment = resolveEnv(req.query.environment);
    const dateParam = typeof req.query.date === 'string' ? req.query.date.trim() : undefined;
    try {
      const exported = await svc.buildDailyPayoutReportCsv({ environment, dateIso: dateParam });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="eleva-daily-payout-${environment}-${exported.dateKey}.csv"`);
      res.setHeader('X-Export-Row-Count', String(exported.rowCount));
      res.status(200).send(exported.csv);
    } catch (err: any) {
      if (err?.code === '42P01') {
        res.status(503).json({ code: 'MIGRATION_0016_PENDING', error: 'Migration 0016 has not been applied to this database yet.' });
        return;
      }
      throw err;
    }
  }));

  // Signed server-to-server provider webhook (raw-body HMAC-SHA256 verified, idempotent)
  app.post('/api/webhooks/payout/:provider', asyncHandler(async (req, res) => {
    const svc = getPayoutSvc();
    if (!svc) { res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' }); return; }
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody ?? JSON.stringify(req.body || {});
    const signatureHeader = String(
      req.headers['x-webhook-signature'] ||
        req.headers['x-payout-signature'] ||
        req.headers['x-razorpay-signature'] ||
        ''
    );
    const timestampHeader = req.headers['x-webhook-timestamp']
      ? String(req.headers['x-webhook-timestamp'])
      : req.headers['x-payout-timestamp']
        ? String(req.headers['x-payout-timestamp'])
        : undefined;
    const result = await svc.processProviderWebhook({
      providerName: String(req.params.provider || '').slice(0, 64),
      rawBody,
      signatureHeader,
      timestampHeader,
    });
    if (!result.ok) { res.status(result.status).json({ code: result.code, error: result.error }); return; }
    res.status(result.status).json(result);
  }));

  app.post('/api/admin/calculator/preview', requireAuth, requirePermission('income.calculate'), asyncHandler(async (req, res) => {
    const parsed = calculatorPreviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid calculator request.' });
      return;
    }
    const environment = resolveEnv(parsed.data.environment);
    const treeId = parsed.data.treeId || 'main';
    const split = calculatePackagePurchaseSplit({
      packageCode: parsed.data.packageCode,
      customBasePricePaise: parsed.data.customBasePricePaise,
      customGstPercentBps: parsed.data.customGstPercentBps,
      customProductAllocationBps: parsed.data.customProductAllocationBps,
    });
    const ruleConfig = await store!.getMatrixLevelRuleConfig({
      environment,
      treeId,
      packageCode: parsed.data.packageCode,
    });
    res.status(200).json({
      source: store!.backendKind === 'postgres' ? 'postgres_live' : 'server_store',
      environment,
      treeId,
      split,
      matrixRuleConfig: ruleConfig,
      missingApprovedMatrixRates:
        !ruleConfig || ruleConfig.approvalStatus !== 'confirmed' || ruleConfig.levelRatesBps.length === 0,
      policy: DEFAULT_GPG_POLICY,
    });
  }));

  app.get('/api/admin/matrix/trees', requireAuth, requirePermission('matrix.read'), asyncHandler(async (req, res) => {
    const environment = resolveEnv(req.query.environment);
    const trees = await store!.listMatrixTrees(environment);
    res.status(200).json({ environment, trees });
  }));

  app.post('/api/admin/matrix/trees', requireAuth, requirePermission('matrix.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = ensureTreeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid tree configuration.' });
      return;
    }
    const result = await store!.ensureMatrixTree({
      id: parsed.data.id,
      treeName: parsed.data.treeName,
      matrixType: parsed.data.matrixType,
      positionsPerParent: parsed.data.positionsPerParent,
      maxDepth: parsed.data.maxDepth,
      eligibleCategories: parsed.data.eligibleCategories,
      environment: resolveEnv(parsed.data.environment),
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(result.status).json({ tree: result.data });
  }));

  app.get('/api/admin/matrix/integrity', requireAuth, requirePermission('matrix.read'), asyncHandler(async (req, res) => {
    const environment = resolveEnv(req.query.environment);
    const treeId = typeof req.query.treeId === 'string' && req.query.treeId.trim() ? req.query.treeId.trim() : 'main';
    const result = await store!.getMatrixIntegrityReport(treeId, environment);
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ report: result.data });
  }));

  app.put('/api/admin/matrix/rules', requireAuth, requirePermission('rules.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = matrixRuleConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid Matrix rule config.' });
      return;
    }
    const result = await store!.saveMatrixLevelRuleConfig({
      environment: resolveEnv(parsed.data.environment),
      treeId: parsed.data.treeId,
      packageCode: parsed.data.packageCode,
      levelRatesBps: parsed.data.levelRatesBps,
      tdsRateBps: parsed.data.tdsRateBps,
      approvalStatus: parsed.data.approvalStatus,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ ruleConfig: result.data });
  }));

  app.post('/api/admin/members/register-integrated', requireAuth, requirePermission('customers.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = integratedMemberRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid member registration payload.' });
      return;
    }
    const result = await store!.registerMemberWithPlacement({
      environment: resolveEnv(parsed.data.environment),
      userNumber: parsed.data.userNumber,
      fullName: parsed.data.fullName,
      businessName: parsed.data.businessName,
      phone: parsed.data.phone,
      email: parsed.data.email || undefined,
      packageCategory: parsed.data.packageCategory,
      pricingCategory: parsed.data.pricingCategory,
      treeId: parsed.data.treeId,
      sponsorAccountId: parsed.data.sponsorAccountId ?? null,
      matrixParentAccountId: parsed.data.matrixParentAccountId ?? null,
      positionIndex: parsed.data.positionIndex,
      approvedLimitAmount: parsed.data.approvedLimitAmount,
      paymentVerified: parsed.data.paymentVerified,
      paymentReference: parsed.data.paymentReference,
      purchaseIdempotencyKey: parsed.data.purchaseIdempotencyKey,
      eligibleBvPaise: parsed.data.eligibleBvPaise,
      monthKey: parsed.data.monthKey,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(result.status).json(result.data);
  }));

  app.post('/api/admin/members/batch', requireAuth, requirePermission('matrix.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = batchMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid batch payload (max 100 members).' });
      return;
    }
    const result = await store!.processMemberBatch({
      batchCode: parsed.data.batchCode,
      environment: resolveEnv(parsed.data.environment),
      treeId: parsed.data.treeId,
      dryRun: parsed.data.dryRun,
      monthKey: parsed.data.monthKey,
      actorId: req.auth!.account.id,
      members: parsed.data.members.map((m) => ({
        ...m,
        email: m.email || undefined,
      })),
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error, job: result.data?.job });
      return;
    }
    res.status(result.status).json(result.data);
  }));

  app.get('/api/admin/members/batch', requireAuth, requirePermission('matrix.read'), asyncHandler(async (req, res) => {
    const environment = resolveEnv(req.query.environment);
    const jobs = await store!.listBatchJobs(environment);
    res.status(200).json({ environment, jobs });
  }));

  app.post('/api/admin/purchases/post', requireAuth, requirePermission('purchases.post'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = postPurchaseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid purchase payload.' });
      return;
    }
    const result = await store!.postVerifiedPaidPurchase({
      environment: resolveEnv(parsed.data.environment),
      accountId: parsed.data.accountId,
      treeId: parsed.data.treeId,
      packageCode: parsed.data.packageCode,
      idempotencyKey: parsed.data.idempotencyKey,
      paymentVerified: parsed.data.paymentVerified,
      paymentReference: parsed.data.paymentReference,
      eligibleBvPaise: parsed.data.eligibleBvPaise,
      monthKey: parsed.data.monthKey,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(result.status).json(result.data);
  }));

  app.get('/api/admin/purchases', requireAuth, requirePermission('purchases.read'), asyncHandler(async (req, res) => {
    const environment = resolveEnv(req.query.environment);
    const accountId = typeof req.query.accountId === 'string' && req.query.accountId.trim() ? req.query.accountId.trim() : undefined;
    const allocations = await store!.listPurchaseAllocations({ environment, accountId });
    res.status(200).json({ environment, allocations });
  }));

  app.post('/api/admin/purchases/:allocationId/refund', requireAuth, requirePermission('purchases.refund'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = refundSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Provide a refund reason.' });
      return;
    }
    const result = await store!.refundPurchaseAllocation({
      allocationId: String(req.params.allocationId),
      environment: resolveEnv(parsed.data.environment),
      reason: parsed.data.reason,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json(result.data);
  }));

  app.get('/api/admin/members/:accountId/income', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const accountId = String(req.params.accountId).trim();
    if (!accountId) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid account ID.' });
      return;
    }
    const monthKey =
      typeof req.query.monthKey === 'string' && /^\d{4}-\d{2}$/.test(req.query.monthKey)
        ? req.query.monthKey
        : new Date().toISOString().slice(0, 7);
    const treeId = typeof req.query.treeId === 'string' && req.query.treeId.trim() ? req.query.treeId.trim() : undefined;
    const environment = resolveEnv(req.query.environment);
    const result = await store!.getMemberIncomeProfile({ accountId, monthKey, treeId, environment });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ profile: result.data });
  }));

  app.get('/api/income/me', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (!req.auth) {
      res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Authentication required.' });
      return;
    }
    const monthKey =
      typeof req.query.monthKey === 'string' && /^\d{4}-\d{2}$/.test(req.query.monthKey)
        ? req.query.monthKey
        : new Date().toISOString().slice(0, 7);
    const result = await store!.getMemberIncomeProfile({
      accountId: req.auth.account.id,
      monthKey,
      environment: 'production', // Customers strictly see Production ledger only
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ profile: result.data });
  }));

  app.post('/api/admin/gpg/evaluate-month', requireAuth, requirePermission('gpg.manage'), asyncHandler(async (req, res) => {
    const parsed = monthKeySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid monthKey.' });
      return;
    }
    const result = await store!.evaluateGpgForMonth({
      monthKey: parsed.data.monthKey,
      environment: resolveEnv(parsed.data.environment),
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ monthKey: parsed.data.monthKey, rows: result.data });
  }));

  app.post('/api/admin/premium/evaluate', requireAuth, requirePermission('matrix.manage'), asyncHandler(async (req, res) => {
    const environment = resolveEnv(req.body?.environment);
    const result = await store!.evaluatePremiumForEnvironment(environment);
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ environment, rows: result.data });
  }));

  app.get('/api/admin/backups/snapshots', requireAuth, requirePermission('backups.manage'), asyncHandler(async (req, res) => {
    const environment = resolveEnv(req.query.environment);
    const snapshots = await store!.listHistoricalBackups(environment);
    res.status(200).json({ environment, snapshots });
  }));

  app.post('/api/admin/backups/snapshot', requireAuth, requirePermission('backups.manage'), asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = backupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Provide a snapshot reason.' });
      return;
    }
    const result = await store!.createHistoricalBackup({
      environment: resolveEnv(parsed.data.environment),
      reason: parsed.data.reason,
      actorId: req.auth!.account.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(201).json({ snapshot: result.data });
  }));

  // Authoritative unified rules & single calculation engine endpoints
  app.get('/api/admin/authoritative/rules', requireAuth, requirePermission('rules.read'), asyncHandler(async (_req, res) => {
    res.status(200).json({
      engine: 'eleva-authoritative-v4-l1-l6-42pct',
      ownerApproved: OWNER_APPROVED,
      realPayoutsEnabled: false,
      configurationApprovalStatus: CONFIGURATION_APPROVAL_STATUS,
      approvalGates: CURRENT_APPROVAL_GATE_STATE,
      ownerAuthorizationAuditLog: OWNER_AUTHORIZATION_AUDIT_LOG,
      matrixDefaults: {
        width: DEFAULT_MATRIX_WIDTH,
        structuralDepth: DEFAULT_MATRIX_STRUCTURAL_DEPTH,
        incomeLevels: DEFAULT_INCOME_LEVELS,
        maxCommissionLevel: MAX_COMMISSION_LEVEL,
        depth: DEFAULT_MATRIX_DEPTH,
      },
      levelRatesBps: APPROVED_LEVEL_RATES_BPS,
      totalLevelRateBps: APPROVED_TOTAL_LEVEL_RATE_BPS,
      commissionBase: 'ORIGINAL_PACKAGE_AMOUNT',
      removedLevels: 'L7, L8 and beyond removed from active calculation',
      reviewOnlyRankBenefits: REVIEW_ONLY_RANK_BENEFITS,
      rankQualificationRules: RANK_QUALIFICATION_RULES,
      categories: AUTHORITATIVE_CATEGORY_RULES,
      ranks: ELEVA_RANK_SPECS,
      gpgDefaults: AUTHORITATIVE_GPG_DEFAULTS,
      tdsDemonstrationBps: DEFAULT_DEMONSTRATION_TDS_BPS,
      notes: {
        levelStructure: 'Owner-approved Level Income on FULL Package BV: L1 5%, L2 10%, L3 8%, L4 7%, L5 7% = 37% active default. L6 6% is DISABLED by default (Super Admin controlled; 43% when enabled). L7/L8 excluded.',
        l5TeamBusiness: 'Each eligible L5 member receives an additional 1% of their OWN qualifying Team BV (separate from L5 7% Level Income; NEVER split equally).',
        packageC: 'Price/BV ₹1,01,000 | Product Entitlement ₹25,250 (25%, separate from cash/token) | Direct ₹17,910 | L1–L5 (37%) ₹37,370. Legacy Rapid ₹20,860 tracked separately.',
        packageB: 'Price/BV ₹35,000 | Product Entitlement ₹8,750 (25%, separate from cash/token) | Direct ₹6,206.44 | L1–L5 (37%) ₹12,950. Legacy Rapid ₹7,000 tracked separately.',
        packageF: 'Price/BV ₹7,000 | Product Entitlement ₹0 | Direct ₹0. Generates eligible upline L1–L5 (₹2,590); F members cannot receive commissions until upgraded to B or C (BV carries forward).',
        rankStructure: 'Pre-Marg 5%, Marg 8%, S. Marg 3%, Pre-Duke 2%, S. Pre-Duke ~2%, Duke 1%, Duke additional 0.5%, Team Business 1% retained for REVIEW ONLY (never auto-added to level pool).',
        gpgRule: 'Personal ₹2,500 (41% = ₹1,025) | Team ₹4,500 (41% = ₹1,845). Non-GPG payable income routes 100% to Company Reserve (no 5pp deduction). Product benefit kept separate from cash & company surplus.',
        seniorRule: 'Each active+present S. Senior receives 2% of original lower-rank income; if S. Senior is inactive, applicable income routes to Company Pool.',
        pendingConfig: 'Real bank payouts DISABLED (realPayoutsEnabled=false). Pool funding formula, Rank/GPG funding sources, Team GPG coverage, TDS, and GST remain PENDING_OWNER_APPROVAL.',
      },
    });
  }));

  app.get('/api/admin/authoritative/reconciliation', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const environment = resolveEnv(req.query.environment);
    const l6State = options.pgPool ? await getL6ControlSetting(options.pgPool, environment) : { enabled: false };
    const f = calculateAuthoritativePackageSplit({ packageCode: 'F', l6Enabled: l6State.enabled });
    const b = calculateAuthoritativePackageSplit({ packageCode: 'B', l6Enabled: l6State.enabled });
    const c = calculateAuthoritativePackageSplit({ packageCode: 'C', l6Enabled: l6State.enabled });
    const hasShortfall = f.fundingStatus === 'SHORTFALL' || b.fundingStatus === 'SHORTFALL' || c.fundingStatus === 'SHORTFALL';
    res.status(200).json({
      engine: 'eleva-authoritative-v5-l1-l5-37pct-opt-l6',
      ownerApproved: OWNER_APPROVED,
      realPayoutsEnabled: CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled,
      configurationApprovalStatus: CONFIGURATION_APPROVAL_STATUS,
      l6Enabled: l6State.enabled,
      totalLevelRateBps: f.levelPoolL1ToL6Bps || (l6State.enabled ? APPROVED_TOTAL_LEVEL_RATE_BPS : 3700),
      hasShortfall,
      liveWholeTeamBonusPayoutAllowed: false,
      packages: { F: f, B: b, C: c },
      feasibility: calculateAuthoritativeFeasibilityReport(),
      reviewOnlyRankBenefits: REVIEW_ONLY_RANK_BENEFITS,
      rankQualificationRules: RANK_QUALIFICATION_RULES,
      dukeExtraExample: calculateDukeExtra({ eligibleTotalTeamBvPaise: 1650000000, enabledForLivePayout: false }),
      wholeTeamBonusExample: calculateWholeTeamBvBonus({
        accountId: 'example',
        monthKey: new Date().toISOString().slice(0, 7),
        wholeTeamBvPaise: 100000000,
        fundingApproved: false,
      }),
    });
  }));

  const upgradePreviewSchema = z.object({
    accountId: z.string().min(1).max(128).default('preview-member'),
    fromPackage: z.enum(['F', 'B', 'C']),
    toPackage: z.enum(['F', 'B', 'C']),
  }).strict();

  app.post('/api/admin/authoritative/upgrade-preview', requireAuth, requirePermission('income.calculate'), asyncHandler(async (req, res) => {
    const parsed = upgradePreviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid upgrade preview request.' });
      return;
    }
    const delta = calculatePackageUpgradeDelta(parsed.data);
    if (!delta.valid) {
      res.status(400).json({ code: 'INVALID_UPGRADE_PATH', error: delta.error || 'Upgrade path not allowed.' });
      return;
    }
    res.status(200).json({ upgrade: delta });
  }));

  const memberIncomeSummarySchema = z.object({
    accountId: z.string().min(1).max(128).default('preview-member'),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    directGrossPaise: z.number().int().min(0).default(0),
    l1Paise: z.number().int().min(0).default(0),
    l2Paise: z.number().int().min(0).default(0),
    l3Paise: z.number().int().min(0).default(0),
    l4Paise: z.number().int().min(0).default(0),
    l5Paise: z.number().int().min(0).default(0),
    wholeTeamBvPaise: z.number().int().min(0).default(0),
    wholeTeamFundingApproved: z.boolean().default(false),
    rebateGrossPaise: z.number().int().min(0).default(0),
    activeGpgType: z.enum(['none', 'personal', 'team']).default('none'),
    gpgPersonalPaidPaise: z.number().int().min(0).default(0),
    gpgTeamPaidPaise: z.number().int().min(0).default(0),
    otherApprovedGrossPaise: z.number().int().min(0).default(0),
    companyReservePaise: z.number().int().min(0).default(0),
  }).strict();

  app.post('/api/admin/authoritative/member-income-summary', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const parsed = memberIncomeSummarySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid income summary request.' });
      return;
    }
    const d = parsed.data;
    const gpg = evaluateAuthoritativeGpg({
      accountId: d.accountId,
      monthKey: d.monthKey,
      activeGpgType: d.activeGpgType,
      personalPaidPaise: d.gpgPersonalPaidPaise,
      teamPaidPaise: d.gpgTeamPaidPaise,
    });
    const summary = calculateApprovedMemberIncomeSummary({
      accountId: d.accountId,
      monthKey: d.monthKey,
      directGrossPaise: d.directGrossPaise,
      levelGrossPaise: { l1: d.l1Paise, l2: d.l2Paise, l3: d.l3Paise, l4: d.l4Paise, l5: d.l5Paise },
      wholeTeamBvPaise: d.wholeTeamBvPaise,
      wholeTeamFundingApproved: d.wholeTeamFundingApproved,
      rebateGrossPaise: d.rebateGrossPaise,
      gpg,
      otherApprovedGrossPaise: d.otherApprovedGrossPaise,
      companyReservePaise: d.companyReservePaise,
    });
    res.status(200).json({ engine: 'eleva-authoritative-paise-v2', gpg, summary });
  }));

  // --- TRANSPARENT 8-STEP CALCULATION STATEMENT (Single Authoritative Engine) ---
  // Surfaces exact reconciliation AND flags every pending owner decision without inventing rules.
  const calculationStatementSchema = z.object({
    purchaseReference: z.string().min(1).max(128),
    accountId: z.string().min(1).max(128),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    packageCode: z.enum(['C', 'B', 'F']),
    isDirectPartnerPurchase: z.boolean().default(false),
    enableOptionalL6: z.boolean().default(false),
    activeGpgType: z.enum(['none', 'personal', 'team']).default('none'),
    gpgPersonalPaidPaise: z.number().int().min(0).default(0),
    gpgTeamPaidPaise: z.number().int().min(0).default(0),
    applyTdsToGpgBalance: z.boolean().optional(),
    customGstBps: z.number().int().min(0).max(5000).optional(),
    approvedShortfallCoveragePaise: z.number().int().min(0).default(0),
  }).strict();

  app.post('/api/admin/authoritative/calculation-statement', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const parsed = calculationStatementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid calculation statement request.' });
      return;
    }
    const d = parsed.data;
    const split = calculateAuthoritativePackageSplit({
      packageCode: d.packageCode,
      customGstBps: d.customGstBps,
    });
    const gpg = evaluateAuthoritativeGpg({
      accountId: d.accountId,
      monthKey: d.monthKey,
      activeGpgType: d.activeGpgType,
      personalPaidPaise: d.gpgPersonalPaidPaise,
      teamPaidPaise: d.gpgTeamPaidPaise,
      gpgTdsBps: d.applyTdsToGpgBalance ? DEFAULT_DEMONSTRATION_TDS_BPS.gpg : 0,
    });

    // Direct Income is paid strictly to the qualifying sponsor and is NEVER diverted entirely to Reserve on inactive GPG.
    const directIncomePaise =
      split.commissionEligible && d.isDirectPartnerPurchase ? split.directUplinePaise : 0;
    const directPayablePaise = directIncomePaise;
    const directReservePaise = 0;

    // L1–L6 ONLY (5/10/8/7/7/6 = 43% max; L1–L5 = 37% active default, L6 disabled by default; L7/L8+ removed)
    const l1ToL6Rows = split.levelBreakdownPaise
      .filter((row) => row.level >= 1 && row.level <= MAX_COMMISSION_LEVEL)
      .map((row) => {
        const gpgSplit = calculateLevelCommissionWithGpgRule({
          bvPaise: split.basePricePaise,
          fullRateBps: row.rateBps,
          gpgActive: gpg.isQualified,
          commissionEligible: split.commissionEligible,
        });
        return {
          level: row.level,
          originalPackageAmountPaise: row.originalPackageAmountPaise,
          rateBps: row.rateBps,
          memberRateBps: gpgSplit.memberRateBps,
          reserveRateBps: gpgSplit.reserveRateBps,
          gpgDeductionApplied: gpgSplit.gpgDeductionApplied,
          status: split.commissionEligible ? ('pending_owner_approval' as const) : ('ineligible_package' as const),
          eligibleBvPaise: split.basePricePaise,
          generatedPaise: gpgSplit.generatedPaise,
          payablePaise: gpgSplit.memberPayablePaise,
          companyReservePaise: gpgSplit.companyReservePaise,
        };
      });

    const levelPayableTotalPaise = l1ToL6Rows.reduce((s, r) => s + r.payablePaise, 0);
    const levelReserveTotalPaise = l1ToL6Rows.reduce((s, r) => s + r.companyReservePaise, 0);

    // Effective package funding & shortage/excess reconciliation (transparent — never hides shortfall)
    const effectiveFundingDeltaPaise = split.fundingDeltaPaise;
    const effectiveShortfallPaise = split.shortagePaise;
    const effectiveExcessPaise = split.excessPaise;

    // GPG funding reconciliation (never double-counted; unused GPG funding goes to Company Reserve)
    const gpgFundingReconciliation = calculateGpgFundingReconciliation({
      gpgFundingAvailablePaise: gpg.renewalAmountPaise,
      packageShortfallPaise: effectiveShortfallPaise,
      approvedShortfallCoveragePaise: d.approvedShortfallCoveragePaise,
    });

    const totalCompanyReservePaise =
      levelReserveTotalPaise + directReservePaise + gpgFundingReconciliation.unusedToCompanyReservePaise;
    const memberCommissionGrossPaise = directPayablePaise + levelPayableTotalPaise;
    const commissionTdsPaise = applyBasisPoints(memberCommissionGrossPaise, DEFAULT_DEMONSTRATION_TDS_BPS.levels);
    const gpgTdsAppliedPaise = d.applyTdsToGpgBalance ? gpg.gpgTdsPaise : 0;
    const gpgNetContributionPaise = gpg.gpgGrossPaise - gpgTdsAppliedPaise;
    const totalTdsPaise = commissionTdsPaise + gpgTdsAppliedPaise;
    const finalNetIncomePaise =
      memberCommissionGrossPaise - commissionTdsPaise + gpgNetContributionPaise + split.rapidMoneyPaise;

    const pendingOwnerDecisions: Array<{ code: string; status: 'PENDING_OWNER_APPROVAL'; message: string }> = [
      {
        code: 'OWNER_APPROVAL_PENDING',
        status: 'PENDING_OWNER_APPROVAL',
        message: 'Edited L1–L6 (42%) configuration is NOT marked Owner Approved yet; live payout execution remains blocked.',
      },
      {
        code: 'RANK_STRUCTURE_REVIEW_ONLY',
        status: 'PENDING_OWNER_APPROVAL',
        message: 'Retained rank structure (Pre-Marg 5%, Marg 8%, S. Marg 3%, Pre-Duke 2%, S. Pre-Duke ~2%, Duke 1%, Duke additional 0.5%, Team Business 1%) is review-only and NOT auto-added to L1–L6.',
      },
      {
        code: 'GPG_TDS_TREATMENT_PENDING',
        status: 'PENDING_OWNER_APPROVAL',
        message: 'Whether TDS applies to the 41% GPG balance is pending owner/tax-advisor confirmation.',
      },
      {
        code: 'TDS_RATE_PENDING_CONFIRMATION',
        status: 'PENDING_OWNER_APPROVAL',
        message: 'TDS rate (10% vs 11.11%) is pending final tax-advisor sign-off; default remains 0% (locked).',
      },
      {
        code: 'DUBAI_SIDE_RATE_PENDING',
        status: 'PENDING_OWNER_APPROVAL',
        message: 'Dubai-side percentage remains unconfigured (0%) pending owner approval.',
      },
    ];
    if (d.packageCode === 'C' && effectiveShortfallPaise > 0) {
      pendingOwnerDecisions.push({
        code: 'PACKAGE_C_SHORTAGE',
        status: 'PENDING_OWNER_APPROVAL',
        message: `Package C (₹1,01,000) shows a SHORTAGE of −₹${(effectiveShortfallPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })} (Rapid ₹20,860 + Product ₹40,400 + Direct ₹17,910 + L1–L6 ₹42,420 = ₹1,21,590). Assign approved funding or adjust allocations before live payout.`,
      });
    }
    if (d.packageCode === 'B') {
      pendingOwnerDecisions.push({
        code: 'PACKAGE_B_DIRECT_UPLINE_PENDING',
        status: 'PENDING_OWNER_APPROVAL',
        message: `Package B (₹25,000) = Rapid ₹7,000 + Product ₹6,250 + Direct ₹0 (pending) + L1–L6 ₹10,500 = ₹23,750 -> EXCESS +₹${(effectiveExcessPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })} before Direct/TDS/GST/Dubai.`,
      });
    }
    if (d.packageCode === 'F') {
      pendingOwnerDecisions.push({
        code: 'PACKAGE_F_SPLIT_PENDING',
        status: 'PENDING_OWNER_APPROVAL',
        message: 'Package F (legacy ₹7,000) has no approved payout split and earns ₹0 commission until upgraded.',
      });
    }

    res.status(200).json({
      engine: 'eleva-authoritative-v4-l1-l6-42pct',
      ownerApproved: OWNER_APPROVED,
      configurationApprovalStatus: CONFIGURATION_APPROVAL_STATUS,
      realPayoutsEnabled: false,
      incomeStatus: 'CALCULATED_PENDING_OWNER_APPROVAL',
      productEntitlementIsCashIncome: false,
      gpgDoubleCounted: false,
      reviewOnlyRankBenefits: REVIEW_ONLY_RANK_BENEFITS,
      rankQualificationRules: RANK_QUALIFICATION_RULES,
      statement: {
        purchaseReference: d.purchaseReference,
        accountId: d.accountId,
        monthKey: d.monthKey,
        packageCode: d.packageCode,
        packageAllocation: {
          basePricePaise: split.basePricePaise,
          gstBps: split.gstBps,
          gstAmountPaise: split.gstAmountPaise,
          grossInvoicePaise: split.grossInvoicePaise,
          productAllocationBps: split.productAllocationBps,
          productAllocationPaise: split.productAllocationPaise,
          rebatePaise: split.rapidMoneyPaise,
          remainingBeforeWtbvPaise: split.remainingBeforeWholeTeamBonusPaise,
          wtbvLiabilityPaise: split.wholeTeamBonusContributionPaise,
          allocationStatus: split.allocationStatus,
          fundingStatus: effectiveFundingDeltaPaise >= 0 ? 'FUNDED' : 'SHORTFALL',
          fundingDeltaPaise: effectiveFundingDeltaPaise,
          shortagePaise: effectiveShortfallPaise,
          excessPaise: effectiveExcessPaise,
          shortfallPaise: effectiveShortfallPaise,
        },
        directIncome: {
          isDirectPartnerPurchase: d.isDirectPartnerPurchase,
          generatedPaise: directIncomePaise,
          payablePaise: directPayablePaise,
          companyReservePaise: directReservePaise,
        },
        levelIncome: {
          commissionBase: 'ORIGINAL_PACKAGE_AMOUNT',
          maxCommissionLevel: MAX_COMMISSION_LEVEL,
          totalRateBps: APPROVED_TOTAL_LEVEL_RATE_BPS,
          removedLevels: 'L7, L8+ removed',
          inactiveGpgDeductionBps: INACTIVE_GPG_DEDUCTION_BPS,
          l1ToL6: l1ToL6Rows,
          l1ToL5: l1ToL6Rows, // backwards-compat alias containing strictly L1–L6
          payableTotalPaise: levelPayableTotalPaise,
          reserveTotalPaise: levelReserveTotalPaise,
        },
        gpgBalance: {
          activeGpgType: gpg.activeGpgType,
          applicablePackageCode: d.packageCode,
          purchaseReference: d.purchaseReference,
          renewalAmountPaise: gpg.renewalAmountPaise,
          rateBps: gpg.isQualified ? 4100 : 0,
          calculated41PercentPaise: gpg.gpgGrossPaise,
          isQualified: gpg.isQualified,
          tdsAppliedPaise: gpgTdsAppliedPaise,
          tdsStatus: d.applyTdsToGpgBalance === undefined ? 'pending_confirmation' : 'caller_preview_override',
          netContributionPaise: gpgNetContributionPaise,
          independentFromLevelPool: true,
        },
        gpgFundingReconciliation,
        companyPool: {
          description: 'Inactive S. Senior 2% income routes strictly to Company Pool (separate from Company Reserve; no automatic upline transfer).',
          separateFromCompanyReserve: true,
          autoUplineTransfer: false,
          poolLedgerPaise: 0,
        },
        companyReserve: {
          levelDeductionReservePaise: levelReserveTotalPaise,
          unusedGpgFundingReservePaise: gpgFundingReconciliation.unusedToCompanyReservePaise,
          permanentLedgerPaise: totalCompanyReservePaise,
          separateFromCompanyPool: true,
          reclaimableAfterGpgReactivation: false,
        },
        shortfallPaise: effectiveShortfallPaise,
        excessPaise: effectiveExcessPaise,
        tds: {
          commissionTdsBps: DEFAULT_DEMONSTRATION_TDS_BPS.levels,
          commissionTdsPaise,
          gpgTdsPaise: gpgTdsAppliedPaise,
          rebateTdsPaise: 0,
          totalTdsPaise,
          approvalStatus: 'pending_confirmation',
        },
        finalNetIncomePaise,
        reconciled:
          gpgFundingReconciliation.reconciled &&
          l1ToL6Rows.every((r) => r.generatedPaise === r.payablePaise + r.companyReservePaise) &&
          directIncomePaise === directPayablePaise + directReservePaise &&
          finalNetIncomePaise ===
            memberCommissionGrossPaise - commissionTdsPaise + gpgNetContributionPaise + split.rapidMoneyPaise,
      },
      pendingOwnerDecisions,
    });
  }));

  const authCalcSchema = z.object({
    accountId: z.string().min(1).max(128).default('preview-member'),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    packageCode: z.enum(['C', 'B', 'F']),
    rankCode: z.string().min(1).max(32).default('COUNT'),
    eligibleBvPaise: z.number().int().min(0).default(0),
    directPartnerBvPaise: z.number().int().min(0).default(0),
    carriedForwardBvPaise: z.number().int().min(0).default(0),
    gpgPersonalPaidPaise: z.number().int().min(0).default(0),
    gpgTeamPaidPaise: z.number().int().min(0).default(0),
    gpgRateBps: z.number().int().min(0).max(10000).optional(),
    tdsRateBps: z.number().int().min(0).max(5000).optional(),
    customGstBps: z.number().int().min(0).max(5000).optional(),
    levelBvPaise: z.array(z.object({
      level: z.number().int().min(1).max(20),
      bvPaise: z.number().int().min(0),
      rateBps: z.number().int().min(0).max(10000),
    })).default([]),
    uplineSeniors: z.array(z.object({
      accountId: z.string().min(1).max(128),
      label: z.string().max(128).optional(),
      isSeniorS: z.boolean(),
      isActive: z.boolean(),
      isPresent: z.boolean(),
    })).default([]),
  });

  app.post('/api/admin/calculator/authoritative', requireAuth, requirePermission('income.calculate'), asyncHandler(async (req, res) => {
    const parsed = authCalcSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid calculator payload.' });
      return;
    }
    const d = parsed.data;
    const packageSplit = calculateAuthoritativePackageSplit({
      packageCode: d.packageCode,
      eligibleBvPaise: d.eligibleBvPaise,
      customGstBps: d.customGstBps,
    });
    const incomeSheet = calculateAuthoritativeIncomeSheet({
      accountId: d.accountId,
      monthKey: d.monthKey,
      packageCode: d.packageCode,
      rankCode: normalizeRankCode(d.rankCode),
      directPartnerBvPaise: d.directPartnerBvPaise,
      carriedForwardBvPaise: d.carriedForwardBvPaise,
      levelBvPaise: d.levelBvPaise,
      gpgPersonalPaidPaise: d.gpgPersonalPaidPaise,
      gpgTeamPaidPaise: d.gpgTeamPaidPaise,
      gpgRateBps: d.gpgRateBps,
      tdsRateBps: d.tdsRateBps,
      uplineSeniors: d.uplineSeniors,
    });
    res.status(200).json({ engine: 'eleva-authoritative-paise-v1', packageSplit, incomeSheet });
  }));

  // --- TEAM DIAGRAM IMPORT VALIDATION & 4x8 SPILLOVER AUTO-SLOT ---
  const diagramRowSchema = z.object({
    rowNumber: z.number().int().min(1).default(1),
    memberId: z.string().max(64),
    memberName: z.string().max(160),
    phone: z.string().max(32).optional(),
    sponsorId: z.string().max(64).default(''),
    matrixParentId: z.string().max(64).default(''),
    packageCode: z.enum(['F', 'B', 'C']),
    matrixLevel: z.number().int().min(1).max(20).default(1),
    slotIndex: z.number().int().min(1).max(10).default(1),
    gpgStatus: z.enum(['none', 'personal', 'team']).default('none'),
    placementStatus: z.enum(['pending', 'approved', 'placed', 'error']).default('pending'),
    notes: z.string().max(300).optional(),
  });

  const existingNodeSchema = z.object({
    memberId: z.string().min(1).max(64),
    parentMemberId: z.string().max(64).nullable(),
    level: z.number().int().min(1).max(20),
    slotIndex: z.number().int().min(1).max(10),
  });

  app.post('/api/admin/matrix/diagram/validate', requireAuth, requirePermission('matrix.read'), asyncHandler(async (req, res) => {
    const csvRaw = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
    const existingRaw = Array.isArray(req.body?.existingNodes) ? req.body.existingNodes : [];
    const existingParsed = z.array(existingNodeSchema).safeParse(existingRaw);
    if (!existingParsed.success) {
      res.status(400).json({ code: 'INVALID_EXISTING_NODES', error: 'Invalid existing tree node list.' });
      return;
    }

    let rows;
    if (csvRaw.trim().length > 0) {
      rows = parseTeamDiagramCsv(csvRaw);
    } else {
      const rowsParsed = z.array(diagramRowSchema).safeParse(req.body?.rows);
      if (!rowsParsed.success) {
        res.status(400).json({ code: 'INVALID_DIAGRAM_ROWS', error: 'Provide valid csvText or rows array.' });
        return;
      }
      rows = rowsParsed.data;
    }

    const report = validateTeamDiagramRows(rows, {
      existingNodes: existingParsed.data,
      width: 4,
      maxDepth: 8,
    });
    res.status(200).json({ report });
  }));

  app.post('/api/admin/matrix/diagram/auto-slot', requireAuth, requirePermission('matrix.manage'), asyncHandler(async (req, res) => {
    const sponsorMemberId = String(req.body?.sponsorMemberId || '').trim();
    const existingParsed = z.array(existingNodeSchema).safeParse(req.body?.existingNodes || []);
    if (!existingParsed.success) {
      res.status(400).json({ code: 'INVALID_EXISTING_NODES', error: 'Invalid existing tree node list.' });
      return;
    }
    const slot = resolveAutoSpilloverSlot({
      sponsorMemberId,
      existingNodes: existingParsed.data,
      width: 4,
      maxDepth: 8,
    });
    res.status(200).json({ slot });
  }));

  const pieceLimitSchema = z.object({
    packageCode: z.enum(['F', 'B', 'C']),
    productId: z.string().min(1).max(128),
    sku: z.string().min(1).max(64),
    variantKey: z.string().min(1).max(32).default('ALL'),
    maxQuantityPcs: z.number().int().min(0).max(100000),
    isActive: z.boolean().default(true),
  }).strict();

  app.post('/api/admin/package-product-limits/validate', requireAuth, requirePermission('limits.manage'), asyncHandler(async (req, res) => {
    const parsed = z.array(pieceLimitSchema).safeParse(req.body?.limits);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_LIMITS', error: 'Invalid package product piece-limit configuration.' });
      return;
    }
    const seen = new Set<string>();
    for (const item of parsed.data) {
      const key = `${item.packageCode}::${item.productId}::${item.variantKey.toUpperCase()}`;
      if (seen.has(key)) {
        res.status(409).json({ code: 'DUPLICATE_LIMIT_KEY', error: `Duplicate limit rule for ${key}.` });
        return;
      }
      seen.add(key);
    }
    res.status(200).json({ valid: true, count: parsed.data.length, limits: parsed.data });
  }));

  app.post('/api/admin/monthly/check-token-window', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const dateIso = String(req.body?.dateIso || new Date().toISOString().slice(0, 10));
    const monthKey = String(req.body?.monthKey || dateIso.slice(0, 7));
    const environment = resolveEnv(req.body?.environment);
    const check = canGenerateMonthlyToken(dateIso, monthKey);
    res.status(200).json({
      ...check,
      monthKey,
      environment,
      tokenIdempotencyKey: buildMonthlyRunIdempotencyKey({ environment, monthKey, runType: 'token_generation' }),
      closeIdempotencyKey: buildMonthlyRunIdempotencyKey({ environment, monthKey, runType: 'month_end_close' }),
    });
  }));
  // --- ADMIN: VERSIONED CALCULATION BATCHES & WALLET PAYOUT WORKFLOW ---
  const batchCreateSchema = z.object({
    environment: envEnum.optional(),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    scopeType: z.enum(['all_eligible', 'single_member', 'team']).default('all_eligible'),
    scopeAccountId: z.string().trim().min(1).max(128).optional(),
    configVersion: z.union([z.string().trim().min(1).max(64), z.number().int().positive()]).optional(),
    levelRatesBps: z.array(z.object({ level: z.number().int().min(1).max(6), rateBps: z.number().int().min(0).max(10000) })).optional(),
    levelRatesConfirmed: z.boolean().optional(),
    tdsRateBps: z.number().int().min(0).max(10000).optional(),
    tdsConfirmed: z.boolean().optional(),
  }).strict();

  const batchApproveSchema = z.object({}).strict();

  const settlementPaySchema = z.object({
    environment: envEnum.optional(),
    accountId: z.string().trim().min(1).max(128),
    amountPaise: z.number().int().positive(),
    paymentMethod: z.string().trim().min(2).max(32),
    paymentReference: z.string().trim().min(3).max(128),
    calculationBatchId: z.string().trim().min(1).max(128).optional(),
    notes: z.string().trim().max(500).optional(),
  }).strict();

  app.get('/api/admin/calculation-batches', requireAuth, requirePermission('income.read'), asyncHandler(async (req, res) => {
    const svc = options.calculationBatchService;
    if (!svc) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured. Live calculation batches require staging PostgreSQL.' });
      return;
    }
    const environment = resolveEnv(req.query.environment);
    const monthKey = typeof req.query.monthKey === 'string' && /^\d{4}-\d{2}$/.test(req.query.monthKey) ? req.query.monthKey : undefined;
    const batches = await svc.listBatches(environment, monthKey);
    res.status(200).json({ environment, batches });
  }));

  app.post('/api/admin/calculation-batches', requireAuth, requirePermission('income.calculate'), asyncHandler(async (req: AuthedRequest, res) => {
    const svc = options.calculationBatchService;
    if (!svc) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const parsed = batchCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid batch payload.' });
      return;
    }
    const batch = await svc.createBatch({
      environment: resolveEnv(parsed.data.environment),
      monthKey: parsed.data.monthKey,
      scopeType: parsed.data.scopeType,
      scopeAccountId: parsed.data.scopeAccountId,
      configVersion: parsed.data.configVersion,
      levelRatesBps: parsed.data.levelRatesBps,
      levelRatesConfirmed: parsed.data.levelRatesConfirmed,
      tdsRateBps: parsed.data.tdsRateBps,
      tdsConfirmed: parsed.data.tdsConfirmed,
      actorId: req.auth!.account.id,
    });
    const isReplay = Boolean((batch as { idempotentReplay?: boolean }).idempotentReplay);
    res.status(isReplay ? 200 : 201).json({ batch, idempotentReplay: isReplay });
  }));

  app.post('/api/admin/calculation-batches/:batchId/approve', requireAuth, requirePermission('income.approve'), asyncHandler(async (req: AuthedRequest, res) => {
    const svc = options.calculationBatchService;
    if (!svc) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const bodyCheck = batchApproveSchema.safeParse(req.body ?? {});
    if (!bodyCheck.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Approval endpoint does not accept client-supplied overrides or approval flags.' });
      return;
    }
    const result = await svc.approveBatch({ batchId: String(req.params.batchId), actorId: req.auth!.account.id });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ batch: result.batch });
  }));

  app.post('/api/admin/calculation-batches/:batchId/reject', requireAuth, requirePermission('income.approve'), asyncHandler(async (req: AuthedRequest, res) => {
    const svc = options.calculationBatchService;
    if (!svc) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 3) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Please provide a rejection reason.' });
      return;
    }
    const result = await svc.rejectBatch({ batchId: String(req.params.batchId), actorId: req.auth!.account.id, reason });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ batch: result.batch });
  }));

  app.post('/api/admin/settlements/pay', requireAuth, requirePermission('income.pay'), asyncHandler(async (req: AuthedRequest, res) => {
    const svc = options.calculationBatchService;
    if (!svc) {
      res.status(503).json({ code: 'DATABASE_NOT_CONFIGURED', error: 'PostgreSQL is not configured.' });
      return;
    }
    const parsed = settlementPaySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid settlement payload.' });
      return;
    }
    const result = await svc.recordFinalPayment({
      environment: resolveEnv(parsed.data.environment),
      accountId: parsed.data.accountId,
      amountPaise: parsed.data.amountPaise,
      paymentMethod: parsed.data.paymentMethod,
      paymentReference: parsed.data.paymentReference,
      calculationBatchId: parsed.data.calculationBatchId,
      actorId: req.auth!.account.id,
      notes: parsed.data.notes,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, error: result.error });
      return;
    }
    res.status(201).json({ settlement: result.settlement, balanceAfterPaise: result.balanceAfterPaise });
  }));


  // Explicit 404 for unknown /api/* routes (including blocked self-register / forgot-password)
  app.use('/api', (_req, res) => {
    res.status(404).json({ code: 'API_NOT_FOUND', error: 'Endpoint not available.' });
  });

  // Safe error handler (never leaks stack traces or SQL errors to clients)
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ code: 'INVALID_JSON', error: 'Malformed JSON request body.' });
      return;
    }
    if (err?.code === 'RESERVE_LEDGER_WRITE_FAILED') {
      console.error('[server-api] Reserve ledger failure (rolled back):', err?.message || err);
      res.status(500).json({
        code: 'RESERVE_LEDGER_WRITE_FAILED',
        error: 'Reserve ledger recording failed; transaction rolled back safely.',
      });
      return;
    }
    console.error('[server-api] Unhandled error:', err?.message || err);
    res.status(500).json({ code: 'INTERNAL_ERROR', error: 'An unexpected server error occurred.' });
  });

  return app;
}
