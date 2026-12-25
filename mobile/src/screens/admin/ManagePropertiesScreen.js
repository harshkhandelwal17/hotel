import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  Switch,
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  StyleSheet,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { api } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, hapticTap } from '../../theme/tokens';
import { ScreenHeader, InputField, PrimaryButton, PropertyPickerModal } from '../../components/UI';

export default function ManagePropertiesScreen() {
  const navigation = useNavigation();
  const { activeHostel, hostels, selectedPropertyId, selectProperty, loadHostels } = useAuth();
  const [propModal, setPropModal] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const target =
    (selectedPropertyId !== 'ALL' && hostels.find((h) => h._id === selectedPropertyId)) ||
    activeHostel ||
    hostels[0];

  const [name, setName] = useState(target?.name || '');
  const [contactNumber, setContactNumber] = useState(target?.contactNumber || '');
  const [email, setEmail] = useState(target?.email || '');
  const [address, setAddress] = useState(target?.address || '');
  const [city, setCity] = useState(target?.city || '');
  const [checkInTime, setCheckInTime] = useState(target?.checkInTime || '12:00 PM');
  const [checkOutTime, setCheckOutTime] = useState(target?.checkOutTime || '11:00 AM');
  const [upiId, setUpiId] = useState(target?.upiId || '');
  const [upiPayeeName, setUpiPayeeName] = useState(target?.upiPayeeName || '');

  const [gstEnabled, setGstEnabled] = useState(Boolean(target?.gstEnabled));
  const [gstin, setGstin] = useState(target?.gstin || '');
  const [gstRate, setGstRate] = useState(String(target?.gstRate ?? 12));
  const [taxInclusive, setTaxInclusive] = useState(target?.taxInclusive !== false);
  const [autoApplyGstOnCheckin, setAutoApplyGstOnCheckin] = useState(Boolean(target?.autoApplyGstOnCheckin));
  const [invoicePrefix, setInvoicePrefix] = useState(target?.invoicePrefix || 'INV');
  const [nonGstInvoicePrefix, setNonGstInvoicePrefix] = useState(target?.nonGstInvoicePrefix || 'BIL');
  const [billTerms, setBillTerms] = useState(target?.billTerms || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    setName(target.name || '');
    setContactNumber(target.contactNumber || '');
    setEmail(target.email || '');
    setAddress(target.address || '');
    setCity(target.city || '');
    setCheckInTime(target.checkInTime || '12:00 PM');
    setCheckOutTime(target.checkOutTime || '11:00 AM');
    setUpiId(target.upiId || '');
    setUpiPayeeName(target.upiPayeeName || '');
    setGstEnabled(Boolean(target.gstEnabled));
    setGstin(target.gstin || '');
    setGstRate(String(target.gstRate ?? 12));
    setTaxInclusive(target.taxInclusive !== false);
    setAutoApplyGstOnCheckin(Boolean(target.autoApplyGstOnCheckin));
    setInvoicePrefix(target.invoicePrefix || 'INV');
    setNonGstInvoicePrefix(target.nonGstInvoicePrefix || 'BIL');
    setBillTerms(target.billTerms || '');
  }, [target?._id]);

  const handleSave = async () => {
    if (!target?._id) return;
    setSaving(true);
    try {
      await api.put(`/api/hostels/${target._id}`, {
        name: name.trim(),
        contactNumber: contactNumber.trim(),
        email: email.trim(),
        address: address.trim(),
        city: city.trim(),
        checkInTime: checkInTime.trim(),
        checkOutTime: checkOutTime.trim(),
        upiId: upiId.trim(),
        upiPayeeName: upiPayeeName.trim(),
        gstEnabled,
        gstin: gstin.trim().toUpperCase(),
        gstRate: Number(gstRate) || 12,
        taxInclusive,
        autoApplyGstOnCheckin,
        invoicePrefix: invoicePrefix.trim().toUpperCase() || 'INV',
        nonGstInvoicePrefix: nonGstInvoicePrefix.trim().toUpperCase() || 'BIL',
        billTerms: billTerms.trim(),
      });
      await loadHostels();
      hapticTap('success');
      Alert.alert('Saved', `${name} settings updated across all web, invoice & WhatsApp templates!`);
    } catch (err) {
      Alert.alert('Save Failed', err?.response?.data?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Property & Billing Settings"
        subtitle={target?.name || 'Configure Hotel'}
        propertyBadge={hostels.length > 1 ? target?.name : undefined}
        onPropertyPress={hostels.length > 1 ? () => setPropModal(true) : undefined}
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await loadHostels();
                setRefreshing(false);
              }}
            />
          }
        >
        <Text style={styles.sec}>Property Identity</Text>
        <View style={[styles.card, SHADOWS.card]}>
          <InputField label="Hotel Name" value={name} onChangeText={setName} />
          <InputField label="Contact Number" value={contactNumber} onChangeText={setContactNumber} keyboardType="phone-pad" />
          <InputField label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
          <InputField label="City" value={city} onChangeText={setCity} />
          <InputField label="Full Address" value={address} onChangeText={setAddress} multiline />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <InputField label="Check-In Time" value={checkInTime} onChangeText={setCheckInTime} style={{ flex: 1 }} />
            <InputField label="Check-Out Time" value={checkOutTime} onChangeText={setCheckOutTime} style={{ flex: 1 }} />
          </View>
        </View>

        <Text style={styles.sec}>UPI Collection QR</Text>
        <View style={[styles.card, SHADOWS.card]}>
          <InputField label="UPI ID (VPA)" value={upiId} onChangeText={setUpiId} placeholder="hotel@upi" autoCapitalize="none" />
          <InputField label="UPI Payee Name" value={upiPayeeName} onChangeText={setUpiPayeeName} />
        </View>

        <Text style={styles.sec}>GST & Invoice Sequences</Text>
        <View style={[styles.card, SHADOWS.card]}>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.swTitle}>Enable GST Tax Billing</Text>
              <Text style={styles.swSub}>Print Tax Invoices with CGST/SGST & Hotel GSTIN</Text>
            </View>
            <Switch value={gstEnabled} onValueChange={setGstEnabled} />
          </View>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.swTitle}>Tax Inclusive Rates</Text>
              <Text style={styles.swSub}>Room tariff already includes GST by default</Text>
            </View>
            <Switch value={taxInclusive} onValueChange={setTaxInclusive} />
          </View>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.swTitle}>Auto-Apply GST on Check-In</Text>
              <Text style={styles.swSub}>Default Check-In to GST enabled automatically</Text>
            </View>
            <Switch value={autoApplyGstOnCheckin} onValueChange={setAutoApplyGstOnCheckin} />
          </View>

          <InputField label="Hotel GSTIN" value={gstin} onChangeText={setGstin} autoCapitalize="characters" placeholder="23AAAAA0000A1Z5" />
          <InputField label="Default GST Rate (%)" value={gstRate} onChangeText={setGstRate} keyboardType="numeric" />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <InputField label="GST Bill Prefix" value={invoicePrefix} onChangeText={setInvoicePrefix} autoCapitalize="characters" style={{ flex: 1 }} />
            <InputField label="Non-GST Prefix" value={nonGstInvoicePrefix} onChangeText={setNonGstInvoicePrefix} autoCapitalize="characters" style={{ flex: 1 }} />
          </View>
          <InputField label="Invoice Terms & Conditions" value={billTerms} onChangeText={setBillTerms} multiline placeholder="One rule per line..." />
        </View>

        <PrimaryButton title="Save Property Settings" icon="save-outline" variant="indigo" loading={saving} onPress={handleSave} style={{ marginTop: 10 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      <PropertyPickerModal
        visible={propModal}
        onClose={() => setPropModal(false)}
        hostels={hostels}
        selectedId={target?._id}
        onSelect={selectProperty}
        allowAll={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sec: { fontSize: 13, fontWeight: '900', color: COLORS.ink, marginBottom: 8, marginTop: 6 },
  card: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 15, borderWidth: 1, borderColor: COLORS.border, marginBottom: 14 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.surfaceAlt, marginBottom: 10 },
  swTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.ink },
  swSub: { fontSize: 11.5, color: COLORS.muted, marginTop: 1 },
});
