const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { protect } = require('../middlewares/auth');
const Hostel = require('../models/Hostel');
const { userId } = require('../utils/hostelAccess');
const {
  getVoiceBrain,
  learnVoiceCommand,
  getHotelLiveSnapshot,
  autoTrainHotelBrain,
  getVoiceRangeAnalytics,
  getVoiceCapabilities,
  universalVoiceSearch,
  compareVoiceMetrics,
  recordVoiceAudit,
  getVoiceAuditLogs,
  interpretVoiceWithAI,
  transcribeWithWhisper,
  runAgentQuery,
  getAgentTools
} = require('../controllers/voiceAgentController');

const requireAiVoiceEnabled = async (req, res, next) => {
  try {
    if (req.user?.role === 'superadmin') return next();
    const targetId = req.query.hostel || req.body?.hostel;
    if (req.user?.role === 'receptionist') {
      const assignedId = req.user.assignedHostel?._id || req.user.assignedHostel;
      if (!assignedId || !mongoose.Types.ObjectId.isValid(assignedId)) {
        return res.status(403).json({ success: false, message: 'NX AI Assistant is not enabled for this hotel.' });
      }
      const h = await Hostel.findById(assignedId).select('aiVoiceEnabled').lean();
      if (!h?.aiVoiceEnabled) {
        return res.status(403).json({ success: false, message: 'NX AI Assistant is not enabled for this hotel.' });
      }
      return next();
    }
    if (targetId && targetId !== 'all' && mongoose.Types.ObjectId.isValid(targetId)) {
      const h = await Hostel.findOne({ _id: targetId, owner: userId(req.user) }).select('aiVoiceEnabled').lean();
      if (!h?.aiVoiceEnabled) {
        return res.status(403).json({ success: false, message: 'NX AI Assistant is not enabled for this property.' });
      }
      return next();
    }
    const hasAny = await Hostel.exists({ owner: userId(req.user), aiVoiceEnabled: true });
    if (!hasAny) {
      return res.status(403).json({ success: false, message: 'NX AI Assistant is not enabled for your account.' });
    }
    return next();
  } catch (err) {
    return next(err);
  }
};

router.use(protect);
router.use(requireAiVoiceEnabled);
router.post('/agent', runAgentQuery);
router.get('/tools', getAgentTools);
router.post('/interpret', interpretVoiceWithAI);
router.post('/transcribe', transcribeWithWhisper);
router.get('/capabilities', getVoiceCapabilities);
router.get('/brain', getVoiceBrain);
router.get('/snapshot', getHotelLiveSnapshot);
router.get('/analytics', getVoiceRangeAnalytics);
router.get('/compare', compareVoiceMetrics);
router.get('/search', universalVoiceSearch);
router.get('/audit-logs', getVoiceAuditLogs);
router.post('/audit', recordVoiceAudit);
router.post('/learn', learnVoiceCommand);
router.post('/auto-train', autoTrainHotelBrain);

module.exports = router;
