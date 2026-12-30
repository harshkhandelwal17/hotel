import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  api,
  initApiClient,
  saveAuthToken,
  setOnUnauthorized,
  clearMemoryCache,
  hydrateCacheFromStorage,
} from '../config/api';
import { hapticTap } from '../theme/tokens';
import {
  registerDeviceForExpoPushAsync,
  unregisterExpoPushTokenAsync,
  fireLocalSystemNotification,
} from '../services/pushNotifications';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

const USER_CACHE_KEY = 'nxhotel_user_profile';
const HOSTELS_CACHE_KEY = 'nxhotel_hostels_cache';
const SELECTED_PROP_KEY = 'nxhotel_selected_property';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [hostels, setHostels] = useState([]);
  const [selectedPropertyId, setSelectedPropertyId] = useState('ALL');
  const [booting, setBooting] = useState(true);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toastNotification, setToastNotification] = useState(null);
  const topNotifIdRef = useRef(null);
  const toastTimerRef = useRef(null);
  const expoPushTokenRef = useRef(null);

  const loadHostels = useCallback(async () => {
    try {
      const res = await api.get('/api/hostels');
      const list = Array.isArray(res.data?.data) ? res.data.data : [];
      setHostels(list);
      AsyncStorage.setItem(HOSTELS_CACHE_KEY, JSON.stringify(list)).catch(() => {});
      return list;
    } catch (_) {
      return [];
    }
  }, []);

  const logout = useCallback(async () => {
    await unregisterExpoPushTokenAsync(expoPushTokenRef.current);
    expoPushTokenRef.current = null;
    clearMemoryCache();
    await saveAuthToken(null);
    await AsyncStorage.multiRemove([USER_CACHE_KEY, HOSTELS_CACHE_KEY, SELECTED_PROP_KEY]).catch(() => {});
    setUser(null);
    setHostels([]);
    setSelectedPropertyId('ALL');
    setNotifications([]);
    setUnreadCount(0);
    setToastNotification(null);
    topNotifIdRef.current = null;
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      AsyncStorage.multiRemove([USER_CACHE_KEY, HOSTELS_CACHE_KEY]).catch(() => {});
      setUser(null);
      setHostels([]);
    });

    (async () => {
      let fastBooted = false;
      try {
        const [{ token }, savedUserStr, savedHostelsStr, savedProp] = await Promise.all([
          initApiClient(),
          AsyncStorage.getItem(USER_CACHE_KEY),
          AsyncStorage.getItem(HOSTELS_CACHE_KEY),
          AsyncStorage.getItem(SELECTED_PROP_KEY),
          hydrateCacheFromStorage(),
        ]);

        if (savedProp) setSelectedPropertyId(savedProp);
        if (savedHostelsStr) {
          try {
            const parsedH = JSON.parse(savedHostelsStr);
            if (Array.isArray(parsedH)) setHostels(parsedH);
          } catch (_) {}
        }

        if (savedUserStr && token) {
          try {
            const parsedU = JSON.parse(savedUserStr);
            if (parsedU && ['admin', 'receptionist'].includes(parsedU.role)) {
              setUser(parsedU);
              setBooting(false);
              fastBooted = true;
            }
          } catch (_) {}
        }

        if (token) {
          const meRes = await api.get('/api/auth/me', { timeout: 6000 });
          if (meRes.data?.data) {
            const u = meRes.data.data;
            if (!['admin', 'receptionist'].includes(u.role)) {
              await logout();
            } else {
              setUser(u);
              await AsyncStorage.setItem(USER_CACHE_KEY, JSON.stringify(u));
              await loadHostels();
            }
          }
        }
      } catch (err) {
        if (err?.response?.status === 401) {
          await logout();
        }
      } finally {
        if (!fastBooted) setBooting(false);
      }
    })();
  }, [loadHostels, logout]);

  const login = useCallback(async (email, password) => {
    const res = await api.post('/api/auth/login', {
      email: String(email || '').trim(),
      password: String(password || ''),
    });
    const payload = res.data?.data;
    if (!payload?.token) {
      throw new Error('Authentication failed — token missing');
    }
    if (!['admin', 'receptionist'].includes(payload.role)) {
      throw new Error(
        `This mobile app is built for Hotel Admin & Receptionist accounts. Logged-in role "${payload.role}" should use the web portal.`
      );
    }

    await saveAuthToken(payload.token);
    await AsyncStorage.setItem(USER_CACHE_KEY, JSON.stringify(payload));
    setUser(payload);

    const list = await loadHostels();
    if (payload.role === 'receptionist' && list[0]?._id) {
      setSelectedPropertyId(list[0]._id);
    } else if (list.length === 1) {
      setSelectedPropertyId(list[0]._id);
    } else {
      setSelectedPropertyId('ALL');
    }
    return payload;
  }, [loadHostels]);

  const selectProperty = useCallback(async (propId) => {
    const next = propId || 'ALL';
    setSelectedPropertyId(next);
    await AsyncStorage.setItem(SELECTED_PROP_KEY, next).catch(() => {});
  }, []);

  const isAdmin = user?.role === 'admin';
  const isReceptionist = user?.role === 'receptionist';

  // Effective hostel document for feature flags & single-property defaults
  const activeHostel = useMemo(() => {
    if (!hostels.length) return user?.assignedHostel || null;
    if (selectedPropertyId !== 'ALL') {
      return hostels.find((h) => h._id === selectedPropertyId) || hostels[0];
    }
    return hostels[0];
  }, [hostels, selectedPropertyId, user]);

  // Query param string (`?hostel=...` or empty for ALL)
  const hostelQueryParam = useMemo(() => {
    if (isAdmin && selectedPropertyId && selectedPropertyId !== 'ALL') {
      return selectedPropertyId;
    }
    if (isReceptionist && activeHostel?._id) {
      return activeHostel._id;
    }
    return '';
  }, [isAdmin, isReceptionist, selectedPropertyId, activeHostel]);

  const features = useMemo(() => {
    const checkList = selectedPropertyId === 'ALL' ? hostels : (activeHostel ? [activeHostel] : []);
    const anyFlag = (key) => checkList.some((h) => Boolean(h?.[key]));
    return {
      restaurantPos: anyFlag('restaurantPosEnabled'),
      laundry: anyFlag('laundryEnabled'),
      dailyRegister: anyFlag('dailyRegisterEnabled'),
      banquet: anyFlag('banquetEnabled'),
      aiOcr: anyFlag('aiOcrEnabled'),
      whatsappSync: anyFlag('whatsappSyncEnabled'),
      website: checkList.some((h) => h?.websiteEnabled !== false),
    };
  }, [hostels, activeHostel, selectedPropertyId]);

  const dismissToast = useCallback(() => {
    setToastNotification(null);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const refreshNotifications = useCallback(
    async (silentNewToast = false) => {
      if (!user) return;
      try {
        const q = hostelQueryParam ? `&hostel=${hostelQueryParam}` : '';
        const res = await api.get(`/api/notifications?limit=40${q}`);
        const list = Array.isArray(res.data?.data) ? res.data.data : [];
        const cnt = Number(res.data?.unreadCount) || 0;
        setNotifications(list);
        setUnreadCount(cnt);

        const top = list[0];
        if (top && top._id) {
          if (topNotifIdRef.current && topNotifIdRef.current !== top._id && !top.isRead && !silentNewToast) {
            hapticTap('success');
            setToastNotification(top);
            fireLocalSystemNotification({
              title: top.title || '🛎️ NXHotel Alert',
              body: top.message || 'New hotel activity recorded.',
              data: {
                stayId: top.stay?._id || top.stay || top.metadata?.stayId,
                type: top.type,
              },
            });
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => setToastNotification(null), 6500);
          }
          topNotifIdRef.current = top._id;
        }
      } catch (_) {}
    },
    [user, hostelQueryParam]
  );

  useEffect(() => {
    if (!user) return;
    registerDeviceForExpoPushAsync().then((res) => {
      if (res?.token) expoPushTokenRef.current = res.token;
    });
    refreshNotifications(true);
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') {
        refreshNotifications(false);
      }
    }, 20000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refreshNotifications(false);
      }
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [user, refreshNotifications]);

  return (
    <AuthContext.Provider
      value={{
        user,
        booting,
        hostels,
        activeHostel,
        selectedPropertyId,
        hostelQueryParam,
        isAdmin,
        isReceptionist,
        features,
        notifications,
        unreadCount,
        toastNotification,
        dismissToast,
        refreshNotifications,
        login,
        logout,
        loadHostels,
        selectProperty,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
