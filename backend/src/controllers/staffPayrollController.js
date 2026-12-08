const StaffEmployee = require('../models/StaffEmployee');
const StaffPayroll = require('../models/StaffPayroll');
const User = require('../models/User');
const Hostel = require('../models/Hostel');
const Expense = require('../models/Expense');
const { userId } = require('../utils/hostelAccess');

async function getOwnedHostelIds(reqUser) {
  const myHostels = await Hostel.find({ owner: userId(reqUser) }).select('_id');
  return myHostels.map((h) => h._id);
}

function getCurrentMonthStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

// Ensure every receptionist User in owner's hostels also has a StaffEmployee payroll profile
async function syncLoginReceptionists(hostelIds, actorId) {
  if (!hostelIds.length) return;
  const receptionists = await User.find({
    role: 'receptionist',
    assignedHostel: { $in: hostelIds },
    isActive: true
  }).select('_id name phone assignedHostel').lean();

  for (const r of receptionists) {
    const exists = await StaffEmployee.exists({ linkedUser: r._id });
    if (!exists && r.assignedHostel) {
      await StaffEmployee.create({
        hostel: r.assignedHostel,
        linkedUser: r._id,
        name: r.name,
        phone: r.phone || '',
        designation: 'Receptionist',
        baseSalary: 0,
        createdBy: actorId
      });
    }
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
      .sort({ isActive: -1, createdAt: -1 });
    res.status(200).json({ success: true, count: employees.length, data: employees });
  } catch (err) {
    next(err);
  }
};

exports.createEmployee = async (req, res, next) => {
  try {
    const { hostel, name, phone, designation, baseSalary, joiningDate, notes } = req.body;
    const owned = await Hostel.findOne({ _id: hostel, owner: userId(req.user) });
    if (!owned) {
      return res.status(403).json({ success: false, message: 'Not authorized for this property' });
    }
    const emp = await StaffEmployee.create({
      hostel,
      name,
      phone: phone || '',
      designation: designation || 'Housekeeping',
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
    const owned = await Hostel.exists({ _id: emp.hostel, owner: userId(req.user) });
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    const { name, phone, designation, baseSalary, isActive, notes } = req.body;
    if (name !== undefined) emp.name = name;
    if (phone !== undefined) emp.phone = phone;
    if (designation !== undefined) emp.designation = designation;
    if (baseSalary !== undefined) emp.baseSalary = Math.max(0, Number(baseSalary) || 0);
    if (isActive !== undefined) emp.isActive = Boolean(isActive);
    if (notes !== undefined) emp.notes = notes;
    await emp.save();

    // Sync current month payroll baseSalary if unpaid
    const curMonth = getCurrentMonthStr();
    const curSheet = await StaffPayroll.findOne({ employee: emp._id, month: curMonth });
    if (curSheet && baseSalary !== undefined) {
      curSheet.baseSalary = emp.baseSalary;
      curSheet.recalculate();
      await curSheet.save();
    }

    res.status(200).json({ success: true, data: emp });
  } catch (err) {
    next(err);
  }
};

exports.deleteEmployee = async (req, res, next) => {
  try {
    const emp = await StaffEmployee.findById(req.params.id);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await Hostel.exists({ _id: emp.hostel, owner: userId(req.user) });
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    await StaffPayroll.deleteMany({ employee: emp._id });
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

    const empQuery = { hostel: { $in: hostelIds }, isActive: true };
    if (req.query.hostel && req.query.hostel !== 'all') {
      const allowed = hostelIds.some((id) => String(id) === String(req.query.hostel));
      if (allowed) empQuery.hostel = req.query.hostel;
    }

    const employees = await StaffEmployee.find(empQuery).populate('hostel', 'name').sort({ name: 1 }).lean();
    const existingSheets = await StaffPayroll.find({
      employee: { $in: employees.map((e) => e._id) },
      month
    }).lean();
    const sheetByEmp = new Map(existingSheets.map((s) => [String(s.employee), s]));

    const rows = [];
    for (const emp of employees) {
      let sheet = sheetByEmp.get(String(emp._id));
      if (!sheet) {
        const created = await StaffPayroll.create({
          employee: emp._id,
          hostel: emp.hostel._id || emp.hostel,
          month,
          baseSalary: emp.baseSalary || 0,
          netSalary: emp.baseSalary || 0,
          paidAmount: 0,
          status: 'Pending'
        });
        sheet = created.toObject();
      }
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
    const { month = getCurrentMonthStr(), type, title, category, amount, notes } = req.body;
    const emp = await StaffEmployee.findById(employeeId);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await Hostel.exists({ _id: emp.hostel, owner: userId(req.user) });
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    const amt = Number(amount);
    if (!title || !Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ success: false, message: 'Valid title and positive amount required' });
    }

    let sheet = await StaffPayroll.findOne({ employee: emp._id, month });
    if (!sheet) {
      sheet = new StaffPayroll({
        employee: emp._id,
        hostel: emp.hostel,
        month,
        baseSalary: emp.baseSalary || 0
      });
    }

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
    const month = req.query.month || getCurrentMonthStr();
    const emp = await StaffEmployee.findById(employeeId);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await Hostel.exists({ _id: emp.hostel, owner: userId(req.user) });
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
    const { month = getCurrentMonthStr(), amount, paymentMethod = 'Cash', notes = '' } = req.body;
    const emp = await StaffEmployee.findById(employeeId);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
    const owned = await Hostel.exists({ _id: emp.hostel, owner: userId(req.user) });
    if (!owned) return res.status(403).json({ success: false, message: 'Not authorized' });

    const payAmt = Number(amount);
    if (!Number.isFinite(payAmt) || payAmt <= 0) {
      return res.status(400).json({ success: false, message: 'Valid payment amount required' });
    }

    let sheet = await StaffPayroll.findOne({ employee: emp._id, month });
    if (!sheet) {
      sheet = new StaffPayroll({
        employee: emp._id,
        hostel: emp.hostel,
        month,
        baseSalary: emp.baseSalary || 0
      });
    }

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
