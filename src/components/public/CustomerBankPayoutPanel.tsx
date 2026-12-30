/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Customer Bank Account & Authoritative Payout Statement Panel
 * Wired directly to PostgreSQL backend APIs (zero local mock state or plaintext storage).
 */

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Landmark, Lock, RefreshCw } from 'lucide-react';
import { getInMemoryCsrfToken } from '../../services/securityApi';

interface PayableBreakdown {
  environment: string;
  approvedGrossIncomePaise: number;
  tdsDeductedPaise: number;
  netPayablePaise: number;
  pendingAmountPaise: number;
  reservedAmountPaise: number;
  alreadyPaidPaise: number;
  availableForWithdrawalPaise: number;
  shortfallStatus: string;
}

interface MaskedBankView {
  bankVersion: number;
  accountHolderName: string;
  bankName: string;
  ifscCode: string;
  accountNumberMasked: string;
  panMasked: string | null;
  kycStatus: string;
  verificationStatus: string;
  updatedAt: string;
}

const fmtInr = (paise: number) =>
  `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const CustomerBankPayoutPanel: React.FC = () => {
  const [payable, setPayable] = useState<PayableBreakdown | null>(null);
  const [fullStmt, setFullStmt] = useState<any>(null);
  const [bank, setBank] = useState<MaskedBankView | null>(null);
  const [unavailableMsg, setUnavailableMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [holderName, setHolderName] = useState('');
  const [bankName, setBankName] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [pan, setPan] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setUnavailableMsg(null);
    try {
      const [pRes, bRes, sRes] = await Promise.all([
        fetch('/api/wallet/me/payable-breakdown?environment=production', { credentials: 'include' }),
        fetch('/api/bank-account/me', { credentials: 'include' }),
        fetch('/api/wallet/me/full-statement?environment=production', { credentials: 'include' }),
      ]);
      if (pRes.status === 401 || bRes.status === 401) {
        setUnavailableMsg('Sign in with your Customer session to view verified bank payout records.');
        return;
      }
      if (sRes.ok) {
        const sd = await sRes.json();
        setFullStmt(sd.statement || null);
      }
      if (pRes.ok) {
        const pd = await pRes.json();
        setPayable(pd.payable || null);
      }
      if (bRes.status === 503) {
        setUnavailableMsg('Bank account encryption tables await migration 0016; live income & token statement below are active.');
        return;
      }
      if (bRes.ok) {
        const bd = await bRes.json();
        setBank(bd.bankAccount || null);
      }
    } catch {
      setUnavailableMsg('Unable to reach the server for bank payout status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bank-account/me', {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': getInMemoryCsrfToken() || '',
        },
        body: JSON.stringify({
          accountHolderName: holderName.trim(),
          bankName: bankName.trim(),
          ifscCode: ifscCode.trim().toUpperCase(),
          accountNumber: accountNumber.replace(/\s+/g, ''),
          pan: pan.trim() ? pan.trim().toUpperCase() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save bank details.');
      setBank(data.bankAccount || null);
      // Clear sensitive plaintext fields from memory immediately after save.
      setAccountNumber('');
      setPan('');
      setFeedback({
        type: 'success',
        text: 'Bank account encrypted and saved. Verification has been reset to "unverified" pending Admin KYC review.',
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to update bank details.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-[#143f2c]">
          <Landmark className="w-4 h-4 text-[#c6a87b]" />
          <span>Bank Payout Account & Statement</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="min-h-[34px] px-2.5 rounded-xl border border-[#d8d1c2] text-xs font-semibold text-[#143f2c] flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <a
            href="/api/wallet/me/payout-statement.csv?environment=production"
            className="min-h-[34px] px-3 rounded-xl bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Statement CSV
          </a>
        </div>
      </div>

      {unavailableMsg && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" />
          <span>{unavailableMsg}</span>
        </div>
      )}

      {payable && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="p-2.5 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2]">
            <div className="text-slate-600">Approved Gross</div>
            <div className="font-mono font-bold text-[#143f2c]">{fmtInr(payable.approvedGrossIncomePaise)}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2]">
            <div className="text-slate-600">TDS Deducted</div>
            <div className="font-mono font-bold text-[#143f2c]">{fmtInr(payable.tdsDeductedPaise)}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2]">
            <div className="text-slate-600">Paid / Reserved</div>
            <div className="font-mono font-bold text-[#143f2c]">
              {fmtInr(payable.alreadyPaidPaise)} / {fmtInr(payable.reservedAmountPaise)}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-800">Available</div>
            <div className="font-mono font-bold text-emerald-900">{fmtInr(payable.availableForWithdrawalPaise)}</div>
          </div>
        </div>
      )}

      {fullStmt && (
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
          <div className="font-bold text-[#143f2c]">Live Income, Token & Separate Product Benefit Statement</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2 rounded-lg bg-white border border-slate-200">
              <div className="text-[10px] uppercase text-slate-500">Direct + L1–L6</div>
              <div className="font-mono font-bold text-slate-900">
                {fmtInr((fullStmt.directIncomePaise || 0) + (fullStmt.levelIncomePaise?.total || 0))}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white border border-slate-200">
              <div className="text-[10px] uppercase text-slate-500">GPG 41% Income</div>
              <div className="font-mono font-bold text-slate-900">{fmtInr(fullStmt.gpg41PctIncomePaise)}</div>
            </div>
            <div className="p-2 rounded-lg bg-white border border-slate-200">
              <div className="text-[10px] uppercase text-slate-500">Token Balance (1:1 INR)</div>
              <div className="font-mono font-bold text-emerald-900">{fmtInr(fullStmt.tokenBalancePaise)}</div>
            </div>
            <div className="p-2 rounded-lg bg-white border border-amber-200">
              <div className="text-[10px] uppercase text-amber-800">Product Benefit (Separate)</div>
              <div className="font-mono font-bold text-amber-900">
                {fmtInr(fullStmt.productBenefitBalance?.availablePaise)}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white border border-slate-200">
              <div className="text-[10px] uppercase text-slate-500">Final Net Payable</div>
              <div className="font-mono font-bold text-slate-900">{fmtInr(fullStmt.finalNetPayablePaise)}</div>
            </div>
            <div className="p-2 rounded-lg bg-white border border-slate-200">
              <div className="text-[10px] uppercase text-slate-500">Remaining Payable</div>
              <div className="font-mono font-bold text-slate-900">{fmtInr(fullStmt.remainingPayablePaise)}</div>
            </div>
            <div className="p-2 rounded-lg bg-white border border-slate-200 col-span-2">
              <div className="text-[10px] uppercase text-slate-500">Payout Status</div>
              <div className="font-semibold text-amber-900">{fullStmt.payoutStatus}</div>
            </div>
          </div>
        </div>
      )}

      {bank && (
        <div className="p-3 rounded-xl bg-[#efebe0]/50 border border-[#d8d1c2] text-xs flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-[#143f2c]">
              {bank.accountHolderName} — {bank.bankName} ({bank.ifscCode})
            </div>
            <div className="font-mono text-slate-700">
              A/C: {bank.accountNumberMasked} · PAN: {bank.panMasked || 'Not provided'} · Version v{bank.bankVersion}
            </div>
          </div>
          <div className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white border border-[#d8d1c2] text-[#143f2c]">
            Bank: {bank.verificationStatus} · KYC: {bank.kycStatus}
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {!unavailableMsg && (
        <form onSubmit={handleSaveBank} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          <input
            type="text"
            required
            placeholder="Account Holder Name"
            value={holderName}
            onChange={(e) => setHolderName(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#d8d1c2]"
          />
          <input
            type="text"
            required
            placeholder="Bank Name"
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#d8d1c2]"
          />
          <input
            type="text"
            required
            placeholder="IFSC Code (e.g. HDFC0001234)"
            value={ifscCode}
            onChange={(e) => setIfscCode(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#d8d1c2] uppercase font-mono"
          />
          <input
            type="password"
            required
            autoComplete="off"
            placeholder="Account Number (9–18 digits)"
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#d8d1c2] font-mono"
          />
          <input
            type="text"
            autoComplete="off"
            placeholder="PAN (optional, e.g. ABCDE1234F)"
            value={pan}
            onChange={(e) => setPan(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#d8d1c2] uppercase font-mono"
          />
          <button
            type="submit"
            disabled={saving}
            className="min-h-[38px] px-4 rounded-xl bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-40 text-white font-bold cursor-pointer"
          >
            {saving ? 'Encrypting & Saving...' : 'Save Bank Account'}
          </button>
          <p className="sm:col-span-2 lg:col-span-3 text-[11px] text-slate-500">
            Security notice: Account numbers are encrypted with AES-256-GCM at rest. Updating bank details automatically resets verification status and requires fresh Admin KYC approval before any payout.
          </p>
        </form>
      )}
    </div>
  );
};
