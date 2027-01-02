/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT. LTD. — Admin Training Center
 *
 * Comprehensive 22-module operational training covering all approved
 * business rules, package limits, matrix & GPG calculations, security
 * procedures, honest feature status badges, progress tracking, and an
 * Admin Knowledge Assessment quiz.
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  GraduationCap,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { safeStorage } from '../../utils/safeStorage';

type DifficultyLevel = 'Beginner' | 'Intermediate' | 'Advanced';
type LessonStatus = 'ACTIVE' | 'OWNER ONLY' | 'DISABLED' | 'LOCAL MODE';

interface TrainingLesson {
  id: string;
  number: number;
  title: string;
  category: string;
  level: DifficultyLevel;
  status: LessonStatus;
  statusNote?: string;
  purpose: string;
  whereToFind: string;
  requiredPermission: string;
  howToOpen: string;
  displayedInfo: string;
  editableFields: string;
  whatToEnter: string;
  buttonToClick: string;
  howToSave: string;
  afterSaving: string;
  howToVerify: string;
  commonMistakes: string;
  importantWarnings: string;
  steps: string[];
  practicalExample: string;
}

const STORAGE_KEY = 'eleva_admin_training_completed';

const TRAINING_LESSONS: TrainingLesson[] = [
  {
    id: 'admin-login-dashboard',
    number: 1,
    title: 'Admin Login & Dashboard',
    category: 'Core Operations',
    level: 'Beginner',
    status: 'ACTIVE',
    purpose: 'Securely authenticate as an authorized Admin and review real-time business KPIs, pending member approvals, pending orders, and low-stock alerts.',
    whereToFind: 'Admin Portal entry route → Dashboard tab (first icon in the top navigation bar).',
    requiredPermission: 'Valid Admin User ID + Password session.',
    howToOpen: 'Open the Admin Login screen, manually enter your User ID and Password, click Sign In, and land on Dashboard.',
    displayedInfo: 'Pending Customer counts, Pending Order counts, Low Stock alert badges, revenue totals, and quick navigation cards.',
    editableFields: 'User ID and Password fields on login (autofill disabled to enforce clean manual entry).',
    whatToEnter: 'Your assigned ELEVA Admin User ID and active password. Never leave shared browser sessions signed in.',
    buttonToClick: 'Sign In → then navigate via Dashboard shortcut cards or the top Admin Navigation bar.',
    howToSave: 'Session authentication persists automatically via secure HTTP-only cookie until logout or expiry.',
    afterSaving: 'All protected Admin modules load live data and display attention badges for pending actions.',
    howToVerify: 'Confirm your Admin header displays "Admin Operations · India (INR & GST)" and live badge counts load without login prompts.',
    commonMistakes: 'Leaving sensitive password fields saved in shared browser managers or attempting to use an expired session.',
    importantWarnings: 'Never share ELEVA-OWNER credentials. Always click Sign Out when finishing work on a shared device.',
    steps: [
      'Navigate to the Admin Login portal and verify both User ID and Password start empty.',
      'Manually enter your assigned Admin credentials (do not rely on browser autofill).',
      'Review the Dashboard attention badges: pending customers, pending orders, and low-stock SKUs.',
      'Use the top navigation bar to jump directly to the module requiring action.',
    ],
    practicalExample: 'If the Customers & User IDs tab displays a gold badge "3", three new member registrations are awaiting verification before they receive purchase limits.',
  },
  {
    id: 'member-registration-approval',
    number: 2,
    title: 'Member Registration & Approval',
    category: 'Members',
    level: 'Beginner',
    status: 'ACTIVE',
    purpose: 'Review newly registered wholesale customers/members, confirm their Sponsor ID and assigned package (C / B / F), and activate their accounts.',
    whereToFind: 'Admin Portal → Customers & User IDs → Directory sub-tab.',
    requiredPermission: 'Admin (Member Approval permission).',
    howToOpen: 'Click "Customers & User IDs" in the main Admin navigation bar; stay on the Directory tab.',
    displayedInfo: 'Customer name, business name, serial User ID, phone, Sponsor ID, selected package (C/B/F), payment status, and account status.',
    editableFields: 'Approval status, package assignment, sponsor link (pre-lock), and verification notes.',
    whatToEnter: 'Verify business/KYC details, exact Sponsor User ID, and confirm whether package payment (base + applicable GST) is verified.',
    buttonToClick: 'Approve / Activate Member or Hold / Reject with reason.',
    howToSave: 'Click Save / Confirm Approval and wait for the confirmation notice.',
    afterSaving: 'The member receives an active login, initial package purchase limit, and eligibility for ordering.',
    howToVerify: 'Search the member’s User ID in Directory and confirm status shows Active and Sponsor/Package match.',
    commonMistakes: 'Approving a member before verifying payment or linking the wrong Sponsor ID.',
    importantWarnings: 'Changing Sponsor IDs or approving unverified payments affects Direct Income calculations and audit trails.',
    steps: [
      'Open Customers & User IDs and filter by Pending status.',
      'Cross-check payment receipt amount against the package invoice total (C: ₹1,13,120 · B: ₹39,200 · F: ₹7,000).',
      'Confirm the referring Sponsor User ID is accurate.',
      'Approve the account and verify the member appears under Active with the right purchase limit.',
    ],
    practicalExample: 'A new Count (C) member paying ₹1,13,120 (₹1,01,000 base + ₹12,120 GST) gets an active Purchase Limit of ₹1,01,000 — GST never inflates the limit.',
  },
  {
    id: 'member-profile-management',
    number: 3,
    title: 'Member Profile Management',
    category: 'Members',
    level: 'Beginner',
    status: 'ACTIVE',
    purpose: 'Update contact details, business address, GSTIN, reactivation requests, and status while keeping User IDs and historical ledgers immutable.',
    whereToFind: 'Admin Portal → Customers & User IDs → Directory / Member Logins.',
    requiredPermission: 'Admin (Member Edit permission).',
    howToOpen: 'Search and click any member row inside Customers & User IDs to open their profile drawer.',
    displayedInfo: 'User ID, package rank, customer category, Sponsor link, contact info, Used/Reserved/Available balances, and reactivation history.',
    editableFields: 'Contact phone, email, business address, GSTIN, reactivation status, and profile notes.',
    whatToEnter: 'Accurate updated contact/GST details backed by member verification.',
    buttonToClick: 'Edit Profile → Save Changes (or Process Reactivation Request).',
    howToSave: 'Click Save Changes inside the profile editor and confirm the success banner.',
    afterSaving: 'Updated profile details appear immediately across POS billing, invoices, and the Member Dashboard.',
    howToVerify: 'Refresh the profile view and confirm updated values persist while past orders remain unchanged.',
    commonMistakes: 'Attempting to change a member’s historical serial ID or deleting an account that has placed orders.',
    importantWarnings: 'Deactivate or archive members instead of deleting records; historical invoices and ledgers must remain intact.',
    steps: [
      'Open Customers & User IDs and locate the member by name, phone, or User ID.',
      'Click Edit Profile to update contact details or review a reactivation request.',
      'Save changes and verify historical orders and ledger entries remain untouched.',
    ],
    practicalExample: 'If an inactive member submits a reactivation request, review their reason in the profile panel before flipping status back to Active.',
  },
  {
    id: 'package-management',
    number: 4,
    title: 'Package Management',
    category: 'Packages & Limits',
    level: 'Intermediate',
    status: 'ACTIVE',
    purpose: 'Manage the three official ELEVA packages (C / Count, B / Baron, F / Franchise) and their GST-separated pricing rules.',
    whereToFind: 'Admin Portal → Packages & Limits.',
    requiredPermission: 'Owner / Authorized Admin.',
    howToOpen: 'Click "Packages & Limits" in the main Admin navigation bar.',
    displayedInfo: 'Approved package codes, base Purchase Limit (ex-GST), GST %, Invoice Total, commission eligibility, and version history.',
    editableFields: 'Controlled package rule parameters (only with Owner approval and effective dates).',
    whatToEnter: 'Official figures only: C = ₹1,01,000 + 12% GST (₹1,13,120); B = ₹35,000 + 12% GST (₹39,200); F = ₹7,000 + 0% GST (₹7,000).',
    buttonToClick: 'Review Rules / Edit Rule Version (when authorized).',
    howToSave: 'Confirm effective date and save as a new rule version — never overwrite past versions silently.',
    afterSaving: 'New package defaults apply to future allocations while keeping historical invoices tied to original versions.',
    howToVerify: 'Verify C shows ₹1,01,000 / 12% / ₹1,13,120; B shows ₹35,000 / 12% / ₹39,200; F shows ₹7,000 / 0% / ₹7,000.',
    commonMistakes: 'Adding GST inside the Purchase Limit or marking Franchise (F) eligible for L1–L5 commission before upgrade.',
    importantWarnings: 'Live PostgreSQL rule tables (`package_rule_versions`) must only be migrated intentionally with Owner sign-off.',
    steps: [
      'Open Packages & Limits and inspect the active rule table for C, B, and F.',
      'Confirm Purchase Limit is always GST-exclusive.',
      'Confirm F / Franchise stays marked ineligible for L1–L5 commission until upgraded to B or C.',
    ],
    practicalExample: 'C / Count invoice is ₹1,13,120 = ₹1,01,000 Purchase Limit + ₹12,120 GST (12%). Only ₹1,01,000 is spendable on products.',
  },
  {
    id: 'purchase-limit-management',
    number: 5,
    title: 'Purchase Limit Management',
    category: 'Packages & Limits',
    level: 'Intermediate',
    status: 'ACTIVE',
    purpose: 'Track and verify every member’s Available, Reserved, and Used product purchase limits without losing prior balances.',
    whereToFind: 'Admin Portal → Packages & Limits & Billing & Payments → Customer Serial Ledger.',
    requiredPermission: 'Admin (Accounts / Package Limits).',
    howToOpen: 'Open Packages & Limits or Customer Serial Ledger and select a member account.',
    displayedInfo: 'Total Limit, Used Limit, Reserved Limit (pending orders), and Available Limit (`Total - Used - Reserved`).',
    editableFields: 'Manual limit adjustment notes (Owner/Admin override only when audited).',
    whatToEnter: 'Always enter GST-exclusive amounts when checking order deductions or approving adjustments.',
    buttonToClick: 'Approve Order / Release Reservation / Cancel Order.',
    howToSave: 'Each order status transition updates Reserved and Used balances automatically.',
    afterSaving: 'Pending orders move funds to Reserved; cancellation releases Reserved back to Available; dispatch converts Reserved to Used.',
    howToVerify: 'Check that `Total = Used + Reserved + Available` balances to ₹0.00 variance for the member.',
    commonMistakes: 'Deducting GST from a member’s Purchase Limit or overwriting Used/Reserved balances during package rule updates.',
    importantWarnings: 'Never reset a member’s Used or Reserved balances manually without a documented audit reason.',
    steps: [
      'Open the member’s ledger and verify Total, Used, Reserved, and Available figures.',
      'When an order is placed, confirm the ex-GST subtotal increases Reserved.',
      'On dispatch, confirm Reserved moves to Used. On cancellation, confirm Reserved returns to Available.',
    ],
    practicalExample: 'A Baron (B) member has ₹35,000 limit. Placing a ₹10,000 (ex-GST) order moves ₹10,000 to Reserved, leaving ₹25,000 Available — even though GST of ₹1,200 is billed separately.',
  },
  {
    id: 'product-catalogue',
    number: 6,
    title: 'Product Catalogue',
    category: 'Products & Pricing',
    level: 'Beginner',
    status: 'ACTIVE',
    purpose: 'Manage the approved 15-category Men’s & Women’s catalogue (Formal, Casual, Ethnic) using genuine products, SKUs, stock, and studio photography.',
    whereToFind: 'Admin Portal → Products & Pricing → Product Catalogue & Categories sub-tabs.',
    requiredPermission: 'Admin (Catalogue Manager).',
    howToOpen: 'Click "Products & Pricing" in the top bar and switch between Catalogue, Categories, and Matrix views.',
    displayedInfo: '15 approved fashion categories (7 Men’s, 8 Women’s), SKU codes, active/inactive toggle, real stock count, and studio product images.',
    editableFields: 'Product name, SKU, category, sizes, colours, unit stock, active flag, selling & category prices.',
    whatToEnter: 'Real wholesale product data only — never enter placeholder SKUs, dummy stock, or invented pricing.',
    buttonToClick: 'Add Product / Edit Product / Save.',
    howToSave: 'Click Save Product and confirm it appears in both Admin Catalogue and the public homepage if marked Active.',
    afterSaving: 'Active products sync immediately to the public catalogue, Wishlist, Search Expander, and Bundle Builder.',
    howToVerify: 'Filter by category and confirm only the 15 approved categories appear with matched Men’s/Women’s imagery.',
    commonMistakes: 'Re-adding obsolete legacy categories or using mismatched images (e.g. a non-3-piece suit image for Three-Piece Suit).',
    importantWarnings: 'Do not delete products referenced by historical orders; mark them Inactive instead.',
    steps: [
      'Open Products & Pricing → Catalogue.',
      'Confirm category matches one of the 15 approved Men’s/Women’s categories.',
      'Enter verified SKU, sizes, colours, stock quantity, and realistic GST-exclusive rates.',
      'Save and verify the product card renders cleanly on the public storefront.',
    ],
    practicalExample: 'Men’s Formal includes Three-Piece Formal Suit, Formal Shirt, Formal Pant/Trouser, and Formal Blazer. Each uses its own studio image.',
  },
  {
    id: 'product-bundle-builder',
    number: 7,
    title: 'Product Bundle Builder',
    category: 'Products & Pricing',
    level: 'Intermediate',
    status: 'ACTIVE',
    purpose: 'Assemble package-specific product bundles (C / B / F) strictly from real catalogue products with automatic GST calculation, Active/Inactive visibility, and Customer-Facing Preview.',
    whereToFind: 'Admin Portal → Matrix & Commission → Authoritative Operations → Package Product Quantities tab.',
    requiredPermission: 'Admin (Catalogue & Operations).',
    howToOpen: 'Open Matrix & Commission, switch to Authoritative Operations, and click the "Package Product Quantities" tab.',
    displayedInfo: 'Package limit comparison cards (C ₹1,01,000 / B ₹35,000 / F ₹7,000), active pcs, GST totals, final invoice total, and saved bundle table.',
    editableFields: 'Package (C/B/F), real Catalogue Product, Size, Colour, Quantity, Rate (ex-GST), GST %, Visibility (Active/Inactive), Bundle Name, optional Assigned Customer.',
    whatToEnter: 'Pick an active catalogue product, enter verified unit rate (ex-GST), choose GST % (defaults: C=12%, B=12%, F=0%), and assign bundle name/customer.',
    buttonToClick: 'Add Item / Update / Active toggle / Preview / Edit / Remove.',
    howToSave: 'Click Add Item or Update; bundle data saves immediately and recalculates package limit progress.',
    afterSaving: 'Active items count toward the package’s ex-GST limit tracker; Inactive items are excluded from the Customer-Facing Preview.',
    howToVerify: 'Click "Preview" on any saved bundle row to inspect the exact customer-facing breakdown (subtotal ex-GST, GST separate, final invoice price).',
    commonMistakes: 'Attempting to save a bundle when the catalogue has no active products or setting F package GST above 0% unintentionally.',
    importantWarnings: 'Verify live stock counts before marking bundle lines as "Issued".',
    steps: [
      'Select Package C, B, or F (GST % automatically defaults to 12%, 12%, or 0%).',
      'Choose a real product from the catalogue dropdown; review live stock displayed below.',
      'Enter size, colour, quantity, and ex-GST unit rate; optionally assign a specific customer.',
      'Click Add Item, toggle Active/Inactive as needed, and click Preview to verify the customer-facing view.',
    ],
    practicalExample: 'A Baron (B) bundle with ₹35,000 of active shirts/trousers (ex-GST) + 12% GST shows ₹4,200 GST and ₹39,200 Final Bundle Invoice Price — exactly matching the ₹35,000 limit.',
  },
  {
    id: 'product-pricing-gst',
    number: 8,
    title: 'Product Pricing & GST',
    category: 'Products & Pricing',
    level: 'Intermediate',
    status: 'ACTIVE',
    purpose: 'Configure the single authoritative Master Selling Rate (same across F, B, and C packages) and ensure GST is calculated cleanly on top of base prices.',
    whereToFind: 'Admin Portal → Packages & Purchase Limits (Master Price Management) or Products & Master Pricing.',
    requiredPermission: 'Admin (Pricing Manager).',
    howToOpen: 'Edit any product in Products & Master Pricing or update rates in Packages & Purchase Limits → Master Price Management.',
    displayedInfo: 'Single Master Rate (ex-GST), applicable GST %, and tax-exclusive vs invoice total previews.',
    editableFields: 'Master Selling Rate (sellingPrice, mirrored for backward compatibility) and GST %.',
    whatToEnter: 'GST-exclusive wholesale unit prices verified by management.',
    buttonToClick: 'Save Master Rate / Save Product Pricing.',
    howToSave: 'Save changes inside the product editor or Master Price Management table.',
    afterSaving: 'POS billing, Cart totals, Bundle Builder, and Order invoices automatically reflect the unified ex-GST Master Rate.',
    howToVerify: 'Create a draft quote in Billing & Payments and verify Tax = Base × GST% and Invoice = Base + Tax.',
    commonMistakes: 'Entering GST-inclusive rates into ex-GST fields, causing double-taxation on invoices.',
    importantWarnings: 'Price updates affect new orders only; previously issued tax invoices stay immutable.',
    steps: [
      'Open Products & Master Pricing or Packages & Purchase Limits → Master Price Management.',
      'Enter the verified GST-exclusive Master Rate — the same rate applies automatically to F, B, and C.',
      'Save and test a preview calculation in Bundle Builder or Billing POS.',
    ],
    practicalExample: 'A Formal Shirt priced at ₹1,000 ex-GST with 12% GST generates ₹120 GST and a ₹1,120 tax invoice while deducting only ₹1,000 from Purchase Limit.',
  },
  {
    id: 'order-management',
    number: 9,
    title: 'Order Management',
    category: 'Orders & Dispatch',
    level: 'Beginner',
    status: 'ACTIVE',
    purpose: 'Process wholesale orders from placement through reservation, approval, packing, confirmed dispatch, and cancellation safely.',
    whereToFind: 'Admin Portal → Orders & Dispatch (under Customers & User IDs → Orders sub-tab).',
    requiredPermission: 'Admin (Order Operations).',
    howToOpen: 'Click "Orders & Dispatch" in the top Admin navigation bar.',
    displayedInfo: 'Order ID, member, package, line items, subtotal (ex-GST), GST, invoice total, stock status, and dispatch state.',
    editableFields: 'Order status (Pending → Approved → Dispatched / Cancelled) and dispatch/courier notes.',
    whatToEnter: 'Verified packing/courier reference numbers before marking an order Dispatched.',
    buttonToClick: 'Approve Order / Mark Dispatched / Cancel Order / Open in POS.',
    howToSave: 'Click the status action button and confirm inside the dialog.',
    afterSaving: 'Stock adjusts, Reserved balances convert to Used on dispatch (or release on cancellation), and BV becomes eligible strictly after Confirmed Dispatch.',
    howToVerify: 'Inspect the member’s Purchase Limit ledger and stock matrix to confirm synchronized updates.',
    commonMistakes: 'Marking an order Dispatched before physical handover, triggering premature BV recognition.',
    importantWarnings: 'Never trigger commission or BV on cancelled or un-dispatched orders.',
    steps: [
      'Review pending order items, live stock, and member Available Purchase Limit.',
      'Approve valid orders to reserve stock and ex-GST purchase limit.',
      'Once physically dispatched, record dispatch confirmation to finalize Used balance and unlock BV.',
      'If cancelled, confirm Reserved balance and stock return cleanly.',
    ],
    practicalExample: 'Cancelling a pending ₹12,000 (ex-GST) order restores ₹12,000 immediately to the member’s Available limit without affecting historical audit logs.',
  },
  {
    id: 'sponsor-management',
    number: 10,
    title: 'Sponsor Management',
    category: 'Network & Income',
    level: 'Intermediate',
    status: 'ACTIVE',
    purpose: 'Maintain accurate Sponsor (direct referral) chains separately from Matrix placement trees so Direct Income always credits the true recruiter.',
    whereToFind: 'Admin Portal → Matrix & Commission → Member Onboarding Wizard / Tree Builder.',
    requiredPermission: 'Owner / Senior Admin.',
    howToOpen: 'Open Matrix & Commission and review Sponsor Link columns vs Matrix Placement columns.',
    displayedInfo: 'Member User ID, Direct Sponsor ID, Matrix Parent ID, package code, and payment verification state.',
    editableFields: 'Sponsor assignment during initial onboarding only (locked after commission generation).',
    whatToEnter: 'Exact verified Sponsor User ID.',
    buttonToClick: 'Assign Sponsor / Verify Link.',
    howToSave: 'Confirm sponsor link inside onboarding before finalizing placement.',
    afterSaving: 'Direct Income traces the Sponsor chain independently of where spillover places the member in the Matrix.',
    howToVerify: 'Open a member’s income profile and verify Direct Partner listings match Sponsor IDs.',
    commonMistakes: 'Confusing Matrix Parent (placement upline) with Sponsor (direct referral upline).',
    importantWarnings: 'Do not reassign Sponsor IDs retroactively after commissions have been calculated.',
    steps: [
      'Confirm the referring member’s User ID during onboarding.',
      'Verify Sponsor chain separately from the Matrix parent slot.',
      'Check that Direct Income routes only to the verified Sponsor.',
    ],
    practicalExample: 'If Member A recruits Member D, and spillover places D under Member B in the Matrix, Member A (Sponsor) still receives Direct Income from D.',
  },
  {
    id: 'matrix-management',
    number: 11,
    title: 'Matrix Management',
    category: 'Network & Income',
    level: 'Advanced',
    status: 'ACTIVE',
    purpose: 'Inspect and manage the authoritative 3×6 Matrix structure (maximum depth 6 levels; L7/L8 permanently excluded).',
    whereToFind: 'Admin Portal → Matrix & Commission.',
    requiredPermission: 'Owner / Authorized Admin.',
    howToOpen: 'Click "Matrix & Commission" in the main Admin navigation bar.',
    displayedInfo: 'Matrix tree placements, width/depth indicators, active/inactive nodes, spillover positions, and Member Income inspector links.',
    editableFields: 'Authorized onboarding placements and team diagram imports.',
    whatToEnter: 'Verified placement IDs within the 6-level depth boundary.',
    buttonToClick: 'Place Member / Import Team Diagram / Inspect Income Profile.',
    howToSave: 'Save placement and confirm no duplicate node assignment occurs.',
    afterSaving: 'Downline BV rolls up along valid L1–L6 placements (L6 disabled unless Owner activates).',
    howToVerify: 'Check Matrix summary confirms Max Depth = 6 and no L7 or L8 commission lines exist.',
    commonMistakes: 'Expecting automatic commissions from L7 or L8 nodes.',
    importantWarnings: 'L7 and L8 are excluded by rule. Never alter locked historical placements without audit approval.',
    steps: [
      'Open Matrix & Commission and verify tree depth stops at Level 6.',
      'Use Onboarding Wizard or Team Diagram Import for clean placements.',
      'Click any node to inspect its live income breakdown and eligibility.',
    ],
    practicalExample: 'A verified order placed under your Level 3 slot feeds L3 BV up to you at the approved 8% rate (when your package is eligible).',
  },
  {
    id: 'direct-income',
    number: 12,
    title: 'Direct Income',
    category: 'Network & Income',
    level: 'Intermediate',
    status: 'ACTIVE',
    purpose: 'Understand and verify Direct Income generated along the Sponsor chain on verified, dispatched package sales.',
    whereToFind: 'Admin Portal → Matrix & Commission → Authoritative Income Calculator / Member Income Profile.',
    requiredPermission: 'Admin (Read/Audit) · Owner (Rule Changes).',
    howToOpen: 'Open Matrix & Commission → Authoritative Operations → Authoritative Income & Senior 2% tab.',
    displayedInfo: 'Eligible Base BV, Direct Upline payout, package commission eligibility, and Reserve fallback if upline is ineligible.',
    editableFields: 'Calculator simulation inputs (never mutates live ledger directly without posting).',
    whatToEnter: 'Test real dispatched BV figures ex-GST.',
    buttonToClick: 'Verify via Backend API.',
    howToSave: 'Authoritative payouts post exclusively via confirmed dispatch / approved ledger runs.',
    afterSaving: 'Gross, TDS, and Net Direct Income reflect in the member’s dashboard.',
    howToVerify: 'Confirm Direct Income traces the Sponsor link and redirects to Company Reserve when upline is ineligible (e.g., F base package).',
    commonMistakes: 'Calculating Direct Income on GST-inclusive invoice totals.',
    importantWarnings: 'Franchise (F) members do not earn L1–L5 upline commissions until upgraded to Baron (B) or Count (C).',
    steps: [
      'Enter the member’s package code (C/B/F) and eligible ex-GST BV.',
      'Inspect the Direct Upline (Sponsor) split card.',
      'Click Verify via Backend API to confirm client and server integer-paise engines match.',
    ],
    practicalExample: 'GST on a ₹1,13,120 Count invoice (₹12,120) is strictly excluded from commissionable BV.',
  },
  {
    id: 'matrix-income-l1-l6',
    number: 13,
    title: 'Matrix Income L1–L6',
    category: 'Network & Income',
    level: 'Advanced',
    status: 'OWNER ONLY',
    statusNote: 'L1–L5 active (37%). L6 (6%) disabled by default & Owner-only. L7/L8 permanently excluded.',
    purpose: 'Audit level-wise Matrix commission splits: L1=5%, L2=10%, L3=8%, L4=7%, L5=7% (37% default active), optional L6=6% (43% max).',
    whereToFind: 'Admin Portal → Matrix & Commission → Authoritative Operations → Level-Wise Breakdown table.',
    requiredPermission: 'Owner (L6 Activation) · Admin (Read/Audit).',
    howToOpen: 'Select the Authoritative Income & Senior 2% tab inside Matrix & Commission.',
    displayedInfo: 'Level, BV, Rate %, Generated Income, Payable Amount, Company Reserve Redirect, and Audit Reason.',
    editableFields: 'Simulation BV and rates for preview; live L6 toggle requires Owner permission.',
    whatToEnter: 'Confirmed dispatched ex-GST BV per level.',
    buttonToClick: 'Verify via Backend API.',
    howToSave: 'Read-only preview in calculator; live credits happen only in approved batch runs.',
    afterSaving: 'Ineligible/unqualified level amounts route automatically to Company Reserve (Δ ₹0.00 reconciled).',
    howToVerify: 'Confirm L1–L5 sum to 37%, L6 shows 6% (disabled by default), and L7/L8 do not appear.',
    commonMistakes: 'Assuming L6 is active by default or misquoting L5 as 6% instead of 7%.',
    importantWarnings: 'Do not enable L6 without explicit written Owner authorization.',
    steps: [
      'Check approved rates: L1 5%, L2 10%, L3 8%, L4 7%, L5 7% (total 37%).',
      'Verify L6 (6%) stays disabled by default.',
      'Confirm any unqualified member payout redirects cleanly to Company Reserve.',
    ],
    practicalExample: '₹1,00,000 eligible BV at L2 generates ₹10,000 (10%) gross; if the upline is unqualified, ₹10,000 routes to Company Reserve instead of leaking.',
  },
  {
    id: 'team-bv-income',
    number: 14,
    title: 'Team Business Volume Income',
    category: 'Network & Income',
    level: 'Advanced',
    status: 'DISABLED',
    statusNote: 'L5 separate 1% Whole Team BV bonus stays pending funding approval.',
    purpose: 'Track whole-team eligible Business Volume (excluding GST and un-dispatched orders) and monitor the separate 1% L5 Team BV bonus rule.',
    whereToFind: 'Admin Portal → Matrix & Commission & Member Dashboard → Approved Income Summary.',
    requiredPermission: 'Owner (Funding Approval).',
    howToOpen: 'Open a member’s income profile or Member Dashboard to view Whole Team BV.',
    displayedInfo: 'Rolling team BV, wholeTeamFundingApproved status (false by default), and potential 1% Team BV calculation.',
    editableFields: 'Funding approval is locked until Owner activation.',
    whatToEnter: 'No manual entry during standard operations — derived from verified dispatched orders.',
    buttonToClick: 'Inspect Breakdown.',
    howToSave: 'Computed dynamically from verified dispatch records.',
    afterSaving: 'When Owner approves funding in the future, eligible L5 leaders see the separate 1% bonus.',
    howToVerify: 'Confirm `wholeTeamFundingApproved` remains inactive until explicitly enabled by Owner.',
    commonMistakes: 'Adding the 1% Whole Team BV bonus into L1–L5 active commission totals.',
    importantWarnings: 'Never promise members an automatic 1% Whole Team BV payout while funding approval is OFF.',
    steps: [
      'Open Member Dashboard or Authoritative Income summary.',
      'Confirm Whole Team BV reflects only verified, dispatched ex-GST orders.',
      'Confirm the 1% Team BV bonus row shows pending/disabled unless funding is approved.',
    ],
    practicalExample: 'Separate from the 37% L1–L5 matrix pool, 1% of ₹10,00,000 whole-team BV = ₹10,000 gross (held until Owner approves funding).',
  },
  {
    id: 'rank-management',
    number: 15,
    title: 'Rank Management',
    category: 'Network & Income',
    level: 'Advanced',
    status: 'ACTIVE',
    purpose: 'Monitor member rank progression (Franchise, Baron, Count, Pre-Marquess, Marquess, Pre-Duke, Duke) and Senior (S) 2% overrides.',
    whereToFind: 'Admin Portal → Matrix & Commission → Authoritative Income & Senior 2% tab.',
    requiredPermission: 'Admin (Read) · Owner (Overrides).',
    howToOpen: 'Select Rank dropdown and inspect the Senior (S) 2% Override Chain table.',
    displayedInfo: 'Rank label, rate %, rolling 3-month BV threshold (Marquess ≥ ₹15,50,000), and Senior S Active/Present flags.',
    editableFields: 'Senior S simulation checkboxes (Active, Present) for verification.',
    whatToEnter: 'Rolling 3-month verified BV and active partner counts.',
    buttonToClick: 'Add Senior / Verify via Backend API.',
    howToSave: 'Real rank promotions evaluate automatically from verified DB ledgers.',
    afterSaving: 'Eligible Senior (S + Active + Present) uplines receive 2% of the same original lower-rank generated income.',
    howToVerify: 'Unchecking Active or Present on a Senior row immediately zeroes their 2% override.',
    commonMistakes: 'Compounding Senior 2% sequentially instead of applying 2% to the same original generated income.',
    importantWarnings: 'Pre-Margin equals Pre-Marquess (R44%) inside the authoritative engine.',
    steps: [
      'Inspect the member’s current rank and rolling 3-month BV.',
      'Review Senior S eligibility flags: must be Senior S, Active, AND Present.',
      'Verify each eligible Senior earns 2% of the exact same original base income.',
    ],
    practicalExample: 'Two eligible Seniors above a member with ₹10,000 generated income each earn ₹200 (2% of ₹10,000) — total ₹400, not compounded.',
  },
  {
    id: 'gpg-management',
    number: 16,
    title: 'GPG Management',
    category: 'Network & Income',
    level: 'Intermediate',
    status: 'ACTIVE',
    purpose: 'Record Personal (₹2,500) and Team (₹4,500) monthly GPG renewals, calculate 41% gross / 10% TDS, and track the capped Shirt + Pant product entitlement.',
    whereToFind: 'Admin Portal → Matrix & Commission → Authoritative Operations → GPG Renewal & 1 Shirt / 1 Pant tab.',
    requiredPermission: 'Admin (GPG Operations).',
    howToOpen: 'Click the "GPG Renewal & 1 Shirt / 1 Pant" tab inside Authoritative Operations.',
    displayedInfo: 'Member list, Personal & Team paid amounts, GPG status, garment entitlement, and Shirt/Pant Issued toggles.',
    editableFields: 'GPG Rate % (default 41%), Add Personal GPG (₹), Add Team GPG (₹), Shirt/Pant Issued toggles.',
    whatToEnter: 'Verified monthly renewal payments for Personal or Team routes.',
    buttonToClick: 'Save GPG Renewal / Toggle Shirt Issued / Toggle Pant Issued.',
    howToSave: 'Click Save GPG Renewal; entry saves for the selected monthKey.',
    afterSaving: 'Personal ₹2,500 yields 1 Shirt + 1 Pant; Team ₹4,500 yields 2 Shirts + 1 Pant in the authoritative GPG spec (with monthly cap enforced per policy).',
    howToVerify: 'Confirm Personal ₹2,500 → Gross 41% = ₹1,025, TDS 10% = ₹102.50, Net = ₹922.50. Team ₹4,500 → Gross 41% = ₹1,845, TDS 10% = ₹184.50, Net = ₹1,660.50.',
    commonMistakes: 'Forgetting to apply 10% TDS or issuing duplicate garments twice in the same month.',
    importantWarnings: 'GPG mode switches requested by members take effect next month; current month progress stays intact.',
    steps: [
      'Confirm GPG Rate % reads 41% (unless Owner modifies it).',
      'Select the member and enter verified Personal or Team renewal amount.',
      'Click Save GPG Renewal and track Shirt/Pant issuance once handed over.',
    ],
    practicalExample: 'Personal ₹2,500 × 41% = ₹1,025.00 gross − ₹102.50 (10% TDS) = ₹922.50 net + 1 Shirt & 1 Pant. Team ₹4,500 × 41% = ₹1,845.00 gross − ₹184.50 (10% TDS) = ₹1,660.50 net + 2 Shirts & 1 Pant.',
  },
  {
    id: 'financial-management',
    number: 17,
    title: 'Financial Management',
    category: 'Finance & Compliance',
    level: 'Intermediate',
    status: 'ACTIVE',
    purpose: 'Reconcile sales revenue, GST liabilities, expenses, commissions, Company Reserve redirects, and month-end closing runs.',
    whereToFind: 'Admin Portal → Billing & Payments (POS, History, Expenses, Accounting) & Monthly Tokens tab.',
    requiredPermission: 'Owner / Accounts Admin.',
    howToOpen: 'Open Billing & Payments or Authoritative Operations → Monthly Tokens (15th) & Closing.',
    displayedInfo: 'Total sales, GST collected, expenses, commission reserve totals, idempotency keys, and month-end close status.',
    editableFields: 'Expense entries, execution date, and accounting adjustments with audit descriptions.',
    whatToEnter: 'Verified invoice/expense amounts and accurate accounting dates.',
    buttonToClick: 'Generate Monthly Token (15th rule) / Run Month-End Close.',
    howToSave: 'Idempotency keys prevent accidental duplicate monthly runs.',
    afterSaving: 'Closed periods are locked for consistent reporting and reconciliation.',
    howToVerify: 'Verify `reconciled === true` (Δ ₹0.00) and duplicate month-end keys are blocked.',
    commonMistakes: 'Attempting to generate the Monthly Token before the 15th or double-running month-end close.',
    importantWarnings: 'Preserve all historical invoices and financial journal entries permanently.',
    steps: [
      'Reconcile GST collected separately from product base revenue.',
      'Verify all expenses and confirmed dispatches for the month are posted.',
      'Run Monthly Token only inside the allowed 15th window, then complete Month-End Close.',
    ],
    practicalExample: 'If month-end close key `close::production::2026-12` already exists, the system blocks a duplicate run automatically.',
  },
  {
    id: 'wallet-ledger-management',
    number: 18,
    title: 'Wallet & Ledger Management',
    category: 'Finance & Compliance',
    level: 'Intermediate',
    status: 'ACTIVE',
    purpose: 'Audit member commission stages (Pending, Approved, Released, Settled), Token wallets, and purchase limit ledgers.',
    whereToFind: 'Admin Portal → Billing & Payments → Customer Serial Ledger & Member Dashboard.',
    requiredPermission: 'Accounts Admin.',
    howToOpen: 'Open Billing & Payments → Ledger tab and search a member ID.',
    displayedInfo: 'Pending, Approved, Released, and Settled commission totals, plus Token wallet balance and cash-counter vouchers.',
    editableFields: 'Controlled stage approvals and cash-counter voucher redemption.',
    whatToEnter: 'Verified voucher codes and approval notes.',
    buttonToClick: 'Approve / Release / Mark Settled.',
    howToSave: 'Confirm each ledger stage transition to record timestamp and actor.',
    afterSaving: 'Members see updated wallet buckets immediately on their dashboard.',
    howToVerify: 'Cross-check ledger sum matches the member’s Approved Income Summary net totals.',
    commonMistakes: 'Moving a Pending commission straight to Settled without verification or deducting Tokens without redeeming the voucher.',
    importantWarnings: 'All ledger entries are append-only in spirit — never delete historical transactions.',
    steps: [
      'Locate the member inside Customer Serial Ledger.',
      'Review Pending commissions vs Approved and Released amounts.',
      'Verify Token vouchers match requested INR equivalents before counter handover.',
    ],
    practicalExample: 'A commission stays in Pending until dispatch & month-end rules clear, moves to Approved, then Released, and only then Settled.',
  },
  {
    id: 'withdrawal-requests',
    number: 19,
    title: 'Withdrawal Requests',
    category: 'Finance & Compliance',
    level: 'Advanced',
    status: 'DISABLED',
    statusNote: 'REAL_PAYOUTS_ENABLED = false (Internal Ledger Only — No live bank/UPI transfers).',
    purpose: 'Inspect withdrawal requests safely in internal ledger mode. Live external bank/UPI payouts remain intentionally disabled.',
    whereToFind: 'Admin Portal → Billing & Payments → Real Payouts Manager.',
    requiredPermission: 'Owner Only (Payout Control).',
    howToOpen: 'Open Billing & Payments and switch to the Real Payouts tab.',
    displayedInfo: 'Clear safety banner confirming `REAL_PAYOUTS_ENABLED = false`, request history, and internal settlement status.',
    editableFields: 'Internal review notes only; live payout gateway dispatch is disabled.',
    whatToEnter: 'Do not enter live bank API secrets or production payout tokens in the UI.',
    buttonToClick: 'Review Request (Internal Ledger Only).',
    howToSave: 'All state changes remain recorded internally without triggering real money movement.',
    afterSaving: 'Balances update only inside the internal ELEVA ledger until a live gateway is formally approved.',
    howToVerify: 'Verify status remains `REAL_PAYOUTS_DISABLED_INTERNAL_LEDGER_ONLY`.',
    commonMistakes: 'Telling members that an automated bank transfer has been sent when live payouts are disabled.',
    importantWarnings: 'NEVER activate real bank payouts without written Owner sign-off, KYC compliance, and server-side payout credentials.',
    steps: [
      'Open Real Payouts Manager and verify the disabled safety indicator.',
      'Log any manual offline bank settlements strictly with external UTR reference notes.',
      'Keep `REAL_PAYOUTS_ENABLED` set to `false` in this environment.',
    ],
    practicalExample: 'If a member requests ₹922.50 withdrawal, verify their Net GPG balance first, keep the request internal, and never promise instant automated bank payout.',
  },
  {
    id: 'reports-analytics',
    number: 20,
    title: 'Reports & Analytics',
    category: 'Governance',
    level: 'Beginner',
    status: 'ACTIVE',
    purpose: 'Generate operational sales, stock, tax/GST, customer, and commission audit summaries for business review.',
    whereToFind: 'Admin Portal → Reports & Settings.',
    requiredPermission: 'Admin (Reporting).',
    howToOpen: 'Click "Reports & Settings" in the main Admin navigation bar.',
    displayedInfo: 'Summary KPI cards, GST vs ex-GST breakdowns, top-moving categories, low-stock lists, and exportable tables.',
    editableFields: 'Date filters, category filters, and report view selectors.',
    whatToEnter: 'Select target date range or monthKey.',
    buttonToClick: 'Filter / Export / Print.',
    howToSave: 'Reports are read-only snapshots of authoritative data.',
    afterSaving: 'Share exported summaries with accounts/management securely.',
    howToVerify: 'Cross-check report totals match Dashboard KPIs and Monthly Close snapshots.',
    commonMistakes: 'Comparing GST-inclusive sales totals against GST-exclusive commission BV reports.',
    importantWarnings: 'Double-check date ranges before sending monthly GST filings to your CA.',
    steps: [
      'Open Reports & Settings and choose the required reporting period.',
      'Confirm whether the report displays ex-GST or GST-inclusive totals.',
      'Verify figures reconcile with Orders & Dispatch and Financial Management.',
    ],
    practicalExample: 'When preparing GST filing data, export separate Tax Base and 12% GST columns for C and B invoices (0% for F).',
  },
  {
    id: 'security-password-recovery',
    number: 21,
    title: 'Security & Password Recovery',
    category: 'Governance',
    level: 'Advanced',
    status: 'OWNER ONLY',
    statusNote: 'Autofill blocked on login/reset. Recovery challenges expire in 15 minutes.',
    purpose: 'Protect Admin accounts, enforce clean manual credential entry, and execute Owner-authorized manual credential resets safely.',
    whereToFind: 'Admin Portal → Reports & Settings → Admin Account Security / Owner Recovery Reset.',
    requiredPermission: 'Owner Only (Recovery Reset).',
    howToOpen: 'Open Admin Account Security or the Owner-Authorized Manual Admin Credential Reset screen.',
    displayedInfo: 'Account ID, recovery challenge status/expiry, password requirements, and Hold-to-Confirm reset control.',
    editableFields: 'Admin User ID, Recovery Code, New Password, Confirm Password (all start blank; autofill disabled).',
    whatToEnter: 'Freshly entered password meeting complexity rules and valid unexpired recovery code.',
    buttonToClick: 'Hold to Confirm ("Save & Reset" — press and hold cleanly on desktop or mobile).',
    howToSave: 'Hold until the confirmation bar completes; fields clear immediately after success, expiry, or closing.',
    afterSaving: 'Old session tokens invalidate; sign in again manually with the new password.',
    howToVerify: 'Confirm all sensitive fields clear immediately after reset or cancellation.',
    commonMistakes: 'Testing resets on the live `ELEVA-OWNER` account or letting a 15-minute challenge expire before completing reset.',
    importantWarnings: 'NEVER reset live `ELEVA-OWNER` during routine testing or share recovery codes in chat/email.',
    steps: [
      'Ensure all password and recovery code fields start empty.',
      'Use `new-password` / `current-password` clean manual entry without saved browser autofill.',
      'Hold the Save & Reset button continuously until confirmation triggers.',
      'Verify sensitive fields clear immediately on success, cancellation, or timeout.',
    ],
    practicalExample: 'A recovery code generated via `npm run db:issue-admin-recovery` expires automatically after 15 minutes if unused.',
  },
  {
    id: 'audit-logs-troubleshooting',
    number: 22,
    title: 'Audit Logs & Troubleshooting',
    category: 'Governance',
    level: 'Advanced',
    status: 'LOCAL MODE',
    statusNote: 'Check `/api/health` for Cloud SQL connectivity; never run unapproved DB migrations.',
    purpose: 'Review system diagnostics, verify database health, inspect calculation reconciliations, and resolve common operational issues without losing historical data.',
    whereToFind: 'Admin Portal → Reports & Settings → Diagnostics / Audit Suite.',
    requiredPermission: 'Owner / Technical Admin.',
    howToOpen: 'Open Reports & Settings and select System Diagnostics or Audit Suite.',
    displayedInfo: 'Server health (`/api/health`), PostgreSQL connectivity state, local vs live backend indicators, and automated self-tests.',
    editableFields: 'Diagnostic triggers only (read-only checks).',
    whatToEnter: 'Run targeted diagnostic checks without modifying live records.',
    buttonToClick: 'Run Check / Verify via Backend API.',
    howToSave: 'Diagnostic results display live without mutating production data.',
    afterSaving: 'Escalate any persistent DB errors or mismatched reconciliation totals immediately.',
    howToVerify: 'Confirm `/api/health` returns HTTP 200 ("PostgreSQL connection healthy.") and reconciliation Δ equals ₹0.00.',
    commonMistakes: 'Deleting IndexedDB caches or running unapproved production migrations to fix a minor UI glitch.',
    importantWarnings: 'Idle Cloud SQL disconnects reconnect automatically on the next query; never wipe historical records while troubleshooting.',
    steps: [
      'Check `/api/health` first when troubleshooting API connectivity.',
      'Verify whether the panel shows "PG Sync Ready" or "Local Storage Mode".',
      'Inspect Audit Suite checks and report exact error text without altering live `ELEVA-OWNER` data.',
    ],
    practicalExample: 'If a transient idle Cloud SQL disconnect occurs, the pool discards the idle client cleanly and the next query reconnects automatically.',
  },
];

interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

const QUIZ_QUESTIONS: QuizQuestion[] = [
  {
    id: 'q1',
    question: 'What is the approved Purchase Limit, GST %, and Invoice Total for Package C (Count)?',
    options: [
      '₹1,01,000 limit | 12% GST | ₹1,13,120 invoice',
      '₹1,13,120 limit | 12% GST | ₹1,26,694 invoice',
      '₹25,250 limit | 0% GST | ₹25,250 invoice',
      '₹1,01,000 limit | 0% GST | ₹1,01,000 invoice',
    ],
    correctIndex: 0,
    explanation: 'GST is billed separately. Count (C) grants ₹1,01,000 ex-GST Purchase Limit plus 12% GST (₹12,120) = ₹1,13,120 invoice.',
  },
  {
    id: 'q2',
    question: 'Which statement accurately describes Matrix levels L1–L6?',
    options: [
      'L1–L8 are all enabled by default.',
      'L1–L5 = 5/10/8/7/7 (37% active default); L6 = 6% disabled by default & Owner-only; L7/L8 excluded.',
      'L1–L5 = 5/10/8/7/6 (36% active default); L6–L7 enabled.',
      'Franchise (F) members earn full L1–L5 commissions before upgrading.',
    ],
    correctIndex: 1,
    explanation: 'Approved rates are 5/10/8/7/7/6 (43% max). Active default is L1–L5 (37%). L6 is Owner-only and disabled by default; L7/L8 are excluded.',
  },
  {
    id: 'q3',
    question: 'For GPG Personal renewal of ₹2,500, what is the Gross (41%), TDS (10%), and Net payable?',
    options: [
      'Gross ₹1,025.00 | TDS ₹102.50 | Net ₹922.50',
      'Gross ₹1,000.00 | TDS ₹100.00 | Net ₹900.00',
      'Gross ₹1,845.00 | TDS ₹184.50 | Net ₹1,660.50',
      'Gross ₹1,025.00 | TDS ₹0.00 | Net ₹1,025.00',
    ],
    correctIndex: 0,
    explanation: '₹2,500 × 41% = ₹1,025.00 gross; less 10% TDS (₹102.50) = ₹922.50 net (+ 1 Shirt + 1 Pant).',
  },
  {
    id: 'q4',
    question: 'What is the current status of live automated bank/UPI withdrawals (`REAL_PAYOUTS_ENABLED`)?',
    options: [
      'Enabled for all Baron and Count members.',
      'Disabled (`false`) — internal ledger mode only.',
      'Enabled automatically after month-end close.',
      'Enabled on weekends only.',
    ],
    correctIndex: 1,
    explanation: 'Live payouts stay intentionally disabled (`REAL_PAYOUTS_ENABLED = false`) to protect funds until formally approved.',
  },
  {
    id: 'q5',
    question: 'When a pending order of ₹10,000 (ex-GST) + ₹1,200 GST is placed by a Baron (B) member (₹35,000 limit), how much Available Limit remains?',
    options: [
      '₹23,800 (GST deducted from limit)',
      '₹25,000 (₹10,000 moved to Reserved; GST separate)',
      '₹35,000 (reserved only after dispatch)',
      '₹0 (entire package locked)',
    ],
    correctIndex: 1,
    explanation: 'Available = Total - Used - Reserved using GST-exclusive order subtotals: ₹35,000 - ₹0 - ₹10,000 = ₹25,000.',
  },
  {
    id: 'q6',
    question: 'When does BV (Business Volume) become eligible for commission recognition?',
    options: [
      'Immediately when added to the cart.',
      'Only after Confirmed Dispatch.',
      'When a member requests a quotation.',
      'Even if the order is cancelled.',
    ],
    correctIndex: 1,
    explanation: 'BV is recognized strictly after Confirmed Dispatch on valid, non-cancelled orders.',
  },
];

