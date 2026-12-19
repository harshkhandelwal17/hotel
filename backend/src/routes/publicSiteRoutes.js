const express = require('express');
const { createRateLimiter } = require('../middlewares/rateLimiter');
const {
  getPublicSite,
  getPublicSiteByHost,
  getPublicAvailability,
  createRazorpayOrderForSite,
  verifyRazorpayAndBook,
  bookPayAtHotel,
  getPublicBookingVoucher
} = require('../controllers/websiteController');

const router = express.Router();

const readLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Too many requests. Please wait a moment.'
});

const bookingLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 30,
  message: 'Too many booking attempts. Please try again in a few minutes.'
});

router.get('/resolve/by-host', readLimiter, getPublicSiteByHost);
router.get('/:slug', readLimiter, getPublicSite);
router.get('/:slug/availability', readLimiter, getPublicAvailability);
router.post('/:slug/razorpay/create-order', bookingLimiter, createRazorpayOrderForSite);
router.post('/:slug/razorpay/verify-and-book', bookingLimiter, verifyRazorpayAndBook);
router.post('/:slug/book-pay-at-hotel', bookingLimiter, bookPayAtHotel);
router.get('/:slug/booking/:reservationNumber', readLimiter, getPublicBookingVoucher);

module.exports = router;
