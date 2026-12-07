const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth');
const {
  getVoiceBrain,
  learnVoiceCommand,
  getHotelLiveSnapshot,
  autoTrainHotelBrain,
  getVoiceRangeAnalytics
} = require('../controllers/voiceAgentController');

router.use(protect);
router.get('/brain', getVoiceBrain);
router.get('/snapshot', getHotelLiveSnapshot);
router.get('/analytics', getVoiceRangeAnalytics);
router.post('/learn', learnVoiceCommand);
router.post('/auto-train', autoTrainHotelBrain);

module.exports = router;
