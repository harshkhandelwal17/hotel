const crypto = require('crypto');
const dns = require('dns').promises;
const mongoose = require('mongoose');
const Hostel = require('../models/Hostel');
const Room = require('../models/Room');
const Stay = require('../models/Stay');
const Guest = require('../models/Guest');
const Reservation = require('../models/Reservation');
const HotelWebsite = require('../models/HotelWebsite');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { assertHostelAccess, getHostelFilter } = require('../utils/hostelAccess');
const { findRoomReservationConflict } = require('./reservationController');
const { sendWebPushToUsers } = require('../config/webPush');
const { emitHotelEvent } = require('../services/realtimeHub');
const { triggerAutoReservationVoucher } = require('../services/whatsappAutoMessenger');

const ACTIVE_RESERVATION_STATUSES = ['Confirmed', 'Tentative'];
const OPEN_STAY_STATUSES = ['Upcoming', 'Active', 'Checkout Due', 'Overdue'];
const ALLOWED_GROUP_TYPES = ['Corporate', 'Family', 'Tour', 'Event', 'Other'];

const HOSTEL_PUBLIC_FIELDS =
  'name logo description address city pincode contactNumber whatsappPhone email gstEnabled gstin taxInclusive gstRate hsnSacCode state stateCode checkInTime checkOutTime billTerms propertyType isActive websiteEnabled';

function slugifyText(input) {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function normalizeDomainHostname(rawInput) {
  if (!rawInput) return '';
  let clean = String(rawInput).trim().toLowerCase();
  clean = clean.replace(/^https?:\/\//i, '');
  clean = clean.split('/')[0].split('?')[0].split('#')[0];
  clean = clean.split(':')[0];
  clean = clean.replace(/\.+$/, '');
  return clean;
}

function isValidCustomDomain(hostname) {
  if (!hostname || hostname.length > 253) return false;
  if (/^(localhost|127\.0\.0\.1)$/i.test(hostname)) return false;
  if (/^([a-z0-9-]+\.)?nexisparkx\.com$/i.test(hostname)) return false;
  if (/\.vercel\.app$/i.test(hostname)) return false;
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(hostname);
}

function sanitizeHttpUrl(rawUrl, { httpsOnly = false } = {}) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  if (httpsOnly) return /^https:\/\//i.test(s) ? s : '';
  return /^https?:\/\//i.test(s) ? s : '';
}

function sanitizeCatalogForPublic(catalog = []) {
  return catalog.map(({ availableRooms, ...rest }) => rest);
}

function getDomainVariants(hostname) {
  if (!hostname) return [];
  const bare = hostname.startsWith('www.') ? hostname.slice(4) : hostname;
  return Array.from(new Set([hostname, bare, `www.${bare}`]));
}

function generateDomainToken() {
  return `nxhotel-verify-${crypto.randomBytes(8).toString('hex')}`;
}

function buildDomainInstructions(siteDoc) {
  const cnameTarget = (process.env.CUSTOM_DOMAIN_CNAME_TARGET || 'nxhotel.nexisparkx.com').trim().toLowerCase();
  const aRecordIp = (process.env.CUSTOM_DOMAIN_A_RECORD_IP || '').trim();
  const domain = siteDoc?.customDomain || '';
  const isApex = Boolean(domain) && domain.split('.').length === 2;
  const hostPrefix = domain && !isApex ? domain.split('.')[0] : 'www';

  return {
    cnameTarget,
    aRecordIp,
    isApex,
    hostPrefix,
    txtHost: '_nxhotel',
    txtValue: siteDoc?.domainVerificationToken || ''
  };
}

async function generateUniqueSlug(baseName, excludeWebsiteId = null) {
  let base = slugifyText(baseName) || 'hotel-stay';
  let candidate = base;
  let counter = 2;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const query = { slug: candidate };
    if (excludeWebsiteId) query._id = { $ne: excludeWebsiteId };
    const exists = await HotelWebsite.findOne(query).select('_id').lean();
    if (!exists) return candidate;
    candidate = `${base}-${counter}`;
    counter += 1;
  }
}

function buildDefaultRoomCategoriesFromRooms(rooms = []) {
  const byType = new Map();
  for (const r of rooms) {
    if (r.status !== 'Active') continue;
    const rt = r.roomType || 'Standard Double';
    if (!byType.has(rt)) {
      byType.set(rt, {
        roomType: rt,
        displayName: rt,
        categoryTag: rt.toUpperCase(),
        description: '',
        sizeSqFt: '',
        bedType: '',
        maxGuests: Math.max(1, Number(r.capacity) || 2),
        baseRateOverride: null,
        amenities: [],
        images: [],
        featured: true
      });
    }
  }
  return Array.from(byType.values());
}

async function ensureWebsiteForHostel(hostelDoc, userId = null) {
  let site = await HotelWebsite.findOne({ hostel: hostelDoc._id });
  if (site) return site;

  const rooms = await Room.find({ hostel: hostelDoc._id, status: 'Active' }).sort({ floor: 1, roomNumber: 1 }).lean();
  const slug = await generateUniqueSlug(hostelDoc.name);

  site = await HotelWebsite.create({
    hostel: hostelDoc._id,
    slug,
    isPublished: true,
    brand: {
      displayName: hostelDoc.name || '',
      tagline: hostelDoc.description || '',
      badgeText: [hostelDoc.city, (hostelDoc.propertyType || 'hotel').toUpperCase()].filter(Boolean).join(' • '),
      logoUrl: hostelDoc.logo || ''
    },
    hero: {
      headline: hostelDoc.name || '',
      subtitle: hostelDoc.description || '',
      ctaLabel: 'Check Availability'
    },
    about: {
      eyebrow: hostelDoc.city ? `${hostelDoc.city}` : '',
      title: hostelDoc.name ? `About ${hostelDoc.name}` : '',
      story: hostelDoc.description || ''
    },
    roomCategories: buildDefaultRoomCategoriesFromRooms(rooms),
    policies: {
      checkInTime: hostelDoc.checkInTime || '12:00 PM',
      checkOutTime: hostelDoc.checkOutTime || '11:00 AM',
      idRequirement: hostelDoc.billTerms || ''
    },
    contact: {
      phone: hostelDoc.contactNumber || '',
      whatsapp: hostelDoc.whatsappPhone || hostelDoc.contactNumber || '',
      email: hostelDoc.email || '',
      address: hostelDoc.address || '',
      city: hostelDoc.city || '',
      pincode: hostelDoc.pincode || '',
      directionsText: hostelDoc.address
        ? [hostelDoc.address, hostelDoc.city, hostelDoc.pincode].filter(Boolean).join(', ')
        : ''
    },
    seo: {
      metaTitle: `${hostelDoc.name || 'Hotel'} — Official Website & Direct Booking`,
      metaDescription: hostelDoc.description || ''
    },
    updatedBy: userId
  });
  return site;
}

function sanitizeSiteForPublic(siteDoc, hostelDoc) {
  const site = typeof siteDoc.toObject === 'function' ? siteDoc.toObject() : { ...siteDoc };
  const bs = site.bookingSettings ? { ...site.bookingSettings } : {};
  const hasSecret = Boolean(bs.razorpayKeySecret);
  delete bs.razorpayKeySecret;
  delete site.domainVerificationToken;
  delete site.domainCheckDetails;

  return {
    ...site,
    bookingSettings: {
      ...bs,
      razorpayReady: Boolean(bs.razorpayEnabled && bs.razorpayKeyId && hasSecret)
    },
    hostel: {
      _id: hostelDoc._id,
      name: hostelDoc.name,
      logo: hostelDoc.logo,
      description: hostelDoc.description || '',
      address: hostelDoc.address,
      city: hostelDoc.city,
      pincode: hostelDoc.pincode,
      contactNumber: hostelDoc.contactNumber,
      whatsappPhone: hostelDoc.whatsappPhone || '',
      email: hostelDoc.email,
      gstEnabled: Boolean(hostelDoc.gstEnabled),
      gstin: hostelDoc.gstin || '',
      taxInclusive: hostelDoc.taxInclusive !== undefined ? Boolean(hostelDoc.taxInclusive) : true,
      gstRate: hostelDoc.gstRate !== undefined && hostelDoc.gstRate !== null ? Number(hostelDoc.gstRate) : 12,
      hsnSacCode: hostelDoc.hsnSacCode || '996311',
      state: hostelDoc.state || '',
      stateCode: hostelDoc.stateCode || '',
      checkInTime: hostelDoc.checkInTime || '12:00 PM',
      checkOutTime: hostelDoc.checkOutTime || '11:00 AM',
      billTerms: hostelDoc.billTerms || '',
      propertyType: hostelDoc.propertyType || 'hotel'
    }
  };
}

