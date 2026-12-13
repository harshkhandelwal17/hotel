/**
 * NX AI Proactive Nightly Owner Briefing Scheduler
 * Sends a zero-duplicate 9:00 PM IST daily hotel closing summary (In-App + Web Push + SSE)
 * strictly scoped to each active hostel's owner, and exposes on-demand briefing generation.
 */

const Hostel = require('../models/Hostel');
const Room = require('../models/Room');
const Stay = require('../models/Stay');
const Payment = require('../models/Payment');
const Expense = require('../models/Expense');
const RestaurantOrder = require('../models/RestaurantOrder');
const BanquetBooking = require('../models/BanquetBooking');
const Notification = require('../models/Notification');
const { sendWebPushToUsers } = require('../config/webPush');
const { emitHotelEvent } = require('./realtimeHub');
const { toIstDateParts, istStartOfDay, istEndOfDay, formatIstIsoDate } = require('./aiAgent/dateResolver');

let briefingInterval = null;

function getIstHour() {
  const shifted = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return shifted.getUTCHours();
}

function fmtInr(v) {
  return `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
}

async function buildHostelDailyBriefing(hostelDoc) {
  const istParts = toIstDateParts(new Date());
  const dateIst = formatIstIsoDate(istParts);
  const start = istStartOfDay(istParts.year, istParts.month, istParts.day);
  const end = istEndOfDay(istParts.year, istParts.month, istParts.day);
  const hId = hostelDoc._id;

  const [rooms, activeStays, todayCheckIns, todayCheckOuts, payments, expenses, posOrders, banquetBookings] =
    await Promise.all([
      Room.find({ hostel: hId, status: { $ne: 'Inactive' } }).select('_id status').lean(),
      Stay.find({ hostel: hId, status: { $in: ['Active', 'Checkout Due', 'Overdue'] } })
        .select('room guest totalAmount paidAmount expectedCheckOutDate status')
        .populate('guest', 'isForeignGuest cFormStatus')
        .lean(),
      Stay.countDocuments({ hostel: hId, status: { $ne: 'Cancelled' }, checkInDate: { $gte: start, $lte: end } }),
      Stay.countDocuments({ hostel: hId, status: 'Checked Out', actualCheckOutDate: { $gte: start, $lte: end } }),
      Payment.find({ hostel: hId, paymentDate: { $gte: start, $lte: end }, paymentMethod: { $nin: ['Khata', 'Wallet'] } })
        .select('amount paymentMethod')
        .lean(),
      Expense.find({ hostel: hId, expenseDate: { $gte: start, $lte: end } }).select('amount').lean(),
      RestaurantOrder.find({ hostel: hId, paymentStatus: 'Paid', createdAt: { $gte: start, $lte: end } })
        .select('totalAmount paymentMethod paymentBreakdown')
        .lean(),
      BanquetBooking.find({ hostel: hId, status: { $ne: 'Cancelled' }, 'payments.paidAt': { $gte: start, $lte: end } })
        .select('payments')
        .lean()
    ]);

  const activeRoomIds = new Set(activeStays.map((s) => String(s.room || '')).filter(Boolean));
  const totalRooms = rooms.length;
  const occupiedRooms = Math.max(rooms.filter((r) => activeRoomIds.has(String(r._id))).length, activeStays.length);
  const occupancyPct = totalRooms > 0 ? Math.min(100, Math.round((occupiedRooms / totalRooms) * 100)) : 0;

  const now = new Date();
  const overdueCount = activeStays.filter(
    (s) => s.status === 'Overdue' || (s.expectedCheckOutDate && new Date(s.expectedCheckOutDate) < now)
  ).length;
  const pendingDues = activeStays.reduce(
    (sum, s) => sum + Math.max(0, (Number(s.totalAmount) || 0) - (Number(s.paidAmount) || 0)),
    0
  );
  const pendingFormCCount = activeStays.filter(
    (s) => s.guest?.isForeignGuest && s.guest?.cFormStatus !== 'Submitted'
  ).length;

  let cash = 0;
  let upi = 0;
  let card = 0;
  let roomCollection = 0;
  for (const p of payments) {
    const amt = Number(p.amount) || 0;
    roomCollection += amt;
    const m = (p.paymentMethod || 'Cash').toLowerCase();
    if (m === 'cash') cash += amt;
    else if (m === 'upi') upi += amt;
    else if (m === 'card') card += amt;
  }

  let posCollection = 0;
  for (const o of posOrders) {
    const amt = Number(o.totalAmount) || 0;
    posCollection += amt;
    const m = (o.paymentMethod || 'Cash').toLowerCase();
    if (m === 'split' && Array.isArray(o.paymentBreakdown)) {
      for (const b of o.paymentBreakdown) {
        const bm = (b.method || '').toLowerCase();
        const ba = Number(b.amount) || 0;
        if (bm === 'cash') cash += ba;
        else if (bm === 'upi') upi += ba;
        else if (bm === 'card') card += ba;
      }
    } else if (m === 'cash') cash += amt;
    else if (m === 'upi') upi += amt;
    else if (m === 'card') card += amt;
  }

  let banquetCollection = 0;
  for (const bq of banquetBookings) {
    for (const p of bq.payments || []) {
      const pd = p.paidAt ? new Date(p.paidAt) : null;
      if (!pd || pd < start || pd > end) continue;
      const amt = Number(p.amount) || 0;
      banquetCollection += amt;
      const m = (p.paymentMethod || 'Cash').toLowerCase();
      if (m === 'mixed' && p.splitBreakdown) {
        cash += Number(p.splitBreakdown.cash) || 0;
        upi += Number(p.splitBreakdown.upi) || 0;
        card += Number(p.splitBreakdown.card) || 0;
      } else if (m === 'cash') cash += amt;
      else if (m === 'upi') upi += amt;
      else if (m === 'card') card += amt;
    }
  }

  const totalCollection = roomCollection + posCollection + banquetCollection;
  const totalExpenses = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const netSurplus = totalCollection - totalExpenses;

  const summaryText =
    `Occ ${occupancyPct}% (${occupiedRooms}/${totalRooms}) • In:${todayCheckIns} Out:${todayCheckOuts} • ` +
    `Collection ${fmtInr(totalCollection)} (Cash ${fmtInr(cash)}, UPI ${fmtInr(upi)}) • ` +
    `Expense ${fmtInr(totalExpenses)} • Net ${fmtInr(netSurplus)} • Dues ${fmtInr(pendingDues)}` +
    (overdueCount > 0 ? ` • Overdue:${overdueCount}` : '') +
    (pendingFormCCount > 0 ? ` • FRRO Pending:${pendingFormCCount}` : '');

  return {
    dateIst,
    hostelId: hId.toString(),
    hostelName: hostelDoc.name || 'Hotel',
    metrics: {
      totalRooms,
      occupiedRooms,
      occupancyPct,
      todayCheckIns,
      todayCheckOuts,
      overdueCount,
      pendingFormCCount,
      roomCollection,
      posCollection,
      banquetCollection,
      totalCollection,
      cash,
      upi,
      card,
      totalExpenses,
      netSurplus,
      pendingDues
    },
    summaryText
  };
}

async function runNightlyBriefingTick(force = false) {
  try {
    const istHour = getIstHour();
    // Run automatically only during the 9:00 PM IST closing window unless forced
    if (!force && istHour !== 21) return { skipped: true, reason: 'outside_window' };

    const istParts = toIstDateParts(new Date());
    const dateIst = formatIstIsoDate(istParts);
    const briefingKey = `briefing-${dateIst}`;

    const hostels = await Hostel.find({
      isActive: { $ne: false },
      owner: { $exists: true, $ne: null }
    })
      .select('_id name owner')
      .lean();

    let sent = 0;
    for (const h of hostels) {
      try {
        const alreadySent = await Notification.exists({
          recipient: h.owner,
          hostel: h._id,
          'metadata.stayId': briefingKey
        });
        if (alreadySent) continue;

        const briefing = await buildHostelDailyBriefing(h);
        const title = `📊 Nightly Briefing • ${briefing.hostelName}`;

        await Notification.create({
          recipient: h.owner,
          hostel: h._id,
          type: 'system',
          title,
          message: briefing.summaryText,
          metadata: {
            hotelName: briefing.hostelName,
            totalAmount: briefing.metrics.totalCollection,
            paidAmount: briefing.metrics.netSurplus,
            stayId: briefingKey
          }
        });

        sendWebPushToUsers([String(h.owner)], {
          title,
          body: briefing.summaryText,
          icon: '/logo-192.png',
          badge: '/logo-192.png',
          tag: briefingKey,
          data: { url: '/admin/reports' }
        }).catch(() => {});

        emitHotelEvent({
          hostelId: h._id,
          type: 'stay_changed',
          notificationCreated: true
        });
        sent += 1;
      } catch (innerErr) {
        console.warn(`[DailyBriefing] Hostel ${h._id} warning:`, innerErr.message);
      }
    }

    return { skipped: false, sent };
  } catch (err) {
    console.warn('[DailyBriefing] Scheduler error:', err.message);
    return { skipped: false, error: err.message };
  }
}

function initDailyBriefingScheduler() {
  if (briefingInterval) return;
  const bootTimer = setTimeout(() => runNightlyBriefingTick(false), 45000);
  if (typeof bootTimer.unref === 'function') bootTimer.unref();

  briefingInterval = setInterval(() => runNightlyBriefingTick(false), 15 * 60 * 1000);
  if (typeof briefingInterval.unref === 'function') briefingInterval.unref();
  console.log('[DailyBriefing] 📊 Proactive 9 PM IST owner daily briefing scheduler active');
}

module.exports = {
  buildHostelDailyBriefing,
  runNightlyBriefingTick,
  initDailyBriefingScheduler
};
