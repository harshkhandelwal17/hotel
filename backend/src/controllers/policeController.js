const Hostel = require('../models/Hostel');
const Stay = require('../models/Stay');
const Guest = require('../models/Guest');
const User = require('../models/User');
const PoliceWatchlist = require('../models/PoliceWatchlist');
const PoliceStation = require('../models/PoliceStation');

const ACTIVE_OCCUPANCY_STATUSES = ['Active', 'Checkout Due', 'Overdue'];
const ARRIVED_STAY_STATUSES = ['Active', 'Checkout Due', 'Overdue', 'Checked Out'];

const SAFE_HOSTEL_SELECT = 'name address city pincode contactNumber email policeStation policeZone policeDistrict isActive propertyType';
const SAFE_GUEST_SELECT = [
  'fullName mobileNumber idProofType idProofNumber idProofImage idProofImageBack',
  'email gender dateOfBirth address isAadhaarVerified aadhaarQrType aadhaarQrVerifiedAt',
  'emergencyContactName emergencyContactNumber companyName',
  'isForeignGuest nationality passportNumber passportCountry passportIssueDate passportPlaceOfIssue passportExpiry',
  'visaNumber visaType visaIssueDate visaPlaceOfIssue visaExpiry',
  'employedInIndia indiaArrivalDate arrivedFrom nextDestination purposeOfVisit cFormNumber cFormStatus'
].join(' ');
const SAFE_STAY_SELECT = [
  'guest hostel room bed occupants coGuests checkInDate expectedCheckOutDate actualCheckOutDate',
  'status durationOption bookingSource bookingNumber groupId groupName groupType policeInspection createdAt'
].join(' ');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function exactInsensitiveRegex(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return null;
  return new RegExp(`^${escapeRegex(trimmed)}$`, 'i');
}

function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

function normalizeIdNumber(value) {
  return String(value || '').replace(/[\s-]/g, '').toUpperCase();
}

function resolveDateRange({ datePreset = 'today', startIso, endIso }) {
  if (datePreset === 'all') {
    return { start: null, end: null };
  }

  if (startIso && endIso) {
    const parsedStart = new Date(startIso);
    const parsedEnd = new Date(endIso);
    if (!Number.isNaN(parsedStart.getTime()) && !Number.isNaN(parsedEnd.getTime())) {
      return { start: parsedStart, end: parsedEnd };
    }
  }

  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  switch (datePreset) {
    case 'yesterday': {
      const s = new Date(startOfToday);
      s.setDate(s.getDate() - 1);
      const e = new Date(endOfToday);
      e.setDate(e.getDate() - 1);
      return { start: s, end: e };
    }
    case 'last24h': {
      return { start: new Date(now.getTime() - 24 * 60 * 60 * 1000), end: now };
    }
    case 'last7days': {
      const s = new Date(startOfToday);
      s.setDate(s.getDate() - 6);
      return { start: s, end: endOfToday };
    }
    case 'thisMonth': {
      const s = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      return { start: s, end: endOfToday };
    }
    case 'today':
    default:
      return { start: startOfToday, end: endOfToday };
  }
}

async function getScopedPoliceContext(reqUser, requestedStation, requestedZone) {
  if (reqUser.role === 'superadmin') {
    const filter = { isActive: { $ne: false } };
    if (requestedStation && requestedStation !== 'all') {
      filter.policeStation = exactInsensitiveRegex(requestedStation);
    }
    if (requestedZone && requestedZone !== 'all') {
      filter.policeZone = exactInsensitiveRegex(requestedZone);
    }
    const hostels = await Hostel.find(filter).select(SAFE_HOSTEL_SELECT).sort({ name: 1 }).lean();
    return {
      officer: {
        _id: reqUser._id,
        name: reqUser.name,
        email: reqUser.email,
        role: reqUser.role,
        policeProfile: {
          rank: 'Platform Command (SuperAdmin)',
          badgeNumber: 'SA-HQ',
          policeStation: requestedStation && requestedStation !== 'all' ? requestedStation : 'All Stations',
          policeZone: requestedZone && requestedZone !== 'all' ? requestedZone : 'All Zones',
          district: 'All Districts'
        }
      },
      jurisdictionConfigured: true,
      hostels
    };
  }

  const officer = await User.findById(reqUser._id)
    .select('name email phone role policeProfile isActive')
    .lean();

  if (!officer || !officer.isActive) {
    return { officer: null, jurisdictionConfigured: false, hostels: [] };
  }

  const profile = officer.policeProfile || {};
  const assignedIds = Array.isArray(profile.assignedHostels) ? profile.assignedHostels.filter(Boolean) : [];
  const allowedIdSet = new Set(assignedIds.map((id) => String(id)));
  let resolvedStationName = profile.policeStation || '';
  let resolvedZone = profile.policeZone || '';
  let resolvedDistrict = profile.district || '';

  // Primary source of truth: Registered PoliceStation document controlled ONLY by SuperAdmin
  let stationDoc = null;
  if (profile.policeStationId) {
    stationDoc = await PoliceStation.findById(profile.policeStationId).lean();
    if (!stationDoc || stationDoc.isActive === false) {
      return { officer, jurisdictionConfigured: false, hostels: [] };
    }
    resolvedStationName = stationDoc.stationName || resolvedStationName;
    resolvedZone = stationDoc.zone || resolvedZone;
    resolvedDistrict = stationDoc.district || resolvedDistrict;
    (stationDoc.assignedHostels || []).forEach((id) => {
      if (id) allowedIdSet.add(String(id));
    });
  } else if (profile.policeStation) {
    // Also check if a registered PoliceStation matches the officer's stationName
    const matchingStation = await PoliceStation.findOne({
      stationName: exactInsensitiveRegex(profile.policeStation),
      isActive: { $ne: false }
    }).lean();
    if (matchingStation) {
      stationDoc = matchingStation;
      (matchingStation.assignedHostels || []).forEach((id) => {
        if (id) allowedIdSet.add(String(id));
      });
    }
  }

  const orConditions = [];
  if (allowedIdSet.size > 0) {
    orConditions.push({ _id: { $in: Array.from(allowedIdSet) } });
  }
  if (!stationDoc) {
    const stationRegex = exactInsensitiveRegex(profile.policeStation);
    const zoneRegex = exactInsensitiveRegex(profile.policeZone);
    const districtRegex = exactInsensitiveRegex(profile.district);
    if (stationRegex) {
      orConditions.push({ policeStation: stationRegex });
    } else if (zoneRegex) {
      orConditions.push({ policeZone: zoneRegex });
    } else if (districtRegex) {
      orConditions.push({ policeDistrict: districtRegex });
    }
  }

  if (orConditions.length === 0 && !stationDoc) {
    return { officer, jurisdictionConfigured: false, hostels: [] };
  }

  const hostels = orConditions.length > 0
    ? await Hostel.find({
        isActive: { $ne: false },
        $or: orConditions
      })
        .select(SAFE_HOSTEL_SELECT)
        .sort({ name: 1 })
        .lean()
    : [];

  return {
    officer: {
      ...officer,
      policeProfile: {
        ...profile,
        policeStation: resolvedStationName,
        policeZone: resolvedZone,
        district: resolvedDistrict
      }
    },
    jurisdictionConfigured: Boolean(stationDoc || orConditions.length > 0),
    hostels
  };
}

