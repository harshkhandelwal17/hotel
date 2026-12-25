import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Modal,
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format, addDays, subDays } from 'date-fns';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { api } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, fmtINR, fmtDate, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, PrimaryButton, InputField, EmptyState } from '../../components/UI';

// ---------------------------------------------------------------------------
// 1. DAILY CASH REGISTER (ROZNAMCHA)
// ---------------------------------------------------------------------------
export function DailyRegisterScreen() {
  const navigation = useNavigation();
  const { activeHostel, hostelQueryParam } = useAuth();
  const [dateObj, setDateObj] = useState(new Date());
  const [register, setRegister] = useState(null);
  const [summary, setSummary] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const [entryModal, setEntryModal] = useState(false);
  const [openModal, setOpenModal] = useState(false);
  const [openingInput, setOpeningInput] = useState('');

  const [type, setType] = useState('expense'); // income | expense
  const [desc, setDesc] = useState('');
  const [amt, setAmt] = useState('');
  const [roomNo, setRoomNo] = useState('');
  const [payMode, setPayMode] = useState('Cash');
  const [busy, setBusy] = useState(false);

  const dateStr = format(dateObj, 'yyyy-MM-dd');

  const loadRegister = useCallback(async () => {
    const hId = hostelQueryParam || activeHostel?._id;
    if (!hId) return;
    try {
      const res = await api.get(`/api/daily-register?hostel=${hId}&date=${dateStr}`);
      setRegister(res.data?.data || null);
      setSummary(res.data?.summary || null);
    } catch (_) {}
  }, [hostelQueryParam, activeHostel, dateStr]);

  useFocusEffect(
    useCallback(() => {
      loadRegister();
    }, [loadRegister])
  );

  const handleSync = async () => {
    const hId = hostelQueryParam || activeHostel?._id;
    if (!hId) return;
    setBusy(true);
    try {
      await api.post('/api/daily-register/sync', { hostel: hId, date: dateStr });
      hapticTap('success');
      await loadRegister();
      Alert.alert('Synced', 'Cash, UPI & POS transactions synced for ' + dateStr);
    } catch (err) {
      Alert.alert('Sync Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOpening = async () => {
    const hId = hostelQueryParam || activeHostel?._id;
    setBusy(true);
    try {
      await api.put('/api/daily-register/opening-balance', {
        hostel: hId,
        date: dateStr,
        openingBalance: Number(openingInput) || 0,
      });
      hapticTap('success');
      setOpenModal(false);
      await loadRegister();
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAddEntry = async () => {
    const hId = hostelQueryParam || activeHostel?._id;
    const nAmt = Number(amt) || 0;
    if (!hId || !desc.trim() || nAmt <= 0) {
      Alert.alert('Required', 'Enter description and valid amount.');
      return;
    }
    setBusy(true);
    try {
      const payload =
        type === 'expense'
          ? {
              hostel: hId,
              date: dateStr,
              roomNo: roomNo.trim(),
              expenseTitle: desc.trim(),
              expenseAmount: nAmt,
              paymentMode: payMode,
            }
          : {
              hostel: hId,
              date: dateStr,
              roomNo: roomNo.trim(),
              guestName: desc.trim(),
              cashAmount: payMode === 'Cash' ? nAmt : 0,
              onlineAmount: payMode === 'Online' ? nAmt : 0,
              cardAmount: payMode === 'Card' ? nAmt : 0,
              paymentMode: payMode,
            };

      await api.post('/api/daily-register/entry', payload);
      hapticTap('success');
      setDesc('');
      setAmt('');
      setRoomNo('');
      setEntryModal(false);
      await loadRegister();
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEntry = (entryId) => {
    const hId = hostelQueryParam || activeHostel?._id;
    Alert.alert('Delete Entry?', 'Remove this register row?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/api/daily-register/entry/${entryId}?hostel=${hId}&date=${dateStr}`);
            await loadRegister();
          } catch (err) {
            Alert.alert('Error', err?.response?.data?.message || err.message);
          }
        },
      },
    ]);
  };

  const entries = Array.isArray(register?.entries) ? register.entries : [];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Daily Cash Register"
        subtitle={format(dateObj, 'dd MMM yyyy')}
        onBack={() => navigation.goBack()}
        rightAction={
          <TouchableOpacity onPress={handleSync} disabled={busy} style={styles.hdrPill}>
            <Ionicons name="sync-outline" size={14} color="#FFF" />
            <Text style={styles.hdrPillTxt}>Sync</Text>
          </TouchableOpacity>
        }
      />

      <View style={styles.dateBar}>
        <TouchableOpacity onPress={() => setDateObj((d) => subDays(d, 1))} style={styles.dateStep}>
          <Ionicons name="chevron-back" size={18} color={COLORS.ink} />
        </TouchableOpacity>
        <Text style={{ fontSize: 13.5, fontWeight: '900', color: COLORS.ink }}>
          {format(dateObj, 'EEE, dd MMM yyyy')}
        </Text>
        <TouchableOpacity onPress={() => setDateObj((d) => addDays(d, 1))} style={styles.dateStep}>
          <Ionicons name="chevron-forward" size={18} color={COLORS.ink} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadRegister();
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={[styles.summaryCard, SHADOWS.card]}>
          <View style={styles.row}>
            <TouchableOpacity
              onPress={() => {
                setOpeningInput(String(summary?.openingBalance ?? register?.openingBalance ?? 0));
                setOpenModal(true);
              }}
              style={{ flex: 1 }}
            >
              <Text style={styles.lbl}>Opening Cash ✎</Text>
              <Text style={styles.val}>{fmtINR(summary?.openingBalance ?? register?.openingBalance)}</Text>
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={styles.lbl}>Closing Cash</Text>
              <Text style={[styles.val, { color: COLORS.emerald }]}>{fmtINR(summary?.closingCash ?? 0)}</Text>
            </View>
          </View>
          <View style={[styles.row, { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.surfaceAlt }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.lbl}>Total Income</Text>
              <Text style={[styles.val, { fontSize: 15, color: COLORS.accent }]}>{fmtINR(summary?.totalIncome ?? 0)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.lbl}>Expenses</Text>
              <Text style={[styles.val, { fontSize: 15, color: COLORS.rose }]}>{fmtINR(summary?.totalExpense ?? 0)}</Text>
            </View>
          </View>
        </View>

        <PrimaryButton
          title="Add Manual Entry / Expense"
          icon="add-circle-outline"
          variant="indigo"
          onPress={() => setEntryModal(true)}
          style={{ marginVertical: 14 }}
        />

        {entries.length === 0 ? (
          <EmptyState icon="book-outline" title="No entries for this date" subtitle="Tap Sync or Add Entry." />
        ) : (
          entries.map((e, i) => {
            const expAmt = Number(e.expenseAmount) || 0;
            const incAmt =
              (Number(e.cashAmount) || 0) +
              (Number(e.cardAmount) || 0) +
              (Number(e.onlineAmount) || 0) +
              (Number(e.foodCashAmount) || 0);
            const isExp = expAmt > 0 && incAmt === 0;
            const displayAmt = isExp ? expAmt : incAmt;

            return (
              <View key={e._id || i} style={[styles.itemCard, SHADOWS.card]}>
                <View style={{ flex: 1 }}>
                  <StatusPill label={isExp ? 'Expense' : 'Income'} tone={isExp ? 'rose' : 'emerald'} />
                  <Text style={styles.itemTitle}>{e.expenseTitle || e.guestName || 'Register Entry'}</Text>
                  <Text style={styles.itemSub}>
                    {e.roomNo ? `Rm ${e.roomNo} • ` : ''}
                    {e.paymentMode || 'Cash'}
                  </Text>
                </View>
                <Text style={[styles.itemAmt, { color: isExp ? COLORS.rose : COLORS.emerald }]}>
                  {isExp ? '-' : '+'}
                  {fmtINR(displayAmt)}
                </Text>
                {e._id && (
                  <TouchableOpacity onPress={() => handleDeleteEntry(e._id)} style={{ padding: 6 }}>
                    <Ionicons name="trash-outline" size={16} color={COLORS.muted} />
                  </TouchableOpacity>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={openModal} transparent animationType="slide" onRequestClose={() => setOpenModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Update Opening Cash ({dateStr})</Text>
            <InputField label="Opening Balance (₹)" value={openingInput} onChangeText={setOpeningInput} keyboardType="numeric" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="outline" onPress={() => setOpenModal(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Save" loading={busy} onPress={handleSaveOpening} style={{ flex: 1 }} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={entryModal} transparent animationType="slide" onRequestClose={() => setEntryModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Add Register Entry</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              {['expense', 'income'].map((t) => (
                <TouchableOpacity key={t} onPress={() => setType(t)} style={[styles.chip, type === t && styles.chipActive]}>
                  <Text style={[styles.chipTxt, type === t && { color: '#FFF' }]}>
                    {t === 'expense' ? 'Expense' : 'Income'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <InputField label="Description *" value={desc} onChangeText={setDesc} placeholder="e.g. Milk, Tea, Diesel" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Amount (₹) *" value={amt} onChangeText={setAmt} keyboardType="numeric" style={{ flex: 1 }} />
              <InputField label="Room # (Opt)" value={roomNo} onChangeText={setRoomNo} style={{ flex: 1 }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              {['Cash', 'Online', 'Card'].map((pm) => (
                <TouchableOpacity key={pm} onPress={() => setPayMode(pm)} style={[styles.chip, payMode === pm && styles.chipActive]}>
                  <Text style={[styles.chipTxt, payMode === pm && { color: '#FFF' }]}>{pm}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="outline" onPress={() => setEntryModal(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Save" loading={busy} onPress={handleAddEntry} style={{ flex: 1 }} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

// ---------------------------------------------------------------------------
// 2. LAUNDRY MANAGEMENT
// ---------------------------------------------------------------------------
export function LaundryScreen() {
  const navigation = useNavigation();
  const { activeHostel, hostelQueryParam } = useAuth();
  const [orders, setOrders] = useState([]);
  const [summary, setSummary] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const [newModal, setNewModal] = useState(false);
  const [vendorName, setVendorName] = useState('');
  const [vendorPhone, setVendorPhone] = useState('');
  const [itemDesc, setItemDesc] = useState('Bedsheet (Double)');
  const [itemQty, setItemQty] = useState('10');
  const [itemRate, setItemRate] = useState('25');
  const [busy, setBusy] = useState(false);

  const loadOrders = useCallback(async () => {
    try {
      const q = hostelQueryParam ? `?hostel=${hostelQueryParam}` : '';
      const res = await api.get(`/api/laundry${q}`);
      setOrders(Array.isArray(res.data?.data) ? res.data.data : []);
      setSummary(res.data?.summary || null);
    } catch (_) {}
  }, [hostelQueryParam]);

  useFocusEffect(
    useCallback(() => {
      loadOrders();
    }, [loadOrders])
  );

  const handleDispatch = async () => {
    const hId = hostelQueryParam || activeHostel?._id;
    const qty = Math.max(1, Number(itemQty) || 1);
    const rate = Math.max(0, Number(itemRate) || 0);
    if (!hId || !vendorName.trim()) {
      Alert.alert('Required', 'Enter Vendor / Dhobi Name.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/laundry', {
        hostel: hId,
        vendorName: vendorName.trim(),
        vendorPhone: vendorPhone.trim(),
        items: [{ itemName: itemDesc.trim() || 'Linen', sentCount: qty, ratePerPiece: rate, totalCost: qty * rate }],
        totalAmount: qty * rate,
      });
      hapticTap('success');
      setNewModal(false);
      setVendorName('');
      setVendorPhone('');
      await loadOrders();
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleMarkReceived = async (order) => {
    try {
      const recvItems = Array.isArray(order.items)
        ? order.items.map((it) => ({ ...it, receivedCount: Number(it.sentCount) || 0, damagedOrMissingCount: 0 }))
        : [];
      await api.put(`/api/laundry/${order._id}/receive`, { receivedDate: new Date().toISOString(), items: recvItems });
      hapticTap('success');
      await loadOrders();
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || err.message);
    }
  };

  const handlePayVendor = (order) => {
    const due = Math.max(0, (Number(order.totalAmount) || 0) - (Number(order.paidAmount) || 0));
    if (due <= 0) return;
    Alert.alert('Pay Vendor Bill', `Record full payment of ${fmtINR(due)} to ${order.vendorName}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Pay Cash',
        onPress: async () => {
          try {
            await api.post(`/api/laundry/${order._id}/pay`, { amount: due, paymentMethod: 'Cash' });
            hapticTap('success');
            await loadOrders();
          } catch (err) {
            Alert.alert('Error', err?.response?.data?.message || err.message);
          }
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Laundry & Linen Tracking"
        subtitle={`With Dhobi: ${summary?.clothesAtLaundry ?? 0} pcs • Pending: ${fmtINR(summary?.totalPendingBills)}`}
        onBack={() => navigation.goBack()}
        rightAction={
          <TouchableOpacity onPress={() => setNewModal(true)} style={styles.hdrPill}>
            <Ionicons name="add" size={15} color="#FFF" />
            <Text style={styles.hdrPillTxt}>Dispatch</Text>
          </TouchableOpacity>
        }
      />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadOrders();
              setRefreshing(false);
            }}
          />
        }
      >
        {orders.length === 0 ? (
          <EmptyState icon="shirt-outline" title="No laundry orders" subtitle="Tap + Dispatch to send linen to vendor." />
        ) : (
          orders.map((o) => {
            const due = Math.max(0, (Number(o.totalAmount) || 0) - (Number(o.paidAmount) || 0));
            return (
              <View key={o._id} style={[styles.itemCard, SHADOWS.card]}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', gap: 6, marginBottom: 4 }}>
                    <StatusPill label={o.status || 'Sent'} tone={o.status === 'Received' || o.status === 'Completed' ? 'emerald' : 'amber'} />
                    {o.orderNumber && <StatusPill label={o.orderNumber} tone="indigo" />}
                  </View>
                  <Text style={styles.itemTitle}>{o.vendorName || 'Hotel Laundry'}</Text>
                  <Text style={styles.itemSub}>
                    {o.totalPiecesSent || 0} pcs • {fmtDate(o.sentDate || o.createdAt)} • Paid: {fmtINR(o.paidAmount)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  <Text style={styles.itemAmt}>{fmtINR(o.totalAmount)}</Text>
                  {o.status !== 'Received' && o.status !== 'Completed' && o.status !== 'Cancelled' && (
                    <TouchableOpacity onPress={() => handleMarkReceived(o)} style={styles.recvBtn}>
                      <Text style={styles.recvTxt}>Receive</Text>
                    </TouchableOpacity>
                  )}
                  {due > 0 && (
                    <TouchableOpacity onPress={() => handlePayVendor(o)} style={[styles.recvBtn, { backgroundColor: COLORS.accentSoft }]}>
                      <Text style={[styles.recvTxt, { color: COLORS.accent }]}>Pay {fmtINR(due)}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={newModal} transparent animationType="slide" onRequestClose={() => setNewModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Dispatch Linen to Laundry</Text>
            <InputField label="Vendor / Dhobi Name *" value={vendorName} onChangeText={setVendorName} placeholder="Ramesh Laundry" />
            <InputField label="Vendor Phone" value={vendorPhone} onChangeText={setVendorPhone} keyboardType="phone-pad" />
            <InputField label="Item Name" value={itemDesc} onChangeText={setItemDesc} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Pieces Sent" value={itemQty} onChangeText={setItemQty} keyboardType="numeric" style={{ flex: 1 }} />
              <InputField label="Rate / Piece (₹)" value={itemRate} onChangeText={setItemRate} keyboardType="numeric" style={{ flex: 1 }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="outline" onPress={() => setNewModal(false)} style={{ flex: 1 }} />
              <PrimaryButton title={`Dispatch (${fmtINR((Number(itemQty) || 0) * (Number(itemRate) || 0))})`} loading={busy} onPress={handleDispatch} style={{ flex: 1 }} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

// ---------------------------------------------------------------------------
// 3. BANQUET & EVENTS
// ---------------------------------------------------------------------------
export function BanquetScreen() {
  const navigation = useNavigation();
  const { hostelQueryParam } = useAuth();
  const [data, setData] = useState({ halls: [], bookings: [] });
  const [refreshing, setRefreshing] = useState(false);

  const [bookModal, setBookModal] = useState(false);
  const [hallId, setHallId] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [eventDate, setEventDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [slotType, setSlotType] = useState('Full Day');
  const [hallRent, setHallRent] = useState('25000');
  const [advAmt, setAdvAmt] = useState('5000');
  const [busy, setBusy] = useState(false);

  const loadBanquet = useCallback(async () => {
    try {
      const q = hostelQueryParam ? `?hostel=${hostelQueryParam}` : '';
      const res = await api.get(`/api/banquet${q}`);
      const halls = Array.isArray(res.data?.data?.halls) ? res.data.data.halls : [];
      setData({
        halls,
        bookings: Array.isArray(res.data?.data?.bookings) ? res.data.data.bookings : [],
      });
      if (!hallId && halls[0]?._id) setHallId(halls[0]._id);
    } catch (_) {}
  }, [hostelQueryParam]);

  useFocusEffect(
    useCallback(() => {
      loadBanquet();
    }, [loadBanquet])
  );

  const handleCreateEvent = async () => {
    if (!hallId || !eventTitle.trim() || !clientName.trim()) {
      Alert.alert('Required', 'Pick Hall, Event Title, and Client Name.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/banquet/bookings', {
        hall: hallId,
        eventTitle: eventTitle.trim(),
        clientName: clientName.trim(),
        clientPhone: clientPhone.trim(),
        eventDate: eventDate.trim(),
        slotType,
        hallRent: Number(hallRent) || 0,
        initialPayment: Number(advAmt) > 0 ? { amount: Number(advAmt), paymentMethod: 'UPI' } : undefined,
      });
      hapticTap('success');
      setBookModal(false);
      setEventTitle('');
      setClientName('');
      await loadBanquet();
    } catch (err) {
      Alert.alert('Booking Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = (b) => {
    const due = Math.max(0, (Number(b.grandTotal) || 0) - (Number(b.paidAmount) || 0));
    if (due <= 0) return;
    Alert.alert('Collect Banquet Balance', `Collect remaining ${fmtINR(due)} for "${b.eventTitle}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Collect UPI',
        onPress: async () => {
          try {
            await api.post(`/api/banquet/bookings/${b._id}/payments`, { amount: due, paymentMethod: 'UPI' });
            hapticTap('success');
            await loadBanquet();
          } catch (err) {
            Alert.alert('Error', err?.response?.data?.message || err.message);
          }
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Banquet Halls & Events"
        subtitle={`${data.halls.length} halls • ${data.bookings.length} events`}
        onBack={() => navigation.goBack()}
        rightAction={
          data.halls.length > 0 ? (
            <TouchableOpacity onPress={() => setBookModal(true)} style={styles.hdrPill}>
              <Ionicons name="add" size={15} color="#FFF" />
              <Text style={styles.hdrPillTxt}>Book Hall</Text>
            </TouchableOpacity>
          ) : undefined
        }
      />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadBanquet();
              setRefreshing(false);
            }}
          />
        }
      >
        {data.bookings.length === 0 ? (
          <EmptyState icon="sparkles-outline" title="No banquet events booked" subtitle="Tap + Book Hall to add an event." />
        ) : (
          data.bookings.map((b) => {
            const due = Math.max(0, (Number(b.grandTotal) || 0) - (Number(b.paidAmount) || 0));
            return (
              <View key={b._id} style={[styles.itemCard, SHADOWS.card]}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', gap: 6, marginBottom: 4 }}>
                    <StatusPill label={b.status || 'Confirmed'} tone="indigo" />
                    <StatusPill label={b.hall?.name || b.hallName || 'Hall'} tone="slate" />
                  </View>
                  <Text style={styles.itemTitle}>{b.eventTitle || b.clientName}</Text>
                  <Text style={styles.itemSub}>
                    {b.clientName} • {b.slotType || 'Full Day'} • {fmtDate(b.eventDate || b.startDateTime)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 5 }}>
                  <Text style={styles.itemAmt}>{fmtINR(b.grandTotal)}</Text>
                  <Text style={{ fontSize: 11, color: COLORS.emerald, fontWeight: '700' }}>Paid: {fmtINR(b.paidAmount)}</Text>
                  {due > 0 && b.status !== 'Cancelled' && (
                    <TouchableOpacity onPress={() => handleRecordPayment(b)} style={styles.recvBtn}>
                      <Text style={styles.recvTxt}>Pay {fmtINR(due)}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={bookModal} transparent animationType="slide" onRequestClose={() => setBookModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <ScrollView style={styles.modalSheet} contentContainerStyle={{ paddingBottom: 34 }}>
            <Text style={styles.modalTitle}>Book Banquet / Event Hall</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
              {data.halls.map((h) => (
                <TouchableOpacity key={h._id} onPress={() => setHallId(h._id)} style={[styles.chip, hallId === h._id && styles.chipActive]}>
                  <Text style={[styles.chipTxt, hallId === h._id && { color: '#FFF' }]}>{h.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <InputField label="Event Title *" value={eventTitle} onChangeText={setEventTitle} placeholder="e.g. Sharma Wedding Reception" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Client Name *" value={clientName} onChangeText={setClientName} style={{ flex: 1 }} />
              <InputField label="Phone" value={clientPhone} onChangeText={setClientPhone} keyboardType="phone-pad" style={{ flex: 1 }} />
            </View>
            <InputField label="Event Date (YYYY-MM-DD)" value={eventDate} onChangeText={setEventDate} />
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              {['Morning', 'Evening', 'Full Day'].map((sl) => (
                <TouchableOpacity key={sl} onPress={() => setSlotType(sl)} style={[styles.chip, slotType === sl && styles.chipActive]}>
                  <Text style={[styles.chipTxt, slotType === sl && { color: '#FFF' }]}>{sl}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Hall Rent (₹)" value={hallRent} onChangeText={setHallRent} keyboardType="numeric" style={{ flex: 1 }} />
              <InputField label="Advance (₹)" value={advAmt} onChangeText={setAdvAmt} keyboardType="numeric" style={{ flex: 1 }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="outline" onPress={() => setBookModal(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Confirm Event" variant="indigo" loading={busy} onPress={handleCreateEvent} style={{ flex: 1 }} />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  hdrPill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: COLORS.primary, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99 },
  hdrPillTxt: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  dateBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: COLORS.surface, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  dateStep: { padding: 6, borderRadius: 8, backgroundColor: COLORS.surfaceAlt },
  summaryCard: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: COLORS.border },
  row: { flexDirection: 'row', gap: 12 },
  lbl: { fontSize: 11, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  val: { fontSize: 20, fontWeight: '900', color: COLORS.ink, marginTop: 4 },
  itemCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface, borderRadius: 15, padding: 13, borderWidth: 1, borderColor: COLORS.border, marginBottom: 9 },
  itemTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.ink, marginTop: 5 },
  itemSub: { fontSize: 11.5, color: COLORS.muted, marginTop: 2 },
  itemAmt: { fontSize: 15, fontWeight: '900', color: COLORS.ink },
  recvBtn: { backgroundColor: COLORS.emeraldBg, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  recvTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.emerald },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.52)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '88%' },
  modalTitle: { fontSize: 17, fontWeight: '900', color: COLORS.ink, marginBottom: 14 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99, backgroundColor: COLORS.surfaceAlt, marginRight: 7 },
  chipActive: { backgroundColor: COLORS.primary },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.ink },
});
