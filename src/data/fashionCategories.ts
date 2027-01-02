/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Authoritative Active Catalogue Taxonomy (15 Categories)
 * Men's Collection (7): Formal (4) + Casual (3)
 * Women's Collection (8): Formal (4) + Casual & Ethnic (4)
 *
 * Every category maps to its own unique studio fashion image under /images/catalogue/.
 * Zero invented prices, SKUs, stock, or inventory.
 */

export interface FashionCategoryItem {
  department: FashionDepartment;
  section: FashionSection;
  subGroup?: 'Casual' | 'Ethnic';
  category: string;
  code: string;
  description: string;
  defaultUnit: 'pcs' | 'packs' | 'cartons' | 'metres' | 'rolls';
  commonFabrics: string[];
  imageUrl: string;
  alt: string;
  objectPosition?: string;
}

export const FASHION_DEPARTMENTS = [
  'Men’s Collection',
  'Women’s Collection',
] as const;

export type FashionDepartment = (typeof FASHION_DEPARTMENTS)[number];

export type FashionSection = 'Formal' | 'Casual' | 'Casual & Ethnic';

export const FASHION_SECTIONS_BY_DEPT: Record<FashionDepartment, FashionSection[]> = {
  'Men’s Collection': ['Formal', 'Casual'],
  'Women’s Collection': ['Formal', 'Casual & Ethnic'],
};

export const FASHION_HIERARCHY: Record<FashionDepartment, string[]> = {
  'Men’s Collection': [
    'Three-Piece Formal Suit',
    'Formal Shirt',
    'Formal Pant/Trouser',
    'Formal Blazer',
    'Casual Jeans',
    'Casual T-Shirt',
    'Puffer Jacket',
  ],
  'Women’s Collection': [
    'Three-Piece Formal Suit',
    'Formal Shirt',
    'Formal Pant/Trouser',
    'Formal Blazer',
    'Casual Saree',
    'Kurta Set / Kurti Set',
    'Casual T-Shirt',
    'Lehenga',
  ],
};

export const COMMON_FABRICS = [
  'Italian Merino Wool Blend',
  '100% Giza Combed Cotton',
  'Pure Banarasi Katan Silk',
  'Chanderi Silk Cotton',
  'Pure Mulberry Silk',
  'European Flax Linen',
  'Ring-Spun Stretch Denim 13.5oz',
  'Terry Rayon Suiting',
  'Cambric Cotton 60s',
  'Micro Velvet 9000',
  'Pure Organza & Chiffon',
  'Water-Repellent Matte Nylon Down',
];

export const FASHION_OCCASIONS = [
  'Executive & Office Formal',
  'Casual & Everyday',
  'Festive & Ethnic',
  'Wedding & Bridal',
  'Winter Outerwear',
];

