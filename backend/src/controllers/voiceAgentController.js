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
const { detectFreeProvider, callProviderJson, transcribeAudioWithGemini } = require('../services/aiAgent/freeLlmPlanner');

const VALID_INTENTS = new Set([
  'CHECK_IN',
  'CHECK_OUT',
  'EXTEND_STAY',
  'SHIFT_ROOM',
  'POS_ORDER',
  'LAUNDRY_DISPATCH',
  'RESERVATION_ACTION',
  'SHARE_BILL',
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
    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [
      rooms,
      activeStays,
      todayPayments,
      todayExpenses,
      todayFoodOrders,
      pendingLaundry,
      otaConfig,
      staffUsers,
      recentCheckIns,
      revAgg,
      yesterdayPayments,
      yesterdayExpenses
    ] = await Promise.all([
      Room.find({ ...hostelFilter, status: 'Active' }).select('roomNumber isOccupied price24h roomType').lean(),
      Stay.find({ ...hostelFilter, status: 'Active' })
        .populate('room', 'roomNumber')
        .populate('guest', 'fullName mobileNumber')
        .select('room guest totalAmount paidAmount expectedCheckOutDate')
        .lean(),
      Payment.find({ ...hostelFilter, paymentDate: { $gte: startOfToday, $lte: endOfToday } })
        .populate('createdBy', 'name')
        .select('amount paymentMethod createdBy')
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
      User.find({ ...(hostelId ? { assignedHostel: hostelId } : {}), role: { $in: ['receptionist', 'admin'] }, isActive: true }).select('name role phone').lean(),
      Stay.find({ ...hostelFilter, checkInDate: { $gte: startOfYesterday, $lte: endOfToday } })
        .select('checkInDate occupants')
        .lean(),
      Payment.aggregate([
        { $match: hostelFilter },
        {
          $group: {
            _id: null,
            allTimeRevenue: { $sum: '$amount' },
            monthRevenue: {
              $sum: { $cond: [{ $gte: ['$paymentDate', startOfMonth] }, '$amount', 0] }
            }
          }
        }
      ]),
      Payment.find({ ...hostelFilter, paymentDate: { $gte: startOfYesterday, $lt: startOfToday } })
        .select('amount paymentMethod')
        .lean(),
      Expense.find({ ...hostelFilter, expenseDate: { $gte: startOfYesterday, $lt: startOfToday } })
        .select('amount')
        .lean()
    ]);

    const activeRoomIdSet = new Set(
      activeStays.map((s) => String(s.room?._id || s.room || '')).filter(Boolean)
    );
    const totalRooms = rooms.length;
    const occupiedRooms = Math.max(
      rooms.filter((r) => activeRoomIdSet.has(String(r._id))).length,
      activeStays.length
    );
    const vacantRooms = Math.max(0, totalRooms - occupiedRooms);
    const occupancyPct = totalRooms > 0 ? Math.min(100, Math.round((occupiedRooms / totalRooms) * 100)) : 0;

    let todayCash = 0;
    let todayUpi = 0;
    let todayCard = 0;
    const staffMap = new Map();
    for (const p of todayPayments) {
      const amt = Number(p.amount) || 0;
      if (p.paymentMethod === 'Cash') todayCash += amt;
      else if (p.paymentMethod === 'UPI') todayUpi += amt;
      else if (p.paymentMethod === 'Card') todayCard += amt;
      const sName = (p.createdBy?.name || 'Admin / Desk').trim();
      const prev = staffMap.get(sName) || { name: sName, total: 0, cash: 0, upi: 0, count: 0 };
      prev.total += amt;
      if (p.paymentMethod === 'Cash') prev.cash += amt;
      if (p.paymentMethod === 'UPI') prev.upi += amt;
      prev.count += 1;
      staffMap.set(sName, prev);
    }
    const staffBreakdown = [...staffMap.values()].sort((a, b) => b.total - a.total);
    const todayTotalCollected = todayPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);

    let todayGuestsCount = 0;
    let todayStaysCount = 0;
    let yesterdayGuestsCount = 0;
    let yesterdayStaysCount = 0;
    for (const st of recentCheckIns) {
      const dt = new Date(st.checkInDate);
      const occ = Math.max(1, Number(st.occupants) || 1);
      if (dt >= startOfToday) {
        todayStaysCount += 1;
        todayGuestsCount += occ;
      } else {
        yesterdayStaysCount += 1;
        yesterdayGuestsCount += occ;
      }
    }
    const monthRevenue = Number(revAgg?.[0]?.monthRevenue || 0);
    const allTimeRevenue = Number(revAgg?.[0]?.allTimeRevenue || 0);
    let yesterdayCash = 0;
    let yesterdayUpi = 0;
    let yesterdayTotalCollected = 0;
    for (const yp of yesterdayPayments || []) {
      const amt = Number(yp.amount) || 0;
      yesterdayTotalCollected += amt;
      if (yp.paymentMethod === 'Cash') yesterdayCash += amt;
      else if (yp.paymentMethod === 'UPI') yesterdayUpi += amt;
    }
    const yesterdayExpensesTotal = (yesterdayExpenses || []).reduce((s, e) => s + (Number(e.amount) || 0), 0);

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
          netCashInDrawer: Math.max(0, todayCash - todayCashExpenses),
          yesterdayTotalCollected,
          yesterdayCash,
          yesterdayUpi
        },
        expenses: {
          todayExpensesTotal,
          todayCashExpenses,
          yesterdayExpensesTotal,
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
        staff: {
          activeStaffCount: staffUsers.length,
          list: staffUsers.map((u) => ({ name: u.name, role: u.role, phone: u.phone || '' })),
          breakdown: staffBreakdown
        },
        guests: { todayGuestsCount, todayStaysCount, yesterdayGuestsCount, yesterdayStaysCount },
        revenue: { monthRevenue, allTimeRevenue }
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
      labelHi = 'Kal';
    } else if (range === 'day_before_yesterday') {
      startDate = new Date(now);
      startDate.setDate(startDate.getDate() - 2);
      startDate.setHours(0, 0, 0, 0);
      endDate = new Date(startDate);
      endDate.setHours(23, 59, 59, 999);
      labelEn = 'Day Before Yesterday (Parso)';
      labelHi = 'Parso';
    } else if (range === 'week' || range === 'last_7_days') {
      startDate = new Date(now);
      startDate.setDate(startDate.getDate() - 6);
      startDate.setHours(0, 0, 0, 0);
      labelEn = 'Last 7 Days';
      labelHi = 'Pichle 7 Din';
    } else if (range === 'this_month') {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      labelEn = 'This Month';
      labelHi = 'Is Mahine';
    } else if (range === 'last_month') {
      startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      endDate = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      labelEn = 'Last Month';
      labelHi = 'Pichle Mahine';
    } else if (range === 'last_30_days') {
      startDate = new Date(now);
      startDate.setDate(startDate.getDate() - 29);
      startDate.setHours(0, 0, 0, 0);
      labelEn = 'Last 1 Month (30 Days)';
      labelHi = 'Pichle 1 Mahine';
    } else if (range === 'last_n_months' && customMonths > 0) {
      startDate = new Date(now);
      startDate.setMonth(startDate.getMonth() - customMonths);
      startDate.setHours(0, 0, 0, 0);
      labelEn = `Last ${customMonths} Month${customMonths > 1 ? 's' : ''}`;
      labelHi = `Pichle ${customMonths} Mahine`;
    } else if (range === 'last_n_days' && customDays > 0) {
      startDate = new Date(now);
      startDate.setDate(startDate.getDate() - (customDays - 1));
      startDate.setHours(0, 0, 0, 0);
      labelEn = `Last ${customDays} Days`;
      labelHi = `Pichle ${customDays} Din`;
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
      Guest.find({ ...hostelFilter, $or: [{ fullName: safeRegex }, { mobileNumber: safeRegex }, { idProofNumber: safeRegex }] })
        .select('fullName mobileNumber address')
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

// 30-second in-memory Ollama probe cache (0ms latency when offline, skips /api/tags roundtrip when online)
let _ollamaProbeCache = { checkedAt: 0, model: '' };

// @desc    100% Open-Source Self-Hosted LLM Brain (Local Ollama: Qwen2.5 / Llama3.2 / Gemma / Mistral)
//          ZERO 3rd-party cloud AI APIs, ZERO API keys, ₹0 cost!
//          Auto-discovers installed Ollama open-source model; falls back instantaneously to local NLP if Ollama is not running.
// @route   POST /api/voice-agent/interpret
// @access  Private
exports.interpretVoiceWithAI = async (req, res) => {
  try {
    const {
      transcript = '',
      warmup = false,
      conversationHistory = [],
      activeFlow = null,
      hasPendingAction = false,
      roomsSummary = [],
      activeStaysSummary = [],
      voiceLang = 'hi-IN'
    } = req.body;

    const clean = String(transcript || '').trim();
    if (!clean && !warmup) {
      return res.status(400).json({ success: false, message: 'Transcript required' });
    }

    // 100% Open-Source Self-Hosted Inference:
    // Mode A: Universal OpenAI-Compatible Server (vLLM / llama.cpp / LM Studio via AI_ENGINE_URL)
    // Mode B: Local Ollama Server (default zero-config self-hosted fallback)
    const aiEngineUrl = (process.env.AI_ENGINE_URL || '').replace(/\/+$/, '');
    const aiEngineModel = process.env.AI_MODEL || process.env.OLLAMA_MODEL || 'nx-hotel-agent';

    const ollamaUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const preferredModels = [
      process.env.OLLAMA_MODEL,
      'nx-hotel-agent',
      'nx-hotel-agent:latest',
      'qwen2.5:7b',
      'qwen2.5:1.5b',
      'qwen2.5:3b',
      'qwen2.5:latest',
      'llama3.2:3b',
      'llama3.2:latest',
      'llama3.1:8b',
      'gemma3:4b',
      'gemma2:2b',
      'mistral:latest'
    ].filter(Boolean);

    const freeCfg = !aiEngineUrl ? detectFreeProvider() : null;
    let chosenModel = aiEngineUrl ? aiEngineModel : (freeCfg ? freeCfg.models[0] : '');
    if (!aiEngineUrl && !freeCfg) {
      // Use 30s cached Ollama status so there is ZERO lag when offline and 1 fewer roundtrip when online
      const nowMs = Date.now();
      if (nowMs - _ollamaProbeCache.checkedAt < 30000) {
        chosenModel = _ollamaProbeCache.model;
      } else {
        try {
          const tagsRes = await fetch(`${ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(700) });
          if (tagsRes.ok) {
            const tagsJson = await tagsRes.json();
            const installed = (tagsJson.models || []).map((m) => m.name);
            if (installed.length > 0) {
              let picked = '';
              for (const pref of preferredModels) {
                if (installed.includes(pref)) {
                  picked = pref;
                  break;
                }
              }
              if (!picked) {
                for (const pref of preferredModels) {
                  const hit = installed.find((inst) => inst.startsWith(pref.split(':')[0]));
                  if (hit) {
                    picked = hit;
                    break;
                  }
                }
              }
              chosenModel = picked || installed[0];
            }
          }
          _ollamaProbeCache = { checkedAt: nowMs, model: chosenModel };
        } catch (_) {
          _ollamaProbeCache = { checkedAt: nowMs, model: '' };
        }
      }
    }

    if (!chosenModel) {
      return res.status(200).json({ success: false, fallbackToLocal: true, reason: 'AI engine offline — using local open-source NLP' });
    }

    if (warmup) {
      if (!aiEngineUrl && !freeCfg) {
        fetch(`${ollamaUrl}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: chosenModel, prompt: 'hi', stream: false, keep_alive: '30m', options: { num_predict: 1 } }),
          signal: AbortSignal.timeout(15000)
        }).catch(() => {});
      }
      return res.status(200).json({ success: true, warmed: chosenModel });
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

    // Gather compact live hotel snapshot (cached 10s per hostel) so the LLM knows EVERY room, guest, due & metric!
    let liveSummary = '';
    try {
      const hostelId = await resolveTargetHostel(req);
      const hostelFilter = hostelId ? { hostel: new mongoose.Types.ObjectId(hostelId) } : {};
      const now = new Date();
      const startToday = new Date(now);
      startToday.setHours(0, 0, 0, 0);
      const [todayPays, todayExps, todayPos, pendingLaun, pendingRes] = await Promise.all([
        Payment.find({ ...hostelFilter, paymentDate: { $gte: startToday } }).select('amount paymentMethod').lean(),
        Expense.find({ ...hostelFilter, expenseDate: { $gte: startToday } }).select('amount').lean(),
        RestaurantOrder.find({ ...hostelFilter, createdAt: { $gte: startToday }, paymentStatus: { $ne: 'Cancelled' } }).select('totalAmount').lean(),
        LaundryOrder.countDocuments({ ...hostelFilter, status: 'Sent' }),
        Reservation.countDocuments({ ...hostelFilter, status: { $in: ['Confirmed', 'Tentative'] } })
      ]);
      const colTotal = todayPays.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const expTotal = todayExps.reduce((s, e) => s + (Number(e.amount) || 0), 0);
      const posTotal = todayPos.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
      liveSummary = `CollectionToday:₹${colTotal}, ExpensesToday:₹${expTotal}, RestaurantToday:₹${posTotal}(${todayPos.length} orders), PendingLaundry:${pendingLaun}, ActiveReservations:${pendingRes}`;
    } catch (_) {}

    const systemPrompt = `You are NX, a fast, ultra-accurate semantic AI for NXHotel (${nowIst}). Live: ${liveSummary || 'ready'}.
Understand ANY Hindi, English, or Hinglish word order, slang, or 1-line multi-detail command.
Reply ONLY valid JSON:
{"intent":"...","entities":{},"replyText":"...","replyHi":"..."}

Intents:
CHECK_IN, CHECK_OUT, EXTEND_STAY, SHIFT_ROOM, POS_ORDER, LAUNDRY_DISPATCH, RESERVATION_ACTION, SHARE_BILL, COLLECT_PAYMENT, CREATE_RESERVATION, ADD_EXPENSE, ROOM_MAINTENANCE, ROOM_ACTIVATE, ROOM_HOUSEKEEPING, SEND_REMINDER, QUERY_ANALYTICS, QUERY_COMPARE, QUERY_SUMMARY, QUERY_VACANT, QUERY_OCCUPIED, QUERY_OVERDUE, QUERY_COLLECTION, QUERY_EXPENSES, QUERY_DUES, QUERY_ARRIVALS, QUERY_RESTAURANT, QUERY_LAUNDRY, QUERY_OTA, QUERY_GUEST, QUERY_ROOM, QUERY_CAPABILITIES, UNIVERSAL_SEARCH, NAVIGATE, OPEN_MODAL, CONFIRM, CANCEL, RESET_FLOW, HUMAN_TALK.

Entity rules (extract ONLY what is genuinely stated; never guess):
- roomNumber: match hotel room (e.g. "12", "104", "A 001").
- guestName: ONLY primary guest's real person name in clean English letters (NEVER Devanagari! never put payment, room, city, "full paid", or greetings).
- guest2Name: 2nd companion guest's real person name in clean English letters (if 2+ guests spoken, OR if flow.lastAskedSlot=="guest2Name" and user speaks a name, put it in guest2Name!).
- mobileNumber: 10-digit Indian phone only.
- occupants: integer guest count.
- durationDays: integer days (default 1 only if stated or check-in).
- totalAmount: room rate/tariff number; paidAmount: advance/paid amount number; isFullPaid: boolean; isHalfPaid: boolean; paymentMethod: "Cash"|"UPI"|"Card"|"Khata".
- address: guest city/address in English letters; idProofType: "Aadhaar"|"PAN"|"Driving License"|"Voter ID"|"Passport"; idProofNumber: string; gender: "Male"|"Female"|"Other".
- For ADD_EXPENSE: title, amount, category, paymentMethod.
- For EXTEND_STAY: roomNumber, guestName, days.
- For CHECK_IN follow-ups: look closely at flow.lastAskedSlot: if lastAskedSlot=="guestName" -> set guestName; if lastAskedSlot=="guest2Name" -> set guest2Name (keep guestName untouched!).
- ALWAYS write replyText and replyHi in clean Hinglish (Roman script, e.g. "Room 12 me 2 guests set ho gaye, ab rate bataiye") or English. NEVER output Devanagari Hindi script!
- For HUMAN_TALK: warm 1-2 sentence reply in Hinglish/English.`;

    const userContextMsg = JSON.stringify({
      msg: clean,
      pending: Boolean(hasPendingAction),
      flow: activeFlow?.lastIntent
        ? { intent: activeFlow.lastIntent, lastAskedSlot: activeFlow.lastAskedSlot || '', draft: activeFlow.lastDraft }
        : null,
      rooms: (roomsSummary || []).slice(0, 20).map((r) => `${r.roomNumber}:${r.isOccupied ? 'occ' : 'free'}@${r.price24h || 0}`),
      stays: (activeStaysSummary || []).slice(0, 12).map((s) => `${s.roomNumber}:${s.guestName}(due:${s.due})`)
    });

    const parseSafeJson = (rawStr) => {
      const cleaned = String(rawStr || '')
        .replace(/```json/gi, '')
        .replace(/```/g, '')
        .trim();
      const first = cleaned.indexOf('{');
      const last = cleaned.lastIndexOf('}');
      const slice = first !== -1 && last !== -1 ? cleaned.slice(first, last + 1) : cleaned;
      try {
        return JSON.parse(slice);
      } catch (e) {
        // Salvage truncated JSON if token limit clipped the closing brace
        const intentM = cleaned.match(/"intent"\s*:\s*"([^"]+)"/i);
        if (intentM) {
          const replyTextM = cleaned.match(/"replyText"\s*:\s*"([^"]*)/i);
          const replyHiM = cleaned.match(/"replyHi"\s*:\s*"([^"]*)/i);
          return {
            intent: intentM[1],
            entities: {},
            replyText: replyTextM?.[1] || '',
            replyHi: replyHiM?.[1] || ''
          };
        }
        throw e;
      }
    };

    let aiResult = null;
    if (freeCfg) {
      try {
        const histMsgs = Array.isArray(conversationHistory)
          ? conversationHistory.slice(-4).map((m) => ({
              role: m.role === 'assistant' ? 'assistant' : 'user',
              content: String(m.text || '').slice(0, 180)
            }))
          : [];
        const { parsed, model: usedModel } = await callProviderJson(freeCfg, systemPrompt, [
          ...histMsgs,
          { role: 'user', content: userContextMsg }
        ]);
        if (parsed?.intent) {
          aiResult = parsed;
          chosenModel = usedModel || chosenModel;
        }
      } catch (e) {
        console.warn('[interpretVoiceWithAI:LLM]', e.message);
      }
    } else if (aiEngineUrl) {
      const eRes = await fetch(`${aiEngineUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(process.env.AI_ENGINE_TOKEN ? { Authorization: `Bearer ${process.env.AI_ENGINE_TOKEN}` } : {})
        },
        body: JSON.stringify({
          model: chosenModel,
          temperature: 0.05,
          max_tokens: 200,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContextMsg }
          ]
        }),
        signal: AbortSignal.timeout(25000)
      });
      if (eRes.ok) {
        const eJson = await eRes.json();
        const content = eJson.choices?.[0]?.message?.content;
        if (content) aiResult = parseSafeJson(content);
      }
    } else {
      const oRes = await fetch(`${ollamaUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: chosenModel,
          stream: false,
          format: 'json',
          keep_alive: '30m',
          options: { temperature: 0.05, num_predict: 160, num_ctx: 1024 },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContextMsg }
          ]
        }),
        signal: AbortSignal.timeout(25000)
      });
      if (oRes.ok) {
        const oJson = await oRes.json();
        const content = oJson.message?.content;
        if (content) aiResult = parseSafeJson(content);
      }
    }

    if (!aiResult || !aiResult.intent) {
      return res.status(200).json({ success: false, fallbackToLocal: true, reason: 'Ollama unavailable' });
    }

    const ent = { ...(aiResult.entities || {}) };
    // Deterministic sanitizer so Ollama never hallucinates malformed numbers or room names
    if (ent.roomNumber) {
      const targetNorm = String(ent.roomNumber).replace(/\s+/g, '').toUpperCase();
      const matchedRoom = (roomsSummary || []).find(
        (r) => String(r.roomNumber || '').replace(/\s+/g, '').toUpperCase() === targetNorm
      );
      ent.roomNumber = matchedRoom ? matchedRoom.roomNumber : String(ent.roomNumber).trim().toUpperCase();
    }
    if (ent.mobileNumber) {
      const digits = String(ent.mobileNumber).replace(/\D/g, '');
      const m10 = digits.match(/([6-9]\d{9})$/);
      ent.mobileNumber = m10 ? m10[1] : '';
    }
    if (ent.paymentMethod) {
      const pm = String(ent.paymentMethod).trim().toLowerCase();
      ent.paymentMethod = pm === 'upi' ? 'UPI' : pm === 'card' ? 'Card' : pm === 'khata' ? 'Khata' : pm === 'cash' ? 'Cash' : '';
    }
    for (const numKey of ['occupants', 'durationDays', 'totalAmount', 'paidAmount', 'amount', 'days']) {
      if (ent[numKey] !== undefined && ent[numKey] !== null && ent[numKey] !== '') {
        const n = Number(ent[numKey]);
        ent[numKey] = Number.isFinite(n) && n >= 0 ? n : null;
      }
    }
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

    // Live DB Grounding: auto-resolve roomNumber from activeStays if guestName was spoken,
    // and warn if user tries CHECK_IN into an already-occupied room!
    if (['CHECK_OUT', 'EXTEND_STAY', 'COLLECT_PAYMENT'].includes(aiResult.intent) && !ent.roomNumber && ent.guestName) {
      const gLow = String(ent.guestName).trim().toLowerCase();
      const stayHit = (activeStaysSummary || []).find((s) =>
        String(s.guestName || '').toLowerCase().includes(gLow)
      );
      if (stayHit?.roomNumber) ent.roomNumber = stayHit.roomNumber;
    }

    let replyText = aiResult.replyText || '';
    let replyHi = aiResult.replyHi || '';
    if (aiResult.intent === 'CHECK_IN' && ent.roomNumber) {
      const targetNorm = String(ent.roomNumber).replace(/\s+/g, '').toUpperCase();
      const roomObj = (roomsSummary || []).find(
        (r) => String(r.roomNumber || '').replace(/\s+/g, '').toUpperCase() === targetNorm
      );
      if (roomObj?.isOccupied) {
        const freeRoom = (roomsSummary || []).find((r) => !r.isOccupied);
        const occStay = (activeStaysSummary || []).find(
          (s) => String(s.roomNumber || '').replace(/\s+/g, '').toUpperCase() === targetNorm
        );
        const guestHint = occStay?.guestName ? ` (${occStay.guestName})` : '';
        const freeHint = freeRoom ? ` Khali Room ${freeRoom.roomNumber} de doon kya?` : '';
        replyText = `Room ${roomObj.roomNumber} abhi occupied hai${guestHint}.${freeHint}`;
        replyHi = `Room ${roomObj.roomNumber} abhi khali nahi hai${guestHint}.${freeHint}`;
      }
    }

    return res.status(200).json({
      success: true,
      provider: freeCfg ? `${freeCfg.provider}:${chosenModel}` : aiEngineUrl ? `selfhosted:${chosenModel}` : `ollama:${chosenModel}`,
      data: {
        intent: aiResult.intent,
        isCorrection: Boolean(aiResult.isCorrection),
        entities: ent,
        changedFields: Array.isArray(aiResult.changedFields) ? aiResult.changedFields : [],
        replyText,
        replyHi,
        replyEn: aiResult.replyEn || ''
      }
    });
  } catch (err) {
    return res.status(200).json({ success: false, fallbackToLocal: true, reason: err.message });
  }
};

