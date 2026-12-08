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
  attendanceSummary: {
    present: { type: Number, default: 0 },
    halfDay: { type: Number, default: 0 },
    leave: { type: Number, default: 0 },
    weekOff: { type: Number, default: 0 }
  },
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
  const effectiveBase = this.proRataBase !== undefined && this.proRataBase !== null && this.eligibleDays !== undefined
    ? Number(this.proRataBase)
    : (Number(this.baseSalary) || 0);
  const attDed = Number(this.attendanceDeduction) || 0;
  const net = Math.max(0, effectiveBase - attDed + addonSum - dedSum);
  const paid = (this.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  this.netSalary = net;
  this.paidAmount = paid;
  if (net === 0 && paid === 0) this.status = 'Pending';
  else if (paid >= net && net > 0) this.status = 'Paid';
  else if (paid > 0) this.status = 'Partial';
  else this.status = 'Pending';
};

module.exports = mongoose.model('StaffPayroll', staffPayrollSchema);
