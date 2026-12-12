const mongoose = require('mongoose');

const banquetPackageSchema = new mongoose.Schema(
  {
    hostel: {
      type: mongoose.Schema.ObjectId,
      ref: 'Hostel',
      required: true,
      index: true
    },
    name: {
      type: String,
      required: [true, 'Package / Add-on name is required'],
      trim: true
    },
    category: {
      type: String,
      enum: [
        'Catering (Per Plate)',
        'Decoration',
        'AV & Projector',
        'DJ & Sound',
        'Lighting & Stage',
        'Generator / Power',
        'Manpower / Valet',
        'Other Add-On'
      ],
      default: 'Other Add-On'
    },
    pricingModel: {
      type: String,
      enum: ['flat', 'per_plate', 'per_hour'],
      default: 'flat'
    },
    rate: {
      type: Number,
      required: true,
      min: 0
    },
    description: {
      type: String,
      trim: true,
      default: ''
    },
    includedItems: {
      type: [String],
      default: []
    },
    isActive: {
      type: Boolean,
      default: true
    },
    createdBy: {
      type: mongoose.Schema.ObjectId,
      ref: 'User'
    }
  },
  { timestamps: true }
);

banquetPackageSchema.index({ hostel: 1, category: 1, isActive: 1 });

module.exports = mongoose.model('BanquetPackage', banquetPackageSchema);
