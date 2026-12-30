/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import type { CustomerCategory } from '../../../types';
import { CONFIRMED_PACKAGE_SPECS, formatPaiseInr } from '../../../utils/elevaAuthoritativeEngine';
import {
  UserPlus,
  Users,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Download,
  FlaskConical,
  Upload,
  Lock,
} from 'lucide-react';

export type WorkspaceEnvironment = 'production' | 'sandbox';

interface MemberGrowthAndBatchPanelProps {
  mode: 'single' | 'batch';
  environment: WorkspaceEnvironment;
  backendMode: 'postgres_live' | 'local_indexeddb';
  selectedTreeId: string;
  monthKey: string;
  onSelectCustomerProfile: (customerId: string) => void;
}

interface ParsedBatchRow {
  rowNumber: number;
  userNumber?: string;
  fullName: string;
  phone: string;
  email?: string;
  packageCategory: CustomerCategory;
  sponsorRef?: string | null;
  matrixParentRef?: string | null;
  approvedLimitAmount?: number;
  paymentVerified?: boolean;
  paymentReference?: string;
}

interface BatchValidationResult {
  batchCode: string;
  totalRows: number;
  validCount: number;
  errorCount: number;
  rows: Array<{
    rowNumber: number;
    userNumber: string;
    fullName: string;
    packageCategory: CustomerCategory;
    status: 'valid' | 'committed' | 'error';
    detail: string;
  }>;
}

function parseCsvRows(csvText: string): ParsedBatchRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const hasHeader = /name|package|phone/i.test(lines[0]);
  const dataLines = hasHeader ? lines.slice(1) : lines;
  return dataLines.map((line, idx) => {
    const parts = line.split(',').map((p) => p.trim());
    const pkgRaw = (parts[3] || 'C').toUpperCase();
    const packageCategory: CustomerCategory =
      pkgRaw === 'B' || pkgRaw === 'F' ? pkgRaw : 'C';
    return {
      rowNumber: idx + 1,
      userNumber: parts[0] || undefined,
      fullName: parts[1] || '',
      phone: parts[2] || '',
      packageCategory,
      sponsorRef: parts[4] || null,
      matrixParentRef: parts[5] || null,
      approvedLimitAmount: parts[6] ? Number(parts[6]) : undefined,
      paymentVerified: /^(true|1|yes|paid)$/i.test(parts[7] || ''),
      paymentReference: parts[8] || undefined,
    };
  });
}

