// In-memory Reactive Stale-While-Revalidate (SWR) Store for hotel data
// Works like RTK Query / React Query:
// - Instant 0ms render from warm cache on navigation OR post-mutation updates
// - Invalidating marks entries `stale: true` WITHOUT deleting data -> ZERO blank screens or loading flashes!
// - Full clear() ONLY happens explicitly on login/logout via clearAll()
// - Preloads lazy React route JS chunks + API data cleanly on idle / hover
import axios from 'axios';

const cache = new Map();
const inFlightRequests = new Map();
const preloadedChunks = new Set();

const ROUTE_CHUNK_LOADERS = {
  '/dashboard': () => import('../pages/receptionist/Dashboard'),
  '/checkin': () => import('../pages/receptionist/CheckIn'),
  '/checkouts': () => import('../pages/receptionist/CheckoutList'),
  '/rooms': () => import('../pages/receptionist/RoomsView'),
  '/reservations': () => import('../pages/receptionist/Reservations'),
  '/payments': () => import('../pages/receptionist/PaymentsList'),
  '/guests': () => import('../pages/receptionist/GuestDirectory'),
  '/pos': () => import('../pages/receptionist/RestaurantPos'),
  '/restaurant': () => import('../pages/receptionist/RestaurantPos'),
  '/laundry': () => import('../pages/receptionist/Laundry'),
  '/register': () => import('../pages/receptionist/DailyRegister'),
  '/daybook': () => import('../pages/receptionist/DailyRegister'),
  '/ota-sync': () => import('../pages/admin/OtaSyncPage'),
  '/ota': () => import('../pages/admin/OtaSyncPage'),
  '/banquet': () => import('../pages/receptionist/BanquetHalls'),
  '/admin/hostels': () => import('../pages/admin/ManageHostels'),
  '/admin/rooms': () => import('../pages/admin/ManageRooms'),
  '/admin/reports': () => import('../pages/admin/Reports'),
  '/admin/staff': () => import('../pages/admin/ManageStaff')
};

export const preloadRouteChunk = (path) => {
  const basePath = String(path || '').split('?')[0];
  if (preloadedChunks.has(basePath)) return;
  const loader = ROUTE_CHUNK_LOADERS[basePath];
  if (loader) {
    preloadedChunks.add(basePath);
    loader().catch(() => preloadedChunks.delete(basePath));
  }
};

export const warmCoreRoutes = (role = '') => {
  if (typeof window === 'undefined' || role === 'superadmin' || role === 'sales') return;
  const corePaths =
    role === 'admin'
      ? ['/checkin', '/dashboard', '/checkouts', '/rooms', '/payments', '/admin/reports', '/reservations', '/pos']
      : ['/checkin', '/dashboard', '/checkouts', '/rooms', '/payments', '/reservations', '/pos'];

  const runWarm = () => {
    corePaths.forEach((p, idx) => {
      setTimeout(() => preloadRouteChunk(p), idx * 60);
    });
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(runWarm, { timeout: 800 });
  } else {
    setTimeout(runWarm, 300);
  }
};

export const apiCache = {
  get: (key) => {
    const entry = cache.get(key);
    if (!entry) return null;
    return entry.data;
  },

  isStale: (key, maxAgeMs = 60000) => {
    const entry = cache.get(key);
    if (!entry) return true;
    return Boolean(entry.stale) || Date.now() - entry.timestamp > maxAgeMs;
  },

  set: (key, data) => {
    cache.set(key, {
      data,
      timestamp: Date.now(),
      stale: false
    });
  },

  // In-place optimistic update helper across matching keys (zero blank UI, instant sync)
  patch: (prefix, updater) => {
    for (const [k, entry] of cache.entries()) {
      if (!prefix || k.includes(prefix)) {
        try {
          const next = updater(entry.data, k);
          if (next !== undefined) {
            cache.set(k, { data: next, timestamp: Date.now(), stale: false });
          }
        } catch (_) {}
      }
    }
  },

  has: (key) => cache.has(key),

  delete: (key) => {
    cache.delete(key);
  },

  // Marks matching cache entries stale WITHOUT deleting their data (RTK-Query style SWR: 0ms UI, zero skeleton flash!)
  invalidate: (prefix = '') => {
    for (const [k, entry] of cache.entries()) {
      if (!prefix || k.includes(prefix)) {
        entry.stale = true;
      }
    }
    window.dispatchEvent(new CustomEvent('hotelDataInvalidated', { detail: { prefix } }));
  },

  // Hard wipe ONLY for explicit logout/login session switch
  clear: (prefix = '') => {
    if (prefix) {
      for (const k of cache.keys()) {
        if (k.includes(prefix)) cache.delete(k);
      }
      return;
    }
    cache.clear();
    inFlightRequests.clear();
    window.dispatchEvent(new CustomEvent('hotelDataInvalidated', { detail: { prefix: '' } }));
  },

  // Deduplicated GET helper (prevents duplicate concurrent fetches for the same URL)
  fetchDedup: (key, fetcher) => {
    if (inFlightRequests.has(key)) return inFlightRequests.get(key);
    const p = Promise.resolve()
      .then(fetcher)
      .finally(() => {
        inFlightRequests.delete(key);
      });
    inFlightRequests.set(key, p);
    return p;
  }
};

