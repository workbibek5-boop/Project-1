/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  AlertCircle,
  Edit2,
  Eye,
  EyeOff,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import {
  DEFAULT_FUTURE_PLANS,
  DEFAULT_PUBLIC_FAQS,
  DEFAULT_WEBSITE_CONTENT,
  FuturePlanItem,
  PublicWebsiteContent,
  PublicWebsiteFaqItem,
} from '../../utils/categoryPricing';
import { ACCEPT_BRAND_IMAGE_ATTR, readValidatedImageAsDataUrl } from '../../utils/assetValidation';

export const WebsiteFuturePlansManager: React.FC = () => {
  const { settings, updateSettings } = useClothingWholesale();
  const [activeSubTab, setActiveSubTab] = useState<'plans' | 'content' | 'faq'>('plans');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const plans = useMemo<FuturePlanItem[]>(() => {
    const raw =
      settings.futurePlans && settings.futurePlans.length > 0
        ? settings.futurePlans
        : DEFAULT_FUTURE_PLANS;
    return [...raw].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [settings.futurePlans]);

  const faqs = useMemo<PublicWebsiteFaqItem[]>(() => {
    const raw =
      settings.websiteFaqItems && settings.websiteFaqItems.length > 0
        ? settings.websiteFaqItems
        : DEFAULT_PUBLIC_FAQS;
    return [...raw].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [settings.websiteFaqItems]);

  const [editingPlan, setEditingPlan] = useState<FuturePlanItem | null>(null);
  const [deletePlanId, setDeletePlanId] = useState<string | null>(null);
  const [websiteContent, setWebsiteContent] = useState<PublicWebsiteContent>({
    ...DEFAULT_WEBSITE_CONTENT,
    ...(settings.websiteContent || {}),
  });
  const [editingFaq, setEditingFaq] = useState<PublicWebsiteFaqItem | null>(null);

  const persistSettings = async (patch: Partial<typeof settings>, successText: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      await updateSettings(patch);
      setFeedback({ type: 'success', text: successText });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Unexpected error.' });
    } finally {
      setSaving(false);
    }
  };

  const handlePlanImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingPlan) return;
    setFeedback(null);
    const res = await readValidatedImageAsDataUrl(file, 'banner');
    if (!res.success || !res.dataUrl) {
      setFeedback({ type: 'error', text: res.error || 'Invalid image file (max 5 MB PNG/JPG/WebP).' });
      e.target.value = '';
      return;
    }
    setEditingPlan((prev) => (prev ? { ...prev, imageUrl: res.dataUrl } : null));
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan || !editingPlan.title.trim()) {
      setFeedback({ type: 'error', text: 'Plan title is required.' });
      return;
    }
    const now = new Date().toISOString();
    const exists = plans.some((p) => p.id === editingPlan.id);
    const nextPlans = exists
      ? plans.map((p) => (p.id === editingPlan.id ? { ...editingPlan, updatedAt: now } : p))
      : [...plans, { ...editingPlan, createdAt: now, updatedAt: now }];

    await persistSettings(
      { futurePlans: nextPlans.map((p, idx) => ({ ...p, sortOrder: idx + 1 })) },
      exists ? 'Future plan updated.' : 'New future plan added.'
    );
    setEditingPlan(null);
  };

  const handleTogglePublishPlan = async (planId: string) => {
    const nextPlans = plans.map((p) =>
      p.id === planId ? { ...p, isPublished: !p.isPublished, updatedAt: new Date().toISOString() } : p
    );
    await persistSettings({ futurePlans: nextPlans }, 'Plan visibility updated on Public Website.');
  };

  const handleMovePlan = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= plans.length) return;
    const reordered = [...plans];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    const normalized = reordered.map((p, i) => ({ ...p, sortOrder: i + 1 }));
    await persistSettings({ futurePlans: normalized }, 'Future plan display order updated.');
  };

  const handleDeletePlan = async (id: string) => {
    const nextPlans = plans
      .filter((p) => p.id !== id)
      .map((p, i) => ({ ...p, sortOrder: i + 1 }));
    setDeletePlanId(null);
    await persistSettings({ futurePlans: nextPlans }, 'Future plan removed.');
  };

  const handleSaveFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFaq || !editingFaq.question.trim() || !editingFaq.answer.trim()) {
      setFeedback({ type: 'error', text: 'Question and answer are required.' });
      return;
    }
    const exists = faqs.some((f) => f.id === editingFaq.id);
    const nextFaqs = exists
      ? faqs.map((f) => (f.id === editingFaq.id ? editingFaq : f))
      : [...faqs, editingFaq];
    await persistSettings(
      { websiteFaqItems: nextFaqs.map((f, idx) => ({ ...f, sortOrder: idx + 1 })) },
      exists ? 'FAQ entry updated.' : 'FAQ entry added.'
    );
    setEditingFaq(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#c6a87b]/35 pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#c6a87b]">
            Public Information Website CMS
          </p>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#143f2c] mt-1">
            Company Website & Future Plans
          </h1>
          <p className="text-xs text-[#143f2c]/75 mt-0.5">
            Changes saved here appear immediately on the public-facing website before customer login.
          </p>
        </div>

        <div className="flex items-center gap-1 bg-[#efebe0] p-1 rounded-xl border border-[#c6a87b]/35">
          {[
            { id: 'plans' as const, label: 'Future Plans' },
            { id: 'content' as const, label: 'Company Copy' },
            { id: 'faq' as const, label: 'FAQs' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                activeSubTab === tab.id
                  ? 'bg-[#143f2c] text-[#efebe0]'
                  : 'text-[#143f2c]/80 hover:text-[#143f2c]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* TAB 1: FUTURE PLANS */}
      {activeSubTab === 'plans' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-xs text-[#143f2c]/75">
              {plans.filter((p) => p.isPublished).length} published · {plans.length} total plans
            </p>
            <button
              type="button"
              onClick={() =>
                setEditingPlan({
                  id: `plan-${Date.now()}`,
                  title: '',
                  description: '',
                  expectedBenefits: '',
                  plannedStatus: 'planned',
                  isPublished: true,
                  sortOrder: plans.length + 1,
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                })
              }
              className="px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-[#efebe0] rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#c6a87b]" />
              <span>Add Future Plan</span>
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-[#c6a87b]/35 overflow-hidden divide-y divide-[#c6a87b]/20">
            {plans.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#143f2c]/60">
                No future plans added yet. Click &ldquo;Add Future Plan&rdquo; to create one.
              </div>
            ) : (
              plans.map((plan, idx) => (
                <div
                  key={plan.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-16 h-12 rounded-lg overflow-hidden bg-[#efebe0] border border-[#c6a87b]/30 shrink-0 flex items-center justify-center text-[10px] text-[#143f2c]/50">
                      {plan.imageUrl ? (
                        <img
                          src={plan.imageUrl}
                          alt={plan.title}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span>No img</span>
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono text-[#143f2c]/50">#{idx + 1}</span>
                        <strong className="text-[#143f2c] truncate">{plan.title}</strong>
                        <span className="text-[11px] text-[#c6a87b] font-semibold capitalize">
                          · {plan.plannedStatus.replace('_', ' ')}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            plan.isPublished ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          · {plan.isPublished ? 'Published' : 'Hidden'}
                        </span>
                      </div>
                      <p className="text-xs text-[#143f2c]/75 line-clamp-2">{plan.description}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMovePlan(idx, -1)}
                      disabled={idx === 0 || saving}
                      className="p-1.5 rounded-lg border border-slate-200 text-[#143f2c] disabled:opacity-30 hover:bg-[#efebe0] cursor-pointer"
                      title="Move Up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMovePlan(idx, 1)}
                      disabled={idx === plans.length - 1 || saving}
                      className="p-1.5 rounded-lg border border-slate-200 text-[#143f2c] disabled:opacity-30 hover:bg-[#efebe0] cursor-pointer"
                      title="Move Down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePublishPlan(plan.id)}
                      className="p-1.5 rounded-lg border border-slate-200 text-[#143f2c] hover:bg-[#efebe0] cursor-pointer"
                      title={plan.isPublished ? 'Unpublish' : 'Publish'}
                    >
                      {plan.isPublished ? (
                        <Eye className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingPlan({ ...plan })}
                      className="p-1.5 rounded-lg border border-slate-200 text-[#143f2c] hover:bg-[#efebe0] cursor-pointer"
                      title="Edit Plan"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletePlanId(plan.id)}
                      className="p-1.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Delete Plan"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: COMPANY COPY */}
      {activeSubTab === 'content' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await persistSettings({ websiteContent }, 'Public website copy updated.');
          }}
          className="bg-white rounded-2xl border border-[#c6a87b]/35 p-6 space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block font-semibold text-[#143f2c] mb-1">Hero Headline</label>
              <input
                type="text"
                value={websiteContent.heroHeadline || ''}
                onChange={(e) => setWebsiteContent({ ...websiteContent, heroHeadline: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-[#143f2c]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-[#143f2c] mb-1">Hero Introduction</label>
              <textarea
                rows={2}
                value={websiteContent.heroSubheadline || ''}
                onChange={(e) =>
                  setWebsiteContent({ ...websiteContent, heroSubheadline: e.target.value })
                }
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-[#143f2c]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Company Vision</label>
              <textarea
                rows={3}
                value={websiteContent.visionText || ''}
                onChange={(e) => setWebsiteContent({ ...websiteContent, visionText: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-[#143f2c]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Company Mission</label>
              <textarea
                rows={3}
                value={websiteContent.missionText || ''}
                onChange={(e) => setWebsiteContent({ ...websiteContent, missionText: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-[#143f2c]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-[#143f2c] mb-1">
                Business Model Disclaimer (No Guaranteed Income)
              </label>
              <textarea
                rows={2}
                value={websiteContent.businessModelDisclaimer || ''}
                onChange={(e) =>
                  setWebsiteContent({ ...websiteContent, businessModelDisclaimer: e.target.value })
                }
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-[#143f2c]"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 bg-[#143f2c] text-[#efebe0] rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4 text-[#c6a87b]" />
              <span>{saving ? 'Saving...' : 'Save Website Copy'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: FAQS */}
      {activeSubTab === 'faq' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() =>
                setEditingFaq({
                  id: `faq-${Date.now()}`,
                  question: '',
                  answer: '',
                  category: 'General',
                  isPublished: true,
                  sortOrder: faqs.length + 1,
                })
              }
              className="px-4 py-2 bg-[#143f2c] text-[#efebe0] rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#c6a87b]" />
              <span>Add FAQ</span>
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-[#c6a87b]/35 divide-y divide-[#c6a87b]/20">
            {faqs.map((faq) => (
              <div key={faq.id} className="p-4 flex items-start justify-between gap-4 text-xs">
                <div className="space-y-1 min-w-0">
                  <div className="text-[#143f2c]/60 font-medium">{faq.category}</div>
                  <strong className="text-[#143f2c] block">{faq.question}</strong>
                  <p className="text-[#143f2c]/75">{faq.answer}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditingFaq({ ...faq })}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-[#efebe0] cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5 text-[#143f2c]" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = faqs.filter((f) => f.id !== faq.id);
                      await persistSettings({ websiteFaqItems: next }, 'FAQ removed.');
                    }}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT FUTURE PLAN */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#143f2c]/65">
          <form
            onSubmit={handleSavePlan}
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold text-[#143f2c] border-b border-[#c6a87b]/30 pb-3">
              {plans.some((p) => p.id === editingPlan.id) ? 'Edit Future Plan' : 'New Future Plan'}
            </h3>

            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Title *</label>
              <input
                type="text"
                required
                value={editingPlan.title}
                onChange={(e) => setEditingPlan({ ...editingPlan, title: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-[#143f2c]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Description *</label>
              <textarea
                rows={3}
                required
                value={editingPlan.description}
                onChange={(e) => setEditingPlan({ ...editingPlan, description: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-[#143f2c]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Expected Benefits</label>
              <input
                type="text"
                value={editingPlan.expectedBenefits}
                onChange={(e) => setEditingPlan({ ...editingPlan, expectedBenefits: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-[#143f2c]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Planned Status</label>
                <select
                  value={editingPlan.plannedStatus}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      plannedStatus: e.target.value as FuturePlanItem['plannedStatus'],
                    })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white text-[#143f2c]"
                >
                  <option value="planned">Planned</option>
                  <option value="in_progress">In Progress</option>
                  <option value="upcoming">Upcoming</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 font-semibold text-[#143f2c] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingPlan.isPublished}
                    onChange={(e) => setEditingPlan({ ...editingPlan, isPublished: e.target.checked })}
                  />
                  <span>Published on Website</span>
                </label>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block font-semibold text-[#143f2c]">Optional Banner Image (Max 5 MB)</label>
              <div className="flex items-center gap-3">
                <label className="px-3 py-2 bg-[#efebe0] hover:bg-[#c6a87b]/30 text-[#143f2c] font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer border border-[#c6a87b]/40">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Image</span>
                  <input
                    type="file"
                    accept={ACCEPT_BRAND_IMAGE_ATTR}
                    onChange={handlePlanImageUpload}
                    className="hidden"
                  />
                </label>
                {editingPlan.imageUrl && (
                  <button
                    type="button"
                    onClick={() => setEditingPlan({ ...editingPlan, imageUrl: '' })}
                    className="text-rose-600 font-semibold cursor-pointer"
                  >
                    Remove Image
                  </button>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#143f2c] text-[#efebe0] rounded-lg font-bold cursor-pointer"
              >
                Save Plan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADD / EDIT FAQ */}
      {editingFaq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#143f2c]/65">
          <form
            onSubmit={handleSaveFaq}
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold text-[#143f2c] border-b border-[#c6a87b]/30 pb-3">
              {faqs.some((f) => f.id === editingFaq.id) ? 'Edit FAQ' : 'Add FAQ'}
            </h3>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Category</label>
              <input
                type="text"
                value={editingFaq.category}
                onChange={(e) => setEditingFaq({ ...editingFaq, category: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Question *</label>
              <input
                type="text"
                required
                value={editingFaq.question}
                onChange={(e) => setEditingFaq({ ...editingFaq, question: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Answer *</label>
              <textarea
                rows={3}
                required
                value={editingFaq.answer}
                onChange={(e) => setEditingFaq({ ...editingFaq, answer: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingFaq(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#143f2c] text-[#efebe0] rounded-lg font-bold cursor-pointer"
              >
                Save FAQ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE CONFIRM MODAL */}
      {deletePlanId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#143f2c]/65">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-5 space-y-4 text-xs">
            <h4 className="text-sm font-bold text-[#143f2c]">Delete this future plan?</h4>
            <p className="text-[#143f2c]/75">
              This removes the plan from both Admin and the Public Company Website.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletePlanId(null)}
                className="px-3.5 py-2 border border-slate-300 rounded-lg font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDeletePlan(deletePlanId)}
                className="px-4 py-2 bg-rose-600 text-white rounded-lg font-bold cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
