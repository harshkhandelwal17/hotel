import { format } from 'date-fns';

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const fmtDateTime = (dStr) => {
  if (!dStr) return '—';
  const d = new Date(dStr);
  return Number.isNaN(d.getTime()) ? '—' : format(d, 'dd/MM/yyyy hh:mm a');
};

export function printPoliceRegister({
  rows = [],
  stationLabel = 'Police Jurisdiction',
  zoneLabel = '',
  hotelLabel = 'All Hotels in Jurisdiction',
  hotelAddress = '',
  hotelPhone = '',
  rangeLabel = 'Today',
  officerName = '',
  officerRank = '',
  officerBadge = ''
}) {
  if (!rows || rows.length === 0) {
    alert('No guest records selected to print.');
    return;
  }

  const printWin = window.open('', '_blank');
  if (!printWin) {
    alert('Please allow popups to print the official police register.');
    return;
  }

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Sarai Act Police Guest Register — ${esc(hotelLabel)}</title>
    <style>
      @page { size: A4 landscape; margin: 8mm; }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 10px; color: #0f172a; margin: 0; padding: 10px; }
      .header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
      .header-left h1 { margin: 0; font-size: 15px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.5px; }
      .header-left p { margin: 2px 0 0; font-size: 10px; color: #334155; font-weight: 600; }
      .header-right { text-align: right; font-size: 10px; color: #334155; }
      .meta-bar { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; margin-bottom: 10px; font-weight: 700; font-size: 10px; background: #f1f5f9; padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 4px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
      th, td { border: 1px solid #64748b; padding: 4px 5px; text-align: left; vertical-align: top; line-height: 1.3; }
      th { background-color: #e2e8f0; font-weight: 800; font-size: 9px; text-transform: uppercase; letter-spacing: 0.3px; }
      tr:nth-child(even) { background-color: #f8fafc; }
      .center { text-align: center; }
      .badge { display: inline-block; padding: 1px 5px; border-radius: 3px; font-size: 8px; font-weight: 800; text-transform: uppercase; }
      .badge-qr { background: #dcfce7; color: #166534; }
      .badge-warn { background: #fef3c7; color: #92400e; }
      .badge-red { background: #fee2e2; color: #991b1b; }
      .signatures { display: flex; justify-content: space-between; margin-top: 28px; padding: 0 24px; }
      .sig-box { width: 250px; text-align: center; border-top: 1px dashed #0f172a; padding-top: 5px; font-size: 10px; font-weight: 700; }
    </style>
  </head>
  <body>
    <div class="header">
      <div class="header-left">
        <h1>Sarai Act Daily Hotel Visitor & Identity Register</h1>
        <p>${esc(hotelLabel)}${hotelAddress ? ` • ${esc(hotelAddress)}` : ''}${hotelPhone ? ` • Tel: ${esc(hotelPhone)}` : ''}</p>
        <p>Jurisdiction: ${esc(stationLabel)}${zoneLabel ? ` (${esc(zoneLabel)})` : ''}</p>
      </div>
      <div class="header-right">
        <div><strong>Generated:</strong> ${format(new Date(), 'dd/MM/yyyy hh:mm a')}</div>
        ${officerName ? `<div><strong>Officer:</strong> ${esc(officerRank ? `${officerRank} ` : '')}${esc(officerName)}${officerBadge ? ` (${esc(officerBadge)})` : ''}</div>` : ''}
      </div>
    </div>

    <div class="meta-bar">
      <span>Report Window: ${esc(rangeLabel)}</span>
      <span>Total Guest Entries: ${rows.length}</span>
      <span>In-House: ${rows.filter(r => r.isInHouse).length} | Checked Out: ${rows.filter(r => !r.isInHouse).length}</span>
      <span>Foreign Nationals: ${rows.filter(r => r.isForeignGuest || r.passportNumber).length}</span>
    </div>

    <table>
      <thead>
        <tr>
          <th class="center" style="width:26px;">Sr.</th>
          <th>Hotel / Property</th>
          <th class="center" style="width:42px;">Room</th>
          <th>Guest Full Name & Type</th>
          <th>Mobile & Emergency</th>
          <th>ID Proof & Verification</th>
          <th>Permanent Address</th>
          <th>Nationality / Foreign Details</th>
          <th>Check-In</th>
          <th>Check-Out / Exp</th>
          <th>Stay & Audit</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((r, i) => {
          const checkOut = r.actualCheckOutDate
            ? fmtDateTime(r.actualCheckOutDate)
            : (r.expectedCheckOutDate ? `${fmtDateTime(r.expectedCheckOutDate)} (Exp)` : '—');
          const idLine = [r.idProofType || 'ID', r.idProofNumber ? `#${r.idProofNumber}` : 'No ID#'].join(' ');
          const foreignInfo = (r.isForeignGuest || r.passportNumber)
            ? `${r.nationality || 'Foreign'} | PP: ${r.passportNumber || '—'} | Form-C: ${r.cFormStatus || 'Pending'}${r.cFormNumber ? ` (${r.cFormNumber})` : ''}`
            : 'Indian Resident';
          return `
            <tr>
              <td class="center">${i + 1}</td>
              <td><strong>${esc(r.hotelName)}</strong>${r.policeStation ? `<br/><span style="color:#64748b;font-size:8px;">${esc(r.policeStation)}</span>` : ''}</td>
              <td class="center"><strong>${esc(r.roomNumber)}</strong></td>
              <td>
                <strong>${esc(r.fullName)}</strong><br/>
                <span style="font-size:8px;color:#475569;">${esc(r.guestType)}</span>
                ${r.hasWatchlistMatch ? '<br/><span class="badge badge-red">WATCHLIST HIT</span>' : ''}
              </td>
              <td>
                ${esc(r.mobileNumber)}
                ${r.emergencyContactNumber ? `<br/><span style="font-size:8px;color:#475569;">Emg: ${esc(r.emergencyContactNumber)}</span>` : ''}
              </td>
              <td>
                <strong>${esc(idLine)}</strong><br/>
                ${r.isAadhaarVerified
                  ? '<span class="badge badge-qr">UIDAI QR VERIFIED</span>'
                  : (r.missingId ? '<span class="badge badge-warn">ID UNVERIFIED</span>' : '<span style="font-size:8px;color:#475569;">ID Scan Attached</span>')}
              </td>
              <td>${esc(r.address)}</td>
              <td>${esc(foreignInfo)}</td>
              <td>${esc(fmtDateTime(r.checkInDate))}</td>
              <td>${esc(checkOut)}</td>
              <td>
                <strong>${r.isInHouse ? 'In-House' : 'Checked Out'}</strong><br/>
                <span style="font-size:8px;color:#475569;">Audit: ${esc(r.policeInspection?.status || 'Pending')}</span>
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>

    <div class="signatures">
      <div class="sig-box"><br/><br/>Hotel Authorized Signatory & Stamp</div>
      <div class="sig-box"><br/><br/>Police Station Duty Officer Signature & Seal</div>
    </div>
    <script>window.onload = function() { window.print(); };</script>
  </body>
</html>`;

  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
}

export function downloadPoliceCsv({ rows = [], filename = 'police_guest_register.csv' }) {
  if (!rows || rows.length === 0) {
    alert('No guest records available to export.');
    return;
  }

  const csvCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  const headers = [
    'Sr. No',
    'Police Station',
    'Police Zone',
    'Hotel Name',
    'Hotel Phone',
    'Room Number',
    'Guest Type',
    'Guest Full Name',
    'Mobile Number',
    'Emergency Contact',
    'Gender',
    'ID Proof Type',
    'ID Proof Number',
    'UIDAI QR Verified',
    'ID Verification Status',
    'Permanent Address',
    'Nationality',
    'Foreign Guest',
    'Passport Number',
    'Visa Number',
    'Form-C Number',
    'Form-C Status',
    'Arrived From',
    'Next Destination',
    'Purpose of Visit',
    'Booking Source',
    'Check-In Date & Time',
    'Check-Out / Expected Date & Time',
    'Occupancy Status',
    'Watchlist Alert',
    'Police Audit Status',
    'Police Inspection Remark'
  ];

  const lines = rows.map((r, i) => [
    i + 1,
    r.policeStation || '',
    r.policeZone || '',
    r.hotelName || '',
    r.hotelPhone || '',
    r.roomNumber || '',
    r.guestType || '',
    r.fullName || '',
    r.mobileNumber || '',
    r.emergencyContactNumber || '',
    r.gender || '',
    r.idProofType || '',
    r.idProofNumber || '',
    r.isAadhaarVerified ? 'Yes' : 'No',
    r.missingId ? 'Missing / Unverified' : 'Verified / Scan Attached',
    r.address || '',
    r.nationality || 'Indian',
    r.isForeignGuest ? 'Yes' : 'No',
    r.passportNumber || '',
    r.visaNumber || '',
    r.cFormNumber || '',
    r.cFormStatus || '',
    r.arrivedFrom || '',
    r.nextDestination || '',
    r.purposeOfVisit || '',
    r.bookingSource || '',
    fmtDateTime(r.checkInDate),
    r.actualCheckOutDate
      ? fmtDateTime(r.actualCheckOutDate)
      : (r.expectedCheckOutDate ? `${fmtDateTime(r.expectedCheckOutDate)} (Exp)` : ''),
    r.isInHouse ? 'In-House' : 'Checked Out',
    r.hasWatchlistMatch ? (r.watchlistMatches || []).map(m => `${m.severity?.toUpperCase()}: ${m.reason}`).join(' | ') : 'Clear',
    r.policeInspection?.status || 'Pending',
    r.policeInspection?.remark || ''
  ].map(csvCell).join(','));

  const csvContent = '\uFEFF' + [headers.map(csvCell).join(','), ...lines].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function printStationDailyBriefing({
  overview = {},
  stationLabel = 'Police Station Command',
  zoneLabel = '',
  officerName = '',
  officerRank = '',
  officerBadge = ''
}) {
  const kpis = overview?.kpis || {};
  const hotels = overview?.hotels || [];
  const watchlistHits = overview?.watchlistHits || [];
  const intel = overview?.intelligence || {};
  const movers = intel?.multiHotelMovers || [];

  const printWin = window.open('', '_blank');
  if (!printWin) {
    alert('Please allow popups to print the Station Daily Briefing (DSR).');
    return;
  }

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Police Station Daily Hotel Briefing (DSR) — ${esc(stationLabel)}</title>
    <style>
      @page { size: A4 portrait; margin: 10mm; }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 10.5px; color: #0f172a; margin: 0; padding: 8px; }
      .header { border-bottom: 2.5px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
      .header h1 { margin: 0; font-size: 15px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.4px; }
      .header p { margin: 2px 0 0; font-size: 10px; color: #334155; font-weight: 600; }
      .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
      .kpi { border: 1px solid #cbd5e1; background: #f8fafc; padding: 8px; border-radius: 6px; }
      .kpi-lbl { font-size: 8.5px; text-transform: uppercase; font-weight: 800; color: #475569; }
      .kpi-val { font-size: 17px; font-weight: 900; margin-top: 2px; }
      h2 { font-size: 11px; text-transform: uppercase; font-weight: 900; letter-spacing: 0.5px; margin: 14px 0 6px; border-left: 3px solid #0f172a; padding-left: 6px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
      th, td { border: 1px solid #64748b; padding: 4.5px 6px; text-align: left; vertical-align: top; }
      th { background: #e2e8f0; font-size: 9px; font-weight: 800; text-transform: uppercase; }
      .center { text-align: center; }
      .pill { display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 8.5px; font-weight: 800; text-transform: uppercase; }
      .ok { background: #dcfce7; color: #166534; }
      .warn { background: #fef3c7; color: #92400e; }
      .alert { background: #fee2e2; color: #991b1b; }
      .sig-row { display: flex; justify-content: space-between; margin-top: 28px; padding: 0 12px; }
      .sig { width: 220px; text-align: center; border-top: 1px dashed #0f172a; padding-top: 5px; font-size: 9.5px; font-weight: 700; }
    </style>
  </head>
  <body>
    <div class="header">
      <div>
        <h1>Daily Police Station Hotel Compliance Briefing (DSR)</h1>
        <p>Jurisdiction: ${esc(stationLabel)}${zoneLabel ? ` • ${esc(zoneLabel)}` : ''}</p>
      </div>
      <div style="text-align:right;font-size:9.5px;">
        <div><strong>Date & Time:</strong> ${format(new Date(), 'dd/MM/yyyy hh:mm a')}</div>
        ${officerName ? `<div><strong>Prepared By:</strong> ${esc(officerRank ? `${officerRank} ` : '')}${esc(officerName)}${officerBadge ? ` (${esc(officerBadge)})` : ''}</div>` : ''}
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-lbl">Monitored Hotels</div><div class="kpi-val">${kpis.totalHotels ?? 0}</div></div>
      <div class="kpi"><div class="kpi-lbl">In-House Guests</div><div class="kpi-val">${kpis.currentlyInHouseGuests ?? 0}</div></div>
      <div class="kpi"><div class="kpi-lbl">Today Arrivals</div><div class="kpi-val">${kpis.todayCheckIns ?? 0}</div></div>
      <div class="kpi"><div class="kpi-lbl">Unverified / Missing ID</div><div class="kpi-val">${kpis.missingIdCount ?? 0}</div></div>
      <div class="kpi"><div class="kpi-lbl">Foreign / Form-C</div><div class="kpi-val">${kpis.foreignGuestsCount ?? 0} (${kpis.pendingCFormCount ?? 0} Pend)</div></div>
      <div class="kpi"><div class="kpi-lbl">Watchlist Hits</div><div class="kpi-val">${kpis.watchlistMatchCount ?? 0}</div></div>
      <div class="kpi"><div class="kpi-lbl">Silent Hotels (&gt;48h)</div><div class="kpi-val">${kpis.silentHotelsCount ?? 0}</div></div>
      <div class="kpi"><div class="kpi-lbl">Multi-Hotel Movers</div><div class="kpi-val">${kpis.multiHotelMoversCount ?? 0}</div></div>
    </div>

    <h2>1. Property-Wise Daily Reporting Matrix</h2>
    <table>
      <thead>
        <tr>
          <th class="center" style="width:24px;">Sr.</th>
          <th>Property Name &amp; Contact</th>
          <th class="center">In-House</th>
          <th class="center">Today In</th>
          <th class="center">Missing ID</th>
          <th class="center">Foreign</th>
          <th>Last Entry Logged</th>
          <th>Compliance Status</th>
        </tr>
      </thead>
      <tbody>
        ${hotels.map((h, i) => {
          const status = h.watchlistHits > 0
            ? '<span class="pill alert">Watchlist Hit</span>'
            : h.missingIdGuests > 0
            ? '<span class="pill warn">ID Pending</span>'
            : h.isSilentOver48h
            ? '<span class="pill warn">Silent &gt;48h</span>'
            : '<span class="pill ok">Compliant</span>';
          return `
            <tr>
              <td class="center">${i + 1}</td>
              <td><strong>${esc(h.name)}</strong><br/><span style="color:#475569;font-size:9px;">${esc(h.contactNumber || '—')} • ${esc(h.policeStation || '')}</span></td>
              <td class="center"><strong>${h.inHouseGuests}</strong></td>
              <td class="center">${h.todayCheckIns}</td>
              <td class="center"><strong>${h.missingIdGuests}</strong></td>
              <td class="center">${h.foreignGuests}</td>
              <td>${h.lastCheckInAt ? esc(fmtDateTime(h.lastCheckInAt)) : 'No entry yet'}</td>
              <td>${status}</td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>

    ${watchlistHits.length > 0 ? `
      <h2>2. Urgent Watchlist Matches Requiring Immediate Beat Verification</h2>
      <table>
        <thead>
          <tr><th>Guest Name</th><th>Mobile / ID</th><th>Hotel &amp; Room</th><th>Alert Reason</th></tr>
        </thead>
        <tbody>
          ${watchlistHits.map(w => `
            <tr>
              <td><strong>${esc(w.guestName)}</strong></td>
              <td>${esc(w.mobileNumber)}<br/>${esc(w.idProofNumber)}</td>
              <td>${esc(w.hotelName)} (Rm ${esc(w.roomNumber)})</td>
              <td>${esc((w.matches || []).map(m => m.reason).join('; '))}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    ` : ''}

    ${movers.length > 0 ? `
      <h2>${watchlistHits.length > 0 ? '3' : '2'}. Frequent Multi-Hotel Movers (Last 30 Days)</h2>
      <table>
        <thead>
          <tr><th>Guest Name</th><th>Mobile / ID</th><th>Hotels Visited</th></tr>
        </thead>
        <tbody>
          ${movers.slice(0, 10).map(m => `
            <tr>
              <td><strong>${esc(m.fullName)}</strong></td>
              <td>${esc(m.mobileNumber)} ${m.idProofNumber ? `/ ${esc(m.idProofNumber)}` : ''}</td>
              <td><strong>${m.distinctHotelsCount} Hotels</strong> (${esc((m.hotelsVisited || []).map(v => v.hotelName).join(', '))})</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    ` : ''}

    <div class="sig-row">
      <div class="sig"><br/><br/>Night / Beat Duty Officer Signature</div>
      <div class="sig"><br/><br/>Station House Officer (SHO) Review &amp; Seal</div>
    </div>
    <script>window.onload = function() { window.print(); };</script>
  </body>
</html>`;

  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
}

export function printHotelComplianceNotice({
  hotel = {},
  stationLabel = 'Local Police Station',
  zoneLabel = '',
  officerName = '',
  officerRank = '',
  officerBadge = '',
  guestContext = null
}) {
  const printWin = window.open('', '_blank');
  if (!printWin) {
    alert('Please allow popups to generate the official Police Compliance Notice.');
    return;
  }

  const issueText = guestContext
    ? `Physical & ID proof verification requested for guest <strong>${esc(guestContext.fullName)}</strong> (Mobile: ${esc(guestContext.mobileNumber || 'N/A')}, Room: ${esc(guestContext.roomNumber || 'N/A')}, Check-in: ${esc(fmtDateTime(guestContext.checkInDate))}).`
    : hotel.missingIdGuests > 0
    ? `Digital register audit indicates <strong>${hotel.missingIdGuests}</strong> guest(s) with missing or unverified Government ID proof out of ${hotel.inHouseGuests || 0} current occupant(s).`
    : hotel.isSilentOver48h
    ? `No electronic Sarai Act visitor entry has been logged on the station portal for more than 48 hours. Please ensure 100% of walk-in and online check-ins are digitally recorded.`
    : `Routine Sarai Act verification & physical guest register audit notice.`;

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Official Police Compliance Notice — ${esc(hotel.name || hotel.hotelName || 'Hotel')}</title>
    <style>
      @page { size: A4 portrait; margin: 18mm; }
      body { font-family: Georgia, "Times New Roman", serif; color: #111827; line-height: 1.55; font-size: 13px; max-width: 720px; margin: 0 auto; }
      .top { text-align: center; border-bottom: 2px solid #111827; padding-bottom: 10px; margin-bottom: 20px; }
      .top h1 { margin: 0; font-size: 17px; text-transform: uppercase; letter-spacing: 0.6px; }
      .top p { margin: 4px 0 0; font-size: 12px; font-weight: bold; }
      .meta { display: flex; justify-content: space-between; margin-bottom: 20px; font-size: 12px; }
      .box { background: #f9fafb; border: 1px solid #9ca3af; padding: 14px; border-radius: 4px; margin: 16px 0; }
      .sig { margin-top: 56px; display: flex; justify-content: space-between; font-size: 12px; font-weight: bold; }
      .sig-block { text-align: center; width: 240px; border-top: 1px solid #111827; padding-top: 6px; }
    </style>
  </head>
  <body>
    <div class="top">
      <h1>Office of the Station House Officer • ${esc(stationLabel)}</h1>
      <p>${esc(zoneLabel ? `${zoneLabel} • ` : '')}Sarai Act, 1867 &amp; District Security Compliance Notice</p>
    </div>

    <div class="meta">
      <div><strong>Ref No:</strong> POL/SARAI/${format(new Date(), 'yyyyMMdd')}/${Math.floor(100 + Math.random() * 899)}</div>
      <div><strong>Date:</strong> ${format(new Date(), 'dd MMMM yyyy, hh:mm a')}</div>
    </div>

    <p>
      <strong>To,</strong><br/>
      The Proprietor / Duty Manager,<br/>
      <strong>${esc(hotel.name || hotel.hotelName || 'Hotel / Guest House')}</strong><br/>
      ${esc(hotel.address || hotel.hotelAddress || '')}<br/>
      Contact: ${esc(hotel.contactNumber || hotel.hotelPhone || '—')}
    </p>

    <p><strong>Subject:</strong> Mandatory Guest Identity Verification &amp; Digital Visitor Register Compliance</p>

    <div class="box">
      <p style="margin:0;">${issueText}</p>
    </div>

    <p>
      In accordance with statutory hotel/lodge visitor registration requirements and district security directives, you are directed to:
    </p>
    <ol>
      <li>Verify original Government photo ID proof (or UIDAI Aadhaar QR) and upload clear front &amp; back scans for every primary and accompanying co-guest immediately upon check-in.</li>
      <li>Ensure Foreign National arrivals (Passport, Visa &amp; FRRO Form-C) are logged accurately within prescribed timelines.</li>
      <li>Confirm all current occupants match the live digital police register without unreported walk-ins.</li>
    </ol>

    <p>Kindly rectify any pending verification within <strong>2 hours</strong> of receipt or report compliance to the Duty Officer at ${esc(stationLabel)}.</p>

    <div class="sig">
      <div class="sig-block"><br/><br/>Receiving Hotel Manager Signature &amp; Stamp</div>
      <div class="sig-block"><br/><br/>${esc(officerRank ? `${officerRank} ` : '')}${esc(officerName || 'Duty Officer')}<br/>${esc(officerBadge ? `Badge #${officerBadge} • ` : '')}${esc(stationLabel)}</div>
    </div>
    <script>window.onload = function() { window.print(); };</script>
  </body>
</html>`;

  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
}
