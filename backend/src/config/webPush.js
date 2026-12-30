const https = require('https');
const webpush = require('web-push');
const User = require('../models/User');

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || 'BEK9DSUVyrW8v58zqDy5fU9epKxAHBeJXzi9WqTx6B9vgz_59T7xcdmvcXeEjIj3x23nVXEFi3qRejAGpMAUsDA';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || 'K5_Cn9VYDd4SOl6kjBgrnFJ7JSlElNPD6l9cV9QVvik';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:support@nxhotel.com';

try {
  webpush.setVapidDetails(
    VAPID_SUBJECT,
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY
  );
} catch (err) {
  console.warn('[WebPush] Initialization warning:', err.message);
}

function postJsonHttps(urlStr, bodyObj) {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(bodyObj);
    const parsed = new URL(urlStr);
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: 443,
        path: parsed.pathname + parsed.search,
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(raw)
        },
        timeout: 12000
      },
      (res) => {
        let chunks = '';
        res.on('data', (d) => { chunks += d; });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(chunks || '{}') });
          } catch (_) {
            resolve({ status: res.statusCode, data: chunks });
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('Expo push timeout'));
    });
    req.write(raw);
    req.end();
  });
}

/**
 * Send real-time background Push notification (Web Push + Mobile Expo Push) to target user IDs.
 * Works even when the browser or mobile app is completely closed!
 */
const sendWebPushToUsers = async (userIds = 'all', payload = {}) => {
  try {
    let query = { isActive: { $ne: false } };

    // If specific user IDs provided (and not 'all'), ONLY deliver strictly to those target users
    if (userIds && userIds !== 'all') {
      const ids = (Array.isArray(userIds) ? userIds : [userIds]).map(id => id.toString());
      query = {
        _id: { $in: ids },
        isActive: { $ne: false }
      };
    }

    const users = await User.find(
      query,
      '_id email role pushSubscriptions expoPushTokens'
    ).lean();

    const usersWithSubs = users.filter(u => Array.isArray(u.pushSubscriptions) && u.pushSubscriptions.length > 0);
    const expoTargets = [];
    for (const u of users) {
      if (Array.isArray(u.expoPushTokens)) {
        for (const item of u.expoPushTokens) {
          if (item?.token && /^Expo(nent)?PushToken\[.+\]$/.test(item.token)) {
            expoTargets.push({ userId: u._id, token: item.token });
          }
        }
      }
    }

    if ((!usersWithSubs || usersWithSubs.length === 0) && expoTargets.length === 0) {
      console.log('[Push] No active web or mobile push subscriptions found on target users.');
      return;
    }

    const stringifiedPayload = JSON.stringify({
      title: payload.title || '🛎️ New Hotel Alert',
      body: payload.body || 'A new guest activity occurred.',
      icon: payload.icon || '/logo-192.png',
      badge: payload.badge || '/logo-192.png',
      tag: payload.tag || 'nx-checkin',
      vibrate: payload.vibrate || [250, 100, 250, 100, 250],
      data: payload.data || { url: '/checkouts' }
    });

    const pushPromises = [];
    const deadSubscriptions = [];

    for (const u of usersWithSubs) {
      for (const sub of u.pushSubscriptions) {
        if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) continue;

        const pushSub = {
          endpoint: sub.endpoint,
          expirationTime: sub.expirationTime || null,
          keys: {
            p256dh: sub.keys.p256dh,
            auth: sub.keys.auth
          }
        };

        pushPromises.push(
          webpush.sendNotification(pushSub, stringifiedPayload, {
            TTL: 60 * 60 * 24 * 28,
            urgency: 'high'
          }).then(res => {
            console.log(`[WebPush] Push delivered to user ${u.email} (${u.role}) - status ${res?.statusCode || 201}`);
          }).catch(err => {
            console.warn('[WebPush] Delivery warning:', err.statusCode || err.message);
            if (err.statusCode === 410 || err.statusCode === 404) {
              deadSubscriptions.push({ userId: u._id, endpoint: sub.endpoint });
            }
          })
        );
      }
    }

    if (expoTargets.length > 0) {
      const deadExpoTokens = [];
      for (let i = 0; i < expoTargets.length; i += 100) {
        const chunk = expoTargets.slice(i, i + 100);
        const messages = chunk.map((t) => ({
          to: t.token,
          sound: 'default',
          priority: 'high',
          channelId: 'nxhotel_alerts',
          title: payload.title || '🛎️ NXHotel Alert',
          body: payload.body || 'New guest activity recorded.',
          data: payload.data || {},
          badge: 1
        }));
        pushPromises.push(
          postJsonHttps('https://exp.host/--/api/v2/push/send', messages)
            .then(({ data }) => {
              const tickets = Array.isArray(data?.data) ? data.data : [];
              tickets.forEach((ticket, idx) => {
                if (ticket?.status === 'error' && ticket?.details?.error === 'DeviceNotRegistered') {
                  deadExpoTokens.push(chunk[idx]);
                }
              });
            })
            .catch((err) => console.warn('[ExpoPush] Delivery warning:', err.message))
            .finally(async () => {
              for (const dead of deadExpoTokens) {
                await User.findByIdAndUpdate(dead.userId, {
                  $pull: { expoPushTokens: { token: dead.token } }
                }).catch(() => {});
              }
            })
        );
      }
    }

    if (pushPromises.length > 0) {
      console.log(`[Push] Dispatching ${pushPromises.length} web/mobile push task(s):`, payload.title);
      await Promise.allSettled(pushPromises);
    }

    if (deadSubscriptions.length > 0) {
      for (const dead of deadSubscriptions) {
        await User.findByIdAndUpdate(dead.userId, {
          $pull: { pushSubscriptions: { endpoint: dead.endpoint } }
        }).catch(() => {});
      }
    }
  } catch (globalErr) {
    console.error('[WebPush] sendWebPushToUsers error:', globalErr);
  }
};

module.exports = {
  vapidPublicKey: VAPID_PUBLIC_KEY,
  sendWebPushToUsers
};
