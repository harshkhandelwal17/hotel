const express = require('express');
const { getDashboardStats, getGstReport, getRestaurantReport, getDailyBriefing } = require('../controllers/reportController');
const { protect, authorize } = require('../middlewares/auth');

const router = express.Router();

router.use(protect);

router.get('/dashboard', getDashboardStats);
router.get('/gst', getGstReport);
router.get('/restaurant', getRestaurantReport);
router.get('/daily-briefing', authorize('admin', 'superadmin'), getDailyBriefing);

module.exports = router;
