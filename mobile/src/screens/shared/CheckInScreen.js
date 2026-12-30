import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  Alert,
  Modal,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Switch,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { api, uploadImageMultipart, resolveImageUrl, clearMemoryCache } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, fmtINR, fmtDate, hapticTap } from '../../theme/tokens';
import { ScreenHeader, InputField, PrimaryButton, StatusPill, PropertyPickerModal } from '../../components/UI';

const ID_TYPES = ['Aadhaar', 'Passport', 'Driving License', 'Voter ID', 'PAN'];
const GENDERS = ['Male', 'Female', 'Other'];
const GST_RATES = [0, 5, 12, 18];
const PAY_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Khata', 'Mixed'];
const GROUP_TYPES = ['Corporate', 'Family', 'Tour', 'Event', 'Other'];

const EMPTY_GUEST = () => ({
  fullName: '',
  mobileNumber: '',
  idProofType: 'Aadhaar',
  idProofNumber: '',
  idProofImage: '',
  idProofImageBack: '',
  localFrontUri: '',
  localBackUri: '',
  gender: 'Male',
  dateOfBirth: '',
  address: '',
  companyName: '',
  gstin: '',
  ledgerBalance: 0,
  isForeignGuest: false,
  nationality: '',
  passportNumber: '',
  passportExpiry: '',
  visaNumber: '',
  visaType: 'Tourist',
  arrivedFrom: '',
  purposeOfVisit: 'Tourism',
  _id: null,
});

