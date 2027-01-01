const StaffEmployee = require('../models/StaffEmployee');
const StaffPayroll = require('../models/StaffPayroll');
const StaffAttendance = require('../models/StaffAttendance');
const PayrollRule = require('../models/PayrollRule');
const User = require('../models/User');
const Hostel = require('../models/Hostel');
const Expense = require('../models/Expense');
const { userId } = require('../utils/hostelAccess');
const { computeMonthlyPayrollBreakdown, computeShiftAttendanceMetrics, resolveEffectiveShiftTimes } = require('../utils/payrollCalculator');

function getCurrentMonthStr() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).slice(0, 7);
}

function getTodayISTStr() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

async function getOwnedHostelIds(reqUser) {
  if (reqUser?.role === 'superadmin') {
    const allHostels = await Hostel.find({}).select('_id');
    return allHostels.map((h) => h._id);
  }
  const myHostels = await Hostel.find({ owner: userId(reqUser) }).select('_id');
  return myHostels.map((h) => h._id);
}

async function userOwnsHostel(reqUser, hostelId) {
  if (reqUser?.role === 'superadmin') return true;
  return Boolean(await Hostel.exists({ _id: hostelId, owner: userId(reqUser) }));
}

async function ensureDefaultRuleForHostel(hostelId, actorId = null) {
  if (!hostelId) return null;
  let def = await PayrollRule.findOne({ hostel: hostelId, isDefault: true }).lean();
  if (def) return def;
  let any = await PayrollRule.findOne({ hostel: hostelId }).sort({ createdAt: 1 });
  if (any) {
    any.isDefault = true;
    await any.save();
    return any.toObject();
  }
  try {
    const created = await PayrollRule.create({
      hostel: hostelId,
      name: 'Standard Hotel Policy',
      description: 'Default salary, overtime & deduction policy',
      isDefault: true,
      salaryBasis: 'calendar_days',
      standardShiftHours: 9,
      paidWeekOffsPerMonth: 4,
      freePaidLeavesPerMonth: 0,
      leaveDeductionMultiplier: 1,
      halfDayDeductionMultiplier: 0.5,
      weeklyOffPolicy: 'paid',
      lateRuleMode: 'grace_count_to_half_day',
      lateGraceMinutes: 15,
      freeLatesPerMonth: 0,
      latesPerHalfDay: 3,
      fixedPenaltyPerLate: 100,
      overtimeEnabled: true,
      overtimeMinThresholdMinutes: 30,
      overtimeCalculationMode: 'hourly_multiplier',
      overtimeMultiplier: 1.5,
      overtimeHolidayMultiplier: 2,
      dynamicComponents: [],
      createdBy: actorId
    });
    return created.toObject();
  } catch (_) {
    return await PayrollRule.findOne({ hostel: hostelId }).lean();
  }
}

async function resolveRuleForEmployee(emp, ruleCache = null) {
  const empHostelId = String(emp.hostel?._id || emp.hostel);
  if (emp.payrollRule) {
    const rId = String(emp.payrollRule?._id || emp.payrollRule);
    if (ruleCache?.has(rId)) return ruleCache.get(rId);
    const found = await PayrollRule.findById(rId).lean();
    if (found) {
      ruleCache?.set(rId, found);
      return found;
    }
  }
  const defKey = `default:${empHostelId}`;
  if (ruleCache?.has(defKey)) return ruleCache.get(defKey);
  const defRule = await ensureDefaultRuleForHostel(empHostelId);
  if (defRule) ruleCache?.set(defKey, defRule);
  return defRule || {};
}