export const ALL_FASHION_CATEGORIES: FashionCategoryItem[] = [
  // =========================================================================
  // MEN’S COLLECTION (7)
  // =========================================================================
  // FORMAL (4)
  {
    department: 'Men’s Collection',
    section: 'Formal',
    category: 'Three-Piece Formal Suit',
    code: 'M-FRM-3PS',
    description: 'Tailored three-piece formal suit with matching jacket, buttoned waistcoat vest, and trousers.',
    defaultUnit: 'pcs',
    commonFabrics: ['Italian Merino Wool Blend', 'Terry Rayon Suiting'],
    imageUrl: '/images/catalogue/mens_three_piece_suit.jpg',
    alt: 'Adult male model wearing charcoal three-piece formal suit with visible buttoned waistcoat vest',
    objectPosition: 'object-[50%_15%]',
  },
  {
    department: 'Men’s Collection',
    section: 'Formal',
    category: 'Formal Shirt',
    code: 'M-FRM-SHT',
    description: 'Crisp spread-collar formal shirts crafted for daily business wear.',
    defaultUnit: 'pcs',
    commonFabrics: ['100% Giza Combed Cotton', 'European Flax Linen'],
    imageUrl: '/images/catalogue/eleva_model_mens_formal.jpg',
    alt: 'Adult male model wearing sky-blue formal dress shirt',
    objectPosition: 'object-[50%_15%]',
  },
  {
    department: 'Men’s Collection',
    section: 'Formal',
    category: 'Formal Pant/Trouser',
    code: 'M-FRM-TRS',
    description: 'Flat-front tailored formal trousers with crisp crease finish.',
    defaultUnit: 'pcs',
    commonFabrics: ['Terry Rayon Suiting', 'Italian Merino Wool Blend'],
    imageUrl: '/images/catalogue/mens_formal_trouser.jpg',
    alt: 'Adult male model wearing charcoal-grey flat-front formal trousers',
    objectPosition: 'object-[50%_58%]',
  },
  {
    department: 'Men’s Collection',
    section: 'Formal',
    category: 'Formal Blazer',
    code: 'M-FRM-BLZ',
    description: 'Structured single-breasted formal blazers for smart tailoring.',
    defaultUnit: 'pcs',
    commonFabrics: ['Italian Merino Wool Blend', 'European Flax Linen'],
    imageUrl: '/images/catalogue/mens_blazer_shirt.jpg',
    alt: 'Adult male model wearing deep forest-green tailored formal blazer',
    objectPosition: 'object-[50%_18%]',
  },
  // CASUAL (3)
  {
    department: 'Men’s Collection',
    section: 'Casual',
    subGroup: 'Casual',
    category: 'Casual Jeans',
    code: 'M-CSL-JNS',
    description: 'Slim-straight comfort-stretch indigo denim jeans for everyday wear.',
    defaultUnit: 'pcs',
    commonFabrics: ['Ring-Spun Stretch Denim 13.5oz'],
    imageUrl: '/images/catalogue/mens_casual_jeans.jpg',
    alt: 'Adult male model wearing dark raw-indigo slim-straight casual jeans',
    objectPosition: 'object-[50%_62%]',
  },
  {
    department: 'Men’s Collection',
    section: 'Casual',
    subGroup: 'Casual',
    category: 'Casual T-Shirt',
    code: 'M-CSL-TEE',
    description: 'Heavyweight combed-cotton crewneck casual t-shirts.',
    defaultUnit: 'pcs',
    commonFabrics: ['100% Giza Combed Cotton'],
    imageUrl: '/images/catalogue/mens_casual_tshirt.jpg',
    alt: 'Adult male model wearing deep forest-sage cotton crewneck casual t-shirt',
    objectPosition: 'object-[50%_18%]',
  },
  {
    department: 'Men’s Collection',
    section: 'Casual',
    subGroup: 'Casual',
    category: 'Puffer Jacket',
    code: 'M-CSL-PFR',
    description: 'Quilted matte-shell insulated winter puffer jackets.',
    defaultUnit: 'pcs',
    commonFabrics: ['Water-Repellent Matte Nylon Down'],
    imageUrl: '/images/catalogue/mens_down_jacket.jpg',
    alt: 'Adult male model wearing matte charcoal quilted puffer jacket',
    objectPosition: 'object-[50%_18%]',
  },

  // =========================================================================
  // WOMEN’S COLLECTION (8)
  // =========================================================================
  // FORMAL (4)
  {
    department: 'Women’s Collection',
    section: 'Formal',
    category: 'Three-Piece Formal Suit',
    code: 'W-FRM-3PS',
    description: 'Structured blazer, fitted waistcoat vest, and tailored formal trousers.',
    defaultUnit: 'pcs',
    commonFabrics: ['Italian Merino Wool Blend', 'Terry Rayon Suiting'],
    imageUrl: '/images/catalogue/womens_three_piece_suit.jpg',
    alt: 'Adult female model wearing charcoal-navy three-piece formal suit with waistcoat',
    objectPosition: 'object-[50%_16%]',
  },
  {
    department: 'Women’s Collection',
    section: 'Formal',
    category: 'Formal Shirt',
    code: 'W-FRM-SHT',
    description: 'Tailored cotton and satin formal button-down women’s shirts.',
    defaultUnit: 'pcs',
    commonFabrics: ['100% Giza Combed Cotton', 'European Flax Linen'],
    imageUrl: '/images/catalogue/eleva_model_couple.jpg',
    alt: 'Adult female model wearing crisp ivory tailored formal shirt',
    objectPosition: 'object-[76%_18%]',
  },
  {
    department: 'Women’s Collection',
    section: 'Formal',
    category: 'Formal Pant/Trouser',
    code: 'W-FRM-TRS',
    description: 'Wide-leg and straight-fit tailored formal women’s trousers.',
    defaultUnit: 'pcs',
    commonFabrics: ['Terry Rayon Suiting', 'European Flax Linen'],
    imageUrl: '/images/catalogue/eleva_model_womens_smart.jpg',
    alt: 'Adult female model wearing deep olive wide-leg tailored formal trousers',
    objectPosition: 'object-[28%_72%]',
  },
  {
    department: 'Women’s Collection',
    section: 'Formal',
    category: 'Formal Blazer',
    code: 'W-FRM-BLZ',
    description: 'Sharply tailored single-breasted women’s formal blazers.',
    defaultUnit: 'pcs',
    commonFabrics: ['Italian Merino Wool Blend', 'European Flax Linen'],
    imageUrl: '/images/catalogue/womens_formal_blazer.jpg',
    alt: 'Adult female model wearing deep forest-green tailored formal blazer',
    objectPosition: 'object-[50%_18%]',
  },
  // CASUAL & ETHNIC (4)
  {
    department: 'Women’s Collection',
    section: 'Casual & Ethnic',
    subGroup: 'Casual',
    category: 'Casual Saree',
    code: 'W-ETH-SAR',
    description: 'Graceful everyday and drape sarees with coordinated blouse fabric.',
    defaultUnit: 'pcs',
    commonFabrics: ['Pure Banarasi Katan Silk', 'Pure Mulberry Silk', 'Cambric Cotton 60s'],
    imageUrl: '/images/catalogue/womens_banarasi_saree.jpg',
    alt: 'Adult female model wearing emerald green woven saree with gold border',
    objectPosition: 'object-[36%_16%]',
  },
  {
    department: 'Women’s Collection',
    section: 'Casual & Ethnic',
    subGroup: 'Ethnic',
    category: 'Kurta Set / Kurti Set',
    code: 'W-ETH-KRT',
    description: 'Embroidered kurta/kurti sets paired with matching trousers and dupatta.',
    defaultUnit: 'pcs',
    commonFabrics: ['Chanderi Silk Cotton', 'Cambric Cotton 60s'],
    imageUrl: '/images/catalogue/womens_kurta_suit.jpg',
    alt: 'Adult female model wearing ivory embroidered kurta set with dupatta',
    objectPosition: 'object-[50%_15%]',
  },
  {
    department: 'Women’s Collection',
    section: 'Casual & Ethnic',
    subGroup: 'Casual',
    category: 'Casual T-Shirt',
    code: 'W-CSL-TEE',
    description: 'Minimalist combed-cotton crewneck casual t-shirts with relaxed drape.',
    defaultUnit: 'pcs',
    commonFabrics: ['100% Giza Combed Cotton'],
    imageUrl: '/images/catalogue/womens_casual_tshirt.jpg',
    alt: 'Adult female model wearing warm sage-cream cotton casual t-shirt',
    objectPosition: 'object-[50%_18%]',
  },
  {
    department: 'Women’s Collection',
    section: 'Casual & Ethnic',
    subGroup: 'Ethnic',
    category: 'Lehenga',
    code: 'W-ETH-LHG',
    description: 'Hand-embroidered bridal and festive lehenga sets.',
    defaultUnit: 'pcs',
    commonFabrics: ['Micro Velvet 9000', 'Pure Mulberry Silk'],
    imageUrl: '/images/catalogue/womens_bridal_lehenga.jpg',
    alt: 'Adult female model wearing deep forest emerald embroidered lehenga',
    objectPosition: 'object-[48%_14%]',
  },
];

