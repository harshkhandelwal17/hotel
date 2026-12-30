import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { api, fetchOpenStays, cachedFetch, getCachedSync, clearMemoryCache } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, fmtINR, fmtDate, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, EmptyState, PropertyPickerModal } from '../../components/UI';

export default function StaysScreen() {
  const navigation = useNavigation();
  const { hostels, activeHostel, selectedPropertyId, hostelQueryParam, isAdmin, selectProperty } = useAuth();
  const [propModal, setPropModal] = useState(false);

  const [tab, setTab] = useState('Active'); // Active | Checked Out
  const [subFilter, setSubFilter] = useState('all'); // all | overdue | dues | group
  const [stays, setStays] = useState(
    () => getCachedSync(`open_stays:${hostelQueryParam || 'ALL'}:full`) || []
  );
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const loadStays = useCallback(
    async (force = false) => {
      try {
        if (tab === 'Active') {
          const list = await fetchOpenStays(hostelQueryParam, { lite: false, force });
          setStays(list);
        } else {
          const cacheKey = `stays:${tab}:${hostelQueryParam || 'ALL'}`;
          const list = await cachedFetch(
            cacheKey,
            async () => {
              const q = hostelQueryParam
                ? `?status=${encodeURIComponent(tab)}&listMode=true&hostel=${hostelQueryParam}`
                : `?status=${encodeURIComponent(tab)}&listMode=true`;
              const res = await api.get(`/api/stays${q}`);
              return Array.isArray(res.data?.data) ? res.data.data : [];
            },
            { ttlMs: 30000, force }
          );
          setStays(list);
        }
      } catch (_) {}
    },
    [hostelQueryParam, tab]
  );

  useFocusEffect(
    useCallback(() => {
      loadStays(false);
    }, [loadStays])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    clearMemoryCache('stays:');
    await loadStays(true);
    setRefreshing(false);
  };

  const now = new Date();
  const filtered = stays.filter((s) => {
    if (tab === 'Active') {
      const bal = Math.max(0, (Number(s.totalAmount) || 0) - (Number(s.paidAmount) || 0));
      const isOverdue =
        s.status === 'Overdue' || (s.expectedCheckOutDate && new Date(s.expectedCheckOutDate) < now);
      if (subFilter === 'overdue' && !isOverdue) return false;
      if (subFilter === 'dues' && bal <= 0) return false;
      if (subFilter === 'group' && !s.groupId) return false;
    }
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      String(s.guest?.fullName || '').toLowerCase().includes(q) ||
      String(s.guest?.mobileNumber || '').toLowerCase().includes(q) ||
      String(s.room?.roomNumber || '').toLowerCase().includes(q) ||
      String(s.groupName || '').toLowerCase().includes(q) ||
      String(s.gstInvoiceNumber || s.nonGstInvoiceNumber || '').toLowerCase().includes(q)
    );
  });

  const renderItem = ({ item: s }) => {
    const bal = Math.max(0, (Number(s.totalAmount) || 0) - (Number(s.paidAmount) || 0));
    const isOverdue =
      !['Checked Out', 'Cancelled'].includes(s.status) &&
      (s.status === 'Overdue' || (s.expectedCheckOutDate && new Date(s.expectedCheckOutDate) < now));
    const isDueToday = s.status === 'Checkout Due' && !isOverdue;
    const inv = s.mergedGstInvoiceNumber || s.mergedNonGstInvoiceNumber || s.gstInvoiceNumber || s.nonGstInvoiceNumber;

    return (
      <TouchableOpacity
        onPress={() => {
          hapticTap();
          navigation.navigate('StayDetail', { stayId: s._id });
        }}
        activeOpacity={0.84}
        style={[styles.card, SHADOWS.card]}
      >
        <View style={[styles.rmBox, isOverdue && { backgroundColor: COLORS.rose }]}>
          <Text style={styles.rmTag}>RM</Text>
          <Text style={styles.rmNum} numberOfLines={1}>
            {s.room?.roomNumber || '-'}
          </Text>
        </View>

        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <Text style={styles.guestName} numberOfLines={1}>
              {s.guest?.fullName || 'Guest'}
            </Text>
            {s.groupId && <StatusPill label={`Group • ${s.groupTotalRooms || ''}`} tone="indigo" />}
            {isOverdue && <StatusPill label="Overdue" tone="rose" />}
            {isDueToday && <StatusPill label="Due Today" tone="amber" />}
            {s.gstApplied && <StatusPill label="GST" tone="blue" />}
          </View>

          <Text style={styles.meta}>
            {s.guest?.mobileNumber || 'No Phone'} • In: {fmtDate(s.checkInDate)}
          </Text>
          <Text style={styles.meta}>
            {s.status === 'Checked Out'
              ? `Out: ${fmtDate(s.actualCheckOutDate || s.expectedCheckOutDate, true)}${inv ? ` • ${inv}` : ''}`
              : `Expected Out: ${fmtDate(s.expectedCheckOutDate, true)}`}
          </Text>
        </View>

        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.amt}>{fmtINR(s.totalAmount)}</Text>
          <Text style={[styles.bal, bal > 0 ? { color: COLORS.rose } : { color: COLORS.emerald }]}>
            {bal > 0 ? `Due ${fmtINR(bal)}` : 'Paid ✓'}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Guest Stays & Folios"
        subtitle={`${filtered.length} ${tab === 'Active' ? 'in-house' : 'checked-out'} records`}
        propertyBadge={selectedPropertyId === 'ALL' && hostels.length > 1 ? `All (${hostels.length})` : activeHostel?.name}
        onPropertyPress={isAdmin && hostels.length > 1 ? () => setPropModal(true) : undefined}
        rightAction={
          <TouchableOpacity
            onPress={() => {
              hapticTap();
              navigation.navigate('CheckIn');
            }}
            style={styles.hdrBtn}
          >
            <Ionicons name="add" size={16} color="#FFF" />
            <Text style={styles.hdrBtnTxt}>New</Text>
          </TouchableOpacity>
        }
      />

      <View style={styles.topBar}>
        <View style={styles.tabRow}>
          {[
            { id: 'Active', label: 'In-House' },
            { id: 'Checked Out', label: 'Checked Out' },
            { id: 'Cancelled', label: 'Cancelled' },
          ].map((t) => {
            const active = tab === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => {
                  hapticTap();
                  setTab(t.id);
                }}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
              >
                <Text style={[styles.tabTxt, active && styles.tabTxtActive]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={17} color={COLORS.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search guest, room #, phone, or invoice #..."
            placeholderTextColor={COLORS.mutedLight}
            style={styles.searchInput}
          />
          {!!search && (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={17} color={COLORS.mutedLight} />
            </TouchableOpacity>
          )}
        </View>

        {tab === 'Active' && (
          <View style={{ flexDirection: 'row', gap: 7 }}>
            {[
              { id: 'all', label: 'All Active' },
              { id: 'overdue', label: 'Overdue' },
              { id: 'dues', label: 'Dues' },
              { id: 'group', label: 'Groups' },
            ].map((sf) => (
              <TouchableOpacity
                key={sf.id}
                onPress={() => setSubFilter(sf.id)}
                style={[styles.subChip, subFilter === sf.id && styles.subChipActive]}
              >
                <Text style={[styles.subChipTxt, subFilter === sf.id && { color: '#FFF' }]}>{sf.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item._id}
        renderItem={renderItem}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        contentContainerStyle={{ padding: 16, paddingBottom: 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={
          <EmptyState
            icon="receipt-outline"
            title={tab === 'Active' ? 'No active in-house stays' : 'No checkout history yet'}
            subtitle="Pull down to refresh or tap New to start a walk-in check-in."
          />
        }
      />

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
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
  },
  hdrBtnTxt: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  topBar: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 10,
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 12,
    padding: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: COLORS.primary,
  },
  tabTxt: {
    fontSize: 12.5,
    fontWeight: '800',
    color: COLORS.muted,
  },
  tabTxtActive: {
    color: COLORS.white,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10,
  },
  rmBox: {
    width: 48,
    height: 48,
    borderRadius: 13,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rmTag: { fontSize: 8.5, fontWeight: '800', color: '#CBD5E1' },
  rmNum: { fontSize: 15, fontWeight: '900', color: '#FFF' },
  guestName: { fontSize: 14.5, fontWeight: '800', color: COLORS.ink, flexShrink: 1 },
  meta: { fontSize: 11.5, color: COLORS.muted, marginTop: 2 },
  amt: { fontSize: 14, fontWeight: '900', color: COLORS.ink },
  bal: { fontSize: 11.5, fontWeight: '800', marginTop: 3 },
  subChip: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 99, backgroundColor: COLORS.surfaceAlt },
  subChipActive: { backgroundColor: COLORS.primary },
  subChipTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.ink },
});
