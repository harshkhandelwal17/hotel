import React, { useState, useEffect, useCallback, useRef, useContext, useMemo, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation, useOutletContext } from 'react-router-dom';
import axios from 'axios';
import { AuthContext } from '../../context/AuthContext';
import {
  CheckCircle2,
  Loader2,
  Search,
  UserPlus,
  CreditCard,
  ArrowRight,
  ArrowLeft,
  Bed,
  Users,
  ShieldCheck,
  Camera,
  Plus,
  RefreshCw,
  Sparkles,
  Image as ImageIcon,
  X,
  Clipboard,
  MessageSquare,
  QrCode,
  Phone,
  Check,
  Copy,
  FileText,
  RotateCcw,
  Printer,
  Trash2,
  CalendarClock,
  AlertTriangle,
  Percent,
  Car,
  Building2,
  Crop,
  RotateCw
} from 'lucide-react';

import { format, isPast } from 'date-fns';
import { useToast } from '../../components/ui/Toast';
import { validateAadhaarNumber } from '../../utils/aadhaarValidator';
import { apiCache } from '../../utils/apiCache';
import { getFullImageUrl } from '../../utils/imageUrl';
import { GST_STATE_CODES } from '../../utils/gstConstants';
import DynamicUpiQr from '../../components/DynamicUpiQr';
import PaymentMethodSelector, { validateSplitPayment, buildSplitPayments } from '../../components/common/PaymentMethodSelector';
import { useLanguage } from '../../context/LanguageContext';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

const DocumentCropModal = lazyWithRetry(() => import('../../components/common/DocumentCropModal'));
const LiveIdScannerModal = lazyWithRetry(() => import('../../components/common/LiveIdScannerModal'));
const GuestRegistrationCardModal = lazyWithRetry(() => import('../../components/reception/GuestRegistrationCardModal'));
const BrokersDirectoryModal = lazyWithRetry(() => import('../../components/common/BrokersDirectoryModal'));

const scanAadhaarQrLazy = async (input, opts) => {
  const mod = await import('../../utils/aadhaarQrHelper');
  return mod.scanAadhaarQrFromImage(input, opts);
};
const compressImageLazy = async (file) => {
  const mod = await import('../../utils/imageCompression');
  return mod.compressImage(file);
};

const API =
  import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const SkeletonRoom = () => (
  <div className="bg-white rounded-2xl border-2 border-gray-100 p-4 animate-pulse">
    <div className="h-4 w-1/3 bg-gray-200 rounded mb-4" />
    <div className="h-6 w-1/4 bg-gray-200 rounded mb-2" />
    <div className="h-4 w-1/2 bg-gray-200 rounded" />
  </div>
  
);

