const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth');
const { getVoiceBrain, learnVoiceCommand } = require('../controllers/voiceAgentController');

router.use(protect);
router.get('/brain', getVoiceBrain);
router.post('/learn', learnVoiceCommand);

module.exports = router;