function parseBookingWindow(checkInStr, checkOutStr, hostelDoc) {
  const inDate = checkInStr ? new Date(checkInStr) : new Date(Date.now() + 86400000);
  const outDate = checkOutStr ? new Date(checkOutStr) : new Date(inDate.getTime() + 86400000);
  if (isNaN(inDate.getTime()) || isNaN(outDate.getTime()) || outDate <= inDate) {
    const err = new Error('Check-out date must be after check-in date');
    err.statusCode = 400;
    throw err;
  }
  // Reject past check-in dates (allow generous 18h buffer across timezone boundaries)
  const earliestAllowed = new Date(Date.now() - 18 * 3600000);
  if (inDate < earliestAllowed) {
    const err = new Error('Check-in date cannot be in the past');
    err.statusCode = 400;
    throw err;
  }
  const diffMs = outDate.getTime() - inDate.getTime();
  const nights = Math.max(1, Math.ceil(diffMs / 86400000));
  if (nights > 60) {
    const err = new Error('Maximum 60 nights per online reservation. Please contact our desk for long stays.');
    err.statusCode = 400;
    throw err;
  }
  return { inDate, outDate, nights, checkInTime: hostelDoc?.checkInTime || '12:00 PM', checkOutTime: hostelDoc?.checkOutTime || '11:00 AM' };
}

async function computeRoomAvailabilityAndCatalog(hostelDoc, siteDoc, inDate, outDate) {
  const [rooms, overlappingRes, overlappingStays] = await Promise.all([
    Room.find({ hostel: hostelDoc._id, status: 'Active' }).sort({ floor: 1, roomNumber: 1 }).lean(),
    Reservation.find({
      hostel: hostelDoc._id,
      status: { $in: ACTIVE_RESERVATION_STATUSES },
      checkInDate: { $lt: outDate },
      checkOutDate: { $gt: inDate }
    }).select('room rooms').lean(),
    Stay.find({
      hostel: hostelDoc._id,
      status: { $in: OPEN_STAY_STATUSES },
      checkInDate: { $lt: outDate },
      expectedCheckOutDate: { $gt: inDate }
    }).select('room').lean()
  ]);

  const busyIds = new Set();
  overlappingStays.forEach((s) => {
    if (s.room) busyIds.add(s.room.toString());
  });
  overlappingRes.forEach((rv) => {
    if (rv.room) busyIds.add(rv.room.toString());
    if (Array.isArray(rv.rooms)) rv.rooms.forEach((id) => busyIds.add(id.toString()));
  });

  const showcaseMap = new Map();
  (siteDoc.roomCategories || []).forEach((cat) => {
    if (cat?.roomType) showcaseMap.set(cat.roomType, cat);
  });

  const grouped = new Map();
  for (const rm of rooms) {
    const rt = rm.roomType || 'Standard Double';
    if (!grouped.has(rt)) {
      const showcase = showcaseMap.get(rt) || {};
      grouped.set(rt, {
        roomType: rt,
        displayName: showcase.displayName || rt,
        categoryTag: showcase.categoryTag || rt.toUpperCase(),
        description: showcase.description || '',
        sizeSqFt: showcase.sizeSqFt || '',
        bedType: showcase.bedType || '',
        maxGuests: Number(showcase.maxGuests) || Number(rm.capacity) || 2,
        amenities: Array.isArray(showcase.amenities) ? showcase.amenities : [],
        images: Array.isArray(showcase.images) ? showcase.images : [],
        featured: showcase.featured !== false,
        baseRateOverride: showcase.baseRateOverride !== undefined && showcase.baseRateOverride !== null && Number(showcase.baseRateOverride) > 0
          ? Number(showcase.baseRateOverride)
          : null,
        totalRooms: 0,
        availableRooms: [],
        lowestPmsRate: Number(rm.price24h) || 0
      });
    }
    const entry = grouped.get(rt);
    entry.totalRooms += 1;
    if (Number(rm.price24h) > 0 && (entry.lowestPmsRate === 0 || Number(rm.price24h) < entry.lowestPmsRate)) {
      entry.lowestPmsRate = Number(rm.price24h);
    }
    if (!busyIds.has(rm._id.toString())) {
      entry.availableRooms.push({
        _id: rm._id,
        roomNumber: rm.roomNumber,
        floor: rm.floor,
        capacity: rm.capacity || 2,
        price24h: Number(rm.price24h) || 0
      });
    }
  }

  return Array.from(grouped.values()).map((cat) => {
    const nightlyRate = cat.baseRateOverride || cat.lowestPmsRate || 0;
    return {
      ...cat,
      nightlyRate,
      availableCount: cat.availableRooms.length
    };
  });
}

function calculatePublicQuote({ catalog, selections, nights, mealPlan, siteDoc, hostelDoc }) {
  const validSelections = Array.isArray(selections)
    ? selections.filter((s) => s && s.roomType && Number(s.qty) > 0)
    : [];

  if (validSelections.length === 0) {
    const err = new Error('Please select at least 1 room to proceed');
    err.statusCode = 400;
    throw err;
  }

  const bs = siteDoc.bookingSettings || {};
  const mealPlans = bs.mealPlans || {};
  const cleanMealPlan = ['EP', 'CP', 'MAP', 'AP'].includes(mealPlan) ? mealPlan : 'EP';
  const mealConfig = mealPlans[cleanMealPlan] || { enabled: true, ratePerRoomNight: 0 };
  if (mealConfig.enabled === false) {
    const err = new Error(`Meal plan ${cleanMealPlan} is not enabled for online booking`);
    err.statusCode = 400;
    throw err;
  }
  const mealRatePerRoomNight = Math.max(0, Number(mealConfig.ratePerRoomNight) || 0);

  const selectedRoomIds = [];
  const roomRates = [];
  const lineItems = [];
  let roomOnlySubtotal = 0;
  let totalRoomCount = 0;

  for (const sel of validSelections) {
    const qty = Math.floor(Number(sel.qty) || 0);
    if (qty <= 0) continue;
    const cat = catalog.find((c) => c.roomType === sel.roomType);
    if (!cat) {
      const err = new Error(`Room category "${sel.roomType}" was not found`);
      err.statusCode = 404;
      throw err;
    }
    if (cat.availableCount < qty) {
      const err = new Error(`Only ${cat.availableCount} room(s) available in ${cat.displayName} for the selected dates.`);
      err.statusCode = 409;
      throw err;
    }
    const perRoomRate = Number(cat.nightlyRate) || 0;
    if (perRoomRate <= 0) {
      const err = new Error(`Tariff is not configured for ${cat.displayName}. Please contact the hotel front desk.`);
      err.statusCode = 400;
      throw err;
    }

    const pickedRooms = cat.availableRooms.slice(0, qty);
    for (const rm of pickedRooms) {
      selectedRoomIds.push(rm._id.toString());
      roomRates.push({
        room: rm._id,
        roomNumber: rm.roomNumber,
        roomType: cat.roomType,
        ratePerNight: Math.round((perRoomRate + mealRatePerRoomNight) * 100) / 100
      });
    }

    const catRoomTotal = Math.round(perRoomRate * qty * nights * 100) / 100;
    roomOnlySubtotal += catRoomTotal;
    totalRoomCount += qty;
    lineItems.push({
      roomType: cat.roomType,
      displayName: cat.displayName,
      qty,
      nightlyRate: perRoomRate,
      lineTotal: catRoomTotal
    });
  }

  const mealTotal = Math.round(mealRatePerRoomNight * totalRoomCount * nights * 100) / 100;
  if (totalRoomCount <= 0) {
    const err = new Error('Please select at least 1 room to proceed');
    err.statusCode = 400;
    throw err;
  }
  if (totalRoomCount > 20) {
    const err = new Error('For bookings over 20 rooms, please contact our Reservations Desk directly.');
    err.statusCode = 400;
    throw err;
  }
  const roomSubtotal = Math.round((roomOnlySubtotal + mealTotal) * 100) / 100;
  const combinedRatePerNight = nights > 0 ? Math.round((roomSubtotal / nights) * 100) / 100 : roomSubtotal;

  const gstEnabled = Boolean(hostelDoc.gstEnabled);
  const gstRate = gstEnabled ? Math.max(0, Number(hostelDoc.gstRate) || 0) : 0;
  const gstType = !gstEnabled || gstRate <= 0 ? 'none' : (hostelDoc.taxInclusive ? 'inclusive' : 'exclusive');

  let taxableAmount = roomSubtotal;
  let taxAmount = 0;
  let totalAmount = roomSubtotal;

  if (gstType === 'exclusive') {
    taxableAmount = roomSubtotal;
    taxAmount = Math.round(roomSubtotal * (gstRate / 100) * 100) / 100;
    totalAmount = Math.round(taxableAmount + taxAmount);
  } else if (gstType === 'inclusive') {
    totalAmount = Math.round(roomSubtotal);
    taxableAmount = Math.round((totalAmount / (1 + gstRate / 100)) * 100) / 100;
    taxAmount = Math.round((totalAmount - taxableAmount) * 100) / 100;
  } else {
    totalAmount = Math.round(roomSubtotal);
  }

  const advancePercent = Math.min(100, Math.max(10, Number(bs.advancePercent) || 30));
  const advanceAmount = Math.max(1, Math.round((totalAmount * advancePercent) / 100));

  return {
    nights,
    totalRoomCount,
    selectedRoomIds,
    roomRates,
    lineItems,
    mealPlan: cleanMealPlan,
    mealRatePerRoomNight,
    mealTotal,
    roomOnlySubtotal,
    roomSubtotal,
    ratePerNight: combinedRatePerNight,
    gstType,
    gstRate,
    taxableAmount,
    taxAmount,
    totalAmount,
    advancePercent,
    advanceAmount
  };
}

