/**
 * Safe Transactional Auto-WhatsApp Guest Messenger
 *
 * Strict Anti-Spam & Primary-Guest-Only Rules:
 * 1. ONLY runs when BOTH `hostel.whatsappSyncEnabled === true` AND `hostel.whatsappAutoSendEnabled === true`
 *    (explicitly enabled per property by Super Admin).
 * 2. Sends ONLY 3 high-value transactional messages to the Primary Guest:
 *    - Check-In Welcome + Stay Summary (skipped for backdated already-checked-out entries)
 *    - Reservation Confirmation / Hold + Reservation Voucher PDF
 *    - Check-Out Thank-You + Official Invoice / Bill PDF (+ optional direct booking link)
 * 3. Per-hotel FIFO queue with natural 3.5s pacing, composing indicator, WhatsApp registration check,
 *    and 12-hour idempotency guard so duplicates or spam bursts never happen.
 */

const Hostel = require('../models/Hostel');
const HotelWebsite = require('../models/HotelWebsite');
const { getLiveWhatsAppSocket } = require('./whatsappService');
const {
  buildStayInvoicePdfBuffer,
  buildReservationVoucherPdfBuffer,
  computeOfficialInvoiceBreakdown
} = require('../utils/pdfDocumentBuilder');

const hotelQueues = new Map(); // hostelId -> Promise chain
const sentEventLog = new Map(); // dedupeKey -> timestamp (recorded AFTER actual delivery)
const inFlightEvents = new Set(); // dedupeKey currently queued/sending

const DEDUPE_TTL_MS = 12 * 60 * 60 * 1000;
const PACING_DELAY_MS = 3500;

function formatWhatsAppNumber(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }
  if (digits.length === 10) {
    digits = '91' + digits;
  }
  if (digits.length < 11 || digits.length > 15) return null;
  // Reject obvious dummy numbers (e.g. 910000000000 or 919999999999)
  const lastTen = digits.slice(-10);
  if (/^(\d)\1{9}$/.test(lastTen)) return null;
  return `${digits}@s.whatsapp.net`;
}

function fmtCurrency(n) {
  return `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
}

function fmtDateTime(d) {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

function wasRecentlySentOrPending(dedupeKey) {
  if (inFlightEvents.has(dedupeKey)) return true;
  const ts = sentEventLog.get(dedupeKey);
  if (ts && Date.now() - ts < DEDUPE_TTL_MS) return true;
  return false;
}

function markDelivered(dedupeKey) {
  if (sentEventLog.size > 2000) {
    const oldest = sentEventLog.keys().next().value;
    if (oldest) sentEventLog.delete(oldest);
  }
  sentEventLog.set(dedupeKey, Date.now());
}

function enqueueHotelSend(hostelId, dedupeKey, taskFn) {
  inFlightEvents.add(dedupeKey);
  const key = String(hostelId);
  const prev = hotelQueues.get(key) || Promise.resolve();
  const next = prev
    .then(async () => {
      await new Promise((r) => setTimeout(r, PACING_DELAY_MS));
      const delivered = await taskFn();
      if (delivered) {
        markDelivered(dedupeKey);
      }
    })
    .catch((err) => {
      console.warn(`[WhatsApp AutoMsg] Task notice for Hostel ${key}:`, err?.message || err);
    })
    .finally(() => {
      inFlightEvents.delete(dedupeKey);
    });
  hotelQueues.set(key, next);
}

async function getEligibleHotelContext(hostelId) {
  if (!hostelId) return null;
  const hostel = await Hostel.findById(hostelId)
    .select(
      'name address city pincode contactNumber email gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq billTerms upiId upiPayeeName checkInTime checkOutTime fssaiNumber whatsappSyncEnabled whatsappAutoSendEnabled'
    )
    .lean();
  if (!hostel || !hostel.whatsappSyncEnabled || !hostel.whatsappAutoSendEnabled) {
    return null;
  }
  const sock = getLiveWhatsAppSocket(hostelId);
  if (!sock) return null;
  return { hostel, sock };
}

async function getPublishedWebsiteUrl(hostelId) {
  try {
    const hostel = await Hostel.findById(hostelId).select('isActive websiteEnabled').lean();
    if (!hostel || !hostel.isActive || !hostel.websiteEnabled) return '';
    const site = await HotelWebsite.findOne({ hostel: hostelId, isPublished: true }).select('slug customDomain').lean();
    if (!site) return '';
    return site.customDomain ? `https://${site.customDomain}` : `https://nxhotel.nexisparkx.com/site/${site.slug}`;
  } catch (_) {
    return '';
  }
}

