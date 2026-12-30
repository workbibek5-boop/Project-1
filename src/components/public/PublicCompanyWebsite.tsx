/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Lock,
  Mail,
  MapPin,
  Menu,
  Phone,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import {
  DEFAULT_PUBLIC_FAQS,
  DEFAULT_WEBSITE_CONTENT,
  PublicWebsiteFaqItem,
} from '../../utils/categoryPricing';
import qualityMillImg from '../../assets/images/eleva_quality_mill_1797677551736.jpg';

const ELEVA_MODEL_HERO = '/images/catalogue/eleva_model_hero.jpg';
const ELEVA_MODEL_MENS_FORMAL = '/images/catalogue/eleva_model_mens_formal.jpg';
const ELEVA_MODEL_WOMENS_FESTIVE = '/images/catalogue/eleva_model_womens_festive.jpg';
const ELEVA_MODEL_WOMENS_SMART = '/images/catalogue/eleva_model_womens_smart.jpg';
const ELEVA_MODEL_COUPLE = '/images/catalogue/eleva_model_couple.jpg';
const ELEVA_MODEL_GROUP = '/images/catalogue/eleva_model_group.jpg';

interface PublicCompanyWebsiteProps {
  onOpenCustomerLogin: () => void;
  onOpenAdminLogin?: () => void;
  onTrySamplePreview?: () => void;
}

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Account Verification & User ID',
    detail:
      'Wholesale partners are verified by our Administration team and provided with an official User ID to access the authorized Store Portal.',
  },
  {
    step: '02',
    title: 'Package & Account Setup',
    detail:
      'Your approved membership Package and applicable account details are configured by Administration.',
  },
  {
    step: '03',
    title: 'Purchase Limit Approval',
    detail:
      'An authorized Purchase Limit is assigned to your account, helping you manage orders within your approved buying capacity.',
  },
  {
    step: '04',
    title: 'Secure Customer Access',
    detail:
      'Register using your Admin-issued User ID and your chosen password. Access is restricted to verified and approved accounts.',
  },
  {
    step: '05',
    title: 'Explore Your Wholesale Collection',
    detail:
      'Browse available fashion collections and view the wholesale prices applicable to your assigned Pricing Category.',
  },
  {
    step: '06',
    title: 'Submit Your Order',
    detail:
      'Select products, sizes, colours, and quantities, then submit your order within your available Purchase Limit.',
  },
  {
    step: '07',
    title: 'Order Review & Dispatch',
    detail:
      'Our team reviews order details and stock availability, prepares the applicable GST invoice, and processes approved orders for dispatch.',
  },
  {
    step: '08',
    title: 'Stock & Account Updates',
    detail:
      'Once dispatch is recorded, applicable stock and purchase-limit balances are updated, and available shipment details are shared with you.',
  },
];

const TRADE_PILLARS = [
  {
    title: 'Verified Partner Access',
    detail: 'Official User ID-based account access.',
  },
  {
    title: 'Transparent GST Billing',
    detail: 'Itemized wholesale billing in Indian Rupees, with applicable GST details.',
  },
  {
    title: 'Product-Level Stock Management',
    detail: 'Organized product, size, and colour availability.',
  },
  {
    title: 'Category-Based Wholesale Pricing',
    detail: 'Authorized pricing access according to your assigned account category.',
  },
];

interface ShowcaseCollectionCard {
  department: 'men' | 'women' | 'couple' | 'group';
  featured?: boolean;
  title: string;
  detail: string;
  image: string;
  alt: string;
  objectPosition?: string;
}