function readCompleted(): string[] {
  try {
    const raw = safeStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const AdminTrainingCenter: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(TRAINING_LESSONS[0].id);
  const [completedIds, setCompletedIds] = useState<string[]>(() => readCompleted());
  const [expandedSteps, setExpandedSteps] = useState<boolean>(true);
  const [mode, setMode] = useState<'lessons' | 'quiz'>('lessons');

  // Quiz state
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);

  const filteredLessons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return TRAINING_LESSONS;
    return TRAINING_LESSONS.filter(
      (l) =>
        l.title.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q) ||
        l.purpose.toLowerCase().includes(q) ||
        String(l.number).includes(q)
    );
  }, [searchQuery]);

  const activeLesson = useMemo(
    () => TRAINING_LESSONS.find((l) => l.id === selectedId) || TRAINING_LESSONS[0],
    [selectedId]
  );

  const activeIndex = TRAINING_LESSONS.findIndex((l) => l.id === activeLesson.id);
  const progressPct = Math.round((completedIds.length / TRAINING_LESSONS.length) * 100);
  const isCompleted = completedIds.includes(activeLesson.id);

  const toggleCompleted = (id: string) => {
    const next = completedIds.includes(id)
      ? completedIds.filter((item) => item !== id)
      : [...completedIds, id];
    setCompletedIds(next);
    safeStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  };

  const quizScore = useMemo(() => {
    return QUIZ_QUESTIONS.reduce((sum, q) => sum + (answers[q.id] === q.correctIndex ? 1 : 0), 0);
  }, [answers]);

  const statusBadgeClass = (status: LessonStatus) => {
    if (status === 'ACTIVE') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    if (status === 'OWNER ONLY') return 'bg-amber-50 text-amber-900 border-amber-300';
    if (status === 'DISABLED') return 'bg-rose-50 text-rose-900 border-rose-200';
    return 'bg-slate-100 text-slate-700 border-slate-300';
  };

  const levelBadgeClass = (level: DifficultyLevel) => {
    if (level === 'Beginner') return 'text-emerald-800 bg-emerald-50/70';
    if (level === 'Intermediate') return 'text-[#143f2c] bg-[#efebe0]';
    return 'text-[#7c5c26] bg-[#c6a87b]/25';
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-[#143f2c] text-[#efebe0] rounded-2xl p-5 sm:p-6 border border-[#c6a87b]/40 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[#c6a87b] text-[11px] font-bold uppercase tracking-widest">
            <GraduationCap className="w-4 h-4" />
            <span>ELEVA Textile Pvt. Ltd. · Internal Operations Guide</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Admin Training Center</h2>
          <p className="text-xs text-[#efebe0]/80 max-w-2xl">
            Step-by-step operational training across all 22 Admin modules, approved package limits (C ₹1,01,000 + 12% GST · B ₹35,000 + 12% GST · F ₹7,000 + 0% GST), Matrix L1–L6, GPG rules, and security procedures.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
          <div className="bg-[#0e2d1f] border border-[#c6a87b]/30 rounded-xl px-4 py-2.5 min-w-[200px]">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="text-[#efebe0]/80">Training Progress</span>
              <span className="font-mono font-bold text-[#c6a87b]">
                {completedIds.length}/{TRAINING_LESSONS.length} ({progressPct}%)
              </span>
            </div>
            <div className="h-2 bg-[#143f2c] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#c6a87b] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMode('lessons')}
              className={`min-h-[42px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                mode === 'lessons'
                  ? 'bg-[#c6a87b] text-[#143f2c]'
                  : 'bg-[#0e2d1f] text-[#efebe0] border border-[#c6a87b]/40 hover:bg-[#1b5239]'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>22 Lessons</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('quiz')}
              className={`min-h-[42px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                mode === 'quiz'
                  ? 'bg-[#c6a87b] text-[#143f2c]'
                  : 'bg-[#0e2d1f] text-[#efebe0] border border-[#c6a87b]/40 hover:bg-[#1b5239]'
              }`}
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>Assessment Quiz</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mode 1: Lessons */}
      {mode === 'lessons' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Sidebar Lesson Navigator */}
          <aside className="lg:col-span-4 bg-white border border-[#d8d1c2] rounded-2xl p-4 space-y-3 lg:sticky lg:top-4">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search 22 modules..."
                className="w-full pl-9 pr-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl text-xs text-[#143f2c] focus:outline-none focus:border-[#143f2c]"
              />
            </div>

            <div className="max-h-[560px] overflow-y-auto pr-1 space-y-1.5">
              {filteredLessons.map((lesson) => {
                const active = lesson.id === activeLesson.id;
                const done = completedIds.includes(lesson.id);
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(lesson.id);
                      setExpandedSteps(true);
                    }}
                    className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer flex items-start gap-2.5 ${
                      active
                        ? 'bg-[#143f2c] text-[#efebe0] border-[#143f2c]'
                        : 'bg-[#f7f4ec]/60 hover:bg-[#efebe0] text-[#143f2c] border-transparent'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-lg shrink-0 flex items-center justify-center text-[10px] font-bold font-mono ${
                        done
                          ? 'bg-emerald-600 text-white'
                          : active
                          ? 'bg-[#c6a87b] text-[#143f2c]'
                          : 'bg-white border border-[#d8d1c2] text-[#143f2c]'
                      }`}
                    >
                      {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : lesson.number}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold truncate">{lesson.title}</div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px]">
                        <span className={active ? 'text-[#efebe0]/75' : 'text-slate-500'}>
                          {lesson.category}
                        </span>
                        <span>·</span>
                        <span className={active ? 'text-[#c6a87b]' : 'text-[#143f2c]/70 font-semibold'}>
                          {lesson.level}
                        </span>
                        {lesson.status !== 'ACTIVE' && (
                          <span
                            className={`px-1.5 py-0.2 rounded border text-[9px] font-bold ${
                              active ? 'bg-white/10 text-[#c6a87b] border-[#c6a87b]/40' : statusBadgeClass(lesson.status)
                            }`}
                          >
                            {lesson.status}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
              {filteredLessons.length === 0 && (
                <p className="text-xs text-slate-500 text-center py-6">No matching lessons found.</p>
              )}
            </div>
          </aside>

          {/* Lesson Detail View */}
          <main className="lg:col-span-8 bg-white border border-[#d8d1c2] rounded-2xl p-5 sm:p-6 space-y-5">
            {/* Title Row */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#d8d1c2] pb-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-wider">
                  <span className="text-[#143f2c]/60">
                    Lesson {activeLesson.number} of {TRAINING_LESSONS.length} · {activeLesson.category}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full ${levelBadgeClass(activeLesson.level)}`}>
                    {activeLesson.level}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full border ${statusBadgeClass(activeLesson.status)}`}>
                    {activeLesson.status}
                  </span>
                </div>
                <h3 className="text-xl font-bold text-[#143f2c]">{activeLesson.title}</h3>
                {activeLesson.statusNote && (
                  <p className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    <span>{activeLesson.statusNote}</span>
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => toggleCompleted(activeLesson.id)}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                  isCompleted
                    ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                    : 'bg-[#efebe0] text-[#143f2c] border border-[#c6a87b] hover:bg-[#c6a87b]/30'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isCompleted ? 'Completed' : 'Mark as Completed'}</span>
              </button>
            </div>

            {/* Expandable Numbered Steps */}
            <div className="border border-[#d8d1c2] rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setExpandedSteps((v) => !v)}
                className="w-full px-4 py-3 bg-[#f7f4ec] flex items-center justify-between text-xs font-bold text-[#143f2c] cursor-pointer"
              >
                <span>Numbered Action Steps ({activeLesson.steps.length})</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${expandedSteps ? 'rotate-180' : ''}`}
                />
              </button>
              {expandedSteps && (
                <ol className="p-4 space-y-2.5 bg-white">
                  {activeLesson.steps.map((step, i) => (
                    <li key={i} className="flex items-start gap-2.5 text-xs text-slate-700">
                      <span className="w-5 h-5 rounded-full bg-[#143f2c] text-[#efebe0] text-[10px] font-bold font-mono flex items-center justify-center shrink-0 mt-0.5">
                        {i + 1}
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {/* Practical Example Highlight */}
            <div className="bg-[#efebe0]/75 border border-[#c6a87b] rounded-xl p-4 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#143f2c]">
                Practical Example (Approved ELEVA Figures)
              </div>
              <p className="text-xs text-[#143f2c] leading-relaxed font-medium">
                {activeLesson.practicalExample}
              </p>
            </div>

            {/* 13 Structured Training Sections */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {[
                ['1. Purpose', activeLesson.purpose],
                ['2. Where to Find', activeLesson.whereToFind],
                ['3. Required Permission', activeLesson.requiredPermission],
                ['4. How to Open', activeLesson.howToOpen],
                ['5. Displayed Information', activeLesson.displayedInfo],
                ['6. Editable Fields', activeLesson.editableFields],
                ['7. What to Enter', activeLesson.whatToEnter],
                ['8. Button to Click', activeLesson.buttonToClick],
                ['9. How to Save', activeLesson.howToSave],
                ['10. After Saving', activeLesson.afterSaving],
                ['11. How to Verify', activeLesson.howToVerify],
                ['12. Common Mistakes', activeLesson.commonMistakes],
              ].map(([heading, body]) => (
                <div key={heading} className="p-3.5 rounded-xl bg-[#f7f4ec]/70 border border-[#d8d1c2]/80 space-y-1">
                  <div className="text-[11px] font-bold text-[#143f2c]">{heading}</div>
                  <p className="text-[11px] text-slate-700 leading-relaxed">{body}</p>
                </div>
              ))}
            </div>

            {/* 13. Important Warnings */}
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="text-[11px] font-bold text-rose-900">13. Important Warnings</div>
                <p className="text-[11px] text-rose-800 leading-relaxed">{activeLesson.importantWarnings}</p>
              </div>
            </div>

            {/* Previous / Next Navigation */}
            <div className="flex items-center justify-between pt-3 border-t border-[#d8d1c2]">
              <button
                type="button"
                disabled={activeIndex <= 0}
                onClick={() => {
                  if (activeIndex > 0) setSelectedId(TRAINING_LESSONS[activeIndex - 1].id);
                }}
                className="min-h-[40px] px-4 rounded-xl border border-[#d8d1c2] bg-white hover:bg-[#efebe0] disabled:opacity-40 text-xs font-bold text-[#143f2c] flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>

              <button
                type="button"
                disabled={activeIndex >= TRAINING_LESSONS.length - 1}
                onClick={() => {
                  if (activeIndex < TRAINING_LESSONS.length - 1) {
                    setSelectedId(TRAINING_LESSONS[activeIndex + 1].id);
                  }
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#143f2c] hover:bg-[#1b5239] disabled:opacity-40 text-xs font-bold text-[#efebe0] flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                <span>Next Lesson</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </main>
        </div>
      )}

      {/* Mode 2: Knowledge Assessment Quiz */}
      {mode === 'quiz' && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 sm:p-6 space-y-5 max-w-4xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#d8d1c2] pb-4">
            <div>
              <h3 className="text-lg font-bold text-[#143f2c] flex items-center gap-2">
                <Award className="w-5 h-5 text-[#c6a87b]" />
                <span>Admin Knowledge Assessment</span>
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Verify mastery of ELEVA’s approved package limits, GST separation, Matrix L1–L6 rules, GPG calculations, and payout safety guards.
              </p>
            </div>
            {quizSubmitted && (
              <div
                className={`px-4 py-2 rounded-xl font-mono text-sm font-bold border ${
                  quizScore >= 5
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    : 'bg-amber-50 text-amber-900 border-amber-300'
                }`}
              >
                Score: {quizScore}/{QUIZ_QUESTIONS.length}
              </div>
            )}
          </div>

          <div className="space-y-4">
            {QUIZ_QUESTIONS.map((q, idx) => {
              const chosen = answers[q.id];
              const correct = chosen === q.correctIndex;
              return (
                <div key={q.id} className="p-4 rounded-xl bg-[#f7f4ec]/70 border border-[#d8d1c2] space-y-2.5">
                  <div className="text-xs font-bold text-[#143f2c]">
                    Q{idx + 1}. {q.question}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {q.options.map((opt, optIdx) => {
                      const selected = chosen === optIdx;
                      let stateCls = 'bg-white border-[#d8d1c2] text-[#143f2c] hover:bg-[#efebe0]';
                      if (quizSubmitted) {
                        if (optIdx === q.correctIndex) {
                          stateCls = 'bg-emerald-50 border-emerald-400 text-emerald-950 font-bold';
                        } else if (selected && !correct) {
                          stateCls = 'bg-rose-50 border-rose-300 text-rose-950';
                        }
                      } else if (selected) {
                        stateCls = 'bg-[#143f2c] border-[#143f2c] text-[#efebe0] font-semibold';
                      }
                      return (
                        <button
                          key={optIdx}
                          type="button"
                          disabled={quizSubmitted}
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                          className={`text-left px-3 py-2.5 rounded-lg border text-[11px] cursor-pointer disabled:cursor-default transition-colors ${stateCls}`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {quizSubmitted && (
                    <p
                      className={`text-[11px] font-medium ${
                        correct ? 'text-emerald-800' : 'text-rose-800'
                      }`}
                    >
                      {correct ? 'Correct — ' : 'Review — '}
                      {q.explanation}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {!quizSubmitted ? (
              <button
                type="button"
                disabled={Object.keys(answers).length < QUIZ_QUESTIONS.length}
                onClick={() => setQuizSubmitted(true)}
                className="min-h-[42px] px-5 rounded-xl bg-[#143f2c] hover:bg-[#1b5239] disabled:opacity-40 text-xs font-bold text-[#efebe0] cursor-pointer disabled:cursor-not-allowed"
              >
                Submit Assessment
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAnswers({});
                  setQuizSubmitted(false);
                }}
                className="min-h-[42px] px-5 rounded-xl bg-[#efebe0] border border-[#c6a87b] text-xs font-bold text-[#143f2c] flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Retake Quiz</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMode('lessons')}
              className="min-h-[42px] px-4 rounded-xl border border-[#d8d1c2] text-xs font-semibold text-[#143f2c] cursor-pointer"
            >
              Back to Lessons
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
