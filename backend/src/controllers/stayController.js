const mongoose = require('mongoose');
const Stay = require('../models/Stay');
const Room = require('../models/Room');
const Payment = require('../models/Payment');
const Guest = require('../models/Guest');
const Hostel = require('../models/Hostel');
const Notification = require('../models/Notification');
const User = require('../models/User');
const Reservation = require('../models/Reservation');
const { findRoomReservationConflict } = require('./reservationController');
const { sendWebPushToUsers } = require('../config/webPush');
const { assertHostelAccess, getHostelFilter, userCanAccessHostel } = require('../utils/hostelAccess');
const { recordLedgerImpact } = require('../utils/ledgerHelper');
const { emitHotelEvent } = require('../services/realtimeHub');
const { ensureStayInvoiceNumber, ensureMergedInvoiceNumber } = require('../utils/invoiceSequence');
const { triggerAutoCheckInWelcome, triggerAutoCheckoutInvoice } = require('../services/whatsappAutoMessenger');

const OPEN_STATUSES = ['Upcoming', 'Active', 'Checkout Due', 'Overdue'];
const VALID_SPLIT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Wallet', 'Khata', 'Other'];

const getTodayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

const createHttpError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const validateSplitPaymentsTotal = (splitPayments, expectedTotal) => {
  if (!Array.isArray(splitPayments) || splitPayments.length === 0) return;
  let sum = 0;
  for (const sp of splitPayments) {
    const amt = Number(sp?.amount);
    if (!Number.isFinite(amt) || amt < 0) {
      throw createHttpError('Invalid split payment amount', 400);
    }
    if (amt > 0 && sp.paymentMethod && !VALID_SPLIT_METHODS.includes(sp.paymentMethod)) {
      throw createHttpError(`Invalid split payment method: ${sp.paymentMethod}`, 400);
    }
    if (amt > 0) sum += amt;
  }
  if (Math.abs(sum - expectedTotal) > 1) {
    throw createHttpError(`Split payment sum (₹${Math.round(sum * 100) / 100}) must match payment amount (₹${expectedTotal})`, 400);
  }
};

const roomOverlapFilter = (roomId, checkInDate, expectedCheckOutDate, excludeStayId) => {
  const filter = {
    room: roomId,
    status: { $in: OPEN_STATUSES },
    checkInDate: { $lt: expectedCheckOutDate },
    expectedCheckOutDate: { $gt: checkInDate }
  };
  if (excludeStayId) filter._id = { $ne: excludeStayId };
  return filter;
};

/**
 * Resolve recipients strictly belonging to THIS specific hotel property.
 * Prevents cross-property leakage so other hotel owners (role: 'admin') NEVER receive alerts of another hotel!
 */
const getHotelPropertyNotificationRecipients = async (hostelId, reqUser = null) => {
  const recipientIds = new Set();
  try {
    const rawId = typeof hostelId === 'object' && hostelId !== null
      ? (hostelId._id || hostelId)
      : hostelId;

    const hostelDoc = await Hostel.findById(rawId).select('name owner createdBy');
    if (hostelDoc?.owner) recipientIds.add(hostelDoc.owner.toString());
    if (hostelDoc?.createdBy) recipientIds.add(hostelDoc.createdBy.toString());

    // Staff / receptionists assigned strictly to THIS hotel
    const staff = await User.find({
      assignedHostel: rawId,
      isActive: { $ne: false }
    }, '_id').lean();
    staff.forEach(s => recipientIds.add(s._id.toString()));

    // User who performed the check-in / check-out
    if (reqUser?._id) {
      recipientIds.add(reqUser._id.toString());
    }

    return {
      recipientIds: Array.from(recipientIds),
      hostelDoc
    };
  } catch (err) {
    console.warn('Error resolving hotel notification recipients:', err.message);
    return { recipientIds: [], hostelDoc: null };
  }
};

