const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth');
const {
  getReservations,
  createReservation,
  updateReservationStatus
} = require('../controllers/reservationController');

router.use(protect);

router.get('/', getReservations);
router.post('/', createReservation);
router.put('/:id/status', updateReservationStatus);

module.exports = router;
