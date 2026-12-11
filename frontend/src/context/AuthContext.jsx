import React, { createContext, useContext, useState, useEffect } from 'react';
import axios from 'axios';
import { apiCache } from '../utils/apiCache';

export const AuthContext = createContext();
export const useAuth = () => useContext(AuthContext);

// Prevent hung network sockets on flaky hotel Wi-Fi from locking UI spinners forever
axios.defaults.timeout = 20000;

// Set Bearer header synchronously on module load if token exists so child useEffects never race without auth
const initialStoredToken = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
if (initialStoredToken) {
  axios.defaults.headers.common['Authorization'] = `Bearer ${initialStoredToken}`;
}

function clearAllAuthSessionState() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  localStorage.removeItem('adminGlobalProperty');
  localStorage.removeItem('superAdminToken');
  localStorage.removeItem('salesAdminToken');
  localStorage.removeItem('impersonateReturnUrl');
  localStorage.removeItem('last_notified_checkin_id');
  try {
    ['checkin_step', 'checkin_stayInfo', 'checkin_guests', 'checkin_prefill_guest'].forEach(k => sessionStorage.removeItem(k));
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith('nx_bell_')) sessionStorage.removeItem(k);
    });
  } catch (_) {}
  delete axios.defaults.headers.common['Authorization'];
  apiCache.clear();
}

export const AuthProvider = ({ children }) => {
  // Initialize user immediately from cached localStorage so there is zero flash or logout
  const [user, setUser] = useState(() => {
    try {
      const savedUser = localStorage.getItem('user');
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      return null;
    }
  });

  const [loading, setLoading] = useState(() => {
    const token = localStorage.getItem('token');
    const savedUser = localStorage.getItem('user');
    // If we already have token and user cached, don't block the UI with full-screen loading
    return !(token && savedUser);
  });

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
      fetchUser();
    } else {
      setLoading(false);
    }

    // ⚡ Global 401 Interceptor: If backend revokes session (password reset or deactivated),
    // instantly clear credentials and log out across all devices on their next action!
    const interceptor = axios.interceptors.response.use(
      response => response,
      error => {
        const isLoginEndpoint = error.config?.url?.includes('/api/auth/login');
        if (!isLoginEndpoint && error.response && error.response.status === 401) {
          console.warn('Session expired or revoked (401). Logging out...');
          clearAllAuthSessionState();
          setUser(null);
        }
        return Promise.reject(error);
      }
    );

    // Re-verify session when user switches back to the tab (throttled to at most once every 15s)
    let lastFocusCheck = 0;
    const handleFocus = () => {
      const now = Date.now();
      if (now - lastFocusCheck < 15000) return;
      lastFocusCheck = now;

      const currentToken = localStorage.getItem('token');
      if (currentToken) {
        fetchUser();
      }
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      axios.interceptors.response.eject(interceptor);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  const fetchUser = async () => {
    try {
      const res = await axios.get((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + '/api/auth/me');
      if (res.data && res.data.data) {
        setUser(res.data.data);
        localStorage.setItem('user', JSON.stringify(res.data.data));
      }
    } catch (error) {
      console.warn('Auth validation warning (server may be restarting):', error?.message);
      // ONLY log out if the backend explicitly rejected the token with 401 Unauthorized
      // DO NOT log out on network errors, server restarts (502/503/ECONNREFUSED), or timeouts!
      if (error.response && error.response.status === 401) {
        clearAllAuthSessionState();
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  };

  const login = async (email, password) => {
    apiCache.clear();
    const res = await axios.post((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + '/api/auth/login', { email, password });
    localStorage.setItem('token', res.data.data.token);
    localStorage.setItem('user', JSON.stringify(res.data.data));
    axios.defaults.headers.common['Authorization'] = `Bearer ${res.data.data.token}`;
    setUser(res.data.data);
    return res.data;
  };

  const logout = () => {
    clearAllAuthSessionState();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};
