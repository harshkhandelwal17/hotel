const mongoose = require('mongoose');
const crypto = require('crypto');
const OtaConfig = require('../models/OtaConfig');
const Hostel = require('../models/Hostel');
const Room = require('../models/Room');
const Stay = require('../models/Stay');
const Guest = require('../models/Guest');
const { getHostelFilter, assertHostelAccess, userCanAccessHostel } = require('../utils/hostelAccess');
const { assertSafeExternalUrl } = require('../utils/urlSecurity');
const { generateIcalFeed, parseIcalFeed } = require('../services/otaIcalService');
const { parseBookingEmail } = require('../services/otaParserService');

function timingSafeMatch(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Helper to resolve target hostel
const resolveHostelId = async (req) => {
  let hostelId = req.query.hostel || req.query.hostelId || req.body.hostel || req.body.hostelId;
  if (typeof hostelId === 'object' && hostelId !== null) {
    hostelId = hostelId._id || hostelId.id;
  }
  if (!hostelId && req.user) {
    if (req.user.assignedHostel) {
      const a = req.user.assignedHostel;
      hostelId = typeof a === 'object' ? (a._id || a) : a;
    } else if (req.user.role === 'admin') {
      const first = await Hostel.findOne({ owner: req.user._id || req.user.id }).select('_id');
      if (first) hostelId = first._id;
    } else if (req.user.role === 'superadmin') {
      const first = await Hostel.findOne().select('_id');
      if (first) hostelId = first._id;
    }
  }
  if (hostelId) hostelId = hostelId.toString();
  return hostelId;
};

// @desc    Get OTA Configuration for a property
// @route   GET /api/ota/config
// @access  Private
exports.getOtaConfig = async (req, res, next) => {
  try {
    const hostelId = await resolveHostelId(req);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Hostel context is required' });
    }

    if (!(await userCanAccessHostel(req.user, hostelId))) {
      return res.status(403).json({ success: false, message: 'Not authorized for this hostel' });
    }

    const hostel = await Hostel.findById(hostelId).select('name otaSyncEnabled email contactNumber city');
    if (!hostel) {
      return res.status(404).json({ success: false, message: 'Hostel not found' });
    }

    if (!hostel.otaSyncEnabled && req.user.role !== 'superadmin') {
      return res.status(403).json({
        success: false,
        isOtaDisabled: true,
        message: 'OTA Channel Sync module has been disabled for this property by Super Admin. Please contact Super Admin to activate this module.'
      });
    }

    let config = await OtaConfig.findOne({ hostel: hostelId }).populate('roomMappings.assignedRooms', 'roomNumber roomType category price24h');
    if (!config) {
      config = await OtaConfig.create({
        hostel: hostelId,
        enabled: Boolean(hostel.otaSyncEnabled),
        channels: [
          { name: 'MakeMyTrip', enabled: true },
          { name: 'Goibibo', enabled: true },
          { name: 'Booking.com', enabled: true },
          { name: 'Agoda', enabled: true },
          { name: 'Airbnb', enabled: true }
        ],
        roomMappings: []
      });
    }

    // Get all distinct room categories in this hostel
    const rooms = await Room.find({ hostel: hostelId, status: { $ne: 'Inactive' } }).select('roomNumber roomType category price24h');
    const categories = Array.from(new Set(rooms.map(r => r.roomType || r.category || 'Standard'))).filter(Boolean);

    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.get('host');
    const baseUrl = `${protocol}://${host}`;

    const publicIcalUrl = `${baseUrl}/api/ota/ical/${hostelId}/${config.secretToken}`;
    const inboundForwardingEmail = `ota-${config.inboundEmailKey}@inbound.hotelpms.com`;

    res.status(200).json({
      success: true,
      data: {
        config,
        hostel: {
          _id: hostel._id,
          name: hostel.name,
          otaSyncEnabled: hostel.otaSyncEnabled
        },
        availableRooms: rooms,
        availableCategories: categories,
        publicIcalUrl,
        inboundForwardingEmail
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update OTA Configuration
// @route   PUT /api/ota/config
// @access  Private
exports.updateOtaConfig = async (req, res, next) => {
  try {
    const hostelId = await resolveHostelId(req);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Hostel context is required' });
    }

    await assertHostelAccess(req.user, hostelId, true);

    const hostel = await Hostel.findById(hostelId).select('name otaSyncEnabled');
    if (!hostel) {
      return res.status(404).json({ success: false, message: 'Hostel not found' });
    }

    if (!hostel.otaSyncEnabled && req.user.role !== 'superadmin') {
      return res.status(403).json({
        success: false,
        message: 'Cannot update OTA settings: This module is disabled for your property by Super Admin.'
      });
    }

    let config = await OtaConfig.findOne({ hostel: hostelId });
    if (!config) {
      config = new OtaConfig({ hostel: hostelId });
    }

    const { enabled, channels, roomMappings, autoWhatsAppWelcome, autoAssignRooms, resetToken } = req.body;

    if (enabled !== undefined) {
      config.enabled = Boolean(enabled);
      // Only Super Admin may flip the master otaSyncEnabled feature toggle on Hostel
      if (req.user.role === 'superadmin') {
        await Hostel.findByIdAndUpdate(hostelId, { otaSyncEnabled: Boolean(enabled) });
      }
    }

    if (channels && Array.isArray(channels)) {
      for (const ch of channels) {
        if (ch.externalIcalUrl && ch.externalIcalUrl.trim() !== '') {
          await assertSafeExternalUrl(ch.externalIcalUrl.trim(), { allowHttp: true });
        }
      }
      config.channels = channels;
    }

    if (roomMappings && Array.isArray(roomMappings)) {
      const candidateRoomIds = roomMappings.flatMap(m => Array.isArray(m.assignedRooms) ? m.assignedRooms : []).filter(Boolean);
      if (candidateRoomIds.length > 0) {
        const ownedCount = await Room.countDocuments({ _id: { $in: candidateRoomIds }, hostel: hostelId });
        if (ownedCount !== new Set(candidateRoomIds.map(String)).size) {
          return res.status(403).json({ success: false, message: 'Assigned rooms must belong to this property' });
        }
      }
      config.roomMappings = roomMappings;
    }

    if (autoWhatsAppWelcome !== undefined) {
      config.autoWhatsAppWelcome = Boolean(autoWhatsAppWelcome);
    }

    if (autoAssignRooms !== undefined) {
      config.autoAssignRooms = Boolean(autoAssignRooms);
    }

    if (resetToken) {
      config.secretToken = crypto.randomBytes(16).toString('hex');
    }

    await config.save();

    const populated = await OtaConfig.findById(config._id).populate('roomMappings.assignedRooms', 'roomNumber roomType category price24h');

    res.status(200).json({
      success: true,
      message: 'OTA configuration updated successfully',
      data: populated
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Public RFC 5545 iCalendar Feed Generator for OTAs (MakeMyTrip, Booking.com, Airbnb, etc.)
// @route   GET /api/ota/ical/:hostelId/:token
// @access  Public (Token protected)
exports.exportIcalFeed = async (req, res, next) => {
  try {
    const { hostelId, token } = req.params;
    const { category } = req.query;

    if (!mongoose.Types.ObjectId.isValid(hostelId)) {
      return res.status(400).send('Invalid property ID');
    }

    const config = await OtaConfig.findOne({ hostel: hostelId });
    if (!config || !timingSafeMatch(config.secretToken, token)) {
      return res.status(403).send('Unauthorized iCal token');
    }

    const hostel = await Hostel.findById(hostelId).select('name otaSyncEnabled');
    if (!hostel) {
      return res.status(404).send('Property not found');
    }

    if (!hostel.otaSyncEnabled || !config.enabled) {
      return res.status(403).send('OTA sync is not active for this property');
    }

    // Find all active/upcoming stays for this property
    const stays = await Stay.find({
      hostel: hostelId,
      status: { $in: ['Upcoming', 'Active', 'Checkout Due', 'Overdue'] }
    })
      .populate('room', 'roomNumber roomType category')
      .populate('guest', 'fullName');

    const icsContent = generateIcalFeed(hostel, stays, category);

    // Track poll in logs (limit to 1 per hour per channel to avoid bloating)
    const channelName = req.query.channel || 'OTA Poller';
    const oneHourAgo = new Date(Date.now() - 3600000);
    const recentPoll = (config.logs || []).find(l => l.action === 'ical_polled' && l.timestamp > oneHourAgo);
    if (!recentPoll) {
      config.logs.unshift({
        source: channelName,
        action: 'ical_polled',
        message: `iCal calendar exported (${stays.length} active reservations)`,
        status: 'success'
      });
      if (config.logs.length > 50) config.logs = config.logs.slice(0, 50);
      await config.save().catch(() => {});
    }

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `inline; filename="hotel-${hostelId}.ics"`);
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    res.status(200).send(icsContent);
  } catch (error) {
    res.status(500).send('Error generating calendar feed');
  }
};

// @desc    Inbound Email Webhook to auto-create reservations from MakeMyTrip / Booking.com
// @route   POST /api/ota/webhook/email
// @access  Public (Webhook / Secret key check)
exports.handleInboundEmailWebhook = async (req, res, next) => {
  try {
    const rawBody = req.body.text || req.body.html || req.body.body || req.body.email || '';
    const subject = req.body.subject || '';
    const sender = req.body.from || req.body.sender || '';
    const recipient = req.body.to || req.body.recipient || '';

    const suppliedToken = req.query.token || req.headers['x-ota-secret'] || req.body.secretToken || '';
    const hostelId = req.query.hostelId || req.body.hostelId;

    // Require authentication via unique per-property inboundEmailKey in recipient OR secretToken
    let config = null;
    const keyMatch = recipient.match(/ota[-_]([a-zA-Z0-9_]+)/i);
    if (keyMatch) {
      const normalizedKey = keyMatch[1].toLowerCase();
      config = await OtaConfig.findOne({
        $or: [{ inboundEmailKey: normalizedKey }, { inboundEmailKey: keyMatch[0].toLowerCase() }]
      });
    } else if (hostelId && mongoose.Types.ObjectId.isValid(hostelId) && suppliedToken) {
      const candidate = await OtaConfig.findOne({ hostel: hostelId });
      if (candidate && timingSafeMatch(candidate.secretToken, suppliedToken)) {
        config = candidate;
      }
    }

    if (!config) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized or unmatched OTA inbound webhook credentials.'
      });
    }

    const hostel = await Hostel.findById(config.hostel).select('name otaSyncEnabled');
    if (!hostel || !hostel.otaSyncEnabled || !config.enabled) {
      return res.status(200).json({
        success: false,
        message: 'OTA sync is turned OFF by Super Admin for this property. Webhook ignored.'
      });
    }

    const parsed = parseBookingEmail(rawBody, subject, sender);

    // 1. Check for Duplicate Reservation
    const existingStay = await Stay.findOne({
      hostel: config.hostel,
      bookingNumber: parsed.bookingNumber
    });

    if (existingStay) {
      config.logs.unshift({
        source: parsed.channel,
        action: 'duplicate_booking',
        bookingNumber: parsed.bookingNumber,
        guestName: parsed.guestName,
        message: `Duplicate booking ${parsed.bookingNumber} received - ignored.`,
        status: 'warning'
      });
      if (config.logs.length > 50) config.logs = config.logs.slice(0, 50);
      await config.save();

      return res.status(200).json({
        success: true,
        message: 'Duplicate booking ignored',
        bookingNumber: parsed.bookingNumber
      });
    }

    // 2. Find or Create Guest
    let guest = null;
    if (parsed.guestPhone) {
      guest = await Guest.findOne({
        hostel: config.hostel,
        mobileNumber: parsed.guestPhone
      });
    }
    if (!guest) {
      guest = await Guest.create({
        hostel: config.hostel,
        fullName: parsed.guestName || 'OTA Guest',
        mobileNumber: parsed.guestPhone || '9999999999',
        idProofType: 'Other',
        idProofNumber: 'OTA-PENDING'
      });
    }

    // 3. Find Matching Room
    // Check if category has roomMappings
    let targetRoom = null;
    const mapping = (config.roomMappings || []).find(m =>
      m.otaCategoryName.toLowerCase() === parsed.roomCategory.toLowerCase() ||
      m.category.toLowerCase() === parsed.roomCategory.toLowerCase()
    );

    if (mapping && mapping.assignedRooms && mapping.assignedRooms.length > 0) {
      // Find one of the assigned rooms that is not occupied during these dates
      const roomIds = mapping.assignedRooms;
      for (const rId of roomIds) {
        const conflict = await Stay.findOne({
          room: rId,
          status: { $in: ['Upcoming', 'Active', 'Checkout Due', 'Overdue'] },
          checkInDate: { $lt: parsed.checkOutDate },
          expectedCheckOutDate: { $gt: parsed.checkInDate }
        });
        if (!conflict) {
          targetRoom = await Room.findOne({ _id: rId, status: 'Active' });
          if (targetRoom) break;
        }
      }
    }

    // Fallback: Find any active unbooked room in this property
    if (!targetRoom) {
      const allHostelRooms = await Room.find({ hostel: config.hostel, status: 'Active' });
      for (const rm of allHostelRooms) {
        const conflict = await Stay.findOne({
          room: rm._id,
          status: { $in: ['Upcoming', 'Active', 'Checkout Due', 'Overdue'] },
          checkInDate: { $lt: parsed.checkOutDate },
          expectedCheckOutDate: { $gt: parsed.checkInDate }
        });
        if (!conflict) {
          targetRoom = rm;
          break;
        }
      }
    }

    if (!targetRoom) {
      config.logs.unshift({
        source: parsed.channel,
        action: 'no_room_available',
        bookingNumber: parsed.bookingNumber,
        guestName: parsed.guestName,
        message: `Overbooking prevented: No vacant Active room found for ${parsed.bookingNumber} (${parsed.roomCategory})`,
        status: 'warning'
      });
      if (config.logs.length > 50) config.logs = config.logs.slice(0, 50);
      await config.save();
      return res.status(409).json({
        success: false,
        message: 'No vacant room available for the requested dates'
      });
    }

    // Determine initial status: If checkIn is today, Active; otherwise Upcoming
    const now = new Date();
    const isTodayCheckin = parsed.checkInDate.toDateString() === now.toDateString();
    const initialStatus = isTodayCheckin ? 'Active' : 'Upcoming';

    const stay = await Stay.create({
      guest: guest._id,
      hostel: config.hostel,
      room: targetRoom._id,
      occupants: 1,
      checkInDate: parsed.checkInDate,
      expectedCheckOutDate: parsed.checkOutDate,
      status: initialStatus,
      durationOption: '24h',
      totalAmount: parsed.totalAmount || targetRoom.price24h || 1000,
      paidAmount: parsed.paidAmount || 0,
      bookingSource: parsed.channel,
      bookingNumber: parsed.bookingNumber,
      otaMetadata: {
        paymentStatus: parsed.paymentStatus,
        bookedCategory: parsed.roomCategory,
        parsedAt: new Date(),
        rawSnippet: parsed.rawSnippet
      }
    });

    // Add success log
    config.logs.unshift({
      source: parsed.channel,
      action: 'new_booking',
      bookingNumber: parsed.bookingNumber,
      guestName: parsed.guestName,
      message: `New booking imported: Room ${targetRoom.roomNumber} for ₹${parsed.totalAmount} (${parsed.paymentStatus})`,
      status: 'success',
      stay: stay._id
    });
    if (config.logs.length > 50) config.logs = config.logs.slice(0, 50);
    await config.save();

    res.status(200).json({
      success: true,
      message: `Reservation ${parsed.bookingNumber} created successfully`,
      data: {
        stayId: stay._id,
        roomNumber: targetRoom.roomNumber,
        guestName: guest.fullName,
        channel: parsed.channel,
        amount: parsed.totalAmount
      }
    });
  } catch (error) {
    console.error('OTA Webhook error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal error processing OTA email'
    });
  }
};

// @desc    Test Email Parser Live (Interactive Simulator)
// @route   POST /api/ota/test-parse
// @access  Private
exports.testParseEmail = async (req, res, next) => {
  try {
    const { emailText, subject, sender, hostelId, createReservation } = req.body;
    if (!emailText) {
      return res.status(400).json({ success: false, message: 'emailText is required for testing' });
    }

    const parsed = parseBookingEmail(emailText, subject || '', sender || '');

    let resolvedRoom = null;
    let createdStay = null;

    const targetHostelId = hostelId || (await resolveHostelId(req));
    if (targetHostelId && mongoose.Types.ObjectId.isValid(targetHostelId)) {
      await assertHostelAccess(req.user, targetHostelId, Boolean(createReservation));
      if (req.user.role !== 'superadmin') {
        const hostelDoc = await Hostel.findById(targetHostelId).select('otaSyncEnabled');
        if (!hostelDoc || !hostelDoc.otaSyncEnabled) {
          return res.status(403).json({ success: false, message: 'OTA Channel Sync module is disabled for this property by Super Admin.' });
        }
      }

      const config = await OtaConfig.findOne({ hostel: targetHostelId });
      const allRooms = await Room.find({ hostel: targetHostelId, status: 'Active' });

      // Match room based on mapping
      const mapping = (config?.roomMappings || []).find(m =>
        m.otaCategoryName.toLowerCase() === (parsed.roomCategory || '').toLowerCase() ||
        m.category.toLowerCase() === (parsed.roomCategory || '').toLowerCase()
      );

      if (mapping && mapping.assignedRooms && mapping.assignedRooms.length > 0) {
        const assignedIds = mapping.assignedRooms.map(r => (r._id || r).toString());
        resolvedRoom = allRooms.find(r => assignedIds.includes(r._id.toString()));
      }

      if (!resolvedRoom) {
        resolvedRoom = allRooms.find(r => (r.roomType || r.category || '').toLowerCase() === (parsed.roomCategory || '').toLowerCase()) || allRooms[0];
      }

      // If user requested to actually create the test reservation in their PMS:
      if (createReservation && resolvedRoom && config) {
        let guest = await Guest.findOne({
          hostel: targetHostelId,
          fullName: parsed.guestName
        });

        if (!guest) {
          guest = await Guest.create({
            hostel: targetHostelId,
            fullName: parsed.guestName || 'OTA Guest',
            mobileNumber: parsed.guestPhone || '9999999999',
            idProofType: 'Other',
            idProofNumber: 'OTA-SIMULATOR'
          });
        }

        const now = new Date();
        const isToday = parsed.checkInDate.toDateString() === now.toDateString();
        const initialStatus = isToday ? 'Active' : 'Upcoming';
        const testBNum = `${parsed.bookingNumber}-SIM`;

        // Check if stay exists
        let stay = await Stay.findOne({ hostel: targetHostelId, bookingNumber: testBNum });
        if (!stay) {
          stay = await Stay.create({
            guest: guest._id,
            hostel: targetHostelId,
            room: resolvedRoom._id,
            occupants: 1,
            checkInDate: parsed.checkInDate,
            expectedCheckOutDate: parsed.checkOutDate,
            status: initialStatus,
            durationOption: '24h',
            totalAmount: parsed.totalAmount || resolvedRoom.price24h || 1000,
            paidAmount: parsed.paidAmount || 0,
            bookingSource: parsed.channel,
            bookingNumber: testBNum,
            otaMetadata: {
              paymentStatus: parsed.paymentStatus,
              bookedCategory: parsed.roomCategory,
              parsedAt: new Date(),
              rawSnippet: parsed.rawSnippet,
              isTestSimulation: true
            }
          });

          config.logs.unshift({
            source: `${parsed.channel} (Test)`,
            action: 'test_simulation_booking',
            bookingNumber: testBNum,
            guestName: parsed.guestName,
            message: `Test simulator booking created: Room ${resolvedRoom.roomNumber} for ₹${parsed.totalAmount}`,
            status: 'success',
            stay: stay._id
          });
          if (config.logs.length > 50) config.logs = config.logs.slice(0, 50);
          await config.save();
        }
        createdStay = stay;
      }
    }

    res.status(200).json({
      success: true,
      message: createdStay ? 'Test reservation created live in PMS!' : 'Email parsed successfully',
      data: {
        ...parsed,
        resolvedRoom: resolvedRoom ? {
          _id: resolvedRoom._id,
          roomNumber: resolvedRoom.roomNumber,
          category: resolvedRoom.roomType || resolvedRoom.category,
          price24h: resolvedRoom.price24h
        } : null,
        createdStay: createdStay ? {
          _id: createdStay._id,
          status: createdStay.status,
          bookingNumber: createdStay.bookingNumber
        } : null
      }
    });
  } catch (error) {
    next(error);
  }
};

// Per-hostel concurrency lock to prevent parallel cron & manual iCal sync duplicates
const activeIcalLocks = new Set();

// Core engine to sync external iCal URLs for a hostel config
const syncHostelExternalIcal = async (config) => {
  if (!config || !config.enabled) return { syncedCount: 0, createdCount: 0, errors: [] };
  const lockKey = String(config.hostel);
  if (activeIcalLocks.has(lockKey)) {
    return { syncedCount: 0, createdCount: 0, errors: ['Sync already in progress for this property'] };
  }
  activeIcalLocks.add(lockKey);

  try {
  const hostel = await Hostel.findById(config.hostel).select('otaSyncEnabled');
  if (!hostel || !hostel.otaSyncEnabled) {
    return { syncedCount: 0, createdCount: 0, errors: ['OTA sync disabled by Super Admin for this property'] };
  }

  const channelsToSync = (config.channels || []).filter(c => c.enabled && c.externalIcalUrl && c.externalIcalUrl.startsWith('http'));
  if (channelsToSync.length === 0) {
    return { syncedCount: 0, createdCount: 0, errors: [] };
  }

  let syncedCount = 0;
  let createdCount = 0;
  const syncErrors = [];

  for (const ch of channelsToSync) {
    let channelCreatedCount = 0;
    try {
      await assertSafeExternalUrl(ch.externalIcalUrl, { allowHttp: true });
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);
      const response = await fetch(ch.externalIcalUrl, {
        signal: controller.signal,
        redirect: 'error',
        headers: { 'User-Agent': 'HotelPMS-OTA-Sync/1.0' }
      });
      clearTimeout(timeoutId);

      if (!response.ok) throw new Error(`HTTP ${response.status} from ${ch.name}`);
      const icsText = await response.text();
      const events = parseIcalFeed(icsText);

      ch.lastSyncAt = new Date();
      ch.syncStatus = 'active';
      ch.lastError = '';
      syncedCount += events.length;

      // Import events into reservations
      for (const ev of events) {
        if (!ev.uid || ev.uid.startsWith('stay-') || ev.uid.includes('@hotelpms.com') || ev.cancelled) {
          continue; // skip self-generated stays or cancelled iCal blocks
        }

        const existingStay = await Stay.findOne({
          hostel: config.hostel,
          bookingNumber: ev.uid
        });

        if (existingStay) {
          // If dates changed in external feed, verify no room overlap before updating
          if (ev.startDate && ev.endDate) {
            const hasChanged = existingStay.checkInDate.getTime() !== ev.startDate.getTime() ||
                               existingStay.expectedCheckOutDate.getTime() !== ev.endDate.getTime();
            if (hasChanged) {
              const overlap = await Stay.findOne({
                room: existingStay.room,
                _id: { $ne: existingStay._id },
                status: { $in: ['Upcoming', 'Active', 'Checkout Due', 'Overdue'] },
                checkInDate: { $lt: ev.endDate },
                expectedCheckOutDate: { $gt: ev.startDate }
              });
              if (!overlap) {
                existingStay.checkInDate = ev.startDate;
                existingStay.expectedCheckOutDate = ev.endDate;
                await existingStay.save();
              }
            }
          }
          continue;
        }

        // Ignore past events ending over 24h ago
        if (ev.endDate && ev.endDate < new Date(Date.now() - 86400000)) {
          continue;
        }

        if (!ev.startDate || !ev.endDate) continue;

        // Parse guest name from summary
        let rawSummary = (ev.summary || '').trim();
        let guestName = rawSummary
          .replace(/^(Reserved|Booking|Reservation):\s*/i, '')
          .replace(/\s*\([^)]*\)$/, '')
          .trim();

        if (!guestName || guestName.length < 2) {
          guestName = `${ch.name} Guest`;
        }

        let guest = await Guest.findOne({
          hostel: config.hostel,
          fullName: guestName
        });

        if (!guest) {
          guest = await Guest.create({
            hostel: config.hostel,
            fullName: guestName,
            mobileNumber: '9999999999',
            idProofType: 'Other',
            idProofNumber: 'OTA-ICAL'
          });
        }

        // Room allocation: honor roomMappings first if summary/description matches mapped category, else pick any Active vacant room
        const allRooms = await Room.find({ hostel: config.hostel, status: 'Active' });
        const summaryLower = `${ev.summary || ''} ${ev.description || ''}`.toLowerCase();
        const matchedMapping = (config.roomMappings || []).find(m =>
          m.assignedRooms?.length > 0 &&
          ((m.category && summaryLower.includes(m.category.toLowerCase())) ||
           (m.channelRoomId && summaryLower.includes(String(m.channelRoomId).toLowerCase())))
        );
        const mappedIds = matchedMapping ? new Set(matchedMapping.assignedRooms.map(id => String(id))) : null;
        const prioritizedRooms = mappedIds
          ? [...allRooms.filter(r => mappedIds.has(String(r._id))), ...allRooms.filter(r => !mappedIds.has(String(r._id)))]
          : allRooms;

        let targetRoom = null;
        for (const rm of prioritizedRooms) {
          const conflict = await Stay.findOne({
            room: rm._id,
            status: { $in: ['Upcoming', 'Active', 'Checkout Due', 'Overdue'] },
            checkInDate: { $lt: ev.endDate },
            expectedCheckOutDate: { $gt: ev.startDate }
          });
          if (!conflict) {
            targetRoom = rm;
            break;
          }
        }

        if (!targetRoom) {
          config.logs.unshift({
            source: ch.name,
            action: 'no_room_available',
            bookingNumber: ev.uid,
            guestName,
            message: `Skipped iCal event ${ev.uid} (${guestName}): no vacant room available for selected dates`,
            status: 'warning'
          });
          continue;
        }

        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const isToday = ev.startDate <= now && ev.endDate >= todayStart;
        const initialStatus = isToday ? 'Active' : 'Upcoming';

        const stay = await Stay.create({
          guest: guest._id,
          hostel: config.hostel,
          room: targetRoom._id,
          occupants: 1,
          checkInDate: ev.startDate,
          expectedCheckOutDate: ev.endDate,
          status: initialStatus,
          durationOption: '24h',
          totalAmount: targetRoom.price24h || 1000,
          paidAmount: 0,
          bookingSource: ch.name,
          bookingNumber: ev.uid,
          otaMetadata: {
            summary: ev.summary,
            description: ev.description,
            syncType: 'iCal'
          }
        });

        createdCount++;
        channelCreatedCount++;
      }

      config.logs.unshift({
        source: ch.name,
        action: 'ical_polled',
        message: `Synced ${events.length} events (${channelCreatedCount} new bookings created) from ${ch.name}`,
        status: 'success'
      });
    } catch (syncErr) {
      ch.syncStatus = 'error';
      ch.lastError = syncErr.message;
      syncErrors.push(`${ch.name}: ${syncErr.message}`);

      config.logs.unshift({
        source: ch.name,
        action: 'ical_error',
        message: `Failed to poll ${ch.name}: ${syncErr.message}`,
        status: 'error'
      });
    }
  }

  if (config.logs.length > 50) config.logs = config.logs.slice(0, 50);
  await config.save();

  return { syncedCount, createdCount, errors: syncErrors };
  } finally {
    activeIcalLocks.delete(lockKey);
  }
};

exports.syncHostelExternalIcal = syncHostelExternalIcal;

// @desc    Poll external OTA iCal feeds to detect bookings placed on OTA
// @route   POST /api/ota/sync-incoming
// @access  Private
exports.syncIncomingIcal = async (req, res, next) => {
  try {
    const hostelId = await resolveHostelId(req);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Hostel context required' });
    }

    await assertHostelAccess(req.user, hostelId, true);

    const config = await OtaConfig.findOne({ hostel: hostelId });
    if (!config) {
      return res.status(404).json({ success: false, message: 'OTA config not found' });
    }

    const result = await syncHostelExternalIcal(config);

    res.status(200).json({
      success: true,
      message: `Synced ${result.syncedCount} calendar events (${result.createdCount} new reservations booked).`,
      errors: result.errors
    });
  } catch (error) {
    next(error);
  }
};
