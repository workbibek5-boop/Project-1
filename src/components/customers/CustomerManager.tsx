/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { WholesaleCustomer, CustomerCategory, CashSale, CentralOrder } from '../../db/indexedDb';
import { formatNpr } from '../../i18n';
import { useDebounce } from '../../hooks/useDebounce';
import { Pagination } from '../common/Pagination';
import {
  Users,
  Plus,
  Search,
  Phone,
  CreditCard,
  Edit2,
  Trash2,
  X,
  AlertCircle,
  Building,
  KeyRound,
  Copy,
  Check,
  ShieldCheck,
  ShieldAlert,
  Eye,
  FileText,
  Calendar,
  Receipt,
  ShoppingBag,
  ExternalLink,
  Filter,
  CheckCircle2,
  Clock,
  Truck,
  ArrowRight,
  UserCheck,
  Archive,
  ArchiveRestore,
  PauseCircle,
  PlayCircle,
} from 'lucide-react';

interface CustomerManagerProps {
  onStartSaleForCustomer?: (orderOrCustomer: any, customerPhone?: string) => void;
}

export const CustomerManager: React.FC<CustomerManagerProps> = ({ onStartSaleForCustomer }) => {
  const {
    customers,
    sales,
    centralOrders,
    settings,
    customerAdvances,
    saveCustomer,
    deleteCustomer,
    createCustomerWithSerial,
    setCustomerAccessStatus,
    approveCustomer,
    rejectCustomer,
    suspendCustomer,
    reactivateCustomer,
    archiveCustomer,
    unarchiveCustomer,
    saveCentralOrder,
    atomicBillCentralOrder,
    recordBillPayment,
    adminApproveCentralOrder,
    adminDispatchCentralOrder,
    approveCustomerReactivation,
    deactivateCustomer,
    recalculateCustomerCRank,
  } = useClothingWholesale();

  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 200);

  // Dedicated Separate Search Fields for Customer Serial Number & Order Number
  const [serialSearchInput, setSerialSearchInput] = useState('');
  const [orderSearchInput, setOrderSearchInput] = useState('');
  const [searchNotice, setSearchNotice] = useState<string | null>(null);

  // Selected Order for Review & Finalization Modal
  const [selectedOrderForReview, setSelectedOrderForReview] = useState<CentralOrder | null>(null);
  const [editableApprovedQtys, setEditableApprovedQtys] = useState<Record<string, number>>({});
  const [editableUnitPrices, setEditableUnitPrices] = useState<Record<string, number>>({});
  const [isFinalizingOrder, setIsFinalizingOrder] = useState(false);
  const [orderReviewActionNotice, setOrderReviewActionNotice] = useState<string | null>(null);

  // Confirmed Payment Recording Modal
  const [paymentTargetInvoice, setPaymentTargetInvoice] = useState<CashSale | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<'fonepay_qr' | 'bank_transfer' | 'cash' | 'cheque'>('fonepay_qr');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payStaff, setPayStaff] = useState('Admin Desk');
  const [payError, setPayError] = useState<string | null>(null);
  const [isSavingPayment, setIsSavingPayment] = useState(false);
  const [paymentSuccessNotice, setPaymentSuccessNotice] = useState<string | null>(null);

  // Order Review inline controls & Customer lifecycle confirmation state
  const [orderRejectMode, setOrderRejectMode] = useState(false);
  const [orderRejectReason, setOrderRejectReason] = useState('');
  const [orderDispatchMode, setOrderDispatchMode] = useState(false);
  const [dispatchTransporter, setDispatchTransporter] = useState('Sundar Yatayat Cargo');
  const [dispatchTracking, setDispatchTracking] = useState('');
  const [orderReviewError, setOrderReviewError] = useState<string | null>(null);
  const [isUpdatingCustomerStatus, setIsUpdatingCustomerStatus] = useState<string | null>(null);
  const [customerActionNotice, setCustomerActionNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [archiveConfirmTarget, setArchiveConfirmTarget] = useState<WholesaleCustomer | null>(null);
  const [approvingTier, setApprovingTier] = useState<Record<string, CustomerCategory>>({});

  // Filters
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<'ALL' | CustomerCategory>('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<
    'ALL' | 'active' | 'inactive' | 'deactivated' | 'suspended' | 'reactivation_pending' | 'reactivation_approved' | 'pending' | 'rejected' | 'archived'
  >('ALL');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(15);

  // Fast Registration Modal State
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [regData, setRegData] = useState<{
    name: string;
    category: CustomerCategory;
    shortCode: string;
    phone: string;
    notes: string;
    openingBalanceNpr: number;
  }>({
    name: '',
    category: 'C',
    shortCode: '',
    phone: '',
    notes: '',
    openingBalanceNpr: 0,
  });
  const [regError, setRegError] = useState<string | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);

  // Serial Generated Result Modal State
  const [generatedSerialResult, setGeneratedSerialResult] = useState<{
    customer: WholesaleCustomer;
    serialNumber: string;
  } | null>(null);
  const [copiedSerial, setCopiedSerial] = useState(false);

  // Customer Profile Modal State
  const [profileCustomer, setProfileCustomer] = useState<WholesaleCustomer | null>(null);
  const [profileActiveTab, setProfileActiveTab] = useState<'overview' | 'billing' | 'orders' | 'statement'>(
    'overview'
  );

  // Edit Existing Customer Modal State
  const [editingCustomer, setEditingCustomer] = useState<WholesaleCustomer | null>(null);
  const [editFormData, setEditFormData] = useState({
    name: '',
    category: 'C' as CustomerCategory,
    shortCode: '',
    phone: '',
    businessName: '',
    city: '',
    address: '',
    notes: '',
    openingBalanceNpr: 0,
  });

  // Reconciled Financial Metrics per Customer ID, Serial, and Name
  const customerFinancialMap = useMemo(() => {
    const map: Record<
      string,
      {
        totalOrdersCount: number;
        totalOrdersValue: number;
        totalInvoiced: number;
        totalPaid: number;
        openingBal: number;
        unallocatedAdvance: number;
        balanceDue: number;
        lastDate: string;
      }
    > = {};

    for (const c of customers) {
      const cId = c.id;
      const cSerial = (c.serialNumber || '').trim().toUpperCase();
      const cCode = c.fourDigitCode;
      const cName = c.name.trim().toLowerCase();

      // Find all matching sales
      const matchedSales = sales.filter((s) => {
        if (s.status !== 'completed') return false;
        if (s.customerId && s.customerId === cId) return true;
        if (cSerial && s.customerSerial && s.customerSerial.toUpperCase() === cSerial) return true;
        if (cCode && (s.customerFourDigitCode === cCode || s.customerSerial === cCode)) return true;
        if (s.customerName && s.customerName.trim().toLowerCase() === cName) return true;
        return false;
      });

      // Find all matching central orders
      const matchedOrders = centralOrders.filter((o) => {
        if (o.customerId && o.customerId === cId) return true;
        if (cSerial && o.userNumber && o.userNumber.toUpperCase() === cSerial) return true;
        if (o.customerName && o.customerName.trim().toLowerCase() === cName) return true;
        return false;
      });

      const totalInvoiced = matchedSales.reduce((acc, s) => acc + s.grandTotal, 0);
      const totalPaid = matchedSales.reduce((acc, s) => {
        if (s.paymentStatus === 'paid') return acc + s.grandTotal;
        return acc + (s.amountPaid || 0);
      }, 0);
      const openingBal = Number(c.openingBalanceNpr) || 0;

      // Customer unallocated advances
      const custAdvances = (customerAdvances || []).filter(
        (adv) =>
          adv.customerId === cId || (cSerial && adv.customerSerial?.toUpperCase() === cSerial)
      );
      const unallocatedAdvance = custAdvances.reduce(
        (acc, adv) => acc + (adv.remainingAmount ?? (adv.amount - (adv.allocatedAmount || 0))),
        0
      );

      // Net customer balance due
      const balanceDue = Math.max(0, openingBal + totalInvoiced - totalPaid - unallocatedAdvance);
      const totalOrdersCount = matchedOrders.length + matchedSales.length;
      const totalOrdersValue = matchedOrders.reduce((acc, o) => acc + o.grandTotal, 0);

      const saleDates = matchedSales.map((s) => s.timestamp);
      const orderDates = matchedOrders.map((o) => o.submissionDate);
      const allDates = [...saleDates, ...orderDates].sort();
      const lastDate = allDates[allDates.length - 1] || c.registrationDate || c.createdAt;

      map[cId] = {
        totalOrdersCount,
        totalOrdersValue,
        totalInvoiced,
        totalPaid,
        openingBal,
        unallocatedAdvance,
        balanceDue,
        lastDate,
      };

      // Also index by serial for quick key lookups
      if (cSerial) {
        map[cSerial] = map[cId];
      }
    }

    return map;
  }, [customers, sales, centralOrders, customerAdvances]);

  // Backward compatible sales stats lookup
  const customerSalesStats = useMemo(() => {
    const stats: Record<string, { totalOrders: number; totalSpent: number; lastDate: string }> = {};
    customers.forEach((c) => {
      const fin = customerFinancialMap[c.id];
      if (fin) {
        const entry = {
          totalOrders: fin.totalOrdersCount,
          totalSpent: fin.totalInvoiced,
          lastDate: fin.lastDate,
        };
        stats[c.id] = entry;
        if (c.serialNumber) stats[c.serialNumber.toUpperCase()] = entry;
        stats[c.name.trim().toLowerCase()] = entry;
      }
    });
    return stats;
  }, [customers, customerFinancialMap]);

  const showCustomerNotice = (type: 'success' | 'error', message: string) => {
    setCustomerActionNotice({ type, message });
    setTimeout(() => setCustomerActionNotice(null), 4000);
  };

  // Keep profile modal synchronized with live IndexedDB updates
  const liveProfileCustomer = useMemo(() => {
    if (!profileCustomer) return null;
    return customers.find((c) => c.id === profileCustomer.id) || profileCustomer;
  }, [profileCustomer, customers]);

  // Handle Approving a Registered or Previously Rejected Customer
  const handleApproveCustomer = async (c: WholesaleCustomer) => {
    if (isUpdatingCustomerStatus) return;
    setIsUpdatingCustomerStatus(c.id);
    try {
      const targetCategory = approvingTier[c.id] || c.category || 'C';
      const res = await approveCustomer(c.id, targetCategory);
      if (res.success) {
        if (profileCustomer && profileCustomer.id === c.id) {
          setProfileCustomer({
            ...profileCustomer,
            category: targetCategory,
            status: 'active',
            approvalStatus: 'approved',
          });
        }
        showCustomerNotice('success', `Customer "${c.name}" (${c.serialNumber || '—'}) approved as Active.`);
      } else {
        showCustomerNotice('error', res.error || 'Failed to approve customer.');
      }
    } finally {
      setIsUpdatingCustomerStatus(null);
    }
  };

  // Handle Rejecting Customer Registration
  const handleRejectCustomer = async (c: WholesaleCustomer) => {
    if (isUpdatingCustomerStatus) return;
    setIsUpdatingCustomerStatus(c.id);
    try {
      const res = await rejectCustomer(c.id, 'Rejected by administration');
      if (res.success) {
        if (profileCustomer && profileCustomer.id === c.id) {
          setProfileCustomer({
            ...profileCustomer,
            status: 'inactive',
            approvalStatus: 'rejected',
          });
        }
        showCustomerNotice('success', `Customer "${c.name}" marked as Rejected.`);
      } else {
        showCustomerNotice('error', res.error || 'Failed to reject customer.');
      }
    } finally {
      setIsUpdatingCustomerStatus(null);
    }
  };

  // Handle Suspending (On Hold) Customer
  const handleSuspendCustomer = async (c: WholesaleCustomer) => {
    if (isUpdatingCustomerStatus) return;
    setIsUpdatingCustomerStatus(c.id);
    try {
      const res = await suspendCustomer(c.id);
      if (res.success) {
        if (profileCustomer && profileCustomer.id === c.id) {
          setProfileCustomer({ ...profileCustomer, status: 'suspended' });
        }
        showCustomerNotice('success', `Customer "${c.name}" suspended (On Hold). Login and checkout blocked.`);
      } else {
        showCustomerNotice('error', res.error || 'Failed to suspend customer.');
      }
    } finally {
      setIsUpdatingCustomerStatus(null);
    }
  };

  // Handle Reactivating Suspended Customer
  const handleReactivateCustomer = async (c: WholesaleCustomer) => {
    if (isUpdatingCustomerStatus) return;
    setIsUpdatingCustomerStatus(c.id);
    try {
      const res = await reactivateCustomer(c.id);
      if (res.success) {
        if (profileCustomer && profileCustomer.id === c.id) {
          setProfileCustomer({
            ...profileCustomer,
            status: 'active',
            approvalStatus: 'approved',
          });
        }
        showCustomerNotice('success', `Customer "${c.name}" reactivated as Approved.`);
      } else {
        showCustomerNotice('error', res.error || 'Failed to reactivate customer.');
      }
    } finally {
      setIsUpdatingCustomerStatus(null);
    }
  };

  // Handle Soft-Archiving Customer (with in-app confirmation modal)
  const handleConfirmArchiveCustomer = async () => {
    if (!archiveConfirmTarget || isUpdatingCustomerStatus) return;
    const target = archiveConfirmTarget;
    setIsUpdatingCustomerStatus(target.id);
    try {
      const res = await archiveCustomer(target.id);
      if (res.success) {
        if (profileCustomer && profileCustomer.id === target.id) {
          setProfileCustomer({ ...profileCustomer, isArchived: true, status: 'inactive' });
        }
        showCustomerNotice('success', `Customer "${target.name}" soft-archived safely. Records preserved.`);
        setArchiveConfirmTarget(null);
      } else {
        showCustomerNotice('error', res.error || 'Failed to archive customer.');
      }
    } finally {
      setIsUpdatingCustomerStatus(null);
    }
  };

  // Handle Restoring Soft-Archived Customer
  const handleUnarchiveCustomer = async (c: WholesaleCustomer) => {
    if (isUpdatingCustomerStatus) return;
    setIsUpdatingCustomerStatus(c.id);
    try {
      const res = await unarchiveCustomer(c.id);
      if (res.success) {
        if (profileCustomer && profileCustomer.id === c.id) {
          setProfileCustomer({
            ...profileCustomer,
            isArchived: false,
            status: 'active',
            approvalStatus: c.approvalStatus === 'rejected' ? 'rejected' : 'approved',
          });
        }
        showCustomerNotice('success', `Customer "${c.name}" restored from archive.`);
      } else {
        showCustomerNotice('error', res.error || 'Failed to restore customer.');
      }
    } finally {
      setIsUpdatingCustomerStatus(null);
    }
  };

  const handleLifecycleChange = async (
    c: WholesaleCustomer,
    targetStatus: 'active' | 'inactive' | 'deactivated' | 'suspended' | 'reactivation_pending' | 'reactivation_approved' | 'rejected',
    reason?: string
  ) => {
    if (isUpdatingCustomerStatus) return;
    setIsUpdatingCustomerStatus(c.id);
    try {
      let ok = true;
      let errMsg: string | undefined;
      if (targetStatus === 'reactivation_approved') {
        const res = await approveCustomerReactivation(c.id, 'Main Admin');
        ok = res.success;
        errMsg = res.error;
      } else if (targetStatus === 'deactivated') {
        const res = await deactivateCustomer(c.id, reason);
        ok = res.success;
        errMsg = res.error;
      } else {
        await setCustomerAccessStatus(c.id, targetStatus);
      }

      if (ok) {
        if (profileCustomer && profileCustomer.id === c.id) {
          setProfileCustomer({
            ...profileCustomer,
            status: targetStatus === 'reactivation_approved' ? 'active' : targetStatus,
          });
        }
        showCustomerNotice('success', `Member ${c.name} (${c.serialNumber || '—'}) updated to "${targetStatus}".`);
      } else {
        showCustomerNotice('error', errMsg || 'Failed to update lifecycle status.');
      }
    } finally {
      setIsUpdatingCustomerStatus(null);
    }
  };

  const handleEvaluateCRank = async (c: WholesaleCustomer) => {
    if (isUpdatingCustomerStatus) return;
    setIsUpdatingCustomerStatus(c.id);
    try {
      const res = await recalculateCustomerCRank(c.id);
      if (profileCustomer && profileCustomer.id === c.id) {
        setProfileCustomer({
          ...profileCustomer,
          cRankAchieved: res.achieved,
        });
      }
      showCustomerNotice(
        res.achieved ? 'success' : 'error',
        `C Rank Check (${c.name}): ${res.explanation}`
      );
    } finally {
      setIsUpdatingCustomerStatus(null);
    }
  };

  // Filtered customer records
  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      // Category filter
      if (selectedCategoryFilter !== 'ALL' && c.category !== selectedCategoryFilter) {
        return false;
      }
      // Status filter (supports all 7 lifecycle states + archived)
      if (selectedStatusFilter !== 'ALL') {
        if (selectedStatusFilter === 'archived') {
          if (!c.isArchived) return false;
        } else if (c.isArchived) {
          return false;
        } else if (selectedStatusFilter === 'pending') {
          if (c.approvalStatus !== 'pending') return false;
        } else if (selectedStatusFilter === 'rejected') {
          if (c.approvalStatus !== 'rejected' && c.status !== 'rejected') return false;
        } else if (selectedStatusFilter === 'deactivated') {
          if (c.status !== 'deactivated') return false;
        } else if (selectedStatusFilter === 'inactive') {
          if (c.status !== 'inactive') return false;
        } else if (selectedStatusFilter === 'reactivation_pending') {
          if (c.status !== 'reactivation_pending') return false;
        } else if (selectedStatusFilter === 'reactivation_approved') {
          if (c.status !== 'reactivation_approved') return false;
        } else if (selectedStatusFilter === 'suspended') {
          if (c.status !== 'suspended') return false;
        } else if (selectedStatusFilter === 'active') {
          if (c.status !== 'active' || c.approvalStatus === 'rejected') return false;
        }
      } else {
        // Under 'ALL', hide archived accounts by default so they remain soft-archived
        if (c.isArchived) return false;
      }
      // Search query
      if (debouncedSearch.trim()) {
        const q = debouncedSearch.toLowerCase();
        const matchesName = c.name.toLowerCase().includes(q);
        const matchesSerial = c.serialNumber?.toLowerCase().includes(q) || false;
        const matchesCode = c.shortCode?.toLowerCase().includes(q) || false;
        const matchesPhone = c.phone?.includes(q) || false;
        const matchesBusiness = c.businessName?.toLowerCase().includes(q) || false;
        const matchesFourDigit = c.fourDigitCode?.includes(q) || false;
        if (!matchesName && !matchesSerial && !matchesCode && !matchesPhone && !matchesBusiness && !matchesFourDigit) {
          return false;
        }
      }
      return true;
    });
  }, [customers, selectedCategoryFilter, selectedStatusFilter, debouncedSearch]);

  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredCustomers.slice(start, start + itemsPerPage);
  }, [filteredCustomers, currentPage, itemsPerPage]);

  // Fast registration submission
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regData.name.trim()) {
      setRegError('Customer name or short identifying name is required.');
      return;
    }

    setIsRegistering(true);
    setRegError(null);

    try {
      const result = await createCustomerWithSerial({
        name: regData.name.trim(),
        category: regData.category,
        shortCode: regData.shortCode.trim() || undefined,
        phone: regData.phone.trim() || undefined,
        notes: regData.notes.trim() || undefined,
      });

      if (Number(regData.openingBalanceNpr) > 0) {
        result.customer.openingBalanceNpr = Number(regData.openingBalanceNpr);
        await saveCustomer(result.customer);
      }

      setIsRegisterModalOpen(false);
      setRegData({
        name: '',
        category: 'C',
        shortCode: '',
        phone: '',
        notes: '',
        openingBalanceNpr: 0,
      });
      setGeneratedSerialResult(result);
    } catch (err: any) {
      setRegError(err?.message || 'Failed to register customer');
    } finally {
      setIsRegistering(false);
    }
  };

  const handleCopySerial = (serial: string) => {
    navigator.clipboard.writeText(serial);
    setCopiedSerial(true);
    setTimeout(() => setCopiedSerial(false), 2000);
  };

  // Toggle active/suspended access status
  const handleToggleStatus = async (customer: WholesaleCustomer) => {
    if (customer.isArchived) {
      await handleUnarchiveCustomer(customer);
    } else if (customer.status === 'suspended' || customer.status === 'inactive') {
      await handleReactivateCustomer(customer);
    } else {
      await handleSuspendCustomer(customer);
    }
  };

  // Open Edit modal
  const handleOpenEdit = (c: WholesaleCustomer) => {
    setEditingCustomer(c);
    setEditFormData({
      name: c.name,
      category: c.category || 'C',
      shortCode: c.shortCode || '',
      phone: c.phone || '',
      businessName: c.businessName || '',
      city: c.city || '',
      address: c.address || '',
      notes: c.notes || '',
      openingBalanceNpr: c.openingBalanceNpr || 0,
    });
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;

    await saveCustomer({
      ...editingCustomer,
      name: editFormData.name.trim(),
      category: editFormData.category,
      shortCode: editFormData.shortCode.trim() || undefined,
      phone: editFormData.phone.trim() || undefined,
      businessName: editFormData.businessName.trim() || undefined,
      city: editFormData.city.trim() || undefined,
      address: editFormData.address.trim() || undefined,
      notes: editFormData.notes.trim() || undefined,
      openingBalanceNpr: Number(editFormData.openingBalanceNpr) || 0,
      updatedAt: new Date().toISOString(),
    });

    if (profileCustomer && profileCustomer.id === editingCustomer.id) {
      setProfileCustomer({
        ...profileCustomer,
        name: editFormData.name.trim(),
        category: editFormData.category,
        shortCode: editFormData.shortCode.trim() || undefined,
        phone: editFormData.phone.trim() || undefined,
        businessName: editFormData.businessName.trim() || undefined,
        city: editFormData.city.trim() || undefined,
        address: editFormData.address.trim() || undefined,
        notes: editFormData.notes.trim() || undefined,
        openingBalanceNpr: Number(editFormData.openingBalanceNpr) || 0,
      });
    }

    setEditingCustomer(null);
  };

  // Profile data computed values
  const profileSales = useMemo(() => {
    if (!profileCustomer) return [];
    const custId = profileCustomer.id;
    const serial = profileCustomer.serialNumber?.toUpperCase();
    const name = profileCustomer.name.trim().toLowerCase();

    return sales.filter((s) => {
      if (s.customerId && s.customerId === custId) return true;
      if (s.customerSerial && serial && s.customerSerial.toUpperCase() === serial) return true;
      if (s.customerName && s.customerName.trim().toLowerCase() === name) return true;
      return false;
    });
  }, [profileCustomer, sales]);

  const profileOrders = useMemo(() => {
    if (!profileCustomer) return [];
    const serial = profileCustomer.serialNumber?.toUpperCase();
    const custId = profileCustomer.id;

    return centralOrders.filter((o) => {
      if (o.customerId === custId) return true;
      if (serial && o.userNumber.toUpperCase() === serial) return true;
      return false;
    });
  }, [profileCustomer, centralOrders]);

  const profileStatement = useMemo(() => {
    const totalSpent = profileSales.reduce((acc, s) => acc + (s.status === 'completed' ? s.grandTotal : 0), 0);
    const completedCount = profileSales.filter((s) => s.status === 'completed').length;
    const avgBill = completedCount > 0 ? Math.round(totalSpent / completedCount) : 0;
    const dates = profileSales.map((s) => s.timestamp).sort();

    return {
      totalSpent,
      completedCount,
      avgBill,
      firstDate: dates[0] || null,
      lastDate: dates[dates.length - 1] || null,
    };
  }, [profileSales]);

  // Handler 1: Customer Serial Number Lookup
  const handleLookupSerial = () => {
    const q = serialSearchInput.trim().toUpperCase();
    if (!q) return;
    const found = customers.find(
      (c) => c.serialNumber?.toUpperCase() === q || c.fourDigitCode === q
    );
    if (found) {
      setProfileCustomer(found);
      setProfileActiveTab('overview');
      setSearchNotice(null);
    } else {
      setSearchNotice(`No registered customer found with Serial Number "${q}".`);
      setTimeout(() => setSearchNotice(null), 4000);
    }
  };

  // Handler 2: Order Number Lookup
  const handleLookupOrder = () => {
    const q = orderSearchInput.trim().toUpperCase();
    if (!q) return;
    const found = centralOrders.find((o) => o.orderNumber.toUpperCase() === q || o.id === q);
    if (found) {
      handleOpenOrderReview(found);
      setSearchNotice(null);
    } else {
      setSearchNotice(`No wholesale order found with Order Number "${q}".`);
      setTimeout(() => setSearchNotice(null), 4000);
    }
  };

  const handleOpenOrderReview = (order: CentralOrder) => {
    setSelectedOrderForReview(order);
    const qMap: Record<string, number> = {};
    const pMap: Record<string, number> = {};
    order.items.forEach((it) => {
      qMap[it.id] = it.approvedQuantity || it.requestedQuantity;
      pMap[it.id] = it.unitPrice || 0;
    });
    setEditableApprovedQtys(qMap);
    setEditableUnitPrices(pMap);
    setOrderReviewActionNotice(null);
    setOrderReviewError(null);
    setOrderRejectMode(false);
    setOrderRejectReason('');
    setOrderDispatchMode(false);
    setDispatchTransporter('Sundar Yatayat Cargo');
    setDispatchTracking(`BLT-${Date.now().toString().slice(-6)}`);
  };

  // Order Actions (routed through sequential approval & Main Admin dispatch)
  const handleApproveOrder = async () => {
    if (!selectedOrderForReview) return;
    setOrderReviewError(null);
    const updatedItems = selectedOrderForReview.items.map((it) => {
      const approvedQty = editableApprovedQtys[it.id] !== undefined ? editableApprovedQtys[it.id] : (it.approvedQuantity || it.requestedQuantity);
      const price = editableUnitPrices[it.id] !== undefined ? editableUnitPrices[it.id] : it.unitPrice;
      return {
        ...it,
        approvedQuantity: approvedQty,
        unitPrice: price,
        lineTotal: approvedQty * price,
      };
    });

    const res = await adminApproveCentralOrder({
      orderId: selectedOrderForReview.id,
      items: updatedItems,
      actor: 'Main Admin',
      assignOfficialOrderNumber: true,
    });
    if (!res.success || !res.order) {
      setOrderReviewError(res.error || 'Could not approve order.');
      return;
    }
    setSelectedOrderForReview(res.order);
    setOrderReviewActionNotice(`Order #${res.order.orderNumber} approved & entitlement reserved!`);
    setTimeout(() => setOrderReviewActionNotice(null), 3500);
  };

  const handleFinalizeAndGenerateBill = async () => {
    if (!selectedOrderForReview) return;
    setOrderReviewError(null);
    if (selectedOrderForReview.status !== 'Approved') {
      setOrderReviewError(`Cannot bill Order #${selectedOrderForReview.orderNumber}. Only "Approved" orders can be billed.`);
      return;
    }

    setIsFinalizingOrder(true);
    const effectiveGst = settings.taxEnabled ? (settings.defaultVatPercent ?? 13) : 0;
    const res = await atomicBillCentralOrder(selectedOrderForReview.id, {
      staffName: 'Admin Desk',
      counterId: 'POS-MAIN-01',
      gstPercent: effectiveGst,
    });
    setIsFinalizingOrder(false);

    if (res.success) {
      const refreshed = centralOrders.find((o) => o.id === selectedOrderForReview.id);
      if (refreshed) setSelectedOrderForReview(refreshed);
      setOrderReviewActionNotice(`Invoice #${res.invoiceNumber} generated! Stock deducted atomically via POS-MAIN-01.`);
      setTimeout(() => setOrderReviewActionNotice(null), 4000);
    } else {
      setOrderReviewError(`Billing failed: ${res.error}`);
    }
  };

  const handleConfirmRejectOrder = async () => {
    if (!selectedOrderForReview) return;
    setOrderReviewError(null);
    const reason = orderRejectReason.trim() || 'Order rejected by administration';
    const updatedOrder: CentralOrder = {
      ...selectedOrderForReview,
      status: 'Rejected',
      rejectionReason: reason,
      auditTrail: [
        ...(selectedOrderForReview.auditTrail || []),
        {
          timestamp: new Date().toISOString(),
          action: 'Order Rejected',
          performedBy: 'Admin Desk',
          details: `Rejected order #${selectedOrderForReview.orderNumber}. Reason: ${reason}.`,
        },
      ],
    };
    await saveCentralOrder(updatedOrder);
    setSelectedOrderForReview(updatedOrder);
    setOrderRejectMode(false);
    setOrderRejectReason('');
    setOrderReviewActionNotice(`Order #${updatedOrder.orderNumber} marked as Rejected.`);
    setTimeout(() => setOrderReviewActionNotice(null), 3500);
  };

  const handleConfirmDispatchOrder = async () => {
    if (!selectedOrderForReview) return;
    setOrderReviewError(null);
    const transporter = dispatchTransporter.trim() || 'Wholesale Cargo Logistics';
    const trackingNo = dispatchTracking.trim() || `BLT-${Date.now().toString().slice(-6)}`;

    const res = await adminDispatchCentralOrder({
      orderId: selectedOrderForReview.id,
      roleLock: 'main_admin',
      staffName: 'Main Admin',
      counterId: 'POS-MAIN-01',
      transporterName: transporter,
      trackingNumber: trackingNo,
    });
    if (!res.success || !res.order) {
      setOrderReviewError(res.error || 'Dispatch failed.');
      return;
    }
    setSelectedOrderForReview(res.order);
    setOrderDispatchMode(false);
    setOrderReviewActionNotice(`Order #${res.order.orderNumber} Dispatched by Main Admin! 10s Digital Bill sent.`);
    setTimeout(() => setOrderReviewActionNotice(null), 4000);
  };

  // Payment Recording for Invoice
  const handleOpenInvoicePayment = (sale: CashSale) => {
    const alreadyPaid = sale.paymentStatus === 'paid' ? sale.grandTotal : sale.amountPaid || 0;
    const balanceDue = Math.max(0, sale.grandTotal - alreadyPaid);

    setPaymentTargetInvoice(sale);
    setPayAmount(balanceDue);
    setPayMethod('fonepay_qr');
    setPayRef('');
    setPayNotes('');
    setPayError(null);
    setPaymentSuccessNotice(null);
  };

  const handleSubmitInvoicePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayError(null);
    if (!paymentTargetInvoice) return;

    if (!payRef.trim()) {
      setPayError('Confirmed payment reference / transaction voucher ID is strictly required.');
      return;
    }

    if (payAmount <= 0) {
      setPayError('Payment amount must be greater than zero.');
      return;
    }

    setIsSavingPayment(true);
    try {
      const res = await recordBillPayment(paymentTargetInvoice.id, {
        amount: payAmount,
        paymentMethod: payMethod,
        reference: payRef.trim(),
        notes: payNotes.trim(),
        staffName: payStaff.trim() || 'Admin Desk',
      });

      if (!res.success) {
        setPayError(res.error || 'Failed to record bill payment.');
        setIsSavingPayment(false);
        return;
      }

      setPaymentSuccessNotice(
        `Payment of ${formatNpr(payAmount)} successfully recorded against Invoice #${paymentTargetInvoice.invoiceNumber}!`
      );
      setTimeout(() => {
        setPaymentTargetInvoice(null);
        setIsSavingPayment(false);
      }, 1500);
    } catch (err: any) {
      setPayError(err?.message || 'Failed to update payment.');
      setIsSavingPayment(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner and Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#d8d1c2] pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#143f2c] uppercase tracking-wider">
            <span>Customer Accounts & Serial Access</span>
            <span aria-hidden="true">·</span>
            <span>Independent C / B / F Counters</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#143f2c] mt-1">
            Wholesale Customer Directory
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Permanent buyer records, isolated category sequential serial numbers, and order histories.
          </p>
        </div>

        {/* Primary Action Button */}
        <button
          onClick={() => {
            setRegError(null);
            setIsRegisterModalOpen(true);
          }}
          className="min-h-[44px] py-2.5 px-4 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-2 shadow-2xs cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[#efebe0]" />
          <span>Add Customer & Generate Serial</span>
        </button>
      </div>

      {/* Inline Customer Status Feedback Banner */}
      {customerActionNotice && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 border ${
            customerActionNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {customerActionNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{customerActionNotice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setCustomerActionNotice(null)}
            className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Dedicated Dual Search: Customer Serial Number & Order Number */}
      <div className="bg-gradient-to-r from-[#143f2c] to-[#c6a87b] p-4 sm:p-5 rounded-2xl text-white shadow-md border border-[#143f2c]">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
          {/* 1. Customer Serial Number Lookup */}
          <div className="flex-1 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-[#efebe0] uppercase tracking-wider flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                <span>Customer Serial Number Search</span>
              </label>
              <span className="text-[10px] text-[#efebe0]/80">e.g. C-0001, B-0002, F-0005</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={serialSearchInput}
                  onChange={(e) => setSerialSearchInput(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === 'Enter' && handleLookupSerial()}
                  placeholder="Enter Serial Code (e.g. C-0001)..."
                  className="w-full min-h-[42px] bg-[#143f2c] border border-white/20 rounded-xl px-3.5 py-2 text-xs font-mono text-white placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-white/60"
                />
              </div>
              <button
                type="button"
                onClick={handleLookupSerial}
                className="min-h-[42px] px-4 py-2 bg-[#efebe0] hover:bg-white text-[#143f2c] font-bold text-xs rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 shadow-sm"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Open Profile</span>
              </button>
            </div>
            <p className="text-[10px] text-[#efebe0]/80">
              Opens full customer profile, order requests, category records, invoices, payments, and history.
            </p>
          </div>

          <div className="hidden md:block w-px bg-white/20 self-stretch my-1" />

          {/* 2. Order Number Lookup */}
          <div className="flex-1 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-[#efebe0] uppercase tracking-wider flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>Order Number Search</span>
              </label>
              <span className="text-[10px] text-[#efebe0]/80">e.g. ORD-2026-00001</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={orderSearchInput}
                  onChange={(e) => setOrderSearchInput(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === 'Enter' && handleLookupOrder()}
                  placeholder="Enter Order # (e.g. ORD-2026-00001)..."
                  className="w-full min-h-[42px] bg-[#143f2c] border border-white/20 rounded-xl px-3.5 py-2 text-xs font-mono text-white placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-white/60"
                />
              </div>
              <button
                type="button"
                onClick={handleLookupOrder}
                className="min-h-[42px] px-4 py-2 bg-[#efebe0] hover:bg-white text-[#143f2c] font-bold text-xs rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 shadow-sm"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Open Order</span>
              </button>
            </div>
            <p className="text-[10px] text-[#efebe0]/80">
              Opens that specific order for Review, Approve, Bill, Payment & Dispatch.
            </p>
          </div>
        </div>

        {searchNotice && (
          <div className="mt-3.5 p-2.5 bg-amber-500/20 border border-amber-400/40 rounded-xl flex items-center gap-2 text-xs text-amber-200">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{searchNotice}</span>
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-3 border border-slate-200 rounded-2xl shadow-2xs">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search by customer name, serial number (e.g. C-0001), phone, or admin code..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
          />
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1">Category:</span>
          {(['ALL', 'C', 'B', 'F'] as const).map((cat) => (
            <button
              key={cat}
              onClick={() => {
                setSelectedCategoryFilter(cat);
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                selectedCategoryFilter === cat
                  ? cat === 'C'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : cat === 'B'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : cat === 'F'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200'
              }`}
            >
              {cat === 'ALL' ? 'All Tiers' : `Category ${cat}`}
            </button>
          ))}
        </div>

        {/* Status Filter */}
        <div className="flex items-center gap-1.5 border-l border-slate-200 pl-3 overflow-x-auto">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1 shrink-0">Status:</span>
          {(['ALL', 'active', 'pending', 'reactivation_pending', 'reactivation_approved', 'inactive', 'deactivated', 'suspended', 'rejected', 'archived'] as const).map((st) => (
            <button
              key={st}
              onClick={() => {
                setSelectedStatusFilter(st);
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg capitalize transition-colors cursor-pointer shrink-0 ${
                selectedStatusFilter === st
                  ? st === 'archived'
                    ? 'bg-slate-700 text-white'
                    : st === 'pending' || st === 'reactivation_pending'
                    ? 'bg-amber-600 text-white'
                    : st === 'reactivation_approved'
                    ? 'bg-teal-600 text-white'
                    : st === 'suspended' || st === 'deactivated'
                    ? 'bg-orange-600 text-white'
                    : st === 'rejected'
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-800 text-white'
                  : 'bg-slate-100 text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'archived' ? 'Archived' : st.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Customer Records Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold text-[11px] uppercase tracking-wider">
                <th className="py-3 px-3">Serial ID</th>
                <th className="py-3 px-3">4-Digit Code</th>
                <th className="py-3 px-4">Customer Name</th>
                <th className="py-3 px-3 text-center">Category</th>
                <th className="py-3 px-3">Admin Code</th>
                <th className="py-3 px-3">Phone</th>
                <th className="py-3 px-3 text-center">Access Status</th>
                <th className="py-3 px-4 text-right">Total Billed</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedCustomers.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-12 text-slate-500">
                    <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="font-semibold text-slate-700">No customers found.</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Click "Add Customer & Generate Serial" to create a new buyer account.
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedCustomers.map((c) => {
                  const statsKey = c.id || c.serialNumber || c.name.trim().toLowerCase();
                  const stats = customerSalesStats[statsKey];
                  const isActive = (c.status || 'active') === 'active';

                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                      {/* Serial Number */}
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-xs">
                            {c.serialNumber || '—'}
                          </span>
                          {c.serialNumber && (
                            <button
                              onClick={() => handleCopySerial(c.serialNumber!)}
                              title="Copy serial number"
                              className="text-slate-400 hover:text-slate-700 cursor-pointer p-0.5"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* 4-Digit Customer Code */}
                      <td className="py-3 px-3">
                        <span className="font-mono font-bold text-slate-900 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded text-xs tracking-wider">
                          {c.fourDigitCode || '—'}
                        </span>
                      </td>

                      {/* Customer Name */}
                      <td className="py-3 px-4">
                        <button
                          onClick={() => {
                            setProfileCustomer(c);
                            setProfileActiveTab('overview');
                          }}
                          className="font-bold text-slate-900 hover:text-indigo-600 hover:underline text-left cursor-pointer"
                        >
                          {c.name}
                        </button>
                        {c.businessName && (
                          <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                            {c.businessName}
                          </div>
                        )}
                        {(c.treeLineHeadCode || c.treeLineAlphabet) && (
                          <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#efebe0] border border-[#c6a87b]/50 text-[10px] font-mono font-semibold text-[#143f2c]">
                            <span>{c.treeLineHeadCode || 'Tree-Line'}</span>
                            {c.treeLineAlphabet && <span>· Alpha: {c.treeLineAlphabet}</span>}
                          </div>
                        )}
                      </td>

                      {/* Category Badge */}
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                            c.category === 'C'
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : c.category === 'B'
                              ? 'bg-blue-100 text-blue-900 border border-blue-300'
                              : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                          }`}
                        >
                          Tier {c.category}
                        </span>
                      </td>

                      {/* Short Word / Admin Code */}
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {c.shortCode ? (
                          <span className="bg-slate-100 px-1.5 py-0.5 rounded text-[11px]">
                            {c.shortCode}
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>

                      {/* Phone */}
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {c.phone || <span className="text-slate-300">—</span>}
                      </td>

                      {/* Access Status & C-Rank Badge */}
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <div className="flex flex-col items-center gap-1">
                          {c.isArchived ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
                              <Archive className="w-3 h-3 text-slate-500" />
                              <span>Archived</span>
                            </span>
                          ) : c.status === 'reactivation_pending' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                              <Clock className="w-3 h-3 text-amber-700" />
                              <span>Reactivation Pending</span>
                            </span>
                          ) : c.status === 'deactivated' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-300">
                              <ShieldAlert className="w-3 h-3 text-rose-700" />
                              <span>Deactivated</span>
                            </span>
                          ) : c.approvalStatus === 'pending' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                              <Clock className="w-3 h-3 text-amber-600" />
                              <span>Pending</span>
                            </span>
                          ) : c.approvalStatus === 'rejected' || c.status === 'rejected' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                              <X className="w-3 h-3 text-rose-600" />
                              <span>Rejected</span>
                            </span>
                          ) : c.status === 'suspended' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-50 text-orange-800 border border-orange-200">
                              <PauseCircle className="w-3 h-3 text-orange-600" />
                              <span>Suspended</span>
                            </span>
                          ) : c.status === 'reactivation_approved' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
                              <ShieldCheck className="w-3 h-3 text-teal-600" />
                              <span>Reactivated</span>
                            </span>
                          ) : c.status === 'active' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                              <ShieldCheck className="w-3 h-3 text-emerald-600" />
                              <span>Active</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                              <ShieldAlert className="w-3 h-3 text-slate-500" />
                              <span>Inactive</span>
                            </span>
                          )}
                          {c.cRankAchieved && (
                            <span className="text-[9px] font-black uppercase tracking-wider text-[#143f2c] bg-[#efebe0] border border-[#c6a87b]/30 px-1.5 py-0.5 rounded">
                              Permanent C Rank
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Total Invoiced & Balance Due */}
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                        {(() => {
                          const fin = customerFinancialMap[c.id];
                          const totalInv = fin ? fin.totalInvoiced : 0;
                          const due = fin ? fin.balanceDue : 0;
                          const count = fin ? fin.totalOrdersCount : 0;
                          return (
                            <div>
                              <div>{formatNpr(totalInv)}</div>
                              {due > 0 ? (
                                <div className="text-[10px] font-bold text-rose-600">
                                  Due: {formatNpr(due)}
                                </div>
                              ) : totalInv > 0 ? (
                                <div className="text-[10px] font-medium text-emerald-600">
                                  Settled ({count} orders)
                                </div>
                              ) : (
                                <div className="text-[10px] font-normal text-slate-400">
                                  No billing yet
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => {
                              setProfileCustomer(c);
                              setProfileActiveTab('overview');
                            }}
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                            title="View Customer Profile & Ledger"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <button
                            onClick={() => handleOpenEdit(c)}
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                            title="Edit customer details"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          {/* Quick Lifecycle Controls */}
                          {c.isArchived ? (
                            <button
                              type="button"
                              disabled={isUpdatingCustomerStatus === c.id}
                              onClick={() => handleUnarchiveCustomer(c)}
                              className="px-2 py-1 text-xs font-bold text-[#143f2c] bg-[#efebe0] hover:bg-[#143f2c] hover:text-[#efebe0] rounded-lg cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                              title="Restore archived customer account"
                            >
                              <ArchiveRestore className="w-3.5 h-3.5" />
                              <span className="hidden xl:inline">Restore</span>
                            </button>
                          ) : (
                            <>
                              {c.status === 'reactivation_pending' && (
                                <button
                                  type="button"
                                  disabled={isUpdatingCustomerStatus === c.id}
                                  onClick={() => handleLifecycleChange(c, 'reactivation_approved', 'Admin approved reactivation request')}
                                  className="px-2 py-1 text-[10px] font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg cursor-pointer disabled:opacity-50"
                                  title="Approve Customer Reactivation Request"
                                >
                                  Approve Reactivation
                                </button>
                              )}

                              {(c.approvalStatus === 'pending' ||
                                c.approvalStatus === 'rejected' ||
                                c.status === 'inactive') && (
                                <button
                                  type="button"
                                  disabled={isUpdatingCustomerStatus === c.id}
                                  onClick={() => handleApproveCustomer(c)}
                                  className="p-1.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded-lg cursor-pointer disabled:opacity-50"
                                  title="Approve Customer Registration"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {c.approvalStatus !== 'rejected' && (
                                <button
                                  type="button"
                                  disabled={isUpdatingCustomerStatus === c.id}
                                  onClick={() => handleRejectCustomer(c)}
                                  className="p-1.5 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg cursor-pointer disabled:opacity-50"
                                  title="Mark Customer as Rejected"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {c.status === 'suspended' || c.status === 'deactivated' ? (
                                <button
                                  type="button"
                                  disabled={isUpdatingCustomerStatus === c.id}
                                  onClick={() => handleLifecycleChange(c, 'reactivation_approved', 'Admin reactivated account')}
                                  className="p-1.5 text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50 rounded-lg cursor-pointer disabled:opacity-50"
                                  title="Reactivate Account"
                                >
                                  <PlayCircle className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                c.approvalStatus !== 'rejected' && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isUpdatingCustomerStatus === c.id}
                                      onClick={() => handleSuspendCustomer(c)}
                                      className="p-1.5 text-orange-600 hover:text-orange-800 hover:bg-orange-50 rounded-lg cursor-pointer disabled:opacity-50"
                                      title="Suspend / Place On Hold"
                                    >
                                      <PauseCircle className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isUpdatingCustomerStatus === c.id}
                                      onClick={() => handleLifecycleChange(c, 'deactivated', 'Admin deactivated member account')}
                                      className="px-1.5 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer disabled:opacity-50"
                                      title="Deactivate Member (Blocks ordering until reactivated)"
                                    >
                                      Deactivate
                                    </button>
                                  </>
                                )
                              )}

                              <button
                                type="button"
                                disabled={isUpdatingCustomerStatus === c.id}
                                onClick={() => handleEvaluateCRank(c)}
                                className="px-1.5 py-1 text-[10px] font-bold text-[#143f2c] bg-[#efebe0] hover:bg-[#143f2c] hover:text-[#efebe0] rounded-lg cursor-pointer disabled:opacity-50"
                                title="Evaluate Permanent C Rank Qualification (4 Direct C or 3 C + 1 Upgraded F/B)"
                              >
                                C-Rank
                              </button>

                              {/* Soft Archive Action (In-app confirmation modal, never deletes data) */}
                              <button
                                type="button"
                                disabled={isUpdatingCustomerStatus === c.id}
                                onClick={() => setArchiveConfirmTarget(c)}
                                className="p-1.5 text-slate-500 hover:text-[#143f2c] hover:bg-[#efebe0] rounded-lg cursor-pointer disabled:opacity-50"
                                title="Soft Archive Customer (Preserves all records in DB)"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}

                          {onStartSaleForCustomer &&
                            c.status === 'active' &&
                            c.approvalStatus !== 'rejected' &&
                            c.approvalStatus !== 'pending' &&
                            !c.isArchived && (
                              <button
                                type="button"
                                onClick={() => onStartSaleForCustomer(c.name, c.phone)}
                                className="p-1.5 text-[#143f2c] hover:text-[#143f2c] hover:bg-[#efebe0] rounded-lg cursor-pointer"
                                title="Start POS sale for this customer"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {filteredCustomers.length > 0 && (
          <div className="border-t border-slate-100 px-4 py-3">
            <Pagination
              currentPage={currentPage}
              totalItems={filteredCustomers.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={setItemsPerPage}
            />
          </div>
        )}
      </div>

      {/* --------------------------------------------------------------------- */}
      {/* 1. FAST REGISTRATION MODAL ("Save Customer & Generate Serial")       */}
      {/* --------------------------------------------------------------------- */}
      {isRegisterModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-700 flex items-center justify-center">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Fast Customer Registration</h3>
                  <p className="text-[11px] text-slate-500">Atomic sequential serial number generation</p>
                </div>
              </div>
              <button
                onClick={() => setIsRegisterModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 font-bold text-lg cursor-pointer"
              >
                &times;
              </button>
            </div>

            {regError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{regError}</span>
              </div>
            )}

            <form onSubmit={handleRegisterSubmit} className="space-y-4 text-xs">
              {/* Required: Customer Name */}
              <div>
                <label className="block font-bold text-slate-900 mb-1">
                  Customer Name or Short Identifier <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g., Rajesh Shrestha or New Road Boutique"
                  value={regData.name}
                  onChange={(e) => setRegData({ ...regData, name: e.target.value })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              {/* Required: Category C, B, or F */}
              <div>
                <label className="block font-bold text-slate-900 mb-1">
                  Category Tier <span className="text-rose-600">*</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['C', 'B', 'F'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setRegData({ ...regData, category: cat })}
                      className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                        regData.category === cat
                          ? cat === 'C'
                            ? 'bg-amber-50 border-amber-500 text-amber-950 font-black shadow-xs ring-1 ring-amber-500'
                            : cat === 'B'
                            ? 'bg-blue-50 border-blue-500 text-blue-950 font-black shadow-xs ring-1 ring-blue-500'
                            : 'bg-emerald-50 border-emerald-500 text-emerald-950 font-black shadow-xs ring-1 ring-emerald-500'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-sm font-black">Category {cat}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        {cat === 'C' ? 'Tier C' : cat === 'B' ? 'Tier B' : 'Tier F'}
                      </div>
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  The system will atomically increment the next serial for Category {regData.category} (e.g. {regData.category}-0001).
                </p>
              </div>

              {/* Optional: Short Admin Word / Code */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Short Word or Code <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g., KFP, ASAN, POKHARA"
                  value={regData.shortCode}
                  onChange={(e) => setRegData({ ...regData, shortCode: e.target.value.toUpperCase() })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono uppercase text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                />
              </div>

              {/* Optional: Phone Number */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Phone Number <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g., 9841234567"
                  value={regData.phone}
                  onChange={(e) => setRegData({ ...regData, phone: e.target.value })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                />
              </div>

              {/* Optional: Opening Outstanding Balance */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Opening Balance (NPR) <span className="text-slate-400 font-normal">(Prior ledger debt or balance due)</span>
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={regData.openingBalanceNpr || ''}
                  onChange={(e) => setRegData({ ...regData, openingBalanceNpr: Math.max(0, parseFloat(e.target.value) || 0) })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                />
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Initial balance owed by customer prior to this system. Added to their net balance due.
                </p>
              </div>

              {/* Optional: Short Note */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Short Note <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g., Wholesale denim buyer, prompt payment via cash"
                  value={regData.notes}
                  onChange={(e) => setRegData({ ...regData, notes: e.target.value })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                />
              </div>

              {/* Form Action Button */}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsRegisterModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 font-semibold rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRegistering}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold rounded-xl transition-colors flex items-center gap-2 cursor-pointer shadow-xs"
                >
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  <span>{isRegistering ? 'Generating Serial...' : 'Save Customer & Generate Serial'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --------------------------------------------------------------------- */}
      {/* 2. SERIAL GENERATED SUCCESS RESULT MODAL                              */}
      {/* --------------------------------------------------------------------- */}
      {generatedSerialResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 text-center space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="w-14 h-14 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto">
              <Check className="w-8 h-8 stroke-[2.5]" />
            </div>

            <div>
              <h3 className="text-lg font-bold text-slate-900">Serial Code Generated!</h3>
              <p className="text-xs text-slate-500 mt-1">
                Customer <strong className="text-slate-800">{generatedSerialResult.customer.name}</strong> registered under Category {generatedSerialResult.customer.category}.
              </p>
            </div>

            {/* Generated Serial Highlight Box */}
            <div className="bg-slate-900 text-white p-5 rounded-2xl space-y-2 border border-slate-800 shadow-inner">
              <span className="text-[11px] font-bold text-amber-400 uppercase tracking-widest block">
                ISSUED USER SERIAL NUMBER
              </span>
              <div className="text-3xl font-mono font-black tracking-wider text-white">
                {generatedSerialResult.serialNumber}
              </div>
              <div className="pt-1 flex items-center justify-center gap-2">
                <span className="text-xs text-slate-300">4-Digit Customer Code:</span>
                <span className="font-mono text-sm font-bold text-amber-300 bg-slate-800 px-2 py-0.5 rounded border border-slate-700">
                  {generatedSerialResult.customer.fourDigitCode || '—'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Password securely salted &amp; hashed. Share this Serial ID with the client for portal login.
              </p>
            </div>

            {/* Actions */}
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                onClick={() => handleCopySerial(generatedSerialResult.serialNumber)}
                className="flex-1 py-2.5 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs"
              >
                {copiedSerial ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedSerial ? 'Copied to Clipboard!' : 'Copy Serial'}</span>
              </button>

              <button
                onClick={() => {
                  const cust = generatedSerialResult.customer;
                  setGeneratedSerialResult(null);
                  setProfileCustomer(cust);
                  setProfileActiveTab('overview');
                }}
                className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl transition-colors cursor-pointer"
              >
                View Customer Profile
              </button>
            </div>

            <button
              onClick={() => setGeneratedSerialResult(null)}
              className="text-xs text-slate-400 hover:text-slate-600 block mx-auto underline cursor-pointer"
            >
              Done & Close
            </button>
          </div>
        </div>
      )}

      {/* --------------------------------------------------------------------- */}
      {/* 3. CUSTOMER PROFILE MODAL (4 TABS: OVERVIEW, BILLING, ORDERS, STATEMENT)*/}
      {/* --------------------------------------------------------------------- */}
      {liveProfileCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#143f2c]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-[#d8d1c2]">
            {/* Header */}
            <div className="p-5 border-b border-[#d8d1c2] bg-[#efebe0]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#143f2c] text-white flex items-center justify-center font-bold text-base shrink-0">
                  {liveProfileCustomer.category}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-[#143f2c]">{liveProfileCustomer.name}</h3>
                    <span className="font-mono text-xs font-bold bg-white px-2 py-0.5 rounded border border-[#d8d1c2] text-[#143f2c]">
                      {liveProfileCustomer.serialNumber || 'No Serial'}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        liveProfileCustomer.isArchived
                          ? 'bg-slate-200 text-slate-800'
                          : liveProfileCustomer.approvalStatus === 'pending'
                          ? 'bg-amber-100 text-amber-800'
                          : liveProfileCustomer.approvalStatus === 'rejected'
                          ? 'bg-rose-100 text-rose-800'
                          : liveProfileCustomer.status === 'suspended'
                          ? 'bg-orange-100 text-orange-800'
                          : liveProfileCustomer.status === 'inactive'
                          ? 'bg-slate-100 text-slate-700'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {liveProfileCustomer.isArchived
                        ? 'Archived'
                        : liveProfileCustomer.approvalStatus === 'pending'
                        ? 'Pending Approval'
                        : liveProfileCustomer.approvalStatus === 'rejected'
                        ? 'Rejected'
                        : liveProfileCustomer.status === 'suspended'
                        ? 'Suspended (On Hold)'
                        : liveProfileCustomer.status === 'inactive'
                        ? 'Inactive'
                        : 'Active'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Category {liveProfileCustomer.category} Wholesale Buyer · Registered{' '}
                    {liveProfileCustomer.registrationDate
                      ? new Date(liveProfileCustomer.registrationDate).toLocaleDateString('en-GB')
                      : '—'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {liveProfileCustomer.isArchived ? (
                  <button
                    type="button"
                    disabled={isUpdatingCustomerStatus === liveProfileCustomer.id}
                    onClick={() => handleUnarchiveCustomer(liveProfileCustomer)}
                    className="px-3 py-1.5 text-xs font-bold rounded-lg bg-[#143f2c] text-white hover:bg-[#143f2c]/90 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    Restore Account
                  </button>
                ) : (
                  <>
                    {(liveProfileCustomer.approvalStatus !== 'approved' ||
                      liveProfileCustomer.status === 'inactive') && (
                      <button
                        type="button"
                        disabled={isUpdatingCustomerStatus === liveProfileCustomer.id}
                        onClick={() => handleApproveCustomer(liveProfileCustomer)}
                        className="px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer transition-colors disabled:opacity-50"
                      >
                        Approve
                      </button>
                    )}
                    {liveProfileCustomer.approvalStatus !== 'rejected' && (
                      <button
                        type="button"
                        disabled={isUpdatingCustomerStatus === liveProfileCustomer.id}
                        onClick={() => handleRejectCustomer(liveProfileCustomer)}
                        className="px-3 py-1.5 text-xs font-bold rounded-lg bg-rose-50 border border-rose-300 text-rose-800 hover:bg-rose-100 cursor-pointer transition-colors disabled:opacity-50"
                      >
                        Reject
                      </button>
                    )}
                    {liveProfileCustomer.status === 'suspended' ? (
                      <button
                        type="button"
                        disabled={isUpdatingCustomerStatus === liveProfileCustomer.id}
                        onClick={() => handleReactivateCustomer(liveProfileCustomer)}
                        className="px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 cursor-pointer transition-colors disabled:opacity-50"
                      >
                        Reactivate
                      </button>
                    ) : (
                      liveProfileCustomer.approvalStatus !== 'rejected' && (
                        <button
                          type="button"
                          disabled={isUpdatingCustomerStatus === liveProfileCustomer.id}
                          onClick={() => handleSuspendCustomer(liveProfileCustomer)}
                          className="px-3 py-1.5 text-xs font-bold rounded-lg bg-orange-50 border border-orange-300 text-orange-800 hover:bg-orange-100 cursor-pointer transition-colors disabled:opacity-50"
                        >
                          Suspend
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      disabled={isUpdatingCustomerStatus === liveProfileCustomer.id}
                      onClick={() => setArchiveConfirmTarget(liveProfileCustomer)}
                      className="px-3 py-1.5 text-xs font-bold rounded-lg bg-white border border-[#d8d1c2] text-[#143f2c] hover:bg-[#efebe0] cursor-pointer transition-colors disabled:opacity-50"
                    >
                      Archive
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setProfileCustomer(null)}
                  className="text-slate-400 hover:text-slate-700 text-xl font-bold p-1 cursor-pointer ml-1"
                  aria-label="Close customer profile"
                >
                  &times;
                </button>
              </div>
            </div>

            {/* 4 Tabs Bar */}
            <div className="flex border-b border-[#d8d1c2] bg-white px-5 gap-4 text-xs font-bold overflow-x-auto">
              {[
                { id: 'overview', label: 'Overview' },
                { id: 'billing', label: `Billing History (${profileSales.length})` },
                { id: 'orders', label: `Storefront Orders (${profileOrders.length})` },
                { id: 'statement', label: 'Account Statement' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setProfileActiveTab(tab.id as any)}
                  className={`py-3 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    profileActiveTab === tab.id
                      ? 'border-[#143f2c] text-[#143f2c]'
                      : 'border-transparent text-slate-500 hover:text-[#143f2c]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Tab Body */}
            <div className="p-6 overflow-y-auto flex-1 space-y-4 text-xs">
              {/* Tab 1: Overview */}
              {profileActiveTab === 'overview' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-[#efebe0] p-4 rounded-xl space-y-2 border border-[#d8d1c2]">
                    <span className="font-bold text-[#143f2c] text-[11px] uppercase tracking-wider block">
                      Account & Access Details
                    </span>
                    <div className="flex justify-between py-1 border-b border-[#d8d1c2]">
                      <span className="text-slate-500">Serial Code:</span>
                      <strong className="font-mono text-[#143f2c]">{liveProfileCustomer.serialNumber || '—'}</strong>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#d8d1c2]">
                      <span className="text-slate-500">4-Digit Customer Code:</span>
                      <strong className="font-mono text-[#143f2c] font-bold bg-[#efebe0] px-2 py-0.5 rounded border border-[#c6a87b]/20">
                        {liveProfileCustomer.fourDigitCode || '—'}
                      </strong>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#d8d1c2]">
                      <span className="text-slate-500">Assigned Category:</span>
                      <strong className="text-[#143f2c]">Category {liveProfileCustomer.category}</strong>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#d8d1c2]">
                      <span className="text-slate-500">Admin Short Code:</span>
                      <strong className="font-mono text-[#143f2c]">{liveProfileCustomer.shortCode || '—'}</strong>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#d8d1c2]">
                      <span className="text-slate-500">Tree-Line Head:</span>
                      <strong className="text-[#143f2c]">
                        {liveProfileCustomer.treeLineHeadName || liveProfileCustomer.treeLineHeadCode || '—'}
                      </strong>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#d8d1c2]">
                      <span className="text-slate-500">Tree-Line Alphabet:</span>
                      <strong className="font-mono text-[#143f2c]">
                        {liveProfileCustomer.treeLineAlphabet || '—'}
                      </strong>
                    </div>
                    <div className="flex justify-between py-1">
                      <span className="text-slate-500">Access Status:</span>
                      <strong
                        className={
                          liveProfileCustomer.isArchived ||
                          liveProfileCustomer.approvalStatus === 'rejected' ||
                          liveProfileCustomer.status === 'suspended' ||
                          liveProfileCustomer.status === 'inactive'
                            ? 'text-rose-700'
                            : liveProfileCustomer.approvalStatus === 'pending'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }
                      >
                        {liveProfileCustomer.isArchived
                          ? 'Soft Archived'
                          : liveProfileCustomer.approvalStatus === 'pending'
                          ? 'Pending Admin Approval'
                          : liveProfileCustomer.approvalStatus === 'rejected'
                          ? 'Rejected'
                          : liveProfileCustomer.status === 'suspended'
                          ? 'Suspended (On Hold)'
                          : liveProfileCustomer.status === 'inactive'
                          ? 'Inactive'
                          : 'Active & Authorized'}
                      </strong>
                    </div>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl space-y-2 border border-slate-100">
                    <span className="font-bold text-slate-500 text-[11px] uppercase tracking-wider block">
                      Contact & Business Info
                    </span>
                    <div className="flex justify-between py-1 border-b border-slate-200/60">
                      <span className="text-slate-500">Business Name:</span>
                      <strong className="text-slate-900">{liveProfileCustomer.businessName || '—'}</strong>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-200/60">
                      <span className="text-slate-500">Phone Number:</span>
                      <strong className="font-mono text-slate-900">{liveProfileCustomer.phone || '—'}</strong>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-200/60">
                      <span className="text-slate-500">PAN / VAT:</span>
                      <strong className="font-mono text-slate-900">{liveProfileCustomer.panVat || '—'}</strong>
                    </div>
                    <div className="flex justify-between py-1">
                      <span className="text-slate-500">Location:</span>
                      <strong className="text-slate-900">
                        {[liveProfileCustomer.city, liveProfileCustomer.address].filter(Boolean).join(', ') || '—'}
                      </strong>
                    </div>
                  </div>

                  {/* Customer Financial Ledger Summary */}
                  <div className="sm:col-span-2 bg-gradient-to-br from-slate-900 to-indigo-950 p-4 rounded-2xl text-white border border-slate-800 shadow-md">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-amber-400 block mb-2">
                      Authoritative Ledger Balance Summary
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div className="bg-white/10 p-2.5 rounded-xl border border-white/10">
                        <span className="text-[10px] text-slate-300 block">Opening Balance</span>
                        <span className="text-xs font-bold font-mono text-white mt-0.5 block">
                          {formatNpr(liveProfileCustomer.openingBalanceNpr || 0)}
                        </span>
                      </div>
                      <div className="bg-white/10 p-2.5 rounded-xl border border-white/10">
                        <span className="text-[10px] text-slate-300 block">Total Invoiced</span>
                        <span className="text-xs font-bold font-mono text-white mt-0.5 block">
                          {formatNpr(customerFinancialMap[liveProfileCustomer.id]?.totalInvoiced || 0)}
                        </span>
                      </div>
                      <div className="bg-white/10 p-2.5 rounded-xl border border-white/10">
                        <span className="text-[10px] text-emerald-300 block">Payments Recorded</span>
                        <span className="text-xs font-bold font-mono text-emerald-300 mt-0.5 block">
                          {formatNpr(customerFinancialMap[liveProfileCustomer.id]?.totalPaid || 0)}
                        </span>
                      </div>
                      <div className="bg-white/10 p-2.5 rounded-xl border border-white/10">
                        <span className="text-[10px] text-amber-300 block">Unallocated Advances</span>
                        <span className="text-xs font-bold font-mono text-amber-300 mt-0.5 block">
                          {formatNpr(customerFinancialMap[liveProfileCustomer.id]?.unallocatedAdvance || 0)}
                        </span>
                      </div>
                      <div className="bg-white/10 p-2.5 rounded-xl border border-white/10 col-span-2 sm:col-span-1">
                        <span className="text-[10px] text-rose-300 block font-bold">Net Balance Due</span>
                        <span className="text-sm font-black font-mono text-rose-300 mt-0.5 block">
                          {formatNpr(customerFinancialMap[liveProfileCustomer.id]?.balanceDue || 0)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {liveProfileCustomer.notes && (
                    <div className="sm:col-span-2 bg-slate-50 p-3 rounded-xl border border-slate-100">
                      <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                        Administrator Notes:
                      </span>
                      <p className="text-slate-700 italic">{liveProfileCustomer.notes}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2: Billing History */}
              {profileActiveTab === 'billing' && (
                <div className="space-y-3">
                  {profileSales.length === 0 ? (
                    <div className="py-8 text-center text-slate-400">
                      No billing invoices recorded for this customer yet.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 font-semibold text-[11px]">
                          <th className="pb-2">Invoice #</th>
                          <th className="pb-2">Date</th>
                          <th className="pb-2 text-right">Items</th>
                          <th className="pb-2 text-right">Amount</th>
                          <th className="pb-2 text-center">Status</th>
                          <th className="pb-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {profileSales.map((s) => (
                          <tr key={s.id} className="hover:bg-slate-50">
                            <td className="py-2.5 font-mono font-bold text-slate-900">{s.invoiceNumber}</td>
                            <td className="py-2.5 text-slate-600">
                              {new Date(s.timestamp).toLocaleDateString('en-GB', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </td>
                            <td className="py-2.5 text-right font-mono text-slate-700">
                              {s.items.reduce((acc, it) => acc + it.quantity, 0)} pcs
                            </td>
                            <td className="py-2.5 text-right font-mono font-bold text-slate-900">
                              {formatNpr(s.grandTotal)}
                            </td>
                            <td className="py-2.5 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  s.paymentStatus === 'paid' || s.status === 'completed'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {s.paymentStatus ? s.paymentStatus.toUpperCase() : s.status}
                              </span>
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleOpenInvoicePayment(s)}
                                className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-[11px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                              >
                                <CreditCard className="w-3 h-3 text-emerald-200" />
                                <span>Record Payment</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {/* Tab 3: Storefront Orders */}
              {profileActiveTab === 'orders' && (
                <div className="space-y-3">
                  {profileOrders.length === 0 ? (
                    <div className="py-8 text-center text-slate-400">
                      No storefront orders placed under serial code {liveProfileCustomer.serialNumber}.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 font-semibold text-[11px]">
                          <th className="pb-2">Order #</th>
                          <th className="pb-2">Submitted</th>
                          <th className="pb-2 text-right">Items</th>
                          <th className="pb-2 text-right">Order Total</th>
                          <th className="pb-2 text-center">Workflow Status</th>
                          <th className="pb-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {profileOrders.map((o) => (
                          <tr key={o.id} className="hover:bg-slate-50">
                            <td className="py-2.5 font-mono font-bold text-slate-900">{o.orderNumber}</td>
                            <td className="py-2.5 text-slate-600">
                              {new Date(o.submissionDate).toLocaleDateString('en-GB')}
                            </td>
                            <td className="py-2.5 text-right font-mono text-slate-700">
                              {o.items.reduce((acc: number, it: any) => acc + (it.requestedQuantity || 0), 0)} pcs
                            </td>
                            <td className="py-2.5 text-right font-mono font-bold text-slate-900">
                              {formatNpr(o.grandTotal)}
                            </td>
                            <td className="py-2.5 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  o.status === 'Billed'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : o.status === 'Approved'
                                    ? 'bg-blue-100 text-blue-800'
                                    : o.status === 'Pending Approval'
                                    ? 'bg-amber-100 text-amber-800'
                                    : o.status === 'Dispatched'
                                    ? 'bg-purple-100 text-purple-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {o.status}
                              </span>
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleOpenOrderReview(o)}
                                className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                              >
                                <FileText className="w-3 h-3 text-amber-400" />
                                <span>Review & Bill</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {/* Tab 4: Account Statement */}
              {profileActiveTab === 'statement' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/60">
                      <span className="text-[11px] text-slate-500 block">Total Lifetime Purchases</span>
                      <strong className="text-base font-mono font-black text-slate-900 mt-1 block">
                        {formatNpr(profileStatement.totalSpent)}
                      </strong>
                    </div>
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/60">
                      <span className="text-[11px] text-slate-500 block">Completed Sales</span>
                      <strong className="text-base font-mono font-black text-slate-900 mt-1 block">
                        {profileStatement.completedCount}
                      </strong>
                    </div>
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/60">
                      <span className="text-[11px] text-slate-500 block">Average Bill Value</span>
                      <strong className="text-base font-mono font-black text-slate-900 mt-1 block">
                        {formatNpr(profileStatement.avgBill)}
                      </strong>
                    </div>
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/60">
                      <span className="text-[11px] text-slate-500 block">Last Active</span>
                      <strong className="text-xs font-mono font-bold text-slate-900 mt-1 block">
                        {profileStatement.lastDate
                          ? new Date(profileStatement.lastDate).toLocaleDateString('en-GB')
                          : 'No sales yet'}
                      </strong>
                    </div>
                  </div>

                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
                    <strong>Wholesale Terms:</strong> Customer records, billing invoices, and order logs remain permanently preserved in local IndexedDB storage even if storefront access is deactivated.
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                onClick={() => setProfileCustomer(null)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs cursor-pointer"
              >
                Close Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --------------------------------------------------------------------- */}
      {/* 4. EDIT EXISTING CUSTOMER MODAL                                      */}
      {/* --------------------------------------------------------------------- */}
      {editingCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Edit Customer Information</h3>
              <button
                onClick={() => setEditingCustomer(null)}
                className="text-slate-400 hover:text-slate-700 font-bold text-lg cursor-pointer"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-900 mb-1">Customer Name *</label>
                <input
                  type="text"
                  required
                  value={editFormData.name}
                  onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category Tier</label>
                  <select
                    value={editFormData.category}
                    onChange={(e) => setEditFormData({ ...editFormData, category: e.target.value as any })}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900"
                  >
                    <option value="C">Category C</option>
                    <option value="B">Category B</option>
                    <option value="F">Category F</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Admin Code</label>
                  <input
                    type="text"
                    value={editFormData.shortCode}
                    onChange={(e) => setEditFormData({ ...editFormData, shortCode: e.target.value.toUpperCase() })}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Business Name</label>
                <input
                  type="text"
                  value={editFormData.businessName}
                  onChange={(e) => setEditFormData({ ...editFormData, businessName: e.target.value })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phone Number</label>
                <input
                  type="text"
                  value={editFormData.phone}
                  onChange={(e) => setEditFormData({ ...editFormData, phone: e.target.value })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Opening Balance (NPR) <span className="text-slate-400 font-normal">(Prior Ledger Debt)</span>
                </label>
                <input
                  type="number"
                  min="0"
                  value={editFormData.openingBalanceNpr || ''}
                  onChange={(e) => setEditFormData({ ...editFormData, openingBalanceNpr: Math.max(0, parseFloat(e.target.value) || 0) })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={editFormData.notes}
                  onChange={(e) => setEditFormData({ ...editFormData, notes: e.target.value })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCustomer(null)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 font-semibold rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          ORDER REVIEW, APPROVAL, FINALIZATION & DISPATCH MODAL
         ───────────────────────────────────────────────────────────── */}
      {selectedOrderForReview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-3xl w-full shadow-2xl overflow-hidden my-6">
            {/* Header */}
            <div className="p-5 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white flex items-center justify-between border-b border-slate-700">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center border border-white/10">
                  <ShoppingBag className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold font-mono tracking-tight text-white">
                      Order #{selectedOrderForReview.orderNumber}
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        selectedOrderForReview.status === 'Billed'
                          ? 'bg-emerald-500 text-white'
                          : selectedOrderForReview.status === 'Approved'
                          ? 'bg-blue-500 text-white'
                          : selectedOrderForReview.status === 'Dispatched'
                          ? 'bg-purple-500 text-white'
                          : selectedOrderForReview.status === 'Rejected'
                          ? 'bg-rose-500 text-white'
                          : 'bg-amber-500 text-slate-950'
                      }`}
                    >
                      {selectedOrderForReview.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Customer: <span className="font-semibold text-white">{selectedOrderForReview.customerName}</span> · Serial: <span className="font-mono text-amber-300 font-bold">{selectedOrderForReview.userNumber}</span>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedOrderForReview(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Notification / Feedback Banner */}
            {orderReviewActionNotice && (
              <div className="p-3 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-800 flex items-center gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{orderReviewActionNotice}</span>
              </div>
            )}
            {orderReviewError && (
              <div className="p-3 bg-rose-50 border-b border-rose-200 text-xs text-rose-800 flex items-center gap-2 font-medium">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{orderReviewError}</span>
              </div>
            )}

            {/* Body */}
            <div className="p-5 space-y-4 max-h-[68vh] overflow-y-auto">
              {/* Order Meta Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Submitted</span>
                  <span className="text-xs font-semibold text-slate-800 block mt-0.5">
                    {new Date(selectedOrderForReview.submissionDate).toLocaleString('en-GB')}
                  </span>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Items</span>
                  <span className="text-xs font-bold text-slate-800 font-mono block mt-0.5">
                    {selectedOrderForReview.items.reduce((acc, it) => acc + (editableApprovedQtys[it.id] ?? it.requestedQuantity), 0)} pcs
                  </span>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Calculated Total</span>
                  <span className="text-xs font-bold text-slate-900 font-mono block mt-0.5">
                    {formatNpr(
                      selectedOrderForReview.items.reduce((acc, it) => {
                        const qty = editableApprovedQtys[it.id] ?? it.requestedQuantity;
                        const price = editableUnitPrices[it.id] ?? it.unitPrice;
                        return acc + qty * price;
                      }, 0) * 1.13
                    )}
                  </span>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Invoice Status</span>
                  <span className="text-xs font-bold text-slate-800 block mt-0.5">
                    {selectedOrderForReview.invoiceNumber ? (
                      <span className="text-emerald-700 font-mono">#{selectedOrderForReview.invoiceNumber}</span>
                    ) : (
                      <span className="text-slate-400">Not Invoiced</span>
                    )}
                  </span>
                </div>
              </div>

              {/* Items Table */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Ordered Products ({selectedOrderForReview.items.length})
                  </h3>
                  {selectedOrderForReview.status === 'Pending Approval' && (
                    <span className="text-[11px] text-amber-600 font-medium">
                      * You can adjust approved quantities and unit prices before approval.
                    </span>
                  )}
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-slate-600 font-semibold border-b border-slate-200">
                      <tr>
                        <th className="p-2.5">Item / Spec</th>
                        <th className="p-2.5 text-center">Color & Size</th>
                        <th className="p-2.5 text-center">Req. Qty</th>
                        <th className="p-2.5 text-center w-24">Appr. Qty</th>
                        <th className="p-2.5 text-right w-28">Unit Price</th>
                        <th className="p-2.5 text-right">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedOrderForReview.items.map((item) => {
                        const approvedQty = editableApprovedQtys[item.id] !== undefined ? editableApprovedQtys[item.id] : (item.approvedQuantity || item.requestedQuantity);
                        const unitPrice = editableUnitPrices[item.id] !== undefined ? editableUnitPrices[item.id] : item.unitPrice;
                        const lineTotal = approvedQty * unitPrice;
                        const canEdit = selectedOrderForReview.status === 'Pending Approval';

                        return (
                          <tr key={item.id} className="hover:bg-slate-50">
                            <td className="p-2.5">
                              <span className="font-bold text-slate-900 block">{item.productName}</span>
                              <span className="text-[10px] text-slate-400 font-mono">{item.sku}</span>
                            </td>
                            <td className="p-2.5 text-center">
                              <span className="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-[10px] font-medium mr-1">
                                {item.color}
                              </span>
                              <span className="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-[10px] font-bold">
                                {item.size}
                              </span>
                            </td>
                            <td className="p-2.5 text-center font-mono font-medium text-slate-600">
                              {item.requestedQuantity}
                            </td>
                            <td className="p-2.5 text-center">
                              {canEdit ? (
                                <input
                                  type="number"
                                  min="0"
                                  value={approvedQty}
                                  onChange={(e) =>
                                    setEditableApprovedQtys({
                                      ...editableApprovedQtys,
                                      [item.id]: Math.max(0, parseInt(e.target.value) || 0),
                                    })
                                  }
                                  className="w-16 px-1.5 py-1 text-center font-mono font-bold bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-slate-900 text-xs"
                                />
                              ) : (
                                <span className="font-mono font-bold text-slate-900">{approvedQty}</span>
                              )}
                            </td>
                            <td className="p-2.5 text-right">
                              {canEdit ? (
                                <input
                                  type="number"
                                  min="0"
                                  value={unitPrice}
                                  onChange={(e) =>
                                    setEditableUnitPrices({
                                      ...editableUnitPrices,
                                      [item.id]: Math.max(0, parseInt(e.target.value) || 0),
                                    })
                                  }
                                  className="w-20 px-1.5 py-1 text-right font-mono font-bold bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-slate-900 text-xs"
                                />
                              ) : (
                                <span className="font-mono font-bold text-slate-800">{formatNpr(unitPrice)}</span>
                              )}
                            </td>
                            <td className="p-2.5 text-right font-mono font-bold text-slate-900">
                              {formatNpr(lineTotal)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Financial Calculation Summary */}
              {(() => {
                const subtotal = selectedOrderForReview.items.reduce((acc, it) => {
                  const qty = editableApprovedQtys[it.id] !== undefined ? editableApprovedQtys[it.id] : (it.approvedQuantity || it.requestedQuantity);
                  const price = editableUnitPrices[it.id] !== undefined ? editableUnitPrices[it.id] : it.unitPrice;
                  return acc + qty * price;
                }, 0);
                const gstRate = settings.taxEnabled ? (settings.defaultVatPercent ?? 13) : 0;
                const gst = Math.round((subtotal * gstRate) / 100);
                const grandTotal = subtotal + gst;

                return (
                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs space-y-1.5 max-w-sm ml-auto">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal:</span>
                      <span className="font-mono font-semibold">{formatNpr(subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Applicable GST ({gstRate}%):</span>
                      <span className="font-mono font-semibold">{formatNpr(gst)}</span>
                    </div>
                    <div className="flex justify-between text-slate-900 font-bold border-t border-slate-200 pt-1.5 text-sm">
                      <span>Grand Total:</span>
                      <span className="font-mono text-emerald-800">{formatNpr(grandTotal)}</span>
                    </div>
                  </div>
                );
              })()}

              {/* Dispatch Info if Dispatched */}
              {selectedOrderForReview.trackingNumber && (
                <div className="p-3 bg-purple-50 border border-purple-200 rounded-xl text-xs text-purple-900 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-purple-700" />
                    <span>Dispatch Details</span>
                  </div>
                  <p>Transporter: <strong>{selectedOrderForReview.transporterName || 'Cargo'}</strong></p>
                  <p>Bilty / Tracking #: <strong className="font-mono">{selectedOrderForReview.trackingNumber}</strong></p>
                  {selectedOrderForReview.dispatchedDate && (
                    <p className="text-[11px] text-purple-700">Dispatched on: {new Date(selectedOrderForReview.dispatchedDate).toLocaleString('en-GB')}</p>
                  )}
                </div>
              )}
            </div>

            {/* Inline Reject / Dispatch Forms inside Modal (No browser prompts) */}
            {orderRejectMode && (
              <div className="px-5 py-3.5 bg-rose-50 border-t border-rose-200 space-y-2.5">
                <div className="text-xs font-bold text-rose-900">Reject Order #{selectedOrderForReview.orderNumber}</div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={orderRejectReason}
                    onChange={(e) => setOrderRejectReason(e.target.value)}
                    placeholder="Enter rejection reason (optional)..."
                    className="flex-1 bg-white border border-rose-300 rounded-xl px-3 py-2 text-xs text-slate-900"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOrderRejectMode(false)}
                      className="px-3 py-2 bg-white border border-slate-300 text-slate-700 font-semibold rounded-xl text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmRejectOrder}
                      className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs cursor-pointer"
                    >
                      Confirm Reject
                    </button>
                  </div>
                </div>
              </div>
            )}

            {orderDispatchMode && (
              <div className="px-5 py-3.5 bg-[#efebe0] border-t border-[#d8d1c2] space-y-2.5">
                <div className="text-xs font-bold text-[#143f2c]">Dispatch Order #{selectedOrderForReview.orderNumber}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={dispatchTransporter}
                    onChange={(e) => setDispatchTransporter(e.target.value)}
                    placeholder="Cargo / Transporter name"
                    className="bg-white border border-[#d8d1c2] rounded-xl px-3 py-2 text-xs text-[#26364A]"
                  />
                  <input
                    type="text"
                    value={dispatchTracking}
                    onChange={(e) => setDispatchTracking(e.target.value)}
                    placeholder="Bilty / Tracking Number"
                    className="bg-white border border-[#d8d1c2] rounded-xl px-3 py-2 text-xs font-mono text-[#26364A]"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setOrderDispatchMode(false)}
                    className="px-3 py-2 bg-white border border-slate-300 text-slate-700 font-semibold rounded-xl text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDispatchOrder}
                    className="px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold rounded-xl text-xs cursor-pointer"
                  >
                    Confirm Dispatch
                  </button>
                </div>
              </div>
            )}

            {/* Footer Action Buttons */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setSelectedOrderForReview(null)}
                className="px-4 py-2 border border-slate-300 text-slate-700 font-semibold rounded-xl text-xs hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {selectedOrderForReview.status === 'Pending Approval' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setOrderDispatchMode(false);
                        setOrderRejectMode(true);
                      }}
                      className="px-3.5 py-2 bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 font-bold text-xs rounded-xl cursor-pointer"
                    >
                      Reject Order
                    </button>
                    <button
                      type="button"
                      onClick={handleApproveOrder}
                      className="px-4 py-2 bg-[#c6a87b] hover:bg-[#143f2c] text-[#143f2c] hover:text-[#efebe0] font-bold text-xs rounded-xl cursor-pointer flex items-center gap-1.5 shadow-sm"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Approve Order</span>
                    </button>
                  </>
                )}

                {selectedOrderForReview.status === 'Approved' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setOrderDispatchMode(false);
                        setOrderRejectMode(true);
                      }}
                      className="px-3.5 py-2 bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 font-bold text-xs rounded-xl cursor-pointer"
                    >
                      Reject Order
                    </button>
                    {onStartSaleForCustomer && (
                      <button
                        type="button"
                        onClick={() => {
                          const order = selectedOrderForReview;
                          setSelectedOrderForReview(null);
                          onStartSaleForCustomer(order);
                        }}
                        className="px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold text-xs rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <CreditCard className="w-4 h-4" />
                        <span>Open in POS Counter</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isFinalizingOrder}
                      onClick={handleFinalizeAndGenerateBill}
                      className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs rounded-xl cursor-pointer flex items-center gap-1.5 shadow-md"
                    >
                      <Receipt className="w-4 h-4" />
                      <span>{isFinalizingOrder ? 'Billing...' : 'Finalize Order & Generate Bill'}</span>
                    </button>
                  </>
                )}

                {selectedOrderForReview.status === 'Billed' && (
                  <>
                    {/* Record Payment Button */}
                    <button
                      type="button"
                      onClick={() => {
                        const linkedSale = sales.find((s) => s.orderNumber === selectedOrderForReview.orderNumber || s.invoiceNumber === selectedOrderForReview.invoiceNumber);
                        if (linkedSale) {
                          handleOpenInvoicePayment(linkedSale);
                        } else {
                          setOrderReviewActionNotice(`Invoice #${selectedOrderForReview.invoiceNumber} recorded. Visit Billing History tab in Customer Profile to record payments.`);
                        }
                      }}
                      className="px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs rounded-xl cursor-pointer flex items-center gap-1.5"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>Record Bill Payment</span>
                    </button>
                    {/* Dispatch Button */}
                    <button
                      type="button"
                      onClick={() => {
                        setOrderRejectMode(false);
                        setOrderDispatchMode(true);
                      }}
                      className="px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold text-xs rounded-xl cursor-pointer flex items-center gap-1.5"
                    >
                      <Truck className="w-4 h-4" />
                      <span>Dispatch Order</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          CONFIRMED BILL PAYMENT RECORDING MODAL
         ───────────────────────────────────────────────────────────── */}
      {paymentTargetInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="p-5 bg-gradient-to-r from-emerald-900 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center border border-white/10">
                  <CreditCard className="w-5 h-5 text-emerald-400" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">Record Confirmed Payment</h2>
                  <p className="text-xs text-emerald-200">
                    Invoice #{paymentTargetInvoice.invoiceNumber} · {paymentTargetInvoice.customerName}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setPaymentTargetInvoice(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-emerald-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body Form */}
            <form onSubmit={handleSubmitInvoicePayment} className="p-5 space-y-4">
              {paymentSuccessNotice && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{paymentSuccessNotice}</span>
                </div>
              )}

              {payError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{payError}</span>
                </div>
              )}

              {/* Invoice Balance Summary */}
              <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 grid grid-cols-3 gap-2 text-center">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase block">Grand Total</span>
                  <span className="text-xs font-bold text-slate-900 font-mono mt-0.5 block">
                    {formatNpr(paymentTargetInvoice.grandTotal)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase block">Paid So Far</span>
                  <span className="text-xs font-bold text-emerald-700 font-mono mt-0.5 block">
                    {formatNpr(paymentTargetInvoice.paymentStatus === 'paid' ? paymentTargetInvoice.grandTotal : paymentTargetInvoice.amountPaid || 0)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase block">Balance Due</span>
                  <span className="text-xs font-bold text-rose-700 font-mono mt-0.5 block">
                    {formatNpr(
                      Math.max(
                        0,
                        paymentTargetInvoice.grandTotal -
                          (paymentTargetInvoice.paymentStatus === 'paid' ? paymentTargetInvoice.grandTotal : paymentTargetInvoice.amountPaid || 0)
                      )
                    )}
                  </span>
                </div>
              </div>

              {/* Payment Amount */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Payment Amount (NPR) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(Math.max(0, parseFloat(e.target.value) || 0))}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Supports partial payments, full payments, or advance installments.
                </p>
              </div>

              {/* Payment Method */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Payment Method <span className="text-rose-500">*</span>
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as any)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="fonepay_qr">FonePay QR (Instant Verification)</option>
                  <option value="bank_transfer">Bank Transfer / ConnectIPS</option>
                  <option value="cash">Cash Received at Counter</option>
                  <option value="cheque">Bank Account Payee Cheque</option>
                </select>
              </div>

              {/* Reference Number (Strictly Mandatory) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Confirmed Payment Reference / Transaction ID <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="e.g. FONEPAY-99382190 or CHQ-001289..."
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <p className="text-[10px] text-amber-700 mt-0.5">
                  Mandatory: Invoices are never marked as paid without a confirmed audit transaction reference.
                </p>
              </div>

              {/* Staff / Collector */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Recorded By Staff</label>
                  <input
                    type="text"
                    value={payStaff}
                    onChange={(e) => setPayStaff(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Payment Notes (Optional)</label>
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="e.g. 50% advance for dispatch"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              {/* Actions */}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentTargetInvoice(null)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 font-semibold rounded-xl text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingPayment}
                  className="px-5 py-2 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition-colors cursor-pointer flex items-center gap-1.5 shadow-md"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isSavingPayment ? 'Recording...' : 'Confirm & Record Payment'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-App Archive Customer Confirmation Modal (Replaces window.confirm) */}
      {archiveConfirmTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#143f2c]/70 backdrop-blur-xs">
          <div className="bg-white border border-[#d8d1c2] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#efebe0] text-[#143f2c] flex items-center justify-center shrink-0">
                <Archive className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#143f2c]">Archive Customer Account?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  <strong>{archiveConfirmTarget.name}</strong> ({archiveConfirmTarget.serialNumber || '—'}) will be soft-archived and blocked from storefront sign-in. All orders, invoices, and ledger history remain safely preserved and can be restored anytime.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#d8d1c2]">
              <button
                type="button"
                onClick={() => setArchiveConfirmTarget(null)}
                className="min-h-[40px] px-4 py-2 border border-[#d8d1c2] text-slate-700 font-semibold rounded-xl text-xs hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isUpdatingCustomerStatus === archiveConfirmTarget.id}
                onClick={handleConfirmArchiveCustomer}
                className="min-h-[40px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold rounded-xl text-xs cursor-pointer disabled:opacity-50"
              >
                {isUpdatingCustomerStatus === archiveConfirmTarget.id ? 'Archiving...' : 'Confirm Archive'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
