import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useOutletContext, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { format, addDays, isSameDay, startOfDay } from 'date-fns';
import {
  CalendarPlus,
  Search,
  Printer,
  LogIn,
  XCircle,
  Phone,
  BedDouble,
  Calendar,
  Plus,
  X,
  CheckCircle2,
  Clock,
  MessageSquare,
  IndianRupee,
  Pencil,
  Users,
  Building2,
  Sparkles,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  LayoutList,
  CalendarRange,
  AlertTriangle,
  Utensils,
  ShieldCheck
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiCache } from '../../utils/apiCache';
import {
  buildReservationVoucherHtml,
  printReservationVoucher,
  getReservationWhatsAppUrl,
  getReservationRoomsList
} from '../../utils/reservationVoucher';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const MEAL_PLANS = [
  { id: 'EP', label: 'EP • Room Only' },
  { id: 'CP', label: 'CP • + Breakfast' },
  { id: 'MAP', label: 'MAP • Brkfst + Dinner' },
  { id: 'AP', label: 'AP • All Meals' }
];

const BOOKING_SOURCES = [
  'Phone Call',
  'WhatsApp',
  'Direct / Walk-In',
  'MakeMyTrip / Goibibo',
  'Booking.com',
  'Agoda',
  'Corporate / Agent',
  'Other'
];

