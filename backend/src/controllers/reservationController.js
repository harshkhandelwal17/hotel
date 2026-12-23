const mongoose = require('mongoose');
const Reservation = require('../models/Reservation');
const Stay = require('../models/Stay');
const Room = require('../models/Room');
const Guest = require('../models/Guest');
const { assertHostelAccess, getHostelFilter } = require('../utils/hostelAccess');
const { triggerAutoReservationVoucher } = require('../services/whatsappAutoMessenger');

const ACTIVE_RESERVATION_STATUSES = ['Confirmed', 'Tentative'];
const OPEN_STAY_STATUSES = ['Upcoming', 'Active', 'Checkout Due', 'Overdue'];

const HOSTEL_POPULATE_FIELDS =
  'name logo address city pincode contactNumber email upiId upiPayeeName gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode checkInTime checkOutTime billTerms';
const ROOM_POPULATE_FIELDS = 'roomNumber roomType price24h price12h floor capacity status housekeepingStatus';

const ALLOWED_GROUP_TYPES = ['Corporate', 'Family', 'Tour', 'Event', 'Other'];
const ALLOWED_PRICING_MODES = ['per_room', 'custom_per_room', 'combined'];

function computeNights(inDate, outDate) {
  const diffMs = outDate.getTime() - inDate.getTime();
  return Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
}

function resolveRoomPricingAndFinancials({
  requestedRoomIds,
  roomDocs,
  nights,
  pricingModeInput,
  perRoomRateInput,
  roomRatesInput,
  ratePerNightInput,
  roomSubtotalInput,
  totalAmountInput,
  extraCharges,
  discount,
  gstType,
  gstRate
}) {
  const orderedRooms = requestedRoomIds
    .map((id) => roomDocs.find((d) => d._id.toString() === id.toString()))
    .filter(Boolean);
  const roomCount = Math.max(1, orderedRooms.length);

  const rateByRoomId = new Map();
  if (Array.isArray(roomRatesInput)) {
    for (const item of roomRatesInput) {
      const rId = item?.room?._id || item?.room || item?.roomId;
      if (rId && item.ratePerNight !== undefined && item.ratePerNight !== '') {
        rateByRoomId.set(rId.toString(), Math.max(0, Number(item.ratePerNight) || 0));
      }
    }
  }

  let pricingMode = 'per_room';
  if (roomCount > 1) {
    if (ALLOWED_PRICING_MODES.includes(pricingModeInput)) {
      pricingMode = pricingModeInput;
    } else if (rateByRoomId.size > 0) {
      pricingMode = 'custom_per_room';
    } else if (perRoomRateInput !== undefined && perRoomRateInput !== '') {
      pricingMode = 'per_room';
    } else {
      pricingMode = 'combined';
    }
  }

  let normalizedRoomRates = [];
  let combinedPerNightRate = 0;

  if (roomCount === 1) {
    const rDoc = orderedRooms[0];
    const rIdStr = rDoc._id.toString();
    const singleRate = rateByRoomId.has(rIdStr)
      ? rateByRoomId.get(rIdStr)
      : perRoomRateInput !== undefined && perRoomRateInput !== ''
        ? Math.max(0, Number(perRoomRateInput) || 0)
        : ratePerNightInput !== undefined && ratePerNightInput !== ''
          ? Math.max(0, Number(ratePerNightInput) || 0)
          : Math.max(0, Number(rDoc.price24h) || 0);
    normalizedRoomRates = [{
      room: rDoc._id,
      roomNumber: rDoc.roomNumber || '',
      roomType: rDoc.roomType || '',
      ratePerNight: Math.round(singleRate * 100) / 100
    }];
    combinedPerNightRate = singleRate;
  } else if (pricingMode === 'per_room') {
    let singlePerRoomRate = 0;
    if (perRoomRateInput !== undefined && perRoomRateInput !== '') {
      singlePerRoomRate = Math.max(0, Number(perRoomRateInput) || 0);
    } else if (rateByRoomId.size > 0) {
      singlePerRoomRate = Array.from(rateByRoomId.values())[0] || 0;
    } else if (ratePerNightInput !== undefined && ratePerNightInput !== '') {
      singlePerRoomRate = Math.round(((Math.max(0, Number(ratePerNightInput) || 0)) / roomCount) * 100) / 100;
    } else {
      singlePerRoomRate = Math.max(0, Number(orderedRooms[0]?.price24h) || 0);
    }
    singlePerRoomRate = Math.round(singlePerRoomRate * 100) / 100;
    normalizedRoomRates = orderedRooms.map((rDoc) => ({
      room: rDoc._id,
      roomNumber: rDoc.roomNumber || '',
      roomType: rDoc.roomType || '',
      ratePerNight: singlePerRoomRate
    }));
    combinedPerNightRate = Math.round(singlePerRoomRate * roomCount * 100) / 100;
  } else if (pricingMode === 'custom_per_room') {
    normalizedRoomRates = orderedRooms.map((rDoc) => {
      const rIdStr = rDoc._id.toString();
      const rate = rateByRoomId.has(rIdStr)
        ? rateByRoomId.get(rIdStr)
        : Math.max(0, Number(rDoc.price24h) || 0);
      return {
        room: rDoc._id,
        roomNumber: rDoc.roomNumber || '',
        roomType: rDoc.roomType || '',
        ratePerNight: Math.round(rate * 100) / 100
      };
    });
    combinedPerNightRate = Math.round(
      normalizedRoomRates.reduce((sum, item) => sum + item.ratePerNight, 0) * 100
    ) / 100;
  } else {
    const defaultCombined = orderedRooms.reduce((sum, r) => sum + (Number(r.price24h) || 0), 0);
    combinedPerNightRate = ratePerNightInput !== undefined && ratePerNightInput !== ''
      ? Math.max(0, Number(ratePerNightInput) || 0)
      : defaultCombined;
    combinedPerNightRate = Math.round(combinedPerNightRate * 100) / 100;

    const allHaveStd = orderedRooms.every((r) => (Number(r.price24h) || 0) > 0);
    if (allHaveStd && defaultCombined > 0) {
      let running = 0;
      normalizedRoomRates = orderedRooms.map((rDoc, idx) => {
        const isLast = idx === orderedRooms.length - 1;
        const share = isLast
          ? Math.max(0, Math.round((combinedPerNightRate - running) * 100) / 100)
          : Math.round(((Number(rDoc.price24h) / defaultCombined) * combinedPerNightRate) * 100) / 100;
        running += share;
        return {
          room: rDoc._id,
          roomNumber: rDoc.roomNumber || '',
          roomType: rDoc.roomType || '',
          ratePerNight: share
        };
      });
    } else {
      const baseEach = Math.floor((combinedPerNightRate / roomCount) * 100) / 100;
      let running = 0;
      normalizedRoomRates = orderedRooms.map((rDoc, idx) => {
        const isLast = idx === orderedRooms.length - 1;
        const share = isLast ? Math.max(0, Math.round((combinedPerNightRate - running) * 100) / 100) : baseEach;
        running += share;
        return {
          room: rDoc._id,
          roomNumber: rDoc.roomNumber || '',
          roomType: rDoc.roomType || '',
          ratePerNight: share
        };
      });
    }
  }

  const fin = computeFinancials({
    nights,
    roomCount: 1,
    ratePerNight: combinedPerNightRate,
    roomSubtotalInput,
    totalAmountInput,
    extraCharges,
    discount,
    gstType,
    gstRate
  });

  return {
    pricingMode,
    roomRates: normalizedRoomRates,
    ...fin
  };
}

