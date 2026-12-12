/**
 * Multi-Tenant Server-Sent Events (SSE) Real-Time Sync Hub
 * Broadcasts instant hotel events (check-in, checkout, payment, POS order) ONLY to
 * connected users authorized for that specific hostel property.
 */

const MAX_CLIENTS = 1000;
const clients = new Set();

function registerSseClient({ req, res, user, hostelIds }) {
  if (clients.size >= MAX_CLIENTS) {
    // Evict oldest idle connection cleanly rather than crashing memory
    const oldest = clients.values().next().value;
    if (oldest) {
      clients.delete(oldest);
      try { oldest.res.end(); } catch (_) {}
    }
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const client = {
    res,
    userId: String(user?._id || ''),
    role: String(user?.role || ''),
    hostelSet: new Set((hostelIds || []).map((id) => String(id)))
  };
  clients.add(client);

  try {
    res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
  } catch (_) {}

  const pingTimer = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch (_) {
      cleanup();
    }
  }, 25000);
  if (typeof pingTimer.unref === 'function') pingTimer.unref();

  const cleanup = () => {
    clearInterval(pingTimer);
    clients.delete(client);
  };

  req.on('close', cleanup);
  req.on('aborted', cleanup);
  res.on('close', cleanup);
}

/**
 * Emit a scoped real-time hotel event to authorized connected tabs/devices.
 * @param {{ hostelId: string, type: 'checkin'|'checkout'|'payment'|'pos'|'stay_changed', notificationCreated?: boolean, data?: object }} event
 */
function emitHotelEvent(event = {}) {
  if (clients.size === 0 || !event.hostelId) return;
  const targetHostel = String(event.hostelId);
  const frame = `event: hotel_update\ndata: ${JSON.stringify({
    type: event.type || 'stay_changed',
    hostelId: targetHostel,
    notificationCreated: Boolean(event.notificationCreated),
    data: event.data || null,
    ts: Date.now()
  })}\n\n`;

  for (const client of clients) {
    const canSee = client.role === 'superadmin' || client.hostelSet.has(targetHostel);
    if (!canSee) continue;
    try {
      client.res.write(frame);
    } catch (_) {
      clients.delete(client);
    }
  }
}

module.exports = {
  registerSseClient,
  emitHotelEvent
};
