/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { useWholesale } from '../../context/WholesaleContext';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { Building2, ShieldCheck, MapPin, Truck, Factory, Scissors, Layers, CheckCircle2 } from 'lucide-react';

export const AboutSection: React.FC = () => {
  const { companySettings } = useWholesale();
  const { settings } = useClothingWholesale();

  const manufacturerName = settings.manufacturerName || 'ELEVA TEXTILE PVT LTD';
  const factoryLocation = settings.factoryLocation || 'Configured in Admin Settings';
  const manufacturingCapabilities = settings.manufacturingCapabilities || 'High-volume circular knitting, automated fabric spreaders, precision flatlock stitching, pre-shrunk compacting, and reactive dyeing.';
  const productSpecialties = settings.productSpecialties || '160–220 GSM combed cotton tees, 260–340 GSM French terry hoodies, heavy fleece trackpants, and thermal rib knitwear.';
  const companyOverview = settings.companyOverviewText || 'ELEVA TEXTILE PVT LTD supplies verified wholesale apparel collections to authorized showrooms, boutiques, and multi-brand retail partners.';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-12">
      {/* Header Banner */}
      <div>
        <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
          Company & Manufacturing Overview
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 mt-1">
          About {settings.tradingName || settings.businessName || 'ELEVA TEXTILE PVT LTD'}
        </h1>
        <p className="mt-2 text-base text-slate-600 leading-relaxed max-w-4xl">
          {companyOverview}
        </p>
      </div>

      {/* Dual Branding: Company Distribution + Manufacturing Production */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Card 1: Wholesale Distribution Operations */}
        <div className="bg-white border border-[#c6a87b]/35 rounded-2xl p-6 sm:p-8 shadow-2xs space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-[#efebe0] border border-[#c6a87b]/40 text-[#143f2c] flex items-center justify-center font-bold">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[11px] font-bold text-[#c6a87b] uppercase tracking-wider block">Wholesale Trading Unit</span>
              <h2 className="text-lg font-bold text-[#143f2c]">{settings.businessName}</h2>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Our wholesale distribution division manages authorized partner accounts, pack-based allocations, order verification, and scheduled cargo dispatch.
          </p>

          <div className="space-y-3 pt-2 text-xs">
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-[#143f2c] shrink-0 mt-0.5" />
              <div>
                <strong className="text-[#143f2c] block font-semibold">Wholesale Distribution Office</strong>
                <span className="text-slate-600">{settings.address || 'Configure business address in Admin Settings'}</span>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#143f2c] shrink-0 mt-0.5" />
              <div>
                <strong className="text-[#143f2c] block font-semibold">Verified Partner Operations</strong>
                <span className="text-slate-600">Admin-approved wholesale ordering &amp; dispatch control</span>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Truck className="w-4 h-4 text-[#143f2c] shrink-0 mt-0.5" />
              <div>
                <strong className="text-[#143f2c] block font-semibold">Dispatch &amp; Logistics</strong>
                <span className="text-slate-600">Tracked carton dispatch with digital order confirmation</span>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Manufacturing Facilities & Textile Mill */}
        <div className="bg-[#143f2c] text-[#efebe0] rounded-2xl p-6 sm:p-8 shadow-2xs space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-[#c6a87b] text-[#143f2c] flex items-center justify-center font-bold">
              <Factory className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[11px] font-bold text-[#c6a87b] uppercase tracking-wider block">Production & Mill Partner</span>
              <h2 className="text-lg font-bold text-white">{manufacturerName}</h2>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-[#efebe0]/85 leading-relaxed">
            Dedicated apparel manufacturing and knitwear production facility delivering consistent fabric weights, yarn densities, industrial pre-shrunk finishes, and standard export stitch counts.
          </p>

          <div className="space-y-3 pt-2 text-xs">
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-[#c6a87b] shrink-0 mt-0.5" />
              <div>
                <strong className="text-white block font-semibold">Factory & Mill Location</strong>
                <span className="text-[#efebe0]/80">{factoryLocation}</span>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Scissors className="w-4 h-4 text-[#c6a87b] shrink-0 mt-0.5" />
              <div>
                <strong className="text-white block font-semibold">Capabilities</strong>
                <span className="text-[#efebe0]/80">{manufacturingCapabilities}</span>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Layers className="w-4 h-4 text-[#c6a87b] shrink-0 mt-0.5" />
              <div>
                <strong className="text-white block font-semibold">Garment Specialties</strong>
                <span className="text-[#efebe0]/80">{productSpecialties}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Production & Textile Quality Standards */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-2xs space-y-6">
        <h3 className="text-base font-bold text-slate-900">Textile & Manufacturing Quality Commitments</h3>
        
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-slate-600">
          <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
            <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Certified GSM Densities</span>
            </div>
            <p className="leading-relaxed">
              Every garment lot is verified with digital GSM cutters and weighing scales to guarantee exact grams-per-square-metre compliance across lightweight single jersey, midweight piqué, and heavyweight fleece.
            </p>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
            <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Color Fastness & Compacted</span>
            </div>
            <p className="leading-relaxed">
              Dyed with certified reactive pigments ensuring Grade 4+ rub and wash fastness. Fabric is compacted to prevent shrinkage and torquing during commercial retail wash cycles.
            </p>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
            <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Standard Size Runs</span>
            </div>
            <p className="leading-relaxed">
              Accurate South-Asian and Western sizing patterns (S to XXL) with reinforced neck tapes, 4-thread overlock seams, and bar-tacked stress points for durability.
            </p>
          </div>
        </div>
      </div>

      {/* Registered Legal Details */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-6">
        <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4">Official Registered Entity Records</h3>
        <dl className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
          <div>
            <dt className="text-slate-500">Legal Entity Name</dt>
            <dd className="font-semibold text-slate-900 mt-0.5">{companySettings.legalEntityName || settings.businessName}</dd>
          </div>
          <div>
            <dt className="text-[#143f2c]/65">GST Registration</dt>
            <dd className="font-mono font-semibold text-[#143f2c] mt-0.5">{settings.panVatNumber || companySettings.panVatNumber}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Head Office</dt>
            <dd className="font-semibold text-slate-900 mt-0.5">{settings.address || companySettings.registeredAddress}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Trade Enquiries</dt>
            <dd className="font-semibold text-slate-900 mt-0.5">{settings.phone || companySettings.primaryPhone}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
};
