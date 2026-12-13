const MenuItem = require('../models/MenuItem');
const RestaurantOrder = require('../models/RestaurantOrder');
const Stay = require('../models/Stay');
const Hostel = require('../models/Hostel');
const DailyRegister = require('../models/DailyRegister');
const { assertHostelAccess, userCanAccessHostel } = require('../utils/hostelAccess');
const { emitHotelEvent } = require('../services/realtimeHub');
const mongoose = require('mongoose');
const net = require('net');

// Helper to get today's date string YYYY-MM-DD in IST cleanly regardless of TZ env
function getTodayIST() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

// Initial standard menu items with numeric fast-search item codes
const DEFAULT_MENU_SEEDS = [
  { itemCode: '101', name: 'Special Masala Chai', category: 'Tea & Beverages', price: 20, isVeg: true },
  { itemCode: '102', name: 'Hot Filter Coffee', category: 'Tea & Beverages', price: 30, isVeg: true },
  { itemCode: '103', name: 'Cold Drink / Soft Drink (Can)', category: 'Tea & Beverages', price: 40, isVeg: true },
  { itemCode: '104', name: 'Mineral Water Bottle (1L)', category: 'Tea & Beverages', price: 20, isVeg: true },
  { itemCode: '201', name: 'Aloo Pyaz Paratha with Curd & Pickle', category: 'Breakfast', price: 70, isVeg: true },
  { itemCode: '202', name: 'Paneer Paratha with Butter', category: 'Breakfast', price: 90, isVeg: true },
  { itemCode: '203', name: 'Indori Poha with Sev', category: 'Breakfast', price: 40, isVeg: true },
  { itemCode: '204', name: 'Veg Grilled Cheese Sandwich', category: 'Breakfast', price: 80, isVeg: true },
  { itemCode: '301', name: 'Maggi Noodles (Double Masala)', category: 'Snacks & Starters', price: 50, isVeg: true },
  { itemCode: '302', name: 'Crispy Veg Pakoda Platter', category: 'Snacks & Starters', price: 80, isVeg: true },
  { itemCode: '303', name: 'French Fries (Salted)', category: 'Snacks & Starters', price: 70, isVeg: true },
  { itemCode: '401', name: 'Special Deluxe Veg Thali', category: 'Main Course', price: 160, isVeg: true },
  { itemCode: '402', name: 'Paneer Butter Masala', category: 'Main Course', price: 180, isVeg: true },
  { itemCode: '403', name: 'Dal Tadka / Dal Fry', category: 'Main Course', price: 120, isVeg: true },
  { itemCode: '501', name: 'Jeera Rice', category: 'Breads & Rice', price: 90, isVeg: true },
  { itemCode: '502', name: 'Butter Tawa Roti (2 Pcs)', category: 'Breads & Rice', price: 30, isVeg: true },
  { itemCode: '601', name: 'Veg Hakka Noodles', category: 'Chinese', price: 110, isVeg: true },
  { itemCode: '701', name: 'Gulab Jamun (2 Pcs)', category: 'Desserts', price: 40, isVeg: true }
];

// Helper to resolve clean hostel ID (never falls back to random hostel for non-superadmin)
async function resolveHostelId(inputHostel, reqUser) {
  if (inputHostel && mongoose.Types.ObjectId.isValid(inputHostel)) return inputHostel.toString();
  if (typeof inputHostel === 'object' && inputHostel?._id) return inputHostel._id.toString();

  if (reqUser?.assignedHostel) {
    const h = reqUser.assignedHostel;
    return typeof h === 'object' ? h._id.toString() : h.toString();
  }
  if (reqUser?.role === 'admin') {
    const owned = await Hostel.findOne({ owner: reqUser.id }).select('_id');
    if (owned) return owned._id.toString();
  }
  if (reqUser?.role === 'superadmin') {
    const anyH = await Hostel.findOne().select('_id');
    return anyH ? anyH._id.toString() : null;
  }
  return null;
}

// Helper to verify if Super Admin has enabled Restaurant & Food POS for this hostel
async function checkHostelRestaurantPermission(targetHostelId, reqUser) {
  if (reqUser?.role === 'superadmin') return true;
  const h = await Hostel.findById(targetHostelId).select('restaurantPosEnabled').lean();
  return !!(h && h.restaurantPosEnabled);
}

// Shared guard: check ownership + (optional) active subscription + POS module toggle in parallel
async function authorizeRestaurantAccess(targetHostelId, reqUser, requireActive = false) {
  const [, allowed] = await Promise.all([
    assertHostelAccess(reqUser, targetHostelId, requireActive),
    checkHostelRestaurantPermission(targetHostelId, reqUser)
  ]);
  if (!allowed) {
    const err = new Error('Restaurant & POS module is disabled for this property. Only Super Admin can activate it.');
    err.statusCode = 403;
    throw err;
  }
}

// Helper to convert any Date to YYYY-MM-DD in IST
function toISTDateStr(d) {
  const dt = new Date(d || Date.now());
  const utc = dt.getTime() + (dt.getTimezoneOffset() * 60000);
  return new Date(utc + (3600000 * 5.5)).toISOString().split('T')[0];
}

