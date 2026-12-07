const mongoose = require('mongoose');
const Reservation = require('../models/Reservation');
const Stay = require('../models/Stay');
const Room = require('../models/Room');
const Hostel = require('../models/Hostel');

async function resolveAllowedHostelIds(user, requestedHostelId) {
  if (requestedHostelId && requestedHostelId !== 'all' && mongoose.Types.ObjectId.isValid(requestedHostelId)) {
    return [requestedHostelId];
  }
  if (user.role === 'admin') {
    const hostels = await Hostel.find({ owner: user.id }).select('_id').lean();
    return hostels.map(h => h._id);
  }
  if (user.hostel) {
    return [user.hostel];
  }
  return [];
}

// @desc    Get reservations
// @route   GET /api/reservations
// @access  Private
exports.getReservations = async (req, res, next) => {
  try {
    const { hostel, status } = req.query;
    const hostelIds = await resolveAllowedHostelIds(req.user, hostel);
    if (hostelIds.length === 0) {
      return res.status(200).json({ success: true, count: 0, data: [] });
    }

    const query = { hostel: { $in: hostelIds } };
    if (status && status !== 'All') {
      query.status = status;
    }

    const reservations = await Reservation.find(query)
      .populate('room', 'roomNumber roomType price24h floor')
      .populate('hostel', 'name logo address contactNumber email gstin')
      .sort({ checkInDate: 1 })
      .limit(300)
      .lean();

    res.status(200).json({ success: true, count: reservations.length, data: reservations });
  } catch (err) {
    next(err);
  }
};

// @desc    Create future reservation (with strict overlap check)
// @route   POST /api/reservations
// @access  Private
exports.createReservation = async (req, res, next) => {
  try {
    const {
      hostel: reqHostel,
      room: roomId,
      guestName,
      guestPhone,
      guestEmail,
      checkInDate,
      checkOutDate,
      occupants,
      totalAmount,
      advancePaid,
      paymentMethod,
      notes
    } = req.body;

    if (!roomId || !guestName || !guestPhone || !checkInDate || !checkOutDate) {
      return res.status(400).json({ success: false, message: 'Room, guest name, phone, check-in and check-out dates are required' });
    }

    const inDate = new Date(checkInDate);
    const outDate = new Date(checkOutDate);
    if (isNaN(inDate.getTime()) || isNaN(outDate.getTime()) || outDate <= inDate) {
      return res.status(400).json({ success: false, message: 'Check-out date must be after check-in date' });
    }

    const roomDoc = await Room.findById(roomId).lean();
    if (!roomDoc) {
      return res.status(404).json({ success: false, message: 'Room not found' });
    }
    const hostelId = reqHostel || roomDoc.hostel;

    // 1. Check overlapping Confirmed Reservations for the same room
    const conflictingRes = await Reservation.findOne({
      room: roomId,
      status: 'Confirmed',
      checkInDate: { $lt: outDate },
      checkOutDate: { $gt: inDate }
    }).lean();

    if (conflictingRes) {
      return res.status(409).json({
        success: false,
        message: `Room ${roomDoc.roomNumber} is already reserved (${conflictingRes.reservationNumber}) for ${conflictingRes.guestName} on overlapping dates.`
      });
    }

    // 2. Check overlapping Active/Due Stays for the same room
    const conflictingStay = await Stay.findOne({
      room: roomId,
      status: { $nin: ['Checked Out', 'Cancelled'] },
      checkInDate: { $lt: outDate },
      expectedCheckOutDate: { $gt: inDate }
    }).lean();

    if (conflictingStay) {
      return res.status(409).json({
        success: false,
        message: `Room ${roomDoc.roomNumber} is currently occupied/booked for overlapping dates.`
      });
    }

    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    const reservationNumber = `RES-${dateStamp}-${rand}`;

    const reservation = await Reservation.create({
      hostel: hostelId,
      room: roomId,
      reservationNumber,
      guestName: guestName.trim(),
      guestPhone: guestPhone.trim(),
      guestEmail: (guestEmail || '').trim(),
      checkInDate: inDate,
      checkOutDate: outDate,
      occupants: Math.max(1, Number(occupants) || 1),
      totalAmount: Math.max(0, Number(totalAmount) || 0),
      advancePaid: Math.max(0, Number(advancePaid) || 0),
      paymentMethod: paymentMethod || 'UPI',
      notes: (notes || '').trim(),
      createdBy: req.user.id
    });

    const populated = await Reservation.findById(reservation._id)
      .populate('room', 'roomNumber roomType price24h floor')
      .populate('hostel', 'name logo address contactNumber email gstin')
      .lean();

    res.status(201).json({ success: true, data: populated });
  } catch (err) {
    next(err);
  }
};

// @desc    Update reservation status (Checked-In, Cancelled, No-Show)
// @route   PUT /api/reservations/:id/status
// @access  Private
exports.updateReservationStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['Confirmed', 'Checked-In', 'Cancelled', 'No-Show'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid reservation status' });
    }

    const reservation = await Reservation.findByIdAndUpdate(
      req.params.id,
      { $set: { status } },
      { new: true }
    )
      .populate('room', 'roomNumber roomType price24h floor')
      .populate('hostel', 'name logo address contactNumber email gstin')
      .lean();

    if (!reservation) {
      return res.status(404).json({ success: false, message: 'Reservation not found' });
    }

    res.status(200).json({ success: true, data: reservation });
  } catch (err) {
    next(err);
  }
};