async function getScopedActiveWatchlist(officer, hostels) {
  const filter = { isActive: true };
  if (officer && officer.role === 'police') {
    const profile = officer.policeProfile || {};
    const stationSet = new Set();
    const zoneSet = new Set();
    if (profile.policeStation) stationSet.add(profile.policeStation.trim());
    if (profile.policeZone) zoneSet.add(profile.policeZone.trim());
    hostels.forEach((h) => {
      if (h.policeStation) stationSet.add(h.policeStation.trim());
      if (h.policeZone) zoneSet.add(h.policeZone.trim());
    });

    const scopeOr = [{ policeStation: '', policeZone: '' }];
    stationSet.forEach((st) => {
      const r = exactInsensitiveRegex(st);
      if (r) scopeOr.push({ policeStation: r });
    });
    zoneSet.forEach((zn) => {
      const r = exactInsensitiveRegex(zn);
      if (r) scopeOr.push({ policeZone: r });
    });
    filter.$or = scopeOr;
  }

  return PoliceWatchlist.find(filter)
    .select('fullName mobileNumber idProofType idProofNumber severity caseReference reason policeStation policeZone district createdAt')
    .sort({ createdAt: -1 })
    .lean();
}

function matchWatchlist(watchlistItems, guest) {
  if (!guest || !Array.isArray(watchlistItems) || watchlistItems.length === 0) return [];
  const guestPhone = normalizePhone(guest.mobileNumber);
  const guestId = normalizeIdNumber(guest.idProofNumber);
  const guestPassport = normalizeIdNumber(guest.passportNumber);
  const guestName = String(guest.fullName || '').trim().toLowerCase();

  const matches = [];
  for (const item of watchlistItems) {
    const itemPhone = normalizePhone(item.mobileNumber);
    const itemId = normalizeIdNumber(item.idProofNumber);
    const itemName = String(item.fullName || '').trim().toLowerCase();

    const matchedOn = [];
    if (itemId && ((guestId && itemId === guestId) || (guestPassport && itemId === guestPassport))) {
      matchedOn.push('ID/Passport');
    }
    if (itemPhone && itemPhone.length >= 8 && guestPhone && itemPhone === guestPhone) {
      matchedOn.push('Mobile');
    }
    if (itemName && itemName.length >= 3 && guestName && (guestName === itemName || guestName.includes(itemName))) {
      matchedOn.push('Name');
    }

    if (matchedOn.length > 0) {
      matches.push({
        alertId: item._id,
        severity: item.severity || 'high',
        caseReference: item.caseReference || '',
        reason: item.reason,
        policeStation: item.policeStation || '',
        matchedOn
      });
    }
  }
  return matches;
}

function getIdentityTier(guest) {
  if (!guest) return 'missing';
  const hasIdNum = Boolean(String(guest.idProofNumber || '').trim().length >= 4);
  const hasIdImg = Boolean(guest.idProofImage || guest.idProofImageBack);
  const hasPassport = Boolean(guest.isForeignGuest && String(guest.passportNumber || '').trim());
  if (guest.isAadhaarVerified) return 'qr_verified';
  if (hasPassport || (hasIdNum && hasIdImg)) return 'complete';
  if (hasIdNum || hasIdImg) return 'partial';
  return 'missing';
}

function hasVerifiedIdentity(guest) {
  return getIdentityTier(guest) !== 'missing';
}

