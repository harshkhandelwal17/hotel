import React, { useContext, useState, useEffect, useRef, Suspense } from 'react';
import axios from 'axios';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import RouteErrorBoundary from '../common/RouteErrorBoundary';
import { Home, Users, Bed, LogOut, Bell, PlusCircle, Building, CreditCard, BarChart3, Hexagon, ShieldCheck, Menu, X, ShieldAlert, LayoutGrid, CalendarCheck, CalendarRange, Volume2, VolumeX, Phone, BellRing, ChevronDown, Shirt, Keyboard, Search, Globe, CheckCheck, CheckCircle2, Smartphone, Sparkles, MessageSquare, Trash2, KeyRound, BookOpen, UtensilsCrossed, Layers, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import GlobalSearch from '../common/GlobalSearch';
import soundAlert from '../../utils/soundAlert';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { apiCache, prefetchRoute, warmCoreRoutes } from '../../utils/apiCache';

const CommandPalette = lazyWithRetry(() => import('../common/CommandPalette'));
const HotelVoiceAgent = lazyWithRetry(() => import('../common/HotelVoiceAgent'));
const ShortcutsModal = lazyWithRetry(() => import('../common/ShortcutsModal'));
const LanguageSettingsModal = lazyWithRetry(() => import('../common/LanguageSettingsModal'));
const ChangePasswordModal = lazyWithRetry(() => import('../common/ChangePasswordModal'));
const PoliceReportModal = lazyWithRetry(() => import('../../pages/admin/PoliceReportModal'));
import { useLanguage } from '../../context/LanguageContext';
import { COMPANY_SUPPORT } from '../../config/support';
import { getNotificationPermission, requestNotificationPermission, triggerDeviceNotification, playCheckInChime, playCheckOutChime, updatePwaAppBadge, startTitleFlashing, subscribeDeviceToPush } from '../../utils/pwaNotifications';

const AppLayout = ({ children }) => {
  const { user, logout } = useContext(AuthContext);
  const { language, setLanguage, t, isHindi } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [hostels, setHostels] = useState([]);
  const [globalProperty, setGlobalProperty] = useState(localStorage.getItem('adminGlobalProperty') || 'all');
  const [notifications, setNotifications] = useState([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [checkInNotifications, setCheckInNotifications] = useState([]);
  const [unreadCheckInsCount, setUnreadCheckInsCount] = useState(0);
  const [activeNotifTab, setActiveNotifTab] = useState('checkins');
  const [devicePermission, setDevicePermission] = useState(getNotificationPermission());
  const [dismissNotifBanner, setDismissNotifBanner] = useState(false);
  const isInitialNotifLoadRef = useRef(true);
  const lastNotifiedCheckInIdRef = useRef(localStorage.getItem('last_notified_checkin_id') || '');
  const [liveCheckInToast, setLiveCheckInToast] = useState(null);
  const [showPoliceModal, setShowPoliceModal] = useState(false);
  const [policeModalOptions, setPoliceModalOptions] = useState(null);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showLangModal, setShowLangModal] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => localStorage.getItem('nx_sidebar_collapsed') === 'true');
  const [expandOnCompactRoute, setExpandOnCompactRoute] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));
  const userMenuRef = useRef(null);

  const isCompactWorkspaceRoute = ['/pos', '/restaurant', '/admin/website'].some((p) =>
    location.pathname.startsWith(p)
  );
  const effectiveCollapsed = isCompactWorkspaceRoute ? !expandOnCompactRoute : isSidebarCollapsed;

  useEffect(() => {
    setExpandOnCompactRoute(false);
  }, [location.pathname]);

  const toggleSidebarCollapsed = () => {
    if (isCompactWorkspaceRoute) {
      setExpandOnCompactRoute((v) => !v);
      return;
    }
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('nx_sidebar_collapsed', String(next));
      return next;
    });
  };

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOffline = () => setIsOnline(false);
    const onOnline = () => {
      setIsOnline(true);
      apiCache.invalidate();
      fetchCheckInNotifications(true);
      checkCheckoutsRef.current?.(true);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const isMac = typeof window !== 'undefined' && navigator.platform?.toUpperCase().indexOf('MAC') >= 0;

  const lastHostelFetchRef = useRef(0);
  const fetchHostels = (force = false) => {
    if (!user) return;
    const cacheKey = `hostels_list_${user._id || user.id || 'u'}`;
    if (!force && !apiCache.isStale(cacheKey, 60000)) {
      const cached = apiCache.get(cacheKey);
      if (cached) {
        setHostels((prev) => (prev.length === cached.length ? prev : cached));
        return;
      }
    }
    const now = Date.now();
    if (!force && now - lastHostelFetchRef.current < 15000) return;
    lastHostelFetchRef.current = now;
    apiCache
      .fetchDedup(cacheKey, () =>
        axios.get((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + '/api/hostels')
      )
      .then(res => {
        const fetchedHostels = res.data.data || [];
        apiCache.set(cacheKey, fetchedHostels);
        setHostels(prev => {
          try {
            if (JSON.stringify(prev) === JSON.stringify(fetchedHostels)) return prev;
          } catch (_) {}
          return fetchedHostels;
        });

        // Reset globalProperty if it doesn't belong to this admin
        if (globalProperty !== 'all') {
          const isValid = fetchedHostels.some(h => h._id === globalProperty);
          if (!isValid) {
            setGlobalProperty('all');
            localStorage.setItem('adminGlobalProperty', 'all');
            window.dispatchEvent(new Event('propertyChanged'));
          }
        }
      })
      .catch(console.error);
  };

  useEffect(() => {
    fetchHostels(true);
    const onPropChange = () => fetchHostels(true);
    const onFocus = () => fetchHostels(false);
    window.addEventListener('propertyChanged', onPropChange);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('propertyChanged', onPropChange);
      window.removeEventListener('focus', onFocus);
    };
  }, [user]);

  const getTimeAgo = (dateStr) => {
    if (!dateStr) return '';
    const diffSecs = Math.floor((new Date() - new Date(dateStr)) / 1000);
    if (diffSecs < 60) return 'Just now';
    const diffMins = Math.floor(diffSecs / 60);
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays}d ago`;
  };

  const [notifPropertyFilter, setNotifPropertyFilter] = useState('all');

  const lastNotifFetchRef = useRef(0);
  const lastNotifSigRef = useRef('');
  const fetchCheckInNotifications = async (force = false) => {
    if (!user) return;
    if (!force && typeof document !== 'undefined' && document.hidden) return;
    const now = Date.now();
    if (!force && now - lastNotifFetchRef.current < 15000) return;
    lastNotifFetchRef.current = now;
    try {
      const res = await axios.get((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + '/api/notifications?limit=40');
      if (res.data?.success) {
        const list = res.data.data || [];
        const unread = res.data.unreadCount || 0;
        const sig = `${unread}|${list.map((n) => `${n._id}:${n.isRead}`).join(',')}`;
        if (sig !== lastNotifSigRef.current) {
          lastNotifSigRef.current = sig;
          setCheckInNotifications(list);
          setUnreadCheckInsCount(unread);
          updatePwaAppBadge(unread);
        }

        // Detect new unread check-in or checkout notification for mobile alert
        const latestUnread = list.find(n => !n.isRead && (n.type === 'checkin' || n.type === 'checkout'));
        if (latestUnread) {
          const isBrandNew = latestUnread._id !== lastNotifiedCheckInIdRef.current;

          // On initial app open / reload, silently sync last ID so old already-delivered notifications never re-fire
          if (isInitialNotifLoadRef.current) {
            isInitialNotifLoadRef.current = false;
            lastNotifiedCheckInIdRef.current = latestUnread._id;
            localStorage.setItem('last_notified_checkin_id', latestUnread._id);
            return;
          }

          // Alert ONLY when a genuinely new checkin/checkout arrives while app is running
          if (isBrandNew) {
            lastNotifiedCheckInIdRef.current = latestUnread._id;
            localStorage.setItem('last_notified_checkin_id', latestUnread._id);

            // 1. Play appropriate luxury concierge chime
            if (latestUnread.type === 'checkout') {
              playCheckOutChime();
            } else {
              playCheckInChime();
            }

            // 2. Trigger native mobile device / desktop notification with vibration
            triggerDeviceNotification({
              title: latestUnread.title,
              body: latestUnread.message,
              tag: `stay-${latestUnread._id}`,
              data: { url: '/checkouts' }
            });

            // 3. Show instant floating In-App toast banner
            setLiveCheckInToast(latestUnread);
            setTimeout(() => setLiveCheckInToast(null), 9000);

            // 4. Flash browser tab title if backgrounded
            if (typeof document !== 'undefined' && document.hidden) {
              startTitleFlashing(latestUnread.title);
            }
          }
        } else {
          isInitialNotifLoadRef.current = false;
        }
      }
    } catch (err) {
      // quiet fail
    }
  };

  const sseConnectedRef = useRef(false);
  const checkCheckoutsRef = useRef(null);

  useEffect(() => {
    if (!user) return;
    fetchCheckInNotifications(true);
    const interval = setInterval(() => {
      // When real-time SSE stream is healthy, skip intermediate polls to save ~75% idle DB traffic
      if (sseConnectedRef.current) return;
      fetchCheckInNotifications(false);
    }, 25000);
    // Low-frequency safety reconciliation even when SSE is up (every 2 mins)
    const safetyInterval = setInterval(() => fetchCheckInNotifications(false), 120000);
    const onFocus = () => {
      if (!sseConnectedRef.current) fetchCheckInNotifications(false);
    };
    window.addEventListener('focus', onFocus);
    warmCoreRoutes(user?.role);
    return () => {
      clearInterval(interval);
      clearInterval(safetyInterval);
      window.removeEventListener('focus', onFocus);
    };
  }, [user]);

  // Persistent Real-Time Server-Sent Events (SSE) client for multi-desk instant sync
  useEffect(() => {
    if (!user) return;
    const authHeader = axios.defaults.headers.common['Authorization'];
    if (!authHeader) return;

    let cancelled = false;
    let reconnectTimer = null;
    let abortCtrl = null;
    let attempt = 0;

    const connectSse = async () => {
      if (cancelled) return;
      abortCtrl = new AbortController();
      try {
        const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';
        const res = await fetch(`${API_URL}/api/notifications/stream`, {
          headers: { Authorization: authHeader, Accept: 'text/event-stream' },
          signal: abortCtrl.signal
        });
        if (!res.ok || !res.body) throw new Error(`SSE HTTP ${res.status}`);

        sseConnectedRef.current = true;
        attempt = 0;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            if (!frame || frame.startsWith(':')) continue;
            const dataLine = frame.split('\n').find((l) => l.startsWith('data:'));
            if (!dataLine) continue;
            try {
              const payload = JSON.parse(dataLine.slice(5).trim());
              if (payload?.type) {
                if (payload.type === 'pos') apiCache.invalidate('pos_');
                else if (payload.type === 'payment') {
                  apiCache.invalidate('dashboard_');
                  apiCache.invalidate('payments_');
                  apiCache.invalidate('stays_');
                } else if (payload.type === 'checkin' || payload.type === 'checkout' || payload.type === 'stay_changed') {
                  apiCache.invalidate('stays_');
                  apiCache.invalidate('rooms_');
                  apiCache.invalidate('dashboard_');
                } else if (payload.type === 'whatsapp_media') {
                  window.dispatchEvent(new CustomEvent('nxWhatsappMediaArrived', { detail: payload }));
                } else if (payload.type === 'whatsapp_status') {
                  window.dispatchEvent(new CustomEvent('nxWhatsappStatusChanged', { detail: payload }));
                }
                if (payload.notificationCreated) {
                  fetchCheckInNotifications(true);
                  checkCheckoutsRef.current?.(true);
                }
              }
            } catch (_) {}
          }
        }
      } catch (_) {
        // Reconnect gracefully below
      } finally {
        sseConnectedRef.current = false;
        if (!cancelled) {
          const delay = Math.min(30000, 1500 * Math.pow(2, attempt));
          attempt += 1;
          reconnectTimer = setTimeout(connectSse, delay);
        }
      }
    };

    connectSse();
    return () => {
      cancelled = true;
      sseConnectedRef.current = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try { abortCtrl?.abort(); } catch (_) {}
    };
  }, [user]);

  // Sync Web Push device subscription whenever user logs in or page loads with granted permission
  useEffect(() => {
    if (user && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      subscribeDeviceToPush().catch(err => {
        console.warn('[PWA] Push auto-subscribe failed:', err);
      });
    }
  }, [user]);

  const handleMarkCheckInRead = async (id, e) => {
    if (e) e.stopPropagation();
    try {
      await axios.put((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + `/api/notifications/${id}/read`);
      setCheckInNotifications(prev => prev.map(n => n._id === id ? { ...n, isRead: true } : n));
      const nextCount = Math.max(0, unreadCheckInsCount - 1);
      setUnreadCheckInsCount(nextCount);
      updatePwaAppBadge(nextCount);
    } catch (err) {}
  };

  const handleMarkAllCheckInsRead = async () => {
    try {
      await axios.put((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + '/api/notifications/read-all');
      setCheckInNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      setUnreadCheckInsCount(0);
      updatePwaAppBadge(0);
    } catch (err) {}
  };

  const handleDeleteNotification = async (id, e) => {
    if (e) e.stopPropagation();
    const targetNotif = checkInNotifications.find(n => n._id === id);
    try {
      await axios.delete((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + `/api/notifications/${id}`);
      setCheckInNotifications(prev => prev.filter(n => n._id !== id));
      if (!targetNotif || !targetNotif.isRead) {
        const nextCount = Math.max(0, unreadCheckInsCount - 1);
        setUnreadCheckInsCount(nextCount);
        updatePwaAppBadge(nextCount);
      }
    } catch (err) {}
  };

  const [isSendingTestPush, setIsSendingTestPush] = useState(false);

  const handleEnableDeviceAlerts = async () => {
    const res = await requestNotificationPermission();
    setDevicePermission(res);
    if (res === 'granted') {
      await subscribeDeviceToPush(true);
    }
  };

  const handleSendTestPush = async () => {
    setIsSendingTestPush(true);
    try {
      // 1. Force fresh subscription on this device
      await subscribeDeviceToPush(true);

      const token = localStorage.getItem('token');
      const apiBase = import.meta.env.VITE_API_URL || (typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1' ? '' : 'http://127.0.0.1:5001');

      const res = await axios.post(
        `${apiBase}/api/notifications/test-push`,
        {},
        token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
      );

      if (res.data?.success) {
        alert('✅ ' + (res.data.message || 'Test notification sent to your phone!'));
      } else {
        alert('⚠️ ' + (res.data.message || 'No registered device found.'));
      }
    } catch (err) {
      alert('❌ Test push failed: ' + (err.response?.data?.message || err.message));
    } finally {
      setIsSendingTestPush(false);
    }
  };

  const isHostelExpired = (h) => {
    if (!h) return false;
    if (h.isActive === false) return true;
    if (h.planStatus === 'expired') return true;
    if (h.planEndDate && new Date(h.planEndDate) < new Date()) return true;
    return false;
  };

  const assignedHostelId = typeof user?.assignedHostel === 'object' ? user?.assignedHostel?._id : user?.assignedHostel;
  const activeHostel = user?.role === 'receptionist'
    ? (hostels.find(h => h._id === assignedHostelId) || user?.assignedHostel || hostels[0])
    : (globalProperty !== 'all' ? (hostels.find(h => h._id === globalProperty) || hostels[0]) : (hostels[0] || null));

  const isCurrentPropertyExpired =
    globalProperty === 'all' && user?.role === 'admin' && hostels.length > 1
      ? hostels.every(isHostelExpired)
      : isHostelExpired(activeHostel);

  const isFeatureEnabledForUser = (flagKey) =>
    user?.role === 'superadmin' ||
    (user?.role === 'receptionist'
      ? Boolean(activeHostel?.[flagKey])
      : (globalProperty !== 'all' ? Boolean(activeHostel?.[flagKey]) : hostels.some(h => h?.[flagKey])));

  const isDailyRegisterEnabledForUser = isFeatureEnabledForUser('dailyRegisterEnabled');
  const isLaundryEnabledForUser = isFeatureEnabledForUser('laundryEnabled');
  const isRestaurantPosEnabledForUser = isFeatureEnabledForUser('restaurantPosEnabled');
  const isOtaSyncEnabledForUser = isFeatureEnabledForUser('otaSyncEnabled');
  const isAiVoiceEnabledForUser = isFeatureEnabledForUser('aiVoiceEnabled');
  const isBanquetEnabledForUser = isFeatureEnabledForUser('banquetEnabled');
  const isWebsiteEnabledForUser =
    user?.role === 'superadmin' ||
    (user?.role === 'receptionist'
      ? activeHostel?.websiteEnabled !== false
      : (globalProperty !== 'all'
          ? activeHostel?.websiteEnabled !== false
          : hostels.length === 0 || hostels.some(h => h?.websiteEnabled !== false)));

  // Global Keyboard Shortcuts (⌘K / Ctrl+K, single-key navigation & cheatsheet)
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      // 1. Toggle Command Palette with Cmd+K or Ctrl+K (skip on POS where Ctrl+K prints Kitchen KOT)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (e.defaultPrevented || location.pathname.startsWith('/pos') || location.pathname.startsWith('/restaurant')) {
          return;
        }
        e.preventDefault();
        setShowCommandPalette(prev => !prev);
        return;
      }

      // 2. Escape closes open menus/modals
      if (e.key === 'Escape') {
        if (showCommandPalette) setShowCommandPalette(false);
        if (showShortcutsModal) setShowShortcutsModal(false);
        return;
      }

      // Check if user is typing in an input / textarea / select
      const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable;
      if (isInput || showCommandPalette || showShortcutsModal) return;

      // 3. Question mark (?) opens shortcuts guide
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShowShortcutsModal(true);
        return;
      }

      // 4. Standalone single-letter navigation
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'n') {
          e.preventDefault();
          navigate('/checkin');
        } else if (k === 'o') {
          e.preventDefault();
          navigate('/checkouts');
        } else if (k === 'r') {
          e.preventDefault();
          navigate('/rooms');
        } else if (k === 'd') {
          e.preventDefault();
          navigate('/dashboard');
        } else if (k === 'p') {
          e.preventDefault();
          navigate('/payments');
        } else if (k === 'l') {
          if (isLaundryEnabledForUser) {
            e.preventDefault();
            navigate('/laundry');
          }
        } else if (k === 'f') {
          if (user?.role === 'admin' || user?.role === 'superadmin') {
            e.preventDefault();
            navigate('/admin/reports');
          }
        } else if (k === 'g') {
          e.preventDefault();
          navigate('/guests');
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [showCommandPalette, showShortcutsModal, navigate, location.pathname, user?.role, isLaundryEnabledForUser]);

  const [isAlertMuted, setIsAlertMuted] = useState(soundAlert.getMuteState());

  const lastCheckoutAlertSigRef = useRef('');
  useEffect(() => {
    const isReceptionist = user?.role === 'receptionist';

    const checkCheckouts = async (force = false) => {
      if (!user || user.role === 'superadmin') return;
      if (!force && typeof document !== 'undefined' && document.hidden) return;
      try {
        let propQuery = globalProperty !== 'all' ? `&hostel=${globalProperty}` : '';
        const res = await axios.get((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + `/api/stays?status=Active&lite=true${propQuery}`);
        const stays = res.data.data || [];
        const now = new Date();
        const upcoming = [];

        let shouldPlayUpcoming = false;
        let shouldPlayOverdue = false;
        
        stays.forEach(stay => {
          const checkoutDate = new Date(stay.expectedCheckOutDate);
          const diffMs = checkoutDate - now;
          const diffMins = Math.floor(diffMs / 60000);
          
          const roomDisplay = stay.room ? stay.room.roomNumber : 'N/A';
          const guestName = stay.guest ? stay.guest.fullName : 'Unknown Guest';
          const guestPhone = stay.guest?.mobileNumber || '';
          
          // 1. Upcoming checkout (in bell dropdown list)
          if (diffMins <= 30 && diffMins > 0) {
            upcoming.push({ 
              id: stay._id, 
              type: 'warning', 
              title: 'Checkout Soon', 
              text: `${guestName} (Room ${roomDisplay}) checkout in ${diffMins} mins.`,
              phone: guestPhone,
              guestName,
              room: roomDisplay
            });

            // 🛎️ Audio Bell 1: Only for receptionist, exactly 1 time at 10 minutes before checkout
            if (isReceptionist && diffMins <= 10 && !soundAlert.hasAlertRung(stay._id, '10m_upcoming')) {
              shouldPlayUpcoming = true;
              soundAlert.markAlertRung(stay._id, '10m_upcoming');
            }
          } 
          // 2. Overdue checkout (any stay whose expected checkout time has passed)
          else if (diffMins <= 0) {
            const overdueMins = Math.abs(diffMins);
            let timeText = `${overdueMins} mins`;
            if (overdueMins >= 1440) {
              const days = Math.floor(overdueMins / 1440);
              timeText = `${days} day${days > 1 ? 's' : ''}`;
            } else if (overdueMins >= 60) {
              const hrs = Math.floor(overdueMins / 60);
              const mins = overdueMins % 60;
              timeText = mins > 0 ? `${hrs}h ${mins}m` : `${hrs} hours`;
            }

            upcoming.push({ 
              id: stay._id, 
              type: 'danger', 
              title: 'Checkout Overdue', 
              text: `${guestName} (Room ${roomDisplay}) is overdue by ${timeText}!`,
              phone: guestPhone,
              guestName,
              room: roomDisplay
            });

            // 🛎️ Audio Bell 2: Only for receptionist, exactly 1 time when 30 minutes overdue
            if (isReceptionist && overdueMins >= 30 && !soundAlert.hasAlertRung(stay._id, '30m_overdue')) {
              shouldPlayOverdue = true;
              soundAlert.markAlertRung(stay._id, '30m_overdue');
            }
          }
        });
        
        const sig = upcoming.map((u) => `${u.id}:${u.type}:${u.text}`).join('|');
        if (sig !== lastCheckoutAlertSigRef.current) {
          lastCheckoutAlertSigRef.current = sig;
          setNotifications(upcoming);
        }

        // Play the concierge desk bell only for receptionist (double chime for overdue, single chime for 10m upcoming)
        if (isReceptionist) {
          if (shouldPlayOverdue) {
            soundAlert.playHotelBell('double');
          } else if (shouldPlayUpcoming) {
            soundAlert.playHotelBell('single');
          }
        }
      } catch (err) {
        console.error(err);
      }
    };

    checkCheckoutsRef.current = checkCheckouts;
    checkCheckouts(true);
    const interval = setInterval(() => {
      if (!sseConnectedRef.current) checkCheckouts(false);
    }, 30000);
    const safetyInterval = setInterval(() => checkCheckouts(false), 120000);

    const handlePropChange = () => checkCheckouts(true);
    window.addEventListener('propertyChanged', handlePropChange);

    return () => {
      checkCheckoutsRef.current = null;
      clearInterval(interval);
      clearInterval(safetyInterval);
      window.removeEventListener('propertyChanged', handlePropChange);
    };
  }, [globalProperty, user]);

  const toggleSoundMute = () => {
    const muted = soundAlert.toggleMute();
    setIsAlertMuted(muted);
  };

  const handlePropertyChange = (val) => {
    setGlobalProperty(val);
    localStorage.setItem('adminGlobalProperty', val);
    window.dispatchEvent(new Event('propertyChanged')); // simple way to notify
  };

  // 🔒 Plan Expiration Detection
  const [isAdminMenuOpen, setIsAdminMenuOpen] = useState(false);
  const adminMenuRef = useRef(null);
  const [isServicesMenuOpen, setIsServicesMenuOpen] = useState(false);
  const servicesMenuRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (adminMenuRef.current && !adminMenuRef.current.contains(e.target)) {
        setIsAdminMenuOpen(false);
      }
      if (servicesMenuRef.current && !servicesMenuRef.current.contains(e.target)) {
        setIsServicesMenuOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    setIsAdminMenuOpen(false);
    setIsServicesMenuOpen(false);
    setIsUserMenuOpen(false);
  }, [location.pathname]);

  const adminMenuItems = [
    { name: t('nav.financialReports', 'Financials & Reports'), desc: isHindi ? 'रेवेन्यू, कलेक्शन व रिपोर्ट्स' : 'Revenue, collections & PDF', path: '/admin/reports', icon: BarChart3, color: 'text-emerald-600' },
    { name: t('nav.propertySettings', 'Properties'), desc: isHindi ? 'होटल ब्रांचेस मैनेज करें' : 'Manage hotel branches', path: '/admin/hostels', icon: Building, color: 'text-blue-600' },
    { name: t('nav.manageStaff', 'Staff Management'), desc: isHindi ? 'रिसेप्शनिस्ट लॉगिन व राइट्स' : 'Receptionist logins & access', path: '/admin/staff', icon: ShieldCheck, color: 'text-purple-600' },
    { name: t('nav.manageRooms', 'Manage Rooms'), desc: isHindi ? 'कमरे, किराया व टाइप सेटअप' : 'Room setup, pricing & types', path: '/admin/rooms', icon: Bed, color: 'text-amber-600' },
    ...(isWebsiteEnabledForUser ? [{ name: t('nav.hotelWebsite', 'Hotel Website & Razorpay'), desc: isHindi ? 'डायरेक्ट बुकिंग वेबसाइट एडिटर' : 'White-label site & booking engine', path: '/admin/website', icon: Globe, color: 'text-indigo-600' }] : []),
  ];

  const isAdminRouteActive = adminMenuItems.some(item => location.pathname.startsWith(item.path));

  let coreNavItems = [];
  let serviceNavItems = [];
  let navItems = [];
  
  if (user?.role === 'superadmin') {
    coreNavItems = [
      { id: 'superadmin', name: t('nav.superadmin', 'Super Admin'), path: '/superadmin', icon: ShieldAlert }
    ];
    navItems = [...coreNavItems];
  } else {
    coreNavItems = [
      { id: 'dashboard', name: t('nav.dashboard', 'Dashboard'), path: '/dashboard', icon: Home },
      { id: 'checkin', name: isHindi ? 'नया चेक-इन' : 'Check-In', path: '/checkin', icon: PlusCircle },
      { id: 'stays', name: t('nav.stays', 'Stays'), path: '/checkouts', icon: Bed },
      { id: 'rooms', name: t('nav.rooms', 'Rooms'), path: '/rooms', icon: LayoutGrid },
      { id: 'reservations', name: isHindi ? 'एडवांस बुकिंग' : 'Bookings', path: '/reservations', icon: CalendarCheck },
      { id: 'calendar', name: isHindi ? 'रूम कैलेंडर' : 'Room Calendar', path: '/calendar', icon: CalendarRange },
      { id: 'history', name: t('nav.history', 'History'), path: '/guests', icon: Users },
      { id: 'payments', name: t('nav.payments', 'Payments'), path: '/payments', icon: CreditCard },
    ];

    if (isRestaurantPosEnabledForUser) {
      serviceNavItems.push({
        id: 'restaurant',
        name: isHindi ? 'रेस्टोरेंट व पीओएस' : 'Restaurant & POS',
        desc: isHindi ? 'डाइन-इन, रूम सर्विस, KOT व क्विक बिलिंग' : 'Dine-in, Room Service, KOT & Fast Bill',
        path: '/pos',
        icon: UtensilsCrossed,
        bg: 'bg-amber-50',
        border: 'border-amber-100',
        color: 'text-amber-600',
        badge: 'POS',
        badgeClass: 'bg-amber-100 text-amber-800 border border-amber-200'
      });
    }

    if (isDailyRegisterEnabledForUser) {
      serviceNavItems.push({
        id: 'register',
        name: t('nav.register', 'Daily Register'),
        desc: isHindi ? 'सरकारी रजिस्टर, अराइवल व डिपार्चर बही' : 'Official Guest & Police Verification Ledger',
        path: '/register',
        icon: BookOpen,
        bg: 'bg-blue-50',
        border: 'border-blue-100',
        color: 'text-blue-600',
        badge: 'Official',
        badgeClass: 'bg-blue-100 text-blue-800 border border-blue-200'
      });
    }

    if (isBanquetEnabledForUser) {
      serviceNavItems.push({
        id: 'banquet',
        name: isHindi ? 'बैंक्वेट व कॉन्फ्रेंस हॉल' : 'Banquet & Events',
        desc: isHindi ? 'हॉल बुकिंग, पैकेज, कैटरिंग व GST बिलिंग' : 'Halls, Lawns, Packages & Event Billing',
        path: '/banquet',
        icon: Sparkles,
        bg: 'bg-purple-50',
        border: 'border-purple-100',
        color: 'text-purple-600',
        badge: 'Events',
        badgeClass: 'bg-purple-100 text-purple-800 border border-purple-200'
      });
    }

    if (isLaundryEnabledForUser) {
      serviceNavItems.push({
        id: 'laundry',
        name: t('nav.laundry', 'Laundry'),
        desc: isHindi ? 'कपड़े धुलाई, प्रेस व बिलिंग ट्रैकर' : 'Guest wash, dry clean & charge tracker',
        path: '/laundry',
        icon: Shirt,
        bg: 'bg-cyan-50',
        border: 'border-cyan-100',
        color: 'text-cyan-600',
        badge: 'Service',
        badgeClass: 'bg-cyan-100 text-cyan-800 border border-cyan-200'
      });
    }

    if (isOtaSyncEnabledForUser) {
      serviceNavItems.push({
        id: 'ota_sync',
        name: isHindi ? 'ओटीए सिंक (MMT/Booking)' : 'OTA Channel Sync',
        desc: isHindi ? 'MakeMyTrip, Booking.com, Goibibo व iCal 2-Way सिंक' : 'MakeMyTrip, Booking.com & iCal 2-Way Sync',
        path: '/ota-sync',
        icon: Globe,
        bg: 'bg-indigo-50',
        border: 'border-indigo-100',
        color: 'text-indigo-600',
        badge: 'OTA',
        badgeClass: 'bg-indigo-100 text-indigo-800 border border-indigo-200'
      });
    }

    navItems = [...coreNavItems, ...serviceNavItems];

    if (user?.role === 'admin') {
      navItems.push({ id: 'reports', name: t('nav.financialReports', 'Financials'), path: '/admin/reports', icon: BarChart3 });
      navItems.push({ id: 'hostels', name: t('nav.propertySettings', 'Properties'), path: '/admin/hostels', icon: Building });
      navItems.push({ id: 'staff', name: t('nav.manageStaff', 'Staff'), path: '/admin/staff', icon: ShieldCheck });
      navItems.push({ id: 'rooms_admin', name: t('nav.manageRooms', 'Manage Rooms'), path: '/admin/rooms', icon: Bed });
      if (isWebsiteEnabledForUser) {
        navItems.push({ id: 'hotel_website', name: t('nav.hotelWebsite', 'Hotel Website'), path: '/admin/website', icon: Globe });
      }
    }
  }

  const isServicesRouteActive = serviceNavItems.some(item => location.pathname.startsWith(item.path));
  // If no extra services enabled (only payments exists), render directly; otherwise group into Services dropdown
  const shouldGroupServices = serviceNavItems.length > 1;
  const primaryNavItems = user?.role === 'superadmin' ? coreNavItems : (shouldGroupServices ? coreNavItems : [...coreNavItems, ...serviceNavItems]);

  const handleReturnToAdminPortal = () => {
    const returnUrl = localStorage.getItem('impersonateReturnUrl') || '/superadmin';
    const preferSales = returnUrl === '/sales';
    const saToken = preferSales
      ? (localStorage.getItem('salesAdminToken') || localStorage.getItem('superAdminToken'))
      : (localStorage.getItem('superAdminToken') || localStorage.getItem('salesAdminToken'));

    if (saToken) {
      localStorage.setItem('token', saToken);
      if (preferSales && localStorage.getItem('salesAdminToken')) {
        localStorage.removeItem('salesAdminToken');
        if (localStorage.getItem('superAdminToken')) {
          localStorage.setItem('impersonateReturnUrl', '/superadmin');
        } else {
          localStorage.removeItem('impersonateReturnUrl');
        }
      } else {
        localStorage.removeItem('superAdminToken');
        localStorage.removeItem('salesAdminToken');
        localStorage.removeItem('impersonateReturnUrl');
      }
      localStorage.removeItem('user');
      if (window.location.protocol === 'file:') {
        window.location.hash = `#${returnUrl}`;
        window.location.reload();
      } else {
        window.location.href = returnUrl;
      }
    }
  };

  const isImpersonating = !!(localStorage.getItem('superAdminToken') || localStorage.getItem('salesAdminToken'));
  const isSalesMode = localStorage.getItem('impersonateReturnUrl') === '/sales';

  return (
    <div className="min-h-screen bg-[#F9FAFB] flex flex-col font-sans overflow-x-clip w-full max-w-full">
      {!isOnline && (
        <div className="bg-amber-500 text-black text-center px-3 py-1.5 text-xs font-black tracking-wide sticky top-0 z-[1000] shadow-sm">
          ⚠️ Offline Mode — Internet/Wi-Fi disconnect ho gaya hai; reconnect hote hi data sync ho jayega.
        </div>
      )}
      {/* 🛎️ Instant Floating Check-In Notification Banner (Responsive & Mobile Safe) */}
      {liveCheckInToast && (
        <div className="fixed top-3 inset-x-3 sm:inset-x-auto sm:top-4 sm:right-4 sm:w-[380px] z-[999] bg-gray-950/95 backdrop-blur-md text-white p-3 rounded-2xl shadow-2xl border border-emerald-500/50 flex items-start gap-2.5 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center shrink-0 shadow-md">
            <BellRing size={18} className="animate-bounce" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-1.5 py-0.2 bg-emerald-500/20 text-emerald-300 text-[9px] font-black uppercase rounded tracking-tight border border-emerald-500/30 truncate max-w-[150px]">
                {liveCheckInToast.metadata?.hotelName || liveCheckInToast.hostel?.name || 'Hotel'}
              </span>
              <span className="text-[10px] text-gray-400 font-semibold">• Just Now</span>
            </div>
            <p className="text-xs font-black text-white mt-0.5 leading-snug truncate">
              Room {liveCheckInToast.metadata?.roomNumber || 'Room'} • <span className="text-emerald-300">{liveCheckInToast.metadata?.guestName || 'Guest'}</span>
            </p>
            <p className="text-[11px] text-gray-300 font-medium truncate">
              {liveCheckInToast.type === 'checkout' ? (
                <>Settled: <strong className="text-white">₹{Number(liveCheckInToast.metadata?.paidAmount || 0).toLocaleString('en-IN')}</strong></>
              ) : (
                <>
                  Tariff: <strong className="text-white">₹{Number(liveCheckInToast.metadata?.totalAmount || 0).toLocaleString('en-IN')}</strong>
                  {Number(liveCheckInToast.metadata?.paidAmount) > 0 && (
                    <span className="text-emerald-400 font-bold ml-1">
                      (₹{Number(liveCheckInToast.metadata?.paidAmount).toLocaleString('en-IN')} Paid)
                    </span>
                  )}
                </>
              )}
            </p>
          </div>
          <div className="flex flex-col gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setLiveCheckInToast(null);
                navigate('/checkouts');
              }}
              className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-sm active:scale-95"
            >
              View
            </button>
            <button
              type="button"
              onClick={() => setLiveCheckInToast(null)}
              className="text-[11px] text-gray-400 hover:text-white text-center py-0.5 cursor-pointer font-bold"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Floating Prompt on Mobile/Desktop if push notification permission not granted yet */}
      {devicePermission === 'default' && !dismissNotifBanner && (
        <div className="fixed bottom-20 sm:bottom-4 right-3 sm:right-4 left-3 sm:left-auto sm:max-w-md z-[990] bg-slate-950/95 backdrop-blur-md text-white p-3 rounded-2xl shadow-2xl border border-indigo-500/40 flex items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-md">
              <Smartphone size={16} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black text-white leading-tight truncate">Enable Mobile Alerts</p>
              <p className="text-[10px] text-indigo-200 truncate">Receive sound & lock-screen alerts on check-in</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleEnableDeviceAlerts}
              className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-sm active:scale-95"
            >
              Turn On
            </button>
            <button
              type="button"
              onClick={() => setDismissNotifBanner(true)}
              className="p-1 text-gray-400 hover:text-white rounded-lg transition-colors cursor-pointer"
              title="Dismiss"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {isImpersonating && (
        <div className={`px-4 h-[38px] text-xs font-black uppercase tracking-widest flex items-center justify-between shadow-sm z-50 sticky top-0 w-full text-white ${
          isSalesMode ? 'bg-indigo-600' : 'bg-orange-500'
        }`}>
          <span className="truncate mr-2">
            {isSalesMode ? '⚡ Field Demo / Support Mode Active' : '⚠️ Impersonating'}: {user?.name} ({user?.role})
          </span>
          <button onClick={handleReturnToAdminPortal} className="bg-black/20 hover:bg-black/40 px-3 py-1 rounded-lg transition-colors active:scale-95 shrink-0">
            {isSalesMode ? 'Return to Sales Portal' : 'Return to Superadmin'}
          </button>
        </div>
      )}
      {/* Main Responsive Shell: Fixed Viewport-Locked Desktop Sidebar + Clean Slim Topbar */}
      <div className="flex flex-1 min-w-0">
        {/* Desktop & Laptop Left Sidebar — Fixed cleanly to viewport so scrolling never clips top items */}
        <aside
          className={`hidden lg:flex lg:flex-col shrink-0 bg-white border-r border-slate-200/90 lg:fixed lg:left-0 lg:bottom-0 ${
            isImpersonating ? 'lg:top-[38px]' : 'lg:top-0'
          } z-40 transition-all duration-200 select-none ${
            effectiveCollapsed ? 'w-[72px]' : 'w-64'
          }`}
        >
          {/* Sidebar Brand Header */}
          <div className="h-14 sm:h-16 px-4 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
            <Link
              to={user?.role === 'superadmin' ? '/superadmin' : '/dashboard'}
              className={`flex items-center gap-2.5 min-w-0 ${effectiveCollapsed ? 'mx-auto' : ''}`}
              title="NXHotel"
            >
              <img
                src="/logo.png"
                alt="NXHotel Logo"
                className="w-8 h-8 rounded-xl object-contain shadow-2xs shrink-0 bg-white border border-slate-200/80 p-0.5"
              />
              {!effectiveCollapsed && (
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold text-slate-950 text-[17px] tracking-tight leading-tight">
                      NX<span className="text-emerald-600">Hotel</span>
                    </span>
                  </div>
                  <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400 leading-none mt-0.5">
                    {user?.role === 'admin' ? 'Hotel Admin' : user?.role === 'superadmin' ? 'SuperAdmin' : 'Front Desk'}
                  </span>
                </div>
              )}
            </Link>

            {!effectiveCollapsed && (
              <button
                type="button"
                onClick={toggleSidebarCollapsed}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                title="Collapse Sidebar"
              >
                <PanelLeftClose size={16} />
              </button>
            )}
          </div>

          {effectiveCollapsed && (
            <div className="px-2 pt-2.5 flex justify-center shrink-0">
              <button
                type="button"
                onClick={toggleSidebarCollapsed}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                title="Expand Sidebar"
              >
                <PanelLeftOpen size={16} />
              </button>
            </div>
          )}

          {/* Sidebar Scrollable Navigation */}
          <nav className="flex-1 overflow-y-auto px-3 py-3.5 space-y-5 custom-scrollbar">
            {/* Front Desk Section */}
            <div>
              {!effectiveCollapsed && (
                <p className="px-3 text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2">
                  {isHindi ? 'फ्रंट डेस्क' : 'Front Desk'}
                </p>
              )}
              <div className="space-y-1">
                {coreNavItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = location.pathname.startsWith(item.path);
                  return (
                    <Link
                      key={item.id}
                      to={item.path}
                      onMouseEnter={() => prefetchRoute(item.path, globalProperty)}
                      title={item.name}
                      className={`px-3 py-2.5 rounded-xl text-[13.5px] leading-snug transition-all flex items-center gap-3 ${
                        effectiveCollapsed ? 'justify-center px-2' : ''
                      } ${
                        isActive
                          ? 'bg-slate-900 text-white font-bold shadow-xs'
                          : 'text-slate-700 font-semibold hover:text-slate-950 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-white' : item.id === 'checkin' ? 'text-emerald-600' : 'text-slate-400'}`} />
                      {!effectiveCollapsed && <span className="truncate">{item.name}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>

            {/* Services & Operations Section */}
            {user?.role !== 'superadmin' && serviceNavItems.length > 0 && (
              <div className="pt-3 border-t border-slate-100">
                {!effectiveCollapsed && (
                  <p className="px-3 text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2 flex items-center justify-between">
                    <span>{isHindi ? 'सेवाएं व ऑपरेशन्स' : 'Services & Ops'}</span>
                    <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-1.5 py-0.2 rounded-full">
                      {serviceNavItems.length}
                    </span>
                  </p>
                )}
                <div className="space-y-1">
                  {serviceNavItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = location.pathname.startsWith(item.path);
                    return (
                      <Link
                        key={item.id}
                        to={item.path}
                        onMouseEnter={() => prefetchRoute(item.path, globalProperty)}
                        title={item.name}
                        className={`px-3 py-2.5 rounded-xl text-[13.5px] leading-snug transition-all flex items-center justify-between gap-2 ${
                          effectiveCollapsed ? 'justify-center px-2' : ''
                        } ${
                          isActive
                            ? 'bg-slate-900 text-white font-bold shadow-xs'
                            : 'text-slate-700 font-semibold hover:text-slate-950 hover:bg-slate-100'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-white' : item.color || 'text-slate-400'}`} />
                          {!effectiveCollapsed && <span className="truncate">{item.name}</span>}
                        </div>
                        {!effectiveCollapsed && item.badge && !isActive && (
                          <span className={`text-[9.5px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 ${item.badgeClass}`}>
                            {item.badge}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Hotel Administration Section */}
            {user?.role === 'admin' && (
              <div className="pt-3 border-t border-slate-100">
                {!effectiveCollapsed && (
                  <p className="px-3 text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2">
                    {isHindi ? 'मैनेजमेंट' : 'Administration'}
                  </p>
                )}
                <div className="space-y-1">
                  {adminMenuItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = location.pathname.startsWith(item.path);
                    return (
                      <Link
                        key={item.name}
                        to={item.path}
                        title={item.name}
                        className={`px-3 py-2.5 rounded-xl text-[13.5px] leading-snug transition-all flex items-center gap-3 ${
                          effectiveCollapsed ? 'justify-center px-2' : ''
                        } ${
                          isActive
                            ? 'bg-slate-900 text-white font-bold shadow-xs'
                            : 'text-slate-700 font-semibold hover:text-slate-950 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-white' : item.color || 'text-slate-400'}`} />
                        {!effectiveCollapsed && <span className="truncate">{item.name}</span>}
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}
          </nav>

          {/* Pinned Sidebar Footer: Subtle Police Compliance Action */}
          {user && user.role !== 'superadmin' && (
            <div className="p-3 border-t border-slate-100 shrink-0">
              <button
                type="button"
                onClick={() => setShowPoliceModal(true)}
                title={t('nav.policeReport', 'Police Verification Report')}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 bg-indigo-50/80 hover:bg-indigo-100 text-indigo-800 border border-indigo-200/80 rounded-xl text-[13px] font-bold transition-all cursor-pointer ${
                  effectiveCollapsed ? 'justify-center px-2' : ''
                }`}
              >
                <ShieldCheck size={17} className="shrink-0 text-indigo-600" />
                {!effectiveCollapsed && <span className="truncate">{t('nav.policeReport', 'Police Report')}</span>}
              </button>
            </div>
          )}
        </aside>

        {/* Right Main Column: Clean Slim Topbar + Page Content */}
        <div className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${effectiveCollapsed ? 'lg:pl-[72px]' : 'lg:pl-64'}`}>
          {/* Clean, Non-Crowded Top Utility Bar */}
          <header className={`bg-white/95 backdrop-blur-sm sticky ${isImpersonating ? 'top-[38px]' : 'top-0'} z-30 border-b border-slate-200/90 h-14 sm:h-16 px-3 sm:px-6 flex items-center justify-between gap-2 w-full`}>
            {/* Left: Mobile Menu + Brand (below lg) OR Active Property / Route Label (on lg+) */}
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-xl text-slate-600 hover:text-slate-950 hover:bg-slate-100 cursor-pointer shrink-0"
                title="Open Navigation Menu"
              >
                <Menu size={20} />
              </button>

              <Link
                to={user?.role === 'superadmin' ? '/superadmin' : '/dashboard'}
                className="lg:hidden flex items-center gap-2 min-w-0"
              >
                <img src="/logo.png" alt="NXHotel Logo" className="w-8 h-8 rounded-xl object-contain shadow-2xs shrink-0 bg-white border border-slate-200/80 p-0.5" />
                <span className="font-extrabold text-slate-950 text-sm sm:text-base tracking-tight truncate">
                  NX<span className="text-emerald-600">Hotel</span>
                </span>
              </Link>

              {/* Desktop clean page indicator */}
              <div className="hidden lg:flex items-center gap-2.5 min-w-0">
                <span className="text-sm font-extrabold text-slate-900 truncate">
                  {([...coreNavItems, ...serviceNavItems, ...adminMenuItems].find((item) =>
                    location.pathname.startsWith(item.path)
                  )?.name) || (location.pathname.startsWith('/checkin') ? (isHindi ? 'नया चेक-इन' : 'New Check-In') : 'Operations')}
                </span>
                {activeHostel?.name && (
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-bold border border-slate-200 truncate max-w-[200px]">
                    {activeHostel.name}
                  </span>
                )}
              </div>
            </div>

            {/* Right: Search + Police Report (Mobile/Tablet) + Property Selector + Bell + Profile */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              {/* Command Palette Trigger */}
              <button
                type="button"
                onClick={() => setShowCommandPalette(true)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-200/90 hover:border-gray-300 rounded-xl text-xs font-semibold text-gray-600 hover:text-gray-950 transition-all shadow-2xs group cursor-pointer shrink-0"
                title={isHindi ? "सर्च या कमांड (⌘K / Ctrl+K)" : "Search or command (⌘K / Ctrl+K)"}
              >
                <Search size={14} className="text-gray-400 group-hover:text-black transition-colors" />
                <span className="hidden md:inline text-xs font-bold text-gray-500 group-hover:text-black">{t('common.search', 'Search')}</span>
                <kbd className="hidden sm:inline-flex items-center px-1 py-0.2 bg-white border border-gray-200 rounded text-[9px] font-mono font-black text-gray-400 group-hover:text-black shadow-2xs">
                  {isMac ? '⌘K' : '^K'}
                </kbd>
              </button>

              {/* Quick Police Verification Report button (clean & never crowded) */}
              {user && user.role !== 'superadmin' && (
                <button
                  type="button"
                  onClick={() => setShowPoliceModal(true)}
                  className="lg:hidden flex items-center gap-1.5 px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-2xs transition-all active:scale-95 cursor-pointer shrink-0"
                  title={isHindi ? "दैनिक पुलिस सत्यापन रिपोर्ट तैयार करें" : "Generate Daily Police Verification Report"}
                >
                  <ShieldCheck size={14} className="stroke-[2.5]" />
                  <span className="hidden sm:inline">{t('nav.policeReport', 'Police Report')}</span>
                </button>
              )}

              {/* Property Selector for Multi-Property Admins */}
              {user?.role === 'admin' && (
                <select 
                  value={globalProperty} 
                  onChange={e => handlePropertyChange(e.target.value)}
                  className="hidden md:block max-w-[165px] truncate bg-gray-50 border border-gray-200 text-gray-700 text-xs rounded-xl focus:ring-black focus:border-black px-2.5 py-1.5 font-semibold shadow-2xs outline-none shrink-0"
                  title="Filter by Property"
                >
                  <option value="all">🏢 All Properties</option>
                  {hostels.map(h => {
                    const isExp = isHostelExpired(h);
                    return (
                      <option key={h._id} value={h._id}>
                        {h.name} {isExp ? '🔒 (Expired)' : ''}
                      </option>
                    );
                  })}
                </select>
              )}

              {/* 🔔 Unified Notifications & Check-In Alerts Hub */}
              <div className="relative">
                {(() => {
                  const totalUnread = (unreadCheckInsCount || 0) + (notifications.length || 0);
                  const hasCheckInUnread = unreadCheckInsCount > 0;
                  return (
                    <button 
                      onClick={() => setShowNotifications(!showNotifications)}
                      className={`p-2 rounded-xl transition-all relative cursor-pointer ${
                        totalUnread > 0
                          ? hasCheckInUnread
                            ? 'text-emerald-950 bg-emerald-50 hover:bg-emerald-100 ring-1 ring-emerald-200'
                            : 'text-gray-900 bg-red-50 hover:bg-red-100'
                          : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'
                      }`}
                      title={totalUnread > 0 ? `${totalUnread} New Notifications & Alerts` : 'Notifications Hub'}
                    >
                      <Bell size={18} className={totalUnread > 0 ? (hasCheckInUnread ? 'animate-bounce text-emerald-600' : 'animate-pulse text-red-600') : ''} />
                      {totalUnread > 0 && (
                        <span className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 text-white text-[9px] font-black rounded-full border-2 border-white flex items-center justify-center shadow-xs ${
                          hasCheckInUnread ? 'bg-emerald-600 animate-pulse' : 'bg-red-600'
                        }`}>
                          {totalUnread}
                        </span>
                      )}
                    </button>
                  );
                })()}
                
                {showNotifications && (
                  <>
                    {/* Mobile Backdrop Overlay to dismiss on tap */}
                    <div 
                      className="fixed inset-0 bg-black/40 z-40 sm:hidden" 
                      onClick={() => setShowNotifications(false)} 
                    />

                    {/* Notification Dropdown (Fixed & Screen-Safe on Mobile, Absolute on Desktop) */}
                    <div className="fixed inset-x-2 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[420px] max-h-[84vh] bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 overflow-hidden flex flex-col animate-in fade-in slide-in-from-top-2">
                      {/* Header Strip */}
                      <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 bg-gray-50/90 border-b border-gray-100 flex justify-between items-center shrink-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="text-xs sm:text-sm font-black text-gray-900 truncate">Notifications & Alerts</h3>
                          {((unreadCheckInsCount || 0) + (notifications.length || 0)) > 0 && (
                            <span className="text-[10px] font-bold bg-black text-white px-2 py-0.5 rounded-full shrink-0">
                              {(unreadCheckInsCount || 0) + (notifications.length || 0)}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button 
                            onClick={toggleSoundMute}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-black uppercase transition-all cursor-pointer ${
                              isAlertMuted ? 'bg-red-50 text-red-600 hover:bg-red-100' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                            title={isAlertMuted ? "Sound alerts muted. Click to un-mute" : "Sound alerts active. Click to mute"}
                          >
                            {isAlertMuted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                            <span>{isAlertMuted ? 'Muted' : 'Sound On'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Mobile Push Notification Setup Strip */}
                      {devicePermission !== 'granted' ? (
                        <div className="p-2 sm:p-2.5 bg-gradient-to-r from-blue-50 to-indigo-50 border-b border-indigo-100 flex items-center justify-between gap-2 shrink-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                              <Smartphone size={13} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[11px] font-black text-indigo-950 truncate">Enable Mobile Alerts</p>
                              <p className="text-[10px] text-indigo-700 font-medium truncate">Sound & popup on check-in</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleEnableDeviceAlerts}
                            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider shadow-2xs transition-all active:scale-95 shrink-0 cursor-pointer"
                          >
                            Turn On
                          </button>
                        </div>
                      ) : (
                        <div className="px-3.5 py-1.5 bg-emerald-50/70 border-b border-emerald-100 flex items-center justify-between text-[10px] shrink-0">
                          <span className="flex items-center gap-1.5 font-bold text-emerald-800">
                            <CheckCircle2 size={12} className="text-emerald-600 shrink-0" />
                            <span>Mobile Push Alerts Active</span>
                          </span>
                          <button
                            type="button"
                            onClick={handleSendTestPush}
                            disabled={isSendingTestPush}
                            className="text-emerald-800 font-bold bg-emerald-100 hover:bg-emerald-200 border border-emerald-300 px-2 py-0.5 rounded-full text-[9px] transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                            title="Send an immediate test push to this device"
                          >
                            {isSendingTestPush ? 'Sending...' : '🔔 Test Alert'}
                          </button>
                        </div>
                      )}

                      {/* Notification Tabs (Live Activity vs Checkout Due) */}
                      <div className="grid grid-cols-2 p-1 bg-gray-100/80 border-b border-gray-200 text-xs shrink-0">
                        <button
                          type="button"
                          onClick={() => setActiveNotifTab('checkins')}
                          className={`py-1.5 px-2 rounded-lg font-black transition-all flex items-center justify-center gap-1 cursor-pointer truncate ${
                            activeNotifTab === 'checkins'
                              ? 'bg-white text-gray-950 shadow-xs'
                              : 'text-gray-500 hover:text-gray-900'
                          }`}
                        >
                          <span className="truncate">🛎️ Check-Ins</span>
                          {unreadCheckInsCount > 0 && (
                            <span className="px-1.5 py-0.2 bg-emerald-600 text-white text-[9px] font-black rounded-full animate-pulse shrink-0">
                              {unreadCheckInsCount}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveNotifTab('checkouts')}
                          className={`py-1.5 px-2 rounded-lg font-black transition-all flex items-center justify-center gap-1 cursor-pointer truncate ${
                            activeNotifTab === 'checkouts'
                              ? 'bg-white text-gray-950 shadow-xs'
                              : 'text-gray-500 hover:text-gray-900'
                          }`}
                        >
                          <span className="truncate">🚪 Checkout Due</span>
                          {notifications.length > 0 && (
                            <span className="px-1.5 py-0.2 bg-red-600 text-white text-[9px] font-black rounded-full shrink-0">
                              {notifications.length}
                            </span>
                          )}
                        </button>
                      </div>

                      {/* Tab 1: Live Activity (Check-Ins & Check-Outs) */}
                      {activeNotifTab === 'checkins' && (
                        <div className="flex-1 overflow-y-auto min-h-0 flex flex-col">
                          <div className="px-3 py-1.5 sm:px-3.5 sm:py-2 bg-gray-50/50 border-b border-gray-100 flex items-center justify-between text-[11px] shrink-0">
                            <span className="text-gray-500 font-semibold truncate">Live activity across properties</span>
                            {unreadCheckInsCount > 0 && (
                              <button
                                type="button"
                                onClick={handleMarkAllCheckInsRead}
                                className="text-blue-600 hover:text-blue-800 font-bold flex items-center gap-1 cursor-pointer shrink-0 ml-2"
                              >
                                <CheckCheck size={12} /> Mark all read
                              </button>
                            )}
                          </div>

                          {/* Multi-Property Filter Pills if user owns multiple hotels */}
                          {hostels.length > 1 && (
                            <div className="px-3 py-1.5 bg-gray-50 border-b border-gray-100 flex items-center gap-1 overflow-x-auto text-[10px] no-scrollbar shrink-0">
                              <button
                                type="button"
                                onClick={() => setNotifPropertyFilter('all')}
                                className={`px-2 py-0.5 rounded-full font-bold whitespace-nowrap transition-all cursor-pointer ${
                                  notifPropertyFilter === 'all'
                                    ? 'bg-black text-white'
                                    : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
                                }`}
                              >
                                All Hotels
                              </button>
                              {hostels.map(h => (
                                <button
                                  key={h._id}
                                  type="button"
                                  onClick={() => setNotifPropertyFilter(h._id)}
                                  className={`px-2 py-0.5 rounded-full font-bold whitespace-nowrap transition-all cursor-pointer ${
                                    notifPropertyFilter === h._id
                                      ? 'bg-blue-600 text-white'
                                      : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
                                  }`}
                                >
                                  {h.name}
                                </button>
                              ))}
                            </div>
                          )}

                          {(() => {
                            const filtered = notifPropertyFilter === 'all'
                              ? checkInNotifications
                              : checkInNotifications.filter(n => (n.hostel?._id || n.hostel) === notifPropertyFilter);

                            if (filtered.length === 0) {
                              return (
                                <div className="p-8 text-center text-gray-400 space-y-1 my-auto">
                                  <Sparkles size={24} className="mx-auto text-gray-300 stroke-[1.5]" />
                                  <p className="text-xs font-bold text-gray-600">No Notifications Yet</p>
                                  <p className="text-[11px] text-gray-400">When any of your hotel properties checks in or checks out a guest, you will be notified here instantly.</p>
                                </div>
                              );
                            }

                            return (
                              <div className="divide-y divide-gray-100 flex-1 overflow-y-auto">
                                {filtered.map((notif) => {
                                  const meta = notif.metadata || {};
                                  const hotelName = meta.hotelName || notif.hostel?.name || 'Hotel';
                                  const isUnread = !notif.isRead;
                                  const isCheckout = notif.type === 'checkout';
                                  const cleanPhone = (meta.guestPhone || '').replace(/[^0-9]/g, '');

                                  return (
                                    <div 
                                      key={notif._id} 
                                      onClick={(e) => {
                                        handleMarkCheckInRead(notif._id, e);
                                        setShowNotifications(false);
                                        navigate('/checkouts');
                                      }}
                                      className={`p-2.5 sm:p-3 transition-colors cursor-pointer flex items-start justify-between gap-2 hover:bg-gray-50 ${
                                        isUnread ? (isCheckout ? 'bg-amber-50/40' : 'bg-emerald-50/40') : 'bg-white'
                                      }`}
                                    >
                                      <div className="flex items-start gap-2 min-w-0 flex-1">
                                        <div className="mt-1">
                                          <span className={`block w-2 h-2 rounded-full ${
                                            isUnread 
                                              ? (isCheckout ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500 animate-pulse') 
                                              : 'bg-gray-300'
                                          }`}></span>
                                        </div>
                                        <div className="min-w-0 flex-1 space-y-0.5">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="px-1.5 py-0.2 bg-blue-100 text-blue-800 text-[9px] font-black uppercase rounded tracking-tight truncate max-w-[120px]">
                                              {hotelName}
                                            </span>
                                            <span className={`px-1.5 py-0.2 text-[9px] font-black uppercase rounded tracking-tight ${
                                              isCheckout ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                                            }`}>
                                              {isCheckout ? 'Checkout' : 'Check-In'}
                                            </span>
                                            <span className="text-[10px] text-gray-400 font-medium">
                                              {getTimeAgo(notif.createdAt)}
                                            </span>
                                          </div>
                                          <p className="text-xs font-bold text-gray-900 leading-snug truncate">
                                            Room {meta.roomNumber || 'Room'} • <span className="text-gray-950 font-black">{meta.guestName || 'Guest'}</span>
                                          </p>
                                          <p className="text-[11px] text-gray-600 font-medium truncate">
                                            {isCheckout ? (
                                              <>Settled: <strong className="text-gray-900">₹{Number(meta.paidAmount || 0).toLocaleString('en-IN')}</strong></>
                                            ) : (
                                              <>
                                                Tariff: <strong className="text-gray-900">₹{Number(meta.totalAmount || 0).toLocaleString('en-IN')}</strong>
                                                {Number(meta.paidAmount) > 0 && (
                                                  <span className="text-emerald-700 font-bold ml-1">
                                                    (₹{Number(meta.paidAmount).toLocaleString('en-IN')} Paid)
                                                  </span>
                                                )}
                                              </>
                                            )}
                                          </p>
                                        </div>
                                      </div>

                                      {/* Action Shortcuts: Call, WhatsApp, Delete */}
                                      <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
                                        {cleanPhone && (
                                          <>
                                            <a
                                              href={`tel:${cleanPhone}`}
                                              onClick={(e) => e.stopPropagation()}
                                              className="p-1.5 text-gray-400 hover:text-emerald-600 rounded-lg hover:bg-emerald-50 transition-colors"
                                              title={`Call ${meta.guestName}`}
                                            >
                                              <Phone size={12} />
                                            </a>
                                            <a
                                              href={`https://wa.me/91${cleanPhone.slice(-10)}`}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              onClick={(e) => e.stopPropagation()}
                                              className="p-1.5 text-gray-400 hover:text-green-600 rounded-lg hover:bg-green-50 transition-colors"
                                              title={`WhatsApp ${meta.guestName}`}
                                            >
                                              <MessageSquare size={12} />
                                            </a>
                                          </>
                                        )}
                                        <button
                                          type="button"
                                          onClick={(e) => handleDeleteNotification(notif._id, e)}
                                          className="p-1.5 text-gray-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
                                          title="Delete notification"
                                        >
                                          <Trash2 size={12} />
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </div>
                      )}

                      {/* Tab 2: Overdue Checkouts */}
                      {activeNotifTab === 'checkouts' && (
                        <div className="flex-1 overflow-y-auto min-h-0">
                          {notifications.length === 0 ? (
                            <div className="p-8 text-center text-gray-500 text-sm">No checkout alerts right now. All guests on schedule!</div>
                          ) : (
                            <div className="divide-y divide-gray-100">
                              {notifications.map((notif, idx) => (
                                <div 
                                  key={idx} 
                                  className={`p-3 sm:p-3.5 transition-colors flex items-center justify-between gap-2.5 ${notif.type === 'danger' ? 'bg-red-50/40' : 'bg-orange-50/40'}`}
                                >
                                  <Link 
                                    to="/checkouts" 
                                    onClick={() => setShowNotifications(false)}
                                    className="flex items-start gap-2 min-w-0 flex-1"
                                  >
                                    <div className={`mt-1 w-2 h-2 rounded-full flex-shrink-0 ${notif.type === 'danger' ? 'bg-red-500 animate-pulse' : 'bg-orange-400'}`}></div>
                                    <div className="min-w-0 flex-1">
                                      <p className={`text-[10px] font-black uppercase tracking-wider ${notif.type === 'danger' ? 'text-red-700' : 'text-orange-700'}`}>{notif.title}</p>
                                      <p className="text-xs font-bold text-gray-800 leading-snug truncate">{notif.text}</p>
                                    </div>
                                  </Link>

                                  {notif.phone && (
                                    <a 
                                      href={`tel:${notif.phone}`}
                                      className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider shadow-sm active:scale-95 transition-all shrink-0"
                                      title={`Call ${notif.guestName} (${notif.phone})`}
                                      onClick={e => e.stopPropagation()}
                                    >
                                      <Phone size={10} className="stroke-[2.5]" />
                                      <span>Call</span>
                                    </a>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* ─── Unified Account & Settings Dropdown ─── */}
              <div className="relative shrink-0" ref={userMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                  className="flex items-center gap-2 p-1 sm:px-2.5 sm:py-1.5 rounded-xl hover:bg-gray-100 transition-colors cursor-pointer border border-transparent hover:border-gray-200"
                  title={`${user?.name} (${user?.role})`}
                >
                  <div className="h-8 w-8 rounded-full bg-gradient-to-tr from-gray-900 to-gray-700 text-white shadow-2xs flex items-center justify-center font-black text-xs uppercase shrink-0">
                    {user?.name?.charAt(0) || 'U'}
                  </div>
                  <div className="text-left hidden xl:block min-w-0 max-w-[120px]">
                    <p className="text-xs font-bold text-gray-900 leading-tight truncate">{user?.name}</p>
                    <p className="text-[10px] font-semibold text-gray-400 capitalize truncate">{user?.role}</p>
                  </div>
                  <ChevronDown size={13} className={`text-gray-400 transition-transform duration-200 hidden sm:block ${isUserMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {isUserMenuOpen && (
                  <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl shadow-2xl border border-gray-100 py-2 z-50 animate-in fade-in slide-in-from-top-2">
                    {/* User Info Header */}
                    <div className="px-4 py-3 border-b border-gray-100">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-full bg-gray-900 text-white flex items-center justify-center font-black text-sm uppercase shrink-0">
                          {user?.name?.charAt(0) || 'U'}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-black text-gray-900 truncate">{user?.name}</p>
                          <p className="text-xs text-gray-500 font-medium capitalize truncate">{user?.role} • {activeHostel?.name || 'NXHotel'}</p>
                        </div>
                      </div>
                    </div>

                    {/* Language Switch Segment */}
                    <div className="px-3.5 py-2.5 border-b border-gray-100">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-gray-400 flex items-center gap-1">
                          <Globe size={11} className="text-indigo-600" />
                          <span>{isHindi ? 'सिस्टम भाषा' : 'Display Language'}</span>
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1 bg-gray-100 p-1 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setLanguage('en')}
                          className={`py-1.5 text-xs font-bold rounded-lg transition-all text-center cursor-pointer ${
                            language === 'en'
                              ? 'bg-white text-gray-950 shadow-2xs font-black'
                              : 'text-gray-600 hover:text-gray-950'
                          }`}
                        >
                          English
                        </button>
                        <button
                          type="button"
                          onClick={() => setLanguage('hi')}
                          className={`py-1.5 text-xs font-bold rounded-lg transition-all text-center cursor-pointer ${
                            language === 'hi'
                              ? 'bg-white text-gray-950 shadow-2xs font-black'
                              : 'text-gray-600 hover:text-gray-950'
                          }`}
                        >
                          हिंदी
                        </button>
                      </div>
                    </div>

                    {/* Quick Operations */}
                    <div className="py-1">
                      {user?.role !== 'superadmin' && (
                        <button
                          type="button"
                          onClick={() => { setIsUserMenuOpen(false); setShowPoliceModal(true); }}
                          className="w-full flex items-center gap-3 px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 hover:text-indigo-600 transition-colors text-left cursor-pointer"
                        >
                          <ShieldCheck size={15} className="text-indigo-600 shrink-0" />
                          <span>{t('nav.policeReport', 'Police Verification Report')}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => { setIsUserMenuOpen(false); setShowShortcutsModal(true); }}
                        className="w-full flex items-center justify-between px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 hover:text-black transition-colors text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-3">
                          <Keyboard size={15} className="text-gray-500 shrink-0" />
                          <span>{isHindi ? 'कीबोर्ड शॉर्टकट्स' : 'Keyboard Shortcuts'}</span>
                        </div>
                        <kbd className="px-1.5 py-0.5 bg-gray-100 border border-gray-200 rounded text-[10px] font-mono text-gray-500">?</kbd>
                      </button>

                      <button
                        type="button"
                        onClick={() => { setIsUserMenuOpen(false); setShowCommandPalette(true); }}
                        className="w-full flex items-center justify-between px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 hover:text-black transition-colors text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-3">
                          <Search size={15} className="text-gray-500 shrink-0" />
                          <span>{isHindi ? 'कमांड पैलेट' : 'Command Palette'}</span>
                        </div>
                        <kbd className="px-1.5 py-0.5 bg-gray-100 border border-gray-200 rounded text-[10px] font-mono text-gray-500">{isMac ? '⌘K' : '^K'}</kbd>
                      </button>
                    </div>

                    {/* Password & Security */}
                    <div className="border-t border-gray-100 pt-1 mt-1">
                      <button
                        type="button"
                        onClick={() => { setIsUserMenuOpen(false); setShowChangePasswordModal(true); }}
                        className="w-full flex items-center gap-3 px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 hover:text-black transition-colors text-left cursor-pointer"
                      >
                        <KeyRound size={15} className="text-amber-600 shrink-0" />
                        <span>{isHindi ? 'पासवर्ड बदलें (सुरक्षा)' : 'Change Password'}</span>
                      </button>
                    </div>

                    {/* Sign Out */}
                    <div className="border-t border-gray-100 pt-1 mt-1">
                      <button
                        type="button"
                        onClick={() => { setIsUserMenuOpen(false); logout(); }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-xs font-bold text-red-600 hover:bg-red-50 transition-colors text-left cursor-pointer"
                      >
                        <LogOut size={15} className="shrink-0" />
                        <span>{t('nav.logout', 'Sign Out')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Main Content Area */}
          <main className="flex-1 max-w-[1600px] w-full mx-auto px-3 sm:px-6 lg:px-8 pt-5 sm:pt-6 pb-24 lg:pb-8">
        {isCurrentPropertyExpired && (
          <div className="bg-gradient-to-r from-red-600 via-rose-600 to-red-700 text-white rounded-2xl p-4 sm:p-5 shadow-lg mb-6 border-2 border-red-300 animate-in fade-in">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 bg-white/20 backdrop-blur-md rounded-xl flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-6 h-6 text-white" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-widest bg-black/40 px-2 py-0.5 rounded text-red-200">
                      Account Locked
                    </span>
                    <h3 className="text-base font-black tracking-tight">Subscription Plan Expired</h3>
                  </div>
                  <p className="text-xs text-red-100 font-semibold mt-1">
                    The subscription plan for <strong className="text-white underline">{activeHostel?.name || 'this property'}</strong> has expired. Guest check-in, checkout, and room operations are suspended.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                <a
                  href={COMPANY_SUPPORT.getRenewalWaUrl(activeHostel?.name, activeHostel?.plan, 'expired')}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 sm:flex-none text-center px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-md transition-all active:scale-95 flex items-center justify-center gap-1.5"
                >
                  <span>💬 WhatsApp Renew ({COMPANY_SUPPORT.phone})</span>
                </a>
                <a
                  href={`tel:${COMPANY_SUPPORT.phone}`}
                  className="px-3 py-2 bg-white/20 hover:bg-white/30 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all flex items-center justify-center gap-1"
                  title="Direct Call Company Support"
                >
                  <Phone size={13} />
                  <span>Call</span>
                </a>
                {user?.role === 'admin' && (
                  <Link
                    to="/admin/hostels"
                    className="flex-1 sm:flex-none text-center px-3 py-2 bg-white text-red-700 hover:bg-red-50 font-black text-xs uppercase tracking-wider rounded-xl shadow-md transition-all active:scale-95"
                  >
                    View Plan
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}
        <RouteErrorBoundary resetKey={`${location.pathname}${location.search}`}>
          <Suspense fallback={
            <div className="py-16 flex flex-col items-center justify-center gap-3">
              <div className="animate-spin rounded-full h-9 w-9 border-2 border-gray-200 border-t-black"></div>
              <p className="text-xs font-bold text-gray-400 tracking-wide uppercase">Loading...</p>
            </div>
          }>
            {children || <Outlet context={{ globalProperty, setGlobalProperty, isCurrentPropertyExpired, activeHostel, hostels }} />}
          </Suspense>
        </RouteErrorBoundary>
      </main>
        </div>
      </div>

      {/* Mobile Navigation Overlay */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden animate-in fade-in duration-200">
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm" onClick={() => setIsMobileMenuOpen(false)}></div>
          
          <div className="relative flex-1 flex flex-col max-w-xs w-full bg-white shadow-2xl animate-in slide-in-from-left duration-300">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex justify-between items-center">
              <Link to={user?.role === 'superadmin' ? '/superadmin' : '/dashboard'} onClick={() => setIsMobileMenuOpen(false)} className="flex items-center gap-2.5">
                <img src="/logo.png" alt="NXHotel Logo" className="w-8 h-8 rounded-xl object-contain shadow-xs shrink-0 bg-white border border-slate-200/80 p-0.5" />
                <span className="text-base font-extrabold tracking-tight text-slate-950">NX<span className="text-emerald-600">Hotel</span></span>
              </Link>
              <button onClick={() => setIsMobileMenuOpen(false)} className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors">
                <X size={20} />
              </button>
            </div>
            
            <div className="px-4 pt-4 pb-2">
              <div className="mb-4">
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    setShowCommandPalette(true);
                  }}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl text-xs font-bold text-gray-700 active:scale-95 transition-all"
                >
                  <span className="flex items-center gap-2">
                    <Search size={15} className="text-gray-500" />
                    <span>Search or Commands</span>
                  </span>
                  <span className="text-[10px] bg-white border border-gray-200 px-1.5 py-0.5 rounded font-mono font-black text-gray-500">
                    {isMac ? '⌘K' : 'Ctrl+K'}
                  </span>
                </button>
              </div>
              {user?.role === 'admin' && (
                <select 
                  value={globalProperty} 
                  onChange={e => { handlePropertyChange(e.target.value); setIsMobileMenuOpen(false); }}
                  className="w-full bg-gray-50 border border-gray-200 text-gray-700 text-sm rounded-xl focus:ring-black focus:border-black block p-3 font-semibold shadow-sm outline-none mb-4"
                >
                  <option value="all">🏢 All Properties</option>
                  {hostels.map(h => {
                    const isExp = isHostelExpired(h);
                    return (
                      <option key={h._id} value={h._id}>
                        {h.name} {isExp ? '🔒 (Expired)' : ''}
                      </option>
                    );
                  })}
                </select>
              )}
            </div>
            <nav className="flex-1 px-4 pb-6 space-y-3 overflow-y-auto">
              {user?.role === 'superadmin' ? (
                navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = location.pathname.startsWith(item.path);
                  return (
                    <Link
                      key={item.id || item.name}
                      to={item.path}
                      onClick={() => setIsMobileMenuOpen(false)}
                      className={`px-4 py-3.5 rounded-xl text-base font-bold transition-all flex items-center ${
                        isActive
                          ? 'bg-black text-white shadow-md'
                          : 'text-gray-600 hover:text-black hover:bg-gray-50'
                      }`}
                    >
                      <Icon className={`mr-3 h-5 w-5 ${isActive ? 'text-white' : 'text-gray-400'}`} />
                      {item.name}
                    </Link>
                  );
                })
              ) : (
                <>
                  {/* Front Desk Section */}
                  <div>
                    <p className="px-3 text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1.5">
                      {isHindi ? 'फ्रंट डेस्क' : 'Front Desk'}
                    </p>
                    <div className="space-y-1">
                      {coreNavItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = location.pathname.startsWith(item.path);
                        return (
                          <Link
                            key={item.id}
                            to={item.path}
                            onClick={() => setIsMobileMenuOpen(false)}
                            className={`px-3.5 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center ${
                              isActive
                                ? 'bg-black text-white shadow-xs'
                                : 'text-gray-700 hover:text-black hover:bg-gray-50'
                            }`}
                          >
                            <Icon className={`mr-3 h-4 w-4 ${isActive ? 'text-white' : 'text-gray-400'}`} />
                            {item.name}
                          </Link>
                        );
                      })}
                    </div>
                  </div>

                  {/* Services & POS Section */}
                  {serviceNavItems.length > 0 && (
                    <div className="pt-2 border-t border-gray-100">
                      <p className="px-3 text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1.5 flex items-center justify-between">
                        <span>{isHindi ? 'सेवाएं व बिलिंग' : 'Services & Billing'}</span>
                        <span className="text-[9px] font-bold text-gray-400 bg-gray-100 px-1.5 py-0.2 rounded-full">
                          {serviceNavItems.length}
                        </span>
                      </p>
                      <div className="space-y-1">
                        {serviceNavItems.map((item) => {
                          const Icon = item.icon;
                          const isActive = location.pathname.startsWith(item.path);
                          return (
                            <Link
                              key={item.id}
                              to={item.path}
                              onClick={() => setIsMobileMenuOpen(false)}
                              className={`px-3.5 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center justify-between ${
                                isActive
                                  ? 'bg-black text-white shadow-xs'
                                  : 'text-gray-700 hover:text-black hover:bg-gray-50'
                              }`}
                            >
                              <div className="flex items-center min-w-0">
                                <Icon className={`mr-3 h-4 w-4 shrink-0 ${isActive ? 'text-white' : item.color || 'text-gray-400'}`} />
                                <span className="truncate">{item.name}</span>
                              </div>
                              {item.badge && !isActive && (
                                <span className={`text-[9px] font-black uppercase tracking-wider px-1.5 py-0.2 rounded shrink-0 ${item.badgeClass}`}>
                                  {item.badge}
                                </span>
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Admin Management Section */}
                  {user?.role === 'admin' && (
                    <div className="pt-2 border-t border-gray-100">
                      <p className="px-3 text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1.5">
                        {isHindi ? 'होटल मैनेजमेंट' : 'Hotel Administration'}
                      </p>
                      <div className="space-y-1">
                        {adminMenuItems.map((item) => {
                          const Icon = item.icon;
                          const isActive = location.pathname.startsWith(item.path);
                          return (
                            <Link
                              key={item.name}
                              to={item.path}
                              onClick={() => setIsMobileMenuOpen(false)}
                              className={`px-3.5 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center ${
                                isActive
                                  ? 'bg-black text-white shadow-xs'
                                  : 'text-gray-700 hover:text-black hover:bg-gray-50'
                              }`}
                            >
                              <Icon className={`mr-3 h-4 w-4 shrink-0 ${isActive ? 'text-white' : item.color || 'text-gray-400'}`} />
                              <span className="truncate">{item.name}</span>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Mobile Language Switcher */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => { setIsMobileMenuOpen(false); setShowLangModal(true); }}
                  className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 hover:bg-gray-100 rounded-xl text-sm font-bold text-gray-800 border border-gray-200 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Globe size={18} className="text-indigo-600" />
                    <span>{isHindi ? 'भाषा सेटिंग्स' : 'Language Settings'}</span>
                  </div>
                  <span className="text-xs font-black px-2 py-0.5 rounded-full bg-white text-gray-900 border border-gray-200">
                    {isHindi ? 'हिंदी' : 'English'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => { setIsMobileMenuOpen(false); setShowChangePasswordModal(true); }}
                  className="w-full mt-2 flex items-center gap-2.5 px-4 py-3 bg-gray-50 hover:bg-gray-100 rounded-xl text-sm font-bold text-gray-800 border border-gray-200 transition-colors"
                >
                  <KeyRound size={18} className="text-amber-600" />
                  <span>{isHindi ? 'पासवर्ड बदलें (सुरक्षा)' : 'Change Password'}</span>
                </button>
              </div>
            </nav>
            
            <div className="p-5 border-t border-gray-100 flex items-center justify-between bg-gray-50">
              <div className="flex items-center space-x-3">
                <div className="h-10 w-10 rounded-full bg-gradient-to-tr from-gray-200 to-gray-300 border border-gray-300 shadow-sm flex items-center justify-center text-gray-800 font-black uppercase">
                  {user?.name?.charAt(0) || 'U'}
                </div>
                <div>
                  <p className="text-sm font-bold text-gray-900 leading-tight">{user?.name}</p>
                  <p className="text-xs font-bold text-gray-500 capitalize">{user?.role}</p>
                </div>
              </div>
              <button onClick={logout} className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors">
                <LogOut size={20} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Mobile Bottom App Bar (Staff & Admin only) ─── */}
      {user?.role !== 'superadmin' && (
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-xl border-t border-gray-200/90 pb-[env(safe-area-inset-bottom)] z-40 shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
          <div className="flex justify-around items-center h-16 px-2">
            <Link to="/dashboard" onMouseEnter={() => prefetchRoute('/dashboard', globalProperty)} onTouchStart={() => prefetchRoute('/dashboard', globalProperty)} className={`flex flex-col items-center justify-center w-16 h-full transition-colors ${location.pathname === '/dashboard' ? 'text-black' : 'text-gray-400'}`}>
              <Home size={22} className={location.pathname === '/dashboard' ? 'fill-black' : ''} />
              <span className="text-[9px] font-bold mt-1 uppercase tracking-widest">{t('nav.dashboard', 'Home')}</span>
            </Link>

            <Link to="/checkouts" onMouseEnter={() => prefetchRoute('/checkouts', globalProperty)} onTouchStart={() => prefetchRoute('/checkouts', globalProperty)} className={`flex flex-col items-center justify-center w-16 h-full transition-colors ${location.pathname.startsWith('/checkouts') || location.pathname.startsWith('/guests') ? 'text-black' : 'text-gray-400'}`}>
              <Users size={22} className={location.pathname.startsWith('/checkouts') || location.pathname.startsWith('/guests') ? 'fill-black' : ''} />
              <span className="text-[9px] font-bold mt-1 uppercase tracking-widest">{t('nav.stays', 'Stays')}</span>
            </Link>
            
            <div className="relative -top-5">
              <Link to="/checkin" onMouseEnter={() => prefetchRoute('/checkin', globalProperty)} onTouchStart={() => prefetchRoute('/checkin', globalProperty)} className="flex items-center justify-center w-14 h-14 bg-black text-white rounded-full shadow-xl hover:bg-gray-800 transition-all active:scale-95 border-4 border-[#F9FAFB]">
                <PlusCircle size={28} />
              </Link>
            </div>
            
            <Link to="/rooms" onMouseEnter={() => prefetchRoute('/rooms', globalProperty)} onTouchStart={() => prefetchRoute('/rooms', globalProperty)} className={`flex flex-col items-center justify-center w-16 h-full transition-colors ${location.pathname === '/rooms' ? 'text-black' : 'text-gray-400'}`}>
              <LayoutGrid size={22} className={location.pathname === '/rooms' ? 'stroke-black stroke-[2.5]' : ''} />
              <span className="text-[9px] font-bold mt-1 uppercase tracking-widest">{t('nav.rooms', 'Rooms')}</span>
            </Link>
            
            <button onClick={() => setIsMobileMenuOpen(true)} className="flex flex-col items-center justify-center w-16 h-full text-gray-400 hover:text-black transition-colors">
              <Menu size={22} />
              <span className="text-[9px] font-bold mt-1 uppercase tracking-widest">More</span>
            </button>
          </div>
        </nav>
      )}

      <Suspense fallback={null}>
        {/* Official Police Verification Report Modal */}
        {showPoliceModal && (
          <PoliceReportModal
            isOpen={showPoliceModal}
            onClose={() => {
              setShowPoliceModal(false);
              setPoliceModalOptions(null);
            }}
            defaultHostel={globalProperty}
            autoAction={policeModalOptions?.autoAction || ''}
            autoActionNonce={policeModalOptions?.nonce || 0}
            datePresetOverride={policeModalOptions?.datePreset || ''}
          />
        )}

        {/* Global Command Palette (⌘K / Ctrl+K) */}
        {showCommandPalette && (
          <CommandPalette
            isOpen={showCommandPalette}
            onClose={() => setShowCommandPalette(false)}
            onOpenPoliceReport={() => setShowPoliceModal(true)}
            onOpenShortcuts={() => setShowShortcutsModal(true)}
            user={user}
            globalProperty={globalProperty}
          />
        )}

        {/* Keyboard Shortcuts Cheatsheet Modal (?) */}
        {showShortcutsModal && (
          <ShortcutsModal
            isOpen={showShortcutsModal}
            onClose={() => setShowShortcutsModal(false)}
          />
        )}

        {/* Language Settings Modal */}
        {showLangModal && (
          <LanguageSettingsModal
            isOpen={showLangModal}
            onClose={() => setShowLangModal(false)}
          />
        )}

        {/* Change Password Modal */}
        {showChangePasswordModal && (
          <ChangePasswordModal
            isOpen={showChangePasswordModal}
            onClose={() => setShowChangePasswordModal(false)}
            user={user}
          />
        )}

        {/* Smart Hotel Voice Assistant Agent (SuperAdmin per-hotel feature toggle) */}
        {isAiVoiceEnabledForUser && (
          <HotelVoiceAgent
            globalProperty={globalProperty}
            user={user}
            onOpenPoliceReport={(opts) => {
              setPoliceModalOptions(opts ? { ...opts, nonce: Date.now() } : null);
              setShowPoliceModal(true);
            }}
            onOpenShortcuts={() => setShowShortcutsModal(true)}
            onOpenLanguageSettings={() => setShowLangModal(true)}
            onOpenChangePassword={() => setShowChangePasswordModal(true)}
            onOpenCommandPalette={() => setShowCommandPalette(true)}
            onCloseAllModals={() => {
              const hadAny =
                showPoliceModal ||
                showShortcutsModal ||
                showLangModal ||
                showChangePasswordModal ||
                showCommandPalette;
              setShowPoliceModal(false);
              setShowShortcutsModal(false);
              setShowLangModal(false);
              setShowChangePasswordModal(false);
              setShowCommandPalette(false);
              return hadAny;
            }}
          />
        )}
      </Suspense>
      
    </div>
  );
};

export default AppLayout;
