const mongoose = require('mongoose');
const Reservation = require('../models/Reservation');
const Stay = require('../models/Stay');
const Room = require('../models/Room');
const Guest = require('../models/Guest');
const { assertHostelAccess, getHostelFilter } = require('../utils/hostelAccess');

const ACTIVE_RESERVATION_STATUSES = ['Confirmed', 'Tentative'];
const OPEN_STAY_STATUSES = ['Upcoming', 'Active', 'Checkout Due', 'Overdue'];

const HOSTEL_POPULATE_FIELDS =
  'name logo address city pincode contactNumber email upiId upiPayeeName gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode checkInTime checkOutTime billTerms';
const ROOM_POPULATE_FIELDS = 'roomNumber roomType price24h price12h floor capacity status housekeepingStatus';

function computeNights(inDate, outDate) {
  const diffMs = outDate.getTime() - inDate.getTime();
  return Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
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
      Room.find(baseFilter).sort({ floor: 1, roomNumber: 1 }).lean(),
      Stay.find({
        ...baseFilter,
        status: { $in: OPEN_STAY_STATUSES },
        checkInDate: { $lt: end },
        expectedCheckOutDate: { $gt: start }
      })
        .populate('guest', 'fullName mobileNumber')
        .select('bookingNumber guest room checkInDate expectedCheckOutDate status totalAmount paidAmount')
        .lean(),
      Reservation.find({
        ...baseFilter,
        status: { $in: ['Confirmed', 'Tentative', 'Checked-In'] },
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
    const defaultCombinedRate = roomDocs.reduce((sum, r) => sum + (Number(r.price24h) || 0), 0);
    const fin = computeFinancials({
      nights,
      roomCount: 1, // ratePerNight represents combined per-night tariff when multi-room, or single-room rate
      ratePerNight: ratePerNight !== undefined && ratePerNight !== '' ? ratePerNight : defaultCombinedRate,
      roomSubtotalInput: roomSubtotal,
      totalAmountInput: totalAmount,
      extraCharges,
      discount,
      gstType,
      gstRate
    });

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
    const fin = computeFinancials({
      nights,
      roomCount: 1,
      ratePerNight: req.body.ratePerNight !== undefined ? req.body.ratePerNight : existing.ratePerNight,
      roomSubtotalInput: req.body.roomSubtotal,
      totalAmountInput: req.body.totalAmount !== undefined ? req.body.totalAmount : existing.totalAmount,
      extraCharges: req.body.extraCharges !== undefined ? req.body.extraCharges : existing.extraCharges,
      discount: req.body.discount !== undefined ? req.body.discount : existing.discount,
      gstType: req.body.gstType !== undefined ? req.body.gstType : existing.gstType,
      gstRate: req.body.gstRate !== undefined ? req.body.gstRate : existing.gstRate
    });

    if (existing.advancePaid > fin.totalAmount + 0.01) {
      return res.status(400).json({
        success: false,
        message: `New total (₹${fin.totalAmount}) cannot be lower than advance already received (₹${existing.advancePaid})`
      });
    }

    existing.room = requestedRoomIds[0];
    existing.rooms = requestedRoomIds;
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
