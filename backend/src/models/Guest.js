const mongoose = require('mongoose');

const guestSchema = new mongoose.Schema({
  fullName: {
    type: String,
    required: [true, 'Please add a full name'],
    trim: true
  },
  mobileNumber: {
    type: String,
    sparse: true
  },
  idProofType: {
    type: String,
    required: [true, 'Please add ID proof type'],
    enum: ['Aadhaar', 'Passport', 'Driving License', 'DL', 'PAN', 'PAN Card', 'Voter ID', 'Other']
  },
  idProofNumber: {
    type: String
  },
  idProofImage: {
    type: String,
    default: ''
  },
  idProofImageBack: {
    type: String,
    default: ''
  },
  email: {
    type: String,
    match: [
      /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/,
      'Please add a valid email'
    ]
  },
  gender: String,
  dateOfBirth: String,
  address: String,
  isAadhaarVerified: {
    type: Boolean,
    default: false
  },
  aadhaarQrType: {
    type: String,
    default: ''
  },
  aadhaarData: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  emergencyContactName: String,
  emergencyContactNumber: String,
  companyName: {
    type: String,
    trim: true,
    default: ''
  },
  // Foreign / International Guest (FRRO Form-C) Compliance Fields
  isForeignGuest: {
    type: Boolean,
    default: false
  },
  nationality: {
    type: String,
    trim: true,
    default: 'India'
  },
  passportNumber: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },
  passportCountry: {
    type: String,
    trim: true,
    default: ''
  },
  passportIssueDate: {
    type: String,
    trim: true,
    default: ''
  },
  passportPlaceOfIssue: {
    type: String,
    trim: true,
    default: ''
  },
  passportExpiry: {
    type: String,
    trim: true,
    default: ''
  },
  visaNumber: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },
  visaType: {
    type: String,
    trim: true,
    default: ''
  },
  visaIssueDate: {
    type: String,
    trim: true,
    default: ''
  },
  visaPlaceOfIssue: {
    type: String,
    trim: true,
    default: ''
  },
  visaExpiry: {
    type: String,
    trim: true,
    default: ''
  },
  employedInIndia: {
    type: Boolean,
    default: false
  },
  indiaArrivalDate: {
    type: String,
    trim: true,
    default: ''
  },
  arrivedFrom: {
    type: String,
    trim: true,
    default: ''
  },
  nextDestination: {
    type: String,
    trim: true,
    default: ''
  },
  purposeOfVisit: {
    type: String,
    trim: true,
    default: ''
  },
  cFormNumber: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },
  cFormStatus: {
    type: String,
    enum: ['Not Applicable', 'Pending', 'Submitted'],
    default: 'Not Applicable'
  },
  gstin: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },
  ledgerBalance: {
    type: Number,
    default: 0
  },
  notes: String,
  hostel: {
    type: mongoose.Schema.ObjectId,
    ref: 'Hostel',
    required: true
  }
}, { timestamps: true });

guestSchema.index({ hostel: 1, mobileNumber: 1 });
guestSchema.index({ hostel: 1, idProofNumber: 1 });
guestSchema.index({ hostel: 1, fullName: 1 });
guestSchema.index({ hostel: 1, ledgerBalance: 1 });

module.exports = mongoose.model('Guest', guestSchema);
