const DailyRegister = require('../models/DailyRegister');
const Payment = require('../models/Payment');
const Stay = require('../models/Stay');
const Expense = require('../models/Expense');
const RestaurantOrder = require('../models/RestaurantOrder');
const BanquetBooking = require('../models/BanquetBooking');
const Hostel = require('../models/Hostel');
const { assertHostelAccess } = require('../utils/hostelAccess');
const mongoose = require('mongoose');

// Helper to get today's date string YYYY-MM-DD in IST (UTC+5:30) cleanly regardless of TZ env
function getTodayIST() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function extractPosCashAmount(ord) {
  if (!ord || ord.paymentStatus !== 'Paid') return 0;
  if (ord.paymentMethod === 'Cash') return Number(ord.totalAmount) || 0;
  if (ord.paymentMethod === 'Split' && Array.isArray(ord.paymentBreakdown)) {
    return Math.round(
      ord.paymentBreakdown
        .filter(b => String(b?.method || '').toLowerCase() === 'cash')
        .reduce((s, b) => s + (Number(b.amount) || 0), 0) * 100
    ) / 100;
  }
  return 0;
}

// Helper to safely extract a valid ObjectId string for Hostel
async function resolveTargetHostel(inputHostel, reqUser) {
  const extract = (val) => {
    if (!val) return null;
    if (typeof val === 'object') {
      if (val._id) return val._id.toString();
      if (val.id) return val.id.toString();
      return null;
    }
    if (typeof val === 'string') {
      const s = val.trim();
      if (!s || s === '[object Object]' || s === 'all' || s === 'undefined' || s === 'null') {
        return null;
      }
      return s;
    }
    return null;
  };

  let id = extract(inputHostel) || extract(reqUser?.assignedHostel);
  if (id && mongoose.Types.ObjectId.isValid(id)) {
    return id;
  }

  // If user is owner/admin, find first hostel owned by them
  if (reqUser) {
    const uid = reqUser.id || reqUser._id;
    if (uid && mongoose.Types.ObjectId.isValid(uid)) {
      const owned = await Hostel.findOne({ owner: uid }).select('_id');
      if (owned) return owned._id.toString();
    }
  }

  // Fallback only for superadmin browsing without query
  if (reqUser?.role === 'superadmin') {
    const anyHostel = await Hostel.findOne().select('_id');
    if (anyHostel) return anyHostel._id.toString();
  }

  return null;
}

// Helper to verify access, active subscription, and Super Admin Daily Register flag
async function authorizeDailyRegisterAccess(targetHostel, reqUser, requireActive = false) {
  await assertHostelAccess(reqUser, targetHostel, requireActive);
  if (reqUser?.role === 'superadmin') return true;
  const h = await Hostel.findById(targetHostel).select('dailyRegisterEnabled');
  if (!h || !h.dailyRegisterEnabled) {
    const err = new Error('Daily Register (रोकड़ बही) module is disabled for this property. Only Super Admin can activate it.');
    err.statusCode = 403;
    throw err;
  }
  return true;
}

// Helper to verify if Super Admin has enabled Daily Register for this hostel
async function checkHostelDailyRegisterPermission(targetHostelId, reqUser) {
  await authorizeDailyRegisterAccess(targetHostelId, reqUser, false);
  return true;
}

// Helper to calculate previous day closing cash
async function calculatePreviousClosingCash(hostelId, currentDateStr) {
  const prevDoc = await DailyRegister.findOne({
    hostel: hostelId,
    date: { $lt: currentDateStr }
  }).sort({ date: -1 });

  if (!prevDoc) return 0;

  let cashIn = 0;
  let foodCash = 0;
  let cashExp = 0;

  (prevDoc.entries || []).forEach(e => {
    cashIn += (e.cashAmount || 0);
    foodCash += (e.foodCashAmount || 0);
    if ((e.paymentMode || 'Cash').toLowerCase() === 'cash') {
      cashExp += (e.expenseAmount || 0);
    }
  });

  const closing = (prevDoc.openingBalance || 0) + cashIn + foodCash - cashExp;
  return Math.max(0, closing);
}

