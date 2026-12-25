import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { api, fetchOpenStays, cachedFetch, getCachedSync, clearMemoryCache } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, fmtINR, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, PrimaryButton, EmptyState, PropertyPickerModal } from '../../components/UI';

const HK_STATES = [
  { id: 'clean', label: 'Clean', tone: 'emerald', icon: 'sparkles-outline' },
  { id: 'dirty', label: 'Dirty', tone: 'rose', icon: 'alert-circle-outline' },
  { id: 'cleaning', label: 'Cleaning', tone: 'amber', icon: 'sync-outline' },
  { id: 'inspected', label: 'Inspected', tone: 'indigo', icon: 'checkmark-done-outline' },
];

export default function RoomsScreen() {
  const navigation = useNavigation();
  const { hostels, activeHostel, selectedPropertyId, hostelQueryParam, isAdmin, selectProperty } = useAuth();
  const [propModal, setPropModal] = useState(false);

  const roomsCacheKey = `rooms:${hostelQueryParam || 'ALL'}`;
  const [rooms, setRooms] = useState(() => getCachedSync(roomsCacheKey) || []);
  const [staysMap, setStaysMap] = useState(() => {
    const cachedSt = getCachedSync(`open_stays:${hostelQueryParam || 'ALL'}:lite`) || [];
    const m = {};
    cachedSt.forEach((s) => {
      const rId = s.room?._id || s.room;
      if (rId) m[String(rId)] = s;
    });
    return m;
  });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all'); // all | available | occupied | dirty | maintenance
  const [refreshing, setRefreshing] = useState(false);

  const [selectedRoom, setSelectedRoom] = useState(null);
  const [busyAction, setBusyAction] = useState(false);

  const loadRooms = useCallback(
    async (force = false) => {
      const q = hostelQueryParam ? `?hostel=${hostelQueryParam}` : '';
      try {
        const [rmListRaw, stList] = await Promise.all([
          cachedFetch(
            roomsCacheKey,
            () => api.get(`/api/rooms${q}`).then((r) => (Array.isArray(r.data?.data) ? r.data.data : [])),
            { ttlMs: 12000, force }
          ),
          fetchOpenStays(hostelQueryParam, { lite: true, force }),
        ]);
        const rmList = Array.isArray(rmListRaw) ? rmListRaw : [];
        const map = {};
        (Array.isArray(stList) ? stList : []).forEach((s) => {
          const rId = s.room?._id || s.room;
          if (rId) map[String(rId)] = s;
        });
        setRooms(rmList.filter((r) => r.status !== 'Inactive'));
        setStaysMap(map);
      } catch (_) {}
    },
    [hostelQueryParam, roomsCacheKey]
  );

  useFocusEffect(
    useCallback(() => {
      loadRooms(false);
    }, [loadRooms])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadRooms(true);
    setRefreshing(false);
  };

  const handleHousekeeping = async (roomId, status) => {
    setBusyAction(true);
    try {
      await api.patch(`/api/rooms/${roomId}/housekeeping`, { housekeepingStatus: status });
      clearMemoryCache('rooms:');
      hapticTap('success');
      setSelectedRoom(null);
      await loadRooms(true);
    } catch (err) {
      Alert.alert('Update Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleMaintenanceToggle = async (room) => {
    setBusyAction(true);
    try {
      if (room.status === 'Maintenance') {
        await api.post(`/api/rooms/${room._id}/maintenance/resolve`);
      } else {
        await api.post(`/api/rooms/${room._id}/maintenance`, { reason: 'Blocked from Mobile Front Desk' });
      }
      clearMemoryCache('rooms:');
      clearMemoryCache('dash:');
      hapticTap('success');
      setSelectedRoom(null);
      await loadRooms(true);
    } catch (err) {
      Alert.alert('Action Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const filtered = rooms.filter((r) => {
    const stay = staysMap[String(r._id)];
    const isOcc = Boolean(r.isOccupied || stay);
    const isMaint = r.status === 'Maintenance';
    const isDirty = (r.housekeepingStatus || 'clean') === 'dirty';

    if (filter === 'available' && (isOcc || isMaint)) return false;
    if (filter === 'occupied' && !isOcc) return false;
    if (filter === 'dirty' && !isDirty) return false;
    if (filter === 'maintenance' && !isMaint) return false;

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const guestName = (stay?.guest?.fullName || '').toLowerCase();
      return (
        String(r.roomNumber || '').toLowerCase().includes(q) ||
        String(r.roomType || '').toLowerCase().includes(q) ||
        guestName.includes(q)
      );
    }
    return true;
  });

  // Group by floor
  const byFloor = filtered.reduce((acc, r) => {
    const fl = r.floor || 'Ground / Main';
    if (!acc[fl]) acc[fl] = [];
    acc[fl].push(r);
    return acc;
  }, {});

  const counts = {
    all: rooms.length,
    available: rooms.filter((r) => !r.isOccupied && !staysMap[String(r._id)] && r.status !== 'Maintenance').length,
    occupied: rooms.filter((r) => r.isOccupied || staysMap[String(r._id)]).length,
    dirty: rooms.filter((r) => (r.housekeepingStatus || 'clean') === 'dirty').length,
    maintenance: rooms.filter((r) => r.status === 'Maintenance').length,
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Live Rooms Matrix"
        subtitle={`${counts.available} Vacant • ${counts.occupied} Occupied • ${counts.dirty} Dirty`}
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
            <Text style={styles.hdrBtnText}>Walk-In</Text>
          </TouchableOpacity>
        }
      />

      <View style={styles.controlsWrap}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={17} color={COLORS.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search room #, type, or guest name..."
            placeholderTextColor={COLORS.mutedLight}
            style={styles.searchInput}
          />
          {!!search && (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={17} color={COLORS.mutedLight} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {[
            { id: 'all', label: `All (${counts.all})` },
            { id: 'available', label: `Vacant (${counts.available})` },
            { id: 'occupied', label: `Occupied (${counts.occupied})` },
            { id: 'dirty', label: `Dirty (${counts.dirty})` },
            { id: 'maintenance', label: `Maint. (${counts.maintenance})` },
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
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{f.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {Object.keys(byFloor).length === 0 ? (
          <EmptyState
            icon="grid-outline"
            title="No rooms match filter"
            subtitle="Clear search or add rooms from Admin -> Manage Rooms."
          />
        ) : (
          Object.entries(byFloor).map(([floorName, floorRooms]) => (
            <View key={floorName} style={{ marginBottom: 18 }}>
              <Text style={styles.floorTitle}>Floor {floorName}</Text>
              <View style={styles.grid}>
                {floorRooms.map((r) => {
                  const stay = staysMap[String(r._id)];
                  const isOcc = Boolean(r.isOccupied || stay);
                  const isMaint = r.status === 'Maintenance';
                  const hk = r.housekeepingStatus || 'clean';

                  const cardTone = isMaint
                    ? { border: COLORS.amberBorder, bg: '#FFFBEB', badge: 'amber', state: 'Maint.' }
                    : isOcc
                    ? { border: '#C7D2FE', bg: '#F5F7FF', badge: 'indigo', state: 'Occupied' }
                    : { border: COLORS.emeraldBorder, bg: '#FFFFFF', badge: 'emerald', state: 'Vacant' };

                  return (
                    <TouchableOpacity
                      key={r._id}
                      onPress={() => {
                        hapticTap();
                        setSelectedRoom(r);
                      }}
                      activeOpacity={0.82}
                      style={[
                        styles.roomCard,
                        SHADOWS.card,
                        { backgroundColor: cardTone.bg, borderColor: cardTone.border },
                      ]}
                    >
                      <View style={styles.roomTop}>
                        <Text style={styles.roomNum}>{r.roomNumber}</Text>
                        <StatusPill label={cardTone.state} tone={cardTone.badge} />
                      </View>
                      <Text style={styles.roomType} numberOfLines={1}>
                        {r.roomType}
                      </Text>

                      {isOcc && stay ? (
                        <Text style={styles.occGuest} numberOfLines={1}>
                          {stay.guest?.fullName || 'Guest'}
                        </Text>
                      ) : (
                        <Text style={styles.roomRate}>{fmtINR(r.price24h)}/24h</Text>
                      )}

                      <View style={styles.hkRow}>
                        <View
                          style={[
                            styles.hkDot,
                            {
                              backgroundColor:
                                hk === 'dirty'
                                  ? COLORS.rose
                                  : hk === 'cleaning'
                                  ? COLORS.amber
                                  : hk === 'inspected'
                                  ? COLORS.accent
                                  : COLORS.emerald,
                            },
                          ]}
                        />
                        <Text style={styles.hkText}>{hk.toUpperCase()}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Room Action Sheet */}
      <Modal
        visible={Boolean(selectedRoom)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedRoom(null)}
      >
        <View style={styles.modalOverlay}>
          {selectedRoom && (
            <View style={styles.modalSheet}>
              <View style={styles.modalHead}>
                <View>
                  <Text style={styles.modalTitle}>
                    Room {selectedRoom.roomNumber} • {selectedRoom.roomType}
                  </Text>
                  <Text style={styles.modalSub}>
                    Floor {selectedRoom.floor || '1'} • Tariff: {fmtINR(selectedRoom.price24h)}/night
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setSelectedRoom(null)} style={styles.closeBtn}>
                  <Ionicons name="close" size={20} color={COLORS.ink} />
                </TouchableOpacity>
              </View>

              {staysMap[String(selectedRoom._id)] ? (
                <PrimaryButton
                  title={`Open Stay Folio (${staysMap[String(selectedRoom._id)].guest?.fullName || 'Guest'})`}
                  icon="receipt-outline"
                  variant="indigo"
                  onPress={() => {
                    const stId = staysMap[String(selectedRoom._id)]._id;
                    setSelectedRoom(null);
                    navigation.navigate('StayDetail', { stayId: stId });
                  }}
                  style={{ marginBottom: 14 }}
                />
              ) : selectedRoom.status !== 'Maintenance' ? (
                <PrimaryButton
                  title="Check-In Guest to This Room"
                  icon="person-add-outline"
                  variant="emerald"
                  onPress={() => {
                    const rm = selectedRoom;
                    setSelectedRoom(null);
                    navigation.navigate('CheckIn', { preselectedRoom: rm });
                  }}
                  style={{ marginBottom: 14 }}
                />
              ) : null}

              <Text style={styles.hkSheetLabel}>Housekeeping Status</Text>
              <View style={styles.hkGrid}>
                {HK_STATES.map((item) => {
                  const isCurrent = (selectedRoom.housekeepingStatus || 'clean') === item.id;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      disabled={busyAction}
                      onPress={() => handleHousekeeping(selectedRoom._id, item.id)}
                      style={[styles.hkBtn, isCurrent && styles.hkBtnActive]}
                    >
                      <Ionicons
                        name={item.icon}
                        size={16}
                        color={isCurrent ? COLORS.white : COLORS.ink}
                      />
                      <Text style={[styles.hkBtnText, isCurrent && { color: COLORS.white }]}>
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {!staysMap[String(selectedRoom._id)] && (
                <PrimaryButton
                  title={
                    selectedRoom.status === 'Maintenance'
                      ? 'Mark Maintenance Resolved (Make Active)'
                      : 'Block Room for Maintenance'
                  }
                  icon="construct-outline"
                  variant="outline"
                  loading={busyAction}
                  onPress={() => handleMaintenanceToggle(selectedRoom)}
                  style={{ marginTop: 14 }}
                />
              )}
            </View>
          )}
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
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
  },
  hdrBtnText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '800',
  },
  controlsWrap: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 10,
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
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: COLORS.surfaceAlt,
  },
  chipActive: {
    backgroundColor: COLORS.primary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.muted,
  },
  chipTextActive: {
    color: '#FFF',
  },
  floorTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  roomCard: {
    width: '48.4%',
    borderRadius: 16,
    padding: 13,
    borderWidth: 1.2,
  },
  roomTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  roomNum: {
    fontSize: 18,
    fontWeight: '900',
    color: COLORS.ink,
  },
  roomType: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  occGuest: {
    fontSize: 12.5,
    fontWeight: '800',
    color: COLORS.accent,
    marginTop: 5,
  },
  roomRate: {
    fontSize: 12.5,
    fontWeight: '800',
    color: COLORS.emerald,
    marginTop: 5,
  },
  hkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 8,
  },
  hkDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  hkText: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.muted,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 34,
  },
  modalHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: COLORS.ink,
  },
  modalSub: {
    fontSize: 12,
    color: COLORS.muted,
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hkSheetLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.muted,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  hkGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  hkBtn: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hkBtnActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  hkBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
});