function toLocalDateTimeInput(dateObj, defaultTimeStr = '12:00') {
  const d = new Date(dateObj);
  if (isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  if (defaultTimeStr) return `${yyyy}-${mm}-${dd}T${defaultTimeStr}`;
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

function toExactLocalInput(dateStr) {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

function calcNightsBetween(inVal, outVal) {
  const a = new Date(inVal);
  const b = new Date(outVal);
  if (isNaN(a.getTime()) || isNaN(b.getTime()) || b <= a) return 1;
  return Math.max(1, Math.ceil((b.getTime() - a.getTime()) / 86400000));
}

export default function Reservations() {
  const { globalProperty, activeHostel } = useOutletContext() || { globalProperty: 'all' };
  const { isHindi } = useLanguage() || {};
  const navigate = useNavigate();
  const searchInputRef = useRef(null);

  const [viewMode, setViewMode] = useState('list'); // 'list' | 'calendar'
  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusTab, setStatusTab] = useState('upcoming'); // 'today' | 'upcoming' | 'Tentative' | 'Checked-In' | 'Cancelled' | 'All'
  const [search, setSearch] = useState('');

  // 14-day Tape Chart Calendar state
  const [calStart, setCalStart] = useState(() => startOfDay(new Date()));
  const [calData, setCalData] = useState({ rooms: [], stays: [], reservations: [] });
  const [calLoading, setCalLoading] = useState(false);

  // Create / Edit Reservation Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingRes, setEditingRes] = useState(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Live availability inside modal
  const [availRooms, setAvailRooms] = useState([]);
  const [availLoading, setAvailLoading] = useState(false);
  const [modalRoomTypeFilter, setModalRoomTypeFilter] = useState('All');
  const [showCorporateFields, setShowCorporateFields] = useState(false);
  const [guestLookupHit, setGuestLookupHit] = useState(null);

  // Sub-modals: Voucher Preview, Add Advance, Cancel / No-Show
  const [voucherModalRes, setVoucherModalRes] = useState(null);
  const [advanceModalRes, setAdvanceModalRes] = useState(null);
  const [advForm, setAdvForm] = useState({ amount: '', paymentMethod: 'UPI', reference: '', note: '' });
  const [advSaving, setAdvSaving] = useState(false);

  const [cancelModalRes, setCancelModalRes] = useState(null);
  const [cancelForm, setCancelForm] = useState({ mode: 'Cancelled', reason: '', refundAmount: '' });
  const [cancelSaving, setCancelSaving] = useState(false);

  const getDefaultForm = useCallback((presetRoomId = '', presetCheckIn = null) => {
    const baseIn = presetCheckIn ? new Date(presetCheckIn) : addDays(new Date(), 1);
    const baseOut = addDays(baseIn, 1);
    const defaultGstType = activeHostel?.gstEnabled
      ? (activeHostel?.taxInclusive ? 'inclusive' : 'exclusive')
      : 'none';
    const defaultGstRate = activeHostel?.gstEnabled ? (Number(activeHostel?.gstRate) || 12) : 0;

    return {
      selectedRooms: presetRoomId ? [presetRoomId] : [],
      checkInDate: toLocalDateTimeInput(baseIn, '12:00'),
      checkOutDate: toLocalDateTimeInput(baseOut, '11:00'),
      guestName: '',
      guestPhone: '',
      guestEmail: '',
      guestCity: '',
      guestAddress: '',
      idProofType: 'Aadhaar',
      idProofNumber: '',
      companyName: '',
      gstin: '',
      adults: 2,
      children: 0,
      mealPlan: 'EP',
      bookingSource: 'Phone Call',
      externalBookingRef: '',
      expectedArrivalTime: '',
      ratePerNight: '',
      rateManuallyEdited: false,
      extraCharges: '',
      extraChargesNote: '',
      discount: '',
      gstType: defaultGstType,
      gstRate: defaultGstRate,
      advancePaid: '',
      paymentMethod: 'UPI',
      paymentReference: '',
      status: 'Confirmed',
      specialRequests: '',
      notes: ''
    };
  }, [activeHostel]);

  const [form, setForm] = useState(() => getDefaultForm());

  // '/' shortcut to focus search
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const fetchReservations = useCallback(async () => {
    const cacheKey = `reservations_${globalProperty}`;
    const cached = apiCache.get(cacheKey);
    if (cached) {
      setReservations(cached);
      setLoading(false);
    } else if (reservations.length === 0) {
      setLoading(true);
    }
    try {
      const q = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
      const res = await axios.get(`${API}/api/reservations${q}`);
      const list = res.data?.data || [];
      apiCache.set(cacheKey, list);
      setReservations(list);
    } catch (err) {
      console.error('Failed to load reservations:', err);
    } finally {
      setLoading(false);
    }
  }, [globalProperty]);

  const fetchCalendar = useCallback(async () => {
    setCalLoading(true);
    try {
      const params = new URLSearchParams({
        startDate: calStart.toISOString(),
        days: '14'
      });
      if (globalProperty && globalProperty !== 'all') params.set('hostel', globalProperty);
      const res = await axios.get(`${API}/api/reservations/calendar?${params.toString()}`);
      if (res.data?.data) setCalData(res.data.data);
    } catch (err) {
      console.error('Failed to load calendar:', err);
    } finally {
      setCalLoading(false);
    }
  }, [globalProperty, calStart]);

  useEffect(() => {
    fetchReservations();
  }, [fetchReservations]);

  useEffect(() => {
    if (viewMode === 'calendar') {
      fetchCalendar();
    }
  }, [viewMode, fetchCalendar]);

  // Live availability fetch whenever modal is open and dates change
  useEffect(() => {
    if (!showModal || !form.checkInDate || !form.checkOutDate) return;
    const inD = new Date(form.checkInDate);
    const outD = new Date(form.checkOutDate);
    if (isNaN(inD.getTime()) || isNaN(outD.getTime()) || outD <= inD) {
      setAvailRooms([]);
      return;
    }

    let cancelled = false;
    const loadAvail = async () => {
      setAvailLoading(true);
      try {
        const params = new URLSearchParams({
          checkInDate: inD.toISOString(),
          checkOutDate: outD.toISOString()
        });
        if (globalProperty && globalProperty !== 'all') params.set('hostel', globalProperty);
        if (editingRes?._id) params.set('excludeReservationId', editingRes._id);
        const res = await axios.get(`${API}/api/reservations/availability?${params.toString()}`);
        if (!cancelled) {
          const list = res.data?.data || [];
          setAvailRooms(list);
          // If preselected room exists and rate wasn't manually edited, auto-populate ratePerNight
          setForm((prev) => {
            if (prev.rateManuallyEdited || prev.selectedRooms.length === 0) return prev;
            const sumRate = prev.selectedRooms.reduce((s, rId) => {
              const found = list.find((x) => x._id === rId);
              return s + (Number(found?.price24h) || 0);
            }, 0);
            return sumRate > 0 && !prev.ratePerNight ? { ...prev, ratePerNight: String(sumRate) } : prev;
          });
        }
      } catch (err) {
        console.error('Availability check error:', err);
      } finally {
        if (!cancelled) setAvailLoading(false);
      }
    };
    loadAvail();
    return () => { cancelled = true; };
  }, [showModal, form.checkInDate, form.checkOutDate, globalProperty, editingRes]);

  // Returning guest lookup by 10-digit mobile number
  const handlePhoneLookup = async (phoneVal) => {
    const clean = String(phoneVal).replace(/\D/g, '').slice(-10);
    if (clean.length !== 10 || editingRes) return;
    try {
      const q = globalProperty && globalProperty !== 'all' ? `&hostel=${globalProperty}` : '';
      const res = await axios.get(`${API}/api/guests?mobile=${clean}${q}`);
      const list = res.data?.data || [];
      const hit = Array.isArray(list) ? list[0] : null;
      if (hit && hit.fullName) {
        setGuestLookupHit(hit);
        setForm((prev) => ({
          ...prev,
          guestName: prev.guestName || hit.fullName || '',
          guestAddress: prev.guestAddress || hit.address || '',
          idProofType: hit.idProofType || prev.idProofType,
          idProofNumber: prev.idProofNumber || hit.idProofNumber || '',
          companyName: prev.companyName || hit.companyName || '',
          gstin: prev.gstin || hit.gstin || ''
        }));
        if (hit.companyName || hit.gstin) setShowCorporateFields(true);
      } else {
        setGuestLookupHit(null);
      }
    } catch (_) {}
  };

  // KPI computations
  const kpis = useMemo(() => {
    const todayStart = startOfDay(new Date());
    const tomorrowStart = addDays(todayStart, 1);

    let arrivingToday = 0;
    let upcomingConfirmed = 0;
    let upcomingNights = 0;
    let tentativeCount = 0;
    let activeAdvanceHeld = 0;
    let activePendingBalance = 0;

    reservations.forEach((r) => {
      const inD = new Date(r.checkInDate);
      const isAct = r.status === 'Confirmed' || r.status === 'Tentative';
      if (isAct && inD >= todayStart && inD < tomorrowStart) {
        arrivingToday += 1;
      }
      if (r.status === 'Confirmed') {
        upcomingConfirmed += 1;
        upcomingNights += Math.max(1, Number(r.nights) || 1);
      }
      if (r.status === 'Tentative') {
        tentativeCount += 1;
      }
      if (isAct) {
        const tot = Number(r.totalAmount) || 0;
        const adv = Number(r.advancePaid) || 0;
        activeAdvanceHeld += adv;
        activePendingBalance += Math.max(0, tot - adv);
      }
    });

    return {
      arrivingToday,
      upcomingConfirmed,
      upcomingNights,
      tentativeCount,
      activeAdvanceHeld,
      activePendingBalance
    };
  }, [reservations]);

  const filteredReservations = useMemo(() => {
    const todayStart = startOfDay(new Date());
    const tomorrowStart = addDays(todayStart, 1);

    return reservations.filter((r) => {
      const inD = new Date(r.checkInDate);
      if (statusTab === 'today') {
        if (!['Confirmed', 'Tentative'].includes(r.status)) return false;
        if (!(inD >= todayStart && inD < tomorrowStart)) return false;
      } else if (statusTab === 'upcoming') {
        if (r.status !== 'Confirmed') return false;
      } else if (statusTab === 'Cancelled') {
        if (!['Cancelled', 'No-Show'].includes(r.status)) return false;
      } else if (statusTab !== 'All') {
        if (r.status !== statusTab) return false;
      }

      if (!search.trim()) return true;
      const q = search.toLowerCase().trim();
      const roomNums = getReservationRoomsList(r).map((rm) => rm.roomNumber || '').join(' ').toLowerCase();
      return (
        (r.guestName || '').toLowerCase().includes(q) ||
        (r.guestPhone || '').toLowerCase().includes(q) ||
        (r.reservationNumber || '').toLowerCase().includes(q) ||
        (r.companyName || '').toLowerCase().includes(q) ||
        roomNums.includes(q)
      );
    });
  }, [reservations, statusTab, search]);

  // Live financial preview inside Booking Modal
  const modalCalc = useMemo(() => {
    const nights = calcNightsBetween(form.checkInDate, form.checkOutDate);
    const rate = Math.max(0, Number(form.ratePerNight) || 0);
    const roomSub = Math.round(rate * nights * 100) / 100;
    const extra = Math.max(0, Number(form.extraCharges) || 0);
    const disc = Math.min(roomSub + extra, Math.max(0, Number(form.discount) || 0));
    const preTax = Math.max(0, roomSub + extra - disc);

    const gType = form.gstType || 'none';
    const gRate = gType === 'none' ? 0 : Math.max(0, Number(form.gstRate) || 0);
    let taxable = preTax;
    let tax = 0;
    let grandTotal = preTax;

    if (gType === 'exclusive' && gRate > 0) {
      tax = Math.round(preTax * (gRate / 100) * 100) / 100;
      grandTotal = Math.round(preTax + tax);
    } else if (gType === 'inclusive' && gRate > 0) {
      grandTotal = Math.round(preTax);
      taxable = Math.round((grandTotal / (1 + gRate / 100)) * 100) / 100;
      tax = Math.round((grandTotal - taxable) * 100) / 100;
    } else {
      grandTotal = Math.round(preTax);
    }

    const adv = editingRes ? Number(editingRes.advancePaid) || 0 : Math.max(0, Number(form.advancePaid) || 0);
    const balance = Math.max(0, grandTotal - adv);

    return { nights, roomSub, extra, disc, taxable, tax, grandTotal, adv, balance };
  }, [form, editingRes]);

  const openNewModal = (presetRoomId = '', presetDate = null) => {
    setEditingRes(null);
    setGuestLookupHit(null);
    setErrorMsg('');
    setShowCorporateFields(false);
    setModalRoomTypeFilter('All');
    setForm(getDefaultForm(presetRoomId, presetDate));
    setShowModal(true);
  };

  const openEditModal = (r) => {
    setEditingRes(r);
    setGuestLookupHit(null);
    setErrorMsg('');
    const roomIds = Array.isArray(r.rooms) && r.rooms.length > 0
      ? r.rooms.map((rm) => rm?._id || rm)
      : r.room
        ? [r.room?._id || r.room]
        : [];
    setShowCorporateFields(Boolean(r.companyName || r.gstin));
    setModalRoomTypeFilter('All');
    setForm({
      selectedRooms: roomIds,
      checkInDate: toExactLocalInput(r.checkInDate),
      checkOutDate: toExactLocalInput(r.checkOutDate),
      guestName: r.guestName || '',
      guestPhone: r.guestPhone || '',
      guestEmail: r.guestEmail || '',
      guestCity: r.guestCity || '',
      guestAddress: r.guestAddress || '',
      idProofType: r.idProofType || 'Aadhaar',
      idProofNumber: r.idProofNumber || '',
      companyName: r.companyName || '',
      gstin: r.gstin || '',
      adults: r.adults || r.occupants || 1,
      children: r.children || 0,
      mealPlan: r.mealPlan || 'EP',
      bookingSource: r.bookingSource || 'Phone Call',
      externalBookingRef: r.externalBookingRef || '',
      expectedArrivalTime: r.expectedArrivalTime || '',
      ratePerNight: String(r.ratePerNight || ''),
      rateManuallyEdited: true,
      extraCharges: r.extraCharges ? String(r.extraCharges) : '',
      extraChargesNote: r.extraChargesNote || '',
      discount: r.discount ? String(r.discount) : '',
      gstType: r.gstType || 'none',
      gstRate: r.gstRate ?? 12,
      advancePaid: String(r.advancePaid || ''),
      paymentMethod: r.paymentMethod || 'UPI',
      paymentReference: r.paymentReference || '',
      status: r.status === 'Tentative' ? 'Tentative' : 'Confirmed',
      specialRequests: r.specialRequests || '',
      notes: r.notes || ''
    });
    setShowModal(true);
  };

  const toggleSelectRoom = (rm) => {
    if (!rm.isAvailable && !form.selectedRooms.includes(rm._id)) return;
    setForm((prev) => {
      const exists = prev.selectedRooms.includes(rm._id);
      const nextRooms = exists
        ? prev.selectedRooms.filter((id) => id !== rm._id)
        : [...prev.selectedRooms, rm._id];

      let nextRate = prev.ratePerNight;
      if (!prev.rateManuallyEdited) {
        const combined = nextRooms.reduce((sum, id) => {
          const doc = availRooms.find((x) => x._id === id);
          return sum + (Number(doc?.price24h) || 0);
        }, 0);
        nextRate = combined > 0 ? String(combined) : '';
      }
      return { ...prev, selectedRooms: nextRooms, ratePerNight: nextRate };
    });
  };

  const applyQuickNights = (n) => {
    const inD = new Date(form.checkInDate || new Date());
    if (isNaN(inD.getTime())) return;
    const outD = addDays(inD, n);
    setForm((prev) => ({
      ...prev,
      checkOutDate: toLocalDateTimeInput(outD, '11:00')
    }));
  };

  const handleSaveReservation = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (form.selectedRooms.length === 0) {
      setErrorMsg('Please select at least 1 available room for this reservation.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        room: form.selectedRooms[0],
        rooms: form.selectedRooms,
        checkInDate: new Date(form.checkInDate).toISOString(),
        checkOutDate: new Date(form.checkOutDate).toISOString(),
        guestName: form.guestName.trim(),
        guestPhone: form.guestPhone.trim(),
        guestEmail: form.guestEmail.trim(),
        guestCity: form.guestCity.trim(),
        guestAddress: form.guestAddress.trim(),
        idProofType: form.idProofType,
        idProofNumber: form.idProofNumber.trim(),
        companyName: form.companyName.trim(),
        gstin: form.gstin.trim().toUpperCase(),
        adults: Number(form.adults) || 1,
        children: Number(form.children) || 0,
        mealPlan: form.mealPlan,
        bookingSource: form.bookingSource,
        externalBookingRef: form.externalBookingRef.trim(),
        expectedArrivalTime: form.expectedArrivalTime.trim(),
        ratePerNight: Number(form.ratePerNight) || 0,
        roomSubtotal: modalCalc.roomSub,
        extraCharges: Number(form.extraCharges) || 0,
        extraChargesNote: form.extraChargesNote.trim(),
        discount: Number(form.discount) || 0,
        gstType: form.gstType,
        gstRate: Number(form.gstRate) || 0,
        totalAmount: modalCalc.grandTotal,
        advancePaid: Number(form.advancePaid) || 0,
        paymentMethod: form.paymentMethod,
        paymentReference: form.paymentReference.trim(),
        status: form.status,
        specialRequests: form.specialRequests.trim(),
        notes: form.notes.trim()
      };

      if (editingRes?._id) {
        const res = await axios.put(`${API}/api/reservations/${editingRes._id}`, payload);
        if (res.data?.success) {
          setShowModal(false);
          apiCache.invalidate('rooms');
          fetchReservations();
          if (viewMode === 'calendar') fetchCalendar();
        }
      } else {
        const res = await axios.post(`${API}/api/reservations`, payload);
        if (res.data?.success) {
          setShowModal(false);
          apiCache.invalidate('rooms');
          fetchReservations();
          if (viewMode === 'calendar') fetchCalendar();
          // Open live voucher preview immediately so receptionist can print PDF or send WhatsApp!
          setVoucherModalRes(res.data.data);
        }
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Failed to save reservation');
    } finally {
      setSaving(false);
    }
  };

  const handleRecordAdvance = async (e) => {
    e.preventDefault();
    if (!advanceModalRes) return;
    setAdvSaving(true);
    try {
      const res = await axios.post(`${API}/api/reservations/${advanceModalRes._id}/advance`, {
        amount: Number(advForm.amount) || 0,
        paymentMethod: advForm.paymentMethod,
        reference: advForm.reference,
        note: advForm.note
      });
      if (res.data?.success) {
        setAdvanceModalRes(null);
        setAdvForm({ amount: '', paymentMethod: 'UPI', reference: '', note: '' });
        fetchReservations();
        if (viewMode === 'calendar') fetchCalendar();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to record advance');
    } finally {
      setAdvSaving(false);
    }
  };

  const handleConfirmCancelOrNoShow = async (e) => {
    e.preventDefault();
    if (!cancelModalRes) return;
    setCancelSaving(true);
    try {
      await axios.put(`${API}/api/reservations/${cancelModalRes._id}/status`, {
        status: cancelForm.mode,
        cancellationReason: cancelForm.reason,
        refundAmount: Number(cancelForm.refundAmount) || 0
      });
      setCancelModalRes(null);
      apiCache.invalidate('rooms');
      fetchReservations();
      if (viewMode === 'calendar') fetchCalendar();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update reservation status');
    } finally {
      setCancelSaving(false);
    }
  };

  const handleProceedToCheckIn = (r) => {
    // Clear stale draft so Check-In loads exact reservation data cleanly
    sessionStorage.removeItem('checkin_stayInfo');
    sessionStorage.removeItem('checkin_guests');
    sessionStorage.removeItem('checkin_step');
    navigate(`/checkin?reservationId=${r._id}`);
  };

  const uniqueModalRoomTypes = useMemo(() => {
    const set = new Set(availRooms.map((r) => r.roomType).filter(Boolean));
    return ['All', ...Array.from(set)];
  }, [availRooms]);

  const calendarDays = useMemo(() => {
    return Array.from({ length: 14 }, (_, i) => addDays(calStart, i));
  }, [calStart]);

  return (
    <div className="space-y-5 pb-20">
      {/* ─── TOP HEADER ─── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-950 tracking-tight flex items-center gap-2.5">
            <CalendarPlus className="text-indigo-600" size={24} />
            <span>{isHindi ? 'एडवांस रूम बुकिंग व रिज़र्वेशन' : 'Room Reservations & Advance Bookings'}</span>
          </h1>
          <p className="text-xs font-semibold text-slate-500 mt-0.5">
            {isHindi
              ? 'लाइव रूम उपलब्धता, डबल-बुकिंग सुरक्षा, एडवांस पेमेंट लेजर और PDF बुकिंग वाउचर'
              : 'Live room availability, automatic double-booking lock, advance ledger & branded PDF confirmation vouchers'}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {/* View Mode Toggle: List vs 14-Day Tape Chart */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'list' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <LayoutList size={14} />
              <span>{isHindi ? 'सूची' : 'Bookings'}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'calendar' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <CalendarRange size={14} />
              <span>{isHindi ? '14-दिन कैलेंडर' : 'Room Calendar'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => openNewModal()}
            className="px-4 py-2.5 bg-slate-950 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm cursor-pointer active:scale-95"
          >
            <Plus size={15} />
            <span>{isHindi ? 'नई बुकिंग' : 'New Booking'}</span>
          </button>
        </div>
      </div>

      {/* ─── KPI STRIP (CLICKABLE FILTERS) ─── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => { setViewMode('list'); setStatusTab('today'); }}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            statusTab === 'today' && viewMode === 'list'
              ? 'bg-indigo-950 text-white border-indigo-900 shadow-sm'
              : 'bg-white text-slate-900 border-slate-200/80 hover:border-indigo-300 shadow-2xs'
          }`}
        >
          <div className={`text-[10px] font-black uppercase tracking-widest ${statusTab === 'today' && viewMode === 'list' ? 'text-indigo-200' : 'text-slate-400'}`}>
            {isHindi ? 'आज का आगमन' : "Today's Arrivals"}
          </div>
          <div className="text-2xl font-black mt-1">{kpis.arrivingToday}</div>
          <div className={`text-[11px] font-bold mt-0.5 ${statusTab === 'today' && viewMode === 'list' ? 'text-indigo-200' : 'text-indigo-600'}`}>
            {isHindi ? 'चेक-इन के लिए तैयार' : 'Pending arrival check-in'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setViewMode('list'); setStatusTab('upcoming'); }}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            statusTab === 'upcoming' && viewMode === 'list'
              ? 'bg-slate-950 text-white border-slate-900 shadow-sm'
              : 'bg-white text-slate-900 border-slate-200/80 hover:border-slate-300 shadow-2xs'
          }`}
        >
          <div className={`text-[10px] font-black uppercase tracking-widest ${statusTab === 'upcoming' && viewMode === 'list' ? 'text-slate-300' : 'text-slate-400'}`}>
            {isHindi ? 'कन्फर्म बुकिंग' : 'Confirmed Bookings'}
          </div>
          <div className="text-2xl font-black mt-1">{kpis.upcomingConfirmed}</div>
          <div className={`text-[11px] font-bold mt-0.5 ${statusTab === 'upcoming' && viewMode === 'list' ? 'text-emerald-300' : 'text-emerald-700'}`}>
            {kpis.upcomingNights} {isHindi ? 'रूम-नाइट्स लॉक' : 'Room-Nights Locked'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setViewMode('list'); setStatusTab('Tentative'); }}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            statusTab === 'Tentative' && viewMode === 'list'
              ? 'bg-amber-600 text-white border-amber-700 shadow-sm'
              : 'bg-white text-slate-900 border-slate-200/80 hover:border-amber-300 shadow-2xs'
          }`}
        >
          <div className={`text-[10px] font-black uppercase tracking-widest ${statusTab === 'Tentative' && viewMode === 'list' ? 'text-amber-100' : 'text-slate-400'}`}>
            {isHindi ? 'होल्ड / टेंटेटिव' : 'Tentative / Hold'}
          </div>
          <div className="text-2xl font-black mt-1">{kpis.tentativeCount}</div>
          <div className={`text-[11px] font-bold mt-0.5 ${statusTab === 'Tentative' && viewMode === 'list' ? 'text-amber-100' : 'text-amber-700'}`}>
            {isHindi ? 'एडवांस की प्रतीक्षा' : 'Awaiting advance payment'}
          </div>
        </button>

        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
          <div className="text-[10px] font-black uppercase tracking-widest text-slate-400">
            {isHindi ? 'एडवांस प्राप्त / बकाया' : 'Advance Held'}
          </div>
          <div className="text-2xl font-black text-emerald-700 mt-1">
            ₹{kpis.activeAdvanceHeld.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] font-bold text-slate-500 mt-0.5">
            {isHindi ? 'चेक-इन पर देय:' : 'Due on arrival:'}{' '}
            <strong className="text-slate-900">₹{kpis.activePendingBalance.toLocaleString('en-IN')}</strong>
          </div>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════
          VIEW 1: 14-DAY VISUAL ROOM AVAILABILITY CALENDAR (TAPE CHART)
      ═══════════════════════════════════════════════════════════════ */}
      {viewMode === 'calendar' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-950 flex items-center gap-2">
                <CalendarRange size={18} className="text-indigo-600" />
                <span>{isHindi ? '14-दिन रूम बुकिंग चार्ट (खाली तारीख पर क्लिक करके बुक करें)' : '14-Day Room Tape Chart (Click any empty date cell to book)'}</span>
              </h2>
              <div className="flex items-center gap-3 mt-1.5 text-[11px] font-bold text-slate-500 flex-wrap">
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-emerald-100 border border-emerald-300" /> Available</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-slate-800" /> Occupied Stay</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-indigo-600" /> Confirmed Booking</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-amber-500" /> Tentative Hold</span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCalStart((d) => addDays(d, -7))}
                className="p-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-700 cursor-pointer"
                title="Previous 7 days"
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                onClick={() => setCalStart(startOfDay(new Date()))}
                className="px-3 py-1.5 bg-slate-900 text-white rounded-xl text-xs font-black cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setCalStart((d) => addDays(d, 7))}
                className="p-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-700 cursor-pointer"
                title="Next 7 days"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            {calLoading ? (
              <div className="p-12 text-center text-xs font-bold text-slate-400">Loading 14-day room calendar...</div>
            ) : (
              <table className="w-full border-collapse text-xs min-w-[920px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="sticky left-0 z-10 bg-slate-50 text-left py-2.5 px-3.5 font-black text-slate-700 border-r border-slate-200 w-40">
                      Room
                    </th>
                    {calendarDays.map((day) => {
                      const isTodayCol = isSameDay(day, new Date());
                      return (
                        <th
                          key={day.toISOString()}
                          className={`py-2 px-1.5 text-center border-r border-slate-100 min-w-[56px] ${
                            isTodayCol ? 'bg-indigo-50 text-indigo-900' : 'text-slate-600'
                          }`}
                        >
                          <div className="text-[9.5px] font-bold uppercase opacity-75">{format(day, 'EEE')}</div>
                          <div className="text-xs font-black">{format(day, 'dd MMM')}</div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calData.rooms.map((rm) => (
                    <tr key={rm._id} className="hover:bg-slate-50/40">
                      <td className="sticky left-0 z-10 bg-white py-2.5 px-3.5 border-r border-slate-200">
                        <div className="font-black text-slate-950 text-xs">Room {rm.roomNumber}</div>
                        <div className="text-[10px] font-bold text-slate-400 truncate">
                          {rm.roomType} • ₹{rm.price24h || 0}
                        </div>
                      </td>
                      {calendarDays.map((day) => {
                        const cellStart = new Date(day);
                        cellStart.setHours(12, 0, 0, 0);
                        const cellEnd = addDays(cellStart, 1);
                        cellEnd.setHours(11, 0, 0, 0);

                        const stayHit = calData.stays.find(
                          (s) =>
                            (s.room?._id || s.room) === rm._id &&
                            new Date(s.checkInDate) < cellEnd &&
                            new Date(s.expectedCheckOutDate) > cellStart
                        );

                        const resHit = !stayHit && calData.reservations.find((rv) => {
                          if (rv.status === 'Checked-In') return false;
                          const matchPrimary = (rv.room?._id || rv.room) === rm._id;
                          const matchMulti = Array.isArray(rv.rooms) && rv.rooms.some((x) => (x?._id || x) === rm._id);
                          if (!matchPrimary && !matchMulti) return false;
                          return new Date(rv.checkInDate) < cellEnd && new Date(rv.checkOutDate) > cellStart;
                        });

                        if (rm.status !== 'Active') {
                          return (
                            <td key={day.toISOString()} className="p-1 border-r border-slate-100 bg-slate-100 text-center text-[9px] font-bold text-slate-400">
                              Maint.
                            </td>
                          );
                        }

                        if (stayHit) {
                          return (
                            <td
                              key={day.toISOString()}
                              className="p-1 border-r border-slate-100"
                              title={`Occupied: ${stayHit.guest?.fullName || 'Guest'}`}
                            >
                              <div className="w-full py-1.5 px-1 rounded-md bg-slate-900 text-white text-[9.5px] font-black truncate text-center">
                                {stayHit.guest?.fullName?.split(' ')[0] || 'In-House'}
                              </div>
                            </td>
                          );
                        }

                        if (resHit) {
                          const isTent = resHit.status === 'Tentative';
                          return (
                            <td
                              key={day.toISOString()}
                              onClick={() => setVoucherModalRes(resHit)}
                              className="p-1 border-r border-slate-100 cursor-pointer"
                              title={`${resHit.reservationNumber} • ${resHit.guestName} (Click for Voucher)`}
                            >
                              <div
                                className={`w-full py-1.5 px-1 rounded-md text-white text-[9.5px] font-black truncate text-center shadow-2xs ${
                                  isTent ? 'bg-amber-500 hover:bg-amber-600' : 'bg-indigo-600 hover:bg-indigo-700'
                                }`}
                              >
                                {resHit.guestName?.split(' ')[0] || 'Booked'}
                              </div>
                            </td>
                          );
                        }

                        return (
                          <td
                            key={day.toISOString()}
                            onClick={() => openNewModal(rm._id, day)}
                            className="p-1 border-r border-slate-100 cursor-pointer group"
                            title={`Book Room ${rm.roomNumber} on ${format(day, 'dd MMM yyyy')}`}
                          >
                            <div className="w-full py-1.5 rounded-md bg-emerald-50/50 group-hover:bg-emerald-500 group-hover:text-white text-transparent text-[9.5px] font-black text-center transition-colors">
                              + Book
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          VIEW 2: RESERVATIONS LIST & OPERATIONS DESK
      ═══════════════════════════════════════════════════════════════ */}
      {viewMode === 'list' && (
        <>
          {/* Filter Tabs + Quick Search */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
              {[
                { id: 'today', label: isHindi ? `आज का आगमन (${kpis.arrivingToday})` : `Today (${kpis.arrivingToday})` },
                { id: 'upcoming', label: isHindi ? `कन्फर्म (${kpis.upcomingConfirmed})` : `Confirmed (${kpis.upcomingConfirmed})` },
                { id: 'Tentative', label: isHindi ? `होल्ड (${kpis.tentativeCount})` : `Tentative (${kpis.tentativeCount})` },
                { id: 'Checked-In', label: isHindi ? 'चेक-इन हो चुके' : 'Checked-In' },
                { id: 'Cancelled', label: isHindi ? 'रद्द / नो-शो' : 'Cancelled' },
                { id: 'All', label: isHindi ? `सभी (${reservations.length})` : `All (${reservations.length})` }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    statusTab === tab.id ? 'bg-white text-slate-950 shadow-2xs font-black' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 lg:w-72">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder={isHindi ? 'नाम, फोन, कमरा या RES# खोजें...' : 'Search guest, phone, room or RES#...'}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900"
                />
                {search ? (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-900 cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                ) : (
                  <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold text-slate-400 bg-white border border-slate-200 rounded-md absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
                    /
                  </kbd>
                )}
              </div>
              <button
                type="button"
                onClick={fetchReservations}
                className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl cursor-pointer"
                title="Refresh reservations"
              >
                <RefreshCw size={15} />
              </button>
            </div>
          </div>

          {/* Reservations Cards List */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
            {loading ? (
              <div className="p-12 text-center text-xs font-bold text-slate-400">Loading reservations...</div>
            ) : filteredReservations.length === 0 ? (
              <div className="p-12 text-center">
                <Calendar className="mx-auto text-slate-300 mb-3" size={34} />
                <p className="text-sm font-black text-slate-900">
                  {isHindi ? 'इस श्रेणी में कोई बुकिंग नहीं मिली' : 'No reservations in this view'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {isHindi
                    ? 'भविष्य की तारीख के लिए कमरा लॉक करने और PDF वाउचर भेजने के लिए "नई बुकिंग" दबाएं।'
                    : 'Create an advance booking to lock room inventory and send a branded PDF confirmation voucher.'}
                </p>
                <button
                  type="button"
                  onClick={() => openNewModal()}
                  className="mt-4 px-4 py-2 bg-slate-950 text-white rounded-xl text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>{isHindi ? 'नई बुकिंग बनाएं' : 'Create New Booking'}</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredReservations.map((r) => {
                  const roomDocs = getReservationRoomsList(r);
                  const roomLabel = roomDocs.map((rm) => rm.roomNumber).filter(Boolean).join(', ') || '—';
                  const roomTypeLabel = Array.from(new Set(roomDocs.map((rm) => rm.roomType).filter(Boolean))).join(', ') || 'Standard';
                  const total = Number(r.totalAmount) || 0;
                  const adv = Number(r.advancePaid) || 0;
                  const balance = Math.max(0, total - adv);
                  const nights = Math.max(1, Number(r.nights) || 1);
                  const waUrl = getReservationWhatsAppUrl(r);
                  const isActive = r.status === 'Confirmed' || r.status === 'Tentative';

                  return (
                    <div
                      key={r._id}
                      className="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors flex flex-col xl:flex-row xl:items-center justify-between gap-4"
                    >
                      {/* Left: Room Badge + Guest & Stay Meta */}
                      <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                        <div className="min-w-14 h-14 px-2.5 rounded-2xl bg-indigo-950 text-white flex flex-col items-center justify-center shrink-0 shadow-2xs">
                          <span className="text-[9px] font-black uppercase tracking-wider text-indigo-300">
                            {roomDocs.length > 1 ? `${roomDocs.length} Rooms` : 'Room'}
                          </span>
                          <span className="text-sm font-black truncate max-w-[78px]">{roomLabel}</span>
                        </div>

                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-black text-slate-950 text-sm sm:text-base">{r.guestName}</span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[9.5px] font-black uppercase tracking-wider border ${
                                r.status === 'Confirmed'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : r.status === 'Tentative'
                                    ? 'bg-amber-50 text-amber-900 border-amber-200'
                                    : r.status === 'Checked-In'
                                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                                      : 'bg-rose-50 text-rose-800 border-rose-200'
                              }`}
                            >
                              {r.status}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-black">
                              {r.mealPlan || 'EP'}
                            </span>
                            {r.bookingSource && (
                              <span className="text-[10.5px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                                {r.bookingSource}
                              </span>
                            )}
                            <span className="text-[11px] font-mono font-bold text-slate-400">#{r.reservationNumber}</span>
                          </div>

                          <div className="text-xs text-slate-600 font-bold flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-slate-700">{r.guestPhone}</span>
                            <span className="text-slate-300">•</span>
                            <span>{roomTypeLabel}</span>
                            <span className="text-slate-300">•</span>
                            <span>
                              {r.adults || r.occupants || 1} Adult{Number(r.adults || r.occupants || 1) > 1 ? 's' : ''}
                              {Number(r.children) > 0 ? `, ${r.children} Child` : ''}
                            </span>
                            {r.companyName && (
                              <>
                                <span className="text-slate-300">•</span>
                                <span className="text-slate-800 inline-flex items-center gap-1">
                                  <Building2 size={11} /> {r.companyName}
                                </span>
                              </>
                            )}
                          </div>

                          <div className="text-xs font-bold text-slate-500 flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1 text-slate-900 bg-slate-100 px-2 py-0.5 rounded-md">
                              <Calendar size={11} className="text-indigo-600" />
                              {format(new Date(r.checkInDate), 'dd MMM, hh:mm a')} → {format(new Date(r.checkOutDate), 'dd MMM, hh:mm a')}
                            </span>
                            <span className="text-indigo-700 font-black">({nights}N)</span>
                            {r.specialRequests && (
                              <span className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/70 px-2 py-0.5 rounded-md truncate max-w-xs">
                                ★ {r.specialRequests}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Financials & Action Bar */}
                      <div className="flex flex-wrap items-center justify-between xl:justify-end gap-3 pt-2 xl:pt-0 border-t xl:border-t-0 border-slate-100 shrink-0">
                        <div className="text-left xl:text-right mr-1">
                          <div className="text-xs font-black text-slate-950">
                            Total: ₹{total.toLocaleString('en-IN')}
                          </div>
                          <div className="text-[11px] font-bold text-emerald-700">
                            Adv: ₹{adv.toLocaleString('en-IN')}
                            {balance > 0 ? (
                              <span className="text-rose-600 ml-1.5">• Due: ₹{balance.toLocaleString('en-IN')}</span>
                            ) : (
                              <span className="text-emerald-700 ml-1.5">• Prepaid</span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {/* Call */}
                          {r.guestPhone && (
                            <a
                              href={`tel:${r.guestPhone}`}
                              className="p-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl transition-colors"
                              title={`Call ${r.guestName}`}
                            >
                              <Phone size={14} />
                            </a>
                          )}

                          {/* WhatsApp Confirmation */}
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="p-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl transition-colors"
                              title="Send Confirmation on WhatsApp"
                            >
                              <MessageSquare size={14} />
                            </a>
                          )}

                          {/* PDF Voucher Preview & Download */}
                          <button
                            type="button"
                            onClick={() => setVoucherModalRes(r)}
                            className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors"
                            title="Preview & Download Reservation Voucher PDF"
                          >
                            <Printer size={13} />
                            <span>Voucher PDF</span>
                          </button>

                          {isActive && (
                            <>
                              {balance > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdvForm({ amount: String(balance), paymentMethod: 'UPI', reference: '', note: '' });
                                    setAdvanceModalRes(r);
                                  }}
                                  className="px-2.5 py-2 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
                                  title="Record Additional Advance Payment"
                                >
                                  <IndianRupee size={12} />
                                  <span>+Adv</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => openEditModal(r)}
                                className="p-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl cursor-pointer"
                                title="Edit Reservation"
                              >
                                <Pencil size={13} />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleProceedToCheckIn(r)}
                                className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shadow-2xs active:scale-95"
                                title="Guest Arrived — Open Pre-filled Check-In"
                              >
                                <LogIn size={13} />
                                <span>Check-In</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setCancelForm({ mode: 'Cancelled', reason: '', refundAmount: '' });
                                  setCancelModalRes(r);
                                }}
                                className="p-2 text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded-xl cursor-pointer"
                                title="Cancel or Mark No-Show"
                              >
                                <XCircle size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          MODAL 1: CREATE / EDIT RESERVATION (WITH LIVE ROOM AVAILABILITY)
      ═══════════════════════════════════════════════════════════════ */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl w-full max-w-4xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            {/* Modal Header */}
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div>
                <h2 className="text-base sm:text-lg font-black text-slate-950 flex items-center gap-2">
                  <BedDouble size={19} className="text-indigo-600" />
                  <span>{editingRes ? `Edit Reservation #${editingRes.reservationNumber}` : 'New Room Reservation'}</span>
                </h2>
                <p className="text-[11px] font-semibold text-slate-500">
                  Select dates to view real-time available rooms — booked rooms are automatically locked.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-2 text-slate-400 hover:text-slate-900 rounded-xl hover:bg-slate-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveReservation} className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
              {errorMsg && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold rounded-2xl flex items-center gap-2">
                  <AlertTriangle size={16} className="shrink-0 text-rose-600" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* STEP 1: DATES & QUICK NIGHTS */}
              <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                    1. Stay Schedule ({modalCalc.nights} Night{modalCalc.nights > 1 ? 's' : ''})
                  </span>
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] font-bold text-slate-400 mr-1">Quick Nights:</span>
                    {[1, 2, 3, 5, 7].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => applyQuickNights(n)}
                        className={`px-2 py-0.5 rounded-lg text-[11px] font-black cursor-pointer border transition-colors ${
                          modalCalc.nights === n
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                        }`}
                      >
                        {n}N
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Check-In Date &amp; Time *</label>
                    <input
                      type="datetime-local"
                      required
                      value={form.checkInDate}
                      onChange={(e) => {
                        const nextIn = e.target.value;
                        const inD = new Date(nextIn);
                        const outD = new Date(form.checkOutDate);
                        const nextOut = !isNaN(inD.getTime()) && (isNaN(outD.getTime()) || outD <= inD)
                          ? toLocalDateTimeInput(addDays(inD, 1), '11:00')
                          : form.checkOutDate;
                        setForm({ ...form, checkInDate: nextIn, checkOutDate: nextOut });
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Check-Out Date &amp; Time *</label>
                    <input
                      type="datetime-local"
                      required
                      value={form.checkOutDate}
                      onChange={(e) => setForm({ ...form, checkOutDate: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Booking Status</label>
                    <select
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    >
                      <option value="Confirmed">✓ Confirmed (Lock Room)</option>
                      <option value="Tentative">⏳ Tentative Hold (Awaiting Advance)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* STEP 2: LIVE VISUAL ROOM PICKER */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                      2. Select Available Room(s) *
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">
                      {availRooms.filter((r) => r.isAvailable).length} / {availRooms.length} Available
                    </span>
                    {form.selectedRooms.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-600 text-white">
                        {form.selectedRooms.length} Selected
                      </span>
                    )}
                  </div>

                  {uniqueModalRoomTypes.length > 2 && (
                    <div className="flex items-center gap-1 overflow-x-auto">
                      {uniqueModalRoomTypes.map((rt) => (
                        <button
                          key={rt}
                          type="button"
                          onClick={() => setModalRoomTypeFilter(rt)}
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer whitespace-nowrap ${
                            modalRoomTypeFilter === rt
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {rt}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {availLoading ? (
                  <div className="p-6 text-center text-xs font-bold text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">
                    Checking real-time room availability...
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-52 overflow-y-auto p-1">
                    {availRooms
                      .filter((rm) => modalRoomTypeFilter === 'All' || rm.roomType === modalRoomTypeFilter)
                      .map((rm) => {
                        const isSelected = form.selectedRooms.includes(rm._id);
                        const canClick = rm.isAvailable || isSelected;
                        return (
                          <button
                            key={rm._id}
                            type="button"
                            disabled={!canClick}
                            onClick={() => toggleSelectRoom(rm)}
                            title={rm.conflictDetail || `Room ${rm.roomNumber} (${rm.roomType})`}
                            className={`text-left p-2.5 rounded-2xl border transition-all ${
                              isSelected
                                ? 'bg-indigo-950 text-white border-indigo-950 shadow-sm cursor-pointer'
                                : rm.isAvailable
                                  ? 'bg-white hover:bg-emerald-50/60 text-slate-900 border-slate-200 hover:border-emerald-400 cursor-pointer'
                                  : 'bg-rose-50/60 text-slate-400 border-rose-200/70 cursor-not-allowed opacity-75'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-black text-xs">Room {rm.roomNumber}</span>
                              <span
                                className={`text-[9px] font-black px-1.5 py-0.5 rounded ${
                                  isSelected
                                    ? 'bg-indigo-500 text-white'
                                    : rm.isAvailable
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {isSelected ? '✓ Picked' : rm.isAvailable ? 'Free' : 'Locked'}
                              </span>
                            </div>
                            <div className={`text-[10px] font-bold truncate mt-0.5 ${isSelected ? 'text-indigo-200' : 'text-slate-500'}`}>
                              {rm.roomType} • ₹{rm.price24h || 0}
                            </div>
                            {!rm.isAvailable && rm.conflictDetail && (
                              <div className="text-[9.5px] font-bold text-rose-700 truncate mt-0.5">
                                {rm.conflictDetail}
                              </div>
                            )}
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* STEP 3: GUEST, MEAL PLAN & SOURCE DETAILS */}
              <div className="space-y-3 pt-1 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                    3. Guest, Meal Plan &amp; Channel Details
                  </span>
                  {guestLookupHit && (
                    <span className="text-[10.5px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                      <Sparkles size={11} /> Returning Guest Auto-Filled
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Mobile Number *</label>
                    <input
                      type="tel"
                      required
                      placeholder="10-digit mobile (auto-fills repeat guest)"
                      value={form.guestPhone}
                      onChange={(e) => {
                        setForm({ ...form, guestPhone: e.target.value });
                        handlePhoneLookup(e.target.value);
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Primary Guest Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="Full Name"
                      value={form.guestName}
                      onChange={(e) => setForm({ ...form, guestName: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Guest Email / City</label>
                    <input
                      type="text"
                      placeholder="City or Email (optional)"
                      value={form.guestCity}
                      onChange={(e) => setForm({ ...form, guestCity: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Adults</label>
                    <input
                      type="number"
                      min="1"
                      value={form.adults}
                      onChange={(e) => setForm({ ...form, adults: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Children</label>
                    <input
                      type="number"
                      min="0"
                      value={form.children}
                      onChange={(e) => setForm({ ...form, children: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Meal Plan</label>
                    <select
                      value={form.mealPlan}
                      onChange={(e) => setForm({ ...form, mealPlan: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    >
                      {MEAL_PLANS.map((mp) => (
                        <option key={mp.id} value={mp.id}>{mp.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Booking Source</label>
                    <select
                      value={form.bookingSource}
                      onChange={(e) => setForm({ ...form, bookingSource: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    >
                      {BOOKING_SOURCES.map((src) => (
                        <option key={src} value={src}>{src}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Optional Corporate / OTA Ref Toggle */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowCorporateFields((v) => !v)}
                    className="text-[11px] font-black text-indigo-700 hover:underline cursor-pointer"
                  >
                    {showCorporateFields ? '− Hide Corporate GST / OTA Ref / Arrival Time' : '+ Add Corporate GSTIN / OTA Ref / Arrival Time'}
                  </button>
                  {showCorporateFields && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-2.5 p-3 bg-slate-50 rounded-2xl border border-slate-200/80">
                      <div>
                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Company Name</label>
                        <input
                          type="text"
                          placeholder="Corporate / Agency Name"
                          value={form.companyName}
                          onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Company GSTIN</label>
                        <input
                          type="text"
                          placeholder="23AAAAA0000A1Z5"
                          value={form.gstin}
                          onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold uppercase font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">OTA / Ref # or ETA</label>
                        <input
                          type="text"
                          placeholder="e.g. MMT-98231 or 2:00 PM"
                          value={form.externalBookingRef}
                          onChange={(e) => setForm({ ...form, externalBookingRef: e.target.value })}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Special Guest Requests / Pickup / Notes</label>
                  <input
                    type="text"
                    placeholder="e.g. Early check-in requested, ground floor preference, airport pickup, anniversary..."
                    value={form.specialRequests}
                    onChange={(e) => setForm({ ...form, specialRequests: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:bg-white"
                  />
                </div>
              </div>

              {/* STEP 4: TARIFF, GST & ADVANCE PAYMENT SUMMARY */}
              <div className="p-4 bg-indigo-50/40 border border-indigo-200/70 rounded-2xl space-y-3">
                <span className="text-[11px] font-black uppercase tracking-wider text-indigo-950 block">
                  4. Tariff, GST &amp; Advance Payment
                </span>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Rate / Night (₹) *</label>
                    <input
                      type="number"
                      min="0"
                      required
                      placeholder="e.g. 1500"
                      value={form.ratePerNight}
                      onChange={(e) => setForm({ ...form, ratePerNight: e.target.value, rateManuallyEdited: true })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-black text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Extra Bed / Add-on (₹)</label>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={form.extraCharges}
                      onChange={(e) => setForm({ ...form, extraCharges: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Discount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={form.discount}
                      onChange={(e) => setForm({ ...form, discount: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-emerald-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">GST Mode</label>
                    <select
                      value={form.gstType}
                      onChange={(e) => setForm({ ...form, gstType: e.target.value })}
                      className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    >
                      <option value="none">No GST</option>
                      <option value="inclusive">GST Inclusive</option>
                      <option value="exclusive">GST Exclusive (+)</option>
                    </select>
                  </div>
                  {form.gstType !== 'none' && (
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">GST Slab</label>
                      <select
                        value={form.gstRate}
                        onChange={(e) => setForm({ ...form, gstRate: Number(e.target.value) })}
                        className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                      >
                        <option value={5}>5% GST</option>
                        <option value={12}>12% GST</option>
                        <option value={18}>18% GST</option>
                      </select>
                    </div>
                  )}
                </div>

                {!editingRes && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Advance Received Now (₹)</label>
                      <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={form.advancePaid}
                        onChange={(e) => setForm({ ...form, advancePaid: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-black text-emerald-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Payment Mode</label>
                      <select
                        value={form.paymentMethod}
                        onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                      >
                        <option value="UPI">UPI / QR</option>
                        <option value="Cash">Cash</option>
                        <option value="Bank Transfer">Bank Transfer / NEFT</option>
                        <option value="Card">Card</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">UTR / Txn Reference</label>
                      <input
                        type="text"
                        placeholder="Optional UTR / Ref #"
                        value={form.paymentReference}
                        onChange={(e) => setForm({ ...form, paymentReference: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold font-mono text-slate-900"
                      />
                    </div>
                  </div>
                )}

                {/* Live Financial Summary Strip */}
                <div className="p-3 bg-white rounded-xl border border-indigo-200/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 flex-wrap font-bold text-slate-600">
                    <span>Room ({modalCalc.nights}N): <strong className="text-slate-900">₹{modalCalc.roomSub.toLocaleString('en-IN')}</strong></span>
                    {modalCalc.tax > 0 && <span>GST: <strong className="text-slate-900">₹{modalCalc.tax.toLocaleString('en-IN')}</strong></span>}
                    {modalCalc.disc > 0 && <span className="text-emerald-700">Disc: -₹{modalCalc.disc.toLocaleString('en-IN')}</span>}
                  </div>
                  <div className="flex items-center gap-4 font-black">
                    <span className="text-slate-950 text-sm">Total: ₹{modalCalc.grandTotal.toLocaleString('en-IN')}</span>
                    <span className="text-emerald-700">Adv: ₹{modalCalc.adv.toLocaleString('en-IN')}</span>
                    <span className="text-rose-700 bg-rose-50 px-2.5 py-1 rounded-lg border border-rose-200">
                      Balance at Check-In: ₹{modalCalc.balance.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Footer Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 bg-slate-950 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-sm"
                >
                  <ShieldCheck size={15} />
                  <span>{saving ? 'Saving...' : editingRes ? 'Update Reservation' : 'Confirm & Generate Voucher'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          MODAL 2: IN-APP RESERVATION VOUCHER PREVIEW, PDF & WHATSAPP
      ═══════════════════════════════════════════════════════════════ */}
      {voucherModalRes && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="bg-slate-100 rounded-3xl w-full max-w-4xl border border-slate-300 shadow-2xl overflow-hidden flex flex-col h-[92vh]">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 size={18} className="text-emerald-400" />
                <div>
                  <div className="text-xs sm:text-sm font-black">
                    Reservation Voucher • #{voucherModalRes.reservationNumber}
                  </div>
                  <div className="text-[11px] text-slate-400 font-semibold">
                    {voucherModalRes.guestName} • {voucherModalRes.guestPhone}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => printReservationVoucher(voucherModalRes, true)}
                  className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer size={14} />
                  <span>Print / Download PDF</span>
                </button>

                {getReservationWhatsAppUrl(voucherModalRes) && (
                  <a
                    href={getReservationWhatsAppUrl(voucherModalRes)}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquare size={14} />
                    <span>Send WhatsApp</span>
                  </a>
                )}

                {['Confirmed', 'Tentative'].includes(voucherModalRes.status) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = voucherModalRes;
                      setVoucherModalRes(null);
                      handleProceedToCheckIn(target);
                    }}
                    className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogIn size={13} />
                    <span>Check-In</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setVoucherModalRes(null)}
                  className="p-2 text-slate-400 hover:text-white rounded-xl cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-200/70 p-3 sm:p-5 overflow-hidden">
              <iframe
                title="Reservation Confirmation Voucher Preview"
                srcDoc={buildReservationVoucherHtml(voucherModalRes, { includeActionToolbar: false })}
                className="w-full h-full bg-white rounded-2xl shadow-md border border-slate-300"
              />
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          MODAL 3: RECORD ADDITIONAL ADVANCE PAYMENT
      ═══════════════════════════════════════════════════════════════ */}
      {advanceModalRes && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-950">
                Record Advance • #{advanceModalRes.reservationNumber}
              </h3>
              <button type="button" onClick={() => setAdvanceModalRes(null)} className="text-slate-400 hover:text-slate-900 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleRecordAdvance} className="p-5 space-y-3.5">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs font-bold flex justify-between">
                <span>Guest: <strong>{advanceModalRes.guestName}</strong></span>
                <span>
                  Pending: <strong className="text-rose-600">₹{Math.max(0, (Number(advanceModalRes.totalAmount) || 0) - (Number(advanceModalRes.advancePaid) || 0)).toLocaleString('en-IN')}</strong>
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Amount Received (₹) *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={advForm.amount}
                    onChange={(e) => setAdvForm({ ...advForm, amount: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Payment Mode</label>
                  <select
                    value={advForm.paymentMethod}
                    onChange={(e) => setAdvForm({ ...advForm, paymentMethod: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  >
                    <option value="UPI">UPI / QR</option>
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Card">Card</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">UTR / Transaction Ref</label>
                <input
                  type="text"
                  placeholder="Optional UTR / Ref #"
                  value={advForm.reference}
                  onChange={(e) => setAdvForm({ ...advForm, reference: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAdvanceModalRes(null)} className="px-4 py-2 bg-slate-100 rounded-xl text-xs font-bold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={advSaving} className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black cursor-pointer">
                  {advSaving ? 'Saving...' : 'Save Advance'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          MODAL 4: CANCEL RESERVATION OR MARK NO-SHOW
      ═══════════════════════════════════════════════════════════════ */}
      {cancelModalRes && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-black text-rose-700">
                Release / Cancel Booking • #{cancelModalRes.reservationNumber}
              </h3>
              <button type="button" onClick={() => setCancelModalRes(null)} className="text-slate-400 hover:text-slate-900 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleConfirmCancelOrNoShow} className="p-5 space-y-3.5">
              <p className="text-xs text-slate-600 font-semibold">
                Cancelling immediately unlocks Room{' '}
                <strong>{getReservationRoomsList(cancelModalRes).map((r) => r.roomNumber).join(', ')}</strong> for other bookings.
              </p>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Action Type</label>
                <select
                  value={cancelForm.mode}
                  onChange={(e) => setCancelForm({ ...cancelForm, mode: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                >
                  <option value="Cancelled">Cancel Reservation (Guest Requested)</option>
                  <option value="No-Show">Mark as No-Show (Guest Did Not Arrive)</option>
                </select>
              </div>
              {Number(cancelModalRes.advancePaid) > 0 && (
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                    Advance Refunded (Paid: ₹{Number(cancelModalRes.advancePaid).toLocaleString('en-IN')})
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={Number(cancelModalRes.advancePaid)}
                    placeholder="0"
                    value={cancelForm.refundAmount}
                    onChange={(e) => setCancelForm({ ...cancelForm, refundAmount: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
              )}
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Reason / Remark *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Guest travel plan changed"
                  value={cancelForm.reason}
                  onChange={(e) => setCancelForm({ ...cancelForm, reason: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCancelModalRes(null)} className="px-4 py-2 bg-slate-100 rounded-xl text-xs font-bold cursor-pointer">
                  Back
                </button>
                <button type="submit" disabled={cancelSaving} className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black cursor-pointer">
                  {cancelSaving ? 'Updating...' : `Confirm ${cancelForm.mode}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
