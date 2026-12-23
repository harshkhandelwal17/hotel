import { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import axios from 'axios';
import { format, isToday, isYesterday, isThisWeek, isThisMonth, parseISO, isWithinInterval, startOfDay, endOfDay } from 'date-fns';
import { Search, Download, TrendingUp, TrendingDown, PieChart, Users, Receipt, ArrowRight, ShieldCheck, Trash, Shirt, BookOpen, Wallet, Share2, Clock, Banknote, CheckCircle, Building, Sparkles, PlusCircle, Car, Phone, MessageCircle, Printer, FileSpreadsheet, UtensilsCrossed, ChefHat } from 'lucide-react';
import { useOutletContext, Link, useSearchParams } from 'react-router-dom';
import { useToast } from '../../components/ui/Toast';
import { apiCache } from '../../utils/apiCache';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

const PoliceReportModal = lazyWithRetry(() => import('./PoliceReportModal'));
const ShiftHandoverModal = lazyWithRetry(() => import('./ShiftHandoverModal'));
const ExpenseModal = lazyWithRetry(() => import('./ExpenseModal'));
const InvoiceModal = lazyWithRetry(() => import('../../components/InvoiceModal'));

const printRestaurantReceiptLazy = async (...args) => {
  const mod = await import('../../utils/restaurantReceiptPrint');
  return mod.printRestaurantReceipt(...args);
};
const printKitchenKOTLazy = async (...args) => {
  const mod = await import('../../utils/restaurantReceiptPrint');
  return mod.printKitchenKOT(...args);
};
const printBanquetInvoiceLazy = async (...args) => {
  const mod = await import('../../utils/banquetInvoice');
  return mod.printBanquetInvoice(...args);
};

const safeFormat = (dateVal, formatStr, fallback = 'N/A') => {
  if (!dateVal) return fallback;
  try {
    const d = new Date(dateVal);
    return isNaN(d.getTime()) ? fallback : format(d, formatStr);
  } catch (_) {
    return fallback;
  }
};

const Reports = () => {
  const toast = useToast();
  const [stays, setStays] = useState([]);
  const [payments, setPayments] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [laundryOrders, setLaundryOrders] = useState([]);
  const [restaurantOrders, setRestaurantOrders] = useState([]);
  const [banquetBookings, setBanquetBookings] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPoliceModal, setShowPoliceModal] = useState(false);
  const [showHandoverModal, setShowHandoverModal] = useState(false);
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  
  // Tabs: bookings, transactions, expenses, laundry, khata, gst, restaurant, banquet, brokers
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => searchParams.get('tab') || 'transactions');

  // Khata Summary
  const [khataSummary, setKhataSummary] = useState({
    totalMarketDue: 0,
    totalAdvanceHeld: 0,
    netBalance: 0,
    dueGuestsCount: 0,
    advanceGuestsCount: 0,
    totalCreditAccounts: 0,
    customers: []
  });
  const [khataTypeFilter, setKhataTypeFilter] = useState('all'); // all, due, advance

  // Brokers & Referral Summary
  const [brokersSummary, setBrokersSummary] = useState({
    totalBrokers: 0,
    totalBookings: 0,
    totalCommission: 0,
    totalHotelRevenue: 0,
    brokers: []
  });

  // GST Tax Ledger Filters & Modals
  const [gstClientFilter, setGstClientFilter] = useState('all'); // all, b2b, b2c
  const [gstRateFilter, setGstRateFilter] = useState('all'); // all, 12, 18, 5
  const [selectedStayForInvoice, setSelectedStayForInvoice] = useState(null);

  // Room Occupancy Report state
  const [occupancyReport, setOccupancyReport] = useState({ summary: {}, days: [] });
  const [occupancyLoading, setOccupancyLoading] = useState(false);

  // Filters
  const [dateFilter, setDateFilter] = useState(() => {
    const r = searchParams.get('range');
    return ['all', 'today', 'yesterday', 'week', 'month'].includes(r) ? r : 'all';
  });
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [customStartTime, setCustomStartTime] = useState('');
  const [customEndTime, setCustomEndTime] = useState('');
  const { globalProperty } = useOutletContext() || { globalProperty: 'all' };
  const [hostelFilter, setHostelFilter] = useState(globalProperty || 'all');
  const [searchQuery, setSearchQuery] = useState('');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('all');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('all');
  const [staffFilter, setStaffFilter] = useState('all');
  const [visibleRows, setVisibleRows] = useState(60);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    setVisibleRows(60);
  }, [activeTab, hostelFilter, dateFilter, searchQuery, paymentMethodFilter, expenseCategoryFilter, staffFilter]);

  useEffect(() => {
    const qTab = searchParams.get('tab');
    const qRange = searchParams.get('range');
    if (qTab) setActiveTab(qTab);
    if (qRange && ['all', 'today', 'yesterday', 'week', 'month'].includes(qRange)) setDateFilter(qRange);
  }, [searchParams]);

  useEffect(() => {
    if (globalProperty) setHostelFilter(globalProperty);
  }, [globalProperty]);

  async function fetchData(targetHostel = hostelFilter) {
    const seq = ++fetchSeqRef.current;
    const apiBase = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';
    const propQ = targetHostel && targetHostel !== 'all' ? `?hostel=${encodeURIComponent(targetHostel)}` : '';
    const ampQ = targetHostel && targetHostel !== 'all' ? `&hostel=${encodeURIComponent(targetHostel)}` : '';
    const cacheKey = `reports_data_${targetHostel || 'all'}`;
    const cached = apiCache.get(cacheKey);

    if (cached) {
      setStays(cached.stays || []);
      setHostels(cached.hostels || []);
      setPayments(cached.payments || []);
      setExpenses(cached.expenses || []);
      if (cached.laundryOrders) setLaundryOrders(cached.laundryOrders);
      if (cached.restaurantOrders) setRestaurantOrders(cached.restaurantOrders);
      if (cached.banquetBookings) setBanquetBookings(cached.banquetBookings);
      if (cached.khataSummary) setKhataSummary(cached.khataSummary);
      if (cached.brokersSummary) setBrokersSummary(cached.brokersSummary);
      setLoading(false);
    } else if (stays.length === 0 && payments.length === 0 && expenses.length === 0) {
      setLoading(true);
    }

    try {
      // PHASE 1: Core Financial Ledger (Stays, Hostels, Payments, Expenses) — unblocks screen immediately!
      const [staysRes, hostelsRes, paymentsRes, expensesRes] = await Promise.all([
        axios.get(`${apiBase}/api/stays?reports=true${ampQ}`).catch(() => ({ data: { data: [] } })),
        axios.get(`${apiBase}/api/hostels`).catch(() => ({ data: { data: [] } })),
        axios.get(`${apiBase}/api/payments${propQ}`).catch(() => ({ data: { data: [] } })),
        axios.get(`${apiBase}/api/expenses${propQ}`).catch(() => ({ data: { data: [] } }))
      ]);

      const coreStays = staysRes?.data?.data || [];
      const coreHostels = hostelsRes?.data?.data || [];
      const corePayments = paymentsRes?.data?.data || [];
      const coreExpenses = expensesRes?.data?.data || [];

      if (seq !== fetchSeqRef.current) return;

      setStays(coreStays);
      setHostels(coreHostels);
      setPayments(corePayments);
      setExpenses(coreExpenses);
      setLoading(false);

      // Determine enabled secondary modules & valid restaurant property ID (avoids unnecessary/400 API calls)
      const activeScopeHostels = targetHostel && targetHostel !== 'all'
        ? coreHostels.filter(h => (h._id || h) === targetHostel)
        : coreHostels;
      const hasLaundry = activeScopeHostels.some(h => Boolean(h.laundryEnabled));
      const posHostels = activeScopeHostels.filter(h => Boolean(h.restaurantPosEnabled));
      const hasBanquet = activeScopeHostels.some(h => Boolean(h.banquetEnabled));

      // PHASE 2: Background secondary tabs (Khata, Brokers, Laundry, Restaurant, Banquet) — NEVER blocks initial UI!
      const [laundryRes, khataRes, brokersRes, restaurantOrdersLoaded, banquetRes] = await Promise.all([
        hasLaundry
          ? axios.get(`${apiBase}/api/laundry${propQ}`).catch(() => ({ data: { data: [] } }))
          : Promise.resolve({ data: { data: [] } }),
        axios.get(`${apiBase}/api/guests/khata/summary${propQ}`).catch(() => ({ data: { data: null } })),
        axios.get(`${apiBase}/api/stays/brokers/summary${propQ}`).catch(() => ({ data: { data: null } })),
        posHostels.length > 0
          ? Promise.all(
              posHostels.map((h) =>
                axios
                  .get(`${apiBase}/api/restaurant/orders?hostel=${encodeURIComponent(h._id)}`)
                  .then((r) => r?.data?.data || [])
                  .catch(() => [])
              )
            ).then((lists) => lists.flat())
          : Promise.resolve([]),
        hasBanquet
          ? axios.get(`${apiBase}/api/banquet${propQ}`).catch(() => ({ data: { data: { bookings: [] } } }))
          : Promise.resolve({ data: { data: { bookings: [] } } })
      ]);

      const nextLaundry = laundryRes?.data?.data || [];
      const nextKhata = khataRes?.data?.data || null;
      const nextBrokers = brokersRes?.data?.data || null;
      const nextRest = Array.isArray(restaurantOrdersLoaded) ? restaurantOrdersLoaded : [];
      const nextBanquet = Array.isArray(banquetRes?.data?.data?.bookings) ? banquetRes.data.data.bookings : [];

      if (seq !== fetchSeqRef.current) return;

      setLaundryOrders(nextLaundry);
      setRestaurantOrders(nextRest);
      setBanquetBookings(nextBanquet);
      if (nextKhata) setKhataSummary(nextKhata);
      if (nextBrokers) setBrokersSummary(nextBrokers);

      apiCache.set(cacheKey, {
        stays: coreStays,
        hostels: coreHostels,
        payments: corePayments,
        expenses: coreExpenses,
        laundryOrders: nextLaundry,
        restaurantOrders: nextRest,
        banquetBookings: nextBanquet,
        khataSummary: nextKhata || { totalMarketDue: 0, totalAdvanceHeld: 0, netBalance: 0, dueGuestsCount: 0, advanceGuestsCount: 0, totalCreditAccounts: 0, customers: [] },
        brokersSummary: nextBrokers || { totalBrokers: 0, totalBookings: 0, totalCommission: 0, totalHotelRevenue: 0, brokers: [] }
      });
    } catch (err) {
      console.error('Reports fetch error:', err);
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    fetchData(hostelFilter);
    const onInvalidated = () => fetchData(hostelFilter);
    window.addEventListener('hotelDataInvalidated', onInvalidated);
    return () => window.removeEventListener('hotelDataInvalidated', onInvalidated);
  }, [hostelFilter]);

  // Extract list of all staff / receptionists who handled stays or payments
  const staffList = useMemo(() => {
    const map = new Map();
    payments.forEach(p => {
      const creator = p.createdBy;
      if (creator && typeof creator === 'object' && creator._id) {
        if (!map.has(creator._id)) {
          map.set(creator._id, { id: creator._id, name: creator.name || 'Staff', role: creator.role || 'Receptionist' });
        }
      }
    });
    stays.forEach(s => {
      const creator = s.createdBy;
      if (creator && typeof creator === 'object' && creator._id) {
        if (!map.has(creator._id)) {
          map.set(creator._id, { id: creator._id, name: creator.name || 'Staff', role: creator.role || 'Receptionist' });
        }
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [payments, stays]);

  // Shift preset helper
  const applyShiftPreset = (preset) => {
    setDateFilter('custom');
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const yesterday = new Date(Date.now() - 86400000);
    const yesterdayStr = format(yesterday, 'yyyy-MM-dd');

    if (preset === 'morning') {
      setCustomStart(todayStr);
      setCustomEnd(todayStr);
      setCustomStartTime('08:00');
      setCustomEndTime('16:00');
    } else if (preset === 'evening') {
      setCustomStart(todayStr);
      setCustomEnd(todayStr);
      setCustomStartTime('16:00');
      setCustomEndTime('23:59');
    } else if (preset === 'night') {
      setCustomStart(yesterdayStr);
      setCustomEnd(todayStr);
      setCustomStartTime('23:00');
      setCustomEndTime('08:00');
    } else if (preset === 'hotel24') {
      setCustomStart(yesterdayStr);
      setCustomEnd(todayStr);
      setCustomStartTime('12:00');
      setCustomEndTime('12:00');
    } else if (preset === 'todayFull') {
      setCustomStart(todayStr);
      setCustomEnd(todayStr);
      setCustomStartTime('00:00');
      setCustomEndTime('23:59');
    } else if (preset === 'clear') {
      setCustomStartTime('');
      setCustomEndTime('');
    }
  };

  // Active Date & Time Range Calculator (Exact to the minute)
  const activeDateTimeRange = useMemo(() => {
    if (dateFilter === 'today') {
      const now = new Date();
      return { start: startOfDay(now), end: endOfDay(now), label: 'Today (Full Day)' };
    }
    if (dateFilter === 'yesterday') {
      const yesterday = new Date(Date.now() - 86400000);
      return { start: startOfDay(yesterday), end: endOfDay(yesterday), label: 'Yesterday (Full Day)' };
    }
    if (dateFilter === 'week') {
      const now = new Date();
      const day = now.getDay();
      const daysFromMonday = day === 0 ? 6 : day - 1;
      const start = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysFromMonday));
      const end = endOfDay(new Date());
      return { start, end, label: 'This Week' };
    }
    if (dateFilter === 'month') {
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
      const end = endOfDay(now);
      return { start, end, label: 'This Month' };
    }
    if (dateFilter === 'custom' && customStart) {
      let start;
      if (customStartTime) {
        start = new Date(`${customStart}T${customStartTime}:00`);
      } else {
        start = startOfDay(parseISO(customStart));
      }

      let end;
      const endDateStr = customEnd || customStart;
      if (customEndTime) {
        end = new Date(`${endDateStr}T${customEndTime}:59`);
      } else {
        end = endOfDay(parseISO(endDateStr));
      }

      let label = `${format(start, 'dd MMM yyyy')}`;
      if (customStartTime) label += ` ${format(start, 'hh:mm a')}`;
      label += `  ➔  ${format(end, 'dd MMM yyyy')}`;
      if (customEndTime) label += ` ${format(end, 'hh:mm a')}`;

      return { start, end, label };
    }
    return null;
  }, [dateFilter, customStart, customEnd, customStartTime, customEndTime]);

  // Fetch Day-by-Day Room Occupancy Report when Occupancy tab is active
  useEffect(() => {
    if (activeTab !== 'occupancy') return;
    let cancelled = false;
    async function loadOccupancy() {
      setOccupancyLoading(true);
      try {
        const apiBase = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';
        const params = new URLSearchParams();
        if (hostelFilter && hostelFilter !== 'all') params.set('hostel', hostelFilter);
        if (activeDateTimeRange) {
          params.set('startDate', format(activeDateTimeRange.start, 'yyyy-MM-dd'));
          params.set('endDate', format(activeDateTimeRange.end, 'yyyy-MM-dd'));
        } else {
          // Default 30 days when 'all' time selected
          const endD = new Date();
          const startD = new Date(endD.getTime() - 29 * 86400000);
          params.set('startDate', format(startD, 'yyyy-MM-dd'));
          params.set('endDate', format(endD, 'yyyy-MM-dd'));
        }
        const res = await axios.get(`${apiBase}/api/reports/occupancy?${params.toString()}`);
        if (!cancelled && res.data?.data) {
          setOccupancyReport(res.data.data);
        }
      } catch (err) {
        console.error('Occupancy report error:', err);
      } finally {
        if (!cancelled) setOccupancyLoading(false);
      }
    }
    loadOccupancy();
    return () => { cancelled = true; };
  }, [activeTab, hostelFilter, activeDateTimeRange]);

  // Filter Stays
  const filteredStays = useMemo(() => {
    return stays.filter(stay => {
      if (hostelFilter !== 'all' && stay.hostel?._id !== hostelFilter && stay.hostel !== hostelFilter) {
        return false;
      }
      
      const searchStr = (searchQuery || '').toLowerCase();
      if (searchStr && 
          !String(stay.guest?.fullName || '').toLowerCase().includes(searchStr) && 
          !String(stay.room?.roomNumber || '').toLowerCase().includes(searchStr) &&
          !String(stay.commissionTo || '').toLowerCase().includes(searchStr)) {
        return false;
      }

      if (activeDateTimeRange) {
        const date = new Date(stay.checkInDate);
        if (date < activeDateTimeRange.start || date > activeDateTimeRange.end) return false;
      }

      if (staffFilter !== 'all') {
        const creatorId = stay.createdBy?._id || (typeof stay.createdBy === 'string' ? stay.createdBy : null);
        if (creatorId !== staffFilter) return false;
      }
      
      return true;
    }).sort((a, b) => new Date(b.checkInDate) - new Date(a.checkInDate));
  }, [stays, hostelFilter, searchQuery, activeDateTimeRange, staffFilter]);

  // Filter Payments
  const filteredPayments = useMemo(() => {
    return payments.filter(payment => {
      if (hostelFilter !== 'all' && payment.hostel?._id !== hostelFilter && payment.hostel !== hostelFilter) {
        return false;
      }
      
      const searchStr = (searchQuery || '').toLowerCase();
      if (searchStr && 
          !String(payment.guest?.fullName || '').toLowerCase().includes(searchStr) && 
          !String(payment.stay?.room?.roomNumber || '').toLowerCase().includes(searchStr) &&
          !String(payment.paymentMethod || '').toLowerCase().includes(searchStr)) {
        return false;
      }

      if (paymentMethodFilter !== 'all') {
        const method = (payment.paymentMethod || '').toLowerCase();
        if (method !== paymentMethodFilter.toLowerCase()) return false;
      }

      if (activeDateTimeRange) {
        const date = new Date(payment.paymentDate);
        if (date < activeDateTimeRange.start || date > activeDateTimeRange.end) return false;
      }

      if (staffFilter !== 'all') {
        const creatorId = payment.createdBy?._id || (typeof payment.createdBy === 'string' ? payment.createdBy : null);
        if (creatorId !== staffFilter) return false;
      }
      
      return true;
    }).sort((a, b) => new Date(b.paymentDate) - new Date(a.paymentDate));
  }, [payments, hostelFilter, searchQuery, paymentMethodFilter, activeDateTimeRange, staffFilter]);

  // Filter Expenses
  const filteredExpenses = useMemo(() => {
    return expenses.filter(exp => {
      if (hostelFilter !== 'all' && exp.hostel?._id !== hostelFilter && exp.hostel !== hostelFilter) {
        return false;
      }

      const searchStr = searchQuery.toLowerCase();
      if (searchStr && !exp.title?.toLowerCase().includes(searchStr) &&
          !exp.category?.toLowerCase().includes(searchStr) &&
          !exp.notes?.toLowerCase().includes(searchStr)) {
        return false;
      }

      if (expenseCategoryFilter !== 'all') {
        if (exp.category !== expenseCategoryFilter) return false;
      }

      if (paymentMethodFilter !== 'all') {
        const method = (exp.paymentMethod || 'Cash').toLowerCase();
        if (method !== paymentMethodFilter.toLowerCase()) return false;
      }

      if (activeDateTimeRange) {
        const date = new Date(exp.expenseDate || exp.createdAt);
        if (date < activeDateTimeRange.start || date > activeDateTimeRange.end) return false;
      }

      return true;
    }).sort((a, b) => new Date(b.expenseDate || b.createdAt) - new Date(a.expenseDate || a.createdAt));
  }, [expenses, hostelFilter, searchQuery, expenseCategoryFilter, paymentMethodFilter, activeDateTimeRange]);

  // Filter Laundry Orders
  const filteredLaundryOrders = useMemo(() => {
    return laundryOrders.filter(order => {
      if (hostelFilter !== 'all' && order.hostel?._id !== hostelFilter && order.hostel !== hostelFilter) {
        return false;
      }
      
      const searchStr = searchQuery.toLowerCase();
      if (searchStr && 
          !order.orderNumber?.toLowerCase().includes(searchStr) && 
          !order.vendorName?.toLowerCase().includes(searchStr) &&
          !order.vendorPhone?.toLowerCase().includes(searchStr)) {
        return false;
      }

      if (activeDateTimeRange) {
        const date = new Date(order.sentDate || order.createdAt);
        if (date < activeDateTimeRange.start || date > activeDateTimeRange.end) return false;
      }

      return true;
    }).sort((a, b) => new Date(b.sentDate || b.createdAt) - new Date(a.sentDate || a.createdAt));
  }, [laundryOrders, hostelFilter, searchQuery, activeDateTimeRange]);

  // Check if Laundry Module is enabled for the selected property filter
  const isLaundryEnabled = useMemo(() => {
    if (hostelFilter === 'all') {
      return hostels.some(h => Boolean(h.laundryEnabled));
    }
    const found = hostels.find(h => (h._id || h) === hostelFilter);
    return Boolean(found?.laundryEnabled);
  }, [hostels, hostelFilter]);

  useEffect(() => {
    if (activeTab === 'laundry' && !isLaundryEnabled) {
      setActiveTab('transactions');
    }
  }, [activeTab, isLaundryEnabled]);

  // Check if Restaurant POS is enabled for the selected property filter
  const isRestaurantEnabled = useMemo(() => {
    if (hostelFilter === 'all') {
      return hostels.some(h => Boolean(h.restaurantPosEnabled));
    }
    const found = hostels.find(h => (h._id || h) === hostelFilter);
    return Boolean(found?.restaurantPosEnabled);
  }, [hostels, hostelFilter]);

  // Safety switch: If user was on restaurant tab and switched to a hostel without POS, fallback to transactions
  useEffect(() => {
    if (activeTab === 'restaurant' && !isRestaurantEnabled) {
      setActiveTab('transactions');
    }
  }, [activeTab, isRestaurantEnabled]);

  // Filtered Restaurant Orders
  const filteredRestaurantOrders = useMemo(() => {
    if (!isRestaurantEnabled) return [];
    return restaurantOrders.filter(order => {
      if (hostelFilter !== 'all') {
        const oHostelId = typeof order.hostel === 'object' ? order.hostel?._id : order.hostel;
        if (oHostelId !== hostelFilter) return false;
      }
      if (order.paymentStatus === 'Cancelled') return false;

      if (paymentMethodFilter !== 'all') {
        if ((order.paymentMethod || '').toLowerCase() !== paymentMethodFilter.toLowerCase()) return false;
      }

      const searchStr = searchQuery.toLowerCase().trim();
      if (searchStr) {
        const matchOrderNo = order.orderNumber?.toLowerCase().includes(searchStr);
        const matchGuest = order.guestName?.toLowerCase().includes(searchStr);
        const matchTarget = order.tableOrRoom?.toLowerCase().includes(searchStr);
        if (!matchOrderNo && !matchGuest && !matchTarget) return false;
      }

      if (activeDateTimeRange) {
        const date = new Date(order.createdAt);
        if (date < activeDateTimeRange.start || date > activeDateTimeRange.end) return false;
      }

      return true;
    }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }, [restaurantOrders, isRestaurantEnabled, hostelFilter, paymentMethodFilter, searchQuery, activeDateTimeRange]);

  // Restaurant Food Financial Metrics
  const restaurantStats = useMemo(() => {
    let totalFoodSales = 0;
    let foodCash = 0;
    let foodUpi = 0;
    let foodCard = 0;
    let foodFolio = 0;
    let foodPending = 0;
    let totalFoodDiscount = 0;
    let totalFoodTax = 0;

    filteredRestaurantOrders.forEach(o => {
      const amt = Number(o.totalAmount) || 0;
      if (o.paymentStatus === 'Pending') {
        foodPending += amt;
        return;
      }

      totalFoodSales += amt;
      totalFoodDiscount += Number(o.discount) || 0;
      totalFoodTax += Number(o.taxAmount) || 0;

      const m = (o.paymentMethod || 'Cash').toLowerCase();
      if (o.paymentStatus === 'Charged to Room' || m === 'room folio') foodFolio += amt;
      else if (m === 'split' && Array.isArray(o.paymentBreakdown) && o.paymentBreakdown.length > 0) {
        o.paymentBreakdown.forEach(b => {
          const bm = (b.method || '').toLowerCase();
          const ba = Number(b.amount) || 0;
          if (bm === 'cash') foodCash += ba;
          else if (bm === 'upi') foodUpi += ba;
          else if (bm === 'card') foodCard += ba;
        });
      }
      else if (m === 'cash') foodCash += amt;
      else if (m === 'upi') foodUpi += amt;
      else if (m === 'card') foodCard += amt;
    });

    return {
      totalFoodSales,
      foodCash,
      foodUpi,
      foodCard,
      foodFolio,
      foodPending,
      totalFoodDiscount,
      totalFoodTax,
      ordersCount: filteredRestaurantOrders.length
    };
  }, [filteredRestaurantOrders]);

  const isBanquetEnabled = useMemo(() => {
    if (hostelFilter === 'all') {
      return hostels.some(h => Boolean(h.banquetEnabled));
    }
    const found = hostels.find(h => (h._id || h) === hostelFilter);
    return Boolean(found?.banquetEnabled);
  }, [hostels, hostelFilter]);

  useEffect(() => {
    if (activeTab === 'banquet' && !isBanquetEnabled) {
      setActiveTab('transactions');
    }
  }, [activeTab, isBanquetEnabled]);

  const filteredBanquetBookings = useMemo(() => {
    if (!isBanquetEnabled) return [];
    return banquetBookings.filter(b => {
      if (hostelFilter !== 'all') {
        const bHostelId = typeof b.hostel === 'object' ? b.hostel?._id : b.hostel;
        if (bHostelId !== hostelFilter) return false;
      }
      if (b.status === 'Cancelled') return false;

      const q = searchQuery.toLowerCase().trim();
      if (q) {
        const hit = [b.bookingNumber, b.eventTitle, b.clientName, b.clientPhone, b.hallName, b.companyName]
          .some(v => String(v || '').toLowerCase().includes(q));
        if (!hit) return false;
      }

      if (activeDateTimeRange) {
        const refDate = b.eventDate ? new Date(`${b.eventDate}T12:00:00+05:30`) : new Date(b.createdAt);
        if (refDate < activeDateTimeRange.start || refDate > activeDateTimeRange.end) return false;
      }

      if (paymentMethodFilter !== 'all') {
        const hasMode = (b.payments || []).some(p => (p.paymentMethod || '').toLowerCase() === paymentMethodFilter.toLowerCase());
        if (!hasMode) return false;
      }
      return true;
    }).sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')));
  }, [banquetBookings, isBanquetEnabled, hostelFilter, searchQuery, activeDateTimeRange, paymentMethodFilter]);

  const banquetStats = useMemo(() => {
    let totalBilled = 0;
    let totalCollected = 0;
    let totalPending = 0;
    let totalTax = 0;
    let cashCollected = 0;
    let digitalCollected = 0;

    filteredBanquetBookings.forEach(b => {
      totalBilled += Number(b.grandTotal) || 0;
      totalCollected += Number(b.paidAmount) || 0;
      totalPending += Number(b.balanceDue) || 0;
      totalTax += Number(b.taxAmount) || 0;
      (b.payments || []).forEach(p => {
        const amt = Number(p.amount) || 0;
        const m = (p.paymentMethod || 'Cash').toLowerCase();
        if (m === 'mixed' && p.splitBreakdown) {
          cashCollected += Number(p.splitBreakdown.cash) || 0;
          digitalCollected += (Number(p.splitBreakdown.upi) || 0) + (Number(p.splitBreakdown.card) || 0);
        } else if (m === 'cash') {
          cashCollected += amt;
        } else {
          digitalCollected += amt;
        }
      });
    });

    return {
      totalBilled,
      totalCollected,
      totalPending,
      totalTax,
      cashCollected,
      digitalCollected,
      count: filteredBanquetBookings.length
    };
  }, [filteredBanquetBookings]);

  // Comprehensive Financial & Operational Stats
  const stats = useMemo(() => {
    let grossBooking = 0;
    let totalCommission = 0;
    
    // Distinct bookings and headcount associated with filtered stays AND filtered payments in this period
    const stayIdSet = new Set();
    let totalOccupantsHeadcount = 0;
    
    filteredStays.forEach(stay => {
      if (stay.status === 'Cancelled') return;
      grossBooking += (stay.totalAmount || 0);
      totalCommission += (stay.commissionAmount || 0);
      const sId = String(stay._id || stay.id);
      if (!stayIdSet.has(sId)) {
        stayIdSet.add(sId);
        const occupants = Number(stay.occupants) || 1;
        const coGuestsCount = Array.isArray(stay.coGuests) ? stay.coGuests.length : 0;
        totalOccupantsHeadcount += Math.max(occupants, coGuestsCount + 1);
      }
    });

    filteredPayments.forEach(p => {
      if (p.stay) {
        const sId = String(typeof p.stay === 'object' ? (p.stay._id || p.stay.id) : p.stay);
        if (sId && !stayIdSet.has(sId)) {
          stayIdSet.add(sId);
          if (typeof p.stay === 'object') {
            const occupants = Number(p.stay.occupants) || 1;
            const coGuestsCount = Array.isArray(p.stay.coGuests) ? p.stay.coGuests.length : 0;
            totalOccupantsHeadcount += Math.max(occupants, coGuestsCount + 1);
          } else {
            totalOccupantsHeadcount += 1;
          }
        }
      }
    });

    const bookingsCount = stayIdSet.size || filteredStays.length;

    let totalLaundryBilled = 0;
    let totalLaundryExpense = 0;
    let pendingLaundryDue = 0;
    let totalPiecesSent = 0;
    let totalPiecesMissing = 0;

    filteredLaundryOrders.forEach(order => {
      totalLaundryBilled += (order.totalAmount || 0);
      totalLaundryExpense += (order.paidAmount || 0);
      pendingLaundryDue += Math.max(0, (order.totalAmount || 0) - (order.paidAmount || 0));
      totalPiecesSent += (order.totalPiecesSent || 0);
      totalPiecesMissing += (order.totalPiecesMissing || 0);
    });

    // Expenses Calculation
    let totalExpenses = 0;
    let cashExpense = 0;
    let upiExpense = 0;
    let cardExpense = 0;

    let syncedLaundryExpensesTotal = 0;
    let syncedLaundryCashExpense = 0;
    let syncedLaundryUpiExpense = 0;

    filteredExpenses.forEach(exp => {
      const amt = Number(exp.amount) || 0;
      totalExpenses += amt;
      const m = (exp.paymentMethod || 'Cash').toLowerCase();
      if (m === 'cash') cashExpense += amt;
      else if (m === 'upi') upiExpense += amt;
      else cardExpense += amt;

      // Track synced laundry expenses so we never double count with LaundryOrders
      if (exp.laundryOrder || exp.category === 'Laundry Expense') {
        syncedLaundryExpensesTotal += amt;
        if (m === 'cash') syncedLaundryCashExpense += amt;
        else if (m === 'upi') syncedLaundryUpiExpense += amt;
      }
    });

    // Bridge any legacy laundry orders that do not yet have an Expense document
    const unsyncedLaundryExpense = Math.max(0, totalLaundryExpense - syncedLaundryExpensesTotal);
    let legacyUnsyncedCash = 0;
    let legacyUnsyncedUpi = 0;
    if (unsyncedLaundryExpense > 0) {
      filteredLaundryOrders.forEach(order => {
        const paid = Number(order.paidAmount) || 0;
        const m = (order.paymentMethod || 'Cash').toLowerCase();
        if (m === 'cash') legacyUnsyncedCash += paid;
        else if (m === 'upi') legacyUnsyncedUpi += paid;
      });
      legacyUnsyncedCash = Math.min(legacyUnsyncedCash, unsyncedLaundryExpense);
      legacyUnsyncedUpi = Math.min(legacyUnsyncedUpi, Math.max(0, unsyncedLaundryExpense - legacyUnsyncedCash));
    }

    const unifiedTotalExpenses = totalExpenses + unsyncedLaundryExpense;
    const unifiedCashExpense = cashExpense + legacyUnsyncedCash;
    const unifiedUpiExpense = upiExpense + legacyUnsyncedUpi;

    let totalCollected = 0;
    let cashTotal = 0;
    let upiTotal = 0;
    let cardTotal = 0;
    let walletTotal = 0;
    let khataTotal = 0;
    const staffCollectionMap = {};

    filteredPayments.forEach(p => {
      const amt = Number(p.amount) || 0;
      const method = (p.paymentMethod || 'Cash').toLowerCase();
      if (method === 'wallet' || method === 'advance') {
        walletTotal += amt;
        return;
      }
      if (method === 'khata') {
        khataTotal += amt;
        return;
      }
      totalCollected += amt;
      if (method === 'cash') cashTotal += amt;
      else if (method === 'upi') upiTotal += amt;
      else cardTotal += amt;

      const sId = p.createdBy?._id || (typeof p.createdBy === 'string' ? p.createdBy : 'reception');
      const sName = p.createdBy?.name || (typeof p.createdBy === 'string' ? 'Staff' : 'Reception Staff');
      const sRole = p.createdBy?.role || 'Staff';

      if (!staffCollectionMap[sId]) {
        staffCollectionMap[sId] = {
          id: sId,
          name: sName,
          role: sRole,
          total: 0,
          cash: 0,
          upi: 0,
          card: 0,
          other: 0,
          count: 0
        };
      }
      staffCollectionMap[sId].total += amt;
      staffCollectionMap[sId].count += 1;
      if (method === 'cash') staffCollectionMap[sId].cash += amt;
      else if (method === 'upi') staffCollectionMap[sId].upi += amt;
      else if (method === 'card' || method === 'bank') staffCollectionMap[sId].card += amt;
      else staffCollectionMap[sId].other += amt;
    });

    const staffBreakdown = Object.values(staffCollectionMap).sort((a, b) => b.total - a.total);

    // CRITICAL: Reconciled Net Cash In Hand (Drawer Handover) = Total Cash Collected - Total Cash Expenses (including cash paid for laundry)
    const netCashInDrawer = cashTotal - unifiedCashExpense;

    // Net Profit = Gross Bookings - Broker Commissions - Total Operational Expenses (including laundry without double deduction)
    const netProfit = grossBooking - totalCommission - unifiedTotalExpenses;
    
    return {
      grossBooking,
      bookingsCount,
      totalGuestsHeadcount: totalOccupantsHeadcount,
      totalCommission,
      totalLaundryExpense,
      totalLaundryBilled,
      pendingLaundryDue,
      totalPiecesSent,
      totalPiecesMissing,
      totalExpenses: unifiedTotalExpenses,
      cashExpense: unifiedCashExpense,
      upiExpense: unifiedUpiExpense,
      cardExpense,
      netCashInDrawer,
      netProfit,
      totalCollected,
      cashTotal,
      upiTotal,
      cardTotal,
      walletTotal,
      khataTotal,
      staffBreakdown
    };
  }, [filteredStays, filteredPayments, filteredExpenses, filteredLaundryOrders]);

  const filteredKhataCustomers = useMemo(() => {
    let list = khataSummary.customers || [];
    if (hostelFilter !== 'all') {
      list = list.filter(c => (c.hostel?._id || c.hostel) === hostelFilter);
    }
    if (khataTypeFilter === 'due') {
      list = list.filter(c => c.dueAmount > 0);
    } else if (khataTypeFilter === 'advance') {
      list = list.filter(c => c.advanceAmount > 0);
    }
    if (searchQuery && searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(c =>
        (c.fullName && c.fullName.toLowerCase().includes(q)) ||
        (c.mobileNumber && c.mobileNumber.toLowerCase().includes(q)) ||
        (c.idProofNumber && c.idProofNumber.toLowerCase().includes(q))
      );
    }
    return list;
  }, [khataSummary, hostelFilter, khataTypeFilter, searchQuery]);

  const filteredBrokers = useMemo(() => {
    let list = brokersSummary.brokers || [];
    if (hostelFilter !== 'all') {
      list = list.filter(b => b.hostels && b.hostels.includes(hostelFilter));
    }
    if (searchQuery && searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(b =>
        (b.name && b.name.toLowerCase().includes(q)) ||
        (b.phone && b.phone.toLowerCase().includes(q))
      );
    }
    return list;
  }, [brokersSummary, hostelFilter, searchQuery]);

  const brokersStats = useMemo(() => {
    const list = filteredBrokers || [];
    return {
      totalBrokers: list.length,
      totalBookings: list.reduce((acc, b) => acc + (b.totalBookings || b.totalStays || 0), 0),
      totalCommission: list.reduce((acc, b) => acc + (b.totalCommission || 0), 0),
      totalHotelRevenue: list.reduce((acc, b) => acc + (b.totalHotelRevenue || b.totalRevenue || 0), 0)
    };
  }, [filteredBrokers]);

  // GST Output Tax Ledger & Government Filing Summary
  const gstLedgerData = useMemo(() => {
    const records = [];
    let totalTaxable = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let totalTax = 0;
    let totalGross = 0;
    let b2bCount = 0;
    let b2bTaxable = 0;
    let b2bTax = 0;
    let b2cCount = 0;
    let b2cTaxable = 0;
    let b2cTax = 0;

    const slabStats = {
      5: { count: 0, taxable: 0, tax: 0 },
      12: { count: 0, taxable: 0, tax: 0 },
      18: { count: 0, taxable: 0, tax: 0 },
      other: { count: 0, taxable: 0, tax: 0 }
    };

    filteredStays.forEach(stay => {
      if (stay.status === 'Cancelled') return;
      const hId = stay.hostel?._id || stay.hostel;
      const hostel = (hostels || []).find(h => (h._id === hId || h === hId)) || stay.hostel || {};

      const isGstBill = stay.gstApplied === true || (stay.gstApplied === undefined && (Boolean(stay.taxAmount > 0) || Boolean(stay.gstRate > 0)));
      if (!isGstBill) return;

      const companyName = (stay.companyName || stay.guest?.companyName || '').trim();
      const gstin = (stay.gstin || stay.guest?.gstin || '').trim().toUpperCase();
      const isB2B = Boolean(gstin && gstin.length >= 15);

      if (gstClientFilter === 'b2b' && !isB2B) return;
      if (gstClientFilter === 'b2c' && isB2B) return;

      const rate = stay.gstRate !== undefined && stay.gstRate !== null ? Number(stay.gstRate) : (stay.gstApplied ? 12 : 0);
      if (gstRateFilter !== 'all' && Number(gstRateFilter) !== rate) return;

      const totalBilled = Number(stay.totalAmount) || 0;
      const restaurantChargesTotal = (Array.isArray(stay.charges) ? stay.charges : [])
        .filter((c) => (c.description || '').startsWith('Restaurant ('))
        .reduce((s, c) => s + (Number(c.amount) || 0), 0);
      const roomBaseForGst = Math.max(0, totalBilled - restaurantChargesTotal);
      const taxInclusive = stay.gstType !== 'exclusive';

      let taxableAmount = roomBaseForGst;
      let totalGst = Number(stay.taxAmount) || 0;

      if (rate > 0) {
        if (Number(stay.taxAmount) > 0) {
          totalGst = Math.round(Number(stay.taxAmount) * 100) / 100;
          taxableAmount = Math.round(Math.max(0, roomBaseForGst - totalGst) * 100) / 100;
        } else if (taxInclusive) {
          taxableAmount = Math.round((roomBaseForGst / (1 + rate / 100)) * 100) / 100;
          totalGst = Math.round((roomBaseForGst - taxableAmount) * 100) / 100;
        } else {
          taxableAmount = roomBaseForGst;
          totalGst = Math.round((taxableAmount * (rate / 100)) * 100) / 100;
        }
      }

      // Check Inter-State vs Intra-State (State code check)
      const hotelGstin = (hostel.gstin || '').trim().toUpperCase();
      const hotelStateCode = hotelGstin.slice(0, 2);
      const guestStateCode = gstin.slice(0, 2);
      const isInterState = Boolean(hotelStateCode && guestStateCode && hotelStateCode !== guestStateCode);

      let cgst = 0;
      let sgst = 0;
      let igst = 0;

      if (isInterState) {
        igst = totalGst;
      } else {
        cgst = Math.round((totalGst / 2) * 100) / 100;
        sgst = Math.round((totalGst - cgst) * 100) / 100;
      }

      const grossAmount = taxInclusive ? totalBilled : (taxableAmount + totalGst + restaurantChargesTotal);
      const invoiceTotal = Math.round(grossAmount);
      const roundOff = Math.round((invoiceTotal - grossAmount) * 100) / 100;

      totalTaxable += taxableAmount;
      totalCgst += cgst;
      totalSgst += sgst;
      totalIgst += igst;
      totalTax += totalGst;
      totalGross += invoiceTotal;

      if (isB2B) {
        b2bCount++;
        b2bTaxable += taxableAmount;
        b2bTax += totalGst;
      } else {
        b2cCount++;
        b2cTaxable += taxableAmount;
        b2cTax += totalGst;
      }

      if (slabStats[rate]) {
        slabStats[rate].count++;
        slabStats[rate].taxable += taxableAmount;
        slabStats[rate].tax += totalGst;
      } else {
        slabStats.other.count++;
        slabStats.other.taxable += taxableAmount;
        slabStats.other.tax += totalGst;
      }

      const prefix = hostel.invoicePrefix || 'INV';
      const stayDate = stay.createdAt ? new Date(stay.createdAt) : new Date();
      const dateStr = format(stayDate, 'yyyyMMdd');
      const roomStr = stay.room?.roomNumber || 'RM';
      const idStr = stay._id.toString().slice(-4).toUpperCase();
      const invoiceNumber = stay.gstInvoiceNumber || `${prefix}-${dateStr}-${roomStr}-${idStr}`;

      records.push({
        stay,
        invoiceNumber,
        date: stay.checkInDate || stay.createdAt,
        clientName: companyName || stay.guest?.fullName || 'Guest',
        companyName,
        guestName: stay.guest?.fullName || 'Guest',
        mobileNumber: stay.guest?.mobileNumber || '',
        gstin,
        isB2B,
        isInterState,
        roomNumber: stay.room?.roomNumber || 'N/A',
        roomCategory: stay.room?.roomType || stay.room?.category || 'Standard',
        gstRate: rate,
        gstType: stay.gstType || (taxInclusive ? 'inclusive' : 'exclusive'),
        taxableAmount: Math.round(taxableAmount * 100) / 100,
        cgst: Math.round(cgst * 100) / 100,
        sgst: Math.round(sgst * 100) / 100,
        igst: Math.round(igst * 100) / 100,
        totalTax: Math.round(totalGst * 100) / 100,
        roundOff,
        invoiceTotal,
        paidAmount: stay.paidAmount || 0,
        balance: Math.max(0, invoiceTotal - (stay.paidAmount || 0)),
        status: stay.status
      });
    });

    return {
      records,
      totalInvoices: records.length,
      totalTaxable: Math.round(totalTaxable * 100) / 100,
      totalCgst: Math.round(totalCgst * 100) / 100,
      totalSgst: Math.round(totalSgst * 100) / 100,
      totalIgst: Math.round(totalIgst * 100) / 100,
      totalTax: Math.round(totalTax * 100) / 100,
      totalGross: Math.round(totalGross),
      b2b: {
        count: b2bCount,
        taxable: Math.round(b2bTaxable * 100) / 100,
        tax: Math.round(b2bTax * 100) / 100
      },
      b2c: {
        count: b2cCount,
        taxable: Math.round(b2cTaxable * 100) / 100,
        tax: Math.round(b2cTax * 100) / 100
      },
      slabStats
    };
  }, [filteredStays, hostels, gstClientFilter, gstRateFilter]);

  // Download GSTR-1 Tax Ledger in CSV format for Chartered Accountant (CA)
  const handleExportGstCsv = () => {
    if (!gstLedgerData.records.length) {
      toast.error('No GST invoice records found for this period');
      return;
    }

    const headers = [
      'Invoice Number',
      'Invoice Date',
      'Customer / Company Name',
      'GSTIN',
      'Supply Type (B2B/B2C)',
      'Place of Supply',
      'Room No',
      'Taxable Value (INR)',
      'GST Rate (%)',
      'CGST Amount (INR)',
      'SGST Amount (INR)',
      'IGST Amount (INR)',
      'Total GST (INR)',
      'Invoice Total (INR)',
      'Paid Amount (INR)',
      'Balance Due (INR)',
      'Status'
    ];

    const rows = gstLedgerData.records.map(r => [
      `"${r.invoiceNumber}"`,
      `"${safeFormat(r.date, 'yyyy-MM-dd')}"`,
      `"${(r.companyName || r.guestName).replace(/"/g, '""')}"`,
      `"${r.gstin || 'UNREGISTERED'}"`,
      `"${r.isB2B ? 'B2B (Registered)' : 'B2C (Unregistered)'}"`,
      `"${r.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST+SGST)'}"`,
      `"${r.roomNumber}"`,
      r.taxableAmount.toFixed(2),
      `${r.gstRate}%`,
      r.cgst.toFixed(2),
      r.sgst.toFixed(2),
      r.igst.toFixed(2),
      r.totalTax.toFixed(2),
      r.invoiceTotal.toFixed(2),
      r.paidAmount.toFixed(2),
      r.balance.toFixed(2),
      `"${r.status}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `GSTR1_Tax_Ledger_${format(new Date(), 'yyyyMMdd_HHmm')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success('GSTR-1 Tax Ledger CSV exported successfully!');
  };

  // Comprehensive Detailed CSV Export with Summary Dashboard on Top
  const downloadCSV = () => {
    if (activeTab === 'gst') {
      handleExportGstCsv();
      return;
    }

    const periodLabel = activeDateTimeRange?.label || (dateFilter === 'all' ? 'All Time' : dateFilter);
    const hostelLabel = hostels.find(h => h._id === hostelFilter)?.name || (hostelFilter === 'all' ? 'All Properties' : 'Hotel Property');
    
    let csvContent = "";

    // 1. EXECUTIVE SUMMARY BLOCK AT THE TOP OF EXCEL/CSV
    const summaryBlock = [
      `"=== HOTEL FINANCIAL & OPERATIONAL AUDIT REPORT ==="`,
      `"Property","${hostelLabel.replace(/"/g, '""')}"`,
      `"Filter / Shift Period","${periodLabel.replace(/"/g, '""')}"`,
      `"Report Generated On","${format(new Date(), 'dd MMM yyyy, hh:mm a')}"`,
      `""`,
      `"--- KEY METRICS & REVENUE SUMMARY ---"`,
      `"Total Bookings Count",${stats.bookingsCount}`,
      `"Total Guests Headcount",${stats.totalGuestsHeadcount}`,
      `"Gross Booking Value (INR)",${stats.grossBooking}`,
      `"Broker Commissions Paid (INR)",${stats.totalCommission}`,
      `"Total Daily Expenses Deducted (INR)",-${stats.totalExpenses}`,
      `"Net Operating Profit (INR)",${stats.netProfit}`,
      `""`,
      `"--- CASH DRAWER RECONCILIATION ---"`,
      `"Gross Cash Inflow (Counter Collections)",${stats.cashTotal}`,
      `"Cash Expenses Outflow (Paid From Drawer)",-${stats.cashExpense}`,
      `"NET PHYSICAL CASH IN HAND (DRAWER HANDOVER)",${stats.netCashInDrawer}`,
      `""`,
      `"--- DIGITAL & OTHER COLLECTIONS ---"`,
      `"UPI Direct (Bank / QR)",${stats.upiTotal}`,
      `"Card / POS Collections",${stats.cardTotal}`,
      `"Wallet / Khata Collections",${stats.walletTotal + stats.khataTotal}`,
      `"TOTAL GROSS COLLECTIONS (ALL MODES)",${stats.totalCollected}`,
      `"NET OPERATING COLLECTIONS (COLLECTIONS - EXPENSES)",${stats.totalCollected - stats.totalExpenses}`,
      `""`,
      `"============================================================"`,
      `""`
    ].join('\n');

    if (activeTab === 'bookings') {
      const headers = ['Booking Number', 'Check-In Date', 'Expected Check-Out', 'Guest Name', 'Headcount', 'Room No', 'Booking Amount (INR)', 'Broker Name', 'Commission Paid (INR)', 'Net Amount (INR)', 'Total Collected (INR)', 'Status'];
      const csvData = filteredStays.map(stay => {
        const net = (stay.totalAmount || 0) - (stay.commissionAmount || 0);
        const occupants = stay.occupants || (Array.isArray(stay.coGuests) ? stay.coGuests.length + 1 : 1);
        const bNum = stay.bookingNumber || 'Direct';
        const checkOut = stay.expectedCheckOutDate ? safeFormat(stay.expectedCheckOutDate, 'dd MMM yyyy') : 'N/A';
        return `"${bNum}","${safeFormat(stay.checkInDate, 'dd MMM yyyy')}","${checkOut}","${(stay.guest?.fullName || 'N/A').replace(/"/g, '""')}",${occupants},"${stay.room?.roomNumber || 'N/A'}",${stay.totalAmount || 0},"${(stay.commissionTo || '').replace(/"/g, '""')}",${stay.commissionAmount || 0},${net},${stay.paidAmount || 0},"${stay.status}"`;
      });
      csvContent = `${summaryBlock}\n"--- BOOKING LEDGER ENTRIES (${filteredStays.length} Stays) ---"\n` + [headers.join(','), ...csvData].join('\n');
    } else if (activeTab === 'transactions' || activeTab === 'expenses') {
      const paymentHeaders = ['Date & Time', 'Booking Number', 'Room No', 'Guest Name', 'Headcount', 'Payment Method', 'Amount (INR)', 'Collected By', 'Note / Remark'];
      const paymentData = filteredPayments.map(p => {
        const bNum = p.stay?.bookingNumber || 'Direct';
        const rNum = p.stay?.room?.roomNumber || 'N/A';
        const occupants = p.stay?.occupants || 1;
        return `"${safeFormat(p.paymentDate, 'dd MMM yyyy hh:mm a')}","${bNum}","${rNum}","${(p.guest?.fullName || 'N/A').replace(/"/g, '""')}",${occupants},"${p.paymentMethod || 'Cash'}",${p.amount || 0},"${(p.createdBy?.name || 'Reception Staff').replace(/"/g, '""')}","${(p.note || '').replace(/"/g, '""')}"`;
      });

      const expenseHeaders = ['Expense Date & Time', 'Expense Title', 'Category', 'Paid Via', 'Amount (INR)', 'Deducted From Drawer?', 'Recorded By', 'Notes'];
      const expenseData = filteredExpenses.map(e => {
        const isCash = (e.paymentMethod || 'Cash').toLowerCase() === 'cash';
        return `"${safeFormat(e.expenseDate || e.createdAt, 'dd MMM yyyy hh:mm a')}","${(e.title || '').replace(/"/g, '""')}","${(e.category || '').replace(/"/g, '""')}","${e.paymentMethod || 'Cash'}",${e.amount || 0},"${isCash ? 'YES (Cash Drawer)' : 'NO (Bank/Online)'}","${(e.createdBy?.name || 'Staff').replace(/"/g, '""')}","${(e.notes || '').replace(/"/g, '""')}"`;
      });

      csvContent = `${summaryBlock}\n"--- CASH FLOW & PAYMENT RECEIPTS (${filteredPayments.length} Transactions) ---"\n` + 
        [paymentHeaders.join(','), ...paymentData].join('\n') + 
        `\n\n"--- DAILY EXPENSES DEDUCTION REGISTER (${filteredExpenses.length} Expenses) ---"\n` + 
        [expenseHeaders.join(','), ...expenseData].join('\n');
    } else if (activeTab === 'laundry') {
      const headers = ['Order Number', 'Date Sent', 'Vendor Name', 'Vendor Phone', 'Pieces Sent', 'Pieces Received', 'Pieces Missing', 'Total Bill', 'Paid (Expense)', 'Due Amount', 'Payment Status', 'Status'];
      const csvData = filteredLaundryOrders.map(o => {
        const due = Math.max(0, (o.totalAmount || 0) - (o.paidAmount || 0));
        return `"${o.orderNumber || ''}","${safeFormat(o.sentDate || o.createdAt, 'dd MMM yyyy')}","${o.vendorName || ''}","${o.vendorPhone || ''}",${o.totalPiecesSent || 0},${o.totalPiecesReceived || 0},${o.totalPiecesMissing || 0},${o.totalAmount || 0},${o.paidAmount || 0},${due},"${o.paymentStatus || ''}","${o.status || ''}"`;
      });
      csvContent = `${summaryBlock}\n"--- LAUNDRY EXPENSE & LINEN LOG ---"\n` + [headers.join(','), ...csvData].join('\n');
    } else if (activeTab === 'khata') {
      const headers = ['Guest Name', 'Mobile Number', 'ID Proof', 'Account Status', 'Due Amount (Receivable)', 'Advance Amount (Held)', 'Net Balance'];
      const csvData = (filteredKhataCustomers || []).map(c => {
        return `"${c.fullName || ''}","${c.mobileNumber || ''}","${c.idProofType || ''} ${c.idProofNumber || ''}","${c.status || ''}",${c.dueAmount || 0},${c.advanceAmount || 0},${c.ledgerBalance || 0}`;
      });
      csvContent = `${summaryBlock}\n"--- KHATA & CREDIT LEDGER ---"\n` + [headers.join(','), ...csvData].join('\n');
    } else if (activeTab === 'banquet') {
      const headers = ['Booking Number', 'Event Date', 'Event Title', 'Client Name', 'Phone', 'Hall', 'Slot Type', 'Grand Total (INR)', 'Paid (INR)', 'Balance Due (INR)', 'Status'];
      const csvData = (filteredBanquetBookings || []).map(b => {
        return `"${b.bookingNumber || ''}","${b.eventDate || ''}","${(b.eventTitle || '').replace(/"/g, '""')}","${(b.clientName || '').replace(/"/g, '""')}","${b.clientPhone || ''}","${(b.hallName || b.hall?.name || '').replace(/"/g, '""')}","${b.slotType || ''}",${b.grandTotal || 0},${b.paidAmount || 0},${b.balanceDue || 0},"${b.status || ''}"`;
      });
      csvContent = `${summaryBlock}\n"--- BANQUET & EVENTS LEDGER (${filteredBanquetBookings.length} Events) ---"\n` + [headers.join(','), ...csvData].join('\n');
    } else if (activeTab === 'brokers') {
      const headers = ['Broker / Driver Name', 'Mobile Number', 'Total Bookings Referred', 'Total Commission Paid (INR)', 'Total Hotel Revenue Generated (INR)', 'Last Active Booking'];
      const csvData = (filteredBrokers || []).map(b => {
        return `"${(b.name || '').replace(/"/g, '""')}","${b.phone || 'N/A'}",${b.totalBookings || 0},${b.totalCommission || 0},${b.totalHotelRevenue || 0},"${safeFormat(b.lastActive, 'dd MMM yyyy')}"`;
      });
      csvContent = `${summaryBlock}\n"--- BROKERS & REFERRAL COMMISSION LEDGER ---"\n` + [headers.join(','), ...csvData].join('\n');
    } else if (activeTab === 'restaurant') {
      const headers = ['Order Number', 'Date & Time', 'Target (Table/Room)', 'Order Type', 'Guest / Company', 'Items Summary', 'Subtotal (INR)', 'Discount (INR)', 'Tax/GST (INR)', 'Total Amount (INR)', 'Payment Method', 'Payment Status', 'Billed By'];
      const csvData = filteredRestaurantOrders.map(o => {
        const itemsStr = (o.items || []).map(i => `${i.name} x${i.quantity}`).join('; ');
        return `"${o.orderNumber || ''}","${safeFormat(o.createdAt, 'dd MMM yyyy hh:mm a')}","${(o.tableOrRoom || '').replace(/"/g, '""')}","${o.orderType || ''}","${(o.companyName || o.guestName || '').replace(/"/g, '""')}","${itemsStr.replace(/"/g, '""')}",${o.subtotal || 0},${o.discount || 0},${o.taxAmount || 0},${o.totalAmount || 0},"${o.paymentMethod || 'Cash'}","${o.paymentStatus || 'Paid'}","${(o.billedBy?.name || 'Staff').replace(/"/g, '""')}"`;
      });
      csvContent = `${summaryBlock}\n"--- RESTAURANT & FOOD POS SALES LEDGER (${filteredRestaurantOrders.length} Orders) ---"\n` + [headers.join(','), ...csvData].join('\n');
    } else if (activeTab === 'occupancy') {
      const occHeaders = ['Date', 'Day', 'Total Rooms', 'Occupied Rooms', 'Vacant Rooms', 'Occupancy %', 'Check-Ins', 'Check-Outs', 'Guests In-House', 'Est. Room Revenue (INR)', 'ADR (INR)', 'RevPAR (INR)'];
      const occData = (occupancyReport.days || []).map((d) =>
        `"${d.displayDate}","${d.dayOfWeek}",${d.totalRooms},${d.occupiedRooms},${d.vacantRooms},${d.occupancyPct}%,${d.checkIns},${d.checkOuts},${d.guestsCount},${d.estimatedRoomRevenue},${d.adr},${d.revpar}`
      );
      csvContent = `${summaryBlock}\n"--- DAY-BY-DAY ROOM OCCUPANCY REPORT (${occupancyReport.summary?.daysCount || 0} Days) ---"\n` + [occHeaders.join(','), ...occData].join('\n');
    }

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', `Finance_Report_${activeTab}_${format(new Date(), 'yyyy-MM-dd')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDeleteExpense = async (id) => {
    if (!window.confirm("Are you sure you want to delete this expense? It will be restored to your revenue.")) return;
    try {
      await axios.delete(`${import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001'}/api/expenses/${id}`);
      setExpenses(prev => prev.filter(e => e._id !== id));
      toast({ message: 'Expense deleted successfully', type: 'info' });
    } catch (err) {
      toast({ message: 'Failed to delete expense', type: 'error' });
    }
  };

  const handleDeleteStay = async (stayId) => {
    const choice = window.prompt(
      "Stay Delete Options:\n\nType '1' for History Only Delete (Room freed, payments kept in drawer)\nType '2' for Full Wipeout Delete (Delete Stay, Payments, Ledger completely)\n\nEnter 1 or 2:"
    );
    if (!choice) return;
    const mode = choice.trim() === '1' ? 'history_only' : 'full';
    try {
      const res = await axios.delete(`${import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001'}/api/stays/${stayId}?mode=${mode}`);
      if (mode === 'full') {
        setStays(prev => prev.filter(s => s._id !== stayId));
        setPayments(prev => prev.filter(p => (p.stay?._id || p.stay) !== stayId));
      } else {
        setStays(prev => prev.map(s => s._id === stayId ? { ...s, status: 'Cancelled' } : s));
      }
      alert(res.data?.message || 'Stay deleted successfully');
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || 'Failed to delete stay');
    }
  };

  if (loading && stays.length === 0 && payments.length === 0 && expenses.length === 0) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-black"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-200/80 pb-5">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Financial & Operating Reports</h1>
        </div>
        <div className="flex flex-wrap sm:flex-nowrap gap-2 w-full sm:w-auto">
          <button 
            onClick={() => setShowExpenseModal(true)} 
            className="flex-1 sm:flex-none justify-center px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-xs flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
            title="Add Daily Hotel Expense (Deducted from Cash Revenue)"
          >
            <PlusCircle size={15} className="text-rose-400" /> Add Expense
          </button>
          <button 
            onClick={() => setShowHandoverModal(true)} 
            className="flex-1 sm:flex-none justify-center px-3.5 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-bold text-xs rounded-xl shadow-2xs flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
            title="Generate Printable Shift Handover & Cash Drawer Voucher"
          >
            <Banknote size={15} className="text-slate-500" /> Shift Slip
          </button>
          <button 
            onClick={() => setShowPoliceModal(true)} 
            className="flex-1 sm:flex-none justify-center px-3.5 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-bold text-xs rounded-xl shadow-2xs flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
            title="Generate Official Police Verification Report"
          >
            <ShieldCheck size={15} className="text-slate-500" /> Police Report
          </button>
          <button 
            onClick={downloadCSV} 
            className={`flex-1 sm:flex-none justify-center px-4 py-2.5 font-bold text-xs rounded-xl shadow-2xs flex items-center gap-2 transition-all active:scale-95 cursor-pointer ${
              activeTab === 'gst' 
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white' 
                : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200'
            }`}
          >
            {activeTab === 'gst' ? <FileSpreadsheet size={15} className="text-white" /> : <Download size={15} className="text-gray-700" />}
            {activeTab === 'gst' ? 'Export GSTR-1 CSV (For CA)' : 'Download Report'}
          </button>
        </div>
      </div>

      {/* Executive Overview: Dynamically splits Room vs Restaurant Revenue when POS is enabled */}
      <div className={`grid gap-2.5 sm:gap-3.5 ${isRestaurantEnabled ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6' : 'grid-cols-2 lg:grid-cols-5'}`}>
        {/* 1. Bookings & Headcount */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-200/90 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-[11px] font-bold text-gray-500 uppercase tracking-wider">Bookings & Guests</span>
              <span className="p-1 sm:p-1.5 bg-gray-100 text-gray-600 rounded-lg"><Users size={13} /></span>
            </div>
            <div className="mt-1.5 sm:mt-2">
              <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                {stats.bookingsCount} <span className="text-xs sm:text-sm font-semibold text-gray-500">Bookings</span>
              </h2>
            </div>
          </div>
          <p className="text-[11px] sm:text-xs font-semibold text-indigo-600 mt-2 truncate">
            {stats.totalGuestsHeadcount} Total Guests Accommodated
          </p>
        </div>

        {/* 2. Hotel Rooms Revenue */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-200/90 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                {isRestaurantEnabled ? '🏨 Hotel Rooms Rev' : 'Total Revenue'}
              </span>
              <span className="px-1.5 sm:px-2 py-0.5 bg-blue-50 text-blue-700 text-[9px] sm:text-[10px] font-bold rounded-md border border-blue-200/60">Rooms</span>
            </div>
            <div className="mt-1.5 sm:mt-2">
              <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                ₹{stats.totalCollected.toLocaleString('en-IN')}
              </h2>
            </div>
          </div>
          <div className="flex items-center gap-1 mt-2 text-[10px] font-bold flex-wrap">
            <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-800 rounded border border-emerald-200/60">
              Cash ₹{stats.cashTotal.toLocaleString('en-IN')}
            </span>
            <span className="px-1.5 py-0.5 bg-blue-50 text-blue-800 rounded border border-blue-200/60">
              UPI ₹{stats.upiTotal.toLocaleString('en-IN')}
            </span>
          </div>
        </div>

        {/* 3. Restaurant & Food POS Revenue (Shown ONLY when enabled by Super Admin) */}
        {isRestaurantEnabled && (
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-orange-200 shadow-2xs flex flex-col justify-between bg-orange-50/20">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] sm:text-[11px] font-bold text-orange-800 uppercase tracking-wider">🍽️ Food POS Sales</span>
                <span className="px-1.5 sm:px-2 py-0.5 bg-orange-100 text-orange-900 text-[9px] sm:text-[10px] font-black rounded-md border border-orange-300">Restaurant</span>
              </div>
              <div className="mt-1.5 sm:mt-2">
                <h2 className="text-xl sm:text-2xl font-black text-orange-950 tracking-tight">
                  ₹{restaurantStats.totalFoodSales.toLocaleString('en-IN')}
                </h2>
              </div>
            </div>
            <div className="flex items-center gap-1 mt-2 text-[10px] font-bold flex-wrap">
              <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-800 rounded border border-emerald-200">
                Cash ₹{restaurantStats.foodCash.toLocaleString('en-IN')}
              </span>
              <span className="px-1.5 py-0.5 bg-purple-50 text-purple-800 rounded border border-purple-200">
                UPI ₹{restaurantStats.foodUpi.toLocaleString('en-IN')}
              </span>
              <span className="px-1.5 py-0.5 bg-indigo-50 text-indigo-800 rounded border border-indigo-200">
                Folio ₹{restaurantStats.foodFolio.toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        )}

        {/* 4. Total Combined Revenue (When POS is enabled, shows combined turnover & mix) */}
        {isRestaurantEnabled ? (
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-emerald-200 shadow-2xs flex flex-col justify-between bg-emerald-50/20">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] sm:text-[11px] font-bold text-emerald-800 uppercase tracking-wider">💰 Combined Revenue</span>
                <span className="px-1.5 sm:px-2 py-0.5 bg-emerald-100 text-emerald-800 text-[9px] sm:text-[10px] font-black rounded-md border border-emerald-300">Total</span>
              </div>
              <div className="mt-1.5 sm:mt-2">
                <h2 className="text-xl sm:text-2xl font-black text-emerald-950 tracking-tight">
                  ₹{(stats.totalCollected + restaurantStats.foodCash + restaurantStats.foodUpi + restaurantStats.foodCard).toLocaleString('en-IN')}
                </h2>
              </div>
            </div>
            <p className="text-[10px] font-bold text-emerald-700 mt-2 truncate">
              {(() => {
                const directFood = (restaurantStats.foodCash || 0) + (restaurantStats.foodUpi || 0) + (restaurantStats.foodCard || 0);
                const combined = (stats.totalCollected || 0) + directFood || 1;
                return `Mix: Rooms ${Math.round(((stats.totalCollected || 0) / combined) * 100)}% • Food ${Math.round((directFood / combined) * 100)}%`;
              })()}
            </p>
          </div>
        ) : (
          /* When POS is disabled: standard Total Net Profit card */
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-200/90 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] sm:text-[11px] font-bold text-gray-500 uppercase tracking-wider">Total Net Profit</span>
                <span className={`px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-bold rounded-md border ${
                  (stats.totalCollected - stats.totalExpenses) >= 0 
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200/60' 
                    : 'bg-rose-50 text-rose-700 border-rose-200/60'
                }`}>
                  {(stats.totalCollected - stats.totalExpenses) >= 0 ? 'Profit' : 'Loss'}
                </span>
              </div>
              <div className="mt-1.5 sm:mt-2">
                <h2 className={`text-xl sm:text-2xl font-black tracking-tight ${
                  (stats.totalCollected - stats.totalExpenses) >= 0 ? 'text-emerald-700' : 'text-rose-600'
                }`}>
                  ₹{(stats.totalCollected - stats.totalExpenses).toLocaleString('en-IN')}
                </h2>
              </div>
            </div>
            <p className="text-[11px] sm:text-xs text-gray-500 mt-2 font-medium truncate">
              Revenue ₹{stats.totalCollected.toLocaleString('en-IN')} - Exp ₹{stats.totalExpenses.toLocaleString('en-IN')}
            </p>
          </div>
        )}

        {/* 5. Total Daily Expenses */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-200/90 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-[11px] font-bold text-gray-500 uppercase tracking-wider">Total Expenses</span>
              <span className="px-1.5 sm:px-2 py-0.5 bg-rose-50 text-rose-700 text-[9px] sm:text-[10px] font-bold rounded-md border border-rose-200/60">Deducted</span>
            </div>
            <div className="mt-1.5 sm:mt-2">
              <h2 className="text-xl sm:text-2xl font-black text-rose-600 tracking-tight">
                -₹{stats.totalExpenses.toLocaleString('en-IN')}
              </h2>
            </div>
          </div>
          <div className="flex items-center gap-1 mt-2 text-[10px] font-bold flex-wrap">
            <span className="px-1.5 py-0.5 bg-gray-50 text-gray-700 rounded border border-gray-200/60">
              Cash: <span className="text-rose-600">-₹{stats.cashExpense.toLocaleString('en-IN')}</span>
            </span>
            <span className="px-1.5 py-0.5 bg-gray-50 text-gray-700 rounded border border-gray-200/60">
              Online: <span className="text-rose-600">-₹{stats.upiExpense.toLocaleString('en-IN')}</span>
            </span>
          </div>
        </div>

        {/* 6. Net Cash in Drawer */}
        <div className="col-span-2 sm:col-span-1 bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-200/90 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-[11px] font-bold text-gray-500 uppercase tracking-wider">Net Cash in Drawer</span>
              <span className="px-1.5 sm:px-2 py-0.5 bg-emerald-50 text-emerald-700 text-[9px] sm:text-[10px] font-bold rounded-md border border-emerald-200/60">Drawer</span>
            </div>
            <div className="mt-1.5 sm:mt-2">
              <h2 className="text-xl sm:text-2xl font-black text-emerald-700 tracking-tight">
                ₹{(stats.netCashInDrawer + (isRestaurantEnabled ? restaurantStats.foodCash : 0)).toLocaleString('en-IN')}
              </h2>
            </div>
          </div>
          <p className="text-[10px] sm:text-[11px] text-gray-500 mt-2 font-medium truncate">
            {isRestaurantEnabled 
              ? `Room ₹${stats.cashTotal.toLocaleString('en-IN')} + Food ₹${restaurantStats.foodCash.toLocaleString('en-IN')} - Exp`
              : `Cash In ₹${stats.cashTotal.toLocaleString('en-IN')} | Paid -₹${stats.cashExpense.toLocaleString('en-IN')}`}
          </p>
        </div>
      </div>

      {/* Navigation Tabs (Native swipeable segmented control) */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
        <div className="flex overflow-x-auto no-scrollbar gap-1 p-1 bg-gray-100 rounded-xl w-full sm:w-fit border border-gray-200/60 shrink-0">
          <button 
            onClick={() => setActiveTab('transactions')} 
            className={`px-3.5 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all text-center whitespace-nowrap shrink-0 cursor-pointer ${activeTab === 'transactions' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-900'}`}
          >
            Cash Flow & Collections ({filteredPayments.length})
          </button>
          <button 
            onClick={() => setActiveTab('expenses')} 
            className={`px-3.5 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all text-center whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer ${activeTab === 'expenses' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-900'}`}
          >
            <TrendingDown size={14} className="text-rose-500" /> Daily Expenses ({filteredExpenses.length})
          </button>
          <button 
            onClick={() => setActiveTab('bookings')} 
            className={`px-3.5 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all text-center whitespace-nowrap shrink-0 cursor-pointer ${activeTab === 'bookings' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-900'}`}
          >
            Booking Ledger ({filteredStays.length})
          </button>
          <button
            onClick={() => setActiveTab('occupancy')}
            className={`px-3.5 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all text-center whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer ${activeTab === 'occupancy' ? 'bg-white shadow-xs text-indigo-950 border border-indigo-200 font-black' : 'text-gray-500 hover:text-gray-900'}`}
          >
            <PieChart size={14} className="text-indigo-600" /> Occupancy Report
          </button>
          {isRestaurantEnabled && (
            <button 
              onClick={() => setActiveTab('restaurant')} 
              className={`px-3.5 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all text-center whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer ${activeTab === 'restaurant' ? 'bg-white shadow-xs text-orange-950 border border-orange-300 font-black' : 'text-gray-500 hover:text-gray-900'}`}
            >
              <UtensilsCrossed size={14} className="text-orange-500" /> Restaurant & Food ({filteredRestaurantOrders.length})
            </button>
          )}
          {isBanquetEnabled && (
            <button
              onClick={() => setActiveTab('banquet')}
              className={`px-3.5 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all text-center whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer ${activeTab === 'banquet' ? 'bg-white shadow-xs text-purple-950 border border-purple-300 font-black' : 'text-gray-500 hover:text-gray-900'}`}
            >
              <Sparkles size={14} className="text-purple-600" /> Banquet & Events ({filteredBanquetBookings.length})
            </button>
          )}
          <button 
            onClick={() => setActiveTab('khata')} 
            className={`px-3.5 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all text-center whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer ${activeTab === 'khata' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-900'}`}
          >
            <BookOpen size={14} /> Khata & Credit
          </button>
          {isLaundryEnabled && (
            <button 
              onClick={() => setActiveTab('laundry')} 
              className={`px-3.5 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all text-center whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer ${activeTab === 'laundry' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-900'}`}
            >
              <Shirt size={14} /> Laundry ({filteredLaundryOrders.length})
            </button>
          )}
          <button 
            onClick={() => setActiveTab('brokers')} 
            className={`px-3.5 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all text-center whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer ${activeTab === 'brokers' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-900'}`}
          >
            <Car size={14} className="text-amber-600" /> Brokers ({brokersStats.totalBrokers || 0})
          </button>
          <button 
            onClick={() => setActiveTab('gst')} 
            className={`px-3.5 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all text-center whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer ${activeTab === 'gst' ? 'bg-white shadow-xs text-blue-900 border border-blue-200' : 'text-gray-500 hover:text-gray-900'}`}
          >
            <Building size={14} className="text-blue-600" /> GST Tax Ledger ({gstLedgerData.totalInvoices})
          </button>
        </div>
        {activeTab === 'restaurant' && (
          <Link to="/pos" className="text-xs font-bold text-orange-700 hover:text-orange-900 flex items-center gap-1.5 bg-orange-50 hover:bg-orange-100 border border-orange-200 px-3 py-2 rounded-xl transition-colors">
            Open Food POS <ArrowRight size={14} />
          </Link>
        )}
        {activeTab === 'banquet' && isBanquetEnabled && (
          <Link to="/banquet" className="text-xs font-bold text-purple-700 hover:text-purple-900 flex items-center gap-1.5 bg-purple-50 hover:bg-purple-100 border border-purple-200 px-3 py-2 rounded-xl transition-colors">
            Open Banquet & Events <ArrowRight size={14} />
          </Link>
        )}
        {activeTab === 'laundry' && isLaundryEnabled && (
          <Link to="/laundry" className="text-xs font-bold text-gray-700 hover:text-gray-900 flex items-center gap-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 px-3 py-2 rounded-xl transition-colors">
            Open Laundry Module <ArrowRight size={14} />
          </Link>
        )}
      </div>

      {/* Secondary Specific Ledger Metrics (Only shown for specialized tabs) */}
      {activeTab === 'gst' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white p-4 rounded-2xl border border-blue-200/90 shadow-2xs">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-black text-blue-700 uppercase tracking-widest">Total Output GST (Payable)</p>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">Govt Liability</span>
              </div>
              <div className="mt-1 text-2xl font-black text-blue-950">₹{(gstLedgerData.totalTax || 0).toLocaleString('en-IN')}</div>
              <div className="text-[10px] font-semibold text-gray-500 mt-1 flex flex-wrap gap-2">
                <span>CGST: <strong className="text-gray-800">₹{(gstLedgerData.totalCgst || 0).toLocaleString('en-IN')}</strong></span>
                <span>•</span>
                <span>SGST: <strong className="text-gray-800">₹{(gstLedgerData.totalSgst || 0).toLocaleString('en-IN')}</strong></span>
                {gstLedgerData.totalIgst > 0 && (
                  <>
                    <span>•</span>
                    <span>IGST: <strong className="text-purple-700">₹{(gstLedgerData.totalIgst || 0).toLocaleString('en-IN')}</strong></span>
                  </>
                )}
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
              <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Taxable Turnover (Base)</p>
              <div className="mt-1 text-2xl font-black text-gray-900">₹{(gstLedgerData.totalTaxable || 0).toLocaleString('en-IN')}</div>
              <p className="text-[10px] text-gray-500 mt-1">Gross Invoiced: <strong className="text-gray-800">₹{(gstLedgerData.totalGross || 0).toLocaleString('en-IN')}</strong> ({gstLedgerData.totalInvoices} bills)</p>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-emerald-200/90 shadow-2xs">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-black text-emerald-700 uppercase tracking-widest">B2B Corporate Entities</p>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">GSTR-1 T4</span>
              </div>
              <div className="mt-1 text-2xl font-black text-emerald-800">{gstLedgerData.b2b.count} Invoices</div>
              <p className="text-[10px] text-gray-500 mt-1">
                Taxable: ₹{(gstLedgerData.b2b.taxable || 0).toLocaleString('en-IN')} | Tax: <strong className="text-emerald-700">₹{(gstLedgerData.b2b.tax || 0).toLocaleString('en-IN')}</strong>
              </p>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-amber-200/90 shadow-2xs">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-black text-amber-700 uppercase tracking-widest">B2C Retail Guests</p>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">GSTR-1 T7</span>
              </div>
              <div className="mt-1 text-2xl font-black text-amber-900">{gstLedgerData.b2c.count} Invoices</div>
              <p className="text-[10px] text-gray-500 mt-1">
                Taxable: ₹{(gstLedgerData.b2c.taxable || 0).toLocaleString('en-IN')} | Tax: <strong className="text-amber-700">₹{(gstLedgerData.b2c.tax || 0).toLocaleString('en-IN')}</strong>
              </p>
            </div>
          </div>

          {/* Tax Slab Summary Strip */}
          <div className="bg-gradient-to-r from-blue-50/70 via-indigo-50/40 to-slate-50 p-3 rounded-xl border border-blue-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 font-bold text-gray-700">
              <ShieldCheck size={16} className="text-blue-600" />
              <span>Tax Slabs Breakdown (Output GST Liability for CA Filing):</span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="px-2.5 py-1 bg-white border border-gray-200 rounded-lg text-gray-700 font-semibold shadow-2xs">
                <strong>12% (Standard &lt; ₹7.5k):</strong> {gstLedgerData.slabStats[12].count} bills · ₹{(gstLedgerData.slabStats[12].tax || 0).toLocaleString('en-IN')}
              </span>
              <span className="px-2.5 py-1 bg-white border border-gray-200 rounded-lg text-gray-700 font-semibold shadow-2xs">
                <strong>18% (Luxury &ge; ₹7.5k):</strong> {gstLedgerData.slabStats[18].count} bills · ₹{(gstLedgerData.slabStats[18].tax || 0).toLocaleString('en-IN')}
              </span>
              <span className="px-2.5 py-1 bg-white border border-gray-200 rounded-lg text-gray-700 font-semibold shadow-2xs">
                <strong>5% (Restaurant/Other):</strong> {gstLedgerData.slabStats[5].count} bills · ₹{(gstLedgerData.slabStats[5].tax || 0).toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'occupancy' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white p-4 rounded-2xl border border-indigo-200/80 shadow-2xs">
            <p className="text-[10px] font-black text-indigo-700 uppercase tracking-widest">Period Avg Occupancy</p>
            <div className="mt-1 text-2xl font-black text-slate-950">{occupancyReport.summary?.avgOccupancyPct ?? 0}%</div>
            <p className="text-[10px] text-gray-500 mt-1">Across {occupancyReport.summary?.daysCount ?? 0} day(s)</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Room Nights Sold</p>
            <div className="mt-1 text-2xl font-black text-gray-900">
              {occupancyReport.summary?.totalRoomNightsSold ?? 0}{' '}
              <span className="text-sm font-bold text-gray-400">/ {occupancyReport.summary?.totalRoomNightsAvailable ?? 0}</span>
            </div>
            <p className="text-[10px] text-gray-500 mt-1">{occupancyReport.summary?.totalRooms ?? 0} active room(s) inventory</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-emerald-700 uppercase tracking-widest">Peak Occupancy Day</p>
            <div className="mt-1 text-2xl font-black text-emerald-700">
              {occupancyReport.summary?.peakDay ? `${occupancyReport.summary.peakDay.occupancyPct}%` : '0%'}
            </div>
            <p className="text-[10px] text-gray-500 mt-1">
              {occupancyReport.summary?.peakDay ? `${occupancyReport.summary.peakDay.displayDate} (${occupancyReport.summary.peakDay.occupiedRooms} rooms)` : '—'}
            </p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Avg ADR &amp; RevPAR</p>
            <div className="mt-1 text-2xl font-black text-gray-900">
              ₹{(occupancyReport.summary?.avgAdr || 0).toLocaleString('en-IN')}{' '}
              <span className="text-xs font-bold text-indigo-600">/ ₹{(occupancyReport.summary?.avgRevpar || 0).toLocaleString('en-IN')}</span>
            </div>
            <p className="text-[10px] text-gray-500 mt-1">Avg Room Rate / Rev per Available Room</p>
          </div>
        </div>
      )}

      {activeTab === 'brokers' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Total Brokers & Drivers</p>
            <div className="mt-1 text-2xl font-black text-gray-900">{brokersStats.totalBrokers || 0}</div>
            <p className="text-[10px] text-gray-500 mt-1">Unique partners & contacts</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-indigo-600 uppercase tracking-widest">Referred Bookings</p>
            <div className="mt-1 text-2xl font-black text-indigo-700">{brokersStats.totalBookings || 0}</div>
            <p className="text-[10px] text-gray-500 mt-1">Total guest stays referred</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-rose-600 uppercase tracking-widest">Total Commission Paid</p>
            <div className="mt-1 text-2xl font-black text-rose-600">₹{(brokersStats.totalCommission || 0).toLocaleString('en-IN')}</div>
            <p className="text-[10px] text-gray-500 mt-1">Commission disbursed</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Hotel Revenue Generated</p>
            <div className="mt-1 text-2xl font-black text-emerald-700">₹{(brokersStats.totalHotelRevenue || 0).toLocaleString('en-IN')}</div>
            <p className="text-[10px] text-gray-500 mt-1">Gross sales from referrals</p>
          </div>
        </div>
      )}
      {activeTab === 'khata' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-rose-600 uppercase tracking-widest">Market Credit Due (उधार)</p>
            <div className="mt-1 text-2xl font-black text-rose-700">₹{khataSummary.totalMarketDue.toLocaleString('en-IN')}</div>
            <p className="text-[10px] text-gray-500 mt-1">{khataSummary.dueGuestsCount} Guests owe payment</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Advance Held (जमा)</p>
            <div className="mt-1 text-2xl font-black text-emerald-700">₹{khataSummary.totalAdvanceHeld.toLocaleString('en-IN')}</div>
            <p className="text-[10px] text-gray-500 mt-1">{khataSummary.advanceGuestsCount} Guests with advance</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Net Khata Position</p>
            <div className="mt-1 text-2xl font-black text-gray-900">
              <span className={khataSummary.netBalance >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                {khataSummary.netBalance >= 0 ? `+₹${khataSummary.netBalance.toLocaleString('en-IN')}` : `-₹${Math.abs(khataSummary.netBalance).toLocaleString('en-IN')}`}
              </span>
            </div>
            <p className="text-[10px] text-gray-500 mt-1">Advance held minus market credit</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Khata Accounts</p>
            <div className="mt-1 text-2xl font-black text-gray-900">{khataSummary.totalCreditAccounts} Active</div>
            <p className="text-[10px] text-gray-500 mt-1">Regular guest accounts</p>
          </div>
        </div>
      )}

      {activeTab === 'laundry' && isLaundryEnabled && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Total Laundry Billed</p>
            <div className="mt-1 text-2xl font-black text-gray-900">₹{stats.totalLaundryBilled.toLocaleString('en-IN')}</div>
            <p className="text-[10px] text-gray-400 mt-1">From all dispatched batches</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Paid Out (Expense)</p>
            <div className="mt-1 text-2xl font-black text-rose-600">₹{stats.totalLaundryExpense.toLocaleString('en-IN')}</div>
            <p className="text-[10px] text-gray-400 mt-1">Deducted from hotel revenue</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Pending Vendor Bills</p>
            <div className="mt-1 text-2xl font-black text-amber-700">₹{stats.pendingLaundryDue.toLocaleString('en-IN')}</div>
            <p className="text-[10px] text-gray-400 mt-1">Unpaid to dhobi/vendor</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs">
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Linen Sent / Missing</p>
            <div className="mt-1 text-2xl font-black text-gray-900">
              {stats.totalPiecesSent} <span className="text-sm font-bold text-rose-500">({stats.totalPiecesMissing} missing)</span>
            </div>
            <p className="text-[10px] text-gray-400 mt-1">Pieces sent to laundry</p>
          </div>
        </div>
      )}

      {/* Advanced Filters */}
      <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex flex-col md:flex-row gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><Search size={16} /></div>
          <input 
            type="text" 
            placeholder={activeTab === 'gst' ? "Search GSTIN, Company Name, Guest, Invoice #..." : activeTab === 'expenses' ? "Search Expense Title, Category, Notes..." : activeTab === 'laundry' ? "Search Vendor, Order #..." : activeTab === 'khata' ? "Search Customer Name, Mobile, ID..." : activeTab === 'brokers' ? "Search Broker / Driver Name or Mobile..." : "Search Guest, Room..."} 
            value={searchQuery} 
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:ring-2 focus:ring-black outline-none transition-all" 
          />
        </div>
        
        {activeTab !== 'khata' && activeTab !== 'brokers' && (
          <select value={dateFilter} onChange={e => setDateFilter(e.target.value)} className="w-full md:w-48 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 focus:ring-2 focus:ring-black outline-none appearance-none">
            <option value="all">All Time</option>
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="week">This Week</option>
            <option value="month">This Month</option>
            <option value="custom">Custom Date & Time</option>
          </select>
        )}

        {activeTab === 'gst' && (
          <>
            <select
              value={gstClientFilter}
              onChange={e => setGstClientFilter(e.target.value)}
              className="w-full md:w-48 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 focus:ring-2 focus:ring-black outline-none appearance-none"
            >
              <option value="all">All Tax Invoices (B2B + B2C)</option>
              <option value="b2b">B2B Corporate (with GSTIN)</option>
              <option value="b2c">B2C Retail Guests</option>
            </select>
            <select
              value={gstRateFilter}
              onChange={e => setGstRateFilter(e.target.value)}
              className="w-full md:w-40 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 focus:ring-2 focus:ring-black outline-none appearance-none"
            >
              <option value="all">All Tax Slabs</option>
              <option value="12">12% Standard Room</option>
              <option value="18">18% Luxury Room</option>
              <option value="5">5% Food / Services</option>
            </select>
          </>
        )}

        {activeTab === 'khata' && (
          <select value={khataTypeFilter} onChange={e => setKhataTypeFilter(e.target.value)} className="w-full md:w-56 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 focus:ring-2 focus:ring-black outline-none appearance-none">
            <option value="all">All Khata Accounts</option>
            <option value="due">Only Market Due (उधार बाकी)</option>
            <option value="advance">Only Advance Held (जमा राशि)</option>
          </select>
        )}

        {(activeTab === 'transactions' || activeTab === 'expenses') && (
          <select value={paymentMethodFilter} onChange={e => setPaymentMethodFilter(e.target.value)} className="w-full md:w-48 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 focus:ring-2 focus:ring-black outline-none appearance-none">
            <option value="all">All Payment Methods</option>
            <option value="Cash">Cash (कैश)</option>
            <option value="UPI">UPI (GooglePay/PhonePe)</option>
            <option value="Card">Card / POS</option>
            {activeTab === 'transactions' && (
              <>
                <option value="Wallet">Wallet / Advance</option>
                <option value="Khata">Khata (उधार)</option>
                <option value="Bank">Bank Transfer</option>
              </>
            )}
          </select>
        )}

        {activeTab === 'expenses' && (
          <select value={expenseCategoryFilter} onChange={e => setExpenseCategoryFilter(e.target.value)} className="w-full md:w-48 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 focus:ring-2 focus:ring-black outline-none appearance-none">
            <option value="all">All Categories</option>
            <option value="Food & Groceries">Food & Groceries</option>
            <option value="Cleaning & Housekeeping">Cleaning & Housekeeping</option>
            <option value="Maintenance & Repairs">Maintenance & Repairs</option>
            <option value="Electricity & Utility">Electricity & Utility</option>
            <option value="Staff Salary / Advance">Staff Salary / Advance</option>
            <option value="Water Supply">Water Supply</option>
            <option value="Internet & Software">Internet & Software</option>
            <option value="Miscellaneous">Miscellaneous</option>
            <option value="Other">Other</option>
          </select>
        )}

        {(activeTab === 'bookings' || activeTab === 'transactions') && (
          <select
            value={staffFilter}
            onChange={e => setStaffFilter(e.target.value)}
            className="w-full md:w-48 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 focus:ring-2 focus:ring-black outline-none appearance-none"
          >
            <option value="all">All Staff / Receptionists</option>
            {staffList.map(s => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.role})
              </option>
            ))}
          </select>
        )}

        {globalProperty === 'all' && (
          <select value={hostelFilter} onChange={e => setHostelFilter(e.target.value)} className="w-full md:w-48 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 focus:ring-2 focus:ring-black outline-none appearance-none">
            <option value="all">All Properties</option>
            {hostels.map(h => <option key={h._id} value={h._id}>{h.name}</option>)}
          </select>
        )}
      </div>
      
      {/* Custom Date & Time Filter Panel with Hotel Shift Presets */}
      {dateFilter === 'custom' && (
        <div className="p-4 bg-gray-50 border border-gray-200/90 rounded-2xl space-y-3 animate-in fade-in slide-in-from-top-2">
          {/* Quick Shift Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-gray-500 mr-1 flex items-center gap-1">
              <Clock size={13} className="text-gray-600" /> Shift Presets:
            </span>
            <button
              type="button"
              onClick={() => applyShiftPreset('morning')}
              className="px-3 py-1.5 bg-white hover:bg-gray-100 text-gray-800 border border-gray-200 rounded-lg text-xs font-semibold transition-all shadow-2xs active:scale-95 cursor-pointer"
            >
              Morning (08:00 AM – 04:00 PM)
            </button>
            <button
              type="button"
              onClick={() => applyShiftPreset('evening')}
              className="px-3 py-1.5 bg-white hover:bg-gray-100 text-gray-800 border border-gray-200 rounded-lg text-xs font-semibold transition-all shadow-2xs active:scale-95 cursor-pointer"
            >
              Evening (04:00 PM – 11:59 PM)
            </button>
            <button
              type="button"
              onClick={() => applyShiftPreset('night')}
              className="px-3 py-1.5 bg-white hover:bg-gray-100 text-gray-800 border border-gray-200 rounded-lg text-xs font-semibold transition-all shadow-2xs active:scale-95 cursor-pointer"
            >
              Night (11:00 PM – 08:00 AM)
            </button>
            <button
              type="button"
              onClick={() => applyShiftPreset('hotel24')}
              className="px-3 py-1.5 bg-white hover:bg-gray-100 text-gray-800 border border-gray-200 rounded-lg text-xs font-semibold transition-all shadow-2xs active:scale-95 cursor-pointer"
            >
              Hotel 24h (12:00 PM – 12:00 PM)
            </button>
            <button
              type="button"
              onClick={() => applyShiftPreset('todayFull')}
              className="px-3 py-1.5 bg-white hover:bg-gray-100 text-gray-800 border border-gray-200 rounded-lg text-xs font-semibold transition-all shadow-2xs active:scale-95 cursor-pointer"
            >
              Full Day (00:00 – 23:59)
            </button>
            {(customStartTime || customEndTime) && (
              <button
                type="button"
                onClick={() => applyShiftPreset('clear')}
                className="px-2.5 py-1 text-gray-500 hover:text-gray-900 hover:bg-gray-200/60 rounded-lg text-xs font-semibold transition-colors ml-auto cursor-pointer"
              >
                Clear Times
              </button>
            )}
          </div>

          {/* Date & Time Inputs */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3 bg-white rounded-2xl border border-gray-200 shadow-2xs space-y-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-emerald-700 flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Start Date & Time (से)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="date"
                  value={customStart}
                  onChange={e => setCustomStart(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-black outline-none transition-all"
                />
                <input
                  type="time"
                  value={customStartTime}
                  onChange={e => setCustomStartTime(e.target.value)}
                  placeholder="00:00"
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-black outline-none transition-all"
                />
              </div>
            </div>

            <div className="p-3 bg-white rounded-2xl border border-gray-200 shadow-2xs space-y-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-red-700 flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-red-500"></span> End Date & Time (तक)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="date"
                  value={customEnd}
                  onChange={e => setCustomEnd(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-black outline-none transition-all"
                />
                <input
                  type="time"
                  value={customEndTime}
                  onChange={e => setCustomEndTime(e.target.value)}
                  placeholder="23:59"
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-black outline-none transition-all"
                />
              </div>
            </div>
          </div>

          {activeDateTimeRange?.label && (
            <div className="flex items-center justify-between text-xs bg-white px-4 py-2 rounded-xl border border-gray-200 font-bold text-gray-700">
              <span className="flex items-center gap-2">
                <Sparkles size={14} className="text-amber-500" /> Active Range: <span className="text-gray-900 font-black">{activeDateTimeRange.label}</span>
              </span>
              <span className="text-[10px] text-gray-400 font-medium">Exact minute precision</span>
            </div>
          )}
        </div>
      )}

      {/* Staff-wise Collection Breakdown (Transactions Tab) */}
      {activeTab === 'transactions' && stats.staffBreakdown && stats.staffBreakdown.length > 0 && (
        <div className="bg-white p-5 rounded-3xl border border-gray-200 shadow-xs">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
            <div>
              <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide flex items-center gap-2">
                <Users size={16} className="text-amber-600" /> Staff-Wise Collection & Shift Handover Tally
              </h3>
              <p className="text-xs text-gray-500 font-medium mt-0.5">
                Breakdown of physical cash and digital collections per receptionist in this time window
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowHandoverModal(true)}
              className="px-4 py-2 bg-gray-900 hover:bg-black text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-xs"
            >
              <Banknote size={14} className="text-amber-400" /> Print Shift Handover Voucher
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-3">
            {stats.staffBreakdown.map((staff, idx) => (
              <div key={staff.id || idx} className="p-3.5 bg-gray-50 rounded-2xl border border-gray-200/80 hover:border-gray-300 transition-colors">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-black text-white font-black text-xs flex items-center justify-center">
                      {staff.name?.charAt(0) || 'S'}
                    </div>
                    <div>
                      <p className="text-xs font-black text-gray-900 leading-tight">{staff.name}</p>
                      <p className="text-[10px] text-gray-400 capitalize">{staff.role}</p>
                    </div>
                  </div>
                  <span className="text-xs font-black text-gray-900">₹{staff.total.toLocaleString('en-IN')}</span>
                </div>

                <div className="grid grid-cols-3 gap-1.5 mt-3 pt-2 border-t border-gray-200/60 text-center">
                  <div className="bg-emerald-100/60 p-1.5 rounded-lg">
                    <p className="text-[9px] font-black text-emerald-800 uppercase">Cash</p>
                    <p className="text-xs font-black text-emerald-900 mt-0.5">₹{staff.cash.toLocaleString('en-IN')}</p>
                  </div>
                  <div className="bg-purple-100/60 p-1.5 rounded-lg">
                    <p className="text-[9px] font-black text-purple-800 uppercase">UPI</p>
                    <p className="text-xs font-black text-purple-900 mt-0.5">₹{staff.upi.toLocaleString('en-IN')}</p>
                  </div>
                  <div className="bg-blue-100/60 p-1.5 rounded-lg">
                    <p className="text-[9px] font-black text-blue-800 uppercase">Card/Other</p>
                    <p className="text-xs font-black text-blue-900 mt-0.5">₹{(staff.card + staff.other).toLocaleString('en-IN')}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Data Tables */}
      <div className="bg-white rounded-3xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          {activeTab === 'bookings' ? (
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">Date & Room</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">Guest Details</th>
                  <th className="px-6 py-4 font-black text-xs text-indigo-700 uppercase tracking-widest text-center">Head Count</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Gross Booked</th>
                  <th className="px-6 py-4 font-black text-xs text-orange-400 uppercase tracking-widest text-right">Commission</th>
                  <th className="px-6 py-4 font-black text-xs text-green-600 uppercase tracking-widest text-right">Net Profit</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">Status</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredStays.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="px-6 py-12 text-center text-gray-500 font-medium">
                      No bookings found for the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredStays.slice(0, visibleRows).map(stay => {
                    const net = (stay.totalAmount || 0) - (stay.commissionAmount || 0);
                    const occupants = stay.occupants || (Array.isArray(stay.coGuests) ? stay.coGuests.length + 1 : 1);
                    return (
                      <tr key={stay._id} className="hover:bg-gray-50/80 transition-colors">
                        <td className="px-6 py-4">
                          <p className="font-bold text-gray-900">{safeFormat(stay.checkInDate, 'dd MMM yyyy')}</p>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-xs font-bold text-indigo-600">Room {stay.room?.roomNumber}</span>
                            {stay.createdBy?.name && (
                              <span className="text-[10px] text-gray-400 font-medium truncate max-w-[120px]">
                                • {stay.createdBy.name}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <p className="font-bold text-gray-900">{stay.guest?.fullName}</p>
                          <p className="text-xs font-bold text-gray-500 mt-0.5">{stay.guest?.mobileNumber}</p>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 rounded-lg text-xs font-black">
                            {occupants} {occupants === 1 ? 'Guest' : 'Guests'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <p className="font-black text-gray-900">₹{stay.totalAmount}</p>
                          <p className="text-xs font-bold text-gray-500 mt-0.5">Paid: ₹{stay.paidAmount || 0}</p>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <p className="font-black text-orange-500">₹{stay.commissionAmount || 0}</p>
                          {stay.commissionTo && <p className="text-[10px] text-gray-400 mt-0.5">{stay.commissionTo}</p>}
                        </td>
                        <td className="px-6 py-4 text-right font-black text-green-600">
                          ₹{net}
                        </td>
                        <td className="px-6 py-4">
                          <span className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-lg ${
                            stay.status === 'Active' ? 'bg-green-50 text-green-700 border border-green-200' :
                            stay.status === 'Checked Out' ? 'bg-gray-100 text-gray-700' :
                            'bg-yellow-50 text-yellow-700 border border-yellow-200'
                          }`}>
                            {stay.status}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <button
                            onClick={() => handleDeleteStay(stay._id)}
                            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                            title="Delete Stay"
                          >
                            <Trash size={16} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : activeTab === 'transactions' ? (
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Date & Time</th>
                  <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Guest & Room</th>
                  <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Booking Info</th>
                  <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider text-right">Amount</th>
                  <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Payment Mode</th>
                  <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Collected By</th>
                  <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredPayments.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="px-6 py-12 text-center text-gray-500 font-medium">
                      No payment transactions found for the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredPayments.slice(0, visibleRows).map(p => (
                    <tr key={p._id} className="hover:bg-gray-50/70 transition-colors">
                      <td className="px-6 py-4">
                        <p className="font-semibold text-gray-900">{safeFormat(p.paymentDate, 'dd MMM yyyy')}</p>
                        <p className="text-xs text-gray-400 mt-0.5">{safeFormat(p.paymentDate, 'hh:mm a')}</p>
                      </td>
                      <td className="px-6 py-4">
                        <p className="font-bold text-gray-900">{p.guest?.fullName || 'N/A'}</p>
                        <p className="text-xs text-gray-500 mt-0.5 font-medium">Room {p.stay?.room?.roomNumber || 'N/A'}</p>
                      </td>
                      <td className="px-6 py-4">
                        <span className="font-mono text-xs text-gray-600 block">{p.stay?.bookingNumber ? `#${p.stay.bookingNumber}` : 'Direct'}</span>
                        <span className="text-[11px] text-gray-400">{p.stay?.occupants || 1} {(p.stay?.occupants || 1) > 1 ? 'Guests' : 'Guest'}</span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <p className="font-bold text-emerald-700 font-mono text-base">₹{Number(p.amount).toLocaleString('en-IN')}</p>
                      </td>
                      <td className="px-6 py-4">
                        <span className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border ${
                          p.paymentMethod === 'Cash' ? 'bg-emerald-50 text-emerald-800 border-emerald-200/80' :
                          p.paymentMethod === 'UPI' ? 'bg-blue-50 text-blue-800 border-blue-200/80' :
                          'bg-gray-100 text-gray-800 border-gray-200'
                        }`}>
                          {p.paymentMethod}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <p className="font-medium text-gray-800 text-xs">{p.createdBy?.name || 'Receptionist'}</p>
                        <p className="text-[10px] text-gray-400 capitalize">{p.createdBy?.role || 'Staff'}</p>
                      </td>
                      <td className="px-6 py-4">
                        <p className="text-xs text-gray-500 max-w-[150px] truncate">{p.note || '-'}</p>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : activeTab === 'expenses' ? (
            /* DAILY EXPENSES TABLE */
            <div className="space-y-0">
              <div className="p-4 bg-gray-50/70 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-gray-900">Daily Operating Expenses Register</h3>
                  <p className="text-xs text-gray-500">Expenses paid via Cash are deducted from your drawer counter cash in real-time.</p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <span className="text-[11px] font-semibold text-gray-400 block uppercase">Total Deducted</span>
                    <span className="text-lg font-black text-rose-600 font-mono">-₹{stats.totalExpenses.toLocaleString('en-IN')}</span>
                  </div>
                  <button
                    onClick={() => setShowExpenseModal(true)}
                    className="px-3.5 py-2 bg-gray-900 hover:bg-black text-white font-semibold text-xs rounded-xl shadow-xs flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <PlusCircle size={14} className="text-rose-400" /> Add Expense
                  </button>
                </div>
              </div>
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-gray-50/40 border-b border-gray-200">
                  <tr>
                    <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Date & Time</th>
                    <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Expense Title</th>
                    <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Category</th>
                    <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Paid Via</th>
                    <th className="px-6 py-3.5 font-bold text-xs text-rose-600 uppercase tracking-wider text-right">Amount (Deducted)</th>
                    <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Recorded By</th>
                    <th className="px-6 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="px-6 py-12 text-center text-gray-500 font-medium">
                        No expenses recorded for this period. Click "Add Expense" to record daily grocery, maintenance, or staff payouts.
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.slice(0, visibleRows).map(exp => (
                      <tr key={exp._id} className="hover:bg-gray-50/70 transition-colors">
                        <td className="px-6 py-4">
                          <p className="font-semibold text-gray-900">{safeFormat(exp.expenseDate || exp.createdAt, 'dd MMM yyyy')}</p>
                          <p className="text-xs text-gray-400 mt-0.5">{safeFormat(exp.expenseDate || exp.createdAt, 'hh:mm a')}</p>
                        </td>
                        <td className="px-6 py-4">
                          <p className="font-bold text-gray-900">{exp.title}</p>
                          {exp.notes && <p className="text-xs text-gray-500 max-w-[200px] truncate">{exp.notes}</p>}
                        </td>
                        <td className="px-6 py-4">
                          <span className="px-2.5 py-1 bg-gray-100 text-gray-700 rounded-md text-xs font-semibold">
                            {exp.category}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border ${
                            exp.paymentMethod === 'Cash' ? 'bg-amber-50 text-amber-800 border-amber-200/80' :
                            exp.paymentMethod === 'UPI' ? 'bg-blue-50 text-blue-800 border-blue-200/80' :
                            'bg-gray-100 text-gray-800 border-gray-200'
                          }`}>
                            {exp.paymentMethod} {exp.paymentMethod === 'Cash' && '(Drawer)'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <p className="font-bold text-rose-600 text-base font-mono">-₹{Number(exp.amount).toLocaleString('en-IN')}</p>
                        </td>
                        <td className="px-6 py-4">
                          <p className="font-medium text-gray-800 text-xs">{exp.createdBy?.name || 'Staff'}</p>
                          <p className="text-[10px] text-gray-400 capitalize">{exp.createdBy?.role || 'Staff'}</p>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <button
                            onClick={() => handleDeleteExpense(exp._id)}
                            className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Delete Expense"
                          >
                            <Trash size={15} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : activeTab === 'laundry' && isLaundryEnabled ? (
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">Order & Date</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">Vendor / Dhobi</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-center">Linen Pieces</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Bill Amount</th>
                  <th className="px-6 py-4 font-black text-xs text-indigo-700 uppercase tracking-widest text-right">Paid (Expense)</th>
                  <th className="px-6 py-4 font-black text-xs text-amber-600 uppercase tracking-widest text-right">Due</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">Payment</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredLaundryOrders.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="px-6 py-12 text-center text-gray-500 font-medium">
                      No laundry orders found for the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredLaundryOrders.slice(0, visibleRows).map(order => {
                    const due = Math.max(0, (order.totalAmount || 0) - (order.paidAmount || 0));
                    return (
                      <tr key={order._id} className="hover:bg-gray-50/80 transition-colors">
                        <td className="px-6 py-4">
                          <p className="font-mono font-bold text-gray-900">{order.orderNumber}</p>
                          <p className="text-xs text-gray-500 mt-0.5">{safeFormat(order.sentDate || order.createdAt, 'dd MMM yyyy')}</p>
                        </td>
                        <td className="px-6 py-4">
                          <p className="font-bold text-gray-900">{order.vendorName}</p>
                          {order.vendorPhone && <p className="text-xs text-gray-500 mt-0.5">{order.vendorPhone}</p>}
                        </td>
                        <td className="px-6 py-4 text-center">
                          <span className="font-bold text-gray-900">{order.totalPiecesSent || 0} sent</span>
                          {order.status === 'Received' && (
                            <span className="text-xs text-emerald-700 block mt-0.5 font-medium">{order.totalPiecesReceived || 0} recvd</span>
                          )}
                          {(order.totalPiecesMissing || 0) > 0 && (
                            <span className="text-xs text-rose-600 block mt-0.5 font-bold">⚠️ {order.totalPiecesMissing} missing</span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <p className="font-black text-gray-900">₹{order.totalAmount || 0}</p>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <p className="font-black text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg inline-block">₹{order.paidAmount || 0}</p>
                        </td>
                        <td className="px-6 py-4 text-right">
                          {due > 0 ? (
                            <span className="font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded inline-block">₹{due}</span>
                          ) : (
                            <span className="text-xs font-bold text-emerald-600">Cleared</span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <span className={`px-2.5 py-1 text-[10px] font-black uppercase tracking-wider rounded-lg border ${
                            order.paymentStatus === 'Paid' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                            order.paymentStatus === 'Partial' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                            'bg-rose-50 text-rose-700 border-rose-200'
                          }`}>
                            {order.paymentStatus}
                          </span>
                          {order.paymentMethod && <span className="block text-[10px] text-gray-400 mt-0.5">{order.paymentMethod}</span>}
                        </td>
                        <td className="px-6 py-4">
                          <span className={`px-2.5 py-1 text-[10px] font-black uppercase tracking-wider rounded-lg ${
                            order.status === 'Received' ? 'bg-emerald-100 text-emerald-800' :
                            order.status === 'Cancelled' ? 'bg-gray-100 text-gray-600' :
                            'bg-blue-100 text-blue-800'
                          }`}>
                            {order.status === 'Sent' ? 'With Dhobi' : order.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : activeTab === 'khata' ? (
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">Customer Details</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">ID Proof</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Market Due (उधार)</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Advance Held (जमा)</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-center">Net Balance</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredKhataCustomers.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="px-6 py-12 text-center text-gray-500 font-medium">
                      No customer khata records found.
                    </td>
                  </tr>
                ) : (
                  filteredKhataCustomers.slice(0, visibleRows).map(customer => {
                    const bal = Number(customer.ledgerBalance) || 0;
                    const cleanMobile = customer.mobileNumber ? customer.mobileNumber.replace(/[^0-9]/g, '') : '';
                    const phone = cleanMobile.length === 10 ? `91${cleanMobile}` : cleanMobile;
                    const waText = bal < 0 
                      ? encodeURIComponent(`Namaste ${customer.fullName}, this is a reminder from the hotel regarding your pending khata due balance of ₹${Math.abs(bal).toLocaleString('en-IN')}. Kindly clear this at your earliest convenience. Thank you!`)
                      : encodeURIComponent(`Namaste ${customer.fullName}, your current advance deposit balance with the hotel is ₹${bal.toLocaleString('en-IN')}. Thank you for choosing us!`);
                    const waLink = phone ? `https://wa.me/${phone}?text=${waText}` : null;

                    return (
                      <tr key={customer._id} className="hover:bg-gray-50/80 transition-colors">
                        <td className="px-6 py-4">
                          <Link to={`/guests/${customer._id}?tab=khata`} className="font-bold text-gray-900 hover:text-indigo-600 transition-colors">
                            {customer.fullName}
                          </Link>
                          <p className="text-xs text-gray-500 mt-0.5">{customer.mobileNumber || 'No mobile'}</p>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-xs font-bold text-gray-700 bg-gray-100 px-2.5 py-1 rounded-md">
                            {customer.idProofType}: {customer.idProofNumber || '-'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          {customer.dueAmount > 0 ? (
                            <span className="font-black text-red-600 bg-red-50 px-2.5 py-1 rounded-lg inline-block">
                              ₹{customer.dueAmount.toLocaleString('en-IN')}
                            </span>
                          ) : (
                            <span className="text-gray-400 font-medium">₹0</span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right">
                          {customer.advanceAmount > 0 ? (
                            <span className="font-black text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg inline-block">
                              ₹{customer.advanceAmount.toLocaleString('en-IN')}
                            </span>
                          ) : (
                            <span className="text-gray-400 font-medium">₹0</span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-center">
                          <span className={`px-2.5 py-1 text-xs font-black uppercase tracking-wider rounded-lg border ${
                            bal < 0 ? 'bg-red-50 text-red-700 border-red-200' :
                            bal > 0 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                            'bg-gray-50 text-gray-600 border-gray-200'
                          }`}>
                            {bal < 0 ? `Due: ₹${Math.abs(bal).toLocaleString('en-IN')}` :
                             bal > 0 ? `Advance: ₹${bal.toLocaleString('en-IN')}` :
                             'Cleared ₹0'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {waLink && (
                              <a
                                href={waLink}
                                target="_blank"
                                rel="noreferrer"
                                className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-black transition-colors flex items-center gap-1 active:scale-95"
                                title="Send WhatsApp Reminder / Statement"
                              >
                                <Share2 size={13} /> WhatsApp
                              </a>
                            )}
                            <Link
                              to={`/guests/${customer._id}?tab=khata`}
                              className="px-3.5 py-1.5 bg-black hover:bg-gray-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95 flex items-center gap-1"
                            >
                              Passbook &rarr;
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : activeTab === 'brokers' ? (
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">Broker / Driver Details</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-center">Bookings Referred</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Commission Paid</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Hotel Revenue</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-center">Avg Comm / Booking</th>
                  <th className="px-6 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Quick Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredBrokers.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="px-6 py-12 text-center text-gray-500 font-medium">
                      <Car size={32} className="mx-auto mb-2 text-gray-300" />
                      <p>No broker or auto referral records found.</p>
                      <p className="text-xs text-gray-400 mt-1">Brokers and commission numbers are recorded during guest check-in.</p>
                    </td>
                  </tr>
                ) : (
                  filteredBrokers.map((broker, idx) => {
                    const cleanPhone = (broker.phone || '').replace(/\D/g, '');
                    const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
                    const avgComm = broker.totalBookings > 0 ? Math.round(broker.totalCommission / broker.totalBookings) : 0;
                    return (
                      <tr key={idx} className="hover:bg-gray-50/80 transition-colors">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center font-black text-sm shrink-0">
                              {broker.name ? broker.name.charAt(0).toUpperCase() : <Car size={16} />}
                            </div>
                            <div>
                              <p className="font-black text-gray-950 text-sm leading-snug">{broker.name || 'Unnamed Partner'}</p>
                              <p className="text-xs font-semibold text-gray-500 mt-0.5">{broker.phone ? `📞 ${broker.phone}` : 'No phone recorded'}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <span className="font-black text-xs bg-indigo-50 text-indigo-700 border border-indigo-200 px-3 py-1 rounded-lg inline-block">
                            {broker.totalBookings} Bookings
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <span className="font-black text-rose-600 bg-rose-50 px-3 py-1 rounded-lg inline-block text-sm">
                            ₹{(broker.totalCommission || 0).toLocaleString('en-IN')}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <span className="font-black text-emerald-700 bg-emerald-50 px-3 py-1 rounded-lg inline-block text-sm">
                            ₹{(broker.totalHotelRevenue || 0).toLocaleString('en-IN')}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <span className="font-bold text-gray-700 text-xs bg-gray-100 px-2.5 py-1 rounded-md">
                            ₹{avgComm.toLocaleString('en-IN')} / stay
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {broker.phone && (
                              <a
                                href={`tel:${broker.phone}`}
                                className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1 active:scale-95"
                                title={`Direct Call ${broker.name}`}
                              >
                                <Phone size={13} /> Call
                              </a>
                            )}
                            {waPhone && (
                              <a
                                href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`Namaste ${broker.name || 'Bhaiya'}, this message is from the hotel reception.`)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1 active:scale-95"
                                title={`WhatsApp ${broker.name}`}
                              >
                                <MessageCircle size={13} /> WhatsApp
                              </a>
                            )}
                            {!broker.phone && (
                              <span className="text-xs text-gray-400 italic">No mobile</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : activeTab === 'gst' ? (
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">Invoice Date & #</th>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest">Client / Entity Details</th>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-center">Party GSTIN & Type</th>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-center">Room</th>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Taxable Value</th>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-center">Rate</th>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">CGST</th>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">SGST</th>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">IGST</th>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Total GST</th>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-right">Invoice Total</th>
                  <th className="px-5 py-4 font-black text-xs text-gray-500 uppercase tracking-widest text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {gstLedgerData.records.length === 0 ? (
                  <tr>
                    <td colSpan="12" className="px-6 py-12 text-center text-gray-500 font-medium">
                      <Building size={32} className="mx-auto mb-2 text-gray-300" />
                      <p>No GST invoice records found for the selected filters.</p>
                      <p className="text-xs text-gray-400 mt-1">Stays with GST enabled or corporate GSTIN invoices will appear here.</p>
                    </td>
                  </tr>
                ) : (
                  gstLedgerData.records.slice(0, visibleRows).map((r, idx) => (
                    <tr key={idx} className="hover:bg-gray-50/80 transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="font-mono font-bold text-xs text-blue-900">{r.invoiceNumber}</p>
                        <p className="text-[11px] font-semibold text-gray-500 mt-0.5">{safeFormat(r.date, 'dd MMM yyyy, hh:mm a')}</p>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <div>
                            <p className="font-black text-gray-900 text-xs leading-snug">
                              {r.companyName ? (
                                <span className="text-blue-950 font-black">{r.companyName}</span>
                              ) : (
                                r.guestName
                              )}
                            </p>
                            {r.companyName && (
                              <p className="text-[10px] text-gray-500 font-medium">Guest: {r.guestName}</p>
                            )}
                            {r.mobileNumber && (
                              <p className="text-[10px] text-gray-400 font-medium">📞 {r.mobileNumber}</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        {r.isB2B ? (
                          <div className="inline-flex flex-col items-center">
                            <span className="font-mono text-[11px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                              {r.gstin}
                            </span>
                            <span className="text-[9px] font-black uppercase text-emerald-700 mt-0.5">B2B Registered</span>
                          </div>
                        ) : (
                          <div className="inline-flex flex-col items-center">
                            <span className="font-mono text-[11px] font-semibold text-gray-500 bg-gray-100 border border-gray-200 px-2 py-0.5 rounded">
                              UNREGISTERED
                            </span>
                            <span className="text-[9px] font-bold uppercase text-gray-400 mt-0.5">B2C Retail</span>
                          </div>
                        )}
                        <span className="block text-[9px] font-bold text-gray-400 mt-0.5">
                          {r.isInterState ? 'Inter-State (IGST)' : 'Intra-State'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <span className="font-bold text-xs bg-gray-100 text-gray-800 px-2 py-0.5 rounded border border-gray-200">
                          Room {r.roomNumber}
                        </span>
                        <span className="block text-[10px] text-gray-400 mt-0.5">{r.roomCategory}</span>
                      </td>
                      <td className="px-5 py-3.5 text-right font-bold text-gray-800 text-xs">
                        ₹{r.taxableAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <span className="font-black text-[11px] bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded">
                          {r.gstRate}%
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right font-semibold text-gray-700 text-xs">
                        {r.cgst > 0 ? `₹${r.cgst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right font-semibold text-gray-700 text-xs">
                        {r.sgst > 0 ? `₹${r.sgst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right font-semibold text-purple-700 text-xs">
                        {r.igst > 0 ? `₹${r.igst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right font-black text-blue-900 text-xs">
                        ₹{r.totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <span className="font-black text-gray-950 text-xs">
                          ₹{r.invoiceTotal.toLocaleString('en-IN')}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <button
                          type="button"
                          onClick={() => setSelectedStayForInvoice(r.stay)}
                          className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition-all flex items-center gap-1 mx-auto active:scale-95 cursor-pointer shadow-2xs"
                          title="View Official Tax Invoice"
                        >
                          <Printer size={13} /> View Bill
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {gstLedgerData.records.length > 0 && (
                <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-black text-xs">
                  <tr>
                    <td colSpan="4" className="px-5 py-3.5 text-slate-800 uppercase tracking-wider text-right">
                      Total Output Tax Liability ({gstLedgerData.totalInvoices} Invoices):
                    </td>
                    <td className="px-5 py-3.5 text-right text-slate-900">
                      ₹{gstLedgerData.totalTaxable.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-5 py-3.5 text-center text-slate-500">—</td>
                    <td className="px-5 py-3.5 text-right text-slate-900">
                      ₹{gstLedgerData.totalCgst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-5 py-3.5 text-right text-slate-900">
                      ₹{gstLedgerData.totalSgst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-5 py-3.5 text-right text-purple-800">
                      ₹{gstLedgerData.totalIgst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-5 py-3.5 text-right text-blue-900 font-black text-sm">
                      ₹{gstLedgerData.totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-5 py-3.5 text-right text-slate-950 font-black text-sm">
                      ₹{gstLedgerData.totalGross.toLocaleString('en-IN')}
                    </td>
                    <td className="px-5 py-3.5"></td>
                  </tr>
                </tfoot>
              )}
            </table>
          ) : activeTab === 'restaurant' && isRestaurantEnabled ? (
            /* 🍽️ RESTAURANT & FOOD POS ORDERS LEDGER */
            <div className="space-y-0">
              {/* Header Banner with Mini Metrics */}
              <div className="p-4 sm:p-5 bg-gradient-to-r from-orange-50/80 via-amber-50/50 to-white border-b border-orange-200/80 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 bg-orange-500 text-white rounded-lg">
                      <UtensilsCrossed size={16} />
                    </span>
                    <h3 className="text-sm sm:text-base font-black text-gray-950">Restaurant & Food POS Sales Ledger</h3>
                    <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider bg-orange-100 text-orange-800 rounded-md border border-orange-300">
                       Speed POS
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 font-medium mt-1">
                    Table dining, room service & takeaway bills recorded with direct cash drawer sync and KOT tracking.
                  </p>
                </div>

                {/* KPI Metric Badges */}
                <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                  <div className="bg-white px-3 py-2 rounded-xl border border-orange-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-gray-400 uppercase block">Total Food Sales</span>
                    <span className="text-base font-black text-gray-950">₹{restaurantStats.totalFoodSales.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="bg-white px-3 py-2 rounded-xl border border-emerald-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-emerald-700 uppercase block">Food Cash (Galla)</span>
                    <span className="text-base font-black text-emerald-700">₹{restaurantStats.foodCash.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="bg-white px-3 py-2 rounded-xl border border-blue-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-blue-700 uppercase block">UPI / Card Food</span>
                    <span className="text-base font-black text-blue-800">₹{(restaurantStats.foodUpi + restaurantStats.foodCard).toLocaleString('en-IN')}</span>
                  </div>
                  <div className="bg-white px-3 py-2 rounded-xl border border-indigo-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-indigo-700 uppercase block">Room Folio (Bill)</span>
                    <span className="text-base font-black text-indigo-800">₹{restaurantStats.foodFolio.toLocaleString('en-IN')}</span>
                  </div>
                  <Link
                    to="/pos"
                    className="px-3.5 py-2 bg-orange-600 hover:bg-orange-700 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                  >
                    <UtensilsCrossed size={14} /> Open POS
                  </Link>
                </div>
              </div>

              {/* Revenue Mix Progress Bar */}
              {(() => {
                const directFood = (restaurantStats.foodCash || 0) + (restaurantStats.foodUpi || 0) + (restaurantStats.foodCard || 0);
                const combinedGross = (stats.totalCollected || 0) + directFood;
                if (combinedGross <= 0) return null;
                return (
                  <div className="px-5 py-2.5 bg-orange-50/40 border-b border-orange-100 flex items-center justify-between gap-4 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-gray-700">Business Revenue Mix:</span>
                      <span className="inline-flex items-center gap-1 font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                        🏨 Rooms: {Math.round(((stats.totalCollected || 0) / combinedGross) * 100)}% (₹{(stats.totalCollected || 0).toLocaleString('en-IN')})
                      </span>
                      <span className="inline-flex items-center gap-1 font-bold text-orange-700 bg-orange-50 px-2 py-0.5 rounded border border-orange-200">
                        🍽️ Food POS (Direct): {Math.round((directFood / combinedGross) * 100)}% (₹{directFood.toLocaleString('en-IN')})
                      </span>
                    </div>
                    <div className="text-[11px] font-black text-gray-900">
                      Combined Gross: ₹{combinedGross.toLocaleString('en-IN')}
                    </div>
                  </div>
                );
              })()}

              {/* Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm whitespace-nowrap">
                  <thead className="bg-gray-50/80 border-b border-gray-200">
                    <tr>
                      <th className="px-5 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Order # & Time</th>
                      <th className="px-5 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Order Type / Target</th>
                      <th className="px-5 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider">Guest / Contact</th>
                      <th className="px-5 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider min-w-[200px]">Items Summary</th>
                      <th className="px-5 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider text-center">Payment Mode</th>
                      <th className="px-5 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider text-center">Payment Status</th>
                      <th className="px-5 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider text-right">Amount (₹)</th>
                      <th className="px-5 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider text-center">Billed By</th>
                      <th className="px-5 py-3.5 font-bold text-xs text-gray-500 uppercase tracking-wider text-center">Receipt & KOT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredRestaurantOrders.length === 0 ? (
                      <tr>
                        <td colSpan="9" className="py-12 text-center text-gray-400">
                          <ChefHat className="mx-auto h-10 w-10 text-gray-300 mb-2" />
                          <p className="font-semibold text-gray-600">No restaurant orders found in this period</p>
                          <p className="text-xs text-gray-400 mt-1">Orders settled via POS terminal or Room Service will show up here.</p>
                        </td>
                      </tr>
                    ) : (
                      filteredRestaurantOrders.slice(0, visibleRows).map((order) => {
                        const targetHostel = hostels.find(h => (h._id || h) === (order.hostel?._id || order.hostel)) || hostels[0];
                        const itemsList = (order.items || []).map(i => `${i.quantity}x ${i.name}`).join(', ');
                        const mode = (order.paymentMethod || 'Cash').toUpperCase();
                        const isPaid = order.paymentStatus === 'Paid';
                        const isRoom = order.paymentMethod === 'RoomFolio' || order.paymentStatus === 'AddedToRoom' || order.paymentStatus === 'Charged to Room';

                        return (
                          <tr key={order._id} className="hover:bg-orange-50/30 transition-colors">
                            {/* Order # & Time */}
                            <td className="px-5 py-3.5">
                              <span className="font-mono font-bold text-gray-900 text-xs block">
                                {order.orderNumber || `#${order._id.slice(-6).toUpperCase()}`}
                              </span>
                              <span className="text-[11px] text-gray-400 flex items-center gap-1 mt-0.5">
                                <Clock size={11} /> {safeFormat(order.createdAt, 'dd MMM, hh:mm a')}
                              </span>
                            </td>

                            {/* Order Type / Target */}
                            <td className="px-5 py-3.5">
                              <div className="flex items-center gap-1.5">
                                <span className={`px-2 py-0.5 text-[10px] font-black uppercase rounded-md border ${
                                  (order.orderType === 'Dine-In' || order.orderType === 'DineIn') ? 'bg-amber-50 text-amber-900 border-amber-200' :
                                  (order.orderType === 'Room Service' || order.orderType === 'RoomService') ? 'bg-indigo-50 text-indigo-900 border-indigo-200' :
                                  'bg-emerald-50 text-emerald-900 border-emerald-200'
                                }`}>
                                  {(order.orderType === 'Dine-In' || order.orderType === 'DineIn') ? (order.tableOrRoom || `Table ${order.tableNumber || '-'}`) :
                                   (order.orderType === 'Room Service' || order.orderType === 'RoomService') ? (order.tableOrRoom || `Room ${order.roomNumber || order.stay?.room?.roomNumber || '-'}`) :
                                   order.orderType || 'Takeaway'}
                                </span>
                              </div>
                              {(order.orderType === 'Room Service' || order.orderType === 'RoomService') && (
                                <span className="text-[10px] text-indigo-700 font-bold block mt-0.5">
                                  Room Service
                                </span>
                              )}
                            </td>

                            {/* Guest Details */}
                            <td className="px-5 py-3.5">
                              <p className="font-bold text-gray-900 text-xs">{order.guestName || order.customerName || 'Walk-in Guest'}</p>
                              {(order.guestPhone || order.customerPhone) && (
                                <p className="text-[11px] text-gray-400 font-mono">{order.guestPhone || order.customerPhone}</p>
                              )}
                            </td>

                            {/* Items Summary */}
                            <td className="px-5 py-3.5">
                              <p className="text-xs text-gray-700 max-w-[280px] truncate font-medium" title={itemsList}>
                                {itemsList || '—'}
                              </p>
                              <span className="text-[10px] text-gray-400 font-bold">
                                {(order.items || []).reduce((acc, i) => acc + (i.quantity || 1), 0)} items ordered
                              </span>
                            </td>

                            {/* Payment Mode */}
                            <td className="px-5 py-3.5 text-center">
                              <span className={`px-2.5 py-1 text-[11px] font-bold rounded-md border inline-block ${
                                mode === 'CASH' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                                mode === 'UPI' ? 'bg-blue-50 text-blue-800 border-blue-200' :
                                mode === 'CARD' ? 'bg-purple-50 text-purple-800 border-purple-200' :
                                isRoom ? 'bg-indigo-50 text-indigo-800 border-indigo-200' :
                                'bg-gray-100 text-gray-800 border-gray-200'
                              }`}>
                                {isRoom ? 'Room Folio' : mode}
                              </span>
                            </td>

                            {/* Payment Status */}
                            <td className="px-5 py-3.5 text-center">
                              <span className={`px-2 py-0.5 text-[10px] font-black rounded-md uppercase tracking-wider inline-block ${
                                isPaid ? 'bg-emerald-100 text-emerald-800' :
                                isRoom ? 'bg-indigo-100 text-indigo-800' :
                                'bg-amber-100 text-amber-800'
                              }`}>
                                {isPaid ? 'Paid' : isRoom ? 'Added To Room' : (order.paymentStatus || 'Pending')}
                              </span>
                            </td>

                            {/* Bill Amount */}
                            <td className="px-5 py-3.5 text-right">
                              <span className="font-mono font-black text-gray-950 text-sm block">
                                ₹{(order.totalAmount || 0).toLocaleString('en-IN')}
                              </span>
                              {(order.discount > 0 || order.taxAmount > 0) && (
                                <span className="text-[10px] text-gray-400 font-mono">
                                  {order.discount > 0 ? `-${order.discount} Disc ` : ''}
                                  {order.taxAmount > 0 ? `+${order.taxAmount} Tax` : ''}
                                </span>
                              )}
                            </td>

                            {/* Billed By */}
                            <td className="px-5 py-3.5 text-center">
                              <span className="text-xs font-semibold text-gray-700 block">
                                {order.billedBy?.name || 'Staff'}
                              </span>
                              <span className="text-[10px] text-gray-400 capitalize">
                                {order.billedBy?.role || 'Reception'}
                              </span>
                            </td>

                            {/* Action Buttons */}
                            <td className="px-5 py-3.5 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => printRestaurantReceiptLazy(order, targetHostel, '80mm')}
                                  className="px-2 py-1 bg-white hover:bg-orange-50 text-orange-700 border border-orange-200 rounded-lg text-xs font-bold transition-all shadow-2xs flex items-center gap-1 active:scale-95 cursor-pointer"
                                  title="Print 80mm / 58mm Thermal Receipt"
                                >
                                  <Printer size={12} /> Receipt
                                </button>
                                <button
                                  type="button"
                                  onClick={() => printKitchenKOTLazy(order, targetHostel)}
                                  className="px-2 py-1 bg-white hover:bg-gray-100 text-gray-700 border border-gray-200 rounded-lg text-xs font-bold transition-all shadow-2xs flex items-center gap-1 active:scale-95 cursor-pointer"
                                  title="Print KOT Slip"
                                >
                                  <ChefHat size={12} /> KOT
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {filteredRestaurantOrders.length > 0 && (
                    <tfoot className="bg-orange-50/50 border-t-2 border-orange-200 font-black text-xs">
                      <tr>
                        <td colSpan="4" className="px-5 py-3.5 text-orange-950 uppercase tracking-wider">
                          Total Restaurant Sales ({filteredRestaurantOrders.length} Orders):
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          <span className="text-[11px] text-emerald-800 font-bold">
                            Cash: ₹{restaurantStats.foodCash.toLocaleString('en-IN')}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          <span className="text-[11px] text-blue-800 font-bold">
                            UPI/Card: ₹{(restaurantStats.foodUpi + restaurantStats.foodCard).toLocaleString('en-IN')}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono font-black text-sm text-orange-950">
                          ₹{restaurantStats.totalFoodSales.toLocaleString('en-IN')}
                        </td>
                        <td colSpan="2" className="px-5 py-3.5 text-right text-gray-500 font-normal text-[11px]">
                          Folio: ₹{restaurantStats.foodFolio.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          ) : activeTab === 'banquet' && isBanquetEnabled ? (
            <div className="space-y-0">
              <div className="p-4 sm:p-5 bg-gradient-to-r from-purple-50/80 via-indigo-50/40 to-white border-b border-purple-200/80 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 bg-purple-600 text-white rounded-lg">
                      <Sparkles size={16} />
                    </span>
                    <h3 className="text-sm sm:text-base font-black text-gray-950">Banquet, Conference & Events Ledger</h3>
                  </div>
                  <p className="text-xs text-gray-500 font-medium mt-1">
                    Hall rentals, catering plates, add-on packages & synced advance collections across events.
                  </p>
                </div>
                <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                  <div className="bg-white px-3 py-2 rounded-xl border border-purple-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-gray-400 uppercase block">Total Billed</span>
                    <span className="text-base font-black text-gray-950">₹{banquetStats.totalBilled.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="bg-white px-3 py-2 rounded-xl border border-emerald-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-emerald-700 uppercase block">Cash Collected</span>
                    <span className="text-base font-black text-emerald-700">₹{banquetStats.cashCollected.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="bg-white px-3 py-2 rounded-xl border border-blue-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-blue-700 uppercase block">UPI / Card / Bank</span>
                    <span className="text-base font-black text-blue-800">₹{banquetStats.digitalCollected.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="bg-white px-3 py-2 rounded-xl border border-rose-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-rose-700 uppercase block">Balance Pending</span>
                    <span className="text-base font-black text-rose-700">₹{banquetStats.totalPending.toLocaleString('en-IN')}</span>
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-gray-50 border-b border-gray-200 text-[10px] uppercase tracking-wider text-gray-500 font-bold">
                    <tr>
                      <th className="px-5 py-3">Booking # & Date</th>
                      <th className="px-5 py-3">Event & Venue</th>
                      <th className="px-5 py-3">Client / Corporate</th>
                      <th className="px-5 py-3 text-right">Billed (Incl. GST)</th>
                      <th className="px-5 py-3 text-right">Paid</th>
                      <th className="px-5 py-3 text-right">Pending Due</th>
                      <th className="px-5 py-3 text-center">Status</th>
                      <th className="px-5 py-3 text-center">Bill</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 text-xs">
                    {filteredBanquetBookings.length === 0 ? (
                      <tr>
                        <td colSpan="8" className="px-5 py-10 text-center text-gray-400 font-bold">
                          No banquet bookings match the current filters.
                        </td>
                      </tr>
                    ) : (
                      filteredBanquetBookings.slice(0, visibleRows).map((b) => (
                        <tr key={b._id} className="hover:bg-purple-50/20">
                          <td className="px-5 py-3.5">
                            <span className="font-mono font-black text-purple-700 block">{b.bookingNumber}</span>
                            <span className="text-[11px] text-gray-500 font-semibold">{b.eventDate} • {b.slotType}</span>
                          </td>
                          <td className="px-5 py-3.5">
                            <span className="font-black text-gray-900 block">{b.eventTitle}</span>
                            <span className="text-[11px] text-gray-500 font-semibold">{b.hallName} • {b.expectedGuests} Pax</span>
                          </td>
                          <td className="px-5 py-3.5">
                            <span className="font-bold text-gray-900 block">{b.clientName}</span>
                            <span className="text-[11px] text-gray-500">{b.clientPhone}{b.companyName ? ` • ${b.companyName}` : ''}</span>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono font-black text-gray-950">
                            ₹{Number(b.grandTotal || 0).toLocaleString('en-IN')}
                            {b.gstEnabled && (
                              <span className="block text-[10px] font-normal text-gray-400">
                                Tax ₹{Number(b.taxAmount || 0).toLocaleString('en-IN')} ({b.gstRate}%)
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono font-black text-emerald-700">
                            ₹{Number(b.paidAmount || 0).toLocaleString('en-IN')}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono font-black">
                            <span className={b.balanceDue > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                              ₹{Number(b.balanceDue || 0).toLocaleString('en-IN')}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-center">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-gray-100 text-gray-800">
                              {b.status}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-center">
                            <button
                              type="button"
                              onClick={() => printBanquetInvoiceLazy(b, 'invoice')}
                              className="px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer size={12} /> Bill
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : activeTab === 'occupancy' ? (
            <div className="overflow-x-auto">
              {occupancyLoading ? (
                <div className="p-12 text-center text-xs font-bold text-gray-400">
                  Calculating day-by-day occupancy metrics...
                </div>
              ) : (
                <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 font-black uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="px-5 py-3.5">Date</th>
                      <th className="px-4 py-3.5 text-center">Total Rooms</th>
                      <th className="px-4 py-3.5 text-center">Occupied</th>
                      <th className="px-4 py-3.5 text-center">Vacant</th>
                      <th className="px-5 py-3.5 min-w-[180px]">Occupancy %</th>
                      <th className="px-4 py-3.5 text-center">Check-Ins</th>
                      <th className="px-4 py-3.5 text-center">Check-Outs</th>
                      <th className="px-4 py-3.5 text-center">Guests</th>
                      <th className="px-5 py-3.5 text-right">Est. Room Rev</th>
                      <th className="px-5 py-3.5 text-right">ADR / RevPAR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {(occupancyReport.days || []).length === 0 ? (
                      <tr>
                        <td colSpan="10" className="px-6 py-10 text-center text-gray-400 font-bold">
                          No room occupancy records found for this date range.
                        </td>
                      </tr>
                    ) : (
                      (occupancyReport.days || []).map((d) => {
                        const barCls =
                          d.occupancyPct >= 80
                            ? 'bg-emerald-600'
                            : d.occupancyPct >= 45
                            ? 'bg-indigo-600'
                            : 'bg-amber-500';
                        return (
                          <tr key={d.date} className="hover:bg-slate-50/70">
                            <td className="px-5 py-3">
                              <span className="font-black text-gray-950">{d.displayDate}</span>
                              <span className="ml-2 text-[10px] font-bold text-gray-400 uppercase">{d.dayOfWeek}</span>
                            </td>
                            <td className="px-4 py-3 text-center font-bold text-gray-700">{d.totalRooms}</td>
                            <td className="px-4 py-3 text-center font-black text-slate-950">{d.occupiedRooms}</td>
                            <td className="px-4 py-3 text-center font-bold text-emerald-700">{d.vacantRooms}</td>
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-2">
                                <span className="font-black text-gray-950 w-9">{d.occupancyPct}%</span>
                                <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                                  <div className={`h-full rounded-full ${barCls}`} style={{ width: `${d.occupancyPct}%` }} />
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-center font-bold text-blue-700">{d.checkIns}</td>
                            <td className="px-4 py-3 text-center font-bold text-gray-600">{d.checkOuts}</td>
                            <td className="px-4 py-3 text-center font-bold text-gray-800">{d.guestsCount}</td>
                            <td className="px-5 py-3 text-right font-mono font-black text-gray-950">
                              ₹{(d.estimatedRoomRevenue || 0).toLocaleString('en-IN')}
                            </td>
                            <td className="px-5 py-3 text-right font-mono text-gray-600 font-semibold">
                              ₹{(d.adr || 0).toLocaleString('en-IN')} <span className="text-gray-400">/ ₹{(d.revpar || 0).toLocaleString('en-IN')}</span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              )}
            </div>
          ) : null}
        </div>
        {(() => {
          const totalActive =
            activeTab === 'bookings' ? filteredStays.length :
            activeTab === 'transactions' ? filteredPayments.length :
            activeTab === 'expenses' ? filteredExpenses.length :
            activeTab === 'laundry' ? filteredLaundryOrders.length :
            activeTab === 'khata' ? filteredKhataCustomers.length :
            activeTab === 'gst' ? gstLedgerData.records.length :
            activeTab === 'banquet' ? filteredBanquetBookings.length :
            activeTab === 'restaurant' ? filteredRestaurantOrders.length : 0;
          if (totalActive <= visibleRows) return null;
          return (
            <div className="p-4 bg-gray-50 border-t border-gray-200 flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-gray-600">
                Showing {Math.min(visibleRows, totalActive)} of {totalActive} records
              </span>
              <button
                type="button"
                onClick={() => setVisibleRows((v) => v + 60)}
                className="px-4 py-2 bg-gray-900 hover:bg-black text-white rounded-xl text-xs font-black cursor-pointer active:scale-95 transition-all"
              >
                Show More (+{Math.min(60, totalActive - visibleRows)})
              </button>
            </div>
          );
        })()}
      </div>

      <Suspense fallback={null}>
        {/* Police Report Generator Modal */}
        {showPoliceModal && (
          <PoliceReportModal
            isOpen={showPoliceModal}
            onClose={() => setShowPoliceModal(false)}
            stays={stays}
            hostels={hostels}
            defaultHostel={hostelFilter}
          />
        )}

        {/* Shift Handover & Cash Drawer Voucher Modal */}
        {showHandoverModal && (
          <ShiftHandoverModal
            isOpen={showHandoverModal}
            onClose={() => setShowHandoverModal(false)}
            windowLabel={activeDateTimeRange?.label || (dateFilter === 'all' ? 'All Time' : dateFilter)}
            stats={{
              ...stats,
              foodCash: isRestaurantEnabled ? restaurantStats.foodCash : 0,
              netCashInDrawer: stats.netCashInDrawer + (isRestaurantEnabled ? restaurantStats.foodCash : 0)
            }}
            payments={filteredPayments}
            expenses={filteredExpenses}
            staffBreakdown={stats.staffBreakdown || []}
            hostelName={hostels.find(h => h._id === hostelFilter)?.name || (hostelFilter === 'all' ? 'All Properties' : 'Hotel Property')}
          />
        )}

        {/* Daily Expense Modal */}
        {showExpenseModal && (
          <ExpenseModal
            isOpen={showExpenseModal}
            onClose={() => setShowExpenseModal(false)}
            hostels={hostels}
            defaultHostel={hostelFilter}
            onExpenseAdded={(newExp) => {
              setExpenses(prev => [newExp, ...prev]);
              apiCache.invalidate('reports_data_');
            }}
          />
        )}

        {/* Official Tax Invoice Modal */}
        {selectedStayForInvoice && (
          <InvoiceModal
            stay={selectedStayForInvoice}
            onClose={() => setSelectedStayForInvoice(null)}
          />
        )}
      </Suspense>
    </div>
  );
};

export default Reports;
