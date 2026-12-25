import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Modal,
  Alert,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format, subDays, startOfMonth } from 'date-fns';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { api } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, fmtINR, fmtDate, hapticTap } from '../../theme/tokens';
import { ScreenHeader, KpiCard, StatusPill, PrimaryButton, InputField, EmptyState, PropertyPickerModal } from '../../components/UI';

export default function AdminReportsScreen() {
  const navigation = useNavigation();
  const { hostels, activeHostel, selectedPropertyId, hostelQueryParam, isAdmin, selectProperty } = useAuth();
  const [propModal, setPropModal] = useState(false);

  const [tab, setTab] = useState('overview'); // overview | occupancy | gst | expenses | brokers
  const [range, setRange] = useState('month'); // today | 7d | month | all
  const [dash, setDash] = useState(null);
  const [occData, setOccData] = useState(null);
  const [gstData, setGstData] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [brokers, setBrokers] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  const [expModal, setExpModal] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expAmt, setExpAmt] = useState('');
  const [expCat, setExpCat] = useState('Maintenance');
  const [expMethod, setExpMethod] = useState('Cash');
  const [busy, setBusy] = useState(false);

  const loadReports = useCallback(async () => {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const startStr =
      range === 'today'
        ? todayStr
        : range === '7d'
        ? format(subDays(new Date(), 6), 'yyyy-MM-dd')
        : range === 'month'
        ? format(startOfMonth(new Date()), 'yyyy-MM-dd')
        : '';
    const params = new URLSearchParams();
    if (hostelQueryParam) params.append('hostel', hostelQueryParam);
    const dq = params.toString() ? `?${params.toString()}` : '';
    if (startStr) {
      params.append('startDate', startStr);
      params.append('endDate', todayStr);
    }
    const q = params.toString() ? `?${params.toString()}` : '';
    try {
      const [dRes, oRes, gRes, eRes, bRes] = await Promise.all([
        api.get(`/api/reports/dashboard${dq}`),
        api.get(`/api/reports/occupancy${q}`).catch(() => null),
        api.get(`/api/reports/gst${q}`).catch(() => null),
        api.get(`/api/expenses${q}`).catch(() => null),
        api.get(`/api/stays/brokers/summary${dq}`).catch(() => null),
      ]);
      setDash(dRes?.data?.data || null);
      setOccData(oRes?.data?.data || null);
      setGstData(gRes?.data?.data || null);
      setExpenses(Array.isArray(eRes?.data?.data) ? eRes.data.data : []);
      const bData = bRes?.data?.data;
      setBrokers(Array.isArray(bData?.brokers) ? bData.brokers : Array.isArray(bData) ? bData : []);
    } catch (_) {}
  }, [hostelQueryParam, range]);

  useFocusEffect(
    useCallback(() => {
      loadReports();
    }, [loadReports])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadReports();
    setRefreshing(false);
  };

  const handleAddExpense = async () => {
    const hId = hostelQueryParam || activeHostel?._id;
    const amt = Number(expAmt) || 0;
    if (!hId || !expTitle.trim() || amt <= 0) {
      Alert.alert('Required', 'Enter expense title and valid amount.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/expenses', {
        hostel: hId,
        title: expTitle.trim(),
        category: expCat,
        amount: amt,
        paymentMethod: expMethod,
        expenseDate: new Date().toISOString(),
      });
      hapticTap('success');
      setExpModal(false);
      setExpTitle('');
      setExpAmt('');
      await loadReports();
    } catch (err) {
      Alert.alert('Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteExpense = (id) => {
    Alert.alert('Delete Expense?', 'Remove this expense record?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/api/expenses/${id}`);
            hapticTap('success');
            await loadReports();
          } catch (err) {
            Alert.alert('Error', err?.response?.data?.message || err.message);
          }
        },
      },
    ]);
  };

  const occRows = Array.isArray(occData?.days) ? occData.days : [];
  const occSummary = occData?.summary || {};
  const gstInvoices = Array.isArray(gstData?.records) ? gstData.records : [];
  const gstSummary = gstData?.summary || {};

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Financial Reports"
        subtitle={selectedPropertyId === 'ALL' && hostels.length > 1 ? `All (${hostels.length}) Properties` : activeHostel?.name || 'All Properties'}
        propertyBadge={selectedPropertyId === 'ALL' && hostels.length > 1 ? `All (${hostels.length})` : activeHostel?.name}
        onPropertyPress={isAdmin && hostels.length > 1 ? () => setPropModal(true) : undefined}
        onBack={() => navigation.goBack()}
        rightAction={
          <TouchableOpacity onPress={() => setExpModal(true)} style={styles.hdrBtn}>
            <Ionicons name="add" size={15} color="#FFF" />
            <Text style={styles.hdrBtnTxt}>Expense</Text>
          </TouchableOpacity>
        }
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabStrip}
        contentContainerStyle={{ paddingHorizontal: 14, alignItems: 'center', gap: 8 }}
      >
        {[
          { id: 'overview', label: 'Revenue & P&L' },
          { id: 'occupancy', label: 'Occupancy & ADR' },
          { id: 'gst', label: 'GST Tax Ledger' },
          { id: 'expenses', label: `Expenses (${expenses.length})` },
          { id: 'brokers', label: `Brokers (${brokers.length})` },
        ].map((t) => (
          <TouchableOpacity
            key={t.id}
            onPress={() => {
              hapticTap();
              setTab(t.id);
            }}
            style={[styles.tabPill, tab === t.id && styles.tabPillActive]}
          >
            <Text style={[styles.tabTxt, tab === t.id && { color: '#FFF' }]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {tab !== 'overview' && tab !== 'brokers' && (
          <View style={{ flexDirection: 'row', gap: 7, marginBottom: 12 }}>
            {[
              { id: 'today', label: 'Today' },
              { id: '7d', label: '7 Days' },
              { id: 'month', label: 'This Month' },
              { id: 'all', label: 'All Time' },
            ].map((rg) => (
              <TouchableOpacity
                key={rg.id}
                onPress={() => setRange(rg.id)}
                style={[styles.chip, range === rg.id && styles.chipActive]}
              >
                <Text style={[styles.chipTxt, range === rg.id && { color: '#FFF' }]}>{rg.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {tab === 'overview' && (
          <>
            <View style={styles.grid}>
              <KpiCard label="Today Total" value={fmtINR(dash?.todayTotalCollected)} hint={`Cash ${fmtINR(dash?.todayCashCollected)} • UPI ${fmtINR(dash?.todayUpiCollected)}`} icon="today-outline" tone="emerald" />
              <KpiCard label="Week Revenue" value={fmtINR(dash?.weekRevenue)} hint="Last 7 days" icon="trending-up-outline" tone="indigo" />
              <KpiCard label="Month Revenue" value={fmtINR(dash?.monthRevenue)} hint="Current month" icon="calendar-outline" tone="indigo" />
              <KpiCard label="Today Expenses" value={fmtINR(dash?.todayTotalExpense)} hint={`Net Drawer: ${fmtINR(dash?.todayNetCashInDrawer)}`} icon="trending-down-outline" tone="rose" />
            </View>

            <View style={[styles.boxCard, SHADOWS.card]}>
              <Text style={styles.boxTitle}>Room vs Restaurant Revenue Mix</Text>
              <View style={styles.mixRow}>
                <Text style={styles.mixLbl}>Rooms ({dash?.revenueMix?.roomPercent ?? 100}%)</Text>
                <Text style={styles.mixVal}>{fmtINR(dash?.roomRevenue?.month)}</Text>
              </View>
              {dash?.isRestaurantEnabled && (
                <View style={styles.mixRow}>
                  <Text style={styles.mixLbl}>Food POS ({dash?.revenueMix?.restaurantPercent ?? 0}%)</Text>
                  <Text style={styles.mixVal}>{fmtINR(dash?.restaurantRevenue?.month)}</Text>
                </View>
              )}
              <View style={styles.mixRow}>
                <Text style={styles.mixLbl}>Open Receivables (Guest Dues)</Text>
                <Text style={[styles.mixVal, { color: COLORS.rose }]}>{fmtINR(dash?.pendingPayments)}</Text>
              </View>
            </View>
          </>
        )}

        {tab === 'occupancy' && (
          <>
            <View style={styles.grid}>
              <KpiCard label="Period Occupancy" value={`${occSummary.avgOccupancyPct ?? 0}%`} hint={`${occSummary.totalRoomNightsSold ?? 0} room nights`} icon="bed-outline" tone="indigo" />
              <KpiCard label="Avg ADR / RevPAR" value={fmtINR(occSummary.avgAdr)} hint={`RevPAR: ${fmtINR(occSummary.avgRevpar)}`} icon="stats-chart-outline" tone="emerald" />
            </View>
            <View style={{ height: 12 }} />
            {occRows.slice(0, 30).map((row) => (
              <View key={row.date} style={[styles.listCard, SHADOWS.card]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.listTitle}>{row.displayDate || row.date}{row.dayOfWeek ? ` (${row.dayOfWeek})` : ''}</Text>
                  <Text style={styles.listSub}>
                    Occ: {row.occupiedRooms}/{row.totalRooms} ({row.occupancyPct ?? 0}%) • In: {row.checkIns} • Out: {row.checkOuts}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.listAmt}>{fmtINR(row.estimatedRoomRevenue)}</Text>
                  <Text style={styles.listSub}>ADR {fmtINR(row.adr)}</Text>
                </View>
              </View>
            ))}
          </>
        )}

        {tab === 'gst' && (
          <>
            <View style={styles.grid}>
              <KpiCard label="Taxable Value" value={fmtINR(gstSummary.totalTaxable)} hint={`${gstInvoices.length} GST Bills`} icon="document-text-outline" tone="indigo" />
              <KpiCard label="Total GST Collected" value={fmtINR(gstSummary.totalTax)} hint={`CGST ${fmtINR(gstSummary.totalCgst)} • SGST ${fmtINR(gstSummary.totalSgst)}`} icon="receipt-outline" tone="emerald" />
            </View>
            <View style={{ height: 12 }} />
            {gstInvoices.length === 0 ? (
              <EmptyState icon="document-outline" title="No GST invoices found" subtitle="GST-enabled checkouts appear here." />
            ) : (
              gstInvoices.slice(0, 40).map((inv) => (
                <View key={inv._id} style={[styles.listCard, SHADOWS.card]}>
                  <View style={{ flex: 1 }}>
                    <StatusPill label={inv.invoiceNumber || 'GST'} tone="blue" />
                    <Text style={[styles.listTitle, { marginTop: 4 }]}>{inv.clientName || inv.guestName}</Text>
                    <Text style={styles.listSub}>
                      Taxable: {fmtINR(inv.taxableAmount)} • Tax: {fmtINR(inv.totalTax)}
                    </Text>
                  </View>
                  <Text style={styles.listAmt}>{fmtINR(inv.invoiceTotal)}</Text>
                </View>
              ))
            )}
          </>
        )}

        {tab === 'expenses' && (
          <>
            {expenses.length === 0 ? (
              <EmptyState icon="wallet-outline" title="No expenses recorded" subtitle="Tap + Expense above to add property expenses." />
            ) : (
              expenses.slice(0, 60).map((ex) => (
                <View key={ex._id} style={[styles.listCard, SHADOWS.card]}>
                  <View style={{ flex: 1 }}>
                    <StatusPill label={ex.category || 'Expense'} tone="amber" />
                    <Text style={[styles.listTitle, { marginTop: 4 }]}>{ex.title || ex.description}</Text>
                    <Text style={styles.listSub}>
                      {ex.paymentMethod || 'Cash'} • {fmtDate(ex.expenseDate || ex.createdAt)}
                    </Text>
                  </View>
                  <Text style={[styles.listAmt, { color: COLORS.rose }]}>-{fmtINR(ex.amount)}</Text>
                  <TouchableOpacity onPress={() => handleDeleteExpense(ex._id)} style={{ padding: 6 }}>
                    <Ionicons name="trash-outline" size={16} color={COLORS.muted} />
                  </TouchableOpacity>
                </View>
              ))
            )}
          </>
        )}

        {tab === 'brokers' && (
          <>
            {brokers.length === 0 ? (
              <EmptyState icon="car-outline" title="No broker referrals yet" subtitle="Broker/auto commissions on check-in appear here." />
            ) : (
              brokers.map((b, idx) => (
                <View key={b.name || idx} style={[styles.listCard, SHADOWS.card]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.listTitle}>{b.name || 'Referral'}</Text>
                    <Text style={styles.listSub}>
                      {b.phone ? `📞 ${b.phone} • ` : ''}
                      {b.totalStays || 0} Stays • Revenue: {fmtINR(b.totalRevenue)}
                    </Text>
                  </View>
                  <Text style={[styles.listAmt, { color: COLORS.amber }]}>{fmtINR(b.totalCommission)}</Text>
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>

      <Modal visible={expModal} transparent animationType="slide" onRequestClose={() => setExpModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Record Property Expense</Text>
            <InputField label="Expense Title *" value={expTitle} onChangeText={setExpTitle} placeholder="e.g. Electricity Bill, Plumber, Groceries" />
            <InputField label="Amount (₹) *" value={expAmt} onChangeText={setExpAmt} keyboardType="numeric" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              {['Maintenance', 'Utilities', 'Staff', 'Supplies', 'Marketing'].map((cat) => (
                <TouchableOpacity key={cat} onPress={() => setExpCat(cat)} style={[styles.chip, expCat === cat && styles.chipActive]}>
                  <Text style={[styles.chipTxt, expCat === cat && { color: '#FFF' }]}>{cat}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              {['Cash', 'UPI', 'Bank Transfer'].map((m) => (
                <TouchableOpacity key={m} onPress={() => setExpMethod(m)} style={[styles.chip, expMethod === m && styles.chipActive]}>
                  <Text style={[styles.chipTxt, expMethod === m && { color: '#FFF' }]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="outline" onPress={() => setExpModal(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Save Expense" variant="rose" loading={busy} onPress={handleAddExpense} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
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
  hdrBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 99,
  },
  hdrBtnTxt: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  tabStrip: {
    maxHeight: 50,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  tabPill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: COLORS.surfaceAlt,
  },
  tabPillActive: { backgroundColor: COLORS.primary },
  tabTxt: { fontSize: 12, fontWeight: '700', color: COLORS.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  boxCard: {
    marginTop: 14,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  boxTitle: { fontSize: 14, fontWeight: '900', color: COLORS.ink, marginBottom: 10 },
  mixRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceAlt,
  },
  mixLbl: { fontSize: 12.5, color: COLORS.muted, fontWeight: '600' },
  mixVal: { fontSize: 13.5, fontWeight: '900', color: COLORS.ink },
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
  },
  listTitle: { fontSize: 14, fontWeight: '800', color: COLORS.ink },
  listSub: { fontSize: 11.5, color: COLORS.muted, marginTop: 2 },
  listAmt: { fontSize: 14.5, fontWeight: '900', color: COLORS.ink },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.52)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34 },
  modalTitle: { fontSize: 17, fontWeight: '900', color: COLORS.ink, marginBottom: 14 },
  chip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 99, backgroundColor: COLORS.surfaceAlt },
  chipActive: { backgroundColor: COLORS.primary },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.ink },
});