export const notifyDataUpdated = (type = 'stays') => {
  apiCache.invalidate(type);
};

const _lastPrefetchMap = new Map();
// Smart hover/touch prefetching: warms BOTH lazy JS chunk AND backend data cleanly
export const prefetchRoute = (path, globalProperty = 'all') => {
  preloadRouteChunk(path);

  const throttleKey = `${path}_${globalProperty}`;
  const now = Date.now();
  if (now - (_lastPrefetchMap.get(throttleKey) || 0) < 12000) return;
  _lastPrefetchMap.set(throttleKey, now);

  const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';
  const propQuery = globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
  const ampQuery = globalProperty !== 'all' ? `&hostel=${globalProperty}` : '';

  if (path === '/rooms' || path === '/checkin') {
    if (apiCache.isStale(`rooms_${globalProperty}`, 30000)) {
      apiCache.fetchDedup(`rooms_${globalProperty}`, () =>
        axios.get(`${API}/api/rooms${propQuery}`).then(res => {
          const list = res.data.data || [];
          apiCache.set(`rooms_${globalProperty}`, list);
          return list;
        }).catch(() => null)
      );
    }
  }

  if (path === '/checkouts' || path === '/dashboard' || path === '/rooms') {
    if (apiCache.isStale(`stays_active_${globalProperty}`, 30000)) {
      apiCache.fetchDedup(`stays_active_${globalProperty}`, () =>
        axios.get(`${API}/api/stays?status=Active${ampQuery}`).then(res => {
          const list = res.data.data || [];
          apiCache.set(`stays_active_${globalProperty}`, list);
          return list;
        }).catch(() => null)
      );
    }
  }

  if (path === '/dashboard') {
    if (apiCache.isStale(`dashboard_${globalProperty}`, 30000)) {
      apiCache.fetchDedup(`dashboard_${globalProperty}`, () =>
        Promise.all([
          axios.get(`${API}/api/reports/dashboard${propQuery}`),
          axios.get(`${API}/api/reservations?status=Active${ampQuery}`).catch(() => ({ data: { data: [] } }))
        ]).then(([statsRes, resvRes]) => {
          const stats = statsRes.data.data;
          const stays = apiCache.get(`stays_active_${globalProperty}`) || [];
          const reservations = resvRes.data?.data || [];
          apiCache.set(`dashboard_${globalProperty}`, { stats, stays, reservations });
        }).catch(() => {})
      );
    }
  }

  if (path === '/banquet') {
    if (apiCache.isStale(`banquet_${globalProperty}`, 30000)) {
      apiCache.fetchDedup(`banquet_${globalProperty}`, () =>
        axios.get(`${API}/api/banquet${propQuery}`).then(res => {
          if (res.data?.data) apiCache.set(`banquet_${globalProperty}`, res.data.data);
          return res.data?.data || null;
        }).catch(() => null)
      );
    }
  }

  if (path === '/reservations') {
    if (apiCache.isStale(`reservations_${globalProperty}`, 30000)) {
      apiCache.fetchDedup(`reservations_${globalProperty}`, () =>
        axios.get(`${API}/api/reservations${propQuery}`).then(res => {
          apiCache.set(`reservations_${globalProperty}`, res.data?.data || []);
        }).catch(() => {})
      );
    }
  }

  if (path === '/restaurant' || path === '/pos') {
    const targetH = globalProperty !== 'all' ? globalProperty : '';
    const hQuery = targetH ? `?hostel=${targetH}` : '';
    if (targetH) {
      if (apiCache.isStale(`pos_menu_${targetH}`, 60000)) {
        axios.get(`${API}/api/restaurant/menu${hQuery}`).then(res => {
          if (res.data?.success) apiCache.set(`pos_menu_${targetH}`, res.data.data || []);
        }).catch(() => {});
      }
      if (apiCache.isStale(`pos_orders_${targetH}`, 20000)) {
        axios.get(`${API}/api/restaurant/orders${hQuery}`).then(res => {
          if (res.data?.success) apiCache.set(`pos_orders_${targetH}`, res.data.data || []);
        }).catch(() => {});
      }
      if (apiCache.isStale(`pos_stays_${targetH}`, 30000)) {
        axios.get(`${API}/api/stays?hostel=${targetH}&status=Active`).then(res => {
          if (res.data?.data) apiCache.set(`pos_stays_${targetH}`, res.data.data);
        }).catch(() => {});
      }
    }
  }
};
