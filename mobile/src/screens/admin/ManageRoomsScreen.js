import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  Alert,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { api } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, fmtINR, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, PrimaryButton, InputField } from '../../components/UI';

const ROOM_TYPES = ['Standard Single', 'Standard Double', 'Deluxe', 'Super Deluxe', 'Suite', 'Family Room'];

export default function ManageRoomsScreen() {
  const navigation = useNavigation();
  const { activeHostel, hostelQueryParam } = useAuth();

  const [rooms, setRooms] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  const [roomNumber, setRoomNumber] = useState('');
  const [floor, setFloor] = useState('1');
  const [roomType, setRoomType] = useState('Deluxe');
  const [capacity, setCapacity] = useState('2');
  const [price24h, setPrice24h] = useState('1800');
  const [price12h, setPrice12h] = useState('1200');
  const [gstRate, setGstRate] = useState('');

  const loadRooms = useCallback(async () => {
    try {
      const q = hostelQueryParam ? `?hostel=${hostelQueryParam}` : '';
      const res = await api.get(`/api/rooms${q}`);
      setRooms(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (_) {}
  }, [hostelQueryParam]);

  useFocusEffect(
    useCallback(() => {
      loadRooms();
    }, [loadRooms])
  );

  const openModal = (rm = null) => {
    hapticTap();
    setEditing(rm);
    setRoomNumber(rm?.roomNumber || '');
    setFloor(rm?.floor || '1');
    setRoomType(rm?.roomType || 'Deluxe');
    setCapacity(String(rm?.capacity || 2));
    setPrice24h(String(rm?.price24h || 1800));
    setPrice12h(String(rm?.price12h || 1200));
    setGstRate(rm?.gstRate !== null && rm?.gstRate !== undefined ? String(rm.gstRate) : '');
    setModalOpen(true);
  };

  const handleSave = async () => {
    const hId = editing?.hostel?._id || editing?.hostel || hostelQueryParam || activeHostel?._id;
    if (!hId || !roomNumber.trim()) {
      Alert.alert('Required', 'Room Number is required.');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        hostel: hId,
        roomNumber: roomNumber.trim(),
        floor: floor.trim() || '1',
        roomType,
        capacity: Number(capacity) || 2,
        price24h: Number(price24h) || 0,
        price12h: Number(price12h) || 0,
        gstRate: gstRate.trim() !== '' ? Number(gstRate) : null,
      };
      if (editing) {
        await api.put(`/api/rooms/${editing._id}`, payload);
      } else {
        await api.post('/api/rooms', payload);
      }
      hapticTap('success');
      setModalOpen(false);
      await loadRooms();
    } catch (err) {
      Alert.alert('Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Manage Rooms & Tariffs"
        subtitle={`${rooms.length} configured rooms`}
        onBack={() => navigation.goBack()}
        rightAction={
          <TouchableOpacity onPress={() => openModal(null)} style={styles.hdrBtn}>
            <Ionicons name="add" size={16} color="#FFF" />
            <Text style={styles.hdrBtnTxt}>Add Room</Text>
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
              await loadRooms();
              setRefreshing(false);
            }}
          />
        }
      >
        {rooms.map((rm) => (
          <TouchableOpacity key={rm._id} onPress={() => openModal(rm)} style={[styles.card, SHADOWS.card]}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                <Text style={styles.rmNum}>Room {rm.roomNumber}</Text>
                <StatusPill label={rm.roomType} tone="indigo" />
              </View>
              <Text style={styles.sub}>
                Floor {rm.floor} • Cap {rm.capacity} • 12h: {fmtINR(rm.price12h)} • 24h: {fmtINR(rm.price24h)}
              </Text>
            </View>
            <Ionicons name="create-outline" size={19} color={COLORS.muted} />
          </TouchableOpacity>
        ))}
      </ScrollView>

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <ScrollView style={styles.modalSheet} contentContainerStyle={{ paddingBottom: 30 }}>
            <Text style={styles.modalTitle}>{editing ? `Edit Room ${editing.roomNumber}` : 'Add New Room'}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Room Number *" value={roomNumber} onChangeText={setRoomNumber} style={{ flex: 1 }} />
              <InputField label="Floor" value={floor} onChangeText={setFloor} style={{ flex: 1 }} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {ROOM_TYPES.map((rt) => (
                <TouchableOpacity key={rt} onPress={() => setRoomType(rt)} style={[styles.chip, roomType === rt && styles.chipActive]}>
                  <Text style={[styles.chipTxt, roomType === rt && { color: '#FFF' }]}>{rt}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="24h Tariff (₹)" value={price24h} onChangeText={setPrice24h} keyboardType="numeric" style={{ flex: 1 }} />
              <InputField label="12h Tariff (₹)" value={price12h} onChangeText={setPrice12h} keyboardType="numeric" style={{ flex: 1 }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Max Guests" value={capacity} onChangeText={setCapacity} keyboardType="numeric" style={{ flex: 1 }} />
              <InputField label="Room GST % (Opt)" value={gstRate} onChangeText={setGstRate} keyboardType="numeric" style={{ flex: 1 }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="outline" onPress={() => setModalOpen(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Save Room" variant="indigo" loading={busy} onPress={handleSave} style={{ flex: 1 }} />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  hdrBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.primary, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99 },
  hdrBtnTxt: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface, borderRadius: 15, padding: 14, borderWidth: 1, borderColor: COLORS.border, marginBottom: 9 },
  rmNum: { fontSize: 15.5, fontWeight: '900', color: COLORS.ink },
  sub: { fontSize: 12, color: COLORS.muted, marginTop: 4 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.52)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '85%' },
  modalTitle: { fontSize: 17, fontWeight: '900', color: COLORS.ink, marginBottom: 14 },
  chip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 99, backgroundColor: COLORS.surfaceAlt, marginRight: 7 },
  chipActive: { backgroundColor: COLORS.primary },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.ink },
});
