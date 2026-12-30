/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Incremental Package Upgrade Workflow
 *
 * Approved incremental BV ONLY:
 *   - F → B: ₹28,000 BV
 *   - F → C: ₹94,000 BV
 *   - B → C: ₹66,000 BV
 *
 * Enforces:
 *   - Verified payment before applying upgrade
 *   - Idempotency key prevents duplicate commission or duplicate product entitlement
 *   - Preserves existing used/reserved product entitlement balances (adds ONLY incremental)
 *   - Triggers automatic rank recalculation after upgrade
 */

import React, { useMemo, useState } from 'react';
import { clothingDb } from '../../../db/indexedDb';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import { safeStorage } from '../../../utils/safeStorage';
import {
  calculatePackageUpgradeDelta,
  formatInrFromPaise,
} from '../../../utils/elevaAuthoritativeEngine';
import type { CustomerCategory } from '../../../types';
import { ArrowRightLeft, CheckCircle2, AlertCircle, ShieldCheck, History } from 'lucide-react';

const UPGRADE_LOG_KEY = 'eleva_package_upgrade_events_v1';

interface UpgradeAuditEvent {
  idempotencyKey: string;
  customerId: string;
  serialNumber: string;
  name: string;
  fromPackage: CustomerCategory;
  toPackage: CustomerCategory;
  incrementalBvInr: number;
  incrementalProductInr: number;
  paymentReference: string;
  actor: string;
  createdAt: string;
}

