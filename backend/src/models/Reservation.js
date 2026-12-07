const mongoose = require('mongoose');

const reservationSchema = new mongoose.Schema({
  hostel: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Hostel',
    required: true,
    index: true
  },
  room: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room',
    required: true,
    index: true
  },
  reservationNumber: {
    type: String,
    unique: true,
    required: true
  },
  guestName: {
    type: String,
    required: true,
    trim: true
  },
  guestPhone: {
    type: String,
    required: true,
    trim: true
  },
  guestEmail: {
    type: String,
    trim: true,
    default: ''
  },
  checkInDate: {
    type: Date,
    required: true,
    index: true
  },
  checkOutDate: {
    type: Date,
    required: true,
    index: true
  },
  occupants: {
    type: Number,
    default: 1,
    min: 1
  },
  totalAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  advancePaid: {
    type: Number,
    default: 0,
    min: 0
  },
  paymentMethod: {
    type: String,
    enum: ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other'],
    default: 'UPI'
  },
  status: {
    type: String,
    enum: ['Confirmed', 'Checked-In', 'Cancelled', 'No-Show'],
    default: 'Confirmed',
    index: true
  },
  notes: {
    type: String,
    trim: true,
    default: ''
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, { timestamps: true });

reservationSchema.index({ room: 1, status: 1, checkInDate: 1, checkOutDate: 1 });

module.exports = mongoose.model('Reservation', reservationSchema);
