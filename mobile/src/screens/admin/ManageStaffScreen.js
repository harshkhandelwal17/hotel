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
import { COLORS, SHADOWS, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, PrimaryButton, InputField, EmptyState, PropertyPickerModal } from '../../components/UI';

export default function ManageStaffScreen() {
  const navigation = useNavigation();
  const { hostels, activeHostel, selectedPropertyId, hostelQueryParam, isAdmin, selectProperty } = useAuth();
  const [propModal, setPropModal] = useState(false);

  const [staff, setStaff] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [pwdUser, setPwdUser] = useState(null);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [newPwd, setNewPwd] = useState('');

  const loadStaff = useCallback(async () => {
    try {
      const res = await api.get('/api/users');
      const list = Array.isArray(res.data?.data) ? res.data.data : [];
      setStaff(
        hostelQueryParam
          ? list.filter((u) => String(u.assignedHostel?._id || u.assignedHostel || '') === String(hostelQueryParam))
          : list
      );
    } catch (_) {}
  }, [hostelQueryParam]);

  useFocusEffect(
    useCallback(() => {
      loadStaff();
    }, [loadStaff])
  );

  const handleCreateStaff = async () => {
    const hId = hostelQueryParam || activeHostel?._id;
    if (!hId || !name.trim() || !email.trim() || password.length < 6) {
      Alert.alert('Invalid Details', 'Provide name, email, and minimum 6-char password.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/users', {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        password,
        role: 'receptionist',
        assignedHostel: hId,
      });
      hapticTap('success');
      setAddOpen(false);
      setName('');
      setEmail('');
      setPhone('');
      setPassword('');
      await loadStaff();
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async () => {
    if (!pwdUser || newPwd.trim().length < 6) {
      Alert.alert('Invalid Password', 'Minimum 6 characters required.');
      return;
    }
    setBusy(true);
    try {
      await api.put(`/api/users/${pwdUser._id}/password`, { password: newPwd.trim() });
      hapticTap('success');
      setPwdUser(null);
      setNewPwd('');
      Alert.alert('Updated', 'Staff password changed.');
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = (u) => {
    Alert.alert('Remove Staff', `Delete login for ${u.name}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/api/users/${u._id}`);
            await loadStaff();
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
        title="Manage Front Desk Staff"
        subtitle={`${staff.length} staff logins`}
        propertyBadge={selectedPropertyId === 'ALL' && hostels.length > 1 ? `All (${hostels.length})` : activeHostel?.name}
        onPropertyPress={isAdmin && hostels.length > 1 ? () => setPropModal(true) : undefined}
        onBack={() => navigation.goBack()}
        rightAction={
          <TouchableOpacity onPress={() => setAddOpen(true)} style={styles.hdrBtn}>
            <Ionicons name="add" size={16} color="#FFF" />
            <Text style={styles.hdrBtnTxt}>Add Staff</Text>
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
              await loadStaff();
              setRefreshing(false);
            }}
          />
        }
      >
        {staff.length === 0 ? (
          <EmptyState icon="people-outline" title="No receptionists added yet" subtitle="Tap + Add Staff to create a front desk login." />
        ) : (
          staff.map((u) => (
            <View key={u._id} style={[styles.card, SHADOWS.card]}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <Text style={styles.name}>{u.name}</Text>
                  <StatusPill label={u.role || 'receptionist'} tone="emerald" />
                  {!!u.assignedHostel?.name && <StatusPill label={u.assignedHostel.name} tone="indigo" />}
                </View>
                <Text style={styles.sub}>{u.email}{u.phone ? ` • ${u.phone}` : ''}</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity onPress={() => setPwdUser(u)} style={styles.actBtn}>
                  <Ionicons name="key-outline" size={16} color={COLORS.accent} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleDelete(u)} style={[styles.actBtn, { backgroundColor: COLORS.roseBg }]}>
                  <Ionicons name="trash-outline" size={16} color={COLORS.rose} />
                </TouchableOpacity>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Create Receptionist Login</Text>
            <InputField label="Full Name *" value={name} onChangeText={setName} />
            <InputField label="Email *" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
            <InputField label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
            <InputField label="Password (min 6 chars) *" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="outline" onPress={() => setAddOpen(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Create Login" variant="indigo" loading={busy} onPress={handleCreateStaff} style={{ flex: 1 }} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={Boolean(pwdUser)} transparent animationType="slide" onRequestClose={() => setPwdUser(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Reset Password: {pwdUser?.name}</Text>
            <InputField label="New Password *" value={newPwd} onChangeText={setNewPwd} secureTextEntry autoCapitalize="none" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="outline" onPress={() => setPwdUser(null)} style={{ flex: 1 }} />
              <PrimaryButton title="Update Password" variant="emerald" loading={busy} onPress={handleResetPassword} style={{ flex: 1 }} />
            </View>
          </View>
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
  hdrBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.primary, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99 },
  hdrBtnTxt: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface, borderRadius: 15, padding: 13, borderWidth: 1, borderColor: COLORS.border, marginBottom: 9 },
  name: { fontSize: 14.5, fontWeight: '800', color: COLORS.ink },
  sub: { fontSize: 12, color: COLORS.muted, marginTop: 3 },
  actBtn: { width: 34, height: 34, borderRadius: 10, backgroundColor: COLORS.accentSoft, alignItems: 'center', justifyContent: 'center' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.52)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34 },
  modalTitle: { fontSize: 17, fontWeight: '900', color: COLORS.ink, marginBottom: 14 },
});