const toDateTimeLocal = (d) => {
  if (!d) return '';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const CheckIn = () => {
  const { t, isHindi } = useLanguage();
  const loadState = (key, defaultVal) => {
    try {
      const saved = sessionStorage.getItem(key);
      return saved ? JSON.parse(saved) : defaultVal;
    } catch {
      return defaultVal;
    }
  };

  const [step, setStep] = useState(() => {
    const s = Number(loadState('checkin_step', 1));
    return s >= 1 && s <= 3 ? s : 1;
  });

  const [allRooms, setAllRooms] = useState(() => {
    try {
      const prop = localStorage.getItem('adminGlobalProperty') || 'all';
      const cached = apiCache.get(`rooms_${prop}`);
      if (Array.isArray(cached)) return cached;
    } catch (_) {}
    return [];
  });
  const [rooms, setRooms] = useState(() => {
    try {
      const prop = localStorage.getItem('adminGlobalProperty') || 'all';
      const cached = apiCache.get(`rooms_${prop}`);
      if (Array.isArray(cached)) {
        return cached.filter((room) => room.status === 'Active' && !room.isOccupied);
      }
    } catch (_) {}
    return [];
  });
  const [loadingRooms, setLoadingRooms] = useState(() => {
    try {
      const prop = localStorage.getItem('adminGlobalProperty') || 'all';
      return !Array.isArray(apiCache.get(`rooms_${prop}`));
    } catch (_) {
      return true;
    }
  });
  const [loading, setLoading] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [scanningOcr, setScanningOcr] = useState({ index: null, side: null });
  const [scanningQr, setScanningQr] = useState({ index: null, side: null });
  const [aiOcrEnabled, setAiOcrEnabled] = useState(false);
  const [digitalAadhaarEnabled, setDigitalAadhaarEnabled] = useState(false);
  const [cropModalData, setCropModalData] = useState({
    isOpen: false,
    index: 0,
    side: 'front',
    imageSrc: ''
  });
  const [liveScannerState, setLiveScannerState] = useState({
    isOpen: false,
    index: 0,
    side: 'front'
  });
  const guestsRef = useRef([]);
  // Keep ORIGINAL full-resolution ID photos so QR re-scan never works on a compressed copy
  const originalIdFilesRef = useRef({});
  const [roomSearchQuery, setRoomSearchQuery] = useState('');
  const [selectedFloorFilter, setSelectedFloorFilter] = useState('All');
  const [selectedRoomTypeFilter, setSelectedRoomTypeFilter] = useState('All');
  const [frequentCoGuests, setFrequentCoGuests] = useState([]);

  // WhatsApp Sync State
  const [waSyncEnabled, setWaSyncEnabled] = useState(false);
  const [waStatus, setWaStatus] = useState(() => {
    try {
      const u = JSON.parse(localStorage.getItem('user') || '{}');
      return apiCache.get(`wa_status_${u?.hostel?._id || u?.hostel || ''}`)?.status || 'disconnected';
    } catch { return 'disconnected'; }
  });
  const [waPhone, setWaPhone] = useState(() => {
    try {
      const u = JSON.parse(localStorage.getItem('user') || '{}');
      return apiCache.get(`wa_status_${u?.hostel?._id || u?.hostel || ''}`)?.phone || '';
    } catch { return ''; }
  });
  const [waQr, setWaQr] = useState(null);
  const [waLastError, setWaLastError] = useState('');
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waRecentMedia, setWaRecentMedia] = useState([]);
  const [loadingWa, setLoadingWa] = useState(false);
  const [waPickerOpen, setWaPickerOpen] = useState(false);
  const [waPickerTarget, setWaPickerTarget] = useState({ index: 0, side: 'front' });
  const [waSearchTerm, setWaSearchTerm] = useState('');
  const [waPreviewImage, setWaPreviewImage] = useState(null);
  const [syncingWaMedia, setSyncingWaMedia] = useState(false);
  const [waFilterTab, setWaFilterTab] = useState('all');
  const [waVisibleLimit, setWaVisibleLimit] = useState(24);
  const [waPairing, setWaPairing] = useState(false);
  const [waConnectTab, setWaConnectTab] = useState('code'); // 'code' (phone pairing) or 'qr' (QR scan)
  const [waPairingPhone, setWaPairingPhone] = useState('');
  const [waPairingCode, setWaPairingCode] = useState('');
  const [loadingPairingCode, setLoadingPairingCode] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [grcModalOpen, setGrcModalOpen] = useState(false);
  const [createdStayData, setCreatedStayData] = useState(null);
  const [createdGroupStays, setCreatedGroupStays] = useState([]);
  const [propertyData, setPropertyData] = useState(null);

  // Group / Multi-Room Booking State
  const [isGroupMode, setIsGroupMode] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('mode') === 'group';
    } catch {
      return false;
    }
  });
  const [groupName, setGroupName] = useState('');
  const [groupType, setGroupType] = useState('Corporate');
  const [groupSelectedRooms, setGroupSelectedRooms] = useState([]);
  const [groupRoomAssignments, setGroupRoomAssignments] = useState({});

  // Broker & Referral Directory State
  const [showBrokersModal, setShowBrokersModal] = useState(false);
  const [knownBrokers, setKnownBrokers] = useState([]);
  const [showBrokerSuggestions, setShowBrokerSuggestions] = useState(false);

  // Helper for human-friendly WhatsApp photo timestamps
  const getWaRelativeTime = (dateStr) => {
    if (!dateStr) return '';
    const diffSec = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
    if (diffSec < 45) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    return new Date(dateStr).toLocaleDateString([], { day: 'numeric', month: 'short' });
  };

  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [prefilledProfile, setPrefilledProfile] = useState(null);
  const [linkedReservation, setLinkedReservation] = useState(null);
  const [activeReservations, setActiveReservations] = useState([]);

  const { user } = useContext(AuthContext) || {};
  const { globalProperty, isCurrentPropertyExpired, activeHostel, hostels } =
    useOutletContext() || { globalProperty: 'all', hostels: [] };

  // =========================================================
  // STAY INFO
  // =========================================================

  const [stayInfo, setStayInfo] = useState(() => {
    const defaultStay = {
      room: '',
      durationDays: 1,
      durationHours: 0,
      isMorningCheckout: false,
      occupants: 1,
      totalAmount: '',
      basePrice: '',
      priceManuallyEdited: false,
      gstType: 'none',
      gstRate: 12,
      paidAmount: '',
      paymentMethod: 'Cash',
      splitBreakdown: { cash: '', upi: '', card: '' },
      commissionTo: '',
      commissionPhone: '',
      commissionAmount: '',
      isBackdated: false,
      checkInDate: '',
      isAlreadyCheckedOut: false,
      actualCheckOutDate: ''
    };
    const saved = loadState('checkin_stayInfo', defaultStay);
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      const days = Number(saved.durationDays) || 0;
      const hours = Number(saved.durationHours) || 0;
      const finalDays = (days === 0 && hours === 0) ? 1 : days;
      return { 
        ...saved, 
        durationDays: finalDays,
        durationHours: hours,
        isMorningCheckout: saved.isMorningCheckout || false,
        priceManuallyEdited: Boolean(saved.priceManuallyEdited),
        paidAmount: saved.paidAmount === 0 || saved.paidAmount === '0' ? '' : saved.paidAmount,
        splitBreakdown: saved.splitBreakdown || { cash: '', upi: '', card: '' },
        isBackdated: saved.isBackdated || false,
        checkInDate: saved.checkInDate || '',
        isAlreadyCheckedOut: saved.isAlreadyCheckedOut || false,
        actualCheckOutDate: saved.actualCheckOutDate || ''
      };
    }
    return defaultStay;
  });

  // =========================================================
  // GUESTS
  // =========================================================

  const [guests, setGuests] = useState(() => {
    const defaultGuests = [
      {
        fullName: '',
        mobileNumber: '',
        idProofType: 'Aadhaar',
        idProofNumber: '',
        idProofImage: '',
        idProofImageBack: '',
        gender: '',
        dateOfBirth: '',
        address: '',
        companyName: '',
        gstin: '',
        _id: null,
        isSearching: false
      }
    ];
    const saved = loadState('checkin_guests', defaultGuests);
    return Array.isArray(saved) && saved.length > 0 ? saved : defaultGuests;
  });

  // =========================================================
  // GUEST PREFILL (FROM GUEST PROFILE OR DIRECT LINK)
  // =========================================================

  useEffect(() => {
    let prefill = location.state?.prefillGuest;
    if (!prefill) {
      try {
        const stored = sessionStorage.getItem('checkin_prefill_guest');
        if (stored) prefill = JSON.parse(stored);
      } catch (e) {
        prefill = null;
      }
    }

    if (prefill && prefill.fullName) {
      setPrefilledProfile(prefill);
      setGuests(prev => {
        const primary = {
          fullName: prefill.fullName || '',
          mobileNumber: prefill.mobileNumber || '',
          idProofType: prefill.idProofType || 'Aadhaar',
          idProofNumber: prefill.idProofNumber || '',
          idProofImage: prefill.idProofImage || '',
          idProofImageBack: prefill.idProofImageBack || '',
          gender: prefill.gender || '',
          dateOfBirth: prefill.dateOfBirth || '',
          address: prefill.address || '',
          isForeignGuest: Boolean(prefill.isForeignGuest),
          nationality: prefill.nationality || '',
          passportNumber: prefill.passportNumber || '',
          passportIssueDate: prefill.passportIssueDate || '',
          passportPlaceOfIssue: prefill.passportPlaceOfIssue || '',
          passportExpiry: prefill.passportExpiry || '',
          visaNumber: prefill.visaNumber || '',
          visaType: prefill.visaType || '',
          visaIssueDate: prefill.visaIssueDate || '',
          visaPlaceOfIssue: prefill.visaPlaceOfIssue || '',
          visaExpiry: prefill.visaExpiry || '',
          indiaArrivalDate: prefill.indiaArrivalDate || '',
          arrivedFrom: prefill.arrivedFrom || '',
          nextDestination: prefill.nextDestination || '',
          purposeOfVisit: prefill.purposeOfVisit || '',
          employedInIndia: Boolean(prefill.employedInIndia),
          cFormNumber: prefill.cFormNumber || '',
          cFormStatus: prefill.cFormStatus || '',
          _id: prefill._id || null,
          isSearching: false
        };
        const updated = [...prev];
        updated[0] = { ...updated[0], ...primary };
        return updated;
      });

      if (Array.isArray(prefill.frequentCompanions) && prefill.frequentCompanions.length > 0) {
        setFrequentCoGuests(prefill.frequentCompanions);
      }
      setStep(1);
    }
  }, [location.state]);

  const handleClearPrefill = () => {
    sessionStorage.removeItem('checkin_prefill_guest');
    setPrefilledProfile(null);
    setFrequentCoGuests([]);
    setGuests([
      {
        fullName: '',
        mobileNumber: '',
        idProofType: 'Aadhaar',
        idProofNumber: '',
        idProofImage: '',
        idProofImageBack: '',
        gender: '',
        dateOfBirth: '',
        address: '',
        companyName: '',
        gstin: '',
        _id: null,
        isSearching: false
      }
    ]);
    toast({ message: 'Prefilled guest cleared', type: 'info' });
  };

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const resId = params.get('reservationId');
    if (!resId) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await axios.get(`${API}/api/reservations/${resId}`);
        const rv = res.data?.data;
        if (!rv || cancelled) return;

        if (!['Confirmed', 'Tentative'].includes(rv.status)) {
          toast({
            message: `Reservation #${rv.reservationNumber} is already ${rv.status}`,
            type: 'info'
          });
          navigate('/checkin', { replace: true });
          return;
        }

        setLinkedReservation(rv);
        const roomIds = Array.isArray(rv.rooms) && rv.rooms.length > 0
          ? rv.rooms.map((rm) => String(rm?._id || rm))
          : rv.room
            ? [String(rv.room?._id || rv.room)]
            : [];

        if (roomIds.length > 1) {
          setIsGroupMode(true);
          setGroupSelectedRooms(roomIds);
          if (rv.groupName || rv.companyName || rv.guestName) {
            setGroupName(rv.groupName || `${rv.companyName || rv.guestName}'s Group`);
          }
          if (rv.groupType && ['Corporate', 'Family', 'Tour', 'Event', 'Other'].includes(rv.groupType)) {
            setGroupType(rv.groupType);
          } else {
            setGroupType(rv.companyName ? 'Corporate' : 'Family');
          }
        } else {
          setIsGroupMode(false);
          setGroupSelectedRooms([]);
        }

        const nights = Math.max(1, Number(rv.nights) || 1);
        const occ = Math.max(1, Number(rv.occupants) || 1);
        const preTaxBase = Math.max(
          0,
          (Number(rv.roomSubtotal) || 0) + (Number(rv.extraCharges) || 0) - (Number(rv.discount) || 0)
        );

        setStayInfo((prev) => ({
          ...prev,
          room: roomIds[0] || prev.room,
          durationDays: nights,
          durationHours: 0,
          isMorningCheckout: false,
          occupants: occ,
          totalAmount: String(rv.totalAmount || ''),
          basePrice: rv.gstType === 'exclusive' && preTaxBase > 0 ? String(preTaxBase) : String(rv.totalAmount || ''),
          priceManuallyEdited: Boolean(rv.totalAmount),
          gstType: rv.gstType || 'none',
          gstRate: rv.gstRate ?? 12,
          gstTypeManuallyChanged: true,
          paidAmount: Number(rv.advancePaid) > 0 ? String(rv.advancePaid) : '',
          paymentMethod: ['Cash', 'UPI', 'Card', 'Bank Transfer'].includes(rv.paymentMethod) ? rv.paymentMethod : 'UPI'
        }));

        const gProfile = rv.guest && typeof rv.guest === 'object' ? rv.guest : {};
        const rawPhoneDigits = (rv.guestPhone || gProfile.mobileNumber || '').replace(/\D/g, '');
        const normPhone = rawPhoneDigits.length > 10 ? rawPhoneDigits.slice(-10) : rawPhoneDigits;
        const primaryGuest = {
          fullName: rv.guestName || gProfile.fullName || '',
          mobileNumber: normPhone,
          email: rv.guestEmail || gProfile.email || '',
          idProofType: gProfile.idProofType || rv.idProofType || 'Aadhaar',
          idProofNumber: gProfile.idProofNumber || rv.idProofNumber || '',
          idProofImage: gProfile.idProofImage || '',
          idProofImageBack: gProfile.idProofImageBack || '',
          gender: gProfile.gender || '',
          dateOfBirth: gProfile.dateOfBirth || '',
          address: [rv.guestAddress, rv.guestCity].filter(Boolean).join(', ') || gProfile.address || '',
          companyName: rv.companyName || gProfile.companyName || '',
          gstin: rv.gstin || gProfile.gstin || '',
          ledgerBalance: gProfile.ledgerBalance || 0,
          _id: gProfile._id || null,
          isSearching: false
        };

        const emptySlot = {
          fullName: '',
          mobileNumber: '',
          idProofType: 'Aadhaar',
          idProofNumber: '',
          idProofImage: '',
          idProofImageBack: '',
          gender: '',
          dateOfBirth: '',
          address: '',
          companyName: '',
          gstin: '',
          _id: null,
          isSearching: false
        };

        const guestList = [primaryGuest, ...Array.from({ length: Math.max(0, occ - 1) }, () => ({ ...emptySlot }))];
        setGuests(guestList);
        setStep(1);
        toast({ message: `Loaded Reservation #${rv.reservationNumber} for ${rv.guestName}`, type: 'success' });
      } catch (err) {
        console.error('Failed to prefill reservation:', err);
      }
    })();

    return () => { cancelled = true; };
  }, [location.search]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('reservationId')) return;
    if (params.get('mode') === 'group') {
      setIsGroupMode(true);
    }
    const preselectedRoomId = params.get('roomId') || params.get('room');
    const preselectedRoomNo = params.get('roomNumber');
    if ((preselectedRoomId || preselectedRoomNo) && rooms.length > 0) {
      const matched = rooms.find(r => 
        (preselectedRoomId && (r._id === preselectedRoomId || r.roomNumber === preselectedRoomId)) ||
        (preselectedRoomNo && r.roomNumber === preselectedRoomNo)
      );
      if (matched && (!stayInfo.room || stayInfo.room !== matched._id)) {
        const resConflict = roomReservationConflictMap[matched._id];
        if (resConflict) {
          toast({
            message: `Room ${matched.roomNumber} is reserved (#${resConflict.reservationNumber}) for ${resConflict.guestName}.`,
            type: 'error'
          });
          return;
        }
        const days = Math.max(1, Number(stayInfo.durationDays) || 1);
        const autoPrice = (Number(matched.price24h) || 0) * days;
        setStayInfo(prev => applyAutoTariff({ ...prev, room: matched._id }, autoPrice, true));
        toast({ message: `Room ${matched.roomNumber} selected for check-in`, type: 'success' });
      }
    }
  }, [location.search, rooms]);

  // Apply structured Voice Assistant Check-In drafts seamlessly
  useEffect(() => {
    const applyVoiceDraft = (draft) => {
      if (!draft || typeof draft !== 'object') return;
      sessionStorage.removeItem('voice_checkin_draft');

      setLinkedReservation(null);
      setIsGroupMode(false);
      setGroupSelectedRooms([]);

      setStayInfo((prev) => {
        const next = {
          ...prev,
          room: draft.roomId || prev.room,
          occupants: draft.occupants ? Math.max(1, Number(draft.occupants)) : prev.occupants,
          durationDays: draft.durationDays !== null && draft.durationDays !== undefined ? Number(draft.durationDays) : prev.durationDays,
          durationHours: draft.durationHours !== null && draft.durationHours !== undefined ? Number(draft.durationHours) : prev.durationHours,
          isMorningCheckout: Boolean(draft.isMorningCheckout),
          isBackdated: draft.isBackdated !== undefined ? Boolean(draft.isBackdated) : prev.isBackdated,
          checkInDate: draft.isBackdated && draft.backdatedCheckInIso
            ? toDateTimeLocal(new Date(draft.backdatedCheckInIso))
            : (draft.isBackdated === false ? '' : prev.checkInDate),
          paidAmount: draft.paidAmount !== null && draft.paidAmount !== undefined ? String(draft.paidAmount) : prev.paidAmount,
          paymentMethod: draft.paymentMethod || prev.paymentMethod,
          priceManuallyEdited: draft.explicitTariff ? true : prev.priceManuallyEdited
        };
        if (draft.totalAmount !== null && draft.totalAmount !== undefined && Number(draft.totalAmount) > 0) {
          return applyAutoTariff(next, Number(draft.totalAmount), true);
        }
        return next;
      });

      if (draft.guestName || draft.guest2Name || draft.mobileNumber || draft.address || draft.idProofNumber || draft.idProofType || draft.gender) {
        setGuests((prev) => {
          const updated = [...prev];
          if (!updated[0]) {
            updated[0] = { fullName: '', mobileNumber: '', idProofType: 'Aadhaar', idProofNumber: '', gender: '', address: '', _id: null, isSearching: false };
          }
          updated[0] = {
            ...updated[0],
            fullName: draft.guestName || updated[0].fullName,
            mobileNumber: draft.mobileNumber || updated[0].mobileNumber,
            idProofType: draft.idProofType || updated[0].idProofType || 'Aadhaar',
            idProofNumber: draft.idProofNumber || updated[0].idProofNumber,
            gender: draft.gender || updated[0].gender,
            address: draft.address || updated[0].address
          };
          if (draft.guest2Name) {
            if (!updated[1]) {
              updated[1] = { fullName: '', mobileNumber: '', idProofType: 'Aadhaar', idProofNumber: '', gender: '', address: '', _id: null, isSearching: false };
            }
            updated[1] = { ...updated[1], fullName: draft.guest2Name };
          }
          return updated;
        });

        if (draft.mobileNumber && draft.mobileNumber.length === 10) {
          setTimeout(() => {
            searchGuestRef.current?.(0, draft.mobileNumber);
          }, 120);
        }
      }

      // Smooth Step-1 -> Step-2 screen choreography:
      // Stay on Step 1 while filling Guests -> Room -> Payment; glide to Step 2 as soon as Step 1 is ready or Guest details arrive!
      const step1Ready = Boolean(
        draft.roomId &&
        Number(draft.totalAmount) > 0 &&
        (draft.occupantsConfirmed || draft.occupants) &&
        draft.paymentConfirmed
      );
      if (step1Ready || (draft.roomId && (draft.guestName || draft.mobileNumber) && Number(draft.totalAmount) > 0)) {
        setStep(2);
      } else {
        setStep(1);
      }
    };

    try {
      const savedDraft = sessionStorage.getItem('voice_checkin_draft');
      if (savedDraft) {
        applyVoiceDraft(JSON.parse(savedDraft));
      }
    } catch (_) {}

    const onVoiceFill = (e) => applyVoiceDraft(e?.detail);
    window.addEventListener('voiceCheckInFill', onVoiceFill);
    return () => window.removeEventListener('voiceCheckInFill', onVoiceFill);
  }, []);

  const computeRoomDefaultTariff = (roomDoc, stayState) => {
    if (!roomDoc) return 0;
    const days = Number(stayState?.durationDays) || 0;
    const hours = Number(stayState?.durationHours) || 0;
    if (days === 0 && hours > 0 && hours <= 12 && Number(roomDoc.price12h) > 0) {
      return Number(roomDoc.price12h);
    }
    const billDays = Math.max(1, days);
    return (Number(roomDoc.price24h) || 0) * billDays;
  };

  const applyAutoTariff = (prevState, rawBaseAmount, forceUpdate = false) => {
    const cleanBase = Math.max(0, Number(rawBaseAmount) || 0);
    if (!forceUpdate && (prevState.priceManuallyEdited || linkedReservation)) {
      return prevState;
    }
    if (cleanBase <= 0) {
      if (!prevState.priceManuallyEdited && !linkedReservation) {
        return { ...prevState, basePrice: '', totalAmount: '' };
      }
      return prevState;
    }
    if (prevState.gstType === 'exclusive') {
      const rate = Number(prevState.gstRate) || 12;
      const extraGst = Math.round((cleanBase * rate) / 100);
      return {
        ...prevState,
        basePrice: String(cleanBase),
        totalAmount: String(cleanBase + extraGst)
      };
    }
    return {
      ...prevState,
      basePrice: String(cleanBase),
      totalAmount: String(cleanBase)
    };
  };

  const toggleGroupRoom = (room) => {
    if (!room || !room._id || room.isOccupied) return;
    const resConflict = roomReservationConflictMap[room._id];
    if (resConflict) {
      toast({
        message: `Room ${room.roomNumber} is reserved (#${resConflict.reservationNumber}) for ${resConflict.guestName}. Load it from Expected Arrivals instead.`,
        type: 'error'
      });
      return;
    }
    const id = room._id;
    setGroupSelectedRooms(prev => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter(x => x !== id) : [...prev, id];

      const days = Math.max(1, Number(stayInfo.durationDays) || 1);
      const total = next.reduce((sum, rId) => {
        const rDoc = rooms.find(r => r._id === rId);
        return sum + (Number(rDoc?.price24h) || 0) * days;
      }, 0);

      setStayInfo(p => applyAutoTariff({ ...p, room: next[0] || '' }, total));

      return next;
    });
  };

  // =========================================================
  // SESSION STORAGE
  // =========================================================


  useEffect(() => {
    sessionStorage.setItem('checkin_step', JSON.stringify(step));
    // Always scroll to top when step changes (mobile fix)
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [step]);


  useEffect(() => {
    try {
      sessionStorage.setItem('checkin_stayInfo', JSON.stringify(stayInfo));
    } catch (_) {}
  }, [stayInfo]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        // Strip heavy local DataURLs & base64 photos so typing never blocks main thread or overflows sessionStorage
        const lightGuests = guests.map((g) => {
          const {
            localFrontDataUrl,
            localBackDataUrl,
            photoBase64,
            aadhaarData,
            ...rest
          } = g || {};
          const lightAadhaar = aadhaarData && typeof aadhaarData === 'object'
            ? (() => {
                const { photoBase64: _pb, ...adRest } = aadhaarData;
                return adRest;
              })()
            : aadhaarData;
          return { ...rest, ...(lightAadhaar ? { aadhaarData: lightAadhaar } : {}) };
        });
        sessionStorage.setItem('checkin_guests', JSON.stringify(lightGuests));
      } catch (_) {}
    }, 450);
    return () => clearTimeout(timer);
  }, [guests]);

  // =========================================================
  // FETCH ROOMS
  // =========================================================

  useEffect(() => {
    const fetchRooms = async (forceSpinner = false) => {
      const cacheKey = `rooms_${globalProperty}`;
      const cached = apiCache.get(cacheKey);
      if (cached && !forceSpinner) {
        setAllRooms(cached);
        setRooms(cached.filter((room) => room.status === 'Active' && !room.isOccupied));
        setLoadingRooms(false); // Instant render in 0ms!
      } else if (!cached) {
        setLoadingRooms(true);
      }

      try {
        const propQuery =
          globalProperty !== 'all'
            ? `?hostel=${globalProperty}`
            : '';
        const ampQuery =
          globalProperty !== 'all'
            ? `&hostel=${globalProperty}`
            : '';

        const roomsPromise = apiCache.fetchDedup(`rooms_${globalProperty}`, () =>
          axios.get(`${API}/api/rooms${propQuery}`).then((r) => {
            const list = r.data.data || [];
            apiCache.set(cacheKey, list);
            return list;
          })
        );
        const resvPromise = axios
          .get(`${API}/api/reservations?status=Active${ampQuery}`)
          .then((resvRes) => {
            setActiveReservations(resvRes.data?.data || []);
          })
          .catch(() => {});

        const fetchedRooms = (await roomsPromise) ?? apiCache.get(cacheKey);
        if (Array.isArray(fetchedRooms)) {
          setAllRooms(fetchedRooms);
          setRooms(
            fetchedRooms.filter(
              (room) => room.status === 'Active' && !room.isOccupied
            )
          );
        }
        setLoadingRooms(false);
        await resvPromise;
      } catch (err) {
        console.error('Failed to load rooms:', err);

        toast({
          message: 'Failed to load rooms',
          type: 'error'
        });
      } finally {
        setLoadingRooms(false);
      }
    };

    fetchRooms();
    const handleInvalidation = (e) => {
      const prefix = e?.detail?.prefix || '';
      if (!prefix || prefix.includes('rooms')) {
        fetchRooms(false);
      }
    };
    window.addEventListener('hotelDataInvalidated', handleInvalidation);
    return () => window.removeEventListener('hotelDataInvalidated', handleInvalidation);
  }, [globalProperty, toast]);

  // =========================================================
  // SELECTED ROOM
  // =========================================================

  const selectedRoomDetails = rooms.find(
    (room) => room._id === stayInfo.room
  );

  const resolveRoomMeta = useCallback((rId) => {
    const idStr = String(rId || '');
    const vacantDoc = rooms.find((r) => String(r._id) === idStr);
    if (vacantDoc) return { ...vacantDoc, isVacant: true };
    const fullDoc = allRooms.find((r) => String(r._id) === idStr);
    if (fullDoc) return { ...fullDoc, isVacant: false };
    const resRooms = Array.isArray(linkedReservation?.rooms) ? linkedReservation.rooms : [];
    const resMatch = resRooms.find((rm) => String(rm?._id || rm) === idStr);
    if (resMatch && typeof resMatch === 'object') return { ...resMatch, isVacant: false };
    if (linkedReservation?.room && String(linkedReservation.room?._id || linkedReservation.room) === idStr && typeof linkedReservation.room === 'object') {
      return { ...linkedReservation.room, isVacant: false };
    }
    const rateMatch = Array.isArray(linkedReservation?.roomRates)
      ? linkedReservation.roomRates.find((rr) => String(rr?.room?._id || rr?.room) === idStr)
      : null;
    if (rateMatch) {
      return { _id: idStr, roomNumber: rateMatch.roomNumber || '—', roomType: rateMatch.roomType || '', isVacant: false };
    }
    return { _id: idStr, roomNumber: idStr.slice(-4), roomType: '', isVacant: false };
  }, [rooms, allRooms, linkedReservation]);

  const linkedHostelObj = typeof linkedReservation?.hostel === 'object' ? linkedReservation.hostel : null;
  const linkedHostelId = linkedHostelObj?._id ? String(linkedHostelObj._id) : (linkedReservation?.hostel ? String(linkedReservation.hostel) : '');

  const currentHostel = activeHostel
    || (typeof selectedRoomDetails?.hostel === 'object' ? selectedRoomDetails.hostel : null)
    || linkedHostelObj
    || (typeof allRooms.find((r) => String(r._id) === String(groupSelectedRooms[0]))?.hostel === 'object'
      ? allRooms.find((r) => String(r._id) === String(groupSelectedRooms[0])).hostel
      : null)
    || (typeof rooms[0]?.hostel === 'object' ? rooms[0].hostel : null);

  const scopedVacantRooms = useMemo(() => {
    const base = rooms.filter((r) => !r.isOccupied);
    if (linkedHostelId && globalProperty === 'all') {
      return base.filter((r) => String(r.hostel?._id || r.hostel || '') === linkedHostelId);
    }
    return base;
  }, [rooms, linkedHostelId, globalProperty]);

  const availableFloors = useMemo(() => {
    const floorMap = {};
    scopedVacantRooms.forEach(r => {
      const fl = (r.floor || '1').toString().trim();
      floorMap[fl] = (floorMap[fl] || 0) + 1;
    });
    return Object.entries(floorMap).map(([floor, count]) => ({ floor, count }));
  }, [scopedVacantRooms]);

  const availableRoomTypes = useMemo(() => {
    const typeMap = {};
    scopedVacantRooms
      .filter((r) => {
        if (selectedFloorFilter === 'All') return true;
        return (r.floor || '1').toString().trim() === selectedFloorFilter;
      })
      .forEach((r) => {
        const rt = (r.roomType || 'Standard Double').trim();
        typeMap[rt] = (typeMap[rt] || 0) + 1;
      });
    return Object.entries(typeMap).map(([roomType, count]) => ({ roomType, count }));
  }, [scopedVacantRooms, selectedFloorFilter]);

  const filteredRooms = useMemo(() => {
    return scopedVacantRooms
      .filter((r) => {
        if (selectedFloorFilter !== 'All') {
          const fl = (r.floor || '1').toString().trim();
          if (fl !== selectedFloorFilter) return false;
        }
        if (selectedRoomTypeFilter !== 'All') {
          const rt = (r.roomType || 'Standard Double').trim();
          if (rt !== selectedRoomTypeFilter) return false;
        }
        if (roomSearchQuery.trim()) {
          const q = roomSearchQuery.trim().toLowerCase();
          return (
            r.roomNumber.toLowerCase().includes(q) ||
            (r.roomType || '').toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [scopedVacantRooms, selectedFloorFilter, selectedRoomTypeFilter, roomSearchQuery]);

  const expectedOutPreviewFormatted = useMemo(() => {
    if (stayInfo.isAlreadyCheckedOut && stayInfo.actualCheckOutDate) {
      const parsedOut = new Date(stayInfo.actualCheckOutDate);
      if (!isNaN(parsedOut.getTime())) {
        return format(parsedOut, 'dd MMM, hh:mm a');
      }
    }

    const baseCheckIn = (stayInfo.isBackdated && stayInfo.checkInDate)
      ? new Date(stayInfo.checkInDate)
      : new Date();
    const expectedOutPreview = new Date(baseCheckIn.getTime());

    if (stayInfo.isMorningCheckout) {
      const days = Math.max(1, Number(stayInfo.durationDays) || 1);
      if (baseCheckIn.getHours() < 6) {
        expectedOutPreview.setHours(10, 0, 0, 0);
      } else {
        expectedOutPreview.setDate(baseCheckIn.getDate() + days);
        expectedOutPreview.setHours(10, 0, 0, 0);
      }
      return format(expectedOutPreview, 'dd MMM, hh:mm a');
    }

    const days = Number(stayInfo.durationDays) || 0;
    const hours = Number(stayInfo.durationHours) || 0;
    const effDays = (days === 0 && hours === 0) ? 1 : days;

    expectedOutPreview.setDate(expectedOutPreview.getDate() + effDays);
    expectedOutPreview.setHours(expectedOutPreview.getHours() + hours);
    return format(expectedOutPreview, 'dd MMM, hh:mm a');
  }, [stayInfo.isMorningCheckout, stayInfo.durationDays, stayInfo.durationHours, stayInfo.isBackdated, stayInfo.checkInDate, stayInfo.isAlreadyCheckedOut, stayInfo.actualCheckOutDate]);

  // Live Reservation Conflict Map for Step 1 Room Matrix (locks reserved rooms in normal walk-in check-in)
  const roomReservationConflictMap = useMemo(() => {
    const map = {};
    if (!activeReservations || activeReservations.length === 0) return map;

    const start = (stayInfo.isBackdated && stayInfo.checkInDate) ? new Date(stayInfo.checkInDate) : new Date();
    if (isNaN(start.getTime())) return map;

    let end;
    if (stayInfo.isAlreadyCheckedOut && stayInfo.actualCheckOutDate) {
      end = new Date(stayInfo.actualCheckOutDate);
    } else if (stayInfo.isMorningCheckout) {
      end = new Date(start.getTime());
      const days = Math.max(1, Number(stayInfo.durationDays) || 1);
      if (start.getHours() < 6) {
        end.setHours(10, 0, 0, 0);
      } else {
        end.setDate(start.getDate() + days);
        end.setHours(10, 0, 0, 0);
      }
    } else {
      end = new Date(start.getTime());
      const days = Number(stayInfo.durationDays) || 0;
      const hours = Number(stayInfo.durationHours) || 0;
      const effDays = (days === 0 && hours === 0) ? 1 : days;
      end.setDate(end.getDate() + effDays);
      end.setHours(end.getHours() + hours);
    }

    if (isNaN(end.getTime()) || end <= start) return map;

    activeReservations.forEach((rv) => {
      if (!['Confirmed', 'Tentative'].includes(rv.status)) return;
      if (linkedReservation && rv._id === linkedReservation._id) return;
      const rIn = new Date(rv.checkInDate);
      const rOut = new Date(rv.checkOutDate);
      if (rIn < end && rOut > start) {
        const ids = Array.isArray(rv.rooms) && rv.rooms.length > 0
          ? rv.rooms.map((x) => x?._id || x)
          : rv.room
            ? [rv.room?._id || rv.room]
            : [];
        ids.filter(Boolean).forEach((id) => {
          if (!map[id]) map[id] = rv;
        });
      }
    });
    return map;
  }, [activeReservations, linkedReservation, stayInfo.isBackdated, stayInfo.checkInDate, stayInfo.isMorningCheckout, stayInfo.durationDays, stayInfo.durationHours, stayInfo.isAlreadyCheckedOut, stayInfo.actualCheckOutDate]);

  const todaysPendingArrivals = useMemo(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const tomorrowEnd = new Date(todayStart.getTime() + 36 * 3600000);
    return (activeReservations || []).filter((rv) => {
      if (!['Confirmed', 'Tentative'].includes(rv.status)) return false;
      const inD = new Date(rv.checkInDate);
      const outD = new Date(rv.checkOutDate);
      return inD <= tomorrowEnd && outD > new Date();
    });
  }, [activeReservations]);

  // =========================================================
  // IMPORTANT:
  // FIND CURRENT HOSTEL ID
  // =========================================================

  const rawHostel =
    globalProperty !== 'all' && globalProperty
      ? globalProperty
      : linkedHostelId || selectedRoomDetails?.hostel || user?.assignedHostel || (rooms.length > 0 ? rooms[0]?.hostel : '');

  const hostelId =
    typeof rawHostel === 'object' && rawHostel !== null
      ? (rawHostel._id ? rawHostel._id.toString() : '')
      : (typeof rawHostel === 'string' && rawHostel !== 'all' && rawHostel !== '[object Object]'
          ? rawHostel
          : '');

  // Fetch known brokers list for auto-complete scoped strictly to current hotel property
  useEffect(() => {
    const propQuery = hostelId ? `?hostel=${hostelId}` : '';
    axios.get(`${API}/api/stays/brokers/summary${propQuery}`)
      .then(res => {
        if (res.data?.data?.brokers) {
          setKnownBrokers(res.data.data.brokers);
        }
      })
      .catch(() => {});
  }, [hostelId]);

  // Check WhatsApp status for current hostel
  useEffect(() => {
    if (!hostelId) return;

    let isMounted = true;
    const checkWaStatus = async (force = false) => {
      if (!force && typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await axios.get(`${API}/api/whatsapp/status?hostelId=${encodeURIComponent(hostelId)}&_t=${Date.now()}`);
        if (isMounted && res.data?.success) {
          const d = res.data.data;
          setWaSyncEnabled((prev) => (prev === !!d.whatsappSyncEnabled ? prev : !!d.whatsappSyncEnabled));
          if (d.aiOcrEnabled !== undefined) {
            setAiOcrEnabled((prev) => (prev === !!d.aiOcrEnabled ? prev : !!d.aiOcrEnabled));
          }
          if (d.digitalAadhaarEnabled !== undefined) {
            setDigitalAadhaarEnabled((prev) => (prev === !!d.digitalAadhaarEnabled ? prev : !!d.digitalAadhaarEnabled));
          }
          if (d.hostelName) {
            setPropertyData((prev) => {
              if (
                prev &&
                prev.name === d.hostelName &&
                prev.address === d.hostelAddress &&
                prev.contactNumber === d.hostelContact &&
                prev.email === d.hostelEmail
              ) {
                return prev;
              }
              return {
                name: d.hostelName,
                address: d.hostelAddress,
                contactNumber: d.hostelContact,
                email: d.hostelEmail
              };
            });
          }
          setWaStatus((prev) => (prev === d.status ? prev : d.status));
          setWaPhone((prev) => (prev === (d.phone || '') ? prev : (d.phone || '')));
          if (d.lastError !== undefined) {
            setWaLastError((prev) => (prev === (d.lastError || '') ? prev : (d.lastError || '')));
          }
          apiCache.set(`wa_status_${hostelId}`, { status: d.status, phone: d.phone || '' });
          setWaPairing((prev) => (prev === !!d.pairing ? prev : !!d.pairing));
          if (d.status === 'connected' || d.pairing) {
            setWaQr((prev) => (prev === null ? prev : null));
          } else if (d.qr) {
            setWaQr((prev) => (prev === d.qr ? prev : d.qr));
          } else if (d.status === 'disconnected') {
            setWaQr((prev) => (prev === null ? prev : null));
          }
        }
      } catch (_) {}
    };

    checkWaStatus(true);
    let pollTimer;
    if (waModalOpen || waStatus === 'connecting' || waPairing) {
      pollTimer = setInterval(() => checkWaStatus(false), 3000);
    } else {
      // Lightweight background health check (25s) avoids hammering MongoDB and VPS
      pollTimer = setInterval(() => checkWaStatus(false), 25000);
    }
    return () => {
      isMounted = false;
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [hostelId, waModalOpen, waStatus, waPairing]);

  // Sync property feature flags from selected room details
  useEffect(() => {
    if (selectedRoomDetails?.hostel && typeof selectedRoomDetails.hostel === 'object') {
      if (selectedRoomDetails.hostel.aiOcrEnabled !== undefined) {
        setAiOcrEnabled(!!selectedRoomDetails.hostel.aiOcrEnabled);
      }
      if (selectedRoomDetails.hostel.whatsappSyncEnabled !== undefined) {
        setWaSyncEnabled(!!selectedRoomDetails.hostel.whatsappSyncEnabled);
      }
      if (selectedRoomDetails.hostel.digitalAadhaarEnabled !== undefined) {
        setDigitalAadhaarEnabled(!!selectedRoomDetails.hostel.digitalAadhaarEnabled);
      }
    }
  }, [selectedRoomDetails]);

  // Automatically sync GST mode from Hotel's saved Property Settings and Room Default by default
  useEffect(() => {
    const currentHostel = activeHostel || (typeof selectedRoomDetails?.hostel === 'object' ? selectedRoomDetails.hostel : null);
    if (currentHostel) {
      setStayInfo(prev => {
        // If receptionist hasn't manually overridden it, apply property or room default setting
        if (!prev.gstTypeManuallyChanged) {
          const isGstEnabled = Boolean(currentHostel.gstEnabled);
          const isAutoApply = currentHostel.autoApplyGstOnCheckin !== undefined 
            ? Boolean(currentHostel.autoApplyGstOnCheckin) 
            : false;

          const defaultMode = (isGstEnabled && isAutoApply)
            ? (currentHostel.taxInclusive ? 'inclusive' : 'exclusive')
            : 'none';

          // Check if this specific room has its own GST rate override (e.g. 5%, 12%, 18%, 0%)
          const roomGstRate = (selectedRoomDetails?.gstRate !== undefined && selectedRoomDetails?.gstRate !== null && selectedRoomDetails?.gstRate !== '')
            ? Number(selectedRoomDetails.gstRate)
            : null;

          const rate = roomGstRate !== null 
            ? roomGstRate 
            : (Number(currentHostel.gstRate) || 12);

          return {
            ...prev,
            gstType: roomGstRate === 0 ? 'none' : defaultMode,
            gstRate: rate
          };
        }
        return prev;
      });
    }
  }, [activeHostel, selectedRoomDetails]);

  useEffect(() => {
    if (activeHostel) {
      if (activeHostel.aiOcrEnabled !== undefined) {
        setAiOcrEnabled(!!activeHostel.aiOcrEnabled);
      }
      if (activeHostel.whatsappSyncEnabled !== undefined) {
        setWaSyncEnabled(!!activeHostel.whatsappSyncEnabled);
      }
      if (activeHostel.digitalAadhaarEnabled !== undefined) {
        setDigitalAadhaarEnabled(!!activeHostel.digitalAadhaarEnabled);
      }
    }
  }, [activeHostel]);

  // Poll incoming WhatsApp photos when on Step 2 or when WhatsApp Modal is open
  useEffect(() => {
    if (!hostelId || !waSyncEnabled || (step !== 2 && !waModalOpen)) {
      return;
    }

    let isMounted = true;
    let lastMediaSig = '';
    const fetchWaMedia = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await axios.get(`${API}/api/whatsapp/recent-media?hostelId=${encodeURIComponent(hostelId)}&limit=1000&_t=${Date.now()}`);
        if (isMounted && res.data?.success) {
          const rawMedia = res.data.data || [];
          const sorted = [...rawMedia].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
          const sig = sorted.map((m) => `${m._id}:${m.status}`).join('|');
          if (sig !== lastMediaSig) {
            lastMediaSig = sig;
            setWaRecentMedia(sorted);
          }
          if (res.data.whatsappStatus) {
            setWaStatus((prev) => (prev === res.data.whatsappStatus ? prev : res.data.whatsappStatus));
          }
          if (res.data.lastError !== undefined) {
            setWaLastError((prev) => (prev === (res.data.lastError || '') ? prev : (res.data.lastError || '')));
          }
          if (res.data.phone) {
            setWaPhone((prev) => (prev === res.data.phone ? prev : res.data.phone));
          }
        }
      } catch (_) {}
    };

    const onInstantMedia = (ev) => {
      if (!hostelId || (ev?.detail?.hostelId && String(ev.detail.hostelId) !== String(hostelId))) return;
      fetchWaMedia();
    };
    const onInstantStatus = (ev) => {
      if (!hostelId || (ev?.detail?.hostelId && String(ev.detail.hostelId) !== String(hostelId))) return;
      const d = ev?.detail?.data || {};
      if (d.status) setWaStatus(d.status);
      if (d.lastError !== undefined) setWaLastError(d.lastError || '');
      if (d.phone !== undefined) setWaPhone(d.phone || '');
    };
    window.addEventListener('nxWhatsappMediaArrived', onInstantMedia);
    window.addEventListener('nxWhatsappStatusChanged', onInstantStatus);

    fetchWaMedia();
    const pollInterval = (waModalOpen || waStatus === 'connecting') ? 3500 : 8000;
    const interval = setInterval(fetchWaMedia, pollInterval);
    return () => {
      isMounted = false;
      window.removeEventListener('nxWhatsappMediaArrived', onInstantMedia);
      window.removeEventListener('nxWhatsappStatusChanged', onInstantStatus);
      clearInterval(interval);
    };
  }, [hostelId, waSyncEnabled, step, waModalOpen, waStatus]);

  // =========================================================
  // DYNAMIC OCCUPANTS
  // =========================================================

  useEffect(() => {
    const occ = Number(stayInfo.occupants);

    if (occ > guests.length) {
      const extra = Array.from(
        { length: occ - guests.length },
        () => ({
          fullName: '',
          mobileNumber: '',
          idProofType: 'Aadhaar',
          idProofNumber: '',
          idProofImage: '',
          idProofImageBack: '',
          gender: '',
          dateOfBirth: '',
          address: '',
          _id: null,
          isSearching: false
        })
      );

      setGuests((prev) => [...prev, ...extra]);
    } else if (
      occ < guests.length &&
      occ >= 1
    ) {
      setGuests((prev) =>
        prev.slice(0, occ)
      );
    }
  }, [stayInfo.occupants]);

  // =========================================================
  // DEBOUNCE
  // =========================================================

  const debounce = (func, wait) => {
    let timeout;

    return (...args) => {
      clearTimeout(timeout);

      timeout = setTimeout(() => {
        func(...args);
      }, wait);
    };
  };

  // =========================================================
  // SEARCH RETURNING GUEST
  // =========================================================

  const searchGuest = async (index, mobile) => {
    const cleanDigits = String(mobile || '').replace(/\D/g, '');
    if (cleanDigits.length < 7) return;

    setGuests((prev) => {
      const updated = [...prev];

      updated[index].isSearching = true;

      return updated;
    });

    try {
      const propFilter = hostelId ? `&hostel=${encodeURIComponent(hostelId)}` : '';
      const res = await axios.get(
        `${API}/api/guests?mobile=${encodeURIComponent(String(mobile).trim())}${propFilter}`
      );

      if (
        res.data &&
        res.data.data &&
        res.data.data.length > 0
      ) {
        const baseGuest = res.data.data[0];

        // Guard: Never overwrite official Aadhaar QR verified details or fill hotel's own name from a stale test guest record!
        const hotelNameNorm = String(currentHostel?.name || propertyData?.name || '').trim().toLowerCase();
        const dbNameNorm = String(baseGuest?.fullName || '').trim().toLowerCase();
        const looksLikeHotelProfile = Boolean(hotelNameNorm && dbNameNorm && dbNameNorm === hotelNameNorm);

        setGuests((prev) => {
          const updated = [...prev];
          const cur = updated[index] || {};
          if (looksLikeHotelProfile && cur.isAadhaarVerified) {
            updated[index] = { ...cur, isSearching: false };
            return updated;
          }
          if (cur.isAadhaarVerified) {
            // Preserve verified UIDAI Aadhaar name, ID, gender, DOB, and address
            updated[index] = {
              ...cur,
              _id: baseGuest._id,
              companyName: cur.companyName || baseGuest.companyName || '',
              gstin: cur.gstin || baseGuest.gstin || '',
              ledgerBalance: baseGuest.ledgerBalance || 0,
              isSearching: false
            };
          } else {
            updated[index] = {
              ...cur,
              ...baseGuest,
              fullName: looksLikeHotelProfile ? (cur.fullName || '') : (baseGuest.fullName || cur.fullName || ''),
              isSearching: false
            };
          }
          return updated;
        });

        if (index === 0 && baseGuest.gstin && baseGuest.gstin.length >= 15) {
          handleSelectGstRate(12);
          toast({
            message: `🏢 Corporate guest (${baseGuest.companyName || 'B2B'})! Auto-filled details & enabled GST bill.`,
            type: 'success'
          });
        } else {
          toast({
            message: 'Returning guest details auto-filled!',
            type: 'success'
          });
        }

        // 2. Silently fetch past stays in background to populate frequent co-guests dropdown (non-blocking)
        if (index === 0) {
          axios.get(`${API}/api/guests/${baseGuest._id}`)
            .then(detailRes => {
              if (detailRes.data?.data?.stays) {
                const pastStays = detailRes.data.data.stays || [];
                const coGuestsMap = new Map();
                pastStays.forEach(stay => {
                  if (stay.guest && stay.guest._id !== baseGuest._id) coGuestsMap.set(stay.guest._id, stay.guest);
                  if (stay.coGuests) {
                    stay.coGuests.forEach(cg => {
                      if (cg && cg._id !== baseGuest._id) coGuestsMap.set(cg._id, cg);
                    });
                  }
                });
                setFrequentCoGuests(Array.from(coGuestsMap.values()));
              }
            })
            .catch(() => {});
        }
      } else {
        setGuests((prev) => {
          const updated = [...prev];

          updated[index].isSearching = false;

          return updated;
        });
      }
    } catch (err) {
      console.error(
        'Guest search failed:',
        err
      );

      setGuests((prev) => {
        const updated = [...prev];

        updated[index].isSearching = false;

        return updated;
      });
    }
  };

  const searchGuestRef = useRef(searchGuest);
  searchGuestRef.current = searchGuest;

  const debouncedSearch = useCallback(
    debounce((idx, mob) => searchGuestRef.current(idx, mob), 500),
    []
  );

  // =========================================================
  // GUEST CHANGE
  // =========================================================

  const handleGuestChange = (index, field, value) => {
    setGuests(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      
      if (field === 'mobileNumber') {
        updated[index]._id = null;
      }
      return updated;
    });

    const cleanDigits = String(value || '').replace(/\D/g, '');
    if (field === 'mobileNumber' && (cleanDigits.length === 10 || (String(value).startsWith('+') && cleanDigits.length >= 9))) {
      debouncedSearch(index, value);
    }
  };

  // =========================================================
  // IMAGE UPLOAD & DOCUMENT SCANNING HELPERS
  // =========================================================

  guestsRef.current = guests;

  // Helper: Safely apply extracted Aadhaar QR details into guest profile
  const applyAadhaarQrData = (guestIdx, qrData) => {
    if (!qrData) return;
    setGuests(prev => {
      const updated = [...prev];
      const g = { ...updated[guestIdx] };
      if (qrData.fullName) g.fullName = qrData.fullName;
      if (qrData.idProofNumber) {
        const isMasked = String(qrData.idProofNumber).includes('X');
        const hasFull12 = /^\d{4}\s?\d{4}\s?\d{4}$/.test(String(g.idProofNumber || '').trim());
        if (!isMasked || !hasFull12) {
          g.idProofNumber = qrData.idProofNumber;
        }
      }
      if (qrData.gender) g.gender = qrData.gender;
      if (qrData.dateOfBirth) g.dateOfBirth = qrData.dateOfBirth;
      if (qrData.address) g.address = qrData.address;
      g.idProofType = 'Aadhaar';
      g.isAadhaarVerified = true;
      g.aadhaarQrType = qrData.qrType || 'UIDAI Secure QR';
      g.aadhaarData = qrData;
      if (qrData.photoBase64) {
        g.photoBase64 = qrData.photoBase64;
      }
      updated[guestIdx] = g;
      return updated;
    });
  };

  // Helper: Safely apply AI Vision OCR details into guest profile
  const applyAiOcrDataToGuest = (guestIdx, side, aiData) => {
    if (!aiData || typeof aiData !== 'object') return [];
    const filled = [];
    setGuests(prev => {
      const updated = [...prev];
      const g = { ...updated[guestIdx] };
      // Do not overwrite official UIDAI QR verified data with OCR text
      if (!g.isAadhaarVerified) {
        if (aiData.fullName && (side === 'front' || !g.fullName)) {
          g.fullName = aiData.fullName;
          filled.push('Name');
        }
        if (aiData.idProofNumber && (side === 'front' || !g.idProofNumber || String(g.idProofNumber).includes('X'))) {
          g.idProofNumber = aiData.idProofNumber;
          filled.push('ID Number');
        }
        if (aiData.gender && (side === 'front' || !g.gender)) {
          const genLower = String(aiData.gender).toLowerCase();
          if (genLower.includes('fe') || genLower.includes('महिला')) g.gender = 'Female';
          else if (genLower.includes('ma') || genLower.includes('पुरुष')) g.gender = 'Male';
          else if (genLower.trim()) g.gender = 'Other';
          filled.push('Gender');
        }
        if (aiData.dateOfBirth && (side === 'front' || !g.dateOfBirth)) {
          g.dateOfBirth = aiData.dateOfBirth;
          filled.push('DOB');
        }
      }
      if (aiData.address && (side === 'back' || !g.address)) {
        g.address = aiData.address;
        filled.push('Address');
      }
      if (aiData.pincode && (side === 'back' || !g.pincode)) {
        g.pincode = aiData.pincode;
      }
      if (aiData.idProofType && !g.isAadhaarVerified) {
        g.idProofType = aiData.idProofType;
      } else if (!g.idProofType) {
        g.idProofType = 'Aadhaar';
      }
      updated[guestIdx] = g;
      return updated;
    });
    return filled;
  };

  /**
   * Optional AI Vision OCR helper (only runs when Super Admin has enabled AI Scanner for this property).
   * Verified Aadhaar QR (100% exact) always runs locally first.
   */
  const runInHouseOcrScan = async (index, side, _localSource, cloudImageUrl) => {
    if (!aiOcrEnabled || !cloudImageUrl) return [];
    setScanningOcr({ index, side });
    try {
      const currentGuest = guestsRef.current[index] || {};
      const ocrRes = await axios.post(`${API}/api/ocr/scan-id`, {
        imageUrl: cloudImageUrl,
        side,
        hostelId,
        idProofType: currentGuest.idProofType || 'Aadhaar'
      });
      if (ocrRes.data?.success && ocrRes.data?.data) {
        const filled = applyAiOcrDataToGuest(index, side, ocrRes.data.data);
        toast({
          message: filled.length > 0
            ? `✨ AI Auto-Filled: ${filled.join(' | ')}`
            : `✨ ${side === 'front' ? 'Front' : 'Back'} ID scanned!`,
          type: 'success'
        });
        return filled;
      }
      return [];
    } catch (ocrErr) {
      const isAiDisabled = ocrErr?.response?.data?.code === 'AI_OCR_DISABLED';
      if (!isAiDisabled) {
        console.warn('[CheckIn] AI OCR notice:', ocrErr?.response?.data?.message || ocrErr?.message);
      }
      return [];
    } finally {
      setScanningOcr({ index: null, side: null });
    }
  };

  const handleImageUpload = async (
    index,
    file,
    side = 'front',
    precomputedQrData = null
  ) => {
    if (!file) return;

    originalIdFilesRef.current[`${index}-${side}`] = file;

    // =========================================================
    // STEP 1: PARALLEL INSTANT QR SCAN ON UNCOMPRESSED FILE
    // Runs concurrently with compression & cloud upload (0ms UI wait!)
    // Back side holds the official Aadhaar QR; front side is uploaded instantly.
    // =========================================================
    let qrScanPromise = Promise.resolve(null);
    if (precomputedQrData) {
      applyAadhaarQrData(index, precomputedQrData);
      qrScanPromise = Promise.resolve({ success: true, data: precomputedQrData });
      toast({
        message: `🛡️ Verified Aadhaar QR Detected! Auto-filled details for ${precomputedQrData.fullName}.`,
        type: 'success'
      });
    } else if (side === 'back') {
      setScanningQr({ index, side: 'back' });
      qrScanPromise = scanAadhaarQrLazy(file, { side: 'back' })
        .catch((err) => {
          console.log('[CheckIn] Local QR scan notice:', err?.message);
          return null;
        });

      qrScanPromise.then((qrRes) => {
        if (qrRes && qrRes.success && qrRes.data) {
          applyAadhaarQrData(index, qrRes.data);
          toast({
            message: `🛡️ Verified Aadhaar QR Detected! Auto-filled details for ${qrRes.data.fullName}.`,
            type: 'success'
          });
        }
      }).finally(() => {
        setScanningQr({ index: null, side: null });
      });
    } else {
      // Front side: Do not block receptionist with "Scanning QR..." since Aadhaar QR is on back.
      // Perform a silent background check in case it's a full-sheet e-Aadhaar.
      qrScanPromise = scanAadhaarQrLazy(file, { side: 'front' })
        .then((qrRes) => {
          if (qrRes && qrRes.success && qrRes.data) {
            applyAadhaarQrData(index, qrRes.data);
            toast({
              message: `🛡️ Verified Aadhaar QR Detected! Auto-filled details for ${qrRes.data.fullName}.`,
              type: 'success'
            });
          }
          return qrRes;
        })
        .catch(() => null);
    }

    // =========================================================
    // STEP 2: CLOUD UPLOAD & BACKEND STORAGE
    // =========================================================
    // ⚡ Instant Optimistic UI Preview (0ms):
    // Image appears on screen immediately without waiting for network!
    const optimisticPreview = URL.createObjectURL(file);
    setGuests(prev => {
      const updated = [...prev];
      if (side === 'back') {
        updated[index] = { ...updated[index], idProofImageBack: optimisticPreview, localBackDataUrl: optimisticPreview };
      } else {
        updated[index] = { ...updated[index], idProofImage: optimisticPreview, localFrontDataUrl: optimisticPreview };
      }
      return updated;
    });

    setUploadingImage(true);

    try {
      // ⚡ High-speed non-blocking client compression:
      // Resizes heavy 12-48MP smartphone photos down to crisp ~180KB JPEG in <40ms
      // (10x faster upload, zero main-thread CPU freeze!)
      const compressedFile = await compressImageLazy(file);
      const formData = new FormData();
      formData.append('image', compressedFile);

      const res = await axios.post(`${API}/api/upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      const uploadedUrl = res.data.url;
      const resolvedUrl = getFullImageUrl(uploadedUrl);

      setGuests(prev => {
        const updated = [...prev];
        if (side === 'back') {
          updated[index] = { ...updated[index], idProofImageBack: resolvedUrl, localBackDataUrl: optimisticPreview };
        } else {
          updated[index] = { ...updated[index], idProofImage: resolvedUrl, localFrontDataUrl: optimisticPreview };
        }
        return updated;
      });
      setUploadingImage(false);

      // Check if early QR scan succeeded
      const qrRes = await qrScanPromise;
      const qrProcessed = Boolean(qrRes && qrRes.success && qrRes.data);

      // =========================================================
      // STEP 3: IN-HOUSE LOCAL OCR FALLBACK (Zero 3rd-party AI needed)
      // =========================================================
      if (!qrProcessed) {
        await runInHouseOcrScan(index, side, file, resolvedUrl || uploadedUrl);
      }

    } catch (err) {
      console.error('Image upload failed:', err);
      // Clean up optimistic preview if network upload failed
      setGuests(prev => {
        const updated = [...prev];
        if (side === 'back') {
          updated[index] = { ...updated[index], idProofImageBack: '', localBackDataUrl: '' };
        } else {
          updated[index] = { ...updated[index], idProofImage: '', localFrontDataUrl: '' };
        }
        return updated;
      });
      toast({
        message: 'Failed to upload image. Please check network and retry.',
        type: 'error'
      });
    } finally {
      setUploadingImage(false);
    }
  };

  // Re-scan Aadhaar QR code from already uploaded image
  const handleManualScanAadhaarQr = async (guestIdx, imageSrc, sideName = 'front') => {
    if (!imageSrc) return;
    setScanningQr({ index: guestIdx, side: sideName });
    try {
      const curGuest = guestsRef.current[guestIdx] || guests[guestIdx] || {};
      const preferredLocalSrc = sideName === 'front'
        ? (curGuest.localFrontDataUrl || getFullImageUrl(imageSrc))
        : (curGuest.localBackDataUrl || getFullImageUrl(imageSrc));

      const originalFile = originalIdFilesRef.current[`${guestIdx}-${sideName}`];
      let res = await scanAadhaarQrLazy(originalFile || preferredLocalSrc, { side: sideName });
      let foundOnOtherSide = false;

      // If not found on this side, check if the other side of the ID has an image uploaded!
      if (!res || !res.success) {
        const otherSideName = sideName === 'front' ? 'back' : 'front';
        const otherSideSrc = sideName === 'front'
          ? (curGuest.localBackDataUrl || curGuest.idProofImageBack)
          : (curGuest.localFrontDataUrl || curGuest.idProofImage);
        if (otherSideSrc) {
          const otherKey = `${guestIdx}-${otherSideName}`;
          const otherRes = await scanAadhaarQrLazy(originalIdFilesRef.current[otherKey] || getFullImageUrl(otherSideSrc), { side: otherSideName });
          if (otherRes && otherRes.success) {
            res = otherRes;
            foundOnOtherSide = true;
          }
        }
      }

      if (res && res.success && res.data) {
        applyAadhaarQrData(guestIdx, res.data);
        toast({
          message: foundOnOtherSide
            ? `🛡️ Aadhaar QR found on ${sideName === 'front' ? 'Back' : 'Front'} ID! Auto-filled details for ${res.data.fullName}.`
            : `🛡️ Verified Aadhaar QR Detected! Auto-filled details for ${res.data.fullName}.`,
          type: 'success'
        });
      } else {
        setScanningQr({ index: null, side: null });
        const cloudImageSrc = (!preferredLocalSrc || preferredLocalSrc.startsWith('blob:'))
          ? getFullImageUrl(imageSrc || (sideName === 'front' ? curGuest.idProofImage : curGuest.idProofImageBack))
          : preferredLocalSrc;
        const filledFields = await runInHouseOcrScan(guestIdx, sideName, originalFile || preferredLocalSrc, cloudImageSrc);
        if (filledFields.length > 0) return;

        toast({
          message: res?.message || 'No readable Aadhaar QR code or clear text found in this photo.',
          type: 'info'
        });
      }
    } catch (err) {
      console.warn('QR scan error:', err);
      toast({ message: 'Error reading ID image.', type: 'error' });
    } finally {
      setScanningQr({ index: null, side: null });
    }
  };

  // =========================================================
  // CLIPBOARD PASTE HANDLER
  // =========================================================

  const handlePasteImage = async (index, side = 'front') => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        toast({ message: 'Clipboard access not supported. Use Ctrl+V or upload.', type: 'error' });
        return;
      }
      const clipboardItems = await navigator.clipboard.read();
      let imageBlob = null;
      for (const item of clipboardItems) {
        for (const type of item.types) {
          if (type.startsWith('image/')) {
            imageBlob = await item.getType(type);
            break;
          }
        }
        if (imageBlob) break;
      }

      if (!imageBlob) {
        toast({ message: 'No image in clipboard! Copy image on WhatsApp first.', type: 'error' });
        return;
      }

      const file = new File([imageBlob], `pasted-${Date.now()}.jpg`, { type: imageBlob.type || 'image/jpeg' });
      await handleImageUpload(index, file, side);
    } catch (err) {
      console.error('Clipboard paste failed:', err);
      toast({ message: 'Could not access clipboard. Please allow clipboard permissions.', type: 'error' });
    }
  };

  // Global Ctrl+V listener on Step 2 to paste image into ID
  useEffect(() => {
    if (step !== 2) return;

    const handleWindowPaste = async (e) => {
      if (['INPUT', 'TEXTAREA'].includes(e.target?.tagName)) return;

      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (file) {
            const primary = guestsRef.current[0] || {};
            let targetSide = 'front';
            if (primary.idProofImage && !primary.idProofImageBack) {
              targetSide = 'back';
            }
            toast({ message: `Pasting image from clipboard into ${targetSide.toUpperCase()} ID...`, type: 'info' });
            await handleImageUpload(0, file, targetSide);
            break;
          }
        }
      }
    };

    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [step]);

  // =========================================================
  // DOCUMENT AUTO-CROP & ENHANCE MODAL
  // =========================================================

  const handleOpenCropModal = (guestIndex, side, imageSrc) => {
    if (!imageSrc) return;
    setCropModalData({
      isOpen: true,
      index: guestIndex,
      side,
      imageSrc: getFullImageUrl(imageSrc)
    });
  };

  const handleApplyCropResult = async (croppedFile, croppedDataUrl) => {
    const { index, side } = cropModalData;
    if (!croppedFile) return;

    try {
      setUploadingImage(true);
      const compressedFile = await compressImageLazy(croppedFile);
      const formData = new FormData();
      formData.append('image', compressedFile);

      // Start QR scan concurrently on the cropped image
      const qrScanPromise = scanAadhaarQrLazy(croppedFile, { side }).catch(() => null);

      const res = await axios.post(`${API}/api/upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      const resolvedUrl = getFullImageUrl(res.data.url);
      setGuests(prev => {
        const updated = [...prev];
        if (side === 'back') {
          updated[index] = { ...updated[index], idProofImageBack: resolvedUrl, localBackDataUrl: croppedDataUrl };
        } else {
          updated[index] = { ...updated[index], idProofImage: resolvedUrl, localFrontDataUrl: croppedDataUrl };
        }
        return updated;
      });

      setUploadingImage(false);

      // Check if cropped image has readable QR code
      const qrRes = await qrScanPromise;
      const qrProcessed = Boolean(qrRes && qrRes.success && qrRes.data);

      if (qrProcessed) {
        applyAadhaarQrData(index, qrRes.data);
        toast({
          message: `🛡️ Verified Aadhaar QR Detected on cropped card! Auto-filled for ${qrRes.data.fullName}.`,
          type: 'success'
        });
      } else {
        const filled = await runInHouseOcrScan(index, side, croppedFile, croppedDataUrl || resolvedUrl);
        if (!filled.length) {
          toast({
            message: `✨ Enhanced & Cleaned ${side === 'front' ? 'Front' : 'Back'} ID Card successfully!`,
            type: 'success'
          });
        }
      }
    } catch (err) {
      toast({
        message: 'Failed to save cropped image: ' + err.message,
        type: 'error'
      });
    } finally {
      setUploadingImage(false);
      setScanningOcr({ index: null, side: null });
    }
  };

  const handleQuickRotate = async (guestIdx, side, deg = 90) => {
    const curGuest = guests[guestIdx];
    const imageSrc = side === 'front' ? curGuest?.idProofImage : curGuest?.idProofImageBack;
    if (!imageSrc) return;

    try {
      setUploadingImage(true);
      const { loadImage, rotateCanvas, canvasToFile } = await import('../../utils/documentEnhancer');
      const img = await loadImage(getFullImageUrl(imageSrc));
      const baseCanvas = document.createElement('canvas');
      baseCanvas.width = img.naturalWidth || img.width;
      baseCanvas.height = img.naturalHeight || img.height;
      const bCtx = baseCanvas.getContext('2d');
      bCtx.drawImage(img, 0, 0);

      const rotCanvas = rotateCanvas(baseCanvas, deg);

      const res = await canvasToFile(rotCanvas, 'rotated_id.jpg', 0.92);
      const rotDataUrl = rotCanvas.toDataURL('image/jpeg', 0.92);
      const formData = new FormData();
      formData.append('image', res.file);
      const uploadRes = await axios.post(`${API}/api/upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      const newUrl = getFullImageUrl(uploadRes.data.url);
      setGuests(prev => {
        const updated = [...prev];
        if (side === 'back') {
          updated[guestIdx] = { ...updated[guestIdx], idProofImageBack: newUrl, localBackDataUrl: rotDataUrl };
        } else {
          updated[guestIdx] = { ...updated[guestIdx], idProofImage: newUrl, localFrontDataUrl: rotDataUrl };
        }
        return updated;
      });

      setUploadingImage(false);

      // If ID details are not yet verified, attempt scanning rotated image!
      if (!curGuest.isAadhaarVerified) {
        const qrRes = await scanAadhaarQrLazy(res.file, { side }).catch(() => null);
        if (qrRes && qrRes.success && qrRes.data) {
          applyAadhaarQrData(guestIdx, qrRes.data);
          toast({
            message: `🛡️ Verified Aadhaar QR Detected on rotated image! Auto-filled for ${qrRes.data.fullName}.`,
            type: 'success'
          });
          return;
        } else {
          const filled = await runInHouseOcrScan(guestIdx, side, res.file, rotDataUrl || newUrl);
          if (filled.length > 0) return;
        }
      }

      toast({ message: `Rotated ${side.toUpperCase()} ID 90°!`, type: 'success' });
    } catch (err) {
      toast({ message: 'Failed to rotate: ' + err.message, type: 'error' });
    } finally {
      setUploadingImage(false);
      setScanningOcr({ index: null, side: null });
    }
  };

  // =========================================================
  // WHATSAPP PHOTO ATTACHMENT & CONNECTION
  // =========================================================

  const handleApplyWhatsAppPhoto = async (index, imageUrl, side, mediaId) => {
    try {
      const resolvedUrl = getFullImageUrl(imageUrl);

      setGuests(prev => {
        const updated = [...prev];
        if (side === 'back') {
          updated[index] = { ...updated[index], idProofImageBack: resolvedUrl };
        } else {
          updated[index] = { ...updated[index], idProofImage: resolvedUrl };
        }
        return updated;
      });

      if (mediaId) {
        axios.put(`${API}/api/whatsapp/mark-used/${mediaId}`).catch(() => {});
        setWaRecentMedia(prev => prev.map(m => m._id === mediaId ? { ...m, status: 'used' } : m));

        // Auto-fill guest mobile ONLY if photo was sent by an external guest phone (NEVER hotel/reception's own phone!)
        const mediaObj = waRecentMedia.find(m => m._id === mediaId);
        const rawSender = (mediaObj?.senderPhone || '').replace(/\D/g, '');
        const isLidSender = rawSender.length > 13 || rawSender.startsWith('155');
        const clean10 = !isLidSender && rawSender.length >= 10 ? rawSender.slice(-10) : '';
        const ownPhones10 = new Set(
          [
            waPhone,
            propertyData?.contactNumber,
            activeHostel?.contactNumber,
            activeHostel?.owner?.phone,
            selectedRoomDetails?.hostel?.contactNumber,
            user?.phone
          ]
            .map((p) => String(p || '').replace(/\D/g, '').slice(-10))
            .filter((p) => p.length === 10)
        );
        const isReceptionOrSelf =
          mediaObj?.senderName === 'Reception Phone' ||
          (clean10 && ownPhones10.has(clean10));
        if (clean10 && !isReceptionOrSelf && !(guestsRef.current[index]?.mobileNumber || '').trim()) {
          setGuests(prev => {
            const updated = [...prev];
            if (updated[index] && !updated[index].mobileNumber) {
              updated[index] = { ...updated[index], mobileNumber: clean10 };
            }
            return updated;
          });
          searchGuest(index, clean10);
        }
      }

      toast({ message: `Image attached from WhatsApp to ${side === 'front' ? 'Front ID' : 'Back ID'}!`, type: 'success' });

      // 1. Fast Local Aadhaar Secure QR Scanner
      let qrProcessed = false;
      setScanningQr({ index, side });
      try {
        const qrRes = await scanAadhaarQrLazy(resolvedUrl, { side });
        if (qrRes && qrRes.success && qrRes.data) {
          applyAadhaarQrData(index, qrRes.data);
          qrProcessed = true;
          toast({
            message: `🛡️ Verified Aadhaar QR from WhatsApp! Auto-filled details for ${qrRes.data.fullName}.`,
            type: 'success'
          });
        }
      } catch (qrErr) {
        console.log('WhatsApp QR scan note:', qrErr);
      } finally {
        setScanningQr({ index: null, side: null });
      }

      // 2. Run in-house browser OCR fallback automatically (zero 3rd-party AI required!)
      if (!qrProcessed) {
        await runInHouseOcrScan(index, side, resolvedUrl || imageUrl, resolvedUrl || imageUrl);
      }
    } catch (err) {
      console.error('Failed to attach WhatsApp image:', err);
    }
  };

  const handleStartWhatsApp = async (forceReset = false) => {
    if (loadingWa || !hostelId) return;
    setLoadingWa(true);
    try {
      const res = await axios.post(`${API}/api/whatsapp/connect`, { hostelId, forceReset: Boolean(forceReset) });
      if (res.data?.success) {
        setWaStatus(res.data.data.status);
        if (res.data.data.qr) setWaQr(res.data.data.qr);
        setWaPairing(!!res.data.data.pairing);
        if (res.data.data.status === 'connected') {
          setWaPhone(res.data.data.phone || '');
          toast({ message: 'WhatsApp already active!', type: 'success' });
        } else if (res.data.data.qr) {
          toast({ message: 'WhatsApp QR generated! Scan with phone camera.', type: 'info' });
        }
      }
    } catch (err) {
      if (!waPairingCode && waStatus !== 'connected') {
        toast({ message: err.response?.data?.message || 'Failed to start WhatsApp', type: 'error' });
      }
    } finally {
      setLoadingWa(false);
    }
  };

  const handleRequestPairingCode = async (e) => {
    if (e) e.preventDefault();
    if (!hostelId) {
      toast({ message: 'Hostel ID is required', type: 'error' });
      return;
    }
    const cleanPhone = waPairingPhone.replace(/[^0-9]/g, '');
    if (!cleanPhone || cleanPhone.length < 10) {
      toast({ message: 'Please enter a valid 10-digit phone number', type: 'error' });
      return;
    }
    setLoadingPairingCode(true);
    try {
      const res = await axios.post(`${API}/api/whatsapp/pairing-code`, {
        hostelId,
        phoneNumber: cleanPhone
      });
      if (res.data?.success && res.data.data?.pairingCode) {
        setWaPairingCode(res.data.data.pairingCode);
        setWaStatus('connecting');
        toast({ message: 'Pairing code generated! Check your phone notification or enter the code in WhatsApp.', type: 'success' });
      } else if (res.data?.data?.alreadyConnected) {
        setWaStatus('connected');
        setWaPhone(res.data.data.phone || '');
        toast({ message: 'WhatsApp already connected!', type: 'success' });
      } else {
        toast({ message: res.data?.message || 'Could not generate pairing code', type: 'error' });
      }
    } catch (err) {
      console.error('Pairing code request error:', err);
      toast({ message: err.response?.data?.message || 'Failed to request pairing code. Make sure phone number is correct.', type: 'error' });
    } finally {
      setLoadingPairingCode(false);
    }
  };

  const handleDisconnectWhatsApp = async () => {
    if (!window.confirm('Are you sure you want to disconnect WhatsApp?')) return;
    setLoadingWa(true);
    try {
      await axios.post(`${API}/api/whatsapp/disconnect`, { hostelId });
      setWaStatus('disconnected');
      setWaPhone('');
      setWaQr(null);
      setWaPairing(false);
      setWaPairingCode('');
      setWaRecentMedia([]);
      setWaPickerOpen(false);
      setWaPreviewImage(null);
      setWaConnectTab('code');
      toast({ message: 'WhatsApp disconnected successfully. Media cleared.', type: 'info' });
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Failed to disconnect WhatsApp', type: 'error' });
    } finally {
      setLoadingWa(false);
    }
  };

  const handleOpenWaPicker = (index, side) => {
    setWaPickerTarget({ index, side });
    setWaPickerOpen(true);
  };

  const handleRefreshWaMedia = async () => {
    if (!hostelId) return;
    setSyncingWaMedia(true);
    try {
      const res = await axios.get(`${API}/api/whatsapp/recent-media?hostelId=${encodeURIComponent(hostelId)}&limit=1000&_t=${Date.now()}`);
      if (res.data?.success) {
        const rawMedia = res.data.data || [];
        const sorted = [...rawMedia].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        setWaRecentMedia(sorted);
        if (res.data.whatsappStatus) {
          setWaStatus(res.data.whatsappStatus);
        }
        if (res.data.lastError !== undefined) {
          setWaLastError(res.data.lastError || '');
        }
        if (res.data.phone) {
          setWaPhone(res.data.phone);
        }
        toast({ message: `Synced! ${sorted.length} WhatsApp photo(s) available.`, type: 'success' });
      }
    } catch (_) {
      toast({ message: 'Failed to refresh WhatsApp photos', type: 'error' });
    } finally {
      setSyncingWaMedia(false);
    }
  };

  const [cleaningWaMedia, setCleaningWaMedia] = useState(false);

  const handleCleanupUnusedWaMedia = async () => {
    if (!window.confirm('Are you sure you want to delete all unused WhatsApp photos? Any ID photos already saved to checked-in guests will remain completely safe.')) {
      return;
    }
    setCleaningWaMedia(true);
    try {
      const res = await axios.post(`${API}/api/whatsapp/cleanup-unused`, { forceAll: true, hostelId });
      if (res.data?.success) {
        setWaRecentMedia([]);
        toast({
          message: `Cleaned up! Removed ${res.data.data?.deletedDbCount || 0} unused photos.`,
          type: 'success'
        });
        await handleRefreshWaMedia();
      }
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Failed to clean unused photos', type: 'error' });
    } finally {
      setCleaningWaMedia(false);
    }
  };

  // =========================================================
  // HANDLE SUBMIT
  // =========================================================

  const handleSubmit = async () => {
    if (isCurrentPropertyExpired) {
      toast({
        message: 'Subscription plan has expired for this property. Check-in cannot be completed until renewed.',
        type: 'error'
      });
      return;
    }

    setLoading(true);

    try {
      // =====================================================
      // 1. VALIDATE HOSTEL
      // =====================================================

      if (!hostelId) {
        toast({
          message:
            'Hostel could not be identified. Please select a hostel and room.',
          type: 'error'
        });

        setLoading(false);
        return;
      }

      console.log(
        'Selected Hostel ID:',
        hostelId
      );

      console.log(
        'Selected Room:',
        selectedRoomDetails
      );

      // =====================================================
      // 2. GUEST UPSERT (PRIMARY & CO-GUESTS IN PARALLEL)
      // =====================================================

      const sanitizeGuestPayload = (rawGuest) => {
        const {
          isSearching: _ps,
          localFrontDataUrl: _lf,
          localBackDataUrl: _lb,
          ...clean
        } = rawGuest;
        return clean;
      };

      const saveOrUpdateGuest = async (rawGuest) => {
        const clean = sanitizeGuestPayload({ ...rawGuest, hostel: hostelId });
        if (clean._id) {
          try {
            const updateRes = await axios.put(`${API}/api/guests/${clean._id}`, clean);
            return updateRes.data?.data?._id || clean._id;
          } catch (_) {
            return clean._id;
          }
        } else {
          // Backend POST /api/guests automatically performs an atomic search by mobile/idProofNumber
          // and updates existing record or creates a new one, returning the resolved guest _id!
          const createRes = await axios.post(`${API}/api/guests`, clean);
          return createRes.data?.data?._id;
        }
      };

      const validCoGuests = guests.slice(1).filter(cg => cg && cg.fullName && cg.fullName.trim() !== '');

      const [pGuestId, ...coGuestIds] = await Promise.all([
        saveOrUpdateGuest(guests[0]),
        ...validCoGuests.map(cg => saveOrUpdateGuest(cg))
      ]);

      // =====================================================
      // 4. CHECK-IN / CHECK-OUT DATE
      // =====================================================

      const checkInDate = (stayInfo.isBackdated && stayInfo.checkInDate)
        ? new Date(stayInfo.checkInDate)
        : new Date();

      const expectedOut = new Date(checkInDate.getTime());

      const days = Number(stayInfo.durationDays) || 0;
      const hours = Number(stayInfo.durationHours) || 0;
      const effDays = (days === 0 && hours === 0) ? 1 : days;

      if (stayInfo.isMorningCheckout) {
        const morningDays = Math.max(1, effDays);
        if (checkInDate.getHours() < 6) {
          expectedOut.setHours(10, 0, 0, 0); // 10:00 AM sharp today
        } else {
          expectedOut.setDate(checkInDate.getDate() + morningDays);
          expectedOut.setHours(10, 0, 0, 0); // 10:00 AM sharp on checkout day
        }
      } else {
        expectedOut.setDate(expectedOut.getDate() + effDays);
        expectedOut.setHours(expectedOut.getHours() + hours);
      }

      // =====================================================
      // 5. CREATE STAY
      // =====================================================

      const isPastCheckout = Boolean(stayInfo.isBackdated && stayInfo.isAlreadyCheckedOut);
      const actualOutIso = isPastCheckout
        ? (stayInfo.actualCheckOutDate ? new Date(stayInfo.actualCheckOutDate).toISOString() : expectedOut.toISOString())
        : undefined;

      const finalExpectedOut = isPastCheckout && actualOutIso ? new Date(actualOutIso) : expectedOut;

      // Duration label calculation (accurately reflect backdated checkout if set)
      const diffMs = isPastCheckout && actualOutIso
        ? Math.max(0, new Date(actualOutIso) - checkInDate)
        : Math.max(0, finalExpectedOut - checkInDate);
      const diffHrs = Math.max(1, Math.round(diffMs / (1000 * 60 * 60)));
      const diffDays = Math.floor(diffHrs / 24);
      const remHrs = diffHrs % 24;
      const calculatedPastDur = diffDays > 0 ? (remHrs > 0 ? `${diffDays}d ${remHrs}h` : `${diffDays}d`) : `${diffHrs}h`;

      const durLabel = isPastCheckout
        ? calculatedPastDur
        : (stayInfo.isMorningCheckout 
            ? `${Math.max(1, effDays)}d (10 AM)`
            : (effDays > 0 && hours > 0) ? `${effDays}d ${hours}h` : effDays > 0 ? `${effDays}d (24h)` : `${hours}h`);

      // Validate Mixed Payment if selected
      const initialPay = Number(stayInfo.paidAmount) || 0;
      if (stayInfo.paymentMethod === 'Mixed' && initialPay > 0) {
        const valRes = validateSplitPayment(stayInfo.paymentMethod, initialPay, stayInfo.splitBreakdown);
        if (!valRes.isValid) {
          toast({ message: valRes.error, type: 'error' });
          setLoading(false);
          return;
        }
      }

      const stayPayload = {
        guest: pGuestId,

        coGuests: coGuestIds,

        room: stayInfo.room,

        hostel: hostelId,

        durationOption: durLabel,

        occupants:
          stayInfo.occupants,

        totalAmount:
          Number(stayInfo.totalAmount) || 0,

        initialPaymentAmount: initialPay,

        paymentMethod:
          stayInfo.paymentMethod,

        splitPayments: buildSplitPayments(
          stayInfo.paymentMethod,
          initialPay,
          stayInfo.splitBreakdown,
          'Advance Payment'
        ),

        commissionTo:
          stayInfo.commissionTo,

        commissionPhone:
          stayInfo.commissionPhone || '',

        commissionAmount:
          Number(
            stayInfo.commissionAmount
          ) || 0,

        checkInDate: checkInDate.toISOString(),

        expectedCheckOutDate: finalExpectedOut.toISOString(),

        isAlreadyCheckedOut: isPastCheckout,

        actualCheckOutDate: actualOutIso,

        gstApplied: stayInfo.gstType !== 'none' && Number(stayInfo.gstRate ?? 12) > 0,

        gstType: stayInfo.gstType || 'none',

        gstRate: stayInfo.gstType !== 'none' ? Number(stayInfo.gstRate ?? 12) : 0,

        taxAmount: (() => {
          if (stayInfo.gstType === 'none') return 0;
          const r = Number(stayInfo.gstRate ?? 12);
          if (r <= 0) return 0;
          if (stayInfo.gstType === 'exclusive') {
            return Math.round((Number(stayInfo.basePrice || stayInfo.totalAmount) * r) / 100);
          } else {
            const tot = Number(stayInfo.totalAmount) || 0;
            const taxable = Math.round((tot / (1 + r / 100)) * 100) / 100;
            return Math.round((tot - taxable) * 100) / 100;
          }
        })(),

        companyName: (guests[0]?.companyName || '').trim(),
        gstin: (guests[0]?.gstin || '').trim().toUpperCase(),
        billingAddress: (guests[0]?.address || '').trim(),
        reservationId: linkedReservation?._id || undefined
      };

      console.log(
        'Stay Payload:',
        stayPayload
      );

      // =====================================================
      // 5B. MULTI-ROOM GROUP CHECK-IN
      // =====================================================
      if (isGroupMode && groupSelectedRooms.length > 0) {
        const userTotalAmount = stayInfo.gstType === 'exclusive'
          ? (Number(stayInfo.basePrice || stayInfo.totalAmount) || 0)
          : (Number(stayInfo.totalAmount) || 0);
        const roomDays = Math.max(1, Number(stayInfo.durationDays) || 1);
        const standardTotal = groupSelectedRooms.reduce((sum, rId) => {
          const rDoc = rooms.find(r => r._id === rId);
          return sum + (Number(rDoc?.price24h) || 0) * roomDays;
        }, 0);

        const roomCount = groupSelectedRooms.length;
        const basePerRoom = roomCount > 0 ? Math.floor(userTotalAmount / roomCount) : 0;
        const remainder = userTotalAmount - (basePerRoom * roomCount);

        const reservedRatesMap = new Map();
        if (Array.isArray(linkedReservation?.roomRates)) {
          linkedReservation.roomRates.forEach((rr) => {
            const id = rr?.room?._id || rr?.room;
            if (id && Number(rr.ratePerNight) > 0) {
              reservedRatesMap.set(String(id), Number(rr.ratePerNight) * roomDays);
            }
          });
        }
        const allRoomsHaveReservedRate = roomCount > 0 && groupSelectedRooms.every((rId) => (reservedRatesMap.get(String(rId)) || 0) > 0);
        const reservedTotal = allRoomsHaveReservedRate
          ? groupSelectedRooms.reduce((sum, rId) => sum + (reservedRatesMap.get(String(rId)) || 0), 0)
          : 0;

        // Check if every selected room has a configured price24h > 0 to avoid ₹0 allocation skews
        const allRoomsHaveValidPrice = groupSelectedRooms.every(rId => {
          const doc = rooms.find(r => r._id === rId);
          return (Number(doc?.price24h) || 0) > 0;
        });

        let allocatedTotal = 0;
        const roomsPayload = groupSelectedRooms.map((rId, idx) => {
          const rDoc = rooms.find(r => r._id === rId);
          const assignment = groupRoomAssignments[rId] || { sameAsBooker: true };
          const guestData = (idx === 0 || assignment.sameAsBooker) ? {
            fullName: guests[0]?.fullName,
            mobileNumber: guests[0]?.mobileNumber,
            idProofType: guests[0]?.idProofType,
            idProofNumber: guests[0]?.idProofNumber,
            address: guests[0]?.address
          } : {
            fullName: assignment.guestName || guests[0]?.fullName,
            mobileNumber: assignment.guestMobile || guests[0]?.mobileNumber,
            idProofType: 'Other',
            address: guests[0]?.address
          };

          let roomRate = 0;
          if (userTotalAmount > 0) {
            if (allRoomsHaveReservedRate && reservedTotal > 0) {
              const resRate = reservedRatesMap.get(String(rId)) || 0;
              if (idx === roomCount - 1) {
                roomRate = Math.max(1, Math.round((userTotalAmount - allocatedTotal) * 100) / 100);
              } else {
                roomRate = Math.max(1, Math.round(((resRate / reservedTotal) * userTotalAmount) * 100) / 100);
                allocatedTotal += roomRate;
              }
            } else if (standardTotal > 0 && allRoomsHaveValidPrice) {
              const stdRate = (Number(rDoc?.price24h) || 0) * roomDays;
              if (idx === roomCount - 1) {
                roomRate = Math.max(1, userTotalAmount - allocatedTotal);
              } else {
                roomRate = Math.max(1, Math.round((stdRate / standardTotal) * userTotalAmount));
                allocatedTotal += roomRate;
              }
            } else {
              // Dynamic price or missing room rates: divide agreed group total equally across rooms
              roomRate = (idx === roomCount - 1) ? (basePerRoom + remainder) : basePerRoom;
            }
          }

          return {
            room: rId,
            rate: roomRate,
            occupants: 1,
            guest: guestData
          };
        });

        const initialPay = Number(stayInfo.paidAmount) || 0;
        const splitPayments = stayInfo.paymentMethod === 'Mixed' && initialPay > 0
          ? buildSplitPayments(stayInfo.paymentMethod, initialPay, stayInfo.splitBreakdown, 'Advance Payment')
          : undefined;

        const resolvedGroupName = (groupName && groupName.trim()) || `${(guests[0]?.companyName || guests[0]?.fullName || 'Group').trim()}'s Group`;

        const groupPayload = {
          hostel: hostelId,
          groupName: resolvedGroupName,
          groupType: groupType || 'Corporate',
          checkInDate: checkInDate.toISOString(),
          expectedCheckOutDate: finalExpectedOut.toISOString(),
          durationOption: durLabel,
          isAlreadyCheckedOut: isPastCheckout,
          actualCheckOutDate: actualOutIso,
          primaryGuest: {
            fullName: guests[0]?.fullName,
            mobileNumber: guests[0]?.mobileNumber,
            email: guests[0]?.email,
            idProofType: guests[0]?.idProofType,
            idProofNumber: guests[0]?.idProofNumber,
            address: guests[0]?.address,
            companyName: guests[0]?.companyName,
            gstin: guests[0]?.gstin,
            billingAddress: guests[0]?.address
          },
          rooms: roomsPayload,
          initialPaymentAmount: initialPay,
          paymentMethod: stayInfo.paymentMethod === 'Mixed' ? 'Mixed' : stayInfo.paymentMethod,
          splitPayments,
          gstApplied: stayInfo.gstType !== 'none' && Number(stayInfo.gstRate ?? 12) > 0,
          gstType: stayInfo.gstType || 'none',
          gstRate: stayInfo.gstType !== 'none' ? Number(stayInfo.gstRate ?? 12) : 0,
          companyName: (guests[0]?.companyName || '').trim(),
          gstin: (guests[0]?.gstin || '').trim().toUpperCase(),
          billingAddress: (guests[0]?.address || '').trim(),
          commissionTo: stayInfo.commissionTo,
          commissionPhone: stayInfo.commissionPhone || '',
          commissionAmount: Number(stayInfo.commissionAmount) || 0,
          reservationId: linkedReservation?._id || undefined,
          notes: (linkedReservation?.specialRequests || linkedReservation?.notes || '').trim()
        };

        const groupRes = await axios.post(`${API}/api/stays/group-checkin`, groupPayload);

        sessionStorage.removeItem('checkin_step');
        sessionStorage.removeItem('checkin_stayInfo');
        sessionStorage.removeItem('checkin_guests');
        sessionStorage.removeItem('checkin_prefill_guest');
        setPrefilledProfile(null);
        setLinkedReservation(null);
        if (location.search.includes('reservationId')) {
          navigate('/checkin', { replace: true });
        }
        apiCache.invalidate();

        const createdStays = groupRes.data?.data?.stays || [];
        const leaderStay = createdStays[0] || stayPayload;
        setCreatedGroupStays(createdStays);
        setCreatedStayData(leaderStay);

        toast({
          message: `Group Check-In successful for ${groupSelectedRooms.length} rooms!`,
          type: 'success'
        });

        setStayInfo(p => ({ ...p, room: leaderStay.room?._id || leaderStay.room }));
        setGrcModalOpen(true);
        setLoading(false);
        return;
      }

      const stayRes = await axios.post(
        `${API}/api/stays`,
        stayPayload
      );
      setCreatedGroupStays([]);

      // =====================================================
      // 6. CLEAR SESSION
      // =====================================================

      sessionStorage.removeItem(
        'checkin_step'
      );

      sessionStorage.removeItem(
        'checkin_stayInfo'
      );

      sessionStorage.removeItem(
        'checkin_guests'
      );
      sessionStorage.removeItem(
        'checkin_prefill_guest'
      );
      setPrefilledProfile(null);
      setLinkedReservation(null);
      if (location.search.includes('reservationId')) {
        navigate('/checkin', { replace: true });
      }

      // =====================================================
      // 7. SUCCESS & GUEST REGISTRATION CARD (GRC)
      // =====================================================

      // Invalidate caches across the app so RoomsView, Dashboard, and CheckoutList show new stay immediately
      apiCache.invalidate();

      const createdStay = stayRes.data?.data || stayPayload;
      setCreatedStayData(createdStay);

      toast({
        message: `Check-In successful for Room ${selectedRoomDetails?.roomNumber || createdStay?.room?.roomNumber || ''}`,
        type: 'success'
      });
      window.dispatchEvent(new CustomEvent('voiceCheckInSubmitResult', { detail: { success: true } }));

      // Trigger GRC modal for 1-click printing & physical signing!
      setGrcModalOpen(true);
    } catch (err) {
      console.error(
        'Check-in failed:',
        err
      );

      console.error(
        'Backend response:',
        err.response?.data
      );

      const errMsg = err.response?.data?.message || 'Check-in failed.';
      toast({
        message: errMsg,
        type: 'error'
      });
      window.dispatchEvent(new CustomEvent('voiceCheckInSubmitResult', { detail: { success: false, message: errMsg } }));
    } finally {
      setLoading(false);
    }
  };

  // =========================================================
  // VALIDATION
  // =========================================================

  const selectedRoomConflict = useMemo(() => {
    if (isGroupMode) {
      return groupSelectedRooms.map((id) => roomReservationConflictMap[id]).find(Boolean) || null;
    }
    return stayInfo.room ? roomReservationConflictMap[stayInfo.room] || null : null;
  }, [isGroupMode, groupSelectedRooms, stayInfo.room, roomReservationConflictMap]);

  const isStep1Valid =
    (isGroupMode
      ? groupSelectedRooms.length > 0 && groupSelectedRooms.every((id) => rooms.some((r) => r._id === id))
      : Boolean(selectedRoomDetails)) &&
    !selectedRoomConflict &&
    (
      Number(stayInfo.durationDays) > 0 ||
      Number(stayInfo.durationHours) > 0 ||
      Boolean(stayInfo.isMorningCheckout) ||
      Boolean(stayInfo.isBackdated && stayInfo.isAlreadyCheckedOut && stayInfo.actualCheckOutDate)
    ) &&
    stayInfo.occupants >= 1 &&
    stayInfo.totalAmount !== '';

  const isStep2Valid = guests.every((g, idx) => {
    // Every guest must have a name
    if (!g.fullName || !g.fullName.trim()) return false;
    const cleanMobile = (g.mobileNumber || '').replace(/\D/g, '');
    if (g.isForeignGuest) {
      // Foreign / International Guest FRRO Mandatory Checks:
      if (idx === 0 && cleanMobile.length < 7 && !(g.email || '').trim()) return false;
      if (idx === 0 && !(g.nationality || '').trim()) return false;
      if (idx === 0 && !((g.passportNumber || g.idProofNumber || '').trim())) return false;
      if (idx === 0 && !(g.passportExpiry || '').trim()) return false;
      if (idx === 0 && !(g.arrivedFrom || '').trim()) return false;
      if (idx === 0 && !(g.purposeOfVisit || '').trim()) return false;
      const visaExempt = ['Nepal/Bhutan Exempt', 'OCI'].includes(g.visaType);
      if (idx === 0 && !visaExempt && (!(g.visaNumber || '').trim() || !(g.visaType || '').trim())) return false;
      return true;
    }
    // Indian Guest: primary guest MUST have a valid 10-digit mobile
    if (idx === 0 && cleanMobile.length !== 10) return false;
    return true;
  });

  const voiceSubmitRef = useRef(null);
  voiceSubmitRef.current = () => {
    if (!loading && isStep1Valid && isStep2Valid) {
      handleSubmit();
    } else if (!isStep1Valid) {
      setStep(1);
      const m = 'Please complete Room & Tariff before submitting';
      toast({ message: m, type: 'error' });
      window.dispatchEvent(new CustomEvent('voiceCheckInSubmitResult', { detail: { success: false, message: m } }));
    } else if (!isStep2Valid) {
      setStep(2);
      const m = 'Sabhi guests ka naam aur 10-digit Mobile zaroori hai';
      toast({ message: m, type: 'error' });
      window.dispatchEvent(new CustomEvent('voiceCheckInSubmitResult', { detail: { success: false, message: m } }));
    }
  };

  useEffect(() => {
    const onVoiceSubmit = () => voiceSubmitRef.current?.();
    window.addEventListener('voiceCheckInSubmit', onVoiceSubmit);
    return () => window.removeEventListener('voiceCheckInSubmit', onVoiceSubmit);
  }, []);

  const handleSelectGstRate = (newRate) => {
    const rateNum = Number(newRate);
    const currentHostel = activeHostel || (typeof selectedRoomDetails?.hostel === 'object' ? selectedRoomDetails.hostel : null);
    const isInc = stayInfo.gstType === 'exclusive' 
      ? false 
      : (stayInfo.gstType === 'inclusive' ? true : (currentHostel?.taxInclusive !== undefined ? Boolean(currentHostel.taxInclusive) : true));

    if (rateNum === 0) {
      setStayInfo(prev => ({
        ...prev,
        gstTypeManuallyChanged: true,
        gstType: 'none',
        gstRate: 0,
        totalAmount: (prev.basePrice || prev.totalAmount).toString()
      }));
      return;
    }

    const base = Number(stayInfo.basePrice || stayInfo.totalAmount) || 0;
    if (!isInc) {
      const extraGst = Math.round((base * rateNum) / 100);
      setStayInfo(prev => ({
        ...prev,
        gstTypeManuallyChanged: true,
        gstType: 'exclusive',
        gstRate: rateNum,
        basePrice: base ? base.toString() : prev.totalAmount,
        totalAmount: base ? (base + extraGst).toString() : prev.totalAmount
      }));
    } else {
      setStayInfo(prev => ({
        ...prev,
        gstTypeManuallyChanged: true,
        gstType: 'inclusive',
        gstRate: rateNum,
        totalAmount: (prev.basePrice || prev.totalAmount).toString()
      }));
    }
  };

  const handleSelectGstPricingStyle = (style) => {
    const rate = Number(stayInfo.gstRate) || Number(activeHostel?.gstRate) || 12;
    const base = Number(stayInfo.basePrice || stayInfo.totalAmount) || 0;

    if (style === 'exclusive') {
      const extraGst = Math.round((base * rate) / 100);
      setStayInfo(prev => ({
        ...prev,
        gstTypeManuallyChanged: true,
        gstType: 'exclusive',
        gstRate: rate,
        basePrice: base ? base.toString() : prev.totalAmount,
        totalAmount: base ? (base + extraGst).toString() : prev.totalAmount
      }));
    } else {
      setStayInfo(prev => ({
        ...prev,
        gstTypeManuallyChanged: true,
        gstType: 'inclusive',
        gstRate: rate,
        totalAmount: (prev.basePrice || prev.totalAmount).toString()
      }));
    }
  };

  const toggleGst = () => {
    const isCurrentlyGst = stayInfo.gstType !== 'none';
    const currentHostel = activeHostel || (typeof selectedRoomDetails?.hostel === 'object' ? selectedRoomDetails.hostel : null);
    const roomRate = (selectedRoomDetails?.gstRate !== undefined && selectedRoomDetails?.gstRate !== null) ? Number(selectedRoomDetails.gstRate) : null;
    const rate = roomRate !== null ? roomRate : (Number(stayInfo.gstRate) || Number(currentHostel?.gstRate) || 12);
    const isInc = currentHostel?.taxInclusive !== undefined ? Boolean(currentHostel.taxInclusive) : true;
    const base = Number(stayInfo.basePrice || stayInfo.totalAmount) || 0;

    if (isCurrentlyGst) {
      // Turn OFF GST (revert to clean flat rate)
      setStayInfo(prev => ({
        ...prev,
        gstTypeManuallyChanged: true,
        gstType: 'none',
        gstRate: 0,
        totalAmount: (prev.basePrice || prev.totalAmount).toString()
      }));
    } else {
      // Turn ON GST according to hotel settings
      const newType = isInc ? 'inclusive' : 'exclusive';
      if (newType === 'exclusive') {
        const extraGst = Math.round((base * rate) / 100);
        setStayInfo(prev => ({
          ...prev,
          gstTypeManuallyChanged: true,
          gstType: 'exclusive',
          gstRate: rate,
          basePrice: base ? base.toString() : prev.totalAmount,
          totalAmount: base ? (base + extraGst).toString() : prev.totalAmount
        }));
      } else {
        setStayInfo(prev => ({
          ...prev,
          gstTypeManuallyChanged: true,
          gstType: 'inclusive',
          gstRate: rate,
          totalAmount: (prev.basePrice || prev.totalAmount).toString()
        }));
      }
    }
  };

  const handlePriceInput = (val, markManual = true) => {
    const num = Number(val) || 0;
    const currentHostel = activeHostel || (typeof selectedRoomDetails?.hostel === 'object' ? selectedRoomDetails.hostel : null);
    const rate = Number(stayInfo.gstRate) || Number(currentHostel?.gstRate) || 12;
    if (stayInfo.gstType === 'exclusive') {
      const extraGst = Math.round((num * rate) / 100);
      setStayInfo(p => ({
        ...p,
        priceManuallyEdited: markManual,
        basePrice: val,
        totalAmount: val === '' ? '' : (num + extraGst).toString()
      }));
    } else {
      setStayInfo(p => ({
        ...p,
        priceManuallyEdited: markManual,
        basePrice: val,
        totalAmount: val
      }));
    }
  };

  const resetForm = () => {
    if (!window.confirm('Clear all current data and start fresh?')) return;
    
    sessionStorage.removeItem('checkin_step');
    sessionStorage.removeItem('checkin_stayInfo');
    sessionStorage.removeItem('checkin_guests');
    sessionStorage.removeItem('checkin_prefill_guest');
    setPrefilledProfile(null);
    setLinkedReservation(null);
    if (location.search.includes('reservationId')) {
      navigate('/checkin', { replace: true });
    }
    
    setIsGroupMode(false);
    setGroupName('');
    setGroupType('Corporate');
    setGroupSelectedRooms([]);
    setGroupRoomAssignments({});

    setStep(1);
    setStayInfo({
      room: '',
      durationDays: 1,
      durationHours: 0,
      isMorningCheckout: false,
      occupants: 1,
      totalAmount: '',
      basePrice: '',
      priceManuallyEdited: false,
      gstType: 'none',
      gstRate: 12,
      gstTypeManuallyChanged: false,
      paidAmount: '',
      paymentMethod: 'Cash',
      splitBreakdown: { cash: '', upi: '', card: '' },
      commissionTo: '',
      commissionPhone: '',
      commissionAmount: '',
      isBackdated: false,
      checkInDate: '',
      isAlreadyCheckedOut: false,
      actualCheckOutDate: ''
    });
    setGuests([{
      fullName: '',
      mobileNumber: '',
      idProofType: 'Aadhaar',
      idProofNumber: '',
      idProofImage: '',
      idProofImageBack: '',
      gender: '',
      dateOfBirth: '',
      address: '',
      _id: null,
      isSearching: false
    }]);
    setFrequentCoGuests([]);
    setRoomSearchQuery('');
    toast({ message: 'Form cleared successfully', type: 'info' });
  };

  // =========================================================
  // UI
  // =========================================================

  return (
    <div className="w-full mx-auto pb-44 md:pb-12 animate-in fade-in duration-500 transition-all">

      {/* EXECUTIVE HEADER & STEPPER */}
      <div className="bg-white rounded-2xl border border-slate-200/90 px-4 py-3.5 sm:px-5 sm:py-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] mb-5 space-y-3.5">
        <div className="flex justify-between items-center gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-950 tracking-tight">
              {isHindi ? 'अतिथि चेक-इन' : 'Guest Check-In'}
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              {isHindi ? 'कमरा चुनें, टैरिफ सेट करें और पहचान पत्र जोड़ें' : 'Select room, confirm tariff & attach verified guest ID'}
            </p>
          </div>
          <button 
            onClick={resetForm}
            className="px-3.5 py-2 bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 rounded-xl font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <RefreshCw size={13} />
            <span>{isHindi ? 'फॉर्म रीसेट' : 'Reset Form'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => step === 2 && setStep(1)}
            className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
              step === 1
                ? 'bg-slate-950 text-white border-slate-950 shadow-xs'
                : 'bg-emerald-50/70 text-emerald-900 border-emerald-200 hover:bg-emerald-100/70 cursor-pointer'
            }`}
          >
            <span className={`w-6 h-6 rounded-lg text-xs font-black flex items-center justify-center shrink-0 ${
              step === 1 ? 'bg-white/15 text-white' : 'bg-emerald-600 text-white'
            }`}>
              {step > 1 ? '✓' : '1'}
            </span>
            <div className="min-w-0">
              <span className="block text-[11px] font-black uppercase tracking-wider truncate">
                {isHindi ? 'कमरा व स्टे' : 'Room & Stay'}
              </span>
              <span className={`block text-[10px] font-semibold truncate ${step === 1 ? 'text-slate-300' : 'text-emerald-700'}`}>
                {selectedRoomDetails ? `Room ${selectedRoomDetails.roomNumber}` : 'Select room & tariff'}
              </span>
            </div>
          </button>

          <div
            className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
              step === 2
                ? 'bg-slate-950 text-white border-slate-950 shadow-xs'
                : 'bg-slate-50 text-slate-500 border-slate-200/80'
            }`}
          >
            <span className={`w-6 h-6 rounded-lg text-xs font-black flex items-center justify-center shrink-0 ${
              step === 2 ? 'bg-white/15 text-white' : 'bg-slate-200 text-slate-600'
            }`}>
              2
            </span>
            <div className="min-w-0">
              <span className="block text-[11px] font-black uppercase tracking-wider truncate">
                {isHindi ? 'अतिथि पहचान' : 'Guest Details & ID'}
              </span>
              <span className={`block text-[10px] font-semibold truncate ${step === 2 ? 'text-slate-300' : 'text-slate-400'}`}>
                {stayInfo.occupants} Guest{Number(stayInfo.occupants) > 1 ? 's' : ''} • ID &amp; OCR
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================
          STEP 1
      ===================================================== */}

      {step === 1 && (
        <div className="animate-in slide-in-from-right-4 duration-300">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">

            {/* LEFT COLUMN: GUESTS, DURATION & ROOM MATRIX (8 Cols on Desktop - Bada & Prominent) */}
            <div className="lg:col-span-8 xl:col-span-8 space-y-4 sm:space-y-5">

              {/* LINKED RESERVATION PREFILL BANNER */}
              {linkedReservation && (
                <div className="bg-indigo-950 text-white p-4 sm:p-5 rounded-2xl shadow-sm border border-indigo-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-[10px] font-black uppercase tracking-wider">
                        Reservation Arrival
                      </span>
                      <span className="font-mono text-xs font-black text-indigo-200">
                        #{linkedReservation.reservationNumber}
                      </span>
                      <span className="text-xs font-black">{linkedReservation.guestName}</span>
                    </div>
                    <div className="text-[11px] font-bold text-indigo-200">
                      {linkedReservation.nights || 1} Night(s) • Total: ₹{Number(linkedReservation.totalAmount || 0).toLocaleString('en-IN')} • Advance Pre-filled: ₹{Number(linkedReservation.advancePaid || 0).toLocaleString('en-IN')}
                    </div>
                    {!loadingRooms && (isGroupMode
                      ? groupSelectedRooms.some((id) => !rooms.some((r) => r._id === id))
                      : !selectedRoomDetails) && (() => {
                      const occupiedList = isGroupMode
                        ? groupSelectedRooms.filter((id) => !rooms.some((r) => r._id === id)).map((id) => resolveRoomMeta(id))
                        : [resolveRoomMeta(stayInfo.room)];
                      const occupiedLabels = occupiedList.map((rm) => rm.roomNumber).filter(Boolean).join(', ') || 'assigned';
                      return (
                        <div className="text-[11px] font-black text-amber-200 bg-amber-500/15 border border-amber-400/30 rounded-lg px-2.5 py-1.5 mt-1.5 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            ⚠️ Reserved room{occupiedList.length > 1 ? 's' : ''} ({occupiedLabels}) {occupiedList.length > 1 ? 'are' : 'is'} currently occupied by an active guest. Check out the previous guest first or pick alternate vacant room(s) below.
                          </span>
                          {isGroupMode && (
                            <button
                              type="button"
                              onClick={() => {
                                const remaining = groupSelectedRooms.filter((id) => rooms.some((r) => r._id === id));
                                setGroupSelectedRooms(remaining);
                                setStayInfo((p) => ({ ...p, room: remaining[0] || '' }));
                              }}
                              className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-black hover:bg-amber-300 cursor-pointer shrink-0"
                            >
                              Remove Occupied ({occupiedLabels})
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setLinkedReservation(null);
                      setStayInfo((p) => ({ ...p, priceManuallyEdited: false }));
                      if (location.search.includes('reservationId')) {
                        navigate('/checkin', { replace: true });
                      }
                    }}
                    className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-[11px] font-bold cursor-pointer self-start sm:self-auto"
                  >
                    Switch to Walk-In
                  </button>
                </div>
              )}

              {/* TODAY'S PENDING RESERVATION ARRIVALS QUICK-LOAD BAR */}
              {!linkedReservation && todaysPendingArrivals.length > 0 && (
                <div className="p-3.5 bg-white border border-slate-200/90 border-l-4 border-l-indigo-600 rounded-2xl shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="text-xs font-black text-slate-950 shrink-0 flex items-center gap-1.5">
                    <span>📅 Expected Arrivals</span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold">{todaysPendingArrivals.length}</span>
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 flex-1 no-scrollbar">
                    {todaysPendingArrivals.slice(0, 6).map((rv) => {
                      const rNum = Array.isArray(rv.rooms) && rv.rooms.length > 1
                        ? rv.rooms.map((rm) => rm?.roomNumber).filter(Boolean).join('+')
                        : (rv.room?.roomNumber || '—');
                      return (
                        <button
                          key={rv._id}
                          type="button"
                          onClick={() => navigate(`/checkin?reservationId=${rv._id}`)}
                          className="px-2.5 py-1.5 bg-slate-50 hover:bg-indigo-600 hover:text-white text-slate-900 border border-slate-200 hover:border-indigo-600 rounded-xl text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer"
                          title={`Click to pre-fill Check-In for ${rv.guestName} (#${rv.reservationNumber})`}
                        >
                          Rm {rNum} • {rv.guestName} →
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* FAST BOOKING PREFILL BANNER */}
              {prefilledProfile && (
                <div className="bg-gray-950 text-white p-4 sm:p-5 rounded-2xl shadow-sm border border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-white font-black text-sm shrink-0">
                      {prefilledProfile.fullName?.charAt(0)?.toUpperCase() || 'G'}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black uppercase tracking-wider">{prefilledProfile.fullName}</span>
                        {prefilledProfile.mobileNumber && (
                          <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded text-gray-200 font-mono">{prefilledProfile.mobileNumber}</span>
                        )}
                        <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-bold px-2 py-0.5 rounded border border-emerald-500/30">
                          Profile Linked
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearPrefill}
                    className="text-[11px] font-bold text-gray-400 hover:text-white px-3 py-1 rounded-xl border border-white/10 hover:bg-white/10 transition-colors self-start sm:self-auto cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              )}

              {/* 1. GUESTS & DURATION */}
              <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base sm:text-lg font-black text-gray-900 flex items-center gap-2">
                    <Users className="text-gray-400" size={20} />
                    1. Guests & Duration
                  </h2>
                  <span className="text-xs font-bold text-gray-500 bg-gray-100 px-2.5 py-1 rounded-full">
                    {stayInfo.occupants || 1} Guest{Number(stayInfo.occupants) > 1 ? 's' : ''}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

                  {/* OCCUPANTS */}
                  <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 flex flex-col justify-between">
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">
                      Total Occupants
                    </label>

                    <div className="flex items-center gap-2 bg-white p-1 rounded-xl border border-gray-200 w-full sm:w-fit justify-between sm:justify-start shadow-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setStayInfo((p) => ({
                            ...p,
                            occupants: Math.max(1, (Number(p.occupants) || 1) - 1)
                          }))
                        }
                        className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center font-black text-xl hover:bg-gray-200 active:scale-95 transition-all text-gray-800"
                      >
                        -
                      </button>

                      <input
                        type="number"
                        min="1"
                        max="99"
                        value={stayInfo.occupants}
                        onChange={(e) => {
                          const val = e.target.value === '' ? '' : Math.max(1, parseInt(e.target.value, 10) || 1);
                          setStayInfo((p) => ({ ...p, occupants: val }));
                        }}
                        onBlur={() => {
                          if (!stayInfo.occupants || stayInfo.occupants < 1) {
                            setStayInfo((p) => ({ ...p, occupants: 1 }));
                          }
                        }}
                        className="text-2xl sm:text-3xl font-black w-16 text-center outline-none bg-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none font-mono text-gray-900"
                      />

                      <button
                        type="button"
                        onClick={() =>
                          setStayInfo((p) => ({
                            ...p,
                            occupants: (Number(p.occupants) || 1) + 1
                          }))
                        }
                        className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center font-black text-xl hover:bg-gray-200 active:scale-95 transition-all text-gray-800"
                      >
                        +
                      </button>
                    </div>

                    {/* Instant Quick Numbers */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-3">
                      <span className="text-[10px] font-bold text-gray-400 mr-0.5">Quick:</span>
                      {[1, 2, 3, 4, 6, 10].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setStayInfo((p) => ({ ...p, occupants: num }))}
                          className={`px-2.5 py-1 rounded-lg text-xs font-black transition-all ${
                            Number(stayInfo.occupants) === num
                              ? 'bg-black text-white shadow-xs scale-105'
                              : 'bg-white hover:bg-gray-200 text-gray-700 border border-gray-200'
                          }`}
                        >
                          {num}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* DURATION */}
                  <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 flex flex-col justify-between">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                        Stay Duration
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setStayInfo(p => {
                              const next = {
                                ...p,
                                durationDays: 1,
                                durationHours: 0,
                                isMorningCheckout: true
                              };
                              if (isGroupMode && groupSelectedRooms.length > 0) {
                                const total = groupSelectedRooms.reduce((sum, rId) => {
                                  const rDoc = rooms.find(r => r._id === rId);
                                  return sum + (Number(rDoc?.price24h) || 0);
                                }, 0);
                                return applyAutoTariff(next, total);
                              }
                              const rDoc = rooms.find(r => r._id === p.room);
                              return rDoc?.price24h ? applyAutoTariff(next, rDoc.price24h) : next;
                            });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-black transition-all shadow-xs ${
                            stayInfo.isMorningCheckout
                              ? 'bg-amber-400 text-black border border-amber-500 shadow-xs scale-105'
                              : 'bg-amber-100 hover:bg-amber-200 text-amber-900'
                          }`}
                          title="Standard hotel checkout: Sharp 10:00 AM"
                        >
                          ☀️ 10 AM
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStayInfo(p => {
                              const next = { ...p, durationDays: 1, durationHours: 0, isMorningCheckout: false };
                              if (isGroupMode && groupSelectedRooms.length > 0) {
                                const total = groupSelectedRooms.reduce((sum, rId) => {
                                  const rDoc = rooms.find(r => r._id === rId);
                                  return sum + (Number(rDoc?.price24h) || 0);
                                }, 0);
                                return applyAutoTariff(next, total);
                              }
                              const rDoc = rooms.find(r => r._id === p.room);
                              return rDoc?.price24h ? applyAutoTariff(next, rDoc.price24h) : next;
                            });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-black transition-all ${
                            !stayInfo.isMorningCheckout && Number(stayInfo.durationDays) === 1 && (Number(stayInfo.durationHours) === 0 || !stayInfo.durationHours)
                              ? 'bg-black text-white shadow-xs'
                              : 'bg-white hover:bg-gray-200 text-gray-700 border border-gray-200'
                          }`}
                        >
                          🌙 24h
                        </button>
                        <button
                          type="button"
                          onClick={() => setStayInfo(p => ({ ...p, durationDays: 0, durationHours: 3, isMorningCheckout: false }))}
                          className={`px-2.5 py-1 rounded-lg text-xs font-black transition-all ${
                            !stayInfo.isMorningCheckout && Number(stayInfo.durationDays) === 0 && Number(stayInfo.durationHours) === 3
                              ? 'bg-black text-white shadow-xs'
                              : 'bg-white hover:bg-gray-200 text-gray-700 border border-gray-200'
                          }`}
                        >
                          ⚡ 3h
                        </button>
                      </div>
                    </div>

                    <div className="flex gap-2.5">
                      <div className="flex-1 relative">
                        <input
                          type="number"
                          min="0"
                          placeholder="0"
                          value={stayInfo.durationDays}
                          onChange={(e) => {
                            const val = e.target.value === '' ? '' : Math.max(0, e.target.value);
                            setStayInfo((p) => {
                              const updated = {
                                ...p,
                                durationDays: val
                              };
                              const days = Math.max(1, Number(val) || 1);
                              if (isGroupMode && groupSelectedRooms.length > 0) {
                                const total = groupSelectedRooms.reduce((sum, rId) => {
                                  const rDoc = rooms.find(r => r._id === rId);
                                  return sum + (Number(rDoc?.price24h) || 0) * days;
                                }, 0);
                                return total > 0 ? applyAutoTariff(updated, total) : updated;
                              } else if (!isGroupMode && p.room) {
                                const rDoc = rooms.find(r => r._id === p.room);
                                if (rDoc?.price24h) {
                                  return applyAutoTariff(updated, rDoc.price24h * days);
                                }
                              }
                              return updated;
                            });
                          }}
                          className="w-full bg-white border border-gray-200 rounded-lg pl-3 pr-9 py-2 font-black text-lg outline-none focus:border-black transition-colors"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-black text-gray-400 uppercase tracking-widest pointer-events-none">
                          Days
                        </span>
                      </div>

                      <div className="flex-1 relative">
                        <input
                          type="number"
                          min="0"
                          placeholder="0"
                          value={stayInfo.durationHours}
                          onChange={(e) => {
                            const hVal = e.target.value === '' ? '' : Math.max(0, e.target.value);
                            setStayInfo((p) => {
                              const updated = { ...p, durationHours: hVal, isMorningCheckout: false };
                              if (!isGroupMode && p.room) {
                                const rDoc = rooms.find((r) => r._id === p.room);
                                return applyAutoTariff(updated, computeRoomDefaultTariff(rDoc, updated));
                              }
                              return updated;
                            });
                          }}
                          className="w-full bg-white border border-gray-200 rounded-lg pl-3 pr-10 py-2 font-black text-lg outline-none focus:border-black transition-colors"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-black text-gray-400 uppercase tracking-widest pointer-events-none">
                          Hours
                        </span>
                      </div>
                    </div>

                    <div className="flex justify-between items-center mt-2.5">
                      <p className="text-[11px] text-gray-400 font-bold truncate">
                        {stayInfo.isMorningCheckout ? 'Standard 10:00 AM' : 'Custom Duration'}
                      </p>
                      <p className="text-[11px] font-black text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-md shrink-0">
                        Out: {expectedOutPreviewFormatted}
                      </p>
                    </div>
                  </div>

                </div>

                {/* 🕒 CHECK-IN TIMING: INSTANT WALK-IN (DEFAULT) vs BACKDATED REGISTER ENTRY */}
                <div className="pt-3 border-t border-gray-100">
                  {!stayInfo.isBackdated ? (
                    <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 bg-emerald-50/70 border border-emerald-200/80 rounded-xl">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span className="text-xs font-black text-emerald-950">
                          Check-In: <span className="font-bold text-emerald-800">{format(new Date(), 'hh:mm a')}</span>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          setStayInfo(p => ({
                            ...p,
                            isBackdated: true,
                            checkInDate: toDateTimeLocal(now)
                          }));
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-emerald-100/80 border border-emerald-300 text-emerald-900 rounded-lg text-xs font-black transition-all shadow-xs active:scale-95"
                      >
                        <CalendarClock size={13} className="text-emerald-700" />
                        <span>Backdated Entry</span>
                      </button>
                    </div>
                  ) : (
                    <div className="p-4 bg-amber-50/80 border-2 border-amber-200 rounded-2xl space-y-3.5 animate-in fade-in duration-200">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CalendarClock size={16} className="text-amber-700" />
                          <h4 className="text-xs sm:text-sm font-black text-amber-950 uppercase tracking-tight">
                            Backdated Check-In
                          </h4>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setStayInfo(p => ({
                              ...p,
                              isBackdated: false,
                              checkInDate: '',
                              isAlreadyCheckedOut: false,
                              actualCheckOutDate: ''
                            }));
                          }}
                          className="text-[11px] font-bold text-gray-600 hover:text-black bg-white hover:bg-gray-50 px-2.5 py-1 rounded-lg border border-gray-200 transition-colors shadow-2xs"
                        >
                          ✕ Reset to Right Now
                        </button>
                      </div>

                      {/* QUICK PRESET CHIPS */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-black text-amber-800 uppercase tracking-wider mr-1">Quick:</span>
                        <button
                          type="button"
                          onClick={() => {
                            const d = new Date();
                            setStayInfo(p => ({ ...p, checkInDate: toDateTimeLocal(d) }));
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-amber-100 border border-amber-200 text-amber-900 rounded-lg text-xs font-bold transition-all shadow-2xs active:scale-95"
                        >
                          Right Now
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const d = new Date();
                            d.setHours(10, 0, 0, 0);
                            setStayInfo(p => ({ ...p, checkInDate: toDateTimeLocal(d) }));
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-amber-100 border border-amber-200 text-amber-900 rounded-lg text-xs font-bold transition-all shadow-2xs active:scale-95"
                        >
                          Today 10 AM
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const d = new Date(Date.now() - 2 * 3600000);
                            setStayInfo(p => ({ ...p, checkInDate: toDateTimeLocal(d) }));
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-amber-100 border border-amber-200 text-amber-900 rounded-lg text-xs font-bold transition-all shadow-2xs active:scale-95"
                        >
                          2h Ago
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const d = new Date(Date.now() - 4 * 3600000);
                            setStayInfo(p => ({ ...p, checkInDate: toDateTimeLocal(d) }));
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-amber-100 border border-amber-200 text-amber-900 rounded-lg text-xs font-bold transition-all shadow-2xs active:scale-95"
                        >
                          4h Ago
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const d = new Date();
                            d.setDate(d.getDate() - 1);
                            d.setHours(10, 0, 0, 0);
                            setStayInfo(p => ({ ...p, checkInDate: toDateTimeLocal(d) }));
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-amber-100 border border-amber-200 text-amber-900 rounded-lg text-xs font-bold transition-all shadow-2xs active:scale-95"
                        >
                          Yesterday 10 AM
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const d = new Date();
                            d.setDate(d.getDate() - 1);
                            d.setHours(19, 0, 0, 0);
                            setStayInfo(p => ({ ...p, checkInDate: toDateTimeLocal(d) }));
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-amber-100 border border-amber-200 text-amber-900 rounded-lg text-xs font-bold transition-all shadow-2xs active:scale-95"
                        >
                          Yesterday 7 PM
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const d = new Date();
                            d.setDate(d.getDate() - 2);
                            d.setHours(10, 0, 0, 0);
                            setStayInfo(p => ({ ...p, checkInDate: toDateTimeLocal(d) }));
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-amber-100 border border-amber-200 text-amber-900 rounded-lg text-xs font-bold transition-all shadow-2xs active:scale-95"
                        >
                          2 Days Ago
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-[10px] font-black text-amber-900 uppercase tracking-widest mb-1">
                            Actual Check-In Date & Time
                          </label>
                          <input
                            type="datetime-local"
                            value={stayInfo.checkInDate || ''}
                            onChange={(e) => setStayInfo(p => ({ ...p, checkInDate: e.target.value }))}
                            className="w-full px-3 py-2 bg-white border border-amber-300 rounded-xl text-sm font-black text-gray-900 outline-none focus:border-amber-600 shadow-2xs"
                          />
                        </div>

                        {/* ALREADY CHECKED OUT TOGGLE */}
                        <div className="flex flex-col justify-end">
                          <label className="flex items-center gap-2 p-2.5 bg-white border border-amber-200 rounded-xl cursor-pointer hover:bg-amber-50/50 transition-colors shadow-2xs">
                            <input
                              type="checkbox"
                              checked={Boolean(stayInfo.isAlreadyCheckedOut)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setStayInfo(p => {
                                  const defaultCheckout = p.checkInDate 
                                    ? toDateTimeLocal(new Date(new Date(p.checkInDate).getTime() + 24 * 60 * 60 * 1000))
                                    : toDateTimeLocal(new Date());
                                  return { 
                                    ...p, 
                                    isAlreadyCheckedOut: checked,
                                    actualCheckOutDate: checked && !p.actualCheckOutDate ? defaultCheckout : p.actualCheckOutDate
                                  };
                                });
                              }}
                              className="w-4 h-4 text-amber-600 rounded focus:ring-0"
                            />
                            <div className="min-w-0">
                              <span className="text-xs font-black text-gray-900 block leading-tight">
                                Guest already checked out?
                              </span>
                              <span className="text-[10px] font-bold text-gray-500 block">
                                Room will stay vacant today for other guests
                              </span>
                            </div>
                          </label>
                        </div>
                      </div>

                      {stayInfo.isAlreadyCheckedOut && (
                        <div className="pt-1 bg-white/70 p-3 rounded-xl border border-amber-200">
                          <label className="block text-[10px] font-black text-amber-900 uppercase tracking-widest mb-1">
                            Actual Check-Out Date & Time
                          </label>
                          <input
                            type="datetime-local"
                            value={stayInfo.actualCheckOutDate || ''}
                            onChange={(e) => setStayInfo(p => ({ ...p, actualCheckOutDate: e.target.value }))}
                            className="w-full px-3 py-2 bg-white border border-amber-300 rounded-xl text-sm font-black text-gray-900 outline-none focus:border-amber-600 shadow-2xs"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* 2. SELECT ROOM (LARGER & MORE PROMINENT) */}
              <div className="bg-white p-5 sm:p-6 rounded-2xl border border-gray-100 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-lg sm:text-xl font-black text-gray-900 flex items-center gap-2">
                      <Bed className="text-gray-400" size={22} />
                      2. Select Room
                    </h2>
                    <span className="text-xs font-black text-emerald-800 bg-emerald-100 px-3 py-1 rounded-full">
                      {scopedVacantRooms.length} Vacant
                    </span>

                    {/* SINGLE vs MULTI-ROOM / GROUP SWITCH */}
                    <div className="flex items-center bg-gray-100 p-0.5 rounded-xl border border-gray-200">
                      <button
                        type="button"
                        onClick={() => {
                          setIsGroupMode(false);
                          if (groupSelectedRooms.length > 0) {
                            const singleRoomId = groupSelectedRooms[0];
                            const rDoc = rooms.find(r => r._id === singleRoomId);
                            const days = Math.max(1, Number(stayInfo.durationDays) || 1);
                            setStayInfo(p => {
                              const next = { ...p, room: singleRoomId };
                              return rDoc?.price24h ? applyAutoTariff(next, rDoc.price24h * days) : next;
                            });
                          }
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                          !isGroupMode ? 'bg-black text-white shadow-xs' : 'text-gray-600 hover:text-black'
                        }`}
                      >
                        Single Room
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsGroupMode(true);
                          const initialRooms = stayInfo.room && !groupSelectedRooms.includes(stayInfo.room)
                            ? [stayInfo.room]
                            : groupSelectedRooms;
                          if (initialRooms.length > 0) {
                            setGroupSelectedRooms(initialRooms);
                            const days = Math.max(1, Number(stayInfo.durationDays) || 1);
                            const total = initialRooms.reduce((sum, rId) => {
                              const rDoc = rooms.find(r => r._id === rId);
                              return sum + (Number(rDoc?.price24h) || 0) * days;
                            }, 0);
                            setStayInfo(p => (total > 0 ? applyAutoTariff(p, total) : p));
                          }
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 ${
                          isGroupMode ? 'bg-purple-600 text-white shadow-xs' : 'text-purple-700 hover:text-purple-900'
                        }`}
                      >
                        <Building2 size={13} />
                        <span>Multi-Room / Group</span>
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <Search
                      size={15}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                    />
                    <input
                      type="text"
                      placeholder="Search room..."
                      className="pl-9 pr-8 py-2 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-black font-bold text-sm w-full sm:w-56"
                      value={roomSearchQuery}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRoomSearchQuery(val);
                        if (val.trim()) {
                          const exactMatch = rooms.find(
                            (r) => !r.isOccupied && r.roomNumber.toLowerCase() === val.trim().toLowerCase()
                          );
                          if (exactMatch) {
                            const resConflict = roomReservationConflictMap[exactMatch._id];
                            if (resConflict) {
                              toast({
                                message: `Room ${exactMatch.roomNumber} is reserved (#${resConflict.reservationNumber}) for ${resConflict.guestName}.`,
                                type: 'error'
                              });
                              return;
                            }
                              setStayInfo((p) => {
                                let updated = { ...p, room: exactMatch._id };
                                if (!Number(updated.durationDays) && !Number(updated.durationHours)) {
                                  updated.durationDays = 1;
                                }
                                return applyAutoTariff(updated, computeRoomDefaultTariff(exactMatch, updated));
                              });
                          }
                        }
                      }}
                    />
                    {roomSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setRoomSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-black cursor-pointer"
                        title="Clear room search"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* GROUP BOOKING REFERENCE BAR (WHEN MULTI-ROOM ACTIVE) */}
                {isGroupMode && (
                  <div className="p-4 bg-purple-50/70 border border-purple-200 rounded-2xl space-y-3 animate-in fade-in">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-md bg-purple-600 text-white text-[10px] font-black uppercase tracking-wider">
                          Group Booking Mode
                        </span>
                        <span className="text-xs font-black text-purple-950">
                          {groupSelectedRooms.length} Rooms Selected
                        </span>
                      </div>
                      <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-purple-200 flex-wrap">
                        {['Corporate', 'Family', 'Tour', 'Event', 'Other'].map(gt => (
                          <button
                            key={gt}
                            type="button"
                            onClick={() => setGroupType(gt)}
                            className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                              groupType === gt ? 'bg-purple-600 text-white shadow-2xs' : 'text-purple-700 hover:text-purple-900'
                            }`}
                          >
                            {gt}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-black text-purple-900 uppercase tracking-wider mb-1">
                          Group / Company Reference Name
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. TCS Project Team, Sharma Wedding"
                          value={groupName}
                          onChange={e => setGroupName(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-purple-200 rounded-xl text-xs font-bold text-gray-900 focus:outline-none focus:border-purple-600 shadow-2xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black text-purple-900 uppercase tracking-wider mb-1">
                          Selected Rooms ({groupSelectedRooms.length})
                        </label>
                        <div className="flex flex-wrap gap-1.5 min-h-[36px] items-center">
                          {groupSelectedRooms.length === 0 ? (
                            <span className="text-xs text-purple-400 font-bold italic">
                              👉 Niche vacant room cards par click karke add karein
                            </span>
                          ) : (
                            groupSelectedRooms.map(rId => {
                              const rMeta = resolveRoomMeta(rId);
                              return (
                                <span
                                  key={rId}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-black shadow-2xs ${
                                    rMeta.isVacant
                                      ? 'bg-white border-purple-300 text-purple-950'
                                      : 'bg-amber-50 border-amber-300 text-amber-950'
                                  }`}
                                >
                                  Room {rMeta.roomNumber}
                                  {!rMeta.isVacant && (
                                    <span className="text-[9px] font-black px-1 py-0.2 bg-rose-100 text-rose-700 rounded">
                                      Occupied
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (rMeta.isVacant) {
                                        toggleGroupRoom(rMeta);
                                      } else {
                                        setGroupSelectedRooms((prev) => {
                                          const next = prev.filter((x) => x !== rId);
                                          setStayInfo((p) => ({ ...p, room: next[0] || '' }));
                                          return next;
                                        });
                                      }
                                    }}
                                    className="text-purple-400 hover:text-rose-600 cursor-pointer ml-1 text-sm font-black leading-none"
                                    title="Remove room"
                                  >
                                    ×
                                  </button>
                                </span>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* FLOOR FILTER CHIPS (PROMINENT TABS) */}
                {availableFloors.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-gray-100">
                    <span className="text-[11px] font-black text-gray-400 uppercase tracking-wider mr-1">Floor:</span>
                    <button
                      type="button"
                      onClick={() => setSelectedFloorFilter('All')}
                      className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer ${
                        selectedFloorFilter === 'All'
                          ? 'bg-black text-white shadow-xs scale-105'
                          : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                      }`}
                    >
                      All ({scopedVacantRooms.length})
                    </button>
                    {availableFloors.map(({ floor, count }) => (
                      <button
                        key={floor}
                        type="button"
                        onClick={() => setSelectedFloorFilter(floor)}
                        className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer ${
                          selectedFloorFilter === floor
                            ? 'bg-black text-white shadow-xs scale-105'
                            : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                        }`}
                      >
                        Floor {floor} ({count})
                      </button>
                    ))}
                  </div>
                )}

                {/* ROOM TYPE FILTER CHIPS */}
                {availableRoomTypes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-gray-100">
                    <span className="text-[11px] font-black text-gray-400 uppercase tracking-wider mr-1">Room Type:</span>
                    <button
                      type="button"
                      onClick={() => setSelectedRoomTypeFilter('All')}
                      className={`px-2.5 py-1 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        selectedRoomTypeFilter === 'All'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-indigo-50/70 hover:bg-indigo-100 text-indigo-900 border border-indigo-100'
                      }`}
                    >
                      All Types ({availableRoomTypes.reduce((s, x) => s + x.count, 0)})
                    </button>
                    {availableRoomTypes.map(({ roomType, count }) => (
                      <button
                        key={roomType}
                        type="button"
                        onClick={() => setSelectedRoomTypeFilter(roomType)}
                        className={`px-2.5 py-1 rounded-xl text-xs font-black transition-all cursor-pointer ${
                          selectedRoomTypeFilter === roomType
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                        }`}
                      >
                        {roomType} ({count})
                      </button>
                    ))}
                  </div>
                )}

                {/* ROOM CARDS GRID (EXPANDED TO MAX-H-460PX WITH BIG KEYCARDS) */}
                {loadingRooms ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                    <SkeletonRoom />
                    <SkeletonRoom />
                    <SkeletonRoom />
                  </div>
                ) : filteredRooms.length === 0 ? (
                  <div className="text-center py-12 bg-amber-50 text-amber-800 rounded-2xl font-bold text-sm space-y-2">
                    <div>
                      {scopedVacantRooms.length === 0
                        ? 'No vacant rooms available right now. All rooms are booked.'
                        : 'No rooms match this floor, room type, or search.'}
                    </div>
                    {(selectedFloorFilter !== 'All' || selectedRoomTypeFilter !== 'All' || roomSearchQuery) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFloorFilter('All');
                          setSelectedRoomTypeFilter('All');
                          setRoomSearchQuery('');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-amber-900 text-white text-xs font-black cursor-pointer"
                      >
                        Reset Room Filters
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 gap-3 max-h-[460px] overflow-y-auto pr-1.5 custom-scrollbar">
                    {filteredRooms.map((room) => {
                      const isSingleActive = !isGroupMode && stayInfo.room === room._id;
                      const isGroupActive = isGroupMode && groupSelectedRooms.includes(room._id);
                      const active = isGroupMode ? isGroupActive : isSingleActive;
                      const resConflict = roomReservationConflictMap[room._id];
                      return (
                        <button
                          key={room._id}
                          type="button"
                          onClick={() => {
                            if (room.isOccupied) return;
                            if (resConflict) {
                              toast({
                                message: `Room ${room.roomNumber} is reserved (#${resConflict.reservationNumber}) for ${resConflict.guestName}. Click Expected Arrivals above to check in this guest.`,
                                type: 'error'
                              });
                              return;
                            }
                            if (isGroupMode) {
                              toggleGroupRoom(room);
                            } else {
                              setStayInfo((prev) => {
                                let updated = { ...prev, room: room._id };
                                if (!Number(updated.durationDays) && !Number(updated.durationHours)) {
                                  updated.durationDays = 1;
                                }
                                return applyAutoTariff(updated, computeRoomDefaultTariff(room, updated));
                              });
                            }
                          }}
                          className={`relative p-3.5 sm:p-4 rounded-2xl border-2 text-center transition-all cursor-pointer ${
                            resConflict
                              ? 'border-rose-200 bg-rose-50/70 text-gray-500 opacity-85 cursor-not-allowed'
                              : active
                                ? isGroupMode
                                  ? 'border-purple-600 bg-purple-600 text-white shadow-lg ring-2 ring-purple-300/60'
                                  : 'border-slate-950 bg-slate-950 text-white shadow-lg ring-2 ring-slate-300/60'
                                : 'border-slate-200 hover:border-slate-900 bg-white hover:shadow-sm'
                          }`}
                        >
                          {active && !resConflict && (
                            <CheckCircle2
                              className="absolute top-2 right-2 text-white"
                              size={16}
                            />
                          )}
                          <h3 className={`font-black text-xl sm:text-2xl font-mono tracking-tight ${active && !resConflict ? 'text-white' : 'text-gray-900'}`}>
                            {room.roomNumber}
                          </h3>
                          {resConflict ? (
                            <div className="text-[9.5px] font-black mt-1 px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 truncate max-w-full">
                              🔒 {resConflict.guestName?.split(' ')[0] || 'Reserved'}
                            </div>
                          ) : (
                            <div className={`text-[10px] sm:text-[11px] font-bold mt-1 px-1.5 py-0.5 rounded-md inline-block truncate max-w-full ${active ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'}`}>
                              {room.floor ? `Fl.${room.floor}` : ''} {room.roomType ? `• ${room.roomType.replace('Standard ', '')}` : ''}
                            </div>
                          )}
                          {room.price24h > 0 ? (
                            <div className={`text-xs sm:text-sm font-black font-mono mt-1 ${active && !resConflict ? 'text-amber-300' : 'text-emerald-700'}`}>
                              ₹{room.price24h}
                            </div>
                          ) : (
                            <div className={`text-[10px] font-bold mt-1 ${active && !resConflict ? 'text-gray-300' : 'text-gray-400'}`}>
                              Flexible ₹
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

            </div>

            {/* RIGHT COLUMN: STICKY LIVE RESERVATION & BILLING DESK (4 Cols on Desktop) */}
            <div className="lg:col-span-4 xl:col-span-4 lg:sticky lg:top-20 space-y-4">
              <div className="bg-gradient-to-b from-gray-950 via-gray-900 to-black p-4 sm:p-5 rounded-2xl text-white shadow-xl border border-gray-800 space-y-3.5">

                {/* SELECTED ROOM STATUS BANNER */}
                <div className="p-3 rounded-xl bg-gray-800/80 border border-gray-700/60 flex items-center justify-between gap-2">
                  {isGroupMode ? (
                    groupSelectedRooms.length > 0 ? (
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="w-2 h-2 rounded-full bg-purple-400 animate-pulse"></span>
                          <h4 className="font-black text-sm text-white tracking-wide truncate">
                            Group • {groupSelectedRooms.map((id) => `Rm ${resolveRoomMeta(id).roomNumber}`).join(', ')}
                          </h4>
                          {groupSelectedRooms.some((id) => !resolveRoomMeta(id).isVacant) && (
                            <span className="text-[9.5px] bg-rose-500/20 text-rose-300 border border-rose-500/40 font-black px-1.5 py-0.5 rounded">
                              Room Occupied
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-bold text-gray-400 mt-0.5 truncate">
                          {stayInfo.occupants} Occupant{Number(stayInfo.occupants) > 1 ? 's' : ''} • {groupName || groupType || 'Group Booking'}
                        </p>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 py-1 text-amber-300">
                        <Bed size={16} className="animate-bounce" />
                        <span className="text-xs font-black">👈 Select rooms for Group</span>
                      </div>
                    )
                  ) : selectedRoomDetails ? (
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                        <h4 className="font-black text-base text-white tracking-wide">
                          Room {selectedRoomDetails.roomNumber}
                        </h4>
                        <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-bold px-1.5 py-0.5 rounded">
                          {selectedRoomDetails.roomType || 'Standard'}
                        </span>
                      </div>
                      <p className="text-[11px] font-bold text-gray-400 mt-0.5">
                        {stayInfo.occupants} Occupant{Number(stayInfo.occupants) > 1 ? 's' : ''} • Floor {selectedRoomDetails.floor || '1'}
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 py-1 text-amber-300">
                      <Bed size={16} className="animate-bounce" />
                      <span className="text-xs font-black">👈 Please select a room</span>
                    </div>
                  )}

                  {!isGroupMode && selectedRoomDetails && (
                    <div className="text-right">
                      <span className="text-[9px] uppercase tracking-wider text-gray-400 block font-bold">Standard</span>
                      <span className="text-xs font-black text-white font-mono">
                        {selectedRoomDetails.price24h ? `₹${selectedRoomDetails.price24h}` : 'Custom'}
                      </span>
                    </div>
                  )}
                </div>

                {selectedRoomConflict && (
                  <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/50 text-rose-200 text-xs font-bold space-y-1">
                    <div className="font-black text-rose-100">
                      🔒 Reservation Overlap Alert
                    </div>
                    <div className="text-[11px] leading-snug">
                      This room is reserved (#{selectedRoomConflict.reservationNumber}) for{' '}
                      <span className="font-black text-white">{selectedRoomConflict.guestName}</span> during these dates.
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/checkin?reservationId=${selectedRoomConflict._id}`)}
                      className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-rose-950 text-[10px] font-black cursor-pointer hover:bg-rose-100"
                    >
                      Load This Reservation →
                    </button>
                  </div>
                )}

                {stayInfo.isBackdated && (
                  <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-bold space-y-1">
                    <div className="flex items-center gap-1.5 font-black text-amber-200">
                      <CalendarClock size={13} />
                      <span>Register / Backdated Check-In</span>
                    </div>
                    <div className="text-[11px] text-amber-300/90 leading-tight">
                      In: {format(new Date(stayInfo.checkInDate || Date.now()), 'dd MMM, hh:mm a')}
                    </div>
                    {stayInfo.isAlreadyCheckedOut && (
                      <span className="inline-block px-1.5 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded text-[10px] font-black uppercase">
                        ✓ Marked as Already Checked Out
                      </span>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between pb-2 border-b border-gray-800">
                  <h3 className="text-sm font-black text-gray-200 flex items-center gap-1.5">
                    <CreditCard className="text-gray-400" size={16} />
                    Payment & Settlement
                  </h3>
                  <span className="text-[10px] text-gray-400 font-mono">
                    {stayInfo.paymentMethod}
                  </span>
                </div>

                {isGroupMode && groupSelectedRooms.length > 0 && (
                  <div className="p-3 bg-purple-950/60 border border-purple-800/80 rounded-xl space-y-1.5 text-xs text-purple-200">
                    <div className="flex justify-between items-center">
                      <span className="font-black uppercase tracking-wider text-[10px] text-purple-300">
                        Multi-Room Master Folio:
                      </span>
                      <span className="font-black text-white">{groupSelectedRooms.length} Rooms</span>
                    </div>
                    <div className="text-[11px] font-bold text-purple-200/90 truncate">
                      {groupSelectedRooms.map((id) => `Room ${resolveRoomMeta(id).roomNumber}`).join(', ')}
                    </div>
                    {Array.isArray(linkedReservation?.roomRates) && linkedReservation.roomRates.length > 0 && (
                      <div className="space-y-1 pt-1">
                        <div className="flex flex-wrap gap-1">
                          {linkedReservation.roomRates.map((rr, idx) => (
                            <span key={idx} className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-900/80 border border-purple-700/70 text-purple-100">
                              Rm {rr.roomNumber || idx + 1}: ₹{Number(rr.ratePerNight || 0).toLocaleString('en-IN')}/N
                            </span>
                          ))}
                        </div>
                        {(Number(linkedReservation.extraCharges) > 0 || Number(linkedReservation.discount) > 0 || Number(linkedReservation.taxAmount) > 0) && (
                          <div className="text-[10px] font-bold text-purple-200/80 flex flex-wrap gap-x-2">
                            {Number(linkedReservation.extraCharges) > 0 && (
                              <span>+ Extra: ₹{Number(linkedReservation.extraCharges).toLocaleString('en-IN')}</span>
                            )}
                            {Number(linkedReservation.discount) > 0 && (
                              <span className="text-emerald-300">- Disc: ₹{Number(linkedReservation.discount).toLocaleString('en-IN')}</span>
                            )}
                            {Number(linkedReservation.taxAmount) > 0 && (
                              <span>GST ({linkedReservation.gstRate}% {linkedReservation.gstType}): ₹{Number(linkedReservation.taxAmount).toLocaleString('en-IN')}</span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* AGREED TOTAL & GST CONTROLS */}
                <div className="pb-3 border-b border-gray-800/80 space-y-2">
                  <div className="flex justify-between items-center">
                    <div>
                      <span className="text-gray-400 font-bold text-xs uppercase tracking-wider block">
                        {stayInfo.gstType === 'exclusive' ? 'Base Room Rate' : 'Agreed Total'}
                      </span>
                      {stayInfo.gstType === 'exclusive' && (
                        <span className="text-[10px] text-blue-400 font-medium">+ {stayInfo.gstRate ?? currentHostel?.gstRate ?? 12}% GST Extra</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-gray-500 font-black">₹</span>
                      <input
                        type="number"
                        placeholder="0"
                        value={stayInfo.gstType === 'exclusive' ? (stayInfo.basePrice || '') : stayInfo.totalAmount}
                        onChange={(e) => handlePriceInput(e.target.value)}
                        className="w-28 bg-transparent text-right font-black text-xl outline-none border-b border-gray-700 focus:border-white text-white placeholder:text-gray-700 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none font-mono"
                      />
                    </div>
                  </div>

                  {/* Standard rate pill if room has pricing and total is different */}
                  {selectedRoomDetails?.price24h > 0 && !isGroupMode && (() => {
                    const stdTariff = selectedRoomDetails.price24h * Math.max(1, Number(stayInfo.durationDays) || 1);
                    const curCompare = stayInfo.gstType === 'exclusive' ? Number(stayInfo.basePrice) : Number(stayInfo.totalAmount);
                    if (curCompare === stdTariff) return null;
                    return (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => handlePriceInput(stdTariff.toString(), false)}
                          className="text-[10px] font-bold text-blue-400 hover:text-blue-300 underline"
                        >
                          💡 Set standard tariff: ₹{stdTariff}
                        </button>
                      </div>
                    );
                  })()}

                  {/* RUNTIME GST TAX SLAB & BILLING MODE SELECTOR (Only shown if property has GST enabled in Properties settings) */}
                  {Boolean(currentHostel?.gstEnabled) && (
                    <div className="pt-2 border-t border-gray-800/60 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className={`w-2 h-2 rounded-full ${stayInfo.gstType !== 'none' && Number(stayInfo.gstRate) > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-gray-500'}`}></span>
                          <span className="text-xs font-bold text-gray-300">GST Slab:</span>
                        </div>
                        {stayInfo.gstType !== 'none' && Number(stayInfo.gstRate) > 0 && (
                          <span className="text-[10px] font-bold text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800/60">
                            {stayInfo.gstRate}% {stayInfo.gstType === 'inclusive' ? 'Included' : '+ Extra'}
                          </span>
                        )}
                      </div>

                      {/* Quick Rate Slabs: 0%, 5%, 12%, 18% */}
                      <div className="grid grid-cols-4 gap-1.5">
                        {[
                          { rate: 0, label: '0%' },
                          { rate: 5, label: '5%' },
                          { rate: 12, label: '12%' },
                          { rate: 18, label: '18%' },
                        ].map((slab) => {
                          const isSelected = slab.rate === 0 
                            ? (stayInfo.gstType === 'none' || Number(stayInfo.gstRate) === 0)
                            : (stayInfo.gstType !== 'none' && Number(stayInfo.gstRate) === slab.rate);

                          return (
                            <button
                              key={slab.rate}
                              type="button"
                              onClick={() => handleSelectGstRate(slab.rate)}
                              className={`py-2 px-1 rounded-xl border text-center transition-all cursor-pointer text-xs font-black ${
                                isSelected
                                  ? 'bg-emerald-600 text-white border-emerald-400 shadow-sm'
                                  : 'bg-gray-900 hover:bg-gray-800 text-gray-300 border-gray-800'
                              }`}
                            >
                              {slab.label}
                            </button>
                          );
                        })}
                      </div>

                      {/* Pricing Style Toggle: Inclusive vs Exclusive */}
                      {stayInfo.gstType !== 'none' && Number(stayInfo.gstRate) > 0 && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 p-2 bg-gray-900/80 rounded-xl border border-gray-800 text-xs">
                          <span className="text-[11px] font-bold text-gray-400">Mode:</span>
                          <div className="flex gap-1 bg-black p-0.5 rounded-lg border border-gray-800">
                            <button
                              type="button"
                              onClick={() => handleSelectGstPricingStyle('inclusive')}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                                stayInfo.gstType === 'inclusive'
                                  ? 'bg-emerald-600 text-white'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                            >
                              GST Included
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSelectGstPricingStyle('exclusive')}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                                stayInfo.gstType === 'exclusive'
                                  ? 'bg-emerald-600 text-white'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                            >
                              + GST Extra
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Live Tax Breakdown Strip */}
                      {stayInfo.gstType !== 'none' && Number(stayInfo.gstRate) > 0 && Number(stayInfo.totalAmount) > 0 && (
                        <div className="p-2 bg-emerald-950/30 border border-emerald-900/40 rounded-xl text-[11px] font-mono text-emerald-400 flex flex-wrap items-center justify-between gap-2">
                          {stayInfo.gstType === 'inclusive' ? (
                            <>
                              <span>Base: ₹{Math.round(Number(stayInfo.totalAmount) / (1 + Number(stayInfo.gstRate || 12) / 100))}</span>
                              <span>+ GST ({stayInfo.gstRate}%): ₹{Number(stayInfo.totalAmount) - Math.round(Number(stayInfo.totalAmount) / (1 + Number(stayInfo.gstRate || 12) / 100))}</span>
                              <span className="font-bold text-white">Grand Total: ₹{stayInfo.totalAmount}</span>
                            </>
                          ) : (
                            <>
                              <span>Base: ₹{stayInfo.basePrice || 0}</span>
                              <span>+ GST ({stayInfo.gstRate}%): ₹{Number(stayInfo.totalAmount) - Number(stayInfo.basePrice || 0)}</span>
                              <span className="font-bold text-white">Grand Total: ₹{stayInfo.totalAmount}</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* ADVANCE PAID */}
                <div className="pb-3 border-b border-gray-800/80 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="text-gray-400 font-bold text-xs uppercase tracking-wider">
                      Advance Paid
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="text-emerald-400 font-black">₹</span>
                      <input
                        type="number"
                        placeholder="0"
                        value={stayInfo.paidAmount}
                        onChange={(e) =>
                          setStayInfo((p) => ({
                            ...p,
                            paidAmount: e.target.value
                          }))
                        }
                        className="w-28 bg-transparent text-right font-black text-xl outline-none border-b border-gray-700 focus:border-emerald-400 text-emerald-400 placeholder:text-emerald-900 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none font-mono"
                      />
                    </div>
                  </div>

                  {/* QUICK ADVANCE CHIPS */}
                  <div className="flex flex-wrap items-center gap-1.5 justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        if (stayInfo.totalAmount) {
                          setStayInfo((p) => ({
                            ...p,
                            paidAmount: p.totalAmount
                          }));
                        }
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-black transition-all ${
                        stayInfo.paidAmount &&
                        stayInfo.totalAmount &&
                        Number(stayInfo.paidAmount) === Number(stayInfo.totalAmount) &&
                        Number(stayInfo.totalAmount) > 0
                          ? 'bg-emerald-500 text-black shadow-xs'
                          : 'bg-gray-800 hover:bg-gray-700 text-gray-300'
                      }`}
                    >
                      ⚡ Full Paid
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (stayInfo.totalAmount) {
                          setStayInfo((p) => ({
                            ...p,
                            paidAmount: Math.round(Number(p.totalAmount) / 2)
                          }));
                        }
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-black transition-all ${
                        stayInfo.paidAmount &&
                        stayInfo.totalAmount &&
                        Number(stayInfo.paidAmount) === Math.round(Number(stayInfo.totalAmount) / 2) &&
                        Number(stayInfo.paidAmount) > 0
                          ? 'bg-amber-400 text-black shadow-xs'
                          : 'bg-gray-800 hover:bg-gray-700 text-gray-300'
                      }`}
                    >
                      50% Half
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setStayInfo((p) => ({
                          ...p,
                          paidAmount: '0'
                        }))
                      }
                      className={`px-2 py-1 rounded text-[11px] font-black transition-all ${
                        stayInfo.paidAmount === '0' || stayInfo.paidAmount === 0
                          ? 'bg-red-500/30 text-red-300 border border-red-500/50'
                          : 'bg-gray-800 hover:bg-gray-700 text-gray-400'
                      }`}
                    >
                      ₹0 Unpaid
                    </button>
                  </div>
                </div>

                {/* BALANCE DUE */}
                <div className="flex justify-between items-center py-1">
                  <span className="text-gray-400 font-bold text-xs uppercase tracking-wider">
                    Balance Due
                  </span>
                  <span
                    className={`font-black text-xl font-mono ${
                      (Number(stayInfo.totalAmount) || 0) - (Number(stayInfo.paidAmount) || 0) > 0
                        ? 'text-orange-400'
                        : 'text-emerald-400'
                    }`}
                  >
                    ₹{Math.max(0, (Number(stayInfo.totalAmount) || 0) - (Number(stayInfo.paidAmount) || 0))}
                    {Number(stayInfo.totalAmount) > 0 && (Number(stayInfo.totalAmount) || 0) - (Number(stayInfo.paidAmount) || 0) === 0 && (
                      <span className="text-[10px] font-bold text-emerald-400 ml-1.5 uppercase tracking-wider">
                        (Cleared)
                      </span>
                    )}
                  </span>
                </div>

                {/* PRIMARY GUEST KHATA / WALLET ALERT */}
                {guests[0]?.ledgerBalance !== undefined && Number(guests[0]?.ledgerBalance) !== 0 && (
                  <div className={`p-2.5 rounded-xl border flex items-center justify-between text-xs animate-in fade-in ${
                    Number(guests[0].ledgerBalance) > 0
                      ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                      : 'bg-red-950/40 border-red-500/40 text-red-300'
                  }`}>
                    <div className="flex items-center gap-2">
                      {Number(guests[0].ledgerBalance) > 0 ? (
                        <span>💼 <strong>Advance Wallet:</strong> ₹{Number(guests[0].ledgerBalance).toLocaleString('en-IN')} available</span>
                      ) : (
                        <span>⚠️ <strong>Previous Khata Due:</strong> ₹{Math.abs(Number(guests[0].ledgerBalance)).toLocaleString('en-IN')} pending</span>
                      )}
                    </div>
                    {Number(guests[0].ledgerBalance) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const total = Number(stayInfo.totalAmount) || 0;
                          const avail = Number(guests[0].ledgerBalance) || 0;
                          const pay = Math.min(total, avail);
                          setStayInfo(p => ({
                            ...p,
                            paidAmount: pay,
                            paymentMethod: 'Wallet'
                          }));
                        }}
                        className="px-2.5 py-1 bg-emerald-500 hover:bg-emerald-400 text-gray-950 font-black rounded-lg text-[10px] transition-transform active:scale-95 cursor-pointer shadow shrink-0 ml-2"
                      >
                        Use Wallet
                      </button>
                    )}
                  </div>
                )}

                {/* PAYMENT METHOD SELECTOR (CASH, UPI, CARD, WALLET, KHATA, MIXED) */}
                <PaymentMethodSelector
                  paymentMethod={stayInfo.paymentMethod || 'Cash'}
                  onChangeMethod={(m) => {
                    setStayInfo((p) => {
                      const shouldAutoFill = (m === 'Khata' && (!p.paidAmount || Number(p.paidAmount) === 0));
                      return {
                        ...p,
                        paymentMethod: m,
                        paidAmount: shouldAutoFill ? p.totalAmount : p.paidAmount
                      };
                    });
                  }}
                  totalAmount={Number(stayInfo.paidAmount) || 0}
                  splitBreakdown={stayInfo.splitBreakdown || { cash: '', upi: '', card: '' }}
                  onChangeSplit={(splits) => setStayInfo((p) => ({ ...p, splitBreakdown: splits }))}
                  allowBankTransfer={Boolean(linkedReservation?.paymentMethod === 'Bank Transfer')}
                  allowWallet={Number(guests[0]?.ledgerBalance) > 0}
                  walletBalance={Number(guests[0]?.ledgerBalance) || 0}
                  allowKhata={true}
                  theme="dark"
                  qrDetails={{
                    roomNumber: selectedRoomDetails?.roomNumber,
                    guestName: guests[0]?.fullName,
                    hostel: selectedRoomDetails?.hostel || activeHostel || user?.assignedHostel
                  }}
                />

                {/* BROKER / AUTO DRIVER / COMMISSION (OPTIONAL) */}
                <div className="pt-2 relative">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-gray-400 flex items-center gap-1">
                      <Car size={11} className="text-amber-400" />
                      <span>Auto / Broker / Referral</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowBrokersModal(true)}
                      className="text-[10px] font-bold text-amber-400 hover:text-amber-300 hover:underline flex items-center gap-0.5 cursor-pointer"
                      title="Open full Brokers & Auto Drivers Directory"
                    >
                      <span>📂 {isHindi ? 'दलाल सूची देखें' : 'View Directory'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 sm:gap-2">
                    {/* 1. Broker Name with Autocomplete */}
                    <div className="sm:col-span-5 relative">
                      <input
                        type="text"
                        name="nx_broker_name"
                        autoComplete="new-password"
                        data-lpignore="true"
                        placeholder="Broker / Auto Name"
                        value={stayInfo.commissionTo}
                        onFocus={() => setShowBrokerSuggestions(true)}
                        onChange={(e) => {
                          setStayInfo((p) => ({
                            ...p,
                            commissionTo: e.target.value
                          }));
                          setShowBrokerSuggestions(true);
                        }}
                        className="w-full bg-gray-800/80 border border-gray-700 rounded-lg px-2.5 py-1.5 font-bold text-xs outline-none focus:border-amber-500 text-white placeholder-gray-500"
                      />

                      {/* Suggestions Dropdown */}
                      {showBrokerSuggestions && knownBrokers.length > 0 && (
                        <div className="absolute left-0 bottom-full mb-1 w-64 bg-gray-900 border border-gray-700 rounded-xl shadow-2xl z-50 py-1.5 max-h-48 overflow-y-auto">
                          <div className="px-2.5 py-1 text-[9px] font-black uppercase tracking-wider text-gray-400 border-b border-gray-800 flex justify-between items-center">
                            <span>Saved Brokers ({knownBrokers.length})</span>
                            <button type="button" onClick={() => setShowBrokerSuggestions(false)} className="text-gray-500 hover:text-white">✕</button>
                          </div>
                          {knownBrokers
                            .filter(b => !stayInfo.commissionTo || b.name.toLowerCase().includes(stayInfo.commissionTo.toLowerCase()) || (b.phone && b.phone.includes(stayInfo.commissionTo)))
                            .slice(0, 5)
                            .map((b, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => {
                                  setStayInfo(p => ({
                                    ...p,
                                    commissionTo: b.name,
                                    commissionPhone: b.phone || p.commissionPhone
                                  }));
                                  setShowBrokerSuggestions(false);
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-gray-800 transition-colors flex items-center justify-between gap-2 border-b border-gray-800/50 last:border-0"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-white truncate">{b.name}</p>
                                  <p className="text-[10px] text-gray-400">
                                    {b.phone ? `📞 ${b.phone}` : 'No phone'} • {b.totalStays} Stays
                                  </p>
                                </div>
                                <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400">
                                  ₹{b.totalCommission}
                                </span>
                              </button>
                            ))}
                        </div>
                      )}
                    </div>

                    {/* 2. Broker Mobile Number with Direct Call Link */}
                    <div className="sm:col-span-4 relative">
                      <input
                        type="tel"
                        maxLength={13}
                        placeholder="Mobile No."
                        value={stayInfo.commissionPhone}
                        onChange={(e) =>
                          setStayInfo((p) => ({
                            ...p,
                            commissionPhone: e.target.value
                          }))
                        }
                        className="w-full bg-gray-800/80 border border-gray-700 rounded-lg pl-2 pr-6 py-1.5 font-bold text-xs outline-none focus:border-amber-500 text-white placeholder-gray-500"
                      />
                      {stayInfo.commissionPhone && (
                        <a
                          href={`tel:${stayInfo.commissionPhone.replace(/\D/g, '')}`}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-emerald-400 hover:text-emerald-300"
                          title={`Call ${stayInfo.commissionPhone}`}
                        >
                          <Phone size={12} />
                        </a>
                      )}
                    </div>

                    {/* 3. Commission Amount */}
                    <div className="sm:col-span-3">
                      <input
                        type="number"
                        placeholder="₹ Comm"
                        value={stayInfo.commissionAmount}
                        onChange={(e) =>
                          setStayInfo((p) => ({
                            ...p,
                            commissionAmount: e.target.value
                          }))
                        }
                        className="w-full bg-gray-800/80 border border-gray-700 rounded-lg px-2 py-1.5 font-bold text-xs outline-none focus:border-amber-500 text-white placeholder-gray-500"
                      />
                    </div>
                  </div>
                </div>

                {/* DESKTOP DIRECT NEXT BUTTON */}
                <div className="hidden lg:block pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    disabled={!isStep1Valid}
                    className="w-full py-3.5 bg-white text-black hover:bg-gray-100 rounded-xl font-black uppercase tracking-wider text-xs flex items-center justify-center gap-2 disabled:opacity-30 disabled:cursor-not-allowed transition-all shadow-lg active:scale-[0.99]"
                  >
                    <span>Continue to Guest Details</span>
                    <ArrowRight size={16} />
                  </button>
                  {!isStep1Valid && (
                    <p className="text-[10px] text-gray-500 text-center mt-1.5 font-bold">
                      {selectedRoomConflict
                        ? `🔒 Reserved for ${selectedRoomConflict.guestName} (#${selectedRoomConflict.reservationNumber})`
                        : !stayInfo.room
                          ? '👉 Please pick a room'
                          : !stayInfo.totalAmount
                            ? '👉 Please enter agreed price'
                            : ''}
                    </p>
                  )}
                </div>

              </div>
            </div>

          </div>

          {/* MOBILE DOCKED BAR */}
          <div className="lg:hidden fixed bottom-16 left-0 right-0 p-3 bg-white/95 backdrop-blur-md border-t border-gray-200 z-30 shadow-xl">
            <div className="flex justify-between items-center px-1 pb-2 text-[11px] font-bold text-gray-700">
              <span>
                Room: <span className="font-black text-black">{selectedRoomDetails?.roomNumber || 'Select Room'}</span>
              </span>
              <span>
                Total: <span className="font-black text-black">₹{stayInfo.totalAmount || 0}</span>
                {stayInfo.paidAmount ? ` (Adv: ₹${stayInfo.paidAmount})` : ''}
              </span>
            </div>
            <button
              onClick={() => setStep(2)}
              disabled={!isStep1Valid}
              className="w-full py-3.5 bg-black text-white rounded-xl font-black uppercase tracking-wider text-xs flex items-center justify-center gap-2 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-gray-800 active:scale-[0.99] transition-all shadow-lg"
            >
              <span>Continue to Guest Details</span>
              <ArrowRight size={18} />
            </button>
          </div>

        </div>
      )}

      {/* =====================================================
          STEP 2
      ===================================================== */}

      {step === 2 && (
        <div className="space-y-6 animate-in slide-in-from-right-4 duration-300">

          {/* TOP BAR */}
          <div className="bg-white rounded-2xl border border-slate-200/90 px-4 py-3 sm:px-5 sm:py-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                ← {isHindi ? 'कमरा/टैरिफ' : 'Room & Tariff'}
              </button>
              <h2 className="text-sm sm:text-base font-black text-slate-950 flex items-center gap-1.5">
                <Users className="text-slate-400" size={17} />
                <span>{stayInfo.occupants} Guest{Number(stayInfo.occupants) > 1 ? 's' : ''}</span>
              </h2>
            </div>

            {waSyncEnabled && (
              <button
                type="button"
                onClick={() => setWaModalOpen(true)}
                className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-all shrink-0 border cursor-pointer active:scale-95 ${
                  waStatus === 'connected'
                    ? 'bg-white border-emerald-300 text-emerald-900 hover:bg-emerald-50'
                    : waStatus === 'connecting'
                    ? 'bg-amber-50 border-amber-300 text-amber-900 animate-pulse'
                    : 'bg-rose-50 border-rose-300 text-rose-900 hover:bg-rose-100'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${
                  waStatus === 'connected'
                    ? 'bg-emerald-500 animate-pulse'
                    : waStatus === 'connecting'
                    ? 'bg-amber-500 animate-pulse'
                    : 'bg-rose-500'
                }`}></span>
                <MessageSquare size={13} className={waStatus === 'connected' ? 'text-emerald-700' : waStatus === 'connecting' ? 'text-amber-700' : 'text-rose-700'} />
                <span>
                  {waStatus === 'connected'
                    ? `WhatsApp (${waPhone ? `+${waPhone}` : 'Linked'})`
                    : waStatus === 'connecting'
                    ? 'Connecting...'
                    : 'Connect WhatsApp'}
                </span>
              </button>
            )}
          </div>

          {/* STEP 2 MAIN CONTENT: SPLIT 2-COLUMN LAYOUT ON DESKTOP IF WA SYNC IS ENABLED */}
          <div className={`grid grid-cols-1 ${waSyncEnabled ? 'lg:grid-cols-12 gap-6 items-start' : 'gap-6'}`}>

            {/* LEFT COLUMN: VERTICAL LIVE WHATSAPP INBOX (STICKY ON DESKTOP) */}
            {waSyncEnabled && (
              <aside className="lg:col-span-4 xl:col-span-4 order-2 lg:order-1">
                <div className="bg-white border border-gray-200/90 rounded-3xl p-4 sm:p-5 shadow-xs lg:sticky lg:top-20 flex flex-col max-h-[calc(100vh-6rem)]">
                  {/* TOP HEADER */}
                  <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-gray-100">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative">
                        <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200/80 flex items-center justify-center shadow-xs shrink-0">
                          <MessageSquare size={18} />
                        </div>
                        {waStatus === 'connected' ? (
                          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-500 border-2 border-white rounded-full"></span>
                        ) : waStatus === 'connecting' ? (
                          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-amber-500 border-2 border-white rounded-full animate-pulse"></span>
                        ) : (
                          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-rose-500 border-2 border-white rounded-full"></span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider truncate">
                            WhatsApp Inbox
                          </h4>
                          <span 
                            className="bg-emerald-100 text-emerald-900 px-2 py-0.5 rounded-full text-[10px] font-black shrink-0"
                            title="Recent incoming WhatsApp ID photos"
                          >
                            {waRecentMedia.length}
                          </span>
                        </div>
                        <p className="text-[10px] font-bold text-gray-500 truncate flex items-center gap-1 mt-0.5">
                          <span className={`w-1.5 h-1.5 rounded-full ${waStatus === 'connected' ? 'bg-emerald-500 animate-pulse' : waStatus === 'connecting' ? 'bg-amber-500' : 'bg-rose-500'}`}></span>
                          <span>{waStatus === 'connected' ? 'Live • 3d Auto-Clean' : waStatus === 'connecting' ? 'Connecting...' : 'Disconnected'}</span>
                          {waPhone && <span className="text-gray-400">• +{waPhone}</span>}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleRefreshWaMedia}
                        disabled={syncingWaMedia}
                        className="px-2.5 py-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-all shadow-xs active:scale-95 disabled:opacity-50"
                        title="Sync latest WhatsApp photos"
                      >
                        <RefreshCw size={12} className={syncingWaMedia ? 'animate-spin text-emerald-600' : 'text-gray-500'} />
                        <span>Sync</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleCleanupUnusedWaMedia}
                        disabled={cleaningWaMedia}
                        className="px-2 py-1.5 bg-red-50 hover:bg-red-100 border border-red-200 text-red-600 font-bold text-xs rounded-xl flex items-center gap-1 transition-all shadow-xs active:scale-95 disabled:opacity-50"
                        title="Delete unused WhatsApp photos from Cloudflare storage"
                      >
                        <Trash2 size={12} className={cleaningWaMedia ? 'animate-spin' : ''} />
                        <span className="hidden sm:inline">Clean</span>
                      </button>

                      {waStatus !== 'connected' && (
                        <button
                          type="button"
                          onClick={() => {
                            setWaModalOpen(true);
                            if (waConnectTab === 'qr' && !waQr) handleStartWhatsApp();
                          }}
                          className={`px-2.5 py-1.5 font-black text-[10px] uppercase tracking-wider rounded-xl shadow-xs transition-all active:scale-95 flex items-center gap-1 ${
                            waStatus === 'connecting'
                              ? 'bg-amber-500 hover:bg-amber-600 text-white animate-pulse'
                              : 'bg-rose-600 hover:bg-rose-700 text-white'
                          }`}
                          title="Click to scan QR / link WhatsApp"
                        >
                          <QrCode size={11} />
                          <span>{waStatus === 'connecting' ? 'Connecting...' : 'Connect'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* LIVE DIAGNOSTIC / LOGOUT ALERT WHEN WHATSAPP HAS AN ISSUE */}
                  {(waLastError || waStatus === 'disconnected') && (
                    <div className={`mb-3 px-3 py-2 rounded-2xl border text-[11px] font-bold flex items-start justify-between gap-2 ${
                      waStatus === 'disconnected'
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}>
                      <span className="leading-snug">
                        {waLastError || 'WhatsApp disconnect hai — photos receive karne ke liye Connect dabakar QR scan ya Pairing Code link karein.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setWaModalOpen(true);
                          if (waConnectTab === 'qr' && !waQr) handleStartWhatsApp();
                        }}
                        className="shrink-0 px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-black uppercase cursor-pointer"
                      >
                        Fix
                      </button>
                    </div>
                  )}

                  {/* SEARCH & FILTER TABS */}
                  <div className="space-y-2 mb-3">
                    <div className="relative">
                      <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type="text"
                        placeholder="Search phone or guest name..."
                        value={waSearchTerm}
                        onChange={(e) => setWaSearchTerm(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-900 outline-none focus:bg-white focus:border-black placeholder-gray-400 transition-colors"
                      />
                    </div>

                    {waRecentMedia.length > 0 && (
                      <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => setWaFilterTab('all')}
                          className={`flex-1 py-1 rounded-lg transition-all ${waFilterTab === 'all' ? 'bg-white text-gray-900 shadow-xs font-black' : 'text-gray-600 hover:text-gray-900'}`}
                        >
                          All ({waRecentMedia.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setWaFilterTab('new')}
                          className={`flex-1 py-1 rounded-lg transition-all ${waFilterTab === 'new' ? 'bg-white text-gray-900 shadow-xs font-black' : 'text-gray-600 hover:text-gray-900'}`}
                        >
                          New ({waRecentMedia.filter(m => m.status !== 'used').length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setWaFilterTab('used')}
                          className={`flex-1 py-1 rounded-lg transition-all ${waFilterTab === 'used' ? 'bg-white text-gray-900 shadow-xs font-black' : 'text-gray-600 hover:text-gray-900'}`}
                        >
                          Used ({waRecentMedia.filter(m => m.status === 'used').length})
                        </button>
                      </div>
                    )}
                  </div>

                  {/* VERTICAL SCROLLABLE LIST OF CARDS */}
                  <div className="flex-1 overflow-y-auto space-y-3 pr-1 custom-scrollbar min-h-[220px]">
                    {waRecentMedia.length === 0 ? (
                      <div className="bg-gray-50/70 rounded-2xl border border-gray-200/80 p-5 text-center space-y-2">
                        <div className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200/60 flex items-center justify-center mx-auto">
                          <MessageSquare size={20} />
                        </div>
                        <h5 className="text-xs font-black text-gray-900">No Photos Received Yet</h5>
                        <p className="text-[11px] font-medium text-gray-500 leading-relaxed">
                          Guest ya receptionist ko WhatsApp par <strong>+{waPhone || 'hotel number'}</strong> par ID bhejne ko bolein. Wo instantly yahan show hogi.
                        </p>
                        <button
                          type="button"
                          onClick={handleRefreshWaMedia}
                          disabled={syncingWaMedia}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-black text-white font-black text-[11px] uppercase tracking-wider rounded-xl hover:bg-gray-800 transition-all shadow-xs active:scale-95 mt-1"
                        >
                          <RefreshCw size={11} className={syncingWaMedia ? 'animate-spin' : ''} />
                          Check for Photos
                        </button>
                      </div>
                    ) : (() => {
                      const filteredWa = waRecentMedia.filter((m) => {
                        if (waFilterTab === 'new' && m.status === 'used') return false;
                        if (waFilterTab === 'used' && m.status !== 'used') return false;
                        if (!waSearchTerm.trim()) return true;
                        const term = waSearchTerm.toLowerCase();
                        return (
                          (m.senderPhone && m.senderPhone.includes(term)) ||
                          (m.senderName && m.senderName.toLowerCase().includes(term))
                        );
                      });
                      if (filteredWa.length === 0) {
                        return (
                          <div className="bg-gray-50 rounded-2xl p-4 text-center text-xs font-bold text-gray-500">
                            No photos match this filter
                          </div>
                        );
                      }
                      const visibleWa = filteredWa.slice(0, waVisibleLimit);
                      return (
                        <>
                          {visibleWa.map((media) => {
                            const mediaUrl = media.imageUrl && media.imageUrl.startsWith('http')
                              ? media.imageUrl
                              : `${API}${media.imageUrl}`;
                            const isUsed = media.status === 'used';
                            const isRecent = (Date.now() - new Date(media.createdAt).getTime()) < 15 * 60 * 1000;
                            const isLid = media.senderPhone && (media.senderPhone.startsWith('155') || media.senderPhone.length > 13);
                            const displaySenderName = media.senderName || (isLid ? 'WhatsApp Contact' : `+${media.senderPhone}`);
                            const displayPhone = isLid ? 'Via WhatsApp' : `+${media.senderPhone}`;

                            return (
                              <div
                                key={media._id}
                                className={`bg-white rounded-2xl border p-3 shadow-xs transition-all hover:shadow-md ${
                                  isUsed ? 'border-gray-200 bg-gray-50/40 opacity-85' : 'border-gray-200 hover:border-black'
                                }`}
                              >
                                {/* SENDER INFO */}
                                <div className="flex items-center justify-between gap-2 mb-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-black text-gray-900 truncate">
                                      {displaySenderName}
                                    </p>
                                    <p className="text-[10px] text-gray-500 font-bold truncate">
                                      {displayPhone}
                                    </p>
                                  </div>
                                  <div className="text-right shrink-0 flex items-center gap-1.5">
                                    {isRecent && !isUsed && (
                                      <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-white text-[8px] font-black uppercase tracking-wider animate-pulse">
                                        NEW
                                      </span>
                                    )}
                                    {isUsed && (
                                      <span className="inline-flex items-center gap-0.5 bg-gray-100 text-gray-700 text-[9px] font-black px-1.5 py-0.5 rounded-full uppercase">
                                        <CheckCircle2 size={10} className="text-emerald-600" /> Attached
                                      </span>
                                    )}
                                    <span className="text-[10px] font-bold text-gray-400 block font-mono">
                                      {getWaRelativeTime(media.createdAt)}
                                    </span>
                                  </div>
                                </div>

                                {/* IMAGE PREVIEW */}
                                <div
                                  onClick={() => setWaPreviewImage(mediaUrl)}
                                  className="relative aspect-[16/10] rounded-xl overflow-hidden bg-gray-100 mb-2.5 cursor-pointer group border border-gray-200/80 flex items-center justify-center"
                                  title="Click to zoom preview"
                                >
                                  <img
                                    src={mediaUrl}
                                    alt="WhatsApp ID"
                                    loading="lazy"
                                    decoding="async"
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                    onError={(e) => {
                                      e.currentTarget.style.display = 'none';
                                    }}
                                  />
                                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-black uppercase tracking-wider gap-1 backdrop-blur-[2px]">
                                    <Search size={13} /> Zoom Photo
                                  </div>
                                </div>

                                {/* 1-CLICK ATTACH & OCR BUTTONS */}
                                <div className="space-y-2 pt-2 border-t border-gray-100">
                                  {guests.map((g, gIdx) => (
                                    <div key={gIdx} className="space-y-1">
                                      {guests.length > 1 && (
                                        <div className="flex items-center justify-between text-[9px] font-black uppercase tracking-wider text-gray-500">
                                          <span>Guest {gIdx + 1} {g.fullName ? `(${g.fullName.split(' ')[0]})` : ''}</span>
                                          {gIdx === 0 && <span className="text-emerald-700">Primary</span>}
                                        </div>
                                      )}
                                      <div className="grid grid-cols-2 gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => handleApplyWhatsAppPhoto(gIdx, mediaUrl, 'front', media._id)}
                                          disabled={scanningOcr.index === gIdx && scanningOcr.side === 'front'}
                                          className="py-1.5 px-2 bg-gray-900 hover:bg-black text-white text-[10px] font-black rounded-xl transition-all uppercase tracking-wider text-center active:scale-95 shadow-xs disabled:opacity-50 flex items-center justify-center gap-1"
                                        >
                                          {scanningOcr.index === gIdx && scanningOcr.side === 'front' ? (
                                            <>
                                              <RefreshCw size={10} className="animate-spin text-emerald-400" />
                                              <span>Scanning...</span>
                                            </>
                                          ) : (
                                            <>
                                              <FileText size={11} className="text-emerald-400" />
                                              <span>+ Front ID</span>
                                            </>
                                          )}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleApplyWhatsAppPhoto(gIdx, mediaUrl, 'back', media._id)}
                                          disabled={scanningOcr.index === gIdx && scanningOcr.side === 'back'}
                                          className="py-1.5 px-2 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black rounded-xl transition-all uppercase tracking-wider text-center active:scale-95 shadow-xs disabled:opacity-50 flex items-center justify-center gap-1"
                                        >
                                          {scanningOcr.index === gIdx && scanningOcr.side === 'back' ? (
                                            <>
                                              <RefreshCw size={10} className="animate-spin" />
                                              <span>Scanning...</span>
                                            </>
                                          ) : (
                                            <>
                                              <RotateCcw size={11} />
                                              <span>+ Back ID</span>
                                            </>
                                          )}
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                          {filteredWa.length > waVisibleLimit && (
                            <button
                              type="button"
                              onClick={() => setWaVisibleLimit((n) => n + 40)}
                              className="w-full py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl text-xs font-black cursor-pointer"
                            >
                              Load More Photos ({filteredWa.length - waVisibleLimit} remaining)
                            </button>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>
              </aside>
            )}

            {/* RIGHT COLUMN: GUEST FORMS & ACTIONS */}
            <div className={`${waSyncEnabled ? 'lg:col-span-8 xl:col-span-8 order-1 lg:order-2' : ''} space-y-6`}>

          {/* GUESTS */}


          {frequentCoGuests.length > 0 && (
            <div className="bg-gray-50/90 border border-gray-200/90 p-4 sm:p-5 rounded-2xl mb-6 shadow-2xs">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider flex items-center gap-2">
                  <Users size={14} className="text-gray-500" />
                  <span>Past Companions</span>
                </h4>
                <span className="text-[10px] font-bold text-gray-600 bg-white px-2 py-0.5 rounded-md border border-gray-200">
                  {frequentCoGuests.length}
                </span>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1.5 custom-scrollbar">
                {frequentCoGuests.filter(Boolean).map((cg, cgIdx) => (
                  <button
                    key={cg._id || cgIdx}
                    type="button"
                    onClick={() => {
                      const emptyIdx = guests.findIndex((g, i) => i > 0 && !g.fullName);
                      if (emptyIdx !== -1) {
                        setGuests(prev => {
                          const updated = [...prev];
                          updated[emptyIdx] = {
                            ...updated[emptyIdx],
                            fullName: cg.fullName || '',
                            mobileNumber: cg.mobileNumber || '',
                            idProofType: cg.idProofType || 'Aadhaar',
                            idProofNumber: cg.idProofNumber || '',
                            idProofImage: cg.idProofImage || '',
                            idProofImageBack: cg.idProofImageBack || '',
                            gender: cg.gender || '',
                            dateOfBirth: cg.dateOfBirth || '',
                            address: cg.address || '',
                            _id: cg._id || null,
                            isSearching: false
                          };
                          return updated;
                        });
                        toast({ message: `${cg.fullName} added to Guest ${emptyIdx + 1}!`, type: 'success' });
                      } else {
                        setGuests(prev => [
                          ...prev,
                          {
                            fullName: cg.fullName || '',
                            mobileNumber: cg.mobileNumber || '',
                            idProofType: cg.idProofType || 'Aadhaar',
                            idProofNumber: cg.idProofNumber || '',
                            idProofImage: cg.idProofImage || '',
                            idProofImageBack: cg.idProofImageBack || '',
                            gender: cg.gender || '',
                            dateOfBirth: cg.dateOfBirth || '',
                            address: cg.address || '',
                            _id: cg._id || null,
                            isSearching: false
                          }
                        ]);
                        setStayInfo(p => ({ ...p, occupants: (Number(p.occupants) || 1) + 1 }));
                        toast({ message: `${cg.fullName} added as Guest ${guests.length + 1}!`, type: 'success' });
                      }
                    }}
                    className="shrink-0 flex items-center gap-3 bg-white hover:bg-gray-100/80 px-3.5 py-2.5 rounded-xl border border-gray-200 hover:border-black transition-all active:scale-95 cursor-pointer text-left group shadow-2xs"
                  >
                    <div className="w-8 h-8 rounded-lg bg-gray-900 text-white flex items-center justify-center font-black text-xs shrink-0 group-hover:bg-black">
                      {cg.fullName?.charAt(0)?.toUpperCase() || 'G'}
                    </div>
                    <div>
                      <p className="text-xs font-black text-gray-900 group-hover:text-black leading-tight flex items-center gap-1.5">
                        <span>{cg.fullName}</span>
                        {cgIdx === 0 && (
                          <span className="text-[9px] bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold px-1.5 py-0.2 rounded">
                            Recent
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] font-bold text-gray-400 mt-0.5">{cg.mobileNumber || 'No phone'}</p>
                    </div>
                    <div className="w-5 h-5 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 group-hover:bg-black group-hover:text-white transition-colors ml-1 shrink-0">
                      <Plus size={12} />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
          {guests.map(
            (guest, index) => (
              <div
                key={index}
                className="bg-white rounded-3xl border-2 border-gray-100 shadow-sm overflow-hidden focus-within:border-gray-300 transition-colors"
              >

                {/* HEADER */}

                <div className="bg-gray-50 px-6 py-4 border-b border-gray-100 flex justify-between items-center">

                  <h3 className="font-black text-gray-900 flex items-center gap-3 text-lg">

                    <div className="w-8 h-8 rounded-full bg-black text-white flex items-center justify-center text-sm">
                      {index + 1}
                    </div>

                    Guest{' '}

                    {index === 0 && (
                      <span className="bg-black text-white text-[9px] px-2 py-1 rounded uppercase tracking-widest ml-2">
                        Primary
                      </span>
                    )}

                  </h3>

                  {guest.isAadhaarVerified && (
                    <span className="text-[10px] font-black text-emerald-800 bg-emerald-100 border border-emerald-300 px-3 py-1.5 rounded-full uppercase tracking-wider flex items-center gap-1 shadow-2xs">
                      <ShieldCheck size={13} className="text-emerald-700" />
                      UIDAI Verified
                    </span>
                  )}

                  {guest._id && (
                    <span className="text-[10px] font-black text-green-700 bg-green-100 px-3 py-1.5 rounded-full uppercase tracking-wider flex items-center gap-1">
                      <CheckCircle2 size={12} />
                      Returning
                    </span>
                  )}

                </div>

                {/* FORM */}

                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 relative">
                  {/* Indian vs Foreign / International Guest (FRRO Form-C) Toggle */}
                  <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                    <div>
                      <p className="text-xs font-black text-slate-900">Guest Residency / Compliance Type</p>
                      <p className="text-[11px] text-slate-500">Switch to Foreign Guest for Passport, Visa &amp; FRRO Form-C details (+Country Code allowed).</p>
                    </div>
                    <div className="inline-flex bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
                      <button
                        type="button"
                        onClick={() => {
                          handleGuestChange(index, 'isForeignGuest', false);
                          handleGuestChange(index, 'nationality', 'India');
                          handleGuestChange(index, 'cFormStatus', 'Not Applicable');
                          handleGuestChange(index, 'passportNumber', '');
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          !guest.isForeignGuest ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Indian Guest
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleGuestChange(index, 'isForeignGuest', true);
                          handleGuestChange(index, 'idProofType', 'Passport');
                          if (!guest.nationality || guest.nationality === 'India') handleGuestChange(index, 'nationality', '');
                          if (!guest.cFormStatus || guest.cFormStatus === 'Not Applicable') handleGuestChange(index, 'cFormStatus', 'Pending');
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          guest.isForeignGuest ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        🌍 Foreign Guest (Form-C)
                      </button>
                    </div>
                  </div>

                  {guest.isSearching && (
                    <div className="absolute top-6 right-6 text-xs font-bold text-blue-500 flex items-center gap-1 bg-blue-50 px-3 py-1.5 rounded-full">
                      <Search
                        size={14}
                        className="animate-spin"
                      />
                      Searching history...
                    </div>
                  )}

                  {/* MOBILE */}
                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2">
                      {guest.isForeignGuest ? 'International Phone / WhatsApp' : 'Mobile Number'}{' '}
                      {index === 0 && (
                        <span className="text-red-500">*</span>
                      )}
                      {index > 0 && (
                        <span className="text-gray-400 font-normal normal-case">(Optional)</span>
                      )}
                    </label>

                    <input
                      type="tel"
                      name={`nx_guest_mobile_${index}`}
                      autoComplete="new-password"
                      data-lpignore="true"
                      required={index === 0 && !guest.isForeignGuest}
                      placeholder={
                        guest.isForeignGuest
                          ? '+1 555 123 4567 / +44...'
                          : (index === 0 ? '10-digit mobile' : 'Mobile (optional)')
                      }
                      value={guest.mobileNumber}
                      onChange={(e) =>
                        handleGuestChange(
                          index,
                          'mobileNumber',
                          e.target.value
                        )
                      }
                      className={`w-full px-5 py-4 bg-gray-50 border-2 rounded-2xl focus:ring-0 outline-none font-black text-lg transition-colors ${
                        guest._id
                          ? 'border-green-300 bg-green-50 text-green-900'
                          : 'border-gray-100 focus:border-black text-gray-900'
                      }`}
                    />
                  </div>

                  {/* NAME */}
                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2">
                      Full Name{' '}
                      <span className="text-red-500">*</span>
                    </label>

                    <input
                      type="text"
                      name={`nx_guest_fullname_${index}`}
                      autoComplete="new-password"
                      data-lpignore="true"
                      required
                      placeholder="Guest full name"
                      value={
                        guest.fullName
                      }
                      onChange={(e) =>
                        handleGuestChange(
                          index,
                          'fullName',
                          e.target.value
                        )
                      }
                      className="w-full px-5 py-4 bg-gray-50 border-2 border-gray-100 rounded-2xl focus:border-black focus:ring-0 outline-none font-black text-lg text-gray-900 transition-colors"
                    />
                  </div>

                  {/* FOREIGN GUEST / FRRO FORM-C DETAILS PANEL */}
                  {guest.isForeignGuest && (
                    <div className="md:col-span-2 p-4 sm:p-5 rounded-2xl bg-indigo-50/60 border-2 border-indigo-200/70 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-black text-indigo-900 uppercase tracking-wider">
                          🌍 Foreign Guest Passport, Visa &amp; FRRO Form-C Details
                        </span>
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                          Submit Form-C within 24h of arrival
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Nationality / Country <span className="text-red-500">*</span></label>
                          <input
                            type="text"
                            required={Boolean(guest.isForeignGuest && index === 0)}
                            placeholder="e.g. USA, UK, Germany, UAE"
                            value={guest.nationality || ''}
                            onChange={(e) => handleGuestChange(index, 'nationality', e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none focus:border-indigo-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Passport Number <span className="text-red-500">*</span></label>
                          <input
                            type="text"
                            required={Boolean(guest.isForeignGuest && index === 0)}
                            placeholder="e.g. Z1234567"
                            value={guest.passportNumber || ''}
                            onChange={(e) => {
                              const val = e.target.value.toUpperCase();
                              handleGuestChange(index, 'passportNumber', val);
                              handleGuestChange(index, 'idProofType', 'Passport');
                              handleGuestChange(index, 'idProofNumber', val);
                            }}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold uppercase outline-none focus:border-indigo-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Passport Expiry <span className="text-red-500">*</span></label>
                          <input
                            type="date"
                            required={Boolean(guest.isForeignGuest && index === 0)}
                            value={guest.passportExpiry || ''}
                            onChange={(e) => handleGuestChange(index, 'passportExpiry', e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Passport Issue Date</label>
                          <input
                            type="date"
                            value={guest.passportIssueDate || ''}
                            onChange={(e) => handleGuestChange(index, 'passportIssueDate', e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Passport Place of Issue</label>
                          <input
                            type="text"
                            placeholder="e.g. London / New York"
                            value={guest.passportPlaceOfIssue || ''}
                            onChange={(e) => handleGuestChange(index, 'passportPlaceOfIssue', e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Employed in India?</label>
                          <select
                            value={guest.employedInIndia ? 'yes' : 'no'}
                            onChange={(e) => handleGuestChange(index, 'employedInIndia', e.target.value === 'yes')}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none"
                          >
                            <option value="no">No</option>
                            <option value="yes">Yes</option>
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Visa Number <span className="text-red-500">*</span></label>
                          <input
                            type="text"
                            required={Boolean(guest.isForeignGuest && index === 0 && !['Nepal/Bhutan Exempt', 'OCI'].includes(guest.visaType))}
                            placeholder="e.g. IN12345678"
                            value={guest.visaNumber || ''}
                            onChange={(e) => handleGuestChange(index, 'visaNumber', e.target.value.toUpperCase())}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold uppercase outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Visa Type <span className="text-red-500">*</span></label>
                          <select
                            required={Boolean(guest.isForeignGuest && index === 0)}
                            value={guest.visaType || ''}
                            onChange={(e) => handleGuestChange(index, 'visaType', e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none"
                          >
                            <option value="">Select Visa Type</option>
                            <option value="Tourist">Tourist</option>
                            <option value="e-Visa">e-Visa</option>
                            <option value="Business">Business</option>
                            <option value="Medical">Medical</option>
                            <option value="OCI">OCI</option>
                            <option value="Nepal/Bhutan Exempt">Nepal/Bhutan Exempt</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Visa Expiry</label>
                          <input
                            type="date"
                            value={guest.visaExpiry || ''}
                            onChange={(e) => handleGuestChange(index, 'visaExpiry', e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Visa Issue Date / Place</label>
                          <div className="flex gap-1.5">
                            <input
                              type="date"
                              value={guest.visaIssueDate || ''}
                              onChange={(e) => handleGuestChange(index, 'visaIssueDate', e.target.value)}
                              className="w-1/2 px-2 py-2.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold outline-none"
                            />
                            <input
                              type="text"
                              placeholder="Place"
                              value={guest.visaPlaceOfIssue || ''}
                              onChange={(e) => handleGuestChange(index, 'visaPlaceOfIssue', e.target.value)}
                              className="w-1/2 px-2 py-2.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold outline-none"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Purpose of Visit <span className="text-red-500">*</span></label>
                          <select
                            required={Boolean(guest.isForeignGuest && index === 0)}
                            value={guest.purposeOfVisit || ''}
                            onChange={(e) => handleGuestChange(index, 'purposeOfVisit', e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none"
                          >
                            <option value="">Select Purpose</option>
                            <option value="Tourism">Tourism</option>
                            <option value="Business">Business</option>
                            <option value="Medical">Medical</option>
                            <option value="Conference / Event">Conference / Event</option>
                            <option value="Transit">Transit</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">India Arrival Date</label>
                          <input
                            type="date"
                            value={guest.indiaArrivalDate || ''}
                            onChange={(e) => handleGuestChange(index, 'indiaArrivalDate', e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Arrived From <span className="text-red-500">*</span></label>
                          <input
                            type="text"
                            required={Boolean(guest.isForeignGuest && index === 0)}
                            placeholder="e.g. Delhi / London"
                            value={guest.arrivedFrom || ''}
                            onChange={(e) => handleGuestChange(index, 'arrivedFrom', e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Next Destination</label>
                          <input
                            type="text"
                            placeholder="e.g. Jaipur / Mumbai"
                            value={guest.nextDestination || ''}
                            onChange={(e) => handleGuestChange(index, 'nextDestination', e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-indigo-900 uppercase mb-1">Form-C Status &amp; Ref</label>
                          <div className="flex gap-1.5">
                            <select
                              value={guest.cFormStatus || 'Pending'}
                              onChange={(e) => handleGuestChange(index, 'cFormStatus', e.target.value)}
                              className="w-1/2 px-2 py-2.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold outline-none"
                            >
                              <option value="Pending">Pending</option>
                              <option value="Submitted">Submitted</option>
                            </select>
                            <input
                              type="text"
                              placeholder="Ref #"
                              value={guest.cFormNumber || ''}
                              onChange={(e) => handleGuestChange(index, 'cFormNumber', e.target.value.toUpperCase())}
                              className="w-1/2 px-2 py-2.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold uppercase outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* ID & DEMOGRAPHICS: ID TYPE, ID NUMBER (WITH VERHOEFF CHECK), GENDER & DOB */}
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2">
                        ID Type
                      </label>
                      <select
                        value={guest.idProofType}
                        onChange={(e) =>
                          handleGuestChange(
                            index,
                            'idProofType',
                            e.target.value
                          )
                        }
                        className="w-full px-4 py-4 bg-gray-50 border-2 border-gray-100 rounded-2xl focus:border-black focus:ring-0 outline-none font-bold text-sm text-gray-900 transition-colors"
                      >
                        <option>Aadhaar</option>
                        <option value="PAN">PAN Card</option>
                        <option>Passport</option>
                        <option>DL</option>
                        <option>Voter ID</option>
                        <option>Other</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2 flex items-center justify-between">
                        <span>ID Number</span>
                        {guest.idProofType === 'Aadhaar' && guest.idProofNumber && (guest.idProofNumber.replace(/\s+/g, '').length === 12) && (() => {
                          const validRes = validateAadhaarNumber(guest.idProofNumber);
                          return !validRes.valid ? (
                            <span className="text-red-500 text-[9px] flex items-center gap-0.5 font-bold bg-red-50 px-1.5 py-0.5 rounded border border-red-200" title={validRes.error}>
                              <AlertTriangle size={10} /> Invalid
                            </span>
                          ) : null;
                        })()}
                      </label>
                      <input
                        type="text"
                        placeholder={guest.idProofType === 'Aadhaar' ? "12-digit Aadhaar Number" : "ID Number"}
                        value={guest.idProofNumber || ''}
                        onChange={(e) =>
                          handleGuestChange(
                            index,
                            'idProofNumber',
                            e.target.value
                          )
                        }
                        className="w-full px-4 py-4 bg-gray-50 border-2 border-gray-100 rounded-2xl focus:border-black focus:ring-0 outline-none font-bold text-sm text-gray-900 uppercase transition-colors"
                      />
                    </div>
                  </div>

                  {/* GENDER & DOB */}
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2">
                        Gender
                      </label>
                      <select
                        value={guest.gender || ''}
                        onChange={(e) =>
                          handleGuestChange(
                            index,
                            'gender',
                            e.target.value
                          )
                        }
                        className="w-full px-4 py-4 bg-gray-50 border-2 border-gray-100 rounded-2xl focus:border-black focus:ring-0 outline-none font-bold text-sm text-gray-900 transition-colors"
                      >
                        <option value="">Select</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2">
                        DOB / Year
                      </label>
                      <input
                        type="text"
                        placeholder="DD/MM/YYYY or YYYY"
                        value={guest.dateOfBirth || ''}
                        onChange={(e) =>
                          handleGuestChange(
                            index,
                            'dateOfBirth',
                            e.target.value
                          )
                        }
                        className="w-full px-4 py-4 bg-gray-50 border-2 border-gray-100 rounded-2xl focus:border-black focus:ring-0 outline-none font-bold text-sm text-gray-900 transition-colors"
                      />
                    </div>
                  </div>

                  {/* IMAGE */}

                  {/* ID PROOF DOCUMENT UPLOADS */}
                  <div className="col-span-1 md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-5 pt-3 border-t border-gray-100">
                    {/* FRONT SIDE */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest">
                          ID Front (Opt)
                        </label>
                        {waSyncEnabled && waRecentMedia.length > 0 && !guest.idProofImage && (
                          <button
                            type="button"
                            onClick={() => handleOpenWaPicker(index, 'front')}
                            className="text-[10px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-2 py-0.5 rounded-lg border border-emerald-200 flex items-center gap-1 transition-all"
                            title="Select from WhatsApp Inbox"
                          >
                            <MessageSquare size={10} />
                            <span>WA ({waRecentMedia.length})</span>
                          </button>
                        )}
                      </div>

                      {!guest.idProofImage ? (
                        <>
                          <div 
                            className="grid grid-cols-3 gap-2"
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              const f = e.dataTransfer.files[0];
                              if (f) handleImageUpload(index, f, 'front');
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => setLiveScannerState({ isOpen: true, index, side: 'front' })}
                              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 bg-emerald-50/70 hover:bg-emerald-100 border border-emerald-200 hover:border-emerald-500 rounded-2xl cursor-pointer transition-all group text-emerald-800"
                              title="Open Live Webcam / Camera Scanner"
                            >
                              <QrCode size={18} className="text-emerald-600 transition-colors" />
                              <span className="text-[11px] font-black uppercase tracking-wider">
                                Live Cam
                              </span>
                            </button>

                            <label
                              htmlFor={`cam-front-${index}`}
                              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 bg-gray-50 hover:bg-gray-100 border border-gray-200 hover:border-black rounded-2xl cursor-pointer transition-all group text-gray-600 hover:text-black"
                            >
                              <Camera size={18} className="text-gray-500 group-hover:text-black transition-colors" />
                              <span className="text-[11px] font-black uppercase tracking-wider">
                                Camera
                              </span>
                              <input
                                id={`cam-front-${index}`}
                                type="file"
                                accept="image/*"
                                capture="environment"
                                className="hidden"
                                onClick={(e) => { e.target.value = null; }}
                                onChange={(e) =>
                                  handleImageUpload(index, e.target.files[0], 'front')
                                }
                              />
                            </label>

                            <label
                              htmlFor={`gal-front-${index}`}
                              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 bg-gray-50 hover:bg-gray-100 border border-gray-200 hover:border-black rounded-2xl cursor-pointer transition-all group text-gray-600 hover:text-black"
                            >
                              <ImageIcon size={18} className="text-gray-500 group-hover:text-black transition-colors" />
                              <span className="text-[11px] font-black uppercase tracking-wider">
                                Upload
                              </span>
                              <input
                                id={`gal-front-${index}`}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onClick={(e) => { e.target.value = null; }}
                                onChange={(e) =>
                                  handleImageUpload(index, e.target.files[0], 'front')
                                }
                              />
                            </label>
                          </div>

                          {uploadingImage && !guest.idProofImage && (
                            <div className="mt-2 text-[10px] font-bold text-blue-600 bg-blue-50 p-2 rounded-xl flex items-center justify-center gap-2">
                              <span className="w-3 h-3 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                              Uploading...
                            </div>
                          )}
                          {scanningQr.index === index && scanningQr.side === 'front' && (
                            <div className="mt-2 text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-300 p-2 rounded-xl flex items-center justify-center gap-2 animate-pulse">
                              <ShieldCheck size={13} className="text-emerald-600 animate-bounce" />
                              Scanning Aadhaar Secure QR Code...
                            </div>
                          )}
                          {scanningOcr.index === index && scanningOcr.side === 'front' && (
                            <div className="mt-2 text-[10px] font-bold text-purple-700 bg-purple-50 border border-purple-200 p-2 rounded-xl flex items-center justify-center gap-2 animate-pulse">
                              <Sparkles size={12} className="animate-spin text-purple-600" />
                              AI Vision scanning details...
                            </div>
                          )}
                        </>
                      ) : (
                        <div>
                          <div className="relative mt-2 rounded-xl overflow-hidden border-2 border-green-500 shadow-sm group h-[88px]">
                            <img 
                              src={getFullImageUrl(guest.idProofImage)} 
                              alt="ID Front" 
                              className="w-full h-full object-cover" 
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                            <div className="absolute inset-0 bg-black/40 flex items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                              <a href={getFullImageUrl(guest.idProofImage)} target="_blank" rel="noreferrer" className="text-white text-[10px] font-black uppercase tracking-widest bg-black/60 px-2 py-1 rounded-full backdrop-blur-sm hover:bg-black transition-colors">
                                View
                              </a>
                              <button
                                type="button"
                                onClick={() => handleQuickRotate(index, 'front')}
                                className="text-white text-[10px] font-black uppercase tracking-widest bg-gray-800/90 hover:bg-gray-700 px-2 py-1 rounded-full backdrop-blur-sm transition-colors flex items-center gap-1 shadow-xs"
                                title="1-Click Rotate 90°"
                              >
                                <RotateCw size={10} /> 90°
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenCropModal(index, 'front', guest.idProofImage)}
                                className="text-white text-[10px] font-black uppercase tracking-widest bg-blue-600/90 hover:bg-blue-500 px-2 py-1 rounded-full backdrop-blur-sm transition-colors flex items-center gap-1 shadow-xs"
                                title="Crop & Enhance Document"
                              >
                                <Crop size={10} /> Crop
                              </button>
                              <button
                                type="button"
                                onClick={() => handleManualScanAadhaarQr(index, guest.idProofImage, 'front')}
                                className="text-white text-[10px] font-black uppercase tracking-widest bg-emerald-600/90 hover:bg-emerald-500 px-2 py-1 rounded-full backdrop-blur-sm transition-colors flex items-center gap-1 shadow-xs"
                                title="Scan Aadhaar QR"
                              >
                                <QrCode size={10} /> QR
                              </button>
                            </div>
                            <button 
                              onClick={() => {
                                const newGuests = [...guests];
                                newGuests[index].idProofImage = '';
                                setGuests(newGuests);
                              }} 
                              className="absolute top-1 right-1 bg-red-500 text-white rounded-full p-1 shadow-md hover:bg-red-600 transition-colors opacity-0 group-hover:opacity-100"
                              title="Remove Image"
                            >
                              <X size={14} />
                            </button>
                          </div>
                          {/* Quick Actions under Front ID */}
                          <div className="flex items-center gap-1 mt-1.5">
                            <button
                              type="button"
                              onClick={() => handleQuickRotate(index, 'front', 90)}
                              className="py-1 px-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 transition-colors border border-gray-200 cursor-pointer active:scale-95"
                              title="Rotate 90°"
                            >
                              <RotateCw size={11} className="text-gray-500" /> Rotate
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenCropModal(index, 'front', guest.idProofImage)}
                              className="flex-1 py-1 px-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 transition-colors border border-gray-200 cursor-pointer active:scale-95"
                              title="Crop"
                            >
                              <Crop size={11} className="text-gray-500" /> Crop
                            </button>
                          </div>
                          {scanningQr.index === index && scanningQr.side === 'front' && (
                            <div className="mt-1 text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-300 p-1.5 rounded-xl flex items-center justify-center gap-1.5 animate-pulse">
                              <ShieldCheck size={12} className="text-emerald-600 animate-bounce" />
                              Scanning Aadhaar QR...
                            </div>
                          )}
                          {scanningOcr.index === index && scanningOcr.side === 'front' && (
                            <div className="mt-1 text-[10px] font-bold text-purple-700 bg-purple-50 border border-purple-200 p-1.5 rounded-xl flex items-center justify-center gap-1.5 animate-pulse">
                              <Sparkles size={12} className="animate-spin text-purple-600" />
                              AI Vision scanning...
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* BACK SIDE */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest">
                          ID Back (Opt)
                        </label>
                        {waSyncEnabled && waRecentMedia.length > 0 && !guest.idProofImageBack && (
                          <button
                            type="button"
                            onClick={() => handleOpenWaPicker(index, 'back')}
                            className="text-[10px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-2 py-0.5 rounded-lg border border-emerald-200 flex items-center gap-1 transition-all"
                            title="Select from WhatsApp Inbox"
                          >
                            <MessageSquare size={10} />
                            <span>WA ({waRecentMedia.length})</span>
                          </button>
                        )}
                      </div>

                      {!guest.idProofImageBack ? (
                        <>
                          <div 
                            className="grid grid-cols-3 gap-2"
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              const f = e.dataTransfer.files[0];
                              if (f) handleImageUpload(index, f, 'back');
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => setLiveScannerState({ isOpen: true, index, side: 'back' })}
                              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 bg-emerald-50/70 hover:bg-emerald-100 border border-emerald-200 hover:border-emerald-500 rounded-2xl cursor-pointer transition-all group text-emerald-800"
                              title="Live Auto Aadhaar QR Scanner"
                            >
                              <QrCode size={18} className="text-emerald-600 transition-colors" />
                              <span className="text-[11px] font-black uppercase tracking-wider">
                                Live QR
                              </span>
                            </button>

                            <label
                              htmlFor={`cam-back-${index}`}
                              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 bg-gray-50 hover:bg-gray-100 border border-gray-200 hover:border-black rounded-2xl cursor-pointer transition-all group text-gray-600 hover:text-black"
                            >
                              <Camera size={18} className="text-gray-500 group-hover:text-black transition-colors" />
                              <span className="text-[11px] font-black uppercase tracking-wider">
                                Camera
                              </span>
                              <input
                                id={`cam-back-${index}`}
                                type="file"
                                accept="image/*"
                                capture="environment"
                                className="hidden"
                                onClick={(e) => { e.target.value = null; }}
                                onChange={(e) =>
                                  handleImageUpload(index, e.target.files[0], 'back')
                                }
                              />
                            </label>

                            <label
                              htmlFor={`gal-back-${index}`}
                              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 bg-gray-50 hover:bg-gray-100 border border-gray-200 hover:border-black rounded-2xl cursor-pointer transition-all group text-gray-600 hover:text-black"
                            >
                              <ImageIcon size={18} className="text-gray-500 group-hover:text-black transition-colors" />
                              <span className="text-[11px] font-black uppercase tracking-wider">
                                Upload
                              </span>
                              <input
                                id={`gal-back-${index}`}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onClick={(e) => { e.target.value = null; }}
                                onChange={(e) =>
                                  handleImageUpload(index, e.target.files[0], 'back')
                                }
                              />
                            </label>
                          </div>

                          {uploadingImage && !guest.idProofImageBack && (
                            <div className="mt-2 text-[10px] font-bold text-blue-600 bg-blue-50 p-2 rounded-xl flex items-center justify-center gap-2">
                              <span className="w-3 h-3 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                              Uploading...
                            </div>
                          )}
                          {scanningQr.index === index && scanningQr.side === 'back' && (
                            <div className="mt-2 text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-300 p-2 rounded-xl flex items-center justify-center gap-2 animate-pulse">
                              <ShieldCheck size={13} className="text-emerald-600 animate-bounce" />
                              Scanning Aadhaar Secure QR Code...
                            </div>
                          )}
                          {scanningOcr.index === index && scanningOcr.side === 'back' && (
                            <div className="mt-2 text-[10px] font-bold text-purple-700 bg-purple-50 border border-purple-200 p-2 rounded-xl flex items-center justify-center gap-2 animate-pulse">
                              <Sparkles size={12} className="animate-spin text-purple-600" />
                              AI Vision extracting address...
                            </div>
                          )}
                        </>
                      ) : (
                        <div>
                          <div className="relative mt-2 rounded-xl overflow-hidden border-2 border-green-500 shadow-sm group h-[88px]">
                            <img 
                              src={getFullImageUrl(guest.idProofImageBack)} 
                              alt="ID Back" 
                              className="w-full h-full object-cover" 
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                            <div className="absolute inset-0 bg-black/40 flex items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                              <a href={getFullImageUrl(guest.idProofImageBack)} target="_blank" rel="noreferrer" className="text-white text-[10px] font-black uppercase tracking-widest bg-black/60 px-2 py-1 rounded-full backdrop-blur-sm hover:bg-black transition-colors">
                                View
                              </a>
                              <button
                                type="button"
                                onClick={() => handleQuickRotate(index, 'back')}
                                className="text-white text-[10px] font-black uppercase tracking-widest bg-gray-800/90 hover:bg-gray-700 px-2 py-1 rounded-full backdrop-blur-sm transition-colors flex items-center gap-1 shadow-xs"
                                title="1-Click Rotate 90°"
                              >
                                <RotateCw size={10} /> 90°
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenCropModal(index, 'back', guest.idProofImageBack)}
                                className="text-white text-[10px] font-black uppercase tracking-widest bg-blue-600/90 hover:bg-blue-500 px-2 py-1 rounded-full backdrop-blur-sm transition-colors flex items-center gap-1 shadow-xs"
                                title="Crop & Enhance Document"
                              >
                                <Crop size={10} /> Crop
                              </button>
                              <button
                                type="button"
                                onClick={() => handleManualScanAadhaarQr(index, guest.idProofImageBack, 'back')}
                                className="text-white text-[10px] font-black uppercase tracking-widest bg-emerald-600/90 hover:bg-emerald-500 px-2 py-1 rounded-full backdrop-blur-sm transition-colors flex items-center gap-1 shadow-xs"
                                title="Scan Aadhaar QR"
                              >
                                <QrCode size={10} /> QR
                              </button>
                            </div>
                            <button 
                              onClick={() => {
                                const newGuests = [...guests];
                                newGuests[index].idProofImageBack = '';
                                setGuests(newGuests);
                              }} 
                              className="absolute top-1 right-1 bg-red-500 text-white rounded-full p-1 shadow-md hover:bg-red-600 transition-colors opacity-0 group-hover:opacity-100"
                              title="Remove Image"
                            >
                              <X size={14} />
                            </button>
                          </div>
                          {/* Quick Actions under Back ID */}
                          <div className="flex items-center gap-1 mt-1.5">
                            <button
                              type="button"
                              onClick={() => handleQuickRotate(index, 'back', 90)}
                              className="py-1 px-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 transition-colors border border-gray-200 cursor-pointer active:scale-95"
                              title="Rotate 90°"
                            >
                              <RotateCw size={11} className="text-gray-500" /> Rotate
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenCropModal(index, 'back', guest.idProofImageBack)}
                              className="flex-1 py-1 px-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 transition-colors border border-gray-200 cursor-pointer active:scale-95"
                              title="Crop"
                            >
                              <Crop size={11} className="text-gray-500" /> Crop
                            </button>
                          </div>
                          {scanningQr.index === index && scanningQr.side === 'back' && (
                            <div className="mt-1 text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-300 p-1.5 rounded-xl flex items-center justify-center gap-1.5 animate-pulse">
                              <ShieldCheck size={12} className="text-emerald-600 animate-bounce" />
                              Scanning Aadhaar QR...
                            </div>
                          )}
                          {scanningOcr.index === index && scanningOcr.side === 'back' && (
                            <div className="mt-1 text-[10px] font-bold text-purple-700 bg-purple-50 border border-purple-200 p-1.5 rounded-xl flex items-center justify-center gap-1.5 animate-pulse">
                              <Sparkles size={12} className="animate-spin text-purple-600" />
                              AI Vision extracting address...
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* ADDRESS */}
                  <div className="col-span-1 md:col-span-2 pt-2 border-t border-gray-100">
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2">
                      Address <span className="text-gray-400 font-normal normal-case">(Optional)</span>
                    </label>
                    <textarea
                      placeholder="Permanent address (Street, City, State, PIN)"
                      value={guest.address || ''}
                      onChange={(e) =>
                        handleGuestChange(index, 'address', e.target.value)
                      }
                      rows="2"
                      className="w-full px-4 py-3 bg-gray-50/70 border border-gray-200 rounded-2xl focus:border-black focus:bg-white focus:ring-0 outline-none font-medium text-xs text-gray-900 transition-colors resize-none placeholder:text-gray-400"
                    ></textarea>
                  </div>

                  {/* CORPORATE / BUSINESS BILLING DETAILS (Optional) */}
                  {index === 0 && (
                    <div className="pt-2 border-t border-gray-100">
                      <details className="group" open={Boolean(guest.companyName || guest.gstin)}>
                        <summary className="cursor-pointer text-[11px] font-black uppercase tracking-wider text-slate-700 flex items-center justify-between py-1 select-none hover:text-black">
                          <span className="flex items-center gap-1.5">
                            <Building2 size={13} className="text-slate-600" />
                            <span>Corporate / GST Details (Optional)</span>
                            {Boolean(guest.companyName || guest.gstin) && (
                              <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 text-[9px] font-bold rounded">Active</span>
                            )}
                          </span>
                          <span className="text-[10px] font-bold text-slate-400 group-open:rotate-90 transition-transform">▸</span>
                        </summary>
                        <div className="space-y-2.5 pt-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">Company / Organization Name</label>
                              <input
                                type="text"
                                placeholder="e.g. Tata Consultancy Services"
                                value={guest.companyName || ''}
                                onChange={(e) => handleGuestChange(index, 'companyName', e.target.value)}
                                className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:border-black focus:bg-white outline-none font-bold text-xs text-gray-900"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">Company GSTIN (15 Digits)</label>
                              <input
                                type="text"
                                maxLength={15}
                                placeholder="e.g. 08AAAAA0000A1Z5"
                                value={guest.gstin || ''}
                                onChange={(e) => {
                                  const val = e.target.value.toUpperCase();
                                  handleGuestChange(index, 'gstin', val);
                                  // Auto activate GST if not already on
                                  if (val.length === 15 && (stayInfo.gstType === 'none' || Number(stayInfo.gstRate) === 0)) {
                                    handleSelectGstRate(12);
                                  }
                                }}
                                className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:border-black focus:bg-white outline-none font-mono font-bold uppercase text-xs text-gray-900"
                              />
                            </div>
                          </div>

                          {/* Live GSTIN Detection & State Mapping */}
                          {guest.gstin && (
                            <div className="p-2.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 border-slate-200">
                              <div className="flex items-center gap-2">
                                <span className={`w-2 h-2 rounded-full ${guest.gstin.length === 15 ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'}`}></span>
                                <div>
                                  <span className="font-bold text-gray-800">
                                    {guest.gstin.length === 15 ? '✓ Valid 15-Digit GSTIN' : `Entering GSTIN (${guest.gstin.length}/15 digits)`}
                                  </span>
                                  {guest.gstin.length >= 2 && (
                                    <span className="text-gray-500 text-[11px] ml-1.5">
                                      • State: <strong className="text-gray-900">{GST_STATE_CODES[guest.gstin.slice(0, 2)] || `Code ${guest.gstin.slice(0, 2)}`}</strong>
                                      {activeHostel?.gstin && activeHostel.gstin.length >= 2 && (
                                        <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-black ${
                                          activeHostel.gstin.slice(0, 2) === guest.gstin.slice(0, 2)
                                            ? 'bg-blue-100 text-blue-800'
                                            : 'bg-purple-100 text-purple-800'
                                        }`}>
                                          {activeHostel.gstin.slice(0, 2) === guest.gstin.slice(0, 2) ? 'Intra-State (CGST+SGST)' : 'Inter-State (IGST)'}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Alert if GST mode is OFF */}
                              {(stayInfo.gstType === 'none' || Number(stayInfo.gstRate) === 0) && (
                                <button
                                  type="button"
                                  onClick={() => handleSelectGstRate(12)}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px] transition-all cursor-pointer shadow-2xs shrink-0 self-start sm:self-auto"
                                >
                                  ⚡ Enable 12% GST Invoice
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </details>
                    </div>
                  )}

                </div>
              </div>
            )
          )}

          {/* GROUP ROOM KEY ASSIGNMENT (WHEN MULTI-ROOM) */}
          {isGroupMode && groupSelectedRooms.length > 1 && (
            <div className="bg-purple-50/70 border border-purple-200 rounded-3xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2 size={18} className="text-purple-600" />
                  <h3 className="text-sm font-black text-purple-950 uppercase tracking-wider">
                    Room Key Assignment ({groupSelectedRooms.length} Rooms)
                  </h3>
                </div>
                <span className="text-[10px] font-black text-purple-700 bg-white px-2.5 py-1 rounded-full border border-purple-200 self-start sm:self-auto">
                  Coordinator: {guests[0]?.fullName || 'Guest 1'}
                </span>
              </div>
              <p className="text-xs text-purple-800 font-medium">
                Uncheck any room to assign to a specific occupant.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {groupSelectedRooms.map((rId, idx) => {
                  const rDoc = resolveRoomMeta(rId);
                  const rNum = rDoc?.roomNumber || `Room ${idx + 1}`;
                  const assignment = groupRoomAssignments[rId] || { sameAsBooker: true, guestName: '', guestMobile: '' };
                  const isLeaderRoom = idx === 0;

                  return (
                    <div key={rId} className="bg-white border border-purple-200 rounded-2xl p-3.5 space-y-2 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <span className="px-2.5 py-1 bg-purple-600 text-white rounded-lg text-xs font-black">
                          Room {rNum}
                        </span>
                        {isLeaderRoom ? (
                          <span className="text-[10px] font-black text-purple-700 uppercase tracking-wider bg-purple-100 px-2 py-0.5 rounded">
                            Lead Room (Coordinator)
                          </span>
                        ) : (
                          <label className="flex items-center gap-1.5 text-[11px] font-bold text-gray-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={assignment.sameAsBooker}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setGroupRoomAssignments(prev => ({
                                  ...prev,
                                  [rId]: { ...prev[rId], sameAsBooker: checked }
                                }));
                              }}
                              className="rounded text-purple-600 cursor-pointer"
                            />
                            <span>Same as Booker</span>
                          </label>
                        )}
                      </div>

                      {!isLeaderRoom && !assignment.sameAsBooker && (
                        <div className="space-y-1.5 pt-1 animate-in fade-in">
                          <input
                            type="text"
                            placeholder="Occupant Full Name"
                            value={assignment.guestName || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setGroupRoomAssignments(prev => ({
                                ...prev,
                                [rId]: { ...prev[rId], guestName: val }
                              }));
                            }}
                            className="w-full px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 outline-none focus:border-purple-600"
                          />
                          <input
                            type="tel"
                            maxLength={10}
                            placeholder="10-digit Mobile (optional)"
                            value={assignment.guestMobile || ''}
                            onChange={(e) => {
                              const val = e.target.value.replace(/\D/g, '');
                              setGroupRoomAssignments(prev => ({
                                ...prev,
                                [rId]: { ...prev[rId], guestMobile: val }
                              }));
                            }}
                            className="w-full px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 outline-none focus:border-purple-600"
                          />
                        </div>
                      )}
                      {(isLeaderRoom || assignment.sameAsBooker) && (
                        <p className="text-[11px] font-semibold text-gray-500 italic">
                          Key handed over to {guests[0]?.fullName || 'Primary Booker'}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* BOTTOM BUTTONS */}

          <div className="fixed lg:static bottom-16 lg:bottom-0 left-0 right-0 p-3 sm:p-4 lg:p-0 bg-white/95 lg:bg-transparent backdrop-blur-md lg:backdrop-blur-none border-t lg:border-0 border-gray-200 z-30 flex items-center gap-2 sm:gap-3 max-w-4xl mx-auto lg:mt-8 shadow-lg lg:shadow-none">

            <button
              onClick={() =>
                setStep(1)
              }
              className="px-3.5 sm:px-6 py-3.5 sm:py-4 bg-gray-100 text-gray-700 rounded-2xl font-bold hover:bg-gray-200 transition-all active:scale-95 shrink-0 flex items-center justify-center"
              title="Go Back"
            >
              <ArrowLeft
                size={18}
              />

              <span className="hidden sm:inline uppercase tracking-widest text-xs font-black ml-1.5">
                Back
              </span>
            </button>

            <button
              type="button"
              onClick={() => setGrcModalOpen(true)}
              className="px-3 sm:px-5 py-3.5 sm:py-4 bg-gray-100 hover:bg-gray-200 text-gray-800 border border-gray-200 rounded-2xl font-bold uppercase tracking-wider text-xs flex items-center justify-center gap-1.5 transition-all active:scale-95 shrink-0"
              title="Preview & Print Guest Registration Card"
            >
              <Printer size={16} className="text-emerald-700" />
              <span className="hidden sm:inline font-black">Print GRC</span>
            </button>

            <button
              onClick={handleSubmit}
              disabled={
                isCurrentPropertyExpired ||
                !isStep2Valid ||
                loading ||
                uploadingImage
              }
              className="flex-1 py-3.5 sm:py-4 px-3 bg-black text-white rounded-2xl font-black uppercase tracking-wider text-xs sm:text-sm flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-800 transition-all shadow-xl active:scale-[0.98] min-w-0"
              title={isCurrentPropertyExpired ? 'Subscription plan has expired for this property' : ''}
            >
              {loading && <Loader2 size={16} className="shrink-0 animate-spin text-emerald-400" />}

              <span className="truncate">
                {isCurrentPropertyExpired
                  ? '🔒 Plan Expired'
                  : loading
                  ? 'Finalizing Check-In...'
                  : 'Complete Check-In'}
              </span>

              {!loading && <CheckCircle2 size={16} className="shrink-0" />}
            </button>

          </div>

            </div>
          </div>

        </div>
      )}

      {/* =====================================================
          WHATSAPP QR CONNECTION MODAL
      ===================================================== */}
      {waModalOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto" onClick={() => setWaModalOpen(false)}>
          <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full my-0 sm:my-auto p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl border border-gray-100 relative max-h-[92dvh] sm:max-h-[88vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            {/* CLOSE BUTTON */}
            <button
              onClick={() => setWaModalOpen(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-black p-2 rounded-full hover:bg-gray-100 transition-colors"
            >
              <X size={20} />
            </button>

            {/* HEADER */}
            <div className="flex items-center gap-3 mb-5 pr-8">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 flex items-center justify-center text-emerald-600 shadow-sm">
                <MessageSquare size={24} />
              </div>
              <div>
                <h3 className="text-lg font-black text-gray-900 leading-tight">
                  WhatsApp Live Sync
                </h3>
                <p className="text-xs text-gray-500 font-bold">
                  {waStatus === 'connected' ? 'Active & Receiving Photos' : 'Instant Photo Sync from Guest WhatsApp'}
                </p>
              </div>
            </div>

            {/* STATUS BODY */}
            {waStatus === 'connected' ? (
              <div className="text-center py-4 space-y-4">
                <div className="w-16 h-16 bg-emerald-500 text-white rounded-full flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/30">
                  <Check size={36} strokeWidth={3} />
                </div>
                <div>
                  <h4 className="text-base font-black text-gray-900">WhatsApp Is Linked!</h4>
                  <p className="text-xs text-gray-500 font-bold mt-1">
                    Connected Number: <span className="text-emerald-700 font-black">{waPhone ? `+${waPhone}` : 'Connected Device'}</span>
                  </p>
                </div>
                <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-4 text-left">
                  <p className="text-xs font-bold text-emerald-900 leading-relaxed">
                    🎉 <strong className="font-black">How it works:</strong> Whenever a guest sends their Aadhaar or ID photo to this WhatsApp number, it will automatically show up on your Check-In screen under <em>"Live WhatsApp Incoming IDs"</em>. Click 1 button to fill!
                  </p>
                </div>
                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setWaModalOpen(false)}
                    className="flex-1 py-3.5 bg-black text-white font-black text-xs uppercase tracking-widest rounded-xl hover:bg-gray-800 transition-all shadow-md active:scale-95"
                  >
                    Done
                  </button>
                  <button
                    onClick={handleDisconnectWhatsApp}
                    disabled={loadingWa}
                    className="px-4 py-3.5 bg-red-50 text-red-600 font-black text-xs uppercase tracking-widest rounded-xl hover:bg-red-100 transition-all border border-red-200 active:scale-95 disabled:opacity-50"
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* CONNECTION METHOD TABS */}
                <div className="flex bg-gray-100 p-1 rounded-2xl gap-1">
                  <button
                    type="button"
                    onClick={() => setWaConnectTab('code')}
                    className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 ${
                      waConnectTab === 'code'
                        ? 'bg-white text-emerald-700 shadow-sm'
                        : 'text-gray-500 hover:text-gray-900'
                    }`}
                  >
                    <Phone size={14} />
                    <span>Link with Phone (Recommended)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWaConnectTab('qr');
                      if (!waQr) handleStartWhatsApp();
                    }}
                    className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 ${
                      waConnectTab === 'qr'
                        ? 'bg-white text-emerald-700 shadow-sm'
                        : 'text-gray-500 hover:text-gray-900'
                    }`}
                  >
                    <QrCode size={14} />
                    <span>Scan QR Code</span>
                  </button>
                </div>

                {/* TAB 1: PHONE NUMBER 8-DIGIT PAIRING CODE */}
                {waConnectTab === 'code' && (
                  <div>
                    {!waPairingCode ? (
                      <form onSubmit={handleRequestPairingCode} className="space-y-4">
                        <div className="bg-emerald-50/70 rounded-2xl p-4 border border-emerald-100 space-y-2 text-xs font-bold text-gray-700">
                          <p className="font-black text-emerald-900 uppercase text-[11px] tracking-wider flex items-center gap-1.5">
                            <Sparkles size={14} className="text-emerald-600" />
                            100% Reliable & No Camera Scan Needed
                          </p>
                          <p className="text-gray-600 font-medium leading-relaxed">
                            Enter the phone number logged into WhatsApp. You will receive an official <strong>8-digit pairing code</strong> (e.g. <span className="font-mono bg-white px-1.5 py-0.5 rounded border border-emerald-300 font-black text-emerald-800">ABCD-1234</span>) to enter directly on your phone.
                          </p>
                        </div>

                        <div>
                          <label className="block text-[11px] font-black uppercase text-gray-700 mb-1.5 tracking-wider">
                            Reception WhatsApp Number
                          </label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="tel"
                              placeholder="e.g. 9876543210 or 919876543210"
                              value={waPairingPhone}
                              onChange={(e) => setWaPairingPhone(e.target.value)}
                              className="w-full sm:flex-1 px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-black text-gray-900 outline-none focus:border-emerald-500 focus:bg-white"
                            />
                            <button
                              type="submit"
                              disabled={loadingPairingCode || !waPairingPhone.trim()}
                              className="w-full sm:w-auto px-5 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-md shadow-emerald-600/20 transition-all active:scale-95 flex items-center justify-center gap-2 shrink-0"
                            >
                              {loadingPairingCode ? (
                                <RefreshCw size={14} className="animate-spin" />
                              ) : (
                                <Phone size={14} />
                              )}
                              <span>Get 8-Digit Code</span>
                            </button>
                          </div>
                          <p className="text-[10px] text-gray-400 font-bold mt-1">
                            India country code (+91) will be added automatically if 10 digits entered.
                          </p>
                        </div>
                      </form>
                    ) : (
                      <div className="space-y-4 text-center">
                        <div className="p-4 bg-emerald-50 border-2 border-emerald-400 rounded-2xl space-y-2">
                          <p className="text-[11px] font-black uppercase text-emerald-800 tracking-wider">
                            Your 8-Digit WhatsApp Pairing Code
                          </p>
                          <div className="flex items-center justify-center gap-2">
                            <span className="font-mono text-3xl font-black text-emerald-700 tracking-widest bg-white px-5 py-2.5 rounded-xl border border-emerald-300 shadow-sm select-all">
                              {waPairingCode}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(waPairingCode.replace('-', ''));
                                setCodeCopied(true);
                                setTimeout(() => setCodeCopied(false), 2000);
                              }}
                              className="p-3 bg-white text-emerald-700 hover:bg-emerald-100 rounded-xl border border-emerald-300 shadow-sm transition-all"
                              title="Copy code"
                            >
                              {codeCopied ? <Check size={18} className="text-emerald-600" /> : <Copy size={18} />}
                            </button>
                          </div>
                          <p className="text-[11px] text-gray-600 font-bold mt-2">
                            Enter this code on your phone to link immediately!
                          </p>
                        </div>

                        {/* PHONE STEPS */}
                        <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100 space-y-2 text-xs font-bold text-gray-700 text-left">
                          <p className="font-black text-gray-900 uppercase text-[11px] tracking-wider mb-1">
                            Steps on Reception Phone:
                          </p>
                          <div className="flex items-start gap-2">
                            <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-black shrink-0">1</span>
                            <span>Open <strong>WhatsApp</strong> ➜ tap <strong>3 Dots / Settings</strong> ➜ <strong>Linked Devices</strong></span>
                          </div>
                          <div className="flex items-start gap-2">
                            <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-black shrink-0">2</span>
                            <span>Tap <strong>Link a Device</strong> ➜ tap <strong>"Link with phone number instead"</strong> (bottom)</span>
                          </div>
                          <div className="flex items-start gap-2">
                            <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-black shrink-0">3</span>
                            <span>Enter the 8-digit code <strong className="font-mono text-emerald-800">{waPairingCode}</strong></span>
                          </div>
                        </div>

                        <div className="flex items-center justify-center gap-2 text-[11px] font-bold text-emerald-600">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                          <span>Waiting for WhatsApp confirmation... Auto-connects!</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => setWaPairingCode('')}
                          className="text-xs text-gray-500 hover:text-gray-800 underline font-bold"
                        >
                          Need a new code or change phone number?
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 2: QR CODE SCAN */}
                {waConnectTab === 'qr' && (
                  <div>
                    {/* INSTRUCTIONS */}
                    <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100 space-y-2 text-xs font-bold text-gray-700 mb-3">
                      <p className="font-black text-gray-900 uppercase text-[11px] tracking-wider mb-1">
                        3 Easy Steps to Link:
                      </p>
                      <div className="flex items-start gap-2">
                        <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-black shrink-0">1</span>
                        <span>Open <strong>WhatsApp</strong> on reception phone</span>
                      </div>
                      <div className="flex items-start gap-2">
                        <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-black shrink-0">2</span>
                        <span>Tap <strong>Settings / 3 Dots</strong> ➜ <strong>Linked Devices</strong></span>
                      </div>
                      <div className="flex items-start gap-2">
                        <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-black shrink-0">3</span>
                        <span>Tap <strong>Link a Device</strong> & point phone camera at this QR code</span>
                      </div>
                    </div>

                    {/* QR CODE DISPLAY */}
                    <div className="text-center py-2">
                      {waPairing ? (
                        <div className="h-60 flex flex-col items-center justify-center bg-emerald-50/70 rounded-2xl border-2 border-emerald-300 p-6 space-y-3 text-center animate-in fade-in">
                          <div className="w-14 h-14 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/30">
                            <RefreshCw size={26} className="animate-spin" />
                          </div>
                          <div>
                            <h4 className="text-sm font-black text-gray-900">QR Scanned! Linking Device...</h4>
                            <p className="text-xs font-bold text-emerald-800 mt-1 max-w-xs mx-auto">
                              WhatsApp server authenticating phone keys. Finalizing connection, please wait 2-3 seconds...
                            </p>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] font-black text-gray-400">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                            <span>Auto-connecting... Keep phone unlocked</span>
                          </div>
                        </div>
                      ) : waQr ? (
                        <div className="space-y-3">
                          <div className="inline-block p-3 bg-white border-2 border-emerald-500 rounded-2xl shadow-xl">
                            <img
                              src={waQr}
                              alt="WhatsApp QR Code"
                              className="w-56 h-56 mx-auto object-contain"
                            />
                          </div>
                          <p className="text-[11px] text-gray-500 font-bold flex items-center justify-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                            Waiting for phone scan... Auto-connects instantly!
                          </p>
                          <button
                            onClick={() => handleStartWhatsApp(true)}
                            disabled={loadingWa}
                            className="text-xs font-black text-emerald-700 hover:text-emerald-900 underline flex items-center justify-center gap-1 mx-auto"
                          >
                            <RefreshCw size={12} className={loadingWa ? 'animate-spin' : ''} />
                            Refresh QR Code
                          </button>
                        </div>
                      ) : (waStatus === 'connecting' || loadingWa) ? (
                        <div className="h-60 flex flex-col items-center justify-center bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200 p-6 space-y-3 text-center animate-in fade-in">
                          <RefreshCw size={32} className="animate-spin text-emerald-600" />
                          <div>
                            <h4 className="text-sm font-black text-gray-900">Generating QR Code...</h4>
                            <p className="text-xs font-bold text-gray-500 mt-1 max-w-xs mx-auto">
                              Connecting to WhatsApp Web to create a fresh QR code. Please wait...
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="text-center py-6">
                          <button
                            onClick={handleStartWhatsApp}
                            className="py-4 px-6 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm uppercase tracking-wider rounded-2xl shadow-xl shadow-emerald-600/20 transition-all flex items-center justify-center gap-2 mx-auto active:scale-95"
                          >
                            <QrCode size={18} />
                            Generate WhatsApp QR
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* PRO TIP / ALTERNATIVE */}
                <div className="bg-purple-50 border border-purple-100 rounded-2xl p-3.5 flex items-start gap-2.5">
                  <Sparkles size={16} className="text-purple-600 shrink-0 mt-0.5" />
                  <p className="text-[11px] font-bold text-purple-900 leading-tight">
                    <strong>2-Second Shortcut:</strong> On WhatsApp Web, right-click photo ➜ <em>"Copy Image"</em> ➜ press <kbd className="bg-purple-200 px-1 py-0.5 rounded text-[10px] font-black">Ctrl + V</kbd> on Check-In screen without linking phone!
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* =====================================================
          WHATSAPP PHOTO PICKER MODAL
      ===================================================== */}
      {waPickerOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto" onClick={() => setWaPickerOpen(false)}>
          <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-2xl w-full my-0 sm:my-auto p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl border border-gray-100 relative max-h-[92dvh] sm:max-h-[88vh] flex flex-col" onClick={e => e.stopPropagation()}>
            {/* CLOSE BUTTON */}
            <button
              onClick={() => setWaPickerOpen(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-black p-2 rounded-full hover:bg-gray-100 transition-colors"
            >
              <X size={20} />
            </button>

            {/* HEADER */}
            <div className="flex items-center gap-3 mb-4 pr-10">
              <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center shadow-sm shrink-0">
                <MessageSquare size={20} />
              </div>
              <div>
                <h3 className="text-base font-black text-gray-900 leading-tight">
                  Choose WhatsApp Photo for Guest {waPickerTarget.index + 1}
                </h3>
                <p className="text-xs text-emerald-700 font-bold uppercase tracking-wider">
                  Target: {waPickerTarget.side === 'front' ? 'Front ID Proof' : 'Back ID Proof'}
                </p>
              </div>
            </div>

            {/* SEARCH & REFRESH BAR */}
            <div className="flex gap-2 mb-4">
              <div className="relative flex-1">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search sender phone or name..."
                  value={waSearchTerm}
                  onChange={(e) => setWaSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 outline-none focus:border-emerald-500 focus:bg-white"
                />
              </div>
              <button
                type="button"
                onClick={handleRefreshWaMedia}
                className="px-3.5 py-2.5 bg-emerald-50 text-emerald-700 font-black text-xs rounded-xl hover:bg-emerald-100 transition-colors flex items-center gap-1.5 shrink-0"
              >
                <RefreshCw size={13} />
                <span>Sync</span>
              </button>
              <button
                type="button"
                onClick={handleCleanupUnusedWaMedia}
                disabled={cleaningWaMedia}
                className="px-3 py-2.5 bg-red-50 hover:bg-red-100 border border-red-200 text-red-600 font-black text-xs rounded-xl transition-colors flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                title="Delete unused WhatsApp photos from Cloudflare storage"
              >
                <Trash2 size={13} className={cleaningWaMedia ? 'animate-spin' : ''} />
                <span>Clean Junk</span>
              </button>
            </div>

            {/* Live Information Bar */}
            <div className="px-6 py-2 bg-emerald-50/70 border-b border-emerald-100 text-[11px] text-emerald-900 font-bold flex items-center justify-between gap-2 flex-wrap">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>⚡ <strong>Live Photo Inbox:</strong> New photos arrive at the top in real time.</span>
              </span>
              <span className="text-[10px] text-emerald-700 bg-emerald-100/90 px-2.5 py-0.5 rounded-full font-mono font-black">
                {waRecentMedia.length} Photos
              </span>
            </div>

            {/* CARDS LIST / GRID */}
            <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
              {waRecentMedia.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                    <MessageSquare size={24} />
                  </div>
                  <h4 className="text-sm font-black text-gray-800">No WhatsApp Photos Found</h4>
                  <p className="text-xs text-gray-500 max-w-sm mx-auto font-medium">
                    Ask the guest to send their photo to WhatsApp. Once sent, click <strong>Sync</strong> above.
                  </p>
                  <button
                    type="button"
                    onClick={handleRefreshWaMedia}
                    className="px-4 py-2 bg-emerald-600 text-white font-black text-xs uppercase tracking-wider rounded-xl hover:bg-emerald-700 transition-all active:scale-95 shadow-md"
                  >
                    Check for New Photos
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {waRecentMedia
                    .filter((m) => {
                      if (!waSearchTerm.trim()) return true;
                      const term = waSearchTerm.toLowerCase();
                      return (
                        (m.senderPhone && m.senderPhone.includes(term)) ||
                        (m.senderName && m.senderName.toLowerCase().includes(term))
                      );
                    })
                    .map((media) => {
                      const mediaUrl = media.imageUrl && media.imageUrl.startsWith('http')
                        ? media.imageUrl
                        : `${API}${media.imageUrl}`;

                      const isLid = media.senderPhone && (media.senderPhone.length > 13 || media.senderPhone.startsWith('155'));
                      const displayName = media.senderName 
                        ? media.senderName 
                        : (isLid ? 'WhatsApp Contact' : `+${media.senderPhone}`);
                      const displaySub = isLid 
                        ? 'Via WhatsApp' 
                        : `+${media.senderPhone}`;

                      return (
                        <div
                          key={media._id}
                          className="bg-gray-50 rounded-2xl p-3 border border-gray-200 hover:border-emerald-500 transition-all flex flex-col justify-between"
                        >
                          <div>
                            <div
                              onClick={() => setWaPreviewImage(mediaUrl)}
                              className="relative h-32 rounded-xl overflow-hidden bg-gray-200 mb-2.5 cursor-pointer group"
                            >
                              <img 
                                src={mediaUrl} 
                                alt="WhatsApp ID" 
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform" 
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                }}
                              />
                              <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-black uppercase tracking-wider">
                                Click to Zoom
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <p className="text-xs font-black text-gray-900 truncate">
                                {displayName}
                              </p>
                              {((Date.now() - new Date(media.createdAt).getTime()) < 15 * 60 * 1000) && (
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-white text-[8px] font-black uppercase tracking-wider shrink-0 animate-pulse">
                                  NEW
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-gray-500 font-bold mb-3 truncate flex items-center justify-between">
                              <span className="truncate">{displaySub}</span>
                              <span className="font-mono text-gray-400 shrink-0 ml-1">{getWaRelativeTime(media.createdAt)}</span>
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              handleApplyWhatsAppPhoto(waPickerTarget.index, mediaUrl, waPickerTarget.side, media._id);
                              setWaPickerOpen(false);
                            }}
                            className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-sm flex items-center justify-center gap-1.5 active:scale-95"
                          >
                            <Check size={14} />
                            <span>Select for {waPickerTarget.side.toUpperCase()} ID</span>
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* =====================================================
          PHOTO ZOOM PREVIEW MODAL
      ===================================================== */}
      {waPreviewImage && createPortal(
        <div 
          onClick={() => setWaPreviewImage(null)}
          className="fixed inset-0 z-[99999] flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200 cursor-zoom-out"
        >
          <div className="relative max-w-3xl max-h-[92vh] bg-black rounded-2xl sm:rounded-3xl overflow-hidden shadow-2xl p-2" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setWaPreviewImage(null)}
              className="absolute top-3 right-3 sm:top-4 sm:right-4 z-10 bg-black/60 text-white hover:bg-white hover:text-black p-2 rounded-full transition-colors"
            >
              <X size={20} />
            </button>
            <img src={waPreviewImage} alt="WhatsApp ID Full" className="max-w-full max-h-[85vh] object-contain rounded-xl sm:rounded-2xl mx-auto" />
          </div>
        </div>,
        document.body
      )}

      {/* =====================================================
          GUEST REGISTRATION CARD (GRC) MODAL FOR PRINT & SIGN
      ===================================================== */}
      {grcModalOpen && (
        <Suspense fallback={null}>
          <GuestRegistrationCardModal
            isOpen={grcModalOpen}
            onClose={() => {
              setGrcModalOpen(false);
              if (createdStayData) {
                navigate('/dashboard');
              }
            }}
            stayData={createdStayData || {
              room: stayInfo.room || groupSelectedRooms[0],
              durationDays: stayInfo.durationDays,
              durationHours: stayInfo.durationHours,
              occupants: stayInfo.occupants,
              totalAmount: stayInfo.totalAmount,
              paidAmount: stayInfo.paidAmount,
              paymentMethod: stayInfo.paymentMethod,
              groupName: isGroupMode ? (groupName || `${guests[0]?.companyName || guests[0]?.fullName || 'Guest'}'s Group`) : '',
              groupType: isGroupMode ? groupType : ''
            }}
            roomData={
              (typeof createdStayData?.room === 'object' && createdStayData?.room?.roomNumber ? createdStayData.room : null) ||
              selectedRoomDetails ||
              (stayInfo.room ? resolveRoomMeta(stayInfo.room) : null) ||
              (isGroupMode && groupSelectedRooms[0] ? resolveRoomMeta(groupSelectedRooms[0]) : undefined)
            }
            guests={guests}
            groupStays={
              createdGroupStays.length > 0
                ? createdGroupStays
                : (isGroupMode && groupSelectedRooms.length > 1
                    ? groupSelectedRooms.map((rId, idx) => {
                        const rMeta = resolveRoomMeta(rId);
                        const assignment = groupRoomAssignments[rId] || { sameAsBooker: true };
                        const roomGuest = (idx === 0 || assignment.sameAsBooker)
                          ? guests[0]
                          : {
                              fullName: assignment.guestName || guests[0]?.fullName,
                              mobileNumber: assignment.guestMobile || guests[0]?.mobileNumber,
                              idProofType: 'Other',
                              address: guests[0]?.address
                            };
                        return {
                          _id: rId,
                          room: rMeta,
                          guest: roomGuest,
                          coGuests: idx === 0 ? guests.slice(1) : [],
                          occupants: 1,
                          groupName: groupName || `${guests[0]?.companyName || guests[0]?.fullName || 'Guest'}'s Group`,
                          groupType
                        };
                      })
                    : [])
            }
            hotelData={{
              ...(propertyData || {}),
              digitalAadhaarEnabled: Boolean(digitalAadhaarEnabled || activeHostel?.digitalAadhaarEnabled || selectedRoomDetails?.hostel?.digitalAadhaarEnabled || currentHostel?.digitalAadhaarEnabled),
              name: propertyData?.name || selectedRoomDetails?.hostel?.name || currentHostel?.name || activeHostel?.name,
              address: propertyData?.address || selectedRoomDetails?.hostel?.address || currentHostel?.address || activeHostel?.address,
              contactNumber: propertyData?.contactNumber || selectedRoomDetails?.hostel?.contactNumber || currentHostel?.contactNumber || activeHostel?.contactNumber,
              email: propertyData?.email || selectedRoomDetails?.hostel?.email || currentHostel?.email || activeHostel?.email
            }}
            onProceedToDashboard={createdStayData ? () => navigate('/dashboard') : null}
          />
        </Suspense>
      )}

      {/* BROKERS & AUTO DRIVERS DIRECTORY MODAL */}
      {showBrokersModal && (
        <Suspense fallback={null}>
          <BrokersDirectoryModal
            isOpen={showBrokersModal}
            onClose={() => setShowBrokersModal(false)}
            defaultHostel={hostelId || (globalProperty && globalProperty !== 'all' ? globalProperty : 'all')}
            hostels={hostels || []}
            onSelectBroker={(b) => {
              setStayInfo(p => ({
                ...p,
                commissionTo: b.name,
                commissionPhone: b.phone || p.commissionPhone
              }));
            }}
          />
        </Suspense>
      )}

      {/* ✂️ DOCUMENT AUTO-CROP & MAGIC ENHANCER MODAL */}
      {cropModalData.isOpen && (
        <Suspense fallback={null}>
          <DocumentCropModal
            isOpen={cropModalData.isOpen}
            onClose={() => setCropModalData(d => ({ ...d, isOpen: false }))}
            imageSrc={cropModalData.imageSrc}
            title={`Clean & Enhance ${cropModalData.side === 'front' ? 'Front' : 'Back'} ID Card`}
            onApply={handleApplyCropResult}
          />
        </Suspense>
      )}

      {/* 🎥 IN-HOUSE LIVE CAMERA AUTO-QR & ID SCANNER */}
      {liveScannerState.isOpen && (
        <Suspense fallback={null}>
          <LiveIdScannerModal
            isOpen={liveScannerState.isOpen}
            side={liveScannerState.side}
            onClose={() => setLiveScannerState(s => ({ ...s, isOpen: false }))}
            onCaptured={(file, scanMeta) => {
              const { index, side } = liveScannerState;
              setLiveScannerState(s => ({ ...s, isOpen: false }));
              handleImageUpload(index, file, side, scanMeta?.qrData || null);
            }}
          />
        </Suspense>
      )}

    </div>
  );
};

export default CheckIn;
