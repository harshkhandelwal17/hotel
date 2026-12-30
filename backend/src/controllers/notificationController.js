const Notification = require('../models/Notification');
const User = require('../models/User');
const Hostel = require('../models/Hostel');
const { vapidPublicKey, sendWebPushToUsers } = require('../config/webPush');
const { registerSseClient } = require('../services/realtimeHub');

// @desc    Get public VAPID key for client push subscription
// @route   GET /api/notifications/vapid-key
// @access  Public
exports.getVapidKey = async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      data: { publicKey: vapidPublicKey }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Register a device Web Push subscription for current user
// @route   POST /api/notifications/subscribe
// @access  Private
exports.subscribePush = async (req, res, next) => {
  try {
    const { subscription, userAgent } = req.body;

    if (!subscription || !subscription.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
      return res.status(400).json({
        success: false,
        message: 'Invalid push subscription payload'
      });
    }

    const endpoint = subscription.endpoint;
    const newSub = {
      endpoint,
      expirationTime: subscription.expirationTime || null,
      keys: {
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth
      },
      userAgent: userAgent || req.headers['user-agent'] || '',
      subscribedAt: new Date()
    };

    // Remove this endpoint from any existing user's subscriptions to prevent duplicates or cross-account delivery
    await User.updateMany(
      { 'pushSubscriptions.endpoint': endpoint },
      { $pull: { pushSubscriptions: { endpoint } } }
    );

    // Add updated subscription to current logged-in user
    await User.findByIdAndUpdate(req.user._id, {
      $push: { pushSubscriptions: newSub }
    });

    res.status(200).json({
      success: true,
      message: 'Web push subscription registered successfully'
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Unsubscribe device from Web Push
// @route   POST /api/notifications/unsubscribe
// @access  Private
exports.unsubscribePush = async (req, res, next) => {
  try {
    const { endpoint } = req.body;
    if (endpoint) {
      await User.findByIdAndUpdate(req.user._id, {
        $pull: { pushSubscriptions: { endpoint } }
      });
    }
    res.status(200).json({ success: true, message: 'Unsubscribed successfully' });
  } catch (error) {
    next(error);
  }
};

// @desc    Register native mobile Expo Push Token for current user
// @route   POST /api/notifications/register-expo
// @access  Private
exports.registerExpoPush = async (req, res, next) => {
  try {
    const { token, platform, deviceName } = req.body;
    if (!token || typeof token !== 'string' || !/^Expo(nent)?PushToken\[.+\]$/.test(token.trim())) {
      return res.status(400).json({ success: false, message: 'Valid Expo push token is required' });
    }
    const cleanToken = token.trim();

    await User.updateMany(
      { 'expoPushTokens.token': cleanToken },
      { $pull: { expoPushTokens: { token: cleanToken } } }
    );

    await User.findByIdAndUpdate(req.user._id, {
      $push: {
        expoPushTokens: {
          token: cleanToken,
          platform: String(platform || 'android'),
          deviceName: String(deviceName || ''),
          updatedAt: new Date()
        }
      }
    });

    res.status(200).json({ success: true, message: 'Mobile push token registered' });
  } catch (error) {
    next(error);
  }
};

// @desc    Unregister mobile Expo Push Token on logout
// @route   POST /api/notifications/unregister-expo
// @access  Private
exports.unregisterExpoPush = async (req, res, next) => {
  try {
    const { token } = req.body;
    if (token) {
      await User.findByIdAndUpdate(req.user._id, {
        $pull: { expoPushTokens: { token: String(token).trim() } }
      });
    }
    res.status(200).json({ success: true, message: 'Mobile push token removed' });
  } catch (error) {
    next(error);
  }
};

// @desc    Send test Web Push notification to current user's registered devices
// @route   POST /api/notifications/test-push
// @access  Private
exports.testPushNotification = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id, 'name email role pushSubscriptions expoPushTokens').lean();
    const totalDevices = (user?.pushSubscriptions?.length || 0) + (user?.expoPushTokens?.length || 0);

    if (!user || totalDevices === 0) {
      return res.status(200).json({
        success: false,
        registeredCount: 0,
        message: 'No registered device found for this account. Please allow notifications on your phone/browser first.'
      });
    }

    const testPayload = {
      title: '🛎️ NXHotel Mobile Alert Test!',
      body: `Namaste ${user.name || 'Admin'} ji! Notifications are active & working properly on your phone.`,
      icon: '/logo-192.png',
      badge: '/logo-192.png',
      tag: `test-${Date.now()}`,
      vibrate: [300, 100, 300, 100, 300],
      data: { url: '/dashboard' }
    };

    await sendWebPushToUsers(user._id.toString(), testPayload);

    res.status(200).json({
      success: true,
      registeredCount: totalDevices,
      message: `Test alert dispatched to ${totalDevices} device(s)! Status: 201 Created.`
    });
  } catch (error) {
    console.error('[WebPush] testPush error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to dispatch test notification: ' + error.message
    });
  }
};

