const mongoose = require('mongoose');

const policeWatchlistSchema = new mongoose.Schema({
  fullName: {
    type: String,
    trim: true,
    default: ''
  },
  mobileNumber: {
    type: String,
    trim: true,
    default: ''
  },
  idProofType: {
    type: String,
    trim: true,
    default: ''
  },
  idProofNumber: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },
  severity: {
    type: String,
    enum: ['high', 'medium', 'low'],
    default: 'high'
  },
  caseReference: {
    type: String,
    trim: true,
    default: ''
  },
  reason: {
    type: String,
    required: [true, 'Please provide reason / lookout alert note'],
    trim: true,
    maxlength: 500
  },
  policeStation: {
    type: String,
    trim: true,
    default: ''
  },
  policeZone: {
    type: String,
    trim: true,
    default: ''
  },
  district: {
    type: String,
    trim: true,
    default: ''
  },
  isActive: {
    type: Boolean,
    default: true
  },
  createdBy: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true
  },
  resolvedAt: Date,
  resolvedBy: {
    type: mongoose.Schema.ObjectId,
    ref: 'User'
  }
}, { timestamps: true });

policeWatchlistSchema.index({ isActive: 1, policeStation: 1, policeZone: 1 });
policeWatchlistSchema.index({ idProofNumber: 1 });
policeWatchlistSchema.index({ mobileNumber: 1 });

module.exports = mongoose.model('PoliceWatchlist', policeWatchlistSchema);
