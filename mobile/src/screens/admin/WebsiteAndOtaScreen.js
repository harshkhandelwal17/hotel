import React, { useState, useCallback } from 'react';
import { View, Text, ScrollView, Switch, Linking, Alert, RefreshControl, StyleSheet } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { api } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, PrimaryButton, PropertyPickerModal } from '../../components/UI';

export default function WebsiteAndOtaScreen() {
  const navigation = useNavigation();
  const { hostels, activeHostel, selectedPropertyId, hostelQueryParam, isAdmin, selectProperty } = useAuth();

  const [site, setSite] = useState(null);
  const [otaData, setOtaData] = useState(null);
  const [siteDisabledMsg, setSiteDisabledMsg] = useState('');
  const [otaDisabledMsg, setOtaDisabledMsg] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [propModal, setPropModal] = useState(false);

  const effectiveHostelId = hostelQueryParam || activeHostel?._id || hostels?.[0]?._id || '';

  const loadData = useCallback(async () => {
    if (!effectiveHostelId) return;
    const q = `?hostel=${effectiveHostelId}`;
    setSiteDisabledMsg('');
    setOtaDisabledMsg('');

    try {
      const wRes = await api.get(`/api/website/config${q}`);
      const payload = wRes?.data?.data;
      setSite(payload?.website || payload?.site || payload || null);
    } catch (err) {
      setSite(null);
      setSiteDisabledMsg(err?.response?.data?.message || 'Booking website unavailable for this property.');
    }

    try {
      const oRes = await api.get(`/api/ota/config${q}`);
      setOtaData(oRes?.data?.data || null);
    } catch (err) {
      setOtaData(null);
      setOtaDisabledMsg(err?.response?.data?.message || 'OTA Channel Sync unavailable for this property.');
    }
  }, [effectiveHostelId]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const siteUrl = site?.customDomain
    ? `https://${site.customDomain}`
    : site?.slug
    ? `https://nxhotel.nexisparkx.com/site/${site.slug}`
    : '';

  const otaChannels = Array.isArray(otaData?.config?.channels) ? otaData.config.channels : [];
  const activeOtaCount = otaChannels.filter((c) => c.enabled !== false && (c.importUrl || c.enabled)).length;
  const publicIcalUrl = otaData?.publicIcalUrl || '';

  const togglePublish = async (val) => {
    if (!effectiveHostelId) return;
    try {
      await api.put(`/api/website/config?hostel=${effectiveHostelId}`, { isPublished: val });
      hapticTap('success');
      setSite((prev) => ({ ...(prev || {}), isPublished: val }));
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || err.message);
    }
  };

  const handleOtaSync = async () => {
    if (!effectiveHostelId) return;
    setBusy(true);
    try {
      await api.post('/api/ota/sync-incoming', { hostel: effectiveHostelId });
      hapticTap('success');
      Alert.alert('OTA Sync Complete', 'Incoming iCal bookings synchronized with PMS calendar.');
      await loadData();
    } catch (err) {
      Alert.alert('Sync Notice', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Website & OTA Channels"
        subtitle={activeHostel?.name || 'Direct Booking Engine'}
        propertyBadge={activeHostel?.name || 'Select Property'}
        onPropertyPress={isAdmin && hostels.length > 1 ? () => setPropModal(true) : undefined}
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadData();
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={[styles.card, SHADOWS.card]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Text style={styles.title}>Direct Hotel Booking Website</Text>
            {!siteDisabledMsg && (
              <StatusPill label={site?.isPublished ? 'Live' : 'Draft'} tone={site?.isPublished ? 'emerald' : 'amber'} />
            )}
          </View>
          {siteDisabledMsg ? (
            <Text style={styles.sub}>{siteDisabledMsg}</Text>
          ) : (
            <>
              {!!siteUrl && <Text style={styles.url}>{siteUrl}</Text>}

              <View style={styles.swRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.swTitle}>Publish Website Live</Text>
                  <Text style={styles.swSub}>Allow guests to book direct online</Text>
                </View>
                <Switch value={Boolean(site?.isPublished)} onValueChange={togglePublish} />
              </View>

              {!!siteUrl && (
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                  <PrimaryButton
                    title="Open Website"
                    icon="open-outline"
                    variant="indigo"
                    onPress={() => Linking.openURL(siteUrl)}
                    style={{ flex: 1 }}
                  />
                  <PrimaryButton
                    title="Share on WA"
                    icon="logo-whatsapp"
                    variant="emerald"
                    onPress={() =>
                      Linking.openURL(
                        `https://wa.me/?text=${encodeURIComponent(`Book directly at ${activeHostel?.name || 'our hotel'}: ${siteUrl}`)}`
                      )
                    }
                    style={{ flex: 1 }}
                  />
                </View>
              )}
            </>
          )}
        </View>

        <View style={[styles.card, SHADOWS.card]}>
          <Text style={styles.title}>OTA Channel Sync (iCal & Email)</Text>
          {otaDisabledMsg ? (
            <Text style={styles.sub}>{otaDisabledMsg}</Text>
          ) : (
            <>
              <Text style={styles.sub}>
                Configured Feeds: {otaChannels.length} ({activeOtaCount} active)
              </Text>
              {!!publicIcalUrl && (
                <Text style={[styles.url, { marginTop: 8, marginBottom: 4 }]} numberOfLines={2}>
                  Export iCal: {publicIcalUrl}
                </Text>
              )}
              <PrimaryButton
                title="Sync OTA Bookings Now"
                icon="sync-outline"
                loading={busy}
                onPress={handleOtaSync}
                style={{ marginTop: 12 }}
              />
            </>
          )}
        </View>
      </ScrollView>

      <PropertyPickerModal
        visible={propModal}
        onClose={() => setPropModal(false)}
        hostels={hostels}
        selectedId={effectiveHostelId}
        allowAll={false}
        onSelect={(id) => {
          selectProperty(id);
          setPropModal(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: COLORS.border, marginBottom: 14 },
  title: { fontSize: 15.5, fontWeight: '900', color: COLORS.ink },
  url: { fontSize: 12, color: COLORS.accent, fontWeight: '700', marginBottom: 10 },
  sub: { fontSize: 12.5, color: COLORS.muted, marginTop: 4 },
  swRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderTopWidth: 1, borderTopColor: COLORS.surfaceAlt },
  swTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.ink },
  swSub: { fontSize: 11.5, color: COLORS.muted },
});