// @desc    Real-time Server-Sent Events (SSE) stream for live hotel updates & check-in alerts
// @route   GET /api/notifications/stream
// @access  Private
exports.streamNotifications = async (req, res, next) => {
  try {
    let hostelIds = [];
    if (req.user.role === 'admin') {
      const owned = await Hostel.find({ owner: req.user._id }).select('_id').lean();
      hostelIds = owned.map((h) => h._id.toString());
    } else if (req.user.role === 'receptionist' && req.user.assignedHostel) {
      const ah = typeof req.user.assignedHostel === 'object' ? req.user.assignedHostel._id : req.user.assignedHostel;
      if (ah) hostelIds = [ah.toString()];
    }
    registerSseClient({ req, res, user: req.user, hostelIds });
  } catch (error) {
    next(error);
  }
};

// @desc    Get notifications for current user
// @route   GET /api/notifications
// @access  Private
exports.getNotifications = async (req, res, next) => {
  try {
    const Hostel = require('../models/Hostel');
    const filter = req.user.role === 'superadmin' 
      ? {} 
      : { recipient: req.user._id };

    // Enforce strict hotel boundary: never leak other hotels to an admin or receptionist
    if (req.user.role === 'admin') {
      const myHostels = await Hostel.find({ owner: req.user._id }).select('_id');
      const hostelIds = myHostels.map(h => h._id.toString());
      if (req.query.hostel && req.query.hostel !== 'all') {
        filter.hostel = hostelIds.includes(req.query.hostel.toString()) ? req.query.hostel : { $in: [] };
      } else {
        filter.hostel = { $in: hostelIds };
      }
    } else if (req.user.role === 'receptionist' && req.user.assignedHostel) {
      filter.hostel = req.user.assignedHostel;
    } else if (req.query.hostel && req.query.hostel !== 'all') {
      filter.hostel = req.query.hostel;
    }

    if (req.query.unreadOnly === 'true') {
      filter.isRead = false;
    }

    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);
    const countFilter = { ...filter, isRead: false };

    const [notifications, unreadCount] = await Promise.all([
      Notification.find(filter)
        .populate('hostel', 'name propertyType city')
        .sort('-createdAt')
        .limit(limit)
        .lean(),
      Notification.countDocuments(countFilter)
    ]);

    res.status(200).json({
      success: true,
      count: notifications.length,
      unreadCount,
      data: notifications
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Mark a single notification as read
// @route   PUT /api/notifications/:id/read
// @access  Private
exports.markAsRead = async (req, res, next) => {
  try {
    const query = req.user.role === 'superadmin'
      ? { _id: req.params.id }
      : { _id: req.params.id, recipient: req.user._id };

    const notification = await Notification.findOneAndUpdate(
      query,
      { $set: { isRead: true } },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }

    res.status(200).json({ success: true, data: notification });
  } catch (error) {
    next(error);
  }
};

// @desc    Mark all unread notifications as read
// @route   PUT /api/notifications/read-all
// @access  Private
exports.markAllAsRead = async (req, res, next) => {
  try {
    const filter = req.user.role === 'superadmin'
      ? { isRead: false }
      : { recipient: req.user._id, isRead: false };

    await Notification.updateMany(
      filter,
      { $set: { isRead: true } }
    );

    res.status(200).json({ success: true, message: 'All notifications marked as read' });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete a notification
// @route   DELETE /api/notifications/:id
// @access  Private
exports.deleteNotification = async (req, res, next) => {
  try {
    const notification = await Notification.findOneAndDelete({
      _id: req.params.id,
      recipient: req.user._id
    });

    if (!notification) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }

    res.status(200).json({ success: true, message: 'Notification deleted' });
  } catch (error) {
    next(error);
  }
};
