import React, { useRef, useEffect } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { AuthProvider, useAuth } from './src/context/AuthContext';
import { COLORS, SHADOWS, hapticTap } from './src/theme/tokens';

// Auth
import LoginScreen from './src/screens/auth/LoginScreen';

// Shared / Receptionist Screens
import DashboardScreen from './src/screens/shared/DashboardScreen';
import RoomsScreen from './src/screens/shared/RoomsScreen';
import BookingsScreen from './src/screens/shared/BookingsScreen';
import StaysScreen from './src/screens/shared/StaysScreen';
import MoreScreen from './src/screens/shared/MoreScreen';
import CheckInScreen from './src/screens/shared/CheckInScreen';
import StayDetailScreen from './src/screens/shared/StayDetailScreen';
import GuestsScreen from './src/screens/shared/GuestsScreen';
import PaymentsScreen from './src/screens/shared/PaymentsScreen';
import RestaurantPosScreen from './src/screens/shared/RestaurantPosScreen';
import NotificationsScreen from './src/screens/shared/NotificationsScreen';
import { DailyRegisterScreen, LaundryScreen, BanquetScreen } from './src/screens/shared/ServicesScreens';

// Hotel Admin Exclusive Screens
import AdminReportsScreen from './src/screens/admin/AdminReportsScreen';
import ManagePropertiesScreen from './src/screens/admin/ManagePropertiesScreen';
import ManageRoomsScreen from './src/screens/admin/ManageRoomsScreen';
import ManageStaffScreen from './src/screens/admin/ManageStaffScreen';
import WebsiteAndOtaScreen from './src/screens/admin/WebsiteAndOtaScreen';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function MainTabs() {
  const insets = useSafeAreaInsets();
  const { unreadCount } = useAuth();
  const bottomPad = Math.max(insets.bottom, 8);
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        lazy: true,
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.mutedLight,
        tabBarStyle: {
          backgroundColor: COLORS.surface,
          borderTopColor: COLORS.border,
          height: 56 + bottomPad,
          paddingBottom: bottomPad,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
        },
        tabBarIcon: ({ color, size, focused }) => {
          const icons = {
            Dashboard: focused ? 'home' : 'home-outline',
            Rooms: focused ? 'grid' : 'grid-outline',
            Bookings: focused ? 'calendar' : 'calendar-outline',
            Stays: focused ? 'receipt' : 'receipt-outline',
            More: focused ? 'apps' : 'apps-outline',
          };
          return <Ionicons name={icons[route.name] || 'ellipse-outline'} size={21} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Dashboard" component={DashboardScreen} />
      <Tab.Screen name="Rooms" component={RoomsScreen} />
      <Tab.Screen name="Bookings" component={BookingsScreen} />
      <Tab.Screen name="Stays" component={StaysScreen} />
      <Tab.Screen
        name="More"
        component={MoreScreen}
        options={{
          tabBarBadge: unreadCount > 0 ? (unreadCount > 99 ? '99+' : unreadCount) : undefined,
          tabBarBadgeStyle: { backgroundColor: COLORS.rose, color: '#FFF', fontSize: 10, fontWeight: '800' },
        }}
      />
    </Tab.Navigator>
  );
}

function RootNavigator() {
  const { user, booting, isAdmin, toastNotification, dismissToast } = useAuth();
  const insets = useSafeAreaInsets();
  const navRef = useRef(null);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response?.notification?.request?.content?.data || {};
      const stayId = data.stayId;
      if (stayId) {
        navRef.current?.navigate('StayDetail', { stayId: String(stayId) });
      } else if (data.url === '/bookings' || data.type === 'reservation') {
        navRef.current?.navigate('MainTabs', { screen: 'Bookings' });
      } else {
        navRef.current?.navigate('Notifications');
      }
    });
    return () => sub.remove();
  }, []);

  if (booting) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <NavigationContainer ref={navRef}>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {!user ? (
            <Stack.Screen name="Login" component={LoginScreen} />
          ) : (
            <>
              <Stack.Screen name="MainTabs" component={MainTabs} />
              <Stack.Screen name="CheckIn" component={CheckInScreen} />
              <Stack.Screen name="StayDetail" component={StayDetailScreen} />
              <Stack.Screen name="Guests" component={GuestsScreen} />
              <Stack.Screen name="Payments" component={PaymentsScreen} />
              <Stack.Screen name="RestaurantPos" component={RestaurantPosScreen} />
              <Stack.Screen name="Notifications" component={NotificationsScreen} />
              <Stack.Screen name="DailyRegister" component={DailyRegisterScreen} />
              <Stack.Screen name="Laundry" component={LaundryScreen} />
              <Stack.Screen name="Banquet" component={BanquetScreen} />

              {isAdmin && (
                <>
                  <Stack.Screen name="AdminReports" component={AdminReportsScreen} />
                  <Stack.Screen name="ManageProperties" component={ManagePropertiesScreen} />
                  <Stack.Screen name="ManageRooms" component={ManageRoomsScreen} />
                  <Stack.Screen name="ManageStaff" component={ManageStaffScreen} />
                  <Stack.Screen name="WebsiteAndOta" component={WebsiteAndOtaScreen} />
                </>
              )}
            </>
          )}
        </Stack.Navigator>
      </NavigationContainer>

      {user && toastNotification && (
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => {
            hapticTap();
            const stayId = toastNotification.stay?._id || toastNotification.stay || toastNotification.metadata?.stayId;
            dismissToast();
            if (stayId) {
              navRef.current?.navigate('StayDetail', { stayId: String(stayId) });
            } else {
              navRef.current?.navigate('Notifications');
            }
          }}
          style={[styles.toastBanner, SHADOWS.floating, { top: Math.max(insets.top, 12) + 6 }]}
        >
          <View style={styles.toastIcon}>
            <Ionicons name="notifications" size={18} color="#FFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.toastTitle} numberOfLines={1}>{toastNotification.title || 'New Alert'}</Text>
            <Text style={styles.toastMsg} numberOfLines={2}>{toastNotification.message}</Text>
          </View>
          <TouchableOpacity onPress={dismissToast} style={{ padding: 4 }}>
            <Ionicons name="close" size={18} color="#CBD5E1" />
          </TouchableOpacity>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  toastBanner: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 9999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: COLORS.primary,
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: '#334155',
  },
  toastIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastTitle: { color: '#FFF', fontSize: 13, fontWeight: '900' },
  toastMsg: { color: '#CBD5E1', fontSize: 11.5, marginTop: 2 },
});

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="dark" />
        <RootNavigator />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
