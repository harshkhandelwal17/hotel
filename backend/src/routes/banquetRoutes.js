const express = require('express');
const {
  getBanquetOverview,
  createHall,
  updateHall,
  deleteHall,
  createPackage,
  updatePackage,
  deletePackage,
  checkAvailability,
  createBooking,
  updateBooking,
  recordPayment,
  cancelBooking
} = require('../controllers/banquetController');
const { protect, authorize } = require('../middlewares/auth');

const router = express.Router();

router.use(protect);
router.use(authorize('superadmin', 'admin', 'receptionist'));

router.get('/', getBanquetOverview);
router.get('/availability', checkAvailability);

router.post('/halls', createHall);
router.put('/halls/:id', updateHall);
router.delete('/halls/:id', deleteHall);

router.post('/packages', createPackage);
router.put('/packages/:id', updatePackage);
router.delete('/packages/:id', deletePackage);

router.post('/bookings', createBooking);
router.put('/bookings/:id', updateBooking);
router.post('/bookings/:id/payments', recordPayment);
router.post('/bookings/:id/cancel', cancelBooking);

module.exports = router;
