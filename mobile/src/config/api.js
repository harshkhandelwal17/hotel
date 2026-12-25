import axios from 'axios';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

export const DEFAULT_API_URL =
  Constants.expoConfig?.extra?.defaultApiUrl || 'https://nxhotel.nexisparkx.com';

const API_URL_STORAGE_KEY = 'nxhotel_api_base_url';
const TOKEN_KEY = 'nxhotel_jwt_token';

let currentBaseUrl = DEFAULT_API_URL;
let currentToken = null;
let onUnauthorizedCallback = null;

export const api = axios.create({
  baseURL: currentBaseUrl,
  timeout: 22000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export function setOnUnauthorized(cb) {
  onUnauthorizedCallback = cb;
}

export async function initApiClient() {
  try {
    const savedUrl = await AsyncStorage.getItem(API_URL_STORAGE_KEY);
    if (savedUrl && /^https?:\/\//i.test(savedUrl.trim())) {
      currentBaseUrl = savedUrl.trim().replace(/\/+$/, '');
      api.defaults.baseURL = currentBaseUrl;
    }
  } catch (_) {}

  try {
    let tok = null;
    try {
      tok = await SecureStore.getItemAsync(TOKEN_KEY);
    } catch (_) {
      tok = await AsyncStorage.getItem(TOKEN_KEY);
    }
    if (tok) {
      setAuthToken(tok);
    }
  } catch (_) {}

  return { baseUrl: currentBaseUrl, token: currentToken };
}

export function getApiBaseUrl() {
  return currentBaseUrl;
}

export async function setApiBaseUrl(nextUrl) {
  const clean = String(nextUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(clean)) {
    throw new Error('Please enter a valid http:// or https:// server URL');
  }
  currentBaseUrl = clean;
  api.defaults.baseURL = clean;
  await AsyncStorage.setItem(API_URL_STORAGE_KEY, clean);
  return clean;
}

export async function saveAuthToken(token) {
  currentToken = token || null;
  if (token) {
    api.defaults.headers.common.Authorization = `Bearer ${token}`;
    try {
      await SecureStore.setItemAsync(TOKEN_KEY, token);
    } catch (_) {
      await AsyncStorage.setItem(TOKEN_KEY, token);
    }
  } else {
    delete api.defaults.headers.common.Authorization;
    try {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    } catch (_) {}
    try {
      await AsyncStorage.removeItem(TOKEN_KEY);
    } catch (_) {}
  }
}

export function setAuthToken(token) {
  currentToken = token || null;
  if (token) {
    api.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    delete api.defaults.headers.common.Authorization;
  }
}

export function resolveImageUrl(uri) {
  if (!uri) return null;
  if (/^https?:\/\//i.test(uri) || uri.startsWith('data:') || uri.startsWith('file:')) {
    return uri;
  }
  const normalized = uri.startsWith('/') ? uri : `/${uri}`;
  return `${currentBaseUrl}${normalized}`;
}

export async function uploadImageMultipart(localUri, fieldName = 'image') {
  const filename = localUri.split('/').pop() || `photo_${Date.now()}.jpg`;
  const match = /\.(\w+)$/.exec(filename);
  const type = match ? `image/${match[1].toLowerCase() === 'png' ? 'png' : 'jpeg'}` : 'image/jpeg';

  const form = new FormData();
  form.append(fieldName, {
    uri: localUri,
    name: filename,
    type,
  });

  const res = await api.post('/api/upload', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 30000,
  });
  return res.data?.url || res.data?.data?.url || res.data?.path || '';
}

const swrCache = new Map();
const inflightMap = new Map();

export function getCachedSync(key, maxAgeMs = 60000) {
  const entry = swrCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > maxAgeMs) return null;
  return entry.data;
}

export function clearMemoryCache(prefix = '') {
  if (!prefix) {
    swrCache.clear();
    return;
  }
  for (const k of swrCache.keys()) {
    if (k.startsWith(prefix)) swrCache.delete(k);
  }
}

export async function cachedFetch(key, fetcher, { ttlMs = 10000, force = false } = {}) {
  if (!force) {
    const existing = swrCache.get(key);
    if (existing && Date.now() - existing.ts < ttlMs) {
      return existing.data;
    }
  }
  if (inflightMap.has(key)) {
    return inflightMap.get(key);
  }
  const promise = Promise.resolve()
    .then(fetcher)
    .then((data) => {
      swrCache.set(key, { data, ts: Date.now() });
      return data;
    })
    .finally(() => {
      inflightMap.delete(key);
    });
  inflightMap.set(key, promise);
  return promise;
}

export async function fetchOpenStays(hostelQueryParam = '', { lite = false, force = false } = {}) {
  const cacheKey = `open_stays:${hostelQueryParam || 'ALL'}:${lite ? 'lite' : 'full'}`;
  return cachedFetch(
    cacheKey,
    async () => {
      const statuses = ['Active', 'Checkout Due', 'Overdue'];
      const baseParts = [];
      if (lite) baseParts.push('lite=true');
      if (hostelQueryParam) baseParts.push(`hostel=${encodeURIComponent(hostelQueryParam)}`);

      const results = await Promise.all(
        statuses.map((st) => {
          const qs = [`status=${encodeURIComponent(st)}`, ...baseParts].join('&');
          return api.get(`/api/stays?${qs}`);
        })
      );

      const byId = new Map();
      results.forEach((res) => {
        const arr = Array.isArray(res?.data?.data) ? res.data.data : [];
        arr.forEach((s) => {
          if (s && s._id) byId.set(String(s._id), s);
        });
      });

      return Array.from(byId.values()).sort((a, b) => {
        const tA = new Date(a.checkInDate || a.createdAt || 0).getTime();
        const tB = new Date(b.checkInDate || b.createdAt || 0).getTime();
        return tB - tA;
      });
    },
    { ttlMs: 10000, force }
  );
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const isLogin = error?.config?.url?.includes('/api/auth/login');
    if (!isLogin && error?.response?.status === 401) {
      await saveAuthToken(null);
      if (typeof onUnauthorizedCallback === 'function') {
        onUnauthorizedCallback();
      }
    }
    return Promise.reject(error);
  }
);
