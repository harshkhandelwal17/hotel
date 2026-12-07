const mongoose = require('mongoose');
const VoiceAgentMemory = require('../models/VoiceAgentMemory');
const VoiceAuditLog = require('../models/VoiceAuditLog');
const Hostel = require('../models/Hostel');
const Room = require('../models/Room');
const Stay = require('../models/Stay');
const Guest = require('../models/Guest');
const Reservation = require('../models/Reservation');
const Payment = require('../models/Payment');
const Expense = require('../models/Expense');
const RestaurantOrder = require('../models/RestaurantOrder');
const MenuItem = require('../models/MenuItem');
const LaundryOrder = require('../models/LaundryOrder');
const OtaConfig = require('../models/OtaConfig');
const User = require('../models/User');
const { assertHostelAccess } = require('../utils/hostelAccess');
const { getCapabilitiesForRole } = require('../config/voiceCapabilityRegistry');

const VALID_INTENTS = new Set([
  'CHECK_IN',
  'CHECK_OUT',
  'EXTEND_STAY',
  'COLLECT_PAYMENT',
  'CREATE_RESERVATION',
  'ADD_EXPENSE',
  'ROOM_MAINTENANCE',
  'ROOM_ACTIVATE',
  'ROOM_HOUSEKEEPING',
  'SEND_REMINDER',
  'UNIVERSAL_SEARCH',
  'QUERY_ANALYTICS',
  'QUERY_COMPARE',
  'QUERY_AUDIT_LOGS',
  'QUERY_VACANT',
  'QUERY_OCCUPIED',
  'QUERY_OVERDUE',
  'QUERY_COLLECTION',
  'QUERY_EXPENSES',
  'QUERY_DUES',
  'QUERY_ARRIVALS',
  'QUERY_RESTAURANT',
  'QUERY_LAUNDRY',
  'QUERY_GUEST',
  'QUERY_OTA',
  'QUERY_SUMMARY',
  'QUERY_ROOM',
  'NAVIGATE'
]);

const STOP_WORDS = new Set([
  'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'me', 'mein', 'se', 'par', 'pe',
  'the', 'a', 'an', 'is', 'are', 'to', 'of', 'in', 'for', 'please', 'bhai',
  'bro', 'sir', 'ji', 'karo', 'kar', 'do', 'de', 'dena', 'karna', 'kardo'
]);