// Helper to compute summary stats
function computeSummary(registerDoc) {
  const opening = registerDoc.openingBalance || 0;
  let totalCash = 0;
  let totalCard = 0;
  let totalOnline = 0;
  let totalFoodCash = 0;
  let totalExpense = 0;
  let cashExpense = 0;
  let onlineExpense = 0;

  (registerDoc.entries || []).forEach(e => {
    totalCash += (e.cashAmount || 0);
    totalCard += (e.cardAmount || 0);
    totalOnline += (e.onlineAmount || 0);
    totalFoodCash += (e.foodCashAmount || 0);
    totalExpense += (e.expenseAmount || 0);

    const mode = (e.paymentMode || 'Cash').toLowerCase();
    if (mode === 'cash') {
      cashExpense += (e.expenseAmount || 0);
    } else {
      onlineExpense += (e.expenseAmount || 0);
    }
  });

  const totalCashIn = totalCash + totalFoodCash;
  const totalIncome = totalCashIn + totalCard + totalOnline;
  const closingCash = opening + totalCashIn - cashExpense;
  const netDayProfit = totalIncome - totalExpense;

  return {
    openingBalance: opening,
    totalCash,
    totalCard,
    totalOnline,
    totalFoodCash,
    totalCashIn,
    totalIncome,
    totalExpense,
    cashExpense,
    onlineExpense,
    closingCash,
    netDayProfit,
    netDayBalance: netDayProfit,
    entryCount: (registerDoc.entries || []).length
  };
}

