/**
 * Tenant-Isolated, User-Scoped Conversation Session Memory for NX AI Agent
 * - Bounded memory (last 8 turns + structured entity slots)
 * - Auto-expires after 30 minutes of inactivity
 * - Revalidates & clears entity slots whenever user switches property or role
 * - Never leaks context across users or hotels
 */

const crypto = require('crypto');

const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CONFIRM_TTL_MS = 5 * 60 * 1000;  // 5 minutes for pending mutation confirmation
const MAX_SESSIONS = 1500;

const _sessions = new Map();
const _idempotencyKeys = new Map(); // key -> { result, expiresAt }

function buildSessionKey(userId, role) {
  return `${String(userId || 'anon')}:${String(role || 'guest')}`;
}

function pruneExpired() {
  const now = Date.now();
  if (_sessions.size > MAX_SESSIONS) {
    for (const [k, s] of _sessions.entries()) {
      if (now - s.updatedAt > SESSION_TTL_MS) _sessions.delete(k);
    }
  }
  for (const [k, v] of _idempotencyKeys.entries()) {
    if (now > v.expiresAt) _idempotencyKeys.delete(k);
  }
}

function getSession(userId, role, propertyScope = 'all') {
  pruneExpired();
  const key = buildSessionKey(userId, role);
  const now = Date.now();
  let session = _sessions.get(key);

  if (!session || now - session.updatedAt > SESSION_TTL_MS) {
    session = {
      userId: String(userId || ''),
      role: String(role || ''),
      propertyScope: String(propertyScope || 'all'),
      lastRoom: null,          // { roomNumber, roomId, stayId, guestName }
      lastGuest: null,         // { guestId, fullName, mobile }
      lastEmployee: null,      // { employeeId, name }
      lastDateRange: null,     // { key, label, startIso, endIso }
      lastPaymentMode: null,   // 'Cash' | 'UPI' | 'Card' | 'Split' | 'Room Folio' | null
      lastMetric: null,        // 'collection' | 'expenses' | 'restaurant' | 'net_cash' | 'occupancy' | ...
      lastMetricsHistory: [],  // [{ metric, dateKey, label, paymentMode, value, breakdown, ts }] (last 4 for comparisons!)
      lastAnalytics: null,     // Last peak month/day analytics summary for "kyon hui" follow-ups
      lastRoute: null,
      pendingConfirmation: null, // { token, actionType, params, summary, expiresAt }
      turns: [],               // [{ role, text, intent, ts }] max 8
      updatedAt: now
    };
    _sessions.set(key, session);
    return session;
  }

  // If user switched property scope, clear property-bound entity references to prevent cross-property bleed
  const normalizedScope = String(propertyScope || 'all');
  if (session.propertyScope !== normalizedScope) {
    session.propertyScope = normalizedScope;
    session.lastRoom = null;
    session.lastGuest = null;
    session.lastEmployee = null;
    session.lastMetricsHistory = [];
    session.lastAnalytics = null;
    session.pendingConfirmation = null;
  }

  // Expire stale pending confirmations
  if (session.pendingConfirmation && now > session.pendingConfirmation.expiresAt) {
    session.pendingConfirmation = null;
  }

  session.updatedAt = now;
  return session;
}

function updateSession(userId, role, propertyScope, patch = {}) {
  const session = getSession(userId, role, propertyScope);
  if (patch.lastRoom !== undefined) session.lastRoom = patch.lastRoom;
  if (patch.lastGuest !== undefined) session.lastGuest = patch.lastGuest;
  if (patch.lastEmployee !== undefined) session.lastEmployee = patch.lastEmployee;
  if (patch.lastDateRange !== undefined) session.lastDateRange = patch.lastDateRange;
  if (patch.lastPaymentMode !== undefined) session.lastPaymentMode = patch.lastPaymentMode;
  if (patch.lastMetric !== undefined) session.lastMetric = patch.lastMetric;
  if (patch.lastAnalytics !== undefined) session.lastAnalytics = patch.lastAnalytics;
  if (patch.lastRoute !== undefined) session.lastRoute = patch.lastRoute;
  if (patch.metricRecord) {
    session.lastMetricsHistory = [
      ...session.lastMetricsHistory.slice(-3),
      { ...patch.metricRecord, ts: Date.now() }
    ];
  }
  if (patch.turn) {
    session.turns = [
      ...session.turns.slice(-7),
      { ...patch.turn, ts: Date.now() }
    ];
  }
  session.updatedAt = Date.now();
  return session;
}

function createPendingConfirmation(userId, role, propertyScope, { actionType, params, summary }) {
  const session = getSession(userId, role, propertyScope);
  const token = crypto.randomBytes(12).toString('hex');
  session.pendingConfirmation = {
    token,
    actionType,
    params,
    summary,
    expiresAt: Date.now() + CONFIRM_TTL_MS
  };
  session.updatedAt = Date.now();
  return session.pendingConfirmation;
}

function consumePendingConfirmation(userId, role, propertyScope, token) {
  const session = getSession(userId, role, propertyScope);
  const pc = session.pendingConfirmation;
  if (!pc || pc.token !== token || Date.now() > pc.expiresAt) {
    session.pendingConfirmation = null;
    return null;
  }
  session.pendingConfirmation = null;
  return pc;
}

function clearSession(userId, role) {
  _sessions.delete(buildSessionKey(userId, role));
}

function checkIdempotency(key) {
  if (!key) return null;
  const hit = _idempotencyKeys.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    _idempotencyKeys.delete(key);
    return null;
  }
  return hit.result;
}

function saveIdempotency(key, result, ttlMs = 5 * 60 * 1000) {
  if (!key) return;
  _idempotencyKeys.set(key, { result, expiresAt: Date.now() + ttlMs });
}

module.exports = {
  getSession,
  updateSession,
  createPendingConfirmation,
  consumePendingConfirmation,
  clearSession,
  checkIdempotency,
  saveIdempotency
};
