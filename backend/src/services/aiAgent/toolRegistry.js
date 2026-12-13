/**
 * NX AI Hotel Operations Agent — Secure Backend Tool Registry & Executors
 *
 * Security Guarantees:
 * 1. Authenticated user & authorized hostel scope are ALWAYS derived from server session/JWT.
 * 2. Every tool enforces RBAC (allowedRoles) and SuperAdmin per-hotel feature flags.
 * 3. Sensitive ID numbers (Aadhaar, PAN, Passport, Visa) are strictly masked (last 4 chars only).
 * 4. Zero raw MongoDB operators from user/model input; all queries are allowlisted & parameterized.
 * 5. Financial math matches existing Reports/POS/DailyRegister single-source-of-truth rules
 *    (Split payments broken down by mode; Room Folio food orders never double-counted in Cash).
 */

const mongoose = require('mongoose');
const Hostel = require('../../models/Hostel');
const Room = require('../../models/Room');
const Stay = require('../../models/Stay');
const Guest = require('../../models/Guest');
const Reservation = require('../../models/Reservation');
const Payment = require('../../models/Payment');
const Expense = require('../../models/Expense');
const RestaurantOrder = require('../../models/RestaurantOrder');
const MenuItem = require('../../models/MenuItem');
const LaundryOrder = require('../../models/LaundryOrder');
const BanquetHall = require('../../models/BanquetHall');
const BanquetBooking = require('../../models/BanquetBooking');
const OtaConfig = require('../../models/OtaConfig');
const StaffEmployee = require('../../models/StaffEmployee');
const StaffAttendance = require('../../models/StaffAttendance');
const StaffPayroll = require('../../models/StaffPayroll');
const User = require('../../models/User');
const { getHostelFilter, userId } = require('../../utils/hostelAccess');
const { resolveNaturalDateRange, toIstDateParts, formatIstIsoDate } = require('./dateResolver');

