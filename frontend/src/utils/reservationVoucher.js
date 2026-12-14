import { format } from 'date-fns';

const MEAL_PLAN_LABELS = {
  EP: 'EP — Room Only (European Plan)',
  CP: 'CP — Breakfast Included (Continental Plan)',
  MAP: 'MAP — Breakfast & Dinner (Modified American Plan)',
  AP: 'AP — Breakfast, Lunch & Dinner (American Plan)'
};

const MEAL_PLAN_SHORT = {
  EP: 'Room Only (EP)',
  CP: 'With Breakfast (CP)',
  MAP: 'Breakfast + Dinner (MAP)',
  AP: 'All Meals (AP)'
};

function esc(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function numberToIndianWords(num) {
  const n = Math.round(Math.max(0, Number(num) || 0));
  if (n === 0) return 'Zero Rupees Only';

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (x) => {
    if (x < 20) return ones[x];
    return `${tens[Math.floor(x / 10)]}${x % 10 ? ' ' + ones[x % 10] : ''}`;
  };

  const threeDigits = (x) => {
    if (x < 100) return twoDigits(x);
    return `${ones[Math.floor(x / 100)]} Hundred${x % 100 ? ' ' + twoDigits(x % 100) : ''}`;
  };

  let rem = n;
  const parts = [];
  const crore = Math.floor(rem / 10000000);
  rem %= 10000000;
  const lakh = Math.floor(rem / 100000);
  rem %= 100000;
  const thousand = Math.floor(rem / 1000);
  rem %= 1000;

  if (crore > 0) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rem > 0) parts.push(threeDigits(rem));

  return `Rupees ${parts.join(' ')} Only`;
}

export function getReservationRoomsList(r) {
  if (Array.isArray(r?.rooms) && r.rooms.length > 0 && typeof r.rooms[0] === 'object') {
    return r.rooms;
  }
  if (r?.room && typeof r.room === 'object') {
    return [r.room];
  }
  if (Array.isArray(r?.roomRates) && r.roomRates.length > 0) {
    return r.roomRates.map((rr) => ({
      _id: rr.room,
      roomNumber: rr.roomNumber,
      roomType: rr.roomType
    }));
  }
  return [];
}