async function syncSheetWithAttendanceAndProRata(emp, month, ruleCache = null, { skipIfPastPaid = false } = {}) {
  let sheet = await StaffPayroll.findOne({ employee: emp._id, month });
  const isPastMonth = month < getCurrentMonthStr();
  if (skipIfPastPaid && isPastMonth && sheet && sheet.status === 'Paid') {
    return sheet;
  }
  const baseSalary = sheet && isPastMonth ? (Number(sheet.baseSalary) || 0) : (Number(emp.baseSalary) || 0);

  const [rule, records] = await Promise.all([
    resolveRuleForEmployee(emp, ruleCache),
    StaffAttendance.find({ employee: emp._id, month }).lean()
  ]);

  const calc = computeMonthlyPayrollBreakdown({
    employee: emp,
    month,
    baseSalaryOverride: baseSalary,
    rule,
    attendanceRecords: records
  });

  if (!sheet) {
    sheet = new StaffPayroll({
      employee: emp._id,
      hostel: emp.hostel._id || emp.hostel,
      month,
      baseSalary: calc.baseSalary
    });
  }

  sheet.baseSalary = calc.baseSalary;
  sheet.daysInMonth = calc.daysInMonth;
  sheet.eligibleDays = calc.eligibleDays;
  sheet.proRataBase = calc.proRataBase;
  sheet.leaveDeduction = calc.leaveDeduction;
  sheet.halfDayDeduction = calc.halfDayDeduction;
  sheet.attendanceDeduction = calc.attendanceDeduction;
  sheet.latePenalty = calc.latePenalty;
  sheet.overtimePay = calc.overtimePay;
  sheet.ruleApplied = {
    ruleId: rule?._id || null,
    ruleName: rule?.name || 'Standard Hotel Policy',
    salaryBasis: rule?.salaryBasis || 'calendar_days',
    standardShiftHours: Number(emp.shiftHoursOverride) || Number(rule?.standardShiftHours) || 9,
    dailyRate: calc.dailyRate,
    hourlyRate: calc.hourlyRate
  };
  sheet.attendanceSummary = calc.attendanceSummary;
  sheet.autoAdditions = calc.autoAdditions;
  sheet.autoDeductions = calc.autoDeductions;
  sheet.calculationNotes = calc.calculationNotes;

  sheet.recalculate();
  await sheet.save();
  return sheet;
}

// Ensure every receptionist User in owner's hostels also has a StaffEmployee payroll profile
async function syncLoginReceptionists(hostelIds, actorId) {
  if (!hostelIds.length) return;
  const receptionists = await User.find({
    role: 'receptionist',
    assignedHostel: { $in: hostelIds }
  }).select('_id name phone assignedHostel isActive').lean();

  for (const r of receptionists) {
    if (!r.assignedHostel) continue;
    await StaffEmployee.findOneAndUpdate(
      { linkedUser: r._id },
      {
        $set: {
          hostel: r.assignedHostel,
          isActive: r.isActive !== false
        },
        $setOnInsert: {
          linkedUser: r._id,
          name: r.name,
          phone: r.phone || '',
          designation: 'Receptionist',
          baseSalary: 0,
          createdBy: actorId
        }
      },
      { upsert: true }
    );
  }
}

// ===========================================================================
// DYNAMIC PAYROLL RULES ENGINE (Policies, Overtime, Late Cuts, Auto-Deductions)
// ===========================================================================

exports.getRules = async (req, res, next) => {
  try {
    const hostelIds = await getOwnedHostelIds(req.user);
    const scoped = (req.query.hostel && req.query.hostel !== 'all' && hostelIds.some((id) => String(id) === String(req.query.hostel)))
      ? [req.query.hostel]
      : hostelIds;

    for (const hId of scoped) {
      await ensureDefaultRuleForHostel(hId, userId(req.user));
    }

    const rules = await PayrollRule.find({ hostel: { $in: scoped } })
      .populate('hostel', 'name')
      .sort({ isDefault: -1, createdAt: 1 })
      .lean();

    res.status(200).json({ success: true, count: rules.length, data: rules });
  } catch (err) {
    next(err);
  }
};

exports.createRule = async (req, res, next) => {
  try {
    const { hostel, isDefault } = req.body;
    if (!hostel || !(await userOwnsHostel(req.user, hostel))) {
      return res.status(403).json({ success: false, message: 'Not authorized for this property' });
    }
    if (isDefault) {
      await PayrollRule.updateMany({ hostel }, { $set: { isDefault: false } });
    }
    const rule = await PayrollRule.create({
      ...req.body,
      hostel,
      createdBy: userId(req.user)
    });
    if (isDefault) {
      const curMonth = getCurrentMonthStr();
      const emps = await StaffEmployee.find({ hostel, isActive: true }).lean();
      const ruleCache = new Map();
      for (const e of emps) {
        await syncSheetWithAttendanceAndProRata(e, curMonth, ruleCache);
      }
    }
    res.status(201).json({ success: true, data: rule });
  } catch (err) {
    next(err);
  }
};

