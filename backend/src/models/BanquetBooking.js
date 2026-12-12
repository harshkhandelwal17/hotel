const mongoose = require('mongoose');

const banquetAddOnSchema = new mongoose.Schema(
  {
    packageId: {
      type: mongoose.Schema.ObjectId,
      ref: 'BanquetPackage'
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    category: {
      type: String,
      trim: true,
      default: 'Other Add-On'
    },
    pricingModel: {
      type: String,
      enum: ['flat', 'per_plate', 'per_hour'],
      default: 'flat'
    },
    unitPrice: {
      type: Number,
      required: true,
      min: 0
    },
    quantity: {
      type: Number,
      required: true,
      default: 1,
      min: 1
    },
    total: {
      type: Number,
      required: true,
      min: 0
    }
  },
  { _id: false }
);

const banquetPaymentSchema = new mongoose.Schema(
  {
    amount: {
      type: Number,
      required: true,
      min: 1
    },
    paymentMethod: {
      type: String,
      enum: ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Mixed'],
      default: 'Cash'
    },
    splitBreakdown: {
      cash: { type: Number, default: 0 },
      upi: { type: Number, default: 0 },
      card: { type: Number, default: 0 }
    },
    referenceNo: {
      type: String,
      trim: true,
      default: ''
    },
    notes: {
      type: String,
      trim: true,
      default: ''
    },
    paidAt: {
      type: Date,
      default: Date.now
    },
    recordedBy: {
      type: mongoose.Schema.ObjectId,
      ref: 'User'
    }
  },
  { timestamps: true }
);

const banquetBookingSchema = new mongoose.Schema(
  {
    bookingNumber: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    hostel: {
      type: mongoose.Schema.ObjectId,
      ref: 'Hostel',
      required: true,
      index: true
    },
    hall: {
      type: mongoose.Schema.ObjectId,
      ref: 'BanquetHall',
      required: true,
      index: true
    },
    hallName: {
      type: String,
      trim: true,
      default: ''
    },
    eventTitle: {
      type: String,
      required: [true, 'Event title is required'],
      trim: true
    },
    eventType: {
      type: String,
      enum: [
        'Wedding / Reception',
        'Engagement / Ring Ceremony',
        'Birthday / Anniversary',
        'Corporate Conference',
        'Seminar / Training',
        'Kitty / Social Party',
        'Other'
      ],
      default: 'Wedding / Reception'
    },
    clientName: {
      type: String,
      required: [true, 'Client / Organizer name is required'],
      trim: true
    },
    clientPhone: {
      type: String,
      required: [true, 'Client phone number is required'],
      trim: true
    },
    clientEmail: {
      type: String,
      trim: true,
      default: ''
    },
    clientAddress: {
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
    eventDate: {
      type: String, // YYYY-MM-DD in IST
      required: true,
      index: true
    },
    slotType: {
      type: String,
      enum: ['Morning', 'Evening', 'Full Day', 'Custom'],
      default: 'Full Day'
    },
    startDateTime: {
      type: Date,
      required: true,
      index: true
    },
    endDateTime: {
      type: Date,
      required: true,
      index: true
    },
    seatingStyle: {
      type: String,
      trim: true,
      default: 'Theater'
    },
    expectedGuests: {
      type: Number,
      default: 50,
      min: 1
    },
    status: {
      type: String,
      enum: ['Enquiry', 'Tentative', 'Confirmed', 'In Progress', 'Completed', 'Cancelled'],
      default: 'Confirmed',
      index: true
    },
    hallRent: {
      type: Number,
      default: 0,
      min: 0
    },
    cateringPackageName: {
      type: String,
      trim: true,
      default: ''
    },
    perPlateRate: {
      type: Number,
      default: 0,
      min: 0
    },
    plateCount: {
      type: Number,
      default: 0,
      min: 0
    },
    cateringTotal: {
      type: Number,
      default: 0,
      min: 0
    },
    addOns: {
      type: [banquetAddOnSchema],
      default: []
    },
    addOnsTotal: {
      type: Number,
      default: 0,
      min: 0
    },
    discountAmount: {
      type: Number,
      default: 0,
      min: 0
    },
    gstEnabled: {
      type: Boolean,
      default: false
    },
    gstRate: {
      type: Number,
      default: 18,
      min: 0,
      max: 28
    },
    taxInclusive: {
      type: Boolean,
      default: false
    },
    sacCode: {
      type: String,
      trim: true,
      default: '996334'
    },
    subTotal: {
      type: Number,
      default: 0,
      min: 0
    },
    taxAmount: {
      type: Number,
      default: 0,
      min: 0
    },
    grandTotal: {
      type: Number,
      default: 0,
      min: 0
    },
    payments: {
      type: [banquetPaymentSchema],
      default: []
    },
    paidAmount: {
      type: Number,
      default: 0,
      min: 0
    },
    balanceDue: {
      type: Number,
      default: 0,
      min: 0
    },
    paymentStatus: {
      type: String,
      enum: ['Unpaid', 'Advance Paid', 'Settled'],
      default: 'Unpaid'
    },
    cancelReason: {
      type: String,
      trim: true,
      default: ''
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
  },
  { timestamps: true }
);

banquetBookingSchema.index({ hostel: 1, startDateTime: 1, endDateTime: 1 });
banquetBookingSchema.index({ hall: 1, startDateTime: 1, endDateTime: 1, status: 1 });
banquetBookingSchema.index({ hostel: 1, 'payments.paidAt': -1 });

module.exports = mongoose.model('BanquetBooking', banquetBookingSchema);
