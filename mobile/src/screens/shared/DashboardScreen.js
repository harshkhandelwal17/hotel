import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Linking,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { api, fetchOpenStays, cachedFetch, getCachedSync } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, fmtINR, fmtDate, hapticTap } from '../../theme/tokens';
import {
  ScreenHeader,
  KpiCard,
  StatusPill,
  SectionTitle,
  EmptyState,
  PropertyPickerModal,
} from '../../components/UI';

export default function DashboardScreen() {
  const navigation = useNavigation();
  const {
    user,
    hostels,
    activeHostel,
    selectedPropertyId,
    hostelQueryParam,
    isAdmin,
    selectProperty,
    unreadCount,
    refreshNotifications,
  } = useAuth();

  const dashCacheKey = `dash:${hostelQueryParam || 'ALL'}`;
  const resvCacheKey = `arrivals:${hostelQueryParam || 'ALL'}`;
  const [stats, setStats] = useState(() => getCachedSync(dashCacheKey));
  const [activeStays, setActiveStays] = useState(() => getCachedSync(`open_stays:${hostelQueryParam || 'ALL'}:lite`) || []);
  const [arrivals, setArrivals] = useState(() => getCachedSync(resvCacheKey) || []);
  const [refreshing, setRefreshing] = useState(false);
  const [stayFilter, setStayFilter] = useState('all'); // all | overdue | dues
  const [propModal, setPropModal] = useState(false);

  const loadData = useCallback(
    async (force = false) => {
      const q = hostelQueryParam ? `?hostel=${hostelQueryParam}` : '';
      const endOfTomorrow = new Date(Date.now() + 36 * 60 * 60 * 1000).toISOString();
      const rq = hostelQueryParam
        ? `?status=Active&to=${encodeURIComponent(endOfTomorrow)}&hostel=${hostelQueryParam}`
        : `?status=Active&to=${encodeURIComponent(endOfTomorrow)}`;
      try {
        const [dashData, openList, resvList] = await Promise.all([
          cachedFetch(
            dashCacheKey,
            () => api.get(`/api/reports/dashboard${q}`).then((r) => r.data?.data || null),
            { ttlMs: 12000, force }
          ),
          fetchOpenStays(hostelQueryParam, { lite: true, force }),
          cachedFetch(
            resvCacheKey,
            () => api.get(`/api/reservations${rq}`).then((r) => (Array.isArray(r.data?.data) ? r.data.data : [])),
            { ttlMs: 15000, force }
          ),
        ]);
        setStats(dashData || null);
        setActiveStays(Array.isArray(openList) ? openList : []);
        const now = new Date();
        const horizon = new Date(now.getTime() + 36 * 60 * 60 * 1000);
        const rList = (Array.isArray(resvList) ? resvList : []).filter(
          (r) => ['Confirmed', 'Tentative'].includes(r.status) && new Date(r.checkInDate) <= horizon
        );
        setArrivals(rList.slice(0, 6));
      } catch (_) {}
    },
    [hostelQueryParam, dashCacheKey, resvCacheKey]
  );

  useFocusEffect(
    useCallback(() => {
      loadData(false);
    }, [loadData])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadData(true), refreshNotifications(true)]);
    setRefreshing(false);
  };

  const now = new Date();
  const overdueStays = activeStays.filter(
    (s) => s.status === 'Overdue' || (s.expectedCheckOutDate && new Date(s.expectedCheckOutDate) < now)
  );
  const dueStays = activeStays.filter(
    (s) => (Number(s.totalAmount) || 0) - (Number(s.paidAmount) || 0) > 0
  );

  const visibleStays =
    stayFilter === 'overdue'
      ? overdueStays
      : stayFilter === 'dues'
      ? dueStays
      : activeStays;

  const occPct =
    stats?.totalRooms > 0
      ? Math.round((stats.occupiedRooms / stats.totalRooms) * 100)
      : 0;

  const propLabel =
    selectedPropertyId === 'ALL' && hostels.length > 1
      ? `All (${hostels.length})`
      : activeHostel?.name || 'Property';

  const greetingHour = new Date().getHours();
  const greeting =
    greetingHour < 12 ? 'Good Morning' : greetingHour < 17 ? 'Good Afternoon' : 'Good Evening';

  const callPhone = (phone) => {
    const clean = String(phone || '').replace(/[^0-9+]/g, '');
    if (clean) Linking.openURL(`tel:${clean}`);
  };

  const openWhatsApp = (phone, guestName) => {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return;
    const p = digits.length === 10 ? `91${digits}` : digits;
    const txt = encodeURIComponent(
      `Namaste ${guestName || 'Guest'} ji, greetings from ${activeHostel?.name || 'Front Desk'}.`
    );
    Linking.openURL(`https://wa.me/${p}?text=${txt}`);
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title={`${greeting}, ${user?.name?.split(' ')[0] || 'Team'}`}
        subtitle={`${isAdmin ? 'Hotel Owner / Admin' : 'Front Desk'} • ${occPct}% Occupied`}
        propertyBadge={propLabel}
        onPropertyPress={isAdmin && hostels.length > 1 ? () => setPropModal(true) : undefined}
        rightAction={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TouchableOpacity
              onPress={() => {
                hapticTap();
                navigation.navigate('Notifications');
              }}
              style={styles.notifBtn}
              activeOpacity={0.8}
            >
              <Ionicons name="notifications-outline" size={18} color={COLORS.ink} />
              {unreadCount > 0 && (
                <View style={styles.notifBadge}>
                  <Text style={styles.notifBadgeTxt}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                hapticTap();
                navigation.navigate('CheckIn');
              }}
              style={styles.quickCheckInBtn}
              activeOpacity={0.85}
            >
              <Ionicons name="add" size={16} color="#FFF" />
              <Text style={styles.quickCheckInText}>Check-In</Text>
            </TouchableOpacity>
          </View>
        }
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Overdue Checkout Alert */}
        {overdueStays.length > 0 && (
          <TouchableOpacity
            onPress={() => setStayFilter('overdue')}
            activeOpacity={0.85}
            style={styles.overdueBanner}
          >
            <View style={styles.overdueIcon}>
              <Ionicons name="warning" size={18} color={COLORS.rose} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.overdueTitle}>
                {overdueStays.length} Checkout{overdueStays.length > 1 ? 's' : ''} Overdue
              </Text>
              <Text style={styles.overdueSub} numberOfLines={1}>
                Rooms:{' '}
                {overdueStays
                  .slice(0, 4)
                  .map((s) => `${s.room?.roomNumber || '-'} (${s.guest?.fullName || 'Guest'})`)
                  .join(' • ')}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.rose} />
          </TouchableOpacity>
        )}

        {/* KPI 2x2 Grid */}
        <View style={styles.kpiGrid}>
          <KpiCard
            label="Occupied"
            value={`${stats?.occupiedRooms ?? 0} / ${stats?.totalRooms ?? 0}`}
            hint={`${occPct}% live capacity`}
            icon="bed-outline"
            tone="indigo"
            onPress={() => navigation.navigate('Rooms')}
          />
          <KpiCard
            label="Available"
            value={`${stats?.availableRooms ?? 0}`}
            hint={`${stats?.maintenanceRooms ?? 0} in maintenance`}
            icon="checkmark-circle-outline"
            tone="emerald"
            onPress={() => navigation.navigate('Rooms')}
          />
          <KpiCard
            label="Pending Dues"
            value={fmtINR(stats?.pendingPayments)}
            hint={`${dueStays.length} open balance(s)`}
            icon="wallet-outline"
            tone={stats?.pendingPayments > 0 ? 'rose' : 'emerald'}
            onPress={() => navigation.navigate('Stays')}
          />
          <KpiCard
            label="Drawer Cash"
            value={fmtINR(stats?.todayNetCashInDrawer)}
            hint={`Today Total: ${fmtINR(stats?.todayTotalCollected)}`}
            icon="cash-outline"
            tone="emerald"
            onPress={() => navigation.navigate('Payments')}
          />
        </View>

        {/* Quick 1-Tap Operations Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, marginTop: 12 }}
        >
          <TouchableOpacity
            onPress={() => { hapticTap(); navigation.navigate('CheckIn'); }}
            style={styles.quickActionChip}
          >
            <Ionicons name="person-add-outline" size={14} color={COLORS.emerald} />
            <Text style={styles.quickActionTxt}>Walk-In Check-In</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => { hapticTap(); navigation.navigate('Rooms'); }}
            style={styles.quickActionChip}
          >
            <Ionicons name="grid-outline" size={14} color={COLORS.accent} />
            <Text style={styles.quickActionTxt}>Room Matrix</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => { hapticTap(); navigation.navigate('Guests'); }}
            style={styles.quickActionChip}
          >
            <Ionicons name="people-outline" size={14} color={COLORS.blue} />
            <Text style={styles.quickActionTxt}>Guests & Khata</Text>
          </TouchableOpacity>
          {isAdmin && (
            <TouchableOpacity
              onPress={() => { hapticTap(); navigation.navigate('AdminReports'); }}
              style={styles.quickActionChip}
            >
              <Ionicons name="bar-chart-outline" size={14} color={COLORS.amber} />
              <Text style={styles.quickActionTxt}>P&L & GST Reports</Text>
            </TouchableOpacity>
          )}
        </ScrollView>

        {/* Room vs Food POS Split Card (if POS enabled or collection today > 0) */}
        <View style={[styles.mixCard, SHADOWS.card]}>
          <View style={styles.mixHeader}>
            <View>
              <Text style={styles.mixTitle}>Today's Collection Summary</Text>
              <Text style={styles.mixSub}>
                Check-Ins: {stats?.checkinsToday ?? 0}  •  Check-Outs Due: {stats?.checkoutsToday ?? 0}
              </Text>
            </View>
            <StatusPill
              label={`Week: ${fmtINR(stats?.weekRevenue)}`}
              tone="indigo"
            />
          </View>
          <View style={styles.mixStatsRow}>
            <View style={styles.mixCol}>
              <Text style={styles.mixColLbl}>Room Earnings</Text>
              <Text style={styles.mixColVal}>{fmtINR(stats?.roomRevenue?.todayTotal)}</Text>
            </View>
            <View style={styles.mixCol}>
              <Text style={styles.mixColLbl}>UPI Collected</Text>
              <Text style={styles.mixColVal}>{fmtINR(stats?.todayUpiCollected)}</Text>
            </View>
            <View style={styles.mixCol}>
              <Text style={styles.mixColLbl}>Expenses</Text>
              <Text style={[styles.mixColVal, { color: COLORS.rose }]}>
                {fmtINR(stats?.todayTotalExpense)}
              </Text>
            </View>
            {stats?.isRestaurantEnabled && (
              <View style={styles.mixCol}>
                <Text style={styles.mixColLbl}>Food POS</Text>
                <Text style={[styles.mixColVal, { color: COLORS.amber }]}>
                  {fmtINR(stats?.restaurantRevenue?.todaySales)}
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Expected Arrivals */}
        {arrivals.length > 0 && (
          <>
            <SectionTitle
              title={`Expected Arrivals (${arrivals.length})`}
              actionLabel="All Bookings"
              onAction={() => navigation.navigate('Bookings')}
            />
            {arrivals.map((r) => {
              const rms =
                Array.isArray(r.rooms) && r.rooms.length > 0
                  ? r.rooms.map((rm) => rm?.roomNumber).filter(Boolean).join(', ')
                  : r.room?.roomNumber || 'TBA';
              const bal = Math.max(0, (Number(r.totalAmount) || 0) - (Number(r.advancePaid) || 0));
              return (
                <View key={r._id} style={[styles.arrivalCard, SHADOWS.card]}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <StatusPill label={`Rm ${rms}`} tone="indigo" />
                      <StatusPill label={r.status} tone={r.status === 'Confirmed' ? 'emerald' : 'amber'} />
                    </View>
                    <Text style={styles.arrivalGuest}>{r.guestName}</Text>
                    <Text style={styles.arrivalMeta}>
                      {r.nights || 1}N • {fmtDate(r.checkInDate, true)} • Bal: {fmtINR(bal)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      hapticTap();
                      navigation.navigate('CheckIn', { reservation: r });
                    }}
                    style={styles.arrivalCheckBtn}
                  >
                    <Text style={styles.arrivalCheckText}>Check-In</Text>
                    <Ionicons name="arrow-forward" size={13} color="#FFF" />
                  </TouchableOpacity>
                </View>
              );
            })}
          </>
        )}

        {/* Active In-House Guests */}
        <SectionTitle
          title={`In-House Guests (${activeStays.length})`}
          actionLabel="View All"
          onAction={() => navigation.navigate('Stays')}
        />

        <View style={styles.filterTabs}>
          {[
            { id: 'all', label: `All (${activeStays.length})` },
            { id: 'overdue', label: `Overdue (${overdueStays.length})` },
            { id: 'dues', label: `Dues (${dueStays.length})` },
          ].map((t) => {
            const active = stayFilter === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => {
                  hapticTap();
                  setStayFilter(t.id);
                }}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {visibleStays.length === 0 ? (
          <EmptyState
            icon="bed-outline"
            title="No stays matching this filter"
            subtitle="Tap Check-In above to admit a walk-in guest or group."
          />
        ) : (
          visibleStays.slice(0, 12).map((s) => {
            const bal = Math.max(0, (Number(s.totalAmount) || 0) - (Number(s.paidAmount) || 0));
            const isOverdue =
              s.status === 'Overdue' || (s.expectedCheckOutDate && new Date(s.expectedCheckOutDate) < now);
            return (
              <TouchableOpacity
                key={s._id}
                onPress={() => {
                  hapticTap();
                  navigation.navigate('StayDetail', { stayId: s._id });
                }}
                activeOpacity={0.85}
                style={[styles.stayRow, SHADOWS.card]}
              >
                <View style={[styles.roomBadge, isOverdue && { backgroundColor: COLORS.rose }]}>
                  <Text style={styles.roomBadgeTop}>RM</Text>
                  <Text style={styles.roomBadgeNum} numberOfLines={1}>
                    {s.room?.roomNumber || '-'}
                  </Text>
                </View>

                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.stayGuest} numberOfLines={1}>
                      {s.guest?.fullName || 'Guest'}
                    </Text>
                    {isOverdue && <StatusPill label="Overdue" tone="rose" />}
                  </View>
                  <Text style={styles.stayMeta}>
                    {s.guest?.mobileNumber || 'No Phone'} • Out: {fmtDate(s.expectedCheckOutDate, true)}
                  </Text>
                  <Text style={[styles.stayBalance, bal > 0 ? { color: COLORS.rose } : { color: COLORS.emerald }]}>
                    {bal > 0 ? `Pending: ${fmtINR(bal)}` : `Paid (${fmtINR(s.totalAmount)})`}
                  </Text>
                </View>

                <View style={styles.stayActions}>
                  {!!s.guest?.mobileNumber && (
                    <>
                      <TouchableOpacity
                        onPress={() => callPhone(s.guest.mobileNumber)}
                        style={styles.iconCircle}
                      >
                        <Ionicons name="call-outline" size={16} color={COLORS.ink} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => openWhatsApp(s.guest.mobileNumber, s.guest.fullName)}
                        style={[styles.iconCircle, { backgroundColor: COLORS.emeraldBg }]}
                      >
                        <Ionicons name="logo-whatsapp" size={16} color={COLORS.emerald} />
                      </TouchableOpacity>
                    </>
                  )}
                  <Ionicons name="chevron-forward" size={18} color={COLORS.mutedLight} />
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      <PropertyPickerModal
        visible={propModal}
        onClose={() => setPropModal(false)}
        hostels={hostels}
        selectedId={selectedPropertyId}
        onSelect={selectProperty}
        allowAll
      />
    </View>
  );
}

const styles = StyleSheet.create({
  notifBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.rose,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  notifBadgeTxt: {
    color: '#FFF',
    fontSize: 9,
    fontWeight: '900',
  },
  quickCheckInBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
  },
  quickCheckInText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '800',
  },
  quickActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  quickActionTxt: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.ink,
  },
  overdueBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.roseBg,
    borderWidth: 1,
    borderColor: COLORS.roseBorder,
    padding: 12,
    borderRadius: 16,
    marginBottom: 14,
  },
  overdueIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FFE4E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overdueTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.rose,
  },
  overdueSub: {
    fontSize: 11.5,
    color: '#9F1239',
    marginTop: 1,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  mixCard: {
    marginTop: 12,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  mixHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  mixTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: COLORS.ink,
  },
  mixSub: {
    fontSize: 11.5,
    color: COLORS.muted,
    marginTop: 2,
  },
  mixStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceAlt,
  },
  mixCol: {
    flex: 1,
    minWidth: '22%',
  },
  mixColLbl: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.muted,
  },
  mixColVal: {
    fontSize: 14,
    fontWeight: '900',
    color: COLORS.ink,
    marginTop: 2,
  },
  arrivalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 9,
  },
  arrivalGuest: {
    fontSize: 14.5,
    fontWeight: '800',
    color: COLORS.ink,
    marginTop: 6,
  },
  arrivalMeta: {
    fontSize: 11.5,
    color: COLORS.muted,
    marginTop: 2,
  },
  arrivalCheckBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  arrivalCheckText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '800',
  },
  filterTabs: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterPillActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.muted,
  },
  filterPillTextActive: {
    color: COLORS.white,
  },
  stayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 9,
  },
  roomBadge: {
    width: 48,
    height: 48,
    borderRadius: 13,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  roomBadgeTop: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#CBD5E1',
  },
  roomBadgeNum: {
    fontSize: 15,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  stayGuest: {
    fontSize: 14.5,
    fontWeight: '800',
    color: COLORS.ink,
    flexShrink: 1,
  },
  stayMeta: {
    fontSize: 11.5,
    color: COLORS.muted,
    marginTop: 2,
  },
  stayBalance: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 3,
  },
  stayActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
