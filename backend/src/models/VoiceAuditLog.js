const mongoose = require('mongoose');

const voiceAuditLogSchema = new mongoose.Schema(
  {
    hostel: {
      type: mongoose.Schema.ObjectId,
      ref: 'Hostel',
      index: true
    },
    user: {
      type: mongoose.Schema.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    userName: {
      type: String,
      trim: true,
      default: ''
    },
    userRole: {
      type: String,
      trim: true,
      default: ''
    },
    rawCommand: {
      type: String,
      trim: true,
      maxlength: 300,
      default: ''
    },
    intent: {
      type: String,
      trim: true,
      required: true
    },
    action: {
      type: String,
      trim: true,
      required: true
    },
    recordId: {
      type: String,
      trim: true,
      default: ''
    },
    status: {
      type: String,
      enum: ['success', 'failed', 'denied'],
      default: 'success',
      index: true
    },
    summary: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    },
    errorDetails: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    }
  },
  { timestamps: true }
);

voiceAuditLogSchema.index({ hostel: 1, createdAt: -1 });

module.exports = mongoose.model('VoiceAuditLog', voiceAuditLogSchema);