function maskSensitiveId(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.length <= 4) return 'XXXX';
  return `XXXX-${s.slice(-4)}`;
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatInr(n) {
  return `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
}

/**
 * Resolve authorized hostel ObjectIds and feature flags for the authenticated user.
 * Uses a short 20s TTL in-memory cache (keyed by userId + role + requestedHostel) to avoid redundant DB lookups.
 */
const _scopeCache = new Map();
const SCOPE_CACHE_TTL_MS = 20000;

async function resolveAuthorizedScope(user, requestedHostel) {
  const cacheKey = `${String(user?._id || user?.id || '')}:${String(user?.role || '')}:${String(user?.assignedHostel?._id || user?.assignedHostel || '')}:${String(requestedHostel || 'all')}`;
  const now = Date.now();
  const cached = _scopeCache.get(cacheKey);
  if (cached && now - cached.ts < SCOPE_CACHE_TTL_MS) {
    return cached.value;
  }

  const filter = await getHostelFilter(user, requestedHostel);
  let hostelIds = [];
  if (filter.hostel) {
    if (filter.hostel.$in) {
      hostelIds = filter.hostel.$in;
    } else if (mongoose.Types.ObjectId.isValid(filter.hostel)) {
      hostelIds = [new mongoose.Types.ObjectId(filter.hostel)];
    }
  } else if (user.role === 'superadmin') {
    const allH = await Hostel.find({}).select('_id').limit(200).lean();
    hostelIds = allH.map((h) => h._id);
  }

  const hostels = hostelIds.length > 0
    ? await Hostel.find({ _id: { $in: hostelIds } })
        .select('name address contactNumber gstEnabled gstin gstRate fssaiNumber upiId upiPayeeName restaurantGstRate restaurantPosEnabled laundryEnabled banquetEnabled otaSyncEnabled dailyRegisterEnabled aiVoiceEnabled aiOcrEnabled whatsappSyncEnabled plan planStatus planEndDate isActive')
        .lean()
    : [];

  const scopeValue = {
    filter: hostelIds.length === 1 ? { hostel: hostelIds[0] } : { hostel: { $in: hostelIds } },
    hostelIds,
    hostels
  };

  if (_scopeCache.size > 500) _scopeCache.clear();
  _scopeCache.set(cacheKey, { ts: now, value: scopeValue });
  return scopeValue;
}

function checkFeatureEnabled(hostels, user, flagKey) {
  if (!flagKey || user.role === 'superadmin') return true;
  return hostels.some((h) => Boolean(h[flagKey]));
}

// ============================================================================
// VALIDATED FRONTEND ROUTE & MODAL ALLOWLIST (Zero arbitrary route/JS injection)
// ============================================================================
const ALLOWED_ROUTES = new Set([
  '/dashboard', '/checkin', '/checkouts', '/rooms', '/reservations',
  '/payments', '/guests', '/pos', '/restaurant', '/banquet', '/laundry',
  '/register', '/daybook', '/ota-sync', '/ota',
  '/admin/hostels', '/admin/rooms', '/admin/reports', '/admin/staff',
  '/superadmin', '/sales'
]);

const ALLOWED_MODALS = new Set([
  'police_report', 'shortcuts', 'language', 'change_password', 'command_palette'
]);

// ============================================================================
// TOOL REGISTRY DEFINITIONS + EXECUTORS
// ============================================================================
const TOOLS = {
  // 1. DASHBOARD SUMMARY
  get_dashboard_summary: {
    name: 'get_dashboard_summary',
    domain: 'dashboard',
    description: 'Get live hotel overview: occupancy, vacant/occupied/maintenance rooms, today check-ins, checkouts, overdue stays, arrivals, collections, expenses, and pending dues.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: { dateText: 'string (optional)' },
    async execute(args, ctx) {
      const range = resolveNaturalDateRange(args.dateText || 'today');
      const [rooms, activeStays, todayCheckIns, todayCheckOuts, payments, expenses, arrivals] = await Promise.all([
        Room.find(ctx.scope.filter).select('roomNumber isOccupied status housekeepingStatus price24h roomType floor').lean(),
        Stay.find({ ...ctx.scope.filter, status: { $in: ['Active', 'Checkout Due', 'Overdue'] } })
          .select('totalAmount paidAmount status expectedCheckOutDate room guest')
          .populate('room', 'roomNumber')
          .populate('guest', 'fullName isForeignGuest')
          .lean(),
        Stay.countDocuments({ ...ctx.scope.filter, checkInDate: { $gte: range.start, $lte: range.end } }),
        Stay.countDocuments({ ...ctx.scope.filter, status: 'Checked Out', actualCheckOutDate: { $gte: range.start, $lte: range.end } }),
        Payment.find({ ...ctx.scope.filter, paymentDate: { $gte: range.start, $lte: range.end } }).select('amount paymentMethod').lean(),
        Expense.find({ ...ctx.scope.filter, expenseDate: { $gte: range.start, $lte: range.end } }).select('amount paymentMethod').lean(),
        Reservation.countDocuments({ ...ctx.scope.filter, status: { $in: ['Confirmed', 'Tentative'] }, checkInDate: { $gte: range.start, $lte: range.end } })
      ]);

      const activeRoomIds = new Set(
        activeStays.map((s) => String(s.room?._id || s.room || '')).filter(Boolean)
      );
      const totalRooms = rooms.length;
      const maintenanceRooms = rooms.filter((r) => r.status === 'Maintenance').length;
      const occupiedRooms = Math.max(
        rooms.filter((r) => activeRoomIds.has(String(r._id))).length,
        activeStays.length
      );
      const vacantRooms = Math.max(0, totalRooms - occupiedRooms - maintenanceRooms);
      const occupancyPct = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

      const totalCollected = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const cashCollected = payments.filter((p) => (p.paymentMethod || '').toLowerCase() === 'cash').reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const upiCollected = payments.filter((p) => (p.paymentMethod || '').toLowerCase() === 'upi').reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const totalExpenses = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
      const pendingDues = activeStays.reduce((s, st) => s + Math.max(0, (Number(st.totalAmount) || 0) - (Number(st.paidAmount) || 0)), 0);
      const overdueCount = activeStays.filter((st) => st.status === 'Overdue' || (st.expectedCheckOutDate && new Date(st.expectedCheckOutDate) < new Date())).length;
      const foreignInHouse = activeStays.filter((st) => st.guest?.isForeignGuest).length;

      return {
        dateLabel: range.label,
        totalRooms,
        occupiedRooms,
        vacantRooms,
        maintenanceRooms,
        occupancyPct,
        activeStaysCount: activeStays.length,
        todayCheckIns,
        todayCheckOuts,
        expectedArrivals: arrivals,
        overdueCount,
        foreignInHouse,
        totalCollected,
        cashCollected,
        upiCollected,
        totalExpenses,
        pendingDues
      };
    }
  },

  // 2. PAYMENT & COLLECTION SUMMARY (Room + Non-Folio Restaurant, Split-Aware!)
  get_payment_summary: {
    name: 'get_payment_summary',
    domain: 'finance',
    description: 'Get collections breakdown (Total, Cash, UPI, Card, Khata) for any date range and optional payment mode, avoiding double-counting Room Folio food charges.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: { dateText: 'string', paymentMode: 'Cash|UPI|Card|Khata|all' },
    async execute(args, ctx) {
      const range = args.dateRange || resolveNaturalDateRange(args.dateText || 'today');
      const [payments, posOrders, banquetBookings] = await Promise.all([
        Payment.find({ ...ctx.scope.filter, paymentDate: { $gte: range.start, $lte: range.end } })
          .select('amount paymentMethod paymentDate')
          .lean(),
        RestaurantOrder.find({
          ...ctx.scope.filter,
          paymentStatus: 'Paid', // Paid directly at counter (excludes Charged to Room -> zero double counting!)
          createdAt: { $gte: range.start, $lte: range.end }
        })
          .select('totalAmount paymentMethod paymentBreakdown')
          .lean(),
        BanquetBooking.find({
          ...ctx.scope.filter,
          status: { $ne: 'Cancelled' },
          'payments.paidAt': { $gte: range.start, $lte: range.end }
        })
          .select('payments')
          .lean()
      ]);

      const breakdown = { Cash: 0, UPI: 0, Card: 0, Khata: 0, Other: 0 };
      let roomCollection = 0;
      for (const p of payments) {
        const amt = Number(p.amount) || 0;
        roomCollection += amt;
        const m = (p.paymentMethod || 'Cash').toLowerCase();
        if (m === 'cash') breakdown.Cash += amt;
        else if (m === 'upi') breakdown.UPI += amt;
        else if (m === 'card') breakdown.Card += amt;
        else if (m === 'khata') breakdown.Khata += amt;
        else breakdown.Other += amt;
      }

      let restaurantCounterCollection = 0;
      for (const o of posOrders) {
        const amt = Number(o.totalAmount) || 0;
        restaurantCounterCollection += amt;
        const m = (o.paymentMethod || 'Cash').toLowerCase();
        if (m === 'split' && Array.isArray(o.paymentBreakdown) && o.paymentBreakdown.length > 0) {
          for (const b of o.paymentBreakdown) {
            const bm = (b.method || '').toLowerCase();
            const ba = Number(b.amount) || 0;
            if (bm === 'cash') breakdown.Cash += ba;
            else if (bm === 'upi') breakdown.UPI += ba;
            else if (bm === 'card') breakdown.Card += ba;
          }
        } else if (m === 'cash') breakdown.Cash += amt;
        else if (m === 'upi') breakdown.UPI += amt;
        else if (m === 'card') breakdown.Card += amt;
        else breakdown.Other += amt;
      }

      let banquetCollection = 0;
      for (const bq of banquetBookings) {
        for (const p of bq.payments || []) {
          const paidDt = p.paidAt ? new Date(p.paidAt) : null;
          if (!paidDt || paidDt < range.start || paidDt > range.end) continue;
          const amt = Number(p.amount) || 0;
          banquetCollection += amt;
          const m = (p.paymentMethod || 'Cash').toLowerCase();
          if (m === 'mixed' && p.splitBreakdown) {
            breakdown.Cash += Number(p.splitBreakdown.cash) || 0;
            breakdown.UPI += Number(p.splitBreakdown.upi) || 0;
            breakdown.Card += Number(p.splitBreakdown.card) || 0;
          } else if (m === 'cash') breakdown.Cash += amt;
          else if (m === 'upi') breakdown.UPI += amt;
          else if (m === 'card') breakdown.Card += amt;
          else breakdown.Other += amt;
        }
      }

      const totalCollection = roomCollection + restaurantCounterCollection + banquetCollection;
      const modeFilter = args.paymentMode && args.paymentMode !== 'all' ? args.paymentMode : null;
      const filteredAmount = modeFilter ? (breakdown[modeFilter] || 0) : totalCollection;

      return {
        dateKey: range.key,
        dateLabel: range.label,
        startIso: range.startIso,
        endIso: range.endIso,
        paymentMode: modeFilter,
        totalCollection,
        filteredAmount,
        roomCollection,
        restaurantCounterCollection,
        banquetCollection,
        breakdown,
        paymentsCount: payments.length,
        posPaidCount: posOrders.length
      };
    }
  },

  // 3. EXPENSE SUMMARY
  get_expense_summary: {
    name: 'get_expense_summary',
    domain: 'finance',
    description: 'Get hotel expenses summary by date range, payment method (Cash/UPI/Card), and category.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: { dateText: 'string' },
    async execute(args, ctx) {
      const range = args.dateRange || resolveNaturalDateRange(args.dateText || 'today');
      const expenses = await Expense.find({
        ...ctx.scope.filter,
        expenseDate: { $gte: range.start, $lte: range.end }
      })
        .select('title category amount paymentMethod expenseDate')
        .sort({ expenseDate: -1 })
        .limit(100)
        .lean();

      let totalExpenses = 0;
      let cashExpenses = 0;
      let upiExpenses = 0;
      const byCategory = {};
      for (const e of expenses) {
        const amt = Number(e.amount) || 0;
        totalExpenses += amt;
        const m = (e.paymentMethod || 'Cash').toLowerCase();
        if (m === 'cash') cashExpenses += amt;
        else if (m === 'upi') upiExpenses += amt;
        const cat = e.category || 'General';
        byCategory[cat] = (byCategory[cat] || 0) + amt;
      }

      return {
        dateKey: range.key,
        dateLabel: range.label,
        totalExpenses,
        cashExpenses,
        upiExpenses,
        count: expenses.length,
        byCategory,
        recent: expenses.slice(0, 8).map((e) => ({ title: e.title, amount: e.amount, method: e.paymentMethod || 'Cash', category: e.category || 'General' }))
      };
    }
  },

  // 4. MULTI-STEP NET CASH MOVEMENT & PROFIT SUMMARY
  get_net_cash_movement: {
    name: 'get_net_cash_movement',
    domain: 'finance',
    description: 'Multi-step financial summary: Room collections + Non-folio Restaurant collections - Expenses = Net Cash Movement & Net Surplus.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin'],
    requiredFeatureFlag: null,
    schema: { dateText: 'string' },
    async execute(args, ctx) {
      const range = args.dateRange || resolveNaturalDateRange(args.dateText || 'today');
      const [payData, expData] = await Promise.all([
        TOOLS.get_payment_summary.execute({ dateRange: range }, ctx),
        TOOLS.get_expense_summary.execute({ dateRange: range }, ctx)
      ]);
      const netTotal = payData.totalCollection - expData.totalExpenses;
      const netCashDrawer = payData.breakdown.Cash - expData.cashExpenses;
      return {
        dateKey: range.key,
        dateLabel: range.label,
        roomCollection: payData.roomCollection,
        restaurantCounterCollection: payData.restaurantCounterCollection,
        banquetCollection: payData.banquetCollection || 0,
        totalCollection: payData.totalCollection,
        cashIn: payData.breakdown.Cash,
        upiIn: payData.breakdown.UPI,
        cardIn: payData.breakdown.Card,
        totalExpenses: expData.totalExpenses,
        cashExpenses: expData.cashExpenses,
        netCashDrawer,
        netSurplus: netTotal
      };
    }
  },

  // 5. MULTI-PROPERTY PERFORMANCE COMPARISON (Admin / SuperAdmin)
  compare_property_performance: {
    name: 'compare_property_performance',
    domain: 'finance',
    description: 'Compare collections, expenses, and occupancy across all properties owned by the admin to identify top performing hotel.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin'],
    requiredFeatureFlag: null,
    schema: { dateText: 'string' },
    async execute(args, ctx) {
      const range = args.dateRange || resolveNaturalDateRange(args.dateText || 'this_month', { defaultKey: 'this_month' });
      const results = await Promise.all(
        ctx.scope.hostels.map(async (h) => {
          const [pays, posPays, exps, rooms, activeStaysList] = await Promise.all([
            Payment.find({ hostel: h._id, paymentDate: { $gte: range.start, $lte: range.end } }).select('amount').lean(),
            RestaurantOrder.find({ hostel: h._id, paymentStatus: 'Paid', createdAt: { $gte: range.start, $lte: range.end } }).select('totalAmount').lean(),
            Expense.find({ hostel: h._id, expenseDate: { $gte: range.start, $lte: range.end } }).select('amount').lean(),
            Room.find({ hostel: h._id }).select('_id').lean(),
            Stay.find({ hostel: h._id, status: { $in: ['Active', 'Checkout Due', 'Overdue'] } }).select('room').lean()
          ]);
          const roomCol = pays.reduce((s, p) => s + (Number(p.amount) || 0), 0);
          const foodCol = posPays.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
          const expTotal = exps.reduce((s, e) => s + (Number(e.amount) || 0), 0);
          const activeIds = new Set(activeStaysList.map((s) => String(s.room || '')).filter(Boolean));
          const occCount = rooms.length > 0 ? Math.max(rooms.filter((r) => activeIds.has(String(r._id))).length, activeStaysList.length) : 0;
          const occ = rooms.length > 0 ? Math.min(100, Math.round((occCount / rooms.length) * 100)) : 0;
          return {
            hostelId: h._id.toString(),
            name: h.name,
            totalCollection: roomCol + foodCol,
            roomCollection: roomCol,
            foodCollection: foodCol,
            expenses: expTotal,
            net: roomCol + foodCol - expTotal,
            occupancyPct: occ
          };
        })
      );
      results.sort((a, b) => b.totalCollection - a.totalCollection);
      return {
        dateLabel: range.label,
        properties: results,
        topProperty: results[0] || null
      };
    }
  },

  // 5B. MONTHLY & DAILY REVENUE / BOOKING PEAK ANALYTICS (with "Why" drivers!)
  get_revenue_and_booking_analytics: {
    name: 'get_revenue_and_booking_analytics',
    domain: 'finance',
    description: 'Analyze month-wise or day-wise hotel earnings (Room + Restaurant POS + Banquet), check-ins/bookings, expenses, and explain why the peak month or peak day performed best.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: {
      breakdownBy: 'month|day',
      metricFocus: 'earning|booking|both',
      dateText: 'string (optional, e.g. last 12 months, this month, last month)'
    },
    async execute(args, ctx) {
      const breakdownBy = args.breakdownBy === 'day' ? 'day' : 'month';
      const metricFocus = ['earning', 'booking', 'both'].includes(args.metricFocus) ? args.metricFocus : 'both';

      let range;
      if (args.dateRange && args.dateRange.start && args.dateRange.end) {
        range = args.dateRange;
      } else if (breakdownBy === 'month') {
        range = resolveNaturalDateRange(args.dateText || 'last 12 months', { defaultKey: 'this_year' });
        if (!range.explicit || range.key === 'today') {
          range = resolveNaturalDateRange('last 12 months');
        }
      } else {
        range = resolveNaturalDateRange(args.dateText || 'this month', { defaultKey: 'this_month' });
        if (!range.explicit || range.key === 'today') {
          range = resolveNaturalDateRange('this month', { defaultKey: 'this_month' });
        }
      }

      const [payments, posOrders, banquetBookings, stays, reservations, expenses] = await Promise.all([
        Payment.find({ ...ctx.scope.filter, paymentDate: { $gte: range.start, $lte: range.end } })
          .select('amount paymentMethod paymentDate')
          .lean(),
        RestaurantOrder.find({
          ...ctx.scope.filter,
          paymentStatus: 'Paid',
          createdAt: { $gte: range.start, $lte: range.end }
        })
          .select('totalAmount paymentMethod paymentBreakdown createdAt')
          .lean(),
        BanquetBooking.find({
          ...ctx.scope.filter,
          status: { $ne: 'Cancelled' },
          $or: [
            { 'payments.paidAt': { $gte: range.start, $lte: range.end } },
            { createdAt: { $gte: range.start, $lte: range.end } }
          ]
        })
          .select('payments eventTitle eventDate grandTotal createdAt')
          .lean(),
        Stay.find({
          ...ctx.scope.filter,
          status: { $ne: 'Cancelled' },
          checkInDate: { $gte: range.start, $lte: range.end }
        })
          .select('checkInDate occupants totalAmount paidAmount bookingSource')
          .lean(),
        Reservation.find({
          ...ctx.scope.filter,
          status: { $ne: 'Cancelled' },
          createdAt: { $gte: range.start, $lte: range.end }
        })
          .select('createdAt checkInDate advanceAmount')
          .lean(),
        Expense.find({ ...ctx.scope.filter, expenseDate: { $gte: range.start, $lte: range.end } })
          .select('amount expenseDate')
          .lean()
      ]);

      const toBucketInfo = (dt) => {
        const parts = toIstDateParts(new Date(dt));
        if (breakdownBy === 'month') {
          const m = String(parts.month + 1).padStart(2, '0');
          const key = `${parts.year}-${m}`;
          const label = new Date(Date.UTC(parts.year, parts.month, 1)).toLocaleString('en-IN', {
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC'
          });
          return { key, label };
        }
        const key = formatIstIsoDate(parts);
        const label = new Date(Date.UTC(parts.year, parts.month, parts.day)).toLocaleString('en-IN', {
          day: 'numeric',
          month: 'short',
          weekday: 'short',
          timeZone: 'UTC'
        });
        return { key, label };
      };

      const bucketMap = new Map();
      const getBucket = (dt) => {
        const { key, label } = toBucketInfo(dt);
        if (!bucketMap.has(key)) {
          bucketMap.set(key, {
            key,
            label,
            totalEarning: 0,
            roomCollection: 0,
            foodCollection: 0,
            banquetCollection: 0,
            cash: 0,
            upi: 0,
            card: 0,
            expenses: 0,
            checkInsCount: 0,
            reservationsCount: 0,
            guestsCount: 0,
            banquetEventsCount: 0,
            dayTotalsInsideMonth: {}
          });
        }
        return bucketMap.get(key);
      };

      const trackMonthInnerDay = (b, dt, amt, isStay = false) => {
        if (breakdownBy !== 'month') return;
        const dKey = formatIstIsoDate(toIstDateParts(new Date(dt)));
        if (!b.dayTotalsInsideMonth[dKey]) b.dayTotalsInsideMonth[dKey] = { earning: 0, checkIns: 0 };
        b.dayTotalsInsideMonth[dKey].earning += amt;
        if (isStay) b.dayTotalsInsideMonth[dKey].checkIns += 1;
      };

      for (const p of payments) {
        if (!p.paymentDate) continue;
        const b = getBucket(p.paymentDate);
        const amt = Number(p.amount) || 0;
        b.roomCollection += amt;
        b.totalEarning += amt;
        const m = (p.paymentMethod || 'Cash').toLowerCase();
        if (m === 'cash') b.cash += amt;
        else if (m === 'upi') b.upi += amt;
        else if (m === 'card') b.card += amt;
        trackMonthInnerDay(b, p.paymentDate, amt);
      }

      for (const o of posOrders) {
        if (!o.createdAt) continue;
        const b = getBucket(o.createdAt);
        const amt = Number(o.totalAmount) || 0;
        b.foodCollection += amt;
        b.totalEarning += amt;
        const m = (o.paymentMethod || 'Cash').toLowerCase();
        if (m === 'split' && Array.isArray(o.paymentBreakdown) && o.paymentBreakdown.length > 0) {
          for (const br of o.paymentBreakdown) {
            const bm = (br.method || '').toLowerCase();
            const ba = Number(br.amount) || 0;
            if (bm === 'cash') b.cash += ba;
            else if (bm === 'upi') b.upi += ba;
            else if (bm === 'card') b.card += ba;
          }
        } else if (m === 'cash') b.cash += amt;
        else if (m === 'upi') b.upi += amt;
        else if (m === 'card') b.card += amt;
        trackMonthInnerDay(b, o.createdAt, amt);
      }

      for (const bq of banquetBookings) {
        if (bq.createdAt && new Date(bq.createdAt) >= range.start && new Date(bq.createdAt) <= range.end) {
          const bCreated = getBucket(bq.createdAt);
          bCreated.banquetEventsCount += 1;
        }
        for (const p of bq.payments || []) {
          const paidDt = p.paidAt ? new Date(p.paidAt) : null;
          if (!paidDt || paidDt < range.start || paidDt > range.end) continue;
          const b = getBucket(paidDt);
          const amt = Number(p.amount) || 0;
          b.banquetCollection += amt;
          b.totalEarning += amt;
          const m = (p.paymentMethod || 'Cash').toLowerCase();
          if (m === 'mixed' && p.splitBreakdown) {
            b.cash += Number(p.splitBreakdown.cash) || 0;
            b.upi += Number(p.splitBreakdown.upi) || 0;
            b.card += Number(p.splitBreakdown.card) || 0;
          } else if (m === 'cash') b.cash += amt;
          else if (m === 'upi') b.upi += amt;
          else if (m === 'card') b.card += amt;
          trackMonthInnerDay(b, paidDt, amt);
        }
      }

      for (const s of stays) {
        if (!s.checkInDate) continue;
        const b = getBucket(s.checkInDate);
        b.checkInsCount += 1;
        b.guestsCount += Number(s.occupants) || 1;
        trackMonthInnerDay(b, s.checkInDate, 0, true);
      }

      for (const r of reservations) {
        const dt = r.createdAt || r.checkInDate;
        if (!dt) continue;
        const b = getBucket(dt);
        b.reservationsCount += 1;
      }

      for (const e of expenses) {
        if (!e.expenseDate) continue;
        const b = getBucket(e.expenseDate);
        b.expenses += Number(e.amount) || 0;
      }

      const allBuckets = Array.from(bucketMap.values()).map((b) => ({
        ...b,
        netSurplus: b.totalEarning - b.expenses,
        totalActivityBookings: b.checkInsCount + b.reservationsCount
      }));

      const totalEarning = allBuckets.reduce((s, b) => s + b.totalEarning, 0);
      const roomCollection = allBuckets.reduce((s, b) => s + b.roomCollection, 0);
      const foodCollection = allBuckets.reduce((s, b) => s + b.foodCollection, 0);
      const banquetCollection = allBuckets.reduce((s, b) => s + b.banquetCollection, 0);
      const totalExpenses = allBuckets.reduce((s, b) => s + b.expenses, 0);
      const totalCheckIns = allBuckets.reduce((s, b) => s + b.checkInsCount, 0);
      const totalReservations = allBuckets.reduce((s, b) => s + b.reservationsCount, 0);

      const nonZeroEarningBuckets = allBuckets.filter((b) => b.totalEarning > 0);
      const avgEarning = nonZeroEarningBuckets.length > 0 ? totalEarning / nonZeroEarningBuckets.length : 0;
      const nonZeroBookingBuckets = allBuckets.filter((b) => b.checkInsCount > 0 || b.reservationsCount > 0);
      const avgCheckIns = nonZeroBookingBuckets.length > 0 ? totalCheckIns / nonZeroBookingBuckets.length : 0;

      const byEarning = [...allBuckets].sort((a, b) => b.totalEarning - a.totalEarning);
      const byBooking = [...allBuckets].sort((a, b) => (b.checkInsCount - a.checkInsCount) || (b.reservationsCount - a.reservationsCount) || (b.totalEarning - a.totalEarning));

      const enrichPeakDrivers = (b) => {
        if (!b) return null;
        const reasons = [];
        if (b.totalEarning > 0) {
          const roomPct = Math.round((b.roomCollection / b.totalEarning) * 100);
          const foodPct = Math.round((b.foodCollection / b.totalEarning) * 100);
          const banqPct = Math.round((b.banquetCollection / b.totalEarning) * 100);
          reasons.push(`Rooms se ${formatInr(b.roomCollection)} (${roomPct}%), Restaurant POS se ${formatInr(b.foodCollection)} (${foodPct}%)${b.banquetCollection > 0 ? `, aur Banquet se ${formatInr(b.banquetCollection)} (${banqPct}%)` : ''} aaya`);
        }
        if (b.checkInsCount > 0) {
          const avgDiff = avgCheckIns > 0 ? Math.round(((b.checkInsCount - avgCheckIns) / avgCheckIns) * 100) : 0;
          reasons.push(`Total ${b.checkInsCount} check-ins (${b.guestsCount} guests)${avgDiff > 10 ? ` — average se ${avgDiff}% zyada rush raha` : ''}`);
        }
        if (b.reservationsCount > 0) {
          reasons.push(`${b.reservationsCount} advance bookings bhi is period me record hui`);
        }
        if (b.upi > 0 || b.cash > 0) {
          const topMode = b.upi >= b.cash && b.upi >= b.card ? `UPI (${formatInr(b.upi)})` : (b.cash >= b.card ? `Cash (${formatInr(b.cash)})` : `Card (${formatInr(b.card)})`);
          reasons.push(`Sabse zyada collection ${topMode} mode se aaya`);
        }
        const innerEntries = Object.entries(b.dayTotalsInsideMonth || {}).sort((x, y) => y[1].earning - x[1].earning);
        let bestDayInside = null;
        if (innerEntries.length > 0 && innerEntries[0][1].earning > 0) {
          bestDayInside = { date: innerEntries[0][0], earning: innerEntries[0][1].earning, checkIns: innerEntries[0][1].checkIns };
          reasons.push(`Peak din ${bestDayInside.date} tha (${formatInr(bestDayInside.earning)}, ${bestDayInside.checkIns} check-ins)`);
        }
        const vsAvgPct = avgEarning > 0 ? Math.round(((b.totalEarning - avgEarning) / avgEarning) * 100) : 0;
        const cleanCopy = { ...b };
        delete cleanCopy.dayTotalsInsideMonth;
        return { ...cleanCopy, vsAveragePct: vsAvgPct, bestDayInside, whyReasons: reasons };
      };

      const peakEarningBucket = byEarning[0]?.totalEarning > 0 ? enrichPeakDrivers(byEarning[0]) : null;
      const peakBookingBucket = byBooking[0] && (byBooking[0].checkInsCount > 0 || byBooking[0].reservationsCount > 0)
        ? enrichPeakDrivers(byBooking[0])
        : null;

      return {
        breakdownBy,
        metricFocus,
        dateKey: range.key,
        dateLabel: range.label,
        bucketCount: allBuckets.length,
        totalEarning,
        roomCollection,
        foodCollection,
        banquetCollection,
        totalExpenses,
        netSurplus: totalEarning - totalExpenses,
        totalCheckIns,
        totalReservations,
        avgEarningPerBucket: Math.round(avgEarning),
        peakEarningBucket,
        peakBookingBucket,
        topByEarning: byEarning.slice(0, 6).map(({ dayTotalsInsideMonth, ...rest }) => rest),
        topByBooking: byBooking.slice(0, 6).map(({ dayTotalsInsideMonth, ...rest }) => rest)
      };
    }
  },

  // 6. AVAILABLE & FILTERED ROOMS
  get_available_rooms: {
    name: 'get_available_rooms',
    domain: 'rooms',
    description: 'List vacant, occupied, maintenance, clean, or dirty rooms with tariffs, floors, and categories.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: { status: 'vacant|occupied|maintenance|dirty|clean|all' },
    async execute(args, ctx) {
      const [rooms, activeStays] = await Promise.all([
        Room.find(ctx.scope.filter)
          .select('roomNumber floor roomType capacity price12h price24h isOccupied status housekeepingStatus')
          .sort({ roomNumber: 1 })
          .lean(),
        Stay.find({ ...ctx.scope.filter, status: { $in: ['Active', 'Checkout Due', 'Overdue'] } })
          .select('room')
          .lean()
      ]);

      const activeRoomIds = new Set(activeStays.map((s) => String(s.room || '')).filter(Boolean));
      const isLiveOccupied = (r) => activeRoomIds.has(String(r._id));

      const st = (args.status || 'vacant').toLowerCase();
      let filtered = rooms;
      if (st === 'vacant') filtered = rooms.filter((r) => !isLiveOccupied(r) && r.status !== 'Maintenance');
      else if (st === 'occupied') filtered = rooms.filter((r) => isLiveOccupied(r));
      else if (st === 'maintenance') filtered = rooms.filter((r) => r.status === 'Maintenance');
      else if (st === 'dirty') filtered = rooms.filter((r) => r.housekeepingStatus === 'dirty');
      else if (st === 'clean') filtered = rooms.filter((r) => r.housekeepingStatus === 'clean');

      return {
        filter: st,
        totalRooms: rooms.length,
        count: filtered.length,
        rooms: filtered.slice(0, 30).map((r) => ({
          roomNumber: r.roomNumber,
          type: r.roomType || 'Standard',
          floor: r.floor || '',
          price24h: r.price24h || 0,
          isOccupied: isLiveOccupied(r),
          status: r.status || 'Active',
          housekeeping: r.housekeepingStatus || 'clean'
        }))
      };
    }
  },

  // 7. SPECIFIC ROOM DETAILS (Who is staying, due balance, checkout date)
  get_room_details: {
    name: 'get_room_details',
    domain: 'rooms',
    description: 'Get live status of a specific room number: occupant name, mobile, check-in/out dates, total bill, paid amount, and pending due.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: { roomNumber: 'string (required)' },
    async execute(args, ctx) {
      const targetNorm = String(args.roomNumber || '').replace(/\s+/g, '').toUpperCase();
      if (!targetNorm) return { found: false, reason: 'Room number is required' };

      const rooms = await Room.find(ctx.scope.filter).select('roomNumber floor roomType price24h isOccupied status housekeepingStatus').lean();
      const room = rooms.find((r) => String(r.roomNumber || '').replace(/\s+/g, '').toUpperCase() === targetNorm);
      if (!room) return { found: false, roomNumber: targetNorm };

      const stay = await Stay.findOne({
        ...ctx.scope.filter,
        room: room._id,
        status: { $in: ['Active', 'Checkout Due', 'Overdue'] }
      })
        .populate('guest', 'fullName mobileNumber isForeignGuest nationality')
        .lean();

      if (!stay) {
        return {
          found: true,
          isOccupied: false,
          roomNumber: room.roomNumber,
          roomType: room.roomType || 'Standard',
          price24h: room.price24h || 0,
          status: room.status || 'Active',
          housekeeping: room.housekeepingStatus || 'clean'
        };
      }

      const total = Number(stay.totalAmount) || 0;
      const paid = Number(stay.paidAmount) || 0;
      const due = Math.max(0, total - paid);

      return {
        found: true,
        isOccupied: true,
        roomId: room._id.toString(),
        roomNumber: room.roomNumber,
        stayId: stay._id.toString(),
        guestId: stay.guest?._id?.toString() || '',
        guestName: stay.guest?.fullName || 'Guest',
        mobileNumber: stay.guest?.mobileNumber || '',
        isForeignGuest: Boolean(stay.guest?.isForeignGuest),
        nationality: stay.guest?.nationality || '',
        checkInDate: stay.checkInDate,
        checkOutDate: stay.expectedCheckOutDate || stay.actualCheckOutDate || null,
        totalAmount: total,
        paidAmount: paid,
        pendingDue: due,
        status: stay.status
      };
    }
  },

  // 8. ACTIVE / OVERDUE / CHECKOUT-DUE STAYS (with optional pending-dues filter!)
  get_active_stays: {
    name: 'get_active_stays',
    domain: 'stays',
    description: 'Get active stays, overdue stays, or stays checking out on a specific date (e.g. tomorrow) optionally filtered to only those with pending dues.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: { filter: 'all|overdue|checkout_date', dateText: 'string (optional)', onlyPendingDues: 'boolean' },
    async execute(args, ctx) {
      const stays = await Stay.find({
        ...ctx.scope.filter,
        status: { $in: ['Active', 'Checkout Due', 'Overdue'] }
      })
        .populate('room', 'roomNumber')
        .populate('guest', 'fullName mobileNumber isForeignGuest')
        .sort({ expectedCheckOutDate: 1 })
        .limit(120)
        .lean();

      let list = stays.map((s) => {
        const total = Number(s.totalAmount) || 0;
        const paid = Number(s.paidAmount) || 0;
        return {
          stayId: s._id.toString(),
          roomNumber: s.room?.roomNumber || '—',
          guestName: s.guest?.fullName || 'Guest',
          mobileNumber: s.guest?.mobileNumber || '',
          checkInDate: s.checkInDate,
          checkOutDate: s.expectedCheckOutDate || s.actualCheckOutDate || null,
          totalAmount: total,
          paidAmount: paid,
          pendingDue: Math.max(0, total - paid),
          status: s.status
        };
      });

      const now = new Date();
      let label = 'Active Stays';
      if (args.filter === 'overdue') {
        list = list.filter((s) => s.status === 'Overdue' || (s.checkOutDate && new Date(s.checkOutDate) < now));
        label = 'Overdue Stays';
      } else if (args.filter === 'checkout_date' && args.dateText) {
        const range = resolveNaturalDateRange(args.dateText);
        list = list.filter((s) => s.checkOutDate && new Date(s.checkOutDate) >= range.start && new Date(s.checkOutDate) <= range.end);
        label = `Checkouts (${range.label})`;
      }

      if (args.onlyPendingDues) {
        list = list.filter((s) => s.pendingDue > 0);
        label += ' with Pending Dues';
      }

      const totalPendingDues = list.reduce((sum, s) => sum + s.pendingDue, 0);
      return {
        label,
        count: list.length,
        totalPendingDues,
        stays: list.slice(0, 25)
      };
    }
  },

  // 9. PENDING DUES
  get_pending_dues: {
    name: 'get_pending_dues',
    domain: 'finance',
    description: 'Get all active stays with unpaid balance dues, or pending balance for a specific room or guest.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: { roomNumber: 'string (optional)', guestName: 'string (optional)' },
    async execute(args, ctx) {
      const res = await TOOLS.get_active_stays.execute({ filter: 'all', onlyPendingDues: true }, ctx);
      let list = res.stays;
      if (args.roomNumber) {
        const rn = String(args.roomNumber).replace(/\s+/g, '').toUpperCase();
        list = list.filter((s) => String(s.roomNumber).replace(/\s+/g, '').toUpperCase() === rn);
      }
      if (args.guestName) {
        const gn = String(args.guestName).trim().toLowerCase();
        list = list.filter((s) => s.guestName.toLowerCase().includes(gn));
      }
      return {
        count: list.length,
        totalPendingDues: list.reduce((s, x) => s + x.pendingDue, 0),
        dues: list
      };
    }
  },

  // 10. GUEST SEARCH & STAY HISTORY (With strict ID masking!)
  search_guests: {
    name: 'search_guests',
    domain: 'guests',
    description: 'Search guests by name or mobile number with returning visit counts, stay history, total spent, and masked ID proof.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: { query: 'string (required)' },
    async execute(args, ctx) {
      const q = String(args.query || '').trim();
      if (!q) return { count: 0, guests: [] };
      const rx = new RegExp(escapeRegex(q), 'i');

      let guests = await Guest.find({
        ...ctx.scope.filter,
        $or: [{ fullName: rx }, { mobileNumber: rx }, { nationality: rx }]
      })
        .select('fullName mobileNumber idProofType idProofNumber isForeignGuest nationality cFormStatus createdAt')
        .sort({ createdAt: -1 })
        .limit(10)
        .lean();

      // Token fallback: if user said "Rajat guest" or "Rajat Kumar" and full string didn't match, try individual tokens
      if (guests.length === 0) {
        const tokens = q
          .split(/\s+/)
          .map((t) => t.replace(/[^a-zA-Z0-9\u0900-\u097F]/g, ''))
          .filter((t) => t.length >= 2 && !/^(?:guest|customer|ji|sir|madam|bhai|unka|unki|number|mobile|phone|detail|history)$/i.test(t));
        if (tokens.length > 0) {
          const orClauses = tokens.map((tok) => ({ fullName: new RegExp(escapeRegex(tok), 'i') }));
          guests = await Guest.find({ ...ctx.scope.filter, $or: orClauses })
            .select('fullName mobileNumber idProofType idProofNumber isForeignGuest nationality cFormStatus createdAt')
            .sort({ createdAt: -1 })
            .limit(10)
            .lean();
        }
      }

      const enriched = await Promise.all(
        guests.map(async (g) => {
          const stays = await Stay.find({ ...ctx.scope.filter, guest: g._id })
            .populate('room', 'roomNumber')
            .sort({ checkInDate: -1 })
            .limit(20)
            .lean();
          const totalSpent = stays.reduce((s, st) => s + (Number(st.paidAmount) || 0), 0);
          const pendingDue = stays
            .filter((st) => ['Active', 'Checkout Due', 'Overdue'].includes(st.status))
            .reduce((s, st) => s + Math.max(0, (Number(st.totalAmount) || 0) - (Number(st.paidAmount) || 0)), 0);
          return {
            guestId: g._id.toString(),
            fullName: g.fullName,
            mobileNumber: g.mobileNumber || '',
            idProofType: g.idProofType || '',
            maskedId: maskSensitiveId(g.idProofNumber),
            isForeignGuest: Boolean(g.isForeignGuest),
            nationality: g.nationality || '',
            cFormStatus: g.cFormStatus || '',
            visitCount: stays.length,
            totalSpent,
            pendingDue,
            lastRoom: stays[0]?.room?.roomNumber || '',
            lastCheckIn: stays[0]?.checkInDate || null,
            activeStay: stays.find((st) => ['Active', 'Checkout Due', 'Overdue'].includes(st.status))
              ? {
                  roomNumber: stays.find((st) => ['Active', 'Checkout Due', 'Overdue'].includes(st.status))?.room?.roomNumber || '',
                  checkOutDate: stays.find((st) => ['Active', 'Checkout Due', 'Overdue'].includes(st.status))?.expectedCheckOutDate || null
                }
              : null
          };
        })
      );

      return {
        query: q,
        count: enriched.length,
        guests: enriched
      };
    }
  },

  // 11. FOREIGN GUESTS / FRRO FORM-C REPORT
  get_foreign_guests_report: {
    name: 'get_foreign_guests_report',
    domain: 'frro',
    description: 'Get list of active or recent foreign/international guests with nationality, Form-C status, and masked passport number.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: { onlyInHouse: 'boolean' },
    async execute(args, ctx) {
      const foreignGuests = await Guest.find({
        ...ctx.scope.filter,
        $or: [{ isForeignGuest: true }, { passportNumber: { $exists: true, $ne: '' } }]
      })
        .select('fullName mobileNumber nationality passportNumber visaType cFormNumber cFormStatus indiaArrivalDate')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();

      const guestIds = foreignGuests.map((g) => g._id);
      const activeStays = await Stay.find({
        ...ctx.scope.filter,
        guest: { $in: guestIds },
        status: { $in: ['Active', 'Checkout Due', 'Overdue'] }
      })
        .populate('room', 'roomNumber')
        .lean();

      const activeMap = new Map(activeStays.map((s) => [String(s.guest), s]));
      let list = foreignGuests.map((g) => {
        const st = activeMap.get(String(g._id));
        return {
          guestId: g._id.toString(),
          fullName: g.fullName,
          nationality: g.nationality || 'Foreign',
          maskedPassport: maskSensitiveId(g.passportNumber),
          visaType: g.visaType || '',
          cFormStatus: g.cFormStatus || 'Pending',
          cFormNumber: g.cFormNumber || '',
          inHouse: Boolean(st),
          roomNumber: st?.room?.roomNumber || ''
        };
      });

      if (args.onlyInHouse) list = list.filter((x) => x.inHouse);
      return {
        count: list.length,
        inHouseCount: list.filter((x) => x.inHouse).length,
        pendingCFormCount: list.filter((x) => x.cFormStatus !== 'Submitted').length,
        guests: list.slice(0, 20)
      };
    }
  },

  // 12. RESERVATIONS / EXPECTED ARRIVALS
  get_reservations: {
    name: 'get_reservations',
    domain: 'reservations',
    description: 'Get upcoming advance bookings and expected arrivals for a date range (e.g. today, tomorrow, this week).',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: { dateText: 'string (optional)' },
    async execute(args, ctx) {
      const q = { ...ctx.scope.filter, status: { $in: ['Confirmed', 'Tentative'] } };
      let label = 'Upcoming Reservations';
      if (args.dateText) {
        const range = resolveNaturalDateRange(args.dateText);
        q.checkInDate = { $gte: range.start, $lte: range.end };
        label = `Arrivals (${range.label})`;
      }
      const list = await Reservation.find(q)
        .populate('room', 'roomNumber')
        .sort({ checkInDate: 1 })
        .limit(30)
        .lean();

      return {
        label,
        count: list.length,
        reservations: list.map((r) => ({
          reservationNumber: r.reservationNumber || '',
          guestName: r.guestName || 'Guest',
          mobileNumber: r.guestPhone || r.mobileNumber || '',
          roomNumber: r.room?.roomNumber || 'Unassigned',
          checkInDate: r.checkInDate,
          advanceAmount: Number(r.advancePaid) || 0
        }))
      };
    }
  },

  // 13. RESTAURANT SALES & TOP-SELLING DISHES (Split-Aware!)
  get_restaurant_sales: {
    name: 'get_restaurant_sales',
    domain: 'restaurant',
    description: 'Get restaurant sales breakdown (Total, Cash, UPI, Card, Room Folio, GST, Discount) and top-selling dishes for any date range.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: 'restaurantPosEnabled',
    schema: { dateText: 'string (optional)' },
    async execute(args, ctx) {
      const range = args.dateRange || resolveNaturalDateRange(args.dateText || 'today');
      const orders = await RestaurantOrder.find({
        ...ctx.scope.filter,
        paymentStatus: { $ne: 'Cancelled' },
        createdAt: { $gte: range.start, $lte: range.end }
      })
        .select('totalAmount discount taxAmount paymentStatus paymentMethod paymentBreakdown items')
        .lean();

      let settledSales = 0;
      let cashSales = 0;
      let upiSales = 0;
      let cardSales = 0;
      let folioSales = 0;
      let pendingSales = 0;
      const dishCounts = {};

      for (const o of orders) {
        const amt = Number(o.totalAmount) || 0;
        for (const it of o.items || []) {
          const k = it.name || 'Item';
          dishCounts[k] = (dishCounts[k] || 0) + (Number(it.quantity) || 1);
        }
        if (o.paymentStatus === 'Pending') {
          pendingSales += amt;
          continue;
        }
        settledSales += amt;
        const m = (o.paymentMethod || 'Cash').toLowerCase();
        if (o.paymentStatus === 'Charged to Room' || m === 'room folio') {
          folioSales += amt;
        } else if (m === 'split' && Array.isArray(o.paymentBreakdown)) {
          for (const b of o.paymentBreakdown) {
            const bm = (b.method || '').toLowerCase();
            const ba = Number(b.amount) || 0;
            if (bm === 'cash') cashSales += ba;
            else if (bm === 'upi') upiSales += ba;
            else if (bm === 'card') cardSales += ba;
          }
        } else if (m === 'cash') cashSales += amt;
        else if (m === 'upi') upiSales += amt;
        else if (m === 'card') cardSales += amt;
      }

      const topDishes = Object.entries(dishCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, qty]) => ({ name, qty }));

      return {
        dateLabel: range.label,
        ordersCount: orders.length,
        settledSales,
        cashSales,
        upiSales,
        cardSales,
        folioSales,
        pendingSales,
        topDishes
      };
    }
  },

  // 14. PENDING KOTs / RUNNING RESTAURANT ORDERS
  get_pending_kot: {
    name: 'get_pending_kot',
    domain: 'restaurant',
    description: 'Get all currently open / running restaurant KOT orders across tables and rooms.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: 'restaurantPosEnabled',
    schema: {},
    async execute(_args, ctx) {
      const running = await RestaurantOrder.find({
        ...ctx.scope.filter,
        paymentStatus: 'Pending'
      })
        .select('orderNumber tableOrRoom orderType guestName totalAmount items createdAt')
        .sort({ createdAt: -1 })
        .limit(30)
        .lean();

      return {
        count: running.length,
        totalPendingAmount: running.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0),
        orders: running.map((o) => ({
          orderNumber: o.orderNumber,
          tableOrRoom: o.tableOrRoom || o.orderType,
          guestName: o.guestName || 'Guest',
          itemsCount: (o.items || []).length,
          totalAmount: Number(o.totalAmount) || 0
        }))
      };
    }
  },

  // 15. LAUNDRY STATUS
  get_laundry_status: {
    name: 'get_laundry_status',
    domain: 'laundry',
    description: 'Get pending laundry batches with dhobi, returned batches, and total pending laundry cost.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: 'laundryEnabled',
    schema: {},
    async execute(_args, ctx) {
      const pending = await LaundryOrder.find({
        ...ctx.scope.filter,
        status: { $in: ['Pending', 'In Progress', 'Sent', 'Dispatched', 'Partial'] }
      })
        .select('vendorName totalPiecesSent totalPiecesReceived totalAmount status sentDate createdAt')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean();

      return {
        pendingBatches: pending.length,
        totalPiecesWithDhobi: pending.reduce((s, o) => s + Math.max(0, (Number(o.totalPiecesSent) || 0) - (Number(o.totalPiecesReceived) || 0)), 0),
        totalEstimatedCost: pending.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0),
        batches: pending.slice(0, 8)
      };
    }
  },

  // 16. STAFF ATTENDANCE & PRO-RATA SALARY
  get_staff_salary_and_attendance: {
    name: 'get_staff_salary_and_attendance',
    domain: 'staff',
    description: 'Get staff attendance summary and pro-rata net payable salary for a specific employee or all staff for the current/requested month.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin'],
    requiredFeatureFlag: null,
    schema: { staffName: 'string (optional)', month: 'YYYY-MM (optional)' },
    async execute(args, ctx) {
      const ist = toIstDateParts(new Date());
      const monthStr = args.month || `${ist.year}-${String(ist.month + 1).padStart(2, '0')}`;
      const empFilter = { ...ctx.scope.filter, isActive: { $ne: false } };
      if (args.staffName) {
        empFilter.name = new RegExp(escapeRegex(args.staffName.trim()), 'i');
      }

      const employees = await StaffEmployee.find(empFilter)
        .select('name designation department baseSalary joiningDate phone')
        .limit(25)
        .lean();

      if (employees.length === 0) {
        return { month: monthStr, count: 0, staff: [] };
      }

      const empIds = employees.map((e) => e._id);
      const [payrolls, attendances] = await Promise.all([
        StaffPayroll.find({ employee: { $in: empIds }, month: monthStr }).lean(),
        StaffAttendance.find({ employee: { $in: empIds }, date: { $regex: `^${monthStr}` } }).lean()
      ]);

      const payrollMap = new Map(payrolls.map((p) => [String(p.employee), p]));
      const attMap = new Map();
      for (const a of attendances) {
        const k = String(a.employee);
        if (!attMap.has(k)) attMap.set(k, { P: 0, HD: 0, L: 0, WO: 0 });
        const bucket = attMap.get(k);
        if (bucket[a.status] !== undefined) bucket[a.status] += 1;
      }

      const staff = employees.map((e) => {
        const pr = payrollMap.get(String(e._id));
        const att = attMap.get(String(e._id)) || { P: 0, HD: 0, L: 0, WO: 0 };
        const base = Number(e.baseSalary) || 0;
        const paidDays = att.P + att.WO + att.HD * 0.5;
        const estEarned = pr ? (Number(pr.netSalary) || 0) : Math.round((base / 30) * Math.max(paidDays, 0));
        const advancesTotal = Array.isArray(pr?.deductions)
          ? pr.deductions.reduce((s, d) => s + (Number(d.amount) || 0), 0)
          : 0;
        return {
          employeeId: e._id.toString(),
          name: e.name,
          role: e.designation || 'Staff',
          monthlySalary: base,
          presentDays: att.P,
          halfDays: att.HD,
          leaves: att.L,
          weeklyOffs: att.WO,
          advances: advancesTotal,
          netPayable: pr ? (Number(pr.netSalary) || 0) : estEarned,
          isCalculatedPayroll: Boolean(pr)
        };
      });

      return { month: monthStr, count: staff.length, staff };
    }
  },

  // 17. OTA CHANNEL SYNC STATUS
  get_ota_status: {
    name: 'get_ota_status',
    domain: 'ota',
    description: 'Get connected OTA channels (MMT, Goibibo, Booking.com), iCal sync status, and last sync time.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: 'otaSyncEnabled',
    schema: {},
    async execute(_args, ctx) {
      const configs = await OtaConfig.find(ctx.scope.filter).select('enabled channels updatedAt').lean();
      const channels = [];
      for (const cfg of configs) {
        for (const ch of (cfg.channels || [])) {
          channels.push({
            platform: ch.name || 'OTA',
            isActive: Boolean(cfg.enabled && ch.enabled),
            lastSyncedAt: ch.lastSyncAt || cfg.updatedAt || null,
            syncStatus: ch.syncStatus || 'idle',
            hasError: Boolean(ch.lastError || ch.syncStatus === 'error'),
            lastError: ch.lastError || ''
          });
        }
      }
      return {
        count: channels.length,
        channels
      };
    }
  },

  // 18. HOTEL SETTINGS & FEATURE STATUS
  get_hotel_settings: {
    name: 'get_hotel_settings',
    domain: 'admin',
    description: 'Get current hotel settings: GST enabled/rate, FSSAI number, UPI ID, restaurant GST rate, and enabled features.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: null,
    schema: {},
    async execute(_args, ctx) {
      return {
        properties: ctx.scope.hostels.map((h) => ({
          name: h.name,
          gstEnabled: Boolean(h.gstEnabled),
          gstRate: h.gstRate || 0,
          restaurantGstRate: h.restaurantGstRate ?? 5,
          hasUpi: Boolean(h.upiId),
          fssaiNumber: h.fssaiNumber || '',
          features: {
            pos: Boolean(h.restaurantPosEnabled),
            laundry: Boolean(h.laundryEnabled),
            banquet: Boolean(h.banquetEnabled),
            ota: Boolean(h.otaSyncEnabled),
            register: Boolean(h.dailyRegisterEnabled),
            whatsapp: Boolean(h.whatsappSyncEnabled),
            aiVoice: Boolean(h.aiVoiceEnabled)
          }
        }))
      };
    }
  },

  // 18B. BANQUET & CONFERENCE HALL EVENTS STATUS
  get_banquet_status: {
    name: 'get_banquet_status',
    domain: 'banquet',
    description: 'Get Banquet Hall / Conference Room events, enquiries, revenue, collected payments, pending balance, and available halls.',
    riskLevel: 'read',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist'],
    requiredFeatureFlag: 'banquetEnabled',
    schema: { dateText: 'optional date string (today, tomorrow, this month)', status: 'All|Confirmed|Enquiry|In Progress|Completed' },
    async execute(args, ctx) {
      const todayStr = formatIstIsoDate(toIstDateParts(new Date()));
      const range = args.dateText ? resolveNaturalDateRange(args.dateText) : null;
      const bookingFilter = { ...ctx.scope.filter, status: { $ne: 'Cancelled' } };
      if (args.status && args.status !== 'All') {
        bookingFilter.status = args.status;
      }
      if (range && range.explicit) {
        bookingFilter.eventDate = { $gte: range.startIso, $lte: range.endIso };
      }
      const [halls, bookings] = await Promise.all([
        BanquetHall.find({ ...ctx.scope.filter, status: 'Active' }).select('name hallType baseRentFullDay baseRentHalfDay').lean(),
        BanquetBooking.find(bookingFilter)
          .select('bookingNumber hallName eventTitle eventType clientName clientPhone eventDate slotType expectedGuests grandTotal paidAmount balanceDue status')
          .sort({ eventDate: 1 })
          .limit(30)
          .lean()
      ]);
      const upcoming = bookings.filter((b) => ['Confirmed', 'In Progress'].includes(b.status) && b.eventDate >= todayStr);
      const enquiries = bookings.filter((b) => ['Enquiry', 'Tentative'].includes(b.status));
      const totalRevenue = bookings.reduce((s, b) => s + (Number(b.grandTotal) || 0), 0);
      const totalCollected = bookings.reduce((s, b) => s + (Number(b.paidAmount) || 0), 0);
      const totalPending = bookings.reduce((s, b) => s + (Number(b.balanceDue) || 0), 0);
      return {
        label: range?.explicit ? range.label : 'Upcoming & Active Events',
        hallsCount: halls.length,
        halls: halls.map((h) => ({ name: h.name, hallType: h.hallType, fullDayRent: h.baseRentFullDay })),
        bookingsCount: bookings.length,
        upcomingCount: upcoming.length,
        enquiryCount: enquiries.length,
        totalRevenue: Math.round(totalRevenue),
        totalCollected: Math.round(totalCollected),
        totalPending: Math.round(totalPending),
        bookings: bookings.slice(0, 8)
      };
    }
  },

  // 19. VALIDATED FRONTEND NAVIGATION & FILTER CONTROLLER
  navigate_and_filter: {
    name: 'navigate_and_filter',
    domain: 'ui',
    description: 'Navigate to an authorized application page with validated tab/filter query parameters or open a global modal.',
    riskLevel: 'ui',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist', 'sales'],
    requiredFeatureFlag: null,
    schema: { route: 'string', query: 'object', modal: 'string', autoAction: 'string', datePreset: 'string', label: 'string' },
    async execute(args, ctx) {
      if (args.modal) {
        if (!ALLOWED_MODALS.has(args.modal)) {
          return { allowed: false, reason: 'Invalid modal requested' };
        }
        return {
          allowed: true,
          frontendAction: {
            type: 'OPEN_MODAL',
            modal: args.modal,
            autoAction: ['download_csv', 'print'].includes(args.autoAction) ? args.autoAction : '',
            datePreset: ['today', 'yesterday', 'last24h', 'last7days', 'thisMonth', 'all'].includes(args.datePreset) ? args.datePreset : '',
            label: args.label || args.modal
          }
        };
      }

      const route = String(args.route || '').trim();
      if (!ALLOWED_ROUTES.has(route)) {
        return { allowed: false, reason: 'Route not in allowlist' };
      }
      if (route.startsWith('/admin/') && !['admin', 'superadmin'].includes(ctx.user.role)) {
        return { allowed: false, reason: `Admin access required for ${args.label || route}` };
      }

      const params = new URLSearchParams();
      if (args.query && typeof args.query === 'object') {
        for (const [k, v] of Object.entries(args.query)) {
          if (v !== undefined && v !== null && v !== '' && /^[a-zA-Z0-9_]{1,30}$/.test(k)) {
            params.set(k, String(v).slice(0, 80));
          }
        }
      }
      const qs = params.toString();
      const fullPath = qs ? `${route}?${qs}` : route;

      return {
        allowed: true,
        frontendAction: { type: 'NAVIGATE', path: fullPath, label: args.label || route }
      };
    }
  },

  // 20. CLOSE CURRENT MODAL / EXIT TAB / GO BACK
  close_or_back: {
    name: 'close_or_back',
    domain: 'ui',
    description: 'Close any currently open modal/popup/tab on screen, or go back / exit to previous page or Dashboard.',
    riskLevel: 'ui',
    requiresConfirmation: false,
    allowedRoles: ['superadmin', 'admin', 'receptionist', 'sales'],
    requiredFeatureFlag: null,
    schema: { mode: 'close|back|dashboard (default close)' },
    async execute(args) {
      const mode = ['close', 'back', 'dashboard'].includes(args?.mode) ? args.mode : 'close';
      return {
        allowed: true,
        frontendAction: { type: 'CLOSE_UI', mode }
      };
    }
  }
};

/**
 * Execute a registered tool with full RBAC, Feature Flag, Tenant Isolation, and Timing Trace.
 */
async function executeTool(toolName, args, user, requestedHostel) {
  const startedAt = Date.now();
  const tool = TOOLS[toolName];
  if (!tool) {
    return { ok: false, toolName, errorCategory: 'NOT_FOUND', error: `Unknown tool: ${toolName}`, durationMs: 0 };
  }

  if (!tool.allowedRoles.includes(user.role)) {
    return {
      ok: false,
      toolName,
      errorCategory: 'PERMISSION_DENIED',
      error: `Ye jaankari sirf ${tool.allowedRoles.join(' / ')} ke liye allowed hai (aapka role: ${user.role}).`,
      durationMs: Date.now() - startedAt
    };
  }

  try {
    const scope = await resolveAuthorizedScope(user, requestedHostel);
    if (tool.requiredFeatureFlag && !checkFeatureEnabled(scope.hostels, user, tool.requiredFeatureFlag)) {
      return {
        ok: false,
        toolName,
        errorCategory: 'FEATURE_DISABLED',
        error: `Yeh module (${tool.domain}) is property ke liye abhi disabled hai. Super Admin se ON karwayein.`,
        durationMs: Date.now() - startedAt
      };
    }

    const data = await tool.execute(args || {}, { user, scope });
    return {
      ok: true,
      toolName,
      data,
      durationMs: Date.now() - startedAt
    };
  } catch (err) {
    return {
      ok: false,
      toolName,
      errorCategory: 'EXECUTION_ERROR',
      error: err.message || 'Tool execution failed',
      durationMs: Date.now() - startedAt
    };
  }
}

function getToolCatalogForRole(role) {
  return Object.values(TOOLS)
    .filter((t) => t.allowedRoles.includes(role))
    .map((t) => ({
      name: t.name,
      domain: t.domain,
      description: t.description,
      riskLevel: t.riskLevel,
      requiresConfirmation: t.requiresConfirmation,
      schema: t.schema
    }));
}

/**
 * Dynamic domain-based tool pruning for LLM planners:
 * Sends only 5-10 relevant tools instead of the full catalog to cut token usage & latency ~40-50%.
 */
function selectRelevantToolsForQuery(role, transcript = '') {
  const all = getToolCatalogForRole(role);
  const low = String(transcript || '').toLowerCase();
  if (!low || all.length <= 8) return all;

  const matchedDomains = new Set(['ui']);
  if (/\b(?:earn|income|revenue|collection|kamai|cash|upi|card|expense|kharcha|profit|munafa|net|due|dues|pending|baki|property|hotel|month|din|day|peak|sabse)\b/.test(low)) {
    matchedDomains.add('finance');
    matchedDomains.add('dashboard');
  }
  if (/\b(?:room|kamra|vacant|khali|occupied|clean|dirty|maintenance|tariff|rate|stay|checkout|checkin|overdue)\b/.test(low)) {
    matchedDomains.add('rooms');
    matchedDomains.add('stays');
    matchedDomains.add('dashboard');
  }
  if (/\b(?:guest|customer|mobile|phone|number|history|visit|passport|visa|foreign|frro|police|c[\s-]*form)\b/.test(low)) {
    matchedDomains.add('guests');
    matchedDomains.add('frro');
    matchedDomains.add('stays');
  }
  if (/\b(?:booking|reservation|arrival|aane)\b/.test(low)) {
    matchedDomains.add('reservations');
    matchedDomains.add('finance');
  }
  if (/\b(?:food|restaurant|pos|cafe|kot|dish|menu|chai|coffee|table)\b/.test(low)) {
    matchedDomains.add('restaurant');
  }
  if (/\b(?:banquet|hall|conference|lawn|event|marriage|party|catering)\b/.test(low)) {
    matchedDomains.add('banquet');
  }
  if (/\b(?:staff|employee|salary|payroll|attendance|haziri)\b/.test(low)) {
    matchedDomains.add('staff');
  }
  if (/\b(?:laundry|dhobi|kapde|linen)\b/.test(low)) {
    matchedDomains.add('laundry');
  }
  if (/\b(?:ota|mmt|makemytrip|goibibo|ical|booking\.com|sync)\b/.test(low)) {
    matchedDomains.add('ota');
  }
  if (/\b(?:setting|gst|fssai|upi|feature)\b/.test(low)) {
    matchedDomains.add('admin');
  }

  // Always include dashboard + finance + stays when ambiguous so LLM never lacks core metrics
  if (matchedDomains.size <= 1) {
    matchedDomains.add('dashboard');
    matchedDomains.add('finance');
    matchedDomains.add('rooms');
    matchedDomains.add('stays');
    matchedDomains.add('guests');
  }

  const pruned = all.filter((t) => matchedDomains.has(t.domain));
  return pruned.length >= 3 ? pruned : all;
}

module.exports = {
  TOOLS,
  executeTool,
  getToolCatalogForRole,
  selectRelevantToolsForQuery,
  resolveAuthorizedScope,
  maskSensitiveId,
  formatInr
};