async function safeSendWhatsAppPayload(sock, rawPhone, payload) {
  const jid = formatWhatsAppNumber(rawPhone);
  if (!jid) return false;

  try {
    const check = await Promise.race([
      sock.onWhatsApp(jid),
      new Promise((resolve) => setTimeout(() => resolve([{ exists: true, jid }]), 5000))
    ]);
    const targetJid = Array.isArray(check) && check[0]?.exists ? (check[0].jid || jid) : null;
    if (!targetJid) return false;

    try {
      await sock.sendPresenceUpdate('composing', targetJid);
      await new Promise((r) => setTimeout(r, 900));
    } catch (_) {}

    await Promise.race([
      sock.sendMessage(targetJid, payload),
      new Promise((_, reject) => setTimeout(() => reject(new Error('WhatsApp send timeout')), 15000))
    ]);
    return true;
  } catch (err) {
    console.warn(`[WhatsApp AutoMsg] Send skipped/failed for ${jid}:`, err.message);
    return false;
  }
}

/**
 * 1. Check-In Welcome Message (Primary Guest ONLY)
 */
function triggerAutoCheckInWelcome({ hostelId, stay, guest, roomDocs = [], groupInfo = null }) {
  if (!hostelId || !stay || !guest?.mobileNumber) return;
  if (stay.status === 'Checked Out' || stay.status === 'Cancelled') return; // Never send welcome for past/backdated entries

  const dedupeKey = groupInfo?.groupId ? `checkin_grp:${groupInfo.groupId}` : `checkin:${stay._id}`;
  if (wasRecentlySentOrPending(dedupeKey)) return;

  enqueueHotelSend(hostelId, dedupeKey, async () => {
    const ctx = await getEligibleHotelContext(hostelId);
    if (!ctx) return false;

    const { hostel, sock } = ctx;
    const roomStr = roomDocs.length > 0
      ? roomDocs.map((r) => `Room ${r?.roomNumber}${r?.roomType ? ` (${r.roomType})` : ''}`).filter(Boolean).join(', ')
      : (stay.room?.roomNumber ? `Room ${stay.room.roomNumber}` : 'Assigned Room');

    const total = Math.round(Number(groupInfo ? groupInfo.totalAmount : stay.totalAmount) || 0);
    const paid = Math.round(Number(groupInfo ? groupInfo.advance : stay.paidAmount) || 0);
    const due = Math.max(0, total - paid);

    const lines = [
      `🏨 *WELCOME TO ${String(hostel.name || 'OUR HOTEL').toUpperCase()}*`,
      `────────────────────`,
      `Namaste *${guest.fullName || 'Guest'}* 🙏`,
      `We are delighted to host you! Your check-in is complete.`,
      ``,
      `🛏️ *Room:* ${roomStr}${groupInfo?.groupName ? ` • _${groupInfo.groupName}_` : ''}`,
      `📅 *Check-In:* ${fmtDateTime(stay.checkInDate)}`,
      `📅 *Expected Check-Out:* ${fmtDateTime(stay.expectedCheckOutDate)}`,
      `💰 *Stay Tariff:* ${fmtCurrency(total)}  |  *Paid:* ${fmtCurrency(paid)}${due > 0 ? `  |  *Balance:* ${fmtCurrency(due)}` : '  ✅ _(Paid)_'}`,
      `────────────────────`,
      hostel.contactNumber ? `📞 *Reception / Room Service:* ${hostel.contactNumber}` : '',
      `🕒 *Standard Check-Out Time:* ${hostel.checkOutTime || '11:00 AM'}`,
      ``,
      `Wishing you a relaxing & memorable stay with us! ✨`
    ].filter(Boolean);

    const ok = await safeSendWhatsAppPayload(sock, guest.mobileNumber, { text: lines.join('\n') });
    if (ok) {
      console.log(`[WhatsApp AutoMsg] ✅ Sent Check-In welcome to ${guest.mobileNumber} (${hostel.name})`);
    }
    return ok;
  });
}

