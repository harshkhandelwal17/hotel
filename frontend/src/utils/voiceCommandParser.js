/**
 * 100% In-House Smart Hindi / Hinglish / English NLP Command Parser for Hotel Operations.
 * Zero 3rd-party AI APIs — runs locally in <1ms with real-time room & guest cross-matching.
 */

const DEVANAGARI_DIGITS = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9'
};

const WORD_NUMBERS = [
  [/\b(?:dedh\s*hazaar|dedh\s*hajar|डेढ़\s*हजार|डेढ़\s*हज़ार)\b/gi, '1500'],
  [/\b(?:dhai\s*hazaar|dhai\s*hajar|ढाई\s*हजार|ढाई\s*हज़ार)\b/gi, '2500'],
  [/\b(?:saadhe\s*teen\s*hazaar|साढ़े\s*तीन\s*हजार|साढ़े\s*तीन\s*हज़ार)\b/gi, '3500'],
  [/\b(?:saadhe\s*char\s*hazaar|साढ़े\s*चार\s*हजार|साढ़े\s*चार\s*हज़ार)\b/gi, '4500'],
  [/\b(?:dedh\s*sau|डेढ़\s*सौ)\b/gi, '150'],
  [/\b(?:dhai\s*sau|ढाई\s*सौ)\b/gi, '250'],
  [/\b(?:pandrah\s*sau|पंद्रह\s*सौ|पन्द्रह\s*सौ)\b/gi, '1500'],
  [/\b(?:barah\s*sau|baarah\s*sau|बारह\s*सौ)\b/gi, '1200'],
  [/\b(?:gyarah\s*sau|ग्यारह\s*सौ)\b/gi, '1100'],
  [/\b(?:terah\s*sau|तेरह\s*सौ)\b/gi, '1300'],
  [/\b(?:chaudah\s*sau|चौदह\s*सौ)\b/gi, '1400'],
  [/\b(?:solah\s*sau|सोलह\s*सौ)\b/gi, '1600'],
  [/\b(?:satrah\s*sau|सत्रह\s*सौ)\b/gi, '1700'],
  [/\b(?:atharah\s*sau|अठारह\s*सौ)\b/gi, '1800'],
  [/\b(?:unnis\s*sau|उन्नीस\s*सौ)\b/gi, '1900'],
  [/\b(?:paanch\s*sau|panch\s*sau|पांच\s*सौ|पाँच\s*सौ|five\s*hundred)\b/gi, '500'],
  [/\b(?:ek\s*hazaar|ek\s*hajar|एक\s*हजार|एक\s*हज़ार|one\s*thousand)\b/gi, '1000'],
  [/\b(?:do\s*hazaar|do\s*hajar|दो\s*हजार|दो\s*हज़ार|two\s*thousand)\b/gi, '2000'],
  [/\b(?:teen\s*hazaar|teen\s*hajar|तीन\s*हजार|तीन\s*हज़ार|three\s*thousand)\b/gi, '3000'],
  [/\b(?:char\s*hazaar|chaar\s*hajar|चार\s*हजार|चार\s*हज़ार|four\s*thousand)\b/gi, '4000'],
  [/\b(?:paanch\s*hazaar|panch\s*hajar|पांच\s*हजार|पाँच\s*हज़ार|five\s*thousand)\b/gi, '5000'],
  [/\b(?:ek|एक|one)\b/gi, '1'],
  [/\b(?:do|दो|two)\b/gi, '2'],
  [/\b(?:teen|तीन|three)\b/gi, '3'],
  [/\b(?:char|chaar|चार|four)\b/gi, '4'],
  [/\b(?:paanch|panch|पांच|पाँच|five)\b/gi, '5'],
  [/\b(?:chhe|chhah|छह|छे|six)\b/gi, '6'],
  [/\b(?:saat|सात|seven)\b/gi, '7'],
  [/\b(?:aath|आठ|eight)\b/gi, '8'],
  [/\b(?:nau|नौ|nine)\b/gi, '9'],
  [/\b(?:das|दस|ten)\b/gi, '10']
];