function computeFinancials({
  nights,
  roomCount,
  ratePerNight,
  roomSubtotalInput,
  totalAmountInput,
  extraCharges,
  discount,
  gstType,
  gstRate
}) {
  const cleanRate = Math.max(0, Number(ratePerNight) || 0);
  const cleanExtra = Math.max(0, Number(extraCharges) || 0);
  const cleanDiscount = Math.max(0, Number(discount) || 0);
  const cleanGstType = ['none', 'inclusive', 'exclusive'].includes(gstType) ? gstType : 'none';
  const cleanGstRate = cleanGstType === 'none' ? 0 : Math.max(0, Number(gstRate) || 0);

  let roomSubtotal =
    roomSubtotalInput !== undefined && roomSubtotalInput !== '' && Number(roomSubtotalInput) >= 0
      ? Number(roomSubtotalInput)
      : cleanRate > 0
        ? cleanRate * nights * Math.max(1, roomCount)
        : Math.max(0, Number(totalAmountInput) || 0);

  roomSubtotal = Math.round(roomSubtotal * 100) / 100;
  const grossBeforeTax = Math.max(0, roomSubtotal + cleanExtra - cleanDiscount);

  let taxableAmount = grossBeforeTax;
  let taxAmount = 0;
  let totalAmount = grossBeforeTax;

  if (cleanGstType === 'exclusive' && cleanGstRate > 0) {
    taxableAmount = grossBeforeTax;
    taxAmount = Math.round(grossBeforeTax * (cleanGstRate / 100) * 100) / 100;
    totalAmount = Math.round(taxableAmount + taxAmount);
  } else if (cleanGstType === 'inclusive' && cleanGstRate > 0) {
    totalAmount = Math.round(grossBeforeTax);
    taxableAmount = Math.round((totalAmount / (1 + cleanGstRate / 100)) * 100) / 100;
    taxAmount = Math.round((totalAmount - taxableAmount) * 100) / 100;
  } else {
    totalAmount = Math.round(grossBeforeTax);
    taxableAmount = totalAmount;
    taxAmount = 0;
  }

  return {
    ratePerNight: cleanRate || (nights > 0 ? Math.round((roomSubtotal / (nights * Math.max(1, roomCount))) * 100) / 100 : 0),
    roomSubtotal,
    extraCharges: cleanExtra,
    discount: Math.min(roomSubtotal + cleanExtra, cleanDiscount),
    gstType: cleanGstType,
    gstRate: cleanGstRate,
    taxableAmount,
    taxAmount,
    totalAmount
  };
}

/**
 * Shared conflict helper used by BOTH reservationController and stayController
 * to block double-booking on reserved rooms.
 */
async function findRoomReservationConflict(roomIds, inDate, outDate, excludeReservationId = null) {
  const ids = (Array.isArray(roomIds) ? roomIds : [roomIds]).filter(Boolean);
  if (ids.length === 0) return null;

  const filter = {
    status: { $in: ACTIVE_RESERVATION_STATUSES },
    $or: [{ room: { $in: ids } }, { rooms: { $in: ids } }],
    checkInDate: { $lt: outDate },
    checkOutDate: { $gt: inDate }
  };
  if (excludeReservationId && mongoose.Types.ObjectId.isValid(excludeReservationId)) {
    filter._id = { $ne: excludeReservationId };
  }

  return Reservation.findOne(filter)
    .populate('room', 'roomNumber')
    .populate('rooms', 'roomNumber')
    .lean();
}

