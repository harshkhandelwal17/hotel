const mongoose = require('mongoose');
const BanquetHall = require('../models/BanquetHall');
const BanquetPackage = require('../models/BanquetPackage');
const BanquetBooking = require('../models/BanquetBooking');
const Hostel = require('../models/Hostel');
const { assertHostelAccess, getHostelFilter, userId } = require('../utils/hostelAccess');

const BLOCKING_STATUSES = ['Confirmed', 'In Progress'];

function resolveIstDateStr(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (isNaN(d.getTime())) {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function buildSlotDateWindow(eventDate, slotType = 'Full Day', customStart = '', customEnd = '') {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(eventDate || '').trim())
    ? String(eventDate).trim()
    : resolveIstDateStr();

  if (slotType === 'Custom') {
    const s = customStart ? new Date(customStart) : null;
    const e = customEnd ? new Date(customEnd) : null;
    if (!s || !e || isNaN(s.getTime()) || isNaN(e.getTime()) || e <= s) {
      const err = new Error('Custom slot requires valid start and end date/time (end must be after start).');
      err.statusCode = 400;
      throw err;
    }
    return { eventDate: resolveIstDateStr(s), startDateTime: s, endDateTime: e };
  }

  let startHm = '08:00';
  let endHm = '23:00';
  if (slotType === 'Morning') {
    startHm = '08:00';
    endHm = '14:00';
  } else if (slotType === 'Evening') {
    startHm = '16:00';
    endHm = '23:30';
  }

  const startDateTime = new Date(`${cleanDate}T${startHm}:00+05:30`);
  const endDateTime = new Date(`${cleanDate}T${endHm}:00+05:30`);
  return { eventDate: cleanDate, startDateTime, endDateTime };
}

function computeBanquetFinancials(body, existingPayments = []) {
  const hallRent = Math.max(0, Number(body.hallRent) || 0);
  const perPlateRate = Math.max(0, Number(body.perPlateRate) || 0);
  const plateCount = Math.max(0, Number(body.plateCount) || 0);
  const cateringTotal = Math.round(perPlateRate * plateCount);

  const normalizedAddOns = Array.isArray(body.addOns)
    ? body.addOns
        .filter((a) => a && String(a.name || '').trim())
        .map((a) => {
          const unitPrice = Math.max(0, Number(a.unitPrice) || 0);
          const quantity = Math.max(1, Number(a.quantity) || 1);
          return {
            packageId: mongoose.Types.ObjectId.isValid(a.packageId) ? a.packageId : undefined,
            name: String(a.name).trim(),
            category: String(a.category || 'Other Add-On').trim(),
            pricingModel: ['flat', 'per_plate', 'per_hour'].includes(a.pricingModel) ? a.pricingModel : 'flat',
            unitPrice,
            quantity,
            total: Math.round(unitPrice * quantity)
          };
        })
    : [];

  const addOnsTotal = normalizedAddOns.reduce((s, a) => s + a.total, 0);
  const rawTotal = hallRent + cateringTotal + addOnsTotal;
  const discountAmount = Math.min(rawTotal, Math.max(0, Number(body.discountAmount) || 0));
  const netBeforeTax = Math.max(0, rawTotal - discountAmount);

  const gstEnabled = Boolean(body.gstEnabled);
  const gstRate = gstEnabled ? Math.min(28, Math.max(0, Number(body.gstRate ?? 18))) : 0;
  const taxInclusive = Boolean(body.taxInclusive);

  let subTotal = netBeforeTax;
  let taxAmount = 0;
  let grandTotal = Math.round(netBeforeTax);

  if (gstEnabled && gstRate > 0) {
    if (taxInclusive) {
      subTotal = Number((netBeforeTax / (1 + gstRate / 100)).toFixed(2));
      taxAmount = Number((netBeforeTax - subTotal).toFixed(2));
      grandTotal = Math.round(netBeforeTax);
    } else {
      subTotal = Number(netBeforeTax.toFixed(2));
      taxAmount = Math.round((netBeforeTax * gstRate) / 100);
      grandTotal = Math.round(netBeforeTax + taxAmount);
    }
  }

  const paidAmount = existingPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const balanceDue = Math.max(0, grandTotal - paidAmount);
  const paymentStatus =
    paidAmount <= 0 ? 'Unpaid' : balanceDue === 0 ? 'Settled' : 'Advance Paid';

  return {
    hallRent,
    perPlateRate,
    plateCount,
    cateringTotal,
    addOns: normalizedAddOns,
    addOnsTotal,
    discountAmount,
    gstEnabled,
    gstRate,
    taxInclusive,
    subTotal,
    taxAmount,
    grandTotal,
    paidAmount,
    balanceDue,
    paymentStatus
  };
}

async function resolveTargetHostelId(req) {
  const input = req.query.hostel || req.body.hostel;
  if (input && input !== 'all' && mongoose.Types.ObjectId.isValid(input)) {
    await assertHostelAccess(req.user, input, true);
    return input;
  }
  if (req.user?.assignedHostel) {
    const id = typeof req.user.assignedHostel === 'object' ? req.user.assignedHostel._id : req.user.assignedHostel;
    await assertHostelAccess(req.user, id, true);
    return id.toString();
  }
  if (req.user?.role === 'admin') {
    const first = await Hostel.findOne({ owner: userId(req.user) }).select('_id').lean();
    if (first) return first._id.toString();
  }
  const err = new Error('Please select a specific hotel property');
  err.statusCode = 400;
  throw err;
}

async function assertBanquetFeatureEnabled(req, hostelId) {
  if (req.user?.role === 'superadmin') return;
  const h = await Hostel.findById(hostelId).select('banquetEnabled name').lean();
  if (!h?.banquetEnabled) {
    const err = new Error('Banquet & Conference Hall module is disabled for this hotel. Contact Super Admin to enable it.');
    err.statusCode = 403;
    throw err;
  }
}

async function findConflictingBooking({ hallId, startDateTime, endDateTime, excludeBookingId = null }) {
  const filter = {
    hall: hallId,
    status: { $in: BLOCKING_STATUSES },
    startDateTime: { $lt: endDateTime },
    endDateTime: { $gt: startDateTime }
  };
  if (excludeBookingId) {
    filter._id = { $ne: excludeBookingId };
  }
  return BanquetBooking.findOne(filter)
    .select('bookingNumber eventTitle clientName slotType startDateTime endDateTime status')
    .lean();
}

function validatePaymentInput(paymentBody) {
  const amount = Math.round(Number(paymentBody?.amount) || 0);
  if (amount <= 0) {
    const err = new Error('Payment amount must be greater than ₹0');
    err.statusCode = 400;
    throw err;
  }
  const allowedMethods = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Mixed'];
  const paymentMethod = allowedMethods.includes(paymentBody?.paymentMethod)
    ? paymentBody.paymentMethod
    : 'Cash';

  let splitBreakdown = { cash: 0, upi: 0, card: 0 };
  if (paymentMethod === 'Mixed') {
    const sb = paymentBody.splitBreakdown || {};
    const cash = Math.max(0, Number(sb.cash) || 0);
    const upi = Math.max(0, Number(sb.upi) || 0);
    const card = Math.max(0, Number(sb.card) || 0);
    if (Math.abs(cash + upi + card - amount) > 1) {
      const err = new Error(`Mixed split (Cash ₹${cash} + UPI ₹${upi} + Card ₹${card}) must equal ₹${amount}`);
      err.statusCode = 400;
      throw err;
    }
    splitBreakdown = { cash, upi, card };
  }
  return {
    amount,
    paymentMethod,
    splitBreakdown,
    referenceNo: String(paymentBody?.referenceNo || '').trim(),
    notes: String(paymentBody?.notes || '').trim(),
    paidAt: paymentBody?.paidAt ? new Date(paymentBody.paidAt) : new Date()
  };
}

// @desc    Get Banquet overview: halls, add-on packages, bookings & live KPI summary
// @route   GET /api/banquet
exports.getBanquetOverview = async (req, res, next) => {
  try {
    const { hostel, status, hall, from, to, search } = req.query;
    const hostelFilter = await getHostelFilter(req.user, hostel);

    // Ensure at least one accessible property has Banquet enabled (unless superadmin) and scope to enabled properties only
    let effectiveHostelFilter = { ...hostelFilter };
    if (req.user?.role !== 'superadmin') {
      if (req.user?.role === 'receptionist') {
        const assigned = req.user.assignedHostel?._id || req.user.assignedHostel;
        const hDoc = assigned ? await Hostel.findById(assigned).select('banquetEnabled').lean() : null;
        if (!hDoc?.banquetEnabled) {
          return res.status(403).json({ success: false, message: 'Banquet Hall feature is not enabled for your hotel.' });
        }
      } else {
        const enabledHostels = await Hostel.find({
          ...(hostelFilter.hostel ? { _id: hostelFilter.hostel } : { owner: userId(req.user) }),
          banquetEnabled: true
        }).select('_id').lean();
        if (enabledHostels.length === 0) {
          return res.status(403).json({ success: false, message: 'Banquet Hall feature is not enabled for this property.' });
        }
        effectiveHostelFilter = { hostel: { $in: enabledHostels.map(h => h._id) } };
      }
    }

    const bookingFilter = { ...effectiveHostelFilter };
    if (status && status !== 'All') bookingFilter.status = status;
    if (hall && mongoose.Types.ObjectId.isValid(hall)) bookingFilter.hall = hall;
    if (from || to) {
      bookingFilter.eventDate = {};
      if (from) bookingFilter.eventDate.$gte = String(from);
      if (to) bookingFilter.eventDate.$lte = String(to);
    }
    if (search && String(search).trim()) {
      const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      bookingFilter.$or = [
        { bookingNumber: rx },
        { eventTitle: rx },
        { clientName: rx },
        { clientPhone: rx },
        { companyName: rx },
        { hallName: rx }
      ];
    }

    const [halls, packages, bookings] = await Promise.all([
      BanquetHall.find(hostelFilter).sort({ name: 1 }).lean(),
      BanquetPackage.find(hostelFilter).sort({ category: 1, name: 1 }).lean(),
      BanquetBooking.find(bookingFilter)
        .populate('hall', 'name hallType floor capacityMax baseRentFullDay baseRentHalfDay baseRentHourly')
        .populate('hostel', 'name address contactNumber email gstEnabled gstin gstRate hsnSacCode state stateCode invoicePrefix upiId upiPayeeName billTerms logo')
        .sort({ startDateTime: 1 })
        .limit(400)
        .lean()
    ]);

    const todayStr = resolveIstDateStr();
    const activeNonCancelled = bookings.filter((b) => b.status !== 'Cancelled');
    const summary = {
      totalHalls: halls.length,
      activeHalls: halls.filter((h) => h.status === 'Active').length,
      totalPackages: packages.length,
      totalBookings: bookings.length,
      upcomingConfirmed: bookings.filter(
        (b) => BLOCKING_STATUSES.includes(b.status) && b.eventDate >= todayStr
      ).length,
      enquiryCount: bookings.filter((b) => b.status === 'Enquiry' || b.status === 'Tentative').length,
      totalRevenue: activeNonCancelled.reduce((s, b) => s + (Number(b.grandTotal) || 0), 0),
      totalCollected: activeNonCancelled.reduce((s, b) => s + (Number(b.paidAmount) || 0), 0),
      totalPending: activeNonCancelled.reduce((s, b) => s + (Number(b.balanceDue) || 0), 0)
    };

    res.status(200).json({
      success: true,
      data: { halls, packages, bookings, summary }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Create Banquet / Conference Hall
// @route   POST /api/banquet/halls
exports.createHall = async (req, res, next) => {
  try {
    const hostelId = await resolveTargetHostelId(req);
    await assertBanquetFeatureEnabled(req, hostelId);

    const hall = await BanquetHall.create({
      hostel: hostelId,
      name: String(req.body.name || '').trim(),
      hallType: req.body.hallType || 'Banquet Hall',
      floor: String(req.body.floor || 'Ground').trim(),
      capacityMin: Math.max(1, Number(req.body.capacityMin) || 20),
      capacityMax: Math.max(1, Number(req.body.capacityMax) || 200),
      seatingStyles: Array.isArray(req.body.seatingStyles) ? req.body.seatingStyles : ['Theater', 'Round Table', 'Reception'],
      baseRentFullDay: Math.max(0, Number(req.body.baseRentFullDay) || 0),
      baseRentHalfDay: Math.max(0, Number(req.body.baseRentHalfDay) || 0),
      baseRentHourly: Math.max(0, Number(req.body.baseRentHourly) || 0),
      perPlateBaseRate: Math.max(0, Number(req.body.perPlateBaseRate) || 0),
      amenities: Array.isArray(req.body.amenities) ? req.body.amenities : ['AC', 'Stage', 'Sound Allowed', 'Backup Power'],
      status: req.body.status === 'Maintenance' ? 'Maintenance' : 'Active',
      notes: String(req.body.notes || '').trim(),
      createdBy: userId(req.user)
    });

    res.status(201).json({ success: true, data: hall, message: `Hall "${hall.name}" created` });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ success: false, message: 'A hall with this name already exists for this property.' });
    }
    next(err);
  }
};

// @desc    Update Banquet Hall
// @route   PUT /api/banquet/halls/:id
exports.updateHall = async (req, res, next) => {
  try {
    const hall = await BanquetHall.findById(req.params.id);
    if (!hall) return res.status(404).json({ success: false, message: 'Hall not found' });
    await assertHostelAccess(req.user, hall.hostel, true);
    await assertBanquetFeatureEnabled(req, hall.hostel);

    const fields = [
      'name', 'hallType', 'floor', 'capacityMin', 'capacityMax',
      'seatingStyles', 'baseRentFullDay', 'baseRentHalfDay', 'baseRentHourly',
      'perPlateBaseRate', 'amenities', 'status', 'notes'
    ];
    for (const f of fields) {
      if (req.body[f] !== undefined) hall[f] = req.body[f];
    }
    await hall.save();
    res.status(200).json({ success: true, data: hall, message: 'Hall updated successfully' });
  } catch (err) {
    next(err);
  }
};

// @desc    Delete Banquet Hall (blocks if active bookings exist)
// @route   DELETE /api/banquet/halls/:id
exports.deleteHall = async (req, res, next) => {
  try {
    const hall = await BanquetHall.findById(req.params.id);
    if (!hall) return res.status(404).json({ success: false, message: 'Hall not found' });
    await assertHostelAccess(req.user, hall.hostel, true);

    const activeBooking = await BanquetBooking.exists({
      hall: hall._id,
      status: { $in: ['Confirmed', 'In Progress', 'Tentative'] },
      endDateTime: { $gte: new Date() }
    });
    if (activeBooking) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete this hall because it has upcoming active or confirmed bookings.'
      });
    }

    await hall.deleteOne();
    res.status(200).json({ success: true, message: 'Hall deleted successfully' });
  } catch (err) {
    next(err);
  }
};