export const MemberGrowthAndBatchPanel: React.FC<MemberGrowthAndBatchPanelProps> = ({
  mode,
  environment,
  backendMode,
  selectedTreeId,
  monthKey,
  onSelectCustomerProfile,
}) => {
  const {
    customers,
    matrixTrees,
    matrixPlacements,
    packageAllocations,
    accountingCommissions,
    createMemberAndPlaceInTree,
    recordPackageAllocationForPackage,
  } = useClothingWholesale();

  const isSandbox = environment === 'sandbox';

  // Single manual member form state
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [packageCategory, setPackageCategory] = useState<CustomerCategory>('C');
  const [treeId, setTreeId] = useState<string>(selectedTreeId || 'main');
  const [sponsorId, setSponsorId] = useState<string>('');
  const [matrixParentId, setMatrixParentId] = useState<string>('');
  const [approvedLimit, setApprovedLimit] = useState<string>('101000');
  const [paymentVerified, setPaymentVerified] = useState(false);
  const [paymentReference, setPaymentReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'warn'; text: string } | null>(null);

  // Batch state (100 per batch, 100 -> 500 growth tracker)
  const [batchCode, setBatchCode] = useState<string>(() => `BATCH-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-01`);
  const [csvInput, setCsvInput] = useState<string>('');
  const [batchResult, setBatchResult] = useState<BatchValidationResult | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [sandboxCommittedTotal, setSandboxCommittedTotal] = useState(0);
  const [sandboxBatches, setSandboxBatches] = useState<Array<{ batchCode: string; count: number; status: string; createdAt: string }>>([]);

  const activeTree = useMemo(
    () => matrixTrees.find((t) => t.id === treeId) || matrixTrees[0],
    [matrixTrees, treeId]
  );

  const treeNodes = useMemo(
    () => matrixPlacements.filter((n) => (n.treeId || 'main') === (activeTree?.id || 'main')),
    [matrixPlacements, activeTree]
  );

  const handlePackageChange = (pkg: CustomerCategory) => {
    setPackageCategory(pkg);
    setApprovedLimit(String(CONFIRMED_PACKAGE_SPECS[pkg].basePricePaise / 100));
  };

  const handleBackupDownload = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      environment,
      backendMode,
      counts: {
        customers: customers.length,
        matrixTrees: matrixTrees.length,
        matrixPlacements: matrixPlacements.length,
        packageAllocations: packageAllocations.length,
        accountingCommissions: accountingCommissions.length,
      },
      customers,
      matrixTrees,
      matrixPlacements,
      packageAllocations,
      accountingCommissions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `eleva-backup-${environment}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice({ type: 'success', text: `Historical backup exported (${customers.length} members, ${matrixPlacements.length} placements).` });
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!fullName.trim() || !phone.trim()) {
      setNotice({ type: 'error', text: 'Full Name and Mobile Number are required.' });
      return;
    }

    setSubmitting(true);
    try {
      if (backendMode === 'postgres_live') {
        const res = await fetch('/api/admin/members/register-integrated', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            environment,
            fullName: fullName.trim(),
            businessName: businessName.trim() || undefined,
            phone: phone.trim(),
            email: email.trim() || undefined,
            packageCategory,
            treeId: activeTree?.id || 'main',
            sponsorAccountId: sponsorId || null,
            matrixParentAccountId: matrixParentId || null,
            approvedLimitAmount: Number(approvedLimit) || undefined,
            paymentVerified,
            paymentReference: paymentReference.trim() || undefined,
            monthKey,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setNotice({ type: 'error', text: data.error || 'Server rejected member registration.' });
          return;
        }
        const blocked = data.purchaseResult?.blockedComponents?.length || 0;
        setNotice({
          type: blocked > 0 ? 'warn' : 'success',
          text: `Saved ${data.account.userNumber} in ${environment.toUpperCase()} (${data.placement.branchPath}).${
            blocked > 0 ? ` Unapproved rules held ${blocked} component(s).` : ''
          }`,
        });
      } else {
        // Local IndexedDB mode — strictly refuse Sandbox writes into production IndexedDB!
        if (isSandbox) {
          setNotice({
            type: 'warn',
            text: 'Sandbox mode is isolated: local browser DB writes are blocked so real Production members, stock, and ledgers stay untouched. Configure PostgreSQL (DATABASE_URL) or enable VITE_CLEAN_TEST_MODE for isolated DB writes.',
          });
          return;
        }
        const res = await createMemberAndPlaceInTree({
          treeId: activeTree?.id || 'main',
          name: fullName.trim(),
          businessName: businessName.trim() || undefined,
          phone: phone.trim(),
          category: packageCategory,
          sponsorCustomerId: sponsorId || null,
          parentCustomerId: matrixParentId || null,
          actor: 'Admin',
        });
        if (!res.success || !res.customer) {
          setNotice({ type: 'error', text: res.error || 'Failed to register member.' });
          return;
        }
        if (paymentVerified) {
          await recordPackageAllocationForPackage({
            customerId: res.customer.id,
            packageType: packageCategory,
            sourceType: 'direct_c_package',
            sourceKey: `manual:${res.customer.id}:${packageCategory}`,
            actor: 'Admin',
          });
        }
        setNotice({
          type: 'success',
          text: `Member ${res.customer.serialNumber} (${res.customer.name}) added and placed in ${activeTree?.treeName || 'Main Matrix'}.`,
        });
        onSelectCustomerProfile(res.customer.id);
      }
      setFullName('');
      setBusinessName('');
      setPhone('');
      setEmail('');
      setPaymentReference('');
      setPaymentVerified(false);
    } finally {
      setSubmitting(false);
    }
  };

  const generateSandboxBatchCsv = () => {
    if (!isSandbox) return;
    const baseNum = sandboxCommittedTotal + 1;
    const lines = ['userNumber,fullName,phone,package,sponsorRef,matrixParentRef,approvedLimit,paymentVerified,paymentRef'];
    for (let i = 0; i < 100; i++) {
      const idx = baseNum + i;
      const pkg = idx % 5 === 0 ? 'B' : idx % 7 === 0 ? 'F' : 'C';
      const limit = CONFIRMED_PACKAGE_SPECS[pkg].basePricePaise / 100;
      const serial = `SBX-${String(idx).padStart(4, '0')}`;
      const parentSerial = idx === 1 ? '' : `SBX-${String(Math.floor((idx - 2) / 4) + 1).padStart(4, '0')}`;
      const sponsorSerial = idx === 1 ? '' : `SBX-0001`;
      lines.push(
        `${serial},Sandbox Member ${idx},98000${String(idx).padStart(5, '0')},${pkg},${sponsorSerial},${parentSerial},${limit},true,SBX-PAY-${idx}`
      );
    }
    setCsvInput(lines.join('\n'));
    setBatchCode(`SBX-BATCH-${String(sandboxBatches.length + 1).padStart(2, '0')}`);
    setNotice({ type: 'warn', text: 'Prepared 100 isolated SANDBOX test rows. Click Dry-Run Validate to verify before committing.' });
  };

  const runBatch = async (dryRun: boolean) => {
    setNotice(null);
    const rows = parseCsvRows(csvInput);
    if (rows.length === 0) {
      setNotice({ type: 'error', text: 'Paste CSV rows or load a file first.' });
      return;
    }
    if (rows.length > 100) {
      setNotice({ type: 'error', text: `Batch has ${rows.length} rows. Maximum allowed per batch is 100 members (split 500 into 5 batches of 100).` });
      return;
    }

    setBatchBusy(true);
    try {
      if (backendMode === 'postgres_live') {
        const res = await fetch('/api/admin/members/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            batchCode: batchCode.trim(),
            environment,
            treeId: activeTree?.id || 'main',
            dryRun,
            monthKey,
            members: rows,
          }),
        });
        const data = await res.json();
        const job = data.job;
        if (job) {
          setBatchResult({
            batchCode: job.batchCode,
            totalRows: job.requestedCount,
            validCount: dryRun ? job.validatedCount : job.committedCount,
            errorCount: job.failedCount,
            rows: (job.report?.rows || []).map((r: any) => ({
              rowNumber: r.rowNumber,
              userNumber: r.userNumber,
              fullName: r.fullName,
              packageCategory: r.packageCategory,
              status: r.status,
              detail: r.error || (r.depth !== undefined ? `Depth L${r.depth} · Slot #${r.positionIndex}` : 'OK'),
            })),
          });
        }
        if (!res.ok) {
          setNotice({ type: 'error', text: data.error || 'Batch failed validation or rolled back.' });
          return;
        }
        if (!dryRun && isSandbox) {
          setSandboxCommittedTotal((p) => p + (job?.committedCount || 0));
          setSandboxBatches((p) => [
            { batchCode, count: job?.committedCount || rows.length, status: 'committed', createdAt: new Date().toISOString() },
            ...p,
          ]);
        }
        setNotice({
          type: dryRun ? 'success' : 'warn',
          text: dryRun
            ? `Dry-run passed: ${job?.validatedCount || rows.length}/${rows.length} rows valid.`
            : `Committed batch ${batchCode} (${job?.committedCount || rows.length} members) in ${environment.toUpperCase()}.`,
        });
      } else {
        // Offline client-side validation (never commits fake rows into Production IndexedDB)
        const seen = new Set(customers.map((c) => (c.serialNumber || '').toUpperCase()));
        const evaluated = rows.map((r) => {
          const serial = (r.userNumber || `ROW-${r.rowNumber}`).toUpperCase();
          if (!r.fullName.trim() || !r.phone.trim()) {
            return { rowNumber: r.rowNumber, userNumber: serial, fullName: r.fullName, packageCategory: r.packageCategory, status: 'error' as const, detail: 'Missing full name or phone' };
          }
          if (seen.has(serial)) {
            return { rowNumber: r.rowNumber, userNumber: serial, fullName: r.fullName, packageCategory: r.packageCategory, status: 'error' as const, detail: `Duplicate Member ID ${serial}` };
          }
          seen.add(serial);
          return { rowNumber: r.rowNumber, userNumber: serial, fullName: r.fullName, packageCategory: r.packageCategory, status: 'valid' as const, detail: `Pkg ${r.packageCategory} limit ₹${(CONFIRMED_PACKAGE_SPECS[r.packageCategory].basePricePaise / 100).toLocaleString('en-IN')}` };
        });
        const validCount = evaluated.filter((e) => e.status === 'valid').length;
        const errorCount = evaluated.filter((e) => e.status === 'error').length;
        setBatchResult({ batchCode, totalRows: rows.length, validCount, errorCount, rows: evaluated });
        if (!dryRun) {
          setNotice({
            type: 'warn',
            text: `Preview validated (${validCount}/${rows.length}). Server batch commit requires PostgreSQL DATABASE_URL so transactions, package limits, and Sandbox isolation stay authoritative.`,
          });
        } else {
          setNotice({
            type: errorCount === 0 ? 'success' : 'error',
            text: `Offline dry-run complete: ${validCount} valid, ${errorCount} error(s).`,
          });
        }
      }
    } finally {
      setBatchBusy(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvInput(reader.result);
      }
    };
    reader.readAsText(file);
  };

  if (mode === 'single') {
    return (
      <div className="space-y-4">
        {notice && (
          <div
            className={`p-3 rounded-xl border text-[11px] flex items-center gap-2 ${
              notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : notice.type === 'warn'
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {notice.type === 'error' ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span>{notice.text}</span>
          </div>
        )}

        <form onSubmit={handleManualSubmit} className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#d8d1c2]">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#143f2c]" />
              <h3 className="text-sm font-bold text-[#143f2c]">
                Add Member & Integrated Matrix Placement ({environment.toUpperCase()})
              </h3>
            </div>
            <button
              type="button"
              onClick={handleBackupDownload}
              className="px-3 py-1.5 bg-[#efebe0] border border-[#d8d1c2] rounded-xl font-semibold text-[#143f2c] flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Backup Snapshot JSON
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Full Name *</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} required className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl" placeholder="Partner Full Name" />
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Mobile Number *</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} required className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono" placeholder="10-digit mobile" />
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Business / Shop Name</label>
              <input value={businessName} onChange={(e) => setBusinessName(e.target.value)} className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl" placeholder="Optional" />
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Email</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl" placeholder="Optional" />
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Package (Confirmed Base)</label>
              <select value={packageCategory} onChange={(e) => handlePackageChange(e.target.value as CustomerCategory)} className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-semibold">
                <option value="C">Package C — {formatPaiseInr(CONFIRMED_PACKAGE_SPECS.C.basePricePaise)}</option>
                <option value="B">Package B — {formatPaiseInr(CONFIRMED_PACKAGE_SPECS.B.basePricePaise)}</option>
                <option value="F">Package F — {formatPaiseInr(CONFIRMED_PACKAGE_SPECS.F.basePricePaise)} (locked until Premium)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Approved Package Limit (INR)</label>
              <input type="number" min={0} value={approvedLimit} onChange={(e) => setApprovedLimit(e.target.value)} className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Existing Matrix Tree</label>
              <select value={treeId} onChange={(e) => setTreeId(e.target.value)} className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl">
                {matrixTrees.map((t) => (
                  <option key={t.id} value={t.id}>{t.treeName} ({t.positionsPerParent}×{t.maxDepth})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Sponsor ID (Direct Upline Recipient)</label>
              <select value={sponsorId} onChange={(e) => setSponsorId(e.target.value)} className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl">
                <option value="">-- No Sponsor (Direct Upline Held) --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.serialNumber} · {c.name} (Pkg {c.category})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Matrix Placement Parent (Separate from Sponsor)</label>
              <select value={matrixParentId} onChange={(e) => setMatrixParentId(e.target.value)} className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl">
                <option value="">-- Tree Head (Only if tree is empty) --</option>
                {treeNodes.map((n) => (
                  <option key={n.id} value={n.customerId}>{n.customerSerial} · {n.customerName} (L{n.depth})</option>
                ))}
              </select>
            </div>
          </div>

          <div className="p-3.5 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 font-semibold text-[#143f2c] cursor-pointer">
              <input type="checkbox" checked={paymentVerified} onChange={(e) => setPaymentVerified(e.target.checked)} className="w-4 h-4" />
              Payment Verified (auto-post allocation, GPG, Premium & locked reserve)
            </label>
            {paymentVerified && (
              <input
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="Payment Ref / UTR / Receipt #"
                className="flex-1 min-w-[200px] px-3 py-1.5 bg-white border border-[#d8d1c2] rounded-xl font-mono"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-amber-700" />
              Unapproved rates (Matrix levels, 5-2-2-1, Dubai %, TDS conflict, GST) never post automatically.
            </span>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 bg-[#143f2c] text-[#efebe0] rounded-xl font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {submitting ? 'Validating & Saving...' : 'Validate & Save Member'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {notice && (
        <div
          className={`p-3 rounded-xl border text-[11px] flex items-center gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notice.type === 'warn'
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {notice.type === 'error' ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* 100 -> 500 Batch Growth Progress */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#143f2c]" />
            <h3 className="text-sm font-bold text-[#143f2c]">
              Batch Member Growth — 100 Members/Batch (100 → 200 → 300 → 400 → 500)
            </h3>
          </div>
          <span className={`px-2.5 py-1 rounded-lg font-bold text-[10px] ${isSandbox ? 'bg-amber-200 text-amber-950' : 'bg-[#143f2c] text-[#efebe0]'}`}>
            {isSandbox ? 'SANDBOX ISOLATED' : 'PRODUCTION'}
          </span>
        </div>

        <div className="grid grid-cols-5 gap-2">
          {[100, 200, 300, 400, 500].map((target) => {
            const count = isSandbox ? sandboxCommittedTotal : customers.length;
            const done = count >= target;
            return (
              <div
                key={target}
                className={`p-2.5 rounded-xl border text-center ${
                  done ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-[#f7f4ec] border-[#d8d1c2] text-slate-600'
                }`}
              >
                <div className="text-[10px] font-semibold">Milestone</div>
                <div className="font-mono font-bold text-sm">{target}</div>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-semibold text-[#143f2c] mb-1">Batch Code (Idempotent)</label>
            <input value={batchCode} onChange={(e) => setBatchCode(e.target.value)} className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-[#143f2c] mb-1">Target Matrix Tree</label>
            <select value={treeId} onChange={(e) => setTreeId(e.target.value)} className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl">
              {matrixTrees.map((t) => (
                <option key={t.id} value={t.id}>{t.treeName}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <label className="flex-1 px-3 py-2 bg-[#efebe0] border border-[#d8d1c2] rounded-xl font-semibold text-[#143f2c] flex items-center justify-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Upload CSV
              <input type="file" accept=".csv,.txt" onChange={handleFileUpload} className="hidden" />
            </label>
            <button
              type="button"
              disabled={!isSandbox}
              onClick={generateSandboxBatchCsv}
              title={isSandbox ? 'Generate 100 isolated sandbox rows' : 'Switch to SANDBOX to generate test rows'}
              className="flex-1 px-3 py-2 bg-amber-100 border border-amber-300 text-amber-950 rounded-xl font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              Gen 100
            </button>
          </div>
        </div>

        <div>
          <label className="block font-semibold text-[#143f2c] mb-1">
            CSV Rows (userNumber, fullName, phone, package[B|C|F], sponsorRef, matrixParentRef, approvedLimit, paymentVerified, paymentRef)
          </label>
          <textarea
            rows={7}
            value={csvInput}
            onChange={(e) => setCsvInput(e.target.value)}
            placeholder="ELV-101,Member Name,9800000101,C,ELV-001,ELV-001,101000,true,UTR101"
            className="w-full p-3 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono text-[11px]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleBackupDownload}
            className="px-3 py-2 bg-[#efebe0] border border-[#d8d1c2] rounded-xl font-semibold text-[#143f2c] flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Backup First
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void runBatch(true)}
              className="px-4 py-2 bg-[#efebe0] border border-[#143f2c] text-[#143f2c] rounded-xl font-bold cursor-pointer disabled:opacity-50"
            >
              Dry-Run Validate
            </button>
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void runBatch(false)}
              className="px-4 py-2 bg-[#143f2c] text-[#efebe0] rounded-xl font-bold cursor-pointer disabled:opacity-50"
            >
              {batchBusy ? 'Processing...' : 'Commit Batch (≤100)'}
            </button>
          </div>
        </div>
      </div>

      {batchResult && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-[#143f2c]">
              Batch Report: {batchResult.batchCode} ({batchResult.validCount} OK · {batchResult.errorCount} Errors / {batchResult.totalRows})
            </h4>
          </div>
          <div className="max-h-64 overflow-y-auto overflow-x-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="bg-[#efebe0] text-[#143f2c] text-left">
                  <th className="p-2">#</th>
                  <th className="p-2">Member ID</th>
                  <th className="p-2">Name</th>
                  <th className="p-2">Pkg</th>
                  <th className="p-2">Status</th>
                  <th className="p-2">Details</th>
                </tr>
              </thead>
              <tbody>
                {batchResult.rows.map((r) => (
                  <tr key={r.rowNumber} className="border-b border-slate-100">
                    <td className="p-2 font-mono">{r.rowNumber}</td>
                    <td className="p-2 font-mono font-bold">{r.userNumber}</td>
                    <td className="p-2">{r.fullName}</td>
                    <td className="p-2 font-mono">{r.packageCategory}</td>
                    <td className={`p-2 uppercase font-bold text-[10px] ${r.status === 'error' ? 'text-rose-700' : 'text-emerald-700'}`}>{r.status}</td>
                    <td className="p-2 text-slate-600">{r.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
