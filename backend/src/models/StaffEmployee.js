const mongoose = require('mongoose');

const staffEmployeeSchema = new mongoose.Schema({
  hostel: {
    type: mongoose.Schema.ObjectId,
    ref: 'Hostel',
    required: true,
    index: true
  },
  linkedUser: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    default: null
  },
  name: {
    type: String,
    required: [true, 'Staff name is required'],
    trim: true
  },
  phone: {
    type: String,
    trim: true,
    default: ''
  },
  designation: {
    type: String,
    enum: ['Receptionist', 'Manager', 'Housekeeping', 'Chef / Kitchen', 'Waiter', 'Watchman / Security', 'Maintenance', 'Other'],
    default: 'Housekeeping'
  },
  shift: {
    type: String,
    enum: ['Morning', 'Evening', 'Night', 'General'],
    default: 'General'
  },
  idProofType: {
    type: String,
    enum: ['Aadhaar', 'PAN', 'Voter ID', 'Driving License', 'Passport', 'Other'],
    default: 'Aadhaar'
  },
  idProofNumber: {
    type: String,
    trim: true,
    default: ''
  },
  emergencyContact: {
    type: String,
    trim: true,
    default: ''
  },
  baseSalary: {
    type: Number,
    default: 0,
    min: 0
  },
  payrollRule: {
    type: mongoose.Schema.ObjectId,
    ref: 'PayrollRule',
    default: null
  },
  shiftHoursOverride: {
    type: Number,
    default: null,
    min: 1,
    max: 24
  },
  customDailyRate: {
    type: Number,
    default: null,
    min: 0
  },
  overtimeHourlyOverride: {
    type: Number,
    default: null,
    min: 0
  },
  joiningDate: {
    type: Date,
    default: Date.now
  },
  isActive: {
    type: Boolean,
    default: true
  },
  includeInExpense: {
    type: Boolean,
    default: true
  },
  notes: {
    type: String,
    trim: true,
    default: ''
  },
  createdBy: {
    type: mongoose.Schema.ObjectId,
    ref: 'User'
  }
}, { timestamps: true });

staffEmployeeSchema.index({ hostel: 1, isActive: 1 });

module.exports = mongoose.model('StaffEmployee', staffEmployeeSchema);