// @desc    Smart Audio STT via self-hosted Faster-Whisper OR configured Gemini Audio (works on all browsers & noisy lobbies)
// @route   POST /api/voice-agent/transcribe
// @access  Private
exports.transcribeWithWhisper = async (req, res) => {
  try {
    const whisperUrl = (process.env.WHISPER_URL || '').replace(/\/+$/, '');
    const { audioBase64 = '', mimeType = 'audio/webm', language = 'hi-IN' } = req.body || {};
    if (!audioBase64) {
      return res.status(200).json({ success: false, fallbackToBrowser: true, reason: 'Audio payload required' });
    }

    if (whisperUrl) {
      try {
        const wRes = await fetch(`${whisperUrl}/stt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioBase64, mimeType, language }),
          signal: AbortSignal.timeout(15000)
        });
        if (wRes.ok) {
          const wJson = await wRes.json();
          if (wJson.text) {
            return res.status(200).json({
              success: true,
              text: wJson.text,
              provider: 'faster-whisper'
            });
          }
        }
      } catch (_) {}
    }

    const gemRes = await transcribeAudioWithGemini({ audioBase64, mimeType, language });
    if (gemRes && typeof gemRes.text === 'string') {
      return res.status(200).json({
        success: Boolean(gemRes.text),
        text: gemRes.text,
        emptySpeech: !gemRes.text,
        provider: `gemini:${gemRes.model}`
      });
    }

    return res.status(200).json({ success: false, fallbackToBrowser: true, reason: 'Speech transcriber unavailable' });
  } catch (err) {
    return res.status(200).json({ success: false, fallbackToBrowser: true, reason: err.message });
  }
};

// Lightweight per-user sliding-window rate limiter for NX AI Agent (45 req/min)
const _agentRateBuckets = new Map();
function checkAgentRateLimit(uid) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const arr = (_agentRateBuckets.get(uid) || []).filter((ts) => now - ts < windowMs);
  if (arr.length >= 45) return false;
  arr.push(now);
  _agentRateBuckets.set(uid, arr);
  return true;
}

// @desc    NX AI Hotel Operations Agent — Tool-Driven, Context-Aware Multi-Step Orchestrator
// @route   POST /api/voice-agent/agent
// @access  Private (Protected + Per-Hotel aiVoiceEnabled Gate)
exports.runAgentQuery = async (req, res, next) => {
  try {
    const uid = String(req.user?.id || req.user?._id || '');
    if (!checkAgentRateLimit(uid)) {
      return res.status(429).json({
        success: false,
        message: 'Bahut zyada requests ho gayi hain — kripya 1 minute baad try karein.'
      });
    }

    const { transcript = '', hostel = 'all' } = req.body || {};
    const clean = String(transcript || '').trim();
    if (!clean) {
      return res.status(400).json({ success: false, message: 'Transcript is required' });
    }

    const { runHotelAgent } = require('../services/aiAgent/agentOrchestrator');
    const result = await runHotelAgent({
      transcript: clean,
      user: req.user,
      hostelScope: hostel || 'all'
    });

    return res.status(200).json({
      success: true,
      data: result
    });
  } catch (err) {
    return next(err);
  }
};

// @desc    Discover authorized NX AI backend tool catalog for current user's role
// @route   GET /api/voice-agent/tools
// @access  Private
exports.getAgentTools = async (req, res) => {
  const { getToolCatalogForRole } = require('../services/aiAgent/toolRegistry');
  const tools = getToolCatalogForRole(req.user?.role || 'receptionist');
  return res.status(200).json({
    success: true,
    count: tools.length,
    data: tools
  });
};
