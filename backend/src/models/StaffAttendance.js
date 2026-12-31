const mongoose = require('mongoose');

const staffAttendanceSchema = new mongoose.Schema({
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
  date: {
    type: String, // YYYY-MM-DD
    required: true
  },
  month: {
    type: String, // YYYY-MM
    required: true
  },
  status: {
    type: String,
    enum: ['P', 'HD', 'L', 'WO'], // Present, Half Day, Leave/Absent, Week Off (Paid)
    default: 'P'
  },
  inTime: {
    type: String,
    trim: true,
    default: '' // HH:mm
  },
  outTime: {
    type: String,
    trim: true,
    default: '' // HH:mm
  },
  lateWaived: {
    type: Boolean,
    default: false
  },
  lateWaivedReason: {
    type: String,
    trim: true,
    default: ''
  },
  overtimeHours: {
    type: Number,
    default: 0,
    min: 0,
    max: 24
  },
  overtimeMinutes: {
    type: Number,
    default: 0,
    min: 0,
    max: 1440
  },
  isLate: {
    type: Boolean,
    default: false
  },
  lateMinutes: {
    type: Number,
    default: 0,
    min: 0,
    max: 600
  },
  isUninformedLeave: {
    type: Boolean,
    default: false
  },
  note: {
    type: String,
    trim: true,
    default: ''
  },
  markedBy: {
    type: mongoose.Schema.ObjectId,
    ref: 'User'
  }
}, { timestamps: true });

staffAttendanceSchema.index({ employee: 1, date: 1 }, { unique: true });
staffAttendanceSchema.index({ hostel: 1, month: 1 });
staffAttendanceSchema.index({ employee: 1, month: 1 });

module.exports = mongoose.model('StaffAttendance', staffAttendanceSchema);
