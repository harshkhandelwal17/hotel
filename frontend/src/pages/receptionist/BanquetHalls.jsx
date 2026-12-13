import React, { useState, useEffect, useMemo, useCallback, useContext } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { format } from 'date-fns';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import {
  Building2, Calendar, Plus, Search, Printer, CreditCard, Users, Sparkles,
  CheckCircle2, AlertTriangle, Clock, Trash2, Edit3, X, RefreshCw,
  IndianRupee, Utensils, Package, ShieldCheck, MessageSquare, Ban
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { useToast } from '../../components/ui/Toast';
import { apiCache } from '../../utils/apiCache';
import { printBanquetInvoice } from '../../utils/banquetInvoice';
import PaymentMethodSelector, { validateSplitPayment } from '../../components/common/PaymentMethodSelector';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const EVENT_TYPES = [
  'Wedding / Reception',
  'Engagement / Ring Ceremony',
  'Birthday / Anniversary',
  'Corporate Conference',
  'Seminar / Training',
  'Kitty / Social Party',
  'Other'
];

const HALL_TYPES = ['Banquet Hall', 'Lawn / Garden', 'Conference Room', 'Rooftop Lounge', 'Meeting Room'];
const PACKAGE_CATEGORIES = [
  'Catering (Per Plate)',
  'Decoration',
  'AV & Projector',
  'DJ & Sound',
  'Lighting & Stage',
  'Generator / Power',
  'Manpower / Valet',
  'Other Add-On'
];
const SEATING_STYLES = ['Theater', 'Round Table', 'Cluster', 'U-Shape', 'Boardroom', 'Reception'];
const SLOT_TYPES = ['Full Day', 'Morning', 'Evening', 'Custom'];

const STATUS_STYLE = {
  Confirmed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'In Progress': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Enquiry: 'bg-amber-50 text-amber-800 border-amber-200',
  Tentative: 'bg-orange-50 text-orange-700 border-orange-200',
  Completed: 'bg-slate-100 text-slate-700 border-slate-200',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200'
};

function todayIst() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function extractIstTimeHm(dt, fallback = '10:00') {
  if (!dt) return fallback;
  const d = new Date(dt);
  if (isNaN(d.getTime())) return fallback;
  return d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
}

function buildCustomSlotWindow(eventDate, startHm = '10:00', endHm = '16:00') {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(eventDate || '').trim())
    ? String(eventDate).trim()
    : todayIst();
  const sHm = /^\d{2}:\d{2}$/.test(startHm) ? startHm : '10:00';
  const eHm = /^\d{2}:\d{2}$/.test(endHm) ? endHm : '16:00';
  const start = new Date(`${cleanDate}T${sHm}:00+05:30`);
  let end = new Date(`${cleanDate}T${eHm}:00+05:30`);
  if (end <= start) {
    end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
  }
  const hours = Math.max(1, Math.round(((end - start) / 3600000) * 10) / 10);
  return { startDateTime: start.toISOString(), endDateTime: end.toISOString(), hours };
}

