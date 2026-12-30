const express = require('express');
const {
  getNotifications,
  streamNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  getVapidKey,
  subscribePush,
  unsubscribePush,
  registerExpoPush,
  unregisterExpoPush,
  testPushNotification
} = require('../controllers/notificationController');
const { protect } = require('../middlewares/auth');

const router = express.Router();

// Public VAPID key
router.get('/vapid-key', getVapidKey);

// Protected routes
router.use(protect);

router.post('/subscribe', subscribePush);
router.post('/unsubscribe', unsubscribePush);
router.post('/register-expo', registerExpoPush);
router.post('/unregister-expo', unregisterExpoPush);
router.post('/test-push', testPushNotification);
router.get('/stream', streamNotifications);
router.get('/', getNotifications);
router.put('/read-all', markAllAsRead);
router.put('/:id/read', markAsRead);
router.delete('/:id', deleteNotification);

module.exports = router;