// @desc    Create Banquet Add-On / Catering Package
// @route   POST /api/banquet/packages
exports.createPackage = async (req, res, next) => {
  try {
    const hostelId = await resolveTargetHostelId(req);
    await assertBanquetFeatureEnabled(req, hostelId);

    const pkg = await BanquetPackage.create({
      hostel: hostelId,
      name: String(req.body.name || '').trim(),
      category: req.body.category || 'Other Add-On',
      pricingModel: ['flat', 'per_plate', 'per_hour'].includes(req.body.pricingModel) ? req.body.pricingModel : 'flat',
      rate: Math.max(0, Number(req.body.rate) || 0),
      description: String(req.body.description || '').trim(),
      includedItems: Array.isArray(req.body.includedItems)
        ? req.body.includedItems.map((s) => String(s).trim()).filter(Boolean)
        : [],
      isActive: req.body.isActive !== false,
      createdBy: userId(req.user)
    });

    res.status(201).json({ success: true, data: pkg, message: `Package "${pkg.name}" created` });
  } catch (err) {
    next(err);
  }
};

// @desc    Update Banquet Package
// @route   PUT /api/banquet/packages/:id
exports.updatePackage = async (req, res, next) => {
  try {
    const pkg = await BanquetPackage.findById(req.params.id);
    if (!pkg) return res.status(404).json({ success: false, message: 'Package not found' });
    await assertHostelAccess(req.user, pkg.hostel, true);

    for (const f of ['name', 'category', 'pricingModel', 'rate', 'description', 'includedItems', 'isActive']) {
      if (req.body[f] !== undefined) pkg[f] = req.body[f];
    }
    await pkg.save();
    res.status(200).json({ success: true, data: pkg, message: 'Package updated' });
  } catch (err) {
    next(err);
  }
};

