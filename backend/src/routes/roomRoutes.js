const express = require('express');
const {
  getRooms, getRoom, createRoom, createBulkRooms, bulkUpdateRooms, updateRoom, deleteRoom,
  startMaintenance, endMaintenance, updateHousekeepingStatus,
  seedStarterRooms
} = require('../controllers/roomController');
const { protect, authorize } = require('../middlewares/auth');

const router = express.Router();

router.use(protect);

router.post('/seed-starter', authorize('admin', 'superadmin', 'sales', 'receptionist'), seedStarterRooms);
router.post('/bulk', authorize('admin', 'superadmin'), createBulkRooms);
router.put('/bulk-update', authorize('admin', 'superadmin'), bulkUpdateRooms);

router.route('/')
  .get(getRooms)
  .post(authorize('admin', 'superadmin'), createRoom);

// Housekeeping status update (Staff & Admin)
router.patch('/:id/housekeeping', updateHousekeepingStatus);

// Staff and admin can both block a broken room / mark it repaired
router.post('/:id/maintenance', startMaintenance);
router.post('/:id/maintenance/resolve', endMaintenance);

router.route('/:id')
  .get(getRoom)
  .put(authorize('admin', 'superadmin'), updateRoom)
  .delete(authorize('admin', 'superadmin'), deleteRoom);

module.exports = router;