const FASHION_COLLECTIONS: ShowcaseCollectionCard[] = [
  // Men's Collection (8)
  {
    department: 'men',
    featured: true,
    title: 'Men’s Formal Suits',
    detail: 'Two-piece and three-piece deep forest green & Italian wool executive suits.',
    image: ELEVA_MODEL_HERO,
    alt: 'ELEVA TEXTILE approved male model wearing deep green tailored formal suit',
    objectPosition: 'object-[70%_18%]',
  },
  {
    department: 'men',
    featured: true,
    title: 'Men’s Blazers',
    detail: 'Structured charcoal-navy, forest green, and tailored wool blazers.',
    image: ELEVA_MODEL_COUPLE,
    alt: 'ELEVA TEXTILE approved male model wearing charcoal-navy wool blazer',
    objectPosition: 'object-[36%_15%]',
  },
  {
    department: 'men',
    title: 'Men’s Jeans',
    detail: 'Ring-spun stretch raw indigo and jet-black denim jeans (product shoot pending).',
    image: '/images/catalogue/mens_down_jacket.jpg',
    alt: 'ELEVA TEXTILE men’s stretch indigo jeans',
    objectPosition: 'object-top',
  },
  {
    department: 'men',
    featured: true,
    title: 'Men’s Formal Shirts',
    detail: '100% Giza combed cotton sky-blue & ivory spread-collar formal shirts.',
    image: ELEVA_MODEL_MENS_FORMAL,
    alt: 'ELEVA TEXTILE approved male model wearing sky-blue Giza cotton formal shirt',
    objectPosition: 'object-[50%_15%]',
  },
  {
    department: 'men',
    title: 'Men’s Formal Trousers',
    detail: 'Flat-front anti-crease charcoal and sand tailored office trousers.',
    image: ELEVA_MODEL_MENS_FORMAL,
    alt: 'ELEVA TEXTILE approved male model wearing charcoal flat-front tailored trousers',
    objectPosition: 'object-[50%_58%]',
  },
  {
    department: 'men',
    title: 'Men’s Casual Shirts',
    detail: 'Washed European flax linen and Oxford weekend shirts (product shoot pending).',
    image: '/images/catalogue/eleva_showroom.jpg',
    alt: 'ELEVA TEXTILE men’s casual linen shirts',
    objectPosition: 'object-center',
  },
  {
    department: 'men',
    title: 'Men’s T-Shirts',
    detail: 'Heavyweight 220 GSM combed cotton crewnecks and polos (product shoot pending).',
    image: '/images/catalogue/mens_down_jacket.jpg',
    alt: 'ELEVA TEXTILE men’s combed cotton t-shirts',
    objectPosition: 'object-top',
  },
  {
    department: 'men',
    title: 'Men’s Down Jackets',
    detail: 'Matte water-repellent insulated winter down jackets (product shoot pending).',
    image: '/images/catalogue/mens_down_jacket.jpg',
    alt: 'ELEVA TEXTILE men’s matte quilted down jacket',
    objectPosition: 'object-top',
  },
  // Women's Collection (7)
  {
    department: 'women',
    featured: true,
    title: 'Women’s Sarees',
    detail: 'Pure ivory & emerald Banarasi Katan silk sarees with antique gold zari.',
    image: ELEVA_MODEL_WOMENS_FESTIVE,
    alt: 'ELEVA TEXTILE approved female model wearing ivory and emerald Banarasi Katan silk saree',
    objectPosition: 'object-[70%_16%]',
  },
  {
    department: 'women',
    featured: true,
    title: 'Women’s Kurta Sets',
    detail: 'Warm cream embroidered Chanderi silk kurta set with straight trousers.',
    image: ELEVA_MODEL_WOMENS_SMART,
    alt: 'ELEVA TEXTILE approved female model wearing ivory Chanderi embroidered kurta set',
    objectPosition: 'object-[68%_15%]',
  },
  {
    department: 'women',
    title: 'Women’s Suits',
    detail: 'Tailored festive salwar suits and contemporary formal sets (product shoot pending).',
    image: '/images/catalogue/eleva_ethnic.jpg',
    alt: 'ELEVA TEXTILE women’s festive suits',
    objectPosition: 'object-top',
  },
  {
    department: 'women',
    featured: true,
    title: 'Women’s Lehengas',
    detail: 'Deep forest emerald velvet bridal lehenga with antique gold zardozi work.',
    image: ELEVA_MODEL_WOMENS_FESTIVE,
    alt: 'ELEVA TEXTILE approved female model wearing forest green velvet bridal lehenga',
    objectPosition: 'object-[30%_16%]',
  },
  {
    department: 'women',
    title: 'Women’s Shirts',
    detail: 'Pearl-ivory mercerized cotton-silk tailored button-down women’s shirts.',
    image: ELEVA_MODEL_WOMENS_SMART,
    alt: 'ELEVA TEXTILE approved female model wearing pearl-ivory tailored shirt',
    objectPosition: 'object-[30%_15%]',
  },
  {
    department: 'women',
    title: 'Women’s Jeans',
    detail: 'High-rise comfort-stretch indigo and jet-black denim jeans (product shoot pending).',
    image: qualityMillImg,
    alt: 'ELEVA TEXTILE women’s stretch denim jeans',
    objectPosition: 'object-center',
  },
  {
    department: 'women',
    title: 'Women’s Trousers',
    detail: 'Wide-leg deep olive and charcoal tailored formal women’s trousers.',
    image: ELEVA_MODEL_WOMENS_SMART,
    alt: 'ELEVA TEXTILE approved female model wearing deep olive wide-leg tailored trousers',
    objectPosition: 'object-[30%_62%]',
  },
  // Couple & Group Campaigns
  {
    department: 'couple',
    featured: true,
    title: 'Coordinated Couple Collection',
    detail: 'Matched tailored blazer & sand trousers paired with ivory silk-touch shirt & charcoal wide-leg trousers.',
    image: ELEVA_MODEL_COUPLE,
    alt: 'ELEVA TEXTILE approved couple wearing coordinated tailored formal wear',
    objectPosition: 'object-[50%_15%]',
  },
  {
    department: 'group',
    featured: true,
    title: 'Signature Group Campaign',
    detail: 'Festive lehenga, forest green blazer, camel double-breasted suit, and teal pleated silk saree ensemble.',
    image: ELEVA_MODEL_GROUP,
    alt: 'ELEVA TEXTILE approved four-model group campaign in festive and formal attire',
    objectPosition: 'object-[50%_15%]',
  },
];

