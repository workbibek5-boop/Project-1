/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Vanguard Wholesale / CommissionOS — Isolated Clean Testing Configuration
 *
 * Purpose:
 *   - Enables Option A Clean Testing without touching legacy ClothingWholesaleDB,
 *     primary browser localStorage, or production PostgreSQL databases.
 *   - Normal/production mode remains strictly default (cleanTestMode = false).
 */

import type { AppSettings } from '../db/indexedDb';
import type { CompanySettings } from '../types';

export const CLEAN_TEST_TARGET_POSTGRES_DB = 'vanguard_dev_clean';
export const LEGACY_PROTECTED_INDEXEDDB_NAME = 'ClothingWholesaleDB';
export const DEFAULT_CLEAN_TEST_INDEXEDDB_NAME = 'ClothingWholesaleDB_CleanTest';
export const CLEAN_TEST_STORAGE_PREFIX = 'wbms_clean_test_';

export interface CleanTestEnvSource {
  VITE_CLEAN_TEST_MODE?: string;
  VANGUARD_CLEAN_TEST_MODE?: string;
  VITE_CLEAN_TEST_IDB_NAME?: string;
  SQL_HOST?: string;
  SQL_PORT?: string;
  SQL_USER?: string;
  SQL_DB_NAME?: string;
  DATABASE_URL?: string;
  NODE_ENV?: string;
}

function readRuntimeEnv(envOverride?: CleanTestEnvSource): CleanTestEnvSource {
  if (envOverride) return envOverride;
  const metaEnv =
    typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: CleanTestEnvSource }).env
      ? (import.meta as unknown as { env: CleanTestEnvSource }).env
      : undefined;
  const procEnv =
    typeof process !== 'undefined' && process.env
      ? (process.env as unknown as CleanTestEnvSource)
      : undefined;

  return {
    VITE_CLEAN_TEST_MODE: metaEnv?.VITE_CLEAN_TEST_MODE ?? procEnv?.VITE_CLEAN_TEST_MODE,
    VANGUARD_CLEAN_TEST_MODE: metaEnv?.VANGUARD_CLEAN_TEST_MODE ?? procEnv?.VANGUARD_CLEAN_TEST_MODE,
    VITE_CLEAN_TEST_IDB_NAME: metaEnv?.VITE_CLEAN_TEST_IDB_NAME ?? procEnv?.VITE_CLEAN_TEST_IDB_NAME,
    SQL_HOST: procEnv?.SQL_HOST,
    SQL_PORT: procEnv?.SQL_PORT,
    SQL_USER: procEnv?.SQL_USER,
    SQL_DB_NAME: procEnv?.SQL_DB_NAME,
    DATABASE_URL: procEnv?.DATABASE_URL,
    NODE_ENV: metaEnv?.NODE_ENV ?? procEnv?.NODE_ENV,
  };
}

