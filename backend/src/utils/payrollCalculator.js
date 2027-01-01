function pad2(n) {
  return String(n).padStart(2, '0');
}

function parseHmToMins(hm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function formatMinsToHm(totalMins) {
  const normalized = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(normalized / 60))}:${pad2(normalized % 60)}`;
}

const SHIFT_PRESET_STARTS = {
  Morning: '07:00',
  Evening: '14:00',
  Night: '22:00',
  General: '09:00'
};

function resolveEffectiveShiftTimes(employee = {}, rule = {}) {
  const shiftHours = Math.max(
    1,
    Number(employee?.shiftHoursOverride) || Number(rule?.standardShiftHours) || 9
  );
  const presetStart = employee?.shift === 'General'
    ? (rule?.defaultShiftStartTime || '09:00')
    : (SHIFT_PRESET_STARTS[employee?.shift] || rule?.defaultShiftStartTime || '09:00');
  const startStr = parseHmToMins(employee?.shiftStartTime) !== null ? employee.shiftStartTime : presetStart;
  const startMins = parseHmToMins(startStr) ?? 540;
  const endStr = parseHmToMins(employee?.shiftEndTime) !== null
    ? employee.shiftEndTime
    : (employee?.shift === 'General' && parseHmToMins(rule?.defaultShiftEndTime) !== null && parseHmToMins(employee?.shiftStartTime) === null
      ? rule.defaultShiftEndTime
      : formatMinsToHm(startMins + shiftHours * 60));
  return { shiftStartTime: startStr, shiftEndTime: endStr, shiftHours };
}

/**
 * Automatically compute lateMinutes, isLate, overtimeMinutes & overtimeHours
 * from In Time & Out Time against Employee's Shift Timings and Payroll Rule.
 */
function computeShiftAttendanceMetrics({ status = 'P', inTime, outTime, employee = {}, rule = {} }) {
  const { shiftStartTime, shiftEndTime, shiftHours } = resolveEffectiveShiftTimes(employee, rule);
  const startMins = parseHmToMins(shiftStartTime);
  const endMins = parseHmToMins(shiftEndTime);
  const inMins = parseHmToMins(inTime);
  const outMins = parseHmToMins(outTime);
  const graceMins = Math.max(0, Number(rule?.lateGraceMinutes ?? 15));
  const otThresholdMins = Math.max(0, Number(rule?.overtimeMinThresholdMinutes ?? 30));

  let lateMinutes = 0;
  if (['P', 'HD'].includes(status) && inMins !== null && startMins !== null) {
    let diff = inMins - startMins;
    if (diff > 720) diff -= 1440;
    if (diff < -720) diff += 1440;
    lateMinutes = Math.max(0, diff);
  }
  const isLate = ['P', 'HD'].includes(status) && !employee?.lateExempt && lateMinutes > graceMins;

  let extraMins = 0;
  if (status !== 'L' && inMins !== null && outMins !== null) {
    let workedMins = outMins - inMins;
    if (workedMins < 0) workedMins += 1440;
    extraMins = status === 'WO' ? workedMins : Math.max(0, workedMins - shiftHours * 60);
  } else if (status !== 'L' && outMins !== null && endMins !== null) {
    let diff = outMins - endMins;
    if (diff > 720) diff -= 1440;
    if (diff < -720) diff += 1440;
    extraMins = Math.max(0, diff);
  }

  const otEnabled = rule?.overtimeEnabled !== false;
  const overtimeMinutes = otEnabled && extraMins >= otThresholdMins ? Math.round(extraMins) : 0;
  const overtimeHours = overtimeMinutes > 0 ? Math.round((overtimeMinutes / 60) * 100) / 100 : 0;

  return {
    shiftStartTime,
    shiftEndTime,
    lateMinutes,
    isLate,
    overtimeMinutes,
    overtimeHours
  };
}

function getMonthMetrics(monthStr, joiningDate) {
  const [y, m] = String(monthStr).split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const monthStart = new Date(y, m - 1, 1, 0, 0, 0, 0);
  const monthEnd = new Date(y, m - 1, daysInMonth, 23, 59, 59, 999);

  let eligibleDays = daysInMonth;
  let startDay = 1;
  if (joiningDate) {
    const jd = new Date(joiningDate);
    if (!Number.isNaN(jd.getTime())) {
      const jdDayOnly = new Date(jd.getFullYear(), jd.getMonth(), jd.getDate());
      if (jdDayOnly > monthEnd) {
        eligibleDays = 0;
      } else if (jdDayOnly >= monthStart && jdDayOnly <= monthEnd) {
        startDay = jdDayOnly.getDate();
        eligibleDays = Math.max(0, daysInMonth - startDay + 1);
      }
    }
  }
  return { daysInMonth, eligibleDays, startDay };
}

function shiftDateYmd(ymd, deltaDays) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function computeDailyRate(baseSalary, daysInMonth, rule, employee) {
  if (employee?.customDailyRate && Number(employee.customDailyRate) > 0) {
    return Number(employee.customDailyRate);
  }
  const basis = rule?.salaryBasis || 'calendar_days';
  let divisor = daysInMonth || 30;
  if (basis === 'fixed_30') divisor = 30;
  else if (basis === 'fixed_26') divisor = 26;
  else if (basis === 'working_days') {
    const rawOffs = rule?.paidWeekOffsPerMonth;
    const offs = Math.max(0, rawOffs !== undefined && rawOffs !== null ? Number(rawOffs) : 4);
    divisor = Math.max(1, (daysInMonth || 30) - offs);
  }
  return divisor > 0 ? baseSalary / divisor : 0;
}

/**
 * Compute full monthly salary breakdown from employee, rule policy, and attendance records.
 */
function computeMonthlyPayrollBreakdown({ employee, month, baseSalaryOverride, rule = {}, attendanceRecords = [] }) {
  const { daysInMonth, eligibleDays } = getMonthMetrics(month, employee?.joiningDate);
  const baseSalary = Math.max(0, Number(baseSalaryOverride !== undefined ? baseSalaryOverride : employee?.baseSalary) || 0);

  const shiftHours = Math.max(
    1,
    Number(employee?.shiftHoursOverride) || Number(rule?.standardShiftHours) || 9
  );
  const calendarPerDay = daysInMonth > 0 ? baseSalary / daysInMonth : 0;
  const proRataBase = eligibleDays === daysInMonth ? baseSalary : Math.round(calendarPerDay * eligibleDays);
  const dailyRate = computeDailyRate(baseSalary, daysInMonth, rule, employee);
  const hourlyRate = shiftHours > 0 ? dailyRate / shiftHours : 0;

  let present = 0;
  let halfDay = 0;
  let leave = 0;
  let uninformedLeave = 0;
  let weekOff = 0;
  let lateCount = 0;
  let waivedLateCount = 0;
  let totalLateMinutes = 0;
  const lateRecordsList = [];
  let totalOvertimeHours = 0;
  let overtimePayRaw = 0;

  const sortedRecords = [...attendanceRecords].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const byDate = new Map();
  for (const r of sortedRecords) {
    byDate.set(String(r.date), r);
  }

  const graceMins = Math.max(0, Number(rule?.lateGraceMinutes ?? 15));
  const otEnabled = rule?.overtimeEnabled !== false;
  const otThresholdHours = Math.max(0, Number(rule?.overtimeMinThresholdMinutes ?? 30)) / 60;
  const otMode = rule?.overtimeCalculationMode || 'hourly_multiplier';
  const otMult = Math.max(0.5, Number(rule?.overtimeMultiplier ?? 1.5));
  const otHolidayMult = Math.max(1, Number(rule?.overtimeHolidayMultiplier ?? 2));
  const otFixedHourly = Math.max(0, Number(rule?.overtimeFixedHourlyRate) || 0);
  const otFixedShift = Math.max(0, Number(rule?.overtimeFixedShiftRate) || 0);
  const empOtHourlyOverride = Number(employee?.overtimeHourlyOverride) > 0 ? Number(employee.overtimeHourlyOverride) : 0;

  let sandwichWeekOffs = 0;

  for (const r of sortedRecords) {
    if (r.status === 'P') {
      present += 1;
    } else if (r.status === 'HD') {
      halfDay += 1;
    } else if (r.status === 'L') {
      leave += 1;
      if (r.isUninformedLeave) uninformedLeave += 1;
    } else if (r.status === 'WO') {
      // Check Sandwich Policy: if day before and day after WO are both 'L'
      if (rule?.weeklyOffPolicy === 'sandwich') {
        const prev = byDate.get(shiftDateYmd(r.date, -1));
        const next = byDate.get(shiftDateYmd(r.date, 1));
        if (prev?.status === 'L' && next?.status === 'L') {
          sandwichWeekOffs += 1;
        } else {
          weekOff += 1;
        }
      } else {
        weekOff += 1;
      }
    }

    // Late penalty evaluation (only on worked days; respect employee.lateExempt & daily lateWaived)
    const rawLateMins = Number(r.lateMinutes) || 0;
    const hasFlagOnlyLate = Boolean(r.isLate) && rawLateMins <= 0;
    const isMarkedLate = !employee?.lateExempt && (hasFlagOnlyLate || rawLateMins > graceMins);
    if (isMarkedLate && ['P', 'HD'].includes(r.status)) {
      if (r.lateWaived) {
        waivedLateCount += 1;
      } else {
        lateCount += 1;
        const excessMins = hasFlagOnlyLate ? 15 : (rawLateMins - graceMins);
        totalLateMinutes += excessMins;
        lateRecordsList.push(excessMins);
      }
    }

    // Overtime evaluation
    const rawOtHours = Math.max(
      0,
      Number(r.overtimeHours) || (Number(r.overtimeMinutes) ? Number(r.overtimeMinutes) / 60 : 0)
    );
    if (otEnabled && rawOtHours > 0 && rawOtHours >= otThresholdHours && r.status !== 'L') {
      totalOvertimeHours += rawOtHours;
      const isHolidayWork = r.status === 'WO';
      if (empOtHourlyOverride > 0) {
        overtimePayRaw += rawOtHours * empOtHourlyOverride;
      } else if (otMode === 'fixed_hourly_rate') {
        const rate = otFixedHourly > 0 ? otFixedHourly : hourlyRate * otMult;
        overtimePayRaw += rawOtHours * (isHolidayWork ? rate * (otHolidayMult / Math.max(1, otMult)) : rate);
      } else if (otMode === 'fixed_per_extra_shift') {
        const shiftEquivalent = rawOtHours / shiftHours;
        const rate = otFixedShift > 0 ? otFixedShift : dailyRate * otMult;
        overtimePayRaw += shiftEquivalent * rate;
      } else {
        const mult = isHolidayWork ? otHolidayMult : otMult;
        overtimePayRaw += rawOtHours * hourlyRate * mult;
      }
    }
  }

  // Excess Week Off deduction if weeklyOffPolicy === 'excess_only'
  let excessWeekOffs = 0;
  if (rule?.weeklyOffPolicy === 'excess_only') {
    const allowedWos = Math.max(0, Number(rule?.paidWeekOffsPerMonth ?? 4));
    if (weekOff > allowedWos) {
      excessWeekOffs = weekOff - allowedWos;
    }
  }

  // 1. Leave Deduction
  const freeLeaves = Math.max(0, Number(rule?.freePaidLeavesPerMonth) || 0);
  const leaveMult = Math.max(0, Number(rule?.leaveDeductionMultiplier ?? 1));
  const chargeableRegularLeaves = Math.max(0, leave - uninformedLeave - freeLeaves);
  const unpaidWeekOffDays = sandwichWeekOffs + excessWeekOffs;
  const leaveDeduction = Math.round(
    dailyRate * (chargeableRegularLeaves * leaveMult + uninformedLeave * Math.max(2, leaveMult) + unpaidWeekOffDays)
  );

  // 2. Half-Day Deduction
  const halfDayMult = Math.max(0, Number(rule?.halfDayDeductionMultiplier ?? 0.5));
  const halfDayDeduction = Math.round(dailyRate * halfDay * halfDayMult);

  const attendanceDeduction = leaveDeduction + halfDayDeduction;

  // 3. Late Penalty
  const lateMode = rule?.lateRuleMode || 'grace_count_to_half_day';
  const freeLates = Math.max(0, Number(rule?.freeLatesPerMonth) || 0);
  const chargeableLateCount = Math.max(0, lateCount - freeLates);
  let latePenalty = 0;

  if (lateMode === 'grace_count_to_half_day' && chargeableLateCount > 0) {
    const latesPerHd = Math.max(1, Number(rule?.latesPerHalfDay) || 3);
    const halfDayUnits = Math.floor(chargeableLateCount / latesPerHd);
    latePenalty = Math.round(halfDayUnits * halfDayMult * dailyRate);
  } else if (lateMode === 'fixed_per_late' && chargeableLateCount > 0) {
    const perLateAmt = Math.max(0, Number(rule?.fixedPenaltyPerLate) || 0);
    latePenalty = Math.round(chargeableLateCount * perLateAmt);
  } else if (lateMode === 'per_minute' && chargeableLateCount > 0 && totalLateMinutes > 0) {
    const lateMult = Math.max(0, Number(rule?.latePerMinuteMultiplier ?? 1));
    const chargeableMins = lateRecordsList.slice(freeLates).reduce((s, m) => s + m, 0);
    latePenalty = Math.round((hourlyRate / 60) * chargeableMins * lateMult);
  }

  const overtimePay = Math.round(overtimePayRaw);
  const grossAfterAttendance = Math.max(0, proRataBase - attendanceDeduction - latePenalty + overtimePay);

  // 4. Evaluate Dynamic Recurring Components (Additions & Deductions)
  const autoAdditions = [];
  const autoDeductions = [];
  const components = Array.isArray(rule?.dynamicComponents) ? rule.dynamicComponents : [];
  const skipAutoComponentsForUnconfiguredZero = baseSalary <= 0 && present === 0 && halfDay === 0 && totalOvertimeHours === 0;

  for (const comp of components) {
    if (skipAutoComponentsForUnconfiguredZero) continue;
    if (!comp || comp.isActive === false || !comp.title) continue;
    const minT = Math.max(0, Number(comp.minSalaryThreshold) || 0);
    const maxT = Math.max(0, Number(comp.maxSalaryThreshold) || 0);
    if (minT > 0 && baseSalary < minT) continue;
    if (maxT > 0 && baseSalary > maxT) continue;

    const val = Math.max(0, Number(comp.value) || 0);
    let computed = 0;
    if (comp.calcMode === 'fixed_monthly') {
      // Prorate fixed monthly allowance/deduction only if employee joined mid-month
      computed = eligibleDays === daysInMonth ? val : Math.round((val / (daysInMonth || 30)) * eligibleDays);
    } else if (comp.calcMode === 'percent_of_base') {
      computed = Math.round((proRataBase * val) / 100);
    } else if (comp.calcMode === 'percent_of_earned') {
      computed = Math.round((grossAfterAttendance * val) / 100);
    } else if (comp.calcMode === 'per_present_day') {
      computed = Math.round((present + halfDay * 0.5) * val);
    }

    const cap = Math.max(0, Number(comp.capAmount) || 0);
    if (cap > 0 && computed > cap) computed = cap;
    if (computed <= 0) continue;

    const item = {
      title: comp.title,
      category: comp.calcMode === 'percent_of_base' || comp.calcMode === 'percent_of_earned'
        ? `${val}% Rule`
        : comp.calcMode === 'per_present_day'
          ? `₹${val}/day`
          : 'Monthly Rule',
      amount: computed,
      notes: comp.notes || ''
    };
    if (comp.type === 'addition') autoAdditions.push(item);
    else autoDeductions.push(item);
  }

  // Transparent calculation breakdown notes
  const calculationNotes = [
    `Policy: ${rule?.name || 'Default Hotel Policy'} (${rule?.salaryBasis || 'calendar_days'}, ${shiftHours}h/day) • Daily ₹${Math.round(dailyRate)} • Hourly ₹${Math.round(hourlyRate)}`
  ];
  if (eligibleDays < daysInMonth) {
    calculationNotes.push(`Joining Pro-Rata: ${eligibleDays}/${daysInMonth} eligible days = ₹${proRataBase.toLocaleString('en-IN')}`);
  }
  if (leave > 0 || sandwichWeekOffs > 0 || excessWeekOffs > 0) {
    calculationNotes.push(
      `Leaves: ${leave} marked${freeLeaves > 0 ? ` (${freeLeaves} free paid)` : ''}${uninformedLeave > 0 ? `, ${uninformedLeave} uninformed 2x` : ''}${sandwichWeekOffs > 0 ? `, ${sandwichWeekOffs} sandwich WO` : ''} → Cut -₹${leaveDeduction.toLocaleString('en-IN')}`
    );
  }
  if (halfDay > 0) {
    calculationNotes.push(`Half Days: ${halfDay} × ${halfDayMult}x → Cut -₹${halfDayDeduction.toLocaleString('en-IN')}`);
  }
  if (employee?.lateExempt) {
    calculationNotes.push('Late Exemption: Staff is exempt from late penalties');
  } else if (lateCount > 0 || waivedLateCount > 0) {
    calculationNotes.push(
      `Late Coming: ${lateCount} marked${freeLates > 0 ? ` (${freeLates} free)` : ''}${waivedLateCount > 0 ? `, ${waivedLateCount} maaf` : ''}, mode "${lateMode}" → Penalty -₹${latePenalty.toLocaleString('en-IN')}`
    );
  }
  if (totalOvertimeHours > 0) {
    calculationNotes.push(
      `Overtime: ${Math.round(totalOvertimeHours * 100) / 100} hrs worked (${otMode}) → +₹${overtimePay.toLocaleString('en-IN')}`
    );
  }

  return {
    daysInMonth,
    eligibleDays,
    baseSalary,
    proRataBase,
    dailyRate: Math.round(dailyRate * 100) / 100,
    hourlyRate: Math.round(hourlyRate * 100) / 100,
    leaveDeduction,
    halfDayDeduction,
    attendanceDeduction,
    latePenalty,
    overtimePay,
    autoAdditions,
    autoDeductions,
    attendanceSummary: {
      present,
      halfDay,
      leave,
      uninformedLeave,
      weekOff,
      lateCount,
      waivedLateCount,
      chargeableLateCount,
      totalLateMinutes,
      totalOvertimeHours: Math.round(totalOvertimeHours * 100) / 100,
      sandwichWeekOffs
    },
    calculationNotes
  };
}

module.exports = {
  getMonthMetrics,
  resolveEffectiveShiftTimes,
  computeShiftAttendanceMetrics,
  computeMonthlyPayrollBreakdown
};
