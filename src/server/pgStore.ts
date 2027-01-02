/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Authoritative PostgreSQL Implementation of AuthoritativeBackendStore
 *
 * Standards:
 *  - 100% parameterized SQL ($1, $2, ...) — zero string interpolation of untrusted values
 *  - Dedicated PoolClient transactions (BEGIN / SELECT ... FOR UPDATE / COMMIT / ROLLBACK)
 *  - Enforces Remaining = Approved - Used - Reserved inside row-locked transactions
 *  - Append-only writes to package_limit_events and audit_logs
 *  - Reuses existing Phase 1/2 tables: products, product_variants, company_settings,
 *    system_counters, store_inventory, stock_movements, audit_logs
 */

import type { Pool, PoolClient } from 'pg';
import { generateId, roundMoney } from './crypto.ts';
import type {
  AuthoritativeBackendStore,
  DispatchOrderInput,
  LimitEventType,
  OrderCreateInput,
  PackageCategory,
  PricingCategory,
  RateLimitCheckResult,
  SafeAccountProfile,
  ServerAccount,
  ServerEntitlement,
  ServerLimitEvent,
  ServerLimitSummary,
  ServerOrder,
  ServerOrderItem,
  ServerRole,
  ServerSession,
  StoreActionResult,
} from './storeTypes.ts';
import {
  computeServerLimitSummary,
  sanitizeAccount,
  type BatchMemberInput,
  type DataEnvironment,
  type IntegratedMemberRegisterInput,
  type VerifiedPurchasePostInput,
} from './storeTypes.ts';
import { PostgresMatrixIntegrationService } from './pgMatrixIntegration.ts';

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toIsoOrNull(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function mapAccount(row: Record<string, any>): ServerAccount {
  return {
    id: row.id,
    userNumber: row.user_number,
    role: row.role,
    adminRoleCode: row.admin_role_code ?? null,
    permissions: Array.isArray(row.permissions_jsonb) ? row.permissions_jsonb : [],
    fullName: row.full_name,
    businessName: row.business_name ?? null,
    phone: row.phone,
    email: row.email ?? null,
    address: row.address ?? null,
    city: row.city ?? null,
    state: row.state ?? null,
    postalCode: row.postal_code ?? null,
    alternatePhone: row.alternate_phone ?? null,
    nomineeName: row.nominee_name ?? null,
    profileCompletedAt: toIsoOrNull(row.profile_completed_at),
    packageCategory: row.package_category,
    pricingCategory: row.pricing_category,
    treeLineHeadCode: row.tree_line_head_code ?? null,
    treeLineAlphabet: row.tree_line_alphabet ?? null,
    paymentVerified: Boolean(row.payment_verified),
    paymentVerifiedAt: toIsoOrNull(row.payment_verified_at),
    paymentVerifiedBy: row.payment_verified_by ?? null,
    paymentReference: row.payment_reference ?? null,
    passwordHash: row.password_hash ?? null,
    legacyMigrationRequired: Boolean(row.legacy_migration_required),
    activationCodeHash: row.activation_code_hash ?? null,
    activationExpiresAt: toIsoOrNull(row.activation_expires_at),
    status: row.status,
    approvalStatus: row.approval_status,
    isArchived: Boolean(row.is_archived),
    employeeId: row.employee_id ?? null,
    username: row.username ?? null,
    department: row.department ?? null,
    employeeRole: row.employee_role ?? null,
    mustChangePassword: Boolean(row.must_change_password),
    tempPasswordExpiresAt: toIsoOrNull(row.temp_password_expires_at),
    tempPasswordUsedAt: toIsoOrNull(row.temp_password_used_at),
    createdBy: row.created_by ?? null,
    lastLoginAt: toIsoOrNull(row.last_login_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapEntitlement(row: Record<string, any>): ServerEntitlement {
  return {
    id: row.id,
    accountId: row.account_id,
    packageCategory: row.package_category,
    currencyCode: row.currency_code || 'INR',
    approvedLimitAmount: roundMoney(Number(row.approved_limit_amount || 0)),
    usedAmount: roundMoney(Number(row.used_amount || 0)),
    reservedAmount: roundMoney(Number(row.reserved_amount || 0)),
    maxTotalQuantity:
      row.max_total_quantity !== null && row.max_total_quantity !== undefined
        ? Number(row.max_total_quantity)
        : null,
    usedQuantity: Number(row.used_quantity || 0),
    reservedQuantity: Number(row.reserved_quantity || 0),
    validFrom: toIsoOrNull(row.valid_from),
    validUntil: toIsoOrNull(row.valid_until),
    renewalPeriod: row.renewal_period || 'none',
    version: Number(row.version || 1),
    updatedAt: toIso(row.updated_at),
  };
}

function mapOrderItem(row: Record<string, any>): ServerOrderItem {
  return {
    id: row.id,
    orderId: row.order_id,
    productId: row.product_id,
    variantId: row.variant_id ?? null,
    sku: row.sku,
    productName: row.product_name,
    size: row.size,
    color: row.color,
    requestedQty: Number(row.requested_qty),
    approvedQty: Number(row.approved_qty),
    dispatchedQty: Number(row.dispatched_qty),
    unitPriceAmount: roundMoney(Number(row.unit_price_amount)),
    gstRatePercent: roundMoney(Number(row.gst_rate_percent)),
    lineSubtotalAmount: roundMoney(Number(row.line_subtotal_amount)),
    lineGstAmount: roundMoney(Number(row.line_gst_amount)),
    lineTotalAmount: roundMoney(Number(row.line_total_amount)),
  };
}

function mapOrder(row: Record<string, any>, items: ServerOrderItem[]): ServerOrder {
  return {
    id: row.id,
    orderNumber: row.order_number,
    idempotencyKey: row.idempotency_key ?? null,
    accountId: row.account_id,
    packageCategory: row.package_category,
    pricingCategory: row.pricing_category,
    status: row.status,
    currencyCode: row.currency_code || 'INR',
    subtotalAmount: roundMoney(Number(row.subtotal_amount)),
    gstAmount: roundMoney(Number(row.gst_amount)),
    grandTotalAmount: roundMoney(Number(row.grand_total_amount)),
    reservedAmount: roundMoney(Number(row.reserved_amount)),
    reservedQuantity: Number(row.reserved_quantity || 0),
    dispatchedAmount: roundMoney(Number(row.dispatched_amount)),
    dispatchedQuantity: Number(row.dispatched_quantity || 0),
    shippingAddress: row.shipping_address,
    contactPhone: row.contact_phone,
    customerNotes: row.customer_notes ?? null,
    rejectionReason: row.rejection_reason ?? null,
    closedReason: row.closed_reason ?? null,
    approvedBy: row.approved_by ?? null,
    approvedAt: toIsoOrNull(row.approved_at),
    dispatchedAt: toIsoOrNull(row.dispatched_at),
    closedAt: toIsoOrNull(row.closed_at),
    items,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapLimitEvent(row: Record<string, any>): ServerLimitEvent {
  return {
    id: row.id,
    entitlementId: row.entitlement_id,
    orderId: row.order_id ?? null,
    accountId: row.account_id,
    eventType: row.event_type as LimitEventType,
    amountInvolved: roundMoney(Number(row.amount_involved)),
    qtyInvolved: Number(row.qty_involved || 0),
    prevApprovedAmount: roundMoney(Number(row.prev_approved_amount)),
    prevUsedAmount: roundMoney(Number(row.prev_used_amount)),
    prevReservedAmount: roundMoney(Number(row.prev_reserved_amount)),
    newApprovedAmount: roundMoney(Number(row.new_approved_amount)),
    newUsedAmount: roundMoney(Number(row.new_used_amount)),
    newReservedAmount: roundMoney(Number(row.new_reserved_amount)),
    actorId: row.actor_id,
    actorRole: row.actor_role,
    referenceId: row.reference_id,
    reason: row.reason,
    createdAt: toIso(row.created_at),
  };
}

export class PostgresPackageLimitStore implements AuthoritativeBackendStore {
  public readonly backendKind = 'postgres' as const;
  private readonly pool: Pool;
  private readonly matrixService: PostgresMatrixIntegrationService;

  constructor(pool: Pool) {
    this.pool = pool;
    this.matrixService = new PostgresMatrixIntegrationService(
      pool,
      (fn) => this.withTx(fn),
      mapAccount
    );
  }

  private async withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      if (result && typeof result === 'object' && 'ok' in result && (result as { ok: boolean }).ok === false) {
        await client.query('ROLLBACK');
      } else {
        await client.query('COMMIT');
      }
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  private async getDefaultStoreId(client: PoolClient): Promise<string | null> {
    const res = await client.query(`SELECT default_store_id FROM company_settings WHERE id = 'main' LIMIT 1`);
    const id = res.rows[0]?.default_store_id;
    return typeof id === 'string' && id.trim().length > 0 ? id.trim() : null;
  }

  private aggregateVariantQty(items: Array<{ variantId?: string | null; qty: number }>): Array<{ variantId: string; qty: number }> {
    const map = new Map<string, number>();
    for (const item of items) {
      if (!item.variantId || item.qty <= 0) continue;
      map.set(item.variantId, (map.get(item.variantId) || 0) + item.qty);
    }
    return Array.from(map.entries())
      .map(([variantId, qty]) => ({ variantId, qty }))
      .sort((a, b) => a.variantId.localeCompare(b.variantId));
  }

  private async appendStockMovement(
    client: PoolClient,
    params: {
      storeId: string;
      variantId: string;
      movementType: 'order_reserve' | 'order_release' | 'order_dispatch';
      onHandDelta: number;
      reservedDelta: number;
      onHandBefore: number;
      onHandAfter: number;
      reservedBefore: number;
      reservedAfter: number;
      referenceId: string;
      reason: string;
      performedBy: string;
    }
  ): Promise<void> {
    await client.query(
      `INSERT INTO stock_movements (
        id, store_id, variant_id, movement_type,
        on_hand_delta, reserved_delta,
        on_hand_before, on_hand_after,
        reserved_before, reserved_after,
        reference_type, reference_id, reason, performed_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'central_order',$11,$12,$13)`,
      [
        generateId('smv'),
        params.storeId,
        params.variantId,
        params.movementType,
        params.onHandDelta,
        params.reservedDelta,
        params.onHandBefore,
        params.onHandAfter,
        params.reservedBefore,
        params.reservedAfter,
        params.referenceId,
        params.reason,
        params.performedBy,
      ]
    );
  }

  private async reserveOrderInventory(
    client: PoolClient,
    params: { storeId: string; orderNumber: string; actorId: string; items: Array<{ variantId?: string | null; qty: number }> }
  ): Promise<StoreActionResult<void>> {
    const grouped = this.aggregateVariantQty(params.items);
    if (grouped.length === 0) return { ok: true, status: 200 };

    const lockedRows: Array<{ id: string; variantId: string; qty: number; onHand: number; reserved: number }> = [];
    for (const entry of grouped) {
      const res = await client.query(
        `SELECT id, on_hand_qty, reserved_qty FROM store_inventory WHERE store_id = $1 AND variant_id = $2 FOR UPDATE`,
        [params.storeId, entry.variantId]
      );
      if (res.rows.length === 0) {
        return {
          ok: false,
          status: 409,
          code: 'INVENTORY_NOT_FOUND',
          error: `Store inventory record not found for variant "${entry.variantId}".`,
        };
      }
      const onHand = Number(res.rows[0].on_hand_qty);
      const reserved = Number(res.rows[0].reserved_qty);
      const available = onHand - reserved;
      if (entry.qty > available) {
        return {
          ok: false,
          status: 409,
          code: 'INSUFFICIENT_STOCK',
          error: `Insufficient available stock for variant "${entry.variantId}" (available: ${available}, requested: ${entry.qty}).`,
        };
      }
      lockedRows.push({ id: res.rows[0].id, variantId: entry.variantId, qty: entry.qty, onHand, reserved });
    }

    for (const row of lockedRows) {
      const nextReserved = row.reserved + row.qty;
      await client.query(
        `UPDATE store_inventory SET reserved_qty = $2, version = version + 1, updated_at = now() WHERE id = $1`,
        [row.id, nextReserved]
      );
      await this.appendStockMovement(client, {
        storeId: params.storeId,
        variantId: row.variantId,
        movementType: 'order_reserve',
        onHandDelta: 0,
        reservedDelta: row.qty,
        onHandBefore: row.onHand,
        onHandAfter: row.onHand,
        reservedBefore: row.reserved,
        reservedAfter: nextReserved,
        referenceId: params.orderNumber,
        reason: `Reserved stock on approval of ${params.orderNumber}`,
        performedBy: params.actorId,
      });
    }
    return { ok: true, status: 200 };
  }

  private async releaseOrderInventory(
    client: PoolClient,
    params: { storeId: string; orderNumber: string; actorId: string; reason: string; items: Array<{ variantId?: string | null; qty: number }> }
  ): Promise<StoreActionResult<void>> {
    const grouped = this.aggregateVariantQty(params.items);
    if (grouped.length === 0) return { ok: true, status: 200 };

    const lockedRows: Array<{ id: string; variantId: string; qty: number; onHand: number; reserved: number }> = [];
    for (const entry of grouped) {
      const res = await client.query(
        `SELECT id, on_hand_qty, reserved_qty FROM store_inventory WHERE store_id = $1 AND variant_id = $2 FOR UPDATE`,
        [params.storeId, entry.variantId]
      );
      if (res.rows.length === 0) {
        return {
          ok: false,
          status: 409,
          code: 'INVENTORY_NOT_FOUND',
          error: `Store inventory record not found for variant "${entry.variantId}".`,
        };
      }
      const onHand = Number(res.rows[0].on_hand_qty);
      const reserved = Number(res.rows[0].reserved_qty);
      if (reserved < entry.qty) {
        return {
          ok: false,
          status: 409,
          code: 'INVENTORY_RESERVED_MISMATCH',
          error: `Reserved stock shortfall for variant "${entry.variantId}" (reserved: ${reserved}, releasing: ${entry.qty}).`,
        };
      }
      lockedRows.push({ id: res.rows[0].id, variantId: entry.variantId, qty: entry.qty, onHand, reserved });
    }

    for (const row of lockedRows) {
      const nextReserved = row.reserved - row.qty;
      await client.query(
        `UPDATE store_inventory SET reserved_qty = $2, version = version + 1, updated_at = now() WHERE id = $1`,
        [row.id, nextReserved]
      );
      await this.appendStockMovement(client, {
        storeId: params.storeId,
        variantId: row.variantId,
        movementType: 'order_release',
        onHandDelta: 0,
        reservedDelta: -row.qty,
        onHandBefore: row.onHand,
        onHandAfter: row.onHand,
        reservedBefore: row.reserved,
        reservedAfter: nextReserved,
        referenceId: params.orderNumber,
        reason: params.reason,
        performedBy: params.actorId,
      });
    }
    return { ok: true, status: 200 };
  }

  private async deductDispatchedInventory(
    client: PoolClient,
    params: { storeId: string; orderNumber: string; actorId: string; items: Array<{ variantId?: string | null; qty: number }> }
  ): Promise<StoreActionResult<void>> {
    const grouped = this.aggregateVariantQty(params.items);
    if (grouped.length === 0) return { ok: true, status: 200 };

    const lockedRows: Array<{ id: string; variantId: string; qty: number; onHand: number; reserved: number }> = [];
    for (const entry of grouped) {
      const res = await client.query(
        `SELECT id, on_hand_qty, reserved_qty FROM store_inventory WHERE store_id = $1 AND variant_id = $2 FOR UPDATE`,
        [params.storeId, entry.variantId]
      );
      if (res.rows.length === 0) {
        return {
          ok: false,
          status: 409,
          code: 'INVENTORY_NOT_FOUND',
          error: `Store inventory record not found for variant "${entry.variantId}".`,
        };
      }
      const onHand = Number(res.rows[0].on_hand_qty);
      const reserved = Number(res.rows[0].reserved_qty);
      if (onHand < entry.qty) {
        return {
          ok: false,
          status: 409,
          code: 'INSUFFICIENT_STOCK',
          error: `Insufficient on-hand stock for variant "${entry.variantId}" (on hand: ${onHand}, dispatch: ${entry.qty}).`,
        };
      }
      if (reserved < entry.qty) {
        return {
          ok: false,
          status: 409,
          code: 'INVENTORY_RESERVED_MISMATCH',
          error: `Reserved stock shortfall for variant "${entry.variantId}" (reserved: ${reserved}, dispatch: ${entry.qty}).`,
        };
      }
      lockedRows.push({ id: res.rows[0].id, variantId: entry.variantId, qty: entry.qty, onHand, reserved });
    }

    for (const row of lockedRows) {
      const nextOnHand = row.onHand - row.qty;
      const nextReserved = row.reserved - row.qty;
      await client.query(
        `UPDATE store_inventory SET on_hand_qty = $2, reserved_qty = $3, version = version + 1, updated_at = now() WHERE id = $1`,
        [row.id, nextOnHand, nextReserved]
      );
      await this.appendStockMovement(client, {
        storeId: params.storeId,
        variantId: row.variantId,
        movementType: 'order_dispatch',
        onHandDelta: -row.qty,
        reservedDelta: -row.qty,
        onHandBefore: row.onHand,
        onHandAfter: nextOnHand,
        reservedBefore: row.reserved,
        reservedAfter: nextReserved,
        referenceId: params.orderNumber,
        reason: `Atomic dispatch deduction for ${params.orderNumber}`,
        performedBy: params.actorId,
      });
    }
    return { ok: true, status: 200 };
  }

  private async appendAuditLog(
    client: PoolClient,
    params: {
      actorType: string;
      actorId: string;
      actorRole: string;
      action: string;
      entityType: string;
      entityId: string;
      before?: unknown;
      after?: unknown;
    }
  ): Promise<void> {
    await client.query(
      `INSERT INTO audit_logs (id, actor_type, actor_id, actor_role, action, entity_type, entity_id, before_jsonb, after_jsonb)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb)`,
      [
        generateId('aud'),
        params.actorType,
        params.actorId,
        params.actorRole,
        params.action,
        params.entityType,
        params.entityId,
        params.before ? JSON.stringify(params.before) : null,
        params.after ? JSON.stringify(params.after) : null,
      ]
    );
  }

  private async appendLimitEvent(
    client: PoolClient,
    params: {
      entitlementId: string;
      orderId?: string | null;
      accountId: string;
      eventType: LimitEventType;
      amountInvolved: number;
      qtyInvolved: number;
      prev: ServerEntitlement;
      next: { approvedLimitAmount: number; usedAmount: number; reservedAmount: number };
      actorId: string;
      actorRole: 'customer' | 'admin' | 'system';
      referenceId: string;
      reason: string;
    }
  ): Promise<void> {
    await client.query(
      `INSERT INTO package_limit_events (
        id, entitlement_id, order_id, account_id, event_type, amount_involved, qty_involved,
        prev_approved_amount, prev_used_amount, prev_reserved_amount,
        new_approved_amount, new_used_amount, new_reserved_amount,
        actor_id, actor_role, reference_id, reason
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        generateId('ple'),
        params.entitlementId,
        params.orderId ?? null,
        params.accountId,
        params.eventType,
        roundMoney(Math.max(0, params.amountInvolved)),
        Math.max(0, Math.floor(params.qtyInvolved)),
        roundMoney(params.prev.approvedLimitAmount),
        roundMoney(params.prev.usedAmount),
        roundMoney(params.prev.reservedAmount),
        roundMoney(params.next.approvedLimitAmount),
        roundMoney(params.next.usedAmount),
        roundMoney(params.next.reservedAmount),
        params.actorId,
        params.actorRole,
        params.referenceId,
        params.reason,
      ]
    );
  }

  private async nextOrderNumber(client: PoolClient, prefix: string): Promise<string> {
    const dayKey = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const counterKey = `${prefix.toLowerCase()}_${dayKey}`;
    const res = await client.query(
      `INSERT INTO system_counters (counter_key, prefix, current_value, updated_at)
       VALUES ($1, $2, 1, now())
       ON CONFLICT (counter_key)
       DO UPDATE SET current_value = system_counters.current_value + 1, updated_at = now()
       RETURNING current_value`,
      [counterKey, `${prefix}-${dayKey}-`]
    );
    const seq = Number(res.rows[0].current_value);
    return `${prefix}-${dayKey}-${String(seq).padStart(4, '0')}`;
  }

  private async loadOrderWithItems(client: PoolClient, orderId: string, lock = false): Promise<ServerOrder | null> {
    const ordRes = await client.query(
      `SELECT * FROM central_orders WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
      [orderId]
    );
    if (ordRes.rows.length === 0) return null;
    const itemRes = await client.query(
      `SELECT * FROM central_order_items WHERE order_id = $1 ORDER BY id ASC`,
      [orderId]
    );
    return mapOrder(ordRes.rows[0], itemRes.rows.map(mapOrderItem));
  }

  async findAccountByUserNumber(userNumber: string): Promise<ServerAccount | null> {
    const res = await this.pool.query(
      `SELECT * FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1)) LIMIT 1`,
      [userNumber]
    );
    return res.rows[0] ? mapAccount(res.rows[0]) : null;
  }

  async findAccountByIdentifier(identifier: string): Promise<ServerAccount | null> {
    const clean = identifier.trim();
    if (!clean) return null;
    const res = await this.pool.query(
      `SELECT * FROM accounts
       WHERE upper(btrim(user_number)) = upper(btrim($1))
          OR (employee_id IS NOT NULL AND upper(btrim(employee_id)) = upper(btrim($1)))
          OR (username IS NOT NULL AND lower(btrim(username)) = lower(btrim($1)))
       LIMIT 1`,
      [clean]
    );
    return res.rows[0] ? mapAccount(res.rows[0]) : null;
  }

  async findAccountById(accountId: string): Promise<ServerAccount | null> {
    const res = await this.pool.query(`SELECT * FROM accounts WHERE id = $1 LIMIT 1`, [accountId]);
    return res.rows[0] ? mapAccount(res.rows[0]) : null;
  }

  async recordLoginSuccess(accountId: string): Promise<void> {
    await this.pool.query(
      `UPDATE accounts SET last_login_at = now(), updated_at = now() WHERE id = $1`,
      [accountId]
    );
  }

  async ensureBootstrapAdmin(params: {
    userNumber: string;
    passwordHash: string;
    fullName?: string;
    phone?: string;
    email?: string;
  }): Promise<StoreActionResult<{ account: ServerAccount; action: 'created' | 'unchanged' }>> {
    const normalizedUserNumber = params.userNumber.trim().toUpperCase();
    if (!normalizedUserNumber || normalizedUserNumber.length > 64) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_ADMIN_USER_NUMBER',
        error: 'Valid ADMIN_USER_NUMBER (1-64 characters) is required.',
      };
    }
    if (!params.passwordHash || !params.passwordHash.startsWith('$scrypt$')) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PASSWORD_HASH',
        error: 'Bootstrap Admin password hash must be a server-generated scrypt hash.',
      };
    }

    return this.withTx(async (client) => {
      // Serialize concurrent bootstrap attempts for the same normalized user_number
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtext('eleva_bootstrap_admin:' || $1))`,
        [normalizedUserNumber]
      );

      const existingRes = await client.query(
        `SELECT * FROM accounts
         WHERE upper(btrim(user_number)) = upper(btrim($1))
         LIMIT 1
         FOR UPDATE`,
        [normalizedUserNumber]
      );

      if (existingRes.rows.length > 0) {
        const existing = mapAccount(existingRes.rows[0]);
        if (existing.role !== 'admin' || existing.status !== 'active' || existing.isArchived) {
          return {
            ok: false,
            status: 409,
            code: 'ADMIN_BOOTSTRAP_CONFLICT',
            error:
              'An existing non-admin, inactive, or archived account already uses ADMIN_USER_NUMBER. Refusing to overwrite or escalate it.',
          };
        }
        // Preserve existing active Admin password hash and records untouched
        return {
          ok: true,
          status: 200,
          data: { account: existing, action: 'unchanged' as const },
        };
      }

      const id = generateId('adm');
      const fullName = (params.fullName || 'Eleva Administrator').trim().slice(0, 120);
      const phone = (params.phone || '0000000000').trim().slice(0, 32);
      const email = params.email ? params.email.trim().slice(0, 128) : null;

      const insertRes = await client.query(
        `INSERT INTO accounts (
          id, user_number, role, admin_role_code, full_name, business_name, phone, email,
          package_category, pricing_category, payment_verified, payment_verified_at,
          payment_verified_by, password_hash, password_updated_at, must_change_password,
          legacy_migration_required, status, approval_status, is_archived, created_by
        ) VALUES (
          $1, $2, 'admin', 'super_admin', $3, 'ELEVA TEXTILE PVT LTD', $4, $5,
          'F', 'cat3', true, now(),
          'env_bootstrap', $6, now(), false,
          false, 'active', 'approved', false, 'env_bootstrap'
        )
        RETURNING *`,
        [id, normalizedUserNumber, fullName, phone, email, params.passwordHash]
      );

      const created = mapAccount(insertRes.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'system',
        actorId: 'env_bootstrap',
        actorRole: 'system',
        action: 'ADMIN_BOOTSTRAP_CREATED',
        entityType: 'accounts',
        entityId: created.id,
        after: {
          userNumber: created.userNumber,
          role: created.role,
          adminRoleCode: created.adminRoleCode,
          status: created.status,
          source: 'environment_bootstrap',
        },
      });

      return {
        ok: true,
        status: 201,
        data: { account: created, action: 'created' as const },
      };
    });
  }

  /**
   * Returns total count of ALL admin-role accounts regardless of status/archive state.
   * Used to enforce one-time initial owner claim (permanently locked once >= 1 admin exists).
   */
  async countAdminAccounts(): Promise<number> {
    const res = await this.pool.query(
      `SELECT COUNT(*)::int AS cnt FROM accounts WHERE role = 'admin'`
    );
    return Number(res.rows[0]?.cnt ?? 0);
  }

  /**
   * Atomic, permanently locked one-time initial owner account claim.
   * Succeeds ONLY when PostgreSQL contains ZERO accounts with role = 'admin'.
   * Strictly creates ELEVA-OWNER with explicit super_admin permissions and never
   * logs plaintext passwords or password hashes.
   */
  async claimInitialOwnerAdmin(params: {
    userNumber: string;
    passwordHash: string;
    fullName?: string;
    phone?: string;
    email?: string;
    ipAddress?: string;
  }): Promise<StoreActionResult<{ account: ServerAccount }>> {
    const normalizedUserNumber = params.userNumber.trim().toUpperCase();
    if (normalizedUserNumber !== 'ELEVA-OWNER') {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_OWNER_USER_ID',
        error: 'Initial owner setup is restricted to Admin User ID ELEVA-OWNER.',
      };
    }
    if (!params.passwordHash || !params.passwordHash.startsWith('$scrypt$')) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PASSWORD_HASH',
        error: 'Owner password hash must be a server-generated salted scrypt hash.',
      };
    }

    return this.withTx(async (client) => {
      // Global advisory lock serializes concurrent claim attempts
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('eleva_initial_owner_claim'))`);

      const countRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM accounts WHERE role = 'admin'`
      );
      if (Number(countRes.rows[0]?.cnt ?? 0) > 0) {
        return {
          ok: false,
          status: 409,
          code: 'ADMIN_ALREADY_CLAIMED',
          error: 'One-time owner setup is permanently locked because an Admin account already exists.',
        };
      }

      const conflictRes = await client.query(
        `SELECT id, role FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1)) LIMIT 1 FOR UPDATE`,
        [normalizedUserNumber]
      );
      if (conflictRes.rows.length > 0) {
        return {
          ok: false,
          status: 409,
          code: 'ADMIN_CLAIM_CONFLICT',
          error: 'An existing non-admin account already uses ELEVA-OWNER. Refusing to overwrite or escalate it.',
        };
      }

      const id = generateId('adm');
      const fullName = (params.fullName || 'ELEVA Owner').trim().slice(0, 120);
      const phone = (params.phone || '0000000000').trim().slice(0, 32);
      const email = params.email ? params.email.trim().slice(0, 128) : null;

      const insertRes = await client.query(
        `INSERT INTO accounts (
          id, user_number, role, admin_role_code, full_name, business_name, phone, email,
          package_category, pricing_category, payment_verified, payment_verified_at,
          payment_verified_by, password_hash, password_updated_at, must_change_password,
          legacy_migration_required, status, approval_status, is_archived, created_by
        ) VALUES (
          $1, $2, 'admin', 'super_admin', $3, 'ELEVA TEXTILE PVT LTD', $4, $5,
          'F', 'cat3', true, now(),
          'one_time_owner_claim', $6, now(), false,
          false, 'active', 'approved', false, 'one_time_owner_claim'
        )
        RETURNING *`,
        [id, normalizedUserNumber, fullName, phone, email, params.passwordHash]
      );

      // Clear any stale login rate-limit entries for ELEVA-OWNER
      await client.query(
        `DELETE FROM auth_rate_limits WHERE bucket_key LIKE $1`,
        [`admin_login:%:${normalizedUserNumber}`]
      );

      const created = mapAccount(insertRes.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'system',
        actorId: 'one_time_owner_claim',
        actorRole: 'system',
        action: 'ADMIN_OWNER_CLAIMED',
        entityType: 'accounts',
        entityId: created.id,
        after: {
          userNumber: created.userNumber,
          role: created.role,
          adminRoleCode: created.adminRoleCode,
          status: created.status,
          approvalStatus: created.approvalStatus,
          source: 'one_time_owner_claim',
          ipAddress: params.ipAddress || null,
        },
      });

      return {
        ok: true,
        status: 201,
        data: { account: created },
      };
    });
  }

  /**
   * Dedicated Admin credential rotation/recovery operation (CLI-only — never exposed on HTTP).
   * Atomically updates/creates the target Admin with explicit super_admin permissions,
   * revokes ALL active sessions for admin accounts, optionally archives superseded admins,
   * clears stale rate limits for the target ID, and appends a password-free audit record.
   */
  async rotateAdminCredential(params: {
    targetUserNumber: string;
    passwordHash: string;
    actorId: string;
    reason: string;
    archiveSupersededAdmins?: boolean;
    fullName?: string;
    phone?: string;
    email?: string;
  }): Promise<
    StoreActionResult<{
      account: ServerAccount;
      action: 'created' | 'rotated';
      revokedSessionCount: number;
      archivedAdminIds: string[];
    }>
  > {
    const normalizedUserNumber = params.targetUserNumber.trim().toUpperCase();
    if (!normalizedUserNumber || normalizedUserNumber.length > 64) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_ADMIN_USER_NUMBER',
        error: 'Valid Admin User ID (1-64 characters) is required.',
      };
    }
    if (!params.passwordHash || !params.passwordHash.startsWith('$scrypt$')) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PASSWORD_HASH',
        error: 'Admin password hash must be a server-generated salted scrypt hash.',
      };
    }

    return this.withTx(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('eleva_admin_credential_reset'))`);

      const existingRes = await client.query(
        `SELECT * FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1)) LIMIT 1 FOR UPDATE`,
        [normalizedUserNumber]
      );

      let account: ServerAccount;
      let action: 'created' | 'rotated';
      let beforeState: Record<string, unknown> | undefined;

      if (existingRes.rows.length > 0) {
        const existing = mapAccount(existingRes.rows[0]);
        if (existing.role !== 'admin') {
          return {
            ok: false,
            status: 409,
            code: 'ADMIN_RESET_CONFLICT',
            error: `Account ${existing.userNumber} is not an admin account (role: ${existing.role}). Refusing to escalate.`,
          };
        }
        beforeState = {
          userNumber: existing.userNumber,
          role: existing.role,
          adminRoleCode: existing.adminRoleCode ?? null,
          status: existing.status,
          approvalStatus: existing.approvalStatus,
          isArchived: existing.isArchived,
        };
        const updRes = await client.query(
          `UPDATE accounts
           SET password_hash = $2,
               password_updated_at = now(),
               admin_role_code = 'super_admin',
               status = 'active',
               approval_status = 'approved',
               is_archived = false,
               must_change_password = false,
               temp_password_expires_at = NULL,
               updated_at = now()
           WHERE id = $1
           RETURNING *`,
          [existing.id, params.passwordHash]
        );
        account = mapAccount(updRes.rows[0]);
        action = 'rotated';
      } else {
        const id = generateId('adm');
        const fullName = (params.fullName || 'ELEVA Owner').trim().slice(0, 120);
        const phone = (params.phone || '0000000000').trim().slice(0, 32);
        const email = params.email ? params.email.trim().slice(0, 128) : null;
        const insRes = await client.query(
          `INSERT INTO accounts (
            id, user_number, role, admin_role_code, full_name, business_name, phone, email,
            package_category, pricing_category, payment_verified, payment_verified_at,
            payment_verified_by, password_hash, password_updated_at, must_change_password,
            legacy_migration_required, status, approval_status, is_archived, created_by
          ) VALUES (
            $1, $2, 'admin', 'super_admin', $3, 'ELEVA TEXTILE PVT LTD', $4, $5,
            'F', 'cat3', true, now(),
            $6, $7, now(), false,
            false, 'active', 'approved', false, $6
          )
          RETURNING *`,
          [id, normalizedUserNumber, fullName, phone, email, params.actorId, params.passwordHash]
        );
        account = mapAccount(insRes.rows[0]);
        action = 'created';
      }

      // Transactionally revoke ALL active sessions across ALL admin accounts
      const revokeRes = await client.query(
        `UPDATE auth_sessions
         SET revoked_at = now()
         WHERE revoked_at IS NULL
           AND account_id IN (SELECT id FROM accounts WHERE role = 'admin')`
      );
      const revokedSessionCount = Number(revokeRes.rowCount ?? 0);

      // Optionally archive superseded admin accounts (never deletes historical rows)
      const archivedAdminIds: string[] = [];
      if (params.archiveSupersededAdmins) {
        const archRes = await client.query(
          `UPDATE accounts
           SET status = 'inactive',
               is_archived = true,
               updated_at = now()
           WHERE role = 'admin'
             AND id <> $1
             AND (status = 'active' OR is_archived = false)
           RETURNING id`,
          [account.id]
        );
        for (const r of archRes.rows) archivedAdminIds.push(String(r.id));
      }

      // Clear stale failed login buckets for the rotated Admin ID
      await client.query(
        `DELETE FROM auth_rate_limits WHERE bucket_key LIKE $1`,
        [`admin_login:%:${normalizedUserNumber}`]
      );

      // Password-free immutable audit record
      await this.appendAuditLog(client, {
        actorType: 'system',
        actorId: params.actorId,
        actorRole: 'system',
        action: 'ADMIN_CREDENTIAL_RESET',
        entityType: 'accounts',
        entityId: account.id,
        before: {
          ...(beforeState || {}),
          revokedSessionCount,
          archivedAdminIds,
        },
        after: {
          userNumber: account.userNumber,
          role: account.role,
          adminRoleCode: account.adminRoleCode,
          status: account.status,
          approvalStatus: account.approvalStatus,
          action,
          reason: params.reason.slice(0, 240),
          revokedSessionCount,
          archivedAdminIds,
        },
      });

      return {
        ok: true,
        status: 200,
        data: { account, action, revokedSessionCount, archivedAdminIds },
      };
    });
  }

  async createCustomerAccount(params: {
    userNumber: string;
    fullName: string;
    businessName?: string;
    phone: string;
    email?: string;
    packageCategory: PackageCategory;
    pricingCategory: PricingCategory;
    treeLineHeadCode?: string;
    treeLineAlphabet?: string;
    activationCodeHash?: string | null;
    activationExpiresAt?: string | null;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      const exists = await client.query(
        `SELECT id FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1))`,
        [params.userNumber]
      );
      if (exists.rows.length > 0) {
        return { ok: false, status: 409, code: 'DUPLICATE_USER_NUMBER', error: 'User ID already exists.' };
      }
      const id = generateId('acc');
      const res = await client.query(
        `INSERT INTO accounts (
          id, user_number, role, full_name, business_name, phone, email,
          package_category, pricing_category, tree_line_head_code, tree_line_alphabet,
          payment_verified, activation_code_hash, activation_expires_at, status, approval_status
        ) VALUES ($1,$2,'customer',$3,$4,$5,$6,$7,$8,$9,$10,false,$11,$12,'pending_activation','pending')
        RETURNING *`,
        [
          id,
          params.userNumber.trim().toUpperCase(),
          params.fullName.trim(),
          params.businessName?.trim() || null,
          params.phone.trim(),
          params.email?.trim() || null,
          params.packageCategory,
          params.pricingCategory,
          params.treeLineHeadCode?.trim() || null,
          params.treeLineAlphabet?.trim().toUpperCase() || null,
          params.activationCodeHash ?? null,
          params.activationExpiresAt ?? null,
        ]
      );
      const account = mapAccount(res.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: 'admin',
        action: 'ACCOUNT_CREATED',
        entityType: 'accounts',
        entityId: account.id,
        after: sanitizeAccount(account),
      });
      return { ok: true, status: 201, data: sanitizeAccount(account) };
    });
  }

  async completePasswordSetup(params: {
    userNumber: string;
    fullName: string;
    phone: string;
    activationCode?: string;
    newPasswordHash: string;
    verifyActivationCodeFn: (code: string, hash: string | null | undefined) => Promise<boolean>;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      const res = await client.query(
        `SELECT * FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1)) FOR UPDATE`,
        [params.userNumber]
      );
      if (res.rows.length === 0) {
        return { ok: false, status: 400, code: 'SETUP_VERIFICATION_FAILED', error: 'Account details could not be verified.' };
      }
      const acc = mapAccount(res.rows[0]);
      if (acc.role !== 'customer' || acc.isArchived || acc.status === 'rejected' || acc.status === 'suspended') {
        return { ok: false, status: 403, code: 'ACCOUNT_INELIGIBLE', error: 'This account is not eligible for password setup.' };
      }
      if (!acc.paymentVerified) {
        return { ok: false, status: 403, code: 'PAYMENT_NOT_VERIFIED', error: 'Full package payment must be verified by Admin before setting up a password.' };
      }
      const normName = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
      const normPhone = (s: string) => s.replace(/\D/g, '');
      const nameMatch = normName(acc.fullName) === normName(params.fullName);
      const phoneMatch = normPhone(acc.phone) === normPhone(params.phone) && normPhone(params.phone).length >= 7;
      if (!nameMatch || !phoneMatch) {
        return { ok: false, status: 400, code: 'SETUP_VERIFICATION_FAILED', error: 'Account details could not be verified.' };
      }
      if (acc.status === 'active' && acc.passwordHash && !acc.legacyMigrationRequired && !acc.activationCodeHash) {
        return { ok: false, status: 409, code: 'PASSWORD_ALREADY_SET', error: 'This account has already been activated. Contact Administration for a password reset.' };
      }
      if (acc.activationCodeHash) {
        if (acc.activationExpiresAt && Date.now() > Date.parse(acc.activationExpiresAt)) {
          return { ok: false, status: 403, code: 'ACTIVATION_EXPIRED', error: 'Activation code expired. Contact Administration.' };
        }
        const trimmedCode = (params.activationCode || '').trim();
        if (!trimmedCode) {
          return { ok: false, status: 400, code: 'ACTIVATION_CODE_REQUIRED', error: 'A valid one-time activation code issued by Administration is required.' };
        }
        const validCode = await params.verifyActivationCodeFn(trimmedCode, acc.activationCodeHash);
        if (!validCode) {
          return { ok: false, status: 400, code: 'INVALID_ACTIVATION_CODE', error: 'Account details could not be verified.' };
        }
      } else if (acc.passwordHash && !acc.legacyMigrationRequired) {
        return { ok: false, status: 409, code: 'PASSWORD_ALREADY_SET', error: 'This account has already been activated. Contact Administration for a password reset.' };
      }

      const upd = await client.query(
        `UPDATE accounts
         SET password_hash = $2,
             password_updated_at = now(),
             legacy_migration_required = false,
             activation_code_hash = NULL,
             activation_expires_at = NULL,
             status = 'active',
             approval_status = 'approved',
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [acc.id, params.newPasswordHash]
      );
      const updated = mapAccount(upd.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'customer',
        actorId: updated.id,
        actorRole: 'customer',
        action: 'PASSWORD_SETUP_COMPLETED',
        entityType: 'accounts',
        entityId: updated.id,
        after: { userNumber: updated.userNumber, status: updated.status },
      });
      return { ok: true, status: 200, data: sanitizeAccount(updated) };
    });
  }

  async adminResetCustomerPassword(params: {
    accountId: string;
    activationCodeHash: string;
    activationExpiresAt: string;
    actorId: string;
  }): Promise<StoreActionResult<{ accountId: string; expiresAt: string }>> {
    return this.withTx(async (client) => {
      const res = await client.query(`SELECT * FROM accounts WHERE id = $1 FOR UPDATE`, [params.accountId]);
      if (res.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
      }
      await client.query(
        `UPDATE accounts
         SET password_hash = NULL,
             activation_code_hash = $2,
             activation_expires_at = $3,
             status = 'pending_activation',
             updated_at = now()
         WHERE id = $1`,
        [params.accountId, params.activationCodeHash, params.activationExpiresAt]
      );
      await client.query(
        `UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
        [params.accountId]
      );
      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: 'admin',
        action: 'ADMIN_PASSWORD_RESET',
        entityType: 'accounts',
        entityId: params.accountId,
      });
      return { ok: true, status: 200, data: { accountId: params.accountId, expiresAt: params.activationExpiresAt } };
    });
  }

  async verifyCustomerPayment(params: {
    accountId: string;
    verified: boolean;
    paymentReference?: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      const res = await client.query(`SELECT * FROM accounts WHERE id = $1 FOR UPDATE`, [params.accountId]);
      if (res.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
      }
      const prev = mapAccount(res.rows[0]);
      const upd = await client.query(
        `UPDATE accounts
         SET payment_verified = $2,
             payment_verified_at = CASE WHEN $2 THEN now() ELSE NULL END,
             payment_verified_by = CASE WHEN $2 THEN $3 ELSE NULL END,
             payment_reference = COALESCE($4, payment_reference),
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [params.accountId, params.verified, params.actorId, params.paymentReference ?? null]
      );
      const next = mapAccount(upd.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: 'admin',
        action: params.verified ? 'PAYMENT_VERIFIED' : 'PAYMENT_UNVERIFIED',
        entityType: 'accounts',
        entityId: params.accountId,
        before: { paymentVerified: prev.paymentVerified },
        after: { paymentVerified: next.paymentVerified, paymentReference: next.paymentReference },
      });
      return { ok: true, status: 200, data: sanitizeAccount(next) };
    });
  }

  async issueCustomerCredentials(params: {
    accountId?: string;
    userNumber?: string;
    fullName?: string;
    businessName?: string;
    phone?: string;
    email?: string;
    packageCategory?: PackageCategory;
    pricingCategory?: PricingCategory;
    treeLineHeadCode?: string;
    treeLineAlphabet?: string;
    paymentReference?: string;
    tempPasswordHash: string;
    tempPasswordExpiresAt: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      let existingRow: Record<string, any> | null = null;
      if (params.accountId) {
        const res = await client.query(`SELECT * FROM accounts WHERE id = $1 FOR UPDATE`, [params.accountId]);
        existingRow = res.rows[0] ?? null;
        if (!existingRow) {
          return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
        }
        if (existingRow.role !== 'customer') {
          return { ok: false, status: 400, code: 'NOT_CUSTOMER', error: 'Credentials can only be issued for customer accounts via this route.' };
        }
      } else if (params.userNumber) {
        const res = await client.query(
          `SELECT * FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1)) FOR UPDATE`,
          [params.userNumber]
        );
        existingRow = res.rows[0] ?? null;
      }

      if (existingRow) {
        if (existingRow.role !== 'customer') {
          return {
            ok: false,
            status: 409,
            code: 'ROLE_CONFLICT',
            error: 'This User ID belongs to an Admin or Employee account and cannot be overwritten as a customer.',
          };
        }
        if (!params.accountId) {
          return {
            ok: false,
            status: 409,
            code: 'DUPLICATE_USER_NUMBER',
            error: `Member ID "${existingRow.user_number}" already exists. Choose a unique Member ID or reissue credentials from that member's row.`,
          };
        }
        if (existingRow.is_archived || existingRow.status === 'suspended' || existingRow.status === 'rejected') {
          return { ok: false, status: 403, code: 'ACCOUNT_INELIGIBLE', error: 'Suspended, archived, or rejected accounts cannot be issued new credentials.' };
        }
        const resolvedUserNumber = params.userNumber
          ? params.userNumber.trim().toUpperCase()
          : existingRow.user_number;
        const upd = await client.query(
          `UPDATE accounts
           SET user_number = $2,
               payment_verified = true,
               payment_verified_at = COALESCE(payment_verified_at, now()),
               payment_verified_by = COALESCE(payment_verified_by, $3),
               payment_reference = COALESCE($4, payment_reference),
               password_hash = $5,
               password_updated_at = now(),
               must_change_password = true,
               temp_password_expires_at = $6,
               temp_password_used_at = NULL,
               legacy_migration_required = false,
               activation_code_hash = NULL,
               activation_expires_at = NULL,
               status = 'active_pending_password_change',
               approval_status = 'approved',
               updated_at = now()
           WHERE id = $1
           RETURNING *`,
          [
            existingRow.id,
            resolvedUserNumber,
            params.actorId,
            params.paymentReference ?? null,
            params.tempPasswordHash,
            params.tempPasswordExpiresAt,
          ]
        );
        await client.query(
          `UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
          [existingRow.id]
        );
        const updated = mapAccount(upd.rows[0]);
        await this.appendAuditLog(client, {
          actorType: 'admin',
          actorId: params.actorId,
          actorRole: 'admin',
          action: 'CUSTOMER_TEMP_CREDENTIALS_ISSUED',
          entityType: 'accounts',
          entityId: updated.id,
          after: {
            userNumber: updated.userNumber,
            paymentVerified: true,
            mustChangePassword: true,
            tempPasswordExpiresAt: updated.tempPasswordExpiresAt,
          },
        });
        return { ok: true, status: 200, data: sanitizeAccount(updated) };
      }

      if (!params.fullName?.trim() || !params.phone?.trim()) {
        return { ok: false, status: 400, code: 'INVALID_INPUT', error: 'Full name and phone are required to issue a new customer User ID.' };
      }
      const pkg: PackageCategory = params.packageCategory ?? 'C';
      const pricing: PricingCategory = params.pricingCategory ?? (pkg === 'C' ? 'cat1' : pkg === 'B' ? 'cat2' : 'cat3');
      let resolvedUserNumber = params.userNumber?.trim().toUpperCase() || '';
      if (!resolvedUserNumber) {
        const counterKey = `customer_uid_${pkg.toLowerCase()}`;
        const cRes = await client.query(
          `INSERT INTO system_counters (counter_key, prefix, current_value, updated_at)
           VALUES ($1, $2, 1, now())
           ON CONFLICT (counter_key)
           DO UPDATE SET current_value = system_counters.current_value + 1, updated_at = now()
           RETURNING current_value`,
          [counterKey, `ELV-${pkg}-`]
        );
        let seq = Number(cRes.rows[0].current_value);
        resolvedUserNumber = `ELV-${pkg}-${String(seq).padStart(4, '0')}`;
        while (true) {
          const check = await client.query(
            `SELECT id FROM accounts WHERE upper(btrim(user_number)) = $1 LIMIT 1`,
            [resolvedUserNumber]
          );
          if (check.rows.length === 0) break;
          seq += 1;
          resolvedUserNumber = `ELV-${pkg}-${String(seq).padStart(4, '0')}`;
        }
      }

      const id = generateId('acc');
      const ins = await client.query(
        `INSERT INTO accounts (
          id, user_number, role, full_name, business_name, phone, email,
          package_category, pricing_category, tree_line_head_code, tree_line_alphabet,
          payment_verified, payment_verified_at, payment_verified_by, payment_reference,
          password_hash, password_updated_at, must_change_password,
          temp_password_expires_at, temp_password_used_at,
          legacy_migration_required, status, approval_status, created_by
        ) VALUES (
          $1,$2,'customer',$3,$4,$5,$6,
          $7,$8,$9,$10,
          true,now(),$11,$12,
          $13,now(),true,
          $14,NULL,
          false,'active_pending_password_change','approved',$11
        ) RETURNING *`,
        [
          id,
          resolvedUserNumber,
          params.fullName.trim(),
          params.businessName?.trim() || null,
          params.phone.trim(),
          params.email?.trim() || null,
          pkg,
          pricing,
          params.treeLineHeadCode?.trim() || null,
          params.treeLineAlphabet?.trim().toUpperCase() || null,
          params.actorId,
          params.paymentReference?.trim() || null,
          params.tempPasswordHash,
          params.tempPasswordExpiresAt,
        ]
      );
      const created = mapAccount(ins.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: 'admin',
        action: 'CUSTOMER_TEMP_CREDENTIALS_ISSUED',
        entityType: 'accounts',
        entityId: created.id,
        after: {
          userNumber: created.userNumber,
          packageCategory: created.packageCategory,
          paymentVerified: true,
          mustChangePassword: true,
          tempPasswordExpiresAt: created.tempPasswordExpiresAt,
        },
      });
      return { ok: true, status: 201, data: sanitizeAccount(created) };
    });
  }

  async resetCustomerTempPassword(params: {
    accountId: string;
    tempPasswordHash: string;
    tempPasswordExpiresAt: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      const res = await client.query(`SELECT * FROM accounts WHERE id = $1 FOR UPDATE`, [params.accountId]);
      if (res.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
      }
      const acc = mapAccount(res.rows[0]);
      if (acc.role !== 'customer') {
        return { ok: false, status: 400, code: 'NOT_CUSTOMER', error: 'This route resets customer accounts only.' };
      }
      if (!acc.paymentVerified) {
        return { ok: false, status: 403, code: 'PAYMENT_NOT_VERIFIED', error: 'Full package payment must be verified before issuing a temporary password.' };
      }
      if (acc.isArchived || acc.status === 'suspended' || acc.status === 'rejected') {
        return { ok: false, status: 403, code: 'ACCOUNT_INELIGIBLE', error: 'Suspended or archived accounts cannot receive a temporary password.' };
      }
      const upd = await client.query(
        `UPDATE accounts
         SET password_hash = $2,
             password_updated_at = now(),
             must_change_password = true,
             temp_password_expires_at = $3,
             temp_password_used_at = NULL,
             activation_code_hash = NULL,
             activation_expires_at = NULL,
             status = 'active_pending_password_change',
             approval_status = 'approved',
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [params.accountId, params.tempPasswordHash, params.tempPasswordExpiresAt]
      );
      await client.query(
        `UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
        [params.accountId]
      );
      const updated = mapAccount(upd.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: 'admin',
        action: 'CUSTOMER_TEMP_PASSWORD_RESET',
        entityType: 'accounts',
        entityId: updated.id,
        after: {
          userNumber: updated.userNumber,
          mustChangePassword: true,
          tempPasswordExpiresAt: updated.tempPasswordExpiresAt,
        },
      });
      return { ok: true, status: 200, data: sanitizeAccount(updated) };
    });
  }

  async listCustomers(filter: { search?: string; status?: string }): Promise<SafeAccountProfile[]> {
    const conditions: string[] = [`role = 'customer'`, `is_archived = false`];
    const params: unknown[] = [];
    const q = (filter.search || '').trim();
    if (q) {
      params.push(`%${q.toLowerCase()}%`);
      const idx = params.length;
      conditions.push(
        `(lower(user_number) LIKE $${idx} OR lower(full_name) LIKE $${idx} OR lower(COALESCE(business_name, '')) LIKE $${idx} OR lower(phone) LIKE $${idx} OR lower(COALESCE(email, '')) LIKE $${idx})`
      );
    }
    const statusFilter = (filter.status || '').trim().toLowerCase();
    if (statusFilter && statusFilter !== 'all') {
      params.push(statusFilter);
      conditions.push(`status = $${params.length}`);
    }
    const res = await this.pool.query(
      `SELECT * FROM accounts WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC LIMIT 500`,
      params
    );
    return res.rows.map((r) => sanitizeAccount(mapAccount(r)));
  }

  async completeMemberProfile(params: {
    accountId: string;
    fullName: string;
    phone: string;
    email?: string;
    businessName?: string;
    address: string;
    city: string;
    state: string;
    postalCode: string;
    alternatePhone?: string;
    nomineeName?: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      const res = await client.query(`SELECT * FROM accounts WHERE id = $1 FOR UPDATE`, [params.accountId]);
      if (res.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Account not found.' };
      }
      const acc = mapAccount(res.rows[0]);
      if (acc.isArchived || acc.status === 'inactive' || acc.status === 'suspended' || acc.status === 'rejected') {
        return { ok: false, status: 403, code: 'ACCOUNT_INACTIVE', error: 'Account is inactive. Please contact Administration.' };
      }
      if (acc.mustChangePassword) {
        return {
          ok: false,
          status: 403,
          code: 'PASSWORD_CHANGE_REQUIRED',
          error: 'Please change your temporary password before completing your profile.',
        };
      }
      const upd = await client.query(
        `UPDATE accounts
         SET full_name = $2,
             phone = $3,
             email = $4,
             business_name = $5,
             address = $6,
             city = $7,
             state = $8,
             postal_code = $9,
             alternate_phone = $10,
             nominee_name = $11,
             profile_completed_at = COALESCE(profile_completed_at, now()),
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [
          params.accountId,
          params.fullName.trim(),
          params.phone.trim(),
          params.email?.trim() || null,
          params.businessName?.trim() || null,
          params.address.trim(),
          params.city.trim(),
          params.state.trim(),
          params.postalCode.trim(),
          params.alternatePhone?.trim() || null,
          params.nomineeName?.trim() || null,
        ]
      );
      const updated = mapAccount(upd.rows[0]);
      await this.appendAuditLog(client, {
        actorType: updated.role === 'admin' ? 'admin' : 'customer',
        actorId: params.actorId,
        actorRole: updated.role,
        action: 'MEMBER_PROFILE_COMPLETED',
        entityType: 'accounts',
        entityId: updated.id,
        after: {
          userNumber: updated.userNumber,
          city: updated.city,
          state: updated.state,
          profileCompletedAt: updated.profileCompletedAt,
        },
      });
      return { ok: true, status: 200, data: sanitizeAccount(updated) };
    });
  }

  async setCustomerAccountStatus(params: {
    accountId: string;
    status: 'active' | 'suspended' | 'inactive';
    reason?: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      const res = await client.query(`SELECT * FROM accounts WHERE id = $1 FOR UPDATE`, [params.accountId]);
      if (res.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
      }
      const acc = mapAccount(res.rows[0]);
      if (acc.role !== 'customer') {
        return { ok: false, status: 400, code: 'NOT_CUSTOMER', error: 'This route updates customer status only.' };
      }
      const upd = await client.query(
        `UPDATE accounts SET status = $2, updated_at = now() WHERE id = $1 RETURNING *`,
        [params.accountId, params.status]
      );
      if (params.status !== 'active') {
        await client.query(
          `UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
          [params.accountId]
        );
      }
      const updated = mapAccount(upd.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: 'admin',
        action: params.status === 'active' ? 'CUSTOMER_REACTIVATED' : 'CUSTOMER_STATUS_UPDATED',
        entityType: 'accounts',
        entityId: updated.id,
        before: { status: acc.status },
        after: { status: updated.status, reason: params.reason ?? null },
      });
      return { ok: true, status: 200, data: sanitizeAccount(updated) };
    });
  }

  async completeForcedPasswordChange(params: {
    accountId: string;
    newPasswordHash: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      const res = await client.query(`SELECT * FROM accounts WHERE id = $1 FOR UPDATE`, [params.accountId]);
      if (res.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Account not found.' };
      }
      const acc = mapAccount(res.rows[0]);
      if (acc.isArchived || acc.status === 'inactive' || acc.status === 'suspended' || acc.status === 'rejected') {
        return { ok: false, status: 403, code: 'ACCOUNT_INACTIVE', error: 'Account is inactive. Please contact Administration.' };
      }
      const upd = await client.query(
        `UPDATE accounts
         SET password_hash = $2,
             password_updated_at = now(),
             legacy_migration_required = false,
             must_change_password = false,
             temp_password_expires_at = NULL,
             temp_password_used_at = now(),
             status = 'active',
             approval_status = 'approved',
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [params.accountId, params.newPasswordHash]
      );
      await client.query(
        `UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
        [params.accountId]
      );
      const updated = mapAccount(upd.rows[0]);
      await this.appendAuditLog(client, {
        actorType: updated.role === 'admin' ? 'admin' : 'customer',
        actorId: params.actorId,
        actorRole: updated.role,
        action: 'PASSWORD_CHANGED',
        entityType: 'accounts',
        entityId: updated.id,
        after: { userNumber: updated.userNumber, employeeId: updated.employeeId, mustChangePassword: false, status: updated.status },
      });
      return { ok: true, status: 200, data: sanitizeAccount(updated) };
    });
  }

  private normalizeUsernameBase(fullName: string): string {
    const cleaned = fullName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, '')
      .replace(/\s+/g, '.');
    return cleaned.slice(0, 28) || 'employee';
  }

  async listEmployees(filter: { search?: string }): Promise<SafeAccountProfile[]> {
    const q = (filter.search || '').trim();
    if (q) {
      const pattern = `%${q.toLowerCase()}%`;
      const res = await this.pool.query(
        `SELECT * FROM accounts
         WHERE role = 'employee' AND is_archived = false
           AND (
             lower(full_name) LIKE $1
             OR lower(COALESCE(username, '')) LIKE $1
             OR lower(COALESCE(employee_id, '')) LIKE $1
             OR lower(user_number) LIKE $1
             OR lower(COALESCE(employee_role, '')) LIKE $1
             OR lower(COALESCE(department, '')) LIKE $1
           )
         ORDER BY created_at DESC`,
        [pattern]
      );
      return res.rows.map((r) => sanitizeAccount(mapAccount(r)));
    }
    const res = await this.pool.query(
      `SELECT * FROM accounts WHERE role = 'employee' AND is_archived = false ORDER BY created_at DESC`
    );
    return res.rows.map((r) => sanitizeAccount(mapAccount(r)));
  }

  async createEmployeeAccount(params: {
    fullName: string;
    phone: string;
    employeeRole: string;
    department?: string;
    employeeId?: string;
    username?: string;
    passwordHash: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      const cleanName = params.fullName.trim().replace(/\s+/g, ' ');
      const cleanPhoneDigits = params.phone.replace(/\D/g, '');
      const cleanRole = params.employeeRole.trim();
      const cleanDept = params.department?.trim() || cleanRole;

      // Prevent duplicate employee by matching Employee ID or Username (when provided)
      let resolvedEmpId = (params.employeeId || '').trim().toUpperCase();
      if (resolvedEmpId) {
        const dupId = await client.query(
          `SELECT id FROM accounts WHERE upper(btrim(employee_id)) = $1 OR upper(btrim(user_number)) = $1 LIMIT 1`,
          [resolvedEmpId]
        );
        if (dupId.rows.length > 0) {
          return { ok: false, status: 409, code: 'DUPLICATE_EMPLOYEE_ID', error: 'An account with this Employee ID already exists.' };
        }
      } else {
        // Generate unique sequential Employee ID using system_counters
        const counter = await client.query(
          `INSERT INTO system_counters (counter_key, prefix, current_value, updated_at)
           VALUES ('employee_id', 'EMP-', 1, now())
           ON CONFLICT (counter_key)
           DO UPDATE SET current_value = system_counters.current_value + 1, updated_at = now()
           RETURNING current_value`
        );
        let seq = Number(counter.rows[0].current_value);
        resolvedEmpId = `EMP-${String(seq).padStart(4, '0')}`;
        while (true) {
          const check = await client.query(
            `SELECT id FROM accounts WHERE upper(btrim(employee_id)) = $1 OR upper(btrim(user_number)) = $1 LIMIT 1`,
            [resolvedEmpId]
          );
          if (check.rows.length === 0) break;
          seq += 1;
          resolvedEmpId = `EMP-${String(seq).padStart(4, '0')}`;
        }
      }

      let resolvedUsername = (params.username || '').trim().toLowerCase();
      if (resolvedUsername) {
        const dupUser = await client.query(
          `SELECT id FROM accounts WHERE lower(btrim(username)) = $1 LIMIT 1`,
          [resolvedUsername]
        );
        if (dupUser.rows.length > 0) {
          return { ok: false, status: 409, code: 'DUPLICATE_USERNAME', error: 'This username is already taken. Please choose another.' };
        }
      } else {
        const base = this.normalizeUsernameBase(cleanName);
        resolvedUsername = base;
        let suffix = 1;
        while (true) {
          const check = await client.query(
            `SELECT id FROM accounts WHERE lower(btrim(username)) = $1 LIMIT 1`,
            [resolvedUsername]
          );
          if (check.rows.length === 0) break;
          suffix += 1;
          resolvedUsername = `${base}${suffix}`;
        }
      }

      // Prevent accidental duplicate active employee with same name + phone
      if (cleanPhoneDigits.length >= 7) {
        const dupPerson = await client.query(
          `SELECT id FROM accounts
           WHERE role = 'employee' AND is_archived = false
             AND lower(regexp_replace(btrim(full_name), '\\s+', ' ', 'g')) = lower($1)
             AND regexp_replace(phone, '\\D', '', 'g') = $2
           LIMIT 1`,
          [cleanName, cleanPhoneDigits]
        );
        if (dupPerson.rows.length > 0) {
          return {
            ok: false,
            status: 409,
            code: 'DUPLICATE_EMPLOYEE',
            error: 'An employee account with this name and mobile number already exists.',
          };
        }
      }

      const id = generateId('emp');
      const res = await client.query(
        `INSERT INTO accounts (
          id, user_number, employee_id, username, role,
          full_name, phone, department, employee_role,
          package_category, pricing_category,
          payment_verified, password_hash, password_updated_at,
          legacy_migration_required, must_change_password,
          status, approval_status, created_by
        ) VALUES ($1,$2,$3,$4,'employee',$5,$6,$7,$8,'C','cat1',true,$9,now(),false,true,'active_pending_password_change','approved',$10)
        RETURNING *`,
        [
          id,
          resolvedEmpId,
          resolvedEmpId,
          resolvedUsername,
          cleanName,
          params.phone.trim(),
          cleanDept,
          cleanRole,
          params.passwordHash,
          params.actorId,
        ]
      );
      const created = mapAccount(res.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: 'admin',
        action: 'EMPLOYEE_ACCOUNT_CREATED',
        entityType: 'accounts',
        entityId: created.id,
        after: {
          employeeId: created.employeeId,
          username: created.username,
          fullName: created.fullName,
          employeeRole: created.employeeRole,
          department: created.department,
          status: created.status,
          mustChangePassword: true,
        },
      });
      return { ok: true, status: 201, data: sanitizeAccount(created) };
    });
  }

  async setEmployeeAccountStatus(params: {
    accountId: string;
    active: boolean;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      const res = await client.query(
        `SELECT * FROM accounts WHERE id = $1 AND role = 'employee' FOR UPDATE`,
        [params.accountId]
      );
      if (res.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Employee account not found.' };
      }
      const prev = mapAccount(res.rows[0]);
      const nextStatus = params.active
        ? prev.mustChangePassword
          ? 'active_pending_password_change'
          : 'active'
        : 'inactive';
      const upd = await client.query(
        `UPDATE accounts SET status = $2, updated_at = now() WHERE id = $1 RETURNING *`,
        [params.accountId, nextStatus]
      );
      if (!params.active) {
        await client.query(
          `UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
          [params.accountId]
        );
      }
      const next = mapAccount(upd.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: 'admin',
        action: params.active ? 'EMPLOYEE_ACCOUNT_ACTIVATED' : 'EMPLOYEE_ACCOUNT_DEACTIVATED',
        entityType: 'accounts',
        entityId: next.id,
        before: { status: prev.status },
        after: { status: next.status },
      });
      return { ok: true, status: 200, data: sanitizeAccount(next) };
    });
  }

  async resetEmployeePassword(params: {
    accountId: string;
    tempPasswordHash: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      const res = await client.query(
        `SELECT * FROM accounts WHERE id = $1 AND role = 'employee' FOR UPDATE`,
        [params.accountId]
      );
      if (res.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Employee account not found.' };
      }
      const upd = await client.query(
        `UPDATE accounts
         SET password_hash = $2,
             password_updated_at = now(),
             must_change_password = true,
             status = 'active_pending_password_change',
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [params.accountId, params.tempPasswordHash]
      );
      await client.query(
        `UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
        [params.accountId]
      );
      const updated = mapAccount(upd.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: 'admin',
        action: 'EMPLOYEE_PASSWORD_RESET',
        entityType: 'accounts',
        entityId: updated.id,
        after: { status: updated.status, mustChangePassword: true },
      });
      return { ok: true, status: 200, data: sanitizeAccount(updated) };
    });
  }

  async forceEmployeePasswordChange(params: {
    accountId: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    return this.withTx(async (client) => {
      const res = await client.query(
        `SELECT * FROM accounts WHERE id = $1 AND role = 'employee' FOR UPDATE`,
        [params.accountId]
      );
      if (res.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Employee account not found.' };
      }
      const upd = await client.query(
        `UPDATE accounts
         SET must_change_password = true,
             status = CASE WHEN status = 'inactive' THEN 'inactive' ELSE 'active_pending_password_change' END,
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [params.accountId]
      );
      await client.query(
        `UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
        [params.accountId]
      );
      const updated = mapAccount(upd.rows[0]);
      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: 'admin',
        action: 'EMPLOYEE_FORCE_PASSWORD_CHANGE',
        entityType: 'accounts',
        entityId: updated.id,
        after: { status: updated.status, mustChangePassword: true },
      });
      return { ok: true, status: 200, data: sanitizeAccount(updated) };
    });
  }

  async createSession(params: {
    accountId: string;
    role: ServerRole;
    tokenHash: string;
    csrfTokenHash: string;
    ipAddress?: string;
    userAgent?: string;
    expiresAt: string;
  }): Promise<ServerSession> {
    const id = generateId('ses');
    const res = await this.pool.query(
      `INSERT INTO auth_sessions (id, token_hash, account_id, role, csrf_token_hash, ip_address, user_agent, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [id, params.tokenHash, params.accountId, params.role, params.csrfTokenHash, params.ipAddress ?? null, params.userAgent ?? null, params.expiresAt]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      tokenHash: r.token_hash,
      accountId: r.account_id,
      role: r.role,
      csrfTokenHash: r.csrf_token_hash,
      ipAddress: r.ip_address ?? null,
      userAgent: r.user_agent ?? null,
      expiresAt: toIso(r.expires_at),
      revokedAt: toIsoOrNull(r.revoked_at),
      lastSeenAt: toIso(r.last_seen_at),
      createdAt: toIso(r.created_at),
    };
  }

  async findActiveSessionByTokenHash(tokenHash: string): Promise<{ session: ServerSession; account: ServerAccount } | null> {
    const res = await this.pool.query(
      `SELECT s.*, a.id AS a_id, a.user_number, a.role AS a_role, a.full_name, a.business_name,
              a.phone, a.email, a.address, a.city, a.state, a.postal_code, a.alternate_phone, a.nominee_name,
              a.profile_completed_at, a.package_category, a.pricing_category, a.tree_line_head_code,
              a.tree_line_alphabet, a.payment_verified, a.payment_verified_at, a.payment_verified_by,
              a.payment_reference, a.legacy_migration_required, a.status, a.approval_status, a.is_archived,
              a.employee_id, a.username, a.department, a.employee_role, a.must_change_password,
              a.created_by, a.last_login_at,
              a.created_at AS a_created_at, a.updated_at AS a_updated_at
       FROM auth_sessions s
       JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = $1
         AND s.revoked_at IS NULL
         AND s.expires_at > now()
         AND a.is_archived = false
         AND a.status NOT IN ('inactive', 'suspended', 'rejected', 'archived')
       LIMIT 1`,
      [tokenHash]
    );
    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      session: {
        id: r.id,
        tokenHash: r.token_hash,
        accountId: r.account_id,
        role: r.role,
        csrfTokenHash: r.csrf_token_hash,
        ipAddress: r.ip_address ?? null,
        userAgent: r.user_agent ?? null,
        expiresAt: toIso(r.expires_at),
        revokedAt: toIsoOrNull(r.revoked_at),
        lastSeenAt: toIso(r.last_seen_at),
        createdAt: toIso(r.created_at),
      },
      account: mapAccount({
        ...r,
        id: r.a_id,
        role: r.a_role,
        created_at: r.a_created_at,
        updated_at: r.a_updated_at,
      }),
    };
  }

  async revokeSessionByTokenHash(tokenHash: string): Promise<void> {
    await this.pool.query(`UPDATE auth_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`, [tokenHash]);
  }

  async revokeAllSessionsForAccount(accountId: string): Promise<void> {
    await this.pool.query(`UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`, [accountId]);
  }

  async checkRateLimit(bucketKey: string, maxAttempts: number, windowMs: number, _lockMs: number): Promise<RateLimitCheckResult> {
    const res = await this.pool.query(`SELECT * FROM auth_rate_limits WHERE bucket_key = $1`, [bucketKey]);
    if (res.rows.length === 0) return { allowed: true, retryAfterSeconds: 0, attemptCount: 0 };
    const r = res.rows[0];
    const now = Date.now();
    if (r.locked_until && Date.parse(r.locked_until) > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((Date.parse(r.locked_until) - now) / 1000),
        attemptCount: Number(r.attempt_count),
      };
    }
    if (now - Date.parse(r.window_started_at) > windowMs) {
      return { allowed: true, retryAfterSeconds: 0, attemptCount: 0 };
    }
    const count = Number(r.attempt_count);
    return { allowed: count < maxAttempts, retryAfterSeconds: 0, attemptCount: count };
  }

  async recordRateLimitFailure(bucketKey: string, maxAttempts: number, windowMs: number, lockMs: number): Promise<RateLimitCheckResult> {
    return this.withTx(async (client) => {
      const now = new Date();
      const res = await client.query(`SELECT * FROM auth_rate_limits WHERE bucket_key = $1 FOR UPDATE`, [bucketKey]);
      if (res.rows.length === 0 || now.getTime() - Date.parse(res.rows[0].window_started_at) > windowMs) {
        await client.query(
          `INSERT INTO auth_rate_limits (bucket_key, attempt_count, window_started_at, locked_until, updated_at)
           VALUES ($1, 1, $2, NULL, $2)
           ON CONFLICT (bucket_key) DO UPDATE SET attempt_count = 1, window_started_at = $2, locked_until = NULL, updated_at = $2`,
          [bucketKey, now.toISOString()]
        );
        return { allowed: 1 < maxAttempts, retryAfterSeconds: 0, attemptCount: 1 };
      }
      const nextCount = Number(res.rows[0].attempt_count) + 1;
      const lockedUntil = nextCount >= maxAttempts ? new Date(now.getTime() + lockMs).toISOString() : null;
      await client.query(
        `UPDATE auth_rate_limits SET attempt_count = $2, locked_until = $3, updated_at = $4 WHERE bucket_key = $1`,
        [bucketKey, nextCount, lockedUntil, now.toISOString()]
      );
      return {
        allowed: !lockedUntil,
        retryAfterSeconds: lockedUntil ? Math.ceil(lockMs / 1000) : 0,
        attemptCount: nextCount,
      };
    });
  }

  async clearRateLimit(bucketKey: string): Promise<void> {
    await this.pool.query(`DELETE FROM auth_rate_limits WHERE bucket_key = $1`, [bucketKey]);
  }

  async getEntitlementForAccount(accountId: string): Promise<ServerEntitlement | null> {
    const res = await this.pool.query(
      `SELECT * FROM customer_entitlements WHERE account_id = $1 ORDER BY updated_at DESC LIMIT 1`,
      [accountId]
    );
    return res.rows[0] ? mapEntitlement(res.rows[0]) : null;
  }

  async configureCustomerLimit(params: {
    accountId: string;
    approvedLimitAmount: number;
    maxTotalQuantity?: number | null;
    validFrom?: string | null;
    validUntil?: string | null;
    renewalPeriod?: 'monthly' | 'quarterly' | 'annual' | 'none';
    actorId: string;
    reason: string;
  }): Promise<StoreActionResult<ServerLimitSummary>> {
    return this.withTx(async (client) => {
      const accRes = await client.query(`SELECT * FROM accounts WHERE id = $1 FOR UPDATE`, [params.accountId]);
      if (accRes.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
      }
      const acc = mapAccount(accRes.rows[0]);
      const entRes = await client.query(
        `SELECT * FROM customer_entitlements WHERE account_id = $1 AND package_category = $2 FOR UPDATE`,
        [acc.id, acc.packageCategory]
      );
      const nextApproved = roundMoney(Math.max(0, params.approvedLimitAmount));
      let ent: ServerEntitlement;
      let prev: ServerEntitlement;

      if (entRes.rows.length === 0) {
        const id = `${acc.id}::${acc.packageCategory}`;
        const ins = await client.query(
          `INSERT INTO customer_entitlements (
            id, account_id, package_category, approved_limit_amount, max_total_quantity,
            valid_from, valid_until, renewal_period
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
          [
            id,
            acc.id,
            acc.packageCategory,
            nextApproved,
            params.maxTotalQuantity ?? null,
            params.validFrom ?? null,
            params.validUntil ?? null,
            params.renewalPeriod ?? 'none',
          ]
        );
        ent = mapEntitlement(ins.rows[0]);
        prev = { ...ent, approvedLimitAmount: 0 };
      } else {
        prev = mapEntitlement(entRes.rows[0]);
        if (nextApproved > 0 && prev.usedAmount + prev.reservedAmount > nextApproved + 0.001) {
          return {
            ok: false,
            status: 400,
            code: 'LIMIT_BELOW_COMMITTED',
            error: `Approved limit cannot be lowered below committed Used + Reserved balance (₹${roundMoney(prev.usedAmount + prev.reservedAmount).toLocaleString('en-IN')}).`,
          };
        }
        const upd = await client.query(
          `UPDATE customer_entitlements
           SET approved_limit_amount = $2,
               max_total_quantity = $3,
               valid_from = $4,
               valid_until = $5,
               renewal_period = $6,
               version = version + 1,
               updated_at = now()
           WHERE id = $1
           RETURNING *`,
          [
            prev.id,
            nextApproved,
            params.maxTotalQuantity !== undefined ? params.maxTotalQuantity : prev.maxTotalQuantity,
            params.validFrom !== undefined ? params.validFrom : prev.validFrom,
            params.validUntil !== undefined ? params.validUntil : prev.validUntil,
            params.renewalPeriod ?? prev.renewalPeriod,
          ]
        );
        ent = mapEntitlement(upd.rows[0]);
      }

      await this.appendLimitEvent(client, {
        entitlementId: ent.id,
        accountId: acc.id,
        eventType: 'LIMIT_CONFIGURED',
        amountInvolved: nextApproved,
        qtyInvolved: 0,
        prev,
        next: ent,
        actorId: params.actorId,
        actorRole: 'admin',
        referenceId: ent.id,
        reason: params.reason,
      });
      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: 'admin',
        action: 'LIMIT_CONFIGURED',
        entityType: 'customer_entitlements',
        entityId: ent.id,
        before: prev,
        after: ent,
      });
      return { ok: true, status: 200, data: computeServerLimitSummary(ent) };
    });
  }

  async listLimitEvents(filter: { accountId?: string; orderId?: string }): Promise<ServerLimitEvent[]> {
    const clauses: string[] = [];
    const values: any[] = [];
    if (filter.accountId) {
      values.push(filter.accountId);
      clauses.push(`account_id = $${values.length}`);
    }
    if (filter.orderId) {
      values.push(filter.orderId);
      clauses.push(`order_id = $${values.length}`);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.pool.query(
      `SELECT * FROM package_limit_events ${where} ORDER BY created_at DESC LIMIT 250`,
      values
    );
    return res.rows.map(mapLimitEvent);
  }

  async createOrderAndReserveLimit(input: OrderCreateInput): Promise<StoreActionResult<ServerOrder>> {
    return this.withTx(async (client) => {
      // 1. Verify account eligibility under row lock
      const accRes = await client.query(`SELECT * FROM accounts WHERE id = $1 FOR UPDATE`, [input.accountId]);
      if (accRes.rows.length === 0) {
        return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', error: 'Customer account not found.' };
      }
      const acc = mapAccount(accRes.rows[0]);
      if (acc.role !== 'customer' || acc.isArchived || acc.status !== 'active' || acc.approvalStatus !== 'approved') {
        return { ok: false, status: 403, code: 'ACCOUNT_NOT_ELIGIBLE', error: 'Your account is not active and approved to place orders.' };
      }
      if (!acc.paymentVerified) {
        return { ok: false, status: 403, code: 'PAYMENT_NOT_VERIFIED', error: 'Package payment must be verified by Admin before placing orders.' };
      }

      // 2. Idempotency check BEFORE reserving anything
      if (input.idempotencyKey) {
        const dupRes = await client.query(
          `SELECT id FROM central_orders WHERE account_id = $1 AND idempotency_key = $2 LIMIT 1`,
          [acc.id, input.idempotencyKey]
        );
        if (dupRes.rows.length > 0) {
          const existing = await this.loadOrderWithItems(client, dupRes.rows[0].id);
          if (existing) {
            return { ok: true, status: 200, idempotentReplay: true, data: existing };
          }
        }
      }

      // 3. Lock authoritative customer entitlement row
      const entRes = await client.query(
        `SELECT * FROM customer_entitlements WHERE account_id = $1 AND package_category = $2 FOR UPDATE`,
        [acc.id, acc.packageCategory]
      );
      if (entRes.rows.length === 0) {
        return { ok: false, status: 403, code: 'NO_PACKAGE_LIMIT', error: 'No approved package purchase limit is assigned to this account.' };
      }
      const ent = mapEntitlement(entRes.rows[0]);
      const summary = computeServerLimitSummary(ent);
      if (summary.isNotYetValid || summary.isExpired) {
        return { ok: false, status: 403, code: 'LIMIT_OUTSIDE_VALIDITY', error: 'Your purchase limit validity window is not currently active.' };
      }

      // 4. Load trusted company default GST
      const settingsRes = await client.query(`SELECT default_gst_percent FROM company_settings WHERE id = 'main' LIMIT 1`);
      const defaultGst = settingsRes.rows[0] ? Number(settingsRes.rows[0].default_gst_percent) : 0;

      // 5. Calculate authoritative product prices & GST from DB
      let subtotal = 0;
      let gstTotal = 0;
      let totalQty = 0;
      const preparedItems: Array<{
        productId: string;
        variantId: string | null;
        sku: string;
        productName: string;
        size: string;
        color: string;
        requestedQty: number;
        unitPrice: number;
        gstRate: number;
        lineSub: number;
        lineGst: number;
        lineTotal: number;
      }> = [];

      for (const reqItem of input.items) {
        const qty = Number(reqItem.quantity);
        if (!Number.isInteger(qty) || qty <= 0) {
          return { ok: false, status: 400, code: 'INVALID_QUANTITY', error: 'Order quantities must be positive whole numbers.' };
        }
        const prodRes = await client.query(
          `SELECT p.id, p.sku, p.name, p.is_active, p.wholesale_price_amount, p.gst_rate_percent,
                  pcp.unit_price_amount AS cat_price, pcp.gst_rate_percent AS cat_gst, pcp.max_order_quantity
           FROM products p
           LEFT JOIN product_category_prices pcp
             ON pcp.product_id = p.id AND pcp.pricing_category = $2
           WHERE p.id = $1
           LIMIT 1`,
          [reqItem.productId, acc.pricingCategory]
        );
        if (prodRes.rows.length === 0) {
          return { ok: false, status: 400, code: 'PRODUCT_NOT_FOUND', error: `Product "${reqItem.productId}" was not found in the catalog.` };
        }
        const prod = prodRes.rows[0];
        if (!prod.is_active) {
          return { ok: false, status: 400, code: 'PRODUCT_INACTIVE', error: `Product "${prod.name}" is inactive.` };
        }
        if (prod.max_order_quantity !== null && qty > Number(prod.max_order_quantity)) {
          return { ok: false, status: 400, code: 'MAX_QTY_EXCEEDED', error: `Quantity exceeds maximum allowed (${prod.max_order_quantity} pcs) for "${prod.name}".` };
        }
        const rawCatPrice = prod.cat_price;
        const unitPrice =
          rawCatPrice !== null && rawCatPrice !== undefined ? roundMoney(Number(rawCatPrice)) : 0;
        if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
          return {
            ok: false,
            status: 400,
            code: 'CATEGORY_PRICE_NOT_CONFIGURED',
            error: `Category pricing (${acc.pricingCategory}) is missing or zero for "${prod.name}". Order blocked — retail/base price fallback is disabled.`,
          };
        }
        const gstRate = roundMoney(Number(prod.cat_gst ?? prod.gst_rate_percent ?? defaultGst));
        const lineSub = roundMoney(unitPrice * qty);
        const lineGst = roundMoney((lineSub * gstRate) / 100);
        const lineTotal = roundMoney(lineSub + lineGst);

        let variantId: string | null = null;
        let size = 'Standard';
        let color = 'Standard';
        let sku = prod.sku;
        if (reqItem.variantId) {
          const vRes = await client.query(
            `SELECT id, sku, size, color FROM product_variants WHERE id = $1 AND product_id = $2 LIMIT 1`,
            [reqItem.variantId, prod.id]
          );
          if (vRes.rows.length === 0) {
            return { ok: false, status: 400, code: 'VARIANT_NOT_FOUND', error: `Variant not found for "${prod.name}".` };
          }
          variantId = vRes.rows[0].id;
          sku = vRes.rows[0].sku;
          size = vRes.rows[0].size;
          color = vRes.rows[0].color;
        }

        subtotal = roundMoney(subtotal + lineSub);
        gstTotal = roundMoney(gstTotal + lineGst);
        totalQty += qty;
        preparedItems.push({
          productId: prod.id,
          variantId,
          sku,
          productName: prod.name,
          size,
          color,
          requestedQty: qty,
          unitPrice,
          gstRate,
          lineSub,
          lineGst,
          lineTotal,
        });
      }

      const grandTotal = roundMoney(subtotal + gstTotal);

      // 6. Enforce Remaining Limit = Approved - Used - Reserved (GST-exclusive Product Entitlement basis!)
      if (summary.approvedLimit > 0 && subtotal > summary.remainingAmount + 0.001) {
        return {
          ok: false,
          status: 400,
          code: 'LIMIT_EXCEEDED',
          error: `Order subtotal excl. GST (₹${subtotal.toLocaleString('en-IN')}) exceeds your remaining product entitlement (₹${summary.remainingAmount.toLocaleString('en-IN')}).`,
        };
      }
      if (summary.remainingQuantity !== null && totalQty > summary.remainingQuantity) {
        return {
          ok: false,
          status: 400,
          code: 'QTY_LIMIT_EXCEEDED',
          error: `Order quantity (${totalQty} pcs) exceeds your remaining quantity limit (${summary.remainingQuantity} pcs).`,
        };
      }

      // 7. Create order & atomically reserve limit
      const orderId = generateId('ord');
      const orderNumber = await this.nextOrderNumber(client, 'REQ');
      await client.query(
        `INSERT INTO central_orders (
          id, order_number, idempotency_key, account_id, package_category, pricing_category,
          status, subtotal_amount, gst_amount, grand_total_amount,
          reserved_amount, reserved_quantity, shipping_address, contact_phone, customer_notes
        ) VALUES ($1,$2,$3,$4,$5,$6,'Pending',$7,$8,$9,$7,$10,$11,$12,$13)`,
        [
          orderId,
          orderNumber,
          input.idempotencyKey ?? null,
          acc.id,
          acc.packageCategory,
          acc.pricingCategory,
          subtotal,
          gstTotal,
          grandTotal,
          totalQty,
          input.shippingAddress,
          input.contactPhone,
          input.customerNotes ?? null,
        ]
      );

      for (const it of preparedItems) {
        await client.query(
          `INSERT INTO central_order_items (
            id, order_id, product_id, variant_id, sku, product_name, size, color,
            requested_qty, unit_price_amount, gst_rate_percent,
            line_subtotal_amount, line_gst_amount, line_total_amount
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [
            generateId('oi'),
            orderId,
            it.productId,
            it.variantId,
            it.sku,
            it.productName,
            it.size,
            it.color,
            it.requestedQty,
            it.unitPrice,
            it.gstRate,
            it.lineSub,
            it.lineGst,
            it.lineTotal,
          ]
        );
      }

      const nextReserved = roundMoney(ent.reservedAmount + subtotal);
      const nextReservedQty = ent.reservedQuantity + totalQty;
      await client.query(
        `UPDATE customer_entitlements
         SET reserved_amount = $2, reserved_quantity = $3, version = version + 1, updated_at = now()
         WHERE id = $1`,
        [ent.id, nextReserved, nextReservedQty]
      );

      await this.appendLimitEvent(client, {
        entitlementId: ent.id,
        orderId,
        accountId: acc.id,
        eventType: 'LIMIT_RESERVED',
        amountInvolved: subtotal,
        qtyInvolved: totalQty,
        prev: ent,
        next: { approvedLimitAmount: ent.approvedLimitAmount, usedAmount: ent.usedAmount, reservedAmount: nextReserved },
        actorId: acc.id,
        actorRole: 'customer',
        referenceId: orderNumber,
        reason: `Reserved GST-exclusive subtotal for Pending order ${orderNumber}`,
      });

      const order = await this.loadOrderWithItems(client, orderId);
      return { ok: true, status: 201, data: order! };
    });
  }

  async listOrders(filter: { accountId?: string }): Promise<ServerOrder[]> {
    const res = filter.accountId
      ? await this.pool.query(`SELECT * FROM central_orders WHERE account_id = $1 ORDER BY created_at DESC`, [filter.accountId])
      : await this.pool.query(`SELECT * FROM central_orders ORDER BY created_at DESC`);
    const orders: ServerOrder[] = [];
    for (const row of res.rows) {
      const itemRes = await this.pool.query(`SELECT * FROM central_order_items WHERE order_id = $1 ORDER BY id ASC`, [row.id]);
      orders.push(mapOrder(row, itemRes.rows.map(mapOrderItem)));
    }
    return orders;
  }

  async getOrderById(orderId: string): Promise<ServerOrder | null> {
    const res = await this.pool.query(`SELECT * FROM central_orders WHERE id = $1 LIMIT 1`, [orderId]);
    if (res.rows.length === 0) return null;
    const itemRes = await this.pool.query(`SELECT * FROM central_order_items WHERE order_id = $1 ORDER BY id ASC`, [orderId]);
    return mapOrder(res.rows[0], itemRes.rows.map(mapOrderItem));
  }

  async cancelOrderAndReleaseLimit(params: {
    orderId: string;
    actorId: string;
    actorRole: ServerRole;
    reason: string;
  }): Promise<StoreActionResult<ServerOrder>> {
    return this.withTx(async (client) => {
      const order = await this.loadOrderWithItems(client, params.orderId, true);
      if (!order) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Order not found.' };
      if (params.actorRole === 'customer' && order.accountId !== params.actorId) {
        return { ok: false, status: 403, code: 'FORBIDDEN', error: 'You cannot cancel another customer order.' };
      }
      if (params.actorRole === 'customer' && order.status !== 'Pending') {
        return { ok: false, status: 400, code: 'INVALID_STATUS', error: 'Customers can only cancel Pending orders.' };
      }
      if (order.status !== 'Pending' && order.status !== 'Approved') {
        return { ok: false, status: 400, code: 'INVALID_STATUS', error: `Order in "${order.status}" status cannot be cancelled.` };
      }

      if (order.status === 'Approved') {
        const defaultStoreId = await this.getDefaultStoreId(client);
        if (defaultStoreId) {
          const invRelease = await this.releaseOrderInventory(client, {
            storeId: defaultStoreId,
            orderNumber: order.orderNumber,
            actorId: params.actorId,
            reason: `Released reserved stock on cancellation of ${order.orderNumber}`,
            items: order.items.map((it) => ({
              variantId: it.variantId,
              qty: Math.max(0, (it.approvedQty > 0 ? it.approvedQty : it.requestedQty) - it.dispatchedQty),
            })),
          });
          if (!invRelease.ok) return invRelease as StoreActionResult<ServerOrder>;
        }
      }

      const entRes = await client.query(
        `SELECT * FROM customer_entitlements WHERE account_id = $1 AND package_category = $2 FOR UPDATE`,
        [order.accountId, order.packageCategory]
      );
      if (entRes.rows.length > 0 && order.reservedAmount > 0) {
        const ent = mapEntitlement(entRes.rows[0]);
        const nextReserved = roundMoney(Math.max(0, ent.reservedAmount - order.reservedAmount));
        const nextReservedQty = Math.max(0, ent.reservedQuantity - order.reservedQuantity);
        await client.query(
          `UPDATE customer_entitlements SET reserved_amount = $2, reserved_quantity = $3, version = version + 1, updated_at = now() WHERE id = $1`,
          [ent.id, nextReserved, nextReservedQty]
        );
        await this.appendLimitEvent(client, {
          entitlementId: ent.id,
          orderId: order.id,
          accountId: order.accountId,
          eventType: 'LIMIT_RELEASED',
          amountInvolved: order.reservedAmount,
          qtyInvolved: order.reservedQuantity,
          prev: ent,
          next: { approvedLimitAmount: ent.approvedLimitAmount, usedAmount: ent.usedAmount, reservedAmount: nextReserved },
          actorId: params.actorId,
          actorRole: params.actorRole === 'admin' ? 'admin' : 'customer',
          referenceId: order.orderNumber,
          reason: params.reason,
        });
      }

      await client.query(
        `UPDATE central_orders SET status = 'Cancelled', reserved_amount = 0, reserved_quantity = 0, rejection_reason = $2, updated_at = now() WHERE id = $1`,
        [order.id, params.reason]
      );
      const updated = await this.loadOrderWithItems(client, order.id);
      return { ok: true, status: 200, data: updated! };
    });
  }

  async approveOrder(params: {
    orderId: string;
    actorId: string;
    items?: Array<{ itemId: string; approvedQty: number }>;
  }): Promise<StoreActionResult<ServerOrder>> {
    return this.withTx(async (client) => {
      const order = await this.loadOrderWithItems(client, params.orderId, true);
      if (!order) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Order not found.' };
      if (order.status !== 'Pending') {
        return { ok: false, status: 400, code: 'INVALID_STATUS', error: 'Only Pending orders can be approved.' };
      }

      const entRes = await client.query(
        `SELECT * FROM customer_entitlements WHERE account_id = $1 AND package_category = $2 FOR UPDATE`,
        [order.accountId, order.packageCategory]
      );
      if (entRes.rows.length === 0) {
        return { ok: false, status: 400, code: 'NO_PACKAGE_LIMIT', error: 'Customer entitlement missing.' };
      }
      const ent = mapEntitlement(entRes.rows[0]);
      const summary = computeServerLimitSummary(ent);

      let newSub = 0;
      let newGst = 0;
      let newQty = 0;
      const updates: Array<{ id: string; approvedQty: number; sub: number; gst: number; total: number }> = [];
      for (const it of order.items) {
        const override = params.items?.find((x) => x.itemId === it.id);
        const aq = override ? override.approvedQty : it.requestedQty;
        if (!Number.isInteger(aq) || aq <= 0) {
          return { ok: false, status: 400, code: 'INVALID_QUANTITY', error: 'Approved quantity must be a positive integer.' };
        }
        const sub = roundMoney(it.unitPriceAmount * aq);
        const gst = roundMoney((sub * it.gstRatePercent) / 100);
        const total = roundMoney(sub + gst);
        newSub = roundMoney(newSub + sub);
        newGst = roundMoney(newGst + gst);
        newQty += aq;
        updates.push({ id: it.id, approvedQty: aq, sub, gst, total });
      }
      const newGrand = roundMoney(newSub + newGst);
      // Product Entitlement reservation is strictly GST-exclusive (newSub), matching createOrder and dispatchOrder.
      const amtDelta = roundMoney(newSub - order.reservedAmount);
      const qtyDelta = newQty - order.reservedQuantity;

      if (summary.approvedLimit > 0 && amtDelta > summary.remainingAmount + 0.001) {
        return { ok: false, status: 400, code: 'LIMIT_EXCEEDED', error: 'Approved adjustment exceeds remaining limit.' };
      }
      if (summary.remainingQuantity !== null && qtyDelta > summary.remainingQuantity) {
        return { ok: false, status: 400, code: 'QTY_LIMIT_EXCEEDED', error: 'Approved adjustment exceeds remaining quantity limit.' };
      }

      const ordNum = order.orderNumber.startsWith('ORD-') ? order.orderNumber : await this.nextOrderNumber(client, 'ORD');

      const defaultStoreId = await this.getDefaultStoreId(client);
      if (defaultStoreId) {
        const invReserve = await this.reserveOrderInventory(client, {
          storeId: defaultStoreId,
          orderNumber: ordNum,
          actorId: params.actorId,
          items: order.items.map((it) => {
            const override = updates.find((u) => u.id === it.id);
            return { variantId: it.variantId, qty: override ? override.approvedQty : it.requestedQty };
          }),
        });
        if (!invReserve.ok) return invReserve as StoreActionResult<ServerOrder>;
      }

      for (const u of updates) {
        await client.query(
          `UPDATE central_order_items SET approved_qty = $2, line_subtotal_amount = $3, line_gst_amount = $4, line_total_amount = $5 WHERE id = $1`,
          [u.id, u.approvedQty, u.sub, u.gst, u.total]
        );
      }

      const nextReserved = roundMoney(Math.max(0, ent.reservedAmount + amtDelta));
      const nextReservedQty = Math.max(0, ent.reservedQuantity + qtyDelta);
      await client.query(
        `UPDATE customer_entitlements SET reserved_amount = $2, reserved_quantity = $3, version = version + 1, updated_at = now() WHERE id = $1`,
        [ent.id, nextReserved, nextReservedQty]
      );

      await client.query(
        `UPDATE central_orders
         SET order_number = $2, status = 'Approved', subtotal_amount = $3, gst_amount = $4, grand_total_amount = $5,
             reserved_amount = $3, reserved_quantity = $6, approved_by = $7, approved_at = now(), updated_at = now()
         WHERE id = $1`,
        [order.id, ordNum, newSub, newGst, newGrand, newQty, params.actorId]
      );

      await this.appendLimitEvent(client, {
        entitlementId: ent.id,
        orderId: order.id,
        accountId: order.accountId,
        eventType: 'LIMIT_ADJUSTED',
        amountInvolved: Math.abs(amtDelta),
        qtyInvolved: Math.abs(qtyDelta),
        prev: ent,
        next: { approvedLimitAmount: ent.approvedLimitAmount, usedAmount: ent.usedAmount, reservedAmount: nextReserved },
        actorId: params.actorId,
        actorRole: 'admin',
        referenceId: ordNum,
        reason: `Order approved (${ordNum})`,
      });

      const updated = await this.loadOrderWithItems(client, order.id);
      return { ok: true, status: 200, data: updated! };
    });
  }

  async rejectOrCloseOrder(params: {
    orderId: string;
    actorId: string;
    reason: string;
  }): Promise<StoreActionResult<ServerOrder>> {
    return this.withTx(async (client) => {
      const order = await this.loadOrderWithItems(client, params.orderId, true);
      if (!order) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Order not found.' };
      const isPartialClose = order.status === 'Partially Dispatched';
      if (!isPartialClose && order.status !== 'Pending' && order.status !== 'Approved') {
        return { ok: false, status: 400, code: 'INVALID_STATUS', error: `Order in "${order.status}" status cannot be rejected/closed.` };
      }

      if (order.status === 'Approved' || isPartialClose) {
        const defaultStoreId = await this.getDefaultStoreId(client);
        if (defaultStoreId) {
          const invRelease = await this.releaseOrderInventory(client, {
            storeId: defaultStoreId,
            orderNumber: order.orderNumber,
            actorId: params.actorId,
            reason: isPartialClose
              ? `Released undispatched remainder stock on close of ${order.orderNumber}`
              : `Released reserved stock on rejection of ${order.orderNumber}`,
            items: order.items.map((it) => ({
              variantId: it.variantId,
              qty: Math.max(0, (it.approvedQty > 0 ? it.approvedQty : it.requestedQty) - it.dispatchedQty),
            })),
          });
          if (!invRelease.ok) return invRelease as StoreActionResult<ServerOrder>;
        }
      }

      const entRes = await client.query(
        `SELECT * FROM customer_entitlements WHERE account_id = $1 AND package_category = $2 FOR UPDATE`,
        [order.accountId, order.packageCategory]
      );
      if (entRes.rows.length > 0 && order.reservedAmount > 0) {
        const ent = mapEntitlement(entRes.rows[0]);
        const nextReserved = roundMoney(Math.max(0, ent.reservedAmount - order.reservedAmount));
        const nextReservedQty = Math.max(0, ent.reservedQuantity - order.reservedQuantity);
        await client.query(
          `UPDATE customer_entitlements SET reserved_amount = $2, reserved_quantity = $3, version = version + 1, updated_at = now() WHERE id = $1`,
          [ent.id, nextReserved, nextReservedQty]
        );
        await this.appendLimitEvent(client, {
          entitlementId: ent.id,
          orderId: order.id,
          accountId: order.accountId,
          eventType: isPartialClose ? 'LIMIT_REMAINING_CLOSED' : 'LIMIT_RELEASED',
          amountInvolved: order.reservedAmount,
          qtyInvolved: order.reservedQuantity,
          prev: ent,
          next: { approvedLimitAmount: ent.approvedLimitAmount, usedAmount: ent.usedAmount, reservedAmount: nextReserved },
          actorId: params.actorId,
          actorRole: 'admin',
          referenceId: order.orderNumber,
          reason: params.reason,
        });
      }

      if (isPartialClose) {
        await client.query(
          `UPDATE central_orders SET status = 'Closed', reserved_amount = 0, reserved_quantity = 0, closed_reason = $2, closed_at = now(), updated_at = now() WHERE id = $1`,
          [order.id, params.reason]
        );
      } else {
        await client.query(
          `UPDATE central_orders SET status = 'Rejected', reserved_amount = 0, reserved_quantity = 0, rejection_reason = $2, updated_at = now() WHERE id = $1`,
          [order.id, params.reason]
        );
      }
      const updated = await this.loadOrderWithItems(client, order.id);
      return { ok: true, status: 200, data: updated! };
    });
  }

  async dispatchOrder(input: DispatchOrderInput): Promise<StoreActionResult<ServerOrder>> {
    return this.withTx(async (client) => {
      const order = await this.loadOrderWithItems(client, input.orderId, true);
      if (!order) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Order not found.' };
      if (order.status !== 'Approved' && order.status !== 'Partially Dispatched') {
        return { ok: false, status: 400, code: 'INVALID_STATUS', error: `Order in "${order.status}" status cannot be dispatched.` };
      }

      const entRes = await client.query(
        `SELECT * FROM customer_entitlements WHERE account_id = $1 AND package_category = $2 FOR UPDATE`,
        [order.accountId, order.packageCategory]
      );
      if (entRes.rows.length === 0) {
        return { ok: false, status: 400, code: 'NO_PACKAGE_LIMIT', error: 'Customer entitlement record not found.' };
      }
      const ent = mapEntitlement(entRes.rows[0]);

      const dispatchItemsWithQty: Array<{ id: string; variantId?: string | null; dQty: number; nextDispatched: number }> = [];
      let dSub = 0;
      let dGst = 0;
      let dQtyTotal = 0;
      let isFinalTx = true;
      for (const it of order.items) {
        const targetQty = it.approvedQty > 0 ? it.approvedQty : it.requestedQty;
        const remainingForItem = Math.max(0, targetQty - it.dispatchedQty);
        let dQty = remainingForItem;
        if (input.partialItems && input.partialItems.length > 0) {
          const match = input.partialItems.find(
            (p) => p.productId === it.productId && (!p.variantId || p.variantId === it.variantId)
          );
          dQty = match ? match.dispatchQuantity : 0;
        }
        if (!Number.isInteger(dQty) || dQty < 0 || dQty > remainingForItem) {
          return { ok: false, status: 400, code: 'INVALID_DISPATCH_QTY', error: `Invalid dispatch quantity for "${it.productName}".` };
        }
        const nextDispatched = it.dispatchedQty + dQty;
        if (nextDispatched < targetQty) isFinalTx = false;
        const sub = roundMoney(it.unitPriceAmount * dQty);
        const gst = roundMoney((sub * it.gstRatePercent) / 100);
        dSub = roundMoney(dSub + sub);
        dGst = roundMoney(dGst + gst);
        dQtyTotal += dQty;
        dispatchItemsWithQty.push({ id: it.id, variantId: it.variantId, dQty, nextDispatched });
      }
      if (dQtyTotal <= 0) {
        return { ok: false, status: 400, code: 'NO_DISPATCH_QTY', error: 'No quantity selected for dispatch.' };
      }

      // Atomic store inventory deduction inside the SAME transaction as package limit deduction
      const defaultStoreId = await this.getDefaultStoreId(client);
      if (defaultStoreId) {
        const invDeduct = await this.deductDispatchedInventory(client, {
          storeId: defaultStoreId,
          orderNumber: order.orderNumber,
          actorId: input.actorId,
          items: dispatchItemsWithQty.map((x) => ({ variantId: x.variantId, qty: x.dQty })),
        });
        if (!invDeduct.ok) return invDeduct as StoreActionResult<ServerOrder>;
      }

      const dispatchSub = dSub;
      const dispatchQty = dQtyTotal;
      const isFinal = isFinalTx;
      // Product Entitlement deduction is strictly GST-exclusive (dispatchSub).
      const rawDispAmt = roundMoney(dispatchSub);
      const dispAmt = isFinal && order.reservedAmount > 0 ? order.reservedAmount : Math.min(order.reservedAmount, rawDispAmt);
      const nextUsed = roundMoney(ent.usedAmount + dispAmt);
      const nextReserved = roundMoney(Math.max(0, ent.reservedAmount - dispAmt));
      const nextUsedQty = ent.usedQuantity + dispatchQty;
      const nextReservedQty = Math.max(0, ent.reservedQuantity - (isFinal ? order.reservedQuantity : Math.min(order.reservedQuantity, dispatchQty)));

      for (const u of dispatchItemsWithQty) {
        await client.query(`UPDATE central_order_items SET dispatched_qty = $2 WHERE id = $1`, [u.id, u.nextDispatched]);
      }
      await client.query(
        `UPDATE customer_entitlements
         SET used_amount = $2, reserved_amount = $3, used_quantity = $4, reserved_quantity = $5,
             version = version + 1, updated_at = now()
         WHERE id = $1`,
        [ent.id, nextUsed, nextReserved, nextUsedQty, nextReservedQty]
      );

      const nextOrderReserved = isFinal ? 0 : roundMoney(Math.max(0, order.reservedAmount - dispAmt));
      const nextOrderReservedQty = isFinal ? 0 : Math.max(0, order.reservedQuantity - dispatchQty);
      await client.query(
        `UPDATE central_orders
         SET status = $2,
             reserved_amount = $3,
             reserved_quantity = $4,
             dispatched_amount = dispatched_amount + $5,
             dispatched_quantity = dispatched_quantity + $6,
             dispatched_at = now(),
             updated_at = now()
         WHERE id = $1`,
        [order.id, isFinal ? 'Dispatched' : 'Partially Dispatched', nextOrderReserved, nextOrderReservedQty, dispAmt, dispatchQty]
      );

      await this.appendLimitEvent(client, {
        entitlementId: ent.id,
        orderId: order.id,
        accountId: order.accountId,
        eventType: isFinal ? 'LIMIT_DEDUCTED' : 'LIMIT_PARTIAL_DISPATCHED',
        amountInvolved: dispAmt,
        qtyInvolved: dispatchQty,
        prev: ent,
        next: { approvedLimitAmount: ent.approvedLimitAmount, usedAmount: nextUsed, reservedAmount: nextReserved },
        actorId: input.actorId,
        actorRole: 'admin',
        referenceId: order.orderNumber,
        reason: isFinal ? `Dispatched ${order.orderNumber}` : `Partially dispatched ${dispatchQty} pcs of ${order.orderNumber}`,
      });

      // Automatic Order Dispatch -> BV Ledger integration:
      // - Strictly excl. GST
      // - Respects caller environment ('sandbox' vs 'production') — NEVER hardcoded to 'production'
      // - Prevents double BV against an already-posted package_activation BV for the same account
      const resolvedEnv: DataEnvironment = input.environment === 'sandbox' ? 'sandbox' : 'production';
      const dispatchedBvPaise = Math.max(0, Math.round(dispatchSub * 100));
      if (dispatchedBvPaise > 0 && !input.skipBvPost) {
        const dispatchSeq = order.dispatchedQuantity + dispatchQty;
        const monthKey = new Date().toISOString().slice(0, 7);
        const bvIdempotencyKey = `bv::order::${resolvedEnv}::${order.id}::cumqty::${dispatchSeq}`;
        await client.query(`SAVEPOINT sp_bv_ledger_post`);
        try {
          // Guard: do not double-post BV when member's full package BV was already posted on activation
          // and this order draws against their Product Entitlement.
          const activationBvCheck = await client.query(
            `SELECT id FROM bv_ledger
             WHERE environment = $1 AND account_id = $2
               AND bv_type = 'package_activation'
               AND reversal_of_id IS NULL
             LIMIT 1`,
            [resolvedEnv, order.accountId]
          );
          if (activationBvCheck.rows.length === 0) {
            await client.query(
              `INSERT INTO bv_ledger (
                 id, tx_ref, environment, account_id, order_id, dispatch_seq,
                 month_key, bv_type, amount_paise, eligible_qty, status,
                 idempotency_key, actor_id, notes
               ) VALUES (
                 $1, $2, $3, $4, $5, $6,
                 $7, $8, $9, $10, 'posted',
                 $11, $12, $13
               )
               ON CONFLICT (idempotency_key) DO NOTHING`,
              [
                generateId('bvl'),
                `BV-${order.orderNumber}-${dispatchSeq}`,
                resolvedEnv,
                order.accountId,
                order.id,
                dispatchSeq,
                monthKey,
                isFinal ? 'order_dispatch' : 'partial_order_dispatch',
                dispatchedBvPaise,
                dispatchQty,
                bvIdempotencyKey,
                input.actorId,
                `Auto-posted from verified dispatch of ${order.orderNumber} (${dispatchQty} pcs excl. GST, env=${resolvedEnv}).`,
              ]
            );
          }
          await client.query(`RELEASE SAVEPOINT sp_bv_ledger_post`);
        } catch (bvErr) {
          await client.query(`ROLLBACK TO SAVEPOINT sp_bv_ledger_post`);
          throw bvErr;
        }
      }

      const updated = await this.loadOrderWithItems(client, order.id);
      return { ok: true, status: 200, data: updated! };
    });
  }

  // --- INTEGRATED MATRIX, BATCH ONBOARDING, VERIFIED PURCHASES, GPG, PREMIUM & BACKUPS ---
  listMatrixTrees(environment: DataEnvironment) {
    return this.matrixService.listMatrixTrees(environment);
  }
  ensureMatrixTree(params: Parameters<PostgresMatrixIntegrationService['ensureMatrixTree']>[0]) {
    return this.matrixService.ensureMatrixTree(params);
  }
  getMatrixIntegrityReport(treeId: string, environment: DataEnvironment) {
    return this.matrixService.getMatrixIntegrityReport(treeId, environment);
  }
  getMatrixLevelRuleConfig(params: Parameters<PostgresMatrixIntegrationService['getMatrixLevelRuleConfig']>[0]) {
    return this.matrixService.getMatrixLevelRuleConfig(params);
  }
  saveMatrixLevelRuleConfig(params: Parameters<PostgresMatrixIntegrationService['saveMatrixLevelRuleConfig']>[0]) {
    return this.matrixService.saveMatrixLevelRuleConfig(params);
  }
  registerMemberWithPlacement(input: IntegratedMemberRegisterInput) {
    return this.matrixService.registerMemberWithPlacement(input);
  }
  processMemberBatch(input: BatchMemberInput) {
    return this.matrixService.processMemberBatch(input);
  }
  listBatchJobs(environment: DataEnvironment) {
    return this.matrixService.listBatchJobs(environment);
  }
  postVerifiedPaidPurchase(input: VerifiedPurchasePostInput) {
    return this.matrixService.postVerifiedPaidPurchase(input);
  }
  listPurchaseAllocations(filter: { environment: DataEnvironment; accountId?: string }) {
    return this.matrixService.listPurchaseAllocations(filter);
  }
  refundPurchaseAllocation(params: Parameters<PostgresMatrixIntegrationService['refundPurchaseAllocation']>[0]) {
    return this.matrixService.refundPurchaseAllocation(params);
  }
  evaluateGpgForMonth(params: { monthKey: string; environment: DataEnvironment }) {
    return this.matrixService.evaluateGpgForMonth(params);
  }
  evaluatePremiumForEnvironment(environment: DataEnvironment) {
    return this.matrixService.evaluatePremiumForEnvironment(environment);
  }
  getMemberIncomeProfile(params: Parameters<PostgresMatrixIntegrationService['getMemberIncomeProfile']>[0]) {
    return this.matrixService.getMemberIncomeProfile(params);
  }
  listHistoricalBackups(environment: DataEnvironment) {
    return this.matrixService.listHistoricalBackups(environment);
  }
  createHistoricalBackup(params: Parameters<PostgresMatrixIntegrationService['createHistoricalBackup']>[0]) {
    return this.matrixService.createHistoricalBackup(params);
  }

  // ---------------------------------------------------------------------------
  // Admin Account & Security Settings (preserves immutable account.id)
  // ---------------------------------------------------------------------------

  async getAdminAccountSecurityOverview(accountId: string): Promise<{
    account: SafeAccountProfile;
    passwordUpdatedAt: string | null;
    history: Array<{
      id: string;
      action: string;
      actorId: string;
      actorRole: string;
      createdAt: string;
      summary: string;
      previousUserNumber?: string | null;
      newUserNumber?: string | null;
    }>;
  } | null> {
    const accRes = await this.pool.query(
      `SELECT * FROM accounts WHERE id = $1 AND role = 'admin' LIMIT 1`,
      [accountId]
    );
    if (accRes.rows.length === 0) return null;
    const row = accRes.rows[0];
    const safe = sanitizeAccount(mapAccount(row));
    const passwordUpdatedAt = row.password_updated_at ? new Date(row.password_updated_at).toISOString() : null;

    const audRes = await this.pool.query(
      `SELECT id, action, actor_id, actor_role, before_jsonb, after_jsonb, created_at
       FROM audit_logs
       WHERE (entity_type = 'accounts' AND entity_id = $1)
         AND action IN (
           'ADMIN_CREDENTIAL_CREATED',
           'ADMIN_CREDENTIAL_ROTATED',
           'ADMIN_USER_ID_CHANGED',
           'ADMIN_RECOVERY_CHALLENGE_ISSUED',
           'ADMIN_OWNER_RECOVERY_RESET',
           'PASSWORD_CHANGED',
           'ADMIN_OWNER_CLAIMED'
         )
       ORDER BY created_at DESC
       LIMIT 25`,
      [accountId]
    );

    const history = audRes.rows.map((r) => {
      const beforeObj = r.before_jsonb && typeof r.before_jsonb === 'object' ? (r.before_jsonb as Record<string, unknown>) : {};
      const afterObj = r.after_jsonb && typeof r.after_jsonb === 'object' ? (r.after_jsonb as Record<string, unknown>) : {};
      const prevId = typeof beforeObj.userNumber === 'string' ? beforeObj.userNumber : null;
      const nextId = typeof afterObj.userNumber === 'string' ? afterObj.userNumber : null;
      let summary = String(r.action);
      if (r.action === 'ADMIN_OWNER_RECOVERY_RESET') {
        summary = prevId && nextId
          ? `Owner-authorized credential reset (${prevId} → ${nextId}); all sessions & challenge revoked`
          : 'Owner-authorized credential reset completed; all sessions & challenge revoked';
      } else if (r.action === 'ADMIN_RECOVERY_CHALLENGE_ISSUED') {
        summary = 'One-time recovery challenge issued from trusted terminal';
      } else if (r.action === 'ADMIN_USER_ID_CHANGED') {
        summary = prevId && nextId ? `Admin User ID changed from ${prevId} to ${nextId}` : 'Admin User ID updated';
      } else if (r.action === 'PASSWORD_CHANGED') {
        summary = 'Account password updated; prior sessions revoked';
      } else if (r.action === 'ADMIN_CREDENTIAL_ROTATED') {
        summary = 'Admin credential rotated via server recovery script';
      } else if (r.action === 'ADMIN_CREDENTIAL_CREATED' || r.action === 'ADMIN_OWNER_CLAIMED') {
        summary = 'Super Admin account initialized';
      }
      return {
        id: String(r.id),
        action: String(r.action),
        actorId: String(r.actor_id),
        actorRole: String(r.actor_role),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        summary,
        previousUserNumber: prevId,
        newUserNumber: nextId,
      };
    });

    return { account: safe, passwordUpdatedAt, history };
  }

  async checkAdminUserNumberAvailability(
    candidateUserNumber: string,
    excludeAccountId: string
  ): Promise<{ normalized: string; available: boolean; isCurrent: boolean }> {
    const normalized = candidateUserNumber.trim().toUpperCase();
    const res = await this.pool.query(
      `SELECT id FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1)) LIMIT 1`,
      [normalized]
    );
    if (res.rows.length === 0) {
      return { normalized, available: true, isCurrent: false };
    }
    const existingId = String(res.rows[0].id);
    if (existingId === excludeAccountId) {
      return { normalized, available: true, isCurrent: true };
    }
    return { normalized, available: false, isCurrent: false };
  }

  async updateAdminUserNumberInPlace(params: {
    accountId: string;
    newUserNumber: string;
    actorId: string;
  }): Promise<StoreActionResult<{ account: ServerAccount; previousUserNumber: string; revokedSessionCount: number }>> {
    const normalizedNew = params.newUserNumber.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{2,63}$/.test(normalizedNew)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_USER_ID_FORMAT',
        error: 'Admin User ID must be 3–64 characters using letters, numbers, hyphens, or underscores.',
      };
    }

    return this.withTx(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('eleva_admin_user_number_change'))`);

      const currentRes = await client.query(
        `SELECT * FROM accounts WHERE id = $1 LIMIT 1 FOR UPDATE`,
        [params.accountId]
      );
      if (currentRes.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Admin account not found.' };
      }
      const current = mapAccount(currentRes.rows[0]);
      if (current.role !== 'admin' || current.isArchived || current.status !== 'active') {
        return {
          ok: false,
          status: 403,
          code: 'ADMIN_ACCOUNT_INACTIVE',
          error: 'Only an active Super Admin account can update its User ID.',
        };
      }
      if (current.userNumber.trim().toUpperCase() === normalizedNew) {
        return {
          ok: false,
          status: 400,
          code: 'USER_ID_UNCHANGED',
          error: 'New Admin User ID must be different from your current User ID.',
        };
      }

      const dupRes = await client.query(
        `SELECT id FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1)) AND id <> $2 LIMIT 1`,
        [normalizedNew, current.id]
      );
      if (dupRes.rows.length > 0) {
        return {
          ok: false,
          status: 409,
          code: 'USER_ID_ALREADY_EXISTS',
          error: 'That User ID is already assigned to another account. Please choose a unique Admin User ID.',
        };
      }

      const previousUserNumber = current.userNumber;
      const updRes = await client.query(
        `UPDATE accounts
         SET user_number = $2,
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [current.id, normalizedNew]
      );
      const updated = mapAccount(updRes.rows[0]);

      const revokeRes = await client.query(
        `UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
        [current.id]
      );
      const revokedSessionCount = Number(revokeRes.rowCount ?? 0);

      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: params.actorId,
        actorRole: current.adminRoleCode || 'super_admin',
        action: 'ADMIN_USER_ID_CHANGED',
        entityType: 'accounts',
        entityId: updated.id,
        before: { userNumber: previousUserNumber },
        after: { userNumber: updated.userNumber, immutableAccountId: updated.id, revokedSessionCount },
      });

      return {
        ok: true,
        status: 200,
        data: { account: updated, previousUserNumber, revokedSessionCount },
      };
    });
  }

  async issueAdminRecoveryChallenge(params: {
    targetUserNumber: string;
    challengeHash: string;
    expiresAt: string;
    actorId: string;
  }): Promise<StoreActionResult<{ accountId: string; userNumber: string; expiresAt: string }>> {
    const normalized = params.targetUserNumber.trim().toUpperCase();
    if (!normalized || !params.challengeHash.startsWith('$scrypt$')) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_CHALLENGE',
        error: 'Target Admin User ID and salted scrypt challenge hash are required.',
      };
    }

    return this.withTx(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('eleva_admin_owner_recovery'))`);
      const res = await client.query(
        `SELECT * FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1)) LIMIT 1 FOR UPDATE`,
        [normalized]
      );
      if (res.rows.length === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: `Admin account ${normalized} not found.` };
      }
      const acc = mapAccount(res.rows[0]);
      if (acc.role !== 'admin' || acc.adminRoleCode !== 'super_admin' || acc.isArchived || acc.status !== 'active') {
        return {
          ok: false,
          status: 403,
          code: 'SUPER_ADMIN_REQUIRED',
          error: 'Recovery challenges can only be issued for an active Super Admin account.',
        };
      }

      await client.query(
        `UPDATE accounts
         SET activation_code_hash = $2,
             activation_expires_at = $3,
             updated_at = now()
         WHERE id = $1`,
        [acc.id, params.challengeHash, params.expiresAt]
      );

      await client.query(`DELETE FROM auth_rate_limits WHERE bucket_key LIKE 'admin_recovery%'`);

      await this.appendAuditLog(client, {
        actorType: 'system',
        actorId: params.actorId,
        actorRole: 'super_admin',
        action: 'ADMIN_RECOVERY_CHALLENGE_ISSUED',
        entityType: 'accounts',
        entityId: acc.id,
        after: {
          userNumber: acc.userNumber,
          immutableAccountId: acc.id,
          expiresAt: params.expiresAt,
          channel: 'trusted_terminal_cli',
        },
      });

      return {
        ok: true,
        status: 200,
        data: { accountId: acc.id, userNumber: acc.userNumber, expiresAt: params.expiresAt },
      };
    });
  }

  async verifyAdminRecoveryChallenge(params: {
    userNumber: string;
    recoveryCode: string;
    verifyChallengeFn: (code: string, storedHash: string | null | undefined) => Promise<boolean>;
  }): Promise<StoreActionResult<{ accountId: string; userNumber: string; adminRoleCode: string; expiresAt: string }>> {
    const normalized = params.userNumber.trim().toUpperCase();
    const res = await this.pool.query(
      `SELECT * FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1)) LIMIT 1`,
      [normalized]
    );
    if (res.rows.length === 0) {
      return { ok: false, status: 401, code: 'INVALID_RECOVERY_CHALLENGE', error: 'Invalid or expired recovery challenge.' };
    }
    const acc = mapAccount(res.rows[0]);
    if (
      acc.role !== 'admin' ||
      acc.adminRoleCode !== 'super_admin' ||
      acc.isArchived ||
      acc.status !== 'active' ||
      !acc.activationCodeHash ||
      !acc.activationExpiresAt ||
      Date.now() > Date.parse(acc.activationExpiresAt)
    ) {
      return { ok: false, status: 401, code: 'INVALID_RECOVERY_CHALLENGE', error: 'Invalid or expired recovery challenge.' };
    }

    const ok = await params.verifyChallengeFn(params.recoveryCode, acc.activationCodeHash);
    if (!ok) {
      return { ok: false, status: 401, code: 'INVALID_RECOVERY_CHALLENGE', error: 'Invalid or expired recovery challenge.' };
    }

    return {
      ok: true,
      status: 200,
      data: {
        accountId: acc.id,
        userNumber: acc.userNumber,
        adminRoleCode: acc.adminRoleCode,
        expiresAt: acc.activationExpiresAt,
      },
    };
  }

  async completeOwnerAuthorizedAdminReset(params: {
    currentUserNumber: string;
    recoveryCode: string;
    newUserNumber: string;
    newPasswordHash: string;
    verifyChallengeFn: (code: string, storedHash: string | null | undefined) => Promise<boolean>;
  }): Promise<
    StoreActionResult<{
      accountId: string;
      previousUserNumber: string;
      newUserNumber: string;
      adminRoleCode: string;
      revokedSessionCount: number;
    }>
  > {
    const normalizedCurrent = params.currentUserNumber.trim().toUpperCase();
    const normalizedNew = params.newUserNumber.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{2,63}$/.test(normalizedNew)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_USER_ID_FORMAT',
        error: 'New Admin User ID must be 3–64 characters using letters, numbers, hyphens, or underscores.',
      };
    }
    if (!params.newPasswordHash || !params.newPasswordHash.startsWith('$scrypt$')) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PASSWORD_HASH',
        error: 'Password hash must be generated securely on the server.',
      };
    }

    return this.withTx(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('eleva_admin_owner_recovery'))`);

      const curRes = await client.query(
        `SELECT * FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1)) LIMIT 1 FOR UPDATE`,
        [normalizedCurrent]
      );
      if (curRes.rows.length === 0) {
        return { ok: false, status: 401, code: 'INVALID_RECOVERY_CHALLENGE', error: 'Invalid or expired recovery challenge.' };
      }
      const current = mapAccount(curRes.rows[0]);
      if (
        current.role !== 'admin' ||
        current.adminRoleCode !== 'super_admin' ||
        current.isArchived ||
        current.status !== 'active' ||
        !current.activationCodeHash ||
        !current.activationExpiresAt ||
        Date.now() > Date.parse(current.activationExpiresAt)
      ) {
        return { ok: false, status: 401, code: 'INVALID_RECOVERY_CHALLENGE', error: 'Invalid or expired recovery challenge.' };
      }

      const validChallenge = await params.verifyChallengeFn(params.recoveryCode, current.activationCodeHash);
      if (!validChallenge) {
        return { ok: false, status: 401, code: 'INVALID_RECOVERY_CHALLENGE', error: 'Invalid or expired recovery challenge.' };
      }

      const dupRes = await client.query(
        `SELECT id FROM accounts WHERE upper(btrim(user_number)) = upper(btrim($1)) AND id <> $2 LIMIT 1`,
        [normalizedNew, current.id]
      );
      if (dupRes.rows.length > 0) {
        return {
          ok: false,
          status: 409,
          code: 'USER_ID_ALREADY_EXISTS',
          error: 'That User ID is already assigned to another account. Please choose a unique Admin User ID.',
        };
      }

      const previousUserNumber = current.userNumber;
      const updRes = await client.query(
        `UPDATE accounts
         SET user_number = $2,
             password_hash = $3,
             password_updated_at = now(),
             activation_code_hash = NULL,
             activation_expires_at = NULL,
             must_change_password = false,
             temp_password_expires_at = NULL,
             legacy_migration_required = false,
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [current.id, normalizedNew, params.newPasswordHash]
      );
      const updated = mapAccount(updRes.rows[0]);

      // Revoke ALL active sessions for this account — fresh login required
      const revokeRes = await client.query(
        `UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
        [updated.id]
      );
      const revokedSessionCount = Number(revokeRes.rowCount ?? 0);

      // Clear stale login and recovery rate limits
      await client.query(
        `DELETE FROM auth_rate_limits
         WHERE bucket_key LIKE $1 OR bucket_key LIKE $2 OR bucket_key LIKE 'admin_recovery%'`,
        [`admin_login:%:${previousUserNumber.toUpperCase()}`, `admin_login:%:${updated.userNumber.toUpperCase()}`]
      );

      await this.appendAuditLog(client, {
        actorType: 'admin',
        actorId: updated.id,
        actorRole: updated.adminRoleCode || 'super_admin',
        action: 'ADMIN_OWNER_RECOVERY_RESET',
        entityType: 'accounts',
        entityId: updated.id,
        before: { userNumber: previousUserNumber },
        after: {
          userNumber: updated.userNumber,
          immutableAccountId: updated.id,
          role: updated.role,
          adminRoleCode: updated.adminRoleCode,
          revokedSessionCount,
          recoveryChallengeConsumed: true,
          reason: 'owner_verified_manual_reset',
        },
      });

      return {
        ok: true,
        status: 200,
        data: {
          accountId: updated.id,
          previousUserNumber,
          newUserNumber: updated.userNumber,
          adminRoleCode: updated.adminRoleCode || 'super_admin',
          revokedSessionCount,
        },
      };
    });
  }
}
