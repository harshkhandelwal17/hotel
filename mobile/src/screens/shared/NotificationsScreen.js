import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  Alert,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { formatDistanceToNow } from 'date-fns';
import { api } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { fireLocalSystemNotification } from '../../services/pushNotifications';
import { COLORS, SHADOWS, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, EmptyState } from '../../components/UI';

const TYPE_META = {
  checkin: { icon: 'log-in-outline', color: COLORS.emerald, bg: COLORS.emeraldBg, label: 'Check-In' },
  checkout: { icon: 'log-out-outline', color: COLORS.accent, bg: COLORS.accentSoft, label: 'Check-Out' },
  payment: { icon: 'cash-outline', color: COLORS.emerald, bg: COLORS.emeraldBg, label: 'Payment' },
  reservation: { icon: 'calendar-outline', color: COLORS.blue, bg: COLORS.blueBg, label: 'Booking' },
  booking: { icon: 'calendar-outline', color: COLORS.blue, bg: COLORS.blueBg, label: 'Booking' },
  overdue: { icon: 'warning-outline', color: COLORS.rose, bg: COLORS.roseBg, label: 'Overdue' },
  ota: { icon: 'globe-outline', color: COLORS.purple, bg: '#F3E8FF', label: 'OTA' },
  maintenance: { icon: 'construct-outline', color: COLORS.amber, bg: COLORS.amberBg, label: 'Maint.' },
};

export default function NotificationsScreen() {
  const navigation = useNavigation();
  const { notifications, unreadCount, refreshNotifications } = useAuth();

  const [filter, setFilter] = useState('all'); // all | unread | stay | booking
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      refreshNotifications(true);
    }, [refreshNotifications])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshNotifications(true);
    setRefreshing(false);
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return;
    hapticTap('success');
    try {
      await api.put('/api/notifications/read-all');
      await refreshNotifications(true);
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || err.message);
    }
  };

  const handleTestPush = async () => {
    hapticTap('success');
    await fireLocalSystemNotification({
      title: '🛎️ NXHotel Sound Alert Test',
      body: 'Mobile system tray & sound notifications are active!',
    });
    try {
      const res = await api.post('/api/notifications/test-push');
      if (res?.data?.message) {
        Alert.alert('Push Status', res.data.message);
      }
    } catch (_) {}
  };

  const handleTapNotification = async (item) => {
    hapticTap();
    if (!item.isRead) {
      api.put(`/api/notifications/${item._id}/read`).then(() => refreshNotifications(true)).catch(() => {});
    }

    const stayId = item.stay?._id || item.stay || item.metadata?.stayId;
    if (stayId) {
      navigation.navigate('StayDetail', { stayId: String(stayId) });
      return;
    }

    if (item.type === 'reservation' || item.type === 'booking' || item.type === 'ota') {
      navigation.navigate('MainTabs', { screen: 'Bookings' });
    }
  };

  const handleDelete = (id) => {
    hapticTap();
    api
      .delete(`/api/notifications/${id}`)
      .then(() => refreshNotifications(true))
      .catch((err) => Alert.alert('Error', err?.response?.data?.message || err.message));
  };

  const filtered = (Array.isArray(notifications) ? notifications : []).filter((n) => {
    if (filter === 'unread') return !n.isRead;
    if (filter === 'stay') return ['checkin', 'checkout', 'overdue'].includes(n.type);
    if (filter === 'booking') return ['reservation', 'booking', 'payment', 'ota'].includes(n.type);
    return true;
  });

  const renderItem = ({ item }) => {
    const meta = TYPE_META[item.type] || {
      icon: 'notifications-outline',
      color: COLORS.primary,
      bg: COLORS.surfaceAlt,
      label: item.type || 'Alert',
    };
    const relTime = item.createdAt
      ? formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })
      : '';

    return (
      <TouchableOpacity
        onPress={() => handleTapNotification(item)}
        activeOpacity={0.85}
        style={[
          styles.card,
          SHADOWS.card,
          !item.isRead && { borderColor: '#C7D2FE', backgroundColor: '#F8FAFF' },
        ]}
      >
        <View style={[styles.iconBox, { backgroundColor: meta.bg }]}>
          <Ionicons name={meta.icon} size={20} color={meta.color} />
        </View>

        <View style={{ flex: 1 }}>
          <View style={styles.topRow}>
            <StatusPill label={meta.label} tone={item.type === 'overdue' ? 'rose' : 'indigo'} />
            {!!item.hostel?.name && (
              <Text style={styles.hotelTag} numberOfLines={1}>
                {item.hostel.name}
              </Text>
            )}
            {!item.isRead && <View style={styles.unreadDot} />}
          </View>

          <Text style={styles.title}>{item.title || 'Hotel Activity'}</Text>
          {!!item.message && <Text style={styles.msg}>{item.message}</Text>}
          {!!relTime && <Text style={styles.time}>{relTime}</Text>}
        </View>

        <TouchableOpacity onPress={() => handleDelete(item._id)} style={styles.delBtn}>
          <Ionicons name="trash-outline" size={16} color={COLORS.mutedLight} />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Notifications & Alerts"
        subtitle={`${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}`}
        onBack={() => navigation.goBack()}
        rightAction={
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity onPress={handleTestPush} style={[styles.markBtn, { backgroundColor: COLORS.accent }]}>
              <Ionicons name="notifications-outline" size={14} color="#FFF" />
              <Text style={styles.markBtnTxt}>Test</Text>
            </TouchableOpacity>
            {unreadCount > 0 && (
              <TouchableOpacity onPress={handleMarkAllRead} style={styles.markBtn}>
                <Ionicons name="checkmark-done-outline" size={15} color="#FFF" />
                <Text style={styles.markBtnTxt}>Read All</Text>
              </TouchableOpacity>
            )}
          </View>
        }
      />

      <View style={styles.filterBar}>
        {[
          { id: 'all', label: `All (${notifications.length})` },
          { id: 'unread', label: `Unread (${unreadCount})` },
          { id: 'stay', label: 'Check-In/Out' },
          { id: 'booking', label: 'Bookings & Pay' },
        ].map((f) => {
          const active = filter === f.id;
          return (
            <TouchableOpacity
              key={f.id}
              onPress={() => {
                hapticTap();
                setFilter(f.id);
              }}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipTxt, active && { color: '#FFF' }]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item._id}
        renderItem={renderItem}
        initialNumToRender={14}
        maxToRenderPerBatch={14}
        windowSize={7}
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={
          <EmptyState
            icon="notifications-off-outline"
            title={filter === 'unread' ? 'All caught up!' : 'No notifications yet'}
            subtitle="Check-ins, check-outs, bookings, and overdue alerts will appear here in real time."
          />
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  markBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
  },
  markBtnTxt: { color: '#FFF', fontSize: 12, fontWeight: '800' },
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
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: COLORS.surfaceAlt,
  },
  chipActive: { backgroundColor: COLORS.primary },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.ink },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 9,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  hotelTag: { fontSize: 11, color: COLORS.muted, fontWeight: '700', flex: 1 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.accent },
  title: { fontSize: 14, fontWeight: '800', color: COLORS.ink },
  msg: { fontSize: 12.5, color: COLORS.inkSecondary, marginTop: 3, lineHeight: 17 },
  time: { fontSize: 11, color: COLORS.mutedLight, fontWeight: '600', marginTop: 5 },
  delBtn: { padding: 6 },
});
