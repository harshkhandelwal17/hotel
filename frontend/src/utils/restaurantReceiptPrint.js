import { format } from 'date-fns';
import { tryDirectThermalPrint, getPrinterConfig } from './thermalPrinter';

function esc(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtCurrency(num) {
  const n = Number(num) || 0;
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtCurrencyPlain(num) {
  const n = Number(num) || 0;
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Convert number to Indian currency words
function numberToWordsINR(amount) {
  const num = Math.round(Number(amount) || 0);
  if (num === 0) return 'Zero Rupees Only';

  const single = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
  const teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function convertTwoDigits(n) {
    if (n < 10) return single[n];
    if (n < 20) return teens[n - 10];
    return tens[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + single[n % 10] : '');
  }

  function convertThreeDigits(n) {
    const hundred = Math.floor(n / 100);
    const rest = n % 100;
    let str = '';
    if (hundred > 0) str += single[hundred] + ' Hundred';
    if (rest > 0) {
      if (str !== '') str += ' and ';
      str += convertTwoDigits(rest);
    }
    return str;
  }

  const crore = Math.floor(num / 10000000);
  let rem = num % 10000000;
  const lakh = Math.floor(rem / 100000);
  rem = rem % 100000;
  const thousand = Math.floor(rem / 1000);
  rem = rem % 1000;
  const rest = rem;

  let parts = [];
  if (crore > 0) parts.push(convertThreeDigits(crore) + ' Crore');
  if (lakh > 0) parts.push(convertThreeDigits(lakh) + ' Lakh');
  if (thousand > 0) parts.push(convertThreeDigits(thousand) + ' Thousand');
  if (rest > 0) parts.push(convertThreeDigits(rest));

  return parts.join(' ') + ' Rupees Only';
}

/**
 * ⚡ Ultra-reliable hidden iframe print executor.
 * Never blocked by popup blockers! Does not leave ugly blank tabs.
 */
function executePrint(html, fallbackTitle = 'Print') {
  try {
    let iframe = document.getElementById('pos-print-frame');
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = 'pos-print-frame';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '1px';
      iframe.style.height = '1px';
      iframe.style.border = '0';
      iframe.style.opacity = '0.01';
      iframe.style.pointerEvents = 'none';
      document.body.appendChild(iframe);
    }

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();

    // Wait only until images decode (instant 20ms when no uncached images!)
    const imgs = Array.from(doc.images || []);
    const pendingImgs = imgs.filter(img => !img.complete);
    let printed = false;
    const firePrint = () => {
      if (printed) return;
      printed = true;
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (err) {
        console.warn('Iframe print error, falling back to window.open:', err);
        fallbackWindowPrint(html, fallbackTitle);
      }
    };

    if (pendingImgs.length === 0) {
      setTimeout(firePrint, 20);
    } else {
      let left = pendingImgs.length;
      const onDone = () => { if (--left <= 0) setTimeout(firePrint, 15); };
      pendingImgs.forEach(img => {
        img.addEventListener('load', onDone, { once: true });
        img.addEventListener('error', onDone, { once: true });
      });
      setTimeout(firePrint, 350);
    }
  } catch (err) {
    console.warn('executePrint iframe setup failed, using popup fallback:', err);
    fallbackWindowPrint(html, fallbackTitle);
  }
}

function fallbackWindowPrint(html, title) {
  const w = window.open('', '_blank');
  if (!w) {
    alert('Please allow popups for printing receipts.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

/**
 * 🖨️ 1. PETPOOJA-STYLE PROFESSIONAL THERMAL RECEIPT (80mm 3-inch & 58mm 2-inch)
 */
export function printRestaurantReceipt(order, hostel = null, formatType = null, customQrSvg = null) {
  const cfg = getPrinterConfig();
  const effectiveFormat = formatType || cfg.paperWidth || '80mm';
  const is58 = effectiveFormat === '58mm';
  const dateStr = order.createdAt 
    ? format(new Date(order.createdAt), 'dd/MM/yyyy, hh:mm a') 
    : format(new Date(), 'dd/MM/yyyy, hh:mm a');

  const hotelName = hostel?.name || 'Hotel Restaurant & Cafe';
  const hotelAddress = hostel?.address || '';
  const hotelPhone = hostel?.contactNumber || '';
  const hotelGst = hostel?.gstin || '';
  const fssai = hostel?.fssaiNumber || '';
  const upiId = hostel?.upiId?.trim() || '';
  const upiPayee = hostel?.upiPayeeName?.trim() || hotelName;

  const items = order.items || [];
  const subtotal = Number(order.subtotal) || Number(order.totalAmount) || 0;
  const discount = Number(order.discount) || 0;
  const taxable = Math.max(0, subtotal - discount);
  const taxAmount = Number(order.taxAmount) || 0;
  const taxPercent = Number(order.taxPercent) || 0;
  const igst = Number(order.igst) || 0;
  const cgst = Number(order.cgst) || (taxAmount > 0 && igst === 0 ? Math.round((taxAmount / 2) * 100) / 100 : 0);
  const sgst = Number(order.sgst) || (taxAmount > 0 && igst === 0 ? Math.round((taxAmount - cgst) * 100) / 100 : 0);
  const grandTotal = Number(order.totalAmount) || Math.round(taxable + taxAmount);

  // Generate UPI payment URL if UPI ID exists
  const targetLabel = order.tableOrRoom || order.orderType || 'Counter';
  const upiNote = `${targetLabel} - ${order.orderNumber}`;
  const upiUrl = upiId 
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(upiPayee)}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(upiNote)}` 
    : '';

  // Thermal width: 72mm for 80mm roll, 48mm for 58mm roll
  const printableWidth = is58 ? '48mm' : '72mm';
  const fontSizeBase = is58 ? '10px' : '11px';
  const fontSizeTitle = is58 ? '13px' : '15px';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Receipt - ${esc(order.orderNumber)}</title>
  <style>
    @page {
      size: ${is58 ? '58mm' : '80mm'} auto;
      margin: 0mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      margin: 0;
      padding: 0;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 100% !important;
      background: #ffffff !important;
      color: #000000 !important;
    }
    .receipt-wrapper {
      width: ${printableWidth};
      max-width: ${printableWidth};
      margin: 0 auto;
      padding: ${is58 ? '3px 2px' : '6px 4px'};
      font-family: 'Courier New', Courier, monospace, -apple-system, sans-serif;
      font-size: ${fontSizeBase};
      line-height: 1.25;
      background: #ffffff;
      box-sizing: border-box;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
      page-break-before: avoid !important;
      page-break-after: avoid !important;
    }
    .receipt-wrapper * {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    thead {
      display: table-row-group !important;
    }
    tr, td, th {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .text-left { text-align: left; }
    .font-bold { font-weight: bold; }
    .uppercase { text-transform: uppercase; }

    .header {
      text-align: center;
      margin-bottom: 4px;
    }
    .restaurant-name {
      font-size: ${fontSizeTitle};
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      line-height: 1.2;
    }
    .sub-meta {
      font-size: ${is58 ? '8.5px' : '9.5px'};
      margin-top: 1px;
      color: #222;
    }
    .dashed-line {
      border-top: 1px dashed #000;
      margin: 4px 0;
    }
    .double-line {
      border-top: 1px solid #000;
      border-bottom: 1px solid #000;
      height: 2px;
      margin: 4px 0;
    }
    .bill-title-box {
      border: 1px solid #000;
      padding: 2px 4px;
      margin: 3px 0;
      font-size: ${is58 ? '9px' : '10px'};
      font-weight: bold;
      text-align: center;
      text-transform: uppercase;
    }
    .meta-grid {
      font-size: ${is58 ? '9px' : '10px'};
      line-height: 1.35;
      margin-bottom: 3px;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
    }
    
    /* 80mm Table Styling */
    .items-table {
      width: 100%;
      border-collapse: collapse;
      font-size: ${fontSizeBase};
      margin: 3px 0;
    }
    .items-table th {
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      padding: 3px 0;
      font-weight: bold;
      font-size: ${is58 ? '9px' : '10px'};
      text-transform: uppercase;
    }
    .items-table td {
      padding: 2.5px 0;
      vertical-align: top;
    }

    /* 58mm 2-Line Item Styling */
    .item-58-block {
      border-bottom: 1px dotted #ccc;
      padding: 2px 0;
      font-size: 9.5px;
    }
    .item-58-name {
      font-weight: bold;
      text-transform: uppercase;
    }
    .item-58-calc {
      display: flex;
      justify-content: space-between;
      color: #333;
      font-size: 9px;
    }

    .calc-row {
      display: flex;
      justify-content: space-between;
      font-size: ${is58 ? '9.5px' : '10.5px'};
      margin-bottom: 2px;
    }
    .grand-total-row {
      display: flex;
      justify-content: space-between;
      font-size: ${is58 ? '13px' : '15px'};
      font-weight: 900;
      border-top: 1px solid #000;
      border-bottom: 1px solid #000;
      padding: 3px 0;
      margin: 4px 0;
    }
    .payment-badge {
      text-align: center;
      font-size: ${is58 ? '10px' : '11px'};
      font-weight: 900;
      border: 1px solid #000;
      padding: 3px 6px;
      margin: 4px 0;
      text-transform: uppercase;
    }
    .qr-section {
      text-align: center;
      margin: 6px 0 3px 0;
    }
    .qr-container {
      display: inline-block;
      padding: 4px;
      background: #fff;
    }
    .qr-caption {
      font-size: 8.5px;
      font-weight: bold;
      margin-top: 2px;
    }
    .footer {
      text-align: center;
      font-size: ${is58 ? '8.5px' : '9.5px'};
      margin-top: 6px;
      line-height: 1.35;
    }
    .paper-cut-space {
      height: 3mm;
      margin-bottom: 2mm;
    }
    @media print {
      html, body {
        width: 100% !important;
        height: auto !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
      }
      .receipt-wrapper {
        width: ${printableWidth} !important;
        max-width: 100% !important;
        margin: 0 auto !important;
        page-break-inside: avoid !important;
        break-inside: avoid !important;
      }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
<div class="receipt-wrapper">
  <div class="header">
    ${hostel?.logo ? `<img src="${hostel.logo}" alt="${esc(hotelName)}" style="max-height: 44px; max-width: 120px; object-fit: contain; margin: 0 auto 4px; display: block;" />` : ''}
    <div class="restaurant-name">${esc(hotelName)}</div>
    ${hotelAddress ? `<div class="sub-meta">${esc(hotelAddress)}</div>` : ''}
    ${hotelPhone ? `<div class="sub-meta">Tel: ${esc(hotelPhone)}</div>` : ''}
    ${hotelGst ? `<div class="sub-meta"><strong>GSTIN: ${esc(hotelGst)}</strong></div>` : ''}
    ${fssai ? `<div class="sub-meta">FSSAI Lic: ${esc(fssai)}</div>` : ''}
    
    <div class="bill-title-box">
      ${order.isB2B ? 'TAX INVOICE' : 'RETAIL BILL / CASH MEMO'}
    </div>
  </div>

  <div class="meta-grid">
    <div class="meta-row">
      <span>Bill #: <strong>${esc(order.orderNumber)}</strong></span>
      <span>${esc(order.orderType || 'Room Service')}</span>
    </div>
    <div class="meta-row">
      <span>Date: ${esc(dateStr)}</span>
      ${order.billedBy?.name ? `<span>By: ${esc(order.billedBy.name)}</span>` : ''}
    </div>
    ${order.tableOrRoom ? `
      <div class="meta-row" style="font-size: ${is58 ? '10px' : '11px'}; font-weight: 900; margin-top: 1px;">
        <span>Target: [ ${esc(order.tableOrRoom)} ]</span>
      </div>
    ` : ''}
    ${order.isB2B && order.companyName ? `
      <div class="meta-row">
        <span>M/s: <strong>${esc(order.companyName)}</strong></span>
      </div>
      ${order.gstin ? `<div class="meta-row"><span>GSTIN: <strong>${esc(order.gstin)}</strong></span></div>` : ''}
    ` : (order.guestName && order.guestName !== 'Walk-in Guest') ? `
      <div class="meta-row">
        <span>Guest: ${esc(order.guestName)}</span>
        ${order.guestPhone ? `<span>Mob: ${esc(order.guestPhone)}</span>` : ''}
      </div>
    ` : ''}
  </div>

  ${is58 ? `
    <!-- 58mm OPTIMIZED 2-LINE ITEM LIST (Zero Cutoff Guaranteed) -->
    <div class="dashed-line"></div>
    <div class="meta-row font-bold" style="font-size: 9px; text-transform: uppercase;">
      <span>Item Description</span>
      <span>Amount</span>
    </div>
    <div class="dashed-line"></div>
    ${items.map(it => `
      <div class="item-58-block">
        <div class="item-58-name" style="word-break: break-word; overflow-wrap: break-word;">${esc(it.name)}</div>
        ${it.notes ? `<div style="font-size: 8px; color: #555; font-style: italic; word-break: break-word;">(${esc(it.notes)})</div>` : ''}
        <div class="item-58-calc">
          <span>${it.quantity} x ₹${fmtCurrencyPlain(it.price)}</span>
          <span class="font-bold">₹${fmtCurrencyPlain(it.total || (it.price * it.quantity))}</span>
        </div>
      </div>
    `).join('')}
  ` : `
    <!-- 80mm STANDARD 4-COLUMN ITEM TABLE -->
    <table class="items-table">
      <thead>
        <tr>
          <th class="text-left" style="width: 46%;">Item</th>
          <th class="text-center" style="width: 14%;">Qty</th>
          <th class="text-right" style="width: 18%;">Rate</th>
          <th class="text-right" style="width: 22%;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${items.map(it => `
          <tr>
            <td class="text-left font-bold" style="word-break: break-word; overflow-wrap: break-word;">
              ${esc(it.name)}
              ${it.notes ? `<div style="font-size: 8.5px; font-weight: normal; color: #444; font-style: italic; word-break: break-word;">(${esc(it.notes)})</div>` : ''}
            </td>
            <td class="text-center">${it.quantity}</td>
            <td class="text-right font-mono">${fmtCurrencyPlain(it.price)}</td>
            <td class="text-right font-mono font-bold">${fmtCurrencyPlain(it.total || (it.price * it.quantity))}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `}

  <div class="dashed-line"></div>

  <!-- FINANCIAL BREAKDOWN -->
  <div class="calc-row">
    <span>Subtotal:</span>
    <span class="font-mono font-bold">${fmtCurrency(subtotal)}</span>
  </div>
  ${discount > 0 ? `
    <div class="calc-row">
      <span>Discount:</span>
      <span class="font-mono">-${fmtCurrency(discount)}</span>
    </div>
  ` : ''}
  ${taxAmount > 0 ? `
    <div class="calc-row">
      <span>Taxable Value:</span>
      <span class="font-mono">${fmtCurrency(taxable)}</span>
    </div>
    ${igst > 0 ? `
      <div class="calc-row">
        <span>IGST (${taxPercent}%):</span>
        <span class="font-mono">+${fmtCurrency(igst)}</span>
      </div>
    ` : `
      <div class="calc-row">
        <span>CGST (${(taxPercent / 2).toFixed(1)}%):</span>
        <span class="font-mono">+${fmtCurrency(cgst)}</span>
      </div>
      <div class="calc-row">
        <span>SGST (${(taxPercent / 2).toFixed(1)}%):</span>
        <span class="font-mono">+${fmtCurrency(sgst)}</span>
      </div>
    `}
  ` : ''}

  <div class="grand-total-row">
    <span>NET PAYABLE:</span>
    <span class="font-mono">${fmtCurrency(grandTotal)}</span>
  </div>

  <div class="payment-badge">
    ${order.paymentStatus === 'Charged to Room'
      ? `CHARGED TO ${esc(order.tableOrRoom || 'ROOM FOLIO')}`
      : (order.paymentStatus === 'Pending'
          ? `RUNNING CHECK • DUE: ${fmtCurrency(grandTotal)}`
          : (order.paymentMethod === 'Split' && Array.isArray(order.paymentBreakdown) && order.paymentBreakdown.length > 0
              ? `PAID SPLIT (${esc(order.paymentBreakdown.map(b => `${b.method} ₹${b.amount}`).join(' + '))})`
              : `PAID VIA ${esc(order.paymentMethod || 'CASH')}`))}
  </div>

  <div class="dashed-line"></div>

  <div class="footer">
    <div class="font-bold">THANK YOU! VISIT AGAIN</div>
    <div>GST SAC: 996331 (Restaurant Services)</div>
    <div style="font-size: 8px; color: #555; margin-top: 2px;">NX Hotel • Software Powered by NexisparkX</div>
  </div>

  <!-- Extra feed spacing so tear cutter doesn't cut through the text -->
  <div class="paper-cut-space"></div>
</div>
</body>
</html>`;

  const fallbackPrint = () => executePrint(html, `POS-Bill-${order.orderNumber}`);
  if (cfg.billTransport && cfg.billTransport !== 'browser' && effectiveFormat !== 'a4') {
    tryDirectThermalPrint({ kind: 'receipt', order, hostel, formatType: effectiveFormat }).then((res) => {
      if (!res.printedDirectly) fallbackPrint();
    });
  } else {
    fallbackPrint();
  }
}

/**
 * 🍳 2. KITCHEN ORDER TICKET (KOT) (80mm & 58mm)
 * High contrast, massive Table/Room indicator, no prices/taxes.
 */
export function printKitchenKOT(order, hostel = null, formatType = null) {
  const cfg = getPrinterConfig();
  const effectiveFormat = formatType || (cfg.paperWidth === '58mm' ? '58mm' : '80mm');
  const is58 = effectiveFormat === '58mm';
  const dateStr = order.createdAt 
    ? format(new Date(order.createdAt), 'dd/MM/yyyy, hh:mm a') 
    : format(new Date(), 'dd/MM/yyyy, hh:mm a');

  const hotelName = hostel?.name || 'Hotel Kitchen';
  const target = order.tableOrRoom || (order.orderType === 'Quick Counter' ? 'COUNTER / TAKEAWAY' : order.orderType || 'KITCHEN');
  const items = order.items || [];
  const printableWidth = is58 ? '48mm' : '72mm';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>KOT - ${esc(order.orderNumber)}</title>
  <style>
    @page {
      size: ${is58 ? '58mm' : '80mm'} auto;
      margin: 0mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      margin: 0;
      padding: 0;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 100% !important;
      background: #ffffff !important;
      color: #000000 !important;
    }
    .receipt-wrapper {
      width: ${printableWidth};
      max-width: ${printableWidth};
      margin: 0 auto;
      padding: ${is58 ? '3px 2px' : '6px 4px'};
      font-family: 'Courier New', Courier, monospace, -apple-system, sans-serif;
      font-size: ${is58 ? '11px' : '12px'};
      line-height: 1.25;
      background: #ffffff;
      box-sizing: border-box;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
      page-break-before: avoid !important;
      page-break-after: avoid !important;
    }
    .receipt-wrapper * {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    .text-center { text-align: center; }
    .text-left { text-align: left; }
    .font-bold { font-weight: bold; }
    .uppercase { text-transform: uppercase; }

    .kot-header-box {
      border: 2px solid #000;
      text-align: center;
      padding: 3px 0;
      margin-bottom: 4px;
      font-size: ${is58 ? '13px' : '15px'};
      font-weight: 900;
      letter-spacing: 1px;
    }
    .target-box {
      font-size: ${is58 ? '16px' : '20px'};
      font-weight: 900;
      text-align: center;
      border: 2px dashed #000;
      padding: 5px 2px;
      margin: 5px 0;
      text-transform: uppercase;
      background: #eee;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      font-size: ${is58 ? '9px' : '10.5px'};
      font-weight: bold;
      margin-bottom: 2px;
    }
    .dashed-line {
      border-top: 2px dashed #000;
      margin: 5px 0;
    }
    .kot-items-table {
      width: 100%;
      border-collapse: collapse;
      margin: 4px 0;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    .kot-items-table th {
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      padding: 3px 0;
      font-size: ${is58 ? '9.5px' : '11px'};
      text-transform: uppercase;
      font-weight: 900;
    }
    .kot-items-table td {
      padding: 4px 0;
      vertical-align: top;
      border-bottom: 1px dotted #888;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    .qty-badge {
      font-size: ${is58 ? '14px' : '17px'};
      font-weight: 900;
      text-align: center;
      display: block;
    }
    .item-name {
      font-size: ${is58 ? '11px' : '13px'};
      font-weight: 900;
      text-transform: uppercase;
    }
    .item-note {
      font-size: ${is58 ? '9px' : '10px'};
      font-weight: bold;
      font-style: italic;
      color: #111;
      margin-top: 2px;
      background: #f4f4f4;
      padding: 1px 3px;
    }
    .order-note-box {
      margin-top: 6px;
      padding: 4px;
      border: 1px solid #000;
      font-size: ${is58 ? '9.5px' : '11px'};
      font-weight: bold;
    }
    .footer {
      text-align: center;
      font-size: 9.5px;
      font-weight: 900;
      margin-top: 6px;
    }
    .paper-cut-space {
      height: 3mm;
      margin-bottom: 2mm;
    }
    @media print {
      html, body {
        width: 100% !important;
        height: auto !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
      }
      .receipt-wrapper {
        width: ${printableWidth} !important;
        max-width: 100% !important;
        margin: 0 auto !important;
        page-break-inside: avoid !important;
        break-inside: avoid !important;
      }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
<div class="receipt-wrapper">
  <div class="kot-header-box">
    KITCHEN KOT
  </div>

  <div class="target-box">
    ${esc(target)}
  </div>

  <div class="meta-row">
    <span>KOT #: <strong>${esc(order.orderNumber)}</strong></span>
    <span>${esc(order.orderType || 'Room Service')}</span>
  </div>
  <div class="meta-row">
    <span>Time: ${esc(dateStr)}</span>
    ${order.guestName && order.guestName !== 'Walk-in Guest' ? `<span>${esc(order.guestName)}</span>` : ''}
  </div>

  <div class="dashed-line"></div>

  <table class="kot-items-table">
    <thead>
      <tr>
        <th style="width: 24%; text-align: center;">Qty</th>
        <th style="width: 76%; text-align: left;">Item & Cooking Notes</th>
      </tr>
    </thead>
    <tbody>
      ${items.map(it => `
        <tr>
          <td class="qty-badge">${it.quantity}x</td>
          <td>
            <div class="item-name" style="word-break: break-word; overflow-wrap: break-word;">${esc(it.name)}</div>
            ${it.notes ? `<div class="item-note" style="word-break: break-word; overflow-wrap: break-word;">👉 Note: ${esc(it.notes)}</div>` : ''}
          </td>
        </tr>
      `).join('')}
    </tbody>
  </table>

  ${order.notes ? `
    <div class="order-note-box">
      <strong>Special Instruction:</strong><br>
      ${esc(order.notes)}
    </div>
  ` : ''}

  <div class="dashed-line"></div>
  <div class="footer">
    *** CHEF COPY - PREPARE ORDER ***
  </div>

  <div class="paper-cut-space"></div>
</div>
</body>
</html>`;

  const fallbackPrint = () => executePrint(html, `KOT-${order.orderNumber}`);
  const activeKotTransport = cfg.kotMode === 'same' ? cfg.billTransport : cfg.kotMode;
  if (activeKotTransport && activeKotTransport !== 'browser') {
    tryDirectThermalPrint({ kind: 'kot', order, hostel, formatType: effectiveFormat }).then((res) => {
      if (!res.printedDirectly) fallbackPrint();
    });
  } else {
    fallbackPrint();
  }
}

/**
 * Instant test slip (Hardware ESC/POS or Browser thermal dialog)
 */
export async function printThermalTestSlip(hostel = null) {
  const cfg = getPrinterConfig();
  const res = await tryDirectThermalPrint({ kind: 'receipt', order: {}, hostel, formatType: cfg.paperWidth, isTest: true });
  if (res.printedDirectly) return res;
  printRestaurantReceipt({
    orderNumber: 'TEST-001',
    orderType: 'Quick Counter',
    tableOrRoom: 'TEST PRINTER',
    guestName: 'Test Print',
    items: [{ name: 'Test Thermal Print OK', price: 1, quantity: 1, total: 1 }],
    subtotal: 1,
    discount: 0,
    taxPercent: 0,
    taxAmount: 0,
    totalAmount: 1,
    paymentStatus: 'Paid',
    paymentMethod: 'Cash'
  }, hostel, cfg.paperWidth === 'a4' ? '80mm' : cfg.paperWidth);
  return { printedDirectly: false, reason: res.error || 'browser_dialog_opened' };
}

/**
 * 📄 3. CORPORATE & B2B GST TAX INVOICE (Full A4 / A5 Standard Format)
 */
export function printRestaurantGstInvoice(order, hostel = null) {
  const dateStr = order.createdAt 
    ? format(new Date(order.createdAt), 'dd MMMM yyyy, hh:mm a') 
    : format(new Date(), 'dd MMMM yyyy, hh:mm a');

  const hotelName = hostel?.name || 'Hotel Restaurant';
  const hotelAddress = hostel?.address || '';
  const hotelPhone = hostel?.contactNumber || '';
  const hotelEmail = hostel?.email || '';
  const hotelGst = hostel?.gstin || '';
  const fssai = hostel?.fssaiNumber || '';
  const upiId = hostel?.upiId?.trim() || '';

  const clientName = order.companyName || order.guestName || 'Valued Customer';
  const clientGst = order.gstin || '';
  const clientAddress = order.billingAddress || '';
  const items = order.items || [];

  const subtotal = Number(order.subtotal) || Number(order.totalAmount) || 0;
  const discount = Number(order.discount) || 0;
  const taxableValue = Math.max(0, subtotal - discount);
  const totalTax = Number(order.taxAmount) || 0;
  const cgst = Number(order.cgst) || Math.round((totalTax / 2) * 100) / 100;
  const sgst = Number(order.sgst) || Math.round((totalTax - cgst) * 100) / 100;
  const igst = Number(order.igst) || 0;
  const grandTotal = Number(order.totalAmount) || Math.round(taxableValue + totalTax);

  const amountInWords = numberToWordsINR(grandTotal);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>GST Tax Invoice - ${esc(order.orderNumber)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm 12mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0f172a;
      background: #f8fafc;
    }
    .invoice-card {
      max-width: 800px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      padding: 24px 28px;
      box-shadow: 0 4px 20px rgba(0,0,0,0.06);
    }
    .header-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 16px;
      margin-bottom: 18px;
    }
    .hotel-brand {
      font-size: 24px;
      font-weight: 900;
      text-transform: uppercase;
      color: #0f172a;
      letter-spacing: -0.5px;
    }
    .hotel-details {
      font-size: 11px;
      color: #475569;
      margin-top: 4px;
      line-height: 1.5;
    }
    .invoice-title-block {
      text-align: right;
    }
    .invoice-title {
      font-size: 18px;
      font-weight: 900;
      text-transform: uppercase;
      color: #047857;
      letter-spacing: 0.5px;
    }
    .invoice-meta {
      font-size: 11px;
      color: #334155;
      margin-top: 4px;
      line-height: 1.5;
    }
    .billing-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 12px 16px;
      margin-bottom: 20px;
      font-size: 12px;
    }
    .billing-title {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      color: #64748b;
      margin-bottom: 4px;
      letter-spacing: 0.5px;
    }
    .billing-name {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
    }
    .billing-sub {
      color: #475569;
      margin-top: 2px;
      line-height: 1.4;
    }
    table.data-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      margin-bottom: 20px;
    }
    table.data-table th {
      background: #0f172a;
      color: #ffffff;
      padding: 9px 12px;
      font-weight: 700;
      text-transform: uppercase;
      font-size: 10px;
      letter-spacing: 0.5px;
    }
    table.data-table td {
      padding: 9px 12px;
      border-bottom: 1px solid #e2e8f0;
      color: #1e293b;
    }
    table.data-table tr:nth-child(even) td {
      background: #f8fafc;
    }
    .summary-section {
      display: flex;
      justify-content: space-between;
      gap: 24px;
      margin-top: 10px;
      margin-bottom: 24px;
    }
    .words-box {
      flex: 1;
      background: #f1f5f9;
      border-radius: 8px;
      padding: 12px 14px;
      font-size: 11px;
      color: #334155;
    }
    .totals-box {
      width: 320px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 12px 16px;
      font-size: 12px;
    }
    .totals-row {
      display: flex;
      justify-content: space-between;
      margin-bottom: 6px;
      color: #475569;
    }
    .totals-row.grand {
      border-top: 2px solid #0f172a;
      padding-top: 8px;
      margin-top: 8px;
      font-size: 15px;
      font-weight: 900;
      color: #0f172a;
    }
    .footer-signatures {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-top: 1px solid #cbd5e1;
      padding-top: 28px;
      margin-top: 24px;
      font-size: 11px;
    }
    .sign-box {
      text-align: center;
      width: 200px;
      border-top: 1px dashed #64748b;
      padding-top: 6px;
      color: #475569;
      font-weight: 700;
    }
    .no-print {
      text-align: center;
      margin-bottom: 16px;
    }
    .btn-print {
      background: #059669;
      color: #ffffff;
      border: none;
      padding: 8px 24px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    @media print {
      .no-print { display: none; }
      body { padding: 0; background: #ffffff; }
      .invoice-card { border: none; box-shadow: none; padding: 0; max-width: 100%; }
    }
  </style>
</head>
<body>
  <div class="no-print">
    <button class="btn-print" onclick="window.print()">🖨️ Print / Save GST Tax Invoice PDF</button>
  </div>

  <div class="invoice-card">
    <div class="header-row">
      <div>
        <div class="hotel-brand">${esc(hotelName)}</div>
        <div class="hotel-details">
          ${hotelAddress ? `${esc(hotelAddress)}<br>` : ''}
          ${hotelPhone ? `Phone: ${esc(hotelPhone)} | ` : ''}
          ${hotelEmail ? `Email: ${esc(hotelEmail)}<br>` : ''}
          ${hotelGst ? `<strong>GSTIN: ${esc(hotelGst)}</strong><br>` : ''}
          ${fssai ? `FSSAI Lic No: <strong>${esc(fssai)}</strong>` : ''}
        </div>
      </div>
      <div class="invoice-title-block">
        <div class="invoice-title">TAX INVOICE</div>
        <div class="invoice-meta">
          <strong>Invoice No:</strong> ${esc(order.orderNumber)}<br>
          <strong>Date:</strong> ${esc(dateStr)}<br>
          <strong>SAC Code:</strong> ${esc(order.hsnSacCode || '996331')} (Restaurant Service)
        </div>
      </div>
    </div>

    <div class="billing-grid">
      <div>
        <div class="billing-title">Billed To (Client / Guest)</div>
        <div class="billing-name">${esc(clientName)}</div>
        ${clientGst ? `<div class="billing-sub"><strong>GSTIN / UIN:</strong> ${esc(clientGst)}</div>` : ''}
        ${clientAddress ? `<div class="billing-sub">${esc(clientAddress)}</div>` : ''}
        ${order.guestPhone ? `<div class="billing-sub">Mobile: ${esc(order.guestPhone)}</div>` : ''}
      </div>
      <div>
        <div class="billing-title">Order Details</div>
        <div class="billing-sub"><strong>Type:</strong> ${esc(order.orderType || 'Room Service')}</div>
        ${order.tableOrRoom ? `<div class="billing-sub"><strong>Room / Table:</strong> ${esc(order.tableOrRoom)}</div>` : ''}
        <div class="billing-sub"><strong>Payment Mode:</strong> ${esc(
          order.paymentMethod === 'Split' && Array.isArray(order.paymentBreakdown) && order.paymentBreakdown.length > 0
            ? `Split (${order.paymentBreakdown.map(b => `${b.method} ₹${b.amount}`).join(' + ')})`
            : (order.paymentMethod || 'Cash')
        )}</div>
        <div class="billing-sub"><strong>Status:</strong> ${esc(order.paymentStatus || 'Paid')}</div>
      </div>
    </div>

    <table class="data-table">
      <thead>
        <tr>
          <th style="width: 6%; text-align: center;">#</th>
          <th style="width: 44%; text-align: left;">Item Description</th>
          <th style="width: 12%; text-align: center;">SAC</th>
          <th style="width: 10%; text-align: center;">Qty</th>
          <th style="width: 13%; text-align: right;">Rate (₹)</th>
          <th style="width: 15%; text-align: right;">Amount (₹)</th>
        </tr>
      </thead>
      <tbody>
        ${items.map((it, idx) => `
          <tr>
            <td style="text-align: center; color: #64748b;">${idx + 1}</td>
            <td>
              <strong>${esc(it.name)}</strong>
              ${it.notes ? `<div style="font-size: 10px; color: #64748b; font-style: italic;">(${esc(it.notes)})</div>` : ''}
            </td>
            <td style="text-align: center; font-family: monospace;">${esc(order.hsnSacCode || '996331')}</td>
            <td style="text-align: center; font-weight: 700;">${it.quantity}</td>
            <td style="text-align: right; font-family: monospace;">${fmtCurrencyPlain(it.price)}</td>
            <td style="text-align: right; font-family: monospace; font-weight: 700;">${fmtCurrencyPlain(it.total || (it.price * it.quantity))}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <div class="summary-section">
      <div class="words-box">
        <strong>Amount Chargeable (in words):</strong><br>
        <span style="font-size: 12px; font-weight: 700; color: #0f172a; margin-top: 4px; display: block;">
          ${esc(amountInWords)}
        </span>
        <div style="margin-top: 12px; font-size: 10px; color: #64748b; line-height: 1.4;">
          • Food & Beverage Restaurant Services under GST SAC 996331.<br>
          • This is a system-generated official Tax Invoice.
          ${upiId ? `<br>• UPI ID for settlement: <strong>${esc(upiId)}</strong>` : ''}
        </div>
      </div>

      <div class="totals-box">
        <div class="totals-row">
          <span>Sub Total:</span>
          <span style="font-family: monospace; font-weight: 700;">${fmtCurrency(subtotal)}</span>
        </div>
        ${discount > 0 ? `
          <div class="totals-row" style="color: #dc2626;">
            <span>Discount:</span>
            <span style="font-family: monospace;">-${fmtCurrency(discount)}</span>
          </div>
        ` : ''}
        <div class="totals-row">
          <span>Taxable Value:</span>
          <span style="font-family: monospace; font-weight: 700;">${fmtCurrency(taxableValue)}</span>
        </div>
        ${igst > 0 ? `
          <div class="totals-row">
            <span>IGST (${order.taxPercent}%):</span>
            <span style="font-family: monospace;">+${fmtCurrency(igst)}</span>
          </div>
        ` : totalTax > 0 ? `
          <div class="totals-row">
            <span>CGST (${((order.taxPercent || 5) / 2).toFixed(1)}%):</span>
            <span style="font-family: monospace;">+${fmtCurrency(cgst)}</span>
          </div>
          <div class="totals-row">
            <span>SGST (${((order.taxPercent || 5) / 2).toFixed(1)}%):</span>
            <span style="font-family: monospace;">+${fmtCurrency(sgst)}</span>
          </div>
        ` : ''}
        <div class="totals-row grand">
          <span>TOTAL PAYABLE:</span>
          <span style="font-family: monospace; color: #047857;">${fmtCurrency(grandTotal)}</span>
        </div>
      </div>
    </div>

    <div class="footer-signatures">
      <div style="font-size: 10px; color: #64748b;">
        Customer Acknowledgement / Signature
      </div>
      <div class="sign-box">
        For ${esc(hotelName)}<br>
        <span style="font-size: 9px; font-weight: normal; color: #94a3b8;">Authorized Signatory</span>
      </div>
    </div>
  </div>
</body>
</html>`;

  fallbackWindowPrint(html, `GST-Invoice-${order.orderNumber}`);
}

/**
 * 📱 4. WHATSAPP BILL SHARE LINK
 */
export function getRestaurantWhatsAppShareUrl(order, hostel = null) {
  const phone = (order.guestPhone || '').replace(/\D/g, '');
  const cleanPhone = phone.length === 10 ? `91${phone}` : phone;
  const hotelName = hostel?.name || 'Hotel & Restaurant';
  const upiId = hostel?.upiId?.trim() || '';

  const itemsText = (order.items || [])
    .map(i => `• *${i.name}* x${i.quantity} = ₹${i.total || (i.price * i.quantity)}${i.notes ? ` _(${i.notes})_` : ''}`)
    .join('\n');
  
  const text = `🍽️ *${hotelName.toUpperCase()} - RESTAURANT BILL*\n` +
    `--------------------------------\n` +
    `📄 *Bill No:* ${order.orderNumber}\n` +
    `📅 *Date:* ${order.createdAt ? format(new Date(order.createdAt), 'dd/MM/yyyy, hh:mm a') : format(new Date(), 'dd/MM/yyyy, hh:mm a')}\n` +
    `📍 *Target:* ${order.tableOrRoom || order.orderType}\n` +
    (order.isB2B && order.companyName ? `🏢 *Company:* ${order.companyName}\n` : `👤 *Guest:* ${order.guestName}\n`) +
    (order.gstin ? `🔢 *GSTIN:* ${order.gstin}\n` : '') +
    (hostel?.fssaiNumber ? `🥗 *FSSAI Lic:* ${hostel.fssaiNumber}\n` : '') +
    `--------------------------------\n` +
    `*ITEMS ORDERED:*\n` +
    `${itemsText}\n` +
    `--------------------------------\n` +
    (order.discount > 0 ? `Subtotal: ₹${order.subtotal}\nDiscount: -₹${order.discount}\n` : '') +
    (order.taxAmount > 0 ? `GST (${order.taxPercent}%): +₹${order.taxAmount}\n` : '') +
    `*GRAND TOTAL: ₹${order.totalAmount}*\n` +
    `Payment Status: *${order.paymentStatus} (${
      order.paymentMethod === 'Split' && Array.isArray(order.paymentBreakdown) && order.paymentBreakdown.length > 0
        ? `Split: ${order.paymentBreakdown.map(b => `${b.method} ₹${b.amount}`).join(' + ')}`
        : order.paymentMethod
    })*\n` +
    (upiId && order.paymentStatus === 'Pending' ? `\n📲 *Pay via UPI:* upi://pay?pa=${upiId}&pn=${encodeURIComponent(hotelName)}&am=${order.totalAmount}&cu=INR\n` : '') +
    `--------------------------------\n` +
    `Thank you for dining with us! Visit again 🙏`;

  return `https://wa.me/${cleanPhone || ''}?text=${encodeURIComponent(text)}`;
}