// @desc    Get all menu items (starts clean — never auto-seeds unwanted default items)
// @route   GET /api/restaurant/menu
// @access  Private
exports.getMenuItems = async (req, res, next) => {
  try {
    const hostelId = await resolveHostelId(req.query.hostel, req.user);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Property ID is required' });
    }

    await authorizeRestaurantAccess(hostelId, req.user, false);

    const items = await MenuItem.find({ hostel: hostelId })
      .sort({ category: 1, sortOrder: 1, name: 1 })
      .lean();

    res.status(200).json({
      success: true,
      count: items.length,
      data: items
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Create menu item
// @route   POST /api/restaurant/menu
// @access  Private
exports.createMenuItem = async (req, res, next) => {
  try {
    const { hostel, name, category, price, isVeg, description, isAvailable } = req.body;
    const hostelId = await resolveHostelId(hostel, req.user);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Property ID is required' });
    }

    const isAllowed = await checkHostelRestaurantPermission(hostelId, req.user);
    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Restaurant & POS module is disabled for this property. Only Super Admin can activate it.'
      });
    }

    await assertHostelAccess(req.user, hostelId, true);

    if (!name || name.trim() === '') {
      return res.status(400).json({ success: false, message: 'Item name is required' });
    }

    let code = (req.body.itemCode || '').trim().toUpperCase();
    if (!code) {
      const count = await MenuItem.countDocuments({ hostel: hostelId });
      code = String(100 + count + 1);
    }

    const item = await MenuItem.create({
      hostel: hostelId,
      name: name.trim(),
      itemCode: code,
      category: (category || 'Main Course').trim(),
      price: Math.max(0, Number(price) || 0),
      isVeg: isVeg !== undefined ? Boolean(isVeg) : true,
      isAvailable: isAvailable !== undefined ? Boolean(isAvailable) : true,
      description: (description || '').trim(),
      createdBy: req.user.id
    });

    res.status(201).json({ success: true, data: item });
  } catch (err) {
    next(err);
  }
};

