const mongoose = require('mongoose');

const advanceEntrySchema = new mongoose.Schema({
  amount: { type: Number, required: true, min: 0 },
  paymentMethod: {
    type: String,
    enum: ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other'],
    default: 'UPI'
  },
  reference: { type: String, trim: true, default: '' },
  note: { type: String, trim: true, default: '' },
  paidAt: { type: Date, default: Date.now },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { _id: true });

const roomRateSchema = new mongoose.Schema({
  room: { type: mongoose.Schema.ObjectId, ref: 'Room' },
  roomNumber: { type: String, trim: true, default: '' },
  roomType: { type: String, trim: true, default: '' },
  ratePerNight: { type: Number, default: 0, min: 0 }
}, { _id: false });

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
  rooms: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room',
    index: true
  }],
  // Group Booking Metadata (auto-enabled when 2+ rooms are reserved together)
  isGroupBooking: {
    type: Boolean,
    default: false
  },
  groupName: {
    type: String,
    trim: true,
    default: ''
  },
  groupType: {
    type: String,
    enum: ['Corporate', 'Family', 'Tour', 'Event', 'Other', ''],
    default: ''
  },
  reservationNumber: {
    type: String,
    unique: true,
    required: true
  },
  // Guest & Corporate Info
  guest: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Guest',
    default: null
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
  guestAddress: {
    type: String,
    trim: true,
    default: ''
  },
  guestCity: {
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
    default: ''
  },
  companyName: {
    type: String,
    trim: true,
    default: ''
  },
  gstin: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },

  // Stay Schedule & Plan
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
  nights: {
    type: Number,
    default: 1,
    min: 1
  },
  adults: {
    type: Number,
    default: 1,
    min: 1
  },
  children: {
    type: Number,
    default: 0,
    min: 0
  },
  occupants: {
    type: Number,
    default: 1,
    min: 1
  },
  mealPlan: {
    type: String,
    enum: ['EP', 'CP', 'MAP', 'AP'],
    default: 'EP'
  },
  bookingSource: {
    type: String,
    enum: [
      'Direct / Walk-In',
      'Direct Website',
      'Phone Call',
      'WhatsApp',
      'MakeMyTrip / Goibibo',
      'Booking.com',
      'Agoda',
      'Corporate / Agent',
      'Other'
    ],
    default: 'Phone Call'
  },
  externalBookingRef: {
    type: String,
    trim: true,
    default: ''
  },
  expectedArrivalTime: {
    type: String,
    trim: true,
    default: ''
  },

  // Tariff, Tax & Advance Breakdown
  pricingMode: {
    type: String,
    enum: ['per_room', 'custom_per_room', 'combined'],
    default: 'per_room'
  },
  roomRates: {
    type: [roomRateSchema],
    default: []
  },
  ratePerNight: {
    type: Number,
    default: 0,
    min: 0
  },
  roomSubtotal: {
    type: Number,
    default: 0,
    min: 0
  },
  extraCharges: {
    type: Number,
    default: 0,
    min: 0
  },
  extraChargesNote: {
    type: String,
    trim: true,
    default: ''
  },
  discount: {
    type: Number,
    default: 0,
    min: 0
  },
  gstType: {
    type: String,
    enum: ['none', 'inclusive', 'exclusive'],
    default: 'none'
  },
  gstRate: {
    type: Number,
    default: 0,
    min: 0
  },
  taxableAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  taxAmount: {
    type: Number,
    default: 0,
    min: 0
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
  paymentReference: {
    type: String,
    trim: true,
    default: ''
  },
  onlinePayment: {
    provider: { type: String, trim: true, default: '' },
    orderId: { type: String, trim: true, default: '' },
    paymentId: { type: String, trim: true, default: '' },
    signature: { type: String, trim: true, default: '' },
    amountPaidOnline: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, trim: true, default: '' }
  },
  advanceHistory: {
    type: [advanceEntrySchema],
    default: []
  },

  // Status & Lifecycle
  status: {
    type: String,
    enum: ['Confirmed', 'Tentative', 'Checked-In', 'Cancelled', 'No-Show'],
    default: 'Confirmed',
    index: true
  },
  holdUntil: {
    type: Date,
    default: null
  },
  specialRequests: {
    type: String,
    trim: true,
    default: ''
  },
  notes: {
    type: String,
    trim: true,
    default: ''
  },
  cancellationReason: {
    type: String,
    trim: true,
    default: ''
  },
  refundAmount: {
    type: Number,
    default: 0,
    min: 0
  },
  cancelledAt: {
    type: Date,
    default: null
  },
  checkedInAt: {
    type: Date,
    default: null
  },
  linkedStay: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Stay',
    default: null
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, { timestamps: true });

reservationSchema.index({ room: 1, status: 1, checkInDate: 1, checkOutDate: 1 });
reservationSchema.index({ rooms: 1, status: 1, checkInDate: 1, checkOutDate: 1 });
reservationSchema.index({ hostel: 1, status: 1, checkInDate: 1 });

module.exports = mongoose.model('Reservation', reservationSchema);
