const mongoose = require('mongoose');

const roomCategoryShowcaseSchema = new mongoose.Schema({
  roomType: { type: String, required: true, trim: true },
  displayName: { type: String, trim: true, default: '' },
  categoryTag: { type: String, trim: true, default: 'SIGNATURE STAY' },
  description: { type: String, trim: true, default: '' },
  sizeSqFt: { type: String, trim: true, default: '' },
  bedType: { type: String, trim: true, default: 'King Bed' },
  maxGuests: { type: Number, default: 2, min: 1, max: 12 },
  baseRateOverride: { type: Number, default: null },
  amenities: { type: [String], default: [] },
  images: { type: [String], default: [] },
  featured: { type: Boolean, default: true }
}, { _id: false });

const amenityItemSchema = new mongoose.Schema({
  title: { type: String, trim: true, required: true },
  subtitle: { type: String, trim: true, default: '' },
  icon: { type: String, trim: true, default: 'sparkles' },
  imageUrl: { type: String, trim: true, default: '' }
}, { _id: false });

const galleryItemSchema = new mongoose.Schema({
  url: { type: String, trim: true, required: true },
  caption: { type: String, trim: true, default: '' },
  category: {
    type: String,
    enum: ['Rooms & Suites', 'Architecture', 'Dining', 'Amenities', 'Events', 'Other'],
    default: 'Architecture'
  }
}, { _id: false });

const testimonialSchema = new mongoose.Schema({
  guestName: { type: String, trim: true, required: true },
  location: { type: String, trim: true, default: '' },
  rating: { type: Number, default: 5, min: 1, max: 5 },
  quote: { type: String, trim: true, required: true }
}, { _id: false });

const faqSchema = new mongoose.Schema({
  question: { type: String, trim: true, required: true },
  answer: { type: String, trim: true, required: true }
}, { _id: false });

const highlightSchema = new mongoose.Schema({
  label: { type: String, trim: true, required: true },
  value: { type: String, trim: true, required: true }
}, { _id: false });

const landmarkSchema = new mongoose.Schema({
  title: { type: String, trim: true, required: true },
  distance: { type: String, trim: true, default: '' }
}, { _id: false });

const mealPlanConfigSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: true },
  label: { type: String, trim: true, default: '' },
  ratePerRoomNight: { type: Number, default: 0, min: 0 }
}, { _id: false });

