/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT. LTD. — Authoritative 15-Product Active Catalogue Seed
 *
 * Contains the exact 15 approved Men's and Women's garments mapped to their
 * existing studio images under /images/catalogue/ and the 15 approved categories.
 *
 * Zero invented commercial values: selling prices, GST %, sizes, colours, and
 * verified stock quantities start blank/0 for Admin configuration before sale.
 */

import { ClothingProduct } from '../db/indexedDb';

export { OBSOLETE_SEED_PRODUCT_IDS } from './fashionCategories';

const SEED_TIMESTAMP = '2026-12-31T00:00:00.000Z';

function buildProduct(spec: {
  id: string;
  sku: string;
  name: string;
  department: 'Men’s Collection' | 'Women’s Collection';
  category: string;
  productType: 'Formal' | 'Casual' | 'Ethnic';
  description: string;
  imageUrl: string;
  collectionOccasion: string;
  isFeatured?: boolean;
}): ClothingProduct {
  return {
    id: spec.id,
    sku: spec.sku,
    name: spec.name,
    department: spec.department,
    category: spec.category,
    productType: spec.productType,
    description: spec.description,
    brand: 'ELEVA TEXTILE PVT. LTD.',
    supplier: '',
    manufacturer: 'ELEVA Textile Pvt. Ltd.',
    unit: 'pcs',
    packSizePieces: 1,
    purchaseCost: 0,
    sellingPrice: 0,
    categoryPrices: { cat1: 0, cat2: 0, cat3: 0 },
    gstRate: undefined,
    variants: [],
    totalStock: 0,
    fabric: '',
    designStyleCode: spec.sku,
    collectionOccasion: spec.collectionOccasion,
    imageUrl: spec.imageUrl,
    authorizedCategories: ['C', 'B', 'F'],
    isActive: true,
    isFeatured: Boolean(spec.isFeatured),
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  };
}