/**
 * 2. Reservation Confirmation / Hold + Reservation Voucher PDF (Primary Guest ONLY)
 */
function triggerAutoReservationVoucher({ hostelId, reservation }) {
  if (!hostelId || !reservation || !reservation.guestPhone) return;
  if (!['Confirmed', 'Tentative'].includes(reservation.status)) return;

  const dedupeKey = `resv:${reservation._id}:${reservation.status}`;
  if (wasRecentlySentOrPending(dedupeKey)) return;

  enqueueHotelSend(hostelId, dedupeKey, async () => {
    const ctx = await getEligibleHotelContext(hostelId);
    if (!ctx) return false;

    const { hostel, sock } = ctx;
    const pdfBuffer = buildReservationVoucherPdfBuffer({ reservation, hostel });
    const resNo = reservation.reservationNumber || String(reservation._id).slice(-6).toUpperCase();
    const roomDocs = Array.isArray(reservation.rooms) && reservation.rooms.length > 0
      ? reservation.rooms
      : (reservation.room ? [reservation.room] : []);
    const rooms = roomDocs.map((r) => r?.roomNumber ? `Rm ${r.roomNumber}` : '').filter(Boolean).join(', ') || 'Assigned on Arrival';
    const roomTypes = Array.from(new Set(roomDocs.map((r) => r?.roomType).filter(Boolean))).join(', ');

    const total = Math.round(Number(reservation.totalAmount) || 0);
    const adv = Math.round(Number(reservation.advancePaid) || 0);
    const due = Math.max(0, total - adv);
    const nights = Math.max(1, Number(reservation.nights) || 1);
    const isTentative = reservation.status === 'Tentative';
    const siteUrl = await getPublishedWebsiteUrl(hostelId);

    const caption = [
      `🏨 *${String(hostel.name || 'HOTEL').toUpperCase()}*`,
      isTentative ? `⏳ *TENTATIVE BOOKING HOLD*` : `✅ *BOOKING CONFIRMED*`,
      `────────────────────`,
      `Namaste *${reservation.guestName || 'Guest'}* 🙏`,
      ``,
      `🔖 *Booking Ref:* ${resNo}`,
      `🛏️ *Room:* ${rooms}${roomTypes ? ` (${roomTypes})` : ''} • *${nights} Night${nights > 1 ? 's' : ''}*`,
      `🍽️ *Meal Plan:* ${reservation.mealPlan || 'EP'}`,
      `📅 *Check-In:* ${fmtDateTime(reservation.checkInDate)}`,
      `📅 *Check-Out:* ${fmtDateTime(reservation.checkOutDate)}`,
      `────────────────────`,
      `💰 *Total Tariff:* ${fmtCurrency(total)}`,
      `✅ *Advance Paid:* ${fmtCurrency(adv)}${adv > 0 && reservation.paymentMethod ? ` (${reservation.paymentMethod})` : ''}`,
      due > 0 ? `📌 *Balance at Check-In:* ${fmtCurrency(due)}` : `🎉 *Payment Status:* Fully Prepaid ✓`,
      ``,
      `📄 *Your official Reservation Voucher PDF is attached above.*`,
      `🪪 Please carry valid original Govt. Photo ID for all guests at check-in.`,
      hostel.contactNumber ? `📞 *Front Desk:* ${hostel.contactNumber}` : '',
      hostel.address ? `📍 *Address:* ${hostel.address}${hostel.city ? `, ${hostel.city}` : ''}` : '',
      siteUrl ? `🌐 ${siteUrl}` : '',
      ``,
      `We look forward to welcoming you! ✨`
    ].filter(Boolean).join('\n');

    const ok = await safeSendWhatsAppPayload(sock, reservation.guestPhone, {
      document: pdfBuffer,
      mimetype: 'application/pdf',
      fileName: `Reservation_Voucher_${resNo.replace(/[^a-zA-Z0-9_-]/g, '')}.pdf`,
      caption
    });
    if (ok) {
      console.log(`[WhatsApp AutoMsg] ✅ Sent Reservation PDF (${resNo}) to ${reservation.guestPhone}`);
    }
    return ok;
  });
}