async function notifyHotelStaffOnWebsiteBooking(hostelDoc, reservation, isPaidOnline) {
  setImmediate(async () => {
    try {
      const recipientIds = new Set();
      if (hostelDoc?.owner) recipientIds.add(hostelDoc.owner.toString());
      if (hostelDoc?.createdBy) recipientIds.add(hostelDoc.createdBy.toString());
      const staff = await User.find({ assignedHostel: hostelDoc._id, isActive: { $ne: false } }, '_id').lean();
      staff.forEach((s) => recipientIds.add(s._id.toString()));

      const ids = Array.from(recipientIds);
      if (ids.length === 0) return;

      const roomCount = Array.isArray(reservation.rooms) ? reservation.rooms.length : 1;
      const title = isPaidOnline
        ? `🌐 New Paid Website Booking #${reservation.reservationNumber}`
        : `🌐 New Website Reservation #${reservation.reservationNumber}`;
      const message = `${hostelDoc.name} • ${reservation.guestName} (${reservation.guestPhone}) booked ${roomCount} room(s) for ${reservation.nights}N • Total ₹${reservation.totalAmount.toLocaleString('en-IN')}${reservation.advancePaid > 0 ? ` • Paid Online: ₹${reservation.advancePaid.toLocaleString('en-IN')}` : ' • Pay at Hotel'}`;

      sendWebPushToUsers(ids, {
        title,
        body: message,
        icon: '/logo-192.png',
        badge: '/logo-192.png',
        tag: `web-res-${reservation._id}`,
        data: { url: '/reservations' }
      }).catch(() => {});

      const notifs = ids.map((recId) => ({
        recipient: recId,
        hostel: hostelDoc._id,
        type: 'checkin',
        title,
        message,
        metadata: {
          hotelName: hostelDoc.name || '',
          guestName: reservation.guestName || '',
          guestPhone: reservation.guestPhone || '',
          totalAmount: Number(reservation.totalAmount) || 0,
          paidAmount: Number(reservation.advancePaid) || 0
        }
      }));
      await Notification.insertMany(notifs, { ordered: false }).catch(() => {});
      emitHotelEvent({ hostelId: hostelDoc._id, type: 'reservation', notificationCreated: true });
    } catch (err) {
      console.warn('Website booking notification warning:', err.message);
    }
  });
}

async function createWebsiteReservationRecord({
  hostelDoc,
  siteDoc,
  inDate,
  outDate,
  quote,
  guestDetails,
  advancePaid,
  paymentMethod,
  paymentReference,
  onlinePayment,
  status
}) {
  const {
    guestName,
    guestPhone,
    guestEmail,
    guestCity,
    adults,
    children,
    expectedArrivalTime,
    companyName,
    gstin,
    specialRequests
  } = guestDetails;

  const cleanPhone = String(guestPhone || '').replace(/\D/g, '').slice(-10) || String(guestPhone || '').trim();
  if (!guestName || !cleanPhone || cleanPhone.length < 10) {
    const err = new Error('Valid guest full name and 10-digit mobile number are required');
    err.statusCode = 400;
    throw err;
  }
  if (guestEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(guestEmail).trim())) {
    const err = new Error('Please enter a valid email address');
    err.statusCode = 400;
    throw err;
  }
  const cleanGstin = String(gstin || '').trim().toUpperCase();
  if (cleanGstin && !/^[0-9A-Z]{15}$/.test(cleanGstin)) {
    const err = new Error('Company GSTIN must be 15 alphanumeric characters');
    err.statusCode = 400;
    throw err;
  }

  // Re-verify no conflicts on exact rooms
  const conflictRes = await findRoomReservationConflict(quote.selectedRoomIds, inDate, outDate);
  if (conflictRes) {
    const err = new Error('Selected room(s) were just booked by another guest. Please refresh availability.');
    err.statusCode = 409;
    throw err;
  }
  const conflictStay = await Stay.findOne({
    room: { $in: quote.selectedRoomIds },
    status: { $in: OPEN_STAY_STATUSES },
    checkInDate: { $lt: outDate },
    expectedCheckOutDate: { $gt: inDate }
  }).lean();
  if (conflictStay) {
    const err = new Error('Selected room(s) are currently occupied for overlapping dates.');
    err.statusCode = 409;
    throw err;
  }

  let existingGuest = await Guest.findOne({ hostel: hostelDoc._id, mobileNumber: cleanPhone }).select('_id').lean();
  if (!existingGuest) {
    existingGuest = await Guest.create({
      fullName: guestName.trim(),
      mobileNumber: cleanPhone,
      email: (guestEmail || '').trim(),
      address: (guestCity || '').trim(),
      companyName: (companyName || '').trim(),
      gstin: (gstin || '').trim().toUpperCase(),
      hostel: hostelDoc._id
    }).catch(() => null);
  }

  const istDate = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  const reservationNumber = `WEB-${istDate}-${rand}`;

  const cleanAdults = Math.max(1, Number(adults) || 2);
  const cleanChildren = Math.max(0, Number(children) || 0);
  const isGroup = quote.selectedRoomIds.length > 1;
  const cleanAdv = Math.max(0, Number(advancePaid) || 0);

  const reservation = await Reservation.create({
    hostel: hostelDoc._id,
    room: quote.selectedRoomIds[0],
    rooms: quote.selectedRoomIds,
    isGroupBooking: isGroup,
    groupName: isGroup ? `${(companyName || guestName).trim()}'s Web Group` : '',
    groupType: isGroup ? (companyName ? 'Corporate' : 'Family') : '',
    reservationNumber,
    guest: existingGuest ? existingGuest._id : null,
    guestName: guestName.trim(),
    guestPhone: cleanPhone,
    guestEmail: (guestEmail || '').trim(),
    guestCity: (guestCity || '').trim(),
    companyName: (companyName || '').trim(),
    gstin: (gstin || '').trim().toUpperCase(),
    checkInDate: inDate,
    checkOutDate: outDate,
    nights: quote.nights,
    adults: cleanAdults,
    children: cleanChildren,
    occupants: cleanAdults + cleanChildren,
    mealPlan: quote.mealPlan,
    bookingSource: 'Direct Website',
    externalBookingRef: onlinePayment?.paymentId || siteDoc.slug,
    expectedArrivalTime: (expectedArrivalTime || '').trim(),
    pricingMode: quote.totalRoomCount > 1 ? 'custom_per_room' : 'per_room',
    roomRates: quote.roomRates,
    ratePerNight: quote.ratePerNight,
    roomSubtotal: quote.roomSubtotal,
    extraCharges: 0,
    discount: 0,
    gstType: quote.gstType,
    gstRate: quote.gstRate,
    taxableAmount: quote.taxableAmount,
    taxAmount: quote.taxAmount,
    totalAmount: quote.totalAmount,
    advancePaid: cleanAdv,
    paymentMethod: paymentMethod || 'UPI',
    paymentReference: paymentReference || '',
    onlinePayment: onlinePayment || undefined,
    advanceHistory: cleanAdv > 0
      ? [{
          amount: cleanAdv,
          paymentMethod: paymentMethod || 'UPI',
          reference: paymentReference || '',
          note: 'Direct Website Razorpay Payment',
          paidAt: new Date()
        }]
      : [],
    status: status || (cleanAdv > 0 ? 'Confirmed' : 'Tentative'),
    specialRequests: (specialRequests || '').trim()
  });

  // Race guard
  const postConflict = await findRoomReservationConflict(quote.selectedRoomIds, inDate, outDate, reservation._id);
  if (postConflict) {
    await Reservation.deleteOne({ _id: reservation._id });
    const err = new Error('Room was just booked for overlapping dates. Please select another room.');
    err.statusCode = 409;
    throw err;
  }

  notifyHotelStaffOnWebsiteBooking(hostelDoc, reservation, cleanAdv > 0);

  const populated = await Reservation.findById(reservation._id)
    .populate('room', 'roomNumber roomType price24h')
    .populate('rooms', 'roomNumber roomType price24h')
    .populate('hostel', HOSTEL_PUBLIC_FIELDS)
    .lean();
  if (populated) {
    populated.balanceAmount = Math.max(0, (Number(populated.totalAmount) || 0) - (Number(populated.advancePaid) || 0));
    if (populated.onlinePayment) delete populated.onlinePayment.signature;
    triggerAutoReservationVoucher({
      hostelId: hostelDoc._id,
      reservation: populated
    });
  }
  return populated;
}

