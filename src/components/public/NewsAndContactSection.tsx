/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { useWholesale } from '../../context/WholesaleContext';
import {
  Bell,
  Calendar,
  Sparkles,
  Clock,
  Mail,
  MessageCircle,
  Phone,
  MapPin,
  Send,
  CheckCircle2,
  ExternalLink,
  Layers,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { ButtonToProgress, ProgressButtonStatus, TabPillGuide } from '../common/ElevaInteractions';

export const NewsAndContactSection: React.FC = () => {
  const { settings, saveTradeInquiry } = useClothingWholesale();
  const { companySettings } = useWholesale();

  // Active Sub-view inside News & Contact: 'all' | 'announcements' | 'plans' | 'contact'
  const [activeTab, setActiveTab] = useState<'all' | 'announcements' | 'plans' | 'contact'>('all');

  // Contact form state
  const [inquiryForm, setInquiryForm] = useState({
    businessName: '',
    contactPerson: '',
    phone: '',
    city: '',
    message: '',
  });
  const [submitted, setSubmitted] = useState(false);
  const [savedInquiryRef, setSavedInquiryRef] = useState<string | null>(null);
  const [inquiryError, setInquiryError] = useState<string | null>(null);
  const [isSavingInquiry, setIsSavingInquiry] = useState(false);
  const [inquiryBtnStatus, setInquiryBtnStatus] = useState<ProgressButtonStatus>('idle');
  const inquiryInFlightRef = React.useRef(false);

  // Business contact data directly from admin-configured settings
  const configuredEmail = settings.email || companySettings.supportEmail || 'sales@example.com';
  const configuredPhone = settings.phone || companySettings.primaryPhone || '';
  const configuredAddress = settings.address || companySettings.registeredAddress || 'Wholesale Distribution Office';

  // Configured WhatsApp number (sanitized for wa.me URL)
  const rawWhatsApp =
    settings.storefrontSettings?.whatsAppNumber ||
    settings.phone ||
    '+9779841234567';
  const sanitizedWhatsApp = rawWhatsApp.replace(/[^0-9]/g, '');

  const defaultGreeting = encodeURIComponent(
    settings.storefrontSettings?.businessGreeting ||
      'Hello, I am interested in wholesale trade enquiries regarding your garment collections.'
  );

  const whatsAppLink = `https://wa.me/${sanitizedWhatsApp}?text=${defaultGreeting}`;

  // Formulated mailto link with inquiry template
  const emailSubject = encodeURIComponent('Wholesale Trade Inquiry');
  const emailBodyTemplate = encodeURIComponent(
    `Dear Wholesale Sales Desk,\n\nI am contacting you regarding bulk garment trade inquiries with ${settings.businessName}.\n\nBusiness Name: ${inquiryForm.businessName || '[Business Name]'}\nContact Person: ${inquiryForm.contactPerson || '[Your Name]'}\nContact Phone: ${inquiryForm.phone || '[Phone]'}\nCity / District: ${inquiryForm.city || '[City]'}\n\nInquiry Details / Desired Product Lines:\n${inquiryForm.message || 'Please share your latest wholesale catalogue and MOQ details.'}\n\nThank you.`
  );
  const emailLink = `mailto:${configuredEmail}?subject=${emailSubject}&body=${emailBodyTemplate}`;

  const handleSubmitInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inquiryInFlightRef.current) return;
    inquiryInFlightRef.current = true;
    setInquiryError(null);
    setIsSavingInquiry(true);
    setInquiryBtnStatus('loading');
    try {
      const res = await saveTradeInquiry({
        businessName: inquiryForm.businessName,
        contactName: inquiryForm.contactPerson,
        phone: inquiryForm.phone,
        city: inquiryForm.city,
        message: inquiryForm.message,
      });
      if (!res.success) {
        setInquiryError(res.error || 'Could not save inquiry. Please check required fields.');
        setInquiryBtnStatus('error');
      } else {
        setSavedInquiryRef(res.inquiry?.inquiryNumber || null);
        setInquiryBtnStatus('success');
        setSubmitted(true);
      }
    } catch (err: any) {
      setInquiryError(err?.message || 'Failed to save inquiry.');
      setInquiryBtnStatus('error');
    } finally {
      setIsSavingInquiry(false);
      inquiryInFlightRef.current = false;
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
      {/* 1. Header & Quick Inquiry Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-b border-slate-200 pb-8">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Corporate Communications &amp; Wholesale Dispatch Desk</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 mt-1">
            News, Strategic Roadmap & Trade Inquiries
          </h1>
          <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
            Stay informed with official factory dispatch schedules, seasonal fabric arrivals (GSM specifications), upcoming production allocations, and direct wholesale trade channels.
          </p>
        </div>

        {/* PART 10 — TWO PROMINENT TRADE INQUIRY BUTTONS */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
          {/* Button 1: Submit Trade Inquiry via Email */}
          <a
            href={emailLink}
            className="flex items-center justify-center gap-2 px-4 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer group"
            title={`Compose email to ${configuredEmail}`}
          >
            <Mail className="w-4 h-4 text-amber-400 group-hover:scale-110 transition-transform" />
            <span>Submit Trade Inquiry via Email</span>
          </a>

          {/* Button 2: Submit Trade Inquiry via WhatsApp */}
          <a
            href={whatsAppLink}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 px-4 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer group"
            title={`Open WhatsApp chat with ${rawWhatsApp}`}
          >
            <MessageCircle className="w-4 h-4 text-emerald-200 group-hover:scale-110 transition-transform" />
            <span>Submit Trade Inquiry via WhatsApp</span>
          </a>
        </div>
      </div>

      {/* 2. Sub-view Filter Pills */}
      <div className="border-b border-slate-200 pb-3">
        <TabPillGuide<'all' | 'announcements' | 'plans' | 'contact'>
          ariaLabel="News and contact sections"
          variant="cream"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { id: 'all', label: 'All Updates' },
            { id: 'announcements', label: 'Official Announcements' },
            { id: 'plans', label: 'Upcoming Plans & Roadmap' },
            { id: 'contact', label: 'Office Coordinates & Desk' },
          ]}
        />
      </div>

      {/* 3. Section: Announcements */}
      {(activeTab === 'all' || activeTab === 'announcements') && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="p-1.5 bg-amber-50 text-amber-800 rounded-lg">
                <Bell className="w-4 h-4" />
              </span>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Official Supply & Dispatch Announcements
              </h2>
            </div>
            <span className="text-xs text-slate-500 font-mono">
              {companySettings.announcements.length} published notices
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {companySettings.announcements.map((ann) => (
              <article
                key={ann.id}
                className={`bg-white border rounded-2xl p-5 shadow-2xs transition-all hover:border-slate-300 ${
                  ann.isImportant
                    ? 'border-amber-300/80 bg-gradient-to-br from-amber-50/40 via-white to-white'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-3 mb-2.5">
                  <div className="flex items-center gap-2">
                    {ann.isImportant && (
                      <span className="text-[10px] font-bold text-amber-900 bg-amber-100 px-2.5 py-0.5 rounded-md border border-amber-200">
                        High Priority
                      </span>
                    )}
                    <span className="text-[11px] text-slate-500 flex items-center gap-1 font-mono">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      {ann.date}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400 font-medium">Kathmandu Logistics</span>
                </div>

                <h3 className="text-sm font-bold text-slate-900 leading-snug">
                  {ann.title}
                </h3>

                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  {ann.content}
                </p>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* 4. Section: Upcoming Plans & Strategic Initiatives */}
      {(activeTab === 'all' || activeTab === 'plans') && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="p-1.5 bg-blue-50 text-blue-700 rounded-lg">
                <Sparkles className="w-4 h-4" />
              </span>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Upcoming Collections & Production Roadmap
              </h2>
            </div>
            <span className="text-xs text-slate-500 font-mono">
              Factory & Mill Schedules
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {companySettings.upcomingPlans.map((plan) => (
              <div
                key={plan.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col justify-between hover:border-slate-300 transition-all"
              >
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-2.5">
                    <span className="font-bold text-slate-900 bg-slate-100 px-2.5 py-1 rounded-md text-[11px]">
                      {plan.season}
                    </span>
                    <span className="flex items-center gap-1 font-mono text-[11px] text-slate-500">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      Target: {plan.expectedDate}
                    </span>
                  </div>

                  <h3 className="text-sm font-bold text-slate-900 mt-1">
                    {plan.title}
                  </h3>

                  <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                    {plan.description}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-slate-600">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Advance Booking Available</span>
                  </div>
                  <a
                    href={whatsAppLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-amber-700 hover:text-amber-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Inquire</span>
                    <ArrowRight className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Section: Contact Coordinates & Dedicated Trade Inquiry Form */}
      {(activeTab === 'all' || activeTab === 'contact') && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-emerald-50 text-emerald-800 rounded-lg">
              <MapPin className="w-4 h-4" />
            </span>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Registered Distribution Office & Inquiry Form
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Coordinates Column */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
                <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                  Direct Factory & Wholesale Desk
                </h3>

                <div className="space-y-3.5 text-xs">
                  <div className="flex items-start gap-3">
                    <MapPin className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-slate-900 block font-semibold">Registered Showroom & Hub</strong>
                      <span className="text-slate-600 block mt-0.5 leading-relaxed">{configuredAddress}</span>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Phone className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-slate-900 block font-semibold">Sales Desk & Dispatch Landline</strong>
                      <span className="text-slate-600 block mt-0.5 font-mono">{configuredPhone}</span>
                      <span className="text-[10px] text-slate-400 block">10:00 AM – 6:00 PM (Sunday – Friday)</span>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Mail className="w-4 h-4 text-purple-500 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-slate-900 block font-semibold">Invoicing & Corporate Email</strong>
                      <a
                        href={`mailto:${configuredEmail}`}
                        className="text-slate-700 hover:text-slate-950 font-mono underline block mt-0.5"
                      >
                        {configuredEmail}
                      </a>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <MessageCircle className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-slate-900 block font-semibold">WhatsApp Trade Hotline</strong>
                      <a
                        href={whatsAppLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-700 hover:underline font-mono block mt-0.5 font-bold"
                      >
                        {rawWhatsApp}
                      </a>
                    </div>
                  </div>
                </div>
              </div>

              {/* Inter-District Freight Dispatch Card */}
              <div className="bg-slate-900 text-slate-300 rounded-2xl p-5 shadow-2xs text-xs space-y-2">
                <div className="flex items-center gap-2 text-amber-400 font-bold">
                  <Layers className="w-4 h-4" />
                  <span>Nationwide Freight Terminals</span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  Bulk carton consignments for Pokhara, Butwal, Narayanghat, Biratnagar, Dharan, Nepalgunj, and Dhangadhi depart daily through authorized cargo freight operators at Kalanki & Koteshwor terminals.
                </p>
              </div>
            </div>

            {/* Right Inquiry Form */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 shadow-2xs">
              <div className="border-b border-slate-100 pb-3 mb-5">
                <h3 className="text-sm font-bold text-slate-900">
                  Submit Online Wholesale Inquiry
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Fill in your retailer or distributor details to receive MOQ lists, wholesale pricing, or sample swatches.
                </p>
              </div>

              {submitted ? (
                <div className="text-center py-10 space-y-3">
                  <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
                  <h4 className="text-base font-bold text-slate-900">Inquiry Saved &amp; Logged Successfully</h4>
                  {savedInquiryRef && (
                    <div className="inline-block px-3 py-1 bg-emerald-50 border border-emerald-200 rounded-lg font-mono text-xs font-bold text-emerald-800">
                      Reference: {savedInquiryRef}
                    </div>
                  )}
                  <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                    Thank you. Your wholesale inquiry for <strong className="text-slate-900">{inquiryForm.businessName}</strong> has been persisted in the central desk queue.
                  </p>
                  <div className="pt-3">
                    <button
                      onClick={() => {
                        setSubmitted(false);
                        setSavedInquiryRef(null);
                        setInquiryForm({ businessName: '', contactPerson: '', phone: '', city: '', message: '' });
                      }}
                      className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold rounded-xl cursor-pointer"
                    >
                      Submit Another Inquiry
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmitInquiry} className="space-y-4">
                  {inquiryError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-medium">
                      {inquiryError}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Retail Store / Business Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={inquiryForm.businessName}
                        onChange={(e) => setInquiryForm({ ...inquiryForm, businessName: e.target.value })}
                        placeholder="e.g., Pokhara Fashion Hub"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Contact Person Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={inquiryForm.contactPerson}
                        onChange={(e) => setInquiryForm({ ...inquiryForm, contactPerson: e.target.value })}
                        placeholder="e.g., Rajesh Shrestha"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Phone / Mobile Number *
                      </label>
                      <input
                        type="tel"
                        required
                        value={inquiryForm.phone}
                        onChange={(e) => setInquiryForm({ ...inquiryForm, phone: e.target.value })}
                        placeholder="e.g., 9841XXXXXX"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                        City / District *
                      </label>
                      <input
                        type="text"
                        required
                        value={inquiryForm.city}
                        onChange={(e) => setInquiryForm({ ...inquiryForm, city: e.target.value })}
                        placeholder="e.g., Kathmandu, Pokhara, Butwal"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Inquiry Message & Product Lines of Interest
                    </label>
                    <textarea
                      rows={3}
                      value={inquiryForm.message}
                      onChange={(e) => setInquiryForm({ ...inquiryForm, message: e.target.value })}
                      placeholder="Specify garments of interest, fabric GSM preferences (e.g. 160 GSM combed cotton, 380 GSM fleece), required pack quantities, or delivery inquiries..."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                    <p className="text-[11px] text-slate-500">
                      Our desk will respond with wholesale catalog rates within 1 business day.
                    </p>
                    <ButtonToProgress
                      type="submit"
                      status={inquiryBtnStatus}
                      disabled={isSavingInquiry}
                      label="Submit Inquiry"
                      loadingLabel="Saving Inquiry…"
                      successLabel="Inquiry Saved"
                      errorLabel="Fix & Retry"
                      icon={<Send className="w-3.5 h-3.5 shrink-0" />}
                      tone="forest"
                      className="w-full sm:w-auto"
                    />
                  </div>
                </form>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
