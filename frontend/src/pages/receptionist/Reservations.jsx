import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react';
import { useOutletContext, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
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
  ShieldCheck,
  Share2
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiCache } from '../../utils/apiCache';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { printInvoice } from '../../utils/invoice';
import { getStayWhatsAppUrl } from '../../utils/whatsapp';
import {
  buildReservationVoucherHtml,
  printReservationVoucher,
  getReservationWhatsAppUrl,
  getReservationRoomsList
} from '../../utils/reservationVoucher';

const StayManageModal = lazyWithRetry(() => import('./StayManageModal'));
const CheckoutModal = lazyWithRetry(() => import('./CheckoutModal'));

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
  'Direct Website',
  'Direct / Walk-In',
  'MakeMyTrip / Goibibo',
  'Booking.com',
  'Agoda',
  'Corporate / Agent',
  'Other'
];

const GROUP_TYPES = ['Family', 'Corporate', 'Tour', 'Event', 'Other'];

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

export default function Reservations({ initialView = null }) {
  const { globalProperty, activeHostel } = useOutletContext() || { globalProperty: 'all' };
  const { isHindi } = useLanguage() || {};
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const searchInputRef = useRef(null);

  const [viewMode, setViewMode] = useState(() =>
    initialView === 'calendar' || location.pathname === '/calendar' || searchParams.get('view') === 'calendar'
      ? 'calendar'
      : 'list'
  ); // 'list' | 'calendar'

  useEffect(() => {
    if (initialView === 'calendar' || location.pathname === '/calendar' || searchParams.get('view') === 'calendar') {
      setViewMode('calendar');
    } else if (location.pathname === '/reservations' && !searchParams.get('view')) {
      setViewMode('list');
    }
  }, [initialView, location.pathname, searchParams]);

  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusTab, setStatusTab] = useState('upcoming'); // 'today' | 'upcoming' | 'Tentative' | 'Checked-In' | 'Cancelled' | 'All'
  const [search, setSearch] = useState('');

  // OTA Tape Chart Calendar state (7 / 14 / 30 days)
  const [calStart, setCalStart] = useState(() => startOfDay(new Date()));
  const [calDaysCount, setCalDaysCount] = useState(14);
  const [calRoomTypeFilter, setCalRoomTypeFilter] = useState('All');
  const [calSearch, setCalSearch] = useState('');
  const [calData, setCalData] = useState({ rooms: [], stays: [], reservations: [] });
  const [calLoading, setCalLoading] = useState(false);
  const [calActionCell, setCalActionCell] = useState(null); // { room, day }
  const [calSelectedStay, setCalSelectedStay] = useState(null); // { stay, room }
  const [calCheckoutStay, setCalCheckoutStay] = useState(null);
  const [calCheckoutToast, setCalCheckoutToast] = useState(null);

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
      groupName: '',
      groupType: 'Family',
      pricingMode: 'per_room',
      perRoomRate: '',
      roomRates: {},
      ratePerNight: '',
      rateManuallyEdited: false,
      gstManuallyEdited: false,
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
        days: String(calDaysCount)
      });
      if (globalProperty && globalProperty !== 'all') params.set('hostel', globalProperty);
      const res = await axios.get(`${API}/api/reservations/calendar?${params.toString()}`);
      if (res.data?.data) setCalData(res.data.data);
    } catch (err) {
      console.error('Failed to load calendar:', err);
    } finally {
      setCalLoading(false);
    }
  }, [globalProperty, calStart, calDaysCount]);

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
          // If preselected room exists and rate wasn't manually edited, auto-populate pricing
          setForm((prev) => {
            if (prev.rateManuallyEdited || prev.selectedRooms.length === 0) return prev;
            const selectedDocs = prev.selectedRooms
              .map((rId) => list.find((x) => x._id === rId))
              .filter(Boolean);
            if (selectedDocs.length === 0) return prev;

            const nextRoomRates = { ...prev.roomRates };
            selectedDocs.forEach((doc) => {
              if (!nextRoomRates[doc._id] && Number(doc.price24h) > 0) {
                nextRoomRates[doc._id] = String(doc.price24h);
              }
            });

            if (selectedDocs.length === 1) {
              const p = Number(selectedDocs[0].price24h) || 0;
              return p > 0 && !prev.perRoomRate
                ? { ...prev, perRoomRate: String(p), ratePerNight: String(p), roomRates: nextRoomRates }
                : { ...prev, roomRates: nextRoomRates };
            }

            const prices = selectedDocs.map((d) => Number(d.price24h) || 0);
            const allSame = prices.every((p) => p === prices[0]);
            if (allSame && prices[0] > 0 && !prev.perRoomRate) {
              return {
                ...prev,
                pricingMode: 'per_room',
                perRoomRate: String(prices[0]),
                ratePerNight: String(prices[0] * selectedDocs.length),
                roomRates: nextRoomRates
              };
            }
            return { ...prev, roomRates: nextRoomRates };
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
          guestEmail: prev.guestEmail || hit.email || '',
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
    const roomCount = Math.max(1, form.selectedRooms.length);

    let perNightTotal = 0;
    if (form.selectedRooms.length <= 1) {
      perNightTotal = Math.max(0, Number(form.perRoomRate) || 0);
    } else if (form.pricingMode === 'per_room') {
      const perRoom = Math.max(0, Number(form.perRoomRate) || 0);
      perNightTotal = Math.round(perRoom * roomCount * 100) / 100;
    } else if (form.pricingMode === 'custom_per_room') {
      perNightTotal = Math.round(
        form.selectedRooms.reduce((sum, rId) => sum + Math.max(0, Number(form.roomRates[rId]) || 0), 0) * 100
      ) / 100;
    } else {
      perNightTotal = Math.max(0, Number(form.ratePerNight) || 0);
    }

    const roomSub = Math.round(perNightTotal * nights * 100) / 100;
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

    const adv = Math.max(0, Number(form.advancePaid) || 0);
    const balance = Math.max(0, grandTotal - adv);
    const advExceedsTotal = adv > grandTotal + 0.01;

    return { nights, roomCount, perNightTotal, roomSub, extra, disc, taxable, tax, grandTotal, adv, balance, advExceedsTotal };
  }, [form]);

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
      ? r.rooms.map((rm) => String(rm?._id || rm))
      : r.room
        ? [String(r.room?._id || r.room)]
        : [];
    const savedRoomRates = {};
    if (Array.isArray(r.roomRates)) {
      r.roomRates.forEach((rr) => {
        const id = rr?.room?._id || rr?.room;
        if (id) savedRoomRates[String(id)] = String(rr.ratePerNight ?? '');
      });
    }
    const inferredMode = roomIds.length <= 1
      ? 'per_room'
      : ['per_room', 'custom_per_room', 'combined'].includes(r.pricingMode)
        ? r.pricingMode
        : 'combined';
    const inferredPerRoomRate = roomIds.length <= 1
      ? String(savedRoomRates[roomIds[0]] ?? (r.ratePerNight || ''))
      : inferredMode === 'per_room'
        ? String(savedRoomRates[roomIds[0]] ?? (r.ratePerNight ? Math.round((Number(r.ratePerNight) / roomIds.length) * 100) / 100 : ''))
        : '';

    setShowCorporateFields(Boolean(r.companyName || r.gstin || r.externalBookingRef || r.expectedArrivalTime));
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
      groupName: r.groupName || '',
      groupType: r.groupType || (r.companyName ? 'Corporate' : 'Family'),
      pricingMode: inferredMode,
      perRoomRate: inferredPerRoomRate,
      roomRates: savedRoomRates,
      ratePerNight: String(r.ratePerNight || ''),
      rateManuallyEdited: true,
      gstManuallyEdited: true,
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

  const selectedModalHostelId = useMemo(() => {
    if (form.selectedRooms.length === 0) return null;
    const firstRoom = availRooms.find((x) => x._id === form.selectedRooms[0]);
    const h = firstRoom?.hostel?._id || firstRoom?.hostel;
    return h ? String(h) : null;
  }, [form.selectedRooms, availRooms]);

  const toggleSelectRoom = (rm) => {
    const isAlreadySelected = form.selectedRooms.includes(rm._id);
    if (!rm.isAvailable && !isAlreadySelected) return;

    const rmHostelId = String(rm?.hostel?._id || rm?.hostel || '');
    if (!isAlreadySelected && selectedModalHostelId && rmHostelId && rmHostelId !== selectedModalHostelId) {
      setErrorMsg('All rooms in a single reservation must belong to the same property.');
      return;
    }
    setErrorMsg('');

    setForm((prev) => {
      const exists = prev.selectedRooms.includes(rm._id);
      const nextRooms = exists
        ? prev.selectedRooms.filter((id) => id !== rm._id)
        : [...prev.selectedRooms, rm._id];

      const nextRoomRates = { ...prev.roomRates };
      if (!exists) {
        if (prev.pricingMode === 'per_room' && prev.perRoomRate !== '') {
          nextRoomRates[rm._id] = prev.perRoomRate;
        } else if (prev.pricingMode === 'custom_per_room') {
          nextRoomRates[rm._id] = Number(rm.price24h) > 0
            ? String(rm.price24h)
            : (prev.perRoomRate || nextRoomRates[prev.selectedRooms[0]] || '');
        } else if (Number(rm.price24h) > 0) {
          nextRoomRates[rm._id] = String(rm.price24h);
        }
      }

      // Sync GST defaults from picked room's property when viewing All Properties
      let nextGstType = prev.gstType;
      let nextGstRate = prev.gstRate;
      if (!editingRes && !prev.gstManuallyEdited && prev.selectedRooms.length === 0 && !exists && rm.hostel && typeof rm.hostel === 'object') {
        nextGstType = rm.hostel.gstEnabled ? (rm.hostel.taxInclusive ? 'inclusive' : 'exclusive') : 'none';
        nextGstRate = rm.hostel.gstEnabled ? (Number(rm.hostel.gstRate) || 12) : 0;
      }

      if (nextRooms.length === 0) {
        return {
          ...prev,
          selectedRooms: [],
          roomRates: nextRoomRates,
          perRoomRate: prev.rateManuallyEdited ? prev.perRoomRate : '',
          ratePerNight: prev.rateManuallyEdited ? prev.ratePerNight : '',
          gstType: nextGstType,
          gstRate: nextGstRate
        };
      }

      if (nextRooms.length === 1) {
        const onlyId = nextRooms[0];
        const onlyDoc = availRooms.find((x) => x._id === onlyId);
        let singleRate = prev.perRoomRate;
        if (prev.pricingMode === 'custom_per_room' && nextRoomRates[onlyId] !== undefined) {
          singleRate = nextRoomRates[onlyId];
        } else if (prev.pricingMode === 'combined' && prev.ratePerNight !== '' && prev.selectedRooms.length > 1) {
          singleRate = nextRoomRates[onlyId] || String(Math.round((Number(prev.ratePerNight) || 0) / prev.selectedRooms.length));
        } else if (!prev.rateManuallyEdited) {
          singleRate = Number(onlyDoc?.price24h) > 0 ? String(onlyDoc.price24h) : '';
        }
        return {
          ...prev,
          selectedRooms: nextRooms,
          roomRates: nextRoomRates,
          perRoomRate: singleRate,
          ratePerNight: singleRate,
          gstType: nextGstType,
          gstRate: nextGstRate
        };
      }

      // 2+ rooms selected
      if (!prev.rateManuallyEdited) {
        const docs = nextRooms.map((id) => availRooms.find((x) => x._id === id)).filter(Boolean);
        const prices = docs.map((d) => Number(d.price24h) || 0);
        const allSame = prices.every((p) => p === prices[0]);
        if (allSame) {
          const r = prices[0] > 0 ? String(prices[0]) : '';
          docs.forEach((d) => { nextRoomRates[d._id] = r; });
          return {
            ...prev,
            selectedRooms: nextRooms,
            pricingMode: 'per_room',
            perRoomRate: r,
            roomRates: nextRoomRates,
            ratePerNight: r ? String(Number(r) * nextRooms.length) : '',
            gstType: nextGstType,
            gstRate: nextGstRate
          };
        }
        // Rooms have different standard tariffs: auto-switch to custom_per_room
        docs.forEach((d) => {
          nextRoomRates[d._id] = Number(d.price24h) > 0 ? String(d.price24h) : '0';
        });
        const sumCustom = docs.reduce((s, d) => s + (Number(d.price24h) || 0), 0);
        return {
          ...prev,
          selectedRooms: nextRooms,
          pricingMode: 'custom_per_room',
          roomRates: nextRoomRates,
          ratePerNight: sumCustom > 0 ? String(sumCustom) : '',
          gstType: nextGstType,
          gstRate: nextGstRate
        };
      }

      // User manually entered a rate: keep per_room rate synced across all rooms!
      if (prev.pricingMode === 'per_room') {
        const perRm = prev.perRoomRate;
        nextRooms.forEach((id) => {
          if (perRm !== '') nextRoomRates[id] = perRm;
        });
        return {
          ...prev,
          selectedRooms: nextRooms,
          roomRates: nextRoomRates,
          ratePerNight: perRm !== '' ? String(Math.round((Number(perRm) || 0) * nextRooms.length * 100) / 100) : '',
          gstType: nextGstType,
          gstRate: nextGstRate
        };
      }

      return {
        ...prev,
        selectedRooms: nextRooms,
        roomRates: nextRoomRates,
        gstType: nextGstType,
        gstRate: nextGstRate
      };
    });
  };

  const switchPricingMode = (nextMode) => {
    setForm((prev) => {
      const count = Math.max(1, prev.selectedRooms.length);
      const nextRoomRates = { ...prev.roomRates };

      if (nextMode === 'per_room') {
        let basePerRoom = prev.perRoomRate;
        if (prev.pricingMode === 'custom_per_room') {
          const firstVal = prev.roomRates[prev.selectedRooms[0]];
          if (firstVal !== undefined && firstVal !== '') {
            basePerRoom = String(firstVal);
          } else {
            const sum = prev.selectedRooms.reduce((s, id) => s + (Number(prev.roomRates[id]) || 0), 0);
            basePerRoom = sum > 0 ? String(Math.round((sum / count) * 100) / 100) : '';
          }
        } else if (prev.pricingMode === 'combined') {
          const comb = Number(prev.ratePerNight) || 0;
          basePerRoom = comb > 0 ? String(Math.round((comb / count) * 100) / 100) : '';
        }
        return {
          ...prev,
          pricingMode: 'per_room',
          perRoomRate: basePerRoom,
          ratePerNight: basePerRoom !== '' ? String(Math.round((Number(basePerRoom) || 0) * count * 100) / 100) : ''
        };
      }

      if (nextMode === 'custom_per_room') {
        const fallbackEach = prev.pricingMode === 'per_room'
          ? prev.perRoomRate
          : prev.pricingMode === 'combined' && Number(prev.ratePerNight) > 0
            ? String(Math.round(((Number(prev.ratePerNight) || 0) / count) * 100) / 100)
            : '';
        prev.selectedRooms.forEach((id) => {
          if (prev.pricingMode === 'per_room' && prev.perRoomRate !== '') {
            nextRoomRates[id] = prev.perRoomRate;
          } else if (nextRoomRates[id] === undefined || nextRoomRates[id] === '') {
            const doc = availRooms.find((x) => x._id === id);
            nextRoomRates[id] = fallbackEach !== '' ? fallbackEach : (Number(doc?.price24h) > 0 ? String(doc.price24h) : '');
          }
        });
        const totalCustom = prev.selectedRooms.reduce((s, id) => s + (Number(nextRoomRates[id]) || 0), 0);
        return {
          ...prev,
          pricingMode: 'custom_per_room',
          roomRates: nextRoomRates,
          ratePerNight: totalCustom > 0 ? String(totalCustom) : ''
        };
      }

      // 'combined'
      let combined = prev.ratePerNight;
      if (prev.pricingMode === 'per_room') {
        const p = Number(prev.perRoomRate) || 0;
        combined = p > 0 ? String(Math.round(p * count * 100) / 100) : '';
      } else if (prev.pricingMode === 'custom_per_room') {
        const sum = prev.selectedRooms.reduce((s, id) => s + (Number(prev.roomRates[id]) || 0), 0);
        combined = sum > 0 ? String(Math.round(sum * 100) / 100) : '';
      }
      return {
        ...prev,
        pricingMode: 'combined',
        ratePerNight: combined
      };
    });
  };

  const applyFirstRoomRateToAll = () => {
    setForm((prev) => {
      if (prev.selectedRooms.length === 0) return prev;
      const firstRate = prev.roomRates[prev.selectedRooms[0]] ?? prev.perRoomRate ?? '';
      const updated = { ...prev.roomRates };
      prev.selectedRooms.forEach((id) => {
        updated[id] = String(firstRate);
      });
      return {
        ...prev,
        roomRates: updated,
        perRoomRate: String(firstRate),
        rateManuallyEdited: true
      };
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
    if (modalCalc.advExceedsTotal) {
      setErrorMsg(`Advance paid (₹${modalCalc.adv.toLocaleString('en-IN')}) cannot exceed Total Booking Amount (₹${modalCalc.grandTotal.toLocaleString('en-IN')}).`);
      return;
    }

    const isMulti = form.selectedRooms.length > 1;
    const effectivePricingMode = isMulti ? form.pricingMode : 'per_room';
    const roomRatesPayload = form.selectedRooms.map((rId) => {
      const doc = availRooms.find((x) => x._id === rId);
      let rRate = 0;
      if (!isMulti || effectivePricingMode === 'per_room') {
        rRate = Math.max(0, Number(form.perRoomRate) || 0);
      } else if (effectivePricingMode === 'custom_per_room') {
        rRate = Math.max(0, Number(form.roomRates[rId]) || 0);
      } else {
        rRate = Math.round(((Math.max(0, Number(form.ratePerNight) || 0)) / form.selectedRooms.length) * 100) / 100;
      }
      return {
        room: rId,
        roomNumber: doc?.roomNumber || '',
        roomType: doc?.roomType || '',
        ratePerNight: rRate
      };
    });

    setSaving(true);
    try {
      const payload = {
        room: form.selectedRooms[0],
        rooms: form.selectedRooms,
        isGroupBooking: isMulti,
        groupName: isMulti
          ? (form.groupName.trim() || `${(form.companyName || form.guestName).trim()}'s Group`)
          : '',
        groupType: isMulti ? form.groupType : '',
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
        pricingMode: effectivePricingMode,
        perRoomRate: effectivePricingMode === 'per_room' ? Math.max(0, Number(form.perRoomRate) || 0) : undefined,
        roomRates: roomRatesPayload,
        ratePerNight: modalCalc.perNightTotal,
        roomSubtotal: modalCalc.roomSub,
        extraCharges: Number(form.extraCharges) || 0,
        extraChargesNote: form.extraChargesNote.trim(),
        discount: Number(form.discount) || 0,
        gstType: form.gstType,
        gstRate: Number(form.gstRate) || 0,
        totalAmount: modalCalc.grandTotal,
        advancePaid: Math.max(0, Number(form.advancePaid) || 0),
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
          apiCache.invalidate('reservations');
          fetchReservations();
          if (viewMode === 'calendar') fetchCalendar();
        }
      } else {
        const res = await axios.post(`${API}/api/reservations`, payload);
        if (res.data?.success) {
          setShowModal(false);
          apiCache.invalidate('rooms');
          apiCache.invalidate('reservations');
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
        apiCache.invalidate('reservations');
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
      apiCache.invalidate('reservations');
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
    return Array.from({ length: calDaysCount }, (_, i) => addDays(calStart, i));
  }, [calStart, calDaysCount]);

  const calActiveRooms = useMemo(
    () => (calData.rooms || []).filter((r) => r.status === 'Active'),
    [calData.rooms]
  );

  const calRoomTypes = useMemo(() => {
    const s = new Set((calData.rooms || []).map((r) => r.roomType).filter(Boolean));
    return ['All', ...Array.from(s)];
  }, [calData.rooms]);

  const calFilteredRooms = useMemo(() => {
    const q = calSearch.trim().toLowerCase();
    return (calData.rooms || []).filter((r) => {
      if (calRoomTypeFilter !== 'All' && r.roomType !== calRoomTypeFilter) return false;
      if (q) {
        const hitRm = String(r.roomNumber || '').toLowerCase().includes(q) || String(r.roomType || '').toLowerCase().includes(q);
        if (!hitRm) return false;
      }
      return true;
    });
  }, [calData.rooms, calRoomTypeFilter, calSearch]);

  const isOpenStayStatus = useCallback(
    (status) => ['Active', 'Checkout Due', 'Overdue', 'Upcoming'].includes(status),
    []
  );

  const getCalStayBounds = useCallback(
    (s) => {
      const ciMs = new Date(s.checkInDate).getTime();
      const isOpen = isOpenStayStatus(s.status);
      const rawOutMs = s.actualCheckOutDate
        ? new Date(s.actualCheckOutDate).getTime()
        : new Date(s.expectedCheckOutDate).getTime();
      const todayEndMs = new Date().setHours(23, 59, 59, 999);
      // Open stays (including Overdue or same-day short stays) occupy the room through Today until checked out
      const effectiveOutMs = isOpen ? Math.max(rawOutMs, todayEndMs) : rawOutMs;
      const isOverdue = isOpen && ['Active', 'Checkout Due', 'Overdue'].includes(s.status) && rawOutMs < Date.now();
      return { ciMs, rawOutMs, effectiveOutMs, isOpen, isOverdue };
    },
    [isOpenStayStatus]
  );

  const calDailyOccupancy = useMemo(() => {
    const total = calActiveRooms.length;
    const statsByDay = new Map();
    let sumPct = 0;

    calendarDays.forEach((day) => {
      const cellStart = new Date(day);
      cellStart.setHours(12, 0, 0, 0);
      const cellEnd = addDays(cellStart, 1);
      cellEnd.setHours(11, 0, 0, 0);
      const cellStartMs = cellStart.getTime();
      const cellEndMs = cellEnd.getTime();

      let occ = 0;
      calActiveRooms.forEach((rm) => {
        const stayHit = (calData.stays || []).some((s) => {
          if ((s.room?._id || s.room) !== rm._id) return false;
          const { ciMs, effectiveOutMs } = getCalStayBounds(s);
          return ciMs < cellEndMs && effectiveOutMs > cellStartMs;
        });
        if (stayHit) {
          occ += 1;
          return;
        }
        const resHit = (calData.reservations || []).some((rv) => {
          if (rv.status === 'Checked-In') return false;
          const matchPrimary = (rv.room?._id || rv.room) === rm._id;
          const matchMulti = Array.isArray(rv.rooms) && rv.rooms.some((x) => (x?._id || x) === rm._id);
          if (!matchPrimary && !matchMulti) return false;
          return new Date(rv.checkInDate) < cellEnd && new Date(rv.checkOutDate) > cellStart;
        });
        if (resHit) occ += 1;
      });

      const pct = total > 0 ? Math.round((occ / total) * 100) : 0;
      sumPct += pct;
      statsByDay.set(day.toISOString(), { occ, total, pct });
    });

    const todayKey = calendarDays.find((d) => isSameDay(d, new Date()))?.toISOString();
    const todayStat = todayKey ? statsByDay.get(todayKey) : null;
    const avgPct = calendarDays.length > 0 ? Math.round(sumPct / calendarDays.length) : 0;
    const liveInHouseCount = (calData.stays || []).filter((s) => isOpenStayStatus(s.status)).length;
    return { statsByDay, todayStat, avgPct, totalActiveRooms: total, liveInHouseCount };
  }, [calendarDays, calActiveRooms, calData, getCalStayBounds, isOpenStayStatus]);

  return (
    <div className="space-y-5 pb-20">
      {/* ─── TOP HEADER ─── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-950 tracking-tight flex items-center gap-2.5">
            {viewMode === 'calendar' ? (
              <CalendarRange className="text-indigo-600" size={24} />
            ) : (
              <CalendarPlus className="text-indigo-600" size={24} />
            )}
            <span>
              {viewMode === 'calendar'
                ? (isHindi ? '3D रूम बुकिंग व ऑक्यूपेंसी कैलेंडर' : '3D Room Tape Chart & Live Occupancy Calendar')
                : (isHindi ? 'एडवांस रूम बुकिंग व रिज़र्वेशन' : 'Room Reservations & Advance Bookings')}
            </span>
          </h1>
          <p className="text-xs font-semibold text-slate-500 mt-0.5">
            {viewMode === 'calendar'
              ? (isHindi
                  ? 'हर कमरे की लाइव स्थिति, दैनिक ऑक्यूपेंसी % और किसी भी खाली तारीख पर क्लिक करके तुरंत चेक-इन या बुकिंग'
                  : 'Visual room availability matrix, daily occupancy % gauges & 1-click Walk-In Check-In or Reservation')
              : (isHindi
                  ? 'लाइव रूम उपलब्धता, डबल-बुकिंग सुरक्षा, एडवांस पेमेंट लेजर और PDF बुकिंग वाउचर'
                  : 'Live room availability, automatic double-booking lock, advance ledger & branded PDF confirmation vouchers')}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {/* View Mode Toggle: List vs 3D Tape Chart */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)]">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'list' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <LayoutList size={14} />
              <span>{isHindi ? 'सूची' : 'Bookings'}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'calendar' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <CalendarRange size={14} />
              <span>{isHindi ? '3D रूम कैलेंडर' : 'Room Calendar'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => openNewModal()}
            className="px-4 py-2.5 bg-gradient-to-b from-slate-800 to-slate-950 hover:from-slate-700 hover:to-slate-900 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-[0_4px_12px_rgba(15,23,42,0.22),inset_0_1px_0_rgba(255,255,255,0.18)] cursor-pointer active:scale-95 transition-all"
          >
            <Plus size={15} />
            <span>{isHindi ? 'नई बुकिंग' : 'New Booking'}</span>
          </button>
        </div>
      </div>

      {/* ─── KPI STRIP (LIST MODE) ─── */}
      {viewMode === 'list' && (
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
      )}

      {/* ═══════════════════════════════════════════════════════════════
          VIEW 1: 3D TACTILE OTA TAPE CHART & OCCUPANCY CALENDAR
      ═══════════════════════════════════════════════════════════════ */}
      {viewMode === 'calendar' && (
        <div className="space-y-4">
          {/* 4 Elevated 3D Occupancy Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-2xl bg-gradient-to-b from-white to-slate-50/70 border border-slate-200/90 shadow-[0_8px_20px_-8px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,1)]">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Today&apos;s Occupancy</p>
              <div className="flex items-end justify-between mt-1.5">
                <span className="text-2xl font-black text-slate-950">
                  {calDailyOccupancy.todayStat ? `${calDailyOccupancy.todayStat.pct}%` : '—'}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white text-[10px] font-black shadow-xs">
                  {calDailyOccupancy.todayStat ? `${calDailyOccupancy.todayStat.occ}/${calDailyOccupancy.todayStat.total}` : '0/0'} Rooms
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-200/80 rounded-full mt-2.5 overflow-hidden shadow-inner">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-indigo-600 transition-all duration-500"
                  style={{ width: `${calDailyOccupancy.todayStat?.pct || 0}%` }}
                />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-gradient-to-b from-white to-emerald-50/40 border border-emerald-200/70 shadow-[0_8px_20px_-8px_rgba(16,185,129,0.15),inset_0_1px_0_rgba(255,255,255,1)]">
              <p className="text-[10px] font-black uppercase tracking-widest text-emerald-700">Vacant / Free Today</p>
              <div className="flex items-end justify-between mt-1.5">
                <span className="text-2xl font-black text-emerald-700">
                  {calDailyOccupancy.todayStat
                    ? Math.max(0, calDailyOccupancy.todayStat.total - calDailyOccupancy.todayStat.occ)
                    : calDailyOccupancy.totalActiveRooms}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-black">
                  Ready for Check-In
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-semibold mt-2">Click any green tile to book or check-in</p>
            </div>

            <div className="p-4 rounded-2xl bg-gradient-to-b from-white to-indigo-50/40 border border-indigo-200/70 shadow-[0_8px_20px_-8px_rgba(79,70,229,0.15),inset_0_1px_0_rgba(255,255,255,1)]">
              <p className="text-[10px] font-black uppercase tracking-widest text-indigo-700">{calDaysCount}-Day Avg Occupancy</p>
              <div className="flex items-end justify-between mt-1.5">
                <span className="text-2xl font-black text-indigo-900">{calDailyOccupancy.avgPct}%</span>
                <span className="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-800 text-[10px] font-black">
                  Forecast Window
                </span>
              </div>
              <div className="w-full h-1.5 bg-indigo-100 rounded-full mt-2.5 overflow-hidden shadow-inner">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-indigo-600 transition-all duration-500"
                  style={{ width: `${calDailyOccupancy.avgPct}%` }}
                />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-gradient-to-b from-white to-slate-50/70 border border-slate-200/90 shadow-[0_8px_20px_-8px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,1)]">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Active Room Inventory</p>
              <div className="flex items-end justify-between mt-1.5">
                <span className="text-2xl font-black text-slate-950">{calDailyOccupancy.totalActiveRooms}</span>
                <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-black">
                  {calDailyOccupancy.liveInHouseCount} In-House
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-semibold mt-2">{calData.reservations?.length || 0} booking(s) in range</p>
            </div>
          </div>

          {/* Main 3D Elevated Tape Chart Container */}
          <div className="bg-white rounded-3xl border border-slate-200/90 shadow-[0_16px_45px_-15px_rgba(15,23,42,0.16)] overflow-hidden">
            {/* Toolbar */}
            <div className="p-4 sm:p-5 bg-gradient-to-b from-slate-50/80 to-white border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Visual Legend */}
              <div className="flex items-center gap-3 text-[11px] font-bold text-slate-600 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-800 shadow-2xs">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs" /> Available
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-900 text-white shadow-sm">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" /> In-House Stay
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-rose-700 text-white shadow-sm">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-300" /> Overdue Stay
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-600 text-white shadow-sm">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-200" /> Confirmed Booking
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-500 text-white shadow-sm">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-100" /> Tentative Hold
                </span>
              </div>

              {/* Navigation + Room Filter Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={calSearch}
                  onChange={(e) => setCalSearch(e.target.value)}
                  placeholder="Room #..."
                  className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold w-28 sm:w-36 outline-none focus:border-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)]"
                />
                <select
                  value={calRoomTypeFilter}
                  onChange={(e) => setCalRoomTypeFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none shadow-2xs"
                >
                  {calRoomTypes.map((rt) => (
                    <option key={rt} value={rt}>{rt === 'All' ? 'All Room Types' : rt}</option>
                  ))}
                </select>

                <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)]">
                  {[7, 14, 30].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setCalDaysCount(d)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer transition-all ${
                        calDaysCount === d ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      {d}D
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCalStart((d) => addDays(d, -7))}
                    className="p-2 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-slate-700 shadow-2xs cursor-pointer active:scale-95"
                    title="Previous 7 days"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalStart(startOfDay(new Date()))}
                    className="px-3 py-1.5 bg-gradient-to-b from-slate-800 to-slate-950 text-white rounded-xl text-xs font-black shadow-sm cursor-pointer active:scale-95"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalStart((d) => addDays(d, 7))}
                    className="p-2 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-slate-700 shadow-2xs cursor-pointer active:scale-95"
                    title="Next 7 days"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>
            </div>

            {/* 3D Tape Chart Grid */}
            <div className="overflow-x-auto bg-slate-50/40">
              {calLoading ? (
                <div className="p-14 text-center text-xs font-bold text-slate-400">
                  <RefreshCw size={22} className="mx-auto animate-spin text-indigo-500 mb-2" />
                  Loading {calDaysCount}-day 3D Tape Chart...
                </div>
              ) : (
                <table className="w-full border-collapse text-xs min-w-[960px]">
                  <thead>
                    <tr className="bg-gradient-to-b from-slate-100 to-slate-50 border-b border-slate-200">
                      <th className="sticky left-0 z-20 bg-slate-100 text-left py-3 px-4 font-black text-slate-800 border-r border-slate-200 w-48 shadow-[6px_0_14px_-8px_rgba(15,23,42,0.14)]">
                        Room &amp; Rate
                      </th>
                      {calendarDays.map((day) => {
                        const isTodayCol = isSameDay(day, new Date());
                        const dayStat = calDailyOccupancy.statsByDay.get(day.toISOString()) || { occ: 0, total: 0, pct: 0 };
                        const barColor =
                          dayStat.pct >= 85 ? 'bg-rose-500' : dayStat.pct >= 50 ? 'bg-amber-500' : 'bg-emerald-500';
                        return (
                          <th
                            key={day.toISOString()}
                            className={`py-2.5 px-1.5 text-center border-r border-slate-200/70 min-w-[74px] relative ${
                              isTodayCol ? 'bg-gradient-to-b from-indigo-100/90 to-indigo-50/80 text-indigo-950' : 'text-slate-600'
                            }`}
                          >
                            {isTodayCol && (
                              <span className="inline-block px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[8px] font-black uppercase tracking-wider mb-0.5 shadow-xs">
                                TODAY
                              </span>
                            )}
                            <div className="text-[9.5px] font-bold uppercase opacity-75">{format(day, 'EEE')}</div>
                            <div className="text-xs font-black">{format(day, 'dd MMM')}</div>
                            <div className="mt-1.5 px-1">
                              <div className="flex items-center justify-between text-[9px] font-black text-slate-600 mb-0.5">
                                <span>{dayStat.pct}%</span>
                                <span className="text-slate-400">{dayStat.occ}/{dayStat.total}</span>
                              </div>
                              <div className="w-full h-1.5 bg-white border border-slate-200/80 rounded-full overflow-hidden shadow-inner">
                                <div className={`h-full rounded-full ${barColor}`} style={{ width: `${dayStat.pct}%` }} />
                              </div>
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70">
                    {calFilteredRooms.map((rm) => {
                      // Build continuous merged multi-day Gantt segments for this room row
                      const rawCells = calendarDays.map((day) => {
                        if (rm.status !== 'Active') {
                          return { type: 'maint', day, key: `maint_${day.toISOString()}` };
                        }
                        const cellStart = new Date(day);
                        cellStart.setHours(12, 0, 0, 0);
                        const cellEnd = addDays(cellStart, 1);
                        cellEnd.setHours(11, 0, 0, 0);
                        const cellStartMs = cellStart.getTime();
                        const cellEndMs = cellEnd.getTime();

                        const roomStays = (calData.stays || []).filter((s) => (s.room?._id || s.room) === rm._id);
                        // Prioritize currently open stays (Active / Overdue / Due) over historical Checked Out records
                        const stayHit =
                          roomStays.find((s) => {
                            if (!isOpenStayStatus(s.status)) return false;
                            const { ciMs, effectiveOutMs } = getCalStayBounds(s);
                            return ciMs < cellEndMs && effectiveOutMs > cellStartMs;
                          }) ||
                          roomStays.find((s) => {
                            if (isOpenStayStatus(s.status)) return false;
                            const { ciMs, effectiveOutMs } = getCalStayBounds(s);
                            return ciMs < cellEndMs && effectiveOutMs > cellStartMs;
                          });
                        if (stayHit) {
                          const { isOverdue, isOpen } = getCalStayBounds(stayHit);
                          return { type: 'stay', stay: stayHit, isOverdue, isOpen, day, key: `stay_${stayHit._id}` };
                        }

                        const resHit = calData.reservations.find((rv) => {
                          if (rv.status === 'Checked-In') return false;
                          const matchPrimary = (rv.room?._id || rv.room) === rm._id;
                          const matchMulti = Array.isArray(rv.rooms) && rv.rooms.some((x) => (x?._id || x) === rm._id);
                          if (!matchPrimary && !matchMulti) return false;
                          return new Date(rv.checkInDate) < cellEnd && new Date(rv.checkOutDate) > cellStart;
                        });
                        if (resHit) {
                          return { type: 'res', res: resHit, day, key: `res_${resHit._id}` };
                        }

                        return { type: 'free', day, key: `free_${day.toISOString()}` };
                      });

                      const segments = [];
                      let i = 0;
                      while (i < rawCells.length) {
                        const cur = rawCells[i];
                        let span = 1;
                        if (cur.type === 'stay' || cur.type === 'res') {
                          while (i + span < rawCells.length && rawCells[i + span].key === cur.key) {
                            span += 1;
                          }
                        }
                        segments.push({ ...cur, span });
                        i += span;
                      }

                      const todayIdx = calendarDays.findIndex((d) => isSameDay(d, new Date()));
                      const todayCell = todayIdx >= 0 ? rawCells[todayIdx] : null;
                      const dotCls =
                        rm.status !== 'Active'
                          ? 'bg-slate-400'
                          : todayCell?.type === 'stay' && todayCell?.isOverdue
                          ? 'bg-rose-600 animate-pulse'
                          : todayCell?.type === 'stay' && todayCell?.isOpen
                          ? 'bg-slate-900'
                          : todayCell?.type === 'res'
                          ? 'bg-indigo-600'
                          : 'bg-emerald-500';
                      const rateLabel =
                        Number(rm.price24h) > 0
                          ? `₹${rm.price24h}`
                          : Number(rm.price12h) > 0
                          ? `₹${rm.price12h}/12h`
                          : 'Flexible';

                      return (
                        <tr key={rm._id} className="group/row hover:bg-indigo-50/20 transition-colors">
                          {/* Sticky 3D Room Tile */}
                          <td className="sticky left-0 z-10 bg-white group-hover/row:bg-slate-50 py-2.5 px-4 border-r border-slate-200 shadow-[6px_0_14px_-8px_rgba(15,23,42,0.12)]">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className={`w-2 h-2 rounded-full shrink-0 ${dotCls}`} />
                                <span className="font-black text-slate-950 text-xs">Room {rm.roomNumber}</span>
                              </div>
                              <span className="px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[10px] font-black text-slate-700 shadow-2xs shrink-0">
                                {rateLabel}
                              </span>
                            </div>
                            <div className="text-[10px] font-semibold text-slate-400 truncate mt-0.5 pl-4">
                              {rm.roomType || 'Standard'} {rm.floor ? `• ${rm.floor}` : ''}
                            </div>
                          </td>

                          {/* Continuous 3D Span Cells */}
                          {segments.map((seg) => {
                            if (seg.type === 'maint') {
                              return (
                                <td key={seg.key} colSpan={seg.span} className="p-1.5 border-r border-slate-100 bg-slate-100/80 text-center">
                                  <span className="text-[9px] font-bold text-slate-400">Maint.</span>
                                </td>
                              );
                            }

                            if (seg.type === 'stay') {
                              const st = seg.stay;
                              const dueAmt = Math.max(0, (Number(st.totalAmount) || 0) - (Number(st.paidAmount) || 0));
                              const guestFirst = st.guest?.fullName || 'In-House Guest';
                              const isCheckedOut = !seg.isOpen;
                              const isOverdue = Boolean(seg.isOverdue);
                              const barClass = isCheckedOut
                                ? 'bg-slate-200/90 hover:bg-slate-300 text-slate-800 border border-slate-300 shadow-2xs'
                                : isOverdue
                                ? 'bg-gradient-to-b from-rose-700 to-rose-950 hover:from-rose-600 hover:to-rose-900 text-white shadow-[0_5px_12px_-3px_rgba(190,18,60,0.45),inset_0_1px_0_rgba(255,255,255,0.22)] hover:-translate-y-0.5'
                                : 'bg-gradient-to-b from-slate-800 to-slate-950 hover:from-slate-700 hover:to-slate-900 text-white shadow-[0_5px_12px_-3px_rgba(15,23,42,0.4),inset_0_1px_0_rgba(255,255,255,0.2)] hover:-translate-y-0.5 hover:shadow-[0_8px_18px_-4px_rgba(15,23,42,0.45)]';
                              const tagText = isCheckedOut ? 'OUT' : isOverdue ? 'OVERDUE' : `${seg.span}N`;
                              return (
                                <td key={seg.key} colSpan={seg.span} className="p-1.5 border-r border-slate-100">
                                  <button
                                    type="button"
                                    onClick={() => setCalSelectedStay({ stay: st, room: rm, isOverdue })}
                                    title={`${isOverdue ? 'OVERDUE' : isCheckedOut ? 'Checked Out' : 'In-House'}: ${guestFirst} • Click to Manage / Check-Out`}
                                    className={`w-full py-2 px-2.5 rounded-xl text-[10.5px] font-black flex items-center justify-between gap-1.5 transition-all cursor-pointer ${barClass}`}
                                  >
                                    <span className="flex items-center gap-1.5 truncate">
                                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isCheckedOut ? 'bg-slate-500' : isOverdue ? 'bg-amber-300 animate-pulse' : dueAmt > 0 ? 'bg-amber-400' : 'bg-emerald-400'}`} />
                                      <span className="truncate">{guestFirst}</span>
                                    </span>
                                    <span className={`text-[8.5px] px-1.5 py-0.2 rounded shrink-0 ${isCheckedOut ? 'bg-white/70 text-slate-700' : isOverdue ? 'bg-amber-400 text-slate-950 font-black' : 'bg-white/15 text-slate-200'}`}>
                                      {tagText}
                                    </span>
                                  </button>
                                </td>
                              );
                            }

                            if (seg.type === 'res') {
                              const rv = seg.res;
                              const isTent = rv.status === 'Tentative';
                              return (
                                <td key={seg.key} colSpan={seg.span} className="p-1.5 border-r border-slate-100">
                                  <button
                                    type="button"
                                    onClick={() => setVoucherModalRes(rv)}
                                    title={`${rv.reservationNumber} • ${rv.guestName} (${rv.status}) • Click for Check-In / Voucher`}
                                    className={`w-full py-2 px-2.5 rounded-xl text-white text-[10.5px] font-black flex items-center justify-between gap-1.5 transition-all cursor-pointer hover:-translate-y-0.5 ${
                                      isTent
                                        ? 'bg-gradient-to-b from-amber-400 to-amber-600 hover:from-amber-400 hover:to-amber-500 shadow-[0_5px_12px_-3px_rgba(245,158,11,0.42),inset_0_1px_0_rgba(255,255,255,0.35)]'
                                        : 'bg-gradient-to-b from-indigo-500 to-indigo-700 hover:from-indigo-400 hover:to-indigo-600 shadow-[0_5px_12px_-3px_rgba(79,70,229,0.42),inset_0_1px_0_rgba(255,255,255,0.28)]'
                                    }`}
                                  >
                                    <span className="truncate">{rv.guestName || 'Reserved'}</span>
                                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-white/20 text-white shrink-0">
                                      {seg.span}N
                                    </span>
                                  </button>
                                </td>
                              );
                            }

                            const isTodayCell = isSameDay(seg.day, new Date());
                            return (
                              <td
                                key={seg.key}
                                colSpan={1}
                                className={`p-1.5 border-r border-slate-100 ${isTodayCell ? 'bg-indigo-50/35' : ''}`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isTodayCell) setCalActionCell({ room: rm, day: seg.day });
                                    else openNewModal(rm._id, seg.day);
                                  }}
                                  title={
                                    isTodayCell
                                      ? `Room ${rm.roomNumber} Free Today — Click for Check-In or Reserve`
                                      : `Reserve Room ${rm.roomNumber} on ${format(seg.day, 'dd MMM yyyy')}`
                                  }
                                  className="w-full py-2 rounded-xl bg-gradient-to-b from-white to-slate-50 border border-slate-200/80 shadow-[inset_0_1px_2px_rgba(15,23,42,0.03),0_1px_2px_rgba(15,23,42,0.04)] hover:from-emerald-500 hover:to-emerald-600 hover:text-white hover:border-emerald-600 hover:-translate-y-0.5 hover:shadow-[0_6px_14px_-3px_rgba(16,185,129,0.45)] text-emerald-700/75 text-[10px] font-black text-center transition-all cursor-pointer"
                                >
                                  + Free
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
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
                            {(r.isGroupBooking || roomDocs.length > 1) && (
                              <span className="px-2 py-0.5 rounded-md text-[9.5px] font-black uppercase tracking-wider bg-purple-50 text-purple-800 border border-purple-200 inline-flex items-center gap-1">
                                <Users size={10} />
                                {r.groupType ? `Group • ${r.groupType}` : 'Group Booking'}
                              </span>
                            )}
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
                              <span
                                className={`text-[10.5px] font-bold px-2 py-0.5 rounded-md ${
                                  r.bookingSource === 'Direct Website'
                                    ? 'text-amber-900 bg-amber-50 border border-amber-200'
                                    : 'text-indigo-700 bg-indigo-50'
                                }`}
                              >
                                {r.bookingSource === 'Direct Website' ? '🌐 Direct Website' : r.bookingSource}
                              </span>
                            )}
                            {r.onlinePayment?.paymentStatus?.toLowerCase() === 'paid' && r.onlinePayment?.paymentId && (
                              <span className="text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                                Razorpay Paid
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
                            {r.groupName && (
                              <>
                                <span className="text-slate-300">•</span>
                                <span className="text-purple-800 inline-flex items-center gap-1">
                                  {r.groupName}
                                </span>
                              </>
                            )}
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
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80 shrink-0">
              <div>
                <h2 className="text-base sm:text-lg font-black text-slate-950 flex items-center gap-2">
                  <BedDouble size={19} className="text-indigo-600" />
                  <span>{editingRes ? `Edit Reservation #${editingRes.reservationNumber}` : 'New Room Reservation'}</span>
                  {form.selectedRooms.length > 1 && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-800 border border-purple-200 uppercase tracking-wider">
                      Group • {form.selectedRooms.length} Rooms
                    </span>
                  )}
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

            <form onSubmit={handleSaveReservation} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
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

                {/* STEP 2: LIVE VISUAL ROOM PICKER & GROUP BOOKING DETAILS */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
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
                          const rmHostelId = String(rm?.hostel?._id || rm?.hostel || '');
                          const wrongProperty = Boolean(
                            !isSelected && selectedModalHostelId && rmHostelId && rmHostelId !== selectedModalHostelId
                          );
                          const canClick = (rm.isAvailable && !wrongProperty) || isSelected;
                          return (
                            <button
                              key={rm._id}
                              type="button"
                              disabled={!canClick}
                              onClick={() => toggleSelectRoom(rm)}
                              title={
                                wrongProperty
                                  ? 'Belongs to a different property'
                                  : rm.conflictDetail || `Room ${rm.roomNumber} (${rm.roomType})`
                              }
                              className={`text-left p-2.5 rounded-2xl border transition-all ${
                                isSelected
                                  ? 'bg-indigo-950 text-white border-indigo-950 shadow-sm cursor-pointer'
                                  : wrongProperty
                                    ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed opacity-60'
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
                                      : wrongProperty
                                        ? 'bg-slate-200 text-slate-600'
                                        : rm.isAvailable
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : 'bg-rose-100 text-rose-800'
                                  }`}
                                >
                                  {isSelected ? '✓ Picked' : wrongProperty ? 'Other Prop' : rm.isAvailable ? 'Free' : 'Locked'}
                                </span>
                              </div>
                              <div className={`text-[10px] font-bold truncate mt-0.5 ${isSelected ? 'text-indigo-200' : 'text-slate-500'}`}>
                                {rm.roomType} • {Number(rm.price24h) > 0 ? `₹${rm.price24h}` : 'Flexible ₹'}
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

                  {/* AUTO GROUP BOOKING PANEL WHEN 2+ ROOMS ARE SELECTED */}
                  {form.selectedRooms.length > 1 && (
                    <div className="p-3.5 bg-purple-50/70 border border-purple-200 rounded-2xl space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-purple-700 text-white text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1">
                            <Users size={11} /> Group Reservation ({form.selectedRooms.length} Rooms)
                          </span>
                          <span className="text-[11px] font-bold text-purple-900">
                            Will check in together as a linked Group Stay (Master Folio)
                          </span>
                        </div>
                        <div className="flex items-center gap-1 bg-white p-0.5 rounded-xl border border-purple-200">
                          {GROUP_TYPES.map((gt) => (
                            <button
                              key={gt}
                              type="button"
                              onClick={() => setForm((prev) => ({ ...prev, groupType: gt }))}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer transition-all ${
                                form.groupType === gt
                                  ? 'bg-purple-700 text-white shadow-2xs'
                                  : 'text-purple-800 hover:bg-purple-50'
                              }`}
                            >
                              {gt}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                        <div>
                          <label className="block text-[10px] font-black uppercase text-purple-900 mb-1">
                            Group / Party Reference Name
                          </label>
                          <input
                            type="text"
                            placeholder={form.guestName ? `${form.guestName}'s Group (auto)` : 'e.g. Sharma Family, TCS Team'}
                            value={form.groupName}
                            onChange={(e) => setForm({ ...form, groupName: e.target.value })}
                            className="w-full px-3 py-1.5 bg-white border border-purple-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-purple-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black uppercase text-purple-900 mb-1">
                            Picked Rooms ({form.selectedRooms.length})
                          </label>
                          <div className="flex flex-wrap gap-1.5">
                            {form.selectedRooms.map((rId) => {
                              const rDoc = availRooms.find((x) => x._id === rId);
                              return (
                                <span
                                  key={rId}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-purple-200 text-[11px] font-black text-purple-950"
                                >
                                  Room {rDoc?.roomNumber || '—'}
                                  <button
                                    type="button"
                                    onClick={() => rDoc && toggleSelectRoom(rDoc)}
                                    className="text-purple-400 hover:text-rose-600 ml-0.5 cursor-pointer font-black leading-none"
                                    title="Remove room"
                                  >
                                    ×
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      </div>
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

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Mobile Number *</label>
                    <input
                      type="tel"
                      required
                      placeholder="10-digit mobile"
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
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Guest City</label>
                    <input
                      type="text"
                      placeholder="City (optional)"
                      value={form.guestCity}
                      onChange={(e) => setForm({ ...form, guestCity: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Guest Email</label>
                    <input
                      type="email"
                      placeholder="Email (optional)"
                      value={form.guestEmail}
                      onChange={(e) => setForm({ ...form, guestEmail: e.target.value })}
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
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mt-2.5 p-3 bg-slate-50 rounded-2xl border border-slate-200/80">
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
                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">OTA / Booking Ref #</label>
                        <input
                          type="text"
                          placeholder="e.g. MMT-98231"
                          value={form.externalBookingRef}
                          onChange={(e) => setForm({ ...form, externalBookingRef: e.target.value })}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Expected Arrival (ETA)</label>
                        <input
                          type="text"
                          placeholder="e.g. 2:00 PM"
                          value={form.expectedArrivalTime}
                          onChange={(e) => setForm({ ...form, expectedArrivalTime: e.target.value })}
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
              <div className="p-4 bg-indigo-50/40 border border-indigo-200/70 rounded-2xl space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-indigo-950">
                    4. Room Tariff, GST &amp; Advance Payment
                  </span>

                  {/* MULTI-ROOM PRICING MODE SWITCHER */}
                  {form.selectedRooms.length > 1 && (
                    <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-indigo-200 shadow-2xs">
                      {[
                        { id: 'per_room', label: 'Same Rate / Room' },
                        { id: 'custom_per_room', label: 'Custom Per Room' },
                        { id: 'combined', label: 'Combined Total' }
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => switchPricingMode(mode.id)}
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black cursor-pointer transition-all ${
                            form.pricingMode === mode.id
                              ? 'bg-indigo-950 text-white shadow-2xs'
                              : 'text-slate-600 hover:text-indigo-950 hover:bg-indigo-50'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* RATE INPUTS BASED ON SINGLE VS MULTI-ROOM MODE */}
                {form.selectedRooms.length <= 1 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                        Rate / Night (₹) *
                      </label>
                      <input
                        type="number"
                        min="0"
                        required
                        placeholder="e.g. 1500"
                        value={form.perRoomRate}
                        onChange={(e) => {
                          const val = e.target.value;
                          const onlyId = form.selectedRooms[0];
                          setForm((prev) => ({
                            ...prev,
                            perRoomRate: val,
                            ratePerNight: val,
                            roomRates: onlyId ? { ...prev.roomRates, [onlyId]: val } : prev.roomRates,
                            rateManuallyEdited: true
                          }));
                        }}
                        className="w-full px-3 py-2 bg-white border border-indigo-300 rounded-xl text-xs font-black text-slate-900 focus:outline-none focus:border-indigo-600"
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-center justify-between px-3 py-2 bg-white/80 rounded-xl border border-indigo-100 text-xs font-bold text-slate-600">
                      <span>1 Room × {modalCalc.nights} Night{modalCalc.nights > 1 ? 's' : ''}</span>
                      <span className="font-black text-indigo-950">Room Subtotal: ₹{modalCalc.roomSub.toLocaleString('en-IN')}</span>
                    </div>
                  </div>
                ) : form.pricingMode === 'per_room' ? (
                  <div className="p-3 bg-white rounded-xl border border-indigo-200 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                      <div>
                        <label className="block text-[10px] font-black uppercase text-indigo-900 mb-1">
                          Rate Per Room / Night (₹) *
                        </label>
                        <input
                          type="number"
                          min="0"
                          required
                          placeholder="e.g. 1500"
                          value={form.perRoomRate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setForm((prev) => {
                              const nextRates = { ...prev.roomRates };
                              prev.selectedRooms.forEach((id) => { nextRates[id] = val; });
                              const comb = val !== '' ? String(Math.round((Number(val) || 0) * prev.selectedRooms.length * 100) / 100) : '';
                              return {
                                ...prev,
                                perRoomRate: val,
                                roomRates: nextRates,
                                ratePerNight: comb,
                                rateManuallyEdited: true
                              };
                            });
                          }}
                          className="w-full px-3 py-2 bg-indigo-50/40 border border-indigo-300 rounded-xl text-xs font-black text-slate-900 focus:outline-none focus:border-indigo-600"
                        />
                      </div>
                      <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 bg-indigo-50/60 rounded-xl border border-indigo-100 text-xs">
                        <div className="font-bold text-slate-700">
                          <span className="font-black text-indigo-950">₹{(Number(form.perRoomRate) || 0).toLocaleString('en-IN')}</span>
                          {' '}× {form.selectedRooms.length} Rooms ={' '}
                          <span className="font-black text-indigo-700">₹{modalCalc.perNightTotal.toLocaleString('en-IN')} / night</span>
                        </div>
                        <div className="font-black text-slate-950">
                          {modalCalc.nights}N Total: ₹{modalCalc.roomSub.toLocaleString('en-IN')}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10.5px] font-bold text-slate-500">
                      {form.selectedRooms.map((rId) => {
                        const rDoc = availRooms.find((x) => x._id === rId);
                        return (
                          <span key={rId} className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                            Room {rDoc?.roomNumber || '—'}: ₹{(Number(form.perRoomRate) || 0).toLocaleString('en-IN')}/N
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ) : form.pricingMode === 'custom_per_room' ? (
                  <div className="p-3 bg-white rounded-xl border border-indigo-200 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10.5px] font-black uppercase text-indigo-900">
                        Enter Individual Rate / Night Per Room
                      </span>
                      <button
                        type="button"
                        onClick={applyFirstRoomRateToAll}
                        className="text-[10.5px] font-black text-indigo-700 hover:text-indigo-950 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg border border-indigo-200 cursor-pointer"
                      >
                        Copy 1st Room Rate to All
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                      {form.selectedRooms.map((rId) => {
                        const rDoc = availRooms.find((x) => x._id === rId);
                        return (
                          <div key={rId} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs font-black text-slate-900">Room {rDoc?.roomNumber || '—'}</span>
                              <span className="text-[10px] font-bold text-slate-500 truncate max-w-[110px]">{rDoc?.roomType || 'Standard'}</span>
                            </div>
                            <div className="relative">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">₹</span>
                              <input
                                type="number"
                                min="0"
                                required
                                placeholder="Rate / night"
                                value={form.roomRates[rId] ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setForm((prev) => ({
                                    ...prev,
                                    roomRates: { ...prev.roomRates, [rId]: val },
                                    rateManuallyEdited: true
                                  }));
                                }}
                                className="w-full pl-6 pr-12 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-black text-slate-900 focus:outline-none focus:border-indigo-600"
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">/ night</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center justify-between text-xs font-bold text-slate-600 pt-1 border-t border-slate-100">
                      <span>Combined Per-Night Rate ({form.selectedRooms.length} Rooms): <strong className="text-indigo-700">₹{modalCalc.perNightTotal.toLocaleString('en-IN')} / night</strong></span>
                      <span className="font-black text-slate-950">{modalCalc.nights}N Room Subtotal: ₹{modalCalc.roomSub.toLocaleString('en-IN')}</span>
                    </div>
                  </div>
                ) : (
                  <div className="p-3 bg-white rounded-xl border border-indigo-200 grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-indigo-900 mb-1">
                        Combined Rate / Night (All {form.selectedRooms.length} Rooms) *
                      </label>
                      <input
                        type="number"
                        min="0"
                        required
                        placeholder="e.g. 3000"
                        value={form.ratePerNight}
                        onChange={(e) => setForm({ ...form, ratePerNight: e.target.value, rateManuallyEdited: true })}
                        className="w-full px-3 py-2 bg-indigo-50/40 border border-indigo-300 rounded-xl text-xs font-black text-slate-900 focus:outline-none focus:border-indigo-600"
                      />
                    </div>
                    <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 bg-indigo-50/60 rounded-xl border border-indigo-100 text-xs font-bold text-slate-700">
                      <span>Avg ≈ ₹{Math.round(modalCalc.perNightTotal / form.selectedRooms.length).toLocaleString('en-IN')} / room / night</span>
                      <span className="font-black text-slate-950">{modalCalc.nights}N Total: ₹{modalCalc.roomSub.toLocaleString('en-IN')}</span>
                    </div>
                  </div>
                )}

                {/* EXTRAS, DISCOUNT & GST */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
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
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Add-on Note</label>
                    <input
                      type="text"
                      placeholder="e.g. Extra mattress"
                      value={form.extraChargesNote}
                      onChange={(e) => setForm({ ...form, extraChargesNote: e.target.value })}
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
                      onChange={(e) => setForm({ ...form, gstType: e.target.value, gstManuallyEdited: true })}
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
                        onChange={(e) => setForm({ ...form, gstRate: Number(e.target.value), gstManuallyEdited: true })}
                        className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                      >
                        <option value={5}>5% GST</option>
                        <option value={12}>12% GST</option>
                        <option value={18}>18% GST</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                      {editingRes ? 'Advance Paid (₹) — Editable' : 'Advance Received Now (₹)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={form.advancePaid}
                      onChange={(e) => setForm({ ...form, advancePaid: e.target.value })}
                      className={`w-full px-3 py-2 bg-white border rounded-xl text-xs font-black ${
                        modalCalc.advExceedsTotal
                          ? 'border-rose-500 text-rose-700'
                          : 'border-emerald-300 text-emerald-800'
                      }`}
                    />
                    {modalCalc.advExceedsTotal ? (
                      <p className="text-[10px] font-bold text-rose-600 mt-1">Advance cannot exceed total bill.</p>
                    ) : editingRes ? (
                      <p className="text-[10px] font-semibold text-slate-500 mt-1">
                        Can be increased or reduced to correct any entry mistake.
                      </p>
                    ) : null}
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
              </div>
              </div>

              {/* STICKY FOOTER: LIVE FINANCIAL SUMMARY + ACTIONS */}
              <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 shrink-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className="font-bold text-slate-600">
                    Rooms ({modalCalc.roomCount} × {modalCalc.nights}N): <strong className="text-slate-900">₹{modalCalc.roomSub.toLocaleString('en-IN')}</strong>
                  </span>
                  {modalCalc.extra > 0 && (
                    <span className="font-bold text-slate-600">+Extra: <strong className="text-slate-900">₹{modalCalc.extra.toLocaleString('en-IN')}</strong></span>
                  )}
                  {modalCalc.disc > 0 && (
                    <span className="font-bold text-emerald-700">Disc: -₹{modalCalc.disc.toLocaleString('en-IN')}</span>
                  )}
                  {modalCalc.tax > 0 && (
                    <span className="font-bold text-slate-600">GST: <strong className="text-slate-900">₹{modalCalc.tax.toLocaleString('en-IN')}</strong></span>
                  )}
                  <span className="font-black text-slate-950 text-sm">Total: ₹{modalCalc.grandTotal.toLocaleString('en-IN')}</span>
                  <span className="font-black text-emerald-700">Adv: ₹{modalCalc.adv.toLocaleString('en-IN')}</span>
                  <span className="font-black text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-lg border border-rose-200">
                    Due at Check-In: ₹{modalCalc.balance.toLocaleString('en-IN')}
                  </span>
                </div>

                <div className="flex items-center justify-end gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving || modalCalc.advExceedsTotal}
                    className="px-5 py-2.5 bg-slate-950 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-sm"
                  >
                    <ShieldCheck size={15} />
                    <span>{saving ? 'Saving...' : editingRes ? 'Update Reservation' : 'Confirm & Generate Voucher'}</span>
                  </button>
                </div>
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

      {/* Calendar Empty Today Cell Action Picker (Check-In vs Reserve) */}
      {calActionCell && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setCalActionCell(null)}>
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
                  Room {calActionCell.room.roomNumber} • Available Today
                </span>
                <h3 className="text-base font-black text-slate-950 mt-1.5">
                  Choose Quick Action
                </h3>
                <p className="text-xs text-slate-500">
                  {calActionCell.room.roomType} • ₹{calActionCell.room.price24h || 0}/night
                </p>
              </div>
              <button onClick={() => setCalActionCell(null)} className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const rmId = calActionCell.room._id;
                  setCalActionCell(null);
                  navigate(`/checkin?roomId=${rmId}`);
                }}
                className="w-full py-3 px-4 bg-slate-950 hover:bg-slate-800 text-white rounded-2xl text-xs font-black flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2"><LogIn size={15} className="text-emerald-400" /> Direct Walk-In Check-In Now</span>
                <span>→</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const { room, day } = calActionCell;
                  setCalActionCell(null);
                  openNewModal(room._id, day);
                }}
                className="w-full py-3 px-4 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-2xl text-xs font-black flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2"><CalendarPlus size={15} className="text-indigo-600" /> Create Advance Reservation</span>
                <span>→</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mews / Cloudbeds Style Direct Slide-Over Folio & Stay Management Drawer */}
      {calSelectedStay && (
        <Suspense fallback={null}>
          <StayManageModal
            variant="drawer"
            stay={{
              ...calSelectedStay.stay,
              room:
                typeof calSelectedStay.stay?.room === 'object' && calSelectedStay.stay?.room !== null
                  ? calSelectedStay.stay.room
                  : calSelectedStay.room
            }}
            onClose={() => {
              setCalSelectedStay(null);
              fetchCalendar();
            }}
            onChanged={() => {
              fetchCalendar();
              fetchReservations();
            }}
            onCheckout={(freshStay) => {
              setCalSelectedStay(null);
              setCalCheckoutStay(freshStay);
            }}
          />
        </Suspense>
      )}

      {/* Direct Checkout Modal right inside Room Calendar */}
      {calCheckoutStay && (
        <Suspense fallback={null}>
          <CheckoutModal
            stay={calCheckoutStay}
            onClose={() => setCalCheckoutStay(null)}
            onSuccess={(completedStay, stayPayments) => {
              setCalCheckoutStay(null);
              setCalSelectedStay(null);
              apiCache.invalidate('stays');
              apiCache.invalidate('rooms');
              apiCache.invalidate('dashboard');
              fetchCalendar();
              fetchReservations();
              setCalCheckoutToast({
                stay: completedStay,
                payments: stayPayments || []
              });
              setTimeout(() => setCalCheckoutToast(null), 15000);
            }}
          />
        </Suspense>
      )}

      {/* Instant Checkout Completed Toast inside Calendar */}
      {calCheckoutToast && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-[9999] bg-slate-900 text-white p-4 sm:p-5 rounded-2xl shadow-2xl border border-slate-700 max-w-sm sm:max-w-md w-[92%] sm:w-auto animate-in slide-in-from-bottom-5 duration-300">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 size={22} />
              </div>
              <div>
                <h4 className="font-black text-sm text-white">
                  Room {calCheckoutToast.stay?.room?.roomNumber} Checked Out!
                </h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  {calCheckoutToast.stay?.guest?.fullName} &bull; ₹{calCheckoutToast.stay?.totalAmount} settled
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCalCheckoutToast(null)}
              className="text-slate-400 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
          <div className="flex items-center gap-2 mt-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => printInvoice(calCheckoutToast.stay, calCheckoutToast.payments)}
              className="flex-1 py-2 px-3 bg-white hover:bg-slate-100 text-slate-900 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-xs"
            >
              <Printer size={13} /> Print Bill
            </button>
            {calCheckoutToast.stay?.guest?.mobileNumber && (
              <a
                href={getStayWhatsAppUrl(calCheckoutToast.stay, 'bill') || '#'}
                target="_blank"
                rel="noreferrer"
                className="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all active:scale-95 text-center cursor-pointer shadow-xs"
              >
                <Share2 size={13} /> WhatsApp
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
