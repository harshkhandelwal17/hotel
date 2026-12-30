import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { api } from '../config/api';

export const ANDROID_ALERT_CHANNEL_ID = 'nxhotel_alerts';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export async function setupNotificationChannel() {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(ANDROID_ALERT_CHANNEL_ID, {
      name: 'Hotel Bookings & Check-In Alerts',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 200, 250],
      lightColor: '#4F46E5',
      sound: 'default',
      enableVibrate: true,
      enableLights: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: false,
    });
  } catch (_) {}
}

export async function registerDeviceForExpoPushAsync() {
  try {
    await setupNotificationChannel();

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      return { granted: false, token: null };
    }

    if (!Device.isDevice) {
      return { granted: true, token: null };
    }

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ||
      Constants.easConfig?.projectId;

    if (!projectId) {
      return { granted: true, token: null };
    }

    const tokenResp = await Notifications.getExpoPushTokenAsync({ projectId });
    const token = tokenResp?.data;
    if (token) {
      await api.post('/api/notifications/register-expo', {
        token,
        platform: Platform.OS,
        deviceName: Device.modelName || Device.deviceName || Platform.OS,
      }).catch(() => {});
    }
    return { granted: true, token: token || null };
  } catch (_) {
    return { granted: false, token: null };
  }
}

export async function unregisterExpoPushTokenAsync(token) {
  if (!token) return;
  try {
    await api.post('/api/notifications/unregister-expo', { token });
  } catch (_) {}
}

export async function fireLocalSystemNotification({ title, body, data = {} }) {
  try {
    await setupNotificationChannel();
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return false;

    await Notifications.scheduleNotificationAsync({
      content: {
        title: title || '🛎️ NXHotel Alert',
        body: body || '',
        sound: 'default',
        data,
        ...(Platform.OS === 'android' ? { channelId: ANDROID_ALERT_CHANNEL_ID, priority: Notifications.AndroidNotificationPriority.MAX } : {}),
      },
      trigger: null,
    });
    return true;
  } catch (_) {
    return false;
  }
}
