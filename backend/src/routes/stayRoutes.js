const express = require('express');
const {
  getStays, getStay, createStay, checkout, extendStay, shiftRoom,
  addCharge, removeCharge, addPayment, deleteStay, updateStay, getBrokersSummary,
  createGroupStay, getGroupStays, groupCheckout, groupExtendStay, groupAddRooms,
  updateGroupStay, groupAddPayment, groupAddCharge, cancelAndRefundStay,
  assignInvoiceNumber, assignGroupInvoiceNumber
} = require('../controllers/stayController');
const { protect, authorize } = require('../middlewares/auth');

const router = express.Router();

router.use(protect);

router.route('/')
  .get(getStays)
  .post(createStay);

router.get('/brokers/summary', getBrokersSummary);

// Group Booking routes (Must be defined before /:id)
router.post('/group-checkin', createGroupStay);
router.post('/group-invoice-number', assignGroupInvoiceNumber);
router.get('/group/:groupId', getGroupStays);
router.put('/group/:groupId', updateGroupStay);
router.post('/group/:groupId/extend', groupExtendStay);
router.post('/group/:groupId/add-rooms', groupAddRooms);
router.post('/group/:groupId/payments', groupAddPayment);
router.post('/group/:groupId/charges', groupAddCharge);
router.post('/group/:groupId/checkout', groupCheckout);
router.get('/:id', getStay);
router.put('/:id', updateStay);
router.post('/:id/invoice-number', assignInvoiceNumber);
router.post('/:id/checkout', checkout);
router.post('/:id/extend', extendStay);
router.post('/:id/shift', shiftRoom);
router.post('/:id/charges', addCharge);
router.delete('/:id/charges/:chargeId', removeCharge);
router.post('/:id/payments', addPayment);
router.post('/:id/cancel-refund', authorize('admin', 'superadmin', 'receptionist'), cancelAndRefundStay);

router.delete('/:id', authorize('admin', 'superadmin', 'receptionist'), deleteStay);

module.exports = router;
