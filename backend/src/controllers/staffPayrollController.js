const StaffEmployee = require('../models/StaffEmployee');
const StaffPayroll = require('../models/StaffPayroll');
const StaffAttendance = require('../models/StaffAttendance');
const User = require('../models/User');
const Hostel = require('../models/Hostel');
const Expense = require('../models/Expense');
const { userId } = require('../utils/hostelAccess');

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

async function syncSheetWithAttendanceAndProRata(emp, month) {
  const { daysInMonth, eligibleDays } = getMonthMetrics(month, emp.joiningDate);
  let sheet = await StaffPayroll.findOne({ employee: emp._id, month });
  const isPastMonth = month < getCurrentMonthStr();
  const baseSalary = sheet && isPastMonth ? (Number(sheet.baseSalary) || 0) : (Number(emp.baseSalary) || 0);
  const perDay = daysInMonth > 0 ? baseSalary / daysInMonth : 0;
  const proRataBase = eligibleDays === daysInMonth ? baseSalary : Math.round(perDay * eligibleDays);

  const records = await StaffAttendance.find({ employee: emp._id, month }).lean();
  let present = 0;
  let halfDay = 0;
  let leave = 0;
  let weekOff = 0;
  for (const r of records) {
    if (r.status === 'P') present += 1;
    else if (r.status === 'HD') halfDay += 1;
    else if (r.status === 'L') leave += 1;
    else if (r.status === 'WO') weekOff += 1;
  }
  const attendanceDeduction = Math.round(perDay * (leave + halfDay * 0.5));

  if (!sheet) {
    sheet = new StaffPayroll({
      employee: emp._id,
      hostel: emp.hostel._id || emp.hostel,
      month,
      baseSalary
    });
  }
  sheet.baseSalary = baseSalary;
  sheet.daysInMonth = daysInMonth;
  sheet.eligibleDays = eligibleDays;
  sheet.proRataBase = proRataBase;
  sheet.attendanceDeduction = attendanceDeduction;
  sheet.attendanceSummary = { present, halfDay, leave, weekOff };
  sheet.recalculate();
  await sheet.save();
  return sheet;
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

function getCurrentMonthStr() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).slice(0, 7);
}

function getTodayISTStr() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

// Ensure every receptionist User in owner's hostels also has a StaffEmployee payroll profile (race-safe & syncs hostel/status)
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
      .sort({ isActive: -1, createdAt: -1 })
      .lean();
    res.status(200).json({ success: true, count: employees.length, data: employees });
  } catch (err) {
    next(err);
  }
};

