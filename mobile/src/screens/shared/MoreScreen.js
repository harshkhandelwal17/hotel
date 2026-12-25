import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Alert, Linking, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { DEFAULT_API_URL } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, SectionTitle, PropertyPickerModal } from '../../components/UI';

function MenuTile({ icon, title, sub, color = COLORS.ink, onPress }) {
  return (
    <TouchableOpacity
      onPress={() => {
        hapticTap();
        onPress();
      }}
      activeOpacity={0.82}
      style={[styles.tile, SHADOWS.card]}
    >
      <View style={[styles.tileIcon, { backgroundColor: `${color}15` }]}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.tileTitle}>{title}</Text>
        {!!sub && <Text style={styles.tileSub}>{sub}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={18} color={COLORS.mutedLight} />
    </TouchableOpacity>
  );
}

export default function MoreScreen() {
  const navigation = useNavigation();
  const { user, hostels, activeHostel, selectedPropertyId, isAdmin, features, unreadCount, selectProperty, logout } = useAuth();
  const [propModal, setPropModal] = useState(false);

  const confirmLogout = () => {
    Alert.alert('Sign Out', 'Are you sure you want to log out of NXHotel?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: logout },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Operations & Settings"
        subtitle={activeHostel?.name || 'NXHotel Property Suite'}
        propertyBadge={selectedPropertyId === 'ALL' && hostels.length > 1 ? `All (${hostels.length})` : activeHostel?.name}
        onPropertyPress={isAdmin && hostels.length > 1 ? () => setPropModal(true) : undefined}
      />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
        {/* User Identity Card */}
        <View style={[styles.profileCard, SHADOWS.card]}>
          <View style={styles.avatar}>
            <Text style={styles.avatarTxt}>{String(user?.name || 'U')[0].toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.userName}>{user?.name}</Text>
            <Text style={styles.userEmail}>{user?.email}</Text>
            <View style={{ marginTop: 6 }}>
              <StatusPill
                label={isAdmin ? 'Hotel Owner / Admin' : 'Front Desk Receptionist'}
                tone={isAdmin ? 'indigo' : 'emerald'}
              />
            </View>
          </View>
        </View>

        <SectionTitle title="Front Desk & Operations" />
        <MenuTile
          icon="notifications-outline"
          title={`Notifications & Alerts${unreadCount > 0 ? ` (${unreadCount} New)` : ''}`}
          sub="Live check-in, checkout, booking & overdue alerts"
          color={unreadCount > 0 ? COLORS.rose : COLORS.primary}
          onPress={() => navigation.navigate('Notifications')}
        />
        <MenuTile
          icon="people-outline"
          title="Guest Directory & Khata"
          sub="Search guest profiles, IDs & settle Khata dues"
          color={COLORS.accent}
          onPress={() => navigation.navigate('Guests')}
        />
        <MenuTile
          icon="cash-outline"
          title="Payments & Collections"
          sub="Cash, UPI, Card & Bank transfer logs"
          color={COLORS.emerald}
          onPress={() => navigation.navigate('Payments')}
        />
        {features.restaurantPos && (
          <MenuTile
            icon="restaurant-outline"
            title="Restaurant & Room Service POS"
            sub="Take table/room orders & post to Folio"
            color={COLORS.amber}
            onPress={() => navigation.navigate('RestaurantPos')}
          />
        )}
        {features.dailyRegister && (
          <MenuTile
            icon="book-outline"
            title="Daily Cash Register (Roznamcha)"
            sub="Opening/Closing balance & petty cash entries"
            color={COLORS.blue}
            onPress={() => navigation.navigate('DailyRegister')}
          />
        )}
        {features.laundry && (
          <MenuTile
            icon="shirt-outline"
            title="Laundry & Linen Tracking"
            sub="Track vendor batches & receive items"
            color={COLORS.purple}
            onPress={() => navigation.navigate('Laundry')}
          />
        )}
        {features.banquet && (
          <MenuTile
            icon="sparkles-outline"
            title="Banquet Halls & Events"
            sub="Event hall bookings & advance tracking"
            color={COLORS.rose}
            onPress={() => navigation.navigate('Banquet')}
          />
        )}

        {/* Hotel Admin Only Management Controls */}
        {isAdmin && (
          <>
            <SectionTitle title="Hotel Admin & Owner Suite" />
            <MenuTile
              icon="bar-chart-outline"
              title="Financial Reports & GST Ledger"
              sub="P&L, Expenses, CGST/SGST & Occupancy ADR/RevPAR"
              color={COLORS.emerald}
              onPress={() => navigation.navigate('AdminReports')}
            />
            <MenuTile
              icon="business-outline"
              title="Property Settings, UPI & GST"
              sub="Configure GSTIN, UPI QR, Invoice prefixes & Check-out rules"
              color={COLORS.accent}
              onPress={() => navigation.navigate('ManageProperties')}
            />
            <MenuTile
              icon="bed-outline"
              title="Manage Rooms & Tariffs"
              sub="Add new rooms, update 12h/24h pricing & GST%"
              color={COLORS.blue}
              onPress={() => navigation.navigate('ManageRooms')}
            />
            <MenuTile
              icon="person-add-outline"
              title="Manage Staff & Accounts"
              sub="Create receptionist logins & reset passwords"
              color={COLORS.amber}
              onPress={() => navigation.navigate('ManageStaff')}
            />
            <MenuTile
              icon="globe-outline"
              title="Direct Hotel Website & OTA Sync"
              sub="View live booking site link, Razorpay & OTA feeds"
              color={COLORS.purple}
              onPress={() => navigation.navigate('WebsiteAndOta')}
            />
          </>
        )}

        <MenuTile
          icon="shield-checkmark-outline"
          title="Privacy Policy & Data Safety"
          sub="View NXHotel PMS camera, KYC & data protection terms"
          color={COLORS.muted}
          onPress={() => Linking.openURL(`${DEFAULT_API_URL.replace(/\/+$/, '')}/privacy-policy`)}
        />

        <TouchableOpacity onPress={confirmLogout} style={styles.logoutBtn} activeOpacity={0.8}>
          <Ionicons name="log-out-outline" size={18} color={COLORS.rose} />
          <Text style={styles.logoutTxt}>Sign Out of NXHotel</Text>
        </TouchableOpacity>
      </ScrollView>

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
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarTxt: { color: '#FFF', fontSize: 22, fontWeight: '900' },
  userName: { fontSize: 16.5, fontWeight: '900', color: COLORS.ink },
  userEmail: { fontSize: 12, color: COLORS.muted, marginTop: 1 },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderRadius: 15,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 9,
  },
  tileIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileTitle: { fontSize: 14, fontWeight: '800', color: COLORS.ink },
  tileSub: { fontSize: 11.5, color: COLORS.muted, marginTop: 2 },
  logoutBtn: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.roseBg,
    borderWidth: 1,
    borderColor: COLORS.roseBorder,
    paddingVertical: 14,
    borderRadius: 14,
  },
  logoutTxt: { fontSize: 14, fontWeight: '800', color: COLORS.rose },
});
