/**
 * Deterministic, Timezone-Aware (Asia/Kolkata) Date & Time Range Resolver
 * Handles natural Hindi, Hinglish, and English expressions including past vs future context for "kal".
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toIstDateParts(date = new Date()) {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(), // 0-indexed
    day: shifted.getUTCDate(),
    dayOfWeek: shifted.getUTCDay() // 0 = Sun
  };
}

function istStartOfDay(year, month, day) {
  // 00:00:00.000 IST in UTC
  return new Date(Date.UTC(year, month, day, 0, 0, 0, 0) - IST_OFFSET_MS);
}

function istEndOfDay(year, month, day) {
  return new Date(Date.UTC(year, month, day, 23, 59, 59, 999) - IST_OFFSET_MS);
}

function addDaysIst(parts, deltaDays) {
  const base = new Date(Date.UTC(parts.year, parts.month, parts.day + deltaDays));
  return {
    year: base.getUTCFullYear(),
    month: base.getUTCMonth(),
    day: base.getUTCDate()
  };
}

function formatIstIsoDate(parts) {
  const m = String(parts.month + 1).padStart(2, '0');
  const d = String(parts.day).padStart(2, '0');
  return `${parts.year}-${m}-${d}`;
}

const MONTH_MAP = {
  jan: 0, january: 0, janwari: 0, जनवरी: 0,
  feb: 1, february: 1, farwari: 1, फरवरी: 1,
  mar: 2, march: 2, मार्च: 2,
  apr: 3, april: 3, अप्रैल: 3,
  may: 4, मई: 4,
  jun: 5, june: 5, जून: 5,
  jul: 6, july: 6, जुलाई: 6,
  aug: 7, august: 7, अगस्त: 7,
  sep: 8, sept: 8, september: 8, सितंबर: 8, सितम्बर: 8,
  oct: 9, october: 9, अक्टूबर: 9,
  nov: 10, november: 10, नवंबर: 10, नवम्बर: 10,
  dec: 11, december: 11, दिसंबर: 11, दिसम्बर: 11
};

/**
 * Resolve natural Hindi/Hinglish/English date expressions into exact IST UTC Date bounds.
 * @param {string} text
 * @param {{ now?: Date, defaultKey?: string }} opts
 * @returns {{ key: string, label: string, start: Date, end: Date, startIso: string, endIso: string, explicit: boolean }}
 */
