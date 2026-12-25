import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

export const COLORS = {
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceAlt: '#F1F5F9',
  ink: '#0F172A',
  inkSecondary: '#334155',
  muted: '#64748B',
  mutedLight: '#94A3B8',
  border: '#E2E8F0',
  borderDark: '#CBD5E1',

  primary: '#0F172A',
  primarySoft: '#F1F5F9',
  accent: '#4F46E5',
  accentSoft: '#EEF2FF',

  emerald: '#059669',
  emeraldBg: '#ECFDF5',
  emeraldBorder: '#A7F3D0',

  amber: '#D97706',
  amberBg: '#FFFBEB',
  amberBorder: '#FDE68A',

  rose: '#E11D48',
  roseBg: '#FFF1F2',
  roseBorder: '#FECDD3',

  blue: '#2563EB',
  blueBg: '#EFF6FF',
  blueBorder: '#BFDBFE',

  purple: '#7C3AED',
  purpleBg: '#F5F3FF',

  white: '#FFFFFF',
};

export const SHADOWS = {
  card: Platform.select({
    ios: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.06,
      shadowRadius: 12,
    },
    android: {
      elevation: 2,
    },
    default: {},
  }),
  floating: Platform.select({
    ios: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.16,
      shadowRadius: 18,
    },
    android: {
      elevation: 6,
    },
    default: {},
  }),
};

export function fmtINR(val) {
  const n = Math.round(Number(val) || 0);
  return `₹${n.toLocaleString('en-IN')}`;
}

export function fmtDate(d, withTime = false) {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '—';
  if (withTime) {
    return dt.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  }
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export async function hapticTap(type = 'light') {
  try {
    if (type === 'success') {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else if (type === 'error') {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } else {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  } catch (_) {}
}