function isTruthyFlag(val: string | undefined): boolean {
  const normalized = (val ?? '').trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

/**
 * Clean test mode is strictly opt-in; returns false unless explicitly enabled.
 */
export function isCleanTestModeEnabled(envOverride?: CleanTestEnvSource): boolean {
  const env = readRuntimeEnv(envOverride);
  return isTruthyFlag(env.VITE_CLEAN_TEST_MODE) || isTruthyFlag(env.VANGUARD_CLEAN_TEST_MODE);
}

/**
 * Resolves the IndexedDB database name for the current runtime.
 * Never returns legacy 'ClothingWholesaleDB' when clean test mode is active.
 */
export function resolveActiveIndexedDbName(envOverride?: CleanTestEnvSource): string {
  if (!isCleanTestModeEnabled(envOverride)) {
    return LEGACY_PROTECTED_INDEXEDDB_NAME;
  }
  const env = readRuntimeEnv(envOverride);
  const custom = (env.VITE_CLEAN_TEST_IDB_NAME ?? '').trim();
  const target = custom || DEFAULT_CLEAN_TEST_INDEXEDDB_NAME;
  if (target.toLowerCase() === LEGACY_PROTECTED_INDEXEDDB_NAME.toLowerCase()) {
    throw new Error(
      `Clean test mode refuses to target protected legacy database "${LEGACY_PROTECTED_INDEXEDDB_NAME}".`
    );
  }
  return target;
}

/**
 * Namespaces localStorage keys in clean test mode so primary browser storage stays untouched.
 */
export function resolveCleanTestStorageKey(
  baseKey: string,
  envOverride?: CleanTestEnvSource
): string {
  if (!isCleanTestModeEnabled(envOverride)) {
    return baseKey;
  }
  if (baseKey.startsWith(CLEAN_TEST_STORAGE_PREFIX)) {
    return baseKey;
  }
  const stripped = baseKey.startsWith('wbms_') ? baseKey.slice('wbms_'.length) : baseKey;
  return `${CLEAN_TEST_STORAGE_PREFIX}${stripped}`;
}

export interface CleanTestPostgresValidationResult {
  valid: boolean;
  cleanTestMode: boolean;
  targetDatabase: string;
  configuredDatabase: string | null;
  reason: string;
}

/**
 * Static/offline guard validating that clean test PostgreSQL configuration
 * strictly targets 'vanguard_dev_clean' and cannot point at a production database.
 */
export function validateCleanTestPostgresTarget(
  envOverride?: CleanTestEnvSource
): CleanTestPostgresValidationResult {
  const env = readRuntimeEnv(envOverride);
  const cleanMode = isCleanTestModeEnabled(env);
  const sqlDb = (env.SQL_DB_NAME ?? '').trim();
  const dbUrl = (env.DATABASE_URL ?? '').trim();

  let configuredDb: string | null = sqlDb || null;
  if (!configuredDb && dbUrl) {
    try {
      const parsed = new URL(dbUrl);
      const pathDb = parsed.pathname.replace(/^\/+/, '');
      configuredDb = pathDb || null;
    } catch {
      return {
        valid: false,
        cleanTestMode: cleanMode,
        targetDatabase: CLEAN_TEST_TARGET_POSTGRES_DB,
        configuredDatabase: null,
        reason: 'Malformed DATABASE_URL in clean test configuration.',
      };
    }
  }

  if (!configuredDb) {
    return {
      valid: true,
      cleanTestMode: cleanMode,
      targetDatabase: CLEAN_TEST_TARGET_POSTGRES_DB,
      configuredDatabase: null,
      reason: 'PostgreSQL unconfigured (zero-credential safe mode).',
    };
  }

  if (/prod|production/i.test(configuredDb)) {
    return {
      valid: false,
      cleanTestMode: cleanMode,
      targetDatabase: CLEAN_TEST_TARGET_POSTGRES_DB,
      configuredDatabase: configuredDb,
      reason: `Refusing production-named database "${configuredDb}" in clean test mode.`,
    };
  }

  if (configuredDb !== CLEAN_TEST_TARGET_POSTGRES_DB) {
    return {
      valid: false,
      cleanTestMode: cleanMode,
      targetDatabase: CLEAN_TEST_TARGET_POSTGRES_DB,
      configuredDatabase: configuredDb,
      reason: `Clean test mode requires SQL_DB_NAME="${CLEAN_TEST_TARGET_POSTGRES_DB}", got "${configuredDb}".`,
    };
  }

  return {
    valid: true,
    cleanTestMode: cleanMode,
    targetDatabase: CLEAN_TEST_TARGET_POSTGRES_DB,
    configuredDatabase: configuredDb,
    reason: `PostgreSQL target verified as isolated "${CLEAN_TEST_TARGET_POSTGRES_DB}".`,
  };
}

/**
 * Clean-start India / INR system settings with zero demo contacts, addresses, or invented GST rates.
 */
export function getCleanTestAppSettings(): AppSettings {
  return {
    id: 'main',
    businessName: 'ELEVA TEXTILE PVT LTD',
    tradingName: 'ELEVA TEXTILE PVT LTD',
    slogan: 'Style. Quality. Elegance.',
    panVatNumber: '',
    address: '',
    phone: '',
    email: '',
    currency: 'INR',
    currencySymbol: '₹',
    invoicePrefix: 'INV-',
    invoiceFooterNote:
      'No refund and no return applies to package purchases and wholesale product orders, subject to applicable law.',
    taxEnabled: true,
    defaultVatPercent: 0,
    allowNegativeStock: false,
    defaultLowStockThreshold: 15,
    thermalPrinterWidth: '80mm',
  };
}

/**
 * Clean-start storefront company settings with zero demo bank/QR/announcements/Nepal defaults.
 */
export function getCleanTestCompanySettings(): CompanySettings {
  return {
    businessName: 'ELEVA TEXTILE PVT LTD',
    temporaryDisplayName: 'ELEVA TEXTILE PVT LTD (Clean Test)',
    legalEntityName: 'ELEVA TEXTILE PVT LTD',
    panVatNumber: '',
    registeredAddress: '',
    primaryPhone: '',
    supportEmail: '',
    currencyCode: 'INR',
    currencySymbol: '₹',
    defaultVatPercent: 0,
    applyLimitBeforeTax: true,
    categoryLimits: {
      C: 101000,
      B: 25000,
      F: 7000,
    },
    qrPaymentImageUrl: '',
    bankAccountDetails: {
      bankName: '',
      accountName: '',
      accountNumber: '',
      branch: '',
    },
    announcements: [],
    upcomingPlans: [],
  };
}
