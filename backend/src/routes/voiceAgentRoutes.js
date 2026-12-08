const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth');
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
  transcribeWithWhisper
} = require('../controllers/voiceAgentController');

router.use(protect);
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
