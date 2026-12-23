/**
 * Official Pure-Node A4 PDF 1.4 Generator
 * Mirrors the exact PMS Print Invoice (GST Tax Invoice & Non-GST Hotel Receipt, Single & Group)
 * and Official Reservation Voucher templates (`frontend/src/utils/invoice.js` & `reservationVoucher.js`)
 * so every WhatsApp PDF attachment matches what the hotel prints from the dashboard.
 */

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_X = 34;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

function toAsciiClean(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/\u20B9/g, 'Rs.')
    .replace(/[•·]/g, '-')
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pdfEscape(str) {
  return toAsciiClean(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function fmtMoney(n) {
  const num = Math.round((Number(n) || 0) * 100) / 100;
  const formatted = num.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2
  });
  return `Rs. ${formatted}`;
}

function fmtDateTime(d) {
  if (!d) return '-';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '-';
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

function fmtDateShort(d) {
  if (!d) return '-';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '-';
  return dt.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function numberToWordsINR(num) {
  const n = Math.round(Math.max(0, Number(num) || 0));
  if (n <= 0) return 'Rupees Zero Only';

  const a = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'
  ];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigits = (x) => (x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : ''));
  const threeDigits = (x) => (x < 100 ? twoDigits(x) : `${a[Math.floor(x / 100)]} Hundred${x % 100 ? ' ' + twoDigits(x % 100) : ''}`);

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

function wrapText(str, maxChars = 54) {
  const clean = toAsciiClean(str);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

class SimplePdfCanvas {
  constructor() {
    this.ops = [];
  }

  rgbFill(r, g, b) {
    this.ops.push(`${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg`);
  }

  rgbStroke(r, g, b) {
    this.ops.push(`${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} RG`);
  }

  rectFill(x, yTop, w, h, r, g, b) {
    const yBottom = yTop - h;
    this.rgbFill(r, g, b);
    this.ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }

  rectStroke(x, yTop, w, h, r, g, b, lw = 0.75) {
    const yBottom = yTop - h;
    this.rgbStroke(r, g, b);
    this.ops.push(`${lw.toFixed(2)} w ${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
  }

  hLine(x1, x2, y, r = 226, g = 232, b = 240, lw = 0.75) {
    this.rgbStroke(r, g, b);
    this.ops.push(`${lw.toFixed(2)} w ${x1.toFixed(2)} ${y.toFixed(2)} m ${x2.toFixed(2)} ${y.toFixed(2)} l S`);
  }

  estimateWidth(str, font = 'F1', size = 10) {
    const clean = toAsciiClean(str);
    if (!clean) return 0;
    if (font === 'F3') return clean.length * size * 0.6;
    const boldScale = font === 'F2' ? 1.05 : 1.0;
    let estW = 0;
    for (const ch of clean) {
      if ('ilI|!:;., '.includes(ch)) estW += size * 0.27 * boldScale;
      else if ('tfjr()-/\\'.includes(ch)) estW += size * 0.34 * boldScale;
      else if ('WMm@%&'.includes(ch)) estW += size * 0.82 * boldScale;
      else if (ch >= 'A' && ch <= 'Z') estW += size * 0.64 * boldScale;
      else if (ch >= '0' && ch <= '9') estW += size * 0.55 * boldScale;
      else estW += size * 0.50 * boldScale;
    }
    return estW;
  }

  text(x, y, str, { font = 'F1', size = 10, color = [15, 23, 42] } = {}) {
    const esc = pdfEscape(str);
    if (!esc) return;
    this.rgbFill(color[0], color[1], color[2]);
    this.ops.push(`BT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${esc}) Tj ET`);
  }

  textRight(xRight, y, str, { font = 'F1', size = 10, color = [15, 23, 42] } = {}) {
    const clean = toAsciiClean(str);
    if (!clean) return;
    const estW = this.estimateWidth(clean, font, size);
    this.text(Math.max(MARGIN_X, xRight - estW), y, clean, { font, size, color });
  }

  textCenter(xCenter, y, str, { font = 'F1', size = 10, color = [15, 23, 42] } = {}) {
    const clean = toAsciiClean(str);
    if (!clean) return;
    const estW = this.estimateWidth(clean, font, size);
    this.text(Math.max(MARGIN_X, xCenter - estW / 2), y, clean, { font, size, color });
  }

  pillBadge(xRight, yTop, label, { bg = [239, 246, 255], border = [191, 219, 254], color = [29, 78, 216], fontSize = 7.5 } = {}) {
    const clean = toAsciiClean(label);
    const w = this.estimateWidth(clean, 'F2', fontSize) + 16;
    const h = 16;
    const x = xRight - w;
    this.rectFill(x, yTop, w, h, bg[0], bg[1], bg[2]);
    this.rectStroke(x, yTop, w, h, border[0], border[1], border[2], 0.8);
    this.text(x + 8, yTop - 11, clean, { font: 'F2', size: fontSize, color });
    return w;
  }

  buildPdfBuffer() {
    const streamStr = this.ops.join('\n');
    const streamLen = Buffer.byteLength(streamStr, 'latin1');

    const objects = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents 7 0 R >>\nendobj\n`,
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
      '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
      `7 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream\nendobj\n`
    ];

    const header = '%PDF-1.4\n';
    const chunks = [Buffer.from(header, 'latin1')];
    const offsets = [0];
    let byteOffset = chunks[0].length;

    for (const obj of objects) {
      offsets.push(byteOffset);
      const buf = Buffer.from(obj, 'latin1');
      chunks.push(buf);
      byteOffset += buf.length;
    }

    const xrefStart = byteOffset;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
    chunks.push(Buffer.from(xref + trailer, 'latin1'));
    return Buffer.concat(chunks);
  }
}

/**
 * Computes exact GST / Non-GST Invoice Math identical to `frontend/src/utils/invoice.js`
 */
function computeOfficialInvoiceBreakdown({ stay, payments = [], hostel = {}, groupStays = [] }) {
  const isGroup = Array.isArray(groupStays) && groupStays.length > 1;
  const targetStays = isGroup ? groupStays : [stay];
  const h = hostel?.name ? hostel : (stay?.hostel || {});
  const g = stay?.guest || {};

  const gstEnabled = targetStays.some((s) => Boolean(s?.gstApplied));
  const gstRate = Number(stay?.gstRate ?? h?.gstRate ?? 12);
  const taxInclusive = gstEnabled
    ? !targetStays.some((s) => Boolean(s?.gstApplied) && s?.gstType === 'exclusive' && Number(s?.taxAmount) > 0)
    : (h?.taxInclusive !== undefined ? Boolean(h.taxInclusive) : true);

  const hotelGstin = String(h?.gstin || '').trim().toUpperCase();
  const guestCompany = String(stay?.companyName || g?.companyName || '').trim();
  const guestGstin = String(stay?.gstin || g?.gstin || '').trim().toUpperCase();
  const billingAddress = String(stay?.billingAddress || g?.address || '').trim();
  const hotelStateCode = String(h?.stateCode || (hotelGstin.length >= 2 ? hotelGstin.slice(0, 2) : '')).trim();
  const guestStateCode = guestGstin.length >= 2 ? guestGstin.slice(0, 2) : '';
  const isInterState = Boolean(hotelStateCode && guestStateCode && hotelStateCode !== guestStateCode);
  const roomSac = String(h?.hsnSacCode || '996311').trim();

  const lineItems = [];
  let subTotal = 0;
  let totalTaxRecorded = 0;
  let restaurantChargesTotal = 0;
  let staysPaidSum = 0;
  let totalNights = 0;

  for (let i = 0; i < targetStays.length; i++) {
    const s = targetStays[i];
    const rmNo = s?.room?.roomNumber || `Room ${i + 1}`;
    const rmCat = s?.room?.roomType || s?.room?.category || 'Standard Room';
    const occName = s?.guest?.fullName || g?.fullName || 'Guest';

    const checkIn = s?.checkInDate ? new Date(s.checkInDate) : new Date();
    const outDate = s?.actualCheckOutDate || s?.expectedCheckOutDate ? new Date(s.actualCheckOutDate || s.expectedCheckOutDate) : new Date();
    const nights = Math.max(1, Math.ceil(Math.max(0, outDate - checkIn) / 86400000));
    totalNights = Math.max(totalNights, nights);

    const sCharges = Array.isArray(s?.charges) ? s.charges : [];
    const sChargesSum = sCharges.reduce((sum, ch) => sum + (Number(ch.amount) || 0), 0);
    const legacyExtra = sCharges.length === 0 ? (Number(s?.additionalCharges) || 0) : 0;
    const sRestSum = sCharges
      .filter((c) => String(c?.description || '').startsWith('Restaurant ('))
      .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
    restaurantChargesTotal += sRestSum;

    const sBilled = Number(s?.totalAmount) || 0;
    const sTaxRec = Boolean(s?.gstApplied) ? Math.max(0, Number(s?.taxAmount) || 0) : 0;
    const isExclusiveStay = Boolean(s?.gstApplied) && s?.gstType === 'exclusive' && sTaxRec > 0;

    const rawRent = Math.max(0, sBilled - sChargesSum - legacyExtra);
    const preTaxRent = isExclusiveStay ? Math.max(0, rawRent - sTaxRec) : rawRent;
    const displayRoomRent = gstEnabled && !taxInclusive ? preTaxRent : rawRent;
    const perNight = Math.round((displayRoomRent / nights) * 100) / 100;

    subTotal += displayRoomRent + sChargesSum + legacyExtra;
    totalTaxRecorded += sTaxRec;
    staysPaidSum += Number(s?.paidAmount) || 0;

    lineItems.push({
      title: isGroup ? `Room ${rmNo} (${rmCat}) - ${occName}` : `Room Accommodation Charges (Rm ${rmNo})`,
      subtitle: `${fmtDateShort(checkIn)} to ${fmtDateShort(outDate)} (${nights}N)`,
      sac: gstEnabled ? roomSac : '-',
      qty: `${nights}N`,
      rate: fmtMoney(perNight),
      amount: displayRoomRent
    });

    for (const ch of sCharges) {
      const cat = ch?.category || 'Other';
      const sac = (cat === 'Food' || cat === 'Beverage') ? '996331' : (cat === 'Laundry' ? '999712' : '996311');
      const amt = Number(ch?.amount) || 0;
      const qty = Math.max(1, Number(ch?.quantity) || 1);
      lineItems.push({
        title: `${ch?.description || cat}${isGroup ? ` (Rm ${rmNo})` : ''}`,
        subtitle: `${cat}${qty > 1 ? ` - Qty ${qty}` : ''}`,
        sac: gstEnabled ? sac : '-',
        qty: String(qty),
        rate: fmtMoney(amt / qty),
        amount: amt
      });
    }

    if (legacyExtra > 0) {
      lineItems.push({
        title: `Additional / Extra Charges${isGroup ? ` (Rm ${rmNo})` : ''}`,
        subtitle: 'Miscellaneous Folio Charge',
        sac: gstEnabled ? '996311' : '-',
        qty: '1',
        rate: fmtMoney(legacyExtra),
        amount: legacyExtra
      });
    }
  }

  subTotal = Math.round(subTotal * 100) / 100;
  const discountAmount = Math.max(0, Number(stay?.discountAmount) || 0);
  const totalBilledAll = targetStays.reduce((sum, s) => sum + (Number(s?.totalAmount) || 0), 0);

  let taxableAmount = Math.max(0, subTotal - restaurantChargesTotal);
  let totalGst = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  let baseGross = totalBilledAll;

  if (gstEnabled && gstRate > 0) {
    if (taxInclusive) {
      const incBase = Math.max(0, totalBilledAll - restaurantChargesTotal);
      if (totalTaxRecorded > 0) {
        totalGst = Math.round(totalTaxRecorded * 100) / 100;
        taxableAmount = Math.round(Math.max(0, incBase - totalGst) * 100) / 100;
      } else {
        taxableAmount = Math.round((incBase / (1 + gstRate / 100)) * 100) / 100;
        totalGst = Math.round((incBase - taxableAmount) * 100) / 100;
      }
      baseGross = subTotal;
    } else {
      taxableAmount = Math.round(Math.max(0, subTotal - restaurantChargesTotal) * 100) / 100;
      totalGst = totalTaxRecorded > 0
        ? Math.round(totalTaxRecorded * 100) / 100
        : Math.round((taxableAmount * (gstRate / 100)) * 100) / 100;
      baseGross = Math.round((subTotal + totalGst) * 100) / 100;
    }

    if (isInterState) {
      igst = totalGst;
    } else {
      cgst = Math.round((totalGst / 2) * 100) / 100;
      sgst = Math.round((totalGst - cgst) * 100) / 100;
    }
  }

  const grandTotalExact = Math.max(0, baseGross - discountAmount);
  const grandTotal = Math.round(grandTotalExact);
  const roundOff = Math.round((grandTotal - grandTotalExact) * 100) / 100;

  const paymentsTotal = Array.isArray(payments) && payments.length > 0
    ? payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    : 0;
  const totalPaid = Math.max(staysPaidSum, paymentsTotal);
  const balance = Math.max(0, Math.round((grandTotal - totalPaid) * 100) / 100);

  const invoiceNumber = isGroup
    ? (gstEnabled
        ? (stay?.mergedGstInvoiceNumber || stay?.groupId || `INV-${String(stay?._id || '').slice(-6).toUpperCase()}`)
        : (stay?.mergedNonGstInvoiceNumber || stay?.groupId || `BIL-${String(stay?._id || '').slice(-6).toUpperCase()}`))
    : (gstEnabled
        ? (stay?.gstInvoiceNumber || stay?.bookingNumber || `INV-${String(stay?._id || '').slice(-6).toUpperCase()}`)
        : (stay?.nonGstInvoiceNumber || stay?.bookingNumber || `BIL-${String(stay?._id || '').slice(-6).toUpperCase()}`));

  return {
    isGroup,
    targetStays,
    hostel: h,
    guest: g,
    gstEnabled,
    gstRate,
    taxInclusive,
    hotelGstin,
    guestCompany,
    guestGstin,
    billingAddress,
    isInterState,
    roomSac,
    lineItems,
    subTotal,
    discountAmount,
    taxableAmount,
    totalGst,
    cgst,
    sgst,
    igst,
    grandTotal,
    roundOff,
    totalPaid,
    balance,
    invoiceNumber,
    totalNights
  };
}

/**
 * Build Official A4 Guest Stay Invoice / Non-GST Receipt PDF Buffer
 * Visually & mathematically matches `frontend/src/utils/invoice.js`
 */
function buildStayInvoicePdfBuffer({ stay, payments = [], hostel = {}, groupStays = [] }) {
  const c = new SimplePdfCanvas();
  const inv = computeOfficialInvoiceBreakdown({ stay, payments, hostel, groupStays });
  const h = inv.hostel;
  const g = inv.guest;

  const topY = PAGE_H - 32;
  // Crisp Top Accent Line
  c.rectFill(MARGIN_X, topY, CONTENT_W, 4, 15, 23, 42);

  // 1. Clean White Official Header (Left: Hotel Meta | Right: Invoice Title + Pill + Stamp)
  const hY = topY - 12;
  const hotelName = String(h?.name || 'HOTEL PROPERTY').toUpperCase();
  c.text(MARGIN_X, hY - 16, hotelName, { font: 'F2', size: 17, color: [15, 23, 42] });

  let leftInfoY = hY - 31;
  if (h?.address) {
    const addrLine = [h.address, h.city, h.pincode].filter(Boolean).join(', ').slice(0, 62);
    c.text(MARGIN_X, leftInfoY, addrLine, { font: 'F1', size: 8.5, color: [100, 116, 139] });
    leftInfoY -= 12;
  }
  const contactLine = [
    h?.contactNumber ? `Phone: ${h.contactNumber}` : '',
    h?.email ? `Email: ${h.email}` : ''
  ].filter(Boolean).join('  |  ');
  if (contactLine) {
    c.text(MARGIN_X, leftInfoY, contactLine.slice(0, 65), { font: 'F1', size: 8.5, color: [71, 85, 105] });
    leftInfoY -= 12;
  }
  if (inv.gstEnabled && inv.hotelGstin) {
    c.text(MARGIN_X, leftInfoY, `GSTIN: ${inv.hotelGstin}  |  State: ${h?.state || 'India'}`, {
      font: 'F2',
      size: 8.5,
      color: [15, 23, 42]
    });
    leftInfoY -= 12;
  } else if (h?.fssaiNumber) {
    c.text(MARGIN_X, leftInfoY, `FSSAI: ${h.fssaiNumber}`, { font: 'F1', size: 8, color: [100, 116, 139] });
    leftInfoY -= 12;
  }

  // Right side of Header
  const rightX = MARGIN_X + CONTENT_W;
  const docHeading = inv.gstEnabled
    ? (inv.isGroup ? 'CONSOLIDATED TAX INVOICE' : 'TAX INVOICE')
    : (inv.isGroup ? 'CONSOLIDATED RECEIPT' : 'HOTEL RECEIPT');
  c.textRight(rightX, hY - 14, docHeading, { font: 'F2', size: 13.5, color: [15, 23, 42] });

  if (inv.gstEnabled) {
    c.pillBadge(rightX, hY - 22, 'GST REGISTERED TAX INVOICE', {
      bg: [239, 246, 255],
      border: [191, 219, 254],
      color: [29, 78, 216],
      fontSize: 7
    });
  } else {
    c.pillBadge(rightX, hY - 22, 'BILL OF SUPPLY / NON-GST', {
      bg: [241, 245, 249],
      border: [203, 213, 225],
      color: [71, 85, 105],
      fontSize: 7
    });
  }

  c.textRight(rightX, hY - 50, `Invoice #: ${inv.invoiceNumber}`, { font: 'F3', size: 9.5, color: [15, 23, 42] });
  const invDate = stay?.actualCheckOutDate || stay?.expectedCheckOutDate || new Date();
  c.textRight(rightX, hY - 62, `Date: ${fmtDateTime(invDate)}`, { font: 'F1', size: 8, color: [100, 116, 139] });

  c.pillBadge(
    rightX,
    hY - 68,
    inv.balance <= 0 ? 'FULLY PAID / SETTLED' : `BALANCE DUE: ${fmtMoney(inv.balance)}`,
    inv.balance <= 0
      ? { bg: [220, 252, 231], border: [134, 239, 172], color: [21, 128, 61], fontSize: 7.5 }
      : { bg: [254, 226, 226], border: [252, 165, 165], color: [185, 28, 28], fontSize: 7.5 }
  );

  // Header bottom rule
  const headerBottomY = Math.min(leftInfoY, hY - 90);
  c.hLine(MARGIN_X, rightX, headerBottomY, 15, 23, 42, 1.5);

  // 2. Guest & Stay 2-Column Info Box (Matching `info-grid`)
  let curY = headerBottomY - 12;
  const infoBoxH = 82;
  c.rectFill(MARGIN_X, curY, CONTENT_W, infoBoxH, 248, 250, 252);
  c.rectStroke(MARGIN_X, curY, CONTENT_W, infoBoxH, 226, 232, 240, 0.9);

  const midX = MARGIN_X + CONTENT_W * 0.52;
  c.text(MARGIN_X + 12, curY - 14, 'GUEST / CUSTOMER DETAILS', { font: 'F2', size: 7.5, color: [148, 163, 184] });
  c.text(MARGIN_X + 12, curY - 28, g?.fullName || 'Valued Guest', { font: 'F2', size: 11, color: [15, 23, 42] });
  c.text(MARGIN_X + 12, curY - 41, g?.mobileNumber ? `Mobile: +91 ${g.mobileNumber}` : 'Contact: N/A', { font: 'F1', size: 8.5, color: [71, 85, 105] });

  let gLineY = curY - 53;
  if (inv.guestCompany) {
    c.text(MARGIN_X + 12, gLineY, `Company: ${inv.guestCompany}`.slice(0, 44), { font: 'F2', size: 8.5, color: [30, 41, 59] });
    gLineY -= 11;
  }
  if (inv.guestGstin) {
    c.text(MARGIN_X + 12, gLineY, `Customer GSTIN: ${inv.guestGstin}`, { font: 'F3', size: 8, color: [67, 56, 202] });
    gLineY -= 11;
  } else if (g?.idProofType) {
    c.text(MARGIN_X + 12, gLineY, `ID: ${g.idProofType}${g.idProofNumber ? ` (${g.idProofNumber})` : ''}`.slice(0, 42), {
      font: 'F1',
      size: 8,
      color: [100, 116, 139]
    });
    gLineY -= 11;
  }
  if (inv.billingAddress && gLineY >= curY - infoBoxH + 8) {
    c.text(MARGIN_X + 12, gLineY, inv.billingAddress.slice(0, 45), { font: 'F1', size: 8, color: [100, 116, 139] });
  }

  const roomNumbersList = inv.targetStays.map((s) => s?.room?.roomNumber).filter(Boolean).join(', ') || 'N/A';
  const totalOcc = inv.targetStays.reduce((sum, s) => sum + (Number(s?.occupants) || 1), 0);
  c.text(midX, curY - 14, inv.isGroup ? 'GROUP STAY & RESERVATION' : 'STAY & RESERVATION', { font: 'F2', size: 7.5, color: [148, 163, 184] });
  c.text(midX, curY - 28, `Room No: ${roomNumbersList}`.slice(0, 38), { font: 'F2', size: 10.5, color: [15, 23, 42] });
  c.text(midX, curY - 41, `Check-In: ${fmtDateTime(stay?.checkInDate)}`, { font: 'F1', size: 8.5, color: [71, 85, 105] });
  c.text(midX, curY - 53, `Check-Out: ${fmtDateTime(stay?.actualCheckOutDate || stay?.expectedCheckOutDate)}`, { font: 'F1', size: 8.5, color: [71, 85, 105] });
  c.text(midX, curY - 65, `Duration: ${inv.totalNights} Night${inv.totalNights > 1 ? 's' : ''} | ${totalOcc} Occupant(s)`, { font: 'F1', size: 8, color: [71, 85, 105] });
  c.text(midX, curY - 76, `Place of Supply: ${h?.state || 'India'}${inv.gstEnabled ? (inv.isInterState ? ' (Inter-State IGST)' : ' (Intra-State)') : ''}`, {
    font: 'F1',
    size: 7.5,
    color: [100, 116, 139]
  });

  // 3. Itemized Particulars Table (Exact columns matching `invoice.js`: # | Particulars | SAC/HSN | Qty | Rate | Amount)
  curY -= infoBoxH + 14;
  c.rectFill(MARGIN_X, curY, CONTENT_W, 22, 15, 23, 42);
  c.text(MARGIN_X + 8, curY - 14, '#', { font: 'F2', size: 8, color: [255, 255, 255] });
  c.text(MARGIN_X + 26, curY - 14, 'PARTICULARS / DESCRIPTION', { font: 'F2', size: 8, color: [255, 255, 255] });
  c.textCenter(MARGIN_X + 296, curY - 14, 'SAC / HSN', { font: 'F2', size: 8, color: [255, 255, 255] });
  c.textCenter(MARGIN_X + 356, curY - 14, 'QTY', { font: 'F2', size: 8, color: [255, 255, 255] });
  c.textRight(MARGIN_X + 436, curY - 14, 'RATE', { font: 'F2', size: 8, color: [255, 255, 255] });
  c.textRight(rightX - 8, curY - 14, 'AMOUNT', { font: 'F2', size: 8, color: [255, 255, 255] });
  curY -= 22;

  const displayItems = inv.lineItems.length <= 10
    ? inv.lineItems
    : [
        ...inv.lineItems.slice(0, 9),
        {
          title: `Other Charges & Extras (${inv.lineItems.length - 9} items consolidated)`,
          subtitle: 'Consolidated itemized charges',
          sac: inv.gstEnabled ? '996319' : '-',
          qty: `${inv.lineItems.length - 9}`,
          rate: '-',
          amount: inv.lineItems.slice(9).reduce((s, r) => s + (Number(r.amount) || 0), 0)
        }
      ];

  displayItems.forEach((row, idx) => {
    const rowH = row.subtitle ? 26 : 20;
    c.hLine(MARGIN_X, rightX, curY - rowH, 226, 232, 240, 0.6);
    c.text(MARGIN_X + 8, curY - 13, String(idx + 1), { font: 'F1', size: 8.5, color: [100, 116, 139] });
    c.text(MARGIN_X + 26, curY - 12, row.title.slice(0, 44), { font: 'F2', size: 8.5, color: [15, 23, 42] });
    if (row.subtitle) {
      c.text(MARGIN_X + 26, curY - 22, row.subtitle.slice(0, 48), { font: 'F1', size: 7.2, color: [100, 116, 139] });
    }
    c.textCenter(MARGIN_X + 296, curY - 14, row.sac, { font: 'F3', size: 8, color: [71, 85, 105] });
    c.textCenter(MARGIN_X + 356, curY - 14, row.qty, { font: 'F2', size: 8, color: [15, 23, 42] });
    c.textRight(MARGIN_X + 436, curY - 14, row.rate, { font: 'F1', size: 8, color: [71, 85, 105] });
    c.textRight(rightX - 8, curY - 14, fmtMoney(row.amount), { font: 'F2', size: 8.5, color: [15, 23, 42] });
    curY -= rowH;
  });

  // 4. Summary Section (Left: Amount in Words + UPI Payment Info | Right: Exact Totals & Tax Breakdown)
  curY -= 16;
  const summaryTopY = curY;

  // Left Column: Amount in Words box
  const leftBoxW = 265;
  const wordsLines = wrapText(numberToWordsINR(inv.grandTotal), 42);
  const wordsBoxH = Math.max(42, 22 + wordsLines.length * 12);
  c.rectFill(MARGIN_X, summaryTopY, leftBoxW, wordsBoxH, 248, 250, 252);
  c.rectStroke(MARGIN_X, summaryTopY, leftBoxW, wordsBoxH, 203, 213, 225, 0.8);
  c.text(MARGIN_X + 10, summaryTopY - 13, 'AMOUNT IN WORDS', { font: 'F2', size: 7.5, color: [100, 116, 139] });
  wordsLines.slice(0, 2).forEach((wl, i) => {
    c.text(MARGIN_X + 10, summaryTopY - 26 - i * 11, wl, { font: 'F2', size: 8.5, color: [15, 23, 42] });
  });

  if (inv.balance > 0 && h?.upiId) {
    const upiTop = summaryTopY - wordsBoxH - 10;
    c.rectFill(MARGIN_X, upiTop, leftBoxW, 40, 253, 244, 255);
    c.rectStroke(MARGIN_X, upiTop, leftBoxW, 40, 240, 171, 252, 0.8);
    c.text(MARGIN_X + 10, upiTop - 13, 'PAY BALANCE VIA UPI', { font: 'F2', size: 7.5, color: [112, 26, 117] });
    c.text(MARGIN_X + 10, upiTop - 25, `UPI ID: ${h.upiId} | Due: ${fmtMoney(inv.balance)}`, { font: 'F2', size: 8.5, color: [74, 4, 78] });
    c.text(MARGIN_X + 10, upiTop - 35, 'Supports GPay, PhonePe, Paytm & BHIM UPI', { font: 'F1', size: 7, color: [100, 116, 139] });
  }

  // Right Column: Totals Breakdown
  const totX = MARGIN_X + leftBoxW + 22;
  let tY = summaryTopY - 10;

  c.text(totX, tY, 'Sub Total:', { font: 'F1', size: 8.5, color: [100, 116, 139] });
  c.textRight(rightX - 6, tY, fmtMoney(inv.subTotal), { font: 'F2', size: 9, color: [15, 23, 42] });
  tY -= 14;

  if (inv.discountAmount > 0) {
    c.text(totX, tY, 'Discount / Concession:', { font: 'F1', size: 8.5, color: [4, 120, 87] });
    c.textRight(rightX - 6, tY, `- ${fmtMoney(inv.discountAmount)}`, { font: 'F2', size: 8.5, color: [4, 120, 87] });
    tY -= 14;
  }

  if (inv.gstEnabled) {
    c.text(totX, tY, 'Taxable Value:', { font: 'F1', size: 8, color: [100, 116, 139] });
    c.textRight(rightX - 6, tY, fmtMoney(inv.taxableAmount), { font: 'F1', size: 8.5, color: [51, 65, 85] });
    tY -= 13;

    if (inv.isInterState) {
      c.text(totX, tY, `IGST (${inv.gstRate}%):`, { font: 'F1', size: 8, color: [100, 116, 139] });
      c.textRight(rightX - 6, tY, fmtMoney(inv.igst), { font: 'F1', size: 8.5, color: [51, 65, 85] });
      tY -= 13;
    } else {
      c.text(totX, tY, `CGST (${(inv.gstRate / 2).toFixed(1)}%):`, { font: 'F1', size: 8, color: [100, 116, 139] });
      c.textRight(rightX - 6, tY, fmtMoney(inv.cgst), { font: 'F1', size: 8.5, color: [51, 65, 85] });
      tY -= 13;
      c.text(totX, tY, `SGST (${(inv.gstRate / 2).toFixed(1)}%):`, { font: 'F1', size: 8, color: [100, 116, 139] });
      c.textRight(rightX - 6, tY, fmtMoney(inv.sgst), { font: 'F1', size: 8.5, color: [51, 65, 85] });
      tY -= 13;
    }

    if (inv.taxInclusive && inv.totalGst > 0) {
      c.text(totX, tY, `Total GST (${inv.gstRate}% Incl.):`, { font: 'F1', size: 8, color: [100, 116, 139] });
      c.textRight(rightX - 6, tY, fmtMoney(inv.totalGst), { font: 'F2', size: 8, color: [51, 65, 85] });
      tY -= 13;
    }
  } else {
    c.text(totX, tY, '* Regular Commercial Folio / Non-GST Bill', { font: 'F1', size: 7.5, color: [148, 163, 184] });
    tY -= 13;
  }

  if (inv.roundOff !== 0) {
    c.text(totX, tY, 'Round Off:', { font: 'F1', size: 8, color: [100, 116, 139] });
    const rText = inv.roundOff > 0 ? `+ Rs. ${inv.roundOff.toFixed(2)}` : `- Rs. ${Math.abs(inv.roundOff).toFixed(2)}`;
    c.textRight(rightX - 6, tY, rText, { font: 'F1', size: 8, color: [71, 85, 105] });
    tY -= 13;
  }

  // Thick Total Amount bar (exact `invoice.js` match)
  c.hLine(totX, rightX, tY + 6, 15, 23, 42, 1.5);
  c.text(totX, tY - 8, 'Total Amount:', { font: 'F2', size: 11, color: [15, 23, 42] });
  c.textRight(rightX - 6, tY - 8, fmtMoney(inv.grandTotal), { font: 'F2', size: 11.5, color: [15, 23, 42] });
  c.hLine(totX, rightX, tY - 15, 15, 23, 42, 1.5);
  tY -= 29;

  c.text(totX, tY, 'Paid / Advance:', { font: 'F2', size: 9, color: [22, 163, 74] });
  c.textRight(rightX - 6, tY, fmtMoney(inv.totalPaid), { font: 'F2', size: 9, color: [22, 163, 74] });
  tY -= 18;

  c.rectFill(totX - 4, tY + 12, rightX - totX + 4, 20, inv.balance > 0 ? 254 : 240, inv.balance > 0 ? 242 : 253, inv.balance > 0 ? 242 : 244);
  c.text(totX, tY - 2, inv.balance > 0 ? 'Balance Due:' : 'Net Balance:', {
    font: 'F2',
    size: 9.5,
    color: inv.balance > 0 ? [220, 38, 38] : [22, 163, 74]
  });
  c.textRight(rightX - 6, tY - 2, fmtMoney(inv.balance), {
    font: 'F2',
    size: 10,
    color: inv.balance > 0 ? [220, 38, 38] : [22, 163, 74]
  });

  // 5. Footer: Terms & Conditions + Authorized Signatory + Thank You (Fixed clean bottom band)
  const footerLineY = 122;
  c.hLine(MARGIN_X, rightX, footerLineY, 15, 23, 42, 1.1);
  c.text(MARGIN_X, footerLineY - 14, 'TERMS & CONDITIONS', { font: 'F2', size: 7.5, color: [148, 163, 184] });

  const defaultTerms = [
    `Check-out time is ${h?.checkOutTime || '11:00 AM'}.`,
    'Valid Govt ID proof required at check-in.',
    'Goods & services once billed are non-refundable.',
    'Disputes subject to local jurisdiction only.'
  ];
  const rawTerms = h?.billTerms
    ? String(h.billTerms).split('\n').map((s) => s.trim()).filter(Boolean)
    : defaultTerms;

  rawTerms.slice(0, 4).forEach((term, idx) => {
    const cleanTerm = term.replace(/^[0-9]+[.)]\s*/, '').slice(0, 62);
    c.text(MARGIN_X, footerLineY - 27 - idx * 11, `${idx + 1}. ${cleanTerm}`, { font: 'F1', size: 7.5, color: [100, 116, 139] });
  });

  const sigX = rightX - 155;
  c.hLine(sigX, rightX, 66, 15, 23, 42, 1.0);
  c.textCenter(sigX + 77.5, 54, 'Authorized Signatory', { font: 'F2', size: 8, color: [71, 85, 105] });
  c.textCenter(sigX + 77.5, 43, `(${String(h?.name || 'Hotel Front Desk').slice(0, 28)})`, { font: 'F1', size: 7.2, color: [148, 163, 184] });

  c.hLine(MARGIN_X, rightX, 34, 203, 213, 225, 0.7);
  c.textCenter(PAGE_W / 2, 20, `Thank you for choosing ${String(h?.name || 'us')}! Have a safe journey & visit again.`, {
    font: 'F2',
    size: 8,
    color: [100, 116, 139]
  });

  return c.buildPdfBuffer();
}

