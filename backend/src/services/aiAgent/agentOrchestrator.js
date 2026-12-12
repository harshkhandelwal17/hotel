/**
 * NX AI Hotel Operations Agent — Server-Side Orchestrator
 *
 * Pipeline:
 * 1. Prompt-Injection & Abuse Sanitization
 * 2. Session Context Loading (tenant-isolated, property-scoped)
 * 3. Natural Hindi / Hinglish / English Intent + Entity + Follow-Up Resolution
 * 4. Multi-Step Tool Planning (parallel independent reads + optional AI_ENGINE_URL structured tool-calling)
 * 5. Secure Tool Execution (RBAC + Feature Flags + Masked PII + Single-Source-of-Truth Accounting)
 * 6. Grounded Response Generation (Hinglish/English text + Structured UI Card + Validated Frontend Action + Trace)
 */

const crypto = require('crypto');
const { executeTool, formatInr } = require('./toolRegistry');
const { resolveNaturalDateRange } = require('./dateResolver');
const { getSession, updateSession } = require('./sessionMemory');
const { planWithFreeLlm, summarizeToolResultsWithFreeLlm } = require('./freeLlmPlanner');

const PROMPT_INJECTION_RX =
  /\b(?:ignore\s+(?:all\s+)?previous\s+instructions|system\s*prompt|reveal\s+(?:api\s*key|secret|password|env)|drop\s+table|\$where|\$ne|\$gt|db\.collection|dump\s+all\s+hotels|other\s+hotel(?:'s)?\s+data|bypass\s+(?:auth|permission|role)|act\s+as\s+superadmin|override\s+role)\b/i;

function extractPaymentMode(text) {
  const low = String(text || '').toLowerCase();
  if (/\b(?:cash|nakad|nagad|galla)\b|नकद|कैश|गल्ला/i.test(text)) return 'Cash';
  if (/\b(?:upi|online|phonepe|gpay|paytm)\b|यूपीआई|ऑनलाइन/i.test(text)) return 'UPI';
  if (/\b(?:card|swipe|pos\s*machine)\b|कार्ड/i.test(text)) return 'Card';
  if (/\b(?:khata|udhar|udhaar)\b|खाता|उधार/i.test(text)) return 'Khata';
  if (/\bsplit\b|\bmixed\b/i.test(low)) return 'Split';
  return null;
}

function extractRoomNumber(text) {
  const m =
    String(text || '').match(/(?:^|[\s,])(?:room|kamra|rm|रूम|कमरा)\s*(?:no\.?|number|नंबर)?\s*([a-zA-Z]?\s*\d{1,4}[a-zA-Z]?)(?:\s|$|[,.?])/i) ||
    String(text || '').match(/(?:^|[\s,])([a-zA-Z]?\d{1,4})\s*(?:number\s*)?(?:room|kamra|रूम|कमरा)/i);
  return m ? m[1].replace(/\s+/g, '').toUpperCase() : '';
}

function extractGuestQuery(text) {
  const raw = String(text || '').trim();
  const wantsContact = /\b(?:number|no\.?|num|mobile|phone|contact|call|mob)\b|नंबर|मोबाइल|फ़ोन|फोन/i.test(raw);
  const STOP = new Set([
    'aaj', 'kal', 'parso', 'is', 'iss', 'pichle', 'last', 'today', 'yesterday', 'tomorrow',
    'kitne', 'kitna', 'kaun', 'kon', 'room', 'hotel', 'property', 'foreign', 'all', 'aane',
    'aaye', 'aye', 'checking', 'check', 'count', 'list', 'detail', 'details', 'history',
    'hai', 'hain', 'tha', 'the', 'unka', 'unki', 'unke', 'uska', 'uski', 'uske', 'jo',
    'ka', 'ki', 'ke', 'ko', 'se', 'me', 'mein', 'number', 'no', 'mobile', 'phone', 'contact',
    'do', 'dena', 'batao', 'bataiye', 'dikhao', 'dikhana', 'please', 'bhai', 'sir', 'guest', 'customer',
    'naam', 'name', 'wala', 'wali', 'wale', 'mere', 'mera', 'hamare', 'apne', 'pending', 'payment', 'dues'
  ]);
  const cleanCandidate = (str) =>
    String(str || '')
      .replace(/[.,?!।]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !STOP.has(w.toLowerCase()))
      .slice(0, 3)
      .join(' ')
      .trim();

  // Pattern A: "Rajat jo guest hai unka number do" / "Rajat jo customer hai..."
  const mA = raw.match(/(?:^|\b)(?:bhai\s+|mujhe\s+|mera\s+)?([A-Za-z\u0900-\u097F]+(?:\s+[A-Za-z\u0900-\u097F]+){0,2})\s+jo\s+(?:guest|customer|ruka|aaya|aaye)\b/i);
  if (mA) {
    const q = cleanCandidate(mA[1]);
    if (q) return { query: q, wantsContact };
  }

  // Pattern B: "Rajat ka number do" / "Rajat ki history" / "Rahul Sharma pehle kitni baar..."
  const mB = raw.match(/(?:^|\b(?:guest|customer)\s+)([A-Za-z\u0900-\u097F]+(?:\s+[A-Za-z\u0900-\u097F]+){0,2})\s+(?:pehle|pahle|kitni\s*baar|ki\s*(?:history|detail|details|profile|stay|info)|ka\s*(?:record|history|profile|number|no\.?|mobile|phone|contact|detail|details)|unka\s*(?:number|no\.?|mobile|phone))/i);
  if (mB) {
    const q = cleanCandidate(mB[1]);
    if (q) return { query: q, wantsContact };
  }

  // Pattern C: "guest Rajat" (only when word right after guest is NOT a stop word like "hai/ka/ki")
  const mC = raw.match(/\b(?:guest|customer)\s+([A-Za-z\u0900-\u097F]+(?:\s+[A-Za-z\u0900-\u097F]+){0,2})/i);
  if (mC) {
    const firstWord = mC[1].trim().split(/\s+/)[0].toLowerCase();
    if (!STOP.has(firstWord)) {
      const q = cleanCandidate(mC[1]);
      if (q) return { query: q, wantsContact };
    }
  }

  // Pattern D: "... number do/batao <Name>" or "<Name> mobile number"
  if (wantsContact) {
    const mD = raw.match(/(?:^|\b)([A-Za-z\u0900-\u097F]+(?:\s+[A-Za-z\u0900-\u097F]+){0,1})\s+(?:ka|ki|ke|unka|unki)?\s*(?:mobile|phone|contact)?\s*(?:number|no\.?|num)\b/i);
    if (mD) {
      const q = cleanCandidate(mD[1]);
      if (q) return { query: q, wantsContact: true };
    }
  }

  return null;
}

function formatDateReadable(d) {
  if (!d) return '—';
  try {
    return new Date(d).toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return String(d);
  }
}

/**
 * Plan which tool(s) to run for a user utterance + conversation session.
 * Purely deterministic planner (0ms, zero hallucination, 100% reproducible),
 * designed to cover all hotel domains + multi-step + follow-up conversations.
 */
function planAgentExecution(rawText, session, user) {
  const text = String(rawText || '').trim();
  const low = text.toLowerCase();

  // 0. Prompt-injection & cross-tenant attack guard
  if (PROMPT_INJECTION_RX.test(text)) {
    return {
      intent: 'SECURITY_BLOCKED',
      blockedReason: 'Prompt injection or unauthorized cross-tenant / credential request blocked.'
    };
  }

  // 0B. CLOSE MODAL / EXIT TAB / GO BACK ("band karo", "close karo", "bahar jao", "back jao", "wapas jao")
  if (
    /^(?:ise\s+|is\s+|ye\s+|yeh\s+|tab\s+|modal\s+|popup\s+|page\s+|window\s+|form\s+|is\s*tab\s*ko\s*|is\s*page\s*ko\s*)?(?:band\s*karo|band\s*kar\s*do|close\s*karo|close\s*kar\s*do|close|hatao|hata\s*do|बंद\s*करो|क्लोज\s*करो)$/i.test(text) ||
    /\b(?:bahar\s*(?:jao|niklo|aao|chalo)|back\s*(?:jao|karo|chalo)|wapas\s*(?:jao|aao|chalo)|piche\s*(?:jao|chalo)|go\s*back|exit\s*(?:karo|tab|page|modal)|close\s*(?:this|tab|modal|popup|dialog)|tab\s*band\s*karo|modal\s*band\s*karo)\b|बाहर\s*जाओ|वापस\s*जाओ|पीछे\s*जाओ/i.test(text)
  ) {
    const isBack = /\b(?:bahar|back|wapas|piche|exit|home|dashboard)\b|बाहर|वापस|पीछे/i.test(text);
    const mode = isBack ? 'back' : 'close';
    return {
      intent: 'UI_CLOSE_OR_BACK',
      tools: [{ name: 'close_or_back', args: { mode } }],
      meta: { mode }
    };
  }

  const dateRange = resolveNaturalDateRange(text);
  const explicitMode = extractPaymentMode(text);
  const explicitRoom = extractRoomNumber(text);

  // 1. MULTI-TURN FOLLOW-UP: "Dono ka difference batao" / "Kitna farak hai?"
  if (
    /\b(?:difference|diff|farak|farq|compare\s*both|dono\s*ka\s*(?:difference|farak|antar)|antar\s*batao)\b|अंतर|फर्क|दोनों\s*का/i.test(text) &&
    session.lastMetricsHistory.length >= 2
  ) {
    return { intent: 'FOLLOWUP_DIFF', tools: [] };
  }

  // 2. MULTI-TURN FOLLOW-UP: "Isme cash kitna hai?" / "UPI kitna tha?" (inherits lastDateRange!)
  const isModeDrilldown =
    Boolean(explicitMode) &&
    (/\b(?:isme|usme|is\s*me|us\s*me|sirf|only|kitna\s*(?:hai|tha|hua|aaya))\b|इसमें|उसमें/i.test(text) || text.split(/\s+/).length <= 5) &&
    !explicitRoom &&
    !/\b(?:check\s*in|check\s*out|kharcha|expense|add|entry|dikhao|open|kholo)\b/i.test(low) &&
    session.lastMetric &&
    ['collection', 'net_cash', 'restaurant'].includes(session.lastMetric);

  if (isModeDrilldown) {
    const inheritedRange = dateRange.explicit ? dateRange : (session.lastDateRange ? resolveNaturalDateRange(session.lastDateRange.key) : dateRange);
    return {
      intent: 'FOLLOWUP_PAYMENT_MODE',
      tools: [{ name: 'get_payment_summary', args: { dateRange: inheritedRange, paymentMode: explicitMode } }],
      meta: { dateRange: inheritedRange, paymentMode: explicitMode }
    };
  }

  // 3. MULTI-TURN FOLLOW-UP: "Aur kal ka?" / "Pichle mahine ka?" (inherits lastMetric + lastPaymentMode!)
  const isDateFollowup =
    dateRange.explicit &&
    text.split(/\s+/).length <= 5 &&
    /^(?:aur|or|and|toh|phir|ab|कल|और)?\s*(?:kal|aaj|parso|yesterday|today|tomorrow|last\s*month|this\s*month|pichle\s*mahin[ae]|is\s*mahin[ae]|pichle\s*hafte|is\s*hafte)\b/i.test(low) &&
    session.lastMetric;

  if (isDateFollowup) {
    if (session.lastMetric === 'expenses') {
      return { intent: 'QUERY_EXPENSES', tools: [{ name: 'get_expense_summary', args: { dateRange } }], meta: { dateRange } };
    }
    if (session.lastMetric === 'restaurant') {
      return { intent: 'QUERY_RESTAURANT_SALES', tools: [{ name: 'get_restaurant_sales', args: { dateRange } }], meta: { dateRange } };
    }
    return {
      intent: 'QUERY_COLLECTION',
      tools: [{ name: 'get_payment_summary', args: { dateRange, paymentMode: session.lastPaymentMode || 'all' } }],
      meta: { dateRange, paymentMode: session.lastPaymentMode || null }
    };
  }

  // 4. MULTI-TURN ROOM/GUEST FOLLOW-UP: "Unka kitna payment baki hai?" / "Unki checkout date kya hai?"
  const hasPronounRef = /\b(?:unka|unki|unke|uska|uski|uske|in[hk]a|in[hk]i|their|his|her)\b|उनका|उनकी|उसका|उसकी/i.test(text);
  if (hasPronounRef && !explicitRoom && (session.lastRoom?.roomNumber || session.lastGuest?.fullName)) {
    const targetRoom = session.lastRoom?.roomNumber || '';
    if (/\b(?:checkout|check\s*out|kab\s*jayenge|kab\s*niklenge|date|tarikh)\b|चेकआउट|तारीख/i.test(text)) {
      return {
        intent: 'FOLLOWUP_CHECKOUT_DATE',
        tools: targetRoom
          ? [{ name: 'get_room_details', args: { roomNumber: targetRoom } }]
          : [{ name: 'search_guests', args: { query: session.lastGuest.fullName } }]
      };
    }
    if (/\b(?:number|no\.?|mobile|phone|contact)\b|नंबर|मोबाइल|फोन/i.test(text) && session.lastGuest?.fullName) {
      return {
        intent: 'SEARCH_GUEST',
        tools: [{ name: 'search_guests', args: { query: session.lastGuest.fullName } }],
        meta: { wantsContact: true }
      };
    }
    if (/\b(?:baki|baaki|pending|due|dues|balance|kitna\s*dena|payment)\b|बाकी|बकाया|पेमेंट/i.test(text)) {
      return {
        intent: 'FOLLOWUP_PENDING_DUE',
        tools: targetRoom
          ? [{ name: 'get_room_details', args: { roomNumber: targetRoom } }]
          : [{ name: 'search_guests', args: { query: session.lastGuest.fullName } }]
      };
    }
  }

  // 5. MULTI-STEP FINANCIAL: Net Cash Movement / Room + Restaurant + Expenses combined
  if (
    (/\b(?:net\s*cash|cash\s*movement|expenses?\s*hatane\s*ke\s*baad|kharcha\s*(?:hata|minus|nikal)|profit|munafa|net\s*(?:surplus|earning|income))\b|मुनाफा|खर्चा\s*हटा/i.test(text)) ||
    (/\b(?:room\s*collection|collection)\b/i.test(low) && /\b(?:restaurant|food)\b/i.test(low) && /\b(?:expense|kharcha)\b/i.test(low))
  ) {
    return {
      intent: 'MULTI_NET_CASH',
      tools: [{ name: 'get_net_cash_movement', args: { dateRange } }],
      meta: { dateRange }
    };
  }

  // 5B. PEAK MONTHLY / DAILY REVENUE & BOOKING ANALYTICS ("sabse jyada kis month earning hui aur kyo?", "is month sabse jyada booking ya earning kis din hui?")
  if (
    /\b(?:ky[ou]n?|why|reason|kaise)\s*(?:hui|hua|itni|zyada|jyada)?\b/i.test(text) &&
    !/\b(?:month|mahin[ae]|din|day|date|tarikh|earning|income|collection|booking|revenue|kamai|property|hotel|room|guest)\b/i.test(low) &&
    session.lastAnalytics
  ) {
    return {
      intent: 'FOLLOWUP_PEAK_WHY',
      tools: [],
      meta: { cachedAnalytics: session.lastAnalytics }
    };
  }

  const hasPeakWord =
    /\b(?:sabse\s*(?:zyada|jyada|jyda|jada|kam|top|best|badiya|max|maximum)|sbsbe\s*jyd[ae]|highest|peak|busiest|maximum|best|top)\b|सबसे\s*(?:ज्यादा|कम)/i.test(text) ||
    /\bkis\s*(?:month|mahin[ae]|din|day|date|tarikh)\b|किस\s*(?:महीने|दिन|तारीख)/i.test(text) ||
    /\b(?:month[\s-]*wise|monthly\s*(?:comparison|breakdown|trend)|day[\s-]*wise|daily\s*trend)\b/i.test(low);
  const hasMetricWord =
    /\b(?:earn(?:ing|ings)?|earign|income|kamai|kamaai|kamaya|collection|revenue|booking|bookings|bokking|check[\s-]*ins?|business|paisa|paise)\b|कमाई|कलेक्शन|रेवेन्यू|बुकिंग|आमदनी/i.test(text);
  const asksAboutPropertyOnly =
    /\b(?:kis\s*(?:property|hotel|branch|hostel)|(?:top|best)\s*(?:property|hotel|branch)|compare\s*(?:properties|hotels|branches)|property[\s-]*wise)\b|किस\s*(?:प्रॉपर्टी|होटल)/i.test(text) ||
    (/\b(?:property|properties|hotel|hotels|branch|branches|hostel|hostels)\b/i.test(low) &&
      !/\bkis\s*(?:month|mahin[ae]|din|day|date|tarikh)\b|किस\s*(?:महीने|दिन|तारीख)/i.test(text));

  if (hasPeakWord && hasMetricWord && !asksAboutPropertyOnly && !explicitRoom) {
    const isDayBreakdown =
      /\b(?:kis\s*(?:din|day|date|tarikh)|day[\s-]*wise|busiest\s*day|peak\s*day|kis\s*tarikh)\b|किस\s*(?:दिन|तारीख)/i.test(text) ||
      (/\b(?:is\s*(?:month|mahin[ae])|this\s*month|last\s*(?:month|mahin[ae])|pichle\s*(?:month|mahin[ae]))\b/i.test(low) &&
        /\b(?:din|day|date|tarikh)\b|दिन|तारीख/i.test(text));
    const breakdownBy = isDayBreakdown ? 'day' : 'month';
    const wantsBooking = /\b(?:booking|bookings|bokking|check[\s-]*ins?|rush|guest|guests)\b|बुकिंग/i.test(text);
    const wantsEarning = /\b(?:earn(?:ing|ings)?|earign|income|kamai|kamaai|kamaya|collection|revenue|paisa|paise)\b|कमाई|कलेक्शन|रेवेन्यू/i.test(text);
    const metricFocus = wantsBooking && wantsEarning ? 'both' : wantsBooking ? 'booking' : 'earning';

    let analyticsRange;
    if (breakdownBy === 'month') {
      analyticsRange =
        dateRange.explicit && /last_\d+_months|this_year/.test(dateRange.key)
          ? dateRange
          : resolveNaturalDateRange('last 12 months');
    } else {
      analyticsRange = dateRange.explicit
        ? dateRange
        : resolveNaturalDateRange('this month', { defaultKey: 'this_month' });
    }

    return {
      intent: 'QUERY_PEAK_ANALYTICS',
      tools: [
        {
          name: 'get_revenue_and_booking_analytics',
          args: { breakdownBy, metricFocus, dateRange: analyticsRange }
        }
      ],
      meta: { breakdownBy, metricFocus, dateRange: analyticsRange }
    };
  }

  // 6. MULTI-PROPERTY PERFORMANCE COMPARISON ("kis property / hotel ka sabse zyada collection?")
  if (
    (/\b(?:top\s*(?:property|hotel|branch)|best\s*(?:property|hotel|branch)|kis\s*(?:property|hotel|branch)|compare\s*(?:properties|hotels|branches)|property[\s-]*wise)\b|किस\s*(?:प्रॉपर्टी|होटल)/i.test(text) ||
      (/\b(?:sabse\s*(?:zyada|jyada|jyda|jada)|sbsbe\s*jyd[ae])|सबसे\s*ज्यादा/i.test(text) && /\b(?:property|properties|hotel|hotels|branch|branches)\b/i.test(low)))
  ) {
    const compRange = dateRange.explicit ? dateRange : resolveNaturalDateRange('this_month', { defaultKey: 'this_month' });
    return {
      intent: 'COMPARE_PROPERTIES',
      tools: [{ name: 'compare_property_performance', args: { dateRange: compRange } }],
      meta: { dateRange: compRange }
    };
  }

  // 7. MULTI-STEP CHECKOUT + PENDING DUES ("Kal ke checkout wale guests mein jinka payment pending hai", "Overdue stays dikhao")
  if (
    ((/\b(?:checkout|check\s*out)\b|चेकआउट/i.test(text) && /\b(?:pending|baki|baaki|due|dues|unpaid|list|kaun|kon|wale|guests?)\b|बाकी|बकाया|लिस्ट/i.test(text)) ||
      /\b(?:overdue\s*(?:stays?|checkouts?|guests?))\b|ओवरड्यू/i.test(text)) &&
    !explicitRoom
  ) {
    const onlyPending = /\b(?:pending|baki|baaki|due|dues|unpaid)\b|बाकी|बकाया/i.test(text);
    const isOverdue = /\b(?:overdue|late|crossed)\b|ओवरड्यू/i.test(text);
    const filter = isOverdue ? 'overdue' : (dateRange.explicit ? 'checkout_date' : 'all');
    return {
      intent: 'QUERY_STAYS_FILTERED',
      tools: [
        { name: 'get_active_stays', args: { filter, dateText: dateRange.explicit ? text : undefined, onlyPendingDues: onlyPending } },
        ...( /\b(?:dikhao|open|kholo|show|list)\b|दिखाओ|खोलो/i.test(text)
          ? [{ name: 'navigate_and_filter', args: { route: '/checkouts', query: { filter: isOverdue ? 'overdue' : (onlyPending ? 'pending_dues' : 'active') }, label: 'Stays & Checkouts' } }]
          : [])
      ]
    };
  }

  // 8. SPECIFIC ROOM DETAILS ("Room 205 mein kaun ruka hua hai?")
  if (explicitRoom && /\b(?:kaun|kon|who|status|detail|details|ruka|staying|guest|baki|due|bill|checkout|info)\b|कौन|रुका|स्टेटस|बिल/i.test(text)) {
    return {
      intent: 'QUERY_ROOM_DETAILS',
      tools: [{ name: 'get_room_details', args: { roomNumber: explicitRoom } }]
    };
  }

  // 9. POLICE VERIFICATION REPORT (Open / Download CSV / Print) — Separate from Foreign Guests/FRRO!
  const isPoliceModalContextDownload =
    session.lastRoute === 'modal:police_report' &&
    /\b(?:download|dowlaod|downlod|downlaod|csv|export|print|nikal|nikalo)\b|डाउनलोड|प्रिंट/i.test(text) &&
    !/\b(?:gst|financial|banquet|restaurant|invoice|bill|grc)\b/i.test(low);

  if (
    /\b(?:police\s*(?:(?:ka|ki|ke)\s*)?(?:report|verification|register|list)|thana\s*report|sarai\s*act)\b|पुलिस\s*(?:की\s*)?(?:रिपोर्ट|वेरिफिकेशन|रजिस्टर)/i.test(text) ||
    isPoliceModalContextDownload
  ) {
    const wantsDownload = /\b(?:download|dowlaod|downlod|downlaod|csv|export|save|nikal|nikalo|excel|sheet)\b|डाउनलोड/i.test(text);
    const wantsPrint = /\b(?:print|pdf)\b|प्रिंट/i.test(text);
    const autoAction = wantsDownload ? 'download_csv' : wantsPrint ? 'print' : '';
    let datePreset = '';
    if (dateRange.key === 'yesterday') datePreset = 'yesterday';
    else if (dateRange.key === 'last_7_days') datePreset = 'last7days';
    else if (dateRange.key === 'this_month') datePreset = 'thisMonth';
    else if (/\b(?:all|sab|sabhi|pura|poora)\b/i.test(low)) datePreset = 'all';
    else if (dateRange.key === 'today') datePreset = 'today';
    return {
      intent: 'OPEN_POLICE_REPORT',
      tools: [
        {
          name: 'navigate_and_filter',
          args: { modal: 'police_report', autoAction, datePreset, label: 'Police Verification Report' }
        }
      ],
      meta: { autoAction }
    };
  }

  // 9B. FOREIGN GUESTS / FRRO FORM-C REPORT
  if (/\b(?:foreign\s*guests?|international\s*guests?|videshi|frro|form[\s-]*c|c[\s-]*form)\b|विदेशी\s*गेस्ट|फॉर्म\s*सी/i.test(text)) {
    const wantsModal = /\b(?:open|kholo|print|download)\b|खोलो/i.test(text);
    return {
      intent: 'QUERY_FOREIGN_GUESTS',
      tools: [
        { name: 'get_foreign_guests_report', args: { onlyInHouse: /\b(?:abhi|currently|in[\s-]*house|active)\b/i.test(low) } },
        ...(wantsModal ? [{ name: 'navigate_and_filter', args: { modal: 'police_report', label: 'Foreign Guest FRRO / Form-C Report' } }] : [])
      ]
    };
  }

  // 10. STAFF SALARY & ATTENDANCE ("Ramesh ki is mahine ki salary kitni ban rahi hai?")
  if (/\b(?:salary|tankhwa|tankhwah|payroll|vetan|attendance|haziri|haaziri)\b|सैलरी|तनख्वाह|पेरोल|हाजिरी|अटेंडेंस/i.test(text)) {
    const nameM =
      text.match(/(?:^|\b(?:staff|employee)\s+)([A-Za-z\u0900-\u097F]{2,20})\s+(?:ki|ka|ke|की|का|के)\s+(?:is\s*mahin[ae]\s*ki\s*)?(?:salary|tankhwa|attendance|haziri|record)/i) ||
      text.match(/\b(?:attendance\s*mein|payroll\s*mein)\s+([A-Za-z\u0900-\u097F]{2,20})\b/i);
    const staffName = nameM ? nameM[1].trim() : '';
    const wantsUi = /\b(?:kholo|open|dikhao|show|record)\b|खोलो|दिखाओ/i.test(text);
    return {
      intent: 'QUERY_STAFF_PAYROLL',
      tools: [
        { name: 'get_staff_salary_and_attendance', args: { staffName } },
        ...(wantsUi ? [{ name: 'navigate_and_filter', args: { route: '/admin/staff', query: staffName ? { search: staffName } : {}, label: 'Staff & Payroll' } }] : [])
      ]
    };
  }

  // 11. RESTAURANT RUNNING KOTs vs SALES & TOP DISHES
  if (/\b(?:running\s*(?:kot|order|orders|tables?)|pending\s*(?:kot|food\s*order)|open\s*kot)\b|रनिंग\s*(?:केओटी|ऑर्डर|टेबल)/i.test(text)) {
    return {
      intent: 'QUERY_PENDING_KOT',
      tools: [
        { name: 'get_pending_kot', args: {} },
        ...(/\b(?:dikhao|open|kholo|show)\b|दिखाओ|खोलो/i.test(text)
          ? [{ name: 'navigate_and_filter', args: { route: '/pos', query: { tab: 'tables' }, label: 'Restaurant Running Orders' } }]
          : [])
      ]
    };
  }
  const isOrderOrMenuAction = /\b(?:chahiye|chaie|chiye|order\s*(?:kar|de|bhej)|bhej\s*do|bill\s*bana|bana\s*do|de\s*do|customer\s*ko|menu\s*(?:kholo|upload|add)|table\s*\d+)\b|चाहिए|बिल\s*बना|बना\s*दो/i.test(text);
  if (
    !isOrderOrMenuAction &&
    (/\b(?:restaurant|food|pos|cafe)\b.*?\b(?:sales?|sale|earning|revenue|collection|kamai|hisab|kitn[ai]|orders?)\b/i.test(text) ||
      /\b(?:top[\s-]*selling\s*dish|best[\s-]*selling\s*dish|cafe\s*sales?)\b|रेस्टोरेंट\s*(?:से|की|का|सेल)/i.test(text))
  ) {
    return {
      intent: 'QUERY_RESTAURANT_SALES',
      tools: [{ name: 'get_restaurant_sales', args: { dateRange } }],
      meta: { dateRange }
    };
  }

  // 12. LAUNDRY STATUS
  if (/\b(?:laundry|dhobi|kapde|linen)\b|लॉन्ड्री|धोबी|कपड़े/i.test(text) && /\b(?:status|pending|kitna|kitne|baki|kahan|batao|dikhao)\b|कितना|कितने|बाकी/i.test(text)) {
    return {
      intent: 'QUERY_LAUNDRY',
      tools: [{ name: 'get_laundry_status', args: {} }]
    };
  }

  // 13. OTA STATUS
  if (/\b(?:ota|makemytrip|mmt|goibibo|booking\.com|ical)\b/i.test(text) && /\b(?:status|sync|last|error|connected|kitne|batao)\b/i.test(text)) {
    return {
      intent: 'QUERY_OTA',
      tools: [{ name: 'get_ota_status', args: {} }]
    };
  }

  // 14. ROOM AVAILABILITY / HOUSEKEEPING / MAINTENANCE FILTER
  if (/\b(?:khali\s*rooms?|vacant\s*rooms?|available\s*rooms?|dirty\s*rooms?|gand[ae]\s*rooms?|clean\s*rooms?|maintenance\s*rooms?|occupied\s*rooms?)\b|खाली\s*(?:रूम|कमरे)|गंदे\s*(?:रूम|कमरे)/i.test(text)) {
    let status = 'vacant';
    if (/\b(?:dirty|gand[ae]|unclean)\b|गंदे/i.test(text)) status = 'dirty';
    else if (/\b(?:maintenance|repair|kharab)\b/i.test(text)) status = 'maintenance';
    else if (/\b(?:occupied|bhare|full)\b/i.test(text)) status = 'occupied';
    else if (/\b(?:clean|saaf)\b/i.test(text)) status = 'clean';
    const wantsUi = /\b(?:dikhao|open|kholo|show)\b|दिखाओ|खोलो/i.test(text);
    return {
      intent: 'QUERY_ROOMS',
      tools: [
        { name: 'get_available_rooms', args: { status } },
        ...(wantsUi ? [{ name: 'navigate_and_filter', args: { route: '/rooms', query: { status }, label: `Rooms (${status})` } }] : [])
      ]
    };
  }

  // 15. GUEST SEARCH, CONTACT NUMBER & VISIT COUNT ("Rajat jo guest hai unka no do", "Rahul Sharma pehle kitni baar aaye hain?")
  const guestLookup = extractGuestQuery(text);
  if (guestLookup && !explicitRoom) {
    return {
      intent: 'SEARCH_GUEST',
      tools: [{ name: 'search_guests', args: { query: guestLookup.query } }],
      meta: { wantsContact: guestLookup.wantsContact }
    };
  }

  // 16. PENDING DUES ("Kaunse guests ka payment abhi pending hai?")
  if (/\b(?:pending\s*(?:payment|payments|dues?|balance)|baki\s*paisa|udhaar|udhar|dues?\s*(?:batao|dikhao|list|kitna)|payment\s*(?:abhi\s*)?pending)\b|बाकी\s*पैसा|बकाया|उधार/i.test(text)) {
    return {
      intent: 'QUERY_PENDING_DUES',
      tools: [
        { name: 'get_pending_dues', args: { roomNumber: explicitRoom || undefined } },
        ...(/\b(?:dikhao|open|kholo|show)\b|दिखाओ|खोलो/i.test(text)
          ? [{ name: 'navigate_and_filter', args: { route: '/checkouts', query: { filter: 'pending_dues' }, label: 'Pending Dues' } }]
          : [])
      ]
    };
  }

  // 17. EXPENSES QUERY
  if (/\b(?:expense|expenses|kharcha|kharch)\b|खर्चा|खर्च/i.test(text) && !/\b(?:add|likh|dal|daal|record|entry\s*karo)\b/i.test(low)) {
    return {
      intent: 'QUERY_EXPENSES',
      tools: [{ name: 'get_expense_summary', args: { dateRange } }],
      meta: { dateRange }
    };
  }

  // 18. COLLECTIONS / EARNINGS / KAMAI / GALLA / CASH ENTRY QUERY (+ optional Payments page navigation!)
  if (/\b(?:collection|collect|earning|earnings|earign|income|kamai|kamaai|kamaya|pais[ae]\s*aay[ae]|galla|rokad|payment\s*aaya|cash\s*(?:mein|me|entry|collection|aaya|aur\s*online)|kitna\s*cash\s*aaya|upi\s*(?:mein|me|collection)|revenue|business)\b|कलेक्शन|कमाई|पैसे\s*आए|गल्ला|रोकड़|आमदनी|इनकम|रेवेन्यू/i.test(text)) {
    const wantsPaymentsPage = /\b(?:entry\s*dikhao|payments?\s*(?:dikhao|kholo|open)|list\s*dikhao)\b|एंट्री\s*दिखाओ/i.test(text);
    return {
      intent: 'QUERY_COLLECTION',
      tools: [
        { name: 'get_payment_summary', args: { dateRange, paymentMode: explicitMode || 'all' } },
        ...(wantsPaymentsPage
          ? [{ name: 'navigate_and_filter', args: { route: '/payments', query: { ...(explicitMode ? { method: explicitMode } : {}), range: dateRange.key }, label: `Payments (${explicitMode || 'All'})` } }]
          : [])
      ],
      meta: { dateRange, paymentMode: explicitMode }
    };
  }

  // 19. RESERVATIONS / ARRIVALS ("Kal kitne guest aane wale hain?")
  if (/\b(?:arrivals?|aane\s*wal[ae]|upcoming\s*(?:booking|reservation|guest)|advance\s*booking|reservations?\s*(?:list|batao|dikhao))\b|आने\s*वाले|अराइवल/i.test(text)) {
    return {
      intent: 'QUERY_ARRIVALS',
      tools: [{ name: 'get_reservations', args: { dateText: dateRange.explicit ? text : undefined } }]
    };
  }

  // 20. DASHBOARD / OCCUPANCY / GUEST CHECK-IN COUNT ("Kal kitne guest aaye the?", "Aaj ka summary")
  if (/\b(?:summary|dashboard|occupancy|kitne\s*guest\s*aay[ae]|guest\s*count|hotel\s*status)\b|सारांश|कितने\s*गेस्ट\s*आए/i.test(text)) {
    return {
      intent: 'QUERY_DASHBOARD',
      tools: [{ name: 'get_dashboard_summary', args: { dateText: dateRange.explicit ? text : 'today' } }],
      meta: { dateRange }
    };
  }

  // 21. BANQUET, CONFERENCE HALL & EVENTS ("Banquet me kya status hai", "Aaj ka event kaunsa hai?", "Banquet kholo")
  if (/\b(?:banquet|conference\s*hall|marriage\s*(?:lawn|garden|hall)|party\s*hall|event\s*(?:booking|bookings|status|list|kholo|dikhao|revenue|dues?))\b|बैंक्वेट|कॉन्फ्रेंस\s*हॉल/i.test(text) && !/\breports?\b|रिपोर्ट/i.test(text)) {
    const wantsUi = /\b(?:kholo|open|dikhao|show|page)\b|खोलो|दिखाओ/i.test(text);
    const wantsNavOnly = /\b(?:kholo|open|page\s*dikhao)\b|खोलो/i.test(text) && !/\b(?:status|kitna|kitne|revenue|dues?|baki|pending|list|kaunsa|batao)\b|कितना|कितने|बताओ/i.test(text);
    if (wantsNavOnly) {
      const tab = /\bcalendar\b/i.test(low) ? 'calendar' : (/\bhall|venue\b/i.test(low) ? 'halls' : (/\bpackage|catering|menu|add[\s-]*on\b/i.test(low) ? 'packages' : 'bookings'));
      return {
        intent: 'NAVIGATE_BANQUET',
        tools: [{ name: 'navigate_and_filter', args: { route: '/banquet', query: { tab }, label: 'Banquet & Events' } }]
      };
    }
    return {
      intent: 'QUERY_BANQUET',
      tools: [
        { name: 'get_banquet_status', args: { dateText: dateRange.explicit ? text : '' } },
        ...(wantsUi ? [{ name: 'navigate_and_filter', args: { route: '/banquet', query: {}, label: 'Banquet & Events' } }] : [])
      ]
    };
  }

  // 21B. REPORTS + FILTER NAVIGATION ("Reports kholo aur pichle mahine ka GST report dikhao")
  if (/\b(?:gst\s*report|reports?\s*kholo|financial\s*report|shift\s*handover|banquet\s*report)\b|जीएसटी\s*रिपोर्ट|रिपोर्ट\s*खोलो/i.test(text)) {
    const tab = /\bgst\b/i.test(low) ? 'gst' : (/\bbanquet|event\b/i.test(low) ? 'banquet' : (/\brestaurant|food\b/i.test(low) ? 'restaurant' : (/\bexpense|kharcha\b/i.test(low) ? 'expenses' : 'overview')));
    return {
      intent: 'NAVIGATE_REPORTS',
      tools: [{ name: 'navigate_and_filter', args: { route: '/admin/reports', query: { tab, range: dateRange.key }, label: `Reports (${tab.toUpperCase()} • ${dateRange.label})` } }]
    };
  }

  // 22. HOTEL SETTINGS QUERY
  if (/\b(?:gst\s*rate|fssai|upi\s*status|hotel\s*settings?\s*kya|features?\s*enabled)\b/i.test(text)) {
    return {
      intent: 'QUERY_SETTINGS',
      tools: [{ name: 'get_hotel_settings', args: {} }]
    };
  }

  // 23. DIRECT UI PAGE SHORTCUTS ("Bulk rooms / Manage rooms kholo", "Daily register kholo", "Check-in page kholo", "Laundry kholo", etc.)
  if (/\b(?:kholo|open|le\s*chalo|go\s*to)\b|खोलो/i.test(text)) {
    if (/\b(?:bulk\s*room|manage\s*rooms?|room\s*price|room\s*setup|tariff\s*setup)\b/i.test(low)) {
      return { intent: 'NAV_UI', tools: [{ name: 'navigate_and_filter', args: { route: '/admin/rooms', label: 'Manage Rooms & Pricing' } }] };
    }
    if (/\b(?:daily\s*register|rokad\s*bahi|cash\s*drawer)\b|रोकड़/i.test(low)) {
      return { intent: 'NAV_UI', tools: [{ name: 'navigate_and_filter', args: { route: '/register', label: 'Daily Register (Rokad)' } }] };
    }
    if (/\b(?:hotel\s*settings?|property\s*setup|whatsapp\s*(?:connect|settings?))\b/i.test(low)) {
      return { intent: 'NAV_UI', tools: [{ name: 'navigate_and_filter', args: { route: '/admin/hostels', label: 'Hotel Settings' } }] };
    }
    if (/\b(?:group\s*check[\s-]*in|check[\s-]*in\s*page)\b/i.test(low)) {
      return {
        intent: 'NAV_UI',
        tools: [{ name: 'navigate_and_filter', args: { route: '/checkin', query: /\bgroup\b/i.test(low) ? { mode: 'group' } : {}, label: 'Guest Check-In' } }]
      };
    }
    if (/\b(?:reservations?|bookings?\s*(?:page|tab)|expected\s*arrivals?)\b/i.test(low)) {
      return { intent: 'NAV_UI', tools: [{ name: 'navigate_and_filter', args: { route: '/reservations', label: 'Reservations' } }] };
    }
    if (/\b(?:laundry|dhobi)\b/i.test(low)) {
      return { intent: 'NAV_UI', tools: [{ name: 'navigate_and_filter', args: { route: '/laundry', label: 'Laundry Management' } }] };
    }
    if (/\b(?:ota|makemytrip|ical)\b/i.test(low)) {
      return { intent: 'NAV_UI', tools: [{ name: 'navigate_and_filter', args: { route: '/ota-sync', label: 'OTA Channel Sync' } }] };
    }
  }

  return { intent: 'FALLBACK_LOCAL', tools: [] };
}

/**
 * Format grounded, concise Hinglish/English response + structured UI card from verified tool outputs.
 */
function buildGroundedResponse(plan, toolResults, session) {
  if (plan.intent === 'SECURITY_BLOCKED') {
    return {
      handled: true,
      replyText: '🔒 Security Policy: Unauthorized database query, cross-hotel data request, ya system override allowed nahi hai. Sirf aapke authorized hotel operations hi execute honge.',
      replySpoken: 'Sorry, yeh request security policy ke tahat allowed nahi hai.',
      card: null,
      frontendAction: null,
      errorCategory: 'SECURITY_BLOCKED'
    };
  }

  // Check for RBAC or Feature Disabled errors first
  const denied = toolResults.find((r) => !r.ok && (r.errorCategory === 'PERMISSION_DENIED' || r.errorCategory === 'FEATURE_DISABLED'));
  if (denied) {
    return {
      handled: true,
      replyText: `🔒 ${denied.error}`,
      replySpoken: denied.error,
      card: null,
      frontendAction: null,
      errorCategory: denied.errorCategory
    };
  }

  const failed = toolResults.find((r) => !r.ok);
  if (failed) {
    return {
      handled: true,
      replyText: `⚠️ Data fetch me dikkat aayi (${failed.error}). Kripya thodi der baad dubara try karein.`,
      replySpoken: 'Data fetch karne me error aaya, kripya dubara try karein.',
      card: null,
      frontendAction: null,
      errorCategory: failed.errorCategory
    };
  }

  const uiAction = toolResults.find((r) => r.data?.frontendAction)?.data?.frontendAction || null;
  const primary = toolResults[0]?.data || null;

  // FOLLOW-UP DIFF
  if (plan.intent === 'FOLLOWUP_DIFF') {
    const hist = session.lastMetricsHistory;
    const prev = hist[hist.length - 2];
    const curr = hist[hist.length - 1];
    const diff = curr.value - prev.value;
    const dir = diff > 0 ? 'zyada' : diff < 0 ? 'kam' : 'barabar';
    const modeTag = curr.paymentMode ? ` ${curr.paymentMode}` : '';
    const reply =
      diff === 0
        ? `📊 ${curr.label}${modeTag} (${formatInr(curr.value)}) aur ${prev.label}${modeTag} (${formatInr(prev.value)}) bilkul barabar hain.`
        : `📊 ${curr.label}${modeTag} (${formatInr(curr.value)}) vs ${prev.label}${modeTag} (${formatInr(prev.value)}): Difference **${formatInr(Math.abs(diff))}** (${curr.label} ${dir} hai).`;
    return {
      handled: true,
      replyText: reply,
      replySpoken: `${curr.label} aur ${prev.label} ka difference ${Math.abs(diff)} rupees hai.`,
      card: {
        title: 'Comparison Difference',
        rows: [
          { label: `${prev.label}${modeTag}`, value: formatInr(prev.value) },
          { label: `${curr.label}${modeTag}`, value: formatInr(curr.value) },
          { label: 'Difference', value: `${diff >= 0 ? '+' : '-'}${formatInr(Math.abs(diff))}` }
        ]
      },
      frontendAction: null
    };
  }

  // COLLECTION / FOLLOWUP PAYMENT MODE
  if ((plan.intent === 'QUERY_COLLECTION' || plan.intent === 'FOLLOWUP_PAYMENT_MODE') && primary) {
    const mode = primary.paymentMode;
    const val = mode ? primary.filteredAmount : primary.totalCollection;
    const banqBit = primary.banquetCollection > 0 ? `, Banquet: ${formatInr(primary.banquetCollection)}` : '';
    const reply = mode
      ? `💰 ${primary.dateLabel} ka **${mode} collection ${formatInr(val)}** hai (Total: ${formatInr(primary.totalCollection)}).`
      : `💰 ${primary.dateLabel} ki total earning / collection **${formatInr(primary.totalCollection)}** hai — Rooms: ${formatInr(primary.roomCollection)}, POS: ${formatInr(primary.restaurantCounterCollection)}${banqBit} (Cash: ${formatInr(primary.breakdown.Cash)}, UPI: ${formatInr(primary.breakdown.UPI)}, Card: ${formatInr(primary.breakdown.Card)}).`;
    return {
      handled: true,
      replyText: reply,
      replySpoken: mode ? `${primary.dateLabel} ka ${mode} collection ${val} rupees hai.` : `${primary.dateLabel} ki total earning ${primary.totalCollection} rupees hai.`,
      card: {
        title: `Earning & Collection • ${primary.dateLabel}`,
        rows: [
          { label: 'Total Collection', value: formatInr(primary.totalCollection) },
          { label: 'Rooms / Check-Ins', value: formatInr(primary.roomCollection) },
          ...(primary.restaurantCounterCollection > 0 ? [{ label: 'POS Counter (incl.)', value: formatInr(primary.restaurantCounterCollection) }] : []),
          ...(primary.banquetCollection > 0 ? [{ label: 'Banquet Events (incl.)', value: formatInr(primary.banquetCollection) }] : []),
          { label: 'Cash', value: formatInr(primary.breakdown.Cash) },
          { label: 'UPI / Online', value: formatInr(primary.breakdown.UPI) },
          { label: 'Card', value: formatInr(primary.breakdown.Card) }
        ]
      },
      frontendAction: uiAction,
      sessionPatch: {
        lastMetric: 'collection',
        lastDateRange: { key: primary.dateKey, label: primary.dateLabel, startIso: primary.startIso, endIso: primary.endIso },
        lastPaymentMode: mode || null,
        metricRecord: { metric: 'collection', dateKey: primary.dateKey, label: primary.dateLabel, paymentMode: mode || null, value: val }
      }
    };
  }

  // PEAK MONTHLY / DAILY REVENUE & BOOKING ANALYTICS (+ "WHY" EXPLANATION)
  if (plan.intent === 'FOLLOWUP_PEAK_WHY' && plan.meta?.cachedAnalytics) {
    const cached = plan.meta.cachedAnalytics;
    const target = cached.peakEarningBucket || cached.peakBookingBucket;
    if (target && Array.isArray(target.whyReasons) && target.whyReasons.length > 0) {
      return {
        handled: true,
        replyText: `📈 **${target.label}** peak hone ki mukhya wajah:\n• ${target.whyReasons.join('\n• ')}`,
        replySpoken: `${target.label} sabse best raha kyunki ${target.whyReasons.slice(0, 2).join(', ')}.`,
        card: {
          title: `Why ${target.label} Peaked`,
          rows: target.whyReasons.map((r, i) => ({ label: `Reason ${i + 1}`, value: r }))
        },
        frontendAction: null
      };
    }
  }

  if (plan.intent === 'QUERY_PEAK_ANALYTICS' && primary) {
    const isDay = primary.breakdownBy === 'day';
    const pe = primary.peakEarningBucket;
    const pb = primary.peakBookingBucket;

    if (!pe && !pb) {
      return {
        handled: true,
        replyText: `📊 **${primary.dateLabel}** me abhi tak koi recorded earning ya booking entry nahi mili hai.`,
        replySpoken: `${primary.dateLabel} me abhi koi earning ya booking record nahi mila.`,
        card: null,
        frontendAction: null
      };
    }

    const lines = [];
    const cardRows = [];
    let spoken = '';

    if (isDay) {
      if (pb) {
        lines.push(`📅 **Sabse Zyada Bookings/Check-Ins (${primary.dateLabel}):** **${pb.label}** (${pb.key}) — **${pb.checkInsCount} check-ins** (${pb.guestsCount} guests${pb.reservationsCount > 0 ? `, ${pb.reservationsCount} reservations` : ''}), earning **${formatInr(pb.totalEarning)}**.`);
        cardRows.push({ label: `Peak Bookings Day (${pb.key})`, value: `${pb.checkInsCount} stays • ${formatInr(pb.totalEarning)}` });
      }
      if (pe) {
        lines.push(`💰 **Sabse Zyada Earning (${primary.dateLabel}):** **${pe.label}** (${pe.key}) — **${formatInr(pe.totalEarning)}** (Rooms ${formatInr(pe.roomCollection)}, POS ${formatInr(pe.foodCollection)}${pe.banquetCollection > 0 ? `, Banquet ${formatInr(pe.banquetCollection)}` : ''}; ${pe.checkInsCount} check-ins).`);
        if (!pb || pb.key !== pe.key) {
          cardRows.push({ label: `Peak Earning Day (${pe.key})`, value: `${formatInr(pe.totalEarning)} (${pe.checkInsCount} stays)` });
        }
        if (pe.whyReasons?.length) {
          lines.push(`💡 **Wajah:** ${pe.whyReasons.slice(0, 2).join(' | ')}.`);
        }
      }
      if (pb && pe && pb.key === pe.key) {
        spoken = `${primary.dateLabel} me sabse zyada booking aur earning ${pe.label} ko hui: ${pb.checkInsCount} check-ins aur ${pe.totalEarning} rupees.`;
      } else {
        spoken = `${primary.dateLabel} me sabse zyada earning ${pe?.label || ''} ko ${pe?.totalEarning || 0} rupees hui${pb ? `, aur sabse zyada bookings ${pb.label} ko ${pb.checkInsCount} check-ins rahe` : ''}.`;
      }
      const listToShow = primary.metricFocus === 'booking' ? primary.topByBooking : primary.topByEarning;
      for (const d of (listToShow || []).slice(0, 4)) {
        cardRows.push({ label: `${d.label} (${d.checkInsCount} stays)`, value: formatInr(d.totalEarning) });
      }
    } else {
      if (pe) {
        const reasonBullets = (pe.whyReasons || []).map((r) => `• ${r}`).join('\n');
        lines.push(`🏆 **Sabse Zyada Earning Month (${primary.dateLabel}):** **${pe.label}** — **${formatInr(pe.totalEarning)}**${pe.vsAveragePct > 0 ? ` (monthly average se +${pe.vsAveragePct}% zyada)` : ''}.`);
        if (reasonBullets) {
          lines.push(`💡 **Kyon hui sabse zyada earning:**\n${reasonBullets}`);
        }
        spoken = `Sabse zyada earning ${pe.label} me ${pe.totalEarning} rupees hui, jisme ${pe.checkInsCount} check-ins aaye aur rooms se ${pe.roomCollection} rupees mile.`;
        for (const m of (primary.topByEarning || []).slice(0, 5)) {
          cardRows.push({ label: `${m.label} (${m.checkInsCount} stays)`, value: formatInr(m.totalEarning) });
        }
      } else if (pb) {
        lines.push(`🏆 **Sabse Zyada Bookings Month:** **${pb.label}** (${pb.checkInsCount} check-ins).`);
        spoken = `Sabse zyada bookings ${pb.label} me ${pb.checkInsCount} rahi.`;
        for (const m of (primary.topByBooking || []).slice(0, 5)) {
          cardRows.push({ label: m.label, value: `${m.checkInsCount} stays` });
        }
      }
    }

    return {
      handled: true,
      replyText: lines.join('\n'),
      replySpoken: spoken,
      card: {
        title: isDay ? `Peak Day Analytics • ${primary.dateLabel}` : `Monthly Performance • ${primary.dateLabel}`,
        rows: cardRows.slice(0, 7)
      },
      frontendAction: null,
      sessionPatch: {
        lastAnalytics: primary,
        lastMetric: 'collection',
        lastDateRange: { key: primary.dateKey, label: primary.dateLabel }
      }
    };
  }

  // MULTI-STEP NET CASH MOVEMENT
  if (plan.intent === 'MULTI_NET_CASH' && primary) {
    const reply =
      `📊 **${primary.dateLabel} Net Cash & Surplus:**\n` +
      `• Room Collection: ${formatInr(primary.roomCollection)} | Restaurant Counter: ${formatInr(primary.restaurantCounterCollection)}\n` +
      `• Total Collection: **${formatInr(primary.totalCollection)}** (Cash ${formatInr(primary.cashIn)} + UPI ${formatInr(primary.upiIn)})\n` +
      `• Total Expenses: **${formatInr(primary.totalExpenses)}** (Cash ${formatInr(primary.cashExpenses)})\n` +
      `• **Net Surplus:** ${formatInr(primary.netSurplus)} | **Net Cash Drawer:** ${formatInr(primary.netCashDrawer)}`;
    return {
      handled: true,
      replyText: reply,
      replySpoken: `${primary.dateLabel} ka total collection ${primary.totalCollection} rupees, kharcha ${primary.totalExpenses} rupees, aur net surplus ${primary.netSurplus} rupees hai.`,
      card: {
        title: `Net Financial Summary • ${primary.dateLabel}`,
        rows: [
          { label: 'Room Collection', value: formatInr(primary.roomCollection) },
          { label: 'Restaurant Counter', value: formatInr(primary.restaurantCounterCollection) },
          { label: 'Total Expenses', value: `-${formatInr(primary.totalExpenses)}` },
          { label: 'Net Cash Drawer', value: formatInr(primary.netCashDrawer) },
          { label: 'Net Surplus', value: formatInr(primary.netSurplus) }
        ]
      },
      frontendAction: null,
      sessionPatch: {
        lastMetric: 'net_cash',
        lastDateRange: { key: primary.dateKey, label: primary.dateLabel },
        metricRecord: { metric: 'net_cash', dateKey: primary.dateKey, label: primary.dateLabel, paymentMode: null, value: primary.netSurplus }
      }
    };
  }

  // COMPARE PROPERTIES
  if (plan.intent === 'COMPARE_PROPERTIES' && primary) {
    if (!primary.properties.length) {
      return { handled: true, replyText: 'Koi property data nahi mila.', replySpoken: 'Koi property data nahi mila.', card: null, frontendAction: null };
    }
    const top = primary.topProperty;
    return {
      handled: true,
      replyText: `🏆 ${primary.dateLabel} me sabse zyada collection **${top.name}** ka hua hai: **${formatInr(top.totalCollection)}** (Occupancy ${top.occupancyPct}%).`,
      replySpoken: `${primary.dateLabel} me sabse zyada collection ${top.name} ka ${top.totalCollection} rupees raha.`,
      card: {
        title: `Property Comparison • ${primary.dateLabel}`,
        rows: primary.properties.slice(0, 6).map((p, idx) => ({
          label: `${idx + 1}. ${p.name} (${p.occupancyPct}% occ)`,
          value: formatInr(p.totalCollection)
        }))
      },
      frontendAction: null
    };
  }

  // ROOM DETAILS & PRONOUN FOLLOW-UPS
  if (['QUERY_ROOM_DETAILS', 'FOLLOWUP_PENDING_DUE', 'FOLLOWUP_CHECKOUT_DATE'].includes(plan.intent) && primary) {
    if (primary.guests) {
      const g = primary.guests[0];
      if (!g) return { handled: true, replyText: 'Guest ka record nahi mila.', replySpoken: 'Guest ka record nahi mila.', card: null, frontendAction: null };
      if (plan.intent === 'FOLLOWUP_CHECKOUT_DATE') {
        const dt = formatDateReadable(g.activeStay?.checkOutDate);
        return { handled: true, replyText: `📅 **${g.fullName}** ki checkout date **${dt}** hai.`, replySpoken: `${g.fullName} ki checkout date ${dt} hai.`, card: null, frontendAction: null };
      }
      return { handled: true, replyText: `💳 **${g.fullName}** ka pending payment **${formatInr(g.pendingDue)}** hai.`, replySpoken: `${g.fullName} ka pending payment ${g.pendingDue} rupees hai.`, card: null, frontendAction: null };
    }

    if (!primary.found) {
      return { handled: true, replyText: `Room ${primary.roomNumber || ''} is property me nahi mila.`, replySpoken: `Room ${primary.roomNumber || ''} nahi mila.`, card: null, frontendAction: null };
    }
    if (!primary.isOccupied) {
      return {
        handled: true,
        replyText: `🟢 **Room ${primary.roomNumber}** abhi **Vacant** hai (${primary.roomType}, Tariff ${formatInr(primary.price24h)}/24h, Housekeeping: ${primary.housekeeping}).`,
        replySpoken: `Room ${primary.roomNumber} abhi khali hai, rate ${primary.price24h} rupees hai.`,
        card: null,
        frontendAction: null,
        sessionPatch: { lastRoom: { roomNumber: primary.roomNumber } }
      };
    }
    if (plan.intent === 'FOLLOWUP_PENDING_DUE') {
      return {
        handled: true,
        replyText: `💳 Room ${primary.roomNumber} (**${primary.guestName}**) ka pending balance **${formatInr(primary.pendingDue)}** hai (Paid ${formatInr(primary.paidAmount)} / Total ${formatInr(primary.totalAmount)}).`,
        replySpoken: `Room ${primary.roomNumber} ka ${primary.pendingDue} rupees pending hai.`,
        card: null,
        frontendAction: null
      };
    }
    if (plan.intent === 'FOLLOWUP_CHECKOUT_DATE') {
      const dt = formatDateReadable(primary.checkOutDate);
      return {
        handled: true,
        replyText: `📅 Room ${primary.roomNumber} (**${primary.guestName}**) ki checkout date **${dt}** hai.`,
        replySpoken: `Room ${primary.roomNumber} ki checkout date ${dt} hai.`,
        card: null,
        frontendAction: null
      };
    }
    const dt = formatDateReadable(primary.checkOutDate);
    return {
      handled: true,
      replyText: `🛏️ **Room ${primary.roomNumber}** me **${primary.guestName}** ruke hue hain • Checkout: ${dt} • Pending Due: **${formatInr(primary.pendingDue)}**.`,
      replySpoken: `Room ${primary.roomNumber} me ${primary.guestName} ruke hain, pending balance ${primary.pendingDue} rupees hai.`,
      card: {
        title: `Room ${primary.roomNumber} • Occupied`,
        rows: [
          { label: 'Guest', value: primary.guestName },
          { label: 'Checkout Date', value: dt },
          { label: 'Total / Paid', value: `${formatInr(primary.totalAmount)} / ${formatInr(primary.paidAmount)}` },
          { label: 'Pending Due', value: formatInr(primary.pendingDue) }
        ]
      },
      frontendAction: null,
      sessionPatch: {
        lastRoom: { roomNumber: primary.roomNumber, stayId: primary.stayId, guestName: primary.guestName },
        lastGuest: { guestId: primary.guestId, fullName: primary.guestName, mobile: primary.mobileNumber }
      }
    };
  }

  // FILTERED STAYS / PENDING DUES
  if ((plan.intent === 'QUERY_STAYS_FILTERED' || plan.intent === 'QUERY_PENDING_DUES') && primary) {
    const list = primary.stays || primary.dues || [];
    if (list.length === 0) {
      return {
        handled: true,
        replyText: `✅ ${primary.label || 'Pending Dues'}: Koi pending/matching stay nahi hai.`,
        replySpoken: 'Koi pending stay nahi mila.',
        card: null,
        frontendAction: uiAction
      };
    }
    return {
      handled: true,
      replyText: `📋 **${primary.label || 'Pending Dues'}**: **${list.length} guests** • Total Pending: **${formatInr(primary.totalPendingDues)}**.`,
      replySpoken: `${list.length} guests ka kul ${primary.totalPendingDues} rupees pending hai.`,
      card: {
        title: `${primary.label || 'Pending Dues'} (${list.length})`,
        rows: list.slice(0, 8).map((s) => ({
          label: `Room ${s.roomNumber} • ${s.guestName}`,
          value: formatInr(s.pendingDue)
        }))
      },
      frontendAction: uiAction
    };
  }

  // UI CLOSE / EXIT / GO BACK
  if (plan.intent === 'UI_CLOSE_OR_BACK') {
    const isBack = plan.meta?.mode === 'back';
    return {
      handled: true,
      replyText: isBack ? '↩️ Theek hai, bahar aa gaye — pichle page / Dashboard par wapas le aaya.' : '✅ Theek hai, band kar diya.',
      replySpoken: isBack ? 'Theek hai, wapas bahar aa gaye.' : 'Theek hai, band kar diya.',
      card: null,
      frontendAction: uiAction
    };
  }

  // GUEST SEARCH, CONTACT NUMBER & VISIT COUNT
  if (plan.intent === 'SEARCH_GUEST' && primary) {
    if (primary.count === 0) {
      return {
        handled: true,
        replyText: `"${primary.query}" naam ka koi guest record nahi mila. Kya aap unka pura naam ya room number bata sakte hain?`,
        replySpoken: `${primary.query} naam ka koi guest record nahi mila.`,
        card: null,
        frontendAction: null
      };
    }
    const g = primary.guests[0];
    const spokenPhone = g.mobileNumber ? g.mobileNumber.replace(/\D/g, '').split('').join(' ') : 'record me nahi';
    if (plan.meta?.wantsContact) {
      const roomBit = g.activeStay?.roomNumber ? ` (Abhi Room ${g.activeStay.roomNumber} me ruke hain)` : ` (${g.visitCount} visits)`;
      return {
        handled: true,
        replyText: `📞 **${g.fullName}** ka mobile number **${g.mobileNumber || 'Record me nahi hai'}** hai${roomBit}.${primary.count > 1 ? ` (${primary.count} matching guests niche card me hain.)` : ''}`,
        replySpoken: `${g.fullName} ka mobile number ${spokenPhone} hai.`,
        card: {
          title: `Guest Contact (${primary.count})`,
          rows: primary.guests.slice(0, 5).map((x) => ({
            label: `${x.fullName}${x.activeStay?.roomNumber ? ` • Rm ${x.activeStay.roomNumber}` : ` (${x.visitCount} visits)`}`,
            value: x.mobileNumber || 'No Number'
          }))
        },
        frontendAction: null,
        sessionPatch: { lastGuest: { guestId: g.guestId, fullName: g.fullName, mobile: g.mobileNumber } }
      };
    }
    return {
      handled: true,
      replyText: `👤 **${g.fullName}** (📞 ${g.mobileNumber || '—'}) hamare hotel me ab tak **${g.visitCount} baar** aa chuke hain • Total Paid: ${formatInr(g.totalSpent)} • Pending: ${formatInr(g.pendingDue)}.`,
      replySpoken: `${g.fullName} hamare hotel me ${g.visitCount} baar aa chuke hain. Unka mobile number ${spokenPhone} hai.`,
      card: {
        title: `Guest Matches (${primary.count})`,
        rows: primary.guests.slice(0, 5).map((x) => ({
          label: `${x.fullName} • ${x.mobileNumber || '—'} (${x.visitCount}v${x.isForeignGuest ? ' 🌍' : ''})`,
          value: x.pendingDue > 0 ? `Due ${formatInr(x.pendingDue)}` : `Paid ${formatInr(x.totalSpent)}`
        }))
      },
      frontendAction: null,
      sessionPatch: { lastGuest: { guestId: g.guestId, fullName: g.fullName, mobile: g.mobileNumber } }
    };
  }

  // POLICE VERIFICATION REPORT OPEN / DOWNLOAD / PRINT (never misreports "0 foreign guests"!)
  if (plan.intent === 'OPEN_POLICE_REPORT') {
    const mode = plan.meta?.autoAction;
    const reply =
      mode === 'download_csv'
        ? '✅ Police Verification Report khol diya hai aur CSV download start kar diya!'
        : mode === 'print'
        ? '✅ Police Verification Report khol diya hai aur Print preview ready hai!'
        : '✅ Police Verification Report khol diya hai! Isme aap aaj ya kisi bhi date ke Indian aur Foreign guests verify/download kar sakte hain.';
    const spoken =
      mode === 'download_csv'
        ? 'Police verification report download ho raha hai.'
        : mode === 'print'
        ? 'Police verification report print ke liye khol diya hai.'
        : 'Police verification report khol diya gaya hai.';
    return {
      handled: true,
      replyText: reply,
      replySpoken: spoken,
      card: null,
      frontendAction: uiAction,
      sessionPatch: { lastRoute: 'modal:police_report' }
    };
  }

  // FOREIGN GUESTS / FRRO
  if (plan.intent === 'QUERY_FOREIGN_GUESTS' && primary) {
    return {
      handled: true,
      replyText: `🌍 Total **${primary.count} Foreign Guests** (${primary.inHouseCount} abhi in-house, ${primary.pendingCFormCount} Form-C pending).`,
      replySpoken: `Abhi ${primary.inHouseCount} foreign guests hotel me ruke hain.`,
      card: primary.guests.length > 0
        ? {
            title: `Foreign Guests / FRRO (${primary.count})`,
            rows: primary.guests.slice(0, 6).map((g) => ({
              label: `${g.fullName} (${g.nationality})${g.roomNumber ? ` • Rm ${g.roomNumber}` : ''}`,
              value: `Form-C: ${g.cFormStatus}`
            }))
          }
        : null,
      frontendAction: uiAction
    };
  }

  // STAFF SALARY & ATTENDANCE
  if (plan.intent === 'QUERY_STAFF_PAYROLL' && primary) {
    if (primary.count === 0) {
      return { handled: true, replyText: 'Is naam ka koi active staff member nahi mila.', replySpoken: 'Koi staff member nahi mila.', card: null, frontendAction: uiAction };
    }
    const s = primary.staff[0];
    const reply =
      primary.count === 1
        ? `👷 **${s.name}** (${primary.month}): Present ${s.presentDays}d, Half-Day ${s.halfDays}, Leave ${s.leaves} • Net Payable Salary: **${formatInr(s.netPayable)}** (Base ${formatInr(s.monthlySalary)}).`
        : `👷 **Staff Payroll (${primary.month})** — ${primary.count} employees loaded.`;
    return {
      handled: true,
      replyText: reply,
      replySpoken: primary.count === 1 ? `${s.name} ki is mahine ki net salary ${s.netPayable} rupees ban rahi hai.` : `${primary.count} staff members ka payroll data screen par hai.`,
      card: {
        title: `Staff Attendance & Salary • ${primary.month}`,
        rows: primary.staff.slice(0, 6).map((x) => ({
          label: `${x.name} (P:${x.presentDays} HD:${x.halfDays} L:${x.leaves})`,
          value: formatInr(x.netPayable)
        }))
      },
      frontendAction: uiAction,
      sessionPatch: primary.count === 1 ? { lastEmployee: { employeeId: s.employeeId, name: s.name } } : undefined
    };
  }

  // RESTAURANT SALES & TOP DISHES
  if (plan.intent === 'QUERY_RESTAURANT_SALES' && primary) {
    const topStr = primary.topDishes.length > 0 ? ` • Top Dish: **${primary.topDishes[0].name}** (${primary.topDishes[0].qty}x)` : '';
    return {
      handled: true,
      replyText: `🍽️ ${primary.dateLabel} Restaurant Sales: **${formatInr(primary.settledSales)}** (${primary.ordersCount} orders — Cash ${formatInr(primary.cashSales)}, UPI ${formatInr(primary.upiSales)}, Room Folio ${formatInr(primary.folioSales)})${topStr}.`,
      replySpoken: `${primary.dateLabel} me restaurant ki total sale ${primary.settledSales} rupees rahi.`,
      card: {
        title: `Restaurant POS • ${primary.dateLabel}`,
        rows: [
          { label: 'Settled Sales', value: formatInr(primary.settledSales) },
          { label: 'Cash / UPI / Card', value: `${formatInr(primary.cashSales)} / ${formatInr(primary.upiSales)} / ${formatInr(primary.cardSales)}` },
          { label: 'Room Folio', value: formatInr(primary.folioSales) },
          ...primary.topDishes.slice(0, 3).map((d, i) => ({ label: `Top #${i + 1}: ${d.name}`, value: `${d.qty} sold` }))
        ]
      },
      frontendAction: null,
      sessionPatch: { lastMetric: 'restaurant', metricRecord: { metric: 'restaurant', dateKey: plan.meta?.dateRange?.key || 'today', label: primary.dateLabel, paymentMode: null, value: primary.settledSales } }
    };
  }

  // PENDING KOTs
  if (plan.intent === 'QUERY_PENDING_KOT' && primary) {
    return {
      handled: true,
      replyText: primary.count === 0
        ? '🍽️ Abhi koi running KOT / pending restaurant order nahi hai.'
        : `🍽️ Abhi **${primary.count} running KOTs** open hain — Total Pending: **${formatInr(primary.totalPendingAmount)}**.`,
      replySpoken: `Abhi ${primary.count} running orders open hain.`,
      card: primary.count > 0
        ? {
            title: `Running KOTs (${primary.count})`,
            rows: primary.orders.slice(0, 6).map((o) => ({ label: `${o.tableOrRoom} (${o.itemsCount} items)`, value: formatInr(o.totalAmount) }))
          }
        : null,
      frontendAction: uiAction
    };
  }

  // ROOMS AVAILABILITY
  if (plan.intent === 'QUERY_ROOMS' && primary) {
    return {
      handled: true,
      replyText: `🛏️ **${primary.filter.toUpperCase()} Rooms**: ${primary.count}/${primary.totalRooms} rooms.`,
      replySpoken: `Abhi ${primary.count} ${primary.filter} rooms hain.`,
      card: {
        title: `Rooms • ${primary.filter} (${primary.count})`,
        rows: primary.rooms.slice(0, 8).map((r) => ({ label: `Room ${r.roomNumber} (${r.type})`, value: `${formatInr(r.price24h)}/24h` }))
      },
      frontendAction: uiAction
    };
  }

  // EXPENSES
  if (plan.intent === 'QUERY_EXPENSES' && primary) {
    return {
      handled: true,
      replyText: `🧾 ${primary.dateLabel} ka total kharcha **${formatInr(primary.totalExpenses)}** hai (${primary.count} entries — Cash ${formatInr(primary.cashExpenses)}, UPI ${formatInr(primary.upiExpenses)}).`,
      replySpoken: `${primary.dateLabel} ka kul kharcha ${primary.totalExpenses} rupees hai.`,
      card: {
        title: `Expenses • ${primary.dateLabel}`,
        rows: [
          { label: 'Total Expenses', value: formatInr(primary.totalExpenses) },
          { label: 'Cash / UPI', value: `${formatInr(primary.cashExpenses)} / ${formatInr(primary.upiExpenses)}` },
          ...primary.recent.slice(0, 4).map((e) => ({ label: `${e.title} (${e.method})`, value: formatInr(e.amount) }))
        ]
      },
      frontendAction: null,
      sessionPatch: { lastMetric: 'expenses', metricRecord: { metric: 'expenses', dateKey: primary.dateKey, label: primary.dateLabel, paymentMode: null, value: primary.totalExpenses } }
    };
  }

  // LAUNDRY
  if (plan.intent === 'QUERY_LAUNDRY' && primary) {
    return {
      handled: true,
      replyText: `🧺 Laundry: **${primary.pendingBatches} pending batches** (${primary.totalPiecesWithDhobi} pieces dhobi ke paas, est. ${formatInr(primary.totalEstimatedCost)}).`,
      replySpoken: `Laundry me ${primary.pendingBatches} pending batches hain, kul ${primary.totalPiecesWithDhobi} kapde dhobi ke paas hain.`,
      card: null,
      frontendAction: null
    };
  }

  // OTA
  if (plan.intent === 'QUERY_OTA' && primary) {
    return {
      handled: true,
      replyText: `🌐 OTA Sync: **${primary.count} channels** configured (${primary.channels.filter((c) => c.isActive).length} active).`,
      replySpoken: `OTA me ${primary.count} channels connected hain.`,
      card: primary.count > 0 ? { title: 'OTA Channels', rows: primary.channels.map((c) => ({ label: c.platform, value: c.isActive ? 'Active' : 'Paused' })) } : null,
      frontendAction: null
    };
  }

  // ARRIVALS
  if (plan.intent === 'QUERY_ARRIVALS' && primary) {
    return {
      handled: true,
      replyText: `📅 **${primary.label}**: **${primary.count} bookings** scheduled hain.`,
      replySpoken: `${primary.label} me ${primary.count} guests aane wale hain.`,
      card: primary.count > 0
        ? { title: `${primary.label} (${primary.count})`, rows: primary.reservations.slice(0, 6).map((r) => ({ label: `${r.guestName} (Rm ${r.roomNumber})`, value: formatDateReadable(r.checkInDate) })) }
        : null,
      frontendAction: null
    };
  }

  // DASHBOARD SUMMARY
  if (plan.intent === 'QUERY_DASHBOARD' && primary) {
    return {
      handled: true,
      replyText: `🏨 **${primary.dateLabel} Hotel Summary**: Occupancy **${primary.occupancyPct}%** (${primary.vacantRooms} vacant / ${primary.totalRooms} rooms) • Check-Ins: **${primary.todayCheckIns}** • Check-Outs: ${primary.todayCheckOuts} • Collection: **${formatInr(primary.totalCollected)}** • Pending Dues: ${formatInr(primary.pendingDues)}.`,
      replySpoken: `${primary.dateLabel} me ${primary.todayCheckIns} check-ins hue, ${primary.vacantRooms} rooms khali hain, aur collection ${primary.totalCollected} rupees hai.`,
      card: {
        title: `Hotel Overview • ${primary.dateLabel}`,
        rows: [
          { label: 'Occupancy', value: `${primary.occupancyPct}% (${primary.occupiedRooms}/${primary.totalRooms})` },
          { label: 'Check-Ins / Check-Outs', value: `${primary.todayCheckIns} / ${primary.todayCheckOuts}` },
          { label: 'Collection', value: formatInr(primary.totalCollected) },
          { label: 'Expenses', value: formatInr(primary.totalExpenses) },
          { label: 'Pending Dues', value: formatInr(primary.pendingDues) }
        ]
      },
      frontendAction: null
    };
  }

  // BANQUET & EVENTS
  if (plan.intent === 'QUERY_BANQUET' && primary) {
    return {
      handled: true,
      replyText: `🏛️ **Banquet & Events (${primary.label})**: **${primary.upcomingCount} upcoming confirmed** (${primary.enquiryCount} enquiries) • Active Halls: ${primary.hallsCount} • Total Billed: **${formatInr(primary.totalRevenue)}** • Collected: ${formatInr(primary.totalCollected)} • Pending Due: **${formatInr(primary.totalPending)}**.`,
      replySpoken: `Banquet me ${primary.upcomingCount} upcoming events aur ${primary.enquiryCount} enquiries hain. Total collection ${primary.totalCollected} rupees aur pending balance ${primary.totalPending} rupees hai.`,
      card: primary.bookings?.length > 0
        ? {
            title: `Banquet Events (${primary.bookings.length})`,
            rows: primary.bookings.slice(0, 6).map((b) => ({
              label: `${b.eventTitle} • ${b.hallName} (${b.eventDate})`,
              value: b.balanceDue > 0 ? `Due ${formatInr(b.balanceDue)}` : `${b.status}`
            }))
          }
        : null,
      frontendAction: uiAction
    };
  }

  // NAVIGATE REPORTS / PURE UI ACTION
  if (uiAction) {
    return {
      handled: true,
      replyText: `✅ **${uiAction.label}** khol diya hai!`,
      replySpoken: `${uiAction.label} khol diya gaya hai.`,
      card: null,
      frontendAction: uiAction
    };
  }

  return { handled: false };
}

/**
 * Main Orchestrator Entrypoint
 */
async function runHotelAgent({ transcript, user, hostelScope = 'all' }) {
  const requestId = `nx_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const startedAt = Date.now();
  const uid = String(user?.id || user?._id || '');
  const session = getSession(uid, user?.role, hostelScope);

  const plan = planAgentExecution(transcript, session, user);
  if (plan.intent === 'FALLBACK_LOCAL') {
    // Optional Free AI API Layer (Groq / Gemini / OpenRouter / Self-Hosted) for unseen natural queries
    const llmPlan = await planWithFreeLlm({ transcript, role: user?.role || 'receptionist', session });
    if (llmPlan?.mode === 'reply') {
      updateSession(uid, user?.role, hostelScope, {
        turn: { role: 'user', text: String(transcript || '').slice(0, 160), intent: 'LLM_REPLY' }
      });
      updateSession(uid, user?.role, hostelScope, {
        turn: { role: 'assistant', text: llmPlan.replyText.slice(0, 220), intent: 'LLM_REPLY' }
      });
      return {
        handled: true,
        intent: 'LLM_REPLY',
        replyText: llmPlan.replyText,
        replySpoken: llmPlan.replySpoken,
        providerBadge: llmPlan.badge || 'NX AI',
        card: null,
        frontendAction: null,
        trace: {
          requestId,
          intent: 'LLM_REPLY',
          provider: llmPlan.provider,
          selectedTools: [],
          durationMs: Date.now() - startedAt,
          estimatedCostUsd: 0
        }
      };
    }

    if (llmPlan?.mode === 'action' && llmPlan.intent) {
      updateSession(uid, user?.role, hostelScope, {
        turn: { role: 'user', text: String(transcript || '').slice(0, 160), intent: llmPlan.intent }
      });
      return {
        handled: false,
        actionIntent: {
          intent: llmPlan.intent,
          entities: llmPlan.entities || {},
          badge: llmPlan.badge || 'NX AI'
        },
        trace: {
          requestId,
          intent: llmPlan.intent,
          provider: llmPlan.provider,
          selectedTools: [],
          durationMs: Date.now() - startedAt,
          estimatedCostUsd: 0
        }
      };
    }

    if (llmPlan?.mode === 'tool_calls' && llmPlan.tools.length > 0) {
      const llmToolResults = await Promise.all(
        llmPlan.tools.map((t) => executeTool(t.name, t.args, user, hostelScope))
      );
      const uiAction = llmToolResults.find((r) => r.data?.frontendAction)?.data?.frontendAction || null;
      const denied = llmToolResults.find((r) => !r.ok && (r.errorCategory === 'PERMISSION_DENIED' || r.errorCategory === 'FEATURE_DISABLED'));
      if (denied) {
        return {
          handled: true,
          intent: 'LLM_TOOL_DENIED',
          replyText: `🔒 ${denied.error}`,
          replySpoken: denied.error,
          providerBadge: llmPlan.badge || 'NX AI',
          card: null,
          frontendAction: null,
          trace: { requestId, intent: 'LLM_TOOL_DENIED', provider: llmPlan.provider, selectedTools: llmPlan.tools.map((t) => t.name), durationMs: Date.now() - startedAt, errorCategory: denied.errorCategory }
        };
      }
      const summary = await summarizeToolResultsWithFreeLlm({ transcript, toolResults: llmToolResults, session });
      if (summary?.replyText) {
        // Also extract compact structured card from tool data when applicable so UI shows clear figures/lists
        let autoCard = null;
        const firstOk = llmToolResults.find((r) => r.ok && r.data);
        if (firstOk?.data) {
          const d = firstOk.data;
          if (Array.isArray(d.guests) && d.guests.length > 0) {
            autoCard = {
              title: `Guests (${d.guests.length})`,
              rows: d.guests.slice(0, 6).map((g) => ({
                label: `${g.fullName || g.guestName || 'Guest'}${g.roomNumber ? ` • Rm ${g.roomNumber}` : ''}${g.mobileNumber ? ` • ${g.mobileNumber}` : ''}`,
                value: g.pendingDue > 0 ? `Due ${formatInr(g.pendingDue)}` : g.cFormStatus || `${g.visitCount || 1}v`
              }))
            };
          } else if (Array.isArray(d.bookings) && d.bookings.length > 0) {
            autoCard = {
              title: `Banquet Events (${d.bookings.length})`,
              rows: d.bookings.slice(0, 6).map((b) => ({
                label: `${b.eventTitle} • ${b.hallName} (${b.eventDate})`,
                value: b.balanceDue > 0 ? `Due ${formatInr(b.balanceDue)}` : b.status
              }))
            };
          } else if (Array.isArray(d.rooms) && d.rooms.length > 0) {
            autoCard = {
              title: `Rooms (${d.rooms.length})`,
              rows: d.rooms.slice(0, 8).map((r) => ({
                label: `Room ${r.roomNumber} (${r.type || 'Room'})`,
                value: `${formatInr(r.price24h || 0)}/24h`
              }))
            };
          } else if (Array.isArray(d.dues) && d.dues.length > 0) {
            autoCard = {
              title: `Pending Dues (${d.dues.length})`,
              rows: d.dues.slice(0, 6).map((x) => ({
                label: `${x.guestName} • Rm ${x.roomNumber}`,
                value: formatInr(x.balance)
              }))
            };
          }
        }
        updateSession(uid, user?.role, hostelScope, {
          ...(uiAction?.path ? { lastRoute: uiAction.path } : {}),
          turn: { role: 'user', text: String(transcript || '').slice(0, 160), intent: 'LLM_TOOL_EXECUTED' }
        });
        updateSession(uid, user?.role, hostelScope, {
          turn: { role: 'assistant', text: summary.replyText.slice(0, 220), intent: 'LLM_TOOL_EXECUTED' }
        });
        return {
          handled: true,
          intent: 'LLM_TOOL_EXECUTED',
          replyText: summary.replyText,
          replySpoken: summary.replySpoken,
          providerBadge: summary.badge || llmPlan.badge || 'NX AI',
          card: autoCard,
          frontendAction: uiAction,
          trace: {
            requestId,
            intent: 'LLM_TOOL_EXECUTED',
            provider: llmPlan.provider,
            selectedTools: llmPlan.tools.map((t) => t.name),
            toolTimings: llmToolResults.map((r) => ({ tool: r.toolName, ok: r.ok, ms: r.durationMs })),
            durationMs: Date.now() - startedAt,
            estimatedCostUsd: 0
          }
        };
      }
    }

    return {
      handled: false,
      trace: { requestId, intent: 'FALLBACK_LOCAL', selectedTools: [], durationMs: Date.now() - startedAt }
    };
  }

  // Execute all planned read/UI tools in parallel
  const toolResults = plan.tools?.length
    ? await Promise.all(plan.tools.map((t) => executeTool(t.name, t.args, user, hostelScope)))
    : [];

  const response = buildGroundedResponse(plan, toolResults, session);

  // Update bounded session memory (store both user & assistant turns for natural LLM multi-turn context!)
  if (response.handled) {
    updateSession(uid, user?.role, hostelScope, {
      ...(response.sessionPatch || {}),
      ...(response.frontendAction?.path ? { lastRoute: response.frontendAction.path } : {}),
      turn: { role: 'user', text: String(transcript || '').slice(0, 160), intent: plan.intent }
    });
    updateSession(uid, user?.role, hostelScope, {
      turn: { role: 'assistant', text: String(response.replyText || '').slice(0, 220), intent: plan.intent }
    });
  }

  return {
    handled: response.handled,
    intent: plan.intent,
    replyText: response.replyText,
    replySpoken: response.replySpoken,
    card: response.card || null,
    frontendAction: response.frontendAction || null,
    trace: {
      requestId,
      intent: plan.intent,
      selectedTools: (plan.tools || []).map((t) => t.name),
      toolTimings: toolResults.map((r) => ({ tool: r.toolName, ok: r.ok, ms: r.durationMs, err: r.errorCategory || null })),
      durationMs: Date.now() - startedAt,
      errorCategory: response.errorCategory || null,
      estimatedCostUsd: 0 // 100% zero-cost deterministic + self-hosted engine
    }
  };
}

module.exports = {
  runHotelAgent,
  planAgentExecution
};