function buildGuestRow(stay, guest, guestType, guestIndex, watchlistItems, coGuestCount, coGuestNames = []) {
  const isPrimary = guestType === 'Primary Guest';
  const matches = matchWatchlist(watchlistItems, guest);
  const idVerificationTier = getIdentityTier(guest);
  const missingId = idVerificationTier === 'missing';

  return {
    uniqueId: isPrimary ? `${stay._id}_primary` : `${stay._id}_cg_${guestIndex}`,
    stayId: stay._id,
    guestId: guest._id,
    guestType,
    isPrimary,
    coGuestCount,
    coGuestNames,
    hostelId: stay.hostel?._id || stay.hostel,
    hotelName: stay.hostel?.name || 'Property',
    hotelAddress: stay.hostel?.address || '',
    hotelCity: stay.hostel?.city || '',
    hotelPhone: stay.hostel?.contactNumber || '',
    policeStation: stay.hostel?.policeStation || '',
    policeZone: stay.hostel?.policeZone || '',
    policeDistrict: stay.hostel?.policeDistrict || '',
    roomNumber: stay.room?.roomNumber || 'N/A',
    roomType: stay.room?.roomType || '',
    roomFloor: stay.room?.floor || '',
    bookingNumber: stay.bookingNumber || '',
    bookingSource: stay.bookingSource || 'Direct',
    groupName: stay.groupName || '',
    groupType: stay.groupType || '',
    stayStatus: stay.status,
    isInHouse: ACTIVE_OCCUPANCY_STATUSES.includes(stay.status),
    checkInDate: stay.checkInDate,
    expectedCheckOutDate: stay.expectedCheckOutDate,
    actualCheckOutDate: stay.actualCheckOutDate || null,
    occupants: stay.occupants || 1,
    fullName: guest.fullName || 'N/A',
    mobileNumber: guest.mobileNumber || 'N/A',
    email: guest.email || '',
    gender: guest.gender || '',
    dateOfBirth: guest.dateOfBirth || null,
    address: guest.address || 'N/A',
    idProofType: guest.idProofType || 'Aadhaar',
    idProofNumber: guest.idProofNumber || '',
    idProofImage: guest.idProofImage || '',
    idProofImageBack: guest.idProofImageBack || '',
    isAadhaarVerified: Boolean(guest.isAadhaarVerified),
    aadhaarQrType: guest.aadhaarQrType || '',
    emergencyContactName: guest.emergencyContactName || '',
    emergencyContactNumber: guest.emergencyContactNumber || '',
    companyName: guest.companyName || '',
    isForeignGuest: Boolean(guest.isForeignGuest),
    nationality: guest.nationality || (guest.isForeignGuest ? 'Foreign National' : 'Indian'),
    passportNumber: guest.passportNumber || '',
    passportCountry: guest.passportCountry || '',
    passportIssueDate: guest.passportIssueDate || null,
    passportPlaceOfIssue: guest.passportPlaceOfIssue || '',
    passportExpiry: guest.passportExpiry || null,
    visaNumber: guest.visaNumber || '',
    visaType: guest.visaType || '',
    visaIssueDate: guest.visaIssueDate || null,
    visaPlaceOfIssue: guest.visaPlaceOfIssue || '',
    visaExpiry: guest.visaExpiry || null,
    employedInIndia: Boolean(guest.employedInIndia),
    indiaArrivalDate: guest.indiaArrivalDate || null,
    arrivedFrom: guest.arrivedFrom || '',
    nextDestination: guest.nextDestination || '',
    purposeOfVisit: guest.purposeOfVisit || '',
    cFormNumber: guest.cFormNumber || '',
    cFormStatus: guest.cFormStatus || 'Pending',
    idVerificationTier,
    missingId,
    watchlistMatches: matches,
    hasWatchlistMatch: matches.length > 0,
    policeInspection: stay.policeInspection || { status: 'Pending', remark: '' }
  };
}