/**
 * Build Official A4 Reservation Confirmation / Hold Voucher PDF Buffer
 * Matches `frontend/src/utils/reservationVoucher.js`
 */
function buildReservationVoucherPdfBuffer({ reservation, hostel = {} }) {
  const c = new SimplePdfCanvas();
  const h = hostel?.name ? hostel : (reservation?.hostel || {});
  const hotelName = String(h?.name || 'HOTEL PROPERTY').toUpperCase();
  const rightX = MARGIN_X + CONTENT_W;

  const isTentative = reservation?.status === 'Tentative';
  const resNo = reservation?.reservationNumber || `RES-${String(reservation?._id || '').slice(-6).toUpperCase()}`;

  // 1. Top Accent & White Official Header
  const topY = PAGE_H - 32;
  c.rectFill(MARGIN_X, topY, CONTENT_W, 4, 49, 46, 129);
  const hY = topY - 12;

  c.text(MARGIN_X, hY - 16, hotelName, { font: 'F2', size: 17, color: [15, 23, 42] });
  const addrStr = [h?.address, h?.city, h?.pincode].filter(Boolean).join(', ');
  let ly = hY - 31;
  if (addrStr) {
    c.text(MARGIN_X, ly, addrStr.slice(0, 62), { font: 'F1', size: 8.5, color: [100, 116, 139] });
    ly -= 12;
  }
  const cLine = [h?.contactNumber ? `Front Desk: ${h.contactNumber}` : '', h?.email ? `Email: ${h.email}` : ''].filter(Boolean).join('  |  ');
  if (cLine) {
    c.text(MARGIN_X, ly, cLine.slice(0, 64), { font: 'F1', size: 8.5, color: [71, 85, 105] });
    ly -= 12;
  }
  c.text(MARGIN_X, ly, `Check-In: ${h?.checkInTime || '12:00 PM'}  |  Check-Out: ${h?.checkOutTime || '11:00 AM'}`, {
    font: 'F2',
    size: 8,
    color: [49, 46, 129]
  });

  c.textRight(rightX, hY - 14, 'RESERVATION VOUCHER', { font: 'F2', size: 13.5, color: [15, 23, 42] });
  c.pillBadge(
    rightX,
    hY - 22,
    isTentative ? 'TENTATIVE / ON HOLD' : 'CONFIRMED RESERVATION',
    isTentative
      ? { bg: [254, 243, 199], border: [252, 211, 77], color: [146, 64, 14], fontSize: 7.5 }
      : { bg: [220, 252, 231], border: [134, 239, 172], color: [22, 101, 52], fontSize: 7.5 }
  );
  c.textRight(rightX, hY - 50, `Booking Ref: ${resNo}`, { font: 'F3', size: 9.5, color: [15, 23, 42] });
  c.textRight(rightX, hY - 62, `Issued: ${fmtDateTime(reservation?.createdAt || new Date())}`, { font: 'F1', size: 8, color: [100, 116, 139] });

  const headerBottomY = Math.min(ly - 10, hY - 78);
  c.hLine(MARGIN_X, rightX, headerBottomY, 15, 23, 42, 1.5);

  // 2. Guest & Schedule 2-Column Card
  let curY = headerBottomY - 12;
  const boxH = 78;
  c.rectFill(MARGIN_X, curY, CONTENT_W, boxH, 248, 250, 252);
  c.rectStroke(MARGIN_X, curY, CONTENT_W, boxH, 226, 232, 240, 0.9);

  const roomDocs = Array.isArray(reservation?.rooms) && reservation.rooms.length > 0
    ? reservation.rooms
    : (reservation?.room ? [reservation.room] : []);
  const roomsLabel = roomDocs.map((r) => (r?.roomNumber ? `Rm ${r.roomNumber}` : '')).filter(Boolean).join(', ') || 'Assigned on Arrival';
  const typesLabel = Array.from(new Set(roomDocs.map((r) => r?.roomType).filter(Boolean))).join(' / ') || 'Standard Room';
  const nights = Math.max(1, Number(reservation?.nights) || 1);

  c.text(MARGIN_X + 12, curY - 14, 'PRIMARY GUEST DETAILS', { font: 'F2', size: 7.5, color: [148, 163, 184] });
  c.text(MARGIN_X + 12, curY - 28, reservation?.guestName || 'Guest', { font: 'F2', size: 11, color: [15, 23, 42] });
  c.text(MARGIN_X + 12, curY - 41, `Phone: +91 ${reservation?.guestPhone || '-'}${reservation?.guestCity ? ` | ${reservation.guestCity}` : ''}`, { font: 'F1', size: 8.5, color: [71, 85, 105] });
  if (reservation?.companyName) {
    c.text(MARGIN_X + 12, curY - 53, `Company: ${reservation.companyName}${reservation?.gstin ? ` (${reservation.gstin})` : ''}`.slice(0, 44), {
      font: 'F2',
      size: 8,
      color: [30, 41, 59]
    });
  }
  c.text(MARGIN_X + 12, curY - 66, `Meal Plan: ${reservation?.mealPlan || 'EP'} | Guests: ${reservation?.adults || 1} Adult(s)${reservation?.children > 0 ? `, ${reservation.children} Child` : ''}`, {
    font: 'F1',
    size: 8,
    color: [71, 85, 105]
  });

  const midX = MARGIN_X + CONTENT_W * 0.52;
  c.text(midX, curY - 14, 'STAY SCHEDULE & ROOMS', { font: 'F2', size: 7.5, color: [148, 163, 184] });
  c.text(midX, curY - 28, `${roomsLabel} (${typesLabel})`.slice(0, 38), { font: 'F2', size: 10, color: [15, 23, 42] });
  c.text(midX, curY - 41, `Check-In: ${fmtDateTime(reservation?.checkInDate)}`, { font: 'F1', size: 8.5, color: [51, 65, 85] });
  c.text(midX, curY - 53, `Check-Out: ${fmtDateTime(reservation?.checkOutDate)}`, { font: 'F1', size: 8.5, color: [51, 65, 85] });
  c.text(midX, curY - 66, `Duration: ${nights} Night${nights > 1 ? 's' : ''} | Source: ${reservation?.bookingSource || 'Direct'}`, {
    font: 'F1',
    size: 8,
    color: [71, 85, 105]
  });

  // 3. Tariff Breakdown Table
  curY -= boxH + 14;
  const gstRate = reservation?.gstType && reservation.gstType !== 'none' ? Math.max(0, Number(reservation?.gstRate) || 0) : 0;
  const hasGst = gstRate > 0 && Number(reservation?.taxAmount) > 0;
  const sacCode = String(h?.hsnSacCode || '996311');

  c.rectFill(MARGIN_X, curY, CONTENT_W, 22, 15, 23, 42);
  c.text(MARGIN_X + 8, curY - 14, '#', { font: 'F2', size: 8, color: [255, 255, 255] });
  c.text(MARGIN_X + 26, curY - 14, 'PARTICULARS', { font: 'F2', size: 8, color: [255, 255, 255] });
  c.textCenter(MARGIN_X + 296, curY - 14, 'SAC', { font: 'F2', size: 8, color: [255, 255, 255] });
  c.textCenter(MARGIN_X + 356, curY - 14, 'NIGHTS', { font: 'F2', size: 8, color: [255, 255, 255] });
  c.textRight(MARGIN_X + 436, curY - 14, 'RATE / N', { font: 'F2', size: 8, color: [255, 255, 255] });
  c.textRight(rightX - 8, curY - 14, 'AMOUNT', { font: 'F2', size: 8, color: [255, 255, 255] });
  curY -= 22;

  const totalAmt = Math.round(Math.max(0, Number(reservation?.totalAmount) || 0));
  const advAmt = Math.round(Math.max(0, Number(reservation?.advancePaid) || 0) * 100) / 100;
  const extraAmt = Math.max(0, Number(reservation?.extraCharges) || 0);
  const discAmt = Math.max(0, Number(reservation?.discount) || 0);
  const taxAmt = Math.max(0, Number(reservation?.taxAmount) || 0);
  const roomSubtotal = Number(reservation?.roomSubtotal) > 0
    ? Number(reservation.roomSubtotal)
    : Math.max(0, (reservation?.gstType === 'exclusive' ? totalAmt - taxAmt : totalAmt) - extraAmt + discAmt);

  const roomRates = Array.isArray(reservation?.roomRates) ? reservation.roomRates : [];
  const rows = [];
  if (roomRates.length > 1) {
    roomRates.slice(0, 6).forEach((rr) => {
      const rateN = Math.max(0, Number(rr.ratePerNight) || 0);
      rows.push({
        title: `Room ${rr.roomNumber || '-'} (${rr.roomType || 'Standard'})`,
        sub: `${fmtDateShort(reservation?.checkInDate)} to ${fmtDateShort(reservation?.checkOutDate)}`,
        rate: fmtMoney(rateN),
        amount: rateN * nights
      });
    });
  } else {
    rows.push({
      title: `Room Accommodation - ${roomsLabel} (${typesLabel})`,
      sub: `${fmtDateShort(reservation?.checkInDate)} to ${fmtDateShort(reservation?.checkOutDate)} - ${reservation?.mealPlan || 'EP'}`,
      rate: fmtMoney(Number(reservation?.ratePerNight) || roomSubtotal / nights),
      amount: roomSubtotal
    });
  }

  if (extraAmt > 0) {
    rows.push({
      title: reservation?.extraChargesNote || 'Extra Add-ons / Bed Charges',
      sub: 'Booking add-on',
      rate: fmtMoney(extraAmt),
      amount: extraAmt
    });
  }

  rows.forEach((r, idx) => {
    c.hLine(MARGIN_X, rightX, curY - 26, 226, 232, 240, 0.6);
    c.text(MARGIN_X + 8, curY - 13, String(idx + 1), { font: 'F1', size: 8.5, color: [100, 116, 139] });
    c.text(MARGIN_X + 26, curY - 12, r.title.slice(0, 44), { font: 'F2', size: 8.5, color: [15, 23, 42] });
    c.text(MARGIN_X + 26, curY - 22, r.sub.slice(0, 48), { font: 'F1', size: 7.2, color: [100, 116, 139] });
    c.textCenter(MARGIN_X + 296, curY - 14, hasGst ? sacCode : '-', { font: 'F3', size: 8, color: [71, 85, 105] });
    c.textCenter(MARGIN_X + 356, curY - 14, `${nights}N`, { font: 'F2', size: 8, color: [15, 23, 42] });
    c.textRight(MARGIN_X + 436, curY - 14, r.rate, { font: 'F1', size: 8, color: [71, 85, 105] });
    c.textRight(rightX - 8, curY - 14, fmtMoney(r.amount), { font: 'F2', size: 8.5, color: [15, 23, 42] });
    curY -= 26;
  });

  // 4. Amount in Words + Totals
  curY -= 16;
  const dueAtCheckIn = Math.max(0, Math.round((totalAmt - advAmt) * 100) / 100);
  const leftW = 265;
  const wordsLines = wrapText(numberToWordsINR(totalAmt), 42);
  const wBoxH = Math.max(42, 22 + wordsLines.length * 12);

  c.rectFill(MARGIN_X, curY, leftW, wBoxH, 248, 250, 252);
  c.rectStroke(MARGIN_X, curY, leftW, wBoxH, 203, 213, 225, 0.8);
  c.text(MARGIN_X + 10, curY - 13, 'TOTAL BOOKING VALUE IN WORDS', { font: 'F2', size: 7.5, color: [100, 116, 139] });
  wordsLines.slice(0, 2).forEach((wl, i) => {
    c.text(MARGIN_X + 10, curY - 26 - i * 11, wl, { font: 'F2', size: 8.5, color: [15, 23, 42] });
  });

  if (reservation?.specialRequests) {
    const reqY = curY - wBoxH - 12;
    c.text(MARGIN_X, reqY, 'SPECIAL REQUESTS:', { font: 'F2', size: 7.5, color: [100, 116, 139] });
    wrapText(reservation.specialRequests, 48).slice(0, 2).forEach((line, idx) => {
      c.text(MARGIN_X, reqY - 12 - idx * 11, line, { font: 'F1', size: 8, color: [51, 65, 85] });
    });
  }

  const totX = MARGIN_X + leftW + 22;
  let tY = curY - 10;
  c.text(totX, tY, 'Room & Add-ons Subtotal:', { font: 'F1', size: 8.5, color: [100, 116, 139] });
  c.textRight(rightX - 6, tY, fmtMoney(roomSubtotal + extraAmt), { font: 'F2', size: 9, color: [15, 23, 42] });
  tY -= 14;

  if (discAmt > 0) {
    c.text(totX, tY, 'Discount:', { font: 'F1', size: 8.5, color: [4, 120, 87] });
    c.textRight(rightX - 6, tY, `- ${fmtMoney(discAmt)}`, { font: 'F2', size: 8.5, color: [4, 120, 87] });
    tY -= 14;
  }

  if (hasGst) {
    const cgst = Math.round((taxAmt / 2) * 100) / 100;
    const sgst = Math.round((taxAmt - cgst) * 100) / 100;
    c.text(totX, tY, `CGST + SGST (${gstRate}% ${reservation?.gstType === 'inclusive' ? 'Incl.' : 'Excl.'}):`, { font: 'F1', size: 8, color: [100, 116, 139] });
    c.textRight(rightX - 6, tY, `${fmtMoney(cgst)} + ${fmtMoney(sgst)}`, { font: 'F1', size: 8.5, color: [51, 65, 85] });
    tY -= 14;
  }

  c.hLine(totX, rightX, tY + 6, 15, 23, 42, 1.5);
  c.text(totX, tY - 8, 'Total Tariff:', { font: 'F2', size: 11, color: [15, 23, 42] });
  c.textRight(rightX - 6, tY - 8, fmtMoney(totalAmt), { font: 'F2', size: 11.5, color: [15, 23, 42] });
  c.hLine(totX, rightX, tY - 15, 15, 23, 42, 1.5);
  tY -= 29;

  c.text(totX, tY, `Advance Paid (${reservation?.paymentMethod || 'Recorded'}):`, { font: 'F2', size: 8.5, color: [22, 163, 74] });
  c.textRight(rightX - 6, tY, fmtMoney(advAmt), { font: 'F2', size: 9, color: [22, 163, 74] });
  tY -= 18;

  c.rectFill(totX - 4, tY + 12, rightX - totX + 4, 20, dueAtCheckIn > 0 ? 255 : 240, dueAtCheckIn > 0 ? 251 : 253, dueAtCheckIn > 0 ? 235 : 244);
  c.text(totX, tY - 2, dueAtCheckIn > 0 ? 'Balance at Check-In:' : 'Payment Status:', {
    font: 'F2',
    size: 9.5,
    color: dueAtCheckIn > 0 ? [180, 83, 9] : [22, 163, 74]
  });
  c.textRight(rightX - 6, tY - 2, dueAtCheckIn > 0 ? fmtMoney(dueAtCheckIn) : 'FULLY PREPAID', {
    font: 'F2',
    size: 10,
    color: dueAtCheckIn > 0 ? [180, 83, 9] : [22, 163, 74]
  });

  // 5. Footer: Check-In Guidelines + Authorized Signatory
  const footerLineY = 122;
  c.hLine(MARGIN_X, rightX, footerLineY, 15, 23, 42, 1.1);
  c.text(MARGIN_X, footerLineY - 14, 'CHECK-IN GUIDELINES & POLICY', { font: 'F2', size: 7.5, color: [148, 163, 184] });
  const guidelines = [
    `Standard Check-In: ${h?.checkInTime || '12:00 PM'} | Check-Out: ${h?.checkOutTime || '11:00 AM'}.`,
    'Carry a valid original Govt. Photo ID (Aadhaar / Passport / DL) for all guests.',
    'Early check-in or late check-out is subject to room availability.',
    'Balance tariff is payable upon arrival unless fully prepaid.'
  ];
  guidelines.forEach((gLine, idx) => {
    c.text(MARGIN_X, footerLineY - 27 - idx * 11, `${idx + 1}. ${gLine}`, { font: 'F1', size: 7.5, color: [100, 116, 139] });
  });

  const sigX = rightX - 155;
  c.hLine(sigX, rightX, 66, 15, 23, 42, 1.0);
  c.textCenter(sigX + 77.5, 54, 'Reservation Desk', { font: 'F2', size: 8, color: [71, 85, 105] });
  c.textCenter(sigX + 77.5, 43, `(${String(h?.name || 'Hotel Front Desk').slice(0, 28)})`, { font: 'F1', size: 7.2, color: [148, 163, 184] });

  c.hLine(MARGIN_X, rightX, 34, 203, 213, 225, 0.7);
  c.textCenter(PAGE_W / 2, 20, `We look forward to hosting you at ${String(h?.name || 'our hotel')}!`, {
    font: 'F2',
    size: 8,
    color: [100, 116, 139]
  });

  return c.buildPdfBuffer();
}

module.exports = {
  buildStayInvoicePdfBuffer,
  buildReservationVoucherPdfBuffer,
  computeOfficialInvoiceBreakdown
};