exports.createStay = async (req, res, next) => {
  try {
    const {
      guest, room, checkInDate, expectedCheckOutDate, initialPaymentAmount,
      paymentMethod, splitPayments, durationOption, occupants, coGuests, commissionTo, commissionPhone, commissionAmount,
      isAlreadyCheckedOut, actualCheckOutDate
    } = req.body;

    let hostel = req.user.assignedHostel;

    if (req.user.role === 'admin' || req.user.role === 'superadmin') {
      if (!req.body.hostel) throw new Error('Hostel is required');
      await assertHostelAccess(req.user, req.body.hostel, true);
      hostel = req.body.hostel;
    } else {
      await assertHostelAccess(req.user, hostel, true);
    }

    if (!guest || !room || !checkInDate || !expectedCheckOutDate) {
      throw new Error('Guest, room, check-in and check-out dates are required');
    }

    const guestDoc = await Guest.findById(guest);
    if (!guestDoc) throw new Error('Guest not found');
    if (guestDoc.hostel.toString() !== hostel.toString()) {
      throw new Error('Guest does not belong to this property');
    }

    const coGuestIds = Array.isArray(coGuests) ? coGuests : [];
    if (coGuestIds.length > 0) {
      const coGuestDocs = await Guest.find({ _id: { $in: coGuestIds } });
      if (coGuestDocs.length !== coGuestIds.length) {
        throw new Error('One or more co-guests were not found');
      }
      for (const cg of coGuestDocs) {
        if (cg.hostel.toString() !== hostel.toString()) {
          throw new Error('Co-guest does not belong to this property');
        }
      }
    }

    const parsedCheckIn = new Date(checkInDate);
    if (isNaN(parsedCheckIn.getTime())) {
      throw new Error('Invalid check-in date');
    }

    let parsedExpectedOut = new Date(expectedCheckOutDate);
    if (isNaN(parsedExpectedOut.getTime()) || parsedExpectedOut <= parsedCheckIn) {
      // Auto-fallback: ensure expected checkout is at least 24 hours after check-in
      parsedExpectedOut = new Date(parsedCheckIn.getTime() + 24 * 60 * 60 * 1000);
    }

    const isPastCheckout = Boolean(isAlreadyCheckedOut);
    let parsedActualOut;
    if (isPastCheckout) {
      const candidateOut = actualCheckOutDate ? new Date(actualCheckOutDate) : parsedExpectedOut;
      parsedActualOut = (!isNaN(candidateOut.getTime()) && candidateOut > parsedCheckIn) ? candidateOut : parsedExpectedOut;
      parsedExpectedOut = parsedActualOut;
    }

    const overlapEnd = isPastCheckout && parsedActualOut ? parsedActualOut : parsedExpectedOut;
    const overlapping = await Stay.findOne(
      roomOverlapFilter(room, parsedCheckIn, overlapEnd)
    );
    if (overlapping) {
      throw createHttpError('The selected room is already booked for the requested dates.', 409);
    }

    const resConflict = await findRoomReservationConflict(room, parsedCheckIn, overlapEnd, req.body.reservationId);
    if (resConflict) {
      const err = new Error(
        `This room is reserved (${resConflict.reservationNumber}) for ${resConflict.guestName} on overlapping dates.`
      );
      err.statusCode = 409;
      throw err;
    }

    const roomDoc = await Room.findById(room);
    if (!roomDoc) throw new Error('Room not found');
    if (roomDoc.hostel.toString() !== hostel.toString()) {
      throw new Error('This room does not belong to the selected property');
    }
    if (!isPastCheckout && roomDoc.status !== 'Active') {
      throw new Error(`Room ${roomDoc.roomNumber} is not available (${roomDoc.status})`);
    }

    let totalAmount = Number(req.body.totalAmount) || 0;
    totalAmount = Math.max(0, totalAmount);
    const advance = Number(initialPaymentAmount) || 0;
    if (advance < 0 || !Number.isFinite(advance)) {
      throw createHttpError('Advance payment cannot be negative', 400);
    }
    if (advance > totalAmount + 0.01) {
      throw createHttpError('Advance payment cannot be more than the total amount', 400);
    }
    if (advance > 0) {
      validateSplitPaymentsTotal(splitPayments, advance);
    }

    const stay = await Stay.create({
      guest,
      coGuests: coGuestIds,
      hostel,
      room,
      checkInDate: parsedCheckIn,
      expectedCheckOutDate: parsedExpectedOut,
      actualCheckOutDate: parsedActualOut,
      status: isPastCheckout ? 'Checked Out' : 'Active',
      durationOption: durationOption || '24h',
      totalAmount,
      paidAmount: advance,
      occupants: occupants || 1,
      commissionTo: commissionTo || '',
      commissionPhone: (commissionPhone || '').trim(),
      commissionAmount: Number(commissionAmount) || 0,
      gstApplied: Boolean(req.body.gstApplied),
      gstType: req.body.gstType || 'none',
      gstRate: Number(req.body.gstRate) || 0,
      taxAmount: Number(req.body.taxAmount) || 0,
      companyName: (req.body.companyName || guestDoc.companyName || '').trim(),
      gstin: (req.body.gstin || guestDoc.gstin || '').trim().toUpperCase(),
      billingAddress: (req.body.billingAddress || guestDoc.address || '').trim(),
      createdBy: req.user._id
    });

    // If corporate details supplied during stay creation, sync with Guest profile
    if (req.body.companyName || req.body.gstin) {
      const gUpdate = {};
      if (req.body.companyName) gUpdate.companyName = req.body.companyName.trim();
      if (req.body.gstin) gUpdate.gstin = req.body.gstin.trim().toUpperCase();
      if (req.body.billingAddress && !guestDoc.address) gUpdate.address = req.body.billingAddress.trim();
      await Guest.findByIdAndUpdate(guestDoc._id, { $set: gUpdate });
    }

    // Double-check after create to shrink race window for double-booking
    const conflicts = await Stay.find(
      roomOverlapFilter(room, parsedCheckIn, overlapEnd, stay._id)
    );
    if (conflicts.length > 0) {
      await Stay.deleteOne({ _id: stay._id });
      throw new Error('The selected room is already booked for the requested dates.');
    }

    if (advance > 0) {
      const payDate = isPastCheckout && parsedActualOut ? parsedActualOut : new Date();
      if (Array.isArray(splitPayments) && splitPayments.length > 0) {
        for (const sp of splitPayments) {
          const spAmt = Number(sp.amount);
          if (spAmt > 0) {
            const pMethod = sp.paymentMethod || 'Cash';
            await Payment.create({
              stay: stay._id,
              guest,
              hostel,
              amount: spAmt,
              paymentMethod: pMethod,
              paymentDate: payDate,
              notes: sp.notes || 'Advance Payment',
              createdBy: req.user._id
            });
            await recordLedgerImpact({
              guestId: guest,
              hostelId: hostel,
              stayId: stay._id,
              amount: spAmt,
              paymentMethod: pMethod,
              description: sp.notes || `Advance payment (${pMethod}) for room check-in`,
              userId: req.user._id
            });
          }
        }
      } else {
        const pMethod = paymentMethod || 'Cash';
        await Payment.create({
          stay: stay._id,
          guest,
          hostel,
          amount: advance,
          paymentMethod: pMethod,
          paymentDate: payDate,
          createdBy: req.user._id
        });
        await recordLedgerImpact({
          guestId: guest,
          hostelId: hostel,
          stayId: stay._id,
          amount: advance,
          paymentMethod: pMethod,
          description: `Advance payment (${pMethod}) for room check-in`,
          userId: req.user._id
        });
      }
    }

    // 🛎️ Trigger New Check-In Notification strictly for THIS Property's Owner & Staff (Non-blocking background dispatch)
    setImmediate(async () => {
      try {
        const { recipientIds, hostelDoc } = await getHotelPropertyNotificationRecipients(hostel, req.user);

        const rNum = roomDoc?.roomNumber || 'Room';
        const gName = (guestDoc?.fullName || 'Guest').trim();
        const hName = hostelDoc?.name || 'Hotel';
        const advText = advance > 0 ? ` (Advance: ₹${Number(advance).toLocaleString('en-IN')})` : '';

        // 📲 1. Dispatch Background Web Push IMMEDIATELY (Wakes up mobile even when closed!)
        sendWebPushToUsers(Array.from(recipientIds), {
          title: `🛎️ New Check-In: Room ${rNum}`,
          body: `${hName} • ${gName} checked in (Tariff: ₹${Number(totalAmount).toLocaleString('en-IN')}${advText})`,
          icon: '/logo-192.png',
          badge: '/logo-192.png',
          tag: `checkin-${stay._id}`,
          vibrate: [250, 100, 250, 100, 250],
          data: {
            url: '/checkouts',
            stayId: stay._id.toString(),
            hotelName: hName
          }
        }).catch(err => console.error('[WebPush] Check-in push error:', err));

        // 📥 2. Save in-app notification records in batch (instant single DB operation)
        if (recipientIds && recipientIds.length > 0) {
          const notifs = recipientIds.map(recId => ({
            recipient: recId,
            hostel: hostelDoc ? hostelDoc._id : hostel,
            stay: stay._id,
            type: 'checkin',
            title: `🛎️ New Check-In at ${hName}`,
            message: `Room ${rNum} • ${gName} checked in! Tariff: ₹${Number(totalAmount).toLocaleString('en-IN')}${advText}`,
            metadata: {
              hotelName: hName,
              roomNumber: String(rNum),
              guestName: gName,
              guestPhone: guestDoc?.mobileNumber || '',
              totalAmount: Number(totalAmount) || 0,
              paidAmount: Number(advance) || 0,
              stayId: stay._id.toString()
            }
          }));
          await Notification.insertMany(notifs, { ordered: false }).catch(() => {});
        }
        emitHotelEvent({ hostelId: hostelDoc ? hostelDoc._id : hostel, type: 'checkin', notificationCreated: true });
      } catch (notifErr) {
        console.error('Failed to create check-in notification:', notifErr.message);
      }
    });

    if (req.body.reservationId && mongoose.Types.ObjectId.isValid(req.body.reservationId)) {
      await Reservation.findOneAndUpdate(
        { _id: req.body.reservationId, hostel, status: { $in: ['Confirmed', 'Tentative'] } },
        {
          $set: {
            status: 'Checked-In',
            checkedInAt: new Date(),
            linkedStay: stay._id,
            guest: guestDoc._id
          }
        }
      ).catch(() => {});
    }

    triggerAutoCheckInWelcome({
      hostelId: hostel,
      stay,
      guest: guestDoc,
      roomDocs: roomDoc ? [roomDoc] : []
    });

    const populatedStay = await Stay.findById(stay._id)
      .populate('guest', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
      .populate('coGuests', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
      .populate('room', 'roomNumber roomType price24h extraPerPerson24h')
      .populate('hostel', 'name logo address contactNumber email billTerms')
      .lean();

    res.status(201).json({ success: true, data: populatedStay || stay });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    next(error);
  }
};

// ---------------------------------------------------------------------------
// Helper: detect if a group's payments are skewed (e.g. leader has all advance)
// ---------------------------------------------------------------------------
const checkGroupNeedsRebalance = (items) => {
  if (!items || items.length <= 1) return false;
  const hasOverpaid = items.some(s => (Number(s.paidAmount) || 0) > (Number(s.totalAmount) || 0));
  const hasZeroTariffSkew = items.some(s => (Number(s.totalAmount) || 0) === 0) &&
    items.some(s => (Number(s.totalAmount) || 0) > 0);
  return hasOverpaid || hasZeroTariffSkew;
};

// ---------------------------------------------------------------------------
// Helper: evenly & proportionately distribute advance across rooms in a group
// Without inflating or overwriting valid multi-room Payment ledger documents
// ---------------------------------------------------------------------------
const autoRebalanceGroupStays = async (groupId) => {
  if (!groupId) return;
  try {
    const groupStays = await Stay.find({ groupId, status: { $ne: 'Cancelled' } }).lean();
    if (!groupStays || groupStays.length <= 1) return;

    if (!checkGroupNeedsRebalance(groupStays)) return;

    const stayIds = groupStays.map(s => s._id);
    const groupPayments = await Payment.find({
      stay: { $in: stayIds }
    }).lean();

    const totalPaid = groupPayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
    const totalStaysPaid = groupStays.reduce((acc, s) => acc + (Number(s.paidAmount) || 0), 0);
    let totalTariff = groupStays.reduce((acc, s) => acc + (Number(s.totalAmount) || 0), 0);

    // If stays already sum up to recorded payments and no room is overpaid or 0-tariff skewed, leave intact
    const hasOverpaid = groupStays.some(s => (Number(s.paidAmount) || 0) > (Number(s.totalAmount) || 0));
    const hasZeroTariffSkew = groupStays.some(s => (Number(s.totalAmount) || 0) === 0) && totalTariff > 0;
    if (!hasOverpaid && !hasZeroTariffSkew && Math.abs(totalStaysPaid - totalPaid) <= 1) {
      return;
    }

    // Rebalance totalAmount across rooms only if some room had 0 tariff skew
    if (hasZeroTariffSkew) {
      const baseTariff = Math.floor(totalTariff / groupStays.length);
      const remTariff = totalTariff % groupStays.length;
      for (let i = 0; i < groupStays.length; i++) {
        const newTariff = (i === groupStays.length - 1) ? baseTariff + remTariff : baseTariff;
        groupStays[i].totalAmount = newTariff;
        await Stay.findByIdAndUpdate(groupStays[i]._id, { $set: { totalAmount: newTariff } });
      }
    }

    // Use whichever payment total is authoritative without inventing extra Payment docs
    const effectiveTotalPaid = groupPayments.length > 0 ? totalPaid : totalStaysPaid;
    let allocated = 0;
    for (let i = 0; i < groupStays.length; i++) {
      const gs = groupStays[i];
      let newPaid = 0;
      if (effectiveTotalPaid >= totalTariff) {
        newPaid = Number(gs.totalAmount) || 0;
      } else if (totalTariff > 0) {
        if (i === groupStays.length - 1) {
          newPaid = Math.max(0, effectiveTotalPaid - allocated);
        } else {
          newPaid = Math.min(Number(gs.totalAmount) || 0, Math.round(((Number(gs.totalAmount) || 0) / totalTariff) * effectiveTotalPaid));
          allocated += newPaid;
        }
      }
      if (Number(gs.paidAmount) !== newPaid) {
        await Stay.findByIdAndUpdate(gs._id, { $set: { paidAmount: newPaid } });
      }
    }
  } catch (err) {
    console.warn('Auto-rebalance group stays error:', err.message);
  }
};

exports.getStays = async (req, res, next) => {
  try {
    const filter = await getHostelFilter(req.user, req.query.hostel);

    if (req.query.status) {
      if (req.query.status === 'open') {
        filter.status = { $in: ['Active', 'Checkout Due', 'Overdue'] };
      } else {
        filter.status = req.query.status;
      }
    }

    // Ultra-fast lightweight mode for background checkout bell / status polling
    if (req.query.lite === 'true') {
      const liteStays = await Stay.find(filter)
        .select('guest room hostel checkInDate expectedCheckOutDate status totalAmount paidAmount durationOption occupants')
        .populate('guest', 'fullName mobileNumber')
        .populate('room', 'roomNumber')
        .sort('-expectedCheckOutDate')
        .lean();
      return res.status(200).json({ success: true, count: liteStays.length, data: liteStays });
    }

    // Fast mobile/web Stays list mode (skips heavy ID images, coGuests & group rebalance writes)
    if (req.query.listMode === 'true') {
      const listStays = await Stay.find(filter)
        .select('guest hostel room checkInDate expectedCheckOutDate actualCheckOutDate status totalAmount paidAmount occupants groupId groupName groupTotalRooms gstApplied gstRate gstInvoiceNumber nonGstInvoiceNumber mergedGstInvoiceNumber mergedNonGstInvoiceNumber bookingNumber')
        .populate('guest', 'fullName mobileNumber')
        .populate('room', 'roomNumber roomType')
        .sort(req.query.status === 'Checked Out' ? '-actualCheckOutDate -expectedCheckOutDate' : '-expectedCheckOutDate')
        .limit(req.query.status === 'Checked Out' ? 300 : 1000)
        .lean();
      return res.status(200).json({ success: true, count: listStays.length, data: listStays });
    }

    // Fast Financial & Operating Reports mode (no group rebalance write-lock, compact fields, capped at latest 1500 stays)
    if (req.query.reports === 'true') {
      const reportStays = await Stay.find(filter)
        .select('guest coGuests hostel room checkInDate expectedCheckOutDate actualCheckOutDate status totalAmount paidAmount occupants commissionTo commissionAmount bookingNumber bookingSource gstApplied gstType gstRate taxAmount gstInvoiceNumber nonGstInvoiceNumber mergedGstInvoiceNumber mergedNonGstInvoiceNumber companyName gstin billingAddress charges createdBy createdAt')
        .populate('guest', 'fullName mobileNumber idProofType idProofNumber address companyName gstin isForeignGuest nationality passportNumber visaNumber cFormNumber cFormStatus')
        .populate('coGuests', 'fullName mobileNumber idProofType idProofNumber address isForeignGuest nationality passportNumber visaNumber cFormNumber cFormStatus')
        .populate('room', 'roomNumber roomType category')
        .populate('hostel', 'name gstin state stateCode invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq laundryEnabled restaurantPosEnabled')
        .populate('createdBy', 'name role')
        .sort('-checkInDate')
        .limit(1500)
        .lean();
      return res.status(200).json({ success: true, count: reportStays.length, data: reportStays });
    }

    let stayQuery = Stay.find(filter)
      .populate('guest', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
      .populate('coGuests', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
      .populate('room', 'roomNumber roomType price24h extraPerPerson24h')
      .populate('hostel', 'name logo address contactNumber email upiId upiPayeeName gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq billTerms autoApplyGstOnCheckin')
      .populate('createdBy', 'name role')
      .sort(req.query.status === 'Checked Out' ? '-actualCheckOutDate -expectedCheckOutDate' : '-expectedCheckOutDate');

    if (req.query.status === 'Checked Out') {
      stayQuery = stayQuery.limit(500);
    } else if (!req.query.limit || Number(req.query.limit) > 0) {
      stayQuery = stayQuery.limit(Math.min(2000, Math.max(100, Number(req.query.limit) || 1000)));
    }

    let stays = await stayQuery.lean();

    if ((!req.query.status || req.query.status === 'Active') && stays.some(s => s.groupId)) {
      const gIds = Array.from(new Set(stays.filter(s => s.groupId).map(s => s.groupId)));
      let rebalancedAny = false;
      for (const gId of gIds) {
        const groupItems = stays.filter(s => s.groupId === gId);
        if (checkGroupNeedsRebalance(groupItems)) {
          await autoRebalanceGroupStays(gId);
          rebalancedAny = true;
        }
      }
      if (rebalancedAny) {
        stays = await Stay.find(filter)
          .populate('guest', 'fullName mobileNumber idProofType idProofNumber address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
          .populate('coGuests', 'fullName mobileNumber idProofType idProofNumber address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
          .populate('room', 'roomNumber roomType category price24h extraPerPerson24h')
          .populate('hostel', 'name logo address contactNumber email upiId upiPayeeName gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq billTerms autoApplyGstOnCheckin')
          .populate('createdBy', 'name role')
          .sort('-expectedCheckOutDate')
          .lean();
      }
    }

    res.status(200).json({ success: true, count: stays.length, data: stays });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    next(error);
  }
};

const loadAuthorizedStay = async (req) => {
  const stay = await Stay.findById(req.params.id);
  if (!stay) {
    const err = new Error('Stay not found');
    err.statusCode = 404;
    throw err;
  }

  if (!(await userCanAccessHostel(req.user, stay.hostel))) {
    const err = new Error('Not authorized for this stay');
    err.statusCode = 403;
    throw err;
  }
  return stay;
};

const sendError = (res, next, error) => {
  if (error.statusCode) {
    return res.status(error.statusCode).json({ success: false, message: error.message });
  }
  return next(error);
};

// GET /api/stays/:id (Blazing fast parallel lookup)
exports.getStay = async (req, res, next) => {
  try {
    const stayId = req.params.id;
    let [stay, payments] = await Promise.all([
      Stay.findById(stayId)
        .populate('guest', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
        .populate('coGuests', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
        .populate('room', 'roomNumber roomType price24h extraPerPerson24h')
        .populate('hostel', 'name logo address contactNumber email upiId upiPayeeName gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq billTerms autoApplyGstOnCheckin')
        .lean(),
      Payment.find({ stay: stayId }).sort('paymentDate').lean()
    ]);

    if (!stay) {
      return res.status(404).json({ success: false, message: 'Stay not found' });
    }
    const hostelId = stay.hostel?._id || stay.hostel;
    if (!(await userCanAccessHostel(req.user, hostelId))) {
      return res.status(403).json({ success: false, message: 'Not authorized for this stay' });
    }

    if (stay.groupId) {
      await autoRebalanceGroupStays(stay.groupId);
      const refreshed = await Stay.findById(stayId)
        .populate('guest', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
        .populate('coGuests', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
        .populate('room', 'roomNumber roomType price24h extraPerPerson24h')
        .populate('hostel', 'name logo address contactNumber email upiId upiPayeeName gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq billTerms autoApplyGstOnCheckin')
        .lean();
      if (refreshed) stay = refreshed;
      payments = await Payment.find({ stay: stayId }).sort('paymentDate').lean();
    }

    res.status(200).json({ success: true, data: { stay, payments } });
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.addCharge = async (req, res, next) => {
  try {
    const stay = await loadAuthorizedStay(req);
    // 🔒 Enforce active subscription plan!
    await assertHostelAccess(req.user, stay.hostel, true);
    if (!OPEN_STATUSES.includes(stay.status)) throw new Error('Charges can only be added to a guest who is still staying');

    const items = req.body.charges && Array.isArray(req.body.charges) ? req.body.charges : [req.body];
    let totalAdded = 0;

    for (const item of items) {
      const { description, category } = item;
      const quantity = Math.max(1, Number(item.quantity) || 1);
      const rate = Number(item.rate);
      const amount = Number.isFinite(rate) && item.rate !== undefined && item.rate !== ''
        ? rate * quantity
        : Number(item.amount);

      if (!description || !String(description).trim()) throw new Error('Please enter what the charge is for');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Please enter a valid amount');

      stay.charges.push({
        description: String(description).trim(),
        category: category || 'Other',
        quantity,
        amount,
        addedBy: req.user._id
      });
      totalAdded += amount;
    }

    stay.additionalCharges = (stay.additionalCharges || 0) + totalAdded;
    stay.totalAmount += totalAdded;
    await stay.save();

    res.status(201).json({ success: true, data: stay });
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.removeCharge = async (req, res, next) => {
  try {
    const stay = await loadAuthorizedStay(req);
    await assertHostelAccess(req.user, stay.hostel, true);
    if (!OPEN_STATUSES.includes(stay.status)) throw new Error('Cannot edit charges of a checked-out stay');

    const charge = stay.charges.id(req.params.chargeId);
    if (!charge) throw new Error('Charge not found');

    const newTotal = Math.max(0, stay.totalAmount - charge.amount);
    if (newTotal + 0.01 < (Number(stay.paidAmount) || 0)) {
      throw new Error('Cannot remove charge: Paid amount would exceed remaining bill total');
    }

    stay.additionalCharges = Math.max(0, (stay.additionalCharges || 0) - charge.amount);
    stay.totalAmount = newTotal;
    charge.deleteOne();
    await stay.save();

    res.status(200).json({ success: true, data: stay });
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.addPayment = async (req, res, next) => {
  try {
    const stay = await loadAuthorizedStay(req);
    // 🔒 Enforce active subscription plan!
    await assertHostelAccess(req.user, stay.hostel, true);
    if (stay.status === 'Cancelled') throw new Error('Stay is cancelled');

    const amount = Number(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Please enter a valid amount');

    const balance = stay.totalAmount - stay.paidAmount;
    if (amount > balance + 0.01) throw new Error(`Amount is more than the balance due (₹${Math.max(0, balance)})`);

    const updated = await Stay.findOneAndUpdate(
      {
        _id: stay._id,
        status: { $ne: 'Cancelled' },
        $expr: {
          $lte: [{ $add: ['$paidAmount', amount] }, { $add: ['$totalAmount', 0.01] }]
        }
      },
      { $inc: { paidAmount: amount } },
      { new: true }
    );

    if (!updated) {
      const err = new Error('Could not record payment — balance may have changed. Please refresh and try again.');
      err.statusCode = 409;
      throw err;
    }

    const splitPayments = req.body.splitPayments;
    if (Array.isArray(splitPayments) && splitPayments.length > 0) {
      for (const sp of splitPayments) {
        const spAmt = Number(sp.amount);
        if (spAmt > 0) {
          const pMethod = sp.paymentMethod || 'Cash';
          await Payment.create({
            stay: stay._id,
            guest: stay.guest,
            hostel: stay.hostel,
            amount: spAmt,
            paymentMethod: pMethod,
            notes: sp.notes || req.body.notes || 'Payment',
            createdBy: req.user._id
          });
          await recordLedgerImpact({
            guestId: stay.guest,
            hostelId: stay.hostel,
            stayId: stay._id,
            amount: spAmt,
            paymentMethod: pMethod,
            description: sp.notes || req.body.notes || `Stay payment (${pMethod})`,
            userId: req.user._id
          });
        }
      }
    } else {
      const pMethod = req.body.paymentMethod || 'Cash';
      await Payment.create({
        stay: stay._id,
        guest: stay.guest,
        hostel: stay.hostel,
        amount,
        paymentMethod: pMethod,
        notes: req.body.notes,
        createdBy: req.user._id
      });
      await recordLedgerImpact({
        guestId: stay.guest,
        hostelId: stay.hostel,
        stayId: stay._id,
        amount,
        paymentMethod: pMethod,
        description: req.body.notes || `Stay payment (${pMethod})`,
        userId: req.user._id
      });
    }

    res.status(201).json({ success: true, data: updated });
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.checkout = async (req, res, next) => {
  try {
    const stay = await loadAuthorizedStay(req);
    // 🔒 Enforce active subscription plan for checkout!
    await assertHostelAccess(req.user, stay.hostel, true);
    if (!OPEN_STATUSES.includes(stay.status)) throw new Error('Stay is already checked out or cancelled');

    const additionalCharges = Number(req.body.additionalCharges) || 0;
    const checkoutPayment = Number(req.body.checkoutPayment) || 0;
    const { paymentMethod, splitPayments, additionalChargesNote } = req.body;

    if (checkoutPayment < 0 || !Number.isFinite(checkoutPayment)) {
      throw new Error('Invalid payment amount');
    }

    // Apply checkout charges first (on the in-memory doc), then compute required payment
    if (req.body.chargesList && Array.isArray(req.body.chargesList) && req.body.chargesList.length > 0) {
      let totalNewCharges = 0;
      for (const charge of req.body.chargesList) {
        const amt = Number(charge.amount) || 0;
        if (amt > 0) {
          stay.charges.push({
            description: (charge.reason && charge.reason.trim()) || 'Extra charge',
            category: 'Other',
            quantity: 1,
            amount: amt,
            addedBy: req.user._id
          });
          totalNewCharges += amt;
        }
      }
      stay.additionalCharges = (stay.additionalCharges || 0) + totalNewCharges;
      stay.totalAmount += totalNewCharges;
    } else if (additionalCharges > 0) {
      stay.charges.push({
        description: (additionalChargesNote && additionalChargesNote.trim()) || 'Checkout charges',
        category: 'Other',
        quantity: 1,
        amount: additionalCharges,
        addedBy: req.user._id
      });
      stay.additionalCharges = (stay.additionalCharges || 0) + additionalCharges;
      stay.totalAmount += additionalCharges;
    }

    const rawBalanceDue = stay.totalAmount - stay.paidAmount;
    if (rawBalanceDue > 0) {
      if (checkoutPayment > rawBalanceDue + 0.01) {
        throw new Error('Payment is more than the balance due');
      }

      // Require full settlement (matches frontend CheckoutModal)
      if (checkoutPayment + 0.01 < rawBalanceDue) {
        throw new Error(`Full payment required to checkout. Balance due: ₹${Math.max(0, rawBalanceDue)}`);
      }
    } else {
      if (checkoutPayment > 0.01) {
        throw new Error('No additional payment is required for this stay');
      }
    }

    const actualOut = req.body.actualCheckOutDate ? new Date(req.body.actualCheckOutDate) : new Date();
    const resolvedActualOut = isNaN(actualOut.getTime()) ? new Date() : actualOut;

    // Atomic status flip — prevents double checkout
    const flipped = await Stay.findOneAndUpdate(
      { _id: stay._id, status: { $in: OPEN_STATUSES } },
      {
        $set: {
          status: 'Checked Out',
          actualCheckOutDate: resolvedActualOut,
          charges: stay.charges,
          additionalCharges: stay.additionalCharges,
          totalAmount: stay.totalAmount,
          paidAmount: stay.paidAmount + checkoutPayment
        }
      },
      { new: true }
    );

    if (!flipped) {
      throw new Error('Stay is already checked out or cancelled');
    }

    if (checkoutPayment > 0) {
      if (Array.isArray(splitPayments) && splitPayments.length > 0) {
        for (const sp of splitPayments) {
          const spAmt = Number(sp.amount);
          if (spAmt > 0) {
            const pMethod = sp.paymentMethod || 'Cash';
            await Payment.create({
              stay: stay._id,
              guest: stay.guest,
              hostel: stay.hostel,
              amount: spAmt,
              paymentMethod: pMethod,
              paymentDate: resolvedActualOut,
              notes: sp.notes || 'Checkout Payment',
              createdBy: req.user._id
            });
            await recordLedgerImpact({
              guestId: stay.guest,
              hostelId: stay.hostel,
              stayId: stay._id,
              amount: spAmt,
              paymentMethod: pMethod,
              description: sp.notes || `Checkout payment (${pMethod})`,
              userId: req.user._id
            });
          }
        }
      } else {
        const pMethod = paymentMethod || 'Cash';
        await Payment.create({
          stay: stay._id,
          guest: stay.guest,
          hostel: stay.hostel,
          amount: checkoutPayment,
          paymentMethod: pMethod,
          paymentDate: resolvedActualOut,
          createdBy: req.user._id
        });
        await recordLedgerImpact({
          guestId: stay.guest,
          hostelId: stay.hostel,
          stayId: stay._id,
          amount: checkoutPayment,
          paymentMethod: pMethod,
          description: `Checkout payment (${pMethod})`,
          userId: req.user._id
        });
      }
    }

    // Assign official sequential GST / Non-GST invoice number on checkout if not yet assigned
    try {
      await ensureStayInvoiceNumber({ stayId: flipped._id, gstEnabled: Boolean(flipped.gstApplied) });
    } catch (seqErr) {
      console.warn('Invoice sequence assignment warning on checkout:', seqErr.message);
    }

    const [payments, populated] = await Promise.all([
      Payment.find({ stay: stay._id }).sort('paymentDate').lean(),
      Stay.findById(flipped._id)
        .populate('guest', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
        .populate('coGuests', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
        .populate('room', 'roomNumber roomType category price24h extraPerPerson24h')
        .populate('hostel', 'name logo address contactNumber email upiId upiPayeeName gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq billTerms autoApplyGstOnCheckin')
        .lean()
    ]);

    // 🚪 Trigger Check-Out Notification strictly for THIS Property's Owner & Staff (Non-blocking background dispatch)
    setImmediate(async () => {
      try {
        const { recipientIds, hostelDoc } = await getHotelPropertyNotificationRecipients(stay.hostel, req.user);

        const rNum = populated?.room?.roomNumber || 'Room';
        const gName = (populated?.guest?.fullName || 'Guest').trim();
        const hName = hostelDoc?.name || 'Hotel';
        const settledAmount = Number(checkoutPayment) || 0;
        const settText = settledAmount > 0 ? ` • Settled ₹${settledAmount.toLocaleString('en-IN')}` : ' • Settled';

        // 📲 1. Dispatch Background Web Push IMMEDIATELY (Wakes up mobile even when closed!)
        sendWebPushToUsers(Array.from(recipientIds), {
          title: `🚪 Check-Out: Room ${rNum}`,
          body: `${hName} • Room ${rNum} checked out by ${gName}${settText}`,
          icon: '/logo-192.png',
          badge: '/logo-192.png',
          tag: `checkout-${stay._id}`,
          vibrate: [250, 100, 250, 100, 250],
          data: {
            url: '/checkouts',
            stayId: stay._id.toString(),
            hotelName: hName
          }
        }).catch(err => console.error('[WebPush] Checkout push error:', err));

        // 📥 2. Save in-app notification records in batch (instant single DB operation)
        if (recipientIds && recipientIds.length > 0) {
          const chkNotifs = recipientIds.map(recId => ({
            recipient: recId,
            hostel: hostelDoc ? hostelDoc._id : stay.hostel,
            stay: stay._id,
            type: 'checkout',
            title: `🚪 Check-Out: ${hName}`,
            message: `Room ${rNum} checked out by ${gName}${settText}`,
            metadata: {
              hotelName: hName,
              roomNumber: String(rNum),
              guestName: gName,
              guestPhone: populated?.guest?.mobileNumber || '',
              totalAmount: Number(stay.totalAmount) || 0,
              paidAmount: settledAmount,
              stayId: stay._id.toString()
            }
          }));
          await Notification.insertMany(chkNotifs, { ordered: false }).catch(() => {});
        }
        emitHotelEvent({ hostelId: hostelDoc ? hostelDoc._id : stay.hostel, type: 'checkout', notificationCreated: true });
      } catch (notifErr) {
        console.error('Failed to create check-out notification:', notifErr.message);
      }
    });

    triggerAutoCheckoutInvoice({
      hostelId: stay.hostel,
      stay: populated || flipped,
      payments,
      settledAmount: Number(checkoutPayment) || 0
    });

    res.status(200).json({ success: true, data: populated || flipped, payments });
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.extendStay = async (req, res, next) => {
  try {
    const stay = await loadAuthorizedStay(req);
    await assertHostelAccess(req.user, stay.hostel, true);
    if (!OPEN_STATUSES.includes(stay.status)) throw new Error('Only a guest who is still staying can be extended');

    const { newCheckOutDate, extensionPayment, paymentMethod, splitPayments } = req.body;
    const newOutDate = new Date(newCheckOutDate);
    if (isNaN(newOutDate.getTime())) throw new Error('Invalid new checkout date');

    const oldOutDate = new Date(stay.expectedCheckOutDate);
    if (newOutDate <= oldOutDate) throw new Error('New checkout date must be after current checkout date');

    // Proper interval overlap vs other open stays on this room
    const overlapping = await Stay.findOne(
      roomOverlapFilter(stay.room, stay.checkInDate, newOutDate, stay._id)
    );
    if (overlapping) throw new Error('Cannot extend. Room is booked by another guest for the requested dates.');

    const extResConflict = await findRoomReservationConflict(stay.room, oldOutDate, newOutDate);
    if (extResConflict) {
      const err = new Error(
        `Cannot extend. Room is reserved (${extResConflict.reservationNumber}) for ${extResConflict.guestName} on those dates.`
      );
      err.statusCode = 409;
      throw err;
    }

    const additionalCost = Math.max(0, Number(req.body.additionalRent) || 0);
    const pay = Math.max(0, Number(extensionPayment) || 0);
    const currentDue = Math.max(0, stay.totalAmount + additionalCost - stay.paidAmount);
    if (pay > currentDue + 0.01) {
      throw new Error('Payment is more than the balance due');
    }

    const oldStatus = stay.status;
    stay.totalAmount += additionalCost;
    stay.expectedCheckOutDate = newOutDate;
    if (stay.status === 'Overdue' || stay.status === 'Checkout Due') stay.status = 'Active';

    const stamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const note = `[${stamp}] Stay extended till ${newOutDate.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}. Extra rent: ₹${additionalCost}.`;
    stay.notes = stay.notes ? `${stay.notes}\n${note}` : note;

    // Save stay dates FIRST and check post-save overlap BEFORE recording payments or mutating ledger
    await stay.save();

    const conflicts = await Stay.find(
      roomOverlapFilter(stay.room, stay.checkInDate, newOutDate, stay._id)
    );
    if (conflicts.length > 0) {
      stay.expectedCheckOutDate = oldOutDate;
      stay.totalAmount -= additionalCost;
      stay.status = oldStatus;
      await stay.save();
      throw new Error('Cannot extend. Room is booked by another guest for the requested dates.');
    }

    if (pay > 0) {
      stay.paidAmount += pay;
      await stay.save();
      if (Array.isArray(splitPayments) && splitPayments.length > 0) {
        for (const sp of splitPayments) {
          const spAmt = Number(sp.amount);
          if (spAmt > 0) {
            const pMethod = sp.paymentMethod || 'Cash';
            await Payment.create({
              stay: stay._id,
              guest: stay.guest,
              hostel: stay.hostel,
              amount: spAmt,
              paymentMethod: pMethod,
              notes: sp.notes || 'Extension Payment',
              createdBy: req.user._id
            });
            await recordLedgerImpact({
              guestId: stay.guest,
              hostelId: stay.hostel,
              stayId: stay._id,
              amount: spAmt,
              paymentMethod: pMethod,
              description: sp.notes || `Extension payment (${pMethod})`,
              userId: req.user._id
            });
          }
        }
      } else {
        const pMethod = paymentMethod || 'Cash';
        await Payment.create({
          stay: stay._id,
          guest: stay.guest,
          hostel: stay.hostel,
          amount: pay,
          paymentMethod: pMethod,
          createdBy: req.user._id
        });
        await recordLedgerImpact({
          guestId: stay.guest,
          hostelId: stay.hostel,
          stayId: stay._id,
          amount: pay,
          paymentMethod: pMethod,
          description: `Extension payment (${pMethod})`,
          userId: req.user._id
        });
      }
    }

    res.status(200).json({ success: true, data: stay });
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.shiftRoom = async (req, res, next) => {
  try {
    const stay = await loadAuthorizedStay(req);
    await assertHostelAccess(req.user, stay.hostel, true);
    if (!OPEN_STATUSES.includes(stay.status)) throw new Error('Can only shift a guest who is still staying');

    const { newRoomId, reason } = req.body;
    const priceAdjustment = Number(req.body.priceAdjustment) || 0;

    const newRoom = await Room.findById(newRoomId);
    if (!newRoom) throw new Error('New room not found');
    if (newRoom.hostel.toString() !== stay.hostel.toString()) {
      throw new Error('Cannot shift to a room in a different property');
    }
    if (newRoom._id.toString() === stay.room.toString()) {
      throw new Error('Guest is already in this room');
    }
    if (newRoom.status !== 'Active') {
      throw new Error(`Room ${newRoom.roomNumber} is not available (${newRoom.status})`);
    }

    const nowMs = Date.now();
    const outMs = new Date(stay.expectedCheckOutDate).getTime();
    const shiftRangeStart = stay.status === 'Upcoming'
      ? stay.checkInDate
      : new Date(Math.min(nowMs, outMs));
    const shiftRangeEnd = stay.status === 'Upcoming'
      ? stay.expectedCheckOutDate
      : new Date(Math.max(outMs, nowMs + 60 * 60 * 1000));

    const overlapping = await Stay.findOne(
      roomOverlapFilter(newRoomId, shiftRangeStart, shiftRangeEnd, stay._id)
    );
    if (overlapping) throw createHttpError('New room is already booked for these dates', 409);

    const shiftResConflict = await findRoomReservationConflict(newRoomId, shiftRangeStart, shiftRangeEnd);
    if (shiftResConflict) {
      const err = new Error(
        `New room is reserved (${shiftResConflict.reservationNumber}) for ${shiftResConflict.guestName} during these dates.`
      );
      err.statusCode = 409;
      throw err;
    }

    const oldRoom = await Room.findById(stay.room);
    const oldRoomNumber = oldRoom ? oldRoom.roomNumber : 'Unknown';
    const previousRoomId = stay.room;

    stay.roomHistory.push({
      fromRoom: stay.room,
      toRoom: newRoom._id,
      fromRoomNumber: oldRoomNumber,
      toRoomNumber: newRoom.roomNumber,
      reason: reason || '',
      priceAdjustment,
      shiftedBy: req.user._id
    });

    stay.room = newRoom._id;
    if (priceAdjustment) {
      const nextTotal = Math.max(0, stay.totalAmount + priceAdjustment);
      if (nextTotal + 0.01 < (Number(stay.paidAmount) || 0)) {
        throw new Error('Cannot apply price adjustment: Paid amount would exceed remaining bill total');
      }
      stay.totalAmount = nextTotal;
    }

    const shiftNote = `[${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}] Shifted from Room ${oldRoomNumber} to ${newRoom.roomNumber}. Reason: ${reason || 'N/A'}. Price Adjustment: ₹${priceAdjustment}.`;
    stay.notes = stay.notes ? `${stay.notes}\n${shiftNote}` : shiftNote;

    await stay.save();

    const conflicts = await Stay.find(
      roomOverlapFilter(newRoomId, shiftRangeStart, stay.expectedCheckOutDate, stay._id)
    );
    if (conflicts.length > 0) {
      stay.room = previousRoomId;
      if (priceAdjustment) stay.totalAmount = Math.max(0, stay.totalAmount - priceAdjustment);
      stay.roomHistory.pop();
      await stay.save();
      throw new Error('New room is already booked for these dates');
    }

    res.status(200).json({ success: true, data: stay });
  } catch (error) {
    sendError(res, next, error);
  }
};

// @desc    Official Cancellation with Full/Partial Refund & Accounting Ledger Update
// @route   POST /api/stays/:id/cancel-refund
// @access  Private (Admin, Superadmin, Receptionist)
exports.cancelAndRefundStay = async (req, res, next) => {
  try {
    const stay = await loadAuthorizedStay(req);
    await assertHostelAccess(req.user, stay.hostel, true);

    if (stay.status === 'Cancelled') {
      return res.status(400).json({ success: false, message: 'This stay is already cancelled' });
    }
    if (stay.status === 'Checked Out') {
      return res.status(400).json({ success: false, message: 'Checked out stay cannot be cancelled. Use an expense entry for refund.' });
    }

    const {
      cancellationReason,
      refundAmount: rawRefund,
      cancellationCharge: rawCharge,
      refundPaymentMethod,
      markRoomDirty
    } = req.body;

    const totalPaid = Math.max(0, Number(stay.paidAmount) || 0);
    let refundAmount = Math.max(0, Number(rawRefund) || 0);
    let cancellationCharge = Math.max(0, Number(rawCharge) || 0);

    // If neither was explicitly specified, default to 100% full refund
    if (rawRefund === undefined && rawCharge === undefined) {
      refundAmount = totalPaid;
      cancellationCharge = 0;
    } else if (rawRefund !== undefined && rawCharge === undefined) {
      cancellationCharge = Math.max(0, Math.round((totalPaid - refundAmount) * 100) / 100);
    } else if (rawCharge !== undefined && rawRefund === undefined) {
      refundAmount = Math.max(0, Math.round((totalPaid - cancellationCharge) * 100) / 100);
    }

    // Safety check: refund cannot exceed paid amount
    if (refundAmount > totalPaid + 0.01) {
      return res.status(400).json({
        success: false,
        message: `Refund amount (₹${refundAmount}) cannot exceed total paid amount (₹${totalPaid})`
      });
    }

    const pMethod = refundPaymentMethod || 'Cash';
    const now = new Date();

    // 1. Update Stay record
    stay.status = 'Cancelled';
    stay.actualCheckOutDate = now;
    stay.cancelledAt = now;
    stay.cancelledBy = req.user._id;
    stay.cancellationReason = (cancellationReason || 'Guest requested cancellation').trim();
    stay.cancellationCharge = cancellationCharge;
    stay.refundAmount = refundAmount;
    stay.refundPaymentMethod = pMethod;
    stay.notes = (stay.notes ? stay.notes + ' | ' : '') +
      `[Cancelled on ${now.toLocaleString('en-IN')}: Refunded ₹${refundAmount} via ${pMethod}, Cancellation Fee: ₹${cancellationCharge}. Reason: ${stay.cancellationReason}]`;

    await stay.save();

    // 2. Mark Room status & Housekeeping (only if explicitly requested by user)
    if (stay.room && markRoomDirty === true) {
      await Room.findByIdAndUpdate(stay.room, { $set: { housekeepingStatus: 'dirty' } }).catch(() => {});
    }

    // 3. Create Official Refund Expense if refundAmount > 0 and not a non-cash Khata/Wallet credit
    let refundExpense = null;
    const roomDoc = await Room.findById(stay.room).select('roomNumber');
    const guestDocForRefund = await Guest.findById(stay.guest).select('fullName');
    const rNum = roomDoc?.roomNumber || 'Room';
    const gName = guestDocForRefund?.fullName || 'Guest';

    if (refundAmount > 0 && pMethod !== 'Khata' && pMethod !== 'Wallet') {
      try {
        const Expense = require('../models/Expense');

        refundExpense = await Expense.create({
          hostel: stay.hostel,
          title: `Refund: Room ${rNum} (${gName})`,
          category: 'Guest Refund',
          amount: refundAmount,
          paymentMethod: pMethod,
          expenseDate: now,
          notes: `Booking cancellation refund for Stay #${stay._id.toString().slice(-6).toUpperCase()}. Reason: ${stay.cancellationReason}`,
          createdBy: req.user._id
        });

        // 4. Record to today's Daily Register (रोकड़ बही) immediately
        try {
          const DailyRegister = require('../models/DailyRegister');
          const istToday = getTodayIST();

          let reg = await DailyRegister.findOne({ hostel: stay.hostel, date: istToday });
          if (reg) {
            const nextSrNo = reg.entries.length > 0
              ? Math.max(...reg.entries.map(e => e.srNo || 0)) + 1
              : 1;

            reg.entries.push({
              srNo: nextSrNo,
              roomNo: String(rNum),
              bid: `REF-${stay._id.toString().slice(-6).toUpperCase()}`,
              guestName: `${gName} (CANCELLATION REFUND)`,
              cashAmount: 0,
              cardAmount: 0,
              onlineAmount: 0,
              foodCashAmount: 0,
              expenseTitle: `Refund: Rm ${rNum} (${stay.cancellationReason})`,
              expenseAmount: refundAmount,
              expenseCategory: 'Guest Refund',
              paymentMode: pMethod,
              notes: `Refund of ₹${refundAmount} via ${pMethod}. Cancellation charge: ₹${cancellationCharge}`,
              source: 'cancellation_refund',
              relatedExpense: refundExpense._id,
              relatedStay: stay._id
            });
            reg.lastUpdatedBy = req.user._id;
            await reg.save();
          }
        } catch (regErr) {
          console.warn('[cancelAndRefundStay] DailyRegister direct sync warning:', regErr.message);
        }
      } catch (expErr) {
        console.error('[cancelAndRefundStay] Expense creation error:', expErr);
      }
    }

    // 5. If refund is to Wallet or Khata, credit guest ledger balance
    if (stay.guest && refundAmount > 0 && (pMethod === 'Wallet' || pMethod === 'Khata')) {
      try {
        const GuestLedger = require('../models/GuestLedger');
        const guestDoc = await Guest.findById(stay.guest);
        if (guestDoc) {
          guestDoc.ledgerBalance = Math.round(((Number(guestDoc.ledgerBalance) || 0) + refundAmount) * 100) / 100;
          await guestDoc.save();
          await GuestLedger.create({
            guest: guestDoc._id,
            hostel: stay.hostel,
            stay: stay._id,
            entryType: 'REFUND',
            amount: refundAmount,
            balanceAfter: guestDoc.ledgerBalance,
            paymentMethod: pMethod,
            description: `Cancellation refund: ₹${refundAmount} (${pMethod}) for Room ${rNum}`,
            createdBy: req.user._id
          });
        }
      } catch (lErr) {
        console.warn('[cancelAndRefundStay] Ledger credit error:', lErr.message);
      }
    }

    // 6. Update multi-room group count if applicable
    if (stay.groupId) {
      const remainingCount = await Stay.countDocuments({
        groupId: stay.groupId,
        _id: { $ne: stay._id },
        status: { $ne: 'Cancelled' }
      });
      await Stay.updateMany(
        { groupId: stay.groupId },
        { $set: { groupTotalRooms: remainingCount } }
      ).catch(() => {});
    }

    // 6. Push notification to Hotel Property Staff & Owner
    try {
      const { recipientIds, hostelDoc } = await getHotelPropertyNotificationRecipients(stay.hostel, req.user);
      const roomDoc = await Room.findById(stay.room).select('roomNumber');
      const guestDoc = await Guest.findById(stay.guest).select('fullName');
      const rNum = roomDoc?.roomNumber || 'Room';
      const gName = (guestDoc?.fullName || 'Guest').trim();
      const hName = hostelDoc?.name || 'Hotel';

      sendWebPushToUsers(Array.from(recipientIds), {
        title: `🚫 Cancelled & Refunded: Room ${rNum}`,
        body: `${hName} • Room ${rNum} cancelled for ${gName} • Refunded: ₹${refundAmount.toLocaleString('en-IN')} (${pMethod})`,
        icon: '/logo-192.png',
        badge: '/logo-192.png',
        tag: `cancel-${stay._id}`,
        vibrate: [250, 100, 250],
        data: { url: '/receptionist/rooms' }
      }).catch(() => {});

      for (const recId of recipientIds) {
        try {
          await Notification.create({
            recipient: recId,
            hostel: stay.hostel,
            stay: stay._id,
            type: 'checkout',
            title: `🚫 Cancelled & Refunded: Room ${rNum}`,
            message: `${hName} • Room ${rNum} cancelled for ${gName} • Refunded: ₹${refundAmount.toLocaleString('en-IN')} (${pMethod})`,
            metadata: {
              hotelName: hName,
              roomNumber: rNum,
              guestName: gName,
              refundAmount,
              cancellationCharge,
              stayId: stay._id.toString()
            }
          });
        } catch (_) {}
      }
    } catch (_) {}

    res.status(200).json({
      success: true,
      message: `Booking cancelled successfully! Refund of ₹${refundAmount.toLocaleString('en-IN')} recorded via ${pMethod}.`,
      data: {
        stayId: stay._id,
        status: stay.status,
        totalPaid,
        refundAmount,
        cancellationCharge,
        refundPaymentMethod: pMethod,
        expenseId: refundExpense?._id || null
      }
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

// @desc    Delete or cancel a stay entry (Mistake correction)
// @route   DELETE /api/stays/:id?mode=history_only|full
// @access  Private (Admin, Superadmin, Receptionist)
exports.deleteStay = async (req, res, next) => {
  try {
    const stay = await loadAuthorizedStay(req);
    await assertHostelAccess(req.user, stay.hostel, true);

    const mode = (req.query.mode || req.body?.mode || 'full').toLowerCase();

    if (mode === 'history_only' || mode === 'soft') {
      // MODE 1: Only remove stay from history / active list, but PRESERVE financial ledger records & payments
      stay.status = 'Cancelled';
      stay.notes = (stay.notes ? stay.notes + ' | ' : '') + `[Cancelled by ${req.user.name || req.user.email} on ${new Date().toLocaleString('en-IN')}]`;
      await stay.save();

      // Clean notifications for this stay
      await Notification.deleteMany({ stay: stay._id }).catch(() => {});

      if (stay.groupId) {
        const remainingCount = await Stay.countDocuments({
          groupId: stay.groupId,
          _id: { $ne: stay._id },
          status: { $ne: 'Cancelled' }
        });
        await Stay.updateMany(
          { groupId: stay.groupId },
          { $set: { groupTotalRooms: remainingCount } }
        ).catch(() => {});
      }

      return res.status(200).json({
        success: true,
        mode: 'history_only',
        message: 'Stay successfully removed from active history. Financial transactions were preserved.'
      });
    }

    // MODE 2: Complete Wipeout (Delete stay + all payments + revert ledger + cleanup)
    // 0. Safety Net: Archive entire stay and related records in DeletedArchive before wiping
    try {
      const { archiveDeletedRecord } = require('../utils/archiveHelper');
      const GuestLedger = require('../models/GuestLedger');
      const LaundryOrder = require('../models/LaundryOrder');
      const [allPayments, allLedgers, allLaundry] = await Promise.all([
        Payment.find({ stay: stay._id }).lean().catch(() => []),
        GuestLedger.find({ stay: stay._id }).lean().catch(() => []),
        LaundryOrder.find({ stay: stay._id }).lean().catch(() => [])
      ]);
      await archiveDeletedRecord({
        modelName: 'Stay',
        originalDoc: stay,
        relatedData: {
          payments: allPayments,
          ledgerEntries: allLedgers,
          laundryOrders: allLaundry
        },
        user: req.user,
        reason: req.body?.reason || req.query?.reason || 'deleteStay API'
      });
    } catch (archiveErr) {
      console.warn('[deleteStay] Archive safety net warning:', archiveErr.message);
    }

    // 1. Revert any Ledger entries (Wallet / Khata) created for this stay accurately by direction
    try {
      const GuestLedger = require('../models/GuestLedger');
      const ledgerEntries = await GuestLedger.find({ stay: stay._id });
      for (const entry of ledgerEntries) {
        if (entry.guest && entry.amount) {
          const gDoc = await Guest.findById(entry.guest);
          if (gDoc) {
            const isCreditEntry = ['DEPOSIT', 'REFUND', 'REVERSAL'].includes(entry.entryType);
            const delta = isCreditEntry ? -Number(entry.amount) : Number(entry.amount);
            gDoc.ledgerBalance = Math.round(((Number(gDoc.ledgerBalance) || 0) + delta) * 100) / 100;
            await gDoc.save().catch(() => {});
          }
        }
      }
      await GuestLedger.deleteMany({ stay: stay._id }).catch(() => {});
    } catch (ledgerErr) {
      console.warn('[deleteStay] Ledger reversal warning:', ledgerErr.message);
    }

    // 2. Delete all payments associated with this stay
    await Payment.deleteMany({ stay: stay._id }).catch(() => {});

    // 3. Delete laundry orders & unlink/cancel room-folio restaurant orders if any
    try {
      const LaundryOrder = require('../models/LaundryOrder');
      await LaundryOrder.deleteMany({ stay: stay._id }).catch(() => {});
      const RestaurantOrder = require('../models/RestaurantOrder');
      await RestaurantOrder.updateMany(
        { stay: stay._id, paymentStatus: 'Charged to Room' },
        { $set: { paymentStatus: 'Cancelled', stay: null, notes: 'Auto-cancelled: linked stay deleted' } }
      ).catch(() => {});
    } catch (_) {}

    // 4. Delete notifications & revert any linked Reservation back to Confirmed
    await Notification.deleteMany({ stay: stay._id }).catch(() => {});
    await Reservation.updateMany(
      { linkedStay: stay._id, status: 'Checked-In' },
      { $set: { status: 'Confirmed' }, $unset: { linkedStay: '', checkedInAt: '' } }
    ).catch(() => {});

    // 5. Delete the stay document itself
    await stay.deleteOne();

    if (stay.groupId) {
      const remainingCount = await Stay.countDocuments({
        groupId: stay.groupId,
        status: { $ne: 'Cancelled' }
      });
      await Stay.updateMany(
        { groupId: stay.groupId },
        { $set: { groupTotalRooms: remainingCount } }
      ).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      mode: 'full',
      message: 'Stay and all associated financial & ledger records completely wiped out.'
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

// PUT /api/stays/:id - Edit Stay & Guest details
exports.updateStay = async (req, res, next) => {
  try {
    const stay = await loadAuthorizedStay(req);
    await assertHostelAccess(req.user, stay.hostel, true);

    const {
      checkInDate,
      expectedCheckOutDate,
      actualCheckOutDate,
      totalAmount,
      occupants,
      commissionTo,
      commissionPhone,
      commissionAmount,
      notes,
      guestData,
      payments: editedPayments,
      newPayment
    } = req.body;

    // 1. Validate Dates & Room Overlap BEFORE mutating any documents
    const prevCheckInMs = new Date(stay.checkInDate).getTime();
    const prevOutMs = new Date(stay.expectedCheckOutDate).getTime();

    if (checkInDate) {
      const parsedIn = new Date(checkInDate);
      if (isNaN(parsedIn.getTime())) throw createHttpError('Invalid check-in date', 400);
      stay.checkInDate = parsedIn;
    }

    if (expectedCheckOutDate) {
      const parsedOut = new Date(expectedCheckOutDate);
      if (isNaN(parsedOut.getTime())) throw createHttpError('Invalid expected check-out date', 400);
      stay.expectedCheckOutDate = parsedOut;
    }

    if (new Date(stay.expectedCheckOutDate) <= new Date(stay.checkInDate)) {
      throw createHttpError('Expected check-out date must be after check-in date', 400);
    }

    if (
      OPEN_STATUSES.includes(stay.status) &&
      (new Date(stay.checkInDate).getTime() !== prevCheckInMs || new Date(stay.expectedCheckOutDate).getTime() !== prevOutMs)
    ) {
      const roomId = stay.room?._id || stay.room;
      const overlap = await Stay.findOne(roomOverlapFilter(roomId, stay.checkInDate, stay.expectedCheckOutDate, stay._id));
      if (overlap) throw createHttpError('Selected room is already booked for the updated dates', 409);
      const resConflict = await findRoomReservationConflict(roomId, stay.checkInDate, stay.expectedCheckOutDate);
      if (resConflict) {
        throw createHttpError(`Selected room has reservation (${resConflict.reservationNumber}) for ${resConflict.guestName}`, 409);
      }
    }

    if (actualCheckOutDate !== undefined) {
      if (actualCheckOutDate) {
        const parsedActual = new Date(actualCheckOutDate);
        if (!isNaN(parsedActual.getTime())) {
          stay.actualCheckOutDate = parsedActual;
        }
      } else {
        stay.actualCheckOutDate = undefined;
      }
    }

    if (totalAmount !== undefined && totalAmount !== '') {
      const amt = Number(totalAmount);
      if (Number.isFinite(amt) && amt >= 0) {
        stay.totalAmount = amt;
      }
    }

    if (occupants !== undefined) {
      const occ = Number(occupants);
      if (Number.isFinite(occ) && occ >= 1) {
        stay.occupants = occ;
      }
    }

    if (commissionTo !== undefined) stay.commissionTo = commissionTo;
    if (commissionPhone !== undefined) stay.commissionPhone = (commissionPhone || '').trim();
    if (commissionAmount !== undefined) stay.commissionAmount = Number(commissionAmount) || 0;
    if (notes !== undefined) stay.notes = notes;
    if (req.body.companyName !== undefined) stay.companyName = (req.body.companyName || '').trim();
    if (req.body.gstin !== undefined) stay.gstin = (req.body.gstin || '').trim().toUpperCase();
    if (req.body.billingAddress !== undefined) stay.billingAddress = (req.body.billingAddress || '').trim();
    if (req.body.gstApplied !== undefined) stay.gstApplied = Boolean(req.body.gstApplied);
    if (req.body.gstRate !== undefined) stay.gstRate = Number(req.body.gstRate) || 0;
    if (req.body.gstType !== undefined) stay.gstType = req.body.gstType;
    if (req.body.taxAmount !== undefined) stay.taxAmount = Number(req.body.taxAmount) || 0;

    // Pre-validate payment changes so we never leave partial Payment mutations if paidAmount > totalAmount
    const existingStayPayments = await Payment.find({ stay: stay._id }).lean();
    let projectedPaidTotal = existingStayPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    if (Array.isArray(editedPayments)) {
      for (const ep of editedPayments) {
        if (!ep._id) continue;
        const orig = existingStayPayments.find(x => String(x._id) === String(ep._id));
        if (orig && ep.amount !== undefined) {
          const nextAmt = Number(ep.amount);
          if (!Number.isFinite(nextAmt) || nextAmt < 0) throw createHttpError('Invalid edited payment amount', 400);
          projectedPaidTotal += (nextAmt - (Number(orig.amount) || 0));
        }
      }
    }
    if (newPayment && Number(newPayment.amount) > 0) {
      validateSplitPaymentsTotal(newPayment.splitPayments, Number(newPayment.amount));
      projectedPaidTotal += Number(newPayment.amount);
    }
    const checkPaid = (existingStayPayments.length > 0 || (Array.isArray(editedPayments) && editedPayments.length > 0) || (newPayment && Number(newPayment.amount) > 0))
      ? projectedPaidTotal
      : (Number(stay.paidAmount) || 0);
    if (checkPaid > stay.totalAmount + 0.01) {
      throw createHttpError(`Paid amount (₹${checkPaid}) cannot exceed stay total (₹${stay.totalAmount})`, 400);
    }

    await stay.save();

    // Sync corporate company details with Guest profile if provided
    if (req.body.companyName || req.body.gstin) {
      const gUpdate = {};
      if (req.body.companyName) gUpdate.companyName = (req.body.companyName || '').trim();
      if (req.body.gstin) gUpdate.gstin = (req.body.gstin || '').trim().toUpperCase();
      if (req.body.billingAddress) gUpdate.address = (req.body.billingAddress || '').trim();
      if (stay.guest) {
        await Guest.findByIdAndUpdate(stay.guest, { $set: gUpdate });
      }
    }

    // 2. Update Associated Guest if guestData provided
    if (guestData && typeof guestData === 'object' && stay.guest) {
      const allowedGuestFields = [
        'fullName', 'mobileNumber', 'idProofType', 'idProofNumber',
        'idProofImage', 'idProofImageBack', 'address', 'gender', 'dateOfBirth',
        'companyName', 'gstin'
      ];
      const guestUpdate = {};
      for (const field of allowedGuestFields) {
        if (guestData[field] !== undefined) {
          guestUpdate[field] = guestData[field];
        }
      }
      if (Object.keys(guestUpdate).length > 0) {
        await Guest.findByIdAndUpdate(stay.guest, { $set: guestUpdate });
      }
    }

    // 3. Update Payments & Mode (with Wallet/Khata ledger reconciliation)
    if (Array.isArray(editedPayments)) {
      for (const p of editedPayments) {
        if (!p._id) continue;
        const existing = await Payment.findOne({ _id: p._id, stay: stay._id });
        if (existing) {
          const oldAmt = Number(existing.amount) || 0;
          const oldMethod = existing.paymentMethod || 'Cash';
          const newAmt = p.amount !== undefined && Number.isFinite(Number(p.amount)) && Number(p.amount) >= 0 ? Number(p.amount) : oldAmt;
          const newMethod = p.paymentMethod || oldMethod;

          if ((oldMethod === 'Wallet' || oldMethod === 'Khata' || newMethod === 'Wallet' || newMethod === 'Khata') && (oldAmt !== newAmt || oldMethod !== newMethod)) {
            if (oldMethod === 'Wallet' || oldMethod === 'Khata') {
              await recordLedgerImpact({
                guestId: stay.guest,
                hostelId: stay.hostel,
                stayId: stay._id,
                amount: -oldAmt,
                paymentMethod: oldMethod,
                description: `Reversed ${oldMethod} payment via Edit Stay`,
                userId: req.user._id
              });
            }
            if (newMethod === 'Wallet' || newMethod === 'Khata') {
              await recordLedgerImpact({
                guestId: stay.guest,
                hostelId: stay.hostel,
                stayId: stay._id,
                amount: newAmt,
                paymentMethod: newMethod,
                description: `Updated ${newMethod} payment via Edit Stay`,
                userId: req.user._id
              });
            }
          }

          existing.amount = newAmt;
          existing.paymentMethod = newMethod;
          if (p.notes !== undefined) existing.notes = p.notes;
          await existing.save();
        }
      }
    }

    if (newPayment && Number(newPayment.amount) > 0) {
      if (Array.isArray(newPayment.splitPayments) && newPayment.splitPayments.length > 0) {
        for (const sp of newPayment.splitPayments) {
          const spAmt = Number(sp.amount);
          if (spAmt > 0) {
            const spMethod = sp.paymentMethod || 'Cash';
            await Payment.create({
              stay: stay._id,
              guest: stay.guest,
              hostel: stay.hostel,
              amount: spAmt,
              paymentMethod: spMethod,
              notes: sp.notes || newPayment.notes || 'Recorded via Edit (Mixed)',
              createdBy: req.user._id
            });
            await recordLedgerImpact({
              guestId: stay.guest,
              hostelId: stay.hostel,
              stayId: stay._id,
              amount: spAmt,
              paymentMethod: spMethod,
              description: sp.notes || newPayment.notes || `Edit Stay payment (${spMethod})`,
              userId: req.user._id
            });
          }
        }
      } else {
        const pMethod = newPayment.paymentMethod || 'Cash';
        await Payment.create({
          stay: stay._id,
          guest: stay.guest,
          hostel: stay.hostel,
          amount: Number(newPayment.amount),
          paymentMethod: pMethod,
          notes: newPayment.notes || 'Recorded via Edit',
          createdBy: req.user._id
        });
        await recordLedgerImpact({
          guestId: stay.guest,
          hostelId: stay.hostel,
          stayId: stay._id,
          amount: Number(newPayment.amount),
          paymentMethod: pMethod,
          description: newPayment.notes || `Edit Stay payment (${pMethod})`,
          userId: req.user._id
        });
      }
    }

    // Recalculate and sync stay.paidAmount from actual payments (preserve prepaid OTA paidAmount when no Payment docs exist)
    const payTotal = await Payment.aggregate([
      { $match: { stay: stay._id } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);
    if (payTotal.length > 0 || (Array.isArray(editedPayments) && editedPayments.length > 0) || (newPayment && Number(newPayment.amount) > 0)) {
      stay.paidAmount = payTotal.length > 0 ? payTotal[0].total : 0;
    }
    await stay.save();

    // Return fresh populated stay
    const updatedStay = await Stay.findById(stay._id)
      .populate('guest', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
      .populate('coGuests', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
      .populate('room', 'roomNumber price24h extraPerPerson24h')
      .populate('hostel', 'name logo address contactNumber email upiId upiPayeeName gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq billTerms autoApplyGstOnCheckin');

    res.status(200).json({
      success: true,
      message: 'Stay, Guest, and Payment details updated successfully',
      data: updatedStay
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

// @desc    Get aggregated list of all brokers / auto drivers / agents with contact and commission totals
// @route   GET /api/stays/brokers/summary
// @access  Private (Staff, Admin, SuperAdmin)
exports.getBrokersSummary = async (req, res, next) => {
  try {
    const hostelFilter = await getHostelFilter(req.user, req.query.hostel);

    let matchQuery = {
      ...hostelFilter,
      $or: [
        { commissionTo: { $exists: true, $ne: '' } },
        { commissionPhone: { $exists: true, $ne: '' } }
      ]
    };

    const stays = await Stay.find(matchQuery)
      .populate('guest', 'fullName mobileNumber')
      .populate('room', 'roomNumber')
      .populate('hostel', 'name')
      .sort({ createdAt: -1 })
      .lean();

    const brokerMap = {};

    for (const s of stays) {
      const rawName = (s.commissionTo || '').trim();
      const rawPhone = (s.commissionPhone || '').trim();
      if (!rawName && !rawPhone) continue;

      const lowerName = rawName.toLowerCase();
      const invalidNames = ['none', 'na', 'n/a', 'no', '0', 'self', 'direct', '-', 'nil', 'null', 'false'];
      if (!rawPhone && invalidNames.includes(lowerName)) continue;

      // Group key: prefer normalized 10-digit phone, otherwise lowercase name
      const cleanPhoneDigits = rawPhone.replace(/\D/g, '').slice(-10);
      const key = cleanPhoneDigits ? `p_${cleanPhoneDigits}` : `n_${lowerName}`;

      if (!brokerMap[key]) {
        brokerMap[key] = {
          name: rawName || 'Auto / Agent',
          phone: rawPhone || '',
          totalStays: 0,
          totalCommission: 0,
          totalRevenue: 0,
          lastActive: s.createdAt || s.checkInDate,
          hostels: [],
          hostelNames: [],
          recentStays: []
        };
      }

      const b = brokerMap[key];
      if (rawName && (!b.name || b.name === 'Auto / Agent') && !invalidNames.includes(lowerName)) {
        b.name = rawName;
      }
      if (rawPhone && !b.phone) b.phone = rawPhone;
      b.totalStays += 1;
      b.totalBookings = b.totalStays;
      b.totalCommission += (Number(s.commissionAmount) || 0);
      b.totalRevenue += (Number(s.totalAmount) || 0);
      b.totalHotelRevenue = b.totalRevenue;

      const hId = s.hostel?._id ? s.hostel._id.toString() : (s.hostel ? s.hostel.toString() : '');
      const hName = s.hostel?.name || '';
      if (hId && !b.hostels.includes(hId)) {
        b.hostels.push(hId);
      }
      if (hName && !b.hostelNames.includes(hName)) {
        b.hostelNames.push(hName);
      }

      const stayDate = s.checkInDate || s.createdAt;
      if (stayDate && new Date(stayDate) > new Date(b.lastActive)) {
        b.lastActive = stayDate;
      }

      if (b.recentStays.length < 8) {
        b.recentStays.push({
          stayId: s._id,
          bookingNumber: s.bookingNumber,
          guestName: s.guest?.fullName || 'Guest',
          guestPhone: s.guest?.mobileNumber || '',
          roomNumber: s.room?.roomNumber || '—',
          checkInDate: s.checkInDate || s.createdAt,
          commission: Number(s.commissionAmount) || 0,
          totalAmount: Number(s.totalAmount) || 0,
          hostelName: s.hostel?.name || ''
        });
      }
    }

    const brokersList = Object.values(brokerMap).sort((a, b) => b.totalStays - a.totalStays);

    res.status(200).json({
      success: true,
      data: {
        totalBrokers: brokersList.length,
        totalCommission: brokersList.reduce((acc, b) => acc + b.totalCommission, 0),
        totalCommissionPaid: brokersList.reduce((acc, b) => acc + b.totalCommission, 0),
        totalBookings: brokersList.reduce((acc, b) => acc + b.totalStays, 0),
        totalBookingsReferred: brokersList.reduce((acc, b) => acc + b.totalStays, 0),
        totalHotelRevenue: brokersList.reduce((acc, b) => acc + b.totalRevenue, 0),
        brokers: brokersList
      }
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

// ===========================================================================
// GROUP BOOKINGS (Multi-Room Corporate & Family Check-In / Management / Checkout)
// ===========================================================================

/**
 * @desc    Check-in multiple rooms simultaneously under a single Group Folio
 * @route   POST /api/stays/group-checkin
 * @access  Private (Receptionist, Admin, Superadmin)
 */
exports.createGroupStay = async (req, res, next) => {
  try {
    const {
      rooms, primaryGuest, groupName, groupType, checkInDate, expectedCheckOutDate,
      durationOption, initialPaymentAmount, paymentMethod, splitPayments,
      gstApplied, gstType, gstRate, companyName, gstin, billingAddress,
      commissionTo, commissionPhone, commissionAmount, notes,
      isAlreadyCheckedOut, actualCheckOutDate
    } = req.body;

    let hostel = req.user.assignedHostel;
    if (req.user.role === 'admin' || req.user.role === 'superadmin') {
      if (!req.body.hostel && Array.isArray(rooms) && rooms.length > 0) {
        const firstRoomId = rooms[0].room || rooms[0].roomId;
        const firstRoomDoc = await Room.findById(firstRoomId).select('hostel');
        if (firstRoomDoc?.hostel) {
          req.body.hostel = firstRoomDoc.hostel;
        }
      }
      if (!req.body.hostel) throw new Error('Hostel is required');
      await assertHostelAccess(req.user, req.body.hostel, true);
      hostel = req.body.hostel;
    } else {
      await assertHostelAccess(req.user, hostel, true);
    }

    if (!Array.isArray(rooms) || rooms.length === 0) {
      throw new Error('At least one room must be selected for group check-in');
    }

    if (!primaryGuest || !primaryGuest.fullName || !primaryGuest.mobileNumber) {
      throw new Error('Primary booker full name and mobile number are required');
    }

    const parsedCheckIn = new Date(checkInDate);
    if (isNaN(parsedCheckIn.getTime())) {
      throw new Error('Invalid check-in date');
    }

    let parsedExpectedOut = new Date(expectedCheckOutDate);
    if (isNaN(parsedExpectedOut.getTime()) || parsedExpectedOut <= parsedCheckIn) {
      parsedExpectedOut = new Date(parsedCheckIn.getTime() + 24 * 60 * 60 * 1000);
    }

    const isPastCheckout = Boolean(isAlreadyCheckedOut);
    let parsedActualOut;
    if (isPastCheckout) {
      const candidateOut = actualCheckOutDate ? new Date(actualCheckOutDate) : parsedExpectedOut;
      parsedActualOut = (!isNaN(candidateOut.getTime()) && candidateOut > parsedCheckIn) ? candidateOut : parsedExpectedOut;
      parsedExpectedOut = parsedActualOut;
    }

    // 1. Validate all rooms and check for overlapping reservations
    const roomIds = rooms.map(r => r.room || r.roomId);
    const uniqueRoomIds = new Set(roomIds.map(id => id.toString()));
    if (uniqueRoomIds.size !== roomIds.length) {
      throw new Error('Duplicate rooms selected in the group');
    }

    const roomDocs = await Room.find({ _id: { $in: roomIds } });
    if (roomDocs.length !== roomIds.length) {
      throw new Error('One or more selected rooms were not found');
    }

    const overlapEnd = isPastCheckout && parsedActualOut ? parsedActualOut : parsedExpectedOut;

    for (const rDoc of roomDocs) {
      if (rDoc.hostel.toString() !== hostel.toString()) {
        throw new Error(`Room ${rDoc.roomNumber} does not belong to this property`);
      }
      if (!isPastCheckout && rDoc.status !== 'Active') {
        throw new Error(`Room ${rDoc.roomNumber} is currently not available (${rDoc.status})`);
      }
      const overlapping = await Stay.findOne(
        roomOverlapFilter(rDoc._id, parsedCheckIn, overlapEnd)
      );
      if (overlapping) {
        throw new Error(`Room ${rDoc.roomNumber} is already booked for the selected dates`);
      }
      const grpResConflict = await findRoomReservationConflict(rDoc._id, parsedCheckIn, overlapEnd, req.body.reservationId);
      if (grpResConflict) {
        const err = new Error(
          `Room ${rDoc.roomNumber} is reserved (${grpResConflict.reservationNumber}) for ${grpResConflict.guestName} on the selected dates`
        );
        err.statusCode = 409;
        throw err;
      }
    }

    // 2. Resolve / Create Primary Guest (strictly scoped to current hostel)
    let primaryGuestDoc;
    if (primaryGuest._id) {
      primaryGuestDoc = await Guest.findOne({ _id: primaryGuest._id, hostel });
    }
    if (!primaryGuestDoc && primaryGuest.mobileNumber) {
      primaryGuestDoc = await Guest.findOne({
        mobileNumber: primaryGuest.mobileNumber.trim(),
        hostel
      });
    }

    const primaryGuestPayload = {
      fullName: (primaryGuest.fullName || '').trim(),
      mobileNumber: primaryGuest.mobileNumber ? String(primaryGuest.mobileNumber).trim() : undefined,
      email: primaryGuest.email ? primaryGuest.email.trim() : undefined,
      idProofType: primaryGuest.idProofType || 'Aadhaar',
      idProofNumber: primaryGuest.idProofNumber ? primaryGuest.idProofNumber.trim() : '',
      idProofImage: primaryGuest.idProofImage || '',
      idProofImageBack: primaryGuest.idProofImageBack || '',
      address: (primaryGuest.address || billingAddress || '').trim(),
      gender: primaryGuest.gender || '',
      dateOfBirth: primaryGuest.dateOfBirth || '',
      companyName: (companyName || primaryGuest.companyName || '').trim(),
      gstin: (gstin || primaryGuest.gstin || '').trim().toUpperCase(),
      hostel
    };

    if (primaryGuestDoc) {
      if (primaryGuest.fullName) primaryGuestDoc.fullName = primaryGuest.fullName.trim();
      if (primaryGuest.mobileNumber) primaryGuestDoc.mobileNumber = String(primaryGuest.mobileNumber).trim();
      if (primaryGuest.email) primaryGuestDoc.email = primaryGuest.email.trim();
      if (primaryGuest.idProofType) primaryGuestDoc.idProofType = primaryGuest.idProofType;
      if (primaryGuest.idProofNumber) primaryGuestDoc.idProofNumber = primaryGuest.idProofNumber.trim();
      if (primaryGuest.idProofImage) primaryGuestDoc.idProofImage = primaryGuest.idProofImage;
      if (primaryGuest.idProofImageBack) primaryGuestDoc.idProofImageBack = primaryGuest.idProofImageBack;
      if (primaryGuest.address || billingAddress) primaryGuestDoc.address = (primaryGuest.address || billingAddress).trim();
      if (primaryGuest.gender) primaryGuestDoc.gender = primaryGuest.gender;
      if (primaryGuest.dateOfBirth) primaryGuestDoc.dateOfBirth = primaryGuest.dateOfBirth;
      if (companyName || primaryGuest.companyName) primaryGuestDoc.companyName = (companyName || primaryGuest.companyName).trim();
      if (gstin || primaryGuest.gstin) primaryGuestDoc.gstin = (gstin || primaryGuest.gstin).trim().toUpperCase();
      await primaryGuestDoc.save();
    } else {
      primaryGuestDoc = await Guest.create(primaryGuestPayload);
    }

    // 3. Generate Unique Group Identifier
    const timestampStr = Date.now().toString(36).toUpperCase();
    const randSuffix = Math.floor(1000 + Math.random() * 9000);
    const groupId = `GRP-${timestampStr}-${randSuffix}`;
    const resolvedGroupName = (groupName && groupName.trim()) || `${primaryGuestDoc.fullName}'s Group`;

    // 4. Calculate tariffs (GST-aware so exclusive GST advances pass) & distribute advance proportionately
    const advance = Math.max(0, Number(initialPaymentAmount) || 0);
    if (advance > 0) {
      validateSplitPaymentsTotal(splitPayments, advance);
    }

    let roomRates = rooms.map(roomItem => {
      const rId = roomItem.room || roomItem.roomId;
      const rDoc = roomDocs.find(d => d._id.toString() === rId.toString());
      return Math.max(0, Number(roomItem.rate ?? roomItem.price ?? rDoc?.price24h) || 0);
    });
    const baseRatesTotal = roomRates.reduce((sum, r) => sum + r, 0);

    // If total tariff > 0, but any room is 0 (unconfigured price or skewed allocation),
    // rebalance rates equally so no room receives 0 tariff
    if (baseRatesTotal > 0 && roomRates.some(r => r === 0) && rooms.length > 1) {
      const basePerRoom = Math.floor(baseRatesTotal / rooms.length);
      const rem = baseRatesTotal % rooms.length;
      roomRates = roomRates.map((_, idx) => (idx === rooms.length - 1 ? basePerRoom + rem : basePerRoom));
    }

    const roomTaxes = roomRates.map((roomRate) => {
      if (gstApplied && Number(gstRate) > 0) {
        if (gstType === 'inclusive') {
          return Math.round((roomRate - (roomRate / (1 + Number(gstRate) / 100))) * 100) / 100;
        }
        return Math.round((roomRate * (Number(gstRate) / 100)) * 100) / 100;
      }
      return 0;
    });
    const finalRoomTotals = roomRates.map((roomRate, idx) =>
      (gstApplied && gstType === 'exclusive') ? Math.round((roomRate + roomTaxes[idx]) * 100) / 100 : roomRate
    );
    const groupGrandTotal = Math.round(finalRoomTotals.reduce((sum, r) => sum + r, 0) * 100) / 100;

    if (advance > groupGrandTotal + 0.01) {
      throw createHttpError(`Advance payment (₹${advance}) cannot exceed total group bill (₹${groupGrandTotal})`, 400);
    }

    let allocatedAdvance = 0;
    const createdStays = [];

    for (let i = 0; i < rooms.length; i++) {
      const roomItem = rooms[i];
      const rId = roomItem.room || roomItem.roomId;
      const rDoc = roomDocs.find(d => d._id.toString() === rId.toString());

      // Resolve room guest (either specific guest or default to primaryGuest)
      let roomGuestId = primaryGuestDoc._id;
      if (roomItem.guest && roomItem.guest.fullName && roomItem.guest.fullName !== primaryGuestDoc.fullName) {
        let subGuest;
        if (roomItem.guest._id) {
          subGuest = await Guest.findOne({ _id: roomItem.guest._id, hostel });
        } else if (roomItem.guest.mobileNumber) {
          subGuest = await Guest.findOne({ mobileNumber: roomItem.guest.mobileNumber.trim(), hostel });
        }
        if (!subGuest) {
          subGuest = await Guest.create({
            fullName: roomItem.guest.fullName.trim(),
            mobileNumber: (roomItem.guest.mobileNumber || primaryGuestDoc.mobileNumber).trim(),
            idProofType: roomItem.guest.idProofType || 'Aadhaar',
            idProofNumber: roomItem.guest.idProofNumber || '',
            address: roomItem.guest.address || primaryGuestDoc.address || '',
            hostel
          });
        }
        roomGuestId = subGuest._id;
      }

      const finalTotal = finalRoomTotals[i];
      const taxAmount = roomTaxes[i];

      // Distribute group advance proportionately across each room's tax-inclusive bill total
      let stayPaid = 0;
      if (advance > 0) {
        if (groupGrandTotal > 0) {
          if (i === rooms.length - 1) {
            stayPaid = Math.max(0, Math.round((advance - allocatedAdvance) * 100) / 100);
          } else {
            stayPaid = Math.min(finalTotal, Math.round(((finalTotal / groupGrandTotal) * advance) * 100) / 100);
            allocatedAdvance += stayPaid;
          }
        } else {
          stayPaid = i === rooms.length - 1 ? (advance - allocatedAdvance) : Math.floor(advance / rooms.length);
          allocatedAdvance += stayPaid;
        }
      }

      const isLeader = (i === 0);

      const stay = await Stay.create({
        guest: roomGuestId,
        hostel,
        room: rDoc._id,
        occupants: Math.max(1, Number(roomItem.occupants) || 1),
        coGuests: Array.isArray(roomItem.coGuests) ? roomItem.coGuests : [],
        checkInDate: parsedCheckIn,
        expectedCheckOutDate: parsedExpectedOut,
        actualCheckOutDate: parsedActualOut,
        status: isPastCheckout ? 'Checked Out' : 'Active',
        durationOption: durationOption || '24h',
        totalAmount: finalTotal,
        paidAmount: stayPaid,
        // Group linkage
        groupId,
        groupName: resolvedGroupName,
        groupType: groupType || 'Corporate',
        isGroupLeader: isLeader,
        groupTotalRooms: rooms.length,
        billingType: 'group_master',
        // GST & Corporate details
        gstApplied: Boolean(gstApplied),
        gstType: gstType || 'none',
        gstRate: Number(gstRate) || 0,
        taxAmount,
        companyName: (companyName || '').trim(),
        gstin: (gstin || '').trim().toUpperCase(),
        billingAddress: (billingAddress || '').trim(),
        commissionTo: isLeader ? (commissionTo || '').trim() : '',
        commissionPhone: isLeader ? (commissionPhone || '').trim() : '',
        commissionAmount: isLeader ? (Number(commissionAmount) || 0) : 0,
        notes: (notes || '').trim(),
        createdBy: req.user._id
      });

      createdStays.push(stay);
    }

    const leaderStay = createdStays[0];

    // 5. Record Advance Payment for each room (handles single + Mixed splitPayments cleanly)
    if (advance > 0) {
      const payDate = isPastCheckout && parsedActualOut ? parsedActualOut : new Date();
      let methodSlices = [];
      if (Array.isArray(splitPayments) && splitPayments.length > 0) {
        methodSlices = splitPayments
          .filter(sp => Number(sp.amount) > 0)
          .map(sp => ({
            paymentMethod: sp.paymentMethod || 'Cash',
            remaining: Math.round(Number(sp.amount) * 100) / 100,
            notes: sp.notes || `Group Advance (${resolvedGroupName})`
          }));
      }
      if (methodSlices.length === 0) {
        methodSlices = [{
          paymentMethod: paymentMethod || 'Cash',
          remaining: advance,
          notes: `Group Advance (${resolvedGroupName})`
        }];
      }

      let sliceIdx = 0;
      for (const st of createdStays) {
        let remForStay = Math.round((Number(st.paidAmount) || 0) * 100) / 100;
        while (remForStay > 0.009 && sliceIdx < methodSlices.length) {
          const sl = methodSlices[sliceIdx];
          if (sl.remaining <= 0.009) {
            sliceIdx++;
            continue;
          }
          const portion = Math.round(Math.min(remForStay, sl.remaining) * 100) / 100;
          if (portion <= 0) break;
          await Payment.create({
            stay: st._id,
            groupId,
            guest: st.guest,
            hostel,
            amount: portion,
            paymentMethod: sl.paymentMethod,
            paymentDate: payDate,
            notes: sl.notes,
            createdBy: req.user._id
          });
          await recordLedgerImpact({
            guestId: st.guest,
            hostelId: hostel,
            stayId: st._id,
            amount: portion,
            paymentMethod: sl.paymentMethod,
            description: `Group Advance payment (${sl.paymentMethod}) for ${resolvedGroupName}`,
            userId: req.user._id
          });
          remForStay = Math.round((remForStay - portion) * 100) / 100;
          sl.remaining = Math.round((sl.remaining - portion) * 100) / 100;
          if (sl.remaining <= 0.009) sliceIdx++;
        }
      }
    }

    // 6. Dispatch Web Push & In-app Notifications (Non-blocking background dispatch)
    setImmediate(async () => {
      try {
        const { recipientIds, hostelDoc } = await getHotelPropertyNotificationRecipients(hostel, req.user);

        const roomNumbersList = roomDocs.map(r => r.roomNumber).join(', ');
        const hName = hostelDoc?.name || 'Hotel';
        const advText = advance > 0 ? ` • Advance: ₹${Number(advance).toLocaleString('en-IN')}` : '';

        sendWebPushToUsers(Array.from(recipientIds), {
          title: `🏢 Group Check-In: ${resolvedGroupName} (${rooms.length} Rooms)`,
          body: `${hName} • Rooms: ${roomNumbersList} • Total: ₹${Number(groupGrandTotal).toLocaleString('en-IN')}${advText}`,
          icon: '/logo-192.png',
          badge: '/logo-192.png',
          tag: `grp-checkin-${groupId}`,
          vibrate: [250, 100, 250, 100, 250],
          data: { url: '/receptionist/rooms' }
        }).catch(err => console.warn('Group WebPush failed:', err.message));

        // Save in-app notification record for bell counts (batch insertMany)
        if (recipientIds && recipientIds.length > 0) {
          const grpNotifs = recipientIds.map(recId => ({
            recipient: recId,
            hostel,
            stay: leaderStay._id,
            type: 'checkin',
            title: `🏢 Group Check-In: ${resolvedGroupName}`,
            message: `${hName} • Rooms: ${roomNumbersList} • Total: ₹${Number(groupGrandTotal).toLocaleString('en-IN')}${advText}`,
            metadata: {
              hotelName: hName,
              groupName: resolvedGroupName,
              totalAmount: Number(groupGrandTotal) || 0,
              paidAmount: Number(advance) || 0,
              roomCount: rooms.length,
              stayId: leaderStay._id.toString()
            }
          }));
          await Notification.insertMany(grpNotifs, { ordered: false }).catch(() => {});
        }
        emitHotelEvent({ hostelId: hostel, type: 'checkin', notificationCreated: true });
      } catch (notifErr) {
        console.warn('Group notification dispatch warning:', notifErr.message);
      }
    });

    if (req.body.reservationId && mongoose.Types.ObjectId.isValid(req.body.reservationId)) {
      await Reservation.findOneAndUpdate(
        { _id: req.body.reservationId, hostel, status: { $in: ['Confirmed', 'Tentative'] } },
        {
          $set: {
            status: 'Checked-In',
            checkedInAt: new Date(),
            linkedStay: leaderStay._id,
            guest: primaryGuestDoc._id
          }
        }
      ).catch(() => {});
    }

    // Return populated response
    const populatedStays = await Stay.find({ groupId })
      .populate('guest', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
      .populate('coGuests', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
      .populate('room', 'roomNumber roomType price24h extraPerPerson24h')
      .populate('hostel', 'name logo address contactNumber email upiId upiPayeeName gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq billTerms autoApplyGstOnCheckin')
      .populate('createdBy', 'name role')
      .lean();

    triggerAutoCheckInWelcome({
      hostelId: hostel,
      stay: leaderStay,
      guest: primaryGuestDoc,
      roomDocs,
      groupInfo: {
        groupId,
        groupName: resolvedGroupName,
        totalAmount: groupGrandTotal,
        advance
      }
    });

    res.status(201).json({
      success: true,
      message: `Group check-in completed for ${rooms.length} rooms successfully!`,
      data: {
        groupId,
        groupName: resolvedGroupName,
        groupType: groupType || 'Corporate',
        totalRooms: rooms.length,
        groupGrandTotal,
        advancePaid: advance,
        balanceDue: Math.max(0, groupGrandTotal - advance),
        stays: populatedStays
      }
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

/**
 * @desc    Fetch all stays and payments associated with a group
 * @route   GET /api/stays/group/:groupId
 * @access  Private (Receptionist, Admin, Superadmin)
 */
exports.getGroupStays = async (req, res, next) => {
  try {
    const { groupId } = req.params;
    if (!groupId) {
      return res.status(400).json({ success: false, message: 'Group ID is required' });
    }

    await autoRebalanceGroupStays(groupId);

    const stays = await Stay.find({ groupId, status: { $ne: 'Cancelled' } })
      .populate('guest', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
      .populate('coGuests', 'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack address gender dateOfBirth companyName gstin ledgerBalance isForeignGuest nationality passportNumber passportIssueDate passportPlaceOfIssue passportExpiry visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry indiaArrivalDate arrivedFrom nextDestination purposeOfVisit employedInIndia cFormNumber cFormStatus')
      .populate('room', 'roomNumber roomType price24h extraPerPerson24h')
      .populate('hostel', 'name logo address contactNumber email upiId upiPayeeName gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq billTerms autoApplyGstOnCheckin')
      .populate('createdBy', 'name role')
      .sort('createdAt')
      .lean();

    if (!stays || stays.length === 0) {
      return res.status(404).json({ success: false, message: 'No stays found for this group ID' });
    }

    // Verify hostel access
    const hostelId = stays[0].hostel?._id || stays[0].hostel;
    if (!(await userCanAccessHostel(req.user, hostelId))) {
      return res.status(403).json({ success: false, message: 'Not authorized for this property group' });
    }

    const stayIds = stays.map(s => s._id);
    const payments = await Payment.find({
      $or: [{ groupId }, { stay: { $in: stayIds } }]
    }).sort('paymentDate').lean();

    // Calculate aggregated totals
    let totalTariff = 0;
    let totalAdditionalCharges = 0;
    let totalStayAmount = 0;
    let totalPaidFromPayments = payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

    for (const s of stays) {
      totalStayAmount += (Number(s.totalAmount) || 0);
      totalAdditionalCharges += (Number(s.additionalCharges) || 0);
    }

    const balanceDue = Math.max(0, totalStayAmount - totalPaidFromPayments);

    res.status(200).json({
      success: true,
      data: {
        groupId,
        groupName: stays[0].groupName || 'Group',
        groupType: stays[0].groupType || 'Corporate',
        roomCount: stays.length,
        stays,
        payments,
        summary: {
          totalStayAmount,
          totalAdditionalCharges,
          totalPaid: totalPaidFromPayments,
          balanceDue,
          allCheckedOut: stays.every(s => s.status === 'Checked Out' || s.status === 'Cancelled')
        }
      }
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

/**
 * @desc    Simultaneously check-out all active rooms in a group and settle master bill
 * @route   POST /api/stays/group/:groupId/checkout
 * @access  Private (Receptionist, Admin, Superadmin)
 */
exports.groupCheckout = async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const { checkoutPayment, paymentMethod, splitPayments, notes } = req.body;

    const stays = await Stay.find({ groupId });
    if (!stays || stays.length === 0) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const hostelId = stays[0].hostel;
    await assertHostelAccess(req.user, hostelId, true);

    const activeStays = stays.filter(s => OPEN_STATUSES.includes(s.status));
    if (activeStays.length === 0) {
      return res.status(400).json({ success: false, message: 'All rooms in this group are already checked out' });
    }

    const leaderStay = activeStays.find(s => s.isGroupLeader) || activeStays[0];
    const payAmt = Number(checkoutPayment) || 0;
    if (payAmt < 0 || !Number.isFinite(payAmt)) {
      return res.status(400).json({ success: false, message: 'Invalid settlement payment amount' });
    }

    const groupTotalBilled = stays
      .filter(s => s.status !== 'Cancelled')
      .reduce((sum, s) => sum + (Number(s.totalAmount) || 0), 0);
    const groupTotalPaid = stays
      .filter(s => s.status !== 'Cancelled')
      .reduce((sum, s) => sum + (Number(s.paidAmount) || 0), 0);
    const rawGroupBalanceDue = Math.max(0, Math.round((groupTotalBilled - groupTotalPaid) * 100) / 100);

    if (rawGroupBalanceDue > 0) {
      if (payAmt > rawGroupBalanceDue + 0.01) {
        return res.status(400).json({
          success: false,
          message: `Settlement payment (₹${payAmt}) cannot exceed group balance due (₹${rawGroupBalanceDue})`
        });
      }
      if (payAmt + 0.01 < rawGroupBalanceDue) {
        return res.status(400).json({
          success: false,
          message: `Full group payment required to checkout. Balance due: ₹${rawGroupBalanceDue}`
        });
      }
    } else if (payAmt > 0.01) {
      return res.status(400).json({
        success: false,
        message: 'No additional payment is required for this group'
      });
    }

    const actualOut = req.body.actualCheckOutDate ? new Date(req.body.actualCheckOutDate) : new Date();
    const checkOutTimestamp = isNaN(actualOut.getTime()) ? new Date() : actualOut;

    // 1. Atomic status flip FIRST — prevents concurrent double group-checkout
    const activeStayIds = activeStays.map(s => s._id);
    const flipRes = await Stay.updateMany(
      { _id: { $in: activeStayIds }, status: { $in: OPEN_STATUSES } },
      {
        $set: {
          status: 'Checked Out',
          actualCheckOutDate: checkOutTimestamp
        }
      }
    );

    if (!flipRes || flipRes.modifiedCount !== activeStayIds.length) {
      return res.status(409).json({
        success: false,
        message: 'Group checkout conflict: some rooms were already checked out. Please refresh.'
      });
    }

    // 2. Record checkout settlement payment AFTER atomic status flip succeeds (aligned per stay + ledger)
    if (payAmt > 0) {
      await recordGroupPaymentsHelper({
        stays: activeStays,
        leaderStay,
        groupId,
        hostelId,
        amount: payAmt,
        paymentMethod,
        splitPayments,
        notes: notes || `Group Checkout Settlement (${leaderStay.groupName || 'Group'})`,
        paymentDate: checkOutTimestamp,
        userId: req.user._id
      });
    }

    try {
      const anyGst = activeStays.some(s => Boolean(s.gstApplied));
      await ensureMergedInvoiceNumber({ stayIds: activeStayIds, gstEnabled: anyGst });
    } catch (seqErr) {
      console.warn('Group invoice sequence warning:', seqErr.message);
    }

    // 3. Dispatch Web Push & In-app Notifications (Non-blocking background dispatch)
    setImmediate(async () => {
      try {
        const { recipientIds, hostelDoc } = await getHotelPropertyNotificationRecipients(hostelId, req.user);

        const hName = hostelDoc?.name || 'Hotel';
        const gName = leaderStay.groupName || 'Group';

        sendWebPushToUsers(Array.from(recipientIds), {
          title: `🚪 Group Check-Out: ${gName} (${activeStays.length} Rooms)`,
          body: `${hName} • Checked out ${activeStays.length} rooms • Payment received: ₹${Number(payAmt).toLocaleString('en-IN')}`,
          icon: '/logo-192.png',
          badge: '/logo-192.png',
          tag: `grp-checkout-${groupId}`,
          vibrate: [250, 100, 250, 100, 250],
          data: { url: '/receptionist/rooms' }
        }).catch(err => console.warn('Group Checkout Push failed:', err.message));

        // Save in-app notification records in batch (instant single DB operation)
        if (recipientIds && recipientIds.length > 0) {
          const grpChkNotifs = recipientIds.map(recId => ({
            recipient: recId,
            hostel: hostelId,
            stay: leaderStay._id,
            type: 'checkout',
            title: `🚪 Group Check-Out: ${gName}`,
            message: `${hName} • Checked out ${activeStays.length} rooms • Payment: ₹${Number(payAmt).toLocaleString('en-IN')}`,
            metadata: {
              hotelName: hName,
              groupName: gName,
              roomCount: activeStays.length,
              settledAmount: Number(payAmt) || 0,
              stayId: leaderStay._id.toString()
            }
          }));
          await Notification.insertMany(grpChkNotifs, { ordered: false }).catch(() => {});
        }
        emitHotelEvent({ hostelId, type: 'checkout', notificationCreated: true });
      } catch (notifErr) {
        console.warn('Group checkout notification warning:', notifErr.message);
      }
    });

    setImmediate(async () => {
      try {
        const [popStays, grpPayments] = await Promise.all([
          Stay.find({ _id: { $in: activeStayIds } })
            .populate('guest', 'fullName mobileNumber idProofType idProofNumber address companyName gstin')
            .populate('room', 'roomNumber roomType category')
            .lean(),
          Payment.find({ stay: { $in: activeStayIds } }).sort('paymentDate').lean()
        ]);
        const popLeader = popStays.find((s) => s._id.toString() === leaderStay._id.toString()) || popStays[0];
        if (popLeader) {
          triggerAutoCheckoutInvoice({
            hostelId,
            stay: popLeader,
            payments: grpPayments,
            groupStays: popStays,
            settledAmount: payAmt
          });
        }
      } catch (autoWaErr) {
        console.warn('Group checkout Auto-WA trigger warning:', autoWaErr.message);
      }
    });

    res.status(200).json({
      success: true,
      message: `Group check-out completed for ${activeStays.length} rooms successfully!`,
      data: {
        groupId,
        checkedOutRoomsCount: activeStays.length,
        settlementPayment: payAmt
      }
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

/**
 * Helper: record single or split payment for group operations cleanly
 * Allocates paidAmount across target stays and matches each Payment doc to the exact receiving stay
 * so per-room folios, group totals, and Cash/UPI reports never go out of sync.
 */
async function recordGroupPaymentsHelper({ stays, leaderStay, groupId, hostelId, amount, paymentMethod, splitPayments, notes, paymentDate, userId }) {
  const payAmt = Math.max(0, Number(amount) || 0);
  if (payAmt <= 0 || !stays || stays.length === 0) return [];

  // 1. Compute exact per-stay allocation buckets
  const openStays = stays.filter(s => OPEN_STATUSES.includes(s.status));
  const targets = openStays.length > 0 ? openStays : stays;
  const allocations = []; // { stayDoc, alloc }
  let remaining = payAmt;

  for (let i = 0; i < targets.length && remaining > 0; i++) {
    const st = targets[i];
    const roomDue = Math.max(0, (Number(st.totalAmount) || 0) - (Number(st.paidAmount) || 0));
    const alloc = i === targets.length - 1 ? remaining : Math.min(roomDue, remaining);
    if (alloc > 0) {
      allocations.push({ stayDoc: st, alloc });
      remaining -= alloc;
    }
  }
  if (remaining > 0) {
    const fallback = leaderStay || targets[0];
    const existing = allocations.find(a => String(a.stayDoc._id) === String(fallback._id));
    if (existing) existing.alloc += remaining;
    else allocations.push({ stayDoc: fallback, alloc: remaining });
  }

  // Apply $inc on Stay.paidAmount
  for (const item of allocations) {
    await Stay.findByIdAndUpdate(item.stayDoc._id, { $inc: { paidAmount: item.alloc } });
  }

  // 2. Build normalized method slices summing cleanly to payAmt
  let methodSlices = [];
  if (Array.isArray(splitPayments) && splitPayments.length > 0) {
    methodSlices = splitPayments
      .filter(sp => Number(sp.amount) > 0)
      .map(sp => ({
        paymentMethod: sp.paymentMethod || 'Cash',
        remaining: Math.round(Number(sp.amount) * 100) / 100,
        notes: sp.notes || notes || 'Group Payment'
      }));
  }
  if (methodSlices.length === 0) {
    methodSlices = [{
      paymentMethod: paymentMethod || 'Cash',
      remaining: payAmt,
      notes: notes || 'Group Payment'
    }];
  }

  // 3. Emit Payment records matching each stay allocation & split method
  const created = [];
  let sliceIdx = 0;
  for (const item of allocations) {
    let bucketRem = Math.round(item.alloc * 100) / 100;
    while (bucketRem > 0.009 && sliceIdx < methodSlices.length) {
      const slice = methodSlices[sliceIdx];
      if (slice.remaining <= 0.009) {
        sliceIdx++;
        continue;
      }
      const portion = Math.round(Math.min(bucketRem, slice.remaining) * 100) / 100;
      if (portion <= 0) break;

      const payPayload = {
        stay: item.stayDoc._id,
        groupId,
        guest: item.stayDoc.guest || leaderStay.guest,
        hostel: hostelId,
        amount: portion,
        paymentMethod: slice.paymentMethod,
        notes: slice.notes,
        createdBy: userId
      };
      if (paymentDate) payPayload.paymentDate = paymentDate;

      const p = await Payment.create(payPayload);
      created.push(p);
      await recordLedgerImpact({
        guestId: item.stayDoc.guest || leaderStay.guest,
        hostelId,
        stayId: item.stayDoc._id,
        amount: portion,
        paymentMethod: slice.paymentMethod,
        description: `${slice.notes} (${slice.paymentMethod})`,
        userId
      });

      bucketRem = Math.round((bucketRem - portion) * 100) / 100;
      slice.remaining = Math.round((slice.remaining - portion) * 100) / 100;
      if (slice.remaining <= 0.009) sliceIdx++;
    }
  }

  return created;
}

/**
 * @desc    Extend all active rooms in a group simultaneously
 * @route   POST /api/stays/group/:groupId/extend
 * @access  Private (Receptionist, Admin, Superadmin)
 */
exports.groupExtendStay = async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const {
      newCheckOutDate,
      additionalRent = 0,
      roomRentUpdates = [],
      extensionPayment = 0,
      paymentMethod = 'Cash',
      splitPayments,
      notes = ''
    } = req.body;

    const stays = await Stay.find({ groupId }).populate('room', 'roomNumber');
    if (!stays || stays.length === 0) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const hostelId = stays[0].hostel;
    await assertHostelAccess(req.user, hostelId, true);

    const activeStays = stays.filter(s => OPEN_STATUSES.includes(s.status));
    if (activeStays.length === 0) {
      return res.status(400).json({ success: false, message: 'No active rooms left in this group to extend' });
    }

    const newOutDate = new Date(newCheckOutDate);
    if (isNaN(newOutDate.getTime())) {
      return res.status(400).json({ success: false, message: 'Valid new checkout date is required' });
    }

    // Extend active rooms whose current checkout is earlier than newOutDate
    // (allows extending remaining rooms even if one room in the group was already extended further)
    const staysToExtend = activeStays.filter(st => newOutDate > new Date(st.expectedCheckOutDate));
    if (staysToExtend.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'New checkout date must be after current checkout of at least one active room in the group.'
      });
    }

    // Validate overlap and reservation conflicts across rooms being extended before mutating anything
    for (const st of staysToExtend) {
      const oldOut = new Date(st.expectedCheckOutDate);
      const roomId = st.room?._id || st.room;
      const overlap = await Stay.findOne(roomOverlapFilter(roomId, st.checkInDate, newOutDate, st._id));
      if (overlap) {
        return res.status(409).json({
          success: false,
          message: `Conflict: Room ${st.room?.roomNumber || ''} is already booked by another guest for those dates.`
        });
      }
      const resConflict = await findRoomReservationConflict(roomId, oldOut, newOutDate);
      if (resConflict) {
        return res.status(409).json({
          success: false,
          message: `Conflict: Room ${st.room?.roomNumber || ''} has reservation (${resConflict.reservationNumber}) for ${resConflict.guestName}.`
        });
      }
    }

    const explicitMap = new Map(
      Array.isArray(roomRentUpdates)
        ? roomRentUpdates.map(u => [String(u.stayId), Math.max(0, Number(u.additionalAmount) || 0)])
        : []
    );

    const totalExtra = Math.max(0, Number(additionalRent) || 0);
    const useExplicit = explicitMap.size > 0;
    const basePerRoom = !useExplicit && totalExtra > 0 ? Math.floor(totalExtra / staysToExtend.length) : 0;
    const rem = !useExplicit && totalExtra > 0 ? (totalExtra % staysToExtend.length) : 0;

    const stamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const noteLine = `[${stamp}] Group extended till ${newOutDate.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}${notes ? ` (${notes})` : ''}.`;

    let totalAddedRent = 0;
    for (let i = 0; i < staysToExtend.length; i++) {
      const st = staysToExtend[i];
      const delta = useExplicit
        ? (explicitMap.get(String(st._id)) || 0)
        : (i === staysToExtend.length - 1 ? basePerRoom + rem : basePerRoom);
      totalAddedRent += delta;
      st.totalAmount = (Number(st.totalAmount) || 0) + delta;
      st.expectedCheckOutDate = newOutDate;
      if (st.status === 'Overdue' || st.status === 'Checkout Due') st.status = 'Active';
      st.notes = st.notes ? `${st.notes}\n${noteLine}` : noteLine;
      await st.save();
    }

    const leaderStay = activeStays.find(s => s.isGroupLeader) || activeStays[0];
    const payAmt = Math.max(0, Number(extensionPayment) || 0);
    if (payAmt > 0) {
      await recordGroupPaymentsHelper({
        stays: staysToExtend,
        leaderStay,
        groupId,
        hostelId,
        amount: payAmt,
        paymentMethod,
        splitPayments,
        notes: `Group Extension Payment (${activeStays[0].groupName || 'Group'})`,
        userId: req.user._id
      });
    }

    emitHotelEvent({ hostelId, type: 'stay_changed', notificationCreated: false });

    const skippedCount = activeStays.length - staysToExtend.length;
    res.status(200).json({
      success: true,
      message: skippedCount > 0
        ? `Extended ${staysToExtend.length} room(s) in ${activeStays[0].groupName || 'group'} (${skippedCount} already past this date).`
        : `Extended all ${staysToExtend.length} rooms in ${activeStays[0].groupName || 'group'} successfully!`,
      data: {
        groupId,
        extendedRoomsCount: staysToExtend.length,
        skippedRoomsCount: skippedCount,
        newCheckOutDate: newOutDate,
        additionalRentAdded: totalAddedRent,
        paymentRecorded: payAmt
      }
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

/**
 * @desc    Add one or more extra rooms to an existing group booking
 * @route   POST /api/stays/group/:groupId/add-rooms
 * @access  Private (Receptionist, Admin, Superadmin)
 */
exports.groupAddRooms = async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const {
      rooms,
      checkInDate,
      expectedCheckOutDate,
      paymentAmount = 0,
      paymentMethod = 'Cash',
      splitPayments,
      notes = ''
    } = req.body;

    if (!Array.isArray(rooms) || rooms.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least 1 room to add to group' });
    }

    const existingStays = await Stay.find({ groupId }).sort('createdAt');
    if (!existingStays || existingStays.length === 0) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const leaderStay = existingStays.find(s => s.isGroupLeader && OPEN_STATUSES.includes(s.status))
      || existingStays.find(s => OPEN_STATUSES.includes(s.status))
      || existingStays[0];

    const hostelId = leaderStay.hostel;
    await assertHostelAccess(req.user, hostelId, true);

    const parsedCheckIn = checkInDate ? new Date(checkInDate) : new Date();
    let parsedOut = expectedCheckOutDate ? new Date(expectedCheckOutDate) : new Date(leaderStay.expectedCheckOutDate);
    if (isNaN(parsedOut.getTime()) || parsedOut <= parsedCheckIn) {
      parsedOut = new Date(parsedCheckIn.getTime() + 24 * 60 * 60 * 1000);
    }

    const roomIds = rooms.map(r => r.room || r.roomId);
    const uniqueIds = new Set(roomIds.map(String));
    if (uniqueIds.size !== roomIds.length) {
      return res.status(400).json({ success: false, message: 'Duplicate rooms selected' });
    }

    const roomDocs = await Room.find({ _id: { $in: roomIds } });
    if (roomDocs.length !== roomIds.length) {
      return res.status(404).json({ success: false, message: 'One or more selected rooms not found' });
    }

    for (const rDoc of roomDocs) {
      if (String(rDoc.hostel) !== String(hostelId)) {
        return res.status(400).json({ success: false, message: `Room ${rDoc.roomNumber} belongs to another property` });
      }
      if (rDoc.status !== 'Active') {
        return res.status(400).json({ success: false, message: `Room ${rDoc.roomNumber} is currently ${rDoc.status}` });
      }
      const overlap = await Stay.findOne(roomOverlapFilter(rDoc._id, parsedCheckIn, parsedOut));
      if (overlap) {
        return res.status(409).json({ success: false, message: `Room ${rDoc.roomNumber} is already occupied/booked for those dates` });
      }
      const resConflict = await findRoomReservationConflict(rDoc._id, parsedCheckIn, parsedOut);
      if (resConflict) {
        return res.status(409).json({
          success: false,
          message: `Room ${rDoc.roomNumber} has reservation (${resConflict.reservationNumber}) for ${resConflict.guestName}`
        });
      }
    }

    const createdNewStays = [];
    for (const roomItem of rooms) {
      const rId = roomItem.room || roomItem.roomId;
      const rDoc = roomDocs.find(d => String(d._id) === String(rId));
      const baseRate = Math.max(0, Number(roomItem.rate ?? roomItem.price ?? rDoc.price24h) || 0);

      let taxAmount = 0;
      if (leaderStay.gstApplied && Number(leaderStay.gstRate) > 0) {
        if (leaderStay.gstType === 'inclusive') {
          taxAmount = Math.round((baseRate - (baseRate / (1 + Number(leaderStay.gstRate) / 100))) * 100) / 100;
        } else {
          taxAmount = Math.round((baseRate * (Number(leaderStay.gstRate) / 100)) * 100) / 100;
        }
      }

      const finalTotal = (leaderStay.gstApplied && leaderStay.gstType === 'exclusive')
        ? (baseRate + taxAmount)
        : baseRate;

      const newStay = await Stay.create({
        guest: leaderStay.guest,
        hostel: hostelId,
        room: rDoc._id,
        occupants: Math.max(1, Number(roomItem.occupants) || 1),
        checkInDate: parsedCheckIn,
        expectedCheckOutDate: parsedOut,
        status: 'Active',
        durationOption: leaderStay.durationOption || '24h',
        totalAmount: finalTotal,
        paidAmount: 0,
        groupId,
        groupName: leaderStay.groupName,
        groupType: leaderStay.groupType || 'Corporate',
        isGroupLeader: false,
        groupTotalRooms: existingStays.length + rooms.length,
        billingType: 'group_master',
        gstApplied: Boolean(leaderStay.gstApplied),
        gstType: leaderStay.gstType || 'none',
        gstRate: Number(leaderStay.gstRate) || 0,
        taxAmount,
        companyName: leaderStay.companyName || '',
        gstin: leaderStay.gstin || '',
        billingAddress: leaderStay.billingAddress || '',
        notes: (notes || `Added to ${leaderStay.groupName || 'Group'}`).trim(),
        createdBy: req.user._id
      });
      createdNewStays.push(newStay);
    }

    const newTotalRoomCount = await Stay.countDocuments({ groupId, status: { $ne: 'Cancelled' } });
    await Stay.updateMany({ groupId }, { $set: { groupTotalRooms: newTotalRoomCount } });

    const payAmt = Math.max(0, Number(paymentAmount) || 0);
    if (payAmt > 0) {
      await recordGroupPaymentsHelper({
        stays: createdNewStays,
        leaderStay,
        groupId,
        hostelId,
        amount: payAmt,
        paymentMethod,
        splitPayments,
        notes: `Additional Room Advance (${leaderStay.groupName || 'Group'})`,
        userId: req.user._id
      });
    }

    emitHotelEvent({ hostelId, type: 'checkin', notificationCreated: false });

    res.status(201).json({
      success: true,
      message: `${createdNewStays.length} room(s) added to ${leaderStay.groupName || 'group'}! Total rooms: ${newTotalRoomCount}.`,
      data: {
        groupId,
        addedCount: createdNewStays.length,
        totalRooms: newTotalRoomCount
      }
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

/**
 * @desc    Edit unified group details (group name, contact person, GST/company, optional checkout date)
 * @route   PUT /api/stays/group/:groupId
 * @access  Private (Receptionist, Admin, Superadmin)
 */
exports.updateGroupStay = async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const { groupName, groupType, companyName, gstin, billingAddress, notes, primaryGuest, expectedCheckOutDate } = req.body;

    const stays = await Stay.find({ groupId, status: { $ne: 'Cancelled' } }).populate('room', 'roomNumber');
    if (!stays || stays.length === 0) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const hostelId = stays[0].hostel;
    await assertHostelAccess(req.user, hostelId, true);

    const activeStays = stays.filter(s => OPEN_STATUSES.includes(s.status));
    let parsedOut = null;
    if (expectedCheckOutDate) {
      parsedOut = new Date(expectedCheckOutDate);
      if (isNaN(parsedOut.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid checkout date' });
      }
      for (const st of activeStays) {
        if (parsedOut <= new Date(st.checkInDate)) {
          return res.status(400).json({
            success: false,
            message: `Checkout date must be after check-in for Room ${st.room?.roomNumber || ''}`
          });
        }
        const roomId = st.room?._id || st.room;
        const overlap = await Stay.findOne(roomOverlapFilter(roomId, st.checkInDate, parsedOut, st._id));
        if (overlap) {
          return res.status(409).json({
            success: false,
            message: `Room ${st.room?.roomNumber || ''} has another booking overlap for the updated checkout date`
          });
        }
        const resConflict = await findRoomReservationConflict(roomId, st.checkInDate, parsedOut);
        if (resConflict) {
          return res.status(409).json({
            success: false,
            message: `Room ${st.room?.roomNumber || ''} has reservation (${resConflict.reservationNumber}) for ${resConflict.guestName}`
          });
        }
      }
    }

    const leaderStay = stays.find(s => s.isGroupLeader) || stays[0];
    if (primaryGuest && (primaryGuest.fullName || primaryGuest.mobileNumber || primaryGuest.address !== undefined || primaryGuest.email !== undefined)) {
      const guestPatch = {};
      if (primaryGuest.fullName) guestPatch.fullName = String(primaryGuest.fullName).trim();
      if (primaryGuest.mobileNumber) guestPatch.mobileNumber = String(primaryGuest.mobileNumber).trim();
      if (primaryGuest.address !== undefined) guestPatch.address = String(primaryGuest.address || '').trim();
      if (primaryGuest.email !== undefined) guestPatch.email = String(primaryGuest.email || '').trim();
      if (companyName !== undefined) guestPatch.companyName = String(companyName || '').trim();
      if (gstin !== undefined) guestPatch.gstin = String(gstin || '').trim().toUpperCase();
      if (Object.keys(guestPatch).length > 0 && leaderStay.guest) {
        await Guest.findByIdAndUpdate(leaderStay.guest, { $set: guestPatch });
      }
    }

    const stayPatch = {};
    if (groupName && String(groupName).trim()) stayPatch.groupName = String(groupName).trim();
    if (groupType) stayPatch.groupType = String(groupType).trim();
    if (companyName !== undefined) stayPatch.companyName = String(companyName || '').trim();
    if (gstin !== undefined) stayPatch.gstin = String(gstin || '').trim().toUpperCase();
    if (billingAddress !== undefined) stayPatch.billingAddress = String(billingAddress || '').trim();

    if (Object.keys(stayPatch).length > 0) {
      await Stay.updateMany({ groupId, status: { $ne: 'Cancelled' } }, { $set: stayPatch });
    }
    if (notes !== undefined && String(notes || '').trim() !== String(leaderStay.notes || '').trim()) {
      await Stay.findByIdAndUpdate(leaderStay._id, { $set: { notes: String(notes || '').trim() } });
    }
    if (parsedOut && activeStays.length > 0) {
      await Stay.updateMany(
        { groupId, status: { $in: OPEN_STATUSES } },
        { $set: { expectedCheckOutDate: parsedOut } }
      );
    }

    emitHotelEvent({ hostelId, type: 'stay_changed', notificationCreated: false });

    res.status(200).json({
      success: true,
      message: `Updated group details across all ${stays.length} rooms!`
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

/**
 * @desc    Record a lump-sum payment against the entire group
 * @route   POST /api/stays/group/:groupId/payments
 * @access  Private (Receptionist, Admin, Superadmin)
 */
exports.groupAddPayment = async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const { amount, paymentMethod = 'Cash', splitPayments, notes = '' } = req.body;
    const payAmt = Number(amount) || 0;
    if (payAmt <= 0 || !Number.isFinite(payAmt)) {
      return res.status(400).json({ success: false, message: 'Valid positive payment amount is required' });
    }

    const stays = await Stay.find({ groupId, status: { $ne: 'Cancelled' } }).sort('createdAt');
    if (!stays || stays.length === 0) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const hostelId = stays[0].hostel;
    await assertHostelAccess(req.user, hostelId, true);

    const groupBalanceDue = stays.reduce((sum, s) => sum + Math.max(0, (Number(s.totalAmount) || 0) - (Number(s.paidAmount) || 0)), 0);
    if (payAmt > groupBalanceDue + 0.01) {
      return res.status(400).json({
        success: false,
        message: `Group payment (₹${payAmt}) cannot exceed remaining group balance due (₹${Math.round(groupBalanceDue * 100) / 100})`
      });
    }
    validateSplitPaymentsTotal(splitPayments, payAmt);

    const leaderStay = stays.find(s => s.isGroupLeader) || stays[0];
    const createdPayments = await recordGroupPaymentsHelper({
      stays,
      leaderStay,
      groupId,
      hostelId,
      amount: payAmt,
      paymentMethod,
      splitPayments,
      notes: notes || `Group Payment (${leaderStay.groupName || 'Group'})`,
      userId: req.user._id
    });

    emitHotelEvent({ hostelId, type: 'payment', notificationCreated: false });

    res.status(201).json({
      success: true,
      message: `₹${payAmt.toLocaleString('en-IN')} group payment recorded!`,
      data: createdPayments
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

/**
 * @desc    Add a shared group extra charge (e.g. extra mattresses, tea/catering, hall/misc)
 * @route   POST /api/stays/group/:groupId/charges
 * @access  Private (Receptionist, Admin, Superadmin)
 */
exports.groupAddCharge = async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const { title, amount } = req.body;
    const amt = Number(amount) || 0;
    if (!title || !String(title).trim() || amt <= 0) {
      return res.status(400).json({ success: false, message: 'Charge title and positive amount are required' });
    }

    const stays = await Stay.find({ groupId, status: { $ne: 'Cancelled' } }).sort('createdAt');
    if (!stays || stays.length === 0) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const hostelId = stays[0].hostel;
    await assertHostelAccess(req.user, hostelId, true);

    const openLeader = stays.find(s => s.isGroupLeader && OPEN_STATUSES.includes(s.status))
      || stays.find(s => OPEN_STATUSES.includes(s.status));
    if (!openLeader) {
      return res.status(400).json({ success: false, message: 'All rooms in this group are already checked out' });
    }

    openLeader.charges.push({
      description: String(title).trim(),
      amount: amt,
      addedBy: req.user._id
    });
    openLeader.additionalCharges = (Number(openLeader.additionalCharges) || 0) + amt;
    openLeader.totalAmount = (Number(openLeader.totalAmount) || 0) + amt;
    await openLeader.save();

    emitHotelEvent({ hostelId, type: 'stay_changed', notificationCreated: false });

    res.status(201).json({
      success: true,
      message: `Added ₹${amt.toLocaleString('en-IN')} (${String(title).trim()}) to ${openLeader.groupName || 'group'} folio!`
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

// @desc    Assign / retrieve continuous sequential GST or Non-GST invoice number for a single Stay
// @route   POST /api/stays/:id/invoice-number
// @access  Private (Receptionist, Admin, Superadmin)
exports.assignInvoiceNumber = async (req, res, next) => {
  try {
    const stay = await loadAuthorizedStay(req);
    await assertHostelAccess(req.user, stay.hostel, false);
    const gstEnabled = req.body.gstEnabled !== undefined ? Boolean(req.body.gstEnabled) : Boolean(stay.gstApplied);
    const result = await ensureStayInvoiceNumber({ stayId: stay._id, gstEnabled });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    sendError(res, next, error);
  }
};

// @desc    Assign / retrieve continuous sequential GST or Non-GST invoice number for a merged multi-room corporate invoice
// @route   POST /api/stays/group-invoice-number
// @access  Private (Receptionist, Admin, Superadmin)
exports.assignGroupInvoiceNumber = async (req, res, next) => {
  try {
    const stayIds = Array.isArray(req.body.stayIds) ? req.body.stayIds.filter(Boolean) : [];
    if (stayIds.length === 0) {
      return res.status(400).json({ success: false, message: 'stayIds array is required' });
    }
    const firstStay = await Stay.findById(stayIds[0]).select('hostel gstApplied').lean();
    if (!firstStay) {
      return res.status(404).json({ success: false, message: 'Stay not found' });
    }
    await assertHostelAccess(req.user, firstStay.hostel, false);
    const gstEnabled = req.body.gstEnabled !== undefined ? Boolean(req.body.gstEnabled) : Boolean(firstStay.gstApplied);
    const result = await ensureMergedInvoiceNumber({ stayIds, gstEnabled });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    sendError(res, next, error);
  }
};

