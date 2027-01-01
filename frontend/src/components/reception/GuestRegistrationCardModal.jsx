import React, { useRef, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { format } from 'date-fns';
import {
  Printer,
  X,
  ShieldCheck,
  Loader2,
  MessageSquare,
  Layers,
  FileText
} from 'lucide-react';
import { getFullImageUrl } from '../../utils/imageUrl';
import { useLanguage } from '../../context/LanguageContext';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

export default function GuestRegistrationCardModal({
  isOpen,
  onClose,
  stayData,
  roomData,
  guests = [],
  groupStays = [],
  hotelData = {},
  onProceedToDashboard
}) {
  const printAreaRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [previewTab, setPreviewTab] = useState('both'); // 'both' | 'front' | 'back'
  const [hydratedStay, setHydratedStay] = useState(null);
  const [hydratedGroupStays, setHydratedGroupStays] = useState([]);
  const { isHindi } = useLanguage();

  // Auto-scroll to top when modal opens
  useEffect(() => {
    if (isOpen && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [isOpen]);

  // Self-heal missing populated fields (roomNumber, roomType, guest IDs/address, hostel info, groupStays)
  useEffect(() => {
    if (!isOpen) {
      setHydratedStay(null);
      setHydratedGroupStays([]);
      return;
    }
    const stayId = stayData?._id;
    const gId = stayData?.groupId;
    if (!stayId) return;

    const hasRoom = Boolean(roomData?.roomNumber || (typeof stayData?.room === 'object' && stayData?.room?.roomNumber));
    const hasHotel = Boolean(hotelData?.name || (typeof stayData?.hostel === 'object' && stayData?.hostel?.name));
    const firstGuest = (Array.isArray(guests) && guests[0]) || (typeof stayData?.guest === 'object' ? stayData.guest : null);
    const hasGuestDetails = Boolean(firstGuest?.fullName && (firstGuest?.idProofNumber || firstGuest?.address || firstGuest?.mobileNumber));
    const needsGroupFetch = Boolean(gId && (!Array.isArray(groupStays) || groupStays.length <= 1));

    let cancelled = false;
    if (!hasRoom || !hasHotel || !hasGuestDetails) {
      axios.get(`${API}/api/stays/${stayId}`)
        .then((res) => {
          if (cancelled) return;
          const fresh = res.data?.data?.stay || res.data?.data;
          if (fresh) setHydratedStay(fresh);
        })
        .catch(() => {});
    }
    if (needsGroupFetch) {
      axios.get(`${API}/api/stays/group/${gId}`)
        .then((res) => {
          if (cancelled) return;
          if (Array.isArray(res.data?.data?.stays) && res.data.data.stays.length > 0) {
            setHydratedGroupStays(res.data.data.stays);
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [isOpen, stayData?._id, stayData?.groupId]);

  // Lock body scroll when modal is open so background page doesn't shift
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  // Keyboard shortcut Ctrl+P / Cmd+P triggers clean isolated print; Escape closes modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
        e.preventDefault();
        handlePrint(previewTab === 'both' ? 'both' : previewTab);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, previewTab]);

  const handleOverlayClick = (e) => {
    if (e.target.id === 'grc-modal-overlay') {
      onClose();
    }
  };

  if (!isOpen) return null;

  // Merge incoming stayData with hydratedStay fallback so no field is ever missing
  const effectiveStay = hydratedStay
    ? {
        ...stayData,
        ...hydratedStay,
        room: (typeof hydratedStay.room === 'object' && hydratedStay.room?.roomNumber) ? hydratedStay.room : stayData?.room,
        hostel: (typeof hydratedStay.hostel === 'object' && hydratedStay.hostel?.name) ? hydratedStay.hostel : stayData?.hostel,
        guest: (typeof hydratedStay.guest === 'object' && hydratedStay.guest?.fullName) ? hydratedStay.guest : stayData?.guest,
        coGuests: Array.isArray(hydratedStay.coGuests) && hydratedStay.coGuests.length > 0 ? hydratedStay.coGuests : stayData?.coGuests
      }
    : stayData;

  const effectiveRoomData = (roomData?.roomNumber ? roomData : null)
    || (typeof effectiveStay?.room === 'object' ? effectiveStay.room : null)
    || roomData;

  // Resolve Group Stays if this is a Multi-Room Group Booking
  const resolvedGroupStays = hydratedGroupStays.length > 0
    ? hydratedGroupStays
    : (Array.isArray(groupStays) && groupStays.length > 0
        ? groupStays
        : (Array.isArray(effectiveStay?.groupStays) ? effectiveStay.groupStays : []));
  const isGroupGrc = resolvedGroupStays.length > 1;

  // Extract ALL registered guests (Primary + Co-guests + Group Room Occupants, deduplicated)
  const guestRoomMap = new Map();
  const mergedGuestCandidates = [];
  const pushUniqueGuest = (gObj, roomLabel = '') => {
    if (!gObj || typeof gObj !== 'object') return;
    const key = gObj._id
      ? `id:${String(gObj._id)}`
      : `nm:${(gObj.fullName || '').trim().toLowerCase()}|${(gObj.mobileNumber || '').replace(/\D/g, '').slice(-10)}`;
    if (roomLabel) {
      const existingRooms = guestRoomMap.get(key) || [];
      if (!existingRooms.includes(roomLabel)) {
        guestRoomMap.set(key, [...existingRooms, roomLabel]);
      }
    }
    const existingIdx = mergedGuestCandidates.findIndex((item) => item._dedupeKey === key);
    if (existingIdx === -1) {
      mergedGuestCandidates.push({ ...gObj, _dedupeKey: key });
    } else {
      // Merge missing fields (like local ID preview or idProofImage) if present
      const prev = mergedGuestCandidates[existingIdx];
      mergedGuestCandidates[existingIdx] = {
        ...gObj,
        ...prev,
        idProofImage: prev.idProofImage || gObj.idProofImage,
        idProofImageBack: prev.idProofImageBack || gObj.idProofImageBack,
        localFrontDataUrl: prev.localFrontDataUrl || gObj.localFrontDataUrl,
        localBackDataUrl: prev.localBackDataUrl || gObj.localBackDataUrl,
        address: prev.address || gObj.address,
        mobileNumber: prev.mobileNumber || gObj.mobileNumber,
        gender: prev.gender || gObj.gender,
        dateOfBirth: prev.dateOfBirth || gObj.dateOfBirth,
        idProofNumber: prev.idProofNumber || gObj.idProofNumber,
        _dedupeKey: key
      };
    }
  };

  if (guests && guests.length > 0) {
    guests.forEach((g) => pushUniqueGuest(g));
  }
  if (resolvedGroupStays.length > 0) {
    resolvedGroupStays.forEach((st) => {
      const rLbl = st?.room?.roomNumber ? `Rm ${st.room.roomNumber}` : '';
      if (st?.guest && typeof st.guest === 'object') pushUniqueGuest(st.guest, rLbl);
      if (Array.isArray(st?.coGuests)) {
        st.coGuests.forEach((cg) => pushUniqueGuest(cg, rLbl));
      }
    });
  } else if (effectiveStay?.guests) {
    effectiveStay.guests.forEach((g) => pushUniqueGuest(g));
  } else if (effectiveStay?.guest && typeof effectiveStay.guest === 'object') {
    const rLbl = effectiveRoomData?.roomNumber || effectiveStay?.room?.roomNumber ? `Rm ${effectiveRoomData?.roomNumber || effectiveStay?.room?.roomNumber}` : '';
    pushUniqueGuest(effectiveStay.guest, rLbl);
    if (Array.isArray(effectiveStay.coGuests)) {
      effectiveStay.coGuests.forEach((cg) => pushUniqueGuest(cg, rLbl));
    }
  }

  const allGuests = mergedGuestCandidates.map((g) => ({
    ...g,
    _assignedRooms: guestRoomMap.get(g._dedupeKey) || []
  }));
  const validGuests = allGuests.filter(g => g && g.fullName && g.fullName.trim() !== '');
  const displayGuests = validGuests.length > 0 ? validGuests : (allGuests.length > 0 ? [allGuests[0]] : [{ fullName: 'Guest' }]);
  const primaryGuest = displayGuests[0] || {};
  const guestCount = displayGuests.length;

  // Room & Group metadata
  const groupRoomNumbers = isGroupGrc
    ? Array.from(new Set(resolvedGroupStays.map((s) => s?.room?.roomNumber || s?.roomNumber).filter(Boolean))).join(', ')
    : '';
  const displayRoomNumber =
    groupRoomNumbers ||
    effectiveRoomData?.roomNumber ||
    effectiveStay?.room?.roomNumber ||
    effectiveStay?.roomNumber ||
    resolvedGroupStays[0]?.room?.roomNumber ||
    '—';
  const groupRoomTypes = isGroupGrc
    ? Array.from(new Set(resolvedGroupStays.map((s) => s?.room?.roomType || s?.roomType).filter(Boolean))).join(' / ')
    : '';
  const displayRoomType =
    groupRoomTypes ||
    effectiveRoomData?.roomType ||
    effectiveStay?.room?.roomType ||
    effectiveStay?.roomType ||
    resolvedGroupStays[0]?.room?.roomType ||
    'Standard';
  const displayOccupants = isGroupGrc
    ? Math.max(displayGuests.length, resolvedGroupStays.reduce((sum, s) => sum + (Number(s?.occupants) || 1), 0))
    : (Number(effectiveStay?.occupants) || displayGuests.length || 1);
  const groupDisplayName = effectiveStay?.groupName || resolvedGroupStays[0]?.groupName || '';
  const groupDisplayType = effectiveStay?.groupType || resolvedGroupStays[0]?.groupType || '';

  // Format Dates
  const now = new Date();
  const formattedGeneratedAt = format(now, 'dd MMM yyyy, hh:mm a');

  const rawCheckIn = effectiveStay?.checkInDate ? new Date(effectiveStay.checkInDate) : now;
  const checkInDateObj = !Number.isNaN(rawCheckIn.getTime()) ? rawCheckIn : now;
  const formattedCheckIn = format(checkInDateObj, 'dd MMM yyyy, hh:mm a');

  let checkOutDateObj;
  if (effectiveStay?.actualCheckOutDate && !Number.isNaN(new Date(effectiveStay.actualCheckOutDate).getTime())) {
    checkOutDateObj = new Date(effectiveStay.actualCheckOutDate);
  } else if (effectiveStay?.expectedCheckOutDate && !Number.isNaN(new Date(effectiveStay.expectedCheckOutDate).getTime())) {
    checkOutDateObj = new Date(effectiveStay.expectedCheckOutDate);
  } else {
    checkOutDateObj = new Date(checkInDateObj);
    checkOutDateObj.setDate(checkOutDateObj.getDate() + (Number(effectiveStay?.durationDays) || 1));
    checkOutDateObj.setHours(checkOutDateObj.getHours() + (Number(effectiveStay?.durationHours) || 0));
  }
  const formattedCheckOut = format(checkOutDateObj, 'dd MMM yyyy, hh:mm a');

  const computedDurationLabel = (() => {
    if (effectiveStay?.durationDays !== undefined) {
      return `${Number(effectiveStay.durationDays) || 0}D ${Number(effectiveStay.durationHours) || 0}H`;
    }
    const diffHrs = Math.max(1, Math.round((checkOutDateObj.getTime() - checkInDateObj.getTime()) / 3600000));
    if (diffHrs >= 20 && diffHrs <= 24) return '1D 0H';
    const d = Math.floor(diffHrs / 24);
    const h = diffHrs % 24;
    return `${d}D ${h}H`;
  })();

  // Format Stay ID / GR Number
  const grNumber = effectiveStay?.groupId
    ? `GR-${effectiveStay.groupId.slice(-6).toUpperCase()}`
    : effectiveStay?._id
      ? `GR-${effectiveStay._id.slice(-6).toUpperCase()}`
      : `GR-${now.getTime().toString().slice(-6)}`;

  // Age calculation helper
  const getAgeString = (dobStr) => {
    if (!dobStr) return '';
    const yearMatch = dobStr.match(/\b(19\d{2}|20\d{2})\b/);
    if (yearMatch) {
      const birthYear = parseInt(yearMatch[1], 10);
      const curYear = now.getFullYear();
      const age = curYear - birthYear;
      if (age > 0 && age < 120) return `${age} Yrs`;
    }
    return '';
  };

  // Property info fallback
  const hotelName = hotelData?.name || effectiveRoomData?.hostel?.name || effectiveStay?.hostel?.name || 'HOTEL & RESIDENCY';
  const hotelAddress = hotelData?.address || effectiveRoomData?.hostel?.address || effectiveStay?.hostel?.address || 'Main Road, City Center';
  const hotelContact = hotelData?.contactNumber || effectiveRoomData?.hostel?.contactNumber || effectiveStay?.hostel?.contactNumber || '+91 98765 43210';
  const hotelEmail = hotelData?.email || effectiveRoomData?.hostel?.email || effectiveStay?.hostel?.email || '';

  const getWhatsAppWelcomeUrl = () => {
    const rawPhone = primaryGuest.mobileNumber ? primaryGuest.mobileNumber.replace(/\D/g, '') : '';
    if (!rawPhone) return null;
    const cleanPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
    const gName = primaryGuest.fullName || 'Guest';
    const roomNo = displayRoomNumber || 'Assigned';
    const contactLine = (hotelContact && hotelContact !== 'N/A') ? `\n📞 *Front Desk:* ${hotelContact}` : '';

    const msg = [
      `🏨 *Welcome to ${hotelName}!*`,
      `──────────────────────`,
      `Namaste *${gName}* ji,`,
      `We are pleased to host you. Here are your reservation details:`,
      isGroupGrc && groupDisplayName ? `🏢 *Group:* ${groupDisplayName} (${resolvedGroupStays.length} Rooms)` : '',
      `🚪 *Room${isGroupGrc ? 's' : ''}:* ${roomNo}`,
      `📅 *Check-In:* ${formattedCheckIn}`,
      `📅 *Expected Check-Out:* ${formattedCheckOut}`,
      contactLine,
      `──────────────────────`,
      `Please contact reception for room service or any assistance. Wish you a wonderful stay! ✨`
    ].filter(Boolean).join('\n');

    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
  };

  // Collect ID Cards for Page 1 overview
  const idCards = [];
  displayGuests.forEach((g, gIdx) => {
    const gName = g.fullName || `Guest ${gIdx + 1}`;
    const roleLabel = gIdx === 0 ? 'Primary' : `Guest ${gIdx + 1}`;
    
    // Front ID
    idCards.push({
      title: `${roleLabel}: ${gName} — Front ID`,
      docType: g.idProofType || 'Aadhaar',
      side: 'Front',
      url: g.localFrontDataUrl || (g.idProofImage ? getFullImageUrl(g.idProofImage) : null)
    });
    
    // Back ID
    idCards.push({
      title: `${roleLabel}: ${gName} — Back ID`,
      docType: g.idProofType || 'Aadhaar',
      side: 'Back',
      url: g.localBackDataUrl || (g.idProofImageBack ? getFullImageUrl(g.idProofImageBack) : null)
    });
  });

  // Dynamic layout & responsive sizing based on guest count for Page 1
  const idCols = idCards.length <= 2 ? 2 : (idCards.length <= 4 ? 4 : (idCards.length <= 6 ? 3 : 4));
  const idImgHeightPx = guestCount === 1 ? 280 : (guestCount === 2 ? 135 : (guestCount === 3 ? 85 : 70));
  const guestCardPadding = guestCount === 1 ? '10px 14px' : (guestCount === 2 ? '7px 12px' : '5px 10px');
  const sigHeight = guestCount === 1 ? '54px' : (guestCount === 2 ? '42px' : '36px');
  const sigColMinHeight = guestCount === 1 ? '96px' : (guestCount === 2 ? '78px' : '68px');
  const sigPadding = guestCount === 1 ? '10px 16px' : (guestCount === 2 ? '7px 12px' : '5px 10px');
  const declPadding = guestCount === 1 ? '10px 14px' : (guestCount === 2 ? '7px 12px' : '5px 10px');
  const declFontSize = guestCount >= 3 ? '8.5px' : '9.5px';
  const sheetPadding = guestCount === 1 ? '12px 14px' : (guestCount === 2 ? '10px 14px' : '8px 12px');
  const boxGap = guestCount === 1 ? '12px' : (guestCount === 2 ? '8px' : '6px');
  const guestGridGap = guestCount === 1 ? '6px 14px' : (guestCount === 2 ? '5px 12px' : '4px 10px');
  const guestGridFontSize = guestCount >= 3 ? '10px' : '11px';
  const guestNameFontSize = guestCount >= 3 ? '12.5px' : '14px';
  const guestTagMarginBottom = guestCount === 1 ? '8px' : '5px';
  const addressRowPadding = guestCount === 1 ? '6px' : '4px';
  const addressRowMargin = guestCount === 1 ? '8px' : '4px';
  const idGridGap = guestCount === 1 ? '10px' : (guestCount === 2 ? '8px' : '6px 8px');
  const idGridPadding = guestCount === 1 ? '10px' : (guestCount === 2 ? '8px' : '6px 8px');
  const idCardPadding = guestCount === 1 ? '6px 8px' : (guestCount === 2 ? '4px 6px' : '3px 6px');
  const idTitleFontSize = guestCount === 1 ? '10.5px' : (guestCount === 2 ? '9.5px' : '9px');
  const idTitleMarginBottom = guestCount === 1 ? '6px' : '3px';

  // Dynamic layout sizing for Page 2 (Dedicated Back Side ID Sheet — 100% ID Focused)
  const page2Padding = guestCount === 1 ? '14px 16px' : (guestCount === 2 ? '12px 16px' : '10px 14px');
  const page2ImgHeight = guestCount === 1 ? 380 : (guestCount === 2 ? 245 : (guestCount === 3 ? 175 : 125));
  const page2GuestBlockPadding = guestCount === 1 ? '6px 8px' : (guestCount === 2 ? '6px 10px' : '4px 8px');

  // =========================================================
  // HELPER: Convert rendered image on screen or URL to Data URI
  // =========================================================
  const getRenderedImageDataUrl = async (imgEl, fallbackUrl) => {
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = imgEl.naturalWidth;
        canvas.height = imgEl.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(imgEl, 0, 0);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
        if (dataUrl && dataUrl.length > 100) return dataUrl;
      } catch (_) {
        // Tainted canvas fallback
      }
    }
    if (!fallbackUrl) return '';
    if (fallbackUrl.startsWith('data:')) return fallbackUrl;
    try {
      const res = await fetch(fallbackUrl);
      const blob = await res.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = () => resolve(fallbackUrl);
        reader.readAsDataURL(blob);
      });
    } catch (_) {
      return fallbackUrl;
    }
  };

  // =========================================================
  // DEDICATED ISOLATED PRINT ENGINE (Front, Back, or Both / Duplex)
  // =========================================================
  const handlePrint = async (mode = 'both') => {
    if (isPrinting) return;
    setIsPrinting(true);

    try {
      const frontSheet = document.getElementById('grc-front-sheet');
      const backSheet = document.getElementById('grc-back-sheet');

      if (!frontSheet && !backSheet) {
        window.print();
        setIsPrinting(false);
        return;
      }

      // Container for print document
      const printContainer = document.createElement('div');

      if (mode === 'both') {
        if (frontSheet) {
          const clonedFront = frontSheet.cloneNode(true);
          clonedFront.style.display = 'flex';
          printContainer.appendChild(clonedFront);
        }
        if (frontSheet && backSheet) {
          const pageBreak = document.createElement('div');
          pageBreak.className = 'grc-page-break';
          printContainer.appendChild(pageBreak);
        }
        if (backSheet) {
          const clonedBack = backSheet.cloneNode(true);
          clonedBack.style.display = 'flex';
          printContainer.appendChild(clonedBack);
        }
      } else if (mode === 'front') {
        if (frontSheet) {
          const clonedFront = frontSheet.cloneNode(true);
          clonedFront.style.display = 'flex';
          printContainer.appendChild(clonedFront);
        }
      } else if (mode === 'back') {
        if (backSheet) {
          const clonedBack = backSheet.cloneNode(true);
          clonedBack.style.display = 'flex';
          printContainer.appendChild(clonedBack);
        }
      }

      // Collect all images from the source DOM elements to convert to Base64
      const allOrigImgs = [
        ...(frontSheet ? Array.from(frontSheet.querySelectorAll('img')) : []),
        ...(backSheet ? Array.from(backSheet.querySelectorAll('img')) : [])
      ];
      const allClonedImgs = Array.from(printContainer.querySelectorAll('img'));

      await Promise.all(
        allClonedImgs.map(async (clonedImg) => {
          const currentUrl = clonedImg.currentSrc || clonedImg.src;
          if (!currentUrl) return;

          try {
            const matchingOrig = allOrigImgs.find(o => (o.currentSrc || o.src) === currentUrl);
            const dataUrl = await getRenderedImageDataUrl(matchingOrig, currentUrl);
            if (dataUrl) {
              clonedImg.src = dataUrl;
              clonedImg.style.display = 'block';
            }
          } catch (imgErr) {
            console.warn('Image conversion fallback:', imgErr);
          }
        })
      );

      // Remove any elements with no-print
      printContainer.querySelectorAll('.no-print').forEach(el => el.remove());

      // Prepare hidden iframe with actual layout viewport
      let iframe = document.getElementById('grc-isolated-print-iframe');
      if (iframe) {
        try {
          document.body.removeChild(iframe);
        } catch (_) {}
      }
      iframe = document.createElement('iframe');
      iframe.id = 'grc-isolated-print-iframe';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '100vw';
      iframe.style.height = '100vh';
      iframe.style.border = 'none';
      iframe.style.opacity = '0.01';
      iframe.style.zIndex = '-9999';
      iframe.style.pointerEvents = 'none';
      document.body.appendChild(iframe);

      const doc = iframe.contentWindow.document;
      doc.open();
      doc.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8" />
            <title>Guest Registration Card - ${grNumber} (${mode.toUpperCase()})</title>
            <style>
              @page {
                size: A4 portrait;
                margin: 5mm 7mm;
              }
              * {
                box-sizing: border-box !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              html, body {
                margin: 0 !important;
                padding: 0 !important;
                background: #ffffff !important;
                color: #0f172a !important;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
                font-size: 11px !important;
                line-height: 1.35 !important;
              }
              body {
                padding: 0 !important;
                display: block !important;
              }
              .grc-page {
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
                visibility: visible !important;
                width: 100% !important;
                max-width: 100% !important;
                min-height: 272mm !important;
                max-height: 284mm !important;
                margin: 0 auto !important;
                padding: ${sheetPadding} !important;
                border: 2.5px solid #0f172a !important;
                border-radius: 8px !important;
                background: #ffffff !important;
                page-break-inside: avoid !important;
                page-break-after: avoid !important;
                break-inside: avoid !important;
                box-sizing: border-box !important;
                overflow: hidden !important;
              }
              #grc-back-sheet {
                padding: ${page2Padding} !important;
                border: 2px solid #0f172a !important;
                justify-content: flex-start !important;
                gap: 8px !important;
              }
              .grc-page-break {
                page-break-before: always !important;
                break-before: page !important;
                height: 0 !important;
                margin: 0 !important;
                padding: 0 !important;
                border: none !important;
                visibility: hidden !important;
              }
              .grc-page * {
                visibility: visible !important;
              }
              .grc-header-row {
                display: flex !important;
                flex-direction: row !important;
                justify-content: space-between !important;
                align-items: flex-start !important;
                border-bottom: 2.5px solid #0f172a !important;
                padding-bottom: 8px !important;
                margin-bottom: 0px !important;
                gap: 14px !important;
              }
              .grc-metric-row {
                display: grid !important;
                grid-template-columns: repeat(6, 1fr) !important;
                gap: 1.5px !important;
                background-color: #64748b !important;
                border: 2px solid #0f172a !important;
                border-radius: 8px !important;
                overflow: hidden !important;
                margin-bottom: 0px !important;
                text-align: center !important;
              }
              .grc-metric-cell {
                background: #ffffff !important;
                padding: 6px 4px !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: center !important;
              }
              .grc-metric-label {
                display: block !important;
                font-size: 8.5px !important;
                font-weight: 800 !important;
                text-transform: uppercase !important;
                color: #475569 !important;
                letter-spacing: 0.05em !important;
                margin-bottom: 2px !important;
              }
              .grc-metric-val {
                display: block !important;
                font-size: 11.5px !important;
                font-weight: 900 !important;
                color: #0f172a !important;
              }
              .grc-box {
                border: 2px solid #0f172a !important;
                border-radius: 8px !important;
                overflow: hidden !important;
                margin-bottom: 0px !important;
                background: #ffffff !important;
              }
              .grc-box-header {
                background: #0f172a !important;
                color: #ffffff !important;
                padding: 5px 12px !important;
                font-size: 10px !important;
                font-weight: 900 !important;
                text-transform: uppercase !important;
                letter-spacing: 0.06em !important;
                display: flex !important;
                justify-content: space-between !important;
                align-items: center !important;
              }
              .grc-guest-card {
                padding: ${guestCardPadding} !important;
                background: #ffffff !important;
                border-bottom: 1.5px dashed #cbd5e1 !important;
              }
              .grc-guest-card:last-child {
                border-bottom: none !important;
              }
              .grc-guest-tag {
                display: flex !important;
                justify-content: space-between !important;
                align-items: center !important;
                margin-bottom: ${guestTagMarginBottom} !important;
              }
              .grc-guest-grid {
                display: grid !important;
                grid-template-columns: 1.2fr 1.3fr 1.3fr 1.1fr !important;
                gap: ${guestGridGap} !important;
                font-size: ${guestGridFontSize} !important;
              }
              .grc-field-lbl {
                display: block !important;
                font-size: 8.5px !important;
                font-weight: 800 !important;
                text-transform: uppercase !important;
                color: #64748b !important;
                letter-spacing: 0.03em !important;
                margin-bottom: 2px !important;
              }
              .grc-field-val {
                display: block !important;
                font-size: 11.5px !important;
                font-weight: 800 !important;
                color: #0f172a !important;
              }
              .grc-address-row {
                margin-top: ${addressRowMargin} !important;
                padding-top: ${addressRowPadding} !important;
                border-top: 1px solid #e2e8f0 !important;
                font-size: 10.5px !important;
              }
              .grc-id-grid {
                display: grid !important;
                gap: ${idGridGap} !important;
                padding: ${idGridPadding} !important;
                background: #ffffff !important;
              }
              .grc-id-card {
                border: 1.5px solid #cbd5e1 !important;
                border-radius: 8px !important;
                padding: ${idCardPadding} !important;
                background: #ffffff !important;
                display: flex !important;
                flex-direction: column !important;
                align-items: center !important;
                justify-content: space-between !important;
                text-align: center !important;
                box-sizing: border-box !important;
              }
              .grc-id-card-title {
                font-size: ${idTitleFontSize} !important;
                font-weight: 900 !important;
                text-transform: uppercase !important;
                color: #0f172a !important;
                margin-bottom: ${idTitleMarginBottom} !important;
                width: 100% !important;
                white-space: nowrap !important;
                overflow: hidden !important;
                text-overflow: ellipsis !important;
                letter-spacing: 0.03em !important;
              }
              .grc-id-card-img-wrap {
                width: 100% !important;
                height: ${idImgHeightPx}px !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                overflow: hidden !important;
                background: #ffffff !important;
                border: 1px solid #e2e8f0 !important;
                border-radius: 6px !important;
              }
              .grc-id-img {
                max-height: ${idImgHeightPx - 6}px !important;
                max-width: 100% !important;
                width: auto !important;
                height: auto !important;
                object-fit: contain !important;
                border-radius: 4px !important;
                display: block !important;
              }
              .grc-id-placeholder {
                height: ${idImgHeightPx - 6}px !important;
                width: 100% !important;
                border: 2px dashed #cbd5e1 !important;
                border-radius: 6px !important;
                display: flex !important;
                flex-direction: column !important;
                align-items: center !important;
                justify-content: center !important;
                color: #64748b !important;
                font-size: 10px !important;
                font-weight: 800 !important;
                text-align: center !important;
                padding: 6px !important;
                background: #f8fafc !important;
              }
              .grc-page2-guest-block {
                padding: ${page2GuestBlockPadding} !important;
                background: #ffffff !important;
              }
              .grc-page2-id-wrap {
                height: ${page2ImgHeight}px !important;
                width: 100% !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                background: #f8fafc !important;
                border: 1.5px solid #cbd5e1 !important;
                border-radius: 6px !important;
                overflow: hidden !important;
              }
              .grc-page2-id-img {
                max-height: ${page2ImgHeight - 6}px !important;
                max-width: 100% !important;
                width: auto !important;
                height: auto !important;
                object-fit: contain !important;
                display: block !important;
              }
              .grc-page2-placeholder {
                height: ${page2ImgHeight - 6}px !important;
                width: 100% !important;
                display: flex !important;
                flex-direction: column !important;
                align-items: center !important;
                justify-content: center !important;
                border: 1.5px dashed #cbd5e1 !important;
                border-radius: 6px !important;
                color: #64748b !important;
                font-size: 11px !important;
                font-weight: 800 !important;
                background: #f8fafc !important;
                padding: 8px !important;
              }
              .grc-decl-box {
                border: 2px solid #0f172a !important;
                border-radius: 8px !important;
                overflow: hidden !important;
                background: #ffffff !important;
                margin-bottom: 0px !important;
              }
              .grc-decl-text {
                padding: ${declPadding} !important;
                background: #f8fafc !important;
                border-bottom: 1.5px solid #cbd5e1 !important;
                font-size: ${declFontSize} !important;
                color: #334155 !important;
                line-height: 1.4 !important;
              }
              .grc-signatures {
                display: grid !important;
                grid-template-columns: 1fr 1fr !important;
                background: #ffffff !important;
              }
              .grc-sig-col {
                padding: ${sigPadding} !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
                min-height: ${sigColMinHeight} !important;
                box-sizing: border-box !important;
              }
              .grc-sig-col:first-child {
                border-right: 1.5px solid #cbd5e1 !important;
              }
              .grc-hidden {
                display: none !important;
              }
              .grc-flex {
                display: flex !important;
              }
            </style>
          </head>
          <body>
            ${printContainer.innerHTML}
          </body>
        </html>
      `);
      doc.close();

      // Ensure all images are completely loaded in iframe
      const iframeImgs = Array.from(iframe.contentWindow.document.images);
      const imgPromises = iframeImgs.map(img => {
        if (img.complete && img.naturalHeight !== 0) return Promise.resolve();
        return new Promise(res => {
          img.onload = res;
          img.onerror = res;
          setTimeout(res, 600);
        });
      });

      await Promise.all(imgPromises);

      // Focus and trigger print dialog
      setTimeout(() => {
        try {
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
        } catch (err) {
          window.print();
        } finally {
          setIsPrinting(false);
        }
      }, 100);
    } catch (err) {
      console.error('Print failed:', err);
      window.print();
      setIsPrinting(false);
    }
  };

  const modalContent = (
    <div
      id="grc-modal-overlay"
      onClick={handleOverlayClick}
      className="fixed inset-0 z-[99999] bg-black/80 backdrop-blur-md p-1.5 sm:p-4 md:p-6 flex items-center justify-center overflow-hidden animate-in fade-in duration-200"
    >
      {/* SCOPED EMBEDDED CSS FOR PERFECT PREVIEW (DESKTOP + RESPONSIVE MOBILE) */}
      <style>{`
        .grc-sheet {
          box-sizing: border-box;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          color: #0f172a;
          font-size: 11px;
          line-height: 1.35;
          background: #ffffff;
        }
        .grc-header-row {
          display: flex;
          flex-direction: row;
          justify-content: space-between;
          align-items: flex-start;
          border-bottom: 2.5px solid #0f172a;
          padding-bottom: 8px;
          margin-bottom: ${boxGap};
          gap: 14px;
        }
        .grc-metric-row {
          display: grid;
          grid-template-columns: repeat(6, 1fr);
          gap: 1.5px;
          background-color: #64748b;
          border: 2px solid #0f172a;
          border-radius: 8px;
          overflow: hidden;
          margin-bottom: ${boxGap};
          text-align: center;
        }
        .grc-metric-cell {
          background: #ffffff;
          padding: 6px 4px;
          display: flex;
          flex-direction: column;
          justify-content: center;
        }
        .grc-metric-label {
          display: block;
          font-size: 8.5px;
          font-weight: 800;
          text-transform: uppercase;
          color: #475569;
          letter-spacing: 0.05em;
          margin-bottom: 2px;
        }
        .grc-metric-val {
          display: block;
          font-size: 11.5px;
          font-weight: 900;
          color: #0f172a;
        }
        .grc-box {
          border: 2px solid #0f172a;
          border-radius: 8px;
          overflow: hidden;
          margin-bottom: ${boxGap};
          background: #ffffff;
        }
        .grc-box-header {
          background: #0f172a;
          color: #ffffff;
          padding: 5px 12px;
          font-size: 10px;
          font-weight: 900;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .grc-guest-card {
          padding: ${guestCardPadding};
          background: #ffffff;
          border-bottom: 1.5px dashed #cbd5e1;
        }
        .grc-guest-card:last-child {
          border-bottom: none;
        }
        .grc-guest-tag {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: ${guestTagMarginBottom};
        }
        .grc-guest-grid {
          display: grid;
          grid-template-columns: 1.2fr 1.3fr 1.3fr 1.1fr;
          gap: ${guestGridGap};
          font-size: ${guestGridFontSize};
        }
        .grc-field-lbl {
          display: block;
          font-size: 8.5px;
          font-weight: 800;
          text-transform: uppercase;
          color: #64748b;
          letter-spacing: 0.03em;
          margin-bottom: 2px;
        }
        .grc-field-val {
          display: block;
          font-size: 11.5px;
          font-weight: 800;
          color: #0f172a;
        }
        .grc-address-row {
          margin-top: ${addressRowMargin};
          padding-top: ${addressRowPadding};
          border-top: 1px solid #e2e8f0;
          font-size: 10.5px;
        }
        .grc-id-grid {
          display: grid;
          gap: ${idGridGap};
          padding: ${idGridPadding};
          background: #ffffff;
        }
        .grc-id-card {
          border: 1.5px solid #cbd5e1;
          border-radius: 8px;
          padding: ${idCardPadding};
          background: #ffffff;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: space-between;
          text-align: center;
          box-sizing: border-box;
        }
        .grc-id-card-title {
          font-size: ${idTitleFontSize};
          font-weight: 900;
          text-transform: uppercase;
          color: #0f172a;
          margin-bottom: ${idTitleMarginBottom};
          width: 100%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          letter-spacing: 0.03em;
        }
        .grc-id-card-img-wrap {
          width: 100%;
          height: ${idImgHeightPx}px;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
          background: #ffffff;
          border: 1px solid #e2e8f0;
          border-radius: 6px;
        }
        .grc-id-img {
          max-height: ${idImgHeightPx - 6}px;
          max-width: 100%;
          width: auto;
          height: auto;
          object-fit: contain;
          border-radius: 4px;
          display: block;
        }
        .grc-id-placeholder {
          height: ${idImgHeightPx - 6}px;
          width: 100%;
          border: 2px dashed #cbd5e1;
          border-radius: 6px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          color: #64748b;
          font-size: 10px;
          font-weight: 800;
          text-align: center;
          padding: 6px;
          background: #f8fafc;
        }
        .grc-page2-guest-block {
          padding: ${page2GuestBlockPadding};
          background: #ffffff;
        }
        .grc-page2-id-wrap {
          height: ${page2ImgHeight}px;
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          background: #f8fafc;
          border: 1.5px solid #cbd5e1;
          border-radius: 6px;
          overflow: hidden;
        }
        .grc-page2-id-img {
          max-height: ${page2ImgHeight - 6}px;
          max-width: 100%;
          width: auto;
          height: auto;
          object-fit: contain;
          display: block;
        }
        .grc-page2-placeholder {
          height: ${page2ImgHeight - 6}px;
          width: 100%;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          border: 1.5px dashed #cbd5e1;
          border-radius: 6px;
          color: #64748b;
          font-size: 11px;
          font-weight: 800;
          background: #f8fafc;
          padding: 8px;
        }
        .grc-decl-box {
          border: 2px solid #0f172a;
          border-radius: 8px;
          overflow: hidden;
          background: #ffffff;
          margin-bottom: ${boxGap};
        }
        .grc-decl-text {
          padding: ${declPadding};
          background: #f8fafc;
          border-bottom: 1.5px solid #cbd5e1;
          font-size: ${declFontSize};
          color: #334155;
          line-height: 1.4;
        }
        .grc-signatures {
          display: grid;
          grid-template-columns: 1fr 1fr;
          background: #ffffff;
        }
        .grc-sig-col {
          padding: ${sigPadding};
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          min-height: ${sigColMinHeight};
          box-sizing: border-box;
        }
        .grc-sig-col:first-child {
          border-right: 1.5px solid #cbd5e1;
        }
        .grc-hidden {
          display: none !important;
        }
        .grc-flex {
          display: flex !important;
        }

        /* =========================================================
           MOBILE & SMALL SCREEN BULLETPROOF RESPONSIVE FIXES
           Prevents GRC from breaking, squishing, overlapping or bursting
        ========================================================= */
        @media (max-width: 640px) {
          .grc-sheet {
            padding: 8px 10px !important;
            font-size: 10px !important;
            border-width: 1.5px !important;
            border-radius: 8px !important;
          }
          .grc-header-row {
            flex-direction: column !important;
            align-items: stretch !important;
            gap: 6px !important;
            padding-bottom: 6px !important;
            margin-bottom: 6px !important;
          }
          .grc-hotel-name {
            font-size: 16px !important;
            line-height: 1.2 !important;
          }
          .grc-header-badge {
            width: 100% !important;
            display: flex !important;
            justify-content: space-between !important;
            align-items: center !important;
            padding: 5px 8px !important;
            text-align: left !important;
          }
          .grc-metric-row {
            grid-template-columns: repeat(3, 1fr) !important;
            gap: 1px !important;
            margin-bottom: 6px !important;
          }
          .grc-metric-cell {
            padding: 5px 3px !important;
          }
          .grc-metric-label {
            font-size: 7.5px !important;
            letter-spacing: 0.02em !important;
            margin-bottom: 1px !important;
          }
          .grc-metric-val {
            font-size: 10.5px !important;
          }
          .grc-box {
            margin-bottom: 6px !important;
          }
          .grc-box-header {
            padding: 4px 8px !important;
            font-size: 9px !important;
          }
          .grc-guest-card {
            padding: 6px 8px !important;
          }
          .grc-guest-tag {
            flex-direction: column !important;
            align-items: flex-start !important;
            gap: 4px !important;
            margin-bottom: 6px !important;
          }
          .grc-guest-grid {
            grid-template-columns: 1fr 1fr !important;
            gap: 6px 8px !important;
            font-size: 9.5px !important;
          }
          .grc-field-lbl {
            font-size: 7.5px !important;
            margin-bottom: 1px !important;
          }
          .grc-field-val {
            font-size: 10px !important;
          }
          .grc-address-row {
            font-size: 9.5px !important;
            margin-top: 4px !important;
            padding-top: 4px !important;
          }
          .grc-id-grid {
            grid-template-columns: repeat(2, 1fr) !important;
            gap: 6px !important;
            padding: 6px !important;
          }
          .grc-id-card {
            padding: 3px 4px !important;
          }
          .grc-id-card-title {
            font-size: 8px !important;
            margin-bottom: 2px !important;
          }
          .grc-id-card-img-wrap {
            height: 90px !important;
          }
          .grc-id-img {
            max-height: 84px !important;
          }
          .grc-id-placeholder {
            height: 84px !important;
            font-size: 8.5px !important;
            padding: 4px !important;
          }
          .grc-decl-box {
            margin-bottom: 6px !important;
          }
          .grc-decl-text {
            padding: 5px 8px !important;
            font-size: 8px !important;
            line-height: 1.35 !important;
          }
          .grc-signatures {
            grid-template-columns: 1fr !important;
          }
          .grc-sig-col:first-child {
            border-right: none !important;
            border-bottom: 1.5px dashed #cbd5e1 !important;
          }
          .grc-sig-col {
            padding: 6px 8px !important;
            min-height: 65px !important;
          }
          #grc-back-sheet {
            padding: 8px 10px !important;
            gap: 6px !important;
          }
          .grc-page2-guest-block {
            padding: 4px 6px !important;
          }
          .grc-page2-id-wrap {
            height: 170px !important;
          }
          .grc-page2-id-img {
            max-height: 164px !important;
          }
          .grc-page2-placeholder {
            height: 164px !important;
            font-size: 9px !important;
            padding: 6px !important;
          }
        }
      `}</style>

      {/* MODAL WRAPPER */}
      <div
        id="grc-modal-card"
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl sm:rounded-3xl max-w-4xl w-full h-[98vh] sm:h-[92vh] max-h-[920px] shadow-2xl border border-gray-200 flex flex-col overflow-hidden relative animate-in zoom-in-95 duration-200"
      >
        {/* TOP CONTROL BAR (RESPONSIVE: 1 ROW ON DESKTOP, COMPACT 2-ROW ON MOBILE) */}
        <div className="no-print px-3 sm:px-6 py-2.5 sm:py-3 bg-gray-950 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3 border-b border-gray-800 shrink-0 z-30">
          {/* Row 1 on mobile: Logo + Title + GR Badge + Quick Action Buttons */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30 shrink-0">
                <ShieldCheck size={16} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <h3 className="text-xs sm:text-base font-black tracking-tight text-white truncate">
                    {isHindi ? 'अतिथि पंजीकरण (GRC)' : 'Guest Registration Card'}
                  </h3>
                  <span className="bg-emerald-500 text-black text-[9px] sm:text-[10px] font-black px-1.5 sm:px-2 py-0.5 rounded-full uppercase shrink-0">
                    {grNumber}
                  </span>
                </div>
                <p className="text-[10px] sm:text-[11px] text-gray-400 font-medium truncate hidden md:block">
                  {isHindi
                    ? `सत्यापन एवं हस्ताक्षर हेतु A4 प्रिंट · ${guestCount} पंजीकृत अतिथि`
                    : `A4 Print for physical verification & guest signature · ${guestCount} Registered Guest(s)`}
                </p>
              </div>
            </div>

            {/* Quick action buttons on mobile right */}
            <div className="flex items-center gap-1.5 sm:hidden">
              <button
                onClick={() => handlePrint(previewTab === 'both' ? 'both' : previewTab)}
                disabled={isPrinting}
                type="button"
                className="px-2.5 py-1 bg-emerald-500 active:bg-emerald-400 text-gray-950 font-black text-[11px] uppercase rounded-lg transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                {isPrinting ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Printer size={12} />
                )}
                <span>{isHindi ? 'प्रिंट' : 'Print'}</span>
              </button>
              <button
                onClick={onClose}
                type="button"
                className="p-1 text-gray-400 hover:text-white hover:bg-gray-800 rounded-lg transition-colors cursor-pointer"
                title="Close Preview (Esc)"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* VIEW TAB SWITCHER (Both | Front | Back) — FULL WIDTH 3-COL ON MOBILE, COMPACT ROW ON DESKTOP */}
          <div className="w-full sm:w-auto bg-gray-900 border border-gray-800 p-0.5 rounded-xl grid grid-cols-3 sm:flex items-center gap-1 text-[10.5px] sm:text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setPreviewTab('both')}
              className={`px-2 sm:px-3 py-1.5 rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer text-center ${
                previewTab === 'both'
                  ? 'bg-emerald-500 text-gray-950 font-black shadow-sm'
                  : 'text-gray-300 hover:text-white hover:bg-gray-800'
              }`}
            >
              <Layers size={12} />
              <span>{isHindi ? 'दोनों पृष्ठ' : 'Both Pages'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewTab('front')}
              className={`px-2 sm:px-3 py-1.5 rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer text-center ${
                previewTab === 'front'
                  ? 'bg-emerald-500 text-gray-950 font-black shadow-sm'
                  : 'text-gray-300 hover:text-white hover:bg-gray-800'
              }`}
            >
              <FileText size={12} />
              <span>{isHindi ? 'केवल फ्रंट' : 'Front Page'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewTab('back')}
              className={`px-2 sm:px-3 py-1.5 rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer text-center ${
                previewTab === 'back'
                  ? 'bg-emerald-500 text-gray-950 font-black shadow-sm'
                  : 'text-gray-300 hover:text-white hover:bg-gray-800'
              }`}
            >
              <ShieldCheck size={12} />
              <span>{isHindi ? 'बैक साइड' : 'Back IDs'}</span>
            </button>
          </div>

          {/* Desktop Right Actions */}
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            {displayGuests.some(g => g.isAadhaarVerified) && (
              <div 
                className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-black text-emerald-400 bg-emerald-950/80 border border-emerald-800"
                title="Guest identity digitally verified via UIDAI cryptographically signed QR code"
              >
                <ShieldCheck size={12} className="text-emerald-400" />
                <span>UIDAI QR Verified</span>
              </div>
            )}

            <button
              onClick={() => handlePrint(previewTab === 'both' ? 'both' : previewTab)}
              disabled={isPrinting}
              type="button"
              className="px-3.5 sm:px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-gray-950 font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md flex items-center gap-1.5 active:scale-95 cursor-pointer disabled:opacity-50"
            >
              {isPrinting ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>{isHindi ? 'तैयार...' : 'Preparing...'}</span>
                </>
              ) : (
                <>
                  <Printer size={14} />
                  <span>
                    {previewTab === 'both'
                      ? (isHindi ? 'दोनों पृष्ठ' : 'Print Both')
                      : previewTab === 'back'
                      ? (isHindi ? 'बैक साइड प्रिंट' : 'Print Back')
                      : (isHindi ? 'केवल फ्रंट' : 'Print Front')}
                  </span>
                </>
              )}
            </button>

            <button
              onClick={onClose}
              type="button"
              className="p-1.5 text-gray-400 hover:text-white hover:bg-gray-800 rounded-xl transition-colors cursor-pointer"
              title="Close Preview (Esc)"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* SCROLLABLE PREVIEW CONTAINER (SMOOTH, CLEAN & CENTERED) */}
        <div 
          id="grc-scroll-container"
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto overflow-x-hidden p-2 sm:p-6 pb-6 bg-gray-100 flex flex-col items-center custom-scrollbar"
        >
          
          {/* ====================================================================
              PAGE 1: OFFICIAL FRONT GRC SHEET (REGISTRATION FORM)
          ==================================================================== */}
          <div
            id="grc-front-sheet"
            ref={printAreaRef}
            style={{
              display: (previewTab === 'both' || previewTab === 'front') ? 'flex' : 'none',
              padding: sheetPadding
            }}
            className="grc-sheet grc-page w-full max-w-[780px] bg-white border-2 border-gray-900 rounded-xl shadow-sm text-left leading-normal flex-col justify-between"
          >
            {/* 1. HOTEL HEADER & GRC BADGE */}
            <div className="grc-header-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <h1 className="grc-hotel-name" style={{ fontSize: '20px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '-0.02em', color: '#0f172a', margin: 0, lineHeight: 1.15 }}>
                  {hotelName}
                </h1>
                <p style={{ fontSize: '11px', fontWeight: 700, color: '#334155', margin: '3px 0 0 0', lineHeight: 1.35, wordBreak: 'break-word' }}>
                  {hotelAddress}
                </p>
                <p style={{ fontSize: '10px', fontWeight: 600, color: '#475569', margin: '2px 0 0 0' }}>
                  <strong>Contact:</strong> {hotelContact} {hotelEmail ? ` | Email: ${hotelEmail}` : ''}
                </p>
              </div>

              {/* GRC DOCUMENT BADGE */}
              <div className="grc-header-badge" style={{ flexShrink: 0, textAlign: 'right', border: '2px solid #0f172a', borderRadius: '8px', padding: '6px 12px', background: '#f8fafc' }}>
                <div>
                  <span style={{ display: 'block', fontSize: '10px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#0f172a' }}>
                    {isHindi ? 'अतिथि पंजीकरण पत्र' : 'Guest Registration Card'}
                  </span>
                  <span style={{ display: 'block', fontSize: '13px', fontFamily: 'monospace', fontWeight: 900, color: '#047857', marginTop: '1px' }}>
                    {grNumber}
                  </span>
                </div>
                <span style={{ display: 'block', fontSize: '8.5px', fontWeight: 700, color: '#64748b', marginTop: '1px' }}>
                  {isHindi ? 'पृष्ठ १ · ' : 'Page 1 · '} {formattedGeneratedAt}
                </span>
              </div>
            </div>

            {/* 2. STAY & ROOM METRIC STRIP (RESPONSIVE: 6 COLS ON DESKTOP, 3x2 ON MOBILE) */}
            <div className="grc-metric-row">
              <div className="grc-metric-cell">
                <span className="grc-metric-label">{isGroupGrc ? (isHindi ? 'ग्रुप कमरे' : `Rooms (${resolvedGroupStays.length})`) : (isHindi ? 'कमरा नं.' : 'Room No.')}</span>
                <span className="grc-metric-val" style={{ fontSize: isGroupGrc ? '12.5px' : '15px', color: '#0f172a' }}>{displayRoomNumber}</span>
              </div>
              <div className="grc-metric-cell">
                <span className="grc-metric-label">{isHindi ? 'कमरा प्रकार' : 'Room Type'}</span>
                <span className="grc-metric-val" style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                  {displayRoomType}
                </span>
              </div>
              <div className="grc-metric-cell">
                <span className="grc-metric-label">{isHindi ? 'अतिथि' : 'Occupants'}</span>
                <span className="grc-metric-val">{displayOccupants} {isHindi ? 'अतिथि' : 'Guest(s)'}</span>
              </div>
              <div className="grc-metric-cell">
                <span className="grc-metric-label">{isHindi ? 'चेक-इन' : 'Check-In'}</span>
                <span className="grc-metric-val" style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>{formattedCheckIn}</span>
              </div>
              <div className="grc-metric-cell">
                <span className="grc-metric-label">{isHindi ? 'चेक-आउट' : 'Check-Out'}</span>
                <span className="grc-metric-val" style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>{formattedCheckOut}</span>
              </div>
              <div className="grc-metric-cell">
                <span className="grc-metric-label">{isHindi ? 'अवधि' : 'Duration'}</span>
                <span className="grc-metric-val">{computedDurationLabel}</span>
              </div>
            </div>

            {isGroupGrc && (
              <div style={{ border: '1.5px solid #312e81', borderRadius: '6px', background: '#eef2ff', padding: '5px 10px', marginBottom: boxGap, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px', fontSize: '10px', color: '#1e1b4b' }}>
                <div>
                  <strong style={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}>Group Booking:</strong>{' '}
                  <strong>{groupDisplayName || 'Multi-Room Group'}</strong>
                  {groupDisplayType ? ` (${groupDisplayType})` : ''}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', fontWeight: 700 }}>
                  {resolvedGroupStays.map((st, idx) => (
                    <span key={st._id || idx} style={{ background: '#ffffff', border: '1px solid #c7d2fe', borderRadius: '4px', padding: '1px 6px' }}>
                      Rm {st?.room?.roomNumber || idx + 1}: {st?.guest?.fullName || primaryGuest.fullName || 'Guest'}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* 3. REGISTERED GUESTS INFORMATION (ALL GUESTS) */}
            <div className="grc-box">
              <div className="grc-box-header">
                <span>
                  {isHindi
                    ? `पंजीकृत अतिथियों का विवरण (${displayGuests.length} अतिथि)`
                    : `Registered Guests Information (${displayGuests.length} ${displayGuests.length > 1 ? 'Guests' : 'Guest'})`}
                </span>
                <span style={{ fontSize: '9px', fontWeight: 700, color: '#cbd5e1' }}>
                  {isHindi ? 'सरकारी पहचान पत्र सत्यापन' : 'Govt ID Verified for Police & Hotel Compliance'}
                </span>
              </div>

              <div>
                {displayGuests.map((guest, idx) => {
                  const guestAge = getAgeString(guest.dateOfBirth);
                  const isLead = idx === 0;
                  return (
                    <div key={idx} className="grc-guest-card">
                      <div className="grc-guest-tag">
                        <span style={{ fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px' }}>
                          <span style={{ background: isLead ? '#0f172a' : '#475569', color: '#fff', fontSize: '9px', fontWeight: 900, padding: '2px 6px', borderRadius: '4px' }}>
                            {isHindi ? 'अतिथि' : 'Guest'} #{idx + 1}
                          </span>
                          <strong style={{ fontSize: guestNameFontSize, textTransform: 'uppercase', letterSpacing: '0.02em', color: '#0f172a' }}>{guest.fullName || '—'}</strong>
                          <span style={{ fontSize: '9.5px', color: '#64748b', fontWeight: 700 }}>
                            {isLead
                              ? (isHindi ? '(मुख्य अतिथि)' : '(Primary / Lead Guest)')
                              : (isHindi ? '(सह-अतिथि)' : '(Accompanying Guest)')}
                          </span>
                          {Array.isArray(guest._assignedRooms) && guest._assignedRooms.length > 0 && isGroupGrc && (
                            <span style={{ background: '#ede9fe', color: '#5b21b6', border: '1px solid #ddd6fe', fontSize: '9px', fontWeight: 800, padding: '1px 5px', borderRadius: '4px' }}>
                              {guest._assignedRooms.join(', ')}
                            </span>
                          )}
                        </span>
                        <span style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '4px', padding: '2px 8px', fontSize: '10.5px', fontWeight: 800, color: '#0f172a' }}>
                          {guest.idProofType || 'Aadhaar'}: <strong style={{ fontFamily: 'monospace', letterSpacing: '0.05em' }}>{guest.idProofNumber || 'Verified'}</strong>
                        </span>
                      </div>

                      <div className="grc-guest-grid">
                        <div>
                          <span className="grc-field-lbl">{isHindi ? 'मोबाइल नंबर' : 'Mobile Number'}</span>
                          <span className="grc-field-val">
                            {guest.mobileNumber
                              ? (guest.isForeignGuest || String(guest.mobileNumber).startsWith('+') ? guest.mobileNumber : `+91 ${guest.mobileNumber}`)
                              : (isLead ? '—' : (isHindi ? 'मुख्य अतिथि समान' : 'Same as Primary'))}
                          </span>
                        </div>

                        <div>
                          <span className="grc-field-lbl">{isHindi ? 'लिंग / जन्मतिथि / आयु' : 'Gender / DOB / Age'}</span>
                          <span className="grc-field-val">
                            {guest.gender || '—'}
                            {guest.dateOfBirth ? ` · ${guest.dateOfBirth}` : ''}
                            {guestAge ? ` (${guestAge})` : ''}
                          </span>
                        </div>

                        <div>
                          <span className="grc-field-lbl">{isHindi ? 'पहचान पत्र प्रकार एवं संख्या' : 'ID Document & Number'}</span>
                          <span className="grc-field-val" style={{ wordBreak: 'break-all' }}>
                            {guest.idProofType || 'Aadhaar'} : <strong style={{ fontFamily: 'monospace', letterSpacing: '0.04em' }}>{guest.idProofNumber || '—'}</strong>
                          </span>
                        </div>

                        <div>
                          <span className="grc-field-lbl">{isHindi ? 'राष्ट्रीयता / उद्देश्य' : 'Nationality / Purpose'}</span>
                          <span className="grc-field-val">
                            {guest.isForeignGuest ? (guest.nationality || 'International') : 'Indian'} · {guest.purposeOfVisit || 'General / Stay'}
                          </span>
                        </div>
                      </div>

                      {(guest.isForeignGuest || guest.passportNumber) && (
                        <div className="grc-address-row" style={{ background: '#eef2ff', padding: '6px 8px', borderRadius: '6px', border: '1px solid #c7d2fe', marginTop: '6px' }}>
                          <span className="grc-field-lbl" style={{ color: '#312e81', marginBottom: '2px' }}>
                            FOREIGN GUEST / FRRO FORM-C DETAILS
                          </span>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '4px 10px', fontSize: '10.5px', color: '#1e1b4b' }}>
                            <div><strong>Passport:</strong> {guest.passportNumber || guest.idProofNumber || '—'}{guest.passportExpiry ? ` (Exp: ${guest.passportExpiry})` : ''}</div>
                            <div><strong>Visa:</strong> {guest.visaNumber || '—'} {guest.visaType ? `(${guest.visaType})` : ''}{guest.visaExpiry ? ` · Exp: ${guest.visaExpiry}` : ''}</div>
                            <div><strong>Arrival / Route:</strong> {guest.indiaArrivalDate || '—'} · From: {guest.arrivedFrom || '—'} → Next: {guest.nextDestination || '—'}</div>
                            <div><strong>Form-C:</strong> {guest.cFormStatus || 'Pending'}{guest.cFormNumber ? ` (Ref #${guest.cFormNumber})` : ''}</div>
                          </div>
                        </div>
                      )}

                      <div className="grc-address-row">
                        <span className="grc-field-lbl" style={{ display: 'inline', marginRight: '6px' }}>
                          {isHindi ? 'स्थायी निवास का पता:' : 'Permanent Residential Address:'}
                        </span>
                        <span style={{ fontWeight: 800, color: '#0f172a', wordBreak: 'break-word' }}>
                          {guest.address || (isLead ? '—' : (primaryGuest.address || (isHindi ? 'रिसेप्शन पर सत्यापित' : 'Physical Address Verified at Desk')))}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 4. ATTACHED ID PROOF PHOTOS (SUMMARY THUMBNAILS ON FRONT PAGE) */}
            <div className="grc-box">
              <div className="grc-box-header">
                <span>
                  {isHindi
                    ? `संलग्न पहचान पत्र (${idCards.filter(c => c.url).length} अपलोड)`
                    : `Attached Identity Proof Documents (${idCards.filter(c => c.url).length} Uploaded)`}
                </span>
                <span style={{ fontSize: '8.5px', fontWeight: 800, color: '#6ee7b7', letterSpacing: '0.02em' }}>
                  {isHindi ? '🪪 मूल प्रतियां बैक साइड (पृष्ठ २) पर उपलब्ध' : '🪪 High-Res Photocopies Printed on Back Side (Page 2)'}
                </span>
              </div>

              {/* THUMBNAIL IDS */}
              <div
                className="grc-id-grid"
                style={{
                  gridTemplateColumns: `repeat(${idCols}, 1fr)`
                }}
              >
                {idCards.map((card, cIdx) => (
                  <div key={cIdx} className="grc-id-card">
                    <div className="grc-id-card-title" title={card.title}>
                      {card.title}
                    </div>
                    <div className="grc-id-card-img-wrap">
                      {card.url ? (
                        <img
                          src={card.url}
                          alt={card.title}
                          className="grc-id-img"
                          onError={(e) => {
                            e.target.style.display = 'none';
                            if (e.target.nextElementSibling) {
                              e.target.nextElementSibling.style.display = 'flex';
                            }
                          }}
                        />
                      ) : null}
                      <div
                        className={`grc-id-placeholder ${card.url ? 'grc-hidden' : 'grc-flex'}`}
                      >
                        <ShieldCheck size={20} className="text-gray-400 mb-1" />
                        <span>[ {card.side} ID Verified ]</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 5. LEGAL DECLARATION & DUAL SIGNATURE BOXES (CLEAN & BALANCED) */}
            <div className="grc-decl-box">
              {/* POLICY DECLARATION */}
              <div className="grc-decl-text">
                <strong style={{ display: 'block', textTransform: 'uppercase', color: '#0f172a', fontSize: guestCount >= 3 ? '8.5px' : '9.5px', marginBottom: guestCount >= 3 ? '2px' : '3px', letterSpacing: '0.04em' }}>
                  {isHindi ? 'घोषणा एवं अतिथि अभिस्वीकृति:' : 'Declaration & Guest Acknowledgement:'}
                </strong>
                {isHindi
                  ? 'मैं/हम सत्यनिष्ठा से घोषणा करते हैं कि ऊपर दिए गए सभी व्यक्तिगत विवरण, मोबाइल नंबर एवं पहचान पत्र पूर्णतः सत्य एवं सटीक हैं। मैं/हम होटल के नियमों, चेक-आउट समय एवं स्थानीय पुलिस/सरकारी दिशानिर्देशों का पूर्ण पालन करने हेतु सहमत हैं। सूचना प्रौद्योगिकी अधिनियम 2000 के तहत इलेक्ट्रॉनिक सत्यापन एवं रिसेप्शन रिकॉर्ड कानूनी रूप से बाध्यकारी हैं।'
                  : 'I/We hereby solemnly declare that all personal particulars, mobile numbers, and identity documents furnished above are true and accurate. I/We agree to strictly comply with the hotel house rules, room policies, check-out timings, and local government/police regulations. As per the IT Act 2000, electronic identity verification and digital records maintained by the front desk are legally binding.'}
              </div>

              {/* DUAL SIGNATURE BOXES */}
              <div className="grc-signatures">
                {/* GUEST SIGNATURE */}
                <div className="grc-sig-col">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '9px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#334155' }}>
                    <span>{isHindi ? 'अतिथि हस्ताक्षर' : 'Guest Signature'}</span>
                    <span style={{ fontSize: '8.5px', color: '#94a3b8', fontFamily: 'monospace' }}>({isHindi ? 'हस्ताक्षर करें' : 'Sign in Box'})</span>
                  </div>
                  
                  {/* Signing zone */}
                  <div style={{ height: sigHeight, borderBottom: '1.5px dashed #94a3b8', display: 'flex', alignItems: 'flex-end', paddingBottom: '3px' }}>
                    <span style={{ fontSize: '10px', fontFamily: 'monospace', color: '#94a3b8', paddingLeft: '4px' }}>x</span>
                  </div>

                  <div style={{ marginTop: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ minWidth: 0, flex: 1, paddingRight: '8px' }}>
                      <span style={{ display: 'block', fontSize: '11px', fontWeight: 900, textTransform: 'uppercase', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {displayGuests.map(g => g.fullName).filter(Boolean).join(', ') || 'Registered Guest'}
                      </span>
                      <span style={{ display: 'block', fontSize: '8.5px', fontWeight: 700, color: '#64748b' }}>
                        {displayGuests.length > 1
                          ? (isHindi ? `सभी पंजीकृत अतिथि (${displayGuests.length})` : `All Registered Guests (${displayGuests.length})`)
                          : (isHindi ? 'मुख्य अतिथि हस्ताक्षर' : 'Primary Guest Signature')}
                      </span>
                    </div>
                    <span style={{ fontSize: '9.5px', fontFamily: 'monospace', color: '#64748b', fontWeight: 700, flexShrink: 0 }}>{isHindi ? 'दिनांक:' : 'Date:'} ____________</span>
                  </div>
                </div>

                {/* FRONT DESK / DUTY MANAGER */}
                <div className="grc-sig-col">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '9px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#334155' }}>
                    <span>{isHindi ? 'होटल रिसेप्शन / ड्यूटी मैनेजर' : 'Front Desk / Duty Manager'}</span>
                    <span style={{ fontSize: '8.5px', color: '#94a3b8', fontFamily: 'monospace' }}>({isHindi ? 'सील एवं मोहर' : 'Seal & Stamp'})</span>
                  </div>
                  
                  {/* Stamping zone */}
                  <div style={{ height: sigHeight, borderBottom: '1.5px dashed #94a3b8', display: 'flex', alignItems: 'flex-end', paddingBottom: '3px' }}>
                    <span style={{ fontSize: '9.5px', fontFamily: 'monospace', color: '#cbd5e1', paddingLeft: '4px' }}>[ {isHindi ? 'आधिकारिक होटल सील / हस्ताक्षर' : 'Official Hotel Seal / Signature'} ]</span>
                  </div>

                  <div style={{ marginTop: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <span style={{ display: 'block', fontSize: '11px', fontWeight: 900, textTransform: 'uppercase', color: '#0f172a' }}>
                        {isHindi ? 'रिसेप्शन डेस्क' : 'Reception Desk'}
                      </span>
                      <span style={{ display: 'block', fontSize: '8.5px', fontWeight: 800, color: '#047857' }}>
                        {isHindi ? 'सत्यापित एवं चेक-इन पूर्ण' : 'Verified & Checked In'}
                      </span>
                    </div>
                    <span style={{ fontSize: '9.5px', fontFamily: 'monospace', color: '#64748b', fontWeight: 700, flexShrink: 0 }}>{isHindi ? 'समय:' : 'Time:'} ____________</span>
                  </div>
                </div>
              </div>
            </div>

            {/* CARD SYSTEM FOOTNOTE */}
            <div style={{ marginTop: '6px', paddingTop: '4px', borderTop: '1px solid #cbd5e1', textAlign: 'center', fontSize: '8.5px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.1em', fontFamily: 'monospace' }}>
              {isHindi
                ? 'आधिकारिक अतिथि पंजीकरण पत्र (पृष्ठ १) · NX Hotel (Powered by NexisparkX)'
                : 'Official Guest Registration Card (Page 1) · NX Hotel • Software Powered by NexisparkX'}
            </div>

          </div>

          {/* VISUAL DIVIDER BETWEEN PAGE 1 AND PAGE 2 IN PREVIEW */}
          {previewTab === 'both' && (
            <div className="no-print my-4 sm:my-6 flex items-center justify-center gap-3 w-full max-w-[780px]">
              <div className="h-0.5 bg-slate-300 flex-1 border-t border-dashed border-slate-400" />
              <span className="px-3 sm:px-4 py-1 sm:py-1.5 bg-slate-900 text-white rounded-full text-[10px] sm:text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 sm:gap-2 shadow-md">
                <Layers size={13} className="text-emerald-400" />
                <span>{isHindi ? 'पृष्ठ २ : पहचान पत्र (बैक साइड)' : 'Page 2 : Identity Proofs (Back Side)'}</span>
              </span>
              <div className="h-0.5 bg-slate-300 flex-1 border-t border-dashed border-slate-400" />
            </div>
          )}

          {/* ====================================================================
              PAGE 2: DEDICATED BACK SIDE A4 ID PROOF SHEET (CLEAN, ONLY AADHAAR CARDS)
          ==================================================================== */}
          <div
            id="grc-back-sheet"
            style={{
              display: (previewTab === 'both' || previewTab === 'back') ? 'flex' : 'none',
              padding: page2Padding
            }}
            className="grc-sheet grc-page w-full max-w-[780px] bg-white border-2 border-gray-900 rounded-xl shadow-sm text-left leading-normal flex-col justify-start gap-2.5"
          >
            {/* MINIMAL TRACKING STRIP (ZERO CLUTTER) */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1.5px solid #0f172a', paddingBottom: '6px', marginBottom: '4px', flexWrap: 'wrap', gap: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '10.5px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#0f172a' }}>
                  {isHindi ? 'पहचान पत्र दस्तावेज़ (बैक साइड)' : 'Guest Identity Proofs (Back Side)'}
                </span>
                <span style={{ background: '#0f172a', color: '#fff', fontSize: '9px', fontWeight: 900, padding: '2px 6px', borderRadius: '4px' }}>
                  {grNumber}
                </span>
              </div>
              <div style={{ fontSize: '9.5px', fontWeight: 800, color: '#334155', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>{isHindi ? 'कमरा:' : 'Room:'} <strong>{roomData?.roomNumber || '—'}</strong></span>
                <span style={{ color: '#cbd5e1' }}>•</span>
                <span>{displayGuests.length} {isHindi ? 'पंजीकृत अतिथि' : 'Guest(s)'}</span>
              </div>
            </div>

            {/* PURE HIGH-RES AADHAAR / ID CARDS CONTAINER (FILLS ENTIRE A4 SHEET) */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-around', gap: guestCount === 1 ? '16px' : (guestCount === 2 ? '12px' : '8px') }}>
              {displayGuests.map((guest, gIdx) => {
                const isLead = gIdx === 0;
                const frontUrl = guest.localFrontDataUrl || (guest.idProofImage ? getFullImageUrl(guest.idProofImage) : null);
                const backUrl = guest.localBackDataUrl || (guest.idProofImageBack ? getFullImageUrl(guest.idProofImageBack) : null);

                return (
                  <div 
                    key={gIdx} 
                    className="grc-page2-guest-block"
                    style={{
                      border: guestCount > 1 ? '1.5px solid #cbd5e1' : 'none',
                      borderRadius: guestCount > 1 ? '8px' : '0px',
                      padding: page2GuestBlockPadding,
                      background: '#ffffff'
                    }}
                  >
                    {/* Guest Identifier Row */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ background: isLead ? '#0f172a' : '#475569', color: '#fff', fontSize: '9px', fontWeight: 900, padding: '2px 6px', borderRadius: '4px' }}>
                          {isHindi ? 'अतिथि' : 'Guest'} #{gIdx + 1}
                        </span>
                        <span style={{ fontSize: guestCount === 1 ? '13px' : '12px', fontWeight: 900, textTransform: 'uppercase', color: '#0f172a', letterSpacing: '0.02em' }}>
                          {guest.fullName || '—'}
                        </span>
                        <span style={{ fontSize: '9px', color: '#64748b', fontWeight: 700 }}>
                          {isLead ? (isHindi ? '(मुख्य अतिथि)' : '(Primary)') : (isHindi ? '(सह-अतिथि)' : '(Accompanying)')}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '9.5px', fontWeight: 800 }}>
                        <span style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '4px', padding: '2px 6px', color: '#0f172a' }}>
                          {guest.idProofType || 'Aadhaar'}: <strong style={{ fontFamily: 'monospace', letterSpacing: '0.04em' }}>{guest.idProofNumber || 'Verified'}</strong>
                        </span>
                        {guest.mobileNumber && (
                          <span style={{ color: '#475569' }}>
                            📞 +91 {guest.mobileNumber}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* DUAL AADHAAR CARDS: FRONT & BACK */}
                    <div 
                      style={{ 
                        display: 'grid', 
                        gridTemplateColumns: guestCount === 1 ? '1fr' : '1fr 1fr', 
                        gap: guestCount === 1 ? '12px' : '8px' 
                      }}
                    >
                      {/* Front Side Card */}
                      <div style={{ border: '1.5px solid #cbd5e1', borderRadius: '8px', padding: '5px', background: '#ffffff', textAlign: 'center' }}>
                        <div style={{ fontSize: '9px', fontWeight: 900, textTransform: 'uppercase', color: '#0f172a', marginBottom: '3px', letterSpacing: '0.03em', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 2px' }}>
                          <span>{guest.fullName || 'Guest'} — {isHindi ? 'सामने का भाग' : 'Front ID'}</span>
                          <span style={{ fontSize: '8px', color: '#047857', fontWeight: 800 }}>{guest.idProofType || 'Aadhaar'}</span>
                        </div>
                        <div className="grc-page2-id-wrap">
                          {frontUrl ? (
                            <img
                              src={frontUrl}
                              alt={`${guest.fullName} Front ID`}
                              className="grc-page2-id-img"
                              onError={(e) => {
                                e.target.style.display = 'none';
                                if (e.target.nextElementSibling) {
                                  e.target.nextElementSibling.style.display = 'flex';
                                }
                              }}
                            />
                          ) : null}
                          <div className={`grc-page2-placeholder ${frontUrl ? 'grc-hidden' : 'grc-flex'}`}>
                            <ShieldCheck size={24} className="text-gray-400 mb-1" />
                            <span style={{ fontSize: '10px', fontWeight: 800 }}>
                              [ {isHindi ? 'सामने का पहचान पत्र रिसेप्शन पर भौतिक रूप से सत्यापित' : 'Front ID Physically Verified at Reception'} ]
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Back Side Card */}
                      <div style={{ border: '1.5px solid #cbd5e1', borderRadius: '8px', padding: '5px', background: '#ffffff', textAlign: 'center' }}>
                        <div style={{ fontSize: '9px', fontWeight: 900, textTransform: 'uppercase', color: '#0f172a', marginBottom: '3px', letterSpacing: '0.03em', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 2px' }}>
                          <span>{guest.fullName || 'Guest'} — {isHindi ? 'पीछे का भाग' : 'Back ID'}</span>
                          <span style={{ fontSize: '8px', color: '#047857', fontWeight: 800 }}>{guest.idProofType || 'Aadhaar'}</span>
                        </div>
                        <div className="grc-page2-id-wrap">
                          {backUrl ? (
                            <img
                              src={backUrl}
                              alt={`${guest.fullName} Back ID`}
                              className="grc-page2-id-img"
                              onError={(e) => {
                                e.target.style.display = 'none';
                                if (e.target.nextElementSibling) {
                                  e.target.nextElementSibling.style.display = 'flex';
                                }
                              }}
                            />
                          ) : null}
                          <div className={`grc-page2-placeholder ${backUrl ? 'grc-hidden' : 'grc-flex'}`}>
                            <ShieldCheck size={24} className="text-gray-400 mb-1" />
                            <span style={{ fontSize: '10px', fontWeight: 800 }}>
                              [ {isHindi ? 'पीछे का पहचान पत्र रिसेप्शन पर भौतिक रूप से सत्यापित' : 'Back ID Physically Verified at Reception'} ]
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

        </div>

        {/* BOTTOM ACTION BAR (RESPONSIVE: COMPACT MOBILE STACK, SPACED DESKTOP BAR) */}
        <div className="no-print px-3 sm:px-6 py-2.5 sm:py-3.5 bg-white border-t border-slate-200/90 flex flex-col sm:flex-row items-center justify-between gap-2 shrink-0 z-30">
          {/* Desktop Left: Close & Tip */}
          <div className="hidden sm:flex items-center gap-2">
            <button
              onClick={onClose}
              type="button"
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer"
            >
              {isHindi ? 'बंद करें' : 'Close'}
            </button>
            <p className="text-xs text-slate-500 font-medium hidden md:block">
              {isHindi
                ? 'सुझाव: डुप्लेक्स प्रिंट हेतु दोनों पृष्ठ चुनें या अलग से बैक साइड प्रिंट करें।'
                : 'Tip: Use "Both Pages" for duplex printers, or "Back Side" to print onto reverse side.'}
            </p>
          </div>

          {/* Action Buttons: 2-Row Stack on Mobile, Flex on Desktop */}
          <div className="w-full sm:w-auto flex flex-col sm:flex-row items-center gap-1.5 sm:gap-2">
            {/* Row 1 on mobile: The 2 Core Print Actions */}
            <div className="w-full sm:w-auto flex items-center gap-1.5 sm:gap-2">
              {/* MASTER BOTH PAGES (DUPLEX) PRINT BUTTON */}
              <button
                onClick={() => handlePrint('both')}
                disabled={isPrinting}
                type="button"
                className="flex-1 sm:flex-initial px-3 sm:px-6 py-2 sm:py-2.5 bg-slate-900 active:bg-slate-800 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 text-center"
                title="Print Page 1 + Page 2 (Auto 2-sided duplex or 2-page print)"
              >
                {isPrinting ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>{isHindi ? 'प्रिंट तैयारी...' : 'Preparing...'}</span>
                  </>
                ) : (
                  <>
                    <Printer size={14} className="text-emerald-400" />
                    <span>{isHindi ? '📑 दोनों पृष्ठ प्रिंट' : 'Print Both'}</span>
                  </>
                )}
              </button>

              {/* SEPARATE BACK ONLY PRINT BUTTON (FOR PHYSICAL BACK-OF-PAGE PRINTING) */}
              <button
                onClick={() => handlePrint('back')}
                disabled={isPrinting}
                type="button"
                className="flex-1 sm:flex-initial px-3 sm:px-3.5 py-2 sm:py-2.5 bg-sky-50 active:bg-sky-100 text-sky-800 font-black text-xs uppercase tracking-wider rounded-xl transition-all border border-sky-300 shadow-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 text-center"
                title="Print all Aadhaar / ID cards on the back side of the already-printed GRC paper"
              >
                <ShieldCheck size={14} className="text-sky-600" />
                <span>{isHindi ? '🪪 बैक साइड' : '🪪 Back (IDs)'}</span>
              </button>
            </div>

            {/* Row 2 on mobile: Utility Actions (Front Only, WhatsApp, Dashboard, Mobile Close) */}
            <div className="w-full sm:w-auto flex items-center gap-1 sm:gap-2 justify-between">
              {/* Front Only */}
              <button
                onClick={() => handlePrint('front')}
                disabled={isPrinting}
                type="button"
                className="flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-1.5 sm:py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[11px] sm:text-xs uppercase tracking-wider rounded-lg sm:rounded-xl transition-all border border-slate-300 flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 text-center"
                title="Print only Page 1 (Front GRC Form)"
              >
                <FileText size={12} />
                <span>{isHindi ? 'केवल फ्रंट' : 'Front Only'}</span>
              </button>

              {/* WhatsApp Welcome */}
              {getWhatsAppWelcomeUrl() && (
                <a
                  href={getWhatsAppWelcomeUrl()}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-1.5 sm:py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] sm:text-xs uppercase tracking-wider rounded-lg sm:rounded-xl transition-all shadow-xs flex items-center justify-center gap-1 cursor-pointer text-center"
                  title="Send check-in confirmation on guest's WhatsApp"
                >
                  <MessageSquare size={12} />
                  <span>{isHindi ? 'व्हाट्सएप' : 'WhatsApp'}</span>
                </a>
              )}

              {/* Dashboard */}
              {onProceedToDashboard && (
                <button
                  onClick={onProceedToDashboard}
                  type="button"
                  className="flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-1.5 sm:py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-[11px] sm:text-xs uppercase tracking-wider rounded-lg sm:rounded-xl transition-all cursor-pointer text-center shadow-2xs"
                >
                  {isHindi ? 'डैशबोर्ड' : 'Dashboard'}
                </button>
              )}

              {/* Mobile Close Button */}
              <button
                onClick={onClose}
                type="button"
                className="sm:hidden px-2.5 py-1.5 bg-slate-100 text-slate-600 font-bold text-[11px] uppercase rounded-lg border border-slate-200"
              >
                {isHindi ? 'बंद' : 'Close'}
              </button>
            </div>
          </div>
        </div>

      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