exports.findRoomReservationConflict = findRoomReservationConflict;
exports.resolveRoomPricingAndFinancials = resolveRoomPricingAndFinancials;

// @desc    Get reservations list
// @route   GET /api/reservations
// @access  Private
exports.getReservations = async (req, res, next) => {
  try {
    const { hostel, status, from, to } = req.query;
    const baseFilter = await getHostelFilter(req.user, hostel);
    const query = { ...baseFilter };

    if (status && status !== 'All') {
      if (status === 'Active') {
        query.status = { $in: ACTIVE_RESERVATION_STATUSES };
      } else {
        query.status = status;
      }
    }

    if (from || to) {
      if (from && to) {
        query.checkInDate = { $lt: new Date(to) };
        query.checkOutDate = { $gt: new Date(from) };
      } else if (from) {
        query.checkOutDate = { $gte: new Date(from) };
      } else if (to) {
        query.checkInDate = { $lte: new Date(to) };
      }
    }

    const reservations = await Reservation.find(query)
      .populate('room', ROOM_POPULATE_FIELDS)
      .populate('rooms', ROOM_POPULATE_FIELDS)
      .populate('hostel', HOSTEL_POPULATE_FIELDS)
      .populate('createdBy', 'name')
      .sort({ checkInDate: 1, createdAt: -1 })
      .limit(500)
      .lean();

    res.status(200).json({ success: true, count: reservations.length, data: reservations });
  } catch (err) {
    next(err);
  }
};

// @desc    Get single reservation by ID
// @route   GET /api/reservations/:id
// @access  Private
exports.getReservationById = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid reservation ID' });
    }
    const reservation = await Reservation.findById(req.params.id)
      .populate('room', ROOM_POPULATE_FIELDS)
      .populate('rooms', ROOM_POPULATE_FIELDS)
      .populate('hostel', HOSTEL_POPULATE_FIELDS)
      .populate('guest', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack gender dateOfBirth address companyName gstin ledgerBalance')
      .populate('createdBy', 'name')
      .lean();

    if (!reservation) {
      return res.status(404).json({ success: false, message: 'Reservation not found' });
    }
    await assertHostelAccess(req.user, reservation.hostel._id || reservation.hostel, false);
    res.status(200).json({ success: true, data: reservation });
  } catch (err) {
    next(err);
  }
};