// @desc    Get Daily Register for a specific date & hostel
// @route   GET /api/daily-register
// @access  Private
exports.getRegister = async (req, res, next) => {
  try {
    const { hostel, date } = req.query;
    const targetHostel = await resolveTargetHostel(hostel, req.user);

    if (!targetHostel) {
      return res.status(400).json({ success: false, message: 'Property/Hostel ID is required' });
    }

    const isAllowed = await authorizeDailyRegisterAccess(targetHostel, req.user, false);
    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Daily Register (रोकड़ बही) module is disabled for this property. Only Super Admin can activate it.'
      });
    }

    const queryDate = date || getTodayIST();

    let register = await DailyRegister.findOne({
      hostel: targetHostel,
      date: queryDate
    });

    if (!register) {
      // Find previous day's closing cash to carry forward as Opening Balance (race-safe upsert on unique {hostel, date})
      const autoOpening = await calculatePreviousClosingCash(targetHostel, queryDate);
      try {
        register = await DailyRegister.findOneAndUpdate(
          { hostel: targetHostel, date: queryDate },
          {
            $setOnInsert: {
              hostel: targetHostel,
              date: queryDate,
              openingBalance: autoOpening,
              isOpeningBalanceManual: false,
              entries: [],
              lastUpdatedBy: req.user.id
            }
          },
          { upsert: true, new: true }
        );
      } catch (dupErr) {
        if (dupErr.code === 11000) {
          register = await DailyRegister.findOne({ hostel: targetHostel, date: queryDate });
        } else {
          throw dupErr;
        }
      }
    } else if (!register.isOpeningBalanceManual) {
      // If opening balance was not manually overridden by user, re-sync from previous day
      const autoOpening = await calculatePreviousClosingCash(targetHostel, queryDate);
      if (register.openingBalance !== autoOpening) {
        register.openingBalance = autoOpening;
        await register.save();
      }
    }

    const summary = computeSummary(register);

    res.status(200).json({
      success: true,
      data: register,
      summary
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Update Opening Balance manually
// @route   PUT /api/daily-register/opening-balance
// @access  Private
exports.updateOpeningBalance = async (req, res, next) => {
  try {
    const { hostel, date, openingBalance } = req.body;
    const targetHostel = await resolveTargetHostel(hostel, req.user);
    if (!targetHostel) {
      return res.status(400).json({ success: false, message: 'Property/Hostel ID is required' });
    }

    const isAllowed = await authorizeDailyRegisterAccess(targetHostel, req.user, true);
    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Daily Register (रोकड़ बही) module is disabled for this property. Only Super Admin can activate it.'
      });
    }
    const queryDate = date || getTodayIST();

    let register = await DailyRegister.findOne({
      hostel: targetHostel,
      date: queryDate
    });

    if (!register) {
      register = new DailyRegister({
        hostel: targetHostel,
        date: queryDate,
        entries: []
      });
    }

    register.openingBalance = Number(openingBalance) || 0;
    register.isOpeningBalanceManual = true;
    register.lastUpdatedBy = req.user.id;
    await register.save();

    const summary = computeSummary(register);

    res.status(200).json({
      success: true,
      data: register,
      summary
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Update Header Mantras
// @route   PUT /api/daily-register/mantras
// @access  Private
exports.updateHeaderMantras = async (req, res, next) => {
  try {
    const { hostel, date, headerMantraLeft, headerMantraCenter, headerMantraRight } = req.body;
    const targetHostel = await resolveTargetHostel(hostel, req.user);
    if (!targetHostel) {
      return res.status(400).json({ success: false, message: 'Property/Hostel ID is required' });
    }

    const isAllowed = await authorizeDailyRegisterAccess(targetHostel, req.user, true);
    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Daily Register (रोकड़ बही) module is disabled for this property. Only Super Admin can activate it.'
      });
    }
    const queryDate = date || getTodayIST();

    let register = await DailyRegister.findOne({ hostel: targetHostel, date: queryDate });
    if (!register) {
      const autoOpening = await calculatePreviousClosingCash(targetHostel, queryDate);
      register = new DailyRegister({
        hostel: targetHostel,
        date: queryDate,
        openingBalance: autoOpening,
        entries: []
      });
    }

    if (headerMantraLeft !== undefined) register.headerMantraLeft = headerMantraLeft;
    if (headerMantraCenter !== undefined) register.headerMantraCenter = headerMantraCenter;
    if (headerMantraRight !== undefined) register.headerMantraRight = headerMantraRight;
    register.lastUpdatedBy = req.user.id;

    await register.save();

    res.status(200).json({
      success: true,
      data: register,
      summary: computeSummary(register)
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Add new manual or synced entry
// @route   POST /api/daily-register/entry
// @access  Private
exports.addEntry = async (req, res, next) => {
  try {
    const {
      hostel,
      date,
      roomNo,
      bid,
      guestName,
      cashAmount,
      cardAmount,
      onlineAmount,
      foodCashAmount,
      expenseTitle,
      expenseAmount,
      expenseCategory,
      paymentMode,
      notes,
      source
    } = req.body;

    const targetHostel = await resolveTargetHostel(hostel, req.user);
    if (!targetHostel) {
      return res.status(400).json({ success: false, message: 'Property/Hostel ID is required' });
    }

    const isAllowed = await authorizeDailyRegisterAccess(targetHostel, req.user, true);
    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Daily Register (रोकड़ बही) module is disabled for this property. Only Super Admin can activate it.'
      });
    }
    const queryDate = date || getTodayIST();

    let register = await DailyRegister.findOne({ hostel: targetHostel, date: queryDate });
    if (!register) {
      const autoOpening = await calculatePreviousClosingCash(targetHostel, queryDate);
      register = new DailyRegister({
        hostel: targetHostel,
        date: queryDate,
        openingBalance: autoOpening,
        entries: []
      });
    }

    const nextSrNo = (register.entries.length > 0)
      ? Math.max(...register.entries.map(e => e.srNo || 0)) + 1
      : 1;

    register.entries.push({
      srNo: nextSrNo,
      roomNo: (roomNo || '').trim(),
      bid: (bid || '').trim(),
      guestName: (guestName || '').trim() || (expenseTitle ? `EXP: ${expenseTitle}` : 'Manual Entry'),
      cashAmount: Number(cashAmount) || 0,
      cardAmount: Number(cardAmount) || 0,
      onlineAmount: Number(onlineAmount) || 0,
      foodCashAmount: Number(foodCashAmount) || 0,
      expenseTitle: (expenseTitle || '').trim(),
      expenseAmount: Number(expenseAmount) || 0,
      expenseCategory: expenseCategory || 'General',
      paymentMode: paymentMode || 'Cash',
      notes: (notes || '').trim(),
      source: source || 'manual'
    });

    register.lastUpdatedBy = req.user.id;
    await register.save();

    res.status(201).json({
      success: true,
      data: register,
      summary: computeSummary(register)
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Update existing entry
// @route   PUT /api/daily-register/entry/:entryId
// @access  Private
exports.updateEntry = async (req, res, next) => {
  try {
    const { entryId } = req.params;
    const {
      hostel,
      date,
      roomNo,
      bid,
      guestName,
      cashAmount,
      cardAmount,
      onlineAmount,
      foodCashAmount,
      expenseTitle,
      expenseAmount,
      expenseCategory,
      paymentMode,
      notes
    } = req.body;

    const targetHostel = await resolveTargetHostel(hostel, req.user);
    if (!targetHostel) {
      return res.status(400).json({ success: false, message: 'Property/Hostel ID is required' });
    }

    const isAllowed = await authorizeDailyRegisterAccess(targetHostel, req.user, true);
    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Daily Register (रोकड़ बही) module is disabled for this property. Only Super Admin can activate it.'
      });
    }
    const queryDate = date || getTodayIST();

    const register = await DailyRegister.findOne({ hostel: targetHostel, date: queryDate });
    if (!register) {
      return res.status(404).json({ success: false, message: 'Daily Register not found' });
    }

    const entry = register.entries.id(entryId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Register entry not found' });
    }

    if (roomNo !== undefined) entry.roomNo = roomNo.trim();
    if (bid !== undefined) entry.bid = bid.trim();
    if (guestName !== undefined) entry.guestName = guestName.trim();
    if (cashAmount !== undefined) entry.cashAmount = Number(cashAmount) || 0;
    if (cardAmount !== undefined) entry.cardAmount = Number(cardAmount) || 0;
    if (onlineAmount !== undefined) entry.onlineAmount = Number(onlineAmount) || 0;
    if (foodCashAmount !== undefined) entry.foodCashAmount = Number(foodCashAmount) || 0;
    if (expenseTitle !== undefined) entry.expenseTitle = expenseTitle.trim();
    if (expenseAmount !== undefined) entry.expenseAmount = Number(expenseAmount) || 0;
    if (expenseCategory !== undefined) entry.expenseCategory = expenseCategory;
    if (paymentMode !== undefined) entry.paymentMode = paymentMode;
    if (notes !== undefined) entry.notes = notes.trim();

    register.lastUpdatedBy = req.user.id;
    await register.save();

    res.status(200).json({
      success: true,
      data: register,
      summary: computeSummary(register)
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Delete entry from register
// @route   DELETE /api/daily-register/entry/:entryId
// @access  Private
exports.deleteEntry = async (req, res, next) => {
  try {
    const { entryId } = req.params;
    const { hostel, date } = req.query;
    const targetHostel = await resolveTargetHostel(hostel, req.user);
    if (!targetHostel) {
      return res.status(400).json({ success: false, message: 'Property/Hostel ID is required' });
    }

    const isAllowed = await authorizeDailyRegisterAccess(targetHostel, req.user, true);
    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Daily Register (रोकड़ बही) module is disabled for this property. Only Super Admin can activate it.'
      });
    }
    const queryDate = date || getTodayIST();

    const register = await DailyRegister.findOne({ hostel: targetHostel, date: queryDate });
    if (!register) {
      return res.status(404).json({ success: false, message: 'Daily Register not found' });
    }

    register.entries.pull({ _id: entryId });
    register.lastUpdatedBy = req.user.id;
    await register.save();

    res.status(200).json({
      success: true,
      data: register,
      summary: computeSummary(register)
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Auto-Sync today's hotel check-ins, payments & expenses from system into register
// @route   POST /api/daily-register/sync
// @access  Private
exports.syncFromSystem = async (req, res, next) => {
  try {
    const { hostel, date } = req.body;
    const targetHostel = await resolveTargetHostel(hostel, req.user);
    if (!targetHostel) {
      return res.status(400).json({ success: false, message: 'Property/Hostel ID is required' });
    }

    const isAllowed = await authorizeDailyRegisterAccess(targetHostel, req.user, true);
    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Daily Register (रोकड़ बही) module is disabled for this property. Only Super Admin can activate it.'
      });
    }
    const queryDate = date || getTodayIST();

    let register = await DailyRegister.findOne({ hostel: targetHostel, date: queryDate });
    if (!register) {
      const autoOpening = await calculatePreviousClosingCash(targetHostel, queryDate);
      register = new DailyRegister({
        hostel: targetHostel,
        date: queryDate,
        openingBalance: autoOpening,
        entries: []
      });
    }

    // 1. Date window (India timezone safe)
    const dayStart = new Date(`${queryDate}T00:00:00.000+05:30`);
    const dayEnd = new Date(`${queryDate}T23:59:59.999+05:30`);

    // 2. Fetch Payments recorded on this date
    const payments = await Payment.find({
      hostel: targetHostel,
      paymentDate: { $gte: dayStart, $lte: dayEnd }
    })
      .populate({
        path: 'stay',
        select: 'room totalAmount paidAmount status checkInDate',
        populate: { path: 'room', select: 'roomNumber' }
      })
      .populate('guest', 'fullName mobileNumber');

    // Fetch Expenses and Paid Cash Restaurant POS orders for the same IST date
    const expenses = await Expense.find({
      hostel: targetHostel,
      expenseDate: { $gte: dayStart, $lte: dayEnd }
    });
    const hostelDoc = await Hostel.findById(targetHostel).select('restaurantPosEnabled banquetEnabled').lean();
    const rawPosCandidates = hostelDoc?.restaurantPosEnabled
      ? await RestaurantOrder.find({
          hostel: targetHostel,
          paymentStatus: 'Paid',
          paymentMethod: { $in: ['Cash', 'Split'] },
          $or: [
            { createdAt: { $gte: dayStart, $lte: dayEnd } },
            { updatedAt: { $gte: dayStart, $lte: dayEnd } }
          ]
        })
      : [];
    // Assign each paid POS order strictly to a single day (settledAt/updatedAt preferred) to prevent multi-day double counting
    const posCashOrders = rawPosCandidates.filter(ord => {
      const cashPart = extractPosCashAmount(ord);
      if (cashPart <= 0) return false;
      const effDt = new Date(ord.settledAt || ord.updatedAt || ord.createdAt);
      return effDt >= dayStart && effDt <= dayEnd;
    });
    const banquetBookingsToday = hostelDoc?.banquetEnabled
      ? await BanquetBooking.find({
          hostel: targetHostel,
          status: { $ne: 'Cancelled' },
          'payments.paidAt': { $gte: dayStart, $lte: dayEnd }
        }).select('bookingNumber eventTitle clientName hallName payments').lean()
      : [];

    const paymentMap = new Map(payments.map(p => [p._id.toString(), p]));
    const expenseMap = new Map(expenses.map(e => [e._id.toString(), e]));
    const posOrderMap = new Map(posCashOrders.map(o => [o.orderNumber, o]));

    const validPaymentMode = (m) =>
      ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Wallet', 'Other'].includes(m) ? m : 'Other';
    const validExpenseCat = (c) =>
      [
        'Food & Groceries', 'Cleaning & Housekeeping', 'Maintenance & Repairs',
        'Electricity & Utility', 'Staff Salary / Advance', 'Water Supply',
        'Internet & Software', 'Laundry Expense', 'Guest Refund',
        'Owner Drawing / Transfer', 'Miscellaneous', 'Other', 'General'
      ].includes(c) ? c : 'General';

    // Prune deleted/voided synced entries & update existing synced entries if amounts/modes changed
    register.entries = register.entries.filter(e => {
      if (e.source === 'synced_payment' && e.relatedPayment) {
        const p = paymentMap.get(e.relatedPayment.toString());
        if (!p) return false;
        const m = (p.paymentMethod || 'Cash').toLowerCase();
        if (m === 'khata' || m === 'wallet' || m === 'mixed') return false;
        e.cashAmount = m === 'cash' ? (p.amount || 0) : 0;
        e.cardAmount = m === 'card' ? (p.amount || 0) : 0;
        e.onlineAmount = (m !== 'cash' && m !== 'card') ? (p.amount || 0) : 0;
      }
      if ((e.source === 'synced_expense' || e.source === 'cancellation_refund') && e.relatedExpense) {
        const exp = expenseMap.get(e.relatedExpense.toString());
        if (!exp) return false;
        e.expenseAmount = exp.amount || 0;
        e.expenseCategory = validExpenseCat(exp.category);
        e.paymentMode = validPaymentMode(exp.paymentMethod || 'Cash');
      }
      if (e.source === 'restaurant_pos' && e.bid) {
        const ord = posOrderMap.get(e.bid);
        if (!ord) return false;
        e.foodCashAmount = extractPosCashAmount(ord);
      }
      return true;
    });

    const existingPaymentIds = new Set(
      register.entries.filter(e => e.relatedPayment).map(e => e.relatedPayment.toString())
    );

    let nextSrNo = register.entries.length > 0
      ? Math.max(...register.entries.map(e => e.srNo || 0)) + 1
      : 1;

    let addedCount = 0;

    for (const p of payments) {
      if (existingPaymentIds.has(p._id.toString())) continue;

      const method = (p.paymentMethod || 'Cash').toLowerCase();
      // Khata is unpaid credit and Wallet is pre-collected balance; neither is physical cash/online received today
      if (method === 'khata' || method === 'wallet' || method === 'mixed') continue;

      const roomNum = p.stay?.room?.roomNumber || '—';
      const guestName = p.guest?.fullName || 'Walk-in Guest';
      const bid = p.stay ? (p.stay._id.toString().slice(-6).toUpperCase()) : 'DIR';

      let cashAmt = 0;
      let cardAmt = 0;
      let onlineAmt = 0;

      if (method === 'cash') cashAmt = p.amount || 0;
      else if (method === 'card') cardAmt = p.amount || 0;
      else onlineAmt = p.amount || 0; // UPI, Bank Transfer, Online

      register.entries.push({
        srNo: nextSrNo++,
        roomNo: String(roomNum),
        bid: `BK-${bid}`,
        guestName,
        cashAmount: cashAmt,
        cardAmount: cardAmt,
        onlineAmount: onlineAmt,
        foodCashAmount: 0,
        expenseTitle: '',
        expenseAmount: 0,
        notes: p.notes || `Synced from Stay Payment`,
        source: 'synced_payment',
        relatedPayment: p._id,
        relatedStay: p.stay?._id
      });

      addedCount++;
    }

    const existingExpenseIds = new Set(
      register.entries.filter(e => e.relatedExpense).map(e => e.relatedExpense.toString())
    );

    for (const exp of expenses) {
      if (existingExpenseIds.has(exp._id.toString())) continue;

      register.entries.push({
        srNo: nextSrNo++,
        roomNo: 'EXP',
        bid: '',
        guestName: exp.title || 'Operating Expense',
        cashAmount: 0,
        cardAmount: 0,
        onlineAmount: 0,
        foodCashAmount: 0,
        expenseTitle: exp.title || 'Expense',
        expenseAmount: exp.amount || 0,
        expenseCategory: validExpenseCat(exp.category),
        paymentMode: validPaymentMode(exp.paymentMethod || 'Cash'),
        notes: exp.notes || '',
        source: 'synced_expense',
        relatedExpense: exp._id
      });

      addedCount++;
    }

    const existingPosBids = new Set(
      register.entries.filter(e => e.source === 'restaurant_pos' && e.bid).map(e => e.bid)
    );

    for (const ord of posCashOrders) {
      const cashAmt = extractPosCashAmount(ord);
      if (!ord.orderNumber || existingPosBids.has(ord.orderNumber) || !(cashAmt > 0)) continue;

      register.entries.push({
        srNo: nextSrNo++,
        roomNo: (ord.tableOrRoom || 'CAFE').trim(),
        bid: ord.orderNumber,
        guestName: `${(ord.guestName || 'Walk-in Guest').trim()} (Food)`,
        cashAmount: 0,
        cardAmount: 0,
        onlineAmount: 0,
        foodCashAmount: cashAmt,
        expenseTitle: '',
        expenseAmount: 0,
        paymentMode: ord.paymentMethod === 'Split' ? 'Split (Cash)' : 'Cash',
        notes: `POS Bill: ${(ord.items || []).map(i => `${i.name} x${i.quantity}`).slice(0, 3).join(', ')}`,
        source: 'restaurant_pos'
      });

      addedCount++;
    }

    const existingBanquetBids = new Set(
      register.entries.filter(e => e.source === 'banquet' && e.bid).map(e => e.bid)
    );

    for (const bk of banquetBookingsToday) {
      for (const pay of bk.payments || []) {
        const payDt = new Date(pay.paidAt || pay.createdAt);
        if (isNaN(payDt.getTime()) || payDt < dayStart || payDt > dayEnd) continue;
        const payKey = `${bk.bookingNumber}-${String(pay._id || payDt.getTime()).slice(-6)}`;
        if (existingBanquetBids.has(payKey)) continue;

        const m = (pay.paymentMethod || 'Cash').toLowerCase();
        let cashAmt = 0;
        let cardAmt = 0;
        let onlineAmt = 0;
        if (m === 'mixed' && pay.splitBreakdown) {
          cashAmt = Number(pay.splitBreakdown.cash) || 0;
          cardAmt = Number(pay.splitBreakdown.card) || 0;
          onlineAmt = Number(pay.splitBreakdown.upi) || 0;
        } else if (m === 'cash') {
          cashAmt = Number(pay.amount) || 0;
        } else if (m === 'card') {
          cardAmt = Number(pay.amount) || 0;
        } else {
          onlineAmt = Number(pay.amount) || 0;
        }

        register.entries.push({
          srNo: nextSrNo++,
          roomNo: (bk.hallName || 'BANQUET').slice(0, 14),
          bid: payKey,
          guestName: `${bk.clientName || 'Client'} (${bk.eventTitle || 'Banquet'})`,
          cashAmount: cashAmt,
          cardAmount: cardAmt,
          onlineAmount: onlineAmt,
          foodCashAmount: 0,
          expenseTitle: '',
          expenseAmount: 0,
          paymentMode: validPaymentMode(pay.paymentMethod === 'Mixed' ? 'Cash' : pay.paymentMethod),
          notes: pay.notes || `Banquet ${bk.bookingNumber}`,
          source: 'banquet'
        });

        addedCount++;
      }
    }

    register.lastUpdatedBy = req.user.id;
    await register.save();

    res.status(200).json({
      success: true,
      message: `Successfully synced ${addedCount} entries from system stays & expenses.`,
      addedCount,
      data: register,
      summary: computeSummary(register)
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Get Monthly Summary for CA / Tax / P&L Export
// @route   GET /api/daily-register/monthly-summary
// @access  Private
exports.getMonthlySummary = async (req, res, next) => {
  try {
    const { hostel, yearMonth } = req.query; // format: "YYYY-MM", e.g. "2026-11"
    const targetHostel = await resolveTargetHostel(hostel, req.user);

    if (!targetHostel) {
      return res.status(400).json({ success: false, message: 'Hostel is required' });
    }

    const isAllowed = await authorizeDailyRegisterAccess(targetHostel, req.user, false);
    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Daily Register (रोकड़ बही) module is disabled for this property. Only Super Admin can activate it.'
      });
    }

    const ym = (yearMonth || getTodayIST().slice(0, 7)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // Find all registers for this month
    const registers = await DailyRegister.find({
      hostel: targetHostel,
      date: { $regex: `^${ym}` }
    }).sort({ date: 1 });

    const daysSummary = registers.map(r => ({
      date: r.date,
      ...computeSummary(r)
    }));

    // Monthly aggregates
    const monthTotals = daysSummary.reduce((acc, curr) => {
      acc.totalCash += curr.totalCash;
      acc.totalCard += curr.totalCard;
      acc.totalOnline += curr.totalOnline;
      acc.totalFoodCash += curr.totalFoodCash;
      acc.totalIncome += curr.totalIncome;
      acc.totalExpense += curr.totalExpense;
      acc.cashExpense += curr.cashExpense;
      acc.onlineExpense += curr.onlineExpense;
      acc.netProfit += curr.netDayProfit;
      return acc;
    }, {
      totalCash: 0,
      totalCard: 0,
      totalOnline: 0,
      totalFoodCash: 0,
      totalIncome: 0,
      totalExpense: 0,
      cashExpense: 0,
      onlineExpense: 0,
      netProfit: 0
    });

    res.status(200).json({
      success: true,
      yearMonth: ym,
      days: daysSummary,
      totals: monthTotals
    });
  } catch (err) {
    next(err);
  }
};
