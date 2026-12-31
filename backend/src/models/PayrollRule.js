const mongoose = require('mongoose');

const dynamicComponentSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  type: {
    type: String,
    enum: ['addition', 'deduction'],
    required: true
  },
  calcMode: {
    type: String,
    enum: ['fixed_monthly', 'percent_of_base', 'percent_of_earned', 'per_present_day'],
    default: 'fixed_monthly'
  },
  value: { type: Number, required: true, min: 0 },
  minSalaryThreshold: { type: Number, default: 0, min: 0 }, // apply only if baseSalary >= this
  maxSalaryThreshold: { type: Number, default: 0, min: 0 }, // 0 = no upper cap; >0 apply only if baseSalary <= this
  capAmount: { type: Number, default: 0, min: 0 },          // 0 = uncapped; >0 max ₹ per month
  isActive: { type: Boolean, default: true },
  notes: { type: String, trim: true, default: '' }
});

const payrollRuleSchema = new mongoose.Schema({
  hostel: {
    type: mongoose.Schema.ObjectId,
    ref: 'Hostel',
    required: true,
    index: true
  },
  name: {
    type: String,
    required: [true, 'Rule policy name is required'],
    trim: true
  },
  description: {
    type: String,
    trim: true,
    default: ''
  },
  isDefault: {
    type: Boolean,
    default: false
  },
  isActive: {
    type: Boolean,
    default: true
  },

  // 1. Shift & Daily Rate Calculation Basis
  salaryBasis: {
    type: String,
    enum: ['calendar_days', 'fixed_30', 'fixed_26', 'working_days'],
    default: 'calendar_days'
  },
  standardShiftHours: {
    type: Number,
    default: 9,
    min: 1,
    max: 24
  },
  defaultShiftStartTime: {
    type: String,
    trim: true,
    default: '09:00'
  },
  defaultShiftEndTime: {
    type: String,
    trim: true,
    default: '18:00'
  },
  paidWeekOffsPerMonth: {
    type: Number,
    default: 4,
    min: 0,
    max: 10
  },

  // 2. Leave, Absent & Week-Off Rules (Paise Kaise Katne Hain)
  freePaidLeavesPerMonth: {
    type: Number,
    default: 0,
    min: 0,
    max: 15
  },
  leaveDeductionMultiplier: {
    type: Number,
    default: 1,
    min: 0,
    max: 3
  },
  halfDayDeductionMultiplier: {
    type: Number,
    default: 0.5,
    min: 0,
    max: 1
  },
  weeklyOffPolicy: {
    type: String,
    enum: ['paid', 'sandwich', 'excess_only'],
    default: 'paid'
  },

  // 3. Late Coming / Short Hours Penalty Rules
  lateRuleMode: {
    type: String,
    enum: ['none', 'grace_count_to_half_day', 'fixed_per_late', 'per_minute'],
    default: 'grace_count_to_half_day'
  },
  lateGraceMinutes: {
    type: Number,
    default: 15,
    min: 0,
    max: 180
  },
  freeLatesPerMonth: {
    type: Number,
    default: 0,
    min: 0,
    max: 31
  },
  latesPerHalfDay: {
    type: Number,
    default: 3,
    min: 1,
    max: 15
  },
  fixedPenaltyPerLate: {
    type: Number,
    default: 100,
    min: 0
  },
  latePerMinuteMultiplier: {
    type: Number,
    default: 1,
    min: 0,
    max: 5
  },

  // 4. Overtime Rules (Overtime Kaise Dena Hai)
  overtimeEnabled: {
    type: Boolean,
    default: true
  },
  overtimeMinThresholdMinutes: {
    type: Number,
    default: 30,
    min: 0,
    max: 240
  },
  overtimeCalculationMode: {
    type: String,
    enum: ['hourly_multiplier', 'fixed_hourly_rate', 'fixed_per_extra_shift'],
    default: 'hourly_multiplier'
  },
  overtimeMultiplier: {
    type: Number,
    default: 1.5,
    min: 0.5,
    max: 5
  },
  overtimeFixedHourlyRate: {
    type: Number,
    default: 0,
    min: 0
  },
  overtimeFixedShiftRate: {
    type: Number,
    default: 0,
    min: 0
  },
  overtimeHolidayMultiplier: {
    type: Number,
    default: 2,
    min: 1,
    max: 5
  },

  // 5. Dynamic Recurring Allowances & Deductions (e.g. Food, PF, ESIC, Mess, Uniform, PT)
  dynamicComponents: [dynamicComponentSchema],

  createdBy: {
    type: mongoose.Schema.ObjectId,
    ref: 'User'
  }
}, { timestamps: true });

payrollRuleSchema.index({ hostel: 1, isDefault: 1 });

module.exports = mongoose.model('PayrollRule', payrollRuleSchema);
