/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { useWholesale } from '../../context/WholesaleContext';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { formatNpr } from '../../i18n';
import { Package, Shield, Truck, FileText, ArrowRight, CheckCircle2, Factory } from 'lucide-react';

interface HeroAndFeaturesProps {
  onExploreCatalogue: () => void;
  onOpenRegister: () => void;
}

export const HeroAndFeatures: React.FC<HeroAndFeaturesProps> = ({
  onExploreCatalogue,
  onOpenRegister,
}) => {
  const { companySettings, t, products, currentCustomer } = useWholesale();
  const { settings } = useClothingWholesale();

  const businessName = settings.tradingName || settings.businessName || 'ELEVA TEXTILE PVT LTD';
  const manufacturerName = settings.manufacturerName || 'ELEVA TEXTILE PVT LTD';

  return (
    <div className="space-y-16 py-6">
      {/* Hero Section */}
      <section className="relative overflow-hidden bg-[#143f2c] text-[#efebe0] rounded-2xl mx-4 sm:mx-6 lg:mx-8">
        <div className="absolute inset-0 bg-gradient-to-r from-[#143f2c] via-[#143f2c]/90 to-[#143f2c]/35 z-10" />
        
        {/* ELEVA approved model campaign image */}
        <img
          src="/images/catalogue/eleva_model_hero.jpg"
          alt="ELEVA TEXTILE PVT. LTD. — Style. Quality. Elegance."
          loading="lazy"
          decoding="async"
          className="absolute inset-0 w-full h-full object-cover object-[72%_18%] pointer-events-none"
          referrerPolicy="no-referrer"
        />

        <div className="relative z-20 max-w-5xl mx-auto px-6 py-16 sm:py-24 text-center sm:text-left">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#c6a87b] mb-5">
            <span>{businessName.toUpperCase()}</span>
            <span aria-hidden="true">·</span>
            <span>Style. Quality. Elegance.</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white max-w-3xl leading-tight">
            Direct-from-Mill Wholesale Garments for Verified Retail Partners
          </h1>

          <p className="mt-4 text-base sm:text-lg text-[#efebe0]/85 max-w-2xl leading-relaxed">
            Standardized wholesale packs, refined fabric specifications, and structured ordering allowances for approved partner showrooms and boutiques.
          </p>

          {/* Key Wholesale Specs Row */}
          <div className="mt-8 flex flex-wrap gap-4 text-xs font-medium text-slate-300">
            <div className="flex items-center gap-2 bg-slate-800/80 border border-slate-700/60 px-3 py-2 rounded-lg">
              <Package className="w-4 h-4 text-amber-400" />
              <span>Standard Packs (10–12 pcs)</span>
            </div>
            <div className="flex items-center gap-2 bg-slate-800/80 border border-slate-700/60 px-3 py-2 rounded-lg">
              <Factory className="w-4 h-4 text-amber-400" />
              <span>Mill: {manufacturerName}</span>
            </div>
            <div className="flex items-center gap-2 bg-slate-800/80 border border-slate-700/60 px-3 py-2 rounded-lg">
              <Shield className="w-4 h-4 text-emerald-400" />
              <span>Admin-Verified Wholesale Trade Accounts</span>
            </div>
            <div className="flex items-center gap-2 bg-slate-800/80 border border-slate-700/60 px-3 py-2 rounded-lg">
              <Truck className="w-4 h-4 text-sky-400" />
              <span>Inter-District Bilty Freight</span>
            </div>
          </div>

          {/* Action CTAs */}
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <button
              onClick={onExploreCatalogue}
              className="px-6 py-3 text-sm font-semibold text-slate-900 bg-white hover:bg-slate-100 rounded-lg shadow-sm transition-colors flex items-center gap-2"
            >
              <span>Browse Garment Catalogue</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {!currentCustomer && (
              <button
                onClick={onOpenRegister}
                className="px-6 py-3 text-sm font-semibold text-[#efebe0] bg-[#143f2c] hover:bg-[#143f2c]/90 border border-[#c6a87b]/50 rounded-lg transition-colors cursor-pointer"
              >
                Member Sign In
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Trade Onboarding & Quality Assurance Section (Non-Confidential Public Highlights) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
            Verified Wholesale Ordering & Fulfillment Standards
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Account-specific entitlements, approved pricing schedules, and order allowances become visible exclusively after trade approval inside your private member account.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">1. Trade Registration</span>
            <h3 className="mt-2 text-lg font-bold text-slate-900">Verified Showroom Partners</h3>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Every retail business receives a dedicated Member Serial ID upon admin review and activation.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <span className="text-xs font-bold text-sky-700 uppercase tracking-wider">2. Entitlement Locks</span>
            <h3 className="mt-2 text-lg font-bold text-slate-900">Protected Price &amp; Quota Access</h3>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Approved partners place bulk orders online with instant pending tracking and cancellable draft requests prior to dispatch.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">3. Atomic Dispatch</span>
            <h3 className="mt-2 text-lg font-bold text-slate-900">Bilty Dispatch &amp; Digital Invoice</h3>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Central warehouse deducts stock exclusively on verified Main Admin dispatch and issues an instant digital invoice to your portal.
            </p>
          </div>
        </div>
      </section>

      {/* Featured Bulk Apparel Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
              Featured Wholesale Garments
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Assorted size packs ready for dispatch from our central warehouse.
            </p>
          </div>
          <button
            onClick={onExploreCatalogue}
            className="text-xs font-semibold text-slate-900 hover:text-amber-600 flex items-center gap-1 transition-colors self-start sm:self-auto"
          >
            <span>View All {products.length} Garment Lines</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {products.slice(0, 3).map((prod) => (
            <div
              key={prod.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm flex flex-col justify-between"
            >
              <div className="relative aspect-[3/4] bg-[#efebe0] overflow-hidden">
                <img
                  src={prod.images[0]}
                  alt={prod.name}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover object-top"
                  referrerPolicy="no-referrer"
                />
                <div className="absolute top-3 left-3 bg-[#143f2c]/90 text-[#efebe0] text-[11px] font-mono px-2 py-0.5 rounded">
                  {prod.sku}
                </div>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="text-xs text-slate-500 font-medium">{prod.category}</div>
                  <h3 className="mt-1 text-base font-semibold text-slate-900 leading-snug line-clamp-1">
                    {prod.name}
                  </h3>
                  <p className="mt-2 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                    {prod.description}
                  </p>
                  
                  <div className="mt-3 text-xs text-slate-500 space-y-1">
                    <div>Fabric: <span className="text-slate-800 font-medium">{prod.fabricComposition}</span></div>
                    <div>Sizes: <span className="text-slate-800 font-medium">{prod.sizeRun}</span></div>
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between">
                  <div>
                    <span className="text-xs text-slate-500 block">Wholesale Price (Pack)</span>
                    <span className="text-lg font-bold font-mono text-slate-900 tabular-nums">
                      {formatNpr(prod.wholesalePriceNpr)}
                    </span>
                  </div>
                  <div className="text-right text-xs text-slate-500 font-mono">
                    Stock: <strong className="text-emerald-700">{prod.availableStock} packs</strong>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Transparent Payment & Reconciliation Workflow Notice */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Payment Verification & Security Policy
              </h3>
              <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                As per wholesale trade regulations, company payment QR codes and bank account credentials are provided for invoice settlement. Uploading a proof or transaction reference does <strong>not</strong> automatically mark an order as paid. Every transaction undergoes human reconciliation by our Accounts Department before release of goods and cargo bilty.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
