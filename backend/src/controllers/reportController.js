const Stay = require('../models/Stay');
const Guest = require('../models/Guest');
const Payment = require('../models/Payment');
const Room = require('../models/Room');
const Bed = require('../models/Bed');
const Expense = require('../models/Expense');
const Hostel = require('../models/Hostel');
const RestaurantOrder = require('../models/RestaurantOrder');
const { getHostelFilter } = require('../utils/hostelAccess');
const mongoose = require('mongoose');

function toAggregationFilter(filter) {
  const aggFilter = { ...filter };
  if (aggFilter.hostel) {
    if (typeof aggFilter.hostel === 'string' && mongoose.isValidObjectId(aggFilter.hostel)) {
      aggFilter.hostel = new mongoose.Types.ObjectId(aggFilter.hostel);
    } else if (aggFilter.hostel.$in && Array.isArray(aggFilter.hostel.$in)) {
      aggFilter.hostel = {
        $in: aggFilter.hostel.$in.map(id => (mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(id) : id))
      };
    } else if (aggFilter.hostel._id && mongoose.isValidObjectId(aggFilter.hostel._id)) {
      aggFilter.hostel = new mongoose.Types.ObjectId(aggFilter.hostel._id);
    }
  }
  return aggFilter;
}

function getISTBounds() {
  const istNow = new Date(Date.now() + (3600000 * 5.5));
  const y = istNow.getUTCFullYear();
  const m = String(istNow.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istNow.getUTCDate()).padStart(2, '0');
  const todayStr = `${y}-${m}-${d}`;
  const today = new Date(`${todayStr}T00:00:00.000+05:30`);
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  const weekStart = new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000);
  const monthStart = new Date(`${y}-${m}-01T00:00:00.000+05:30`);
  return { today, tomorrow, weekStart, monthStart };
}