// @desc    Check room availability for a date/time window
// @route   GET /api/reservations/availability
// @access  Private
exports.checkAvailability = async (req, res, next) => {
  try {
    const { hostel, checkInDate, checkOutDate, excludeReservationId } = req.query;
    const baseFilter = await getHostelFilter(req.user, hostel);

    const inDate = checkInDate ? new Date(checkInDate) : new Date();
    const outDate = checkOutDate ? new Date(checkOutDate) : new Date(inDate.getTime() + 86400000);

    if (isNaN(inDate.getTime()) || isNaN(outDate.getTime()) || outDate <= inDate) {
      return res.status(400).json({ success: false, message: 'Valid check-in and check-out dates are required' });
    }

    const resFilter = {
      ...baseFilter,
      status: { $in: ACTIVE_RESERVATION_STATUSES },
      checkInDate: { $lt: outDate },
      checkOutDate: { $gt: inDate }
    };
    if (excludeReservationId && mongoose.Types.ObjectId.isValid(excludeReservationId)) {
      resFilter._id = { $ne: excludeReservationId };
    }

    const stayFilter = {
      ...baseFilter,
      status: { $in: OPEN_STAY_STATUSES },
      checkInDate: { $lt: outDate },
      expectedCheckOutDate: { $gt: inDate }
    };

    const [rooms, overlappingRes, overlappingStays] = await Promise.all([
      Room.find(baseFilter).populate('hostel', 'name gstEnabled taxInclusive gstRate checkInTime checkOutTime').sort({ floor: 1, roomNumber: 1 }).lean(),
      Reservation.find(resFilter).select('reservationNumber guestName guestPhone room rooms checkInDate checkOutDate status').lean(),
      Stay.find(stayFilter).populate('guest', 'fullName mobileNumber').select('bookingNumber guest room checkInDate expectedCheckOutDate status').lean()
    ]);

    const fmtIST = (d) =>
      new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' });

    const data = rooms.map((rm) => {
      const rId = rm._id.toString();
      if (rm.status !== 'Active') {
        return {
          ...rm,
          isAvailable: false,
          conflictType: 'maintenance',
          conflictDetail: rm.maintenanceReason ? `Maintenance: ${rm.maintenanceReason}` : `Room status: ${rm.status}`
        };
      }

      const stayHit = overlappingStays.find((s) => s.room && s.room.toString() === rId);
      if (stayHit) {
        return {
          ...rm,
          isAvailable: false,
          conflictType: 'stay',
          conflictDetail: `Occupied by ${stayHit.guest?.fullName || 'Guest'} (${fmtIST(stayHit.checkInDate)} – ${fmtIST(stayHit.expectedCheckOutDate)})`
        };
      }

      const resHit = overlappingRes.find((rv) => {
        const matchPrimary = rv.room && rv.room.toString() === rId;
        const matchMulti = Array.isArray(rv.rooms) && rv.rooms.some((x) => x.toString() === rId);
        return matchPrimary || matchMulti;
      });
      if (resHit) {
        return {
          ...rm,
          isAvailable: false,
          conflictType: 'reservation',
          conflictDetail: `Reserved (${resHit.reservationNumber}) for ${resHit.guestName} (${fmtIST(resHit.checkInDate)} – ${fmtIST(resHit.checkOutDate)})`
        };
      }

      return {
        ...rm,
        isAvailable: true,
        conflictType: null,
        conflictDetail: null
      };
    });

    res.status(200).json({
      success: true,
      nights: computeNights(inDate, outDate),
      totalRooms: data.length,
      availableCount: data.filter((r) => r.isAvailable).length,
      data
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Get 14-day Tape Chart calendar matrix (rooms + stays + reservations)
// @route   GET /api/reservations/calendar
// @access  Private
exports.getReservationCalendar = async (req, res, next) => {
  try {
    const { hostel, startDate, days = 14 } = req.query;
    const baseFilter = await getHostelFilter(req.user, hostel);

    const start = startDate ? new Date(startDate) : new Date();
    start.setHours(0, 0, 0, 0);
    const numDays = Math.min(31, Math.max(7, Number(days) || 14));
    const end = new Date(start.getTime() + numDays * 24 * 60 * 60 * 1000);

    const [rooms, stays, reservations] = await Promise.all([
      Room.find({ ...baseFilter, status: { $ne: 'Inactive' } }).sort({ floor: 1, roomNumber: 1 }).lean(),
      Stay.find({
        ...baseFilter,
        status: { $ne: 'Cancelled' },
        checkInDate: { $lt: end },
        $or: [
          { status: { $in: OPEN_STAY_STATUSES } },
          { actualCheckOutDate: { $gte: start } },
          { actualCheckOutDate: null, expectedCheckOutDate: { $gt: start } }
        ]
      })
        .populate('guest', 'fullName mobileNumber')
        .select('bookingNumber guest hostel room groupId checkInDate expectedCheckOutDate actualCheckOutDate status totalAmount paidAmount durationOption isGroupBooking groupName')
        .lean(),
      Reservation.find({
        ...baseFilter,
        status: { $in: ['Confirmed', 'Tentative'] },
        checkInDate: { $lt: end },
        checkOutDate: { $gt: start }
      })
        .populate('room', ROOM_POPULATE_FIELDS)
        .populate('rooms', ROOM_POPULATE_FIELDS)
        .populate('hostel', HOSTEL_POPULATE_FIELDS)
        .lean()
    ]);

    res.status(200).json({
      success: true,
      startDate: start,
      endDate: end,
      days: numDays,
      data: { rooms, stays, reservations }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Create future reservation (single or multi-room, strict overlap check)
// @route   POST /api/reservations
// @access  Private
exports.createReservation = async (req, res, next) => {
  try {
    const {
      room: primaryRoomInput,
      rooms: roomsInput,
      guestName,
      guestPhone,
      guestEmail,
      guestAddress,
      guestCity,
      idProofType,
      idProofNumber,
      companyName,
      gstin,
      checkInDate,
      checkOutDate,
      adults,
      children,
      occupants,
      mealPlan,
      bookingSource,
      externalBookingRef,
      expectedArrivalTime,
      pricingMode,
      perRoomRate,
      roomRates,
      ratePerNight,
      roomSubtotal,
      extraCharges,
      extraChargesNote,
      discount,
      gstType,
      gstRate,
      totalAmount,
      advancePaid,
      paymentMethod,
      paymentReference,
      status,
      holdUntil,
      isGroupBooking,
      groupName,
      groupType,
      specialRequests,
      notes
    } = req.body;

    const requestedRoomIds = Array.from(
      new Set(
        [...(Array.isArray(roomsInput) ? roomsInput : []), primaryRoomInput]
          .filter(Boolean)
          .map((x) => x.toString())
      )
    );

    if (requestedRoomIds.length === 0 || !guestName || !guestPhone || !checkInDate || !checkOutDate) {
      return res.status(400).json({
        success: false,
        message: 'Room, guest name, mobile number, check-in and check-out dates are required'
      });
    }

    const inDate = new Date(checkInDate);
    const outDate = new Date(checkOutDate);
    if (isNaN(inDate.getTime()) || isNaN(outDate.getTime()) || outDate <= inDate) {
      return res.status(400).json({ success: false, message: 'Check-out date & time must be after check-in date & time' });
    }

    const roomDocs = await Room.find({ _id: { $in: requestedRoomIds } }).lean();
    if (roomDocs.length !== requestedRoomIds.length) {
      return res.status(404).json({ success: false, message: 'One or more selected rooms were not found' });
    }

    const hostelId = roomDocs[0].hostel;
    for (const rd of roomDocs) {
      if (rd.hostel.toString() !== hostelId.toString()) {
        return res.status(400).json({ success: false, message: 'All rooms in a reservation must belong to the same property' });
      }
      if (rd.status !== 'Active') {
        return res.status(400).json({ success: false, message: `Room ${rd.roomNumber} is currently ${rd.status} and cannot be reserved` });
      }
    }

    await assertHostelAccess(req.user, hostelId, true);

    // 1. Check overlapping Confirmed / Tentative Reservations
    const conflictingRes = await findRoomReservationConflict(requestedRoomIds, inDate, outDate);
    if (conflictingRes) {
      const hitRooms = [
        conflictingRes.room?.roomNumber,
        ...(Array.isArray(conflictingRes.rooms) ? conflictingRes.rooms.map((r) => r?.roomNumber) : [])
      ]
        .filter(Boolean);
      const roomLabel = Array.from(new Set(hitRooms)).join(', ') || 'Selected room';
      return res.status(409).json({
        success: false,
        message: `Room ${roomLabel} is already reserved (${conflictingRes.reservationNumber}) for ${conflictingRes.guestName} on overlapping dates.`
      });
    }

    // 2. Check overlapping Active / Due / Upcoming Stays
    const conflictingStay = await Stay.findOne({
      room: { $in: requestedRoomIds },
      status: { $in: OPEN_STAY_STATUSES },
      checkInDate: { $lt: outDate },
      expectedCheckOutDate: { $gt: inDate }
    })
      .populate('room', 'roomNumber')
      .populate('guest', 'fullName')
      .lean();

    if (conflictingStay) {
      return res.status(409).json({
        success: false,
        message: `Room ${conflictingStay.room?.roomNumber || ''} is occupied/booked by ${conflictingStay.guest?.fullName || 'another guest'} during the selected dates.`
      });
    }

    const nights = computeNights(inDate, outDate);
    const fin = resolveRoomPricingAndFinancials({
      requestedRoomIds,
      roomDocs,
      nights,
      pricingModeInput: pricingMode,
      perRoomRateInput: perRoomRate,
      roomRatesInput: roomRates,
      ratePerNightInput: ratePerNight,
      roomSubtotalInput: roomSubtotal,
      totalAmountInput: totalAmount,
      extraCharges,
      discount,
      gstType,
      gstRate
    });

    const resolvedIsGroup = requestedRoomIds.length > 1 || Boolean(isGroupBooking);
    const cleanGroupType = ALLOWED_GROUP_TYPES.includes(groupType)
      ? groupType
      : resolvedIsGroup
        ? ((companyName || '').trim() ? 'Corporate' : 'Family')
        : '';
    const cleanGroupName = resolvedIsGroup
      ? ((groupName || '').trim() || `${(companyName || guestName).trim()}'s Group`)
      : '';

    const cleanAdvance = Math.max(0, Number(advancePaid) || 0);
    if (cleanAdvance > fin.totalAmount + 0.01) {
      return res.status(400).json({ success: false, message: 'Advance paid cannot exceed total booking amount' });
    }

    // Link existing returning guest profile if mobile matches this property
    const cleanPhone = guestPhone.trim();
    const existingGuest = await Guest.findOne({
      hostel: hostelId,
      mobileNumber: cleanPhone
    })
      .select('_id')
      .lean();

    const istDate = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    const reservationNumber = `RES-${istDate}-${rand}`;

    const cleanAdults = Math.max(1, Number(adults) || Number(occupants) || 1);
    const cleanChildren = Math.max(0, Number(children) || 0);
    const cleanMethod = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other'].includes(paymentMethod) ? paymentMethod : 'UPI';

    const advanceHistory =
      cleanAdvance > 0
        ? [
            {
              amount: cleanAdvance,
              paymentMethod: cleanMethod,
              reference: (paymentReference || '').trim(),
              note: 'Initial booking advance',
              paidAt: new Date(),
              recordedBy: req.user._id || req.user.id
            }
          ]
        : [];

    const reservation = await Reservation.create({
      hostel: hostelId,
      room: requestedRoomIds[0],
      rooms: requestedRoomIds,
      isGroupBooking: resolvedIsGroup,
      groupName: cleanGroupName,
      groupType: cleanGroupType,
      reservationNumber,
      guest: existingGuest ? existingGuest._id : null,
      guestName: guestName.trim(),
      guestPhone: cleanPhone,
      guestEmail: (guestEmail || '').trim(),
      guestAddress: (guestAddress || '').trim(),
      guestCity: (guestCity || '').trim(),
      idProofType: (idProofType || '').trim(),
      idProofNumber: (idProofNumber || '').trim(),
      companyName: (companyName || '').trim(),
      gstin: (gstin || '').trim().toUpperCase(),
      checkInDate: inDate,
      checkOutDate: outDate,
      nights,
      adults: cleanAdults,
      children: cleanChildren,
      occupants: cleanAdults + cleanChildren,
      mealPlan: ['EP', 'CP', 'MAP', 'AP'].includes(mealPlan) ? mealPlan : 'EP',
      bookingSource: bookingSource || 'Phone Call',
      externalBookingRef: (externalBookingRef || '').trim(),
      expectedArrivalTime: (expectedArrivalTime || '').trim(),
      ...fin,
      extraChargesNote: (extraChargesNote || '').trim(),
      advancePaid: cleanAdvance,
      paymentMethod: cleanMethod,
      paymentReference: (paymentReference || '').trim(),
      advanceHistory,
      status: status === 'Tentative' ? 'Tentative' : 'Confirmed',
      holdUntil: holdUntil ? new Date(holdUntil) : null,
      specialRequests: (specialRequests || '').trim(),
      notes: (notes || '').trim(),
      createdBy: req.user._id || req.user.id
    });

    // Post-create race guard
    const postConflict = await findRoomReservationConflict(requestedRoomIds, inDate, outDate, reservation._id);
    if (postConflict) {
      await Reservation.deleteOne({ _id: reservation._id });
      return res.status(409).json({
        success: false,
        message: 'Room was just reserved by another booking for overlapping dates. Please refresh availability.'
      });
    }

    const populated = await Reservation.findById(reservation._id)
      .populate('room', ROOM_POPULATE_FIELDS)
      .populate('rooms', ROOM_POPULATE_FIELDS)
      .populate('hostel', HOSTEL_POPULATE_FIELDS)
      .populate('createdBy', 'name')
      .lean();

    if (populated) {
      triggerAutoReservationVoucher({
        hostelId: populated.hostel?._id || populated.hostel,
        reservation: populated
      });
    }

    res.status(201).json({ success: true, data: populated });
  } catch (err) {
    next(err);
  }
};

// @desc    Update an existing reservation (dates, room, guest, tariff, meal plan)
// @route   PUT /api/reservations/:id
// @access  Private
exports.updateReservation = async (req, res, next) => {
  try {
    const existing = await Reservation.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Reservation not found' });
    }
    await assertHostelAccess(req.user, existing.hostel, true);

    if (existing.status === 'Checked-In') {
      return res.status(400).json({ success: false, message: 'Checked-in reservations must be managed from Active Stays' });
    }

    const primaryRoomInput = req.body.room || existing.room;
    const roomsInput = req.body.rooms || (req.body.room ? [req.body.room] : existing.rooms);
    const requestedRoomIds = Array.from(
      new Set(
        [...(Array.isArray(roomsInput) ? roomsInput : []), primaryRoomInput]
          .filter(Boolean)
          .map((x) => x.toString())
      )
    );

    const inDate = req.body.checkInDate ? new Date(req.body.checkInDate) : existing.checkInDate;
    const outDate = req.body.checkOutDate ? new Date(req.body.checkOutDate) : existing.checkOutDate;
    if (isNaN(inDate.getTime()) || isNaN(outDate.getTime()) || outDate <= inDate) {
      return res.status(400).json({ success: false, message: 'Check-out date & time must be after check-in date & time' });
    }

    const roomDocs = await Room.find({ _id: { $in: requestedRoomIds } }).lean();
    if (roomDocs.length !== requestedRoomIds.length) {
      return res.status(404).json({ success: false, message: 'Selected room not found' });
    }
    for (const rd of roomDocs) {
      if (rd.hostel.toString() !== existing.hostel.toString()) {
        return res.status(400).json({ success: false, message: 'Room does not belong to this property' });
      }
      if (rd.status !== 'Active') {
        return res.status(400).json({ success: false, message: `Room ${rd.roomNumber} is currently ${rd.status}` });
      }
    }

    const nextStatus = req.body.status || existing.status;
    if (ACTIVE_RESERVATION_STATUSES.includes(nextStatus)) {
      const conflictingRes = await findRoomReservationConflict(requestedRoomIds, inDate, outDate, existing._id);
      if (conflictingRes) {
        return res.status(409).json({
          success: false,
          message: `Conflict with reservation ${conflictingRes.reservationNumber} (${conflictingRes.guestName}) for overlapping dates.`
        });
      }

      const conflictingStay = await Stay.findOne({
        room: { $in: requestedRoomIds },
        status: { $in: OPEN_STAY_STATUSES },
        checkInDate: { $lt: outDate },
        expectedCheckOutDate: { $gt: inDate }
      })
        .populate('room', 'roomNumber')
        .populate('guest', 'fullName')
        .lean();

      if (conflictingStay) {
        return res.status(409).json({
          success: false,
          message: `Room ${conflictingStay.room?.roomNumber || ''} is occupied by ${conflictingStay.guest?.fullName || 'a guest'} on overlapping dates.`
        });
      }
    }

    const nights = computeNights(inDate, outDate);
    const fin = resolveRoomPricingAndFinancials({
      requestedRoomIds,
      roomDocs,
      nights,
      pricingModeInput: req.body.pricingMode !== undefined ? req.body.pricingMode : existing.pricingMode,
      perRoomRateInput: req.body.perRoomRate,
      roomRatesInput: req.body.roomRates !== undefined ? req.body.roomRates : existing.roomRates,
      ratePerNightInput: req.body.ratePerNight !== undefined ? req.body.ratePerNight : existing.ratePerNight,
      roomSubtotalInput: req.body.roomSubtotal,
      totalAmountInput: req.body.totalAmount !== undefined ? req.body.totalAmount : existing.totalAmount,
      extraCharges: req.body.extraCharges !== undefined ? req.body.extraCharges : existing.extraCharges,
      discount: req.body.discount !== undefined ? req.body.discount : existing.discount,
      gstType: req.body.gstType !== undefined ? req.body.gstType : existing.gstType,
      gstRate: req.body.gstRate !== undefined ? req.body.gstRate : existing.gstRate
    });

    const prevAdvance = Math.max(0, Number(existing.advancePaid) || 0);
    const nextAdvance = req.body.advancePaid !== undefined
      ? Math.round(Math.max(0, Number(req.body.advancePaid) || 0) * 100) / 100
      : prevAdvance;

    if (nextAdvance > fin.totalAmount + 0.01) {
      return res.status(400).json({
        success: false,
        message: `Advance paid (₹${nextAdvance}) cannot exceed total booking amount (₹${fin.totalAmount})`
      });
    }

    const cleanMethod = req.body.paymentMethod && ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other'].includes(req.body.paymentMethod)
      ? req.body.paymentMethod
      : (existing.paymentMethod || 'UPI');
    const cleanRef = req.body.paymentReference !== undefined
      ? String(req.body.paymentReference || '').trim()
      : (existing.paymentReference || '');

    if (req.body.advancePaid !== undefined && Math.abs(nextAdvance - prevAdvance) > 0.009) {
      existing.advancePaid = nextAdvance;
      existing.paymentMethod = cleanMethod;
      existing.paymentReference = cleanRef;

      if (nextAdvance <= 0) {
        existing.advanceHistory = [];
      } else if (!Array.isArray(existing.advanceHistory) || existing.advanceHistory.length <= 1) {
        const firstEntry = existing.advanceHistory?.[0];
        existing.advanceHistory = [{
          amount: nextAdvance,
          paymentMethod: cleanMethod,
          reference: cleanRef,
          note: firstEntry?.note || 'Initial booking advance',
          paidAt: firstEntry?.paidAt || existing.createdAt || new Date(),
          recordedBy: firstEntry?.recordedBy || req.user._id || req.user.id
        }];
      } else if (nextAdvance > prevAdvance) {
        const diff = Math.round((nextAdvance - prevAdvance) * 100) / 100;
        existing.advanceHistory.push({
          amount: diff,
          paymentMethod: cleanMethod,
          reference: cleanRef,
          note: 'Advance adjusted during edit',
          paidAt: new Date(),
          recordedBy: req.user._id || req.user.id
        });
      } else {
        // Reduce from latest entries so advanceHistory sum matches nextAdvance
        let toReduce = Math.round((prevAdvance - nextAdvance) * 100) / 100;
        const updatedHist = existing.advanceHistory.map((h) => ({
          ...(typeof h.toObject === 'function' ? h.toObject() : h)
        }));
        for (let i = updatedHist.length - 1; i >= 0 && toReduce > 0.009; i--) {
          const curAmt = Number(updatedHist[i].amount) || 0;
          if (curAmt <= toReduce + 0.009) {
            toReduce = Math.round((toReduce - curAmt) * 100) / 100;
            updatedHist[i].amount = 0;
          } else {
            updatedHist[i].amount = Math.round((curAmt - toReduce) * 100) / 100;
            toReduce = 0;
          }
        }
        existing.advanceHistory = updatedHist.filter((h) => Number(h.amount) > 0);
      }
    } else if (req.body.paymentMethod !== undefined || req.body.paymentReference !== undefined) {
      existing.paymentMethod = cleanMethod;
      existing.paymentReference = cleanRef;
      if (Array.isArray(existing.advanceHistory) && existing.advanceHistory.length === 1) {
        existing.advanceHistory[0].paymentMethod = cleanMethod;
        existing.advanceHistory[0].reference = cleanRef;
      }
    }

    existing.room = requestedRoomIds[0];
    existing.rooms = requestedRoomIds;
    existing.isGroupBooking = requestedRoomIds.length > 1 || Boolean(req.body.isGroupBooking);
    if (existing.isGroupBooking) {
      if (req.body.groupName !== undefined) {
        existing.groupName = String(req.body.groupName).trim();
      } else if (!existing.groupName) {
        existing.groupName = `${(req.body.companyName || existing.companyName || req.body.guestName || existing.guestName || 'Guest').trim()}'s Group`;
      }
      if (req.body.groupType !== undefined && ALLOWED_GROUP_TYPES.includes(req.body.groupType)) {
        existing.groupType = req.body.groupType;
      } else if (!existing.groupType) {
        existing.groupType = (req.body.companyName || existing.companyName) ? 'Corporate' : 'Family';
      }
    } else {
      existing.groupName = '';
      existing.groupType = '';
    }
    existing.checkInDate = inDate;
    existing.checkOutDate = outDate;
    existing.nights = nights;

    const strFields = [
      'guestName', 'guestPhone', 'guestEmail', 'guestAddress', 'guestCity',
      'idProofType', 'idProofNumber', 'companyName', 'bookingSource',
      'externalBookingRef', 'expectedArrivalTime', 'extraChargesNote',
      'specialRequests', 'notes'
    ];
    for (const f of strFields) {
      if (req.body[f] !== undefined) existing[f] = String(req.body[f]).trim();
    }
    if (req.body.gstin !== undefined) existing.gstin = String(req.body.gstin).trim().toUpperCase();
    if (req.body.mealPlan && ['EP', 'CP', 'MAP', 'AP'].includes(req.body.mealPlan)) {
      existing.mealPlan = req.body.mealPlan;
    }
    if (req.body.adults !== undefined || req.body.children !== undefined) {
      existing.adults = Math.max(1, Number(req.body.adults ?? existing.adults) || 1);
      existing.children = Math.max(0, Number(req.body.children ?? existing.children) || 0);
      existing.occupants = existing.adults + existing.children;
    }
    const prevStatus = existing.status;
    if (['Confirmed', 'Tentative'].includes(nextStatus)) {
      existing.status = nextStatus;
    }

    Object.assign(existing, fin);
    await existing.save();

    const populated = await Reservation.findById(existing._id)
      .populate('room', ROOM_POPULATE_FIELDS)
      .populate('rooms', ROOM_POPULATE_FIELDS)
      .populate('hostel', HOSTEL_POPULATE_FIELDS)
      .populate('createdBy', 'name')
      .lean();

    if (populated && prevStatus !== 'Confirmed' && populated.status === 'Confirmed') {
      triggerAutoReservationVoucher({
        hostelId: populated.hostel?._id || populated.hostel,
        reservation: populated
      });
    }

    res.status(200).json({ success: true, data: populated });
  } catch (err) {
    next(err);
  }
};

// @desc    Record additional advance payment against reservation
// @route   POST /api/reservations/:id/advance
// @access  Private
exports.addReservationAdvance = async (req, res, next) => {
  try {
    const reservation = await Reservation.findById(req.params.id);
    if (!reservation) {
      return res.status(404).json({ success: false, message: 'Reservation not found' });
    }
    await assertHostelAccess(req.user, reservation.hostel, true);

    if (['Cancelled', 'No-Show', 'Checked-In'].includes(reservation.status)) {
      return res.status(400).json({ success: false, message: `Cannot add advance to a ${reservation.status} reservation` });
    }

    const amt = Number(req.body.amount) || 0;
    if (amt <= 0) {
      return res.status(400).json({ success: false, message: 'Advance amount must be greater than zero' });
    }

    const remaining = Math.max(0, (Number(reservation.totalAmount) || 0) - (Number(reservation.advancePaid) || 0));
    if (amt > remaining + 0.01) {
      return res.status(400).json({
        success: false,
        message: `Advance exceeds remaining balance of ₹${remaining}`
      });
    }

    const method = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other'].includes(req.body.paymentMethod)
      ? req.body.paymentMethod
      : 'UPI';
    const reference = (req.body.reference || '').trim();
    const note = (req.body.note || 'Additional advance payment').trim();

    reservation.advanceHistory.push({
      amount: amt,
      paymentMethod: method,
      reference,
      note,
      paidAt: new Date(),
      recordedBy: req.user._id || req.user.id
    });
    reservation.advancePaid = Math.round(((Number(reservation.advancePaid) || 0) + amt) * 100) / 100;
    reservation.paymentMethod = method;
    if (reference) reservation.paymentReference = reference;
    if (reservation.status === 'Tentative') {
      reservation.status = 'Confirmed';
    }

    await reservation.save();

    const populated = await Reservation.findById(reservation._id)
      .populate('room', ROOM_POPULATE_FIELDS)
      .populate('rooms', ROOM_POPULATE_FIELDS)
      .populate('hostel', HOSTEL_POPULATE_FIELDS)
      .populate('createdBy', 'name')
      .lean();

    res.status(200).json({ success: true, data: populated });
  } catch (err) {
    next(err);
  }
};

// @desc    Update reservation status (Confirmed, Tentative, Checked-In, Cancelled, No-Show)
// @route   PUT /api/reservations/:id/status
// @access  Private
exports.updateReservationStatus = async (req, res, next) => {
  try {
    const { status, cancellationReason, refundAmount } = req.body;
    if (!['Confirmed', 'Tentative', 'Checked-In', 'Cancelled', 'No-Show'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid reservation status' });
    }

    const reservation = await Reservation.findById(req.params.id);
    if (!reservation) {
      return res.status(404).json({ success: false, message: 'Reservation not found' });
    }
    await assertHostelAccess(req.user, reservation.hostel, true);

    // If re-confirming a Cancelled / No-Show reservation, re-verify no conflicts exist!
    if (ACTIVE_RESERVATION_STATUSES.includes(status) && !ACTIVE_RESERVATION_STATUSES.includes(reservation.status)) {
      const roomIds = Array.isArray(reservation.rooms) && reservation.rooms.length > 0 ? reservation.rooms : [reservation.room];
      const conflictRes = await findRoomReservationConflict(roomIds, reservation.checkInDate, reservation.checkOutDate, reservation._id);
      if (conflictRes) {
        return res.status(409).json({
          success: false,
          message: `Cannot re-activate: room is now reserved by ${conflictRes.guestName} (${conflictRes.reservationNumber}).`
        });
      }
      const conflictStay = await Stay.findOne({
        room: { $in: roomIds },
        status: { $in: OPEN_STAY_STATUSES },
        checkInDate: { $lt: reservation.checkOutDate },
        expectedCheckOutDate: { $gt: reservation.checkInDate }
      }).lean();
      if (conflictStay) {
        return res.status(409).json({
          success: false,
          message: 'Cannot re-activate: room is currently occupied for overlapping dates.'
        });
      }
    }

    reservation.status = status;
    if (status === 'Cancelled' || status === 'No-Show') {
      reservation.cancelledAt = new Date();
      if (cancellationReason !== undefined) {
        reservation.cancellationReason = String(cancellationReason).trim();
      }
      if (refundAmount !== undefined) {
        const cleanRefund = Math.max(0, Number(refundAmount) || 0);
        if (cleanRefund > (Number(reservation.advancePaid) || 0) + 0.01) {
          return res.status(400).json({
            success: false,
            message: `Refund amount (₹${cleanRefund}) cannot exceed advance paid (₹${reservation.advancePaid || 0})`
          });
        }
        reservation.refundAmount = cleanRefund;
      }
    } else if (status === 'Checked-In') {
      reservation.checkedInAt = new Date();
    }

    await reservation.save();

    const populated = await Reservation.findById(reservation._id)
      .populate('room', ROOM_POPULATE_FIELDS)
      .populate('rooms', ROOM_POPULATE_FIELDS)
      .populate('hostel', HOSTEL_POPULATE_FIELDS)
      .populate('createdBy', 'name')
      .lean();

    res.status(200).json({ success: true, data: populated });
  } catch (err) {
    next(err);
  }
};

// @desc    Delete reservation record
// @route   DELETE /api/reservations/:id
// @access  Private
exports.deleteReservation = async (req, res, next) => {
  try {
    const reservation = await Reservation.findById(req.params.id);
    if (!reservation) {
      return res.status(404).json({ success: false, message: 'Reservation not found' });
    }
    await assertHostelAccess(req.user, reservation.hostel, true);
    await Reservation.deleteOne({ _id: reservation._id });
    res.status(200).json({ success: true, message: 'Reservation deleted' });
  } catch (err) {
    next(err);
  }
};