exports.updateRule = async (req, res, next) => {
  try {
    const rule = await PayrollRule.findById(req.params.id);
    if (!rule) return res.status(404).json({ success: false, message: 'Payroll rule not found' });
    if (!(await userOwnsHostel(req.user, rule.hostel))) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    if (req.body.isDefault) {
      await PayrollRule.updateMany({ hostel: rule.hostel, _id: { $ne: rule._id } }, { $set: { isDefault: false } });
    }

    const allowedFields = [
      'name', 'description', 'isDefault', 'isActive',
      'salaryBasis', 'standardShiftHours', 'defaultShiftStartTime', 'defaultShiftEndTime', 'paidWeekOffsPerMonth',
      'freePaidLeavesPerMonth', 'leaveDeductionMultiplier', 'halfDayDeductionMultiplier', 'weeklyOffPolicy',
      'lateRuleMode', 'lateGraceMinutes', 'freeLatesPerMonth', 'latesPerHalfDay', 'fixedPenaltyPerLate', 'latePerMinuteMultiplier',
      'overtimeEnabled', 'overtimeMinThresholdMinutes', 'overtimeCalculationMode',
      'overtimeMultiplier', 'overtimeFixedHourlyRate', 'overtimeFixedShiftRate', 'overtimeHolidayMultiplier',
      'dynamicComponents'
    ];
    for (const f of allowedFields) {
      if (req.body[f] !== undefined) {
        rule[f] = req.body[f];
      }
    }
    await rule.save();

    // Recalculate current month payroll for active staff in this hostel
    const curMonth = getCurrentMonthStr();
    const emps = await StaffEmployee.find({ hostel: rule.hostel, isActive: true }).lean();
    const ruleCache = new Map();
    for (const e of emps) {
      await syncSheetWithAttendanceAndProRata(e, curMonth, ruleCache);
    }

    res.status(200).json({ success: true, data: rule });
  } catch (err) {
    next(err);
  }
};