/**
 * 3. Check-Out Thank-You + Official Bill / GST Invoice PDF (Primary Guest ONLY)
 */
function triggerAutoCheckoutInvoice({ hostelId, stay, payments = [], groupStays = [], settledAmount = 0 }) {
  if (!hostelId || !stay) return;
  const phone = stay.guest?.mobileNumber;
  if (!phone) return;

  const isGroup = Array.isArray(groupStays) && groupStays.length > 1;
  const dedupeKey = isGroup && stay.groupId ? `chkout_grp:${stay.groupId}` : `chkout:${stay._id}`;
  if (wasRecentlySentOrPending(dedupeKey)) return;

  enqueueHotelSend(hostelId, dedupeKey, async () => {
    const ctx = await getEligibleHotelContext(hostelId);
    if (!ctx) return false;

    const { hostel, sock } = ctx;
    const targetStays = isGroup ? groupStays : [stay];
    const pdfBuffer = buildStayInvoicePdfBuffer({ stay, payments, hostel, groupStays: targetStays });
    const inv = computeOfficialInvoiceBreakdown({ stay, payments, hostel, groupStays: targetStays });

    const invNo = inv.invoiceNumber;
    const rooms = targetStays.map((s) => s?.room?.roomNumber ? `Rm ${s.room.roomNumber}` : '').filter(Boolean).join(', ') || 'Room';
    const siteUrl = await getPublishedWebsiteUrl(hostelId);
    const docLabel = inv.gstEnabled ? 'GST Tax Invoice' : 'Official Hotel Receipt';

    const caption = [
      `🏨 *${String(hostel.name || 'HOTEL').toUpperCase()}*`,
      inv.gstEnabled ? `🧾 *OFFICIAL TAX INVOICE*` : `🧾 *OFFICIAL HOTEL RECEIPT*`,
      `────────────────────`,
      `Thank you for staying with us, *${stay.guest?.fullName || 'Guest'}*! 🙏`,
      ``,
      `📄 *Invoice No:* ${invNo}`,
      inv.gstEnabled && inv.hotelGstin ? `🏛️ *Hotel GSTIN:* ${inv.hotelGstin}` : '',
      `🛏️ *Room(s):* ${rooms} (${inv.totalNights} Night${inv.totalNights > 1 ? 's' : ''})`,
      `📅 *Check-Out:* ${fmtDateTime(stay.actualCheckOutDate || stay.expectedCheckOutDate || new Date())}`,
      `────────────────────`,
      `💰 *Total Bill:* ${fmtCurrency(inv.grandTotal)}`,
      inv.gstEnabled && inv.totalGst > 0 ? `🏛️ *GST Included (${inv.gstRate}%):* ${fmtCurrency(inv.totalGst)}` : '',
      `✅ *Total Paid:* ${fmtCurrency(inv.totalPaid)}${settledAmount > 0 ? ` _(Settled: ${fmtCurrency(settledAmount)})_` : ''}`,
      inv.balance > 0 ? `⚠️ *Balance Due:* ${fmtCurrency(inv.balance)}` : `🎉 *Status:* Fully Paid & Settled ✓`,
      inv.balance > 0 && hostel.upiId ? `📲 *Pay via UPI:* ${hostel.upiId}` : '',
      ``,
      `📎 *Your ${docLabel} PDF is attached above.*`,
      siteUrl ? `🌐 Book direct with us next time: ${siteUrl}` : '',
      ``,
      `Have a safe journey & visit again soon! ✨`
    ].filter(Boolean).join('\n');

    const filePrefix = inv.gstEnabled ? 'Tax_Invoice' : 'Hotel_Receipt';
    const ok = await safeSendWhatsAppPayload(sock, phone, {
      document: pdfBuffer,
      mimetype: 'application/pdf',
      fileName: `${filePrefix}_${String(invNo).replace(/[^a-zA-Z0-9_-]/g, '')}.pdf`,
      caption
    });
    if (ok) {
      console.log(`[WhatsApp AutoMsg] ✅ Sent Checkout Invoice PDF (${invNo}) to ${phone}`);
    }
    return ok;
  });
}

module.exports = {
  triggerAutoCheckInWelcome,
  triggerAutoReservationVoucher,
  triggerAutoCheckoutInvoice
};
