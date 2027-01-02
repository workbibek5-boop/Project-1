/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT. LTD. — Premium Public Fashion Brand Homepage
 * Palette: Deep Forest (#143f2c), Champagne Gold (#c6a87b), Warm Ivory (#efebe0)
 * Display Font: Playfair Display | Body Font: Plus Jakarta Sans
 * Drives collections directly from the authoritative 15-category taxonomy.
 * Zero invented prices, stock, SKUs, or obsolete catalogue references.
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
import { ALL_FASHION_CATEGORIES } from '../../data/fashionCategories';
import qualityMillImg from '../../assets/images/eleva_quality_mill_1797677551736.jpg';
import {
  LiquidHeart,
  MagneticButton,
  OriginAwareMenu,
  SearchExpander,
  SkeletonImage,
  TabPillGuide,
  ToggleSquash,
  VelocityTiltCard,
} from '../common/ElevaInteractions';

const ELEVA_MODEL_HERO = '/images/catalogue/eleva_model_hero.jpg';
const ELEVA_MODEL_COUPLE = '/images/catalogue/eleva_model_couple.jpg';
const ELEVA_MODEL_GROUP = '/images/catalogue/eleva_model_group.jpg';
const MENS_THREE_PIECE = '/images/catalogue/mens_three_piece_suit.jpg';
const WOMENS_THREE_PIECE = '/images/catalogue/womens_three_piece_suit.jpg';
const MENS_CASUAL_TEE = '/images/catalogue/mens_casual_tshirt.jpg';
const WOMENS_LEHENGA = '/images/catalogue/womens_bridal_lehenga.jpg';

interface PublicCompanyWebsiteProps {
  onOpenCustomerLogin: () => void;
  onOpenAdminLogin?: () => void;
  onTrySamplePreview?: () => void;
}

interface ShowcaseCollectionCard {
  department: 'men' | 'women' | 'couple' | 'group';
  section: 'Formal' | 'Casual' | 'Ethnic' | 'Campaign';
  featured?: boolean;
  title: string;
  detail: string;
  image: string;
  alt: string;
  objectPosition?: string;
}

const FASHION_COLLECTIONS: ShowcaseCollectionCard[] = [
  ...ALL_FASHION_CATEGORIES.map((c): ShowcaseCollectionCard => {
    const dept = c.department === 'Men’s Collection' ? 'men' : 'women';
    const section: ShowcaseCollectionCard['section'] =
      c.section === 'Formal' ? 'Formal' : c.subGroup === 'Ethnic' ? 'Ethnic' : 'Casual';
    return {
      department: dept,
      section,
      featured: ['M-FRM-3PS', 'M-FRM-BLZ', 'M-CSL-PFR', 'W-FRM-3PS', 'W-ETH-SAR', 'W-ETH-LHG'].includes(c.code),
      title: c.category,
      detail: c.description,
      image: c.imageUrl,
      alt: c.alt,
      objectPosition: c.objectPosition,
    };
  }),
  {
    department: 'couple',
    section: 'Campaign',
    title: 'Coordinated Couple Collection',
    detail: 'Matched tailored blazer & sand trousers paired with ivory formal shirt & charcoal wide-leg trousers.',
    image: ELEVA_MODEL_COUPLE,
    alt: 'ELEVA TEXTILE coordinated couple wearing tailored formal wear',
    objectPosition: 'object-[50%_15%]',
  },
  {
    department: 'group',
    section: 'Campaign',
    title: 'Signature Group Campaign',
    detail: 'Festive lehenga, forest green blazer, camel double-breasted suit, and teal pleated silk saree ensemble.',
    image: ELEVA_MODEL_GROUP,
    alt: 'ELEVA TEXTILE four-model group campaign in festive and formal attire',
    objectPosition: 'object-[50%_15%]',
  },
];

const BRAND_HIGHLIGHTS = [
  {
    number: '01',
    title: 'Style',
    detail:
      'Contemporary silhouettes spanning executive three-piece suiting, crisp everyday essentials, and ceremonial ethnic couture.',
  },
  {
    number: '02',
    title: 'Quality',
    detail:
      'Carefully sourced Italian wool blends, combed Giza cotton, Chanderi weaves, and structured tailoring inspected across every size run.',
  },
  {
    number: '03',
    title: 'Elegance',
    detail:
      'Coordinated colour stories, refined drapery, and dependable GST-compliant wholesale presentation built for modern retail partners.',
  },
];

const ORDERING_STEPS = [
  { step: '01', title: 'Verified Partner ID', detail: 'Receive an official User ID and approved package tier from Administration.' },
  { step: '02', title: 'Purchase Limit Setup', detail: 'Authorized package limits (Count ₹1,01,000 · Baron ₹35,000 · Franchise ₹7,000, ex-GST) govern orders.' },
  { step: '03', title: 'Browse & Reserve', detail: 'Explore live Men’s and Women’s collections, select size/colour variants, and submit within available limits.' },
  { step: '04', title: 'GST Invoice & Dispatch', detail: 'Orders are reviewed against live stock, billed transparently in INR with GST, and dispatched with updates.' },
];

const NAV_LINKS = [
  { id: 'departments', label: 'Men’s & Women’s' },
  { id: 'highlights', label: 'Highlights' },
  { id: 'collections', label: 'Collections' },
  { id: 'about', label: 'About' },
  { id: 'contact', label: 'Contact' },
];

export const PublicCompanyWebsite: React.FC<PublicCompanyWebsiteProps> = ({
  onOpenCustomerLogin,
}) => {
  const { settings, products } = useClothingWholesale();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collectionTab, setCollectionTab] = useState<'men' | 'women' | 'couple' | 'group'>('men');
  const [collectionSection, setCollectionSection] = useState<'all' | 'Formal' | 'Casual' | 'Ethnic'>('all');
  const [collectionQuery, setCollectionQuery] = useState('');
  const [savedOnly, setSavedOnly] = useState(false);
  const [savedLookbookIds, setSavedLookbookIds] = useState<string[]>(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem('eleva_lookbook_favourites') : null;
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [openFaqId, setOpenFaqId] = useState<string | null>(DEFAULT_PUBLIC_FAQS[0].id);

  const toggleLookbookFavourite = (id: string) => {
    setSavedLookbookIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        window.localStorage.setItem('eleva_lookbook_favourites', JSON.stringify(next));
      } catch {
        // Ignore storage quota/privacy mode failures
      }
      return next;
    });
  };

  const activeLiveProducts = useMemo(() => {
    const active = (products || []).filter((p) => p.isActive !== false);
    const featured = active.filter((p) => p.isFeatured);
    return (featured.length > 0 ? featured : active).slice(0, 4);
  }, [products]);

  const featuredCategories = useMemo(
    () => FASHION_COLLECTIONS.filter((c) => c.featured).slice(0, 4),
    []
  );

  const visibleCollections = useMemo(() => {
    const q = collectionQuery.trim().toLowerCase();
    let pool = savedOnly
      ? FASHION_COLLECTIONS
      : q
      ? FASHION_COLLECTIONS.filter((c) => c.department === 'men' || c.department === 'women')
      : collectionTab === 'couple'
      ? FASHION_COLLECTIONS.filter((c) => c.department === 'couple')
      : collectionTab === 'group'
      ? FASHION_COLLECTIONS.filter((c) => c.department === 'group')
      : FASHION_COLLECTIONS.filter((c) => c.department === collectionTab);

    if (!q && !savedOnly && (collectionTab === 'men' || collectionTab === 'women') && collectionSection !== 'all') {
      pool = pool.filter((c) => c.section === collectionSection);
    }
    if (savedOnly) {
      pool = pool.filter((c) => savedLookbookIds.includes(`${c.department}-${c.title}`));
    }
    if (q) {
      pool = pool.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.section.toLowerCase().includes(q) ||
          c.detail.toLowerCase().includes(q) ||
          c.department.toLowerCase().includes(q)
      );
    }
    return pool;
  }, [collectionTab, collectionSection, collectionQuery, savedOnly, savedLookbookIds]);

  const groupedCollections = useMemo(() => {
    if (collectionQuery.trim() || savedOnly) {
      const label =
        savedOnly && collectionQuery.trim()
          ? 'Matching Saved Favourites'
          : savedOnly
          ? 'Saved Lookbook Favourites'
          : 'Search Results Across Collections';
      return visibleCollections.length > 0 ? [{ label, items: visibleCollections }] : [];
    }
    if (collectionTab !== 'men' && collectionTab !== 'women') {
      return [
        {
          label: collectionTab === 'couple' ? 'Coordinated Couple Collection' : 'Signature Group Campaign',
          items: visibleCollections,
        },
      ];
    }
    const order: Array<'Formal' | 'Casual' | 'Ethnic'> =
      collectionTab === 'men' ? ['Formal', 'Casual'] : ['Formal', 'Casual', 'Ethnic'];
    return order
      .map((sec) => ({
        label:
          collectionTab === 'men'
            ? `Men’s ${sec}`
            : sec === 'Formal'
            ? 'Women’s Formal'
            : sec === 'Ethnic'
            ? 'Women’s Ethnic'
            : 'Women’s Casual',
        items: visibleCollections.filter((c) => c.section === sec),
      }))
      .filter((g) => g.items.length > 0);
  }, [collectionTab, visibleCollections, collectionQuery, savedOnly]);

  const companyName = settings.tradingName || settings.businessName || 'ELEVA TEXTILE PVT. LTD.';
  const slogan = settings.slogan || 'Style. Quality. Elegance.';

  const content = useMemo(
    () => ({
      ...DEFAULT_WEBSITE_CONTENT,
      ...(settings.websiteContent || {}),
    }),
    [settings.websiteContent]
  );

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
      if (existing) existing.items.push(item);
      else groups.push({ category: cat, items: [item] });
    }
    return groups;
  }, [settings.websiteFaqItems]);

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const jumpToCollection = (
    dept: 'men' | 'women' | 'couple' | 'group',
    section: 'all' | 'Formal' | 'Casual' | 'Ethnic' = 'all'
  ) => {
    setCollectionQuery('');
    setSavedOnly(false);
    setCollectionTab(dept);
    setCollectionSection(section);
    scrollToSection('collections');
  };

  return (
    <div className="min-h-screen bg-[#efebe0] text-[#143f2c] flex flex-col">
      {/* STRICT 3-ZONE TOP BAR CONTRACT */}
      <header className="sticky top-0 z-40 h-16 bg-[#efebe0]/95 backdrop-blur-sm border-b border-[#c6a87b]/35">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="font-display font-semibold text-lg sm:text-xl tracking-wide text-[#143f2c] whitespace-nowrap shrink-0 cursor-pointer"
          >
            ELEVA TEXTILE
          </button>

          <nav className="hidden lg:flex items-center gap-7 text-xs font-semibold text-[#143f2c]/80">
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

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenCustomerLogin}
              className="min-h-[40px] whitespace-nowrap shrink-0 px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-[#efebe0] text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 text-[#c6a87b]" />
              <span>Customer Login</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center text-[#143f2c] hover:bg-[#143f2c]/5 rounded-lg cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden bg-[#efebe0] border-b border-[#c6a87b]/35 px-4 py-4 space-y-1 shadow-md">
            {NAV_LINKS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className="block w-full min-h-[44px] text-left px-2 text-sm font-semibold text-[#143f2c] hover:bg-[#143f2c]/5 rounded-lg cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* 1. PREMIUM EDITORIAL HERO BANNER */}
        <section className="bg-[#143f2c] text-[#efebe0]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <p className="text-xs font-medium tracking-[0.2em] text-[#c6a87b]">
                {companyName} <span className="mx-2 opacity-60">·</span> {slogan}
              </p>

              <h1
                className="font-display font-semibold tracking-tight text-white leading-[1.06] text-balance"
                style={{ fontSize: 'clamp(2.4rem, 4.4vw, 3.8rem)' }}
              >
                {content.heroHeadline}
              </h1>

              <p className="text-sm sm:text-base text-[#efebe0]/85 leading-relaxed max-w-xl">
                {content.heroSubheadline}
              </p>

              <div className="flex flex-wrap items-center gap-5 pt-2">
                <MagneticButton
                  type="button"
                  onClick={() => scrollToSection('collections')}
                  className="min-h-[46px] px-6 py-3 bg-[#c6a87b] hover:bg-[#efebe0] text-[#143f2c] text-sm font-bold rounded-lg flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span>Shop Collection</span>
                  <ArrowRight className="w-4 h-4" />
                </MagneticButton>
                <button
                  type="button"
                  onClick={onOpenCustomerLogin}
                  className="min-h-[46px] px-1 py-2 text-sm font-semibold text-[#efebe0] border-b border-[#c6a87b] hover:text-[#c6a87b] transition-colors cursor-pointer"
                >
                  Partner Login
                </button>
              </div>

              <div className="pt-4 border-t border-white/15 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#efebe0]/75">
                <span>15 Curated Categories</span>
                <span aria-hidden="true">·</span>
                <span>Formal, Casual &amp; Ethnic</span>
                <span aria-hidden="true">·</span>
                <span>India · INR (₹) · GST</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative rounded-2xl overflow-hidden border border-[#c6a87b]/35 bg-[#143f2c] aspect-[4/3] lg:h-full lg:min-h-[460px]">
                <SkeletonImage
                  src={settings.bannerImageUrl || ELEVA_MODEL_HERO}
                  alt="ELEVA TEXTILE PVT. LTD. signature editorial fashion campaign"
                  wrapperClassName="w-full h-full"
                  className="w-full h-full object-cover object-[70%_16%]"
                  loading="eager"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#143f2c]/85 via-[#143f2c]/30 to-transparent p-6">
                  <p className="font-display text-lg text-white">Signature Tailoring &amp; Ethnic Edit</p>
                  <p className="text-xs text-[#c6a87b] mt-0.5">{slogan}</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. SEPARATE MEN'S & WOMEN'S COLLECTION SHOWCASES */}
        <section id="departments" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#c6a87b]/30 pb-5">
            <div className="space-y-1.5">
              <p className="text-xs font-medium tracking-[0.18em] text-[#143f2c]/65">Departments</p>
              <h2 className="font-display text-2xl sm:text-4xl font-semibold text-[#143f2c]">
                Men’s &amp; Women’s Collections
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#143f2c]/75 max-w-md">
              Two clearly organized departments crafted for executive tailoring, relaxed everyday wear, and festive occasions.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
            <VelocityTiltCard maxDeg={2.0} className="h-full">
              <button
                type="button"
                onClick={() => jumpToCollection('men', 'all')}
                className="group relative w-full text-left rounded-2xl overflow-hidden border border-[#c6a87b]/40 bg-[#143f2c] aspect-[4/5] sm:aspect-[4/3] block cursor-pointer"
              >
                <SkeletonImage
                  src={MENS_THREE_PIECE}
                  alt="ELEVA Men’s Collection — charcoal three-piece formal suit with waistcoat"
                  wrapperClassName="w-full h-full"
                  className="w-full h-full object-cover object-[50%_14%] transition-transform duration-500 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#143f2c]/90 via-[#143f2c]/25 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8 flex items-end justify-between gap-4">
                  <div className="space-y-1.5">
                    <p className="text-xs text-[#c6a87b]">7 Categories · Formal &amp; Casual</p>
                    <h3 className="font-display text-2xl sm:text-3xl text-white">Men’s Collection</h3>
                    <p className="text-xs text-[#efebe0]/85 max-w-sm">
                      Three-Piece Formal Suit, Shirts, Trousers, Blazers, Casual Jeans, T-Shirts &amp; Puffer Jackets.
                    </p>
                  </div>
                  <span className="shrink-0 w-11 h-11 rounded-full border border-[#c6a87b]/70 text-[#efebe0] flex items-center justify-center group-hover:bg-[#c6a87b] group-hover:text-[#143f2c] transition-colors">
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </div>
              </button>
            </VelocityTiltCard>

            <VelocityTiltCard maxDeg={2.0} className="h-full">
              <button
                type="button"
                onClick={() => jumpToCollection('women', 'all')}
                className="group relative w-full text-left rounded-2xl overflow-hidden border border-[#c6a87b]/40 bg-[#143f2c] aspect-[4/5] sm:aspect-[4/3] block cursor-pointer"
              >
                <SkeletonImage
                  src={WOMENS_THREE_PIECE}
                  alt="ELEVA Women’s Collection — charcoal-navy three-piece formal suit with waistcoat"
                  wrapperClassName="w-full h-full"
                  className="w-full h-full object-cover object-[50%_14%] transition-transform duration-500 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#143f2c]/90 via-[#143f2c]/25 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8 flex items-end justify-between gap-4">
                  <div className="space-y-1.5">
                    <p className="text-xs text-[#c6a87b]">8 Categories · Formal, Casual &amp; Ethnic</p>
                    <h3 className="font-display text-2xl sm:text-3xl text-white">Women’s Collection</h3>
                    <p className="text-xs text-[#efebe0]/85 max-w-sm">
                      Three-Piece Formal Suit, Shirts, Trousers, Blazers, Sarees, Kurta Sets, Casual T-Shirts &amp; Lehengas.
                    </p>
                  </div>
                  <span className="shrink-0 w-11 h-11 rounded-full border border-[#c6a87b]/70 text-[#efebe0] flex items-center justify-center group-hover:bg-[#c6a87b] group-hover:text-[#143f2c] transition-colors">
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </div>
              </button>
            </VelocityTiltCard>
          </div>
        </section>

        {/* 3. FORMAL, CASUAL & WOMEN'S ETHNIC HIGHLIGHTS */}
        <section id="highlights" className="bg-white border-y border-[#c6a87b]/30 py-14 lg:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-medium tracking-[0.18em] text-[#143f2c]/65">Curated Edits</p>
                <h2 className="font-display text-2xl sm:text-4xl font-semibold text-[#143f2c]">
                  Formal, Casual &amp; Ethnic Highlights
                </h2>
              </div>
              <button
                type="button"
                onClick={() => scrollToSection('collections')}
                className="self-start md:self-auto text-xs font-semibold text-[#143f2c] border-b border-[#c6a87b] pb-0.5 hover:text-[#143f2c]/70 cursor-pointer"
              >
                Browse All 15 Categories
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  kicker: 'Tailored · Men & Women',
                  title: 'Formal Wear',
                  detail: 'Three-piece suits with waistcoats, spread-collar shirts, crisp trousers, and structured blazers.',
                  image: MENS_THREE_PIECE,
                  alt: 'ELEVA Formal three-piece tailored suit',
                  action: () => jumpToCollection('men', 'Formal'),
                },
                {
                  kicker: 'Everyday · Relaxed Fit',
                  title: 'Casual Wear',
                  detail: 'Heavyweight combed-cotton t-shirts, stretch indigo jeans, and insulated matte puffer jackets.',
                  image: MENS_CASUAL_TEE,
                  alt: 'ELEVA Casual combed cotton t-shirt',
                  action: () => jumpToCollection('men', 'Casual'),
                },
                {
                  kicker: 'Women’s Heritage & Festive',
                  title: 'Women’s Ethnic',
                  detail: 'Hand-embroidered bridal lehengas, woven silk sarees, and Chanderi kurta/kurti ensembles.',
                  image: WOMENS_LEHENGA,
                  alt: 'ELEVA Women’s Ethnic embroidered forest emerald lehenga',
                  action: () => jumpToCollection('women', 'Ethnic'),
                },
              ].map((card) => (
                <button
                  key={card.title}
                  type="button"
                  onClick={card.action}
                  className="group text-left bg-[#efebe0]/45 rounded-xl overflow-hidden border border-[#c6a87b]/30 flex flex-col cursor-pointer transition-shadow hover:shadow-md"
                >
                  <div className="aspect-[3/4] bg-[#efebe0] overflow-hidden">
                    <SkeletonImage
                      src={card.image}
                      alt={card.alt}
                      wrapperClassName="w-full h-full"
                      className="w-full h-full object-cover object-[50%_14%] transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  </div>
                  <div className="p-5 space-y-1.5 flex-1 flex flex-col justify-between">
                    <div>
                      <p className="text-[11px] text-[#143f2c]/65">{card.kicker}</p>
                      <h3 className="font-display text-xl text-[#143f2c] mt-1">{card.title}</h3>
                      <p className="text-xs text-[#143f2c]/80 leading-relaxed mt-1.5">{card.detail}</p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#143f2c] pt-3">
                      Explore Edit <ArrowRight className="w-3.5 h-3.5 text-[#c6a87b]" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 4. FEATURED CATALOGUE PRODUCTS + ALL 15 AUTHORITATIVE CATEGORIES */}
        <section id="collections" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20 space-y-12">
          {/* Featured Live Products (only real Admin-entered products, or featured category lookbook when empty) */}
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#c6a87b]/30 pb-4">
              <div className="space-y-1">
                <p className="text-xs font-medium tracking-[0.18em] text-[#143f2c]/65">
                  {activeLiveProducts.length > 0 ? 'Live Wholesale Catalogue' : 'Featured Signatures'}
                </p>
                <h2 className="font-display text-2xl sm:text-4xl font-semibold text-[#143f2c]">
                  {activeLiveProducts.length > 0 ? 'Featured Catalogue Products' : 'Featured Collection Highlights'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onOpenCustomerLogin}
                className="min-h-[42px] whitespace-nowrap shrink-0 self-start sm:self-auto px-4 py-2 bg-[#143f2c] text-[#efebe0] text-xs font-semibold rounded-lg hover:bg-[#143f2c]/90 cursor-pointer inline-flex items-center gap-1.5"
              >
                <Lock className="w-3.5 h-3.5 text-[#c6a87b]" />
                <span>Sign In for Wholesale Rates</span>
              </button>
            </div>

            {activeLiveProducts.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {activeLiveProducts.map((prod) => (
                  <VelocityTiltCard key={prod.id} maxDeg={2.0} className="h-full">
                    <div className="bg-white rounded-xl overflow-hidden border border-[#c6a87b]/35 flex flex-col h-full">
                      <div className="aspect-[3/4] bg-[#efebe0] overflow-hidden">
                        <SkeletonImage
                          src={prod.imageUrl || MENS_THREE_PIECE}
                          alt={prod.name}
                          wrapperClassName="w-full h-full"
                          className="w-full h-full object-cover object-top"
                        />
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between space-y-2">
                        <div>
                          <p className="text-[11px] text-[#143f2c]/65">
                            {prod.department?.startsWith('Women') ? 'Women’s' : 'Men’s'} · {prod.productType || 'Formal'} · {prod.sku}
                          </p>
                          <h3 className="text-sm font-bold text-[#143f2c] mt-1">{prod.name}</h3>
                        </div>
                        <button
                          type="button"
                          onClick={onOpenCustomerLogin}
                          className="text-xs font-semibold text-[#143f2c] hover:text-[#c6a87b] inline-flex items-center gap-1 cursor-pointer pt-1"
                        >
                          <Lock className="w-3 h-3" /> Login to view trade rate
                        </button>
                      </div>
                    </div>
                  </VelocityTiltCard>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {featuredCategories.map((col) => (
                  <button
                    key={`feat-${col.department}-${col.title}`}
                    type="button"
                    onClick={() => jumpToCollection(col.department, col.section === 'Campaign' ? 'all' : col.section)}
                    className="group text-left bg-white rounded-xl overflow-hidden border border-[#c6a87b]/35 flex flex-col cursor-pointer transition-shadow hover:shadow-md"
                  >
                    <div className="aspect-[3/4] bg-[#efebe0] overflow-hidden">
                      <SkeletonImage
                        src={col.image}
                        alt={col.alt}
                        wrapperClassName="w-full h-full"
                        className={`w-full h-full object-cover ${col.objectPosition || 'object-top'} transition-transform duration-500 group-hover:scale-[1.03]`}
                      />
                    </div>
                    <div className="p-4 space-y-1">
                      <p className="text-[11px] text-[#143f2c]/65">
                        {col.department === 'men' ? 'Men’s' : 'Women’s'} · {col.section}
                      </p>
                      <h3 className="text-sm font-bold text-[#143f2c]">{col.title}</h3>
                      <p className="text-[11px] text-[#143f2c]/60">Rates shown to signed-in wholesale partners</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Interactive 15-Category Directory */}
          <div className="space-y-6 pt-4">
            <div className="space-y-4 border-b border-[#c6a87b]/30 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <TabPillGuide<'men' | 'women' | 'couple' | 'group'>
                  ariaLabel="ELEVA collection departments"
                  value={collectionTab}
                  onChange={(next) => {
                    setCollectionTab(next);
                    setCollectionSection('all');
                  }}
                  options={[
                    { id: 'men', label: 'Men’s', count: 7 },
                    { id: 'women', label: 'Women’s', count: 8 },
                    { id: 'couple', label: 'Couples' },
                    { id: 'group', label: 'Group' },
                  ]}
                />

                <div className="flex items-center gap-3">
                  <OriginAwareMenu
                    triggerAriaLabel="Jump to collection section"
                    triggerClassName="min-h-[42px] px-3.5 rounded-lg bg-white border border-[#c6a87b]/40 text-xs font-semibold text-[#143f2c] hover:bg-[#efebe0] whitespace-nowrap"
                    triggerLabel="Quick Jump"
                    items={[
                      { label: 'Men’s Formal (4)', onSelect: () => jumpToCollection('men', 'Formal') },
                      { label: 'Men’s Casual (3)', onSelect: () => jumpToCollection('men', 'Casual') },
                      { label: 'Women’s Formal (4)', onSelect: () => jumpToCollection('women', 'Formal') },
                      { label: 'Women’s Casual (2)', onSelect: () => jumpToCollection('women', 'Casual') },
                      { label: 'Women’s Ethnic (2)', onSelect: () => jumpToCollection('women', 'Ethnic') },
                    ]}
                  />
                  <span className="text-xs text-[#143f2c]/70 tabular-nums whitespace-nowrap">
                    {visibleCollections.length} {visibleCollections.length === 1 ? 'category' : 'categories'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <SearchExpander
                    value={collectionQuery}
                    onChange={setCollectionQuery}
                    placeholder="Search categories (e.g. Suit, Saree, Jeans)…"
                    label="Search ELEVA collections"
                  />
                  <ToggleSquash
                    checked={savedOnly}
                    onChange={setSavedOnly}
                    label={savedLookbookIds.length > 0 ? `Saved (${savedLookbookIds.length})` : 'Saved Only'}
                  />
                </div>

                {!collectionQuery.trim() && !savedOnly && (collectionTab === 'men' || collectionTab === 'women') && (
                  <TabPillGuide<'all' | 'Formal' | 'Casual' | 'Ethnic'>
                    ariaLabel="Section filter"
                    size="sm"
                    variant="cream"
                    value={collectionSection}
                    onChange={setCollectionSection}
                    options={
                      collectionTab === 'men'
                        ? [
                            { id: 'all', label: 'All Sections' },
                            { id: 'Formal', label: 'Formal' },
                            { id: 'Casual', label: 'Casual' },
                          ]
                        : [
                            { id: 'all', label: 'All Sections' },
                            { id: 'Formal', label: 'Formal' },
                            { id: 'Casual', label: 'Casual' },
                            { id: 'Ethnic', label: 'Ethnic' },
                          ]
                    }
                  />
                )}
              </div>
            </div>

            {groupedCollections.length === 0 ? (
              <div className="bg-white border border-[#c6a87b]/35 rounded-xl p-10 text-center space-y-2">
                <p className="text-sm font-bold text-[#143f2c]">
                  {savedOnly ? 'No saved categories yet.' : 'No matching categories found.'}
                </p>
                <p className="text-xs text-[#143f2c]/70">
                  {savedOnly
                    ? 'Tap the heart icon on any collection card to save it here.'
                    : 'Try searching another garment name or clear your search filter.'}
                </p>
              </div>
            ) : (
              <div className="space-y-10">
                {groupedCollections.map((group) => (
                  <div key={group.label} className="space-y-4">
                    <div className="flex items-baseline justify-between border-b border-[#c6a87b]/25 pb-2">
                      <h3 className="font-display text-xl font-semibold text-[#143f2c]">{group.label}</h3>
                      <span className="text-xs text-[#143f2c]/65 tabular-nums">
                        {group.items.length} {group.items.length === 1 ? 'category' : 'categories'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                      {group.items.map((col) => {
                        const favKey = `${col.department}-${col.title}`;
                        const isFav = savedLookbookIds.includes(favKey);
                        return (
                          <VelocityTiltCard key={favKey} className="h-full" maxDeg={2.0}>
                            <div className="bg-white rounded-xl overflow-hidden border border-[#c6a87b]/35 flex flex-col h-full transition-shadow duration-200 hover:shadow-md">
                              <div className="relative aspect-[3/4] bg-[#efebe0] overflow-hidden">
                                <SkeletonImage
                                  src={col.image}
                                  alt={col.alt}
                                  wrapperClassName="w-full h-full"
                                  className={`w-full h-full object-cover ${col.objectPosition || 'object-top'}`}
                                />
                                <div className="absolute top-3 right-3">
                                  <LiquidHeart
                                    active={isFav}
                                    onToggle={() => toggleLookbookFavourite(favKey)}
                                    ariaLabel={
                                      isFav
                                        ? `Remove ${col.title} from saved favourites`
                                        : `Save ${col.title} to favourites`
                                    }
                                  />
                                </div>
                              </div>
                              <div className="p-4 flex-1 flex flex-col justify-between space-y-2">
                                <div className="text-[11px] font-medium text-[#143f2c]/65">
                                  {col.department === 'men'
                                    ? 'Men’s Collection'
                                    : col.department === 'women'
                                    ? 'Women’s Collection'
                                    : col.department === 'couple'
                                    ? 'Couple Collection'
                                    : 'Group Campaign'}
                                  {col.section !== 'Campaign' ? ` · ${col.section}` : ''}
                                </div>
                                <h4 className="text-sm font-bold text-[#143f2c]">{col.title}</h4>
                                <p className="text-xs text-[#143f2c]/75 leading-relaxed">{col.detail}</p>
                              </div>
                            </div>
                          </VelocityTiltCard>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* 5. ABOUT ELEVA & QUALITY / STYLE / ELEGANCE HIGHLIGHTS */}
        <section id="about" className="bg-white border-y border-[#c6a87b]/30 py-16 lg:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-5 rounded-2xl overflow-hidden border border-[#c6a87b]/35 bg-[#efebe0] aspect-[4/3] lg:aspect-auto">
                <SkeletonImage
                  src={qualityMillImg}
                  alt="ELEVA TEXTILE fabric weaving and tailoring craftsmanship"
                  wrapperClassName="w-full h-full"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
                <div className="space-y-2">
                  <p className="text-xs font-medium tracking-[0.18em] text-[#143f2c]/65">About ELEVA</p>
                  <h2 className="font-display text-2xl sm:text-4xl font-semibold text-[#143f2c]">
                    Built for Modern Wholesale Fashion Partners.
                  </h2>
                </div>
                <p className="text-sm sm:text-base text-[#143f2c]/80 leading-relaxed max-w-2xl">
                  {content.visionText} {content.qualityCommitmentText}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-4 border-t border-[#c6a87b]/30">
                  {BRAND_HIGHLIGHTS.map((item) => (
                    <div key={item.title} className="space-y-1.5">
                      <span className="font-mono text-xs text-[#c6a87b] font-semibold">{item.number}</span>
                      <h3 className="font-display text-xl text-[#143f2c]">{item.title}</h3>
                      <p className="text-xs text-[#143f2c]/75 leading-relaxed">{item.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Concise 4-Step Ordering Strip */}
            <div className="pt-8 border-t border-[#c6a87b]/30 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <h3 className="font-display text-2xl text-[#143f2c]">How Wholesale Ordering Works</h3>
                <span className="text-xs text-[#143f2c]/65">Transparent INR pricing · Indian GST billing</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {ORDERING_STEPS.map((s) => (
                  <div key={s.step} className="p-5 rounded-xl bg-[#efebe0]/55 border border-[#c6a87b]/30 space-y-1.5">
                    <span className="font-mono text-xs font-bold text-[#c6a87b] tabular-nums">{s.step}</span>
                    <h4 className="text-sm font-bold text-[#143f2c]">{s.title}</h4>
                    <p className="text-xs text-[#143f2c]/75 leading-relaxed">{s.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 6. FREQUENTLY ASKED QUESTIONS */}
        <section id="faq" className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20 space-y-8">
          <div className="space-y-1.5">
            <p className="text-xs font-medium tracking-[0.18em] text-[#143f2c]/65">Partner Policies &amp; FAQ</p>
            <h2 className="font-display text-2xl sm:text-4xl font-semibold text-[#143f2c]">
              Frequently Asked Questions
            </h2>
          </div>

          <div className="space-y-8">
            {groupedFaqs.map((group) => (
              <div key={group.category} className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[#c6a87b]">{group.category}</h3>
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
                          <span className="text-sm font-bold text-[#143f2c]">{faq.question}</span>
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
        </section>

        {/* 7. CONTACT & PARTNER SUPPORT */}
        <section id="contact" className="bg-[#efebe0] pb-16 lg:pb-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
            <div className="rounded-2xl bg-[#143f2c] text-[#efebe0] p-8 sm:p-10 lg:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-4">
                <p className="text-xs font-medium tracking-[0.18em] text-[#c6a87b]">Wholesale Desk</p>
                <h2 className="font-display text-2xl sm:text-4xl font-semibold text-white">
                  Partner with ELEVA TEXTILE
                </h2>
                <p className="text-sm text-[#efebe0]/85 leading-relaxed max-w-xl">
                  Already issued a verified User ID? Sign in to access your authorized wholesale rates, package limit balance, and order tracking.
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={onOpenCustomerLogin}
                    className="min-h-[44px] px-6 py-2.5 bg-[#c6a87b] hover:bg-[#efebe0] text-[#143f2c] text-sm font-bold rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    <span>Customer Login</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToSection('collections')}
                    className="min-h-[44px] px-5 py-2.5 text-sm font-semibold text-[#efebe0] border border-[#c6a87b]/50 hover:border-[#efebe0] rounded-lg transition-colors cursor-pointer"
                  >
                    Shop Collection
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 space-y-4 lg:border-l lg:border-white/15 lg:pl-8 text-xs sm:text-sm">
                <div>
                  <strong className="font-display text-xl text-white block">{companyName}</strong>
                  <span className="text-[#c6a87b]">{slogan}</span>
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

            <div className="p-4 rounded-xl bg-white border border-[#c6a87b]/35 flex items-start gap-3 text-xs text-[#143f2c]/85">
              <ShieldCheck className="w-4 h-4 text-[#143f2c] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong className="text-[#143f2c]">Important Policy Notice:</strong>{' '}
                Package purchases and normal product orders are subject to the company&apos;s No Refund and No Return policy, subject to applicable legal requirements. Business results depend on individual trade decisions and market conditions; no income or return is guaranteed.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* QUIET LUXURY FOOTER */}
      <footer className="bg-[#143f2c] text-[#efebe0]/80 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 text-xs">
          <div className="space-y-1">
            <strong className="font-display text-lg text-white block">{companyName}</strong>
            <span>{slogan} · India · Indian Rupees (INR ₹) · Indian GST</span>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <button type="button" onClick={() => jumpToCollection('men', 'all')} className="hover:text-white transition-colors cursor-pointer">
              Men’s
            </button>
            <button type="button" onClick={() => jumpToCollection('women', 'all')} className="hover:text-white transition-colors cursor-pointer">
              Women’s
            </button>
            <button type="button" onClick={() => scrollToSection('about')} className="hover:text-white transition-colors cursor-pointer">
              About
            </button>
            <button type="button" onClick={() => scrollToSection('faq')} className="hover:text-white transition-colors cursor-pointer">
              FAQ &amp; Policies
            </button>
            <button type="button" onClick={onOpenCustomerLogin} className="text-[#c6a87b] hover:text-white font-semibold transition-colors cursor-pointer">
              Customer Login
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
