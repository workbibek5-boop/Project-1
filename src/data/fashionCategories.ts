/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Authoritative Active Catalogue Taxonomy
 * Exactly 2 active collections: Men’s Collection (8) and Women’s Collection (7).
 */

export interface FashionCategoryItem {
  department: FashionDepartment;
  category: string;
  code: string;
  description: string;
  defaultUnit: 'pcs' | 'packs' | 'cartons' | 'metres' | 'rolls';
  commonFabrics: string[];
  imageUrl?: string;
}

export const FASHION_DEPARTMENTS = [
  'Men’s Collection',
  'Women’s Collection',
] as const;

export type FashionDepartment = (typeof FASHION_DEPARTMENTS)[number];

export const FASHION_HIERARCHY: Record<FashionDepartment, string[]> = {
  'Men’s Collection': [
    'Men’s Formal Suits',
    'Men’s Blazers',
    'Men’s Jeans',
    'Men’s Formal Shirts',
    'Men’s Formal Trousers',
    'Men’s Casual Shirts',
    'Men’s T-Shirts',
    'Men’s Down Jackets',
  ],
  'Women’s Collection': [
    'Women’s Sarees',
    'Women’s Kurta Sets',
    'Women’s Suits',
    'Women’s Lehengas',
    'Women’s Shirts',
    'Women’s Jeans',
    'Women’s Trousers',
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
  'Wedding & Reception',
  'Bridal & Trousseau',
  'Festive & Ceremonial',
  'Smart Casual & Travel',
  'Winter Outerwear',
  'Everyday Luxury',
];

export const ALL_FASHION_CATEGORIES: FashionCategoryItem[] = [
  // MEN’S COLLECTION (8)
  {
    department: 'Men’s Collection',
    category: 'Men’s Formal Suits',
    code: 'M-SUT-FRM',
    description: 'Tailored two-piece and three-piece executive wool suits.',
    defaultUnit: 'pcs',
    commonFabrics: ['Italian Merino Wool Blend', 'Terry Rayon Suiting'],
    imageUrl: '/images/catalogue/eleva_model_hero.jpg',
  },
  {
    department: 'Men’s Collection',
    category: 'Men’s Blazers',
    code: 'M-BLZ',
    description: 'Structured single-breasted wool and linen blazers.',
    defaultUnit: 'pcs',
    commonFabrics: ['Italian Merino Wool Blend', 'European Flax Linen'],
    imageUrl: '/images/catalogue/eleva_model_couple.jpg',
  },
  {
    department: 'Men’s Collection',
    category: 'Men’s Jeans',
    code: 'M-JNS',
    description: 'Ring-spun stretch indigo and jet-black denim jeans.',
    defaultUnit: 'pcs',
    commonFabrics: ['Ring-Spun Stretch Denim 13.5oz'],
    imageUrl: '/images/catalogue/mens_down_jacket.jpg',
  },
  {
    department: 'Men’s Collection',
    category: 'Men’s Formal Shirts',
    code: 'M-SHT-FRM',
    description: 'Wrinkle-resistant Giza cotton spread-collar formal shirts.',
    defaultUnit: 'pcs',
    commonFabrics: ['100% Giza Combed Cotton', 'European Flax Linen'],
    imageUrl: '/images/catalogue/eleva_model_mens_formal.jpg',
  },
  {
    department: 'Men’s Collection',
    category: 'Men’s Formal Trousers',
    code: 'M-TRS-FRM',
    description: 'Flat-front and pleated tailored office trousers.',
    defaultUnit: 'pcs',
    commonFabrics: ['Terry Rayon Suiting', 'Italian Merino Wool Blend'],
    imageUrl: '/images/catalogue/eleva_model_mens_formal.jpg',
  },
  {
    department: 'Men’s Collection',
    category: 'Men’s Casual Shirts',
    code: 'M-SHT-CSL',
    description: 'Garment-washed Oxford and linen weekend casual shirts.',
    defaultUnit: 'pcs',
    commonFabrics: ['Cambric Cotton 60s', 'European Flax Linen'],
    imageUrl: '/images/catalogue/eleva_showroom.jpg',
  },
  {
    department: 'Men’s Collection',
    category: 'Men’s T-Shirts',
    code: 'M-TEE',
    description: 'Combed piqué polos and heavyweight crewneck t-shirts.',
    defaultUnit: 'pcs',
    commonFabrics: ['100% Giza Combed Cotton'],
    imageUrl: '/images/catalogue/mens_down_jacket.jpg',
  },
  {
    department: 'Men’s Collection',
    category: 'Men’s Down Jackets',
    code: 'M-JKT-DWN',
    description: 'Insulated matte-shell quilted winter down jackets.',
    defaultUnit: 'pcs',
    commonFabrics: ['Water-Repellent Matte Nylon Down'],
    imageUrl: '/images/catalogue/mens_down_jacket.jpg',
  },

  // WOMEN’S COLLECTION (7)
  {
    department: 'Women’s Collection',
    category: 'Women’s Sarees',
    code: 'W-SAR',
    description: 'Banarasi Katan silk, zari brocade, and festive drape sarees.',
    defaultUnit: 'pcs',
    commonFabrics: ['Pure Banarasi Katan Silk', 'Pure Mulberry Silk'],
    imageUrl: '/images/catalogue/eleva_model_womens_festive.jpg',
  },
  {
    department: 'Women’s Collection',
    category: 'Women’s Kurta Sets',
    code: 'W-KRT-SET',
    description: 'Embroidered Chanderi kurta sets with trousers and dupatta.',
    defaultUnit: 'pcs',
    commonFabrics: ['Chanderi Silk Cotton', 'Cambric Cotton 60s'],
    imageUrl: '/images/catalogue/eleva_model_womens_smart.jpg',
  },
  {
    department: 'Women’s Collection',
    category: 'Women’s Suits',
    code: 'W-SUT',
    description: 'Tailored ethnic salwar suits and contemporary formal suits.',
    defaultUnit: 'pcs',
    commonFabrics: ['Pure Organza & Chiffon', 'Chanderi Silk Cotton'],
    imageUrl: '/images/catalogue/eleva_ethnic.jpg',
  },
  {
    department: 'Women’s Collection',
    category: 'Women’s Lehengas',
    code: 'W-LHG',
    description: 'Bridal and celebratory hand-embroidered silk & velvet lehengas.',
    defaultUnit: 'pcs',
    commonFabrics: ['Micro Velvet 9000', 'Pure Mulberry Silk'],
    imageUrl: '/images/catalogue/eleva_model_womens_festive.jpg',
  },
  {
    department: 'Women’s Collection',
    category: 'Women’s Shirts',
    code: 'W-SHT',
    description: 'Refined satin, linen, and cotton tailored women’s shirts.',
    defaultUnit: 'pcs',
    commonFabrics: ['100% Giza Combed Cotton', 'European Flax Linen'],
    imageUrl: '/images/catalogue/eleva_model_womens_smart.jpg',
  },
  {
    department: 'Women’s Collection',
    category: 'Women’s Jeans',
    code: 'W-JNS',
    description: 'High-rise comfort-stretch indigo and black denim jeans.',
    defaultUnit: 'pcs',
    commonFabrics: ['Ring-Spun Stretch Denim 13.5oz'],
    imageUrl: '/images/catalogue/eleva_mill.jpg',
  },
  {
    department: 'Women’s Collection',
    category: 'Women’s Trousers',
    code: 'W-TRS',
    description: 'Wide-leg and straight-fit tailored formal women’s trousers.',
    defaultUnit: 'pcs',
    commonFabrics: ['Terry Rayon Suiting', 'European Flax Linen'],
    imageUrl: '/images/catalogue/eleva_model_womens_smart.jpg',
  },
];