export const INITIAL_CLOTHING_PRODUCTS: ClothingProduct[] = [
  // A. MEN'S FORMAL COLLECTION (4)
  buildProduct({
    id: 'eleva-m-frm-3ps',
    sku: 'ELV-M-FRM-3PS',
    name: 'Three-Piece Formal Suit',
    department: 'Men’s Collection',
    category: 'Three-Piece Formal Suit',
    productType: 'Formal',
    description: 'Tailored men’s three-piece formal suit with matching jacket, buttoned waistcoat vest, and trousers.',
    imageUrl: '/images/catalogue/mens_three_piece_suit.jpg',
    collectionOccasion: 'Men’s Formal',
    isFeatured: true,
  }),
  buildProduct({
    id: 'eleva-m-frm-sht',
    sku: 'ELV-M-FRM-SHT',
    name: 'Formal Shirt',
    department: 'Men’s Collection',
    category: 'Formal Shirt',
    productType: 'Formal',
    description: 'Crisp spread-collar men’s formal shirt tailored for executive and daily office wear.',
    imageUrl: '/images/catalogue/eleva_model_mens_formal.jpg',
    collectionOccasion: 'Men’s Formal',
  }),
  buildProduct({
    id: 'eleva-m-frm-trs',
    sku: 'ELV-M-FRM-TRS',
    name: 'Formal Pant / Trouser',
    department: 'Men’s Collection',
    category: 'Formal Pant/Trouser',
    productType: 'Formal',
    description: 'Flat-front tailored men’s formal pant/trouser with a clean pressed crease.',
    imageUrl: '/images/catalogue/mens_formal_trouser.jpg',
    collectionOccasion: 'Men’s Formal',
  }),
  buildProduct({
    id: 'eleva-m-frm-blz',
    sku: 'ELV-M-FRM-BLZ',
    name: 'Formal Blazer',
    department: 'Men’s Collection',
    category: 'Formal Blazer',
    productType: 'Formal',
    description: 'Structured single-breasted men’s formal blazer designed for refined smart tailoring.',
    imageUrl: '/images/catalogue/mens_blazer_shirt.jpg',
    collectionOccasion: 'Men’s Formal',
    isFeatured: true,
  }),

  // B. MEN'S CASUAL COLLECTION (3)
  buildProduct({
    id: 'eleva-m-csl-jns',
    sku: 'ELV-M-CSL-JNS',
    name: 'Casual Jeans',
    department: 'Men’s Collection',
    category: 'Casual Jeans',
    productType: 'Casual',
    description: 'Slim-straight comfort-stretch men’s casual denim jeans built for everyday wear.',
    imageUrl: '/images/catalogue/mens_casual_jeans.jpg',
    collectionOccasion: 'Men’s Casual',
  }),
  buildProduct({
    id: 'eleva-m-csl-tee',
    sku: 'ELV-M-CSL-TEE',
    name: 'Casual T-Shirt',
    department: 'Men’s Collection',
    category: 'Casual T-Shirt',
    productType: 'Casual',
    description: 'Heavyweight combed-cotton crewneck men’s casual t-shirt with relaxed comfort.',
    imageUrl: '/images/catalogue/mens_casual_tshirt.jpg',
    collectionOccasion: 'Men’s Casual',
  }),
  buildProduct({
    id: 'eleva-m-csl-pfr',
    sku: 'ELV-M-CSL-PFR',
    name: 'Puffer Jacket',
    department: 'Men’s Collection',
    category: 'Puffer Jacket',
    productType: 'Casual',
    description: 'Quilted matte-shell insulated men’s winter puffer jacket for casual outerwear.',
    imageUrl: '/images/catalogue/mens_down_jacket.jpg',
    collectionOccasion: 'Men’s Casual',
  }),

  // C. WOMEN'S FORMAL COLLECTION (4)
  buildProduct({
    id: 'eleva-w-frm-3ps',
    sku: 'ELV-W-FRM-3PS',
    name: 'Three-Piece Formal Suit',
    department: 'Women’s Collection',
    category: 'Three-Piece Formal Suit',
    productType: 'Formal',
    description: 'Structured women’s three-piece formal suit with blazer, fitted waistcoat vest, and tailored trousers.',
    imageUrl: '/images/catalogue/womens_three_piece_suit.jpg',
    collectionOccasion: 'Women’s Formal',
    isFeatured: true,
  }),
  buildProduct({
    id: 'eleva-w-frm-sht',
    sku: 'ELV-W-FRM-SHT',
    name: 'Formal Shirt',
    department: 'Women’s Collection',
    category: 'Formal Shirt',
    productType: 'Formal',
    description: 'Tailored women’s formal button-down shirt crafted for crisp office styling.',
    imageUrl: '/images/catalogue/eleva_model_couple.jpg',
    collectionOccasion: 'Women’s Formal',
  }),
  buildProduct({
    id: 'eleva-w-frm-trs',
    sku: 'ELV-W-FRM-TRS',
    name: 'Formal Pant / Trouser',
    department: 'Women’s Collection',
    category: 'Formal Pant/Trouser',
    productType: 'Formal',
    description: 'Tailored wide-leg and straight-fit women’s formal pant/trouser.',
    imageUrl: '/images/catalogue/eleva_model_womens_smart.jpg',
    collectionOccasion: 'Women’s Formal',
  }),
  buildProduct({
    id: 'eleva-w-frm-blz',
    sku: 'ELV-W-FRM-BLZ',
    name: 'Formal Blazer',
    department: 'Women’s Collection',
    category: 'Formal Blazer',
    productType: 'Formal',
    description: 'Sharply tailored single-breasted women’s formal blazer.',
    imageUrl: '/images/catalogue/womens_formal_blazer.jpg',
    collectionOccasion: 'Women’s Formal',
  }),

  // D. WOMEN'S CASUAL & ETHNIC COLLECTION (4)
  buildProduct({
    id: 'eleva-w-csl-sar',
    sku: 'ELV-W-CSL-SAR',
    name: 'Casual Saree',
    department: 'Women’s Collection',
    category: 'Casual Saree',
    productType: 'Casual',
    description: 'Graceful everyday casual saree designed with coordinated blouse fabric.',
    imageUrl: '/images/catalogue/womens_banarasi_saree.jpg',
    collectionOccasion: 'Women’s Casual',
  }),
  buildProduct({
    id: 'eleva-w-eth-krt',
    sku: 'ELV-W-ETH-KRT',
    name: 'Kurta Set / Kurti Set',
    department: 'Women’s Collection',
    category: 'Kurta Set / Kurti Set',
    productType: 'Ethnic',
    description: 'Embroidered women’s kurta set / kurti set paired with matching trousers and dupatta.',
    imageUrl: '/images/catalogue/womens_kurta_suit.jpg',
    collectionOccasion: 'Women’s Ethnic',
  }),
  buildProduct({
    id: 'eleva-w-csl-tee',
    sku: 'ELV-W-CSL-TEE',
    name: 'Casual T-Shirt',
    department: 'Women’s Collection',
    category: 'Casual T-Shirt',
    productType: 'Casual',
    description: 'Minimalist combed-cotton women’s crewneck casual t-shirt with relaxed drape.',
    imageUrl: '/images/catalogue/womens_casual_tshirt.jpg',
    collectionOccasion: 'Women’s Casual',
  }),
  buildProduct({
    id: 'eleva-w-eth-lhg',
    sku: 'ELV-W-ETH-LHG',
    name: 'Lehenga',
    department: 'Women’s Collection',
    category: 'Lehenga',
    productType: 'Ethnic',
    description: 'Hand-embroidered festive and bridal women’s lehenga set.',
    imageUrl: '/images/catalogue/womens_bridal_lehenga.jpg',
    collectionOccasion: 'Women’s Ethnic',
    isFeatured: true,
  }),
];