// @desc    Bulk create menu items from CSV/JSON
// @route   POST /api/restaurant/menu/bulk
// @access  Private
exports.bulkCreateMenuItems = async (req, res, next) => {
  try {
    const hostelId = await resolveHostelId(req.body.hostel || req.query.hostel, req.user);
    await authorizeRestaurantAccess(hostelId, req.user, true);

    const items = Array.isArray(req.body.items) ? req.body.items : [];
    if (items.length === 0) {
      return res.status(400).json({ success: false, message: 'No menu items provided' });
    }

    const docs = items
      .filter((it) => it && it.name && String(it.name).trim() && Number(it.price) >= 0)
      .map((it, idx) => ({
        hostel: hostelId,
        name: String(it.name).trim(),
        itemCode: it.itemCode ? String(it.itemCode).trim() : String(Date.now() + idx).slice(-4),
        category: (it.category ? String(it.category).trim() : 'Main Course') || 'Main Course',
        price: Math.max(0, Number(it.price) || 0),
        isVeg: it.isVeg !== undefined ? (typeof it.isVeg === 'string' ? !['false', '0', 'no', 'non-veg', 'nonveg'].includes(it.isVeg.trim().toLowerCase()) : Boolean(it.isVeg)) : true,
        isAvailable: it.isAvailable !== undefined ? (typeof it.isAvailable === 'string' ? !['false', '0', 'no'].includes(it.isAvailable.trim().toLowerCase()) : Boolean(it.isAvailable)) : true,
        description: (it.description ? String(it.description).trim() : ''),
        createdBy: req.user.id
      }));

    if (docs.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid menu items found' });
    }

    const created = await MenuItem.insertMany(docs, { ordered: false });
    res.status(201).json({
      success: true,
      count: created.length,
      message: `${created.length} menu items uploaded successfully`,
      data: created
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Update menu item
// @route   PUT /api/restaurant/menu/:id
// @access  Private
exports.updateMenuItem = async (req, res, next) => {
  try {
    const item = await MenuItem.findById(req.params.id);
    if (!item) {
      return res.status(404).json({ success: false, message: 'Menu item not found' });
    }

    await authorizeRestaurantAccess(item.hostel, req.user, true);

    const { name, itemCode, category, price, isVeg, isAvailable, description, sortOrder } = req.body;
    if (name !== undefined) item.name = name.trim();
    if (itemCode !== undefined) item.itemCode = itemCode.trim().toUpperCase();
    if (category !== undefined) item.category = category.trim();
    if (price !== undefined) item.price = Math.max(0, Number(price) || 0);
    if (isVeg !== undefined) item.isVeg = Boolean(isVeg);
    if (isAvailable !== undefined) item.isAvailable = Boolean(isAvailable);
    if (description !== undefined) item.description = description.trim();
    if (sortOrder !== undefined) item.sortOrder = Number(sortOrder) || 0;

    await item.save();

    res.status(200).json({ success: true, data: item });
  } catch (err) {
    next(err);
  }
};

// @desc    Delete menu item
// @route   DELETE /api/restaurant/menu/:id
// @access  Private
exports.deleteMenuItem = async (req, res, next) => {
  try {
    const item = await MenuItem.findById(req.params.id);
    if (!item) {
      return res.status(404).json({ success: false, message: 'Menu item not found' });
    }

    await authorizeRestaurantAccess(item.hostel, req.user, true);
    await item.deleteOne();

    res.status(200).json({ success: true, message: 'Item deleted successfully' });
  } catch (err) {
    next(err);
  }
};

// @desc    Clear all menu items for a hostel in 1 click
// @route   DELETE /api/restaurant/menu/clear-all
// @access  Private
exports.clearAllMenuItems = async (req, res, next) => {
  try {
    const hostelId = await resolveHostelId(req.query.hostel || req.body?.hostel, req.user);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Property ID is required' });
    }

    await authorizeRestaurantAccess(hostelId, req.user, true);
    const result = await MenuItem.deleteMany({ hostel: hostelId });

    res.status(200).json({
      success: true,
      deletedCount: result.deletedCount || 0,
      message: `${result.deletedCount || 0} menu items cleared successfully`
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Get Restaurant Orders / History
// @route   GET /api/restaurant/orders
// @access  Private
exports.getOrders = async (req, res, next) => {
  try {
    const hostelId = await resolveHostelId(req.query.hostel, req.user);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Property ID is required' });
    }

    await authorizeRestaurantAccess(hostelId, req.user, false);

    const filter = { hostel: hostelId };

    if (req.query.date) {
      const dayStart = new Date(`${req.query.date}T00:00:00.000+05:30`);
      const dayEnd = new Date(`${req.query.date}T23:59:59.999+05:30`);
      filter.createdAt = { $gte: dayStart, $lte: dayEnd };
    }

    if (req.query.paymentStatus && req.query.paymentStatus !== 'all') {
      filter.paymentStatus = req.query.paymentStatus;
    }

    const orders = await RestaurantOrder.find(filter)
      .populate('stay', 'room occupants guest checkInDate')
      .populate('billedBy', 'name role')
      .sort({ createdAt: -1 })
      .limit(300)
      .lean();

    res.status(200).json({
      success: true,
      count: orders.length,
      data: orders
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Create Fast POS Order & Bill
// @route   POST /api/restaurant/orders
// @access  Private
exports.createOrder = async (req, res, next) => {
  try {
    const {
      hostel,
      orderType,
      tableOrRoom,
      stayId,
      guestName,
      guestPhone,
      items,
      subtotal,
      discount,
      taxPercent,
      taxAmount,
      totalAmount,
      paymentStatus,
      paymentMethod,
      notes
    } = req.body;

    const hostelId = await resolveHostelId(hostel, req.user);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Property ID is required' });
    }

    await authorizeRestaurantAccess(hostelId, req.user, true);

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one item is required in the order' });
    }

    // Validate linked Stay belongs to THIS hostel & is open before charging or associating
    let validStayDoc = null;
    if (stayId && mongoose.Types.ObjectId.isValid(stayId)) {
      validStayDoc = await Stay.findOne({ _id: stayId, hostel: hostelId });
      if (!validStayDoc) {
        return res.status(404).json({ success: false, message: 'Target stay not found in this property' });
      }
      if (['Checked Out', 'Cancelled'].includes(validStayDoc.status)) {
        return res.status(400).json({ success: false, message: `Cannot link food order to a ${validStayDoc.status} stay` });
      }
    }

    const normalizedItems = items.map(i => {
      const price = Math.max(0, Number(i.price) || 0);
      const quantity = Math.max(1, Number(i.quantity) || 1);
      return {
        menuItem: i.menuItem && mongoose.Types.ObjectId.isValid(i.menuItem) ? i.menuItem : null,
        name: i.name,
        price,
        quantity,
        total: Math.round(price * quantity * 100) / 100,
        notes: (i.notes || '').trim()
      };
    });

    const computedSubtotal = normalizedItems.reduce((sum, it) => sum + it.total, 0);
    const cleanDiscount = Math.min(computedSubtotal, Math.max(0, Number(discount) || 0));
    const cleanTaxPercent = Math.max(0, Number(taxPercent) || 0);
    const taxableAmt = Math.max(0, computedSubtotal - cleanDiscount);
    const rawTax = cleanTaxPercent > 0
      ? Math.round((taxableAmt * (cleanTaxPercent / 100)) * 100) / 100
      : Math.max(0, Number(taxAmount) || 0);
    const finalTotal = Math.round(taxableAmt + rawTax);
    const pStatus = paymentStatus || (paymentMethod === 'Room Folio' ? 'Charged to Room' : 'Paid');
    const pMethod = paymentMethod || 'Cash';

    // Validate & normalize Split/Mixed payment breakdown (e.g. Cash ₹500 + UPI ₹350)
    let normalizedBreakdown = [];
    if (pMethod === 'Split' && pStatus === 'Paid') {
      const rawList = Array.isArray(req.body.paymentBreakdown) ? req.body.paymentBreakdown : [];
      normalizedBreakdown = rawList
        .map((entry) => ({
          method: ['Cash', 'UPI', 'Card'].includes(entry?.method) ? entry.method : null,
          amount: Math.round(Math.max(0, Number(entry?.amount) || 0) * 100) / 100
        }))
        .filter((entry) => entry.method && entry.amount > 0);
      const splitSum = Math.round(normalizedBreakdown.reduce((s, e) => s + e.amount, 0) * 100) / 100;
      if (normalizedBreakdown.length === 0 || Math.abs(splitSum - finalTotal) > 1) {
        return res.status(400).json({
          success: false,
          message: `Split payment total (₹${splitSum}) must equal bill total (₹${finalTotal})`
        });
      }
    }

    if (pStatus === 'Charged to Room' && !validStayDoc) {
      return res.status(400).json({ success: false, message: 'Valid active room stay is required for Room Folio charge' });
    }

    // Corporate B2B & Tax Calculations
    const isB2B = Boolean(req.body.isB2B);
    const companyName = (req.body.companyName || '').trim();
    const gstin = (req.body.gstin || '').trim().toUpperCase();
    const billingAddress = (req.body.billingAddress || '').trim();
    const hsnSacCode = (req.body.hsnSacCode || '996331').trim();

    let cgst = Math.max(0, Number(req.body.cgst) || 0);
    let sgst = Math.max(0, Number(req.body.sgst) || 0);
    let igst = Math.max(0, Number(req.body.igst) || 0);

    if (rawTax > 0 && cgst === 0 && sgst === 0 && igst === 0) {
      const hotelDoc = await Hostel.findById(hostelId).select('gstin');
      const hotelState = (hotelDoc?.gstin || '').trim().slice(0, 2);
      const guestState = gstin.slice(0, 2);
      if (hotelState && guestState && hotelState !== guestState) {
        igst = rawTax;
      } else {
        cgst = Math.round((rawTax / 2) * 100) / 100;
        sgst = Math.round((rawTax - cgst) * 100) / 100;
      }
    }

    // 1. Create the Restaurant Order
    const order = await RestaurantOrder.create({
      hostel: hostelId,
      orderType: orderType || 'Room Service',
      tableOrRoom: (tableOrRoom || '').trim(),
      stay: validStayDoc ? validStayDoc._id : null,
      guestName: (guestName || (companyName ? companyName : 'Walk-in Guest')).trim(),
      guestPhone: (guestPhone || '').trim(),
      items: normalizedItems,
      subtotal: computedSubtotal,
      discount: cleanDiscount,
      taxPercent: cleanTaxPercent,
      taxAmount: rawTax,
      cgst,
      sgst,
      igst,
      isB2B,
      companyName,
      gstin,
      billingAddress,
      hsnSacCode,
      totalAmount: finalTotal,
      paymentStatus: pStatus,
      paymentMethod: pMethod,
      paymentBreakdown: normalizedBreakdown,
      kotPrinted: pStatus === 'Pending',
      kotPrintedAt: pStatus === 'Pending' ? new Date() : undefined,
      notes: (notes || '').trim(),
      billedBy: req.user.id
    });

    // 2. If directly settled and charged to in-house room folio (NOT pending KOT), link into stay.charges & increase totalAmount
    if (pStatus === 'Charged to Room' && validStayDoc) {
      const alreadyCharged = validStayDoc.charges.some(c => c.description?.includes(order.orderNumber));
      if (!alreadyCharged) {
        const itemSummary = normalizedItems.map(i => `${i.name} x${i.quantity}`).join(', ');
        validStayDoc.charges.push({
          description: `Restaurant (${order.orderNumber}): ${itemSummary}`,
          category: 'Food',
          quantity: 1,
          amount: finalTotal,
          date: new Date(),
          addedBy: req.user.id
        });
        validStayDoc.additionalCharges = Math.round(((Number(validStayDoc.additionalCharges) || 0) + finalTotal) * 100) / 100;
        validStayDoc.totalAmount = Math.round(((Number(validStayDoc.totalAmount) || 0) + finalTotal) * 100) / 100;
        await validStayDoc.save();
      }
    }

    // 3. Record Cash portion (Full Cash OR Split Cash portion) directly into today's Daily Register under Food Cash
    const cashPortionCreate =
      pStatus === 'Paid'
        ? (pMethod === 'Cash'
            ? finalTotal
            : (pMethod === 'Split'
                ? normalizedBreakdown.filter(e => e.method === 'Cash').reduce((s, e) => s + e.amount, 0)
                : 0))
        : 0;
    if (cashPortionCreate > 0) {
      try {
        const istToday = getTodayIST();
        let reg = await DailyRegister.findOne({ hostel: hostelId, date: istToday });
        if (reg) {
          const alreadyLogged = reg.entries.some(e => e.bid === order.orderNumber);
          if (!alreadyLogged) {
            const nextSrNo = reg.entries.length > 0
              ? Math.max(...reg.entries.map(e => e.srNo || 0)) + 1
              : 1;

            reg.entries.push({
              srNo: nextSrNo,
              roomNo: (tableOrRoom || 'CAFE').trim(),
              bid: order.orderNumber,
              guestName: `${(guestName || 'Walk-in Guest').trim()} (Food)`,
              cashAmount: 0,
              cardAmount: 0,
              onlineAmount: 0,
              foodCashAmount: cashPortionCreate, // Exact Cash drawer portion!
              expenseTitle: '',
              expenseAmount: 0,
              paymentMode: pMethod === 'Split' ? 'Split (Cash)' : 'Cash',
              notes: `POS Bill${pMethod === 'Split' ? ' (Split Cash)' : ''}: ${items.map(i => `${i.name} x${i.quantity}`).slice(0, 3).join(', ')}`,
              source: 'restaurant_pos'
            });
            reg.lastUpdatedBy = req.user.id;
            await reg.save();
          }
        }
      } catch (regErr) {
        console.warn('[RestaurantOrder] DailyRegister Food Cash sync warning:', regErr.message);
      }
    }

    emitHotelEvent({ hostelId: hostelId || order.hostel, type: 'pos', notificationCreated: false });

    res.status(201).json({
      success: true,
      message: 'Bill created successfully',
      data: order
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Settle an open / pending restaurant order
// @route   PUT /api/restaurant/orders/:id/settle
// @access  Private
exports.settleOrder = async (req, res, next) => {
  try {
    const order = await RestaurantOrder.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    await authorizeRestaurantAccess(order.hostel, req.user, true);

    if (order.paymentStatus === 'Cancelled') {
      return res.status(400).json({ success: false, message: 'Cannot settle a cancelled order' });
    }

    const {
      paymentMethod,
      discount,
      taxPercent,
      stayId,
      guestName,
      guestPhone,
      isB2B,
      companyName,
      gstin,
      billingAddress
    } = req.body;

    const pMethod = paymentMethod || order.paymentMethod || 'Cash';
    const pStatus = pMethod === 'Room Folio' ? 'Charged to Room' : 'Paid';

    // Validate new target stay belongs to the same hostel if provided
    let targetStayId = order.stay;
    let targetStayDoc = null;
    if (stayId && mongoose.Types.ObjectId.isValid(stayId)) {
      targetStayDoc = await Stay.findOne({ _id: stayId, hostel: order.hostel });
      if (!targetStayDoc) {
        return res.status(404).json({ success: false, message: 'Target stay not found in this property' });
      }
      if (['Checked Out', 'Cancelled'].includes(targetStayDoc.status)) {
        return res.status(400).json({ success: false, message: `Cannot charge to a ${targetStayDoc.status} stay` });
      }
      targetStayId = targetStayDoc._id;
    } else if (pStatus === 'Charged to Room' && targetStayId) {
      targetStayDoc = await Stay.findOne({ _id: targetStayId, hostel: order.hostel });
      if (!targetStayDoc || ['Checked Out', 'Cancelled'].includes(targetStayDoc.status)) {
        return res.status(400).json({ success: false, message: 'Active room stay required for Room Folio settlement' });
      }
    }
    if (pStatus === 'Charged to Room' && !targetStayDoc) {
      return res.status(400).json({ success: false, message: 'Valid active room stay is required for Room Folio charge' });
    }

    const prevStatus = order.paymentStatus;
    const prevMethod = order.paymentMethod;
    const prevStay = order.stay;
    const prevTotalAmount = Number(order.totalAmount) || 0;

    if (discount !== undefined) order.discount = Math.min(order.subtotal || 0, Math.max(0, Number(discount) || 0));
    if (taxPercent !== undefined) order.taxPercent = Math.max(0, Number(taxPercent) || 0);

    const taxableAmount = Math.max(0, (order.subtotal || 0) - (order.discount || 0));
    const rawTax = order.taxPercent > 0 ? Math.round((taxableAmount * (order.taxPercent / 100)) * 100) / 100 : 0;
    order.taxAmount = rawTax;
    order.totalAmount = Math.round(taxableAmount + rawTax);

    const effectiveGstin = (gstin || order.gstin || '').trim().toUpperCase();
    if (rawTax > 0) {
      const hotelDoc = await Hostel.findById(order.hostel).select('gstin');
      const hotelState = (hotelDoc?.gstin || '').trim().slice(0, 2);
      const guestState = effectiveGstin.slice(0, 2);
      if (hotelState && guestState && hotelState !== guestState) {
        order.igst = rawTax;
        order.cgst = 0;
        order.sgst = 0;
      } else {
        order.cgst = Math.round((rawTax / 2) * 100) / 100;
        order.sgst = Math.round((rawTax - order.cgst) * 100) / 100;
        order.igst = 0;
      }
    } else {
      order.cgst = 0;
      order.sgst = 0;
      order.igst = 0;
    }

    let settleBreakdown = [];
    if (pMethod === 'Split' && pStatus === 'Paid') {
      const rawList = Array.isArray(req.body.paymentBreakdown) ? req.body.paymentBreakdown : [];
      settleBreakdown = rawList
        .map((entry) => ({
          method: ['Cash', 'UPI', 'Card'].includes(entry?.method) ? entry.method : null,
          amount: Math.round(Math.max(0, Number(entry?.amount) || 0) * 100) / 100
        }))
        .filter((entry) => entry.method && entry.amount > 0);
      const splitSum = Math.round(settleBreakdown.reduce((s, e) => s + e.amount, 0) * 100) / 100;
      if (settleBreakdown.length === 0 || Math.abs(splitSum - order.totalAmount) > 1) {
        return res.status(400).json({
          success: false,
          message: `Split payment total (₹${splitSum}) must equal bill total (₹${order.totalAmount})`
        });
      }
    }

    order.paymentMethod = pMethod;
    order.paymentStatus = pStatus;
    order.paymentBreakdown = settleBreakdown;
    order.stay = targetStayId || null;

    if (guestName) order.guestName = guestName.trim();
    if (guestPhone) order.guestPhone = guestPhone.trim();
    if (isB2B !== undefined) order.isB2B = Boolean(isB2B);
    if (companyName) order.companyName = companyName.trim();
    if (gstin) order.gstin = gstin.trim().toUpperCase();
    if (billingAddress) order.billingAddress = billingAddress.trim();

    await order.save();

    // Remove previous folio charge if previously charged to a room stay (handles mode change, stay change, or updated amount)
    if (prevStatus === 'Charged to Room' && prevStay) {
      const oldStayDoc = await Stay.findOne({ _id: prevStay, hostel: order.hostel });
      if (oldStayDoc && oldStayDoc.status === 'Checked Out' && (pStatus === 'Paid' || String(targetStayDoc?._id || '') !== String(oldStayDoc._id))) {
        return res.status(400).json({
          success: false,
          message: 'Order was already billed to a Checked-Out room folio. Settle via room checkout instead of re-billing.'
        });
      }
      if (oldStayDoc && oldStayDoc.status !== 'Checked Out') {
        const matched = oldStayDoc.charges.filter(c => c.description?.includes(order.orderNumber));
        if (matched.length > 0) {
          const removedAmt = matched.reduce((s, c) => s + (Number(c.amount) || 0), 0);
          oldStayDoc.charges = oldStayDoc.charges.filter(c => !c.description?.includes(order.orderNumber));
          oldStayDoc.additionalCharges = Math.max(0, Math.round(((Number(oldStayDoc.additionalCharges) || 0) - removedAmt) * 100) / 100);
          oldStayDoc.totalAmount = Math.max(0, Math.round(((Number(oldStayDoc.totalAmount) || 0) - removedAmt) * 100) / 100);
          await oldStayDoc.save();
          if (targetStayDoc && String(targetStayDoc._id) === String(oldStayDoc._id)) {
            targetStayDoc = oldStayDoc;
          }
        }
      }
    }

    // Link updated charge into Room Folio if charged to room
    if ((pStatus === 'Charged to Room' || pMethod === 'Room Folio') && targetStayDoc) {
      const alreadyCharged = targetStayDoc.charges.some(c => c.description?.includes(order.orderNumber));
      if (!alreadyCharged) {
        const itemSummary = order.items.map(i => `${i.name} x${i.quantity}`).join(', ');
        targetStayDoc.charges.push({
          description: `Restaurant (${order.orderNumber}): ${itemSummary}`,
          category: 'Food',
          quantity: 1,
          amount: order.totalAmount,
          date: new Date(),
          addedBy: req.user.id
        });
        targetStayDoc.additionalCharges = Math.round(((Number(targetStayDoc.additionalCharges) || 0) + order.totalAmount) * 100) / 100;
        targetStayDoc.totalAmount = Math.round(((Number(targetStayDoc.totalAmount) || 0) + order.totalAmount) * 100) / 100;
        await targetStayDoc.save();
      }
    }

    // Sync to DailyRegister Food Cash (Full Cash OR Split Cash portion; clean up stale Cash entry across creation & today IST if mode changed)
    try {
      const istToday = getTodayIST();
      const orderDateIST = toISTDateStr(order.createdAt);
      const regDates = Array.from(new Set([istToday, orderDateIST]));
      const cashPortionSettle =
        pStatus === 'Paid'
          ? (pMethod === 'Cash'
              ? order.totalAmount
              : (pMethod === 'Split'
                  ? (order.paymentBreakdown || []).filter(e => e.method === 'Cash').reduce((s, e) => s + (Number(e.amount) || 0), 0)
                  : 0))
          : 0;

      for (const rDate of regDates) {
        const reg = await DailyRegister.findOne({ hostel: order.hostel, date: rDate });
        if (!reg) continue;
        const existingIdx = reg.entries.findIndex(e => e.bid === order.orderNumber && e.source === 'restaurant_pos');
        if (cashPortionSettle > 0 && rDate === istToday) {
          if (existingIdx !== -1) {
            reg.entries[existingIdx].foodCashAmount = cashPortionSettle;
            reg.entries[existingIdx].roomNo = (order.tableOrRoom || 'CAFE').trim();
            reg.entries[existingIdx].guestName = `${(order.guestName || 'Walk-in Guest').trim()} (Food)`;
            reg.entries[existingIdx].paymentMode = pMethod === 'Split' ? 'Split (Cash)' : 'Cash';
            reg.lastUpdatedBy = req.user.id;
            await reg.save();
          } else {
            const nextSrNo = reg.entries.length > 0
              ? Math.max(...reg.entries.map(e => e.srNo || 0)) + 1
              : 1;

            reg.entries.push({
              srNo: nextSrNo,
              roomNo: (order.tableOrRoom || 'CAFE').trim(),
              bid: order.orderNumber,
              guestName: `${(order.guestName || 'Walk-in Guest').trim()} (Food)`,
              cashAmount: 0,
              cardAmount: 0,
              onlineAmount: 0,
              foodCashAmount: cashPortionSettle,
              expenseTitle: '',
              expenseAmount: 0,
              paymentMode: pMethod === 'Split' ? 'Split (Cash)' : 'Cash',
              notes: `POS Bill${pMethod === 'Split' ? ' (Split Cash)' : ''}: ${order.items.map(i => `${i.name} x${i.quantity}`).slice(0, 3).join(', ')}`,
              source: 'restaurant_pos'
            });
            reg.lastUpdatedBy = req.user.id;
            await reg.save();
          }
        } else if (existingIdx !== -1) {
          reg.entries.splice(existingIdx, 1);
          reg.lastUpdatedBy = req.user.id;
          await reg.save();
        }
      }
    } catch (regErr) {
      console.warn('[RestaurantOrder] DailyRegister Food Cash sync warning:', regErr.message);
    }

    res.status(200).json({
      success: true,
      message: 'Order settled successfully',
      data: order
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Add additional items to an open order (Incremental KOT) or sync items
// @route   PUT /api/restaurant/orders/:id/items
// @access  Private
exports.addItemsToOrder = async (req, res, next) => {
  try {
    const order = await RestaurantOrder.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (order.paymentStatus !== 'Pending') {
      return res.status(400).json({ success: false, message: 'Cannot add items to an already settled or cancelled order' });
    }

    await authorizeRestaurantAccess(order.hostel, req.user, true);

    const { items, replaceItems, tableOrRoom, orderType, stayId, guestName, guestPhone, notes } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one item is required' });
    }

    if (stayId) {
      if (!mongoose.Types.ObjectId.isValid(stayId)) {
        return res.status(400).json({ success: false, message: 'Invalid Stay ID' });
      }
      const validStay = await Stay.findOne({ _id: stayId, hostel: order.hostel }).select('_id status');
      if (!validStay) {
        return res.status(404).json({ success: false, message: 'Target stay not found in this property' });
      }
    }

    if (replaceItems) {
      order.items = items.map(i => ({
        menuItem: i.menuItem && mongoose.Types.ObjectId.isValid(i.menuItem) ? i.menuItem : null,
        name: i.name,
        price: Math.max(0, Number(i.price) || 0),
        quantity: Math.max(1, Number(i.quantity) || 1),
        total: Math.round(Math.max(0, Number(i.price) || 0) * Math.max(1, Number(i.quantity) || 1) * 100) / 100,
        notes: (i.notes || '').trim()
      }));
    } else {
      for (const i of items) {
        const price = Math.max(0, Number(i.price) || 0);
        const quantity = Math.max(1, Number(i.quantity) || 1);
        order.items.push({
          menuItem: i.menuItem && mongoose.Types.ObjectId.isValid(i.menuItem) ? i.menuItem : null,
          name: i.name,
          price,
          quantity,
          total: Math.round(price * quantity * 100) / 100,
          notes: (i.notes || '').trim()
        });
      }
    }

    if (tableOrRoom) order.tableOrRoom = tableOrRoom.trim();
    if (orderType) order.orderType = orderType;
    if (stayId !== undefined) order.stay = stayId || null;
    if (guestName) order.guestName = guestName;
    if (guestPhone !== undefined) order.guestPhone = guestPhone;
    if (notes !== undefined) order.notes = notes;

    // Recalculate subtotal
    order.subtotal = order.items.reduce((s, it) => s + (it.price * it.quantity), 0);
    const taxableAmount = Math.max(0, order.subtotal - (order.discount || 0));
    const rawTax = order.taxPercent > 0 ? Math.round((taxableAmount * (order.taxPercent / 100)) * 100) / 100 : 0;
    order.taxAmount = rawTax;
    order.totalAmount = Math.round(taxableAmount + rawTax);

    if (rawTax > 0) {
      let isInterState = false;
      if (order.isB2B && order.gstin && order.gstin.length >= 2) {
        const hostelDoc = await Hostel.findById(order.hostel).select('gstin').lean();
        const hotelState = (hostelDoc?.gstin || '').trim().slice(0, 2);
        if (hotelState && order.gstin.trim().slice(0, 2) !== hotelState) {
          isInterState = true;
        }
      }
      if (isInterState) {
        order.cgst = 0;
        order.sgst = 0;
        order.igst = rawTax;
      } else {
        order.cgst = Math.round((rawTax / 2) * 100) / 100;
        order.sgst = Math.round((rawTax - order.cgst) * 100) / 100;
        order.igst = 0;
      }
    } else {
      order.cgst = 0;
      order.sgst = 0;
      order.igst = 0;
    }

    order.kotPrintedAt = new Date();
    await order.save();

    res.status(200).json({
      success: true,
      message: 'Items updated successfully',
      data: order
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Transfer running order to another Table or Room
// @route   PUT /api/restaurant/orders/:id/transfer
// @access  Private
exports.transferOrder = async (req, res, next) => {
  try {
    const order = await RestaurantOrder.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (order.paymentStatus !== 'Pending') {
      return res.status(400).json({ success: false, message: 'Only running/pending orders can be transferred' });
    }

    await authorizeRestaurantAccess(order.hostel, req.user, true);

    const { tableOrRoom, orderType, stayId, guestName, guestPhone } = req.body;
    if (!tableOrRoom) {
      return res.status(400).json({ success: false, message: 'New table or room target is required' });
    }

    if (stayId) {
      if (!mongoose.Types.ObjectId.isValid(stayId)) {
        return res.status(400).json({ success: false, message: 'Invalid Stay ID' });
      }
      const validStay = await Stay.findOne({ _id: stayId, hostel: order.hostel, status: { $nin: ['Checked Out', 'Cancelled'] } }).select('_id');
      if (!validStay) {
        return res.status(404).json({ success: false, message: 'Active target stay not found in this property' });
      }
    }

    const oldTarget = order.tableOrRoom;
    order.tableOrRoom = tableOrRoom.trim();
    if (orderType) order.orderType = orderType;
    if (stayId !== undefined) order.stay = stayId || null;
    if (guestName) order.guestName = guestName;
    if (guestPhone !== undefined) order.guestPhone = guestPhone;

    await order.save();

    res.status(200).json({
      success: true,
      message: `Order transferred from ${oldTarget} to ${order.tableOrRoom}`,
      data: order
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Cancel order
// @route   PUT /api/restaurant/orders/:id/cancel
// @access  Private
exports.cancelOrder = async (req, res, next) => {
  try {
    const order = await RestaurantOrder.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    await authorizeRestaurantAccess(order.hostel, req.user, true);

    if (order.paymentStatus === 'Cancelled') {
      return res.status(400).json({ success: false, message: 'Order is already cancelled' });
    }

    const prevStatus = order.paymentStatus;
    const prevMethod = order.paymentMethod;
    order.paymentStatus = 'Cancelled';
    await order.save();

    // If it was charged to a room stay, remove the charge from stayDoc
    if (prevStatus === 'Charged to Room' && order.stay) {
      const stayDoc = await Stay.findOne({ _id: order.stay, hostel: order.hostel });
      if (stayDoc && stayDoc.status !== 'Checked Out') {
        const matched = stayDoc.charges.filter(c => c.description?.includes(order.orderNumber));
        if (matched.length > 0) {
          const removedAmt = matched.reduce((s, c) => s + (Number(c.amount) || 0), 0);
          stayDoc.charges = stayDoc.charges.filter(c => !c.description?.includes(order.orderNumber));
          stayDoc.additionalCharges = Math.max(0, Math.round(((Number(stayDoc.additionalCharges) || 0) - removedAmt) * 100) / 100);
          stayDoc.totalAmount = Math.max(0, Math.round(((Number(stayDoc.totalAmount) || 0) - removedAmt) * 100) / 100);
          await stayDoc.save();
        }
      }
    }

    // If it was paid in cash (full Cash OR Split with a Cash portion), remove from DailyRegister on the order's creation date (and today as fallback)
    const hadCashPortion = prevMethod === 'Cash' || (prevMethod === 'Split' && Array.isArray(order.paymentBreakdown) && order.paymentBreakdown.some(b => String(b.method || '').toLowerCase() === 'cash' && Number(b.amount) > 0));
    if (prevStatus === 'Paid' && hadCashPortion && order.totalAmount > 0) {
      try {
        const orderDateIST = toISTDateStr(order.createdAt);
        const istToday = getTodayIST();
        const candidateDates = Array.from(new Set([orderDateIST, istToday]));
        for (const dStr of candidateDates) {
          const reg = await DailyRegister.findOne({ hostel: order.hostel, date: dStr });
          if (reg && reg.entries.some(e => e.bid === order.orderNumber)) {
            reg.entries = reg.entries.filter(e => e.bid !== order.orderNumber);
            reg.lastUpdatedBy = req.user.id;
            await reg.save();
          }
        }
      } catch (regErr) {
        console.warn('[RestaurantOrder] DailyRegister cancel sync warning:', regErr.message);
      }
    }

    res.status(200).json({
      success: true,
      message: 'Order cancelled successfully',
      data: order
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Validate private LAN / loopback IPv4 to prevent SSRF when dispatching ESC/POS TCP port 9100
 */
function isPrivateLanIpv4(ip) {
  const raw = String(ip || '').trim();
  if (raw === '127.0.0.1') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(raw);
  if (!m) return false;
  const [a, b, c, d] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if ([a, b, c, d].some(n => n < 0 || n > 255)) return false;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/**
 * @desc    Send raw ESC/POS bytes to a local/LAN Wi-Fi thermal printer (TCP Port 9100)
 * @route   POST /api/restaurant/print/raw
 * @access  Private (POS / Reception / Admin)
 */
exports.rawThermalPrint = async (req, res, next) => {
  try {
    const { host, port = 9100, dataBase64 } = req.body || {};
    const targetHost = String(host || '').trim();
    const targetPort = Number(port) || 9100;

    if (!isPrivateLanIpv4(targetHost)) {
      return res.status(400).json({
        success: false,
        message: 'Valid private LAN / Wi-Fi printer IP required (e.g. 192.168.1.200)'
      });
    }
    if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
      return res.status(400).json({ success: false, message: 'Invalid printer port (default 9100)' });
    }
    if (!dataBase64 || typeof dataBase64 !== 'string' || dataBase64.length > 700000) {
      return res.status(400).json({ success: false, message: 'Valid ESC/POS payload required' });
    }

    const buffer = Buffer.from(dataBase64, 'base64');
    if (!buffer.length) {
      return res.status(400).json({ success: false, message: 'Empty print buffer' });
    }

    await new Promise((resolve, reject) => {
      const socket = new net.Socket();
      let settled = false;
      const finish = (err) => {
        if (settled) return;
        settled = true;
        try { socket.destroy(); } catch {}
        if (err) reject(err);
        else resolve();
      };

      socket.setTimeout(4000);
      socket.on('error', (err) => finish(err));
      socket.on('timeout', () => finish(new Error('Printer connection timeout (check Wi-Fi/LAN power & IP)')));
      socket.connect(targetPort, targetHost, () => {
        socket.write(buffer, () => {
          socket.end(() => finish(null));
        });
      });
    });

    res.status(200).json({
      success: true,
      message: `Printed ${buffer.length} bytes to ${targetHost}:${targetPort}`
    });
  } catch (err) {
    res.status(502).json({
      success: false,
      message: err.message || 'Failed to reach Wi-Fi/LAN printer'
    });
  }
};