exports.getDashboardStats = async (req, res, next) => {
  try {
    const filter = await getHostelFilter(req.user, req.query.hostel);
    const aggFilter = toAggregationFilter(filter);

    const { today, tomorrow, weekStart, monthStart } = getISTBounds();

    const [
      activeStays,
      totalRooms,
      maintenanceRooms,
      checkinsToday,
      checkoutsToday,
      pendingPayments,
      todayPayments,
      todayExpenses,
      weekPayments,
      monthPayments
    ] = await Promise.all([
      Stay.countDocuments({ ...filter, status: { $in: ['Active', 'Checkout Due', 'Overdue'] } }),
      Room.countDocuments({ ...filter, status: { $ne: 'Inactive' } }),
      Room.countDocuments({ ...filter, status: 'Maintenance' }),
      Stay.countDocuments({ ...filter, status: { $ne: 'Cancelled' }, checkInDate: { $gte: today, $lt: tomorrow } }),
      Stay.countDocuments({ ...filter, expectedCheckOutDate: { $gte: today, $lt: tomorrow }, status: { $nin: ['Checked Out', 'Cancelled'] } }),
      Stay.aggregate([
        { $match: { ...aggFilter, status: { $in: ['Active', 'Checkout Due', 'Overdue'] } } },
        { $project: { pending: { $subtract: [{ $ifNull: ["$totalAmount", 0] }, { $ifNull: ["$paidAmount", 0] }] } } },
        { $match: { pending: { $gt: 0 } } },
        { $group: { _id: null, totalPending: { $sum: "$pending" } } }
      ]),
      Payment.aggregate([
        { $match: { ...aggFilter, paymentDate: { $gte: today, $lt: tomorrow }, paymentMethod: { $nin: ['Khata', 'Wallet'] } } },
        { $group: { _id: "$paymentMethod", total: { $sum: "$amount" }, count: { $sum: 1 } } }
      ]),
      Expense.aggregate([
        { $match: { ...aggFilter, expenseDate: { $gte: today, $lt: tomorrow } } },
        { $group: { _id: "$paymentMethod", total: { $sum: "$amount" }, count: { $sum: 1 } } }
      ]),
      Payment.aggregate([
        { $match: { ...aggFilter, paymentDate: { $gte: weekStart, $lt: tomorrow }, paymentMethod: { $nin: ['Khata', 'Wallet'] } } },
        { $group: { _id: null, total: { $sum: "$amount" } } }
      ]),
      Payment.aggregate([
        { $match: { ...aggFilter, paymentDate: { $gte: monthStart, $lt: tomorrow }, paymentMethod: { $nin: ['Khata', 'Wallet'] } } },
        { $group: { _id: null, total: { $sum: "$amount" } } }
      ])
    ]);

    let todayCashCollected = 0;
    let todayUpiCollected = 0;
    let todayTotalCollected = 0;
    todayPayments.forEach(p => {
      const amt = Number(p.total) || 0;
      todayTotalCollected += amt;
      const method = (p._id || '').trim().toLowerCase();
      if (method === 'cash') todayCashCollected += amt;
      else if (method === 'upi') todayUpiCollected += amt;
    });

    let todayCashExpense = 0;
    let todayUpiExpense = 0;
    let todayTotalExpense = 0;
    todayExpenses.forEach(e => {
      const amt = Number(e.total) || 0;
      todayTotalExpense += amt;
      const method = (e._id || '').trim().toLowerCase();
      if (method === 'cash') todayCashExpense += amt;
      else if (method === 'upi') todayUpiExpense += amt;
    });

    // 🍽️ CHECK SUPER ADMIN GATING: Is Restaurant & Food POS enabled for this property?
    let isRestaurantEnabled = false;
    if (filter.hostel) {
      const hId = typeof filter.hostel === 'object' && filter.hostel._id ? filter.hostel._id : filter.hostel;
      if (mongoose.isValidObjectId(hId)) {
        const hDoc = await Hostel.findById(hId).select('restaurantPosEnabled');
        isRestaurantEnabled = Boolean(hDoc?.restaurantPosEnabled);
      } else if (filter.hostel.$in && Array.isArray(filter.hostel.$in)) {
        const count = await Hostel.countDocuments({ _id: { $in: filter.hostel.$in }, restaurantPosEnabled: true });
        isRestaurantEnabled = count > 0;
      }
    } else {
      const anyPos = await Hostel.findOne({ restaurantPosEnabled: true }).select('_id');
      isRestaurantEnabled = Boolean(anyPos);
    }

    let todayFoodSales = 0;
    let todayFoodCash = 0;
    let todayFoodUpi = 0;
    let todayFoodCard = 0;
    let todayFoodRoomFolio = 0;
    let todayFoodCount = 0;
    let weekFoodSales = 0;
    let monthFoodSales = 0;

    if (isRestaurantEnabled) {
      const [todayFoodOrdersList, weekDirectFoodOrders, monthDirectFoodOrders, weekAllFoodOrders, monthAllFoodOrders] = await Promise.all([
        RestaurantOrder.find({
          ...aggFilter,
          createdAt: { $gte: today, $lt: tomorrow },
          paymentStatus: { $in: ['Paid', 'Charged to Room'] }
        }).select('paymentMethod paymentStatus paymentBreakdown totalAmount').lean(),
        // Direct Paid POS only (excludes Room Folio which is already settled via Stay Payment)
        RestaurantOrder.aggregate([
          { 
            $match: { 
              ...aggFilter, 
              createdAt: { $gte: weekStart, $lt: tomorrow },
              paymentStatus: 'Paid'
            } 
          },
          { $group: { _id: null, total: { $sum: "$totalAmount" } } }
        ]),
        RestaurantOrder.aggregate([
          { 
            $match: { 
              ...aggFilter, 
              createdAt: { $gte: monthStart, $lt: tomorrow },
              paymentStatus: 'Paid'
            } 
          },
          { $group: { _id: null, total: { $sum: "$totalAmount" } } }
        ]),
        // Total restaurant sales (including Room Folio) for pure Restaurant card metrics
        RestaurantOrder.aggregate([
          { 
            $match: { 
              ...aggFilter, 
              createdAt: { $gte: weekStart, $lt: tomorrow },
              paymentStatus: { $in: ['Paid', 'Charged to Room'] }
            } 
          },
          { $group: { _id: null, total: { $sum: "$totalAmount" } } }
        ]),
        RestaurantOrder.aggregate([
          { 
            $match: { 
              ...aggFilter, 
              createdAt: { $gte: monthStart, $lt: tomorrow },
              paymentStatus: { $in: ['Paid', 'Charged to Room'] }
            } 
          },
          { $group: { _id: null, total: { $sum: "$totalAmount" } } }
        ])
      ]);

      todayFoodOrdersList.forEach(f => {
        const amt = Number(f.totalAmount) || 0;
        todayFoodSales += amt;
        todayFoodCount += 1;
        const m = String(f.paymentMethod || '').toLowerCase();
        if (f.paymentStatus === 'Charged to Room' || m === 'room folio') {
          todayFoodRoomFolio += amt;
        } else if (m === 'split' && Array.isArray(f.paymentBreakdown) && f.paymentBreakdown.length > 0) {
          f.paymentBreakdown.forEach(sp => {
            const spAmt = Number(sp.amount) || 0;
            const sm = String(sp.method || '').toLowerCase();
            if (sm === 'cash') todayFoodCash += spAmt;
            else if (sm === 'upi') todayFoodUpi += spAmt;
            else if (sm === 'card') todayFoodCard += spAmt;
            else todayFoodUpi += spAmt;
          });
        } else if (m === 'cash') {
          todayFoodCash += amt;
        } else if (m === 'card') {
          todayFoodCard += amt;
        } else {
          todayFoodUpi += amt; // UPI / Other
        }
      });

      weekFoodSales = weekAllFoodOrders?.[0]?.total || 0;
      monthFoodSales = monthAllFoodOrders?.[0]?.total || 0;
      var weekDirectFoodSales = weekDirectFoodOrders?.[0]?.total || 0;
      var monthDirectFoodSales = monthDirectFoodOrders?.[0]?.total || 0;
    }

    // Direct Cash In Drawer = Room Cash + Food Cash (collected in cash at restaurant) - Cash Expenses
    const directCashInDrawer = (todayCashCollected + todayFoodCash) - todayCashExpense;
    
    const weekRevenue = weekPayments?.[0]?.total || 0;
    const monthRevenue = monthPayments?.[0]?.total || 0;

    const occupiedRooms = activeStays;
    const availableRooms = Math.max(0, totalRooms - occupiedRooms - maintenanceRooms);

    // Non-duplicated Direct Restaurant Sales today (excludes Room Folio so Room + Food aren't double-counted)
    const todayDirectFoodSales = todayFoodCash + todayFoodUpi + todayFoodCard;
    const combinedTodaySales = todayTotalCollected + todayDirectFoodSales;
    const roomPercent = combinedTodaySales > 0 ? Math.round((todayTotalCollected / combinedTodaySales) * 100) : 0;
    const restaurantPercent = combinedTodaySales > 0 ? (100 - roomPercent) : 0;

    res.status(200).json({
      success: true,
      data: {
        totalRooms,
        maintenanceRooms,
        activeStays,
        availableRooms,
        occupiedRooms,
        checkinsToday,
        checkoutsToday,
        pendingPayments: pendingPayments.length > 0 ? pendingPayments[0].totalPending : 0,

        // 🏨 1. HOTEL ROOMS EARNINGS (Pure Room Stay Revenue)
        roomRevenue: {
          todayCash: todayCashCollected,
          todayUpi: todayUpiCollected,
          todayTotal: todayTotalCollected,
          week: weekRevenue,
          month: monthRevenue
        },

        // 🍽️ 2. RESTAURANT & FOOD POS EARNINGS (Shown only if POS is enabled by Super Admin)
        isRestaurantEnabled,
        restaurantRevenue: isRestaurantEnabled ? {
          todaySales: todayFoodSales,
          todayCash: todayFoodCash,
          todayUpi: todayFoodUpi,
          todayCard: todayFoodCard,
          todayRoomFolio: todayFoodRoomFolio,
          todayOrdersCount: todayFoodCount,
          week: weekFoodSales,
          month: monthFoodSales
        } : null,

        // 📊 3. COMBINED TOTAL REVENUE & CASH DRAWER RECONCILIATION
        todayCashCollected: todayCashCollected + todayFoodCash,
        todayUpiCollected: todayUpiCollected + todayFoodUpi,
        todayTotalCollected: combinedTodaySales,
        todayCashExpense,
        todayUpiExpense,
        todayTotalExpense,
        todayNetCashInDrawer: directCashInDrawer,
        weekRevenue: weekRevenue + (typeof weekDirectFoodSales === 'number' ? weekDirectFoodSales : 0),
        monthRevenue: monthRevenue + (typeof monthDirectFoodSales === 'number' ? monthDirectFoodSales : 0),

        // ⚖️ 4. REVENUE MIX MODEL (Hotel Rooms % vs Restaurant Food %)
        revenueMix: {
          roomPercent,
          restaurantPercent,
          combinedTodaySales
        }
      }
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/reports/gst - GST Output Tax Ledger & GSTR-1 Report
exports.getGstReport = async (req, res, next) => {
  try {
    const filter = await getHostelFilter(req.user, req.query.hostel);
    const { startDate, endDate, clientType, rate } = req.query;

    const query = { ...filter, status: { $ne: 'Cancelled' } };

    // Date range filter (IST +05:30 safe)
    if (startDate || endDate) {
      query.checkInDate = {};
      if (startDate) {
        const s = /^\d{4}-\d{2}-\d{2}$/.test(String(startDate))
          ? new Date(`${startDate}T00:00:00.000+05:30`)
          : new Date(startDate);
        if (!isNaN(s.getTime())) query.checkInDate.$gte = s;
      }
      if (endDate) {
        const e = /^\d{4}-\d{2}-\d{2}$/.test(String(endDate))
          ? new Date(`${endDate}T23:59:59.999+05:30`)
          : new Date(endDate);
        if (!isNaN(e.getTime())) query.checkInDate.$lte = e;
      }
      if (Object.keys(query.checkInDate).length === 0) {
        delete query.checkInDate;
      }
    }

    const stays = await Stay.find(query)
      .populate('guest', 'fullName mobileNumber companyName gstin address')
      .populate('room', 'roomNumber roomType')
      .populate('hostel', 'name gstin state stateCode invoicePrefix')
      .sort({ checkInDate: -1 });

    let totalTaxable = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let totalTax = 0;
    let totalInvoiceAmount = 0;

    let b2bCount = 0;
    let b2bTaxable = 0;
    let b2bTax = 0;

    let b2cCount = 0;
    let b2cTaxable = 0;
    let b2cTax = 0;

    const slabs = {
      5: { count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 },
      12: { count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 },
      18: { count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 },
      other: { count: 0, taxable: 0, tax: 0 }
    };

    const records = [];

    for (const stay of stays) {
      const hostel = stay.hostel || {};
      const guest = stay.guest || {};

      const isGstBill = stay.gstApplied === true || (stay.gstApplied === undefined && (Boolean(stay.taxAmount > 0) || Boolean(stay.gstRate > 0)));
      if (!isGstBill && !req.query.includeAll) {
        continue; // Only include GST registered folios in GST tax ledger by default
      }

      const companyName = (stay.companyName || guest.companyName || '').trim();
      const gstin = (stay.gstin || guest.gstin || '').trim().toUpperCase();
      const isB2B = Boolean(gstin && gstin.length >= 15);

      if (clientType === 'b2b' && !isB2B) continue;
      if (clientType === 'b2c' && isB2B) continue;

      const rateVal = (stay.gstRate !== undefined && stay.gstRate !== null)
        ? Number(stay.gstRate)
        : (stay.gstApplied ? 12 : 0);
      if (rate && Number(rate) !== rateVal) continue;

      // Exclude Restaurant POS food charges from room GST ledger (restaurant POS bills carry their own GST)
      const foodPosChargesTotal = (stay.charges || [])
        .filter(c => c.category === 'Food' && typeof c.description === 'string' && c.description.startsWith('Restaurant ('))
        .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
      const totalBilled = Math.max(0, (Number(stay.totalAmount) || 0) - foodPosChargesTotal);
      const taxInclusive = stay.gstType !== 'exclusive';

      let taxableAmount = totalBilled;
      let totalGstAmt = Number(stay.taxAmount) || 0;

      if (rateVal > 0 && totalBilled > 0) {
        // Check if stay total increased later via extensions/charges beyond initial check-in GST
        const expectedTaxFromBilled = Math.round((totalBilled - (totalBilled / (1 + rateVal / 100))) * 100) / 100;
        if (totalGstAmt > 0 && totalGstAmt < totalBilled && Math.abs(expectedTaxFromBilled - totalGstAmt) <= Math.max(2, totalGstAmt * 0.05)) {
          taxableAmount = Math.round((totalBilled - totalGstAmt) * 100) / 100;
        } else {
          taxableAmount = Math.round((totalBilled / (1 + rateVal / 100)) * 100) / 100;
          totalGstAmt = Math.round((totalBilled - taxableAmount) * 100) / 100;
        }
      }

      // Check Inter-State vs Intra-State (State code check)
      const hotelGstin = (hostel.gstin || '').trim().toUpperCase();
      const hotelStateCode = hotelGstin.slice(0, 2);
      const guestStateCode = gstin.slice(0, 2);
      const isInterState = Boolean(hotelStateCode && guestStateCode && hotelStateCode !== guestStateCode);

      let cgst = 0;
      let sgst = 0;
      let igst = 0;

      if (isInterState) {
        igst = totalGstAmt;
      } else {
        cgst = Math.round((totalGstAmt / 2) * 100) / 100;
        sgst = Math.round((totalGstAmt - cgst) * 100) / 100;
      }

      const grossAmount = taxInclusive ? totalBilled : (taxableAmount + totalGstAmt);
      const invoiceTotal = Math.round(grossAmount);
      const roundOff = Math.round((invoiceTotal - grossAmount) * 100) / 100;

      totalTaxable += taxableAmount;
      totalCgst += cgst;
      totalSgst += sgst;
      totalIgst += igst;
      totalTax += totalGstAmt;
      totalInvoiceAmount += invoiceTotal;

      if (isB2B) {
        b2bCount += 1;
        b2bTaxable += taxableAmount;
        b2bTax += totalGstAmt;
      } else {
        b2cCount += 1;
        b2cTaxable += taxableAmount;
        b2cTax += totalGstAmt;
      }

      if (slabs[rateVal]) {
        slabs[rateVal].count += 1;
        slabs[rateVal].taxable += taxableAmount;
        slabs[rateVal].cgst += cgst;
        slabs[rateVal].sgst += sgst;
        slabs[rateVal].igst += igst;
        slabs[rateVal].tax += totalGstAmt;
      } else {
        slabs.other.count += 1;
        slabs.other.taxable += taxableAmount;
        slabs.other.tax += totalGstAmt;
      }

      const prefix = hostel.invoicePrefix || 'INV';
      const stayDate = stay.createdAt ? new Date(stay.createdAt) : new Date();
      const istStayDate = new Date(stayDate.getTime() + (5.5 * 60 * 60 * 1000));
      const dateStr = istStayDate.toISOString().slice(0, 10).replace(/-/g, '');
      const roomStr = stay.room?.roomNumber || 'RM';
      const idStr = stay._id.toString().slice(-4).toUpperCase();
      const invoiceNumber = stay.gstInvoiceNumber || `${prefix}-${dateStr}-${roomStr}-${idStr}`;

      records.push({
        _id: stay._id,
        invoiceNumber,
        invoiceDate: stay.actualCheckOutDate || stay.expectedCheckOutDate || stay.checkInDate || stay.createdAt,
        clientName: companyName || guest.fullName || 'Guest',
        companyName,
        guestName: guest.fullName || 'Guest',
        mobileNumber: guest.mobileNumber || '',
        gstin,
        isB2B,
        isInterState,
        roomNumber: stay.room?.roomNumber || 'N/A',
        roomCategory: stay.room?.roomType || 'Standard',
        gstRate: rateVal,
        gstType: stay.gstType || (taxInclusive ? 'inclusive' : 'exclusive'),
        taxableAmount: Math.round(taxableAmount * 100) / 100,
        cgst: Math.round(cgst * 100) / 100,
        sgst: Math.round(sgst * 100) / 100,
        igst: Math.round(igst * 100) / 100,
        totalTax: Math.round(totalGstAmt * 100) / 100,
        roundOff,
        invoiceTotal,
        paidAmount: stay.paidAmount || 0,
        status: stay.status
      });
    }

    res.status(200).json({
      success: true,
      data: {
        summary: {
          totalInvoices: records.length,
          totalTaxable: Math.round(totalTaxable * 100) / 100,
          totalCgst: Math.round(totalCgst * 100) / 100,
          totalSgst: Math.round(totalSgst * 100) / 100,
          totalIgst: Math.round(totalIgst * 100) / 100,
          totalTax: Math.round(totalTax * 100) / 100,
          totalInvoiceAmount: Math.round(totalInvoiceAmount),
          b2b: {
            count: b2bCount,
            taxable: Math.round(b2bTaxable * 100) / 100,
            tax: Math.round(b2bTax * 100) / 100
          },
          b2c: {
            count: b2cCount,
            taxable: Math.round(b2cTaxable * 100) / 100,
            tax: Math.round(b2cTax * 100) / 100
          },
          slabs: {
            rate5: { ...slabs[5], taxable: Math.round(slabs[5].taxable * 100) / 100, tax: Math.round(slabs[5].tax * 100) / 100 },
            rate12: { ...slabs[12], taxable: Math.round(slabs[12].taxable * 100) / 100, tax: Math.round(slabs[12].tax * 100) / 100 },
            rate18: { ...slabs[18], taxable: Math.round(slabs[18].taxable * 100) / 100, tax: Math.round(slabs[18].tax * 100) / 100 },
            other: { ...slabs.other, taxable: Math.round(slabs.other.taxable * 100) / 100, tax: Math.round(slabs.other.tax * 100) / 100 }
          }
        },
        records
      }
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/reports/restaurant - Comprehensive Restaurant & Food POS Financial Report
exports.getRestaurantReport = async (req, res, next) => {
  try {
    const filter = await getHostelFilter(req.user, req.query.hostel);

    // Verify restaurantPosEnabled for this property
    let isRestaurantEnabled = false;
    if (filter.hostel) {
      const hId = typeof filter.hostel === 'object' && filter.hostel._id ? filter.hostel._id : filter.hostel;
      if (mongoose.isValidObjectId(hId)) {
        const h = await Hostel.findById(hId).select('restaurantPosEnabled name');
        isRestaurantEnabled = Boolean(h?.restaurantPosEnabled);
      } else if (filter.hostel.$in && Array.isArray(filter.hostel.$in)) {
        const count = await Hostel.countDocuments({ _id: { $in: filter.hostel.$in }, restaurantPosEnabled: true });
        isRestaurantEnabled = count > 0;
      }
    } else {
      const anyH = await Hostel.findOne({ restaurantPosEnabled: true }).select('_id');
      isRestaurantEnabled = Boolean(anyH);
    }

    if (req.user?.role !== 'superadmin' && !isRestaurantEnabled) {
      return res.status(200).json({
        success: true,
        enabled: false,
        message: 'Restaurant POS is disabled for this property',
        data: {
          enabled: false,
          summary: { totalSales: 0, totalOrders: 0, cashSales: 0, upiSales: 0, cardSales: 0, roomFolioSales: 0 },
          orders: []
        }
      });
    }

    const { startDate, endDate, paymentMethod, orderType } = req.query;
    const query = { ...filter, paymentStatus: { $in: ['Paid', 'Charged to Room'] } };

    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) {
        const s = /^\d{4}-\d{2}-\d{2}$/.test(String(startDate))
          ? new Date(`${startDate}T00:00:00.000+05:30`)
          : new Date(startDate);
        if (!isNaN(s.getTime())) query.createdAt.$gte = s;
      }
      if (endDate) {
        const e = /^\d{4}-\d{2}-\d{2}$/.test(String(endDate))
          ? new Date(`${endDate}T23:59:59.999+05:30`)
          : new Date(endDate);
        if (!isNaN(e.getTime())) query.createdAt.$lte = e;
      }
      if (Object.keys(query.createdAt).length === 0) delete query.createdAt;
    }

    if (paymentMethod && paymentMethod !== 'all') {
      query.paymentMethod = paymentMethod;
    }
    if (orderType && orderType !== 'all') {
      query.orderType = orderType;
    }

    const orders = await RestaurantOrder.find(query)
      .populate('stay', 'room occupants guest checkInDate')
      .populate('billedBy', 'name role')
      .populate('hostel', 'name gstin')
      .populate('items.menuItem', 'category')
      .sort({ createdAt: -1 });

    let totalSales = 0;
    let cashSales = 0;
    let upiSales = 0;
    let cardSales = 0;
    let roomFolioSales = 0;
    let totalDiscount = 0;
    let totalTax = 0;
    let categorySales = {};

    orders.forEach(o => {
      const amt = Number(o.totalAmount) || 0;
      totalSales += amt;
      totalDiscount += Number(o.discount) || 0;
      totalTax += Number(o.taxAmount) || 0;

      const m = (o.paymentMethod || 'Cash').toLowerCase();
      if (o.paymentStatus === 'Charged to Room' || m === 'room folio') {
        roomFolioSales += amt;
      } else if (m === 'split' && Array.isArray(o.paymentBreakdown) && o.paymentBreakdown.length > 0) {
        o.paymentBreakdown.forEach(sp => {
          const spAmt = Number(sp.amount) || 0;
          const sm = String(sp.method || '').toLowerCase();
          if (sm === 'cash') cashSales += spAmt;
          else if (sm === 'card') cardSales += spAmt;
          else upiSales += spAmt;
        });
      } else if (m === 'cash') {
        cashSales += amt;
      } else if (m === 'upi') {
        upiSales += amt;
      } else if (m === 'card') {
        cardSales += amt;
      }

      (o.items || []).forEach(it => {
        const cat = it.category || it.menuItem?.category || 'General';
        categorySales[cat] = (categorySales[cat] || 0) + (it.total || (it.price * it.quantity));
      });
    });

    res.status(200).json({
      success: true,
      enabled: true,
      data: {
        enabled: true,
        summary: {
          totalOrders: orders.length,
          totalSales: Math.round(totalSales * 100) / 100,
          cashSales: Math.round(cashSales * 100) / 100,
          upiSales: Math.round(upiSales * 100) / 100,
          cardSales: Math.round(cardSales * 100) / 100,
          roomFolioSales: Math.round(roomFolioSales * 100) / 100,
          totalDiscount: Math.round(totalDiscount * 100) / 100,
          totalTax: Math.round(totalTax * 100) / 100,
          categorySales
        },
        orders
      }
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/reports/daily-briefing - Live on-demand executive briefing per authorized property
exports.getDailyBriefing = async (req, res, next) => {
  try {
    const { buildHostelDailyBriefing } = require('../services/dailyBriefingScheduler');
    const filter = await getHostelFilter(req.user, req.query.hostel);
    let hostels = [];
    if (filter.hostel?.$in) {
      hostels = await Hostel.find({ _id: { $in: filter.hostel.$in }, isActive: { $ne: false } }).select('_id name').lean();
    } else if (filter.hostel) {
      hostels = await Hostel.find({ _id: filter.hostel, isActive: { $ne: false } }).select('_id name').lean();
    } else if (req.user.role === 'superadmin') {
      hostels = await Hostel.find({ isActive: { $ne: false } }).select('_id name').limit(50).lean();
    }

    const briefings = await Promise.all(hostels.map((h) => buildHostelDailyBriefing(h)));
    res.status(200).json({
      success: true,
      count: briefings.length,
      data: briefings
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/reports/occupancy - Day-by-day Room Occupancy %, Check-Ins, Check-Outs, ADR & RevPAR
exports.getOccupancyReport = async (req, res, next) => {
  try {
    const filter = await getHostelFilter(req.user, req.query.hostel);

    // Resolve IST day boundaries (default: last 14 days ending today, max 90 days)
    const istNow = new Date(Date.now() + 3600000 * 5.5);
    const todayIstStr = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;

    const parseYmd = (str, fallbackStr) => {
      const clean = String(str || '').trim().slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(clean) ? clean : fallbackStr;
    };

    const endYmd = parseYmd(req.query.endDate, todayIstStr);
    const endDateObj = new Date(`${endYmd}T23:59:59.999+05:30`);
    const defaultStartObj = new Date(new Date(`${endYmd}T00:00:00.000+05:30`).getTime() - 13 * 86400000);
    const defaultStartIst = new Date(defaultStartObj.getTime() + 3600000 * 5.5);
    const defaultStartYmd = `${defaultStartIst.getUTCFullYear()}-${String(defaultStartIst.getUTCMonth() + 1).padStart(2, '0')}-${String(defaultStartIst.getUTCDate()).padStart(2, '0')}`;

    let startYmd = parseYmd(req.query.startDate, defaultStartYmd);
    let startDateObj = new Date(`${startYmd}T00:00:00.000+05:30`);
    if (startDateObj > endDateObj) {
      startYmd = endYmd;
      startDateObj = new Date(`${endYmd}T00:00:00.000+05:30`);
    }

    const endMidnightObj = new Date(`${endYmd}T00:00:00.000+05:30`);
    const rawDays = Math.round((endMidnightObj.getTime() - startDateObj.getTime()) / 86400000) + 1;
    const numDays = Math.min(90, Math.max(1, rawDays));
    if (rawDays > 90) {
      startDateObj = new Date(new Date(`${endYmd}T00:00:00.000+05:30`).getTime() - (numDays - 1) * 86400000);
    }

    const [activeRooms, stays] = await Promise.all([
      Room.find({ ...filter, status: { $ne: 'Inactive' } })
        .select('_id roomNumber roomType hostel')
        .lean(),
      Stay.find({
        ...filter,
        status: { $ne: 'Cancelled' },
        checkInDate: { $lte: endDateObj },
        $or: [
          { actualCheckOutDate: { $gte: startDateObj } },
          { actualCheckOutDate: null, expectedCheckOutDate: { $gte: startDateObj } },
          { status: { $in: ['Active', 'Checkout Due', 'Overdue'] } }
        ]
      })
        .select('room hostel checkInDate expectedCheckOutDate actualCheckOutDate status occupants totalAmount')
        .lean()
    ]);

    const toIstYmd = (ms) => {
      const d = new Date(ms + 3600000 * 5.5);
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    };
    const ymdToDayIndex = (ymd) => {
      const [yy, mm, dd] = String(ymd).split('-').map(Number);
      return Math.floor(Date.UTC(yy, mm - 1, dd) / 86400000);
    };
    const todayIdx = ymdToDayIndex(todayIstStr);

    const totalRooms = activeRooms.length;
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    // Precompute per-stay IST day boundaries so:
    // 1. Multi-night stays belong to [checkInDay .. checkOutDay - 1] (checkout morning is NEVER double-counted)
    // 2. Same-day 3h/12h stays belong to checkInDay (1 room-day)
    // 3. Overdue in-house stays remain physically Occupied through today without multiplying billed revenue across every overdue day
    const parsedStays = [];
    for (const st of stays) {
      const ciMs = st.checkInDate ? new Date(st.checkInDate).getTime() : 0;
      if (!ciMs) continue;

      const isOpenStay = ['Active', 'Checkout Due', 'Overdue'].includes(st.status);
      const rawOutMs = st.actualCheckOutDate
        ? new Date(st.actualCheckOutDate).getTime()
        : (st.expectedCheckOutDate ? new Date(st.expectedCheckOutDate).getTime() : ciMs + 86400000);

      const ciYmd = toIstYmd(ciMs);
      const rawOutYmd = toIstYmd(Math.max(rawOutMs, ciMs));
      const ciIdx = ymdToDayIndex(ciYmd);
      const rawOutIdx = ymdToDayIndex(rawOutYmd);

      const billedStartIdx = ciIdx;
      const billedEndIdx = rawOutIdx > ciIdx ? rawOutIdx - 1 : ciIdx;
      const billedNights = Math.max(1, billedEndIdx - billedStartIdx + 1);
      const nightlyRate = (Number(st.totalAmount) || 0) / billedNights;

      const occStartIdx = ciIdx;
      const occEndIdx = isOpenStay ? Math.max(billedEndIdx, todayIdx) : billedEndIdx;

      parsedStays.push({
        st,
        ciMs,
        rawOutMs,
        isOpenStay,
        billedStartIdx,
        billedEndIdx,
        nightlyRate,
        occStartIdx,
        occEndIdx
      });
    }

    const days = [];
    let totalRoomNightsSold = 0;
    let totalEstimatedRevenue = 0;
    let peakDay = null;

    // Build chronological array, then reverse to show newest day first
    const baseMidnightMs = new Date(`${endYmd}T00:00:00.000+05:30`).getTime() - (numDays - 1) * 86400000;

    for (let i = 0; i < numDays; i++) {
      const dayStartMs = baseMidnightMs + i * 86400000;
      const dayEndMs = dayStartMs + 86400000 - 1;
      const istMid = new Date(dayStartMs + 3600000 * 5.5);
      const y = istMid.getUTCFullYear();
      const m = istMid.getUTCMonth();
      const d = istMid.getUTCDate();
      const dateYmd = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayIdx = ymdToDayIndex(dateYmd);
      const displayDate = `${String(d).padStart(2, '0')} ${monthNames[m]} ${y}`;
      const dayOfWeek = dayNames[istMid.getUTCDay()];

      const occupiedRoomIds = new Set();
      let checkIns = 0;
      let checkOuts = 0;
      let guestsCount = 0;
      let estimatedRoomRevenue = 0;

      for (const ps of parsedStays) {
        if (ps.ciMs >= dayStartMs && ps.ciMs <= dayEndMs) {
          checkIns += 1;
        }
        if (!ps.isOpenStay && ps.rawOutMs >= dayStartMs && ps.rawOutMs <= dayEndMs) {
          checkOuts += 1;
        }

        if (dayIdx >= ps.occStartIdx && dayIdx <= ps.occEndIdx) {
          if (ps.st.room) occupiedRoomIds.add(String(ps.st.room));
          guestsCount += Math.max(1, Number(ps.st.occupants) || 1);
        }

        if (dayIdx >= ps.billedStartIdx && dayIdx <= ps.billedEndIdx) {
          estimatedRoomRevenue += ps.nightlyRate;
        }
      }

      const occupiedRooms = Math.min(totalRooms, occupiedRoomIds.size);
      const vacantRooms = Math.max(0, totalRooms - occupiedRooms);
      const occupancyPct = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;
      const roundedRev = Math.round(estimatedRoomRevenue);
      const adr = occupiedRooms > 0 ? Math.round(roundedRev / occupiedRooms) : 0;
      const revpar = totalRooms > 0 ? Math.round(roundedRev / totalRooms) : 0;

      totalRoomNightsSold += occupiedRooms;
      totalEstimatedRevenue += roundedRev;

      const dayRow = {
        date: dateYmd,
        displayDate,
        dayOfWeek,
        totalRooms,
        occupiedRooms,
        vacantRooms,
        occupancyPct,
        checkIns,
        checkOuts,
        guestsCount,
        estimatedRoomRevenue: roundedRev,
        adr,
        revpar
      };

      if (!peakDay || dayRow.occupancyPct >= peakDay.occupancyPct) {
        peakDay = dayRow;
      }

      days.push(dayRow);
    }

    days.reverse();
    const totalRoomNightsAvailable = totalRooms * numDays;
    const avgOccupancyPct = totalRoomNightsAvailable > 0
      ? Math.round((totalRoomNightsSold / totalRoomNightsAvailable) * 100)
      : 0;
    const avgAdr = totalRoomNightsSold > 0 ? Math.round(totalEstimatedRevenue / totalRoomNightsSold) : 0;
    const avgRevpar = totalRoomNightsAvailable > 0 ? Math.round(totalEstimatedRevenue / totalRoomNightsAvailable) : 0;

    res.status(200).json({
      success: true,
      data: {
        summary: {
          totalRooms,
          daysCount: numDays,
          totalRoomNightsSold,
          totalRoomNightsAvailable,
          avgOccupancyPct,
          peakDay,
          totalEstimatedRevenue,
          avgAdr,
          avgRevpar
        },
        days
      }
    });
  } catch (err) {
    next(err);
  }
};
