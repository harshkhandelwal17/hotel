const express = require('express');
const { login, getMe, updatePassword } = require('../controllers/authController');
const { protect } = require('../middlewares/auth');
const { createRateLimiter } = require('../middlewares/rateLimiter');

const router = express.Router();

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Too many login attempts. Please wait 15 minutes and try again.'
});

router.post('/login', loginLimiter, login);
router.get('/me', protect, getMe);
router.put('/update-password', protect, updatePassword);

module.exports = router;
