const mongoose = require('mongoose');

const banquetHallSchema = new mongoose.Schema(
  {
    hostel: {
      type: mongoose.Schema.ObjectId,
      ref: 'Hostel',
      required: true,
      index: true
    },
    name: {
      type: String,
      required: [true, 'Hall / Venue name is required'],
      trim: true
    },
    hallType: {
      type: String,
      enum: ['Banquet Hall', 'Lawn / Garden', 'Conference Room', 'Rooftop Lounge', 'Meeting Room'],
      default: 'Banquet Hall'
    },
    floor: {
      type: String,
      trim: true,
      default: 'Ground'
    },
    capacityMin: {
      type: Number,
      default: 20,
      min: 1
    },
    capacityMax: {
      type: Number,
      default: 200,
      min: 1
    },
    seatingStyles: {
      type: [String],
      default: ['Theater', 'Round Table', 'Reception']
    },
    baseRentFullDay: {
      type: Number,
      default: 0,
      min: 0
    },
    baseRentHalfDay: {
      type: Number,
      default: 0,
      min: 0
    },
    baseRentHourly: {
      type: Number,
      default: 0,
      min: 0
    },
    perPlateBaseRate: {
      type: Number,
      default: 0,
      min: 0
    },
    amenities: {
      type: [String],
      default: ['AC', 'Stage', 'Sound Allowed', 'Backup Power']
    },
    status: {
      type: String,
      enum: ['Active', 'Maintenance'],
      default: 'Active'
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

banquetHallSchema.index({ hostel: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('BanquetHall', banquetHallSchema);
