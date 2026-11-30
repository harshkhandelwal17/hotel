const express = require('express');
const { getDashboardStats, getGstReport, getRestaurantReport } = require('../controllers/reportController');
const { protect } = require('../middlewares/auth');

const router = express.Router();

router.use(protect);

router.get('/dashboard', getDashboardStats);
router.get('/gst', getGstReport);
router.get('/restaurant', getRestaurantReport);

module.exports = router;