function tokenizeForLearning(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\b\d+\b/g, ' ') // strip room numbers / amounts so model learns pure phrasing
    .replace(/[^a-z\u0900-\u097F\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
    .slice(0, 12);
}

async function resolveTargetHostel(req) {
  const input = req.query.hostel || req.body.hostel;
  if (input && input !== 'all' && mongoose.Types.ObjectId.isValid(input)) {
    await assertHostelAccess(req.user, input, false);
    return input;
  }
  if (req.user?.assignedHostel) {
    const id = typeof req.user.assignedHostel === 'object' ? req.user.assignedHostel._id : req.user.assignedHostel;
    return id.toString();
  }
  if (req.user?.role === 'admin') {
    const owned = await Hostel.findOne({ owner: req.user.id || req.user._id }).select('_id').lean();
    if (owned) return owned._id.toString();
  }
  return null;
}

// @desc    Get hotel's self-learned voice brain (phrases + Naive-Bayes weights + stats)
// @route   GET /api/voice-agent/brain
// @access  Private
exports.getVoiceBrain = async (req, res, next) => {
  try {
    const hostelId = await resolveTargetHostel(req);
    if (!hostelId) {
      return res.status(200).json({
        success: true,
        data: { phrases: [], tokenWeights: {}, intentCounts: {}, totalCommands: 0, successfulCommands: 0, correctionsLearned: 0 }
      });
    }

    const mem = await VoiceAgentMemory.findOne({ hostel: hostelId }).lean();
    if (!mem) {
      return res.status(200).json({
        success: true,
        data: { phrases: [], tokenWeights: {}, intentCounts: {}, totalCommands: 0, successfulCommands: 0, correctionsLearned: 0 }
      });
    }

    res.status(200).json({
      success: true,
      data: {
        phrases: (mem.phrases || []).slice(-120),
        tokenWeights: mem.tokenWeights || {},
        intentCounts: mem.intentCounts || {},
        totalCommands: mem.totalCommands || 0,
        successfulCommands: mem.successfulCommands || 0,
        correctionsLearned: mem.correctionsLearned || 0,
        lastTrainedAt: mem.lastTrainedAt
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Self-learn from a confirmed/corrected command (updates hotel's own model daily)
// @route   POST /api/voice-agent/learn
// @access  Private
exports.learnVoiceCommand = async (req, res, next) => {
  try {
    const hostelId = await resolveTargetHostel(req);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Property context required' });
    }

    const { phrase, intent, isCorrection = false } = req.body;
    if (!phrase || !VALID_INTENTS.has(intent)) {
      return res.status(400).json({ success: false, message: 'Valid phrase and intent are required' });
    }

    const cleanPhrase = String(phrase).trim().toLowerCase().slice(0, 140);
    const tokens = tokenizeForLearning(cleanPhrase);
    if (tokens.length === 0) {
      return res.status(200).json({ success: true, message: 'No learnable tokens' });
    }

    let mem = await VoiceAgentMemory.findOne({ hostel: hostelId });
    if (!mem) {
      mem = new VoiceAgentMemory({ hostel: hostelId });
    }

    // 1. Update phrase memory (keep latest 200 phrases per hotel)
    const existingIdx = mem.phrases.findIndex((p) => p.phrase === cleanPhrase);
    if (existingIdx !== -1) {
      mem.phrases[existingIdx].intent = intent;
      mem.phrases[existingIdx].hits = (mem.phrases[existingIdx].hits || 1) + (isCorrection ? 3 : 1);
      mem.phrases[existingIdx].lastUsedAt = new Date();
    } else {
      mem.phrases.push({
        phrase: cleanPhrase,
        tokens,
        intent,
        hits: isCorrection ? 3 : 1,
        lastUsedAt: new Date()
      });
      if (mem.phrases.length > 200) {
        mem.phrases = mem.phrases.slice(-200);
      }
    }

    // 2. Update Naive-Bayes unigram + bi-gram weights (corrections carry 3x weight so agent adapts immediately!)
    const weightDelta = isCorrection ? 3 : 1;
    const weights = { ...(mem.tokenWeights || {}) };
    const bigrams = [];
    for (let i = 0; i < tokens.length - 1; i++) {
      bigrams.push(`${tokens[i]}_${tokens[i + 1]}`);
    }
    for (const tok of [...tokens, ...bigrams]) {
      if (!weights[tok] || typeof weights[tok] !== 'object') {
        weights[tok] = {};
      }
      weights[tok][intent] = (Number(weights[tok][intent]) || 0) + weightDelta;
    }
    // Cap vocabulary size to top 800 tokens/bigrams so document stays tiny & ultra-fast
    const vocabKeys = Object.keys(weights);
    if (vocabKeys.length > 800) {
      vocabKeys.slice(0, vocabKeys.length - 800).forEach((k) => delete weights[k]);
    }
    mem.tokenWeights = weights;
    mem.markModified('tokenWeights');

    const intentCounts = { ...(mem.intentCounts || {}) };
    intentCounts[intent] = (Number(intentCounts[intent]) || 0) + weightDelta;
    mem.intentCounts = intentCounts;
    mem.markModified('intentCounts');

    mem.totalCommands = (mem.totalCommands || 0) + 1;
    mem.successfulCommands = (mem.successfulCommands || 0) + 1;
    if (isCorrection) {
      mem.correctionsLearned = (mem.correctionsLearned || 0) + 1;
    }
    mem.lastTrainedAt = new Date();

    await mem.save();

    res.status(200).json({
      success: true,
      data: {
        phrases: mem.phrases.slice(-120),
        tokenWeights: mem.tokenWeights,
        intentCounts: mem.intentCounts,
        totalCommands: mem.totalCommands,
        successfulCommands: mem.successfulCommands,
        correctionsLearned: mem.correctionsLearned,
        lastTrainedAt: mem.lastTrainedAt
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Full-Software Live Intelligence Snapshot across EVERY tab (Rooms, Stays, Collection, Expenses, POS, Laundry, OTA, Staff)
// @route   GET /api/voice-agent/snapshot
// @access  Private
exports.getHotelLiveSnapshot = async (req, res, next) => {
  try {
    const hostelId = await resolveTargetHostel(req);
    const hostelFilter = hostelId ? { hostel: new mongoose.Types.ObjectId(hostelId) } : {};

    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);

    const [
      rooms,
      activeStays,
      todayPayments,
      todayExpenses,
      todayFoodOrders,
      pendingLaundry,
      otaConfig,
      staffCount
    ] = await Promise.all([
      Room.find({ ...hostelFilter, status: 'Active' }).select('roomNumber isOccupied price24h roomType').lean(),
      Stay.find({ ...hostelFilter, status: 'Active' })
        .populate('room', 'roomNumber')
        .populate('guest', 'fullName phone')
        .select('room guest totalAmount paidAmount expectedCheckOutDate')
        .lean(),
      Payment.find({ ...hostelFilter, paymentDate: { $gte: startOfToday, $lte: endOfToday } })
        .select('amount paymentMethod')
        .lean(),
      Expense.find({ ...hostelFilter, expenseDate: { $gte: startOfToday, $lte: endOfToday } })
        .select('title category amount paymentMethod')
        .lean(),
      RestaurantOrder.find({
        ...hostelFilter,
        createdAt: { $gte: startOfToday, $lte: endOfToday },
        paymentStatus: { $ne: 'Cancelled' }
      })
        .select('totalAmount paymentStatus orderType')
        .lean(),
      LaundryOrder.find({ ...hostelFilter, status: 'Sent' })
        .select('vendorName totalPiecesSent totalAmount')
        .lean(),
      hostelId ? OtaConfig.findOne({ hostel: hostelId }).select('enabled channels').lean() : Promise.resolve(null),
      User.countDocuments({ ...(hostelId ? { assignedHostel: hostelId } : {}), role: { $in: ['receptionist', 'admin'] }, isActive: true })
    ]);

    const totalRooms = rooms.length;
    const occupiedRooms = rooms.filter((r) => r.isOccupied).length;
    const vacantRooms = totalRooms - occupiedRooms;
    const occupancyPct = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

    let todayCash = 0;
    let todayUpi = 0;
    let todayCard = 0;
    for (const p of todayPayments) {
      const amt = Number(p.amount) || 0;
      if (p.paymentMethod === 'Cash') todayCash += amt;
      else if (p.paymentMethod === 'UPI') todayUpi += amt;
      else if (p.paymentMethod === 'Card') todayCard += amt;
    }
    const todayTotalCollected = todayPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);

    let todayCashExpenses = 0;
    let todayExpensesTotal = 0;
    for (const ex of todayExpenses) {
      const amt = Number(ex.amount) || 0;
      todayExpensesTotal += amt;
      if (ex.paymentMethod === 'Cash') todayCashExpenses += amt;
    }

    const todayFoodSales = todayFoodOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
    const pendingFoodOrders = todayFoodOrders.filter((o) => o.paymentStatus === 'Pending').length;

    const totalPiecesAtLaundry = pendingLaundry.reduce((s, l) => s + (Number(l.totalPiecesSent) || 0), 0);
    const overdueStays = activeStays.filter((s) => s.expectedCheckOutDate && new Date(s.expectedCheckOutDate) < now);
    const todayDepartures = activeStays.filter(
      (s) => s.expectedCheckOutDate && new Date(s.expectedCheckOutDate) >= startOfToday && new Date(s.expectedCheckOutDate) <= endOfToday
    );
    const withDues = activeStays
      .map((s) => ({
        room: s.room?.roomNumber || '—',
        guest: s.guest?.fullName || 'Guest',
        due: Math.max(0, (Number(s.totalAmount) || 0) - (Number(s.paidAmount) || 0))
      }))
      .filter((x) => x.due > 0);
    const totalPendingDues = withDues.reduce((s, x) => s + x.due, 0);

    const activeRoomRevenue = activeStays.reduce((s, st) => s + (Number(st.totalAmount) || 0), 0);
    const adr = activeStays.length > 0 ? Math.round(activeRoomRevenue / activeStays.length) : 0;

    const activeOtaChannels = (otaConfig?.channels || []).filter((c) => c.enabled).map((c) => c.name);

    res.status(200).json({
      success: true,
      data: {
        rooms: { totalRooms, occupiedRooms, vacantRooms, occupancyPct, adr },
        collection: {
          todayTotalCollected,
          todayCash,
          todayUpi,
          todayCard,
          netCashInDrawer: Math.max(0, todayCash - todayCashExpenses)
        },
        expenses: {
          todayExpensesTotal,
          todayCashExpenses,
          count: todayExpenses.length,
          topExpenses: todayExpenses.slice(0, 4).map((e) => ({ title: e.title, amount: e.amount }))
        },
        dues: {
          roomsCount: withDues.length,
          totalPendingDues,
          top: withDues.slice(0, 5)
        },
        departures: {
          overdueCount: overdueStays.length,
          overdueRooms: overdueStays.slice(0, 6).map((s) => ({ room: s.room?.roomNumber || '—', guest: s.guest?.fullName || 'Guest' })),
          todayDeparturesCount: todayDepartures.length,
          todayDepartureRooms: todayDepartures.slice(0, 6).map((s) => ({ room: s.room?.roomNumber || '—', guest: s.guest?.fullName || 'Guest' }))
        },
        restaurant: {
          todayOrdersCount: todayFoodOrders.length,
          todayFoodSales,
          pendingFoodOrders
        },
        laundry: {
          pendingOrdersCount: pendingLaundry.length,
          totalPiecesAtLaundry,
          vendors: [...new Set(pendingLaundry.map((l) => l.vendorName).filter(Boolean))].slice(0, 4)
        },
        ota: {
          enabled: Boolean(otaConfig?.enabled),
          activeChannels: activeOtaChannels
        },
        staff: { activeStaffCount: staffCount }
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Auto-train hotel's own AI model from its live Room Types & Restaurant Menu Items (Daily Self-Upgrade)
// @route   POST /api/voice-agent/auto-train
// @access  Private
exports.autoTrainHotelBrain = async (req, res, next) => {
  try {
    const hostelId = await resolveTargetHostel(req);
    if (!hostelId) {
      return res.status(200).json({ success: true, message: 'No property selected for auto-training' });
    }

    const [rooms, menuItems, memExisting] = await Promise.all([
      Room.find({ hostel: hostelId }).select('roomType').lean(),
      MenuItem.find({ hostel: hostelId, isAvailable: { $ne: false } }).select('name category').limit(60).lean(),
      VoiceAgentMemory.findOne({ hostel: hostelId })
    ]);

    const mem = memExisting || new VoiceAgentMemory({ hostel: hostelId });
    const weights = { ...(mem.tokenWeights || {}) };
    let learnedTokens = 0;

    // 1. Learn hotel's actual room categories -> QUERY_VACANT / CHECK_IN
    const roomTypes = [...new Set(rooms.map((r) => String(r.roomType || '').toLowerCase().trim()).filter(Boolean))];
    for (const rt of roomTypes) {
      for (const tok of tokenizeForLearning(rt)) {
        if (!weights[tok]) weights[tok] = {};
        if (!weights[tok].QUERY_VACANT) {
          weights[tok].QUERY_VACANT = 1;
          learnedTokens++;
        }
      }
    }

    // 2. Learn hotel's actual restaurant menu items -> QUERY_RESTAURANT
    for (const item of menuItems) {
      for (const tok of tokenizeForLearning(`${item.name || ''} ${item.category || ''}`)) {
        if (!weights[tok]) weights[tok] = {};
        if (!weights[tok].QUERY_RESTAURANT) {
          weights[tok].QUERY_RESTAURANT = 1;
          learnedTokens++;
        }
      }
    }

    if (learnedTokens > 0) {
      const vocabKeys = Object.keys(weights);
      if (vocabKeys.length > 800) {
        vocabKeys.slice(0, vocabKeys.length - 800).forEach((k) => delete weights[k]);
      }
      mem.tokenWeights = weights;
      mem.markModified('tokenWeights');
      mem.lastTrainedAt = new Date();
      await mem.save();
    }

    res.status(200).json({
      success: true,
      data: {
        learnedTokens,
        roomTypesLearned: roomTypes.length,
        menuItemsScanned: menuItems.length,
        lastTrainedAt: mem.lastTrainedAt
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Dynamic Date-Range Financial & Operations Analytics (Today, Yesterday, 7 Days, 1 Month, Last Month, Custom N Days/Months, This Year)
// @route   GET /api/voice-agent/analytics
// @access  Private
exports.getVoiceRangeAnalytics = async (req, res, next) => {
  try {
    const hostelId = await resolveTargetHostel(req);
    const hostelFilter = hostelId ? { hostel: new mongoose.Types.ObjectId(hostelId) } : {};

    const range = String(req.query.range || 'today').toLowerCase();
    const customDays = Math.min(365, Math.max(1, Number(req.query.days) || 0));
    const customMonths = Math.min(12, Math.max(1, Number(req.query.months) || 0));

    const now = new Date();
    let startDate = new Date(now);
    let endDate = new Date(now);
    endDate.setHours(23, 59, 59, 999);
    let labelEn = 'Today';
    let labelHi = 'आज';

    if (range === 'yesterday') {
      startDate = new Date(now);
      startDate.setDate(startDate.getDate() - 1);
      startDate.setHours(0, 0, 0, 0);
      endDate = new Date(startDate);
      endDate.setHours(23, 59, 59, 999);
      labelEn = 'Yesterday';
      labelHi = 'कल';
    } else if (range === 'week' || range === 'last_7_days') {
      startDate = new Date(now);
      startDate.setDate(startDate.getDate() - 6);
      startDate.setHours(0, 0, 0, 0);
      labelEn = 'Last 7 Days';
      labelHi = 'पिछले 7 दिन';
    } else if (range === 'this_month') {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      labelEn = 'This Month';
      labelHi = 'इस महीने';
    } else if (range === 'last_month') {
      startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      endDate = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      labelEn = 'Last Month';
      labelHi = 'पिछले महीने';
    } else if (range === 'last_30_days') {
      startDate = new Date(now);
      startDate.setDate(startDate.getDate() - 29);
      startDate.setHours(0, 0, 0, 0);
      labelEn = 'Last 1 Month (30 Days)';
      labelHi = 'पिछले 1 महीने';
    } else if (range === 'last_n_months' && customMonths > 0) {
      startDate = new Date(now);
      startDate.setMonth(startDate.getMonth() - customMonths);
      startDate.setHours(0, 0, 0, 0);
      labelEn = `Last ${customMonths} Month${customMonths > 1 ? 's' : ''}`;
      labelHi = `पिछले ${customMonths} महीने`;
    } else if (range === 'last_n_days' && customDays > 0) {
      startDate = new Date(now);
      startDate.setDate(startDate.getDate() - (customDays - 1));
      startDate.setHours(0, 0, 0, 0);
      labelEn = `Last ${customDays} Days`;
      labelHi = `पिछले ${customDays} दिन`;
    } else if (range === 'this_year') {
      startDate = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      labelEn = 'This Year';
      labelHi = 'इस साल';
    } else {
      startDate.setHours(0, 0, 0, 0);
    }

    const [payments, expenses, foodOrders, stays] = await Promise.all([
      Payment.find({ ...hostelFilter, paymentDate: { $gte: startDate, $lte: endDate } })
        .select('amount paymentMethod')
        .lean(),
      Expense.find({ ...hostelFilter, expenseDate: { $gte: startDate, $lte: endDate } })
        .select('amount paymentMethod')
        .lean(),
      RestaurantOrder.find({
        ...hostelFilter,
        createdAt: { $gte: startDate, $lte: endDate },
        paymentStatus: { $ne: 'Cancelled' }
      })
        .select('totalAmount')
        .lean(),
      Stay.find({ ...hostelFilter, checkInDate: { $gte: startDate, $lte: endDate } })
        .select('totalAmount')
        .lean()
    ]);

    let cashCollected = 0;
    let upiCollected = 0;
    let cardCollected = 0;
    let totalCollected = 0;
    for (const p of payments) {
      const amt = Number(p.amount) || 0;
      totalCollected += amt;
      if (p.paymentMethod === 'Cash') cashCollected += amt;
      else if (p.paymentMethod === 'UPI') upiCollected += amt;
      else if (p.paymentMethod === 'Card') cardCollected += amt;
    }

    const totalExpenses = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const foodSales = foodOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
    const totalBilled = stays.reduce((s, st) => s + (Number(st.totalAmount) || 0), 0);
    const netProfit = totalCollected - totalExpenses;

    res.status(200).json({
      success: true,
      data: {
        range,
        labelEn,
        labelHi,
        startDate,
        endDate,
        totalCollected,
        cashCollected,
        upiCollected,
        cardCollected,
        paymentCount: payments.length,
        totalExpenses,
        expenseCount: expenses.length,
        foodSales,
        foodOrdersCount: foodOrders.length,
        checkInsCount: stays.length,
        totalBilled,
        netProfit
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Dynamic Software Capability Registry (Role-filtered RBAC)
// @route   GET /api/voice-agent/capabilities
// @access  Private
exports.getVoiceCapabilities = async (req, res) => {
  const capabilities = getCapabilitiesForRole(req.user?.role);
  res.status(200).json({
    success: true,
    role: req.user?.role,
    count: capabilities.length,
    data: capabilities
  });
};

// @desc    Universal Cross-Module Search across Guests, Rooms, Active Stays, Reservations, Expenses, Laundry, POS, Staff
// @route   GET /api/voice-agent/search?q=...
// @access  Private
exports.universalVoiceSearch = async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q || q.length < 2) {
      return res.status(400).json({ success: false, message: 'Search query must be at least 2 characters' });
    }
    const hostelId = await resolveTargetHostel(req);
    const hostelFilter = hostelId ? { hostel: new mongoose.Types.ObjectId(hostelId) } : {};
    const safeRegex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const isAdmin = ['admin', 'superadmin'].includes(req.user?.role);

    const [guests, rooms, reservations, expenses, laundry, posOrders, staff] = await Promise.all([
      Guest.find({ ...hostelFilter, $or: [{ fullName: safeRegex }, { phone: safeRegex }, { idNumber: safeRegex }] })
        .select('fullName phone totalVisits city')
        .limit(5)
        .lean(),
      Room.find({ ...hostelFilter, $or: [{ roomNumber: safeRegex }, { roomType: safeRegex }] })
        .select('roomNumber roomType price24h isOccupied status housekeepingStatus')
        .limit(5)
        .lean(),
      Reservation.find({
        ...hostelFilter,
        $or: [{ guestName: safeRegex }, { guestPhone: safeRegex }, { reservationNumber: safeRegex }]
      })
        .select('reservationNumber guestName guestPhone checkInDate status')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      Expense.find({ ...hostelFilter, $or: [{ title: safeRegex }, { category: safeRegex }] })
        .select('title category amount paymentMethod expenseDate')
        .sort({ expenseDate: -1 })
        .limit(4)
        .lean(),
      LaundryOrder.find({ ...hostelFilter, $or: [{ vendorName: safeRegex }, { orderNumber: safeRegex }] })
        .select('orderNumber vendorName status totalPiecesSent totalAmount')
        .sort({ createdAt: -1 })
        .limit(4)
        .lean(),
      RestaurantOrder.find({ ...hostelFilter, $or: [{ orderNumber: safeRegex }, { guestName: safeRegex }, { tableOrRoom: safeRegex }] })
        .select('orderNumber guestName tableOrRoom totalAmount paymentStatus')
        .sort({ createdAt: -1 })
        .limit(4)
        .lean(),
      isAdmin
        ? User.find({
            ...(hostelId ? { assignedHostel: hostelId } : {}),
            role: { $in: ['receptionist', 'admin'] },
            $or: [{ name: safeRegex }, { email: safeRegex }]
          })
            .select('name email role isActive')
            .limit(4)
            .lean()
        : Promise.resolve([])
    ]);

    const totalHits =
      guests.length + rooms.length + reservations.length + expenses.length + laundry.length + posOrders.length + staff.length;

    res.status(200).json({
      success: true,
      query: q,
      totalHits,
      data: { guests, rooms, reservations, expenses, laundry, posOrders, staff }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Month-over-Month Business Intelligence Comparison (This Month vs Last Month)
// @route   GET /api/voice-agent/compare
// @access  Private
exports.compareVoiceMetrics = async (req, res, next) => {
  try {
    const hostelId = await resolveTargetHostel(req);
    const hostelFilter = hostelId ? { hostel: new mongoose.Types.ObjectId(hostelId) } : {};

    const now = new Date();
    const thisStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const thisEnd = new Date(now);
    const lastStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const lastEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

    const calcPeriod = async (start, end) => {
      const [pays, exps, stays, food] = await Promise.all([
        Payment.find({ ...hostelFilter, paymentDate: { $gte: start, $lte: end } }).select('amount').lean(),
        Expense.find({ ...hostelFilter, expenseDate: { $gte: start, $lte: end } }).select('amount').lean(),
        Stay.countDocuments({ ...hostelFilter, checkInDate: { $gte: start, $lte: end } }),
        RestaurantOrder.find({ ...hostelFilter, createdAt: { $gte: start, $lte: end }, paymentStatus: { $ne: 'Cancelled' } }).select('totalAmount').lean()
      ]);
      const collected = pays.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const expenses = exps.reduce((s, e) => s + (Number(e.amount) || 0), 0);
      const foodSales = food.reduce((s, f) => s + (Number(f.totalAmount) || 0), 0);
      return { collected, expenses, netProfit: collected - expenses, checkIns: stays, foodSales };
    };

    const [thisMonth, lastMonth] = await Promise.all([
      calcPeriod(thisStart, thisEnd),
      calcPeriod(lastStart, lastEnd)
    ]);

    const pctDiff = (curr, prev) => (prev > 0 ? Math.round(((curr - prev) / prev) * 100) : curr > 0 ? 100 : 0);

    res.status(200).json({
      success: true,
      data: {
        thisMonth,
        lastMonth,
        growthPct: {
          collected: pctDiff(thisMonth.collected, lastMonth.collected),
          netProfit: pctDiff(thisMonth.netProfit, lastMonth.netProfit),
          checkIns: pctDiff(thisMonth.checkIns, lastMonth.checkIns)
        }
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Record an AI Voice OS Audit Log entry
// @route   POST /api/voice-agent/audit
// @access  Private
exports.recordVoiceAudit = async (req, res, next) => {
  try {
    const hostelId = await resolveTargetHostel(req);
    const { rawCommand = '', intent = 'UNKNOWN', action = 'EXECUTE', recordId = '', status = 'success', summary = '', errorDetails = '' } = req.body;
    const entry = await VoiceAuditLog.create({
      hostel: hostelId || undefined,
      user: req.user._id || req.user.id,
      userName: req.user.name || req.user.email || 'Staff',
      userRole: req.user.role || 'receptionist',
      rawCommand: String(rawCommand).slice(0, 300),
      intent: String(intent).slice(0, 80),
      action: String(action).slice(0, 80),
      recordId: String(recordId || '').slice(0, 80),
      status: ['success', 'failed', 'denied'].includes(status) ? status : 'success',
      summary: String(summary).slice(0, 500),
      errorDetails: String(errorDetails).slice(0, 500)
    });
    res.status(201).json({ success: true, data: entry });
  } catch (err) {
    next(err);
  }
};

// @desc    Fetch recent AI Voice OS Audit Logs (Admin & Superadmin RBAC)
// @route   GET /api/voice-agent/audit-logs
// @access  Private (Admin / Superadmin)
exports.getVoiceAuditLogs = async (req, res, next) => {
  try {
    if (!['admin', 'superadmin'].includes(req.user?.role)) {
      return res.status(403).json({ success: false, message: 'Audit logs are restricted to Admin users' });
    }
    const hostelId = await resolveTargetHostel(req);
    const filter = hostelId ? { hostel: hostelId } : {};
    const logs = await VoiceAuditLog.find(filter)
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    res.status(200).json({ success: true, count: logs.length, data: logs });
  } catch (err) {
    next(err);
  }
};

// @desc    Real LLM AI Brain (Groq Llama-3.3-70B primary ~250ms + Google Gemini Flash fallback)
//          Understands ANY natural Hindi/Hinglish/English human conversation, out-of-order slots,
//          occupants ("guests 2 aaye hain"), duration, backdated check-ins, and all 21 software operations!
// @route   POST /api/voice-agent/interpret
// @access  Private
exports.interpretVoiceWithAI = async (req, res) => {
  try {
    const {
      transcript = '',
      conversationHistory = [],
      activeFlow = null,
      hasPendingAction = false,
      roomsSummary = [],
      activeStaysSummary = [],
      voiceLang = 'hi-IN'
    } = req.body;

    const clean = String(transcript || '').trim();
    if (!clean) {
      return res.status(400).json({ success: false, message: 'Transcript required' });
    }

    const groqKey = process.env.GROQ_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY;
    if (!groqKey && !geminiKey) {
      return res.status(200).json({ success: false, fallbackToLocal: true, reason: 'No LLM API key configured' });
    }

    const nowIst = new Date().toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });

    const systemPrompt = `You are NX, an ultra-smart, warm, human-like AI Voice Operating System for an Indian Hotel / Hostel Management Software (NX Hotel).
Current IST Date & Time: ${nowIst}.
User Role: ${req.user?.role || 'receptionist'}.
Preferred Voice Language: ${voiceLang === 'hi-IN' ? 'Hindi/Hinglish' : 'Indian English'}.

YOUR JOB:
Analyze the user's natural spoken Hindi / Hinglish / English message (which may contain voice-to-text typos like "चेकिंग" for check-in, "gusess 2" for 2 guests, "fetrus" for features, "histoy" for history) along with the conversation context and active draft, and return ONLY a single valid JSON object.

AVAILABLE INTENTS (pick the single best one):
- CHECK_IN: Start or continue filling a guest Check-In (walk-in or backdated). Use this ALSO when activeFlow.lastIntent is "CHECK_IN" and user provides ANY check-in detail like guests/occupants ("guests 2 aaye hain", "couple hai"), duration ("2 din", "6 ghante", "morning 10 AM"), room number, name, mobile, rate, advance, payment mode, or correction ("nahi room 105 kar do").
- CHECK_OUT: Check out an occupied room/guest (or continue active CHECK_OUT flow / correction).
- EXTEND_STAY: Extend an active guest's stay by N days (or continue active EXTEND_STAY flow).
- COLLECT_PAYMENT: Record cash/UPI/card payment on an active occupied room.
- CREATE_RESERVATION: Create a new future/advance booking/reservation.
- ADD_EXPENSE: Record a hotel expense (e.g. "500 bijli ka kharcha cash se").
- ROOM_MAINTENANCE: Put a room under maintenance.
- ROOM_ACTIVATE: Resolve maintenance / make room active.
- ROOM_HOUSEKEEPING: Mark room Clean, Dirty, or Cleaning.
- SEND_REMINDER: Send WhatsApp payment reminder to a guest (or bulk "sabko"). Resolve pronouns like "usko/uska" from activeFlow/conversationHistory!
- QUERY_ANALYTICS: Financial report for ANY date range ("1 month me kitna earn kiya", "pichle 7 din ka kharcha", "kal ka collection", "is mahine ki restaurant sale"). Set range: "today"|"yesterday"|"last_7_days"|"this_month"|"last_month"|"last_30_days"|"last_n_days"|"last_n_months"|"this_year", days, months, focus: "earning"|"expenses"|"restaurant".
- QUERY_COMPARE: Compare this month vs last month.
- QUERY_SUMMARY: Full hotel daily overview / briefing.
- QUERY_VACANT: Vacant / available rooms.
- QUERY_OCCUPIED: Occupied rooms / occupancy % / in-house guest count.
- QUERY_OVERDUE: Overdue checkouts / today's departures.
- QUERY_COLLECTION: Today's cash/UPI/drawer collection.
- QUERY_EXPENSES: Today's expenses.
- QUERY_DUES: Pending dues (overall or for a specific guest like "Rahul ka kitna baaki hai").
- QUERY_ARRIVALS: Today's expected reservation arrivals.
- QUERY_RESTAURANT: Today's restaurant POS sales & kitchen orders.
- QUERY_LAUNDRY: Pending laundry batches / clothes at dhobi.
- QUERY_OTA: OTA sync status (MakeMyTrip/Goibibo/Booking.com).
- QUERY_GUEST: Lookup a specific guest's history by name or mobile.
- QUERY_ROOM: Specific room's current status/guest/bill.
- QUERY_CAPABILITIES: User asks what features/modules this app or AI has.
- QUERY_AUDIT_LOGS: Admin asks to see AI voice audit logs.
- UNIVERSAL_SEARCH: Search across all modules for a name/phone/keyword.
- NAVIGATE: Open a screen. Allowed paths: "/dashboard", "/checkin", "/checkouts", "/rooms", "/reservations", "/payments", "/laundry", "/guests", "/register", "/restaurant", "/ota-sync", "/admin/reports", "/admin/staff", "/admin/rooms", "/admin/hostels". ("history open karo" -> "/register", "guest history" -> "/guests", "payment history" -> "/payments").
- CONFIRM: ONLY when hasPendingAction is true AND user is purely confirming ("haan", "yes", "confirm", "ok", "kar do") WITHOUT changing any field.
- CANCEL: ONLY when hasPendingAction is true AND user is purely cancelling ("nahi", "cancel", "mat karo") WITHOUT giving a correction.
- RESET_FLOW: User wants to start fresh / clear draft ("naya shuru karo", "reset").
- HUMAN_TALK: Any natural human conversation, greeting ("good morning", "kaise ho", "kya chal raha hai"), date/time question, math calculation, hospitality advice, or general question! Write a warm, natural, genuinely human reply in replyText (Hinglish), replyHi (natural Devanagari Hindi for TTS), and replyEn (English). NEVER sound robotic or repetitive!

CRITICAL SLOT EXTRACTION RULES:
1. For CHECK_IN, ALWAYS preserve previously filled fields from activeFlow.lastDraft UNLESS the user is updating/changing them!
2. Understand occupants in ANY phrasing: "guests 2 aaye hain", "2 log hain", "do aadmi", "couple", "3 guests", "ek akela hai" -> set entities.occupants (integer).
3. Understand duration in ANY phrasing: "2 din", "3 nights", "6 ghante", "subah 10 baje tak" (isMorningCheckout: true) -> set entities.durationDays or entities.durationHours.
4. Understand backdated check-in: "2 hours purana booking/check-in" -> isBackdated: true, backdatedOffsetHours: 2 (do NOT set durationHours to 2!). "kal ka backdated check-in" -> isBackdated: true, backdatedOffsetDays: 1.
5. Understand corrections on pending card: If hasPendingAction is true and user says "nahi room 105 kar do" or "guests 3 kar do", set intent to activeFlow.lastIntent and isCorrection: true (do NOT return CANCEL!).
6. Match room numbers against Rooms Context when possible.

OUTPUT STRICT JSON ONLY (no markdown, no explanation):
{
  "intent": "STRING",
  "isCorrection": false,
  "entities": {
    "roomNumber": "",
    "guestName": "",
    "mobileNumber": "",
    "occupants": null,
    "durationDays": null,
    "durationHours": null,
    "isMorningCheckout": false,
    "isBackdated": false,
    "backdatedOffsetHours": null,
    "backdatedOffsetDays": null,
    "totalAmount": null,
    "explicitTariff": false,
    "paidAmount": null,
    "isFullPaid": false,
    "isHalfPaid": false,
    "paymentMethod": "",
    "amount": null,
    "title": "",
    "category": "",
    "housekeepingStatus": "",
    "isBulk": false,
    "query": "",
    "range": "",
    "days": 0,
    "months": 0,
    "focus": "",
    "path": "",
    "label": ""
  },
  "changedFields": [],
  "replyText": "",
  "replyHi": "",
  "replyEn": ""
}`;

    const userContextMsg = JSON.stringify({
      userMessage: clean,
      hasPendingAction: Boolean(hasPendingAction),
      activeFlow: activeFlow || null,
      recentHistory: (conversationHistory || []).slice(-6),
      rooms: (roomsSummary || []).slice(0, 40),
      activeStays: (activeStaysSummary || []).slice(0, 25)
    });

    const parseSafeJson = (rawStr) => {
      const cleaned = String(rawStr || '')
        .replace(/```json/gi, '')
        .replace(/```/g, '')
        .trim();
      const first = cleaned.indexOf('{');
      const last = cleaned.lastIndexOf('}');
      if (first !== -1 && last !== -1) {
        return JSON.parse(cleaned.slice(first, last + 1));
      }
      return JSON.parse(cleaned);
    };

    let aiResult = null;
    let provider = '';

    // 1. PRIMARY: Groq Llama 3.3 70B Versatile (Ultra-fast ~250ms, human-level Hindi/Hinglish/English!)
    if (groqKey) {
      const groqModels = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
      for (const model of groqModels) {
        try {
          const gRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${groqKey}`
            },
            body: JSON.stringify({
              model,
              temperature: 0.2,
              max_tokens: 450,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userContextMsg }
              ]
            }),
            signal: AbortSignal.timeout(4500)
          });
          if (gRes.ok) {
            const gJson = await gRes.json();
            const content = gJson.choices?.[0]?.message?.content;
            if (content) {
              aiResult = parseSafeJson(content);
              provider = `groq:${model}`;
              break;
            }
          }
        } catch (err) {
          console.warn(`[VoiceAI] Groq ${model} failed:`, err.message);
        }
      }
    }

    // 2. FALLBACK: Google Gemini Flash (if Groq fails or hits rate limit)
    if (!aiResult && geminiKey) {
      const geminiModels = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-lite-latest'];
      for (const model of geminiModels) {
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`;
          const gemRes = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: `${systemPrompt}\n\nINPUT CONTEXT:\n${userContextMsg}` }] }],
              generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 450,
                responseMimeType: 'application/json'
              }
            }),
            signal: AbortSignal.timeout(5500)
          });
          if (gemRes.ok) {
            const gemJson = await gemRes.json();
            const content = gemJson.candidates?.[0]?.content?.parts?.[0]?.text;
            if (content) {
              aiResult = parseSafeJson(content);
              provider = `gemini:${model}`;
              break;
            }
          }
        } catch (err) {
          console.warn(`[VoiceAI] Gemini ${model} failed:`, err.message);
        }
      }
    }

    if (!aiResult || !aiResult.intent) {
      return res.status(200).json({ success: false, fallbackToLocal: true, reason: 'LLM unavailable' });
    }

    // Compute exact backdatedCheckInIso server-side if LLM detected a backdated offset
    const ent = aiResult.entities || {};
    if (ent.isBackdated && !ent.backdatedCheckInIso) {
      const now = new Date();
      if (ent.backdatedOffsetHours) {
        const h = Math.min(72, Math.max(1, Number(ent.backdatedOffsetHours)));
        ent.backdatedCheckInIso = new Date(now.getTime() - h * 3600000).toISOString();
        ent.backdatedLabel = `${h}h pehle`;
      } else if (ent.backdatedOffsetDays) {
        const d = Math.min(30, Math.max(1, Number(ent.backdatedOffsetDays)));
        ent.backdatedCheckInIso = new Date(now.getTime() - d * 86400000).toISOString();
        ent.backdatedLabel = `${d}d pehle`;
      } else {
        ent.backdatedCheckInIso = new Date(now.getTime() - 3600000).toISOString();
        ent.backdatedLabel = 'Backdated';
      }
    }

    return res.status(200).json({
      success: true,
      provider,
      data: {
        intent: aiResult.intent,
        isCorrection: Boolean(aiResult.isCorrection),
        entities: ent,
        changedFields: Array.isArray(aiResult.changedFields) ? aiResult.changedFields : [],
        replyText: aiResult.replyText || '',
        replyHi: aiResult.replyHi || '',
        replyEn: aiResult.replyEn || ''
      }
    });
  } catch (err) {
    console.warn('[VoiceAI] interpretVoiceWithAI error:', err.message);
    return res.status(200).json({ success: false, fallbackToLocal: true, reason: err.message });
  }
};