export function normalizeSpokenText(raw) {
  let s = String(raw || '').trim();
  // Devanagari digits -> ASCII digits
  s = s.replace(/[०-९]/g, (ch) => DEVANAGARI_DIGITS[ch] || ch);
  // Normalize common Hindi / Devanagari / Hinglish hotel phrases
  s = s
    .replace(/चेक\s*आउट|चेकआउट|check[\s-]*out/gi, 'checkout')
    .replace(/चेक\s*इन|चेकइन|check[\s-]*in/gi, 'checkin')
    .replace(/रूम|कमरा|कमरे/gi, 'room')
    .replace(/रुपये|रुपए|रुपया|rs\.?|₹/gi, 'rupees')
    .replace(/नकद|नगद|कैश/gi, 'cash')
    .replace(/यूपीआई|फोनपे|फोन\s*पे|गूगल\s*पे|पेटीएम|phonepe|gpay|google\s*pay|paytm|online|ऑनलाइन/gi, 'upi')
    .replace(/कार्ड/gi, 'card')
    .replace(/खाता|उधार|udhaar|udhar/gi, 'khata')
    .replace(/एडवांस|अडवांस|जमा/gi, 'advance')
    .replace(/दिन|रात|nights?|days?/gi, 'days')
    .replace(/घंटे|घंटा|hours?|hrs?/gi, 'hours')
    .replace(/लोग|व्यक्ति|आदमी|मेहमान|guests?|persons?|members?/gi, 'occupants')
    .replace(/बढ़ाओ|बढ़ाना|बढ़ा|एक्सटेंड|extend/gi, 'extend')
    .replace(/बुकिंग|रिजर्वेशन|reservations?/gi, 'reservations')
    .replace(/खाली|वेकेंट|vacant|available|free/gi, 'vacant')
    .replace(/बकाया|बाकी|ड्यू|dues?|pending|balance/gi, 'dues')
    .replace(/कलेक्शन|कमाई|हिसाब|गल्ला|ड्रॉअर|collection|drawer/gi, 'collection')
    .replace(/पेमेंट|भुगतान|पैसा|पैसे|payment/gi, 'payment')
    .replace(/डैशबोर्ड|होम/gi, 'dashboard')
    .replace(/रेस्टोरेंट|किचन|फूड|restaurant|pos/gi, 'restaurant')
    .replace(/रजिस्टर|डेबुक|register|daybook/gi, 'register');

  // Replace Hindi/English number words
  for (const [re, val] of WORD_NUMBERS) {
    s = s.replace(re, val);
  }
  // Handle "X sau" / "X hundred" (e.g. "8 sau" -> "800") and "X hazaar" (e.g. "2 hazaar" -> "2000")
  s = s.replace(/\b(\d{1,2})\s*(?:sau|सौ|hundred)\b/gi, (_, n) => String(Number(n) * 100));
  s = s.replace(/\b(\d{1,2})\s*(?:hazaar|hajar|हजार|हज़ार|thousand)\b/gi, (_, n) => String(Number(n) * 1000));
  return s.replace(/\s+/g, ' ').trim();
}

function extractPaymentMethod(norm) {
  if (/\bupi\b/i.test(norm)) return 'UPI';
  if (/\bcard\b/i.test(norm)) return 'Card';
  if (/\bkhata\b/i.test(norm)) return 'Khata';
  if (/\bcash\b/i.test(norm)) return 'Cash';
  return '';
}