const hotelWebsiteSchema = new mongoose.Schema({
  hostel: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Hostel',
    required: true,
    unique: true,
    index: true
  },
  slug: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^[a-z0-9-]+$/, 'Slug can only contain lowercase letters, numbers, and hyphens']
  },
  customDomain: {
    type: String,
    trim: true,
    lowercase: true,
    default: ''
  },
  domainStatus: {
    type: String,
    enum: ['none', 'pending', 'verified', 'error'],
    default: 'none'
  },
  domainVerificationToken: {
    type: String,
    trim: true,
    default: ''
  },
  domainLastCheckedAt: {
    type: Date,
    default: null
  },
  domainCheckDetails: {
    cnameMatched: { type: Boolean, default: false },
    aRecordMatched: { type: Boolean, default: false },
    txtMatched: { type: Boolean, default: false },
    resolvedCnames: { type: [String], default: [] },
    resolvedIps: { type: [String], default: [] },
    message: { type: String, default: '' }
  },
  isPublished: {
    type: Boolean,
    default: true
  },

  theme: {
    preset: {
      type: String,
      enum: ['heritage_alabaster', 'modern_obsidian', 'coastal_sage', 'royal_emerald'],
      default: 'heritage_alabaster'
    },
    primaryColor: { type: String, trim: true, default: '#1F2421' },
    accentColor: { type: String, trim: true, default: '#9A7B4F' },
    backgroundColor: { type: String, trim: true, default: '#FAF8F5' },
    surfaceColor: { type: String, trim: true, default: '#F2EFE9' },
    headingFont: {
      type: String,
      enum: ['Playfair Display', 'Cormorant Garamond', 'Plus Jakarta Sans'],
      default: 'Playfair Display'
    },
    bodyFont: {
      type: String,
      enum: ['Plus Jakarta Sans', 'Inter'],
      default: 'Plus Jakarta Sans'
    }
  },

  brand: {
    displayName: { type: String, trim: true, default: '' },
    tagline: { type: String, trim: true, default: '' },
    badgeText: { type: String, trim: true, default: '' },
    establishedYear: { type: String, trim: true, default: '' },
    logoUrl: { type: String, trim: true, default: '' },
    faviconUrl: { type: String, trim: true, default: '' }
  },

  hero: {
    headline: { type: String, trim: true, default: '' },
    subtitle: { type: String, trim: true, default: '' },
    heroImageUrl: { type: String, trim: true, default: '' },
    ctaLabel: { type: String, trim: true, default: 'Check Availability' }
  },

  about: {
    eyebrow: { type: String, trim: true, default: '' },
    title: { type: String, trim: true, default: '' },
    story: { type: String, trim: true, default: '' },
    imageUrl: { type: String, trim: true, default: '' },
    highlights: {
      type: [highlightSchema],
      default: []
    }
  },

  roomCategories: {
    type: [roomCategoryShowcaseSchema],
    default: []
  },

  experiencesEyebrow: { type: String, trim: true, default: '' },
  experiencesTitle: { type: String, trim: true, default: '' },
  experiencesSubtitle: { type: String, trim: true, default: '' },
  experiencesImageUrl: { type: String, trim: true, default: '' },

  amenities: {
    type: [amenityItemSchema],
    default: []
  },

  gallery: {
    type: [galleryItemSchema],
    default: []
  },

  testimonials: {
    type: [testimonialSchema],
    default: []
  },

  policies: {
    checkInTime: { type: String, trim: true, default: '' },
    checkOutTime: { type: String, trim: true, default: '' },
    cancellationPolicy: { type: String, trim: true, default: '' },
    childPolicy: { type: String, trim: true, default: '' },
    idRequirement: { type: String, trim: true, default: '' },
    directBookingPerks: {
      type: [String],
      default: []
    },
    faqs: {
      type: [faqSchema],
      default: []
    }
  },

  contact: {
    phone: { type: String, trim: true, default: '' },
    whatsapp: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    pincode: { type: String, trim: true, default: '' },
    directionsText: { type: String, trim: true, default: '' },
    mapEmbedUrl: { type: String, trim: true, default: '' },
    landmarks: { type: [landmarkSchema], default: [] },
    instagramUrl: { type: String, trim: true, default: '' },
    facebookUrl: { type: String, trim: true, default: '' }
  },

  bookingSettings: {
    allowOnlineBooking: { type: Boolean, default: true },
    allowPayAtHotel: { type: Boolean, default: true },
    advancePercent: { type: Number, default: 30, min: 10, max: 100 },
    allowFullPayment: { type: Boolean, default: true },
    mealPlans: {
      EP: { type: mealPlanConfigSchema, default: () => ({ enabled: true, label: 'Room Only (EP)', ratePerRoomNight: 0 }) },
      CP: { type: mealPlanConfigSchema, default: () => ({ enabled: false, label: 'With Breakfast (CP)', ratePerRoomNight: 0 }) },
      MAP: { type: mealPlanConfigSchema, default: () => ({ enabled: false, label: 'Breakfast & Dinner (MAP)', ratePerRoomNight: 0 }) },
      AP: { type: mealPlanConfigSchema, default: () => ({ enabled: false, label: 'All Meals (AP)', ratePerRoomNight: 0 }) }
    },
    razorpayEnabled: { type: Boolean, default: false },
    razorpayKeyId: { type: String, trim: true, default: '' },
    razorpayKeySecret: { type: String, trim: true, default: '', select: false },
    razorpayMode: { type: String, enum: ['test', 'live'], default: 'test' }
  },

  seo: {
    metaTitle: { type: String, trim: true, default: '' },
    metaDescription: { type: String, trim: true, default: '' },
    keywords: { type: String, trim: true, default: '' },
    ogImageUrl: { type: String, trim: true, default: '' },
    priceRange: { type: String, trim: true, default: '' },
    googleSiteVerification: { type: String, trim: true, default: '' },
    noIndex: { type: Boolean, default: false }
  },

  updatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, { timestamps: true });

hotelWebsiteSchema.index({ customDomain: 1 }, { sparse: true });

module.exports = mongoose.model('HotelWebsite', hotelWebsiteSchema);
