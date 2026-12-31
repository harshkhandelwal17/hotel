const mongoose = require('mongoose');

const adjustmentItemSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  category: { type: String, required: true, trim: true },
  amount: { type: Number, required: true, min: 0 },
  date: { type: Date, default: Date.now },
  notes: { type: String, trim: true, default: '' }
});

const salaryPaymentSchema = new mongoose.Schema({
  amount: { type: Number, required: true, min: 1 },
  paymentMethod: {
    type: String,
    enum: ['Cash', 'UPI', 'Bank Transfer', 'Card', 'Other'],
    default: 'Cash'
  },
  paidAt: { type: Date, default: Date.now },
  notes: { type: String, trim: true, default: '' },
  expenseId: { type: mongoose.Schema.ObjectId, ref: 'Expense', default: null }
});

const staffPayrollSchema = new mongoose.Schema({
  employee: {
    type: mongoose.Schema.ObjectId,
    ref: 'StaffEmployee',
    required: true
  },
  hostel: {
    type: mongoose.Schema.ObjectId,
    ref: 'Hostel',
    required: true
  },
  month: {
    type: String, // YYYY-MM
    required: true
  },
  baseSalary: {
    type: Number,
    default: 0,
    min: 0
  },
  daysInMonth: {
    type: Number,
    default: 30
  },
  eligibleDays: {
    type: Number,
    default: 30
  },
  proRataBase: {
    type: Number,
    default: 0,
    min: 0
  },
  attendanceDeduction: {
    type: Number,
    default: 0,
    min: 0
  },
  leaveDeduction: {
    type: Number,
    default: 0,
    min: 0
  },
  halfDayDeduction: {
    type: Number,
    default: 0,
    min: 0
  },
  latePenalty: {
    type: Number,
    default: 0,
    min: 0
  },
  overtimePay: {
    type: Number,
    default: 0,
    min: 0
  },
  ruleApplied: {
    ruleId: { type: mongoose.Schema.ObjectId, ref: 'PayrollRule', default: null },
    ruleName: { type: String, default: 'Standard Policy' },
    salaryBasis: { type: String, default: 'calendar_days' },
    standardShiftHours: { type: Number, default: 9 },
    dailyRate: { type: Number, default: 0 },
    hourlyRate: { type: Number, default: 0 }
  },
  attendanceSummary: {
    present: { type: Number, default: 0 },
    halfDay: { type: Number, default: 0 },
    leave: { type: Number, default: 0 },
    uninformedLeave: { type: Number, default: 0 },
    weekOff: { type: Number, default: 0 },
    lateCount: { type: Number, default: 0 },
    waivedLateCount: { type: Number, default: 0 },
    chargeableLateCount: { type: Number, default: 0 },
    totalLateMinutes: { type: Number, default: 0 },
    totalOvertimeHours: { type: Number, default: 0 },
    sandwichWeekOffs: { type: Number, default: 0 }
  },
  autoAdditions: [adjustmentItemSchema],
  autoDeductions: [adjustmentItemSchema],
  calculationNotes: [{ type: String }],
  addons: [adjustmentItemSchema],
  deductions: [adjustmentItemSchema],
  netSalary: {
    type: Number,
    default: 0,
    min: 0
  },
  paidAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  status: {
    type: String,
    enum: ['Pending', 'Partial', 'Paid'],
    default: 'Pending'
  },
  payments: [salaryPaymentSchema]
}, { timestamps: true });

staffPayrollSchema.index({ employee: 1, month: 1 }, { unique: true });
staffPayrollSchema.index({ hostel: 1, month: 1 });

staffPayrollSchema.methods.recalculate = function () {
  const addonSum = (this.addons || []).reduce((s, a) => s + (Number(a.amount) || 0), 0);
  const dedSum = (this.deductions || []).reduce((s, d) => s + (Number(d.amount) || 0), 0);
  const autoAddSum = (this.autoAdditions || []).reduce((s, a) => s + (Number(a.amount) || 0), 0);
  const autoDedSum = (this.autoDeductions || []).reduce((s, d) => s + (Number(d.amount) || 0), 0);
  const effectiveBase = this.proRataBase !== undefined && this.proRataBase !== null && this.eligibleDays !== undefined
    ? Number(this.proRataBase)
    : (Number(this.baseSalary) || 0);
  const attDed = Number(this.attendanceDeduction) || 0;
  const latePen = Number(this.latePenalty) || 0;
  const otPay = Number(this.overtimePay) || 0;
  const net = Math.max(0, Math.round(effectiveBase - attDed - latePen + otPay + autoAddSum - autoDedSum + addonSum - dedSum));
  const paid = (this.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  this.netSalary = net;
  this.paidAmount = paid;
  if (net === 0 && paid === 0) this.status = 'Pending';
  else if (paid >= net) this.status = 'Paid';
  else if (paid > 0) this.status = 'Partial';
  else this.status = 'Pending';
};

module.exports = mongoose.model('StaffPayroll', staffPayrollSchema);
