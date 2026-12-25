import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Modal,
  Alert,
  Linking,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { addDays, format, startOfDay, isSameDay } from 'date-fns';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { api, clearMemoryCache, cachedFetch, getCachedSync } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, fmtINR, fmtDate, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, PrimaryButton, InputField, EmptyState, PropertyPickerModal } from '../../components/UI';

const MEAL_PLANS = ['EP', 'CP', 'MAP', 'AP'];
const GST_MODES = [
  { id: 'none', label: 'Non-GST' },
  { id: 'inclusive', label: 'GST Incl.' },
  { id: 'exclusive', label: '+ GST Excl.' },
];

export default function BookingsScreen() {
  const navigation = useNavigation();
  const { hostels, activeHostel, selectedPropertyId, hostelQueryParam, isAdmin, selectProperty } = useAuth();
  const [propModal, setPropModal] = useState(false);

  const [viewMode, setViewMode] = useState('list'); // list | calendar
  const [statusFilter, setStatusFilter] = useState('all'); // all | today | Confirmed | Tentative | Checked-In | Cancelled
  const [search, setSearch] = useState('');
  const [reservations, setReservations] = useState([]);
  const [calData, setCalData] = useState({ rooms: [], stays: [], reservations: [] });
  const [rooms, setRooms] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  // Create / Edit Reservation Modal
  const [formModal, setFormModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestCity, setGuestCity] = useState('');
  const [pickedRoomIds, setPickedRoomIds] = useState([]);
  const [nights, setNights] = useState('1');
  const [daysFromNow, setDaysFromNow] = useState('0');
  const [mealPlan, setMealPlan] = useState('EP');
  const [ratePerNight, setRatePerNight] = useState('');
  const [discountAmt, setDiscountAmt] = useState('0');
  const [gstType, setGstType] = useState('none');
  const [gstRate, setGstRate] = useState('12');
  const [advancePaid, setAdvancePaid] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [status, setStatus] = useState('Confirmed');
  const [specialRequests, setSpecialRequests] = useState('');

  // Action Sheet
  const [selectedResv, setSelectedResv] = useState(null);
  const [advInput, setAdvInput] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(
    async (force = false) => {
      const q = hostelQueryParam ? `?hostel=${hostelQueryParam}` : '';
      const startStr = format(startOfDay(new Date()), 'yyyy-MM-dd');
      const calQ = hostelQueryParam
        ? `?startDate=${startStr}&days=14&hostel=${hostelQueryParam}`
        : `?startDate=${startStr}&days=14`;
      try {
        const [rList, rmList, cData] = await Promise.all([
          cachedFetch(
            `resv:${hostelQueryParam || 'ALL'}`,
            () => api.get(`/api/reservations${q}`).then((r) => (Array.isArray(r.data?.data) ? r.data.data : [])),
            { ttlMs: 12000, force }
          ),
          cachedFetch(
            `rooms:${hostelQueryParam || 'ALL'}`,
            () => api.get(`/api/rooms${q}`).then((r) => (Array.isArray(r.data?.data) ? r.data.data : [])),
            { ttlMs: 15000, force }
          ),
          viewMode === 'calendar'
            ? cachedFetch(
                `cal:${hostelQueryParam || 'ALL'}:${startStr}`,
                () => api.get(`/api/reservations/calendar${calQ}`).then((r) => r.data?.data || { rooms: [], stays: [], reservations: [] }),
                { ttlMs: 12000, force }
              )
            : Promise.resolve(null),
        ]);
        setReservations(Array.isArray(rList) ? rList : []);
        setRooms((Array.isArray(rmList) ? rmList : []).filter((r) => r.status === 'Active'));
        if (cData) setCalData(cData);
      } catch (_) {}
    },
    [hostelQueryParam, viewMode]
  );

  useFocusEffect(
    useCallback(() => {
      loadAll(false);
    }, [loadAll])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadAll(true);
    setRefreshing(false);
  };

  const openCreateModal = (presetRoom = null, offsetDays = 0) => {
    hapticTap();
    setEditingId(null);
    setGuestName('');
    setGuestPhone('');
    setGuestCity('');
    setPickedRoomIds(presetRoom ? [presetRoom._id] : []);
    setDaysFromNow(String(offsetDays));
    setNights('1');
    setMealPlan('EP');
    setRatePerNight(presetRoom ? String(presetRoom.price24h || '') : '');
    setDiscountAmt('0');
    setGstType('none');
    setGstRate(String(activeHostel?.gstRate ?? 12));
    setAdvancePaid('0');
    setPaymentMethod('UPI');
    setStatus('Confirmed');
    setSpecialRequests('');
    setFormModal(true);
  };

  const openEditModal = (rv) => {
    hapticTap();
    setSelectedResv(null);
    setEditingId(rv._id);
    setGuestName(rv.guestName || '');
    setGuestPhone(rv.guestPhone || '');
    setGuestCity(rv.guestCity || '');
    const ids =
      Array.isArray(rv.rooms) && rv.rooms.length > 0
        ? rv.rooms.map((x) => String(x._id || x))
        : rv.room
        ? [String(rv.room._id || rv.room)]
        : [];
    setPickedRoomIds(ids);
    const diffDays = Math.max(
      0,
      Math.round((startOfDay(new Date(rv.checkInDate)) - startOfDay(new Date())) / 86400000)
    );
    setDaysFromNow(String(diffDays));
    setNights(String(rv.nights || 1));
    setMealPlan(rv.mealPlan || 'EP');
    setRatePerNight(rv.ratePerNight ? String(rv.ratePerNight) : '');
    setDiscountAmt(String(rv.discount || 0));
    setGstType(rv.gstType || 'none');
    setGstRate(String(rv.gstRate || 12));
    setAdvancePaid(String(rv.advancePaid || 0));
    setPaymentMethod(rv.paymentMethod || 'UPI');
    setStatus(['Confirmed', 'Tentative'].includes(rv.status) ? rv.status : 'Confirmed');
    setSpecialRequests(rv.specialRequests || '');
    setFormModal(true);
  };

  const calcNightlySum = useMemo(() => {
    if (ratePerNight && Number(ratePerNight) > 0) {
      return Number(ratePerNight) * Math.max(1, pickedRoomIds.length);
    }
    return pickedRoomIds.reduce((sum, id) => {
      const rm = rooms.find((r) => r._id === id);
      return sum + (Number(rm?.price24h) || 0);
    }, 0);
  }, [ratePerNight, pickedRoomIds, rooms]);

  const previewTotal = useMemo(() => {
    const n = Math.max(1, Number(nights) || 1);
    const disc = Math.max(0, Number(discountAmt) || 0);
    const sub = Math.max(0, calcNightlySum * n - disc);
    const gRate = gstType === 'none' ? 0 : Math.max(0, Number(gstRate) || 0);
    if (gstType === 'exclusive' && gRate > 0) {
      return Math.round(sub + (sub * gRate) / 100);
    }
    return Math.round(sub);
  }, [calcNightlySum, nights, discountAmt, gstType, gstRate]);

  const handleSaveReservation = async () => {
    const firstPickedRoom = rooms.find((r) => r._id === pickedRoomIds[0]);
    const hId =
      firstPickedRoom?.hostel?._id ||
      firstPickedRoom?.hostel ||
      hostelQueryParam ||
      activeHostel?._id;
    if (!hId) {
      Alert.alert('Select Property', 'Choose a specific property first.');
      return;
    }
    if (!guestName.trim() || guestPhone.replace(/\D/g, '').length < 10 || pickedRoomIds.length === 0) {
      Alert.alert('Missing Details', 'Enter Guest Name, 10-digit Phone, and select Room(s).');
      return;
    }

    const n = Math.max(1, Number(nights) || 1);
    const offset = Math.max(0, Number(daysFromNow) || 0);
    const checkIn = addDays(startOfDay(new Date()), offset);
    checkIn.setHours(12, 0, 0, 0);
    const checkOut = addDays(checkIn, n);
    checkOut.setHours(11, 0, 0, 0);

    setBusy(true);
    try {
      const payload = {
        hostel: hId,
        room: pickedRoomIds[0],
        rooms: pickedRoomIds,
        guestName: guestName.trim(),
        guestPhone: guestPhone.replace(/\D/g, '').slice(-10),
        guestCity: guestCity.trim(),
        checkInDate: checkIn.toISOString(),
        checkOutDate: checkOut.toISOString(),
        mealPlan,
        ratePerNight: Number(ratePerNight) > 0 ? Number(ratePerNight) : undefined,
        discount: Math.max(0, Number(discountAmt) || 0),
        gstType,
        gstRate: gstType === 'none' ? 0 : Number(gstRate) || 12,
        advancePaid: Math.max(0, Number(advancePaid) || 0),
        paymentMethod,
        status,
        specialRequests: specialRequests.trim(),
      };

      if (editingId) {
        await api.put(`/api/reservations/${editingId}`, payload);
      } else {
        await api.post('/api/reservations', payload);
      }

      clearMemoryCache('resv:');
      clearMemoryCache('arrivals:');
      clearMemoryCache('cal:');
      hapticTap('success');
      setFormModal(false);
      await loadAll(true);
      Alert.alert('Saved', editingId ? 'Reservation updated!' : 'Reservation created & voucher sent!');
    } catch (err) {
      Alert.alert('Booking Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (resvId, nextStatus) => {
    setBusy(true);
    try {
      await api.put(`/api/reservations/${resvId}/status`, { status: nextStatus });
      hapticTap('success');
      setSelectedResv(null);
      await loadAll();
    } catch (err) {
      Alert.alert('Update Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteReservation = (rv) => {
    Alert.alert('Delete Reservation?', `Delete ${rv.reservationNumber} (${rv.guestName})?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/api/reservations/${rv._id}`);
            setSelectedResv(null);
            await loadAll();
          } catch (err) {
            Alert.alert('Error', err?.response?.data?.message || err.message);
          }
        },
      },
    ]);
  };

  const handleAddAdvance = async () => {
    const amt = Number(advInput) || 0;
    if (!selectedResv || amt <= 0) {
      Alert.alert('Invalid Amount', 'Enter an advance amount greater than zero.');
      return;
    }
    setBusy(true);
    try {
      await api.post(`/api/reservations/${selectedResv._id}/advance`, {
        amount: amt,
        paymentMethod: 'UPI',
      });
      hapticTap('success');
      setAdvInput('');
      setSelectedResv(null);
      await loadAll();
      Alert.alert('Advance Recorded', `Added ${fmtINR(amt)} advance.`);
    } catch (err) {
      Alert.alert('Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const shareWhatsAppVoucher = (r) => {
    const digits = String(r.guestPhone || '').replace(/\D/g, '');
    if (!digits) return;
    const phone = digits.length === 10 ? `91${digits}` : digits;
    const hotelName = r.hostel?.name || activeHostel?.name || 'Our Hotel';
    const rms =
      Array.isArray(r.rooms) && r.rooms.length > 0
        ? r.rooms.map((rm) => rm?.roomNumber).filter(Boolean).join(', ')
        : r.room?.roomNumber || 'Assigned on Arrival';
    const due = Math.max(0, (Number(r.totalAmount) || 0) - (Number(r.advancePaid) || 0));
    const lines = [
      `🏨 *${hotelName.toUpperCase()}*`,
      r.status === 'Confirmed' ? '✅ *BOOKING CONFIRMED*' : `📋 *BOOKING: ${r.status}*`,
      `────────────────────`,
      `🔖 *Ref:* ${r.reservationNumber}`,
      `👤 *Guest:* ${r.guestName}`,
      `🛏️ *Room:* Rm ${rms} (${r.nights || 1}N • ${r.mealPlan || 'EP'})`,
      `📅 *Check-In:* ${fmtDate(r.checkInDate, true)}`,
      `📅 *Check-Out:* ${fmtDate(r.checkOutDate, true)}`,
      `💰 *Total:* ${fmtINR(r.totalAmount)}  |  *Paid:* ${fmtINR(r.advancePaid)}  |  *Due:* ${fmtINR(due)}`,
      `────────────────────`,
      `Please carry original Govt. Photo ID at check-in. 🙏`,
    ].join('\n');
    Linking.openURL(`https://wa.me/${phone}?text=${encodeURIComponent(lines)}`);
  };

  const today = startOfDay(new Date());
  const filteredReservations = reservations.filter((r) => {
    if (statusFilter === 'today') {
      if (!['Confirmed', 'Tentative'].includes(r.status) || !isSameDay(new Date(r.checkInDate), today)) {
        return false;
      }
    } else if (statusFilter !== 'all' && r.status !== statusFilter) {
      return false;
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        String(r.guestName || '').toLowerCase().includes(q) ||
        String(r.guestPhone || '').toLowerCase().includes(q) ||
        String(r.reservationNumber || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const days = Array.from({ length: 14 }, (_, i) => addDays(startOfDay(new Date()), i));

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Bookings & Calendar"
        subtitle={`${filteredReservations.length} shown • ${reservations.length} total`}
        propertyBadge={selectedPropertyId === 'ALL' && hostels.length > 1 ? `All (${hostels.length})` : activeHostel?.name}
        onPropertyPress={isAdmin && hostels.length > 1 ? () => setPropModal(true) : undefined}
        rightAction={
          <TouchableOpacity onPress={() => openCreateModal(null, 0)} style={styles.hdrBtn}>
            <Ionicons name="add" size={16} color="#FFF" />
            <Text style={styles.hdrBtnTxt}>Book</Text>
          </TouchableOpacity>
        }
      />

      <View style={styles.modeBarWrap}>
        <View style={styles.modeBar}>
          <TouchableOpacity
            onPress={() => setViewMode('list')}
            style={[styles.modeBtn, viewMode === 'list' && styles.modeBtnActive]}
          >
            <Text style={[styles.modeTxt, viewMode === 'list' && styles.modeTxtActive]}>
              Reservations
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setViewMode('calendar')}
            style={[styles.modeBtn, viewMode === 'calendar' && styles.modeBtnActive]}
          >
            <Text style={[styles.modeTxt, viewMode === 'calendar' && styles.modeTxtActive]}>
              14-Day Tape Chart
            </Text>
          </TouchableOpacity>
        </View>

        {viewMode === 'list' && (
          <>
            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={16} color={COLORS.muted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search guest, phone, booking ref..."
                placeholderTextColor={COLORS.mutedLight}
                style={styles.searchInput}
              />
              {!!search && (
                <TouchableOpacity onPress={() => setSearch('')}>
                  <Ionicons name="close-circle" size={16} color={COLORS.mutedLight} />
                </TouchableOpacity>
              )}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
              {[
                { id: 'all', label: 'All' },
                { id: 'today', label: 'Arriving Today' },
                { id: 'Confirmed', label: 'Confirmed' },
                { id: 'Tentative', label: 'Tentative' },
                { id: 'Checked-In', label: 'Checked-In' },
                { id: 'Cancelled', label: 'Cancelled' },
              ].map((t) => (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => setStatusFilter(t.id)}
                  style={[styles.chip, statusFilter === t.id && styles.chipActive]}
                >
                  <Text style={[styles.chipTxt, statusFilter === t.id && { color: '#FFF' }]}>{t.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </>
        )}
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {viewMode === 'list' ? (
          filteredReservations.length === 0 ? (
            <EmptyState
              icon="calendar-outline"
              title="No matching bookings"
              subtitle="Tap + Book above to create a room reservation."
            />
          ) : (
            filteredReservations.map((r) => {
              const rms =
                Array.isArray(r.rooms) && r.rooms.length > 0
                  ? r.rooms.map((rm) => rm?.roomNumber).filter(Boolean).join(', ')
                  : r.room?.roomNumber || 'TBA';
              const tone =
                r.status === 'Confirmed'
                  ? 'emerald'
                  : r.status === 'Tentative'
                  ? 'amber'
                  : r.status === 'Checked-In'
                  ? 'blue'
                  : 'rose';
              const bal = Math.max(0, (Number(r.totalAmount) || 0) - (Number(r.advancePaid) || 0));

              return (
                <TouchableOpacity
                  key={r._id}
                  onPress={() => {
                    hapticTap();
                    setSelectedResv(r);
                  }}
                  activeOpacity={0.85}
                  style={[styles.card, SHADOWS.card]}
                >
                  <View style={styles.cardTop}>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                      <StatusPill label={r.reservationNumber || 'RES'} tone="slate" />
                      <StatusPill label={r.status} tone={tone} />
                      <StatusPill label={`Rm ${rms}`} tone="indigo" />
                    </View>
                    <Text style={styles.cardAmt}>{fmtINR(r.totalAmount)}</Text>
                  </View>

                  <Text style={styles.guestName}>{r.guestName}</Text>
                  <Text style={styles.cardMeta}>
                    {r.guestPhone} • {r.nights || 1}N ({r.mealPlan || 'EP'}) • {r.bookingSource || 'Direct'}
                  </Text>
                  <Text style={styles.cardMeta}>
                    {fmtDate(r.checkInDate)} → {fmtDate(r.checkOutDate)} • Adv: {fmtINR(r.advancePaid)} • Due: {fmtINR(bal)}
                  </Text>
                </TouchableOpacity>
              );
            })
          )
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View>
              <View style={styles.calRow}>
                <View style={styles.calRoomCell}>
                  <Text style={styles.calHeadTxt}>Room</Text>
                </View>
                {days.map((d) => (
                  <View key={d.toISOString()} style={styles.calDayHead}>
                    <Text style={styles.calDayTop}>{format(d, 'EEE')}</Text>
                    <Text style={styles.calDayNum}>{format(d, 'dd MMM')}</Text>
                  </View>
                ))}
              </View>

              {(calData.rooms || rooms).map((rm) => (
                <View key={rm._id} style={styles.calRow}>
                  <View style={styles.calRoomCell}>
                    <Text style={styles.calRmNum}>{rm.roomNumber}</Text>
                    <Text style={styles.calRmType} numberOfLines={1}>{rm.roomType}</Text>
                  </View>
                  {days.map((day, dayIdx) => {
                    const dayMid = new Date(day);
                    dayMid.setHours(18, 0, 0, 0);
                    const hitStay = (calData.stays || []).find((st) => {
                      const stRm = st.room?._id || st.room;
                      if (String(stRm) !== String(rm._id)) return false;
                      const isOpenToday =
                        dayIdx === 0 && ['Active', 'Checkout Due', 'Overdue'].includes(st.status);
                      if (isOpenToday && new Date(st.checkInDate) <= dayMid) return true;
                      return (
                        new Date(st.checkInDate) <= dayMid &&
                        new Date(st.expectedCheckOutDate) > day
                      );
                    });
                    const hitRes = !hitStay
                      ? (calData.reservations || []).find((rv) => {
                          const rIds = [
                            rv.room?._id || rv.room,
                            ...(Array.isArray(rv.rooms) ? rv.rooms.map((x) => x._id || x) : []),
                          ].map(String);
                          return (
                            rIds.includes(String(rm._id)) &&
                            new Date(rv.checkInDate) <= dayMid &&
                            new Date(rv.checkOutDate) > day
                          );
                        })
                      : null;

                    return (
                      <TouchableOpacity
                        key={day.toISOString()}
                        onPress={() => {
                          if (hitStay) navigation.navigate('StayDetail', { stayId: hitStay._id });
                          else if (hitRes) setSelectedResv(hitRes);
                          else if (dayIdx === 0) navigation.navigate('CheckIn', { preselectedRoom: rm });
                          else openCreateModal(rm, dayIdx);
                        }}
                        style={[
                          styles.calCell,
                          hitStay
                            ? styles.calCellStay
                            : hitRes
                            ? styles.calCellRes
                            : styles.calCellFree,
                        ]}
                      >
                        <Text
                          style={[
                            styles.calCellTxt,
                            (hitStay || hitRes) && { color: '#FFF', fontWeight: '800' },
                          ]}
                          numberOfLines={1}
                        >
                          {hitStay
                            ? hitStay.guest?.fullName?.split(' ')[0] || 'Stay'
                            : hitRes
                            ? hitRes.guestName?.split(' ')[0] || 'Booked'
                            : '+ Book'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </ScrollView>

      {/* Selected Reservation Action Sheet */}
      <Modal
        visible={Boolean(selectedResv)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedResv(null)}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          {selectedResv && (
            <ScrollView style={styles.modalSheet} contentContainerStyle={{ paddingBottom: 34 }}>
              <View style={styles.modalHead}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>{selectedResv.guestName}</Text>
                  <Text style={{ fontSize: 12, color: COLORS.muted, marginTop: 2 }}>
                    {selectedResv.reservationNumber} • {selectedResv.nights || 1}N ({selectedResv.mealPlan || 'EP'})
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  {!!selectedResv.guestPhone && (
                    <>
                      <TouchableOpacity
                        onPress={() => shareWhatsAppVoucher(selectedResv)}
                        style={{ padding: 7, borderRadius: 10, backgroundColor: COLORS.emeraldBg }}
                      >
                        <Ionicons name="logo-whatsapp" size={18} color={COLORS.emerald} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => Linking.openURL(`tel:${selectedResv.guestPhone}`)}
                        style={{ padding: 7, borderRadius: 10, backgroundColor: COLORS.surfaceAlt }}
                      >
                        <Ionicons name="call-outline" size={18} color={COLORS.ink} />
                      </TouchableOpacity>
                    </>
                  )}
                  <TouchableOpacity onPress={() => setSelectedResv(null)}>
                    <Ionicons name="close" size={22} color={COLORS.ink} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.sheetInfo}>
                <Text style={{ fontSize: 12, color: COLORS.inkSecondary, fontWeight: '700' }}>
                  {fmtDate(selectedResv.checkInDate, true)} → {fmtDate(selectedResv.checkOutDate, true)}
                </Text>
                <Text style={{ fontSize: 13.5, fontWeight: '900', color: COLORS.ink }}>
                  Total: {fmtINR(selectedResv.totalAmount)}  |  Paid: {fmtINR(selectedResv.advancePaid)}  |  Due: {fmtINR(Math.max(0, (Number(selectedResv.totalAmount) || 0) - (Number(selectedResv.advancePaid) || 0)))}
                </Text>
                {!!selectedResv.specialRequests && (
                  <Text style={{ fontSize: 11.5, color: COLORS.muted }}>Note: {selectedResv.specialRequests}</Text>
                )}
              </View>

              {['Confirmed', 'Tentative'].includes(selectedResv.status) && (
                <>
                  <PrimaryButton
                    title="Convert to Walk-In Check-In"
                    icon="log-in-outline"
                    variant="emerald"
                    onPress={() => {
                      const rv = selectedResv;
                      setSelectedResv(null);
                      navigation.navigate('CheckIn', { reservation: rv });
                    }}
                    style={{ marginBottom: 9 }}
                  />
                  <PrimaryButton
                    title="Edit Dates / Rooms / Advance"
                    icon="create-outline"
                    variant="outline"
                    onPress={() => openEditModal(selectedResv)}
                    style={{ marginBottom: 9 }}
                  />
                </>
              )}

              {['Confirmed', 'Tentative'].includes(selectedResv.status) &&
                (Number(selectedResv.totalAmount) || 0) > (Number(selectedResv.advancePaid) || 0) && (
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end', marginBottom: 10 }}>
                    <InputField
                      label="Record Advance (₹)"
                      value={advInput}
                      onChangeText={setAdvInput}
                      keyboardType="numeric"
                      placeholder="Amount"
                      style={{ flex: 1, marginBottom: 0 }}
                    />
                    <PrimaryButton
                      title="Add"
                      variant="indigo"
                      loading={busy}
                      onPress={handleAddAdvance}
                      style={{ height: 46 }}
                    />
                  </View>
                )}

              {selectedResv.status === 'Tentative' && (
                <PrimaryButton
                  title="Mark Confirmed (Sends Voucher)"
                  icon="checkmark-circle-outline"
                  variant="indigo"
                  loading={busy}
                  onPress={() => handleStatusChange(selectedResv._id, 'Confirmed')}
                  style={{ marginBottom: 9 }}
                />
              )}

              {['Confirmed', 'Tentative'].includes(selectedResv.status) && (
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 9 }}>
                  <PrimaryButton
                    title="No-Show"
                    variant="outline"
                    loading={busy}
                    onPress={() => handleStatusChange(selectedResv._id, 'No-Show')}
                    style={{ flex: 1 }}
                  />
                  <PrimaryButton
                    title="Cancel Booking"
                    variant="rose"
                    loading={busy}
                    onPress={() => handleStatusChange(selectedResv._id, 'Cancelled')}
                    style={{ flex: 1 }}
                  />
                </View>
              )}

              <PrimaryButton
                title="Delete Reservation"
                icon="trash-outline"
                variant="outline"
                onPress={() => handleDeleteReservation(selectedResv)}
              />
            </ScrollView>
          )}
        </KeyboardAvoidingView>
      </Modal>

      {/* Create / Edit Reservation Modal */}
      <Modal
        visible={formModal}
        transparent
        animationType="slide"
        onRequestClose={() => setFormModal(false)}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <ScrollView style={styles.modalSheet} contentContainerStyle={{ paddingBottom: 34 }} keyboardShouldPersistTaps="handled">
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>{editingId ? 'Edit Reservation' : 'Create Reservation'}</Text>
              <TouchableOpacity onPress={() => setFormModal(false)}>
                <Ionicons name="close" size={22} color={COLORS.ink} />
              </TouchableOpacity>
            </View>

            <InputField label="Guest Name *" value={guestName} onChangeText={setGuestName} placeholder="Full Name" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Mobile *" value={guestPhone} onChangeText={setGuestPhone} keyboardType="phone-pad" placeholder="10-digit" style={{ flex: 1 }} />
              <InputField label="City" value={guestCity} onChangeText={setGuestCity} placeholder="City" style={{ flex: 1 }} />
            </View>

            <Text style={styles.miniLbl}>Pick Room(s) ({pickedRoomIds.length} selected)</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {rooms.map((rm) => {
                const active = pickedRoomIds.includes(rm._id);
                return (
                  <TouchableOpacity
                    key={rm._id}
                    onPress={() =>
                      setPickedRoomIds((prev) =>
                        prev.includes(rm._id) ? prev.filter((x) => x !== rm._id) : [...prev, rm._id]
                      )
                    }
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipTxt, active && { color: '#FFF' }]}>
                      Rm {rm.roomNumber} ({fmtINR(rm.price24h)})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Days From Today" value={daysFromNow} onChangeText={setDaysFromNow} keyboardType="numeric" style={{ flex: 1 }} />
              <InputField label="Nights" value={nights} onChangeText={setNights} keyboardType="numeric" style={{ flex: 1 }} />
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Rate / Room / Night (Opt)" value={ratePerNight} onChangeText={setRatePerNight} keyboardType="numeric" placeholder="Default" style={{ flex: 1 }} />
              <InputField label="Discount (₹)" value={discountAmt} onChangeText={setDiscountAmt} keyboardType="numeric" style={{ flex: 1 }} />
            </View>

            <Text style={styles.miniLbl}>GST & Meal Plan</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 10 }}>
              {GST_MODES.map((g) => (
                <TouchableOpacity key={g.id} onPress={() => setGstType(g.id)} style={[styles.chip, gstType === g.id && styles.chipActive]}>
                  <Text style={[styles.chipTxt, gstType === g.id && { color: '#FFF' }]}>{g.label}</Text>
                </TouchableOpacity>
              ))}
              {MEAL_PLANS.map((mp) => (
                <TouchableOpacity key={mp} onPress={() => setMealPlan(mp)} style={[styles.chip, mealPlan === mp && { backgroundColor: COLORS.accent }]}>
                  <Text style={[styles.chipTxt, mealPlan === mp && { color: '#FFF' }]}>{mp}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {gstType !== 'none' && (
              <InputField label="GST Rate (%)" value={gstRate} onChangeText={setGstRate} keyboardType="numeric" />
            )}

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Advance Paid (₹)" value={advancePaid} onChangeText={setAdvancePaid} keyboardType="numeric" style={{ flex: 1 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.miniLbl}>Status</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {['Confirmed', 'Tentative'].map((st) => (
                    <TouchableOpacity key={st} onPress={() => setStatus(st)} style={[styles.chip, status === st && { backgroundColor: COLORS.emerald }]}>
                      <Text style={[styles.chipTxt, status === st && { color: '#FFF' }]}>{st}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </View>

            <InputField label="Special Requests" value={specialRequests} onChangeText={setSpecialRequests} placeholder="Airport pickup, early checkin..." />

            <View style={styles.previewBox}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.muted }}>Estimated Total Booking Value</Text>
              <Text style={{ fontSize: 20, fontWeight: '900', color: COLORS.ink }}>{fmtINR(previewTotal)}</Text>
            </View>

            <PrimaryButton
              title={editingId ? 'Update Reservation' : 'Save Reservation'}
              variant="indigo"
              loading={busy}
              onPress={handleSaveReservation}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      <PropertyPickerModal
        visible={propModal}
        onClose={() => setPropModal(false)}
        hostels={hostels}
        selectedId={selectedPropertyId}
        allowAll
        onSelect={(id) => {
          selectProperty(id);
          setPropModal(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hdrBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.primary, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 99 },
  hdrBtnTxt: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  modeBarWrap: { backgroundColor: COLORS.surface, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border, gap: 9 },
  modeBar: { flexDirection: 'row', backgroundColor: COLORS.surfaceAlt, borderRadius: 12, padding: 4 },
  modeBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  modeBtnActive: { backgroundColor: COLORS.primary },
  modeTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.muted },
  modeTxtActive: { color: '#FFF' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: COLORS.surfaceAlt, borderRadius: 11, paddingHorizontal: 12, height: 38 },
  searchInput: { flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.ink },
  card: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: COLORS.border, marginBottom: 10 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  cardAmt: { fontSize: 15, fontWeight: '900', color: COLORS.ink },
  guestName: { fontSize: 15, fontWeight: '800', color: COLORS.ink },
  cardMeta: { fontSize: 11.5, color: COLORS.muted, marginTop: 2 },
  calRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  calRoomCell: { width: 96, padding: 8, backgroundColor: COLORS.surface, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, marginRight: 6 },
  calHeadTxt: { fontSize: 11, fontWeight: '800', color: COLORS.ink },
  calRmNum: { fontSize: 13.5, fontWeight: '900', color: COLORS.ink },
  calRmType: { fontSize: 10, color: COLORS.muted },
  calDayHead: { width: 78, alignItems: 'center', paddingVertical: 6, backgroundColor: COLORS.surfaceAlt, borderRadius: 10, marginRight: 6 },
  calDayTop: { fontSize: 10, fontWeight: '800', color: COLORS.muted },
  calDayNum: { fontSize: 11.5, fontWeight: '800', color: COLORS.ink },
  calCell: { width: 78, height: 46, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, marginRight: 6, borderWidth: 1 },
  calCellFree: { backgroundColor: COLORS.emeraldBg, borderColor: COLORS.emeraldBorder },
  calCellStay: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  calCellRes: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  calCellTxt: { fontSize: 11, fontWeight: '700', color: COLORS.emerald },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.52)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '88%' },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 17, fontWeight: '900', color: COLORS.ink },
  sheetInfo: { backgroundColor: COLORS.surfaceAlt, borderRadius: 12, padding: 12, marginBottom: 12, gap: 4 },
  miniLbl: { fontSize: 11, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase', marginBottom: 6 },
  chip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 99, backgroundColor: COLORS.surfaceAlt },
  chipActive: { backgroundColor: COLORS.primary },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.ink },
  previewBox: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: COLORS.surfaceAlt, borderRadius: 12, padding: 12, marginBottom: 14 },
});
