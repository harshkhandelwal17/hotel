const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth');
const {
  getReservations,
  getReservationById,
  checkAvailability,
  getReservationCalendar,
  createReservation,
  updateReservation,
  addReservationAdvance,
  updateReservationStatus,
  deleteReservation
} = require('../controllers/reservationController');

router.use(protect);

router.get('/availability', checkAvailability);
router.get('/calendar', getReservationCalendar);
router.get('/', getReservations);
router.post('/', createReservation);
router.get('/:id', getReservationById);
router.put('/:id', updateReservation);
router.post('/:id/advance', addReservationAdvance);
router.put('/:id/status', updateReservationStatus);
router.delete('/:id', deleteReservation);

module.exports = router;
