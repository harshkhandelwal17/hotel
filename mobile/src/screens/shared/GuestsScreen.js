import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  Linking,
  Modal,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { api } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, fmtINR, fmtDate, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, EmptyState, InputField, PrimaryButton } from '../../components/UI';

export default function GuestsScreen() {
  const navigation = useNavigation();
  const { activeHostel, hostelQueryParam } = useAuth();

  const [guests, setGuests] = useState([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // Guest Profile + Ledger Sheet
  const [profileModal, setProfileModal] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [guestDetail, setGuestDetail] = useState(null);
  const [guestStays, setGuestStays] = useState([]);
  const [ledgerEntries, setLedgerEntries] = useState([]);

  const [ledgerAction, setLedgerAction] = useState('deposit'); // deposit | payment
  const [ledgerAmt, setLedgerAmt] = useState('');
  const [ledgerMethod, setLedgerMethod] = useState('Cash');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const loadGuests = useCallback(async () => {
    try {
      const q = new URLSearchParams();
      if (hostelQueryParam) q.append('hostel', hostelQueryParam);
      if (debouncedSearch.trim()) q.append('search', debouncedSearch.trim());
      q.append('limit', '60');
      const res = await api.get(`/api/guests?${q.toString()}`);
      setGuests(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (_) {}
  }, [hostelQueryParam, debouncedSearch]);

  useFocusEffect(
    useCallback(() => {
      loadGuests();
    }, [loadGuests])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadGuests();
    setRefreshing(false);
  };

  const openGuestProfile = async (g) => {
    hapticTap();
    setGuestDetail(g);
    setGuestStays([]);
    setLedgerEntries([]);
    setLedgerAction(Number(g.ledgerBalance) < 0 ? 'payment' : 'deposit');
    setLedgerAmt('');
    setProfileModal(true);
    setProfileLoading(true);
    try {
      const [gRes, lRes] = await Promise.all([
        api.get(`/api/guests/${g._id}`),
        api.get(`/api/guests/${g._id}/ledger`).catch(() => null),
      ]);
      if (gRes.data?.data) {
        setGuestDetail(gRes.data.data.guest || gRes.data.data);
        setGuestStays(Array.isArray(gRes.data.data.stays) ? gRes.data.data.stays : []);
      }
      if (lRes?.data?.data) {
        setLedgerEntries(Array.isArray(lRes.data.data.transactions || lRes.data.data.entries) ? (lRes.data.data.transactions || lRes.data.data.entries) : []);
      }
    } catch (_) {
    } finally {
      setProfileLoading(false);
    }
  };

  const handleLedgerSubmit = async () => {
    const amt = Number(ledgerAmt) || 0;
    if (!guestDetail || amt <= 0) {
      Alert.alert('Invalid Amount', 'Enter a valid amount greater than zero.');
      return;
    }
    setBusy(true);
    try {
      const endpoint =
        ledgerAction === 'deposit'
          ? `/api/guests/${guestDetail._id}/ledger/deposit`
          : `/api/guests/${guestDetail._id}/ledger/payment`;
      await api.post(endpoint, {
        amount: amt,
        paymentMethod: ledgerMethod,
        hostelId: hostelQueryParam || activeHostel?._id,
        description: ledgerAction === 'deposit' ? 'Advance Deposit (Mobile)' : 'Khata Settlement (Mobile)',
      });
      hapticTap('success');
      setLedgerAmt('');
      await openGuestProfile(guestDetail);
      await loadGuests();
      Alert.alert('Updated', `Recorded ${fmtINR(amt)} cleanly.`);
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Guest Directory & Khata"
        subtitle={`${guests.length} guest profiles`}
        onBack={() => navigation.goBack()}
      />

      <View style={styles.searchWrap}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={17} color={COLORS.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search name, phone, ID number, company..."
            placeholderTextColor={COLORS.mutedLight}
            style={styles.searchInput}
          />
          {!!search && (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={17} color={COLORS.mutedLight} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <FlatList
        data={guests}
        keyExtractor={(g) => g._id}
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={
          <EmptyState icon="people-outline" title="No guests found" subtitle="Try another name or mobile number." />
        }
        renderItem={({ item: g }) => {
          const bal = Number(g.ledgerBalance) || 0;
          return (
            <TouchableOpacity onPress={() => openGuestProfile(g)} activeOpacity={0.85} style={[styles.card, SHADOWS.card]}>
              <View style={styles.avatar}>
                <Text style={styles.avatarTxt}>{String(g.fullName || 'G')[0].toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={styles.name} numberOfLines={1}>{g.fullName}</Text>
                  {g.isForeignGuest && <StatusPill label="Foreign" tone="indigo" />}
                </View>
                <Text style={styles.meta}>
                  {g.mobileNumber || 'No Mobile'}
                  {g.idProofNumber ? ` • ${g.idProofType}: ${g.idProofNumber}` : ''}
                </Text>
                {bal !== 0 && (
                  <Text style={[styles.bal, { color: bal < 0 ? COLORS.rose : COLORS.emerald }]}>
                    {bal < 0 ? `Khata Due: ${fmtINR(Math.abs(bal))}` : `Wallet Credit: ${fmtINR(bal)}`}
                  </Text>
                )}
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.mutedLight} />
            </TouchableOpacity>
          );
        }}
      />

      {/* Full Guest Profile + Stay History + Khata Wallet Modal */}
      <Modal visible={profileModal} transparent animationType="slide" onRequestClose={() => setProfileModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          {guestDetail && (
            <ScrollView style={styles.modalSheet} contentContainerStyle={{ paddingBottom: 34 }} keyboardShouldPersistTaps="handled">
              <View style={styles.modalHead}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>{guestDetail.fullName}</Text>
                  <Text style={{ fontSize: 12, color: COLORS.muted }}>
                    +91 {guestDetail.mobileNumber || '-'} • {guestDetail.idProofType || 'ID'}: {guestDetail.idProofNumber || 'N/A'}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  {!!guestDetail.mobileNumber && (
                    <TouchableOpacity onPress={() => Linking.openURL(`tel:${guestDetail.mobileNumber}`)} style={styles.callBtn}>
                      <Ionicons name="call-outline" size={17} color={COLORS.ink} />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity onPress={() => setProfileModal(false)}>
                    <Ionicons name="close" size={22} color={COLORS.ink} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.walletBox}>
                <View>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.muted }}>WALLET / KHATA BALANCE</Text>
                  <Text
                    style={{
                      fontSize: 20,
                      fontWeight: '900',
                      color: (Number(guestDetail.ledgerBalance) || 0) < 0 ? COLORS.rose : COLORS.emerald,
                    }}
                  >
                    {(Number(guestDetail.ledgerBalance) || 0) < 0
                      ? `Due ${fmtINR(Math.abs(guestDetail.ledgerBalance))}`
                      : `Credit ${fmtINR(guestDetail.ledgerBalance)}`}
                  </Text>
                </View>
                <PrimaryButton
                  title="Quick Check-In"
                  variant="indigo"
                  onPress={() => {
                    setProfileModal(false);
                    navigation.navigate('CheckIn');
                  }}
                  style={{ height: 40, paddingHorizontal: 14 }}
                />
              </View>

              {/* Khata Deposit / Payment Form */}
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                <TouchableOpacity onPress={() => setLedgerAction('deposit')} style={[styles.chip, ledgerAction === 'deposit' && styles.chipActive]}>
                  <Text style={[styles.chipTxt, ledgerAction === 'deposit' && { color: '#FFF' }]}>+ Add Wallet Deposit</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setLedgerAction('payment')} style={[styles.chip, ledgerAction === 'payment' && styles.chipActive]}>
                  <Text style={[styles.chipTxt, ledgerAction === 'payment' && { color: '#FFF' }]}>Settle Khata Due</Text>
                </TouchableOpacity>
              </View>

              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end', marginBottom: 10 }}>
                <InputField
                  label="Amount (₹)"
                  value={ledgerAmt}
                  onChangeText={setLedgerAmt}
                  keyboardType="numeric"
                  style={{ flex: 1, marginBottom: 0 }}
                />
                <PrimaryButton title="Record" variant="emerald" loading={busy} onPress={handleLedgerSubmit} style={{ height: 46 }} />
              </View>

              <View style={{ flexDirection: 'row', gap: 7, marginBottom: 14 }}>
                {['Cash', 'UPI', 'Card', 'Bank Transfer'].map((m) => (
                  <TouchableOpacity key={m} onPress={() => setLedgerMethod(m)} style={[styles.chip, ledgerMethod === m && styles.chipActive]}>
                    <Text style={[styles.chipTxt, ledgerMethod === m && { color: '#FFF' }]}>{m}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {profileLoading ? (
                <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 14 }} />
              ) : (
                <>
                  <Text style={styles.secLbl}>Stay History ({guestStays.length})</Text>
                  {guestStays.slice(0, 6).map((st) => (
                    <TouchableOpacity
                      key={st._id}
                      onPress={() => {
                        setProfileModal(false);
                        navigation.navigate('StayDetail', { stayId: st._id });
                      }}
                      style={styles.histRow}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.ink }}>
                          Room {st.room?.roomNumber || '-'} • {st.status}
                        </Text>
                        <Text style={{ fontSize: 11.5, color: COLORS.muted }}>{fmtDate(st.checkInDate)}</Text>
                      </View>
                      <Text style={{ fontSize: 13.5, fontWeight: '900', color: COLORS.ink }}>{fmtINR(st.totalAmount)}</Text>
                    </TouchableOpacity>
                  ))}

                  {ledgerEntries.length > 0 && (
                    <>
                      <Text style={[styles.secLbl, { marginTop: 12 }]}>Ledger Passbook</Text>
                      {ledgerEntries.slice(0, 8).map((le, i) => (
                        <View key={le._id || i} style={styles.histRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 12.5, fontWeight: '700', color: COLORS.ink }}>{le.description || le.entryType}</Text>
                            <Text style={{ fontSize: 11, color: COLORS.muted }}>{le.paymentMethod} • {fmtDate(le.date || le.createdAt)}</Text>
                          </View>
                          <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.emerald }}>{fmtINR(le.amount)}</Text>
                        </View>
                      ))}
                    </>
                  )}
                </>
              )}
            </ScrollView>
          )}
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  searchWrap: { backgroundColor: COLORS.surface, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: COLORS.surfaceAlt, borderRadius: 12, paddingHorizontal: 12, height: 40 },
  searchInput: { flex: 1, fontSize: 13.5, fontWeight: '600', color: COLORS.ink },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: COLORS.surface, borderRadius: 15, padding: 12, borderWidth: 1, borderColor: COLORS.border, marginBottom: 9 },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: COLORS.accentSoft, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontSize: 16, fontWeight: '900', color: COLORS.accent },
  name: { fontSize: 14.5, fontWeight: '800', color: COLORS.ink, flexShrink: 1 },
  meta: { fontSize: 11.5, color: COLORS.muted, marginTop: 2 },
  bal: { fontSize: 12, fontWeight: '800', marginTop: 2 },
  callBtn: { width: 34, height: 34, borderRadius: 10, backgroundColor: COLORS.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.52)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '88%' },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 17, fontWeight: '900', color: COLORS.ink },
  walletBox: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: COLORS.surfaceAlt, borderRadius: 14, padding: 13, marginBottom: 12 },
  chip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 99, backgroundColor: COLORS.surfaceAlt },
  chipActive: { backgroundColor: COLORS.primary },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.ink },
  secLbl: { fontSize: 11.5, fontWeight: '800', color: COLORS.muted, textTransform: 'uppercase', marginBottom: 6 },
  histRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: COLORS.surfaceAlt },
});