export function getReservationWhatsAppUrl(r) {
  if (!r || !r.guestPhone) return '';
  const digits = String(r.guestPhone).replace(/\D/g, '');
  if (!digits) return '';
  const phone = digits.length === 10 ? `91${digits}` : digits;

  const hostel = r.hostel || {};
  const hotelName = hostel.name || 'Our Hotel';
  const roomDocs = getReservationRoomsList(r);
  const roomNumbers = roomDocs.map((rm) => rm.roomNumber).filter(Boolean).join(', ') || 'Assigned on Arrival';
  const roomTypes = Array.from(new Set(roomDocs.map((rm) => rm.roomType).filter(Boolean))).join(', ') || 'Standard';

  const inStr = r.checkInDate ? format(new Date(r.checkInDate), 'EEE, dd MMM yyyy • hh:mm a') : '—';
  const outStr = r.checkOutDate ? format(new Date(r.checkOutDate), 'EEE, dd MMM yyyy • hh:mm a') : '—';
  const nights = Math.max(1, Number(r.nights) || 1);
  const total = Number(r.totalAmount) || 0;
  const adv = Number(r.advancePaid) || 0;
  const due = Math.max(0, total - adv);

  const statusEmoji =
    r.status === 'Confirmed' ? '✅ *BOOKING CONFIRMED*' :
    r.status === 'Tentative' ? '⏳ *TENTATIVE BOOKING HOLD*' :
    r.status === 'Cancelled' ? '❌ *BOOKING CANCELLED*' :
    `📋 *BOOKING STATUS: ${r.status}*`;

  const roomRatesList = Array.isArray(r.roomRates) ? r.roomRates : [];
  const rateBreakdownText = roomRatesList.length > 1
    ? (roomRatesList.every((rr) => Number(rr.ratePerNight) === Number(roomRatesList[0]?.ratePerNight))
      ? `₹${Number(roomRatesList[0]?.ratePerNight || 0).toLocaleString('en-IN')}/room × ${roomRatesList.length} rooms = ₹${(Number(r.ratePerNight) || 0).toLocaleString('en-IN')}/night`
      : roomRatesList.map((rr) => `Rm ${rr.roomNumber}: ₹${Number(rr.ratePerNight || 0).toLocaleString('en-IN')}/N`).join(', '))
    : (Number(r.ratePerNight) > 0 ? `₹${Number(r.ratePerNight).toLocaleString('en-IN')}/night` : '');

  const lines = [
    `🏨 *${hotelName.toUpperCase()}*`,
    statusEmoji,
    `────────────────────`,
    `🔖 *Booking Ref:* ${r.reservationNumber}`,
    `👤 *Guest:* ${r.guestName}${r.companyName ? ` (${r.companyName})` : ''}`,
    (r.isGroupBooking || roomDocs.length > 1) ? `🏢 *Group:* ${r.groupName || `${r.guestName}'s Group`}${r.groupType ? ` (${r.groupType})` : ''} • ${roomDocs.length} Rooms` : '',
    `🛏️ *Room:* Room ${roomNumbers} (${roomTypes})`,
    rateBreakdownText ? `🏷️ *Room Tariff:* ${rateBreakdownText}` : '',
    `👥 *Guests:* ${r.adults || r.occupants || 1} Adult(s)${Number(r.children) > 0 ? `, ${r.children} Child(ren)` : ''}`,
    `🍽️ *Meal Plan:* ${MEAL_PLAN_SHORT[r.mealPlan] || 'Room Only (EP)'}`,
    ``,
    `📅 *Check-In:* ${inStr}`,
    `📅 *Check-Out:* ${outStr}`,
    `🌙 *Duration:* ${nights} Night${nights > 1 ? 's' : ''}`,
    `────────────────────`,
    Number(r.extraCharges) > 0 ? `➕ *Extra / Add-on:* ₹${Number(r.extraCharges).toLocaleString('en-IN')}${r.extraChargesNote ? ` (${r.extraChargesNote})` : ''}` : '',
    Number(r.discount) > 0 ? `🎁 *Discount:* -₹${Number(r.discount).toLocaleString('en-IN')}` : '',
    Number(r.taxAmount) > 0 ? `🧾 *GST (${r.gstRate || 0}% ${r.gstType === 'inclusive' ? 'Incl.' : 'Excl.'}):* ₹${Number(r.taxAmount).toLocaleString('en-IN')}` : '',
    `💰 *Total Tariff:* ₹${total.toLocaleString('en-IN')}`,
    `✅ *Advance Paid:* ₹${adv.toLocaleString('en-IN')}${adv > 0 && r.paymentMethod ? ` (${r.paymentMethod})` : ''}`,
    `📌 *Balance at Check-In:* ₹${due.toLocaleString('en-IN')}`,
    r.specialRequests ? `\n📝 *Special Request:* ${r.specialRequests}` : '',
    `────────────────────`,
    `🪪 *Note:* Please carry valid original Govt. Photo ID for all guests at check-in.`,
    hostel.address ? `📍 *Address:* ${hostel.address}${hostel.city ? `, ${hostel.city}` : ''}` : '',
    hostel.contactNumber ? `📞 *Front Desk:* ${hostel.contactNumber}` : '',
    ``,
    `We look forward to hosting you at *${hotelName}*! 🙏`
  ].filter(Boolean);

  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildReservationVoucherHtml(r, options = {}) {
  const { includeActionToolbar = true } = options;
  const hostel = r?.hostel || {};
  const roomDocs = getReservationRoomsList(r);
  const roomNumbers = roomDocs.map((rm) => rm.roomNumber).filter(Boolean).join(', ') || 'TBA';
  const roomTypes = Array.from(new Set(roomDocs.map((rm) => rm.roomType).filter(Boolean))).join(' / ') || 'Standard Room';
  const roomCount = Math.max(1, roomDocs.length);

  const inDate = r?.checkInDate ? new Date(r.checkInDate) : new Date();
  const outDate = r?.checkOutDate ? new Date(r.checkOutDate) : new Date(Date.now() + 86400000);
  const nights = Math.max(1, Number(r?.nights) || Math.ceil((outDate - inDate) / 86400000) || 1);

  const totalAmount = Math.max(0, Number(r?.totalAmount) || 0);
  const advancePaid = Math.max(0, Number(r?.advancePaid) || 0);
  const balanceDue = Math.max(0, Math.round((totalAmount - advancePaid) * 100) / 100);
  const extraCharges = Math.max(0, Number(r?.extraCharges) || 0);
  const discount = Math.max(0, Number(r?.discount) || 0);
  const gstType = r?.gstType || 'none';
  const gstRate = gstType !== 'none' ? Math.max(0, Number(r?.gstRate) || 0) : 0;

  const roomSubtotal =
    Number(r?.roomSubtotal) > 0
      ? Number(r.roomSubtotal)
      : Math.max(0, gstType === 'exclusive' ? totalAmount - (Number(r?.taxAmount) || 0) - extraCharges + discount : totalAmount - extraCharges + discount);

  const perNightDisplay =
    Number(r?.ratePerNight) > 0
      ? Number(r.ratePerNight)
      : Math.round((roomSubtotal / nights) * 100) / 100;

  let taxableAmount = Number(r?.taxableAmount) || 0;
  let taxAmount = Number(r?.taxAmount) || 0;
  if (gstRate > 0 && taxAmount === 0) {
    const grossPre = Math.max(0, roomSubtotal + extraCharges - discount);
    if (gstType === 'inclusive') {
      taxableAmount = Math.round((grossPre / (1 + gstRate / 100)) * 100) / 100;
      taxAmount = Math.round((grossPre - taxableAmount) * 100) / 100;
    } else if (gstType === 'exclusive') {
      taxableAmount = grossPre;
      taxAmount = Math.round((grossPre * (gstRate / 100)) * 100) / 100;
    }
  }

  const roomRatesList = Array.isArray(r?.roomRates) ? r.roomRates : [];
  const hasPerRoomRates = roomRatesList.length > 1;
  const allSamePerRoom = hasPerRoomRates && roomRatesList.every((rr) => Number(rr.ratePerNight) === Number(roomRatesList[0]?.ratePerNight));
  const tariffRowsHtml = hasPerRoomRates && !allSamePerRoom
    ? roomRatesList.map((rr, idx) => {
        const rmRate = Math.max(0, Number(rr.ratePerNight) || 0);
        const rmSub = Math.round(rmRate * nights * 100) / 100;
        return `
          <tr>
            <td>${idx + 1}</td>
            <td>
              <b>Room ${esc(rr.roomNumber || (idx + 1))} (${esc(rr.roomType || 'Standard')})</b>
              <div style="font-size: 11px; color: #64748b; margin-top: 2px;">
                ${format(inDate, 'dd MMM yyyy')} to ${format(outDate, 'dd MMM yyyy')} &bull; ${esc(MEAL_PLAN_SHORT[r?.mealPlan] || 'Room Only')}
              </div>
            </td>
            <td class="mono">${esc(hostel.hsnSacCode || '996311')}</td>
            <td><b>${nights} Night${nights > 1 ? 's' : ''}</b></td>
            <td class="right mono">₹${rmRate.toLocaleString('en-IN')}</td>
            <td class="right mono"><b>₹${rmSub.toLocaleString('en-IN')}</b></td>
          </tr>
        `;
      }).join('')
    : `
          <tr>
            <td>1</td>
            <td>
              <b>Room Accommodation — Room ${esc(roomNumbers)} (${esc(roomTypes)})</b>
              <div style="font-size: 11px; color: #64748b; margin-top: 2px;">
                ${format(inDate, 'dd MMM yyyy')} to ${format(outDate, 'dd MMM yyyy')} &bull; ${esc(MEAL_PLAN_SHORT[r?.mealPlan] || 'Room Only')}
                ${hasPerRoomRates && allSamePerRoom ? ` &bull; <b>${roomCount} Rooms × ₹${Number(roomRatesList[0].ratePerNight || 0).toLocaleString('en-IN')}/room/night</b>` : ''}
              </div>
            </td>
            <td class="mono">${esc(hostel.hsnSacCode || '996311')}</td>
            <td><b>${nights} Night${nights > 1 ? 's' : ''}</b></td>
            <td class="right mono">${hasPerRoomRates && allSamePerRoom ? `₹${Number(roomRatesList[0].ratePerNight || 0).toLocaleString('en-IN')} × ${roomCount}` : `₹${perNightDisplay.toLocaleString('en-IN')}`}</td>
            <td class="right mono"><b>₹${roomSubtotal.toLocaleString('en-IN')}</b></td>
          </tr>
        `;
  const extraRowIndex = hasPerRoomRates && !allSamePerRoom ? roomRatesList.length + 1 : 2;

  const hotelState = (hostel.gstin || '').trim().slice(0, 2) || (hostel.stateCode || '').trim();
  const guestState = (r?.gstin || '').trim().slice(0, 2);
  const isInterState = Boolean(hotelState && guestState && hotelState !== guestState);
  const cgst = !isInterState && taxAmount > 0 ? Math.round((taxAmount / 2) * 100) / 100 : 0;
  const sgst = !isInterState && taxAmount > 0 ? Math.round((taxAmount - cgst) * 100) / 100 : 0;
  const igst = isInterState && taxAmount > 0 ? taxAmount : 0;

  const advanceHistory = Array.isArray(r?.advanceHistory) && r.advanceHistory.length > 0
    ? r.advanceHistory
    : advancePaid > 0
      ? [{ amount: advancePaid, paymentMethod: r?.paymentMethod || 'UPI', reference: r?.paymentReference || '', paidAt: r?.createdAt || new Date() }]
      : [];

  const statusConfig = {
    Confirmed: { label: '✓ CONFIRMED RESERVATION', bg: '#dcfce7', color: '#166534', border: '#86efac' },
    Tentative: { label: '⏳ TENTATIVE / ON HOLD', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
    'Checked-In': { label: '✓ GUEST CHECKED IN', bg: '#dbeafe', color: '#1e40af', border: '#93c5fd' },
    Cancelled: { label: '✕ RESERVATION CANCELLED', bg: '#ffe4e6', color: '#9f1239', border: '#fda4af' },
    'No-Show': { label: '⚠ MARKED NO-SHOW', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' }
  }[r?.status] || { label: esc(r?.status || 'CONFIRMED'), bg: '#f1f5f9', color: '#0f172a', border: '#cbd5e1' };

  const fullAddress = [hostel.address, hostel.city, hostel.pincode].filter(Boolean).join(', ');
  const waUrl = getReservationWhatsAppUrl(r);
  const issuedStr = format(r?.createdAt ? new Date(r.createdAt) : new Date(), 'dd MMM yyyy, hh:mm a');

  const termsLines = hostel.billTerms
    ? String(hostel.billTerms).split('\n').map((s) => s.trim()).filter(Boolean)
    : [
        `Standard Check-In time is ${hostel.checkInTime || '12:00 PM'} & Check-Out time is ${hostel.checkOutTime || '11:00 AM'}.`,
        'All guests must present a valid original Government Photo ID (Aadhaar / Passport / Driving License / Voter ID) upon arrival.',
        'Early check-in or late check-out is strictly subject to room availability and may attract additional charges.',
        'Advance payments are adjusted against final room folio at check-out as per hotel cancellation policy.'
      ];

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Reservation Voucher - ${esc(r?.reservationNumber || 'Booking')}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: ${includeActionToolbar ? '20px' : '0'};
      font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, Arial, sans-serif;
      background: ${includeActionToolbar ? '#f1f5f9' : '#ffffff'};
      color: #0f172a;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .toolbar {
      max-width: 820px;
      margin: 0 auto 16px auto;
      background: #0f172a;
      color: #fff;
      padding: 12px 18px;
      border-radius: 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      box-shadow: 0 10px 25px -5px rgba(15,23,42,0.25);
    }
    .btn {
      border: none;
      padding: 8px 14px;
      border-radius: 9px;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn-print { background: #ffffff; color: #0f172a; }
    .btn-wa { background: #10b981; color: #ffffff; }
    .btn-close { background: #334155; color: #e2e8f0; }

    .voucher {
      max-width: 820px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: ${includeActionToolbar ? '0 12px 32px -8px rgba(15, 23, 42, 0.12)' : 'none'};
    }
    .top-accent {
      height: 6px;
      background: linear-gradient(90deg, #0f172a 0%, #312e81 50%, #0f172a 100%);
    }
    .content { padding: 26px 30px; }

    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 20px;
      padding-bottom: 18px;
      border-bottom: 2px solid #0f172a;
    }
    .hotel-brand { display: flex; align-items: flex-start; gap: 14px; }
    .hotel-logo {
      max-height: 58px;
      max-width: 130px;
      object-fit: contain;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 4px;
      background: #fff;
    }
    .hotel-name {
      font-size: 22px;
      font-weight: 900;
      letter-spacing: -0.02em;
      color: #0f172a;
      margin: 0;
      text-transform: uppercase;
    }
    .hotel-meta {
      font-size: 11.5px;
      color: #475569;
      line-height: 1.55;
      margin-top: 4px;
    }
    .voucher-head-right { text-align: right; flex-shrink: 0; }
    .doc-title {
      font-size: 17px;
      font-weight: 900;
      letter-spacing: 0.04em;
      color: #0f172a;
      text-transform: uppercase;
    }
    .status-pill {
      display: inline-block;
      margin-top: 6px;
      padding: 5px 11px;
      border-radius: 8px;
      font-size: 10.5px;
      font-weight: 900;
      letter-spacing: 0.05em;
      background: ${statusConfig.bg};
      color: ${statusConfig.color};
      border: 1px solid ${statusConfig.border};
    }
    .ref-meta {
      font-size: 11.5px;
      color: #475569;
      margin-top: 7px;
      line-height: 1.5;
    }

    /* Stay Timeline Hero */
    .timeline-box {
      margin-top: 18px;
      background: #f8fafc;
      border: 1.5px solid #e2e8f0;
      border-radius: 14px;
      padding: 15px 20px;
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 14px;
    }
    .tl-label {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #64748b;
    }
    .tl-date {
      font-size: 16px;
      font-weight: 900;
      color: #0f172a;
      margin-top: 3px;
    }
    .tl-time {
      font-size: 11.5px;
      font-weight: 700;
      color: #475569;
      margin-top: 2px;
    }
    .tl-center {
      text-align: center;
      padding: 7px 16px;
      background: #0f172a;
      color: #ffffff;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 900;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      white-space: nowrap;
    }

    /* 2-Col Details Grid */
    .info-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      margin-top: 16px;
    }
    .info-card {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 14px 16px;
      background: #ffffff;
    }
    .section-cap {
      font-size: 10px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #64748b;
      margin-bottom: 8px;
      padding-bottom: 5px;
      border-bottom: 1px solid #f1f5f9;
    }
    .guest-primary {
      font-size: 15px;
      font-weight: 900;
      color: #0f172a;
    }
    .kv-row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      padding: 3px 0;
      color: #334155;
    }
    .kv-row span:first-child { color: #64748b; font-weight: 600; }
    .kv-row span:last-child { font-weight: 700; color: #0f172a; text-align: right; }

    /* Tariff Table */
    .tariff-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 18px;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      overflow: hidden;
    }
    .tariff-table th {
      background: #f1f5f9;
      color: #334155;
      font-size: 10.5px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      padding: 10px 12px;
      text-align: left;
      border-bottom: 1px solid #cbd5e1;
    }
    .tariff-table td {
      padding: 10px 12px;
      font-size: 12.5px;
      border-bottom: 1px solid #f1f5f9;
      color: #0f172a;
    }
    .right { text-align: right !important; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }

    /* Bottom Summary Split */
    .summary-grid {
      display: grid;
      grid-template-columns: 1.1fr 0.9fr;
      gap: 20px;
      margin-top: 16px;
      align-items: start;
    }
    .words-box {
      background: #f8fafc;
      border: 1px dashed #cbd5e1;
      border-radius: 12px;
      padding: 12px 14px;
    }
    .totals-box {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 12px 15px;
      background: #ffffff;
    }
    .tot-row {
      display: flex;
      justify-content: space-between;
      padding: 4.5px 0;
      font-size: 12.5px;
      color: #334155;
    }
    .tot-grand {
      border-top: 2px solid #0f172a;
      margin-top: 6px;
      padding-top: 8px;
      font-size: 15px;
      font-weight: 900;
      color: #0f172a;
    }
    .tot-adv { color: #047857; font-weight: 800; }
    .tot-due {
      margin-top: 6px;
      padding: 8px 10px;
      border-radius: 8px;
      background: ${balanceDue <= 0 ? '#ecfdf5' : '#fff1f2'};
      color: ${balanceDue <= 0 ? '#065f46' : '#9f1239'};
      border: 1px solid ${balanceDue <= 0 ? '#a7f3d0' : '#fecdd3'};
      font-weight: 900;
      font-size: 13px;
    }

    .footer-grid {
      margin-top: 20px;
      padding-top: 14px;
      border-top: 1px solid #e2e8f0;
      display: grid;
      grid-template-columns: 1.4fr 0.6fr;
      gap: 18px;
      align-items: end;
    }
    .terms-list {
      margin: 4px 0 0 0;
      padding-left: 16px;
      font-size: 10.5px;
      color: #475569;
      line-height: 1.55;
    }
    .sign-box { text-align: right; }
    .sign-line {
      display: inline-block;
      width: 175px;
      border-top: 1.5px solid #0f172a;
      padding-top: 5px;
      font-size: 11px;
      font-weight: 800;
      color: #0f172a;
      text-align: center;
    }
    .welcome-note {
      margin-top: 14px;
      padding-top: 10px;
      border-top: 1px dashed #cbd5e1;
      text-align: center;
      font-size: 11px;
      font-weight: 700;
      color: #475569;
    }

    @page { size: A4 portrait; margin: 10mm; }
    @media print {
      body { background: #ffffff !important; padding: 0 !important; }
      .toolbar { display: none !important; }
      .voucher { border: 1px solid #cbd5e1 !important; box-shadow: none !important; max-width: 100% !important; }
      .content { padding: 18px 22px !important; }
    }
  </style>
</head>
<body>
  ${includeActionToolbar ? `
  <div class="toolbar">
    <div style="font-size: 13px; font-weight: 800;">
      📋 Voucher ${esc(r?.reservationNumber)} &bull; ${esc(r?.guestName)}
    </div>
    <div style="display: flex; gap: 8px;">
      <button onclick="window.print()" class="btn btn-print">🖨️ Print / Save PDF</button>
      ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noreferrer" class="btn btn-wa">💬 Send on WhatsApp</a>` : ''}
      <button onclick="window.close()" class="btn btn-close">✕ Close</button>
    </div>
  </div>
  ` : ''}

  <div class="voucher">
    <div class="top-accent"></div>
    <div class="content">
      <!-- HEADER -->
      <div class="header">
        <div class="hotel-brand">
          ${hostel.logo ? `<img src="${hostel.logo}" alt="${esc(hostel.name || 'Hotel Logo')}" class="hotel-logo" />` : ''}
          <div>
            <h1 class="hotel-name">${esc(hostel.name || 'HOTEL RESERVATION')}</h1>
            <div class="hotel-meta">
              ${fullAddress ? `<div>${esc(fullAddress)}</div>` : ''}
              <div>
                ${hostel.contactNumber ? `Front Desk: <b>${esc(hostel.contactNumber)}</b>` : ''}
                ${hostel.contactNumber && hostel.email ? ' &nbsp;|&nbsp; ' : ''}
                ${hostel.email ? `Email: <b>${esc(hostel.email)}</b>` : ''}
              </div>
              ${hostel.gstin ? `<div>GSTIN: <b class="mono" style="color:#0f172a;">${esc(hostel.gstin)}</b>${hostel.state ? ` &nbsp;|&nbsp; State: <b>${esc(hostel.state)}</b>` : ''}</div>` : ''}
            </div>
          </div>
        </div>

        <div class="voucher-head-right">
          <div class="doc-title">Reservation Voucher</div>
          <div class="status-pill">${statusConfig.label}</div>
          <div class="ref-meta">
            <div>Booking Ref: <b class="mono" style="color:#0f172a;">${esc(r?.reservationNumber)}</b></div>
            <div>Issued On: <b>${esc(issuedStr)}</b></div>
            ${r?.bookingSource ? `<div>Channel: <b>${esc(r.bookingSource)}</b>${r.externalBookingRef ? ` (${esc(r.externalBookingRef)})` : ''}</div>` : ''}
          </div>
        </div>
      </div>

      <!-- CHECK-IN / CHECK-OUT HERO TIMELINE -->
      <div class="timeline-box">
        <div>
          <div class="tl-label">Check-In</div>
          <div class="tl-date">${format(inDate, 'EEE, dd MMM yyyy')}</div>
          <div class="tl-time">From ${format(inDate, 'hh:mm a')}${r?.expectedArrivalTime ? ` (ETA: ${esc(r.expectedArrivalTime)})` : ''}</div>
        </div>
        <div class="tl-center">
          🌙 ${nights} Night${nights > 1 ? 's' : ''} &bull; ${roomCount} Room${roomCount > 1 ? 's' : ''}
        </div>
        <div style="text-align: right;">
          <div class="tl-label">Check-Out</div>
          <div class="tl-date">${format(outDate, 'EEE, dd MMM yyyy')}</div>
          <div class="tl-time">By ${format(outDate, 'hh:mm a')}</div>
        </div>
      </div>

      <!-- GUEST & ACCOMMODATION DETAILS -->
      <div class="info-grid">
        <div class="info-card">
          <div class="section-cap">Primary Guest &amp; Billing Details</div>
          <div class="guest-primary">${esc(r?.guestName || 'Valued Guest')}</div>
          <div style="margin-top: 6px;">
            <div class="kv-row"><span>Mobile Number</span><span class="mono">${esc(r?.guestPhone || '—')}</span></div>
            ${r?.guestEmail ? `<div class="kv-row"><span>Email</span><span>${esc(r.guestEmail)}</span></div>` : ''}
            ${(r?.guestAddress || r?.guestCity) ? `<div class="kv-row"><span>Address / City</span><span>${esc([r.guestAddress, r.guestCity].filter(Boolean).join(', '))}</span></div>` : ''}
            ${r?.companyName ? `<div class="kv-row"><span>Company</span><span>${esc(r.companyName)}</span></div>` : ''}
            ${r?.gstin ? `<div class="kv-row"><span>Company GSTIN</span><span class="mono">${esc(r.gstin)}</span></div>` : ''}
            ${r?.idProofNumber ? `<div class="kv-row"><span>${esc(r.idProofType || 'ID Proof')}</span><span class="mono">${esc(r.idProofNumber)}</span></div>` : ''}
          </div>
        </div>

        <div class="info-card">
          <div class="section-cap">Accommodation &amp; Plan Summary</div>
          <div class="kv-row"><span>Assigned Room${roomCount > 1 ? 's' : ''}</span><span>Room ${esc(roomNumbers)}</span></div>
          ${(r?.isGroupBooking || roomCount > 1) ? `<div class="kv-row"><span>Group Booking</span><span>${esc(r?.groupName || `${r?.guestName || 'Guest'}'s Group`)}${r?.groupType ? ` (${esc(r.groupType)})` : ''}</span></div>` : ''}
          <div class="kv-row"><span>Room Category</span><span>${esc(roomTypes)}</span></div>
          <div class="kv-row">
            <span>Occupancy</span>
            <span>${Number(r?.adults || r?.occupants || 1)} Adult(s)${Number(r?.children) > 0 ? `, ${Number(r.children)} Child(ren)` : ''}</span>
          </div>
          <div class="kv-row"><span>Meal Plan</span><span>${esc(MEAL_PLAN_LABELS[r?.mealPlan] || MEAL_PLAN_LABELS.EP)}</span></div>
          ${r?.holdUntil && r?.status === 'Tentative' ? `<div class="kv-row"><span>Hold Valid Till</span><span style="color:#b45309;">${format(new Date(r.holdUntil), 'dd MMM yyyy, hh:mm a')}</span></div>` : ''}
        </div>
      </div>

      ${(r?.specialRequests || r?.cancellationReason) ? `
      <div style="margin-top: 12px; padding: 10px 14px; border-radius: 10px; background: ${r?.cancellationReason ? '#fff1f2' : '#eef2ff'}; border: 1px solid ${r?.cancellationReason ? '#fecdd3' : '#c7d2fe'}; font-size: 12px;">
        ${r?.specialRequests ? `<div><b>Special Guest Requests / Notes:</b> ${esc(r.specialRequests)}</div>` : ''}
        ${r?.cancellationReason ? `<div style="color:#9f1239; margin-top:${r?.specialRequests ? '4px' : '0'};"><b>Cancellation / Status Note:</b> ${esc(r.cancellationReason)}${Number(r?.refundAmount) > 0 ? ` (Refunded: ₹${Number(r.refundAmount).toLocaleString('en-IN')})` : ''}</div>` : ''}
      </div>
      ` : ''}

      <!-- TARIFF BREAKDOWN TABLE -->
      <table class="tariff-table">
        <thead>
          <tr>
            <th style="width: 5%;">#</th>
            <th style="width: 41%;">Particulars / Accommodation Description</th>
            <th style="width: 10%;">SAC</th>
            <th style="width: 14%;">Nights</th>
            <th class="right" style="width: 16%;">Rate</th>
            <th class="right" style="width: 14%;">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${tariffRowsHtml}
          ${extraCharges > 0 ? `
          <tr>
            <td>${extraRowIndex}</td>
            <td>
              <b>${esc(r?.extraChargesNote || 'Extra Bed / Meal / Additional Services')}</b>
            </td>
            <td class="mono">${esc(hostel.hsnSacCode || '996311')}</td>
            <td>1</td>
            <td class="right mono">₹${extraCharges.toLocaleString('en-IN')}</td>
            <td class="right mono"><b>₹${extraCharges.toLocaleString('en-IN')}</b></td>
          </tr>
          ` : ''}
        </tbody>
      </table>

      <!-- TOTALS & ADVANCE LEDGER -->
      <div class="summary-grid">
        <div class="space-y: 10px;">
          <div class="words-box">
            <div class="tl-label">Total Booking Amount in Words</div>
            <div style="font-size: 12.5px; font-weight: 800; font-style: italic; color: #0f172a; margin-top: 4px;">
              ${esc(numberToIndianWords(totalAmount))}
            </div>
          </div>

          ${advanceHistory.length > 0 ? `
          <div style="margin-top: 10px; border: 1px solid #d1fae5; background: #f0fdf4; border-radius: 10px; padding: 10px 12px;">
            <div style="font-size: 10px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.06em; color: #065f46; margin-bottom: 6px;">
              ✓ Advance Payment Receipt Log
            </div>
            ${advanceHistory.map((ah) => `
              <div style="display:flex; justify-content:space-between; font-size:11.5px; color:#064e3b; padding: 2px 0;">
                <span>${ah.paidAt ? format(new Date(ah.paidAt), 'dd MMM yyyy') : ''} &bull; <b>${esc(ah.paymentMethod || 'UPI')}</b>${ah.reference ? ` (Ref: ${esc(ah.reference)})` : ''}</span>
                <span class="mono" style="font-weight:800;">₹${Number(ah.amount || 0).toLocaleString('en-IN')}</span>
              </div>
            `).join('')}
          </div>
          ` : ''}
        </div>

        <div class="totals-box">
          <div class="tot-row">
            <span>Room Subtotal${gstType === 'inclusive' && gstRate > 0 ? ' (Incl. GST)' : ''}:</span>
            <span class="mono"><b>₹${roomSubtotal.toLocaleString('en-IN')}</b></span>
          </div>
          ${extraCharges > 0 ? `
          <div class="tot-row">
            <span>Extra / Add-on Charges:</span>
            <span class="mono"><b>+ ₹${extraCharges.toLocaleString('en-IN')}</b></span>
          </div>
          ` : ''}
          ${discount > 0 ? `
          <div class="tot-row" style="color: #047857;">
            <span>Special Discount:</span>
            <span class="mono">- ₹${discount.toLocaleString('en-IN')}</span>
          </div>
          ` : ''}
          ${gstRate > 0 && taxAmount > 0 ? `
          <div class="tot-row">
            <span>Taxable Value:</span>
            <span class="mono">₹${taxableAmount.toLocaleString('en-IN')}</span>
          </div>
          ${isInterState ? `
          <div class="tot-row">
            <span>IGST (${gstRate}%):</span>
            <span class="mono">₹${igst.toLocaleString('en-IN')}</span>
          </div>
          ` : `
          <div class="tot-row">
            <span>CGST (${gstRate / 2}%):</span>
            <span class="mono">₹${cgst.toLocaleString('en-IN')}</span>
          </div>
          <div class="tot-row">
            <span>SGST (${gstRate / 2}%):</span>
            <span class="mono">₹${sgst.toLocaleString('en-IN')}</span>
          </div>
          `}
          ` : ''}

          <div class="tot-row tot-grand">
            <span>Total Booking Amount:</span>
            <span class="mono">₹${totalAmount.toLocaleString('en-IN')}</span>
          </div>

          <div class="tot-row tot-adv">
            <span>Advance Received:</span>
            <span class="mono">- ₹${advancePaid.toLocaleString('en-IN')}</span>
          </div>

          <div class="tot-row tot-due">
            <span>${balanceDue <= 0 ? '✓ Fully Prepaid:' : 'Balance Payable at Check-In:'}</span>
            <span class="mono">₹${balanceDue.toLocaleString('en-IN')}</span>
          </div>
        </div>
      </div>

      <!-- POLICIES & SIGNATORY -->
      <div class="footer-grid">
        <div>
          <div class="tl-label">Reservation Policies &amp; Check-In Instructions</div>
          <ul class="terms-list">
            ${termsLines.slice(0, 5).map((line) => `<li>${esc(line.replace(/^\d+\.\s*/, ''))}</li>`).join('')}
          </ul>
        </div>
        <div class="sign-box">
          <div class="sign-line">
            Reservation Desk<br />
            <span style="font-weight: 600; font-size: 10px; color: #64748b;">(${esc(hostel.name || 'Authorized Signatory')})</span>
          </div>
        </div>
      </div>

      <div class="welcome-note">
        ✨ Thank you for reserving your stay with ${esc(hostel.name || 'us')}! We look forward to welcoming you. ✨
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function printReservationVoucher(reservation, autoPrint = true) {
  const html = buildReservationVoucherHtml(reservation, { includeActionToolbar: true });
  const win = window.open('', '_blank', 'width=920,height=920');
  if (!win) {
    alert('Please allow popups in your browser to view/download the Reservation Voucher PDF.');
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  if (autoPrint) {
    win.onload = () => {
      setTimeout(() => {
        try {
          win.focus();
          win.print();
        } catch (_) {}
      }, 300);
    };
  }
}