/**
 * IDs of legacy pre-seeded dummy products removed from the active catalogue.
 * Never deleted if referenced by historical sales/orders (deactivated instead).
 */
export const OBSOLETE_SEED_PRODUCT_IDS: readonly string[] = [
  'prod-m-formal-suit-01',
  'prod-m-blazer-01',
  'prod-m-jeans-01',
  'prod-m-formal-shirt-01',
  'prod-m-formal-trouser-01',
  'prod-m-casual-shirt-01',
  'prod-m-tshirt-01',
  'prod-m-down-jacket-01',
  'prod-w-saree-01',
  'prod-w-kurta-set-01',
  'prod-w-suit-01',
  'prod-w-lehenga-01',
  'prod-w-shirt-01',
  'prod-w-jeans-01',
  'prod-w-trousers-01',
];

export const OBSOLETE_CATEGORY_CODES: readonly string[] = [
  'M-SUT-FRM',
  'M-BLZ',
  'M-JNS',
  'M-SHT-FRM',
  'M-TRS-FRM',
  'M-SHT-CSL',
  'M-TEE',
  'M-JKT-DWN',
  'W-SAR',
  'W-KRT-SET',
  'W-SUT',
  'W-LHG',
  'W-SHT',
  'W-JNS',
  'W-TRS',
];