export default function CheckInScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute();
  const { hostels, activeHostel, selectedPropertyId, hostelQueryParam, features, isAdmin, selectProperty } = useAuth();
  const [propModal, setPropModal] = useState(false);

  const preselectedRoom = route.params?.preselectedRoom || null;
  const initReservation = route.params?.reservation || null;

  const [step, setStep] = useState(1); // 1 = Room & Tariff, 2 = Guests & ID
  const [linkedReservation, setLinkedReservation] = useState(initReservation);

  const targetHostelId =
    linkedReservation?.hostel?._id ||
    linkedReservation?.hostel ||
    preselectedRoom?.hostel?._id ||
    preselectedRoom?.hostel ||
    hostelQueryParam ||
    activeHostel?._id;

  // Rooms & Expected Arrivals
  const [vacantRooms, setVacantRooms] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [arrivals, setArrivals] = useState([]);
  const [roomSearch, setRoomSearch] = useState('');
  const [floorFilter, setFloorFilter] = useState('All');

  // Mode & Group State
  const [isGroupMode, setIsGroupMode] = useState(
    Boolean(initReservation?.isGroupBooking || (initReservation?.rooms?.length || 0) > 1)
  );
  const [groupName, setGroupName] = useState(initReservation?.groupName || '');
  const [groupType, setGroupType] = useState(initReservation?.groupType || 'Corporate');
  const [selectedRoomIds, setSelectedRoomIds] = useState(
    preselectedRoom ? [preselectedRoom._id] : []
  );
  const [uniformGroupRate, setUniformGroupRate] = useState('');

  // Stay & Billing State
  const [durationDays, setDurationDays] = useState(Number(initReservation?.nights) || 1);
  const [durationHours, setDurationHours] = useState(0);
  const [isMorningCheckout, setIsMorningCheckout] = useState(false);
  const [occupants, setOccupants] = useState(Number(initReservation?.occupants || initReservation?.adults) || 1);

  const defaultGstRate = Number(activeHostel?.gstRate) || 12;
  const defaultGstInc = activeHostel?.taxInclusive !== false;
  const [gstRate, setGstRate] = useState(
    initReservation?.gstType && initReservation.gstType !== 'none'
      ? Number(initReservation.gstRate) || 12
      : activeHostel?.autoApplyGstOnCheckin
      ? defaultGstRate
      : 0
  );
  const [gstStyle, setGstStyle] = useState(
    initReservation?.gstType === 'exclusive'
      ? 'exclusive'
      : initReservation?.gstType === 'inclusive'
      ? 'inclusive'
      : defaultGstInc
      ? 'inclusive'
      : 'exclusive'
  );
  const [baseTariffInput, setBaseTariffInput] = useState(
    initReservation?.totalAmount ? String(initReservation.totalAmount) : ''
  );
  const [manualPriceEdited, setManualPriceEdited] = useState(Boolean(initReservation?.totalAmount));

  const [paidAmount, setPaidAmount] = useState(
    Number(initReservation?.advancePaid) > 0 ? String(initReservation.advancePaid) : ''
  );
  const [paymentMethod, setPaymentMethod] = useState(
    PAY_METHODS.includes(initReservation?.paymentMethod) ? initReservation.paymentMethod : 'Cash'
  );
  const [splitCash, setSplitCash] = useState('');
  const [splitUpi, setSplitUpi] = useState('');
  const [splitCard, setSplitCard] = useState('');

  // Broker / Commission (Optional)
  const [showBroker, setShowBroker] = useState(false);
  const [commissionTo, setCommissionTo] = useState('');
  const [commissionPhone, setCommissionPhone] = useState('');
  const [commissionAmount, setCommissionAmount] = useState('');
  const [notes, setNotes] = useState(initReservation?.specialRequests || '');

  // Guests List (Index 0 = Primary, 1..N = Co-Guests)
  const [guests, setGuests] = useState(() => {
    const primary = EMPTY_GUEST();
    if (initReservation) {
      primary.fullName = initReservation.guestName || '';
      primary.mobileNumber = String(initReservation.guestPhone || '').replace(/\D/g, '').slice(-10);
      primary.idProofType = initReservation.idProofType || 'Aadhaar';
      primary.idProofNumber = initReservation.idProofNumber || '';
      primary.address = initReservation.guestCity || initReservation.guestAddress || '';
      primary.companyName = initReservation.companyName || '';
      primary.gstin = initReservation.gstin || '';
    }
    const count = Math.max(1, Number(initReservation?.occupants || initReservation?.adults) || 1);
    return [primary, ...Array.from({ length: count - 1 }, () => EMPTY_GUEST())];
  });

  // Upload / OCR / WhatsApp Picker
  const [busyScan, setBusyScan] = useState(false);
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waMedia, setWaMedia] = useState([]);
  const [waLoading, setWaLoading] = useState(false);
  const [waTarget, setWaTarget] = useState({ index: 0, side: 'front' });
  const [usedMediaIds, setUsedMediaIds] = useState([]);
  const [zoomIdUri, setZoomIdUri] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Load Rooms & Arrivals
  const loadRoomData = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const q = targetHostelId ? `?vacantOnly=true&hostel=${targetHostelId}` : '?vacantOnly=true';
      const horizon = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
      const rq = targetHostelId
        ? `?status=Active&to=${encodeURIComponent(horizon)}&hostel=${targetHostelId}`
        : `?status=Active&to=${encodeURIComponent(horizon)}`;
      const [rmRes, rvRes] = await Promise.all([
        api.get(`/api/rooms${q}`),
        api.get(`/api/reservations${rq}`).catch(() => null),
      ]);
      const rmList = (Array.isArray(rmRes.data?.data) ? rmRes.data.data : []).filter(
        (r) => r.status === 'Active' && !r.isOccupied
      );
      setVacantRooms(rmList);

      const now = new Date();
      const soon = new Date(now.getTime() + 48 * 3600 * 1000);
      const pendingArrivals = (Array.isArray(rvRes?.data?.data) ? rvRes.data.data : []).filter(
        (rv) => ['Confirmed', 'Tentative'].includes(rv.status) && new Date(rv.checkInDate) <= soon
      );
      setArrivals(pendingArrivals);

      if (linkedReservation && selectedRoomIds.length === 0) {
        const resIds =
          Array.isArray(linkedReservation.rooms) && linkedReservation.rooms.length > 0
            ? linkedReservation.rooms.map((x) => String(x._id || x))
            : linkedReservation.room
            ? [String(linkedReservation.room._id || linkedReservation.room)]
            : [];
        const matched = resIds.filter((id) => rmList.some((r) => r._id === id));
        if (matched.length > 0) setSelectedRoomIds(matched);
      }
    } catch (_) {
    } finally {
      setLoadingRooms(false);
    }
  }, [targetHostelId, linkedReservation]);

  useEffect(() => {
    loadRoomData();
  }, [loadRoomData]);

  // Sync Guest slots with Occupants count
  useEffect(() => {
    setGuests((prev) => {
      if (prev.length === occupants) return prev;
      if (prev.length < occupants) {
        return [...prev, ...Array.from({ length: occupants - prev.length }, () => EMPTY_GUEST())];
      }
      return prev.slice(0, Math.max(1, occupants));
    });
  }, [occupants]);

  // Auto calculate base tariff when room/duration changes (unless manually edited)
  const selectedRooms = useMemo(
    () => vacantRooms.filter((r) => selectedRoomIds.includes(r._id)),
    [vacantRooms, selectedRoomIds]
  );

  useEffect(() => {
    if (manualPriceEdited || selectedRooms.length === 0) return;
    const effDays = durationDays === 0 && durationHours === 0 ? 1 : durationDays;
    const isShort12h = durationDays === 0 && durationHours > 0 && durationHours <= 12 && !isMorningCheckout;
    const sum = selectedRooms.reduce((acc, r) => {
      if (isShort12h) {
        return acc + (Number(r.price12h) || Number(r.price24h) || 0);
      }
      const perDay = Number(r.price24h) || 0;
      const halfDay = durationHours > 0 ? Math.round(perDay / 2) : 0;
      return acc + perDay * Math.max(1, effDays) + halfDay;
    }, 0);
    setBaseTariffInput(sum > 0 ? String(Math.round(sum)) : '');
  }, [selectedRooms, durationDays, durationHours, isMorningCheckout, manualPriceEdited]);

  const baseNumeric = Math.max(0, Number(baseTariffInput) || 0);
  const gstActive = gstRate > 0;
  const computedTax = useMemo(() => {
    if (!gstActive || baseNumeric <= 0) return 0;
    if (gstStyle === 'exclusive') {
      return Math.round((baseNumeric * gstRate) / 100);
    }
    return Math.round((baseNumeric - baseNumeric / (1 + gstRate / 100)) * 100) / 100;
  }, [gstActive, gstStyle, gstRate, baseNumeric]);

  const grandTotal = useMemo(() => {
    if (gstActive && gstStyle === 'exclusive') {
      return Math.round(baseNumeric + computedTax);
    }
    return Math.round(baseNumeric);
  }, [gstActive, gstStyle, baseNumeric, computedTax]);

  const balanceDue = Math.max(0, grandTotal - (Number(paidAmount) || 0));

  // Computed Expected Check-Out Timestamp
  const checkInDateObj = useMemo(() => new Date(), []);
  const expectedOutObj = useMemo(() => {
    const out = new Date(checkInDateObj.getTime());
    const effDays = durationDays === 0 && durationHours === 0 ? 1 : durationDays;
    if (isMorningCheckout) {
      if (checkInDateObj.getHours() < 6) {
        out.setHours(10, 0, 0, 0);
      } else {
        out.setDate(out.getDate() + Math.max(1, effDays));
        out.setHours(10, 0, 0, 0);
      }
    } else {
      out.setDate(out.getDate() + effDays);
      out.setHours(out.getHours() + durationHours);
    }
    return out;
  }, [checkInDateObj, durationDays, durationHours, isMorningCheckout]);

  const floors = useMemo(() => {
    const set = new Set(vacantRooms.map((r) => String(r.floor || '1')));
    return ['All', ...Array.from(set)];
  }, [vacantRooms]);

  const filteredRooms = useMemo(() => {
    return vacantRooms.filter((r) => {
      if (floorFilter !== 'All' && String(r.floor || '1') !== floorFilter) return false;
      if (roomSearch.trim()) {
        const q = roomSearch.trim().toLowerCase();
        return (
          String(r.roomNumber || '').toLowerCase().includes(q) ||
          String(r.roomType || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [vacantRooms, floorFilter, roomSearch]);

  const toggleRoom = (id) => {
    hapticTap();
    setManualPriceEdited(false);
    if (!isGroupMode) {
      setSelectedRoomIds([id]);
      return;
    }
    setSelectedRoomIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const applyExpectedArrival = (rv) => {
    hapticTap();
    setLinkedReservation(rv);
    const resIds =
      Array.isArray(rv.rooms) && rv.rooms.length > 0
        ? rv.rooms.map((x) => String(x._id || x))
        : rv.room
        ? [String(rv.room._id || rv.room)]
        : [];
    const matched = resIds.filter((id) => vacantRooms.some((r) => r._id === id));
    setIsGroupMode(matched.length > 1 || Boolean(rv.isGroupBooking));
    setGroupName(rv.groupName || '');
    setSelectedRoomIds(matched);
    setDurationDays(Math.max(1, Number(rv.nights) || 1));
    setDurationHours(0);
    setOccupants(Math.max(1, Number(rv.occupants || rv.adults) || 1));
    setManualPriceEdited(true);
    setBaseTariffInput(String(rv.totalAmount || ''));
    setPaidAmount(Number(rv.advancePaid) > 0 ? String(rv.advancePaid) : '');
    setGstRate(rv.gstType && rv.gstType !== 'none' ? Number(rv.gstRate) || 12 : 0);
    setGstStyle(rv.gstType === 'exclusive' ? 'exclusive' : 'inclusive');

    setGuests((prev) => {
      const next = [...prev];
      next[0] = {
        ...next[0],
        fullName: rv.guestName || '',
        mobileNumber: String(rv.guestPhone || '').replace(/\D/g, '').slice(-10),
        idProofType: rv.idProofType || 'Aadhaar',
        idProofNumber: rv.idProofNumber || '',
        address: rv.guestCity || rv.guestAddress || '',
        companyName: rv.companyName || '',
        gstin: rv.gstin || '',
      };
      return next;
    });
  };

  const updateGuestField = (idx, key, val) => {
    setGuests((prev) => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], [key]: val };
      return copy;
    });
  };

  const handleLookupGuest = async (idx) => {
    const clean = (guests[idx]?.mobileNumber || '').replace(/\D/g, '');
    if (clean.length < 6) {
      Alert.alert('Enter Phone', 'Type at least 6 digits to lookup guest.');
      return;
    }
    try {
      const q = targetHostelId ? `&hostel=${targetHostelId}` : '';
      const res = await api.get(`/api/guests?search=${clean}${q}`);
      const found = res.data?.data?.[0];
      if (!found) {
        Alert.alert('New Guest', 'No existing profile found — proceed entering details.');
        return;
      }
      hapticTap('success');
      setGuests((prev) => {
        const copy = [...prev];
        copy[idx] = {
          ...copy[idx],
          _id: found._id,
          fullName: found.fullName || copy[idx].fullName,
          mobileNumber: found.mobileNumber || clean,
          idProofType: found.idProofType || copy[idx].idProofType,
          idProofNumber: found.idProofNumber || copy[idx].idProofNumber,
          idProofImage: found.idProofImage || copy[idx].idProofImage,
          idProofImageBack: found.idProofImageBack || copy[idx].idProofImageBack,
          address: found.address || copy[idx].address,
          gender: found.gender || copy[idx].gender,
          dateOfBirth: found.dateOfBirth || copy[idx].dateOfBirth,
          companyName: found.companyName || copy[idx].companyName,
          gstin: found.gstin || copy[idx].gstin,
          ledgerBalance: Number(found.ledgerBalance) || 0,
        };
        return copy;
      });
    } catch (_) {}
  };

  const runOcrOnUrl = async (idx, side, imageUrl) => {
    if (!features.aiOcr || !imageUrl) return;
    try {
      const res = await api.post('/api/ocr/scan-id', {
        imageUrl,
        side,
        hostelId: targetHostelId,
        idProofType: guests[idx]?.idProofType || 'Aadhaar',
      });
      const d = res.data?.data;
      if (d) {
        setGuests((prev) => {
          const copy = [...prev];
          const cur = copy[idx];
          copy[idx] = {
            ...cur,
            fullName: d.fullName && !cur.fullName ? d.fullName : cur.fullName,
            idProofNumber: d.idProofNumber && !cur.idProofNumber ? d.idProofNumber : cur.idProofNumber,
            address: d.address && !cur.address ? d.address : cur.address,
            gender: d.gender || cur.gender,
            dateOfBirth: d.dateOfBirth || cur.dateOfBirth,
            idProofType: d.idProofType || cur.idProofType,
          };
          return copy;
        });
        hapticTap('success');
        Alert.alert('AI ID Scan Complete', 'Guest details extracted cleanly from ID photo!');
      }
    } catch (_) {}
  };

  const pickPhoto = async (idx, side, source) => {
    try {
      const perm =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Needed', 'Camera / Gallery permission is required to attach ID photos.');
        return;
      }
      const res =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ quality: 0.78, allowsEditing: true })
          : await ImagePicker.launchImageLibraryAsync({ quality: 0.78, allowsEditing: true });
      if (res.canceled || !res.assets?.[0]?.uri) return;

      const localUri = res.assets[0].uri;
      updateGuestField(idx, side === 'front' ? 'localFrontUri' : 'localBackUri', localUri);

      setBusyScan(true);
      const uploadedUrl = await uploadImageMultipart(localUri, 'image');
      updateGuestField(idx, side === 'front' ? 'idProofImage' : 'idProofImageBack', uploadedUrl);
      await runOcrOnUrl(idx, side, uploadedUrl);
    } catch (err) {
      Alert.alert('Upload Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusyScan(false);
    }
  };

  const openWhatsAppPicker = async (idx, side) => {
    setWaTarget({ index: idx, side });
    setWaModalOpen(true);
    setWaLoading(true);
    try {
      const res = await api.get(`/api/whatsapp/recent-media?hostelId=${targetHostelId || ''}&limit=60`);
      setWaMedia(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err) {
      Alert.alert('WhatsApp Inbox', err?.response?.data?.message || 'WhatsApp Sync not connected for this hotel.');
      setWaModalOpen(false);
    } finally {
      setWaLoading(false);
    }
  };

  const pickWhatsAppMedia = async (item) => {
    const { index, side } = waTarget;
    setWaModalOpen(false);
    const fullUrl = resolveImageUrl(item.imageUrl) || item.imageUrl;
    updateGuestField(index, side === 'front' ? 'idProofImage' : 'idProofImageBack', item.imageUrl);
    updateGuestField(index, side === 'front' ? 'localFrontUri' : 'localBackUri', fullUrl);
    if (item.senderPhone && !guests[index]?.mobileNumber) {
      const p10 = String(item.senderPhone).replace(/\D/g, '').slice(-10);
      if (p10.length === 10) updateGuestField(index, 'mobileNumber', p10);
    }
    if (item._id) setUsedMediaIds((prev) => [...prev, item._id]);
    setBusyScan(true);
    await runOcrOnUrl(index, side, item.imageUrl);
    setBusyScan(false);
  };

  const resetForm = () => {
    Alert.alert('Reset Form?', 'Clear all entered Check-In details and start fresh?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: () => {
          setStep(1);
          setLinkedReservation(null);
          setSelectedRoomIds([]);
          setManualPriceEdited(false);
          setBaseTariffInput('');
          setPaidAmount('');
          setGuests([EMPTY_GUEST()]);
          setOccupants(1);
        },
      },
    ]);
  };

  const validateStep1 = () => {
    if (selectedRoomIds.length === 0) {
      Alert.alert('Select Room', 'Please choose at least one vacant room.');
      return false;
    }
    if (!baseTariffInput || Number(baseTariffInput) < 0) {
      Alert.alert('Tariff Required', 'Enter valid room tariff amount.');
      return false;
    }
    return true;
  };

  const handleSubmit = async () => {
    if (!targetHostelId) {
      Alert.alert('Property Missing', 'Select a property first.');
      return;
    }
    const primary = guests[0];
    if (!primary.fullName.trim()) {
      Alert.alert('Name Required', 'Primary guest full name is required.');
      return;
    }
    const rawDigits = primary.mobileNumber.replace(/\D/g, '');
    const cleanPhone =
      rawDigits.length > 10 && (rawDigits.startsWith('91') || rawDigits.startsWith('0'))
        ? rawDigits.slice(-10)
        : rawDigits;
    if (!primary.isForeignGuest && cleanPhone.length !== 10) {
      Alert.alert('Mobile Required', 'Enter valid 10-digit mobile number for primary guest.');
      return;
    }
    if (primary.isForeignGuest && (!primary.nationality.trim() || !primary.passportNumber.trim())) {
      Alert.alert('FRRO Details Required', 'Nationality and Passport Number are required for Foreign Guests.');
      return;
    }

    const adv = Math.max(0, Number(paidAmount) || 0);
    if (adv > grandTotal + 0.01 && paymentMethod !== 'Khata') {
      Alert.alert('Invalid Advance', `Advance (${fmtINR(adv)}) cannot exceed Grand Total (${fmtINR(grandTotal)}).`);
      return;
    }

    let splitPayments;
    if (paymentMethod === 'Mixed' && adv > 0) {
      const c = Number(splitCash) || 0;
      const u = Number(splitUpi) || 0;
      const cd = Number(splitCard) || 0;
      if (Math.abs(c + u + cd - adv) > 0.5) {
        Alert.alert('Split Mismatch', `Cash (${c}) + UPI (${u}) + Card (${cd}) must equal ₹${adv}.`);
        return;
      }
      splitPayments = [
        ...(c > 0 ? [{ paymentMethod: 'Cash', amount: c }] : []),
        ...(u > 0 ? [{ paymentMethod: 'UPI', amount: u }] : []),
        ...(cd > 0 ? [{ paymentMethod: 'Card', amount: cd }] : []),
      ];
    }

    setSubmitting(true);
    try {
      const effDays = durationDays === 0 && durationHours === 0 ? 1 : durationDays;
      const durLabel = isMorningCheckout
        ? `${Math.max(1, effDays)}d (10 AM)`
        : durationHours > 0
        ? `${effDays}d ${durationHours}h`
        : `${effDays}d (24h)`;

      const saveGuestDoc = async (g) => {
        const payload = {
          hostel: targetHostelId,
          fullName: g.fullName.trim(),
          mobileNumber: g.mobileNumber.replace(/\D/g, '').slice(-10) || primary.mobileNumber.replace(/\D/g, '').slice(-10),
          idProofType: g.idProofType,
          idProofNumber: g.idProofNumber.trim(),
          idProofImage: g.idProofImage || undefined,
          idProofImageBack: g.idProofImageBack || undefined,
          gender: g.gender,
          dateOfBirth: g.dateOfBirth.trim(),
          address: g.address.trim(),
          companyName: g.companyName.trim(),
          gstin: g.gstin.trim().toUpperCase(),
          isForeignGuest: Boolean(g.isForeignGuest),
          ...(g.isForeignGuest
            ? {
                nationality: g.nationality.trim(),
                passportNumber: g.passportNumber.trim(),
                passportExpiry: g.passportExpiry.trim(),
                visaNumber: g.visaNumber.trim(),
                visaType: g.visaType,
                arrivedFrom: g.arrivedFrom.trim(),
                purposeOfVisit: g.purposeOfVisit.trim(),
              }
            : {}),
        };
        if (g._id) {
          await api.put(`/api/guests/${g._id}`, payload).catch(() => {});
          return g._id;
        }
        const res = await api.post('/api/guests', payload);
        return res.data?.data?._id;
      };

      let createdStayId = null;
      if (isGroupMode || selectedRoomIds.length > 1) {
        const perRoomRate =
          selectedRooms.length > 0 ? Math.round((baseNumeric / selectedRooms.length) * 100) / 100 : 0;

        const grpRes = await api.post('/api/stays/group-checkin', {
          hostel: targetHostelId,
          groupName: groupName.trim() || `${primary.fullName.trim()}'s Group`,
          groupType,
          primaryGuest: {
            ...primary,
            mobileNumber: cleanPhone.slice(-10),
          },
          rooms: selectedRooms.map((r) => ({
            room: r._id,
            rate: perRoomRate,
            occupants: Math.max(1, Math.round(occupants / selectedRooms.length)),
          })),
          checkInDate: checkInDateObj.toISOString(),
          expectedCheckOutDate: expectedOutObj.toISOString(),
          durationOption: durLabel,
          gstApplied: gstActive,
          gstType: gstActive ? gstStyle : 'none',
          gstRate: gstActive ? gstRate : 0,
          companyName: primary.companyName.trim(),
          gstin: primary.gstin.trim().toUpperCase(),
          billingAddress: primary.address.trim(),
          initialPaymentAmount: adv,
          paymentMethod,
          splitPayments,
          commissionTo: commissionTo.trim(),
          commissionPhone: commissionPhone.trim(),
          commissionAmount: Number(commissionAmount) || 0,
          notes: notes.trim(),
          reservationId: linkedReservation?._id,
        });
        createdStayId = grpRes.data?.data?.stays?.[0]?._id || null;
      } else {
        const validCoGuests = guests.slice(1).filter((cg) => cg.fullName.trim() !== '');
        const [pId, ...coIds] = await Promise.all([
          saveGuestDoc(primary),
          ...validCoGuests.map((cg) => saveGuestDoc(cg)),
        ]);

        const singleRes = await api.post('/api/stays', {
          guest: pId,
          coGuests: coIds,
          hostel: targetHostelId,
          room: selectedRoomIds[0],
          checkInDate: checkInDateObj.toISOString(),
          expectedCheckOutDate: expectedOutObj.toISOString(),
          durationOption: durLabel,
          occupants,
          totalAmount: grandTotal,
          initialPaymentAmount: adv,
          paymentMethod,
          splitPayments,
          gstApplied: gstActive,
          gstType: gstActive ? gstStyle : 'none',
          gstRate: gstActive ? gstRate : 0,
          taxAmount: computedTax,
          companyName: primary.companyName.trim(),
          gstin: primary.gstin.trim().toUpperCase(),
          billingAddress: primary.address.trim(),
          commissionTo: commissionTo.trim(),
          commissionPhone: commissionPhone.trim(),
          commissionAmount: Number(commissionAmount) || 0,
          notes: notes.trim(),
          reservationId: linkedReservation?._id,
        });
        createdStayId = singleRes.data?.data?._id || null;
      }

      // Mark WhatsApp media used in background
      usedMediaIds.forEach((mId) => {
        api.put(`/api/whatsapp/mark-used/${mId}`).catch(() => {});
      });

      clearMemoryCache();
      hapticTap('success');
      const alertButtons = createdStayId
        ? [
            {
              text: 'All Stays',
              style: 'cancel',
              onPress: () => navigation.navigate('MainTabs', { screen: 'Stays' }),
            },
            {
              text: 'View Stay Folio',
              onPress: () => navigation.replace('StayDetail', { stayId: createdStayId }),
            },
          ]
        : [
            {
              text: 'View Stays',
              onPress: () => navigation.navigate('MainTabs', { screen: 'Stays' }),
            },
          ];
      Alert.alert(
        'Check-In Complete!',
        `Checked in ${primary.fullName.trim()} to Room(s) ${selectedRooms.map((r) => r.roomNumber).join(', ')}.`,
        alertButtons
      );
    } catch (err) {
      hapticTap('error');
      Alert.alert('Check-In Failed', err?.response?.data?.message || err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Guest Check-In"
        subtitle={activeHostel?.name || '2-Step Express Check-In'}
        propertyBadge={!preselectedRoom && !linkedReservation && isAdmin && hostels.length > 1 ? activeHostel?.name : undefined}
        onPropertyPress={!preselectedRoom && !linkedReservation && isAdmin && hostels.length > 1 ? () => setPropModal(true) : undefined}
        onBack={() => (step === 2 ? setStep(1) : navigation.goBack())}
        rightAction={
          <TouchableOpacity onPress={resetForm} style={styles.resetPill}>
            <Ionicons name="refresh-outline" size={14} color={COLORS.rose} />
            <Text style={styles.resetTxt}>Reset</Text>
          </TouchableOpacity>
        }
      />

      {/* Executive 2-Step Indicator */}
      <View style={styles.stepperWrap}>
        <TouchableOpacity
          onPress={() => setStep(1)}
          style={[styles.stepTab, step === 1 ? styles.stepActive : styles.stepDone]}
        >
          <View style={[styles.stepBadge, step > 1 && { backgroundColor: COLORS.emerald }]}>
            <Text style={styles.stepBadgeTxt}>{step > 1 ? '✓' : '1'}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.stepTitle, step === 1 && { color: '#FFF' }]}>Room & Tariff</Text>
            <Text style={[styles.stepSub, step === 1 && { color: '#CBD5E1' }]} numberOfLines={1}>
              {selectedRooms.length > 0
                ? `Rm ${selectedRooms.map((r) => r.roomNumber).join(',')} • ${fmtINR(grandTotal)}`
                : 'Select room & rate'}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => validateStep1() && setStep(2)}
          style={[styles.stepTab, step === 2 && styles.stepActive]}
        >
          <View style={styles.stepBadge}>
            <Text style={styles.stepBadgeTxt}>2</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.stepTitle, step === 2 && { color: '#FFF' }]}>Guest & ID</Text>
            <Text style={[styles.stepSub, step === 2 && { color: '#CBD5E1' }]} numberOfLines={1}>
              {occupants} Guest{occupants > 1 ? 's' : ''} • ID & OCR
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        {step === 1 ? (
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }} keyboardShouldPersistTaps="handled">
            {/* Expected Arrivals Bar */}
            {!linkedReservation && arrivals.length > 0 && (
              <View style={styles.arrivalsBox}>
                <Text style={styles.arrivalsHdr}>📅 Expected Arrivals ({arrivals.length}) — Tap to Pre-Fill</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
                  {arrivals.slice(0, 8).map((rv) => {
                    const rmLbl =
                      Array.isArray(rv.rooms) && rv.rooms.length > 0
                        ? rv.rooms.map((x) => x?.roomNumber).filter(Boolean).join('+')
                        : rv.room?.roomNumber || '—';
                    return (
                      <TouchableOpacity
                        key={rv._id}
                        onPress={() => applyExpectedArrival(rv)}
                        style={styles.arrivalChip}
                      >
                        <Text style={styles.arrivalChipTxt}>
                          Rm {rmLbl} • {rv.guestName} →
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Mode Switch */}
            <View style={styles.modeBar}>
              <TouchableOpacity
                onPress={() => {
                  setIsGroupMode(false);
                  if (selectedRoomIds.length > 1) setSelectedRoomIds([selectedRoomIds[0]]);
                }}
                style={[styles.modeBtn, !isGroupMode && styles.modeBtnActive]}
              >
                <Text style={[styles.modeTxt, !isGroupMode && { color: '#FFF' }]}>Single Room</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setIsGroupMode(true)}
                style={[styles.modeBtn, isGroupMode && styles.modeBtnActive]}
              >
                <Text style={[styles.modeTxt, isGroupMode && { color: '#FFF' }]}>Multi-Room Group</Text>
              </TouchableOpacity>
            </View>

            {isGroupMode && (
              <View style={[styles.card, SHADOWS.card]}>
                <InputField
                  label="Group / Corporate Name"
                  value={groupName}
                  onChangeText={setGroupName}
                  placeholder="e.g. Sharma Family or TCS Team"
                />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                  {GROUP_TYPES.map((gt) => (
                    <TouchableOpacity
                      key={gt}
                      onPress={() => setGroupType(gt)}
                      style={[styles.chip, groupType === gt && styles.chipActive]}
                    >
                      <Text style={[styles.chipTxt, groupType === gt && { color: '#FFF' }]}>{gt}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Room Selection Matrix */}
            <Text style={styles.secTitle}>Select Vacant Room{isGroupMode ? '(s)' : ''}</Text>
            <View style={[styles.card, SHADOWS.card]}>
              <InputField
                value={roomSearch}
                onChangeText={setRoomSearch}
                placeholder="Search room # or room type..."
                style={{ marginBottom: 8 }}
              />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                {floors.map((fl) => (
                  <TouchableOpacity
                    key={fl}
                    onPress={() => setFloorFilter(fl)}
                    style={[styles.chip, floorFilter === fl && styles.chipActive]}
                  >
                    <Text style={[styles.chipTxt, floorFilter === fl && { color: '#FFF' }]}>
                      {fl === 'All' ? 'All Floors' : `Floor ${fl}`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {loadingRooms ? (
                <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 16 }} />
              ) : (
                <View style={styles.roomGrid}>
                  {filteredRooms.map((rm) => {
                    const active = selectedRoomIds.includes(rm._id);
                    return (
                      <TouchableOpacity
                        key={rm._id}
                        onPress={() => toggleRoom(rm._id)}
                        style={[styles.rmCard, active && styles.rmCardActive]}
                      >
                        <Text style={[styles.rmNum, active && { color: '#FFF' }]}>
                          {rm.roomNumber}
                        </Text>
                        <Text style={[styles.rmType, active && { color: '#CBD5E1' }]} numberOfLines={1}>
                          {rm.roomType}
                        </Text>
                        <Text style={[styles.rmRate, active && { color: '#6EE7B7' }]}>
                          {fmtINR(rm.price24h)}/24h
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  {filteredRooms.length === 0 && (
                    <Text style={{ color: COLORS.rose, fontSize: 12.5, fontWeight: '700' }}>
                      No vacant rooms match this filter.
                    </Text>
                  )}
                </View>
              )}

              {isGroupMode && selectedRooms.length > 1 && (
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end', marginTop: 12 }}>
                  <InputField
                    label="Same Rate / Room (₹)"
                    value={uniformGroupRate}
                    onChangeText={setUniformGroupRate}
                    keyboardType="numeric"
                    placeholder="e.g. 1500"
                    style={{ flex: 1, marginBottom: 0 }}
                  />
                  <PrimaryButton
                    title="Apply All"
                    variant="indigo"
                    onPress={() => {
                      const r = Number(uniformGroupRate) || 0;
                      if (r > 0) {
                        setManualPriceEdited(true);
                        setBaseTariffInput(String(r * selectedRooms.length * Math.max(1, durationDays)));
                      }
                    }}
                    style={{ height: 46 }}
                  />
                </View>
              )}
            </View>

            {/* Stay Duration & Occupants */}
            <Text style={styles.secTitle}>Duration & Occupants</Text>
            <View style={[styles.card, SHADOWS.card]}>
              <View style={styles.stepperRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.stepFieldLbl}>Nights / Days</Text>
                  <View style={styles.counter}>
                    <TouchableOpacity
                      onPress={() => {
                        setManualPriceEdited(false);
                        setDurationDays((d) => Math.max(0, d - 1));
                      }}
                      style={styles.cntBtn}
                    >
                      <Ionicons name="remove" size={18} color={COLORS.ink} />
                    </TouchableOpacity>
                    <Text style={styles.cntVal}>{durationDays}d</Text>
                    <TouchableOpacity
                      onPress={() => {
                        setManualPriceEdited(false);
                        setDurationDays((d) => d + 1);
                      }}
                      style={styles.cntBtn}
                    >
                      <Ionicons name="add" size={18} color={COLORS.ink} />
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={styles.stepFieldLbl}>Guests Count</Text>
                  <View style={styles.counter}>
                    <TouchableOpacity
                      onPress={() => setOccupants((o) => Math.max(1, o - 1))}
                      style={styles.cntBtn}
                    >
                      <Ionicons name="remove" size={18} color={COLORS.ink} />
                    </TouchableOpacity>
                    <Text style={styles.cntVal}>{occupants}</Text>
                    <TouchableOpacity
                      onPress={() => setOccupants((o) => Math.min(20, o + 1))}
                      style={styles.cntBtn}
                    >
                      <Ionicons name="add" size={18} color={COLORS.ink} />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                {[0, 6, 12].map((hr) => (
                  <TouchableOpacity
                    key={hr}
                    onPress={() => {
                      setManualPriceEdited(false);
                      setIsMorningCheckout(false);
                      setDurationHours(hr);
                    }}
                    style={[styles.chip, !isMorningCheckout && durationHours === hr && styles.chipActive]}
                  >
                    <Text style={[styles.chipTxt, !isMorningCheckout && durationHours === hr && { color: '#FFF' }]}>
                      {hr === 0 ? '24h Cycle' : `+${hr}h`}
                    </Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity
                  onPress={() => {
                    setManualPriceEdited(false);
                    setIsMorningCheckout((v) => !v);
                  }}
                  style={[styles.chip, isMorningCheckout && { backgroundColor: COLORS.accent }]}
                >
                  <Text style={[styles.chipTxt, isMorningCheckout && { color: '#FFF' }]}>
                    10 AM Checkout
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.datePreview}>
                <Text style={styles.datePreviewTxt}>
                  In: {fmtDate(checkInDateObj, true)}  →  Out: {fmtDate(expectedOutObj, true)}
                </Text>
              </View>
            </View>

            {/* Dark Executive Payment & Tariff Box (Website Match) */}
            <View style={[styles.darkBillingCard, SHADOWS.floating]}>
              <Text style={styles.darkHdr}>Tariff, GST & Advance Summary</Text>

              <InputField
                dark
                label="Agreed Base Room Tariff (₹)"
                value={baseTariffInput}
                onChangeText={(v) => {
                  setManualPriceEdited(true);
                  setBaseTariffInput(v);
                }}
                keyboardType="numeric"
                placeholder="Enter agreed price"
              />

              <Text style={styles.darkSubLbl}>GST Tax Slab & Mode</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 10 }}>
                {GST_RATES.map((rate) => (
                  <TouchableOpacity
                    key={rate}
                    onPress={() => setGstRate(rate)}
                    style={[styles.darkPill, gstRate === rate && styles.darkPillActive]}
                  >
                    <Text style={[styles.darkPillTxt, gstRate === rate && { color: COLORS.ink }]}>
                      {rate === 0 ? 'Non-GST' : `${rate}% GST`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {gstActive && (
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  {['inclusive', 'exclusive'].map((st) => (
                    <TouchableOpacity
                      key={st}
                      onPress={() => setGstStyle(st)}
                      style={[styles.darkPill, gstStyle === st && { backgroundColor: '#818CF8', borderColor: '#818CF8' }]}
                    >
                      <Text style={[styles.darkPillTxt, gstStyle === st && { color: '#FFF' }]}>
                        {st === 'inclusive' ? 'GST Included' : '+ Add GST Extra'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <View style={styles.darkTotalBox}>
                <View>
                  <Text style={styles.darkTotLbl}>Grand Total {gstActive ? `(incl. ${fmtINR(computedTax)} GST)` : ''}</Text>
                  <Text style={styles.darkTotVal}>{fmtINR(grandTotal)}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.darkTotLbl}>Balance Due</Text>
                  <Text style={[styles.darkBalVal, balanceDue === 0 && { color: '#34D399' }]}>
                    {fmtINR(balanceDue)}
                  </Text>
                </View>
              </View>

              <InputField
                dark
                label="Advance Payment Received Now (₹)"
                value={paidAmount}
                onChangeText={setPaidAmount}
                keyboardType="numeric"
                placeholder="0"
              />

              <View style={{ flexDirection: 'row', gap: 7, marginBottom: 12 }}>
                <TouchableOpacity
                  onPress={() => setPaidAmount(String(grandTotal))}
                  style={styles.quickPayBtn}
                >
                  <Text style={styles.quickPayTxt}>⚡ Full Paid</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setPaidAmount(String(Math.round(grandTotal / 2)))}
                  style={styles.quickPayBtn}
                >
                  <Text style={styles.quickPayTxt}>50% Half</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setPaidAmount('0')}
                  style={styles.quickPayBtn}
                >
                  <Text style={styles.quickPayTxt}>₹0 Unpaid</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.darkSubLbl}>Payment Method</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 10 }}>
                {PAY_METHODS.map((pm) => (
                  <TouchableOpacity
                    key={pm}
                    onPress={() => {
                      setPaymentMethod(pm);
                      if (pm === 'Khata' && (!paidAmount || Number(paidAmount) === 0)) {
                        setPaidAmount(String(grandTotal));
                      }
                    }}
                    style={[styles.darkPill, paymentMethod === pm && styles.darkPillActive]}
                  >
                    <Text style={[styles.darkPillTxt, paymentMethod === pm && { color: COLORS.ink }]}>
                      {pm}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {paymentMethod === 'Mixed' && (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                  <InputField dark label="Cash" value={splitCash} onChangeText={setSplitCash} keyboardType="numeric" style={{ flex: 1 }} />
                  <InputField dark label="UPI" value={splitUpi} onChangeText={setSplitUpi} keyboardType="numeric" style={{ flex: 1 }} />
                  <InputField dark label="Card" value={splitCard} onChangeText={setSplitCard} keyboardType="numeric" style={{ flex: 1 }} />
                </View>
              )}

              <TouchableOpacity
                onPress={() => setShowBroker((v) => !v)}
                style={styles.brokerToggle}
              >
                <Text style={styles.brokerToggleTxt}>
                  {showBroker ? '▼ Hide Broker / Auto Commission & Notes' : '▶ Add Broker / Auto Commission & Notes (Optional)'}
                </Text>
              </TouchableOpacity>

              {showBroker && (
                <View style={{ marginTop: 8 }}>
                  <InputField dark label="Broker / Auto Name" value={commissionTo} onChangeText={setCommissionTo} placeholder="Optional" />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <InputField dark label="Broker Phone" value={commissionPhone} onChangeText={setCommissionPhone} keyboardType="phone-pad" style={{ flex: 1 }} />
                    <InputField dark label="₹ Commission" value={commissionAmount} onChangeText={setCommissionAmount} keyboardType="numeric" style={{ flex: 1 }} />
                  </View>
                  <InputField dark label="Special Notes" value={notes} onChangeText={setNotes} placeholder="Remarks..." />
                </View>
              )}
            </View>
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
            {guests.map((g, idx) => (
              <View key={idx} style={[styles.card, SHADOWS.card]}>
                <View style={styles.guestHdr}>
                  <Text style={styles.guestHdrTitle}>
                    {idx === 0 ? 'Primary Guest (#1)' : `Co-Guest (#${idx + 1})`}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.muted }}>Foreign Guest</Text>
                    <Switch
                      value={Boolean(g.isForeignGuest)}
                      onValueChange={(v) => updateGuestField(idx, 'isForeignGuest', v)}
                    />
                  </View>
                </View>

                <InputField
                  label={idx === 0 ? 'Mobile Number *' : 'Mobile Number'}
                  value={g.mobileNumber}
                  onChangeText={(v) => updateGuestField(idx, 'mobileNumber', v)}
                  keyboardType="phone-pad"
                  placeholder="10-digit mobile"
                  rightElement={
                    <TouchableOpacity onPress={() => handleLookupGuest(idx)} style={styles.lookupBtn}>
                      <Text style={styles.lookupTxt}>Lookup</Text>
                    </TouchableOpacity>
                  }
                />

                {g.ledgerBalance !== 0 && (
                  <View style={styles.walletAlert}>
                    <Text style={styles.walletTxt}>
                      {g.ledgerBalance > 0
                        ? `Advance Wallet Available: ${fmtINR(g.ledgerBalance)}`
                        : `Previous Khata Due: ${fmtINR(Math.abs(g.ledgerBalance))}`}
                    </Text>
                  </View>
                )}

                <InputField
                  label="Full Name *"
                  value={g.fullName}
                  onChangeText={(v) => updateGuestField(idx, 'fullName', v)}
                  placeholder="Full name as on ID"
                />

                {/* Photo ID Attach: Separate Proper Front & Back Cards (Website Match) */}
                <Text style={styles.miniLbl}>Government Photo ID (Front &amp; Back Side)</Text>
                <View style={styles.idDualWrap}>
                  {[
                    {
                      side: 'front',
                      label: 'ID Front Side',
                      img: g.localFrontUri || resolveImageUrl(g.idProofImage),
                      remoteUrl: g.idProofImage,
                      localKey: 'localFrontUri',
                      remoteKey: 'idProofImage',
                    },
                    {
                      side: 'back',
                      label: 'ID Back (Address)',
                      img: g.localBackUri || resolveImageUrl(g.idProofImageBack),
                      remoteUrl: g.idProofImageBack,
                      localKey: 'localBackUri',
                      remoteKey: 'idProofImageBack',
                    },
                  ].map((slot) => (
                    <View key={slot.side} style={styles.idSideCard}>
                      <View style={styles.idSideHead}>
                        <Text style={styles.idSideTitle}>{slot.label}</Text>
                        <View style={[styles.idSideBadge, slot.img && { backgroundColor: COLORS.emeraldBg }]}>
                          <Text style={[styles.idSideBadgeTxt, slot.img && { color: COLORS.emerald }]}>
                            {slot.img ? '✓ Added' : slot.side === 'front' ? 'Front' : 'Opt'}
                          </Text>
                        </View>
                      </View>

                      {slot.img ? (
                        <>
                          <TouchableOpacity
                            onPress={() => setZoomIdUri(slot.img)}
                            activeOpacity={0.88}
                            style={styles.idPreviewWrap}
                          >
                            <Image source={{ uri: slot.img }} style={styles.idThumb} />
                            <View style={styles.idZoomTag}>
                              <Ionicons name="expand-outline" size={12} color="#FFF" />
                              <Text style={styles.idZoomTxt}>View</Text>
                            </View>
                          </TouchableOpacity>

                          <View style={styles.idAttachedActions}>
                            <TouchableOpacity
                              onPress={() =>
                                Alert.alert(`Replace ${slot.label}`, 'Choose image source:', [
                                  { text: 'Camera', onPress: () => pickPhoto(idx, slot.side, 'camera') },
                                  { text: 'Gallery', onPress: () => pickPhoto(idx, slot.side, 'gallery') },
                                  ...(features.whatsappSync
                                    ? [{ text: 'WA Inbox', onPress: () => openWhatsAppPicker(idx, slot.side) }]
                                    : []),
                                  { text: 'Cancel', style: 'cancel' },
                                ])
                              }
                              style={styles.idMiniAct}
                            >
                              <Ionicons name="camera-reverse-outline" size={13} color={COLORS.ink} />
                              <Text style={styles.idMiniActTxt}>Replace</Text>
                            </TouchableOpacity>

                            {features.aiOcr && slot.remoteUrl ? (
                              <TouchableOpacity
                                onPress={async () => {
                                  setBusyScan(true);
                                  await runOcrOnUrl(idx, slot.side, slot.remoteUrl);
                                  setBusyScan(false);
                                }}
                                style={[styles.idMiniAct, { backgroundColor: COLORS.accentSoft }]}
                              >
                                <Ionicons name="sparkles-outline" size={13} color={COLORS.accent} />
                                <Text style={[styles.idMiniActTxt, { color: COLORS.accent }]}>OCR</Text>
                              </TouchableOpacity>
                            ) : null}

                            <TouchableOpacity
                              onPress={() => {
                                updateGuestField(idx, slot.localKey, '');
                                updateGuestField(idx, slot.remoteKey, '');
                              }}
                              style={[styles.idMiniAct, { backgroundColor: COLORS.roseBg }]}
                            >
                              <Ionicons name="trash-outline" size={13} color={COLORS.rose} />
                            </TouchableOpacity>
                          </View>
                        </>
                      ) : (
                        <View style={styles.idSourceRow}>
                          <TouchableOpacity
                            onPress={() => pickPhoto(idx, slot.side, 'camera')}
                            style={styles.idSourceBtn}
                          >
                            <Ionicons name="camera-outline" size={18} color={COLORS.accent} />
                            <Text style={styles.idTileTxt}>Camera</Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            onPress={() => pickPhoto(idx, slot.side, 'gallery')}
                            style={styles.idSourceBtn}
                          >
                            <Ionicons name="images-outline" size={18} color={COLORS.ink} />
                            <Text style={styles.idTileTxt}>Gallery</Text>
                          </TouchableOpacity>

                          {features.whatsappSync && (
                            <TouchableOpacity
                              onPress={() => openWhatsAppPicker(idx, slot.side)}
                              style={[styles.idSourceBtn, { backgroundColor: COLORS.emeraldBg, borderColor: COLORS.emeraldBorder }]}
                            >
                              <Ionicons name="logo-whatsapp" size={18} color={COLORS.emerald} />
                              <Text style={[styles.idTileTxt, { color: COLORS.emerald }]}>WA</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      )}
                    </View>
                  ))}
                </View>

                {busyScan && (
                  <View style={styles.ocrBusy}>
                    <ActivityIndicator size="small" color={COLORS.accent} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.accent }}>
                      Uploading & extracting guest details...
                    </Text>
                  </View>
                )}

                <Text style={styles.miniLbl}>ID Type</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                  {ID_TYPES.map((t) => (
                    <TouchableOpacity
                      key={t}
                      onPress={() => updateGuestField(idx, 'idProofType', t)}
                      style={[styles.chip, g.idProofType === t && styles.chipActive]}
                    >
                      <Text style={[styles.chipTxt, g.idProofType === t && { color: '#FFF' }]}>{t}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <InputField
                  label="ID Proof Number"
                  value={g.idProofNumber}
                  onChangeText={(v) => updateGuestField(idx, 'idProofNumber', v)}
                  placeholder="Aadhaar / Passport / DL number"
                />

                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  {GENDERS.map((gd) => (
                    <TouchableOpacity
                      key={gd}
                      onPress={() => updateGuestField(idx, 'gender', gd)}
                      style={[styles.chip, g.gender === gd && styles.chipActive]}
                    >
                      <Text style={[styles.chipTxt, g.gender === gd && { color: '#FFF' }]}>{gd}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <InputField
                  label="Address / City"
                  value={g.address}
                  onChangeText={(v) => updateGuestField(idx, 'address', v)}
                  placeholder="Guest address or city"
                />

                {idx === 0 && (
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <InputField
                      label="Company (B2B)"
                      value={g.companyName}
                      onChangeText={(v) => updateGuestField(idx, 'companyName', v)}
                      style={{ flex: 1 }}
                    />
                    <InputField
                      label="Customer GSTIN"
                      value={g.gstin}
                      onChangeText={(v) => updateGuestField(idx, 'gstin', v)}
                      autoCapitalize="characters"
                      style={{ flex: 1 }}
                    />
                  </View>
                )}

                {g.isForeignGuest && (
                  <View style={styles.frroBox}>
                    <Text style={styles.frroTitle}>Foreign Guest FRRO / C-Form Details</Text>
                    <InputField label="Nationality *" value={g.nationality} onChangeText={(v) => updateGuestField(idx, 'nationality', v)} />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <InputField label="Passport No *" value={g.passportNumber} onChangeText={(v) => updateGuestField(idx, 'passportNumber', v)} style={{ flex: 1 }} />
                      <InputField label="Expiry *" value={g.passportExpiry} onChangeText={(v) => updateGuestField(idx, 'passportExpiry', v)} placeholder="YYYY-MM-DD" style={{ flex: 1 }} />
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <InputField label="Visa No" value={g.visaNumber} onChangeText={(v) => updateGuestField(idx, 'visaNumber', v)} style={{ flex: 1 }} />
                      <InputField label="Arrived From *" value={g.arrivedFrom} onChangeText={(v) => updateGuestField(idx, 'arrivedFrom', v)} style={{ flex: 1 }} />
                    </View>
                  </View>
                )}
              </View>
            ))}

            <TouchableOpacity
              onPress={() => setOccupants((o) => Math.min(20, o + 1))}
              style={styles.addCoBtn}
            >
              <Ionicons name="person-add-outline" size={16} color={COLORS.accent} />
              <Text style={styles.addCoTxt}>+ Add Co-Guest / Companion</Text>
            </TouchableOpacity>
          </ScrollView>
        )}
      </KeyboardAvoidingView>

      {/* Bottom Sticky Action Bar */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>
        {step === 1 ? (
          <PrimaryButton
            title={`Continue to Guest Details (${fmtINR(grandTotal)}) →`}
            variant="primary"
            onPress={() => validateStep1() && setStep(2)}
          />
        ) : (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <PrimaryButton
              title="← Back"
              variant="outline"
              onPress={() => setStep(1)}
              style={{ flex: 0.42 }}
            />
            <PrimaryButton
              title={`Confirm Check-In`}
              icon="checkmark-circle-outline"
              variant="emerald"
              loading={submitting}
              onPress={handleSubmit}
              style={{ flex: 1 }}
            />
          </View>
        )}
      </View>

      {/* WhatsApp Recent Media Picker Modal */}
      <Modal visible={waModalOpen} transparent animationType="slide" onRequestClose={() => setWaModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Hotel WhatsApp ID Photos</Text>
              <TouchableOpacity onPress={() => setWaModalOpen(false)}>
                <Ionicons name="close" size={22} color={COLORS.ink} />
              </TouchableOpacity>
            </View>
            {waLoading ? (
              <ActivityIndicator size="large" color={COLORS.emerald} style={{ marginVertical: 30 }} />
            ) : waMedia.length === 0 ? (
              <Text style={{ textAlign: 'center', color: COLORS.muted, paddingVertical: 24 }}>
                No recent ID photos received on Hotel WhatsApp yet.
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 420 }}>
                <View style={styles.waGrid}>
                  {waMedia.slice(0, 30).map((m) => (
                    <TouchableOpacity
                      key={m._id}
                      onPress={() => pickWhatsAppMedia(m)}
                      style={styles.waTile}
                    >
                      <Image source={{ uri: resolveImageUrl(m.imageUrl) }} style={styles.waImg} />
                      <Text style={styles.waSender} numberOfLines={1}>
                        {m.senderName || m.senderPhone || 'WhatsApp'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <PropertyPickerModal
        visible={propModal}
        onClose={() => setPropModal(false)}
        hostels={hostels}
        selectedId={targetHostelId || activeHostel?._id}
        allowAll={false}
        onSelect={(id) => {
          selectProperty(id);
          setSelectedRoomIds([]);
          setManualPriceEdited(false);
          setPropModal(false);
        }}
      />

      <Modal visible={Boolean(zoomIdUri)} transparent animationType="fade" onRequestClose={() => setZoomIdUri(null)}>
        <View style={styles.zoomOverlay}>
          <TouchableOpacity onPress={() => setZoomIdUri(null)} style={styles.zoomClose}>
            <Ionicons name="close" size={24} color="#FFF" />
          </TouchableOpacity>
          {zoomIdUri && <Image source={{ uri: zoomIdUri }} style={styles.zoomImg} resizeMode="contain" />}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  resetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.roseBg,
    borderWidth: 1,
    borderColor: COLORS.roseBorder,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 99,
  },
  resetTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.rose },
  stepperWrap: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  stepTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceAlt,
  },
  stepActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  stepDone: { backgroundColor: COLORS.emeraldBg, borderColor: COLORS.emeraldBorder },
  stepBadge: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: 'rgba(15,23,42,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBadgeTxt: { fontSize: 11, fontWeight: '900', color: COLORS.ink },
  stepTitle: { fontSize: 11.5, fontWeight: '900', color: COLORS.ink },
  stepSub: { fontSize: 10, fontWeight: '600', color: COLORS.muted },
  arrivalsBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderLeftWidth: 4,
    borderLeftColor: COLORS.accent,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  arrivalsHdr: { fontSize: 12, fontWeight: '800', color: COLORS.ink },
  arrivalChip: {
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    marginRight: 7,
  },
  arrivalChipTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.ink },
  modeBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 12,
    padding: 4,
    marginBottom: 12,
  },
  modeBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  modeBtnActive: { backgroundColor: COLORS.primary },
  modeTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.muted },
  secTitle: { fontSize: 13.5, fontWeight: '900', color: COLORS.ink, marginBottom: 8, marginTop: 4 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
  },
  chip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 99, backgroundColor: COLORS.surfaceAlt, marginRight: 7 },
  chipActive: { backgroundColor: COLORS.primary },
  chipTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.ink },
  roomGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 9 },
  rmCard: {
    width: '31.5%',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1.2,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceAlt,
  },
  rmCardActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  rmNum: { fontSize: 16, fontWeight: '900', color: COLORS.ink },
  rmType: { fontSize: 10.5, color: COLORS.muted, marginTop: 1 },
  rmRate: { fontSize: 11, fontWeight: '800', color: COLORS.emerald, marginTop: 4 },
  stepperRow: { flexDirection: 'row', gap: 12 },
  stepFieldLbl: { fontSize: 11, fontWeight: '700', color: COLORS.muted, marginBottom: 6 },
  counter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 12,
    paddingHorizontal: 8,
    height: 44,
  },
  cntBtn: { width: 32, height: 32, borderRadius: 8, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center' },
  cntVal: { fontSize: 15, fontWeight: '900', color: COLORS.ink },
  datePreview: { marginTop: 12, backgroundColor: COLORS.accentSoft, padding: 9, borderRadius: 10 },
  datePreviewTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.accent, textAlign: 'center' },
  darkBillingCard: {
    backgroundColor: '#0F172A',
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
  },
  darkHdr: { fontSize: 15, fontWeight: '900', color: '#FFFFFF', marginBottom: 12 },
  darkSubLbl: { fontSize: 11, fontWeight: '700', color: '#94A3B8', textTransform: 'uppercase', marginBottom: 6 },
  darkPill: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#334155',
    backgroundColor: '#1E293B',
  },
  darkPillActive: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  darkPillTxt: { fontSize: 11.5, fontWeight: '800', color: '#CBD5E1' },
  darkTotalBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  darkTotLbl: { fontSize: 10.5, fontWeight: '700', color: '#94A3B8' },
  darkTotVal: { fontSize: 20, fontWeight: '900', color: '#FFFFFF', marginTop: 2 },
  darkBalVal: { fontSize: 18, fontWeight: '900', color: '#FB923C', marginTop: 2 },
  quickPayBtn: { flex: 1, backgroundColor: '#1E293B', paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  quickPayTxt: { fontSize: 11.5, fontWeight: '800', color: '#E2E8F0' },
  brokerToggle: { marginTop: 6, paddingVertical: 6 },
  brokerToggleTxt: { fontSize: 11.5, fontWeight: '700', color: '#FBBF24' },
  guestHdr: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  guestHdrTitle: { fontSize: 15, fontWeight: '900', color: COLORS.ink },
  lookupBtn: { backgroundColor: COLORS.accentSoft, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  lookupTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.accent },
  walletAlert: { backgroundColor: COLORS.emeraldBg, padding: 9, borderRadius: 10, marginBottom: 10 },
  walletTxt: { fontSize: 12, fontWeight: '800', color: COLORS.emerald },
  miniLbl: { fontSize: 11, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase', marginBottom: 6 },
  idDualWrap: { gap: 10, marginBottom: 12 },
  idSideCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceAlt,
    padding: 10,
  },
  idSideHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  idSideTitle: { fontSize: 12, fontWeight: '800', color: COLORS.ink },
  idSideBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99, backgroundColor: '#E2E8F0' },
  idSideBadgeTxt: { fontSize: 10, fontWeight: '800', color: COLORS.muted },
  idSourceRow: { flexDirection: 'row', gap: 8 },
  idSourceBtn: {
    flex: 1,
    height: 58,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.borderDark,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  idPreviewWrap: {
    height: 116,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    position: 'relative',
  },
  idZoomTag: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15,23,42,0.75)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 99,
  },
  idZoomTxt: { color: '#FFF', fontSize: 10, fontWeight: '800' },
  idAttachedActions: { flexDirection: 'row', gap: 6, marginTop: 8 },
  idMiniAct: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  idMiniActTxt: { fontSize: 11, fontWeight: '800', color: COLORS.ink },
  zoomOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  zoomClose: { position: 'absolute', top: 48, right: 20, padding: 8, zIndex: 10, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 99 },
  zoomImg: { width: '100%', height: '80%' },
  idThumb: { width: '100%', height: '100%', resizeMode: 'cover' },
  idTileTxt: { fontSize: 10.5, fontWeight: '800', color: COLORS.inkSecondary },
  ocrBusy: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: COLORS.accentSoft, padding: 9, borderRadius: 10, marginBottom: 10 },
  frroBox: { marginTop: 8, padding: 12, borderRadius: 12, backgroundColor: COLORS.accentSoft },
  frroTitle: { fontSize: 12, fontWeight: '800', color: COLORS.accent, marginBottom: 8 },
  addCoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.accent,
    backgroundColor: COLORS.accentSoft,
  },
  addCoTxt: { fontSize: 13, fontWeight: '800', color: COLORS.accent },
  bottomBar: {
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    padding: 14,
    paddingBottom: 24,
  },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34 },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { fontSize: 17, fontWeight: '900', color: COLORS.ink },
  waGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  waTile: { width: '31.5%', borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden', backgroundColor: COLORS.surfaceAlt },
  waImg: { width: '100%', height: 84, resizeMode: 'cover' },
  waSender: { fontSize: 10, fontWeight: '700', color: COLORS.ink, padding: 5, textAlign: 'center' },
});