export default function BanquetHalls() {
  const { user } = useContext(AuthContext) || {};
  const { globalProperty, activeHostel, hostels = [] } = useOutletContext() || { globalProperty: 'all', activeHostel: null, hostels: [] };
  const [searchParams] = useSearchParams();
  const toast = useToast();

  const cacheKey = `banquet_${globalProperty || 'all'}`;
  const initialCached = apiCache.get(cacheKey);

  const [activeTab, setActiveTab] = useState(() => {
    const t = searchParams.get('tab');
    return ['bookings', 'calendar', 'halls', 'packages'].includes(t) ? t : 'bookings';
  }); // 'bookings' | 'calendar' | 'halls' | 'packages'

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t && ['bookings', 'calendar', 'halls', 'packages'].includes(t)) setActiveTab(t);
  }, [searchParams]);
  const [halls, setHalls] = useState(() => initialCached?.halls || []);
  const [packages, setPackages] = useState(() => initialCached?.packages || []);
  const [bookings, setBookings] = useState(() => initialCached?.bookings || []);
  const [summary, setSummary] = useState(() => initialCached?.summary || {});
  const [loading, setLoading] = useState(() => !initialCached);
  const [refreshing, setRefreshing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [scheduleDate, setScheduleDate] = useState(() => todayIst());

  // Booking Modal State
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [editingBookingId, setEditingBookingId] = useState(null);
  const [bookingForm, setBookingForm] = useState(null);
  const [savingBooking, setSavingBooking] = useState(false);
  const [availabilityStatus, setAvailabilityStatus] = useState(null);

  // Payment Modal State
  const [payModalBooking, setPayModalBooking] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [paySplit, setPaySplit] = useState({ cash: '', upi: '', card: '' });
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [recordingPay, setRecordingPay] = useState(false);

  // Hall Setup Modal
  const [hallModalOpen, setHallModalOpen] = useState(false);
  const [editingHallId, setEditingHallId] = useState(null);
  const [hallHostelId, setHallHostelId] = useState('');
  const [hallForm, setHallForm] = useState({
    name: '',
    hallType: 'Banquet Hall',
    floor: 'Ground',
    capacityMin: 30,
    capacityMax: 250,
    baseRentFullDay: 25000,
    baseRentHalfDay: 15000,
    baseRentHourly: 3500,
    perPlateBaseRate: 650,
    amenitiesText: 'AC, Stage, DJ Allowed, Backup Power, Valet Parking',
    status: 'Active'
  });

  // Package Setup Modal
  const [pkgModalOpen, setPkgModalOpen] = useState(false);
  const [editingPkgId, setEditingPkgId] = useState(null);
  const [pkgHostelId, setPkgHostelId] = useState('');
  const [pkgForm, setPkgForm] = useState({
    name: '',
    category: 'Catering (Per Plate)',
    pricingModel: 'per_plate',
    rate: 750,
    description: '',
    includedText: '2 Starters, 3 Main Course, Dal, Rice, Assorted Breads, 2 Desserts'
  });

  const targetHostelId =
    globalProperty && globalProperty !== 'all'
      ? globalProperty
      : (activeHostel?._id || user?.assignedHostel?._id || user?.assignedHostel || '');

  const fetchOverview = useCallback(
    async (showSpin = false) => {
      if (showSpin) setRefreshing(true);
      const warm = apiCache.get(cacheKey);
      if (warm && !showSpin) {
        setHalls(warm.halls || []);
        setPackages(warm.packages || []);
        setBookings(warm.bookings || []);
        setSummary(warm.summary || {});
        setLoading(false);
      } else if (!warm) {
        setLoading(true);
      }
      try {
        const q = globalProperty && globalProperty !== 'all' ? `?hostel=${encodeURIComponent(globalProperty)}` : '';
        const res = await axios.get(`${API}/api/banquet${q}`);
        const data = res.data?.data || { halls: [], packages: [], bookings: [], summary: {} };
        apiCache.set(cacheKey, data);
        setHalls(data.halls || []);
        setPackages(data.packages || []);
        setBookings(data.bookings || []);
        setSummary(data.summary || {});
      } catch (err) {
        const msg = err.response?.data?.message || 'Failed to load Banquet Halls data';
        if (!warm) toast({ message: msg, type: 'error' });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [cacheKey, globalProperty, toast]
  );

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== 'All' && b.status !== statusFilter) return false;
      if (!q) return true;
      return [b.bookingNumber, b.eventTitle, b.clientName, b.clientPhone, b.companyName, b.hallName]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [bookings, searchQuery, statusFilter]);

  // Live financial preview inside Booking Modal
  const liveCalc = useMemo(() => {
    if (!bookingForm) return { raw: 0, net: 0, tax: 0, grandTotal: 0 };
    const hallRent = Math.max(0, Number(bookingForm.hallRent) || 0);
    const catering = Math.round(Math.max(0, Number(bookingForm.perPlateRate) || 0) * Math.max(0, Number(bookingForm.plateCount) || 0));
    const addOns = (bookingForm.addOns || []).reduce(
      (s, a) => s + Math.round(Math.max(0, Number(a.unitPrice) || 0) * Math.max(1, Number(a.quantity) || 1)),
      0
    );
    const raw = hallRent + catering + addOns;
    const disc = Math.min(raw, Math.max(0, Number(bookingForm.discountAmount) || 0));
    const net = Math.max(0, raw - disc);
    const rate = bookingForm.gstEnabled ? Number(bookingForm.gstRate || 18) : 0;
    let tax = 0;
    let grandTotal = Math.round(net);
    if (bookingForm.gstEnabled && rate > 0) {
      if (bookingForm.taxInclusive) {
        const base = net / (1 + rate / 100);
        tax = Number((net - base).toFixed(2));
        grandTotal = Math.round(net);
      } else {
        tax = Math.round((net * rate) / 100);
        grandTotal = Math.round(net + tax);
      }
    }
    return { catering, addOns, raw, net, tax, grandTotal };
  }, [bookingForm]);

  const openNewBookingModal = (presetHall = null, presetDate = '', presetSlot = 'Full Day') => {
    const h = presetHall || halls.find((x) => x.status === 'Active') || halls[0] || null;
    if (!h) {
      toast({ message: 'Pehle "Halls Setup" tab me kam se kam 1 Hall / Lawn add karein!', type: 'info' });
      setActiveTab('halls');
      setHallHostelId(targetHostelId || (hostels[0]?._id || ''));
      setHallModalOpen(true);
      return;
    }
    const hHostelId = h.hostel?._id || h.hostel;
    const hHostelObj = hostels.find((x) => (x._id || x) === hHostelId) || activeHostel;
    const defaultRent =
      presetSlot === 'Morning' || presetSlot === 'Evening'
        ? Number(h.baseRentHalfDay || h.baseRentFullDay || 0)
        : presetSlot === 'Custom'
        ? Number(h.baseRentHourly || 0) * 6 || Number(h.baseRentHalfDay || h.baseRentFullDay || 0)
        : Number(h.baseRentFullDay || 0);
    const gstDef = Boolean(hHostelObj?.gstEnabled);
    setEditingBookingId(null);
    setAvailabilityStatus(null);
    setBookingForm({
      hall: h._id,
      eventTitle: '',
      eventType: 'Wedding / Reception',
      clientName: '',
      clientPhone: '',
      clientEmail: '',
      clientAddress: '',
      companyName: '',
      gstin: '',
      eventDate: presetDate || todayIst(),
      slotType: presetSlot,
      customStartTime: '10:00',
      customEndTime: '16:00',
      seatingStyle: h.seatingStyles?.[0] || 'Theater',
      expectedGuests: Math.min(100, h.capacityMax || 100),
      status: 'Confirmed',
      hallRent: defaultRent,
      cateringPackageName: '',
      perPlateRate: Number(h.perPlateBaseRate || 0),
      plateCount: 0,
      addOns: [],
      discountAmount: 0,
      gstEnabled: gstDef,
      gstRate: Number(hHostelObj?.gstRate) || 18,
      taxInclusive: false,
      notes: '',
      payments: [],
      initialAdvance: '',
      initialMethod: 'Cash',
      initialSplit: { cash: '', upi: '', card: '' },
      initialRef: ''
    });
    setBookingModalOpen(true);
  };

  const openEditBookingModal = (b) => {
    setEditingBookingId(b._id);
    setAvailabilityStatus(null);
    setBookingForm({
      hall: b.hall?._id || b.hall,
      eventTitle: b.eventTitle || '',
      eventType: b.eventType || 'Wedding / Reception',
      clientName: b.clientName || '',
      clientPhone: b.clientPhone || '',
      clientEmail: b.clientEmail || '',
      clientAddress: b.clientAddress || '',
      companyName: b.companyName || '',
      gstin: b.gstin || '',
      eventDate: b.eventDate || todayIst(),
      slotType: b.slotType || 'Full Day',
      customStartTime: extractIstTimeHm(b.startDateTime, '10:00'),
      customEndTime: extractIstTimeHm(b.endDateTime, '16:00'),
      seatingStyle: b.seatingStyle || 'Theater',
      expectedGuests: b.expectedGuests || 50,
      status: b.status || 'Confirmed',
      hallRent: b.hallRent || 0,
      cateringPackageName: b.cateringPackageName || '',
      perPlateRate: b.perPlateRate || 0,
      plateCount: b.plateCount || 0,
      addOns: Array.isArray(b.addOns) ? b.addOns.map((a) => ({ ...a })) : [],
      discountAmount: b.discountAmount || 0,
      gstEnabled: Boolean(b.gstEnabled),
      gstRate: b.gstRate ?? 18,
      taxInclusive: Boolean(b.taxInclusive),
      notes: b.notes || '',
      payments: Array.isArray(b.payments) ? b.payments : [],
      initialAdvance: '',
      initialMethod: 'Cash',
      initialSplit: { cash: '', upi: '', card: '' },
      initialRef: ''
    });
    setBookingModalOpen(true);
  };

  // Real-time availability check whenever hall, date, or slot changes inside modal
  useEffect(() => {
    if (!bookingModalOpen || !bookingForm?.hall || !bookingForm?.eventDate) return;
    let cancelled = false;
    const customWin =
      bookingForm.slotType === 'Custom'
        ? buildCustomSlotWindow(bookingForm.eventDate, bookingForm.customStartTime, bookingForm.customEndTime)
        : null;
    const params = new URLSearchParams({
      hall: bookingForm.hall,
      eventDate: bookingForm.eventDate,
      slotType: bookingForm.slotType || 'Full Day',
      ...(customWin ? { startDateTime: customWin.startDateTime, endDateTime: customWin.endDateTime } : {}),
      ...(editingBookingId ? { excludeBookingId: editingBookingId } : {})
    });
    axios
      .get(`${API}/api/banquet/availability?${params.toString()}`)
      .then((res) => {
        if (!cancelled) setAvailabilityStatus(res.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    bookingModalOpen,
    bookingForm?.hall,
    bookingForm?.eventDate,
    bookingForm?.slotType,
    bookingForm?.customStartTime,
    bookingForm?.customEndTime,
    editingBookingId
  ]);

  const handleToggleAddOnPackage = (pkg) => {
    if (!bookingForm) return;
    if (pkg.category === 'Catering (Per Plate)' && pkg.pricingModel === 'per_plate') {
      const plates = Number(bookingForm.plateCount) > 0 ? Number(bookingForm.plateCount) : Number(bookingForm.expectedGuests) || 50;
      setBookingForm((prev) => ({
        ...prev,
        cateringPackageName: pkg.name,
        perPlateRate: pkg.rate,
        plateCount: plates
      }));
      toast({ message: `Catering "${pkg.name}" (${plates} plates @ ₹${pkg.rate}) applied!`, type: 'success' });
      return;
    }

    setBookingForm((prev) => {
      const exists = (prev.addOns || []).some((a) => a.packageId === pkg._id || a.name === pkg.name);
      if (exists) {
        return { ...prev, addOns: prev.addOns.filter((a) => a.packageId !== pkg._id && a.name !== pkg.name) };
      }
      const qty = pkg.pricingModel === 'per_plate' ? (Number(prev.expectedGuests) || 50) : 1;
      return {
        ...prev,
        addOns: [
          ...(prev.addOns || []),
          {
            packageId: pkg._id,
            name: pkg.name,
            category: pkg.category,
            pricingModel: pkg.pricingModel,
            unitPrice: pkg.rate,
            quantity: qty
          }
        ]
      };
    });
  };

  const handleSaveBooking = async (e) => {
    e.preventDefault();
    if (!bookingForm.eventTitle.trim() || !bookingForm.clientName.trim() || !bookingForm.clientPhone.trim()) {
      toast({ message: 'Event title, Client name aur Mobile number bharna zaroori hai', type: 'error' });
      return;
    }
    const advAmt = Math.round(Number(bookingForm.initialAdvance) || 0);
    if (!editingBookingId && advAmt > 0 && bookingForm.initialMethod === 'Mixed') {
      const splitRes = validateSplitPayment('Mixed', advAmt, bookingForm.initialSplit);
      if (!splitRes.isValid) {
        toast({ message: splitRes.error || 'Mixed split total advance amount ke barabar hona chahiye', type: 'error' });
        return;
      }
    }

    const customWin =
      bookingForm.slotType === 'Custom'
        ? buildCustomSlotWindow(bookingForm.eventDate, bookingForm.customStartTime, bookingForm.customEndTime)
        : null;

    setSavingBooking(true);
    try {
      const payload = {
        hall: bookingForm.hall,
        eventTitle: bookingForm.eventTitle,
        eventType: bookingForm.eventType,
        clientName: bookingForm.clientName,
        clientPhone: bookingForm.clientPhone,
        clientEmail: bookingForm.clientEmail,
        clientAddress: bookingForm.clientAddress,
        companyName: bookingForm.companyName,
        gstin: bookingForm.gstin,
        eventDate: bookingForm.eventDate,
        slotType: bookingForm.slotType,
        ...(customWin ? { startDateTime: customWin.startDateTime, endDateTime: customWin.endDateTime } : {}),
        seatingStyle: bookingForm.seatingStyle,
        expectedGuests: Number(bookingForm.expectedGuests) || 50,
        status: bookingForm.status,
        hallRent: Number(bookingForm.hallRent) || 0,
        cateringPackageName: bookingForm.cateringPackageName,
        perPlateRate: Number(bookingForm.perPlateRate) || 0,
        plateCount: Number(bookingForm.plateCount) || 0,
        addOns: bookingForm.addOns,
        discountAmount: Number(bookingForm.discountAmount) || 0,
        gstEnabled: Boolean(bookingForm.gstEnabled),
        gstRate: Number(bookingForm.gstRate) || 18,
        taxInclusive: Boolean(bookingForm.taxInclusive),
        notes: bookingForm.notes
      };

      if (!editingBookingId && advAmt > 0) {
        payload.initialPayment = {
          amount: advAmt,
          paymentMethod: bookingForm.initialMethod,
          referenceNo: bookingForm.initialRef,
          notes: 'Booking Advance',
          ...(bookingForm.initialMethod === 'Mixed'
            ? {
                splitBreakdown: {
                  cash: Number(bookingForm.initialSplit.cash) || 0,
                  upi: Number(bookingForm.initialSplit.upi) || 0,
                  card: Number(bookingForm.initialSplit.card) || 0
                }
              }
            : {})
        };
      }

      const res = editingBookingId
        ? await axios.put(`${API}/api/banquet/bookings/${editingBookingId}`, payload)
        : await axios.post(`${API}/api/banquet/bookings`, payload);

      toast({ message: res.data?.message || 'Booking saved!', type: 'success' });
      setBookingModalOpen(false);
      apiCache.invalidate('banquet');
      fetchOverview(true);
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Failed to save booking', type: 'error' });
    } finally {
      setSavingBooking(false);
    }
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!payModalBooking) return;
    const amt = Math.round(Number(payAmount) || 0);
    if (amt <= 0) {
      toast({ message: 'Valid payment amount enter karein', type: 'error' });
      return;
    }
    if (payMethod === 'Mixed') {
      const splitRes = validateSplitPayment('Mixed', amt, paySplit);
      if (!splitRes.isValid) {
        toast({ message: splitRes.error || 'Mixed split total payment amount ke barabar hona chahiye', type: 'error' });
        return;
      }
    }
    setRecordingPay(true);
    try {
      const payload = {
        amount: amt,
        paymentMethod: payMethod,
        referenceNo: payRef,
        notes: payNotes || 'Event Payment',
        ...(payMethod === 'Mixed'
          ? {
              splitBreakdown: {
                cash: Number(paySplit.cash) || 0,
                upi: Number(paySplit.upi) || 0,
                card: Number(paySplit.card) || 0
              }
            }
          : {})
      };
      const res = await axios.post(`${API}/api/banquet/bookings/${payModalBooking._id}/payments`, payload);
      toast({ message: res.data?.message || 'Payment recorded!', type: 'success' });
      setPayModalBooking(null);
      apiCache.invalidate('banquet');
      fetchOverview(true);
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Failed to record payment', type: 'error' });
    } finally {
      setRecordingPay(false);
    }
  };

  const handleCancelBooking = async (b) => {
    if (!window.confirm(`Cancel event "${b.eventTitle}" (${b.bookingNumber})?`)) return;
    try {
      await axios.post(`${API}/api/banquet/bookings/${b._id}/cancel`, { reason: 'Cancelled by staff' });
      toast({ message: 'Event booking cancelled', type: 'success' });
      apiCache.invalidate('banquet');
      fetchOverview(true);
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Cancel failed', type: 'error' });
    }
  };

  const handleQuickStatusChange = async (b, nextStatus) => {
    try {
      await axios.put(`${API}/api/banquet/bookings/${b._id}`, { status: nextStatus });
      toast({ message: `${b.bookingNumber} marked as ${nextStatus}`, type: 'success' });
      apiCache.invalidate('banquet');
      fetchOverview(true);
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Status update failed', type: 'error' });
    }
  };

  const handleSaveHall = async (e) => {
    e.preventDefault();
    const resolvedHostelId = hallHostelId || targetHostelId;
    if (!resolvedHostelId && !editingHallId) {
      toast({ message: 'Please select a Property for this Hall!', type: 'error' });
      return;
    }
    try {
      const payload = {
        hostel: resolvedHostelId,
        name: hallForm.name,
        hallType: hallForm.hallType,
        floor: hallForm.floor,
        capacityMin: Number(hallForm.capacityMin) || 20,
        capacityMax: Number(hallForm.capacityMax) || 200,
        baseRentFullDay: Number(hallForm.baseRentFullDay) || 0,
        baseRentHalfDay: Number(hallForm.baseRentHalfDay) || 0,
        baseRentHourly: Number(hallForm.baseRentHourly) || 0,
        perPlateBaseRate: Number(hallForm.perPlateBaseRate) || 0,
        amenities: String(hallForm.amenitiesText || '').split(',').map((s) => s.trim()).filter(Boolean),
        status: hallForm.status
      };
      if (editingHallId) {
        await axios.put(`${API}/api/banquet/halls/${editingHallId}`, payload);
        toast({ message: 'Hall updated!', type: 'success' });
      } else {
        await axios.post(`${API}/api/banquet/halls`, payload);
        toast({ message: 'Hall created!', type: 'success' });
      }
      setHallModalOpen(false);
      setEditingHallId(null);
      apiCache.invalidate('banquet');
      fetchOverview(true);
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Failed to save hall', type: 'error' });
    }
  };

  const handleDeleteHall = async (h) => {
    if (!window.confirm(`Delete hall "${h.name}"?`)) return;
    try {
      await axios.delete(`${API}/api/banquet/halls/${h._id}`);
      toast({ message: `Hall "${h.name}" deleted`, type: 'success' });
      apiCache.invalidate('banquet');
      fetchOverview(true);
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Failed to delete hall', type: 'error' });
    }
  };

  const handleSavePackage = async (e) => {
    e.preventDefault();
    const resolvedHostelId = pkgHostelId || targetHostelId;
    if (!resolvedHostelId && !editingPkgId) {
      toast({ message: 'Please select a Property for this Package!', type: 'error' });
      return;
    }
    try {
      const payload = {
        hostel: resolvedHostelId,
        name: pkgForm.name,
        category: pkgForm.category,
        pricingModel: pkgForm.pricingModel,
        rate: Number(pkgForm.rate) || 0,
        description: pkgForm.description,
        includedItems: String(pkgForm.includedText || '').split(',').map((s) => s.trim()).filter(Boolean)
      };
      if (editingPkgId) {
        await axios.put(`${API}/api/banquet/packages/${editingPkgId}`, payload);
        toast({ message: 'Package updated!', type: 'success' });
      } else {
        await axios.post(`${API}/api/banquet/packages`, payload);
        toast({ message: 'Package created!', type: 'success' });
      }
      setPkgModalOpen(false);
      setEditingPkgId(null);
      apiCache.invalidate('banquet');
      fetchOverview(true);
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Failed to save package', type: 'error' });
    }
  };

  const getWhatsAppQuoteLink = (b) => {
    const raw = String(b.clientPhone || '').replace(/\D/g, '');
    if (!raw) return '#';
    const phone = raw.length === 10 ? `91${raw}` : raw;
    const hName = b.hostel?.name || activeHostel?.name || 'NXHotel';
    const msg = [
      `🎉 *${hName} — Event ${b.status === 'Enquiry' ? 'Quotation' : 'Confirmation'}*`,
      `📋 Booking: *${b.bookingNumber}*`,
      `🏛️ Venue: *${b.hallName}* (${b.slotType})`,
      `📅 Date: *${b.eventDate}*`,
      `🎊 Event: ${b.eventTitle} (${b.expectedGuests} Guests)`,
      `💰 Total: *₹${Number(b.grandTotal || 0).toLocaleString('en-IN')}* | Paid: ₹${Number(b.paidAmount || 0).toLocaleString('en-IN')} | Balance: *₹${Number(b.balanceDue || 0).toLocaleString('en-IN')}*`
    ].join('\n');
    return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
  };

  // Bookings indexed by hallId -> scheduleDate for Calendar View
  const dayScheduleByHall = useMemo(() => {
    const map = {};
    halls.forEach((h) => {
      map[h._id] = [];
    });
    bookings
      .filter((b) => b.eventDate === scheduleDate && b.status !== 'Cancelled')
      .forEach((b) => {
        const hid = b.hall?._id || b.hall;
        if (!map[hid]) map[hid] = [];
        map[hid].push(b);
      });
    return map;
  }, [halls, bookings, scheduleDate]);

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-purple-600 to-indigo-700 text-white flex items-center justify-center shadow-md shrink-0">
            <Sparkles size={22} />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black text-gray-950 tracking-tight flex items-center gap-2">
              <span>Banquet, Conference & Events</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-700">
                Packages & GST
              </span>
            </h1>
            <p className="text-xs text-gray-500 font-semibold">
              Manage Halls, Lawns, Per-Plate Catering, DJ/Decor Add-Ons, Slot Availability & GST Event Folios
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fetchOverview(true)}
            className="p-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 cursor-pointer"
            title="Refresh"
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={() => openNewBookingModal()}
            className="px-4 py-2.5 rounded-xl bg-black hover:bg-gray-800 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm cursor-pointer active:scale-95"
          >
            <Plus size={15} />
            <span>New Event Booking</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Upcoming Confirmed', val: summary.upcomingConfirmed || 0, sub: `${summary.enquiryCount || 0} enquiries/tentative`, color: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
          { label: 'Active Venues / Halls', val: `${summary.activeHalls || 0}/${summary.totalHalls || 0}`, sub: `${packages.length} add-on packages`, color: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
          { label: 'Total Banquet Value', val: `₹${Number(summary.totalRevenue || 0).toLocaleString('en-IN')}`, sub: `Collected: ₹${Number(summary.totalCollected || 0).toLocaleString('en-IN')}`, color: 'text-gray-950 bg-white border-gray-200' },
          { label: 'Pending Balance', val: `₹${Number(summary.totalPending || 0).toLocaleString('en-IN')}`, sub: `${summary.totalBookings || 0} total bookings`, color: 'text-rose-700 bg-rose-50 border-rose-200' }
        ].map((kpi) => (
          <div key={kpi.label} className={`rounded-2xl border p-4 shadow-2xs ${kpi.color}`}>
            <div className="text-[10px] font-black uppercase tracking-wider opacity-75">{kpi.label}</div>
            <div className="text-xl sm:text-2xl font-black mt-1 font-mono">{kpi.val}</div>
            <div className="text-[11px] font-bold opacity-80 mt-0.5">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar bg-white border border-gray-200 rounded-2xl p-1.5 shadow-2xs">
        {[
          { id: 'bookings', label: `Events & Bookings (${bookings.length})`, icon: Calendar },
          { id: 'calendar', label: 'Hall Availability Grid', icon: Clock },
          { id: 'halls', label: `Halls & Venues (${halls.length})`, icon: Building2 },
          { id: 'packages', label: `Catering & Add-Ons (${packages.length})`, icon: Package }
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all ${
                active ? 'bg-black text-white shadow-xs' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Icon size={14} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: BOOKINGS LIST */}
      {activeTab === 'bookings' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {['All', 'Confirmed', 'Enquiry', 'Tentative', 'In Progress', 'Completed', 'Cancelled'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer whitespace-nowrap ${
                    statusFilter === st ? 'bg-gray-950 text-white border-gray-950' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-72">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search event, client, booking #..."
                className="w-full pl-9 pr-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-black"
              />
            </div>
          </div>

          {loading ? (
            <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center text-xs font-bold text-gray-400">
              Loading Banquet Events...
            </div>
          ) : filteredBookings.length === 0 ? (
            <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center space-y-3">
              <Sparkles size={28} className="mx-auto text-purple-400" />
              <div className="text-sm font-black text-gray-900">No Banquet Events Found</div>
              <p className="text-xs text-gray-500 max-w-md mx-auto">
                Start by creating your Banquet Halls / Conference Rooms, Catering Menus, and Add-On packages, then create your first event booking.
              </p>
              <button
                type="button"
                onClick={() => openNewBookingModal()}
                className="px-4 py-2 bg-black text-white rounded-xl text-xs font-black uppercase cursor-pointer"
              >
                + Book First Event
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredBookings.map((b) => (
                <div key={b._id} className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3 hover:border-gray-300 transition-all">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-mono font-black text-purple-700 bg-purple-50 px-2 py-0.5 rounded-lg border border-purple-200">
                          {b.bookingNumber}
                        </span>
                        <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-lg border ${STATUS_STYLE[b.status] || 'bg-gray-100 text-gray-700'}`}>
                          {b.status}
                        </span>
                        <span className="text-[11px] font-bold text-gray-500">• {b.eventType}</span>
                      </div>
                      <h3 className="text-base font-black text-gray-950 mt-1">{b.eventTitle}</h3>
                      <p className="text-xs font-semibold text-gray-600">
                        👤 {b.clientName} ({b.clientPhone}) {b.companyName ? `• 🏢 ${b.companyName}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-black text-gray-900">{b.eventDate}</div>
                      <div className="text-[11px] font-bold text-indigo-600">{b.slotType}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                    <span className="px-2.5 py-1 rounded-lg bg-gray-100 text-gray-800">🏛️ {b.hallName}</span>
                    <span className="px-2.5 py-1 rounded-lg bg-gray-100 text-gray-800">👥 {b.expectedGuests} Pax ({b.seatingStyle})</span>
                    {Number(b.plateCount) > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200">
                        🍽️ {b.plateCount} Plates @ ₹{b.perPlateRate}
                      </span>
                    )}
                    {(b.addOns || []).map((a, idx) => (
                      <span key={idx} className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200">
                        + {a.name} (₹{Number(a.total || 0).toLocaleString('en-IN')})
                      </span>
                    ))}
                  </div>

                  <div className="bg-gray-50 rounded-xl p-3 flex items-center justify-between gap-2 border border-gray-100">
                    <div>
                      <div className="text-[10px] font-black uppercase text-gray-400">Grand Total {b.gstEnabled ? `(Incl. GST)` : ''}</div>
                      <div className="text-base font-black text-gray-950 font-mono">₹{Number(b.grandTotal || 0).toLocaleString('en-IN')}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-black uppercase text-gray-400">Paid</div>
                      <div className="text-sm font-black text-emerald-700 font-mono">₹{Number(b.paidAmount || 0).toLocaleString('en-IN')}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-black uppercase text-gray-400">Balance Due</div>
                      <div className={`text-sm font-black font-mono ${b.balanceDue > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                        ₹{Number(b.balanceDue || 0).toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {b.status !== 'Cancelled' && b.balanceDue > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayModalBooking(b);
                          setPayAmount(String(b.balanceDue || ''));
                          setPayMethod('Cash');
                          setPaySplit({ cash: '', upi: '', card: '' });
                          setPayRef('');
                          setPayNotes('');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer"
                      >
                        <CreditCard size={13} />
                        <span>Collect Pay</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditBookingModal(b)}
                      className="px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 size={13} />
                      <span>Manage / Add-Ons</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => printBanquetInvoice(b, 'invoice')}
                      className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                    >
                      <Printer size={13} />
                      <span>{b.status === 'Enquiry' ? 'Quote PDF' : 'Print Bill'}</span>
                    </button>
                    <a
                      href={getWhatsAppQuoteLink(b)}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-black flex items-center gap-1"
                    >
                      <MessageSquare size={13} />
                      <span>WhatsApp</span>
                    </a>
                    {b.status === 'Confirmed' && (
                      <button
                        type="button"
                        onClick={() => handleQuickStatusChange(b, 'In Progress')}
                        className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-[11px] font-black cursor-pointer"
                      >
                        Start Event
                      </button>
                    )}
                    {(b.status === 'Confirmed' || b.status === 'In Progress') && (
                      <button
                        type="button"
                        onClick={() => handleQuickStatusChange(b, 'Completed')}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-black cursor-pointer"
                      >
                        Complete
                      </button>
                    )}
                    {b.status !== 'Cancelled' && b.status !== 'Completed' && (
                      <button
                        type="button"
                        onClick={() => handleCancelBooking(b)}
                        className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-black cursor-pointer ml-auto"
                        title="Cancel Event"
                      >
                        <Ban size={13} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: AVAILABILITY CALENDAR GRID */}
      {activeTab === 'calendar' && (
        <div className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-black text-gray-950">Daily Hall Slot Availability</h2>
              <p className="text-xs text-gray-500 font-semibold">Pick any date to see Morning, Evening & Full Day availability across all venues</p>
            </div>
            <input
              type="date"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              className="px-3.5 py-2 border border-gray-300 rounded-xl text-xs font-black bg-gray-50"
            />
          </div>

          {halls.length === 0 ? (
            <p className="text-xs font-bold text-gray-400 py-8 text-center">No halls configured yet. Go to Halls & Venues tab first.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {halls.map((h) => {
                const dayList = dayScheduleByHall[h._id] || [];
                const isBookedSlot = (slot) => {
                  const slotWinStart = new Date(`${scheduleDate}T${slot === 'Evening' ? '16:00' : '08:00'}:00+05:30`);
                  const slotWinEnd = new Date(`${scheduleDate}T${slot === 'Morning' ? '14:00' : slot === 'Evening' ? '23:30' : '23:00'}:00+05:30`);
                  return dayList.find((b) => {
                    if (!['Confirmed', 'In Progress'].includes(b.status)) return false;
                    if (b.slotType === 'Full Day' || slot === 'Full Day' || b.slotType === slot) return true;
                    if (b.slotType === 'Custom' && b.startDateTime && b.endDateTime) {
                      const bs = new Date(b.startDateTime);
                      const be = new Date(b.endDateTime);
                      return bs < slotWinEnd && be > slotWinStart;
                    }
                    return false;
                  });
                };
                return (
                  <div key={h._id} className="border border-gray-200 rounded-2xl p-4 space-y-3 bg-gray-50/40">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-black text-sm text-gray-950">{h.name}</div>
                        <div className="text-[11px] font-bold text-gray-500">{h.hallType} • Max {h.capacityMax} Pax</div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${h.status === 'Active' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                        {h.status}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {['Morning', 'Evening', 'Full Day'].map((slot) => {
                        const hit = isBookedSlot(slot);
                        return (
                          <div
                            key={slot}
                            className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                              hit
                                ? 'bg-rose-50 border-rose-200 text-rose-900'
                                : 'bg-white border-emerald-200 text-emerald-900'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-black">{slot}</div>
                              {hit ? (
                                <div className="text-[11px] font-bold truncate">{hit.eventTitle} ({hit.clientName})</div>
                              ) : (
                                <div className="text-[11px] font-semibold text-emerald-700">Available</div>
                              )}
                            </div>
                            {hit ? (
                              <button
                                type="button"
                                onClick={() => openEditBookingModal(hit)}
                                className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-[10px] font-black cursor-pointer shrink-0"
                              >
                                View
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openNewBookingModal(h, scheduleDate, slot)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-black cursor-pointer shrink-0"
                              >
                                + Book
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: HALLS SETUP */}
      {activeTab === 'halls' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="text-base font-black text-gray-950">Banquet Halls, Lawns & Conference Rooms</h2>
            <button
              type="button"
              onClick={() => {
                setEditingHallId(null);
                setHallHostelId(targetHostelId || (hostels[0]?._id || ''));
                setHallForm({
                  name: '',
                  hallType: 'Banquet Hall',
                  floor: 'Ground',
                  capacityMin: 30,
                  capacityMax: 250,
                  baseRentFullDay: 25000,
                  baseRentHalfDay: 15000,
                  baseRentHourly: 3500,
                  perPlateBaseRate: 650,
                  amenitiesText: 'AC, Stage, DJ Allowed, Backup Power',
                  status: 'Active'
                });
                setHallModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-black text-white text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer"
            >
              <Plus size={14} />
              <span>Add Hall / Venue</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {halls.map((h) => (
              <div key={h._id} className="bg-white border border-gray-200 rounded-2xl p-4 shadow-2xs space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="text-base font-black text-gray-950">{h.name}</div>
                    <div className="text-xs font-bold text-indigo-600">{h.hallType} • {h.floor} Floor</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${h.status === 'Active' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
                    {h.status}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs bg-gray-50 p-3 rounded-xl border border-gray-100">
                  <div><span className="text-gray-400 font-bold">Capacity:</span> <strong>{h.capacityMin}–{h.capacityMax} Pax</strong></div>
                  <div><span className="text-gray-400 font-bold">Full Day:</span> <strong>₹{Number(h.baseRentFullDay || 0).toLocaleString('en-IN')}</strong></div>
                  <div><span className="text-gray-400 font-bold">Half Day:</span> <strong>₹{Number(h.baseRentHalfDay || 0).toLocaleString('en-IN')}</strong></div>
                  <div><span className="text-gray-400 font-bold">Base Plate:</span> <strong>₹{Number(h.perPlateBaseRate || 0).toLocaleString('en-IN')}</strong></div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(h.amenities || []).map((am, idx) => (
                    <span key={idx} className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 text-[10px] font-bold">{am}</span>
                  ))}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openNewBookingModal(h)}
                    className="flex-1 py-1.5 rounded-xl bg-black text-white text-xs font-black cursor-pointer"
                  >
                    + Book Event
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingHallId(h._id);
                      setHallHostelId(h.hostel?._id || h.hostel || targetHostelId);
                      setHallForm({
                        name: h.name,
                        hallType: h.hallType,
                        floor: h.floor,
                        capacityMin: h.capacityMin,
                        capacityMax: h.capacityMax,
                        baseRentFullDay: h.baseRentFullDay,
                        baseRentHalfDay: h.baseRentHalfDay,
                        baseRentHourly: h.baseRentHourly,
                        perPlateBaseRate: h.perPlateBaseRate,
                        amenitiesText: (h.amenities || []).join(', '),
                        status: h.status
                      });
                      setHallModalOpen(true);
                    }}
                    className="p-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 cursor-pointer"
                    title="Edit Hall"
                  >
                    <Edit3 size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteHall(h)}
                    className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                    title="Delete Hall"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: PACKAGES & ADD-ONS */}
      {activeTab === 'packages' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="text-base font-black text-gray-950">Catering Menus & Event Add-On Packages</h2>
            <button
              type="button"
              onClick={() => {
                setEditingPkgId(null);
                setPkgHostelId(targetHostelId || (hostels[0]?._id || ''));
                setPkgForm({
                  name: '',
                  category: 'Catering (Per Plate)',
                  pricingModel: 'per_plate',
                  rate: 750,
                  description: '',
                  includedText: ''
                });
                setPkgModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-black text-white text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer"
            >
              <Plus size={14} />
              <span>Add Package / Add-On</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {packages.map((pkg) => (
              <div key={pkg._id} className="bg-white border border-gray-200 rounded-2xl p-4 shadow-2xs space-y-2.5">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                      {pkg.category}
                    </span>
                    <div className="text-sm font-black text-gray-950 mt-1.5">{pkg.name}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-black text-emerald-700 font-mono">₹{Number(pkg.rate || 0).toLocaleString('en-IN')}</div>
                    <div className="text-[10px] font-bold text-gray-400 uppercase">
                      {pkg.pricingModel === 'per_plate' ? 'per plate' : pkg.pricingModel === 'per_hour' ? 'per hour' : 'flat fee'}
                    </div>
                  </div>
                </div>
                {pkg.description && <p className="text-xs text-gray-600">{pkg.description}</p>}
                {(pkg.includedItems || []).length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {pkg.includedItems.map((it, idx) => (
                      <span key={idx} className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 text-[10px] font-bold">{it}</span>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPkgId(pkg._id);
                      setPkgForm({
                        name: pkg.name,
                        category: pkg.category,
                        pricingModel: pkg.pricingModel,
                        rate: pkg.rate,
                        description: pkg.description || '',
                        includedText: (pkg.includedItems || []).join(', ')
                      });
                      setPkgModalOpen(true);
                    }}
                    className="px-3 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-xs font-bold cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.confirm(`Delete package "${pkg.name}"?`)) return;
                      try {
                        await axios.delete(`${API}/api/banquet/packages/${pkg._id}`);
                        apiCache.invalidate('banquet');
                        fetchOverview(true);
                      } catch (err) {
                        window.alert(err.response?.data?.message || 'Failed to delete package');
                      }
                    }}
                    className="px-3 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* BOOKING / EVENT FOLIO MODAL */}
      {bookingModalOpen && bookingForm && createPortal(
        <div className="fixed inset-0 z-[9995] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setBookingModalOpen(false)}>
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-gray-200" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 bg-gray-950 text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black">{editingBookingId ? 'Manage Event & Packages' : 'New Banquet / Conference Booking'}</h3>
                <p className="text-[11px] text-gray-400">Configure Venue, Slot, Catering Plates, Add-On Packages, GST & Advance</p>
              </div>
              <button type="button" onClick={() => setBookingModalOpen(false)} className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer">
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveBooking} className="p-5 space-y-5">
              {/* Availability alert */}
              {availabilityStatus && (
                <div className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                  availabilityStatus.available
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}>
                  {availabilityStatus.available ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                  <span>
                    {availabilityStatus.available
                      ? 'Selected Hall & Time Slot is AVAILABLE!'
                      : `Conflict: "${availabilityStatus.conflict?.eventTitle || 'Event'}" (${availabilityStatus.conflict?.bookingNumber || 'Booked'}) already confirmed on this slot!`}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Venue / Hall *</label>
                  <select
                    value={bookingForm.hall}
                    onChange={(e) => {
                      const sel = halls.find((h) => h._id === e.target.value);
                      setBookingForm((prev) => ({
                        ...prev,
                        hall: e.target.value,
                        hallRent: sel ? (prev.slotType === 'Morning' || prev.slotType === 'Evening' ? sel.baseRentHalfDay : sel.baseRentFullDay) : prev.hallRent
                      }));
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  >
                    {halls.map((h) => (
                      <option key={h._id} value={h._id}>{h.name} ({h.hallType} • {h.capacityMax} Pax)</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Event Date *</label>
                  <input
                    type="date"
                    required
                    value={bookingForm.eventDate}
                    onChange={(e) => setBookingForm((p) => ({ ...p, eventDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Slot Timing</label>
                  <select
                    value={bookingForm.slotType}
                    onChange={(e) => {
                      const st = e.target.value;
                      const sel = halls.find((h) => h._id === bookingForm.hall);
                      const cw = buildCustomSlotWindow(bookingForm.eventDate, bookingForm.customStartTime, bookingForm.customEndTime);
                      setBookingForm((p) => ({
                        ...p,
                        slotType: st,
                        hallRent: sel
                          ? st === 'Morning' || st === 'Evening'
                            ? sel.baseRentHalfDay
                            : st === 'Custom'
                            ? (Number(sel.baseRentHourly) > 0 ? Math.round(sel.baseRentHourly * cw.hours) : sel.baseRentHalfDay)
                            : sel.baseRentFullDay
                          : p.hallRent
                      }));
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  >
                    {SLOT_TYPES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </div>

              {bookingForm.slotType === 'Custom' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-indigo-50/70 border border-indigo-200 rounded-2xl p-3 items-end">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-indigo-900 mb-1">Start Time</label>
                    <input
                      type="time"
                      value={bookingForm.customStartTime || '10:00'}
                      onChange={(e) => setBookingForm((p) => ({ ...p, customStartTime: e.target.value }))}
                      className="w-full px-3 py-1.5 bg-white border border-indigo-300 rounded-xl text-xs font-black"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-indigo-900 mb-1">End Time</label>
                    <input
                      type="time"
                      value={bookingForm.customEndTime || '16:00'}
                      onChange={(e) => setBookingForm((p) => ({ ...p, customEndTime: e.target.value }))}
                      className="w-full px-3 py-1.5 bg-white border border-indigo-300 rounded-xl text-xs font-black"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    {(() => {
                      const sel = halls.find((h) => h._id === bookingForm.hall);
                      const cw = buildCustomSlotWindow(bookingForm.eventDate, bookingForm.customStartTime, bookingForm.customEndTime);
                      return (
                        <>
                          <span className="text-[11px] font-black text-indigo-900">{cw.hours} hrs</span>
                          {Number(sel?.baseRentHourly) > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setBookingForm((p) => ({
                                  ...p,
                                  hallRent: Math.round(Number(sel.baseRentHourly) * cw.hours)
                                }))
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[10px] font-black cursor-pointer"
                            >
                              Apply ₹{Number(sel.baseRentHourly)}/hr
                            </button>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Event Name / Title *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Sharma Family Ring Ceremony / Tech Summit"
                    value={bookingForm.eventTitle}
                    onChange={(e) => setBookingForm((p) => ({ ...p, eventTitle: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Event Type</label>
                  <select
                    value={bookingForm.eventType}
                    onChange={(e) => setBookingForm((p) => ({ ...p, eventType: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  >
                    {EVENT_TYPES.map((et) => <option key={et} value={et}>{et}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Client Name *</label>
                  <input
                    type="text"
                    required
                    value={bookingForm.clientName}
                    onChange={(e) => setBookingForm((p) => ({ ...p, clientName: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Mobile *</label>
                  <input
                    type="tel"
                    required
                    value={bookingForm.clientPhone}
                    onChange={(e) => setBookingForm((p) => ({ ...p, clientPhone: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Guests (Pax)</label>
                  <input
                    type="number"
                    min="1"
                    value={bookingForm.expectedGuests}
                    onChange={(e) => setBookingForm((p) => ({ ...p, expectedGuests: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Status</label>
                  <select
                    value={bookingForm.status}
                    onChange={(e) => setBookingForm((p) => ({ ...p, status: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  >
                    {['Confirmed', 'Enquiry', 'Tentative', 'In Progress', 'Completed'].map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Corporate B2B fields */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Company (B2B Optional)</label>
                  <input
                    type="text"
                    value={bookingForm.companyName}
                    onChange={(e) => setBookingForm((p) => ({ ...p, companyName: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Client GSTIN (Optional)</label>
                  <input
                    type="text"
                    value={bookingForm.gstin}
                    onChange={(e) => setBookingForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Seating Setup</label>
                  <select
                    value={bookingForm.seatingStyle}
                    onChange={(e) => setBookingForm((p) => ({ ...p, seatingStyle: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  >
                    {SEATING_STYLES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </div>

              {/* Pricing: Hall Rent + Catering + Quick Add-On Packages */}
              <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Hall Rent (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={bookingForm.hallRent}
                      onChange={(e) => setBookingForm((p) => ({ ...p, hallRent: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-black"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Catering Menu</label>
                    <input
                      type="text"
                      placeholder="e.g. Gold Veg Buffet"
                      value={bookingForm.cateringPackageName}
                      onChange={(e) => setBookingForm((p) => ({ ...p, cateringPackageName: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Per Plate (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={bookingForm.perPlateRate}
                      onChange={(e) => setBookingForm((p) => ({ ...p, perPlateRate: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-black"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-black uppercase text-gray-500">Plates Count</label>
                      <button
                        type="button"
                        onClick={() => setBookingForm((p) => ({ ...p, plateCount: Number(p.expectedGuests) || 0 }))}
                        className="text-[10px] font-black text-indigo-600 hover:underline cursor-pointer"
                      >
                        Sync Pax ({bookingForm.expectedGuests})
                      </button>
                    </div>
                    <input
                      type="number"
                      min="0"
                      value={bookingForm.plateCount}
                      onChange={(e) => setBookingForm((p) => ({ ...p, plateCount: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-black"
                    />
                  </div>
                </div>

                {/* Quick 1-Click Package Picker */}
                {packages.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-black uppercase tracking-wider text-gray-500">Quick Add-On & Catering Packages:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {packages.filter((p) => p.isActive !== false).map((pkg) => {
                        const selected =
                          (pkg.category === 'Catering (Per Plate)' && bookingForm.cateringPackageName === pkg.name) ||
                          (bookingForm.addOns || []).some((a) => a.packageId === pkg._id || a.name === pkg.name);
                        return (
                          <button
                            key={pkg._id}
                            type="button"
                            onClick={() => handleToggleAddOnPackage(pkg)}
                            className={`px-2.5 py-1 rounded-xl text-[11px] font-black border cursor-pointer transition-all ${
                              selected
                                ? 'bg-purple-600 text-white border-purple-700'
                                : 'bg-white text-gray-700 border-gray-200 hover:border-gray-400'
                            }`}
                          >
                            {selected ? '✓ ' : '+ '}{pkg.name} (₹{pkg.rate}{pkg.pricingModel === 'per_plate' ? '/pl' : ''})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Selected / Custom Add-On Lines */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-gray-500">Selected Add-Ons (DJ / Decor / AV / Extra)</span>
                    <button
                      type="button"
                      onClick={() =>
                        setBookingForm((p) => ({
                          ...p,
                          addOns: [...(p.addOns || []), { name: '', category: 'Other Add-On', pricingModel: 'flat', unitPrice: 0, quantity: 1 }]
                        }))
                      }
                      className="text-[11px] font-black text-indigo-700 hover:underline cursor-pointer"
                    >
                      + Custom Add-On Row
                    </button>
                  </div>
                  {(bookingForm.addOns || []).map((a, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        placeholder="Add-on item (e.g. Floral Stage)"
                        value={a.name}
                        onChange={(e) => {
                          const list = [...bookingForm.addOns];
                          list[idx] = { ...list[idx], name: e.target.value };
                          setBookingForm((p) => ({ ...p, addOns: list }));
                        }}
                        className="col-span-5 px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-bold"
                      />
                      <input
                        type="number"
                        min="0"
                        placeholder="Rate"
                        value={a.unitPrice}
                        onChange={(e) => {
                          const list = [...bookingForm.addOns];
                          list[idx] = { ...list[idx], unitPrice: e.target.value };
                          setBookingForm((p) => ({ ...p, addOns: list }));
                        }}
                        className="col-span-3 px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-black"
                      />
                      <input
                        type="number"
                        min="1"
                        placeholder="Qty"
                        value={a.quantity}
                        onChange={(e) => {
                          const list = [...bookingForm.addOns];
                          list[idx] = { ...list[idx], quantity: e.target.value };
                          setBookingForm((p) => ({ ...p, addOns: list }));
                        }}
                        className="col-span-2 px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-black"
                      />
                      <div className="col-span-2 flex items-center justify-between gap-1 text-xs font-black">
                        <span>₹{(Number(a.unitPrice || 0) * Number(a.quantity || 1)).toLocaleString('en-IN')}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const list = bookingForm.addOns.filter((_, i) => i !== idx);
                            setBookingForm((p) => ({ ...p, addOns: list }));
                          }}
                          className="text-rose-600 cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Discount + GST + Live Total */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-gray-200 items-end">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Discount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={bookingForm.discountAmount}
                      onChange={(e) => setBookingForm((p) => ({ ...p, discountAmount: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-black"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-black cursor-pointer mb-1.5">
                      <input
                        type="checkbox"
                        checked={bookingForm.gstEnabled}
                        onChange={(e) => setBookingForm((p) => ({ ...p, gstEnabled: e.target.checked }))}
                      />
                      <span>Apply GST</span>
                    </label>
                    {bookingForm.gstEnabled && (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={bookingForm.gstRate}
                          onChange={(e) => setBookingForm((p) => ({ ...p, gstRate: Number(e.target.value) }))}
                          className="flex-1 px-2 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-black"
                        >
                          {[5, 12, 18].map((r) => <option key={r} value={r}>{r}% GST</option>)}
                        </select>
                        <button
                          type="button"
                          onClick={() => setBookingForm((p) => ({ ...p, taxInclusive: !p.taxInclusive }))}
                          className={`px-2 py-1.5 rounded-lg text-[10px] font-black border cursor-pointer shrink-0 ${
                            bookingForm.taxInclusive
                              ? 'bg-indigo-600 text-white border-indigo-700'
                              : 'bg-white text-gray-700 border-gray-300'
                          }`}
                          title="Toggle Exclusive (+GST) vs Inclusive (Tax inside total)"
                        >
                          {bookingForm.taxInclusive ? 'Incl.' : '+Excl.'}
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="text-xs font-bold text-gray-600">
                    <div>Net: ₹{liveCalc.net.toLocaleString('en-IN')}</div>
                    {bookingForm.gstEnabled && <div>GST: ₹{liveCalc.tax.toLocaleString('en-IN')}</div>}
                  </div>
                  <div className="bg-black text-white rounded-xl p-2.5 text-right">
                    <div className="text-[9px] font-black uppercase text-gray-400">Grand Total</div>
                    <div className="text-base font-black font-mono">₹{liveCalc.grandTotal.toLocaleString('en-IN')}</div>
                  </div>
                </div>
              </div>

              {/* Initial Advance Payment (for New Bookings) */}
              {!editingBookingId && (
                <div className="border border-emerald-200 bg-emerald-50/50 rounded-2xl p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-emerald-900 mb-1">Advance Received Now (₹ Optional)</label>
                      <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={bookingForm.initialAdvance}
                        onChange={(e) => setBookingForm((p) => ({ ...p, initialAdvance: e.target.value }))}
                        className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-black"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      {(() => {
                        const selHall = halls.find((h) => h._id === bookingForm.hall);
                        const hId = selHall?.hostel?._id || selHall?.hostel;
                        const hObj = hostels.find((x) => (x._id || x) === hId) || activeHostel;
                        return (
                          <PaymentMethodSelector
                            paymentMethod={bookingForm.initialMethod}
                            onChangeMethod={(m) => setBookingForm((p) => ({ ...p, initialMethod: m }))}
                            splitBreakdown={bookingForm.initialSplit}
                            onChangeSplit={(sp) => setBookingForm((p) => ({ ...p, initialSplit: sp }))}
                            totalAmount={Number(bookingForm.initialAdvance) || 0}
                            allowBankTransfer={true}
                            qrDetails={{
                              roomNumber: 'ADVANCE',
                              guestName: bookingForm.clientName || 'Banquet Client',
                              hostel: hObj
                            }}
                          />
                        );
                      })()}
                    </div>
                  </div>
                </div>
              )}

              {/* Recorded Payments History (inside Edit Event Folio modal) */}
              {editingBookingId && Array.isArray(bookingForm.payments) && bookingForm.payments.length > 0 && (
                <div className="border border-gray-200 bg-gray-50/70 rounded-2xl p-3 space-y-2">
                  <div className="text-[10px] font-black uppercase tracking-wider text-gray-600">
                    Recorded Payment Receipts ({bookingForm.payments.length})
                  </div>
                  <div className="divide-y divide-gray-200 max-h-36 overflow-y-auto">
                    {bookingForm.payments.map((pmt, i) => (
                      <div key={pmt._id || i} className="py-1.5 flex items-center justify-between text-xs gap-2">
                        <div className="min-w-0">
                          <span className="font-black text-gray-900">{pmt.paymentMethod}</span>
                          {pmt.referenceNo ? <span className="text-gray-500 ml-1.5">• Ref: {pmt.referenceNo}</span> : null}
                          {pmt.notes ? <span className="text-gray-500 ml-1.5">({pmt.notes})</span> : null}
                          <div className="text-[10px] text-gray-400">
                            {pmt.paidAt ? format(new Date(pmt.paidAt), 'dd MMM yyyy, hh:mm a') : ''}
                          </div>
                        </div>
                        <span className="font-mono font-black text-emerald-700 shrink-0">
                          ₹{Number(pmt.amount || 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBookingModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-xs font-black cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBooking}
                  className="px-6 py-2.5 rounded-xl bg-black hover:bg-gray-800 text-white text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
                >
                  {savingBooking ? 'Saving...' : editingBookingId ? 'Update Event Folio' : 'Confirm Event Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* PAYMENT COLLECTION MODAL */}
      {payModalBooking && createPortal(
        <div className="fixed inset-0 z-[9996] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3" onClick={() => setPayModalBooking(null)}>
          <div className="bg-white rounded-3xl max-w-md w-full p-5 shadow-2xl border border-gray-200 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center">
              <div>
                <h3 className="text-base font-black text-gray-950">Collect Banquet Payment</h3>
                <p className="text-xs text-gray-500 font-bold">{payModalBooking.bookingNumber} • Balance ₹{Number(payModalBooking.balanceDue || 0).toLocaleString('en-IN')}</p>
              </div>
              <button type="button" onClick={() => setPayModalBooking(null)} className="p-1.5 rounded-full hover:bg-gray-100 cursor-pointer"><X size={16} /></button>
            </div>
            <form onSubmit={handleRecordPayment} className="space-y-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Amount (₹) *</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-black"
                />
              </div>
              <PaymentMethodSelector
                paymentMethod={payMethod}
                onChangeMethod={setPayMethod}
                splitBreakdown={paySplit}
                onChangeSplit={setPaySplit}
                totalAmount={Number(payAmount) || 0}
                allowBankTransfer={true}
                qrDetails={{
                  roomNumber: payModalBooking.bookingNumber,
                  guestName: payModalBooking.clientName,
                  hostel: payModalBooking.hostel || activeHostel
                }}
              />
              <input
                type="text"
                placeholder="Reference / UTR No. (Optional)"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-semibold"
              />
              <input
                type="text"
                placeholder="Transaction / Reference Note (Optional)"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-semibold"
              />
              <button
                type="submit"
                disabled={recordingPay}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase cursor-pointer"
              >
                {recordingPay ? 'Saving...' : `Record ₹${Number(payAmount || 0).toLocaleString('en-IN')}`}
              </button>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* HALL MODAL */}
      {hallModalOpen && createPortal(
        <div className="fixed inset-0 z-[9996] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3" onClick={() => setHallModalOpen(false)}>
          <div className="bg-white rounded-3xl max-w-lg w-full p-5 shadow-2xl border border-gray-200 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center">
              <h3 className="text-base font-black">{editingHallId ? 'Edit Hall / Venue' : 'Add Banquet Hall / Conference Room'}</h3>
              <button type="button" onClick={() => setHallModalOpen(false)} className="p-1.5 rounded-full hover:bg-gray-100 cursor-pointer"><X size={16} /></button>
            </div>
            <form onSubmit={handleSaveHall} className="space-y-3">
              {!editingHallId && globalProperty === 'all' && hostels.length > 1 && (
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Property *</label>
                  <select
                    value={hallHostelId}
                    onChange={(e) => setHallHostelId(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  >
                    {hostels.map((h) => (
                      <option key={h._id} value={h._id}>{h.name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Hall Name *</label>
                  <input type="text" required value={hallForm.name} onChange={(e) => setHallForm((p) => ({ ...p, name: e.target.value }))} className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold" placeholder="e.g. Royal Crystal Hall" />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Venue Type</label>
                  <select value={hallForm.hallType} onChange={(e) => setHallForm((p) => ({ ...p, hallType: e.target.value }))} className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold">
                    {HALL_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Floor</label>
                  <input type="text" value={hallForm.floor} onChange={(e) => setHallForm((p) => ({ ...p, floor: e.target.value }))} className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold" />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Min Guests</label>
                  <input type="number" value={hallForm.capacityMin} onChange={(e) => setHallForm((p) => ({ ...p, capacityMin: e.target.value }))} className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-black" />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Max Guests</label>
                  <input type="number" value={hallForm.capacityMax} onChange={(e) => setHallForm((p) => ({ ...p, capacityMax: e.target.value }))} className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-black" />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Full Day ₹</label>
                  <input type="number" value={hallForm.baseRentFullDay} onChange={(e) => setHallForm((p) => ({ ...p, baseRentFullDay: e.target.value }))} className="w-full px-2.5 py-2 border border-gray-300 rounded-xl text-xs font-black" />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Half Day ₹</label>
                  <input type="number" value={hallForm.baseRentHalfDay} onChange={(e) => setHallForm((p) => ({ ...p, baseRentHalfDay: e.target.value }))} className="w-full px-2.5 py-2 border border-gray-300 rounded-xl text-xs font-black" />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Hourly ₹</label>
                  <input type="number" value={hallForm.baseRentHourly} onChange={(e) => setHallForm((p) => ({ ...p, baseRentHourly: e.target.value }))} className="w-full px-2.5 py-2 border border-gray-300 rounded-xl text-xs font-black" />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Plate Base ₹</label>
                  <input type="number" value={hallForm.perPlateBaseRate} onChange={(e) => setHallForm((p) => ({ ...p, perPlateBaseRate: e.target.value }))} className="w-full px-2.5 py-2 border border-gray-300 rounded-xl text-xs font-black" />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Amenities (comma separated)</label>
                <input type="text" value={hallForm.amenitiesText} onChange={(e) => setHallForm((p) => ({ ...p, amenitiesText: e.target.value }))} className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold" />
              </div>
              <button type="submit" className="w-full py-2.5 rounded-xl bg-black text-white text-xs font-black uppercase cursor-pointer">
                {editingHallId ? 'Update Hall' : 'Save Hall'}
              </button>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* PACKAGE MODAL */}
      {pkgModalOpen && createPortal(
        <div className="fixed inset-0 z-[9996] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3" onClick={() => setPkgModalOpen(false)}>
          <div className="bg-white rounded-3xl max-w-lg w-full p-5 shadow-2xl border border-gray-200 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center">
              <h3 className="text-base font-black">{editingPkgId ? 'Edit Package / Add-On' : 'Add Catering Menu or Event Add-On'}</h3>
              <button type="button" onClick={() => setPkgModalOpen(false)} className="p-1.5 rounded-full hover:bg-gray-100 cursor-pointer"><X size={16} /></button>
            </div>
            <form onSubmit={handleSavePackage} className="space-y-3">
              {!editingPkgId && globalProperty === 'all' && hostels.length > 1 && (
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Property *</label>
                  <select
                    value={pkgHostelId}
                    onChange={(e) => setPkgHostelId(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold"
                  >
                    {hostels.map((h) => (
                      <option key={h._id} value={h._id}>{h.name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Package Name *</label>
                <input type="text" required value={pkgForm.name} onChange={(e) => setPkgForm((p) => ({ ...p, name: e.target.value }))} className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold" placeholder="e.g. Gold Veg Wedding Thali / Floral Stage + DJ" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Category</label>
                  <select value={pkgForm.category} onChange={(e) => setPkgForm((p) => ({ ...p, category: e.target.value }))} className="w-full px-2.5 py-2 border border-gray-300 rounded-xl text-xs font-bold">
                    {PACKAGE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Pricing Mode</label>
                  <select value={pkgForm.pricingModel} onChange={(e) => setPkgForm((p) => ({ ...p, pricingModel: e.target.value }))} className="w-full px-2.5 py-2 border border-gray-300 rounded-xl text-xs font-bold">
                    <option value="per_plate">Per Plate</option>
                    <option value="flat">Flat Fee</option>
                    <option value="per_hour">Per Hour</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Rate (₹) *</label>
                  <input type="number" required min="0" value={pkgForm.rate} onChange={(e) => setPkgForm((p) => ({ ...p, rate: e.target.value }))} className="w-full px-2.5 py-2 border border-gray-300 rounded-xl text-xs font-black" />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Included Items (comma separated)</label>
                <input type="text" value={pkgForm.includedText} onChange={(e) => setPkgForm((p) => ({ ...p, includedText: e.target.value }))} className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-bold" placeholder="e.g. 2 Starters, 3 Main Course, Dal, Rice, Dessert" />
              </div>
              <button type="submit" className="w-full py-2.5 rounded-xl bg-black text-white text-xs font-black uppercase cursor-pointer">
                {editingPkgId ? 'Update Package' : 'Save Package'}
              </button>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
