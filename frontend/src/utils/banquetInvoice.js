import { format } from 'date-fns';
import { numberToWordsINR } from './invoice';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * Generates and prints an A4 Banquet Quotation / Event Proforma / GST Tax Invoice
 */
export function printBanquetInvoice(booking, mode = 'invoice') {
  if (!booking) return;
  const hostel = booking.hostel && typeof booking.hostel === 'object' ? booking.hostel : {};
  const hall = booking.hall && typeof booking.hall === 'object' ? booking.hall : {};
  const hotelName = hostel.name || 'NXHotel & Convention';
  const isQuote = mode === 'quote' || booking.status === 'Enquiry' || booking.status === 'Tentative';
  const docTitle = isQuote ? 'BANQUET QUOTATION / PROFORMA' : (booking.gstEnabled ? 'TAX INVOICE — BANQUET & EVENTS' : 'EVENT BILL / RECEIPT');

  const rows = [];
  if (Number(booking.hallRent) > 0) {
    rows.push({
      desc: `${booking.hallName || hall.name || 'Banquet Hall'} Rent (${booking.slotType || 'Full Day'} • ${booking.seatingStyle || 'Event'})`,
      qty: '1 Slot',
      rate: Number(booking.hallRent),
      total: Number(booking.hallRent)
    });
  }
  if (Number(booking.cateringTotal) > 0) {
    rows.push({
      desc: `Catering: ${booking.cateringPackageName || 'Buffet Menu'} (${booking.plateCount || 0} Plates)`,
      qty: `${booking.plateCount || 0} Plates`,
      rate: Number(booking.perPlateRate) || 0,
      total: Number(booking.cateringTotal)
    });
  }
  (booking.addOns || []).forEach((a) => {
    rows.push({
      desc: `${a.name} (${a.category || 'Add-On'})`,
      qty: `${a.quantity || 1}`,
      rate: Number(a.unitPrice) || 0,
      total: Number(a.total) || 0
    });
  });

  const subTotal = Number(booking.subTotal) || 0;
  const taxAmount = Number(booking.taxAmount) || 0;
  const cgst = Number((taxAmount / 2).toFixed(2));
  const sgst = Number((taxAmount / 2).toFixed(2));
  const grandTotal = Number(booking.grandTotal) || 0;
  const paidAmount = Number(booking.paidAmount) || 0;
  const balanceDue = Math.max(0, grandTotal - paidAmount);

  const eventDateDisp = booking.eventDate
    ? (() => {
        try {
          return format(new Date(`${booking.eventDate}T12:00:00`), 'dd MMM yyyy');
        } catch {
          return booking.eventDate;
        }
      })()
    : '—';

  const paymentRowsHtml = (booking.payments || [])
    .map(
      (p) => `
      <tr>
        <td style="padding:5px 8px;border-bottom:1px solid #e5e7eb;">${p.paidAt ? format(new Date(p.paidAt), 'dd MMM yyyy, hh:mm a') : '—'}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #e5e7eb;">${esc(p.paymentMethod)}${p.referenceNo ? ` (${esc(p.referenceNo)})` : ''}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #e5e7eb;">${esc(p.notes || '—')}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:700;">₹${Number(p.amount || 0).toLocaleString('en-IN')}</td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${esc(docTitle)} - ${esc(booking.bookingNumber)}</title>
<style>
  * { box-sizing: border-box; font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif; }
  body { margin: 0; padding: 24px; color: #111827; font-size: 12px; background: #fff; }
  .sheet { max-width: 820px; margin: 0 auto; border: 1.5px solid #111827; padding: 22px; border-radius: 10px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111827; padding-bottom: 14px; margin-bottom: 14px; }
  .title { font-size: 16px; font-weight: 900; letter-spacing: 0.04em; background: #111827; color: #fff; padding: 6px 12px; border-radius: 6px; display: inline-block; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px; }
  .box { border: 1px solid #d1d5db; border-radius: 8px; padding: 10px 12px; background: #f9fafb; }
  .box h4 { margin: 0 0 6px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #6b7280; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th { background: #111827; color: #fff; text-align: left; padding: 8px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; }
  td { padding: 8px; border-bottom: 1px solid #e5e7eb; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .totals { width: 320px; margin-left: auto; margin-top: 14px; border: 1px solid #d1d5db; border-radius: 8px; overflow: hidden; }
  .totals .row { display: flex; justify-content: space-between; padding: 6px 12px; border-bottom: 1px solid #e5e7eb; }
  .totals .grand { background: #111827; color: #fff; font-weight: 900; font-size: 14px; padding: 9px 12px; }
  @media print { body { padding: 0; } .no-print { display: none; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div style="font-size:20px;font-weight:900;">${esc(hotelName)}</div>
        <div style="color:#4b5563;margin-top:2px;">${esc(hostel.address || '')}</div>
        <div style="color:#4b5563;margin-top:2px;">📞 ${esc(hostel.contactNumber || '')}${hostel.email ? ` • ✉️ ${esc(hostel.email)}` : ''}</div>
        ${hostel.gstin ? `<div style="margin-top:4px;font-weight:700;">GSTIN: ${esc(hostel.gstin)} • SAC: ${esc(booking.sacCode || '996334')}</div>` : ''}
      </div>
      <div style="text-align:right;">
        <div class="title">${esc(docTitle)}</div>
        <div style="margin-top:8px;font-weight:800;">Booking #: ${esc(booking.bookingNumber)}</div>
        <div style="color:#4b5563;">Status: <strong>${esc(booking.status)}</strong></div>
        <div style="color:#4b5563;">Printed: ${format(new Date(), 'dd MMM yyyy, hh:mm a')}</div>
      </div>
    </div>

    <div class="grid2">
      <div class="box">
        <h4>Client / Organizer</h4>
        <div style="font-weight:800;font-size:13px;">${esc(booking.clientName)}</div>
        <div>📞 ${esc(booking.clientPhone)}</div>
        ${booking.companyName ? `<div>🏢 ${esc(booking.companyName)}</div>` : ''}
        ${booking.gstin ? `<div><strong>Client GSTIN:</strong> ${esc(booking.gstin)}</div>` : ''}
        ${booking.clientAddress ? `<div>${esc(booking.clientAddress)}</div>` : ''}
      </div>
      <div class="box">
        <h4>Event & Venue Details</h4>
        <div style="font-weight:800;font-size:13px;">${esc(booking.eventTitle)} (${esc(booking.eventType)})</div>
        <div><strong>Hall / Venue:</strong> ${esc(booking.hallName || hall.name)}</div>
        <div><strong>Date & Slot:</strong> ${esc(eventDateDisp)} • ${esc(booking.slotType)}</div>
        <div><strong>Expected Guests:</strong> ${booking.expectedGuests || 0} Pax • <strong>Setup:</strong> ${esc(booking.seatingStyle || 'Theater')}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:40px;">#</th>
          <th>Particulars / Package</th>
          <th class="num" style="width:90px;">Qty / Unit</th>
          <th class="num" style="width:110px;">Rate (₹)</th>
          <th class="num" style="width:120px;">Amount (₹)</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (r, idx) => `
        <tr>
          <td>${idx + 1}</td>
          <td style="font-weight:600;">${esc(r.desc)}</td>
          <td class="num">${esc(r.qty)}</td>
          <td class="num">₹${r.rate.toLocaleString('en-IN')}</td>
          <td class="num" style="font-weight:700;">₹${r.total.toLocaleString('en-IN')}</td>
        </tr>`
          )
          .join('')}
      </tbody>
    </table>

    <div class="totals">
      ${Number(booking.discountAmount) > 0 ? `<div class="row"><span>Discount</span><span>-₹${Number(booking.discountAmount).toLocaleString('en-IN')}</span></div>` : ''}
      <div class="row"><span>Taxable Value / Sub-Total</span><span>₹${subTotal.toLocaleString('en-IN')}</span></div>
      ${booking.gstEnabled && taxAmount > 0 ? `
        <div class="row"><span>CGST (${(Number(booking.gstRate) || 18) / 2}%)</span><span>₹${cgst.toLocaleString('en-IN')}</span></div>
        <div class="row"><span>SGST (${(Number(booking.gstRate) || 18) / 2}%)</span><span>₹${sgst.toLocaleString('en-IN')}</span></div>
      ` : ''}
      <div class="row grand"><span>Grand Total</span><span>₹${grandTotal.toLocaleString('en-IN')}</span></div>
      <div class="row" style="color:#047857;font-weight:700;"><span>Advance / Paid</span><span>₹${paidAmount.toLocaleString('en-IN')}</span></div>
      <div class="row" style="color:${balanceDue > 0 ? '#b91c1c' : '#047857'};font-weight:900;"><span>Balance Due</span><span>₹${balanceDue.toLocaleString('en-IN')}</span></div>
    </div>

    <div style="margin-top:10px;font-size:11px;color:#374151;">
      <strong>Amount in Words:</strong> ${esc(numberToWordsINR(grandTotal))}
    </div>

    ${(booking.payments || []).length > 0 ? `
      <div style="margin-top:16px;">
        <div style="font-size:10px;font-weight:800;text-transform:uppercase;color:#6b7280;margin-bottom:4px;">Payment Ledger</div>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Mode / Ref</th>
              <th>Notes</th>
              <th class="num">Amount</th>
            </tr>
          </thead>
          <tbody>${paymentRowsHtml}</tbody>
        </table>
      </div>
    ` : ''}

    <div style="margin-top:26px;display:flex;justify-content:space-between;align-items:flex-end;border-top:1px dashed #d1d5db;padding-top:14px;">
      <div style="font-size:10px;color:#6b7280;max-width:60%;">
        ${booking.notes ? `<div><strong>Event Notes:</strong> ${esc(booking.notes)}</div>` : ''}
        <div>Software Powered by NexisparkX • NXHotel PMS</div>
      </div>
      <div style="text-align:center;">
        <div style="height:32px;"></div>
        <div style="border-top:1px solid #111827;padding-top:4px;font-weight:700;font-size:11px;">Authorized Signatory</div>
      </div>
    </div>
  </div>
  <script>window.onload = () => setTimeout(() => window.print(), 250);</script>
</body>
</html>`;

  const w = window.open('', '_blank', 'width=920,height=720');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}