// @desc    Delete Banquet Package
// @route   DELETE /api/banquet/packages/:id
exports.deletePackage = async (req, res, next) => {
  try {
    const pkg = await BanquetPackage.findById(req.params.id);
    if (!pkg) return res.status(404).json({ success: false, message: 'Package not found' });
    await assertHostelAccess(req.user, pkg.hostel, true);

    await pkg.deleteOne();
    res.status(200).json({ success: true, message: 'Package deleted' });
  } catch (err) {
    next(err);
  }
};

// @desc    Check Hall Slot Availability
// @route   GET /api/banquet/availability
exports.checkAvailability = async (req, res, next) => {
  try {
    const { hall, eventDate, slotType = 'Full Day', startDateTime, endDateTime, excludeBookingId } = req.query;
    if (!hall || !mongoose.Types.ObjectId.isValid(hall)) {
      return res.status(400).json({ success: false, message: 'Valid hall ID required' });
    }
    const hallDoc = await BanquetHall.findById(hall).select('hostel name status').lean();
    if (!hallDoc) return res.status(404).json({ success: false, message: 'Hall not found' });
    await assertHostelAccess(req.user, hallDoc.hostel, false);

    const win = buildSlotDateWindow(eventDate, slotType, startDateTime, endDateTime);
    const conflict = await findConflictingBooking({
      hallId: hall,
      startDateTime: win.startDateTime,
      endDateTime: win.endDateTime,
      excludeBookingId
    });

    res.status(200).json({
      success: true,
      available: !conflict && hallDoc.status !== 'Maintenance',
      hallStatus: hallDoc.status,
      conflict: conflict || null
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Create Banquet / Event Booking
// @route   POST /api/banquet/bookings
exports.createBooking = async (req, res, next) => {
  try {
    const hallDoc = await BanquetHall.findById(req.body.hall).lean();
    if (!hallDoc) return res.status(404).json({ success: false, message: 'Selected hall not found' });
    await assertHostelAccess(req.user, hallDoc.hostel, true);
    await assertBanquetFeatureEnabled(req, hallDoc.hostel);

    if (hallDoc.status === 'Maintenance' && BLOCKING_STATUSES.includes(req.body.status || 'Confirmed')) {
      return res.status(400).json({ success: false, message: `Hall "${hallDoc.name}" is currently under Maintenance.` });
    }

    const slotType = req.body.slotType || 'Full Day';
    const win = buildSlotDateWindow(req.body.eventDate, slotType, req.body.startDateTime, req.body.endDateTime);
    const targetStatus = req.body.status || 'Confirmed';

    if (BLOCKING_STATUSES.includes(targetStatus)) {
      const conflict = await findConflictingBooking({
        hallId: hallDoc._id,
        startDateTime: win.startDateTime,
        endDateTime: win.endDateTime
      });
      if (conflict) {
        return res.status(409).json({
          success: false,
          message: `Slot already booked on ${win.eventDate} for "${conflict.eventTitle}" (${conflict.bookingNumber}). Please choose another slot or hall.`
        });
      }
    }

    const initialPayments = [];
    if (Number(req.body.initialPayment?.amount) > 0) {
      const pay = validatePaymentInput(req.body.initialPayment);
      initialPayments.push({ ...pay, recordedBy: userId(req.user) });
    }

    const fin = computeBanquetFinancials(req.body, initialPayments);
    const dateStamp = win.eventDate.replace(/-/g, '').slice(0, 6);
    const bookingNumber = `BNQ-${dateStamp}-${Math.floor(1000 + Math.random() * 9000)}`;

    const created = await BanquetBooking.create({
      bookingNumber,
      hostel: hallDoc.hostel,
      hall: hallDoc._id,
      hallName: hallDoc.name,
      eventTitle: String(req.body.eventTitle || '').trim(),
      eventType: req.body.eventType || 'Wedding / Reception',
      clientName: String(req.body.clientName || '').trim(),
      clientPhone: String(req.body.clientPhone || '').trim(),
      clientEmail: String(req.body.clientEmail || '').trim(),
      clientAddress: String(req.body.clientAddress || '').trim(),
      companyName: String(req.body.companyName || '').trim(),
      gstin: String(req.body.gstin || '').trim().toUpperCase(),
      eventDate: win.eventDate,
      slotType,
      startDateTime: win.startDateTime,
      endDateTime: win.endDateTime,
      seatingStyle: req.body.seatingStyle || 'Theater',
      expectedGuests: Math.max(1, Number(req.body.expectedGuests) || 50),
      status: targetStatus,
      cateringPackageName: String(req.body.cateringPackageName || '').trim(),
      sacCode: String(req.body.sacCode || '996334').trim(),
      notes: String(req.body.notes || '').trim(),
      payments: initialPayments,
      createdBy: userId(req.user),
      ...fin
    });

    const populated = await BanquetBooking.findById(created._id)
      .populate('hall', 'name hallType floor capacityMax')
      .populate('hostel', 'name address contactNumber email gstEnabled gstin gstRate hsnSacCode state stateCode invoicePrefix upiId upiPayeeName billTerms logo')
      .lean();

    res.status(201).json({
      success: true,
      data: populated,
      message: `Event Booking ${bookingNumber} saved!`
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Update Banquet Booking (edit add-ons, plates, GST, hall, timing, or status)
// @route   PUT /api/banquet/bookings/:id
exports.updateBooking = async (req, res, next) => {
  try {
    const booking = await BanquetBooking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    await assertHostelAccess(req.user, booking.hostel, true);
    await assertBanquetFeatureEnabled(req, booking.hostel);

    const targetHallId = req.body.hall || booking.hall;
    const hallDoc = await BanquetHall.findOne({ _id: targetHallId, hostel: booking.hostel }).lean();
    if (!hallDoc) return res.status(404).json({ success: false, message: 'Selected hall not found in this property' });

    const nextSlotType = req.body.slotType || booking.slotType;
    const nextEventDate = req.body.eventDate || booking.eventDate;
    let customStartArg = req.body.startDateTime || booking.startDateTime;
    let customEndArg = req.body.endDateTime || booking.endDateTime;
    if (nextSlotType === 'Custom' && req.body.eventDate && !req.body.startDateTime && booking.startDateTime && booking.endDateTime) {
      const origStartIst = resolveIstDateStr(booking.startDateTime);
      const origEndIst = resolveIstDateStr(booking.endDateTime);
      const startTimePart = new Date(booking.startDateTime).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false });
      const endTimePart = new Date(booking.endDateTime).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false });
      if (origStartIst === origEndIst) {
        customStartArg = `${nextEventDate}T${startTimePart}+05:30`;
        customEndArg = `${nextEventDate}T${endTimePart}+05:30`;
      }
    }
    const win = buildSlotDateWindow(nextEventDate, nextSlotType, customStartArg, customEndArg);
    const nextStatus = req.body.status || booking.status;

    if (BLOCKING_STATUSES.includes(nextStatus)) {
      if (hallDoc.status === 'Maintenance') {
        return res.status(400).json({ success: false, message: `Hall "${hallDoc.name}" is currently under maintenance.` });
      }
      const conflict = await findConflictingBooking({
        hallId: hallDoc._id,
        startDateTime: win.startDateTime,
        endDateTime: win.endDateTime,
        excludeBookingId: booking._id
      });
      if (conflict) {
        return res.status(409).json({
          success: false,
          message: `Slot conflicts with "${conflict.eventTitle}" (${conflict.bookingNumber}) on ${win.eventDate}.`
        });
      }
    }

    const finInput = {
      hallRent: req.body.hallRent !== undefined ? req.body.hallRent : booking.hallRent,
      perPlateRate: req.body.perPlateRate !== undefined ? req.body.perPlateRate : booking.perPlateRate,
      plateCount: req.body.plateCount !== undefined ? req.body.plateCount : booking.plateCount,
      addOns: req.body.addOns !== undefined ? req.body.addOns : booking.addOns,
      discountAmount: req.body.discountAmount !== undefined ? req.body.discountAmount : booking.discountAmount,
      gstEnabled: req.body.gstEnabled !== undefined ? req.body.gstEnabled : booking.gstEnabled,
      gstRate: req.body.gstRate !== undefined ? req.body.gstRate : booking.gstRate,
      taxInclusive: req.body.taxInclusive !== undefined ? req.body.taxInclusive : booking.taxInclusive
    };
    const fin = computeBanquetFinancials(finInput, booking.payments || []);

    booking.hall = hallDoc._id;
    booking.hallName = hallDoc.name;
    booking.eventDate = win.eventDate;
    booking.slotType = nextSlotType;
    booking.startDateTime = win.startDateTime;
    booking.endDateTime = win.endDateTime;
    booking.status = nextStatus;

    for (const f of [
      'eventTitle', 'eventType', 'clientName', 'clientPhone', 'clientEmail',
      'clientAddress', 'companyName', 'gstin', 'seatingStyle', 'expectedGuests',
      'cateringPackageName', 'sacCode', 'notes'
    ]) {
      if (req.body[f] !== undefined) booking[f] = req.body[f];
    }
    Object.assign(booking, fin);
    await booking.save();

    const populated = await BanquetBooking.findById(booking._id)
      .populate('hall', 'name hallType floor capacityMax')
      .populate('hostel', 'name address contactNumber email gstEnabled gstin gstRate hsnSacCode state stateCode invoicePrefix upiId upiPayeeName billTerms logo')
      .lean();

    res.status(200).json({ success: true, data: populated, message: 'Event booking updated' });
  } catch (err) {
    next(err);
  }
};

// @desc    Record Advance / Milestone / Settlement Payment for Banquet Booking
// @route   POST /api/banquet/bookings/:id/payments
exports.recordPayment = async (req, res, next) => {
  try {
    const booking = await BanquetBooking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    await assertHostelAccess(req.user, booking.hostel, true);
    await assertBanquetFeatureEnabled(req, booking.hostel);

    if (booking.status === 'Cancelled') {
      return res.status(400).json({ success: false, message: 'Cannot record payment on a cancelled booking.' });
    }

    const pay = validatePaymentInput(req.body);
    booking.payments.push({ ...pay, recordedBy: userId(req.user) });

    const paidAmount = booking.payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const balanceDue = Math.max(0, (Number(booking.grandTotal) || 0) - paidAmount);
    booking.paidAmount = paidAmount;
    booking.balanceDue = balanceDue;
    booking.paymentStatus = paidAmount <= 0 ? 'Unpaid' : balanceDue === 0 ? 'Settled' : 'Advance Paid';

    if (booking.status === 'Enquiry' || booking.status === 'Tentative') {
      const hallDoc = await BanquetHall.findById(booking.hall).select('name status').lean();
      if (hallDoc?.status === 'Maintenance') {
        return res.status(400).json({ success: false, message: `Cannot confirm: "${hallDoc.name}" is under maintenance.` });
      }
      const conflict = await findConflictingBooking({
        hallId: booking.hall,
        startDateTime: booking.startDateTime,
        endDateTime: booking.endDateTime,
        excludeBookingId: booking._id
      });
      if (conflict) {
        return res.status(409).json({
          success: false,
          message: `Cannot confirm payment: slot conflicts with "${conflict.eventTitle}" (${conflict.bookingNumber}).`
        });
      }
      booking.status = 'Confirmed';
    }
    await booking.save();

    const populated = await BanquetBooking.findById(booking._id)
      .populate('hall', 'name hallType floor capacityMax')
      .populate('hostel', 'name address contactNumber email gstEnabled gstin gstRate hsnSacCode state stateCode invoicePrefix upiId upiPayeeName billTerms logo')
      .lean();

    res.status(200).json({
      success: true,
      data: populated,
      message: `₹${pay.amount.toLocaleString('en-IN')} (${pay.paymentMethod}) recorded!`
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Cancel Banquet Booking
// @route   POST /api/banquet/bookings/:id/cancel
exports.cancelBooking = async (req, res, next) => {
  try {
    const booking = await BanquetBooking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    await assertHostelAccess(req.user, booking.hostel, true);

    booking.status = 'Cancelled';
    booking.cancelReason = String(req.body.reason || 'Cancelled by staff').trim();
    await booking.save();

    res.status(200).json({ success: true, data: booking, message: 'Booking cancelled' });
  } catch (err) {
    next(err);
  }
};