function extractRoomNumber(norm, knownRooms = []) {
  // 1. Explicit "room <num>" pattern
  const explicit = norm.match(/\broom\s*(?:no\.?|number|#)?\s*([a-zA-Z]?-?\d{1,4}[a-zA-Z]?)\b/i);
  if (explicit) return explicit[1].toUpperCase();

  // 2. Pattern "<num> room" or "<num> me/ko/ka/se checkout/checkin"
  const beforeRoom = norm.match(/\b([a-zA-Z]?\d{2,4}[a-zA-Z]?)\s*(?:number\s*)?room\b/i);
  if (beforeRoom) return beforeRoom[1].toUpperCase();

  // 3. Cross-match against actual hotel room numbers (highest accuracy!)
  if (Array.isArray(knownRooms) && knownRooms.length > 0) {
    const tokens = norm.toUpperCase().match(/\b[A-Z]?\d{1,4}[A-Z]?\b/g) || [];
    for (const tok of tokens) {
      const hit = knownRooms.find((r) => String(r.roomNumber || '').toUpperCase() === tok);
      if (hit) return String(hit.roomNumber);
    }
  }
  return '';
}

function extractMobile(rawNorm) {
  // Collapse spaced digit runs like "98765 43210" or "98 76 54 32 10"
  const collapsed = rawNorm.replace(/(\d)\s+(?=\d)/g, '$1');
  const m = collapsed.match(/\b(?:91)?([6-9]\d{9})\b/);
  return m ? m[1] : '';
}

function extractGuestName(originalRaw, norm, roomNumber, mobileNumber, activeStays = []) {
  // 1. If matching an existing active stay guest name (for checkout/extend/payment/room query)
  const lowerOrig = originalRaw.toLowerCase();
  for (const st of activeStays || []) {
    const full = (st.guest?.fullName || '').trim();
    if (full.length >= 3) {
      const parts = full.toLowerCase().split(/\s+/).filter((p) => p.length >= 3);
      if (lowerOrig.includes(full.toLowerCase()) || (parts.length > 0 && parts.every((p) => lowerOrig.includes(p)))) {
        return full;
      }
    }
  }

  // 2. Explicit "name <X>" or "naam <X>" or "guest <X>"
  const named = originalRaw.match(/(?:name|naam|नाम|guest|for|ke\s+liye)\s*[:\-]?\s*([A-Za-z\u0900-\u097F]+(?:\s+[A-Za-z\u0900-\u097F]+){0,2})/i);
  if (named) {
    const cand = named[1]
      .replace(/\b(?:room|kamra|checkin|checkout|din|days|log|rupees|rupaye|cash|upi|card|advance|mobile|phone|number|karo|karna|hai|ka|ko|me|se)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cand.length >= 2) return cand;
  }

  // 3. Strip known command tokens & numbers from normalized string to see if a clean 1-3 word name remains
  let cleaned = norm;
  if (roomNumber) cleaned = cleaned.replace(new RegExp(`\\b${roomNumber}\\b`, 'gi'), ' ');
  if (mobileNumber) cleaned = cleaned.replace(new RegExp(mobileNumber, 'g'), ' ');
  cleaned = cleaned
    .replace(/\b\d+\b/g, ' ')
    .replace(/\b(?:room|checkin|checkout|extend|payment|advance|days|hours|occupants|rupees|cash|upi|card|khata|full|paid|half|morning|am|pm|karo|karna|kardo|kar|do|de|dena|hai|hain|ko|ka|ki|ke|me|mein|se|par|for|with|and|the|a|an|please|bhai|bro|sir|madam|new|walkin|walk|in|out|guest|mobile|phone|number|no|rate|tariff|price|total|bill|jama|diya|mila|lelo|lena|batao|dikhao|kholo|check|couple|single|vacant|dues|collection|reservations)\b/gi, ' ')
    .replace(/(?:करो|करना|करदो|कर|दो|दे|देना|है|हैं|को|का|की|के|में|से|पर|भैया|भाई|सर|जी|नया|नई|एंट्री|गेस्ट|मोबाइल|फोन|नंबर|रेट|किराया|बिल|टोटल|पूरा|आधा|दिया|मिला|लेलो|लेना|बताओ|दिखाओ|खोलो|बुक|आया|आए|जा|रहे|छोड़|कितने|कितना|कौन|सा|आज|कल|और|नाम)/g, ' ')
    .replace(/[^A-Za-z\u0900-\u097F\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned.split(' ').filter((w) => w.length >= 2);
  if (words.length >= 1 && words.length <= 3) {
    return words
      .map((w) => (/^[a-zA-Z]+$/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w))
      .join(' ');
  }
  return '';
}

const LEARN_STOP_WORDS = new Set([
  'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'me', 'mein', 'se', 'par', 'pe',
  'the', 'a', 'an', 'is', 'are', 'to', 'of', 'in', 'for', 'please', 'bhai',
  'bro', 'sir', 'ji', 'karo', 'kar', 'do', 'de', 'dena', 'karna', 'kardo'
]);

function classifyWithLearnedBrain(rawText, brain) {
  if (!brain) return null;
  const cleanLower = String(rawText || '').trim().toLowerCase();
  if (!cleanLower) return null;

  // 1. Exact or high-overlap phrase match
  if (Array.isArray(brain.phrases) && brain.phrases.length > 0) {
    const exact = brain.phrases.find((p) => p.phrase === cleanLower);
    if (exact?.intent) return { intent: exact.intent, confidence: 1.0, source: 'phrase' };
  }

  // 2. Naive-Bayes token scoring using hotel's own daily-updated tokenWeights
  const weights = brain.tokenWeights || {};
  const tokens = cleanLower
    .replace(/\b\d+\b/g, ' ')
    .replace(/[^a-z\u0900-\u097F\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !LEARN_STOP_WORDS.has(t));

  if (tokens.length === 0) return null;

  const scores = {};
  let matchedTokens = 0;

  for (const tok of tokens) {
    const intentMap = weights[tok];
    if (!intentMap || typeof intentMap !== 'object') continue;
    const tokTotal = Object.values(intentMap).reduce((s, v) => s + (Number(v) || 0), 0);
    if (tokTotal <= 0) continue;
    matchedTokens++;
    for (const [intent, cnt] of Object.entries(intentMap)) {
      scores[intent] = (scores[intent] || 0) + (Number(cnt) || 0) / tokTotal;
    }
  }

  if (matchedTokens === 0) return null;

  let bestIntent = null;
  let bestScore = 0;
  for (const [intent, sc] of Object.entries(scores)) {
    const normScore = sc / matchedTokens;
    if (normScore > bestScore) {
      bestScore = normScore;
      bestIntent = intent;
    }
  }

  if (bestIntent && bestScore >= 0.55) {
    return { intent: bestIntent, confidence: Math.round(bestScore * 100) / 100, source: 'model' };
  }
  return null;
}

/**
 * Main Smart Intent + Entity Parser (Rules + Hotel's Self-Learned Naive-Bayes Model + Multi-Turn Memory)
 */
export function parseHotelVoiceCommand(rawTranscript, context = {}) {
  const {
    rooms = [],
    activeStays = [],
    hasPendingAction = false,
    learnedBrain = null,
    agentMemory = null
  } = context;
  const original = String(rawTranscript || '').trim();
  const norm = normalizeSpokenText(original);
  const lower = norm.toLowerCase();

  // 0. Voice Confirmation / Cancellation when an action card is awaiting confirmation
  if (hasPendingAction) {
    if (/^(?:haan|ha|han|yes|ok|okay|confirm|done|pakka|theek|thik|kar\s*do|kardo|proceed|submit|हाँ|हां|जी|ठीक|कन्फर्म)/i.test(original.trim())) {
      return { intent: 'CONFIRM', raw: original, norm };
    }
    if (/^(?:nahi|nahin|no|cancel|ruko|stop|mat\s*karo|नहीं|कैंसिल|रुको)/i.test(original.trim())) {
      return { intent: 'CANCEL', raw: original, norm };
    }
  }

  const roomNumber = extractRoomNumber(norm, rooms);
  const mobileNumber = extractMobile(norm);
  const paymentMethod = extractPaymentMethod(norm);
  const guestName = extractGuestName(original, norm, roomNumber, mobileNumber, activeStays);

  // Extract Duration (days / hours / morning 10 AM)
  let durationDays = null;
  let durationHours = null;
  const isMorningCheckout = /\b10\s*a\.?m\.?\b|subah\s*10|morning\s*checkout/i.test(original);

  const daysMatch = norm.match(/\b(\d{1,2})\s*days\b/i);
  if (daysMatch) durationDays = Math.max(1, Number(daysMatch[1]));
  const hrsMatch = norm.match(/\b(\d{1,2})\s*hours\b/i);
  if (hrsMatch) durationHours = Math.max(1, Number(hrsMatch[1]));

  // Extract Occupants
  let occupants = null;
  const occMatch = norm.match(/\b(\d{1,2})\s*occupants\b/i);
  if (occMatch) occupants = Math.max(1, Number(occMatch[1]));
  else if (/\bcouple\b/i.test(original)) occupants = 2;
  else if (/\bsingle\b/i.test(original)) occupants = 1;

  // Extract Amounts (Tariff / Total vs Advance / Payment)
  let totalAmount = null;
  let paidAmount = null;
  const isFullPaid = /\b(?:full\s*paid|full\s*payment|pura\s*(?:jama|paid|payment|diya)|poora\s*(?:jama|paid)|sab\s*jama)\b/i.test(original);
  const isHalfPaid = /\b(?:half\s*paid|aadha|adha|50\s*%)\b/i.test(original);

  // Explicit advance amount: "500 advance", "advance 500", "500 upi", "500 cash advance"
  const advBefore = norm.match(/\b(\d{2,6})\s*(?:rupees\s*)?(?:cash\s*|upi\s*|card\s*)?advance\b/i);
  const advAfter = norm.match(/\badvance\s*(?:rupees\s*)?(\d{2,6})\b/i);
  const payModeAmt = norm.match(/\b(\d{2,6})\s*(?:rupees\s*)?(?:cash|upi|card)\b/i);
  const rateAmt = norm.match(/\b(?:rate|tariff|price|total|bill|charge)\s*(?:rupees\s*)?(\d{3,6})\b/i)
    || norm.match(/\b(\d{3,6})\s*rupees\b/i);

  if (advBefore) paidAmount = Number(advBefore[1]);
  else if (advAfter) paidAmount = Number(advAfter[1]);

  if (rateAmt) totalAmount = Number(rateAmt[1]);

  if (!paidAmount && payModeAmt) {
    const val = Number(payModeAmt[1]);
    if (totalAmount && val !== totalAmount) paidAmount = val;
    else if (!totalAmount) paidAmount = val;
  }

  // Generic numeric money extraction fallback (numbers >= 100 that aren't roomNumber or mobile)
  const moneyNums = (norm.match(/\b\d{3,6}\b/g) || [])
    .map(Number)
    .filter((n) => String(n) !== roomNumber && (!mobileNumber || !mobileNumber.includes(String(n))));

  if (!totalAmount && moneyNums.length > 0) {
    // If two amounts spoken (e.g. "1800 500"), larger is tariff, smaller is advance
    if (moneyNums.length >= 2) {
      totalAmount = Math.max(moneyNums[0], moneyNums[1]);
      if (!paidAmount) paidAmount = Math.min(moneyNums[0], moneyNums[1]);
    } else if (!paidAmount) {
      totalAmount = moneyNums[0];
    }
  }

  // 1. INTENT: CHECK-OUT
  if (/\bcheckout\b/i.test(lower) || /\b(?:nikal|nikalna|khali\s*karo|khali\s*kar|depart|leaving)\b/i.test(original) || /(?:खाली\s*कर|छोड़\s*रहे|जा\s*रहे|निकल\s*रहे|बिल\s*फाइनल)/.test(original)) {
    return {
      intent: 'CHECK_OUT',
      raw: original,
      norm,
      entities: {
        roomNumber,
        guestName,
        paymentMethod: paymentMethod || 'Cash',
        paidAmount,
        isFullPaid
      }
    };
  }

  // 2. INTENT: EXTEND STAY
  if (/\bextend\b/i.test(lower) || /\b(?:badha|badhao|aur\s*ruk|stay\s*increase)\b/i.test(original) || /(?:बढ़ा|और\s*रुक|एक\s*दिन\s*और|कल\s*भी\s*रुक)/.test(original)) {
    return {
      intent: 'EXTEND_STAY',
      raw: original,
      norm,
      entities: {
        roomNumber,
        guestName,
        durationDays: durationDays || 1,
        extensionPayment: paidAmount || totalAmount || 0,
        paymentMethod: paymentMethod || 'Cash'
      }
    };
  }

  // 3. INTENT: COLLECT PAYMENT (on existing room)
  if (
    (/\bpayment\b|\badvance\b|\bjama\b|\bcollect\b|\breceive\b/i.test(lower)) &&
    !/\bcheckin\b/i.test(lower) &&
    (roomNumber || guestName) &&
    (paidAmount || totalAmount)
  ) {
    return {
      intent: 'COLLECT_PAYMENT',
      raw: original,
      norm,
      entities: {
        roomNumber,
        guestName,
        amount: paidAmount || totalAmount,
        paymentMethod: paymentMethod || 'Cash'
      }
    };
  }

  // 4. INTENT: CHECK-IN
  if (/\bcheckin\b/i.test(lower) || /\b(?:room\s*de\s*do|room\s*book|book\s*room|allot|new\s*entry|entry\s*karo)\b/i.test(original) || /(?:एंट्री\s*कर|कमरा\s*देना|कमरा\s*बुक|रूम\s*बुक|रूम\s*दे\s*दो|गेस्ट\s*आया)/.test(original)) {
    return {
      intent: 'CHECK_IN',
      raw: original,
      norm,
      entities: {
        roomNumber,
        guestName,
        mobileNumber,
        occupants,
        durationDays,
        durationHours,
        isMorningCheckout,
        totalAmount,
        paidAmount,
        isFullPaid,
        isHalfPaid,
        paymentMethod: paymentMethod || ''
      }
    };
  }

  // 5. INTENT: LIVE QUERIES
  if (/\bvacant\b/i.test(lower) && /\broom\b/i.test(lower)) {
    return { intent: 'QUERY_VACANT', raw: original, norm, entities: {} };
  }
  if (/\bcollection\b|\bcash\b|\bdrawer\b|\bkamai\b|\bhisab\b/i.test(lower) && !roomNumber) {
    return { intent: 'QUERY_COLLECTION', raw: original, norm, entities: {} };
  }
  if (/\bdues\b/i.test(lower)) {
    return { intent: 'QUERY_DUES', raw: original, norm, entities: {} };
  }
  if (/\barrivals?\b|\baaj\s*ki\s*booking\b|\btoday.*reservations?\b/i.test(lower) || /(?:आज\s*की\s*बुकिंग|कौन\s*आने\s*वाला|अराइवल)/.test(original)) {
    return { intent: 'QUERY_ARRIVALS', raw: original, norm, entities: {} };
  }
  if (roomNumber && (/\b(?:kaun|kon|who|status|detail|bill|kiska|kitna)\b/i.test(original) || /(?:कौन|स्टेटस|बिल|कितना|किसका|रुका)/.test(original))) {
    return { intent: 'QUERY_ROOM', raw: original, norm, entities: { roomNumber } };
  }

  // 6. INTENT: NAVIGATION
  if (/\b(?:kholo|open|dikhao|show|go\s*to|jao)\b/i.test(original)) {
    if (/\bdashboard\b/i.test(lower)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/dashboard', label: 'Dashboard' } };
    if (/\breservations\b/i.test(lower)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/reservations', label: 'Reservations' } };
    if (/\brestaurant\b/i.test(lower)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/restaurant', label: 'Restaurant POS' } };
    if (/\bregister\b/i.test(lower)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/register', label: 'Daily Register' } };
    if (/\broom\b/i.test(lower)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/rooms', label: 'Rooms View' } };
    if (/\bpayment\b/i.test(lower)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/payments', label: 'Payments' } };
    if (/\bcheckout\b|\bstays?\b/i.test(lower)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/checkouts', label: 'Active Stays & Checkouts' } };
  }

  // 7. SELF-LEARNED HOTEL BRAIN (Naive-Bayes + Learned Phrases)
  const learnedHit = classifyWithLearnedBrain(original, learnedBrain);
  if (learnedHit?.intent) {
    return {
      intent: learnedHit.intent,
      raw: original,
      norm,
      learnedMatch: true,
      confidence: learnedHit.confidence,
      entities: {
        roomNumber: roomNumber || agentMemory?.lastRoomNumber || '',
        guestName,
        mobileNumber,
        occupants,
        durationDays: durationDays || (learnedHit.intent === 'EXTEND_STAY' ? 1 : null),
        durationHours,
        isMorningCheckout,
        totalAmount,
        paidAmount,
        amount: paidAmount || totalAmount || 0,
        extensionPayment: paidAmount || totalAmount || 0,
        isFullPaid,
        isHalfPaid,
        paymentMethod: paymentMethod || (learnedHit.intent === 'CHECK_OUT' || learnedHit.intent === 'COLLECT_PAYMENT' ? 'Cash' : '')
      }
    };
  }

  // 8. MULTI-TURN FOLLOW-UP SLOT MERGING (True Conversational Agent Memory!)
  // If receptionist just started Check-In on Room 104 and now says "Rahul Sharma 2 din 1800 rupaye" or "500 UPI advance"
  if (
    agentMemory?.lastIntent === 'CHECK_IN' &&
    agentMemory?.lastDraft &&
    (guestName || mobileNumber || durationDays || durationHours || occupants || totalAmount || paidAmount || paymentMethod || isFullPaid || isHalfPaid || roomNumber)
  ) {
    const prev = agentMemory.lastDraft;
    return {
      intent: 'CHECK_IN',
      raw: original,
      norm,
      isFollowUp: true,
      entities: {
        roomNumber: roomNumber || prev.roomNumber || '',
        guestName: guestName || prev.guestName || '',
        mobileNumber: mobileNumber || prev.mobileNumber || '',
        occupants: occupants || prev.occupants || null,
        durationDays: durationDays || prev.durationDays || 1,
        durationHours: durationHours !== null ? durationHours : (prev.durationHours || 0),
        isMorningCheckout: isMorningCheckout || Boolean(prev.isMorningCheckout),
        totalAmount: totalAmount || prev.totalAmount || null,
        paidAmount: paidAmount !== null ? paidAmount : (isFullPaid || isHalfPaid ? null : prev.paidAmount),
        isFullPaid,
        isHalfPaid,
        paymentMethod: paymentMethod || prev.paymentMethod || ''
      }
    };
  }

  return {
    intent: 'UNKNOWN',
    raw: original,
    norm,
    entities: { roomNumber, guestName, mobileNumber, totalAmount, paidAmount, paymentMethod }
  };
}
