import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { api } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, fmtINR, fmtDate } from '../../theme/tokens';
import { ScreenHeader, StatusPill, EmptyState } from '../../components/UI';

export default function PaymentsScreen() {
  const navigation = useNavigation();
  const { hostelQueryParam } = useAuth();

  const [payments, setPayments] = useState([]);
  const [filterMethod, setFilterMethod] = useState('All');
  const [refreshing, setRefreshing] = useState(false);

  const loadPayments = useCallback(async () => {
    try {
      const q = hostelQueryParam ? `?hostel=${hostelQueryParam}` : '';
      const res = await api.get(`/api/payments${q}`);
      setPayments(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (_) {}
  }, [hostelQueryParam]);

  useFocusEffect(
    useCallback(() => {
      loadPayments();
    }, [loadPayments])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadPayments();
    setRefreshing(false);
  };

  const filtered =
    filterMethod === 'All'
      ? payments
      : payments.filter((p) => String(p.paymentMethod || '').toLowerCase() === filterMethod.toLowerCase());

  const totalCollected = filtered.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Payments & Collections"
        subtitle={`${filtered.length} entries • ${fmtINR(totalCollected)}`}
        onBack={() => navigation.goBack()}
      />

      <View style={styles.filterBar}>
        {['All', 'Cash', 'UPI', 'Card', 'Bank Transfer'].map((m) => (
          <TouchableOpacity
            key={m}
            onPress={() => setFilterMethod(m)}
            style={[styles.chip, filterMethod === m && styles.chipActive]}
          >
            <Text style={[styles.chipTxt, filterMethod === m && { color: '#FFF' }]}>{m}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={filtered.slice(0, 120)}
        keyExtractor={(p) => p._id}
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={
          <EmptyState icon="cash-outline" title="No payments recorded" subtitle="Collections appear automatically on check-in & checkout." />
        }
        renderItem={({ item: p }) => (
          <TouchableOpacity
            onPress={() => {
              if (p.stay?._id || p.stay) {
                navigation.navigate('StayDetail', { stayId: p.stay?._id || p.stay });
              }
            }}
            style={[styles.card, SHADOWS.card]}
          >
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 4 }}>
                <StatusPill label={p.paymentMethod || 'Cash'} tone="emerald" />
                {p.stay?.room?.roomNumber && (
                  <StatusPill label={`Rm ${p.stay.room.roomNumber}`} tone="indigo" />
                )}
              </View>
              <Text style={styles.guest}>{p.guest?.fullName || 'Guest Payment'}</Text>
              <Text style={styles.meta}>
                {p.notes || 'Stay Settlement'} • {fmtDate(p.paymentDate || p.createdAt, true)}
              </Text>
            </View>
            <Text style={styles.amt}>+{fmtINR(p.amount)}</Text>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  filterBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  chip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 99, backgroundColor: COLORS.surfaceAlt },
  chipActive: { backgroundColor: COLORS.primary },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.ink },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 15,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 9,
  },
  guest: { fontSize: 14.5, fontWeight: '800', color: COLORS.ink },
  meta: { fontSize: 11.5, color: COLORS.muted, marginTop: 2 },
  amt: { fontSize: 16, fontWeight: '900', color: COLORS.emerald },
});