function resolveNaturalDateRange(text = '', opts = {}) {
  const now = opts.now instanceof Date ? opts.now : new Date();
  const today = toIstDateParts(now);
  const raw = String(text || '').trim();
  const low = raw.toLowerCase();

  const build = (key, label, startParts, endParts, explicit = true) => ({
    key,
    label,
    start: istStartOfDay(startParts.year, startParts.month, startParts.day),
    end: istEndOfDay(endParts.year, endParts.month, endParts.day),
    startIso: formatIstIsoDate(startParts),
    endIso: formatIstIsoDate(endParts),
    explicit
  });

  // 1. Explicit date range: "1 se 10 december" or "december ki 1 se 10 tarikh" or "2026-12-01 to 2026-12-10"
  const isoRangeM = low.match(/(\d{4}-\d{2}-\d{2})\s*(?:to|se|-)\s*(\d{4}-\d{2}-\d{2})/);
  if (isoRangeM) {
    const [sy, sm, sd] = isoRangeM[1].split('-').map(Number);
    const [ey, em, ed] = isoRangeM[2].split('-').map(Number);
    return build('custom_range', `${isoRangeM[1]} to ${isoRangeM[2]}`, { year: sy, month: sm - 1, day: sd }, { year: ey, month: em - 1, day: ed }, true);
  }

  const monthNamesPattern = Object.keys(MONTH_MAP).join('|');
  const dRangeBefore = raw.match(new RegExp(`(\\d{1,2})\\s*(?:se|to|-|से)\\s*(\\d{1,2})\\s*(?:tarikh\\s*)?(${monthNamesPattern})`, 'i'));
  const dRangeAfter = raw.match(new RegExp(`(${monthNamesPattern})\\s*(?:ki|ka|के|की)?\\s*(\\d{1,2})\\s*(?:se|to|-|से)\\s*(\\d{1,2})`, 'i'));
  if (dRangeBefore) {
    const d1 = Math.min(31, Math.max(1, Number(dRangeBefore[1])));
    const d2 = Math.min(31, Math.max(1, Number(dRangeBefore[2])));
    const mIdx = MONTH_MAP[dRangeBefore[3].toLowerCase()];
    if (mIdx !== undefined) {
      return build('custom_range', `${d1}–${d2} ${dRangeBefore[3]}`, { year: today.year, month: mIdx, day: Math.min(d1, d2) }, { year: today.year, month: mIdx, day: Math.max(d1, d2) }, true);
    }
  }
  if (dRangeAfter) {
    const mIdx = MONTH_MAP[dRangeAfter[1].toLowerCase()];
    const d1 = Math.min(31, Math.max(1, Number(dRangeAfter[2])));
    const d2 = Math.min(31, Math.max(1, Number(dRangeAfter[3])));
    if (mIdx !== undefined) {
      return build('custom_range', `${d1}–${d2} ${dRangeAfter[1]}`, { year: today.year, month: mIdx, day: Math.min(d1, d2) }, { year: today.year, month: mIdx, day: Math.max(d1, d2) }, true);
    }
  }

  // 2. Last N days: "pichle 7 din", "last 30 days", "pichle saat din"
  const lastNDaysM = low.match(/(?:last|past|pichle|pichhle|peeche|पिछले)\s*(\d{1,3}|saat|सात|paanch|पांच|das|दस|pandrah|पंद्रह|tees|तीस)\s*(?:days?|din|दिन)/i);
  if (lastNDaysM) {
    const wordMap = { saat: 7, सात: 7, paanch: 5, पांच: 5, das: 10, दस: 10, pandrah: 15, पंद्रह: 15, tees: 30, तीस: 30 };
    const n = Math.min(365, Math.max(1, wordMap[lastNDaysM[1].toLowerCase()] || Number(lastNDaysM[1]) || 7));
    const startP = addDaysIst(today, -(n - 1));
    return build(`last_${n}_days`, `Last ${n} Days`, startP, today, true);
  }

  // 3. Last 1 month / 30 days
  if (/\b(?:last\s*30\s*days?|1\s*month|ek\s*mahin[ae]|30\s*din)\b|एक\s*महीन/i.test(raw)) {
    const startP = addDaysIst(today, -29);
    return build('last_30_days', 'Last 30 Days', startP, today, true);
  }

  // 4. Last month ("pichle mahine", "pichle month", "last month", "last mahine", "previous month")
  if (/\b(?:last\s*(?:month|mahin[ae])|previous\s*month|pichle\s*(?:mahin[ae]|month)|pichhle\s*(?:mahin[ae]|month)|gaye\s*mahin[ae]|beete\s*mahin[ae])\b|पिछले\s*(?:महीन|मंथ)/i.test(raw)) {
    const prevMonthDate = new Date(Date.UTC(today.year, today.month - 1, 1));
    const lastDayPrevMonth = new Date(Date.UTC(today.year, today.month, 0)).getUTCDate();
    const pm = { year: prevMonthDate.getUTCFullYear(), month: prevMonthDate.getUTCMonth() };
    const monthLabel = new Date(Date.UTC(pm.year, pm.month, 1)).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    return build('last_month', `Last Month (${monthLabel})`, { ...pm, day: 1 }, { ...pm, day: lastDayPrevMonth }, true);
  }

  // 4B. Last N months ("pichle 6 mahine", "last 3 months", "last 12 months")
  const lastNMonthsM = low.match(/(?:last|past|pichle|pichhle|पिछले)\s*(\d{1,2})\s*(?:months?|mahin[ae])/i);
  if (lastNMonthsM) {
    const n = Math.min(24, Math.max(1, Number(lastNMonthsM[1]) || 6));
    const startMonth = new Date(Date.UTC(today.year, today.month - (n - 1), 1));
    return build(
      `last_${n}_months`,
      `Last ${n} Months`,
      { year: startMonth.getUTCFullYear(), month: startMonth.getUTCMonth(), day: 1 },
      today,
      true
    );
  }

  // 5. This month ("is mahine", "is month", "this month", "current month")
  if (/\b(?:this\s*month|current\s*month|is\s*(?:mahin[ae]|month)|iss\s*(?:mahin[ae]|month)|mahine\s*ka)\b|इस\s*(?:महीन|मंथ)/i.test(raw)) {
    const monthLabel = new Date(Date.UTC(today.year, today.month, 1)).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    return build('this_month', `This Month (${monthLabel})`, { year: today.year, month: today.month, day: 1 }, today, true);
  }

  // 5B. Specific named month ("november ki earning", "october month", "december 2025")
  const singleMonthM = raw.match(new RegExp(`\\b(${monthNamesPattern})\\b(?:\\s*(20\\d{2}))?`, 'i'));
  if (singleMonthM && !/\b(?:last|pichle|is|this)\s*(?:month|mahin[ae])\b/i.test(low)) {
    const mIdx = MONTH_MAP[singleMonthM[1].toLowerCase()];
    if (mIdx !== undefined) {
      let yr = singleMonthM[2] ? Number(singleMonthM[2]) : today.year;
      if (!singleMonthM[2] && mIdx > today.month) yr = today.year - 1;
      const lastDay = new Date(Date.UTC(yr, mIdx + 1, 0)).getUTCDate();
      const monthLabel = new Date(Date.UTC(yr, mIdx, 1)).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
      return build(`month_${yr}_${mIdx + 1}`, monthLabel, { year: yr, month: mIdx, day: 1 }, { year: yr, month: mIdx, day: lastDay }, true);
    }
  }

  // 6. This year ("is saal", "this year")
  if (/\b(?:this\s*year|is\s*saal|iss\s*saal)\b|इस\s*साल/i.test(raw)) {
    return build('this_year', 'This Year', { year: today.year, month: 0, day: 1 }, today, true);
  }

  // 7. Last week ("pichle hafte", "last week")
  if (/\b(?:last\s*week|pichle\s*hafte|pichhle\s*hafte)\b|पिछले\s*हफ्ते/i.test(raw)) {
    const startP = addDaysIst(today, -13);
    const endP = addDaysIst(today, -7);
    return build('last_week', 'Last Week', startP, endP, true);
  }

  // 8. This week ("is hafte", "this week")
  if (/\b(?:this\s*week|is\s*hafte|iss\s*hafte)\b|इस\s*हफ्ते/i.test(raw)) {
    const startP = addDaysIst(today, -today.dayOfWeek);
    return build('this_week', 'This Week', startP, today, true);
  }

  // 9. Day before yesterday ("parso")
  if (/\b(?:parso|parson|day\s*before\s*yesterday)\b|परसों|परसो/i.test(raw)) {
    const isFutureParso = /\b(?:aane\s*wal[ae]|upcoming|expected|checkout\s*hone|checking\s*out|arriving)\b|आने\s*वाले/i.test(raw);
    const target = addDaysIst(today, isFutureParso ? 2 : -2);
    return build(isFutureParso ? 'day_after_tomorrow' : 'day_before_yesterday', isFutureParso ? 'Day After Tomorrow' : 'Day Before Yesterday (Parso)', target, target, true);
  }

  // 10. Explicit Tomorrow vs Yesterday vs context-aware "kal"
  if (/\b(?:tomorrow|aane\s*wala\s*kal|kal\s*aane\s*wal[ae]|kal\s*ke\s*(?:checkout|arrival|booking))\b|आने\s*वाला\s*कल|कल\s*आने\s*वाले/i.test(raw)) {
    const tmrw = addDaysIst(today, 1);
    return build('tomorrow', 'Tomorrow (Kal)', tmrw, tmrw, true);
  }
  if (/\b(?:yesterday|pichla\s*kal|beeta\s*kal)\b|बीता\s*कल|पिछला\s*कल/i.test(raw)) {
    const yest = addDaysIst(today, -1);
    return build('yesterday', 'Yesterday (Kal)', yest, yest, true);
  }
  if (/\bkal\b|कल/i.test(raw)) {
    const isFutureContext =
      /\b(?:aane|aaenge|ayenge|arriving|arrival|upcoming|expected|schedule|checkout\s*wale|checkout\s*hone|check\s*out\s*wale|booking|bookings|reservation)\b|आने|आएंगे|अराइवल|चेकआउट\s*वाले/i.test(raw) &&
      !/\b(?:aaye\s*the|tha|the|thi|hua|hui|aaya|kamaya|collection|collect|kharcha|expense|sale|revenue|cash)\b|आए\s*थे|था|थे|हुआ|कमाया|आया/i.test(raw);
    const target = addDaysIst(today, isFutureContext ? 1 : -1);
    return build(isFutureContext ? 'tomorrow' : 'yesterday', isFutureContext ? 'Tomorrow (Kal)' : 'Yesterday (Kal)', target, target, true);
  }

  // 11. Today ("aaj", "today", "subah se abhi tak")
  if (/\b(?:today|aaj|subah\s*se|abhi\s*tak)\b|आज|सुबह\s*से/i.test(raw)) {
    return build('today', 'Today (Aaj)', today, today, true);
  }

  // Default: Today (marked explicit: false so orchestrator can inherit session date range on follow-up!)
  const fallbackKey = opts.defaultKey || 'today';
  if (fallbackKey === 'yesterday') {
    const yest = addDaysIst(today, -1);
    return build('yesterday', 'Yesterday (Kal)', yest, yest, false);
  }
  if (fallbackKey === 'this_month') {
    return build('this_month', 'This Month', { year: today.year, month: today.month, day: 1 }, today, false);
  }
  return build('today', 'Today (Aaj)', today, today, false);
}

module.exports = {
  resolveNaturalDateRange,
  toIstDateParts,
  istStartOfDay,
  istEndOfDay,
  addDaysIst,
  formatIstIsoDate
};