exports.deleteRule = async (req, res, next) => {
  try {
    const rule = await PayrollRule.findById(req.params.id);
    if (!rule) return res.status(404).json({ success: false, message: 'Payroll rule not found' });
    if (!(await userOwnsHostel(req.user, rule.hostel))) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    if (rule.isDefault) {
      return res.status(400).json({ success: false, message: 'Cannot delete the default property rule. Set another rule as default first.' });
    }
    const affectedEmps = await StaffEmployee.find({ hostel: rule.hostel, payrollRule: rule._id, isActive: true }).lean();
    await StaffEmployee.updateMany({ payrollRule: rule._id }, { $set: { payrollRule: null } });
    await rule.deleteOne();
    if (affectedEmps.length > 0) {
      const curMonth = getCurrentMonthStr();
      const ruleCache = new Map();
      for (const e of affectedEmps) {
        await syncSheetWithAttendanceAndProRata({ ...e, payrollRule: null }, curMonth, ruleCache);
      }
    }
    res.status(200).json({ success: true, data: {} });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// EMPLOYEES CRUD
// ===========================================================================

exports.getEmployees = async (req, res, next) => {
  try {
    const hostelIds = await getOwnedHostelIds(req.user);
    await syncLoginReceptionists(hostelIds, userId(req.user));
    const query = { hostel: { $in: hostelIds } };
    if (req.query.hostel && req.query.hostel !== 'all') {
      const allowed = hostelIds.some((id) => String(id) === String(req.query.hostel));
      if (allowed) query.hostel = req.query.hostel;
    }
    const employees = await StaffEmployee.find(query)
      .populate('hostel', 'name')
      .populate('linkedUser', 'email isActive')
      .populate('payrollRule', 'name salaryBasis standardShiftHours defaultShiftStartTime defaultShiftEndTime overtimeEnabled overtimeCalculationMode overtimeMultiplier overtimeFixedHourlyRate')
      .sort({ isActive: -1, createdAt: -1 })
      .lean();
    res.status(200).json({ success: true, count: employees.length, data: employees });
  } catch (err) {
    next(err);
  }
};

exports.createEmployee = async (req, res, next) => {
  try {
    const {
      hostel, name, phone, designation, shift, shiftStartTime, shiftEndTime, lateExempt, idProofType, idProofNumber,
      emergencyContact, baseSalary, joiningDate, notes, includeInExpense,
      payrollRule, shiftHoursOverride, customDailyRate, overtimeHourlyOverride
    } = req.body;
    const owned = await userOwnsHostel(req.user, hostel);
    if (!owned) {
      return res.status(403).json({ success: false, message: 'Not authorized for this property' });
    }
    const emp = await StaffEmployee.create({
      hostel,
      name,
      phone: phone || '',
      designation: designation || 'Housekeeping',
      shift: shift || 'General',
      shiftStartTime: String(shiftStartTime || '').trim(),
      shiftEndTime: String(shiftEndTime || '').trim(),
      lateExempt: Boolean(lateExempt),
      idProofType: idProofType || 'Aadhaar',
      idProofNumber: idProofNumber || '',
      emergencyContact: emergencyContact || '',
      baseSalary: Math.max(0, Number(baseSalary) || 0),
      payrollRule: payrollRule || null,
      shiftHoursOverride: shiftHoursOverride ? Number(shiftHoursOverride) : null,
      customDailyRate: customDailyRate ? Number(customDailyRate) : null,
      overtimeHourlyOverride: overtimeHourlyOverride ? Number(overtimeHourlyOverride) : null,
      joiningDate: joiningDate ? new Date(joiningDate) : new Date(),
      includeInExpense: includeInExpense !== undefined ? Boolean(includeInExpense) : true,
      notes: notes || '',
      createdBy: userId(req.user)
    });
    res.status(201).json({ success: true, data: emp });
  } catch (err) {
    next(err);
  }
};

exports.updateEmployee = async (req, res, next) => {
  try {
    const emp = await StaffEmployee.findById(req.params.id);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await userOwnsHostel(req.user, emp.hostel);
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    const {
      hostel, name, phone, designation, shift, shiftStartTime, shiftEndTime, lateExempt, idProofType, idProofNumber,
      emergencyContact, baseSalary, joiningDate, isActive, includeInExpense, notes,
      payrollRule, shiftHoursOverride, customDailyRate, overtimeHourlyOverride
    } = req.body;

    if (hostel && String(hostel) !== String(emp.hostel)) {
      if (!(await userOwnsHostel(req.user, hostel))) {
        return res.status(403).json({ success: false, message: 'Not authorized for target property' });
      }
      emp.hostel = hostel;
    }
    if (name !== undefined) emp.name = name;
    if (phone !== undefined) emp.phone = phone;
    if (designation !== undefined) emp.designation = designation;
    if (shift !== undefined) emp.shift = shift;
    if (shiftStartTime !== undefined) emp.shiftStartTime = String(shiftStartTime || '').trim();
    if (shiftEndTime !== undefined) emp.shiftEndTime = String(shiftEndTime || '').trim();
    if (lateExempt !== undefined) emp.lateExempt = Boolean(lateExempt);
    if (idProofType !== undefined) emp.idProofType = idProofType;
    if (idProofNumber !== undefined) emp.idProofNumber = idProofNumber;
    if (emergencyContact !== undefined) emp.emergencyContact = emergencyContact;
    if (baseSalary !== undefined) emp.baseSalary = Math.max(0, Number(baseSalary) || 0);
    if (payrollRule !== undefined) emp.payrollRule = payrollRule || null;
    if (shiftHoursOverride !== undefined) emp.shiftHoursOverride = shiftHoursOverride ? Number(shiftHoursOverride) : null;
    if (customDailyRate !== undefined) emp.customDailyRate = customDailyRate ? Number(customDailyRate) : null;
    if (overtimeHourlyOverride !== undefined) emp.overtimeHourlyOverride = overtimeHourlyOverride ? Number(overtimeHourlyOverride) : null;
    if (joiningDate) emp.joiningDate = new Date(joiningDate);
    if (isActive !== undefined) emp.isActive = Boolean(isActive);
    if (includeInExpense !== undefined) emp.includeInExpense = Boolean(includeInExpense);
    if (notes !== undefined) emp.notes = notes;
    await emp.save();

    const curMonth = getCurrentMonthStr();
    await syncSheetWithAttendanceAndProRata(emp, curMonth);

    res.status(200).json({ success: true, data: emp });
  } catch (err) {
    next(err);
  }
};

exports.deleteEmployee = async (req, res, next) => {
  try {
    const emp = await StaffEmployee.findById(req.params.id);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await userOwnsHostel(req.user, emp.hostel);
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    await Promise.all([
      StaffPayroll.deleteMany({ employee: emp._id }),
      StaffAttendance.deleteMany({ employee: emp._id })
    ]);
    await emp.deleteOne();
    res.status(200).json({ success: true, data: {} });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// MONTHLY PAYROLL & RULE COMPUTATION
// ===========================================================================

exports.getMonthlyPayroll = async (req, res, next) => {
  try {
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : getCurrentMonthStr();
    const hostelIds = await getOwnedHostelIds(req.user);
    await syncLoginReceptionists(hostelIds, userId(req.user));

    const scopedHostelIds = (req.query.hostel && req.query.hostel !== 'all' && hostelIds.some((id) => String(id) === String(req.query.hostel)))
      ? [req.query.hostel]
      : hostelIds;

    for (const hId of scopedHostelIds) {
      await ensureDefaultRuleForHostel(hId, userId(req.user));
    }

    const existingPayrollEmpIds = await StaffPayroll.distinct('employee', { hostel: { $in: scopedHostelIds }, month });
    const [employees, rules] = await Promise.all([
      StaffEmployee.find({
        hostel: { $in: scopedHostelIds },
        $or: [{ isActive: true }, { _id: { $in: existingPayrollEmpIds } }]
      })
        .populate('hostel', 'name')
        .populate('payrollRule', 'name salaryBasis standardShiftHours defaultShiftStartTime defaultShiftEndTime overtimeEnabled overtimeCalculationMode overtimeMultiplier overtimeFixedHourlyRate')
        .sort({ name: 1 })
        .lean(),
      PayrollRule.find({ hostel: { $in: scopedHostelIds } }).populate('hostel', 'name').sort({ isDefault: -1, createdAt: 1 }).lean()
    ]);

    const ruleCache = new Map();
    for (const r of rules) {
      ruleCache.set(String(r._id), r);
      if (r.isDefault) ruleCache.set(`default:${String(r.hostel?._id || r.hostel)}`, r);
    }

    const rows = [];
    const skipIfPastPaid = req.query.recalculate !== 'true';
    for (const emp of employees) {
      const sheetDoc = await syncSheetWithAttendanceAndProRata(emp, month, ruleCache, { skipIfPastPaid });
      const sheet = sheetDoc.toObject();
      const addonTotal = (sheet.addons || []).reduce((s, a) => s + (Number(a.amount) || 0), 0);
      const deductionTotal = (sheet.deductions || []).reduce((s, d) => s + (Number(d.amount) || 0), 0);
      const autoAddonTotal = (sheet.autoAdditions || []).reduce((s, a) => s + (Number(a.amount) || 0), 0);
      const autoDeductionTotal = (sheet.autoDeductions || []).reduce((s, d) => s + (Number(d.amount) || 0), 0);
      const balance = Math.max(0, (Number(sheet.netSalary) || 0) - (Number(sheet.paidAmount) || 0));
      rows.push({
        ...sheet,
        employee: emp,
        addonTotal,
        deductionTotal,
        autoAddonTotal,
        autoDeductionTotal,
        balance
      });
    }

    const summary = rows.reduce(
      (acc, r) => {
        acc.totalBase += Number(r.baseSalary) || 0;
        acc.totalOvertime += Number(r.overtimePay) || 0;
        acc.totalAddons += (Number(r.addonTotal) || 0) + (Number(r.autoAddonTotal) || 0);
        acc.totalDeductions +=
          (Number(r.deductionTotal) || 0) +
          (Number(r.autoDeductionTotal) || 0) +
          (Number(r.attendanceDeduction) || 0) +
          (Number(r.latePenalty) || 0);
        acc.totalNet += Number(r.netSalary) || 0;
        acc.totalPaid += Number(r.paidAmount) || 0;
        acc.totalPending += Number(r.balance) || 0;
        return acc;
      },
      { totalBase: 0, totalOvertime: 0, totalAddons: 0, totalDeductions: 0, totalNet: 0, totalPaid: 0, totalPending: 0 }
    );

    res.status(200).json({ success: true, month, summary, rules, data: rows });
  } catch (err) {
    next(err);
  }
};

exports.addAdjustment = async (req, res, next) => {
  try {
    const { employeeId } = req.params;
    const rawMonth = req.body.month || getCurrentMonthStr();
    const month = /^\d{4}-\d{2}$/.test(String(rawMonth)) ? String(rawMonth) : null;
    if (!month) return res.status(400).json({ success: false, message: 'Valid month (YYYY-MM) required' });
    const { type, title, category, amount, notes } = req.body;
    const emp = await StaffEmployee.findById(employeeId);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await userOwnsHostel(req.user, emp.hostel);
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    const amt = Number(amount);
    if (!title || !Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ success: false, message: 'Valid title and positive amount required' });
    }

    const sheet = await syncSheetWithAttendanceAndProRata(emp, month);

    const item = {
      title: String(title).trim(),
      category: category || (type === 'addon' ? 'Bonus' : 'Advance'),
      amount: amt,
      notes: notes || ''
    };
    if (type === 'addon') sheet.addons.push(item);
    else sheet.deductions.push(item);

    sheet.recalculate();
    await sheet.save();
    res.status(200).json({ success: true, data: sheet });
  } catch (err) {
    next(err);
  }
};

exports.removeAdjustment = async (req, res, next) => {
  try {
    const { employeeId, type, itemId } = req.params;
    const rawMonth = req.query.month || getCurrentMonthStr();
    const month = /^\d{4}-\d{2}$/.test(String(rawMonth)) ? String(rawMonth) : null;
    if (!month) return res.status(400).json({ success: false, message: 'Valid month (YYYY-MM) required' });
    const emp = await StaffEmployee.findById(employeeId);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await userOwnsHostel(req.user, emp.hostel);
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    const sheet = await StaffPayroll.findOne({ employee: emp._id, month });
    if (!sheet) return res.status(404).json({ success: false, message: 'Payroll sheet not found' });

    if (type === 'addon') {
      sheet.addons = sheet.addons.filter((a) => String(a._id) !== String(itemId));
    } else {
      sheet.deductions = sheet.deductions.filter((d) => String(d._id) !== String(itemId));
    }
    sheet.recalculate();
    await sheet.save();
    res.status(200).json({ success: true, data: sheet });
  } catch (err) {
    next(err);
  }
};

exports.paySalary = async (req, res, next) => {
  try {
    const { employeeId } = req.params;
    const rawMonth = req.body.month || getCurrentMonthStr();
    const month = /^\d{4}-\d{2}$/.test(String(rawMonth)) ? String(rawMonth) : null;
    if (!month) return res.status(400).json({ success: false, message: 'Valid month (YYYY-MM) required' });
    const { amount, paymentMethod = 'Cash', notes = '', includeInExpense } = req.body;
    const emp = await StaffEmployee.findById(employeeId);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await userOwnsHostel(req.user, emp.hostel);
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    const payAmt = Number(amount);
    if (!Number.isFinite(payAmt) || payAmt < 1) {
      return res.status(400).json({ success: false, message: 'Valid payment amount (>= ₹1) required' });
    }

    const sheet = await syncSheetWithAttendanceAndProRata(emp, month);

    const shouldCreateExpense = includeInExpense !== undefined
      ? Boolean(includeInExpense)
      : (emp.includeInExpense !== false);

    let expenseId = null;
    if (shouldCreateExpense) {
      const expense = await Expense.create({
        hostel: emp.hostel,
        title: `Salary: ${emp.name} (${emp.designation}) - ${month}`,
        category: 'Staff Salary / Advance',
        amount: payAmt,
        paymentMethod: ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other'].includes(paymentMethod) ? paymentMethod : 'Cash',
        notes: notes || `Monthly payroll payout (${month})`,
        createdBy: userId(req.user)
      });
      expenseId = expense._id;
    }

    sheet.payments.push({
      amount: payAmt,
      paymentMethod,
      notes,
      expenseId
    });
    sheet.recalculate();
    await sheet.save();

    res.status(200).json({ success: true, data: sheet, expenseId, expenseCreated: shouldCreateExpense });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// DAILY ATTENDANCE (Status + Overtime Hours + Late Minutes + Uninformed Leave)
// ===========================================================================

exports.getDailyAttendance = async (req, res, next) => {
  try {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || ''))
      ? String(req.query.date)
      : getTodayISTStr();
    const hostelIds = await getOwnedHostelIds(req.user);
    await syncLoginReceptionists(hostelIds, userId(req.user));

    const scopedHostels = (req.query.hostel && req.query.hostel !== 'all' && hostelIds.some((id) => String(id) === String(req.query.hostel)))
      ? [req.query.hostel]
      : hostelIds;
    const employees = await StaffEmployee.find({ hostel: { $in: scopedHostels }, isActive: true })
      .populate('hostel', 'name')
      .populate('payrollRule', 'name standardShiftHours defaultShiftStartTime defaultShiftEndTime lateGraceMinutes overtimeMinThresholdMinutes overtimeEnabled overtimeCalculationMode overtimeMultiplier overtimeFixedHourlyRate')
      .sort({ name: 1 })
      .lean();
    const marks = await StaffAttendance.find({
      employee: { $in: employees.map((e) => e._id) },
      date
    }).lean();
    const markByEmp = new Map(marks.map((m) => [String(m.employee), m]));
    const ruleCache = new Map();

    const data = [];
    for (const emp of employees) {
      const m = markByEmp.get(String(emp._id));
      const effRule = emp.payrollRule && emp.payrollRule.standardShiftHours ? emp.payrollRule : await resolveRuleForEmployee(emp, ruleCache);
      const effectiveShift = resolveEffectiveShiftTimes(emp, effRule);
      data.push({
        employee: emp,
        effectiveShift,
        date,
        status: m?.status || 'UNMARKED',
        inTime: m?.inTime || '',
        outTime: m?.outTime || '',
        overtimeHours: Number(m?.overtimeHours) || 0,
        overtimeMinutes: Number(m?.overtimeMinutes) || 0,
        isLate: Boolean(m?.isLate),
        lateMinutes: Number(m?.lateMinutes) || 0,
        lateWaived: Boolean(m?.lateWaived),
        lateWaivedReason: m?.lateWaivedReason || '',
        isUninformedLeave: Boolean(m?.isUninformedLeave),
        note: m?.note || ''
      });
    }
    res.status(200).json({ success: true, date, data });
  } catch (err) {
    next(err);
  }
};

exports.markAttendance = async (req, res, next) => {
  try {
    const {
      employeeId,
      date,
      status,
      inTime = '',
      outTime = '',
      autoCalcFromTimes = false,
      overtimeHours = 0,
      overtimeMinutes = 0,
      isLate = false,
      lateMinutes = 0,
      lateWaived = false,
      lateWaivedReason = '',
      isUninformedLeave = false,
      note = ''
    } = req.body;
    if (!employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || !['P', 'HD', 'L', 'WO'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Valid employeeId, date (YYYY-MM-DD), and status (P/HD/L/WO) required' });
    }
    const emp = await StaffEmployee.findById(employeeId);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await userOwnsHostel(req.user, emp.hostel);
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    const month = String(date).slice(0, 7);
    const cleanInTime = status !== 'L' ? String(inTime || '').trim() : '';
    const cleanOutTime = status !== 'L' ? String(outTime || '').trim() : '';

    let finalLateMins = ['P', 'HD'].includes(status) ? Math.max(0, Number(lateMinutes) || 0) : 0;
    let finalIsLate = ['P', 'HD'].includes(status) && (Boolean(isLate) || finalLateMins > 0);
    let finalOtHours = status === 'L' ? 0 : Math.max(0, Number(overtimeHours) || 0);
    let finalOtMins = status === 'L' ? 0 : Math.max(0, Number(overtimeMinutes) || 0);

    if (autoCalcFromTimes && (cleanInTime || cleanOutTime)) {
      const rule = await resolveRuleForEmployee(emp);
      const metrics = computeShiftAttendanceMetrics({
        status,
        inTime: cleanInTime,
        outTime: cleanOutTime,
        employee: emp,
        rule
      });
      if (cleanInTime && ['P', 'HD'].includes(status)) {
        finalLateMins = metrics.lateMinutes;
        finalIsLate = metrics.isLate;
      }
      if (cleanOutTime && status !== 'L') {
        finalOtHours = metrics.overtimeHours;
        finalOtMins = metrics.overtimeMinutes;
      }
    }

    const cleanWaived = ['P', 'HD'].includes(status) && Boolean(lateWaived);
    const cleanUninformed = status === 'L' && Boolean(isUninformedLeave);

    const record = await StaffAttendance.findOneAndUpdate(
      { employee: emp._id, date },
      {
        employee: emp._id,
        hostel: emp.hostel,
        date,
        month,
        status,
        inTime: cleanInTime,
        outTime: cleanOutTime,
        overtimeHours: finalOtHours,
        overtimeMinutes: finalOtMins,
        isLate: finalIsLate,
        lateMinutes: finalLateMins,
        lateWaived: cleanWaived,
        lateWaivedReason: cleanWaived ? String(lateWaivedReason || '').trim() : '',
        isUninformedLeave: cleanUninformed,
        note: String(note || '').trim(),
        markedBy: userId(req.user)
      },
      { upsert: true, new: true }
    );
    const updatedSheet = await syncSheetWithAttendanceAndProRata(emp, month);
    res.status(200).json({ success: true, data: record, payroll: updatedSheet });
  } catch (err) {
    next(err);
  }
};

exports.bulkMarkAttendance = async (req, res, next) => {
  try {
    const { date, status = 'P', hostel, overwriteExisting = false } = req.body;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || !['P', 'HD', 'L', 'WO'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Valid date (YYYY-MM-DD) and status (P/HD/L/WO) required' });
    }
    const hostelIds = await getOwnedHostelIds(req.user);
    const scopedHostels = (hostel && hostel !== 'all' && hostelIds.some((id) => String(id) === String(hostel)))
      ? [hostel]
      : hostelIds;

    const employees = await StaffEmployee.find({ hostel: { $in: scopedHostels }, isActive: true }).lean();
    const existing = await StaffAttendance.find({
      employee: { $in: employees.map((e) => e._id) },
      date
    }).select('employee').lean();
    const existingSet = new Set(existing.map((x) => String(x.employee)));

    const month = String(date).slice(0, 7);
    let updatedCount = 0;
    for (const emp of employees) {
      if (!overwriteExisting && existingSet.has(String(emp._id))) continue;
      await StaffAttendance.findOneAndUpdate(
        { employee: emp._id, date },
        {
          employee: emp._id,
          hostel: emp.hostel,
          date,
          month,
          status,
          markedBy: userId(req.user)
        },
        { upsert: true }
      );
      await syncSheetWithAttendanceAndProRata(emp, month, null, { skipIfPastPaid: true });
      updatedCount += 1;
    }
    res.status(200).json({ success: true, date, updatedCount });
  } catch (err) {
    next(err);
  }
};

exports.getEmployeeHistory = async (req, res, next) => {
  try {
    const { employeeId } = req.params;
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : getCurrentMonthStr();
    const emp = await StaffEmployee.findById(employeeId).populate('hostel', 'name').populate('payrollRule', 'name').lean();
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await userOwnsHostel(req.user, emp.hostel._id || emp.hostel);
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    await syncSheetWithAttendanceAndProRata(emp, month, null, { skipIfPastPaid: true });
    const [monthlyHistory, monthAttendance] = await Promise.all([
      StaffPayroll.find({ employee: emp._id }).sort({ month: -1 }).lean(),
      StaffAttendance.find({ employee: emp._id, month }).sort({ date: 1 }).lean()
    ]);

    res.status(200).json({
      success: true,
      employee: emp,
      month,
      monthlyHistory,
      monthAttendance
    });
  } catch (err) {
    next(err);
  }
};