// ═══════════════════════════════════════════════════════════════════════
// ADMIN WEBSITE STUDIO ENDPOINTS (Authenticated)
// ═══════════════════════════════════════════════════════════════════════

// @desc    Get website config for a property (auto-initializes if not created yet)
// @route   GET /api/website/config
// @access  Private (Admin, Superadmin)
exports.getWebsiteConfig = async (req, res, next) => {
  try {
    const filter = await getHostelFilter(req.user, req.query.hostel);
    const hostelQuery = filter.hostel ? { _id: filter.hostel } : {};
    const hostelDoc = await Hostel.findOne(hostelQuery).sort({ createdAt: 1 });
    if (!hostelDoc) {
      return res.status(404).json({ success: false, message: 'No property found for your account' });
    }
    await assertHostelAccess(req.user, hostelDoc._id, false);
    if (!hostelDoc.websiteEnabled && req.user?.role !== 'superadmin') {
      return res.status(403).json({ success: false, message: 'Hotel Website module is not enabled for this property' });
    }

    const site = await ensureWebsiteForHostel(hostelDoc, req.user._id || req.user.id);
    const rooms = await Room.find({ hostel: hostelDoc._id, status: 'Active' }).sort({ floor: 1, roomNumber: 1 }).lean();

    // Auto-sync any new PMS room categories added after initial website setup
    const existingTypes = new Set((site.roomCategories || []).map((c) => c.roomType));
    const missingCategories = buildDefaultRoomCategoriesFromRooms(rooms).filter((c) => !existingTypes.has(c.roomType));
    let dirty = false;
    if (missingCategories.length > 0) {
      site.roomCategories = [...(site.roomCategories || []), ...missingCategories];
      dirty = true;
    }
    if (!site.domainVerificationToken) {
      site.domainVerificationToken = generateDomainToken();
      dirty = true;
    }
    if (dirty) {
      await site.save();
    }

    const withSecret = await HotelWebsite.findById(site._id).select('+bookingSettings.razorpayKeySecret').lean();

    const roomTypesSummary = [];
    const seenTypes = new Set();
    rooms.forEach((r) => {
      const rt = r.roomType || 'Standard Double';
      if (!seenTypes.has(rt)) {
        seenTypes.add(rt);
        const count = rooms.filter((x) => (x.roomType || 'Standard Double') === rt).length;
        const rates = rooms.filter((x) => (x.roomType || 'Standard Double') === rt).map((x) => Number(x.price24h) || 0).filter((n) => n > 0);
        roomTypesSummary.push({
          roomType: rt,
          roomCount: count,
          minPrice: rates.length > 0 ? Math.min(...rates) : 0,
          maxCapacity: Math.max(...rooms.filter((x) => (x.roomType || 'Standard Double') === rt).map((x) => Number(x.capacity) || 2))
        });
      }
    });

    const hasRazorpaySecret = Boolean(withSecret?.bookingSettings?.razorpayKeySecret);
    if (withSecret?.bookingSettings) {
      delete withSecret.bookingSettings.razorpayKeySecret;
    }

    res.status(200).json({
      success: true,
      data: {
        website: withSecret,
        hasRazorpaySecret,
        hostel: hostelDoc,
        pmsRoomTypes: roomTypesSummary,
        domainInstructions: buildDomainInstructions(withSecret)
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Check if a website slug is available
// @route   GET /api/website/check-slug
// @access  Private (Admin, Superadmin)
exports.checkSlugAvailability = async (req, res, next) => {
  try {
    const clean = slugifyText(req.query.slug);
    if (!clean || clean.length < 3) {
      return res.status(200).json({ success: true, available: false, cleanSlug: clean, message: 'Slug must be at least 3 characters' });
    }
    const q = { slug: clean };
    if (req.query.hostel && mongoose.Types.ObjectId.isValid(req.query.hostel)) {
      q.hostel = { $ne: req.query.hostel };
    }
    const existing = await HotelWebsite.findOne(q).select('_id').lean();
    res.status(200).json({
      success: true,
      available: !existing,
      cleanSlug: clean,
      message: existing ? 'This URL slug is already taken by another hotel' : 'URL slug is available'
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Update hotel website configuration
// @route   PUT /api/website/config
// @access  Private (Admin, Superadmin)
exports.updateWebsiteConfig = async (req, res, next) => {
  try {
    const hostelId = req.body.hostel || req.query.hostel;
    if (!hostelId || !mongoose.Types.ObjectId.isValid(hostelId)) {
      return res.status(400).json({ success: false, message: 'Valid property ID is required' });
    }
    await assertHostelAccess(req.user, hostelId, true);

    const hostelDoc = await Hostel.findById(hostelId);
    if (!hostelDoc) {
      return res.status(404).json({ success: false, message: 'Property not found' });
    }
    if (!hostelDoc.websiteEnabled && req.user?.role !== 'superadmin') {
      return res.status(403).json({ success: false, message: 'Hotel Website module is not enabled for this property' });
    }

    const existingSite = await ensureWebsiteForHostel(hostelDoc, req.user._id || req.user.id);
    const siteWithSecret = await HotelWebsite.findById(existingSite._id).select('+bookingSettings.razorpayKeySecret');

    if (req.body.slug !== undefined) {
      const nextSlug = slugifyText(req.body.slug);
      if (!nextSlug || nextSlug.length < 3) {
        return res.status(400).json({ success: false, message: 'Website URL slug must be at least 3 characters (letters, numbers, hyphens)' });
      }
      const clash = await HotelWebsite.findOne({ slug: nextSlug, _id: { $ne: siteWithSecret._id } }).select('_id').lean();
      if (clash) {
        return res.status(409).json({ success: false, message: `URL slug "${nextSlug}" is already in use` });
      }
      siteWithSecret.slug = nextSlug;
    }

    if (req.body.customDomain !== undefined) {
      const normalized = normalizeDomainHostname(req.body.customDomain);
      if (!normalized) {
        siteWithSecret.customDomain = '';
        siteWithSecret.domainStatus = 'none';
        siteWithSecret.domainLastCheckedAt = null;
        siteWithSecret.domainCheckDetails = {
          cnameMatched: false,
          aRecordMatched: false,
          txtMatched: false,
          resolvedCnames: [],
          resolvedIps: [],
          message: ''
        };
      } else {
        if (!isValidCustomDomain(normalized)) {
          return res.status(400).json({
            success: false,
            message: 'Please enter a valid domain name (e.g. www.yourhotel.com or book.yourhotel.com)'
          });
        }
        const variants = getDomainVariants(normalized);
        const domainClash = await HotelWebsite.findOne({
          customDomain: { $in: variants },
          _id: { $ne: siteWithSecret._id }
        }).select('_id').lean();
        if (domainClash) {
          return res.status(409).json({
            success: false,
            message: `Domain "${normalized}" is already connected to another hotel`
          });
        }
        if (siteWithSecret.customDomain !== normalized) {
          siteWithSecret.customDomain = normalized;
          siteWithSecret.domainStatus = 'pending';
          if (!siteWithSecret.domainVerificationToken) {
            siteWithSecret.domainVerificationToken = generateDomainToken();
          }
        }
      }
    }
    if (req.body.isPublished !== undefined) {
      siteWithSecret.isPublished = Boolean(req.body.isPublished);
    }

    const sections = ['theme', 'brand', 'hero', 'about', 'policies', 'contact', 'seo'];
    for (const sec of sections) {
      if (req.body[sec] && typeof req.body[sec] === 'object') {
        const merged = { ...(siteWithSecret[sec]?.toObject?.() || siteWithSecret[sec] || {}), ...req.body[sec] };
        if (sec === 'contact') {
          if (merged.mapEmbedUrl !== undefined) merged.mapEmbedUrl = sanitizeHttpUrl(merged.mapEmbedUrl, { httpsOnly: true });
          if (merged.instagramUrl !== undefined) merged.instagramUrl = sanitizeHttpUrl(merged.instagramUrl);
          if (merged.facebookUrl !== undefined) merged.facebookUrl = sanitizeHttpUrl(merged.facebookUrl);
        }
        siteWithSecret[sec] = merged;
      }
    }

    if (req.body.experiencesEyebrow !== undefined) siteWithSecret.experiencesEyebrow = String(req.body.experiencesEyebrow).trim();
    if (req.body.experiencesTitle !== undefined) siteWithSecret.experiencesTitle = String(req.body.experiencesTitle).trim();
    if (req.body.experiencesSubtitle !== undefined) siteWithSecret.experiencesSubtitle = String(req.body.experiencesSubtitle).trim();
    if (req.body.experiencesImageUrl !== undefined) siteWithSecret.experiencesImageUrl = String(req.body.experiencesImageUrl).trim();

    if (Array.isArray(req.body.roomCategories)) siteWithSecret.roomCategories = req.body.roomCategories;
    if (Array.isArray(req.body.amenities)) siteWithSecret.amenities = req.body.amenities;
    if (Array.isArray(req.body.gallery)) siteWithSecret.gallery = req.body.gallery;
    if (Array.isArray(req.body.testimonials)) siteWithSecret.testimonials = req.body.testimonials;

    if (req.body.bookingSettings && typeof req.body.bookingSettings === 'object') {
      const incomingBs = req.body.bookingSettings;
      const curBs = siteWithSecret.bookingSettings?.toObject?.() || siteWithSecret.bookingSettings || {};
      const nextBs = {
        ...curBs,
        ...incomingBs,
        mealPlans: {
          ...(curBs.mealPlans || {}),
          ...(incomingBs.mealPlans || {})
        }
      };
      // Preserve existing razorpayKeySecret if blank/masked in payload unless explicitly replaced or cleared
      if (incomingBs.clearRazorpaySecret) {
        nextBs.razorpayKeySecret = '';
      } else if (!incomingBs.razorpayKeySecret || String(incomingBs.razorpayKeySecret).trim() === '') {
        nextBs.razorpayKeySecret = curBs.razorpayKeySecret || '';
      } else {
        nextBs.razorpayKeySecret = String(incomingBs.razorpayKeySecret).trim();
      }
      delete nextBs.clearRazorpaySecret;
      siteWithSecret.bookingSettings = nextBs;
    }

    siteWithSecret.updatedBy = req.user._id || req.user.id;
    await siteWithSecret.save();

    const saved = await HotelWebsite.findById(siteWithSecret._id).select('+bookingSettings.razorpayKeySecret').lean();
    const hasRazorpaySecret = Boolean(saved?.bookingSettings?.razorpayKeySecret);
    if (saved?.bookingSettings) delete saved.bookingSettings.razorpayKeySecret;

    res.status(200).json({
      success: true,
      message: 'Website configuration saved successfully',
      data: {
        website: saved,
        hasRazorpaySecret,
        domainInstructions: buildDomainInstructions(saved)
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Verify DNS (CNAME / A / TXT) for hotel custom domain
// @route   POST /api/website/verify-domain
// @access  Private (Admin, Superadmin)
exports.verifyCustomDomain = async (req, res, next) => {
  try {
    const hostelId = req.body.hostel || req.query.hostel;
    if (!hostelId || !mongoose.Types.ObjectId.isValid(hostelId)) {
      return res.status(400).json({ success: false, message: 'Valid property ID is required' });
    }
    await assertHostelAccess(req.user, hostelId, true);

    const hostelDoc = await Hostel.findById(hostelId);
    if (!hostelDoc) {
      return res.status(404).json({ success: false, message: 'Property not found' });
    }
    if (!hostelDoc.websiteEnabled && req.user?.role !== 'superadmin') {
      return res.status(403).json({ success: false, message: 'Hotel Website module is not enabled for this property' });
    }

    const site = await ensureWebsiteForHostel(hostelDoc, req.user._id || req.user.id);
    if (req.body.customDomain !== undefined) {
      const normalized = normalizeDomainHostname(req.body.customDomain);
      if (!normalized || !isValidCustomDomain(normalized)) {
        return res.status(400).json({
          success: false,
          message: 'Please enter a valid custom domain before verifying (e.g. www.yourhotel.com)'
        });
      }
      const variants = getDomainVariants(normalized);
      const clash = await HotelWebsite.findOne({ customDomain: { $in: variants }, _id: { $ne: site._id } }).select('_id').lean();
      if (clash) {
        return res.status(409).json({ success: false, message: `Domain "${normalized}" is already connected to another hotel` });
      }
      site.customDomain = normalized;
    }

    if (!site.customDomain) {
      return res.status(400).json({ success: false, message: 'No custom domain configured yet' });
    }

    if (!site.domainVerificationToken) {
      site.domainVerificationToken = generateDomainToken();
    }

    const instructions = buildDomainInstructions(site);
    const domain = site.customDomain;

    const timeoutWrap = (promise, fallback = []) =>
      Promise.race([
        promise.catch(() => fallback),
        new Promise((resolve) => setTimeout(() => resolve(fallback), 5000))
      ]);

    const [cnames, ipv4s, targetIps, subTxt, rootTxt] = await Promise.all([
      timeoutWrap(dns.resolveCname(domain), []),
      timeoutWrap(dns.resolve4(domain), []),
      instructions.aRecordIp
        ? Promise.resolve([instructions.aRecordIp])
        : timeoutWrap(dns.resolve4(instructions.cnameTarget), []),
      timeoutWrap(dns.resolveTxt(`_nxhotel.${domain}`), []),
      timeoutWrap(dns.resolveTxt(domain), [])
    ]);

    const resolvedCnames = (cnames || []).map((c) => String(c).toLowerCase().replace(/\.+$/, ''));
    const resolvedIps = (ipv4s || []).map((ip) => String(ip).trim());
    const expectedTargetIps = (targetIps || []).map((ip) => String(ip).trim());

    const cnameMatched = resolvedCnames.some(
      (c) => c === instructions.cnameTarget || c.endsWith(`.${instructions.cnameTarget}`)
    );
    const aRecordMatched =
      expectedTargetIps.length > 0 && resolvedIps.some((ip) => expectedTargetIps.includes(ip));

    const allTxtStrings = [...(subTxt || []), ...(rootTxt || [])].flat().map((s) => String(s));
    const txtMatched = allTxtStrings.some((val) => val.includes(site.domainVerificationToken));

    let nextStatus = 'pending';
    let message = '';
    if (cnameMatched || aRecordMatched) {
      nextStatus = 'verified';
      message = cnameMatched
        ? `Verified & Live! CNAME resolves to ${resolvedCnames[0]}.`
        : `Verified & Live! A record points to NXHotel IP (${resolvedIps[0]}).`;
    } else if (txtMatched) {
      nextStatus = 'verified';
      message = `Domain ownership verified via TXT! Make sure CNAME/A record points to ${instructions.cnameTarget} so visitors load your hotel website.`;
    } else {
      nextStatus = 'pending';
      message = `DNS not yet pointing to ${instructions.cnameTarget}. Add the CNAME or TXT record below and check again in 2–5 minutes.`;
    }

    site.domainStatus = nextStatus;
    site.domainLastCheckedAt = new Date();
    site.domainCheckDetails = {
      cnameMatched,
      aRecordMatched,
      txtMatched,
      resolvedCnames,
      resolvedIps,
      message
    };
    await site.save();

    const updated = await HotelWebsite.findById(site._id).lean();
    res.status(200).json({
      success: true,
      data: {
        website: updated,
        domainInstructions: buildDomainInstructions(updated),
        verification: site.domainCheckDetails
      }
    });
  } catch (err) {
    next(err);
  }
};

// ═══════════════════════════════════════════════════════════════════════
// PUBLIC WHITE-LABEL HOTEL WEBSITE & RAZORPAY BOOKING ENGINE ENDPOINTS
// ═══════════════════════════════════════════════════════════════════════

async function loadPublishedSiteBySlug(slug) {
  const cleanSlug = slugifyText(slug);
  const site = await HotelWebsite.findOne({ slug: cleanSlug })
    .select('+bookingSettings.razorpayKeySecret')
    .lean();
  if (!site || !site.isPublished) {
    const err = new Error('Hotel website not found or currently unpublished');
    err.statusCode = 404;
    throw err;
  }
  const hostel = await Hostel.findById(site.hostel).select(HOSTEL_PUBLIC_FIELDS + ' owner createdBy').lean();
  if (!hostel || !hostel.isActive || !hostel.websiteEnabled) {
    const err = new Error('This hotel website is currently unavailable');
    err.statusCode = 404;
    throw err;
  }
  return { site, hostel };
}

// @desc    Get public website payload + room categories
// @route   GET /api/public/site/:slug
// @access  Public
exports.getPublicSite = async (req, res, next) => {
  try {
    const { site, hostel } = await loadPublishedSiteBySlug(req.params.slug);
    const inDate = new Date(Date.now() + 86400000);
    const outDate = new Date(inDate.getTime() + 86400000);
    const catalog = await computeRoomAvailabilityAndCatalog(hostel, site, inDate, outDate);

    res.status(200).json({
      success: true,
      data: {
        site: sanitizeSiteForPublic(site, hostel),
        roomCatalog: sanitizeCatalogForPublic(catalog)
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Resolve published hotel website by incoming custom domain hostname
// @route   GET /api/public/site/resolve/by-host
// @access  Public
exports.getPublicSiteByHost = async (req, res, next) => {
  try {
    const rawHost = req.query.host || req.headers['x-forwarded-host'] || req.headers.host;
    const normalized = normalizeDomainHostname(rawHost);
    if (!normalized) {
      return res.status(400).json({ success: false, message: 'Host parameter is required' });
    }

    const variants = getDomainVariants(normalized);
    const site = await HotelWebsite.findOne({ customDomain: { $in: variants } })
      .select('+bookingSettings.razorpayKeySecret')
      .lean();

    if (!site || !site.isPublished) {
      return res.status(404).json({ success: false, message: 'No published hotel website matches this domain' });
    }

    const hostel = await Hostel.findById(site.hostel).select(HOSTEL_PUBLIC_FIELDS + ' owner createdBy').lean();
    if (!hostel || !hostel.isActive || !hostel.websiteEnabled) {
      return res.status(404).json({ success: false, message: 'This hotel website is currently unavailable' });
    }

    const inDate = new Date(Date.now() + 86400000);
    const outDate = new Date(inDate.getTime() + 86400000);
    const catalog = await computeRoomAvailabilityAndCatalog(hostel, site, inDate, outDate);

    res.status(200).json({
      success: true,
      data: {
        slug: site.slug,
        site: sanitizeSiteForPublic(site, hostel),
        roomCatalog: sanitizeCatalogForPublic(catalog)
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Check live room availability & price quote for selected dates
// @route   GET /api/public/site/:slug/availability
// @access  Public
exports.getPublicAvailability = async (req, res, next) => {
  try {
    const { site, hostel } = await loadPublishedSiteBySlug(req.params.slug);
    const { inDate, outDate, nights } = parseBookingWindow(req.query.checkInDate, req.query.checkOutDate, hostel);
    const catalog = await computeRoomAvailabilityAndCatalog(hostel, site, inDate, outDate);

    res.status(200).json({
      success: true,
      data: {
        checkInDate: inDate,
        checkOutDate: outDate,
        nights,
        roomCatalog: sanitizeCatalogForPublic(catalog)
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Create Razorpay Order for Direct Website Booking
// @route   POST /api/public/site/:slug/razorpay/create-order
// @access  Public
exports.createRazorpayOrderForSite = async (req, res, next) => {
  try {
    const { site, hostel } = await loadPublishedSiteBySlug(req.params.slug);
    const bs = site.bookingSettings || {};
    if (!bs.allowOnlineBooking) {
      return res.status(400).json({ success: false, message: 'Online bookings are currently disabled by this hotel' });
    }
    if (!bs.razorpayEnabled || !bs.razorpayKeyId || !bs.razorpayKeySecret) {
      return res.status(400).json({ success: false, message: 'Razorpay online payment is not configured for this hotel yet' });
    }

    const { checkInDate, checkOutDate, mealPlan, roomSelections, payOption = 'advance', guestName, guestPhone } = req.body;
    const { inDate, outDate, nights } = parseBookingWindow(checkInDate, checkOutDate, hostel);
    const catalog = await computeRoomAvailabilityAndCatalog(hostel, site, inDate, outDate);
    const quote = calculatePublicQuote({
      catalog,
      selections: roomSelections,
      nights,
      mealPlan,
      siteDoc: site,
      hostelDoc: hostel
    });

    const isFull = payOption === 'full' && bs.allowFullPayment !== false;
    const payableAmount = isFull ? quote.totalAmount : quote.advanceAmount;
    const amountPaise = Math.max(100, Math.round(payableAmount * 100));

    const authHeader = Buffer.from(`${bs.razorpayKeyId}:${bs.razorpayKeySecret}`).toString('base64');
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: `web_${site.slug.slice(0, 14)}_${Date.now().toString(36)}`,
        notes: {
          hotel: hostel.name,
          slug: site.slug,
          guestName: String(guestName || '').slice(0, 80),
          guestPhone: String(guestPhone || '').slice(0, 20),
          payOption: isFull ? 'full' : 'advance'
        }
      }),
      signal: AbortSignal.timeout(12000)
    });

    const orderJson = await rzpRes.json().catch(() => ({}));
    if (!rzpRes.ok || !orderJson.id) {
      const msg = orderJson?.error?.description || 'Failed to initiate Razorpay payment order';
      return res.status(502).json({ success: false, message: msg });
    }

    res.status(200).json({
      success: true,
      data: {
        orderId: orderJson.id,
        amountPaise: orderJson.amount,
        currency: orderJson.currency || 'INR',
        payableAmount,
        keyId: bs.razorpayKeyId,
        quote
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Verify Razorpay Signature & Confirm Direct Website Reservation
// @route   POST /api/public/site/:slug/razorpay/verify-and-book
// @access  Public
exports.verifyRazorpayAndBook = async (req, res, next) => {
  try {
    const { site, hostel } = await loadPublishedSiteBySlug(req.params.slug);
    const bs = site.bookingSettings || {};
    if (!bs.razorpayEnabled || !bs.razorpayKeyId || !bs.razorpayKeySecret) {
      return res.status(400).json({ success: false, message: 'Razorpay is not configured for this hotel' });
    }

    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      checkInDate,
      checkOutDate,
      mealPlan,
      roomSelections,
      payOption = 'advance',
      guestDetails = {}
    } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ success: false, message: 'Missing Razorpay payment verification parameters' });
    }

    // Idempotency check if payment/order was already processed
    const existingRes = await Reservation.findOne({
      hostel: hostel._id,
      $or: [
        { 'onlinePayment.paymentId': razorpay_payment_id },
        { 'onlinePayment.orderId': razorpay_order_id }
      ]
    })
      .populate('room', 'roomNumber roomType price24h')
      .populate('rooms', 'roomNumber roomType price24h')
      .populate('hostel', HOSTEL_PUBLIC_FIELDS)
      .lean();
    if (existingRes) {
      if (existingRes.onlinePayment) delete existingRes.onlinePayment.signature;
      existingRes.balanceAmount = Math.max(0, (Number(existingRes.totalAmount) || 0) - (Number(existingRes.advancePaid) || 0));
      return res.status(200).json({ success: true, data: existingRes });
    }

    // Verify HMAC-SHA256 signature
    const expectedSig = crypto
      .createHmac('sha256', bs.razorpayKeySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    const sigBuf = Buffer.from(String(razorpay_signature), 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return res.status(400).json({ success: false, message: 'Invalid payment signature verification' });
    }

    const { inDate, outDate, nights } = parseBookingWindow(checkInDate, checkOutDate, hostel);
    const catalog = await computeRoomAvailabilityAndCatalog(hostel, site, inDate, outDate);
    const quote = calculatePublicQuote({
      catalog,
      selections: roomSelections,
      nights,
      mealPlan,
      siteDoc: site,
      hostelDoc: hostel
    });

    const isFull = payOption === 'full' && bs.allowFullPayment !== false;
    const expectedPayable = isFull ? quote.totalAmount : quote.advanceAmount;
    const expectedPaise = Math.max(100, Math.round(expectedPayable * 100));

    // Verify exact order, currency, captured/authorized status & paid amount with Razorpay API
    let resolvedPayMethod = 'UPI';
    const authHeader = Buffer.from(`${bs.razorpayKeyId}:${bs.razorpayKeySecret}`).toString('base64');
    const pRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`, {
      headers: { Authorization: `Basic ${authHeader}` },
      signal: AbortSignal.timeout(8000)
    });
    if (!pRes.ok) {
      return res.status(502).json({ success: false, message: 'Unable to verify payment status with Razorpay. Please retry or contact hotel desk.' });
    }
    const pData = await pRes.json();
    if (pData.order_id && pData.order_id !== razorpay_order_id) {
      return res.status(400).json({ success: false, message: 'Payment order mismatch' });
    }
    if (pData.currency && String(pData.currency).toUpperCase() !== 'INR') {
      return res.status(400).json({ success: false, message: 'Invalid payment currency' });
    }
    if (!['captured', 'authorized'].includes(String(pData.status || '').toLowerCase())) {
      return res.status(400).json({ success: false, message: `Payment is ${pData.status || 'incomplete'}, not captured` });
    }
    if (Math.abs(Number(pData.amount) - expectedPaise) > 100) {
      return res.status(400).json({
        success: false,
        message: 'Paid amount does not match booking quote. Please contact hotel desk with your Payment ID.'
      });
    }
    if (pData.method === 'card') resolvedPayMethod = 'Card';
    else if (pData.method === 'netbanking') resolvedPayMethod = 'Bank Transfer';
    else resolvedPayMethod = 'UPI';

    const reservation = await createWebsiteReservationRecord({
      hostelDoc: hostel,
      siteDoc: site,
      inDate,
      outDate,
      quote,
      guestDetails,
      advancePaid: expectedPayable,
      paymentMethod: resolvedPayMethod,
      paymentReference: razorpay_payment_id,
      onlinePayment: {
        provider: 'razorpay',
        orderId: razorpay_order_id,
        paymentId: razorpay_payment_id,
        signature: razorpay_signature,
        amountPaidOnline: expectedPayable,
        paymentStatus: 'Paid'
      },
      status: 'Confirmed'
    });

    res.status(201).json({ success: true, data: reservation });
  } catch (err) {
    next(err);
  }
};

// @desc    Create Pay-at-Hotel / Direct Hold Website Reservation
// @route   POST /api/public/site/:slug/book-pay-at-hotel
// @access  Public
exports.bookPayAtHotel = async (req, res, next) => {
  try {
    const { site, hostel } = await loadPublishedSiteBySlug(req.params.slug);
    const bs = site.bookingSettings || {};
    if (!bs.allowOnlineBooking || !bs.allowPayAtHotel) {
      return res.status(400).json({ success: false, message: 'Pay at Hotel booking is not enabled for this property' });
    }

    const { checkInDate, checkOutDate, mealPlan, roomSelections, guestDetails = {} } = req.body;
    const { inDate, outDate, nights } = parseBookingWindow(checkInDate, checkOutDate, hostel);
    const catalog = await computeRoomAvailabilityAndCatalog(hostel, site, inDate, outDate);
    const quote = calculatePublicQuote({
      catalog,
      selections: roomSelections,
      nights,
      mealPlan,
      siteDoc: site,
      hostelDoc: hostel
    });

    const reservation = await createWebsiteReservationRecord({
      hostelDoc: hostel,
      siteDoc: site,
      inDate,
      outDate,
      quote,
      guestDetails,
      advancePaid: 0,
      paymentMethod: 'Other',
      paymentReference: 'Pay at Hotel',
      onlinePayment: {
        provider: 'pay_at_hotel',
        amountPaidOnline: 0,
        paymentStatus: 'pending'
      },
      status: 'Tentative'
    });

    res.status(201).json({ success: true, data: reservation });
  } catch (err) {
    next(err);
  }
};

// @desc    Public booking confirmation / voucher lookup
// @route   GET /api/public/site/:slug/booking/:reservationNumber
// @access  Public
exports.getPublicBookingVoucher = async (req, res, next) => {
  try {
    const { site, hostel } = await loadPublishedSiteBySlug(req.params.slug);
    const resNum = String(req.params.reservationNumber || '').trim().toUpperCase();
    const phone = String(req.query.phone || '').replace(/\D/g, '').slice(-10);

    const reservation = await Reservation.findOne({
      hostel: hostel._id,
      reservationNumber: resNum
    })
      .populate('room', 'roomNumber roomType price24h')
      .populate('rooms', 'roomNumber roomType price24h')
      .populate('hostel', HOSTEL_PUBLIC_FIELDS)
      .lean();

    if (!reservation) {
      return res.status(404).json({ success: false, message: 'Booking reference not found' });
    }
    reservation.balanceAmount = Math.max(0, (Number(reservation.totalAmount) || 0) - (Number(reservation.advancePaid) || 0));

    // Require matching 10-digit registered mobile number to protect guest PII
    const resPhone = String(reservation.guestPhone || '').replace(/\D/g, '').slice(-10);
    if (!phone || phone.length < 10 || (resPhone && phone !== resPhone)) {
      return res.status(403).json({
        success: false,
        message: 'Please enter the registered 10-digit mobile number to view this booking voucher.'
      });
    }
    if (reservation.onlinePayment) delete reservation.onlinePayment.signature;

    res.status(200).json({
      success: true,
      data: {
        reservation,
        site: sanitizeSiteForPublic(site, hostel)
      }
    });
  } catch (err) {
    next(err);
  }
};

function escMeta(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveSiteCanonicalBase(req, site) {
  const incomingHost = normalizeDomainHostname(req.query.host || req.headers['x-forwarded-host'] || req.headers.host);
  if (site?.customDomain && incomingHost && getDomainVariants(site.customDomain).includes(incomingHost)) {
    return { baseUrl: `https://${site.customDomain}`, pathPrefix: '' };
  }
  if (site?.customDomain && site?.domainStatus === 'verified') {
    return { baseUrl: `https://${site.customDomain}`, pathPrefix: '' };
  }
  const platformBase = (process.env.FRONTEND_URL || 'https://nxhotel.nexisparkx.com').replace(/\/+$/, '');
  return { baseUrl: platformBase, pathPrefix: `/site/${site.slug}` };
}

function buildSitemapXmlString({ baseUrl, pathPrefix, updatedAt }) {
  const lastmod = (updatedAt ? new Date(updatedAt) : new Date()).toISOString().split('T')[0];
  const pages = [
    { path: '', freq: 'weekly', priority: '1.0' },
    { path: '/rooms', freq: 'daily', priority: '0.9' },
    { path: '/amenities', freq: 'monthly', priority: '0.8' },
    { path: '/gallery', freq: 'monthly', priority: '0.7' },
    { path: '/about', freq: 'monthly', priority: '0.8' }
  ];
  const urls = pages
    .map((p) => {
      const loc = `${baseUrl}${pathPrefix}${p.path}` || baseUrl;
      return `  <url>\n    <loc>${escMeta(loc)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${p.freq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;
}

// @desc    Generate dynamic sitemap.xml for a hotel website (slug or incoming host)
// @route   GET /api/public/site/:slug/sitemap.xml | GET /sitemap.xml
// @access  Public
exports.getPublicSitemapXml = async (req, res, next) => {
  try {
    let site;
    if (req.params.slug) {
      const loaded = await loadPublishedSiteBySlug(req.params.slug);
      site = loaded.site;
    } else {
      const rawHost = req.query.host || req.headers['x-forwarded-host'] || req.headers.host;
      const cleanHost = normalizeDomainHostname(rawHost);
      const variants = getDomainVariants(cleanHost);
      site = await HotelWebsite.findOne({ customDomain: { $in: variants }, isPublished: true }).lean();
      if (!site) {
        const enabledHostelIds = await Hostel.find({ isActive: true, websiteEnabled: true }).distinct('_id');
        const allSites = await HotelWebsite.find({
          hostel: { $in: enabledHostelIds },
          isPublished: true,
          'seo.noIndex': { $ne: true }
        })
          .select('slug customDomain domainStatus updatedAt')
          .lean();
        const platformBase = (process.env.FRONTEND_URL || 'https://nxhotel.nexisparkx.com').replace(/\/+$/, '');
        const lastmod = new Date().toISOString().split('T')[0];
        const urlEntries = allSites.map((s) => {
          const loc = s.customDomain && s.domainStatus === 'verified'
            ? `https://${s.customDomain}`
            : `${platformBase}/site/${s.slug}`;
          const lm = (s.updatedAt ? new Date(s.updatedAt) : new Date()).toISOString().split('T')[0];
          return `  <url>\n    <loc>${escMeta(loc)}</loc>\n    <lastmod>${lm}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.9</priority>\n  </url>`;
        }).join('\n');
        res.set('Content-Type', 'application/xml; charset=utf-8');
        return res.status(200).send(
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries}\n</urlset>`
        );
      }
    }

    if (site?.seo?.noIndex) {
      res.set('Content-Type', 'application/xml; charset=utf-8');
      return res.status(200).send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>');
    }

    const { baseUrl, pathPrefix } = resolveSiteCanonicalBase(req, site);
    const xml = buildSitemapXmlString({ baseUrl, pathPrefix, updatedAt: site.updatedAt });
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.status(200).send(xml);
  } catch (err) {
    next(err);
  }
};

// @desc    Generate dynamic robots.txt for hotel website
// @route   GET /api/public/site/:slug/robots.txt | GET /robots.txt
// @access  Public
exports.getPublicRobotsTxt = async (req, res, next) => {
  try {
    let site = null;
    if (req.params.slug) {
      const loaded = await loadPublishedSiteBySlug(req.params.slug);
      site = loaded.site;
    } else {
      const rawHost = req.query.host || req.headers['x-forwarded-host'] || req.headers.host;
      const cleanHost = normalizeDomainHostname(rawHost);
      site = await HotelWebsite.findOne({ customDomain: { $in: getDomainVariants(cleanHost) }, isPublished: true }).lean();
    }

    res.set('Content-Type', 'text/plain; charset=utf-8');
    if (site?.seo?.noIndex) {
      return res.status(200).send('User-agent: *\nDisallow: /\n');
    }

    const { baseUrl, pathPrefix } = site
      ? resolveSiteCanonicalBase(req, site)
      : { baseUrl: (process.env.FRONTEND_URL || 'https://nxhotel.nexisparkx.com').replace(/\/+$/, ''), pathPrefix: '' };
    const disallowPrefix = pathPrefix || '';
    const sitemapUrl = site && req.params.slug
      ? `${baseUrl}/api/public/site/${site.slug}/sitemap.xml`
      : `${baseUrl}/sitemap.xml`;

    res.status(200).send(
      `User-agent: *\nAllow: ${pathPrefix || '/'}\nDisallow: ${disallowPrefix}/book\nDisallow: ${disallowPrefix}/booking/\nDisallow: /admin/\nDisallow: /login\nSitemap: ${sitemapUrl}\n`
    );
  } catch (err) {
    next(err);
  }
};

// @desc    Render SEO/OpenGraph HTML shell for search & social crawlers (WhatsApp / Google / Facebook)
// @route   GET /api/public/site/:slug/seo-html | GET /api/public/site/resolve/seo-html
// @access  Public
exports.getPublicSeoCrawlerHtml = async (req, res, next) => {
  try {
    let loaded;
    if (req.params.slug) {
      loaded = await loadPublishedSiteBySlug(req.params.slug);
    } else {
      const cleanHost = normalizeDomainHostname(req.query.host || req.headers['x-forwarded-host'] || req.headers.host);
      const siteDoc = await HotelWebsite.findOne({ customDomain: { $in: getDomainVariants(cleanHost) }, isPublished: true }).lean();
      if (!siteDoc) return res.status(404).send('Not Found');
      const hostelDoc = await Hostel.findById(siteDoc.hostel).select(HOSTEL_PUBLIC_FIELDS).lean();
      if (!hostelDoc || !hostelDoc.isActive || !hostelDoc.websiteEnabled) return res.status(404).send('Unavailable');
      loaded = { site: siteDoc, hostel: hostelDoc };
    }

    const { site, hostel } = loaded;
    const hotelName = site.brand?.displayName || hostel.name || 'Hotel';
    const city = site.contact?.city || hostel.city || '';
    const title = site.seo?.metaTitle || `${hotelName}${city ? ` — ${city}` : ''} | Official Direct Website`;
    const description = site.seo?.metaDescription || site.hero?.subtitle || hostel.description || `Book rooms directly at ${hotelName}${city ? ` in ${city}` : ''}.`;
    const keywords = site.seo?.keywords || '';
    const ogImg = site.seo?.ogImageUrl || site.hero?.heroImageUrl || site.brand?.logoUrl || hostel.logo || '';
    const { baseUrl, pathPrefix } = resolveSiteCanonicalBase(req, site);
    const subPath = String(req.query.path || '').replace(/^\/+/, '');
    const canonical = `${baseUrl}${pathPrefix}${subPath ? `/${subPath}` : ''}`;

    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Hotel',
      name: hotelName,
      description,
      url: canonical,
      ...(ogImg ? { image: ogImg } : {}),
      ...(site.contact?.phone || hostel.contactNumber ? { telephone: site.contact?.phone || hostel.contactNumber } : {}),
      ...(site.contact?.email || hostel.email ? { email: site.contact?.email || hostel.email } : {}),
      address: {
        '@type': 'PostalAddress',
        streetAddress: site.contact?.address || hostel.address || '',
        addressLocality: city,
        postalCode: site.contact?.pincode || hostel.pincode || '',
        addressCountry: 'IN'
      },
      checkinTime: site.policies?.checkInTime || hostel.checkInTime || '12:00 PM',
      checkoutTime: site.policies?.checkOutTime || hostel.checkOutTime || '11:00 AM'
    };

    res.set('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escMeta(title)}</title>
  <meta name="description" content="${escMeta(description)}" />
  ${keywords ? `<meta name="keywords" content="${escMeta(keywords)}" />` : ''}
  <meta name="robots" content="${site.seo?.noIndex ? 'noindex, nofollow' : 'index, follow'}" />
  <link rel="canonical" href="${escMeta(canonical)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${escMeta(hotelName)}" />
  <meta property="og:title" content="${escMeta(title)}" />
  <meta property="og:description" content="${escMeta(description)}" />
  <meta property="og:url" content="${escMeta(canonical)}" />
  ${ogImg ? `<meta property="og:image" content="${escMeta(ogImg)}" />` : ''}
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escMeta(title)}" />
  <meta name="twitter:description" content="${escMeta(description)}" />
  ${ogImg ? `<meta name="twitter:image" content="${escMeta(ogImg)}" />` : ''}
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>
<body>
  <h1>${escMeta(hotelName)}</h1>
  <p>${escMeta(description)}</p>
  <a href="${escMeta(canonical)}">Visit Official Website</a>
</body>
</html>`);
  } catch (err) {
    next(err);
  }
};

exports.calculatePublicQuote = calculatePublicQuote;
exports.slugifyText = slugifyText;
exports.normalizeDomainHostname = normalizeDomainHostname;
exports.isValidCustomDomain = isValidCustomDomain;
exports.getDomainVariants = getDomainVariants;
exports.buildSitemapXmlString = buildSitemapXmlString;