const NAV_LINKS = [
  { id: 'how-it-works', label: 'How It Works' },
  { id: 'vision-mission', label: 'Vision & Mission' },
  { id: 'about', label: 'About' },
  { id: 'collections', label: 'Collections' },
  { id: 'faq', label: 'FAQ' },
  { id: 'contact', label: 'Contact' },
];

export const PublicCompanyWebsite: React.FC<PublicCompanyWebsiteProps> = ({
  onOpenCustomerLogin,
}) => {
  const { settings } = useClothingWholesale();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collectionTab, setCollectionTab] = useState<'featured' | 'men' | 'women' | 'couple' | 'group'>('featured');
  const [openFaqId, setOpenFaqId] = useState<string | null>(DEFAULT_PUBLIC_FAQS[0].id);

  const visibleCollections = useMemo(() => {
    if (collectionTab === 'men') return FASHION_COLLECTIONS.filter((c) => c.department === 'men');
    if (collectionTab === 'women') return FASHION_COLLECTIONS.filter((c) => c.department === 'women');
    if (collectionTab === 'couple') return FASHION_COLLECTIONS.filter((c) => c.department === 'couple');
    if (collectionTab === 'group') return FASHION_COLLECTIONS.filter((c) => c.department === 'group');
    return FASHION_COLLECTIONS.filter((c) => c.featured);
  }, [collectionTab]);

  const companyName = settings.tradingName || settings.businessName || 'ELEVA TEXTILE PVT LTD';
  const slogan = settings.slogan || 'Style. Quality. Elegance.';

  const content = useMemo(
    () => ({
      ...DEFAULT_WEBSITE_CONTENT,
      ...(settings.websiteContent || {}),
    }),
    [settings.websiteContent]
  );

  // Strictly published FAQ items, grouped by category in Admin sortOrder
  const groupedFaqs = useMemo(() => {
    const source =
      settings.websiteFaqItems && settings.websiteFaqItems.length > 0
        ? settings.websiteFaqItems
        : DEFAULT_PUBLIC_FAQS;
    const published = [...source]
      .filter((f) => f.isPublished)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

    const groups: Array<{ category: string; items: PublicWebsiteFaqItem[] }> = [];
    for (const item of published) {
      const cat = item.category || 'General';
      const existing = groups.find((g) => g.category === cat);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.push({ category: cat, items: [item] });
      }
    }
    return groups;
  }, [settings.websiteFaqItems]);

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-[#efebe0] text-[#143f2c] flex flex-col">
      {/* TOP NAVIGATION BAR */}
      <header className="sticky top-0 z-40 h-16 bg-[#efebe0]/95 backdrop-blur-sm border-b border-[#c6a87b]/35">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2.5 text-left shrink-0 cursor-pointer"
          >
            {settings.companyLogoUrl && (
              <img
                src={settings.companyLogoUrl}
                alt={companyName}
                className="w-8 h-8 rounded object-contain bg-white p-0.5 border border-[#c6a87b]/30"
                referrerPolicy="no-referrer"
              />
            )}
            <div className="leading-tight">
              <span className="font-bold text-sm sm:text-base tracking-tight text-[#143f2c] block whitespace-nowrap">
                {companyName}
              </span>
              <span className="hidden sm:block text-[10px] tracking-[0.14em] uppercase text-[#c6a87b] font-semibold">
                {slogan}
              </span>
            </div>
          </button>

          <nav className="hidden lg:flex items-center gap-6 text-xs font-semibold text-[#143f2c]/80">
            {NAV_LINKS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className="whitespace-nowrap shrink-0 hover:text-[#143f2c] transition-colors cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenCustomerLogin}
              className="whitespace-nowrap shrink-0 px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-[#efebe0] text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 text-[#c6a87b]" />
              <span>Customer Login</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 text-[#143f2c] hover:bg-[#143f2c]/5 rounded-lg cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden bg-[#efebe0] border-b border-[#c6a87b]/35 px-4 py-4 space-y-2 shadow-md">
            {NAV_LINKS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className="block w-full text-left py-2 text-sm font-semibold text-[#143f2c] hover:text-[#143f2c]/70 cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* 1. HERO SECTION */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16 lg:pt-14 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#143f2c]/75">
                {slogan} <span className="mx-2 text-[#c6a87b]">·</span> India · INR (₹) · GST
              </p>

              <h1
                className="font-bold tracking-tight text-[#143f2c] leading-[1.08]"
                style={{ fontSize: 'clamp(2.2rem, 4vw, 3.5rem)' }}
              >
                {content.heroHeadline}
              </h1>

              <p className="text-sm sm:text-base text-[#143f2c]/80 leading-relaxed max-w-xl">
                {content.heroSubheadline}
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={onOpenCustomerLogin}
                  className="px-6 py-3 bg-[#143f2c] hover:bg-[#143f2c]/90 text-[#efebe0] text-sm font-semibold rounded-lg flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span>Customer Login</span>
                  <ArrowRight className="w-4 h-4 text-[#c6a87b]" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('collections')}
                  className="px-5 py-3 text-sm font-semibold text-[#143f2c] border-b border-[#c6a87b] hover:border-[#143f2c] transition-colors cursor-pointer"
                >
                  Explore Our Collections
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative rounded-2xl overflow-hidden border border-[#c6a87b]/40 bg-[#efebe0] aspect-[16/10] shadow-sm">
                <img
                  src={settings.bannerImageUrl || ELEVA_MODEL_HERO}
                  alt="ELEVA TEXTILE PVT. LTD. — Approved model wearing deep forest green tailored formal suit"
                  className="w-full h-full object-cover object-[70%_18%]"
                  referrerPolicy="no-referrer"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#143f2c]/80 via-[#143f2c]/30 to-transparent p-4 text-[#efebe0]">
                  <div className="text-xs font-semibold tracking-[0.12em] uppercase text-[#c6a87b]">
                    ELEVA TEXTILE PVT. LTD.
                  </div>
                  <div className="text-sm font-medium">Style. Quality. Elegance.</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. HOW THE SYSTEM WORKS */}
        <section id="how-it-works" className="bg-[#143f2c] text-[#efebe0] py-16 lg:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="max-w-3xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#c6a87b]">
                How the System Works
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Eight Simple Steps from Account Verification to Order Dispatch
              </h2>
              <p className="text-sm text-[#efebe0]/80 leading-relaxed">
                Our wholesale ordering process is designed to make every purchase organized, transparent, and reliable—from account approval to final dispatch.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {HOW_IT_WORKS_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="p-5 rounded-xl bg-white/5 border border-[#c6a87b]/30 space-y-2.5"
                >
                  <span className="text-sm font-mono font-bold text-[#c6a87b] tabular-nums">
                    {item.step}
                  </span>
                  <h3 className="text-sm font-bold text-white leading-snug">{item.title}</h3>
                  <p className="text-xs text-[#efebe0]/80 leading-relaxed">{item.detail}</p>
                </div>
              ))}
            </div>

            {/* Designed for Reliable Wholesale Trade */}
            <div className="pt-8 border-t border-white/15 space-y-6">
              <h3 className="text-lg font-bold text-white">
                Designed for Reliable Wholesale Trade
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {TRADE_PILLARS.map((pillar) => (
                  <div key={pillar.title} className="space-y-1.5">
                    <strong className="block text-sm font-semibold text-[#c6a87b]">
                      {pillar.title}
                    </strong>
                    <p className="text-xs text-[#efebe0]/80 leading-relaxed">{pillar.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 3. OUR VISION, MISSION & COMMITMENT */}
        <section id="vision-mission" className="bg-white border-b border-[#c6a87b]/30 py-16 lg:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#c6a87b]">
                Our Vision, Mission &amp; Commitment
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#143f2c]">
                Guided by quality, service, and lasting relationships.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="p-6 rounded-xl bg-[#efebe0]/60 border border-[#c6a87b]/35 space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#c6a87b]">
                  01 — Our Vision
                </p>
                <h3 className="text-base font-bold text-[#143f2c]">
                  Building a Trusted Fashion &amp; Textile Network
                </h3>
                <p className="text-xs sm:text-sm text-[#143f2c]/80 leading-relaxed">
                  {content.visionText}
                </p>
              </div>
              <div className="p-6 rounded-xl bg-[#efebe0]/60 border border-[#c6a87b]/35 space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#c6a87b]">
                  02 — Our Mission
                </p>
                <h3 className="text-base font-bold text-[#143f2c]">
                  Fashion for Everyday Life and Every Occasion
                </h3>
                <p className="text-xs sm:text-sm text-[#143f2c]/80 leading-relaxed">
                  {content.missionText}
                </p>
              </div>
              <div className="p-6 rounded-xl bg-[#efebe0]/60 border border-[#c6a87b]/35 space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#c6a87b]">
                  03 — Our Commitment to Quality
                </p>
                <h3 className="text-base font-bold text-[#143f2c]">
                  Quality You Can See. Confidence You Can Trust.
                </h3>
                <p className="text-xs sm:text-sm text-[#143f2c]/80 leading-relaxed">
                  {content.qualityCommitmentText}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4. ABOUT ELEVA TEXTILE & OUR FASHION COLLECTIONS */}
        <section id="about" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20 space-y-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            <div className="lg:col-span-5 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#c6a87b]">
                About ELEVA TEXTILE
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#143f2c]">
                A Fashion &amp; Textile Company Built Around Everyday Style.
              </h2>
            </div>
            <div className="lg:col-span-7 space-y-4 text-sm text-[#143f2c]/80 leading-relaxed">
              <p>{content.aboutSummary}</p>
              <p>{content.distributionModelText}</p>
              <p>
                Our focus is simple: deliver dependable fashion products, support authorized wholesale partners, and build lasting relationships through organized service and responsible business practices.
              </p>
            </div>
          </div>

          <div className="rounded-2xl overflow-hidden border border-[#c6a87b]/35 aspect-[21/9] bg-white">
            <img
              src={qualityMillImg}
              alt="Textile quality inspection desk at ELEVA TEXTILE"
              className="w-full h-full object-cover"
              loading="lazy"
              referrerPolicy="no-referrer"
            />
          </div>

          {/* Our Fashion Collections (zero confidential prices) */}
          <div id="collections" className="space-y-8 pt-4 scroll-mt-20">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#c6a87b]/35 pb-6">
              <div className="space-y-2 max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#c6a87b]">
                  Our Fashion Collections
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#143f2c]">
                  Apparel designed for retailers, boutiques, and fashion businesses.
                </h2>
                <p className="text-sm text-[#143f2c]/75">
                  Wholesale prices are confidential and visible only after signing in with an Admin-issued User ID.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenCustomerLogin}
                className="whitespace-nowrap shrink-0 self-start md:self-auto px-4 py-2.5 bg-[#143f2c] text-[#efebe0] text-xs font-semibold rounded-lg hover:bg-[#143f2c]/90 cursor-pointer flex items-center gap-1.5"
              >
                <Lock className="w-3.5 h-3.5 text-[#c6a87b]" />
                <span>Sign In to View Wholesale Rates</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#c6a87b]/30 pb-4">
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white rounded-lg border border-[#c6a87b]/35">
                {[
                  { id: 'featured' as const, label: 'Featured' },
                  { id: 'men' as const, label: 'Men’s (8)' },
                  { id: 'women' as const, label: 'Women’s (7)' },
                  { id: 'couple' as const, label: 'Couples' },
                  { id: 'group' as const, label: 'Group' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCollectionTab(tab.id)}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      collectionTab === tab.id
                        ? 'bg-[#143f2c] text-[#efebe0]'
                        : 'text-[#143f2c]/80 hover:bg-[#efebe0]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-[#143f2c]/70 tabular-nums">
                Showing {visibleCollections.length} curated looks
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {visibleCollections.map((col) => (
                <div
                  key={col.title}
                  className="bg-white rounded-xl overflow-hidden border border-[#c6a87b]/35 flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
                >
                  <div className="aspect-[3/4] bg-[#efebe0] overflow-hidden">
                    <img
                      src={col.image}
                      alt={col.alt}
                      loading="lazy"
                      className={`w-full h-full object-cover ${col.objectPosition || 'object-top'}`}
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between space-y-2">
                    <div className="text-xs text-[#143f2c]/60">
                      {col.department === 'men'
                        ? 'Men’s Collection'
                        : col.department === 'women'
                        ? 'Women’s Collection'
                        : col.department === 'couple'
                        ? 'Couple Collection'
                        : 'Group Campaign'}
                      {col.featured ? ' · ELEVA Signature' : ''}
                    </div>
                    <h3 className="text-base font-bold text-[#143f2c]">{col.title}</h3>
                    <p className="text-xs sm:text-sm text-[#143f2c]/80 leading-relaxed">
                      {col.detail}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* ELEVA Couple & Group Editorial Campaign */}
            <div className="pt-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-5 bg-white rounded-2xl overflow-hidden border border-[#c6a87b]/35 flex flex-col">
                <div className="aspect-[3/4] bg-[#efebe0] overflow-hidden">
                  <img
                    src={ELEVA_MODEL_COUPLE}
                    alt="ELEVA TEXTILE coordinated couple fashion — charcoal-navy blazer and sand trousers paired with ivory silk-touch shirt and charcoal trousers"
                    loading="lazy"
                    className="w-full h-full object-cover object-[50%_15%]"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="p-6 space-y-1.5">
                  <div className="text-xs text-[#143f2c]/65">Couple Collection · ELEVA Signature</div>
                  <h3 className="text-lg font-bold text-[#143f2c]">Coordinated Tailored Pairings</h3>
                  <p className="text-xs sm:text-sm text-[#143f2c]/80 leading-relaxed">
                    Structured wool blazers, Giza linen shirts, silk-touch blouses, and tailored formal trousers presented on our approved ELEVA models.
                  </p>
                </div>
              </div>

              <div className="lg:col-span-7 bg-white rounded-2xl overflow-hidden border border-[#c6a87b]/35 flex flex-col">
                <div className="aspect-[4/3] lg:flex-1 bg-[#efebe0] overflow-hidden">
                  <img
                    src={ELEVA_MODEL_GROUP}
                    alt="ELEVA TEXTILE signature four-model group campaign in festive and tailored attire"
                    loading="lazy"
                    className="w-full h-full object-cover object-[50%_15%]"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div className="space-y-1.5 max-w-xl">
                    <div className="text-xs text-[#143f2c]/65">Group Campaign · Style. Quality. Elegance.</div>
                    <h3 className="text-lg font-bold text-[#143f2c]">Festive &amp; Formal Ensemble Collection</h3>
                    <p className="text-xs sm:text-sm text-[#143f2c]/80 leading-relaxed">
                      From midnight navy embroidered lehengas and teal pleated silk sarees to deep forest green blazers and camel double-breasted suits.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenCustomerLogin}
                    className="whitespace-nowrap shrink-0 px-4 py-2.5 bg-[#143f2c] text-[#efebe0] text-xs font-semibold rounded-lg hover:bg-[#143f2c]/90 cursor-pointer"
                  >
                    View Wholesale Catalogue
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. FREQUENTLY ASKED QUESTIONS */}
        <section id="faq" className="bg-white border-t border-[#c6a87b]/30 py-16 lg:py-20">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#c6a87b]">
                Frequently Asked Questions
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#143f2c]">
                Everything You Need to Know Before Accessing the Store.
              </h2>
            </div>

            <div className="space-y-8">
              {groupedFaqs.map((group) => (
                <div key={group.category} className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[#c6a87b]">
                    {group.category}
                  </h3>
                  <div className="divide-y divide-[#c6a87b]/30 border-y border-[#c6a87b]/30">
                    {group.items.map((faq) => {
                      const isOpen = openFaqId === faq.id;
                      return (
                        <div key={faq.id} className="py-4">
                          <button
                            type="button"
                            onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                            className="w-full flex items-start justify-between gap-4 text-left cursor-pointer"
                          >
                            <span className="text-sm font-bold text-[#143f2c]">
                              {faq.question}
                            </span>
                            {isOpen ? (
                              <ChevronUp className="w-4 h-4 text-[#143f2c]/70 shrink-0 mt-0.5" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-[#143f2c]/70 shrink-0 mt-0.5" />
                            )}
                          </button>
                          {isOpen && (
                            <p className="mt-2.5 text-xs sm:text-sm text-[#143f2c]/80 leading-relaxed pr-8">
                              {faq.answer}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. WHOLESALE DESK & PARTNER SUPPORT */}
        <section id="contact" className="bg-[#efebe0] border-t border-[#c6a87b]/30 py-16 lg:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="rounded-2xl bg-[#143f2c] text-[#efebe0] p-8 sm:p-10 lg:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-4">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#c6a87b]">
                  Wholesale Desk &amp; Partner Support
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                  Let&apos;s Build Better Fashion Business Together.
                </h2>
                <p className="text-sm text-[#efebe0]/85 leading-relaxed max-w-xl">
                  Already have an Admin-issued User ID? Sign in to explore your authorized wholesale catalogue, view your applicable pricing, and manage your orders.
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={onOpenCustomerLogin}
                    className="px-6 py-3 bg-[#c6a87b] hover:bg-[#efebe0] text-[#143f2c] text-sm font-bold rounded-lg flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    <span>Customer Login</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToSection('collections')}
                    className="px-5 py-3 text-sm font-semibold text-[#efebe0] border border-[#c6a87b]/50 hover:border-[#efebe0] rounded-lg transition-colors cursor-pointer"
                  >
                    Explore Our Collections
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 space-y-4 lg:border-l lg:border-white/15 lg:pl-8 text-xs sm:text-sm">
                <div>
                  <strong className="block text-base font-bold text-white">{companyName}</strong>
                  <span className="text-[#c6a87b] font-medium">{slogan}</span>
                </div>
                <div className="space-y-2.5 text-[#efebe0]/85">
                  <div className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-[#c6a87b] shrink-0 mt-0.5" />
                    <span>{settings.address || 'India'}</span>
                  </div>
                  {settings.phone && (
                    <div className="flex items-start gap-2.5">
                      <Phone className="w-4 h-4 text-[#c6a87b] shrink-0 mt-0.5" />
                      <span className="font-mono">{settings.phone}</span>
                    </div>
                  )}
                  {settings.email && (
                    <div className="flex items-start gap-2.5">
                      <Mail className="w-4 h-4 text-[#c6a87b] shrink-0 mt-0.5" />
                      <span>{settings.email}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Policy Disclosure */}
            <div className="mt-6 p-4 rounded-xl bg-white border border-[#c6a87b]/40 flex items-start gap-3 text-xs text-[#143f2c]/85">
              <ShieldCheck className="w-4 h-4 text-[#143f2c] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong className="text-[#143f2c]">Important Policy Notice:</strong>{' '}
                Package purchases and normal product orders are subject to the company&apos;s No Refund and No Return policy, subject to applicable legal requirements. Business results depend on individual trade decisions and market conditions; no income or return is guaranteed.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* QUIET STORE FOOTER (no Admin Portal login button exposed) */}
      <footer className="bg-[#143f2c] text-[#efebe0]/80 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div className="space-y-1">
            <strong className="text-white font-semibold block">{companyName}</strong>
            <span>{slogan} · India · Indian Rupees (INR ₹) · Indian GST</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => scrollToSection('faq')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              FAQ &amp; Policies
            </button>
            <button
              type="button"
              onClick={onOpenCustomerLogin}
              className="text-[#c6a87b] hover:text-white transition-colors cursor-pointer"
            >
              Customer Login
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
