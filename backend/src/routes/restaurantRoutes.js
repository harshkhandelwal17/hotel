const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middlewares/auth');
const {
  getMenuItems,
  createMenuItem,
  bulkCreateMenuItems,
  updateMenuItem,
  deleteMenuItem,
  clearAllMenuItems,
  getOrders,
  createOrder,
  settleOrder,
  addItemsToOrder,
  transferOrder,
  cancelOrder,
  rawThermalPrint
} = require('../controllers/restaurantController');

router.use(protect);

// Menu Routes
router.get('/menu', getMenuItems);
router.post('/menu', createMenuItem);
router.post('/menu/bulk', bulkCreateMenuItems);
router.put('/menu/:id', updateMenuItem);
router.delete('/menu/clear-all', clearAllMenuItems);
router.delete('/menu/:id', deleteMenuItem);

// Order / Billing Routes
router.get('/orders', getOrders);
router.post('/orders', createOrder);
router.put('/orders/:id/settle', settleOrder);
router.put('/orders/:id/items', addItemsToOrder);
router.put('/orders/:id/transfer', transferOrder);
router.put('/orders/:id/cancel', cancelOrder);
router.post('/print/raw', authorize('receptionist', 'admin', 'superadmin'), rawThermalPrint);

module.exports = router;
