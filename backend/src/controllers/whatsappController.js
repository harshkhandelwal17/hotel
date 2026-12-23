const mongoose = require('mongoose');
const Hostel = require('../models/Hostel');
const WhatsAppMedia = require('../models/WhatsAppMedia');
const {
  startHostelWhatsApp,
  getHostelWhatsAppStatus,
  disconnectHostelWhatsApp,
  requestHostelPairingCode
} = require('../services/whatsappService');
const { assertHostelAccess, userCanAccessHostel, userId } = require('../utils/hostelAccess');

// Helper to determine target hostel (always ownership-checked)
const getTargetHostelId = async (req) => {
  let hostelId = req.query.hostelId || req.body.hostelId;

  if (typeof hostelId === 'object' && hostelId !== null) {
    hostelId = hostelId._id || hostelId.id;
  }
  if (
    !hostelId ||
    hostelId === '[object Object]' ||
    hostelId === 'undefined' ||
    hostelId === 'null' ||
    hostelId === 'all'
  ) {
    hostelId = null;
  }

  if (!hostelId && req.user) {
    if (req.user.assignedHostel) {
      const assigned = req.user.assignedHostel;
      hostelId = typeof assigned === 'object' ? (assigned._id || assigned) : assigned;
    } else if (req.user.role === 'admin') {
      const myHostels = await Hostel.find({ owner: userId(req.user) }).select('_id');
      if (myHostels.length > 0) hostelId = myHostels[0]._id;
    } else if (req.user.role === 'superadmin') {
      const firstHostel = await Hostel.findOne().select('_id');
      if (firstHostel) hostelId = firstHostel._id;
    }
  }

  if (hostelId) {
    hostelId = hostelId.toString();
    if (!mongoose.Types.ObjectId.isValid(hostelId)) {
      hostelId = null;
    }
  }

  if (!hostelId) return null;

  await assertHostelAccess(req.user, hostelId, false);
  return hostelId;
};

const ensureWhatsAppEnabled = async (hostelId, req) => {
  await assertHostelAccess(req.user, hostelId, true);
  if (req.user.role === 'superadmin') return;
  const h = await Hostel.findById(hostelId).select('whatsappSyncEnabled');
  if (!h || !h.whatsappSyncEnabled) {
    const err = new Error('WhatsApp Sync module is disabled for this property. Only Super Admin can activate it.');
    err.statusCode = 403;
    throw err;
  }
};

exports.getStatus = async (req, res, next) => {
  try {
    const hostelId = await getTargetHostelId(req);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Hostel context required' });
    }

    const statusInfo = await getHostelWhatsAppStatus(hostelId);
    res.status(200).json({ success: true, data: statusInfo });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
};

exports.connect = async (req, res, next) => {
  try {
    const hostelId = await getTargetHostelId(req);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Hostel context required' });
    }

    await ensureWhatsAppEnabled(hostelId, req);

    const forceReset = Boolean(req.body?.forceReset);
    const result = await startHostelWhatsApp(hostelId, { forceReset });
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.requestPairingCode = async (req, res, next) => {
  try {
    const hostelId = await getTargetHostelId(req);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Hostel context required' });
    }

    await ensureWhatsAppEnabled(hostelId, req);

    const { phoneNumber } = req.body;
    if (!phoneNumber) {
      return res.status(400).json({ success: false, message: 'Phone number is required' });
    }

    const result = await requestHostelPairingCode(hostelId, phoneNumber);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.disconnect = async (req, res, next) => {
  try {
    const hostelId = await getTargetHostelId(req);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Hostel context required' });
    }

    const result = await disconnectHostelWhatsApp(hostelId);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
};

exports.getRecentMedia = async (req, res, next) => {
  try {
    const hostelId = await getTargetHostelId(req);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Hostel context required' });
    }

    // Support up to 1,000 recent WhatsApp inbox items per property (auto-cleaned after 3 days)
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 10), 1000);
    const media = await WhatsAppMedia.find({
      hostel: hostelId
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    // Provide real-time live WhatsApp connection health alongside media list
    const statusInfo = await getHostelWhatsAppStatus(hostelId).catch(() => ({ status: 'disconnected', phone: '' }));

    res.status(200).json({ 
      success: true, 
      count: media.length, 
      retentionDays: 3,
      maxBuffer: 1000,
      whatsappStatus: statusInfo.status || 'disconnected',
      isLiveConnected: statusInfo.status === 'connected',
      phone: statusInfo.phone || '',
      lastError: statusInfo.lastError || '',
      lastActiveAt: statusInfo.lastActiveAt || null,
      data: media 
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
};

exports.markMediaUsed = async (req, res, next) => {
  try {
    const media = await WhatsAppMedia.findById(req.params.id);
    if (!media) {
      return res.status(404).json({ success: false, message: 'Media not found' });
    }

    if (!(await userCanAccessHostel(req.user, media.hostel))) {
      return res.status(403).json({ success: false, message: 'Not authorized for this media' });
    }

    media.status = 'used';
    await media.save();
    res.status(200).json({ success: true, data: media });
  } catch (err) {
    next(err);
  }
};

exports.cleanupUnused = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    const { cleanupUnusedMedia } = require('../services/mediaCleanupService');
    const forceAll = req.body?.forceAll !== false && req.query?.forceAll !== 'false';

    let hostelId = null;
    if (req.user.role === 'superadmin') {
      hostelId = req.body?.hostelId || req.query?.hostelId || null;
      if (hostelId === 'all') hostelId = null;
    } else {
      hostelId = await getTargetHostelId(req);
      if (!hostelId) {
        return res.status(400).json({ success: false, message: 'Hostel context required' });
      }
    }

    const result = await cleanupUnusedMedia({
      olderThanHours: 0,
      forceAllUnused: forceAll,
      hostelId
    });
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
};