function rowMatchesSearch(row, q) {
  if (!q) return true;
  const hay = [
    row.fullName,
    row.mobileNumber,
    row.idProofNumber,
    row.idProofType,
    row.address,
    row.roomNumber,
    row.hotelName,
    row.policeStation,
    row.nationality,
    row.passportNumber,
    row.visaNumber,
    row.cFormNumber,
    row.arrivedFrom,
    row.nextDestination,
    row.bookingNumber,
    row.companyName
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

// @desc    Get police jurisdiction overview, KPIs, and per-hotel daily compliance matrix
// @route   GET /api/police/overview
// @access  Private (police, superadmin)
exports.getPoliceOverview = async (req, res, next) => {
  try {
    const { startIso, endIso, station, zone } = req.query;
    const { officer, jurisdictionConfigured, hostels } = await getScopedPoliceContext(req.user, station, zone);

    if (!officer) {
      return res.status(401).json({ success: false, message: 'Officer profile unavailable' });
    }

    if (hostels.length === 0) {
      return res.status(200).json({
        success: true,
        data: {
          officer,
          jurisdictionConfigured,
          hotels: [],
          kpis: {
            totalHotels: 0,
            currentlyInHouseStays: 0,
            currentlyInHouseGuests: 0,
            todayCheckIns: 0,
            aadhaarVerifiedCount: 0,
            missingIdCount: 0,
            foreignGuestsCount: 0,
            pendingCFormCount: 0,
            watchlistMatchCount: 0,
            flaggedStaysCount: 0,
            verifiedStaysCount: 0
          },
          watchlistHits: []
        }
      });
    }

    const hostelIds = hostels.map((h) => h._id);
    const { start: todayStart, end: todayEnd } = resolveDateRange({
      datePreset: 'today',
      startIso,
      endIso
    });

    const watchlistItems = await getScopedActiveWatchlist(officer, hostels);

    const [stays, latestPerHotelAgg, thirtyDayStays] = await Promise.all([
      Stay.find({
        hostel: { $in: hostelIds },
        status: { $in: ARRIVED_STAY_STATUSES },
        $or: [
          { status: { $in: ACTIVE_OCCUPANCY_STATUSES } },
          { checkInDate: { $gte: todayStart, $lte: todayEnd } }
        ]
      })
        .select(SAFE_STAY_SELECT)
        .populate('guest', SAFE_GUEST_SELECT)
        .populate('coGuests', SAFE_GUEST_SELECT)
        .populate('room', 'roomNumber floor roomType')
        .populate('hostel', SAFE_HOSTEL_SELECT)
        .sort({ checkInDate: -1 })
        .lean(),
      Stay.aggregate([
        { $match: { hostel: { $in: hostelIds }, status: { $in: ARRIVED_STAY_STATUSES } } },
        { $group: { _id: '$hostel', lastCheckInAt: { $max: '$checkInDate' }, totalAllTimeStays: { $sum: 1 } } }
      ]),
      Stay.find({
        hostel: { $in: hostelIds },
        status: { $in: ARRIVED_STAY_STATUSES },
        checkInDate: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }
      })
        .select('guest coGuests hostel checkInDate status')
        .populate('guest', 'fullName mobileNumber idProofNumber passportNumber')
        .populate('coGuests', 'fullName mobileNumber idProofNumber passportNumber')
        .populate('hostel', 'name policeStation')
        .sort({ checkInDate: -1 })
        .limit(1500)
        .lean()
    ]);

    const perHotelStats = new Map();
    const latestMap = new Map((latestPerHotelAgg || []).map((row) => [String(row._id), row]));
    const nowMs = Date.now();

    hostels.forEach((h) => {
      const aggRow = latestMap.get(String(h._id));
      const lastCi = aggRow?.lastCheckInAt ? new Date(aggRow.lastCheckInAt) : null;
      const hoursSinceLastEntry = lastCi ? Math.round((nowMs - lastCi.getTime()) / (1000 * 60 * 60)) : null;
      perHotelStats.set(String(h._id), {
        ...h,
        inHouseStays: 0,
        inHouseGuests: 0,
        todayCheckIns: 0,
        missingIdGuests: 0,
        aadhaarVerifiedGuests: 0,
        foreignGuests: 0,
        pendingCForms: 0,
        flaggedStays: 0,
        verifiedStays: 0,
        watchlistHits: 0,
        verifiedIdGuests: 0,
        roomBoard: [],
        lastCheckInAt: lastCi,
        hoursSinceLastEntry,
        isSilentOver48h: hoursSinceLastEntry === null || hoursSinceLastEntry >= 48,
        totalAllTimeStays: aggRow?.totalAllTimeStays || 0
      });
    });

    const channelBreakdown = { walkIn: 0, direct: 0, onlineOta: 0, website: 0, corporate: 0, other: 0 };
    const originCounts = new Map();

    const extractOriginLabel = (guest) => {
      const from = String(guest?.arrivedFrom || '').trim();
      if (from && from.toLowerCase() !== 'n/a') return from;
      const addr = String(guest?.address || '').trim();
      if (!addr || addr.toLowerCase() === 'n/a') return '';
      const parts = addr.split(',').map((s) => s.trim()).filter((s) => s.length >= 2 && !/^\d{6}$/.test(s));
      if (parts.length >= 2) return parts[parts.length - 1];
      return parts[0] || '';
    };

    const kpis = {
      totalHotels: hostels.length,
      currentlyInHouseStays: 0,
      currentlyInHouseGuests: 0,
      todayCheckIns: 0,
      aadhaarVerifiedCount: 0,
      missingIdCount: 0,
      foreignGuestsCount: 0,
      pendingCFormCount: 0,
      watchlistMatchCount: 0,
      flaggedStaysCount: 0,
      verifiedStaysCount: 0
    };

    const watchlistHits = [];
    const seenGuestIdsForCompliance = new Set();

    stays.forEach((stay) => {
      const hKey = String(stay.hostel?._id || stay.hostel);
      const hStats = perHotelStats.get(hKey);
      const isInHouse = ACTIVE_OCCUPANCY_STATUSES.includes(stay.status);
      const ciTime = stay.checkInDate ? new Date(stay.checkInDate) : null;
      const isTodayCheckIn = ciTime && ciTime >= todayStart && ciTime <= todayEnd;

      if (hStats && ciTime && (!hStats.lastCheckInAt || ciTime > new Date(hStats.lastCheckInAt))) {
        hStats.lastCheckInAt = ciTime;
      }

      const stayGuests = [];
      if (stay.guest) stayGuests.push({ guest: stay.guest, type: 'Primary Guest', idx: -1 });
      if (Array.isArray(stay.coGuests)) {
        stay.coGuests.filter(Boolean).forEach((cg, idx) => stayGuests.push({ guest: cg, type: 'Co-Guest', idx }));
      }

      if (isInHouse) {
        kpis.currentlyInHouseStays += 1;
        kpis.currentlyInHouseGuests += stayGuests.length;
        if (hStats) {
          hStats.inHouseStays += 1;
          hStats.inHouseGuests += stayGuests.length;
          hStats.roomBoard.push({
            stayId: stay._id,
            guestId: stay.guest?._id || null,
            roomNumber: stay.room?.roomNumber || 'N/A',
            roomType: stay.room?.roomType || '',
            guestName: stay.guest?.fullName || 'Guest',
            mobileNumber: stay.guest?.mobileNumber || '',
            idProofType: stay.guest?.idProofType || 'Aadhaar',
            idProofNumber: stay.guest?.idProofNumber || '',
            idProofImage: stay.guest?.idProofImage || '',
            idProofImageBack: stay.guest?.idProofImageBack || '',
            address: stay.guest?.address || '',
            occupants: stayGuests.length,
            coGuestNames: (stay.coGuests || []).filter(Boolean).map((c) => c.fullName),
            isForeignGuest: Boolean(stay.guest?.isForeignGuest),
            nationality: stay.guest?.nationality || '',
            isAadhaarVerified: Boolean(stay.guest?.isAadhaarVerified),
            idVerificationTier: getIdentityTier(stay.guest),
            checkInDate: stay.checkInDate,
            policeInspectionStatus: stay.policeInspection?.status || 'Pending'
          });
        }
      }

      if (isTodayCheckIn) {
        kpis.todayCheckIns += 1;
        if (hStats) hStats.todayCheckIns += 1;
      }

      // Booking channel classification for beat focus (Walk-ins need extra ID diligence)
      const src = String(stay.bookingSource || 'Direct').toLowerCase();
      if (src.includes('walk')) channelBreakdown.walkIn += 1;
      else if (src.includes('web')) channelBreakdown.website += 1;
      else if (src.includes('corp')) channelBreakdown.corporate += 1;
      else if (src.includes('mmt') || src.includes('goibibo') || src.includes('booking') || src.includes('agoda') || src.includes('airbnb') || src.includes('oyo') || src.includes('ota') || src.includes('expedia')) channelBreakdown.onlineOta += 1;
      else if (src.includes('direct')) channelBreakdown.direct += 1;
      else channelBreakdown.other += 1;

      if (stay.guest) {
        const origin = extractOriginLabel(stay.guest);
        if (origin) {
          const normKey = origin.toLowerCase();
          const cur = originCounts.get(normKey) || { city: origin, count: 0 };
          cur.count += 1;
          originCounts.set(normKey, cur);
        }
      }

      if (stay.policeInspection?.status === 'Flagged') {
        kpis.flaggedStaysCount += 1;
        if (hStats) hStats.flaggedStays += 1;
      } else if (stay.policeInspection?.status === 'Verified') {
        kpis.verifiedStaysCount += 1;
        if (hStats) hStats.verifiedStays += 1;
      }

      stayGuests.forEach(({ guest, type, idx }) => {
        const dedupKey = `${stay._id}_${guest._id}_${idx}`;
        if (seenGuestIdsForCompliance.has(dedupKey)) return;
        seenGuestIdsForCompliance.add(dedupKey);

        const missingId = !hasVerifiedIdentity(guest);
        if (missingId) {
          kpis.missingIdCount += 1;
          if (hStats) hStats.missingIdGuests += 1;
        } else if (hStats) {
          hStats.verifiedIdGuests += 1;
        }
        if (guest.isAadhaarVerified) {
          kpis.aadhaarVerifiedCount += 1;
          if (hStats) hStats.aadhaarVerifiedGuests += 1;
        }
        if (guest.isForeignGuest || guest.passportNumber) {
          kpis.foreignGuestsCount += 1;
          if (hStats) hStats.foreignGuests += 1;
          if (!guest.cFormStatus || guest.cFormStatus === 'Pending') {
            kpis.pendingCFormCount += 1;
            if (hStats) hStats.pendingCForms += 1;
          }
        }

        const matches = matchWatchlist(watchlistItems, guest);
        if (matches.length > 0) {
          kpis.watchlistMatchCount += 1;
          if (hStats) hStats.watchlistHits += 1;
          watchlistHits.push({
            stayId: stay._id,
            guestType: type,
            guestName: guest.fullName,
            mobileNumber: guest.mobileNumber,
            idProofNumber: guest.idProofNumber || guest.passportNumber || '',
            hotelName: stay.hostel?.name || '',
            roomNumber: stay.room?.roomNumber || '',
            checkInDate: stay.checkInDate,
            stayStatus: stay.status,
            matches
          });
        }
      });
    });

    const hotelList = Array.from(perHotelStats.values()).sort((a, b) => {
      if (b.watchlistHits !== a.watchlistHits) return b.watchlistHits - a.watchlistHits;
      if (b.missingIdGuests !== a.missingIdGuests) return b.missingIdGuests - a.missingIdGuests;
      return b.inHouseGuests - a.inHouseGuests;
    });

    // Cross-Hotel Multi-Property Movers (guests checked into 2+ different hotels in last 30 days)
    const identityMap = new Map();
    for (const st of thirtyDayStays) {
      const hObj = st.hostel;
      if (!hObj) continue;
      const hId = String(hObj._id || hObj);
      const participants = [st.guest, ...(st.coGuests || [])].filter(Boolean);
      for (const g of participants) {
        const phoneKey = normalizePhone(g.mobileNumber);
        const idKey = normalizeIdNumber(g.idProofNumber || g.passportNumber);
        const key = (idKey && idKey.length >= 5) ? `ID:${idKey}` : (phoneKey && phoneKey.length >= 8 ? `PH:${phoneKey}` : null);
        if (!key) continue;

        let entry = identityMap.get(key);
        if (!entry) {
          entry = {
            key,
            guestId: g._id,
            fullName: g.fullName || 'Guest',
            mobileNumber: g.mobileNumber || '',
            idProofNumber: g.idProofNumber || g.passportNumber || '',
            hotelsMap: new Map(),
            staysCount: 0,
            lastCheckInAt: st.checkInDate
          };
          identityMap.set(key, entry);
        }
        entry.staysCount += 1;
        if (st.checkInDate && (!entry.lastCheckInAt || new Date(st.checkInDate) > new Date(entry.lastCheckInAt))) {
          entry.lastCheckInAt = st.checkInDate;
        }
        if (!entry.hotelsMap.has(hId)) {
          entry.hotelsMap.set(hId, {
            hotelId: hId,
            hotelName: hObj.name || 'Hotel',
            policeStation: hObj.policeStation || '',
            checkInDate: st.checkInDate
          });
        }
      }
    }

    const multiHotelMovers = Array.from(identityMap.values())
      .filter((e) => e.hotelsMap.size >= 2)
      .map((e) => ({
        key: e.key,
        guestId: e.guestId,
        fullName: e.fullName,
        mobileNumber: e.mobileNumber,
        idProofNumber: e.idProofNumber,
        distinctHotelsCount: e.hotelsMap.size,
        staysCount: e.staysCount,
        lastCheckInAt: e.lastCheckInAt,
        hotelsVisited: Array.from(e.hotelsMap.values())
      }))
      .sort((a, b) => b.distinctHotelsCount - a.distinctHotelsCount || b.staysCount - a.staysCount)
      .slice(0, 25);

    const silentHotels = hotelList.filter((h) => h.isSilentOver48h);
    const topOrigins = Array.from(originCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    res.status(200).json({
      success: true,
      data: {
        officer,
        jurisdictionConfigured,
        hotels: hotelList,
        kpis: {
          ...kpis,
          silentHotelsCount: silentHotels.length,
          multiHotelMoversCount: multiHotelMovers.length
        },
        watchlistHits,
        intelligence: {
          channelBreakdown,
          topOrigins,
          silentHotels: silentHotels.map((h) => ({
            _id: h._id,
            name: h.name,
            contactNumber: h.contactNumber,
            policeStation: h.policeStation,
            lastCheckInAt: h.lastCheckInAt,
            hoursSinceLastEntry: h.hoursSinceLastEntry,
            inHouseGuests: h.inHouseGuests
          })),
          multiHotelMovers
        }
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get flattened Sarai Act Police Register across scoped hotels
// @route   GET /api/police/records
// @access  Private (police, superadmin)
exports.getPoliceRecords = async (req, res, next) => {
  try {
    const {
      hostelId = 'all',
      station = 'all',
      zone = 'all',
      datePreset = 'today',
      startIso,
      endIso,
      filterBasis = 'checkIn',
      status = 'all',
      onlyForeign = 'false',
      onlyMissingId = 'false',
      onlyFlagged = 'false',
      onlyAadhaarVerified = 'false',
      onlyWatchlist = 'false',
      search = '',
      page = 1,
      limit = 500
    } = req.query;

    const { officer, jurisdictionConfigured, hostels } = await getScopedPoliceContext(req.user, station, zone);

    if (!officer) {
      return res.status(401).json({ success: false, message: 'Officer profile unavailable' });
    }

    if (!jurisdictionConfigured || hostels.length === 0) {
      return res.status(200).json({
        success: true,
        data: {
          rows: [],
          totalRows: 0,
          page: 1,
          totalPages: 1,
          hostels: [],
          summary: {
            totalGuests: 0,
            inHouse: 0,
            checkedOut: 0,
            foreignCount: 0,
            pendingCFormCount: 0,
            missingIdCount: 0,
            aadhaarVerifiedCount: 0,
            watchlistHitsCount: 0,
            flaggedCount: 0,
            verifiedCount: 0
          }
        }
      });
    }

    const allowedIds = new Set(hostels.map((h) => String(h._id)));
    let targetHostelIds = hostels.map((h) => h._id);
    if (hostelId && hostelId !== 'all') {
      if (!allowedIds.has(String(hostelId))) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: Requested property is outside your police jurisdiction'
        });
      }
      targetHostelIds = [hostelId];
    }

    const stayFilter = {
      hostel: { $in: targetHostelIds }
    };

    if (status === 'Checked In' || status === 'Active') {
      stayFilter.status = { $in: ACTIVE_OCCUPANCY_STATUSES };
    } else if (status === 'Checked Out') {
      stayFilter.status = 'Checked Out';
    } else {
      stayFilter.status = { $in: ARRIVED_STAY_STATUSES };
    }

    if (onlyFlagged === 'true') {
      stayFilter['policeInspection.status'] = 'Flagged';
    }

    const { start, end } = resolveDateRange({ datePreset, startIso, endIso });
    if (start && end) {
      if (filterBasis === 'stayActive') {
        stayFilter.checkInDate = { $lte: end };
        stayFilter.$or = [
          { status: { $in: ACTIVE_OCCUPANCY_STATUSES } },
          { actualCheckOutDate: { $gte: start } },
          { actualCheckOutDate: null, expectedCheckOutDate: { $gte: start } }
        ];
      } else {
        stayFilter.checkInDate = { $gte: start, $lte: end };
      }
    }

    const [stays, watchlistItems] = await Promise.all([
      Stay.find(stayFilter)
        .select(SAFE_STAY_SELECT)
        .populate('guest', SAFE_GUEST_SELECT)
        .populate('coGuests', SAFE_GUEST_SELECT)
        .populate('room', 'roomNumber floor roomType')
        .populate('hostel', SAFE_HOSTEL_SELECT)
        .sort({ checkInDate: -1 })
        .limit(2000)
        .lean(),
      getScopedActiveWatchlist(officer, hostels)
    ]);

    const cleanSearch = String(search || '').trim().toLowerCase();
    const wantForeign = onlyForeign === 'true';
    const wantMissingId = onlyMissingId === 'true';
    const wantAadhaarVerified = onlyAadhaarVerified === 'true';
    const wantWatchlist = onlyWatchlist === 'true';

    const allRows = [];
    const summary = {
      totalGuests: 0,
      inHouse: 0,
      checkedOut: 0,
      foreignCount: 0,
      pendingCFormCount: 0,
      missingIdCount: 0,
      aadhaarVerifiedCount: 0,
      watchlistHitsCount: 0,
      flaggedCount: 0,
      verifiedCount: 0
    };

    for (const stay of stays) {
      const coGuests = Array.isArray(stay.coGuests) ? stay.coGuests.filter(Boolean) : [];
      const coCount = coGuests.length;
      const coNames = coGuests.map((c) => c.fullName).filter(Boolean);

      if (stay.guest) {
        const primaryRow = buildGuestRow(stay, stay.guest, 'Primary Guest', -1, watchlistItems, coCount, coNames);
        allRows.push(primaryRow);
      }

      coGuests.forEach((cg, idx) => {
        const cgRow = buildGuestRow(stay, cg, 'Co-Guest', idx, watchlistItems, coCount, []);
        allRows.push(cgRow);
      });
    }

    const filteredRows = allRows.filter((r) => {
      if (wantForeign && !r.isForeignGuest && !r.passportNumber) return false;
      if (wantMissingId && !r.missingId) return false;
      if (wantAadhaarVerified && !r.isAadhaarVerified) return false;
      if (wantWatchlist && !r.hasWatchlistMatch) return false;
      if (cleanSearch && !rowMatchesSearch(r, cleanSearch)) return false;
      return true;
    });

    filteredRows.forEach((r) => {
      summary.totalGuests += 1;
      if (r.isInHouse) summary.inHouse += 1;
      else summary.checkedOut += 1;
      if (r.isForeignGuest || r.passportNumber) {
        summary.foreignCount += 1;
        if (!r.cFormStatus || r.cFormStatus === 'Pending') summary.pendingCFormCount += 1;
      }
      if (r.missingId) summary.missingIdCount += 1;
      if (r.isAadhaarVerified) summary.aadhaarVerifiedCount += 1;
      if (r.hasWatchlistMatch) summary.watchlistHitsCount += 1;
      if (r.policeInspection?.status === 'Flagged') summary.flaggedCount += 1;
      if (r.policeInspection?.status === 'Verified') summary.verifiedCount += 1;
    });

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(2000, Math.max(1, parseInt(limit, 10) || 500));
    const totalRows = filteredRows.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / limitNum));
    const startIdx = (pageNum - 1) * limitNum;
    const pagedRows = filteredRows.slice(startIdx, startIdx + limitNum);

    res.status(200).json({
      success: true,
      data: {
        rows: pagedRows,
        totalRows,
        page: pageNum,
        totalPages,
        hostels,
        summary
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get police watchlist alerts & live matches across scoped hotels
// @route   GET /api/police/watchlist
// @access  Private (police, superadmin)
exports.getWatchlist = async (req, res, next) => {
  try {
    const { includeResolved = 'false', station, zone } = req.query;
    const { officer, hostels } = await getScopedPoliceContext(req.user, station, zone);
    if (!officer) {
      return res.status(401).json({ success: false, message: 'Officer profile unavailable' });
    }

    const filter = {};
    if (includeResolved !== 'true') {
      filter.isActive = true;
    }

    if (officer.role === 'police') {
      const profile = officer.policeProfile || {};
      const stationSet = new Set();
      const zoneSet = new Set();
      if (profile.policeStation) stationSet.add(profile.policeStation.trim());
      if (profile.policeZone) zoneSet.add(profile.policeZone.trim());
      hostels.forEach((h) => {
        if (h.policeStation) stationSet.add(h.policeStation.trim());
        if (h.policeZone) zoneSet.add(h.policeZone.trim());
      });

      const scopeOr = [{ createdBy: officer._id }, { policeStation: '', policeZone: '' }];
      stationSet.forEach((st) => {
        const r = exactInsensitiveRegex(st);
        if (r) scopeOr.push({ policeStation: r });
      });
      zoneSet.forEach((zn) => {
        const r = exactInsensitiveRegex(zn);
        if (r) scopeOr.push({ policeZone: r });
      });
      filter.$or = scopeOr;
    }

    const alerts = await PoliceWatchlist.find(filter)
      .populate('createdBy', 'name policeProfile')
      .sort({ isActive: -1, createdAt: -1 })
      .lean();

    // Scan arrived stays from last 60 days + currently active in scoped hotels for matches
    const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    const hostelIds = hostels.map((h) => h._id);
    const recentStays = hostelIds.length > 0
      ? await Stay.find({
          hostel: { $in: hostelIds },
          status: { $in: ARRIVED_STAY_STATUSES },
          $or: [
            { status: { $in: ACTIVE_OCCUPANCY_STATUSES } },
            { checkInDate: { $gte: sixtyDaysAgo } }
          ]
        })
          .select('guest coGuests hostel room checkInDate status')
          .populate('guest', 'fullName mobileNumber idProofNumber passportNumber idProofType')
          .populate('coGuests', 'fullName mobileNumber idProofNumber passportNumber idProofType')
          .populate('room', 'roomNumber')
          .populate('hostel', 'name policeStation')
          .sort({ checkInDate: -1 })
          .lean()
      : [];

    const enrichedAlerts = alerts.map((alert) => {
      const matchedStays = [];
      for (const stay of recentStays) {
        const guests = [stay.guest, ...(stay.coGuests || [])].filter(Boolean);
        for (const g of guests) {
          const m = matchWatchlist([alert], g);
          if (m.length > 0) {
            matchedStays.push({
              stayId: stay._id,
              guestName: g.fullName,
              mobileNumber: g.mobileNumber,
              idProofNumber: g.idProofNumber || g.passportNumber || '',
              hotelName: stay.hostel?.name || '',
              roomNumber: stay.room?.roomNumber || '',
              checkInDate: stay.checkInDate,
              status: stay.status,
              matchedOn: m[0].matchedOn
            });
          }
        }
      }
      return {
        ...alert,
        matchedStays
      };
    });

    res.status(200).json({ success: true, data: enrichedAlerts });
  } catch (error) {
    next(error);
  }
};

// @desc    Add a lookout / watchlist entry for police alerts
// @route   POST /api/police/watchlist
// @access  Private (police, superadmin)
exports.createWatchlistEntry = async (req, res, next) => {
  try {
    const {
      fullName = '',
      mobileNumber = '',
      idProofType = '',
      idProofNumber = '',
      severity = 'high',
      caseReference = '',
      reason = ''
    } = req.body;

    if (!String(reason).trim()) {
      return res.status(400).json({ success: false, message: 'Reason / alert remarks is required' });
    }
    if (!String(fullName).trim() && !String(mobileNumber).trim() && !String(idProofNumber).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Provide at least one identifier (Full Name, Mobile Number, or ID Proof Number)'
      });
    }

    const officer = await User.findById(req.user._id).select('role policeProfile').lean();
    const profile = officer?.policeProfile || {};

    const entry = await PoliceWatchlist.create({
      fullName: String(fullName).trim(),
      mobileNumber: String(mobileNumber).trim(),
      idProofType: String(idProofType).trim(),
      idProofNumber: normalizeIdNumber(idProofNumber),
      severity: ['high', 'medium', 'low'].includes(severity) ? severity : 'high',
      caseReference: String(caseReference).trim(),
      reason: String(reason).trim(),
      policeStation: String(req.body.policeStation || profile.policeStation || '').trim(),
      policeZone: String(req.body.policeZone || profile.policeZone || '').trim(),
      district: String(req.body.district || profile.district || '').trim(),
      createdBy: req.user._id
    });

    res.status(201).json({
      success: true,
      message: 'Watchlist lookout alert activated across jurisdiction hotels',
      data: entry
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Resolve or deactivate a watchlist alert
// @route   PATCH /api/police/watchlist/:id/resolve
// @access  Private (police, superadmin)
exports.resolveWatchlistEntry = async (req, res, next) => {
  try {
    const entry = await PoliceWatchlist.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Watchlist entry not found' });
    }

    entry.isActive = Boolean(req.body.isActive);
    if (!entry.isActive) {
      entry.resolvedAt = new Date();
      entry.resolvedBy = req.user._id;
    } else {
      entry.resolvedAt = null;
      entry.resolvedBy = null;
    }
    await entry.save();

    res.status(200).json({
      success: true,
      message: entry.isActive ? 'Watchlist alert re-activated' : 'Watchlist alert resolved & archived',
      data: entry
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Inspect / verify / flag a guest stay record by police officer
// @route   PUT /api/police/stays/:id/inspect
// @access  Private (police, superadmin)
exports.inspectStayRecord = async (req, res, next) => {
  try {
    const { status, remark = '' } = req.body;
    if (!['Pending', 'Verified', 'Flagged'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid inspection status. Allowed: Pending, Verified, Flagged'
      });
    }

    const { officer, hostels } = await getScopedPoliceContext(req.user);
    if (!officer) {
      return res.status(401).json({ success: false, message: 'Officer profile unavailable' });
    }

    const stay = await Stay.findById(req.params.id).select('hostel policeInspection');
    if (!stay) {
      return res.status(404).json({ success: false, message: 'Stay record not found' });
    }

    const allowedIds = new Set(hostels.map((h) => String(h._id)));
    if (!allowedIds.has(String(stay.hostel))) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: Stay property is outside your police jurisdiction'
      });
    }

    stay.policeInspection = {
      status,
      remark: String(remark || '').trim(),
      inspectedBy: req.user._id,
      inspectedByName: officer.name || req.user.name || 'Police Officer',
      inspectedByStation: officer.policeProfile?.policeStation || '',
      inspectedAt: new Date()
    };

    await stay.save();

    res.status(200).json({
      success: true,
      message: `Stay marked as ${status} by ${stay.policeInspection.inspectedByName}`,
      data: stay.policeInspection
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get cross-hotel movement & stay history timeline for a guest across officer's jurisdiction
// @route   GET /api/police/guest-timeline
// @access  Private (police, superadmin)
exports.getGuestTimeline = async (req, res, next) => {
  try {
    const { guestId = '', mobile = '', idProofNumber = '', passportNumber = '', station, zone } = req.query;
    const { officer, jurisdictionConfigured, hostels } = await getScopedPoliceContext(req.user, station, zone);

    if (!officer) {
      return res.status(401).json({ success: false, message: 'Officer profile unavailable' });
    }
    if (!jurisdictionConfigured || hostels.length === 0) {
      return res.status(200).json({ success: true, data: { timeline: [], distinctHotelsCount: 0 } });
    }

    const normPhone = normalizePhone(mobile);
    const normId = normalizeIdNumber(idProofNumber || passportNumber);
    const guestOr = [];

    if (guestId && /^[a-f\d]{24}$/i.test(String(guestId))) {
      guestOr.push({ _id: guestId });
    }
    if (normPhone && normPhone.length >= 8) {
      guestOr.push({ mobileNumber: new RegExp(`${escapeRegex(normPhone)}$`) });
    }
    if (normId && normId.length >= 4) {
      const spacedRegex = new RegExp(`^${escapeRegex(normId).split('').join('[\\s-]*')}$`, 'i');
      guestOr.push({ idProofNumber: spacedRegex });
      guestOr.push({ passportNumber: spacedRegex });
    }

    if (guestOr.length === 0) {
      return res.status(200).json({ success: true, data: { timeline: [], distinctHotelsCount: 0 } });
    }

    const matchingGuests = await Guest.find({ $or: guestOr }).select('_id').limit(100).lean();
    const guestIds = matchingGuests.map((g) => g._id);
    if (guestIds.length === 0) {
      return res.status(200).json({ success: true, data: { timeline: [], distinctHotelsCount: 0 } });
    }

    const hostelIds = hostels.map((h) => h._id);
    const stays = await Stay.find({
      hostel: { $in: hostelIds },
      status: { $in: ARRIVED_STAY_STATUSES },
      $or: [
        { guest: { $in: guestIds } },
        { coGuests: { $in: guestIds } }
      ]
    })
      .select(SAFE_STAY_SELECT)
      .populate('guest', 'fullName mobileNumber idProofType idProofNumber')
      .populate('coGuests', 'fullName mobileNumber idProofType idProofNumber')
      .populate('room', 'roomNumber roomType floor')
      .populate('hostel', 'name address city contactNumber policeStation policeZone')
      .sort({ checkInDate: -1 })
      .limit(100)
      .lean();

    const guestIdSet = new Set(guestIds.map(String));
    const distinctHotels = new Set();

    const timeline = stays.map((st) => {
      const hId = String(st.hostel?._id || st.hostel);
      distinctHotels.add(hId);
      const roleInStay = st.guest && guestIdSet.has(String(st.guest._id || st.guest)) ? 'Primary Guest' : 'Co-Guest';
      const companions = [
        ...(st.guest && !guestIdSet.has(String(st.guest._id || st.guest)) ? [{ ...st.guest, type: 'Primary' }] : []),
        ...(st.coGuests || []).filter((c) => c && !guestIdSet.has(String(c._id || c))).map((c) => ({ ...c, type: 'Co-Guest' }))
      ];
      return {
        stayId: st._id,
        hotelId: hId,
        hotelName: st.hostel?.name || 'Hotel',
        hotelCity: st.hostel?.city || '',
        hotelPhone: st.hostel?.contactNumber || '',
        policeStation: st.hostel?.policeStation || '',
        roomNumber: st.room?.roomNumber || 'N/A',
        roomType: st.room?.roomType || '',
        status: st.status,
        roleInStay,
        bookingSource: st.bookingSource || 'Direct',
        checkInDate: st.checkInDate,
        actualCheckOutDate: st.actualCheckOutDate || null,
        expectedCheckOutDate: st.expectedCheckOutDate || null,
        companions,
        policeInspection: st.policeInspection || { status: 'Pending', remark: '' }
      };
    });

    res.status(200).json({
      success: true,
      data: {
        timeline,
        distinctHotelsCount: distinctHotels.size
      }
    });
  } catch (error) {
    next(error);
  }
};
