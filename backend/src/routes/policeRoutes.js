const express = require('express');
const {
  getPoliceOverview,
  getPoliceRecords,
  getWatchlist,
  createWatchlistEntry,
  resolveWatchlistEntry,
  inspectStayRecord,
  getGuestTimeline
} = require('../controllers/policeController');
const { protect, authorize } = require('../middlewares/auth');

const router = express.Router();

router.use(protect);
router.use(authorize('police', 'superadmin'));

router.get('/overview', getPoliceOverview);
router.get('/records', getPoliceRecords);
router.get('/guest-timeline', getGuestTimeline);
router.get('/watchlist', getWatchlist);
router.post('/watchlist', createWatchlistEntry);
router.patch('/watchlist/:id/resolve', resolveWatchlistEntry);
router.put('/stays/:id/inspect', inspectStayRecord);

module.exports = router;
