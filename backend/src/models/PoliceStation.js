const mongoose = require('mongoose');

const policeStationSchema = new mongoose.Schema({
  stationName: {
    type: String,
    required: [true, 'Please provide a Police Station name'],
    trim: true,
    maxlength: 120
  },
  stationCode: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },
  zone: {
    type: String,
    trim: true,
    default: ''
  },
  district: {
    type: String,
    trim: true,
    default: ''
  },
  state: {
    type: String,
    trim: true,
    default: ''
  },
  address: {
    type: String,
    trim: true,
    default: ''
  },
  contactNumber: {
    type: String,
    trim: true,
    default: ''
  },
  shoName: {
    type: String,
    trim: true,
    default: ''
  },
  // Controlled strictly by SuperAdmin — hotel owners can never alter this list
  assignedHostels: [{
    type: mongoose.Schema.ObjectId,
    ref: 'Hostel'
  }],
  isActive: {
    type: Boolean,
    default: true
  },
  createdBy: {
    type: mongoose.Schema.ObjectId,
    ref: 'User'
  }
}, { timestamps: true });

policeStationSchema.index({ stationName: 1, district: 1 });
policeStationSchema.index({ assignedHostels: 1 });

module.exports = mongoose.model('PoliceStation', policeStationSchema);