exports.createEmployee = async (req, res, next) => {
  try {
    const { hostel, name, phone, designation, shift, idProofType, idProofNumber, emergencyContact, baseSalary, joiningDate, notes } = req.body;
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
      idProofType: idProofType || 'Aadhaar',
      idProofNumber: idProofNumber || '',
      emergencyContact: emergencyContact || '',
      baseSalary: Math.max(0, Number(baseSalary) || 0),
      joiningDate: joiningDate ? new Date(joiningDate) : new Date(),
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

    const { hostel, name, phone, designation, shift, idProofType, idProofNumber, emergencyContact, baseSalary, joiningDate, isActive, notes } = req.body;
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
    if (idProofType !== undefined) emp.idProofType = idProofType;
    if (idProofNumber !== undefined) emp.idProofNumber = idProofNumber;
    if (emergencyContact !== undefined) emp.emergencyContact = emergencyContact;
    if (baseSalary !== undefined) emp.baseSalary = Math.max(0, Number(baseSalary) || 0);
    if (joiningDate) emp.joiningDate = new Date(joiningDate);
    if (isActive !== undefined) emp.isActive = Boolean(isActive);
    if (notes !== undefined) emp.notes = notes;
    await emp.save();

    // Sync current month payroll pro-rata & attendance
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

exports.getMonthlyPayroll = async (req, res, next) => {
  try {
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : getCurrentMonthStr();
    const hostelIds = await getOwnedHostelIds(req.user);
    await syncLoginReceptionists(hostelIds, userId(req.user));

    // Include active staff plus any deactivated staff who already have payroll/payments in this month
    const scopedHostelIds = (req.query.hostel && req.query.hostel !== 'all' && hostelIds.some((id) => String(id) === String(req.query.hostel)))
      ? [req.query.hostel]
      : hostelIds;
    const existingPayrollEmpIds = await StaffPayroll.distinct('employee', { hostel: { $in: scopedHostelIds }, month });
    const employees = await StaffEmployee.find({
      hostel: { $in: scopedHostelIds },
      $or: [{ isActive: true }, { _id: { $in: existingPayrollEmpIds } }]
    }).populate('hostel', 'name').sort({ name: 1 }).lean();
    const rows = [];
    for (const emp of employees) {
      const sheetDoc = await syncSheetWithAttendanceAndProRata(emp, month);
      const sheet = sheetDoc.toObject();
      const addonTotal = (sheet.addons || []).reduce((s, a) => s + (Number(a.amount) || 0), 0);
      const deductionTotal = (sheet.deductions || []).reduce((s, d) => s + (Number(d.amount) || 0), 0);
      const balance = Math.max(0, (Number(sheet.netSalary) || 0) - (Number(sheet.paidAmount) || 0));
      rows.push({
        ...sheet,
        employee: emp,
        addonTotal,
        deductionTotal,
        balance
      });
    }

    const summary = rows.reduce(
      (acc, r) => {
        acc.totalBase += Number(r.baseSalary) || 0;
        acc.totalAddons += Number(r.addonTotal) || 0;
        acc.totalDeductions += Number(r.deductionTotal) || 0;
        acc.totalNet += Number(r.netSalary) || 0;
        acc.totalPaid += Number(r.paidAmount) || 0;
        acc.totalPending += Number(r.balance) || 0;
        return acc;
      },
      { totalBase: 0, totalAddons: 0, totalDeductions: 0, totalNet: 0, totalPaid: 0, totalPending: 0 }
    );

    res.status(200).json({ success: true, month, summary, data: rows });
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
    const { amount, paymentMethod = 'Cash', notes = '' } = req.body;
    const emp = await StaffEmployee.findById(employeeId);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await userOwnsHostel(req.user, emp.hostel);
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    const payAmt = Number(amount);
    if (!Number.isFinite(payAmt) || payAmt < 1) {
      return res.status(400).json({ success: false, message: 'Valid payment amount (>= ₹1) required' });
    }

    const sheet = await syncSheetWithAttendanceAndProRata(emp, month);

    // Auto-record in Expense Ledger ("Staff Salary / Advance") so P&L & Cash Drawer stay synced!
    const expense = await Expense.create({
      hostel: emp.hostel,
      title: `Salary: ${emp.name} (${emp.designation}) - ${month}`,
      category: 'Staff Salary / Advance',
      amount: payAmt,
      paymentMethod: ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other'].includes(paymentMethod) ? paymentMethod : 'Cash',
      notes: notes || `Monthly payroll payout (${month})`,
      createdBy: userId(req.user)
    });

    sheet.payments.push({
      amount: payAmt,
      paymentMethod,
      notes,
      expenseId: expense._id
    });
    sheet.recalculate();
    await sheet.save();

    res.status(200).json({ success: true, data: sheet, expenseId: expense._id });
  } catch (err) {
    next(err);
  }
};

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
      .sort({ name: 1 })
      .lean();
    const marks = await StaffAttendance.find({
      employee: { $in: employees.map((e) => e._id) },
      date
    }).lean();
    const markByEmp = new Map(marks.map((m) => [String(m.employee), m]));

    const data = employees.map((emp) => {
      const m = markByEmp.get(String(emp._id));
      return {
        employee: emp,
        date,
        status: m?.status || 'UNMARKED',
        note: m?.note || ''
      };
    });
    res.status(200).json({ success: true, date, data });
  } catch (err) {
    next(err);
  }
};

exports.markAttendance = async (req, res, next) => {
  try {
    const { employeeId, date, status, note = '' } = req.body;
    if (!employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || !['P', 'HD', 'L', 'WO'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Valid employeeId, date (YYYY-MM-DD), and status (P/HD/L/WO) required' });
    }
    const emp = await StaffEmployee.findById(employeeId);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await userOwnsHostel(req.user, emp.hostel);
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    const month = String(date).slice(0, 7);
    const record = await StaffAttendance.findOneAndUpdate(
      { employee: emp._id, date },
      { employee: emp._id, hostel: emp.hostel, date, month, status, note: String(note || '').trim(), markedBy: userId(req.user) },
      { upsert: true, new: true }
    );
    const updatedSheet = await syncSheetWithAttendanceAndProRata(emp, month);
    res.status(200).json({ success: true, data: record, payroll: updatedSheet });
  } catch (err) {
    next(err);
  }
};

exports.getEmployeeHistory = async (req, res, next) => {
  try {
    const { employeeId } = req.params;
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : getCurrentMonthStr();
    const emp = await StaffEmployee.findById(employeeId).populate('hostel', 'name').lean();
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await userOwnsHostel(req.user, emp.hostel._id || emp.hostel);
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    await syncSheetWithAttendanceAndProRata(emp, month);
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