function loadUpgradeEvents(): UpgradeAuditEvent[] {
  try {
    const raw = safeStorage.getItem(UPGRADE_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const PackageUpgradePanel: React.FC<{ actorName?: string }> = ({
  actorName = 'Admin',
}) => {
  const { customers, refreshAllData } = useClothingWholesale();

  const eligibleMembers = useMemo(
    () => customers.filter((c) => !c.isArchived && (c.category === 'F' || c.category === 'B')),
    [customers]
  );

  const [selectedId, setSelectedId] = useState<string>('');
  const [targetPkg, setTargetPkg] = useState<CustomerCategory>('C');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentVerified, setPaymentVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [events, setEvents] = useState<UpgradeAuditEvent[]>(() => loadUpgradeEvents());

  const member = useMemo(
    () => eligibleMembers.find((c) => c.id === selectedId) || null,
    [eligibleMembers, selectedId]
  );

  const preview = useMemo(() => {
    if (!member) return null;
    return calculatePackageUpgradeDelta({
      accountId: member.id,
      fromPackage: member.category,
      toPackage: targetPkg,
    });
  }, [member, targetPkg]);

  const alreadyApplied = useMemo(() => {
    if (!preview) return false;
    return events.some((e) => e.idempotencyKey === preview.idempotencyKey);
  }, [events, preview]);

  const handleApplyUpgrade = async () => {
    if (!member || !preview || !preview.valid) {
      setFeedback({ type: 'error', text: preview?.error || 'Select a valid member and target package.' });
      return;
    }
    if (alreadyApplied) {
      setFeedback({ type: 'error', text: 'This upgrade was already applied (idempotency guard prevented duplicate commission/entitlement).' });
      return;
    }
    if (!paymentVerified || !paymentRef.trim()) {
      setFeedback({ type: 'error', text: 'Verified payment and a Payment Reference / UTR are required before upgrading.' });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const freshCust = await clothingDb.getCustomer(member.id);
      if (!freshCust) throw new Error('Member record not found.');

      const fromPkg = freshCust.category;
      const incrementalProductInr = preview.incrementalProductAllocationPaise / 100;

      // 1. Preserve existing entitlement & add ONLY incremental balance
      const existingEnt = await clothingDb.ensureCustomerEntitlement(freshCust.id, fromPkg);
      if (existingEnt) {
        const nextTotalLimit = Number(existingEnt.totalValueLimitNpr || 0) + incrementalProductInr;
        await clothingDb.saveCustomerEntitlementConfig({
          customerId: freshCust.id,
          packageType: fromPkg,
          totalValueLimitNpr: nextTotalLimit,
        });
      }

      // 2. Update member package (never erasing originalPackageCategory history!)
      freshCust.initialPackageCategory = freshCust.initialPackageCategory || fromPkg;
      freshCust.category = targetPkg;
      freshCust.updatedAt = new Date().toISOString();
      await clothingDb.saveCustomer(freshCust);

      // 3. Record idempotent incremental allocation (delta BV ONLY — never re-pays old package BV!)
      const allocRes = await clothingDb.recordPackageAllocationForPackage({
        customerId: freshCust.id,
        packageType: targetPkg,
        sourceType: 'package_upgrade',
        sourceKey: preview.idempotencyKey,
        upgradeFromCategory: fromPkg,
        upgradeDeltaOnly: true,
        notes: `Verified incremental upgrade ${fromPkg}→${targetPkg} · Ref: ${paymentRef.trim()}`,
        actor: actorName,
        autoMatchBinary: false,
      });
      if (allocRes.success && allocRes.allocation) {
        await clothingDb
          .distributeMatrixCommission(allocRes.allocation.id, actorName, {
            treeId: 'main',
            transactionDate: new Date().toISOString().slice(0, 10),
          })
          .catch(() => {});
      }

      // 4. Ensure new package entitlement exists cleanly & trigger rank recalculation
      await clothingDb.ensureCustomerEntitlement(freshCust.id, targetPkg);
      await clothingDb.recalculateCustomerCRank(freshCust.id).catch(() => {});

      const newEvt: UpgradeAuditEvent = {
        idempotencyKey: preview.idempotencyKey,
        customerId: freshCust.id,
        serialNumber: freshCust.serialNumber,
        name: freshCust.name,
        fromPackage: fromPkg,
        toPackage: targetPkg,
        incrementalBvInr: preview.incrementalBvPaise / 100,
        incrementalProductInr,
        paymentReference: paymentRef.trim(),
        actor: actorName,
        createdAt: new Date().toISOString(),
      };
      const nextEvents = [newEvt, ...events].slice(0, 50);
      setEvents(nextEvents);
      safeStorage.setItem(UPGRADE_LOG_KEY, JSON.stringify(nextEvents));

      await refreshAllData();
      setPaymentRef('');
      setPaymentVerified(false);
      setFeedback({
        type: 'success',
        text: `Upgraded ${freshCust.serialNumber} (${fromPkg}→${targetPkg}) on incremental BV ${formatInrFromPaise(preview.incrementalBvPaise)}. Existing product balances and history preserved.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Upgrade failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 space-y-4">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-[#c6a87b]">
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Incremental BV Only · Zero Double Counting</span>
          </div>
          <h2 className="text-lg font-bold text-[#143f2c] mt-0.5">Package Upgrade Workflow</h2>
          <p className="text-xs text-slate-600">
            F→B: ₹28,000 BV | F→C: ₹94,000 BV | B→C: ₹66,000 BV. Upgrades never reset existing product balances or historical income, and are distinct from Rank Promotion.
          </p>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-xl border flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block font-semibold text-[#143f2c] mb-1">Select Member (Pkg F or B)</label>
            <select
              value={selectedId}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setFeedback(null);
              }}
              className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl font-semibold text-[#143f2c]"
            >
              <option value="">-- Select Member --</option>
              {eligibleMembers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.serialNumber} · {c.name} (Current: {c.category})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-[#143f2c] mb-1">Target Package</label>
            <select
              value={targetPkg}
              onChange={(e) => setTargetPkg(e.target.value as CustomerCategory)}
              className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl font-bold text-[#143f2c]"
            >
              <option value="B">Package B (Baron)</option>
              <option value="C">Package C (Count)</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-[#143f2c] mb-1">Payment Reference / UTR *</label>
            <input
              value={paymentRef}
              onChange={(e) => setPaymentRef(e.target.value)}
              placeholder="e.g. UTR-UPG-001"
              className="w-full px-3 py-2.5 bg-[#faf8f4] border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>
        </div>

        {member && preview && (
          <div className="p-4 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl space-y-3">
            {!preview.valid ? (
              <div className="text-rose-800 font-semibold">{preview.error}</div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <div className="text-[10px] text-slate-500">Previous Paid BV</div>
                    <div className="font-mono font-bold text-[#143f2c]">
                      {formatInrFromPaise(preview.previousPaidBvPaise)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">New Package BV</div>
                    <div className="font-mono font-bold text-[#143f2c]">
                      {formatInrFromPaise(preview.targetBvPaise)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Incremental BV</div>
                    <div className="font-mono font-bold text-emerald-800">
                      {formatInrFromPaise(preview.incrementalBvPaise)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Additional Product Entitlement</div>
                    <div className="font-mono font-bold text-[#143f2c]">
                      {formatInrFromPaise(preview.incrementalProductAllocationPaise)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Incremental Direct</div>
                    <div className="font-mono font-bold">{formatInrFromPaise(preview.incrementalDirectPaise)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Incremental Rebate</div>
                    <div className="font-mono font-bold">{formatInrFromPaise(preview.incrementalRebatePaise)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Incremental Level Pool (43% max w/ L6)</div>
                    <div className="font-mono font-bold">{formatInrFromPaise(preview.incrementalLevelPoolL1ToL5Paise)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Idempotency Status</div>
                    <div className={`font-bold text-[10px] uppercase ${alreadyApplied ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {alreadyApplied ? 'Already Applied' : 'Ready'}
                    </div>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-[11px] text-[#143f2c] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={paymentVerified}
                    onChange={(e) => setPaymentVerified(e.target.checked)}
                  />
                  <span>I confirm incremental upgrade payment has been verified in full.</span>
                </label>

                <button
                  type="button"
                  disabled={busy || alreadyApplied || !paymentVerified || !paymentRef.trim()}
                  onClick={handleApplyUpgrade}
                  className="px-5 py-2.5 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-45 text-[#efebe0] rounded-xl font-bold flex items-center gap-2 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-[#c6a87b]" />
                  <span>{busy ? 'Applying Upgrade...' : `Apply ${member.category} → ${targetPkg} Upgrade`}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Upgrade Audit Log */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 space-y-2">
        <div className="flex items-center gap-2 font-bold text-[#143f2c]">
          <History className="w-4 h-4 text-[#c6a87b]" />
          <span>Package Upgrade History ({events.length})</span>
        </div>
        {events.length === 0 ? (
          <p className="text-[11px] text-slate-500">No upgrades recorded yet.</p>
        ) : (
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {events.map((e) => (
              <div
                key={e.idempotencyKey}
                className="p-2.5 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl flex flex-wrap justify-between gap-2 text-[11px]"
              >
                <span>
                  <strong className="font-mono text-[#143f2c]">{e.serialNumber}</strong> · {e.name} ({e.fromPackage} → {e.toPackage}) · +₹{e.incrementalBvInr.toLocaleString('en-IN')} BV · Ref <span className="font-mono">{e.paymentReference}</span>
                </span>
                <span className="font-mono text-slate-500">{e.createdAt.slice(0, 16).replace('T', ' ')}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
