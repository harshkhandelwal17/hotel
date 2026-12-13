const mongoose = require('mongoose');

const learnedPhraseSchema = new mongoose.Schema({
  phrase: {
    type: String,
    required: true,
    trim: true,
    lowercase: true
  },
  tokens: [{ type: String }],
  intent: {
    type: String,
    required: true,
    enum: [
      'CHECK_IN',
      'CHECK_OUT',
      'EXTEND_STAY',
      'SHIFT_ROOM',
      'POS_ORDER',
      'LAUNDRY_DISPATCH',
      'RESERVATION_ACTION',
      'SHARE_BILL',
      'COLLECT_PAYMENT',
      'CREATE_RESERVATION',
      'ADD_EXPENSE',
      'ROOM_MAINTENANCE',
      'ROOM_ACTIVATE',
      'ROOM_HOUSEKEEPING',
      'SEND_REMINDER',
      'UNIVERSAL_SEARCH',
      'QUERY_ANALYTICS',
      'QUERY_COMPARE',
      'QUERY_AUDIT_LOGS',
      'QUERY_VACANT',
      'QUERY_OCCUPIED',
      'QUERY_OVERDUE',
      'QUERY_COLLECTION',
      'QUERY_EXPENSES',
      'QUERY_DUES',
      'QUERY_ARRIVALS',
      'QUERY_RESTAURANT',
      'QUERY_LAUNDRY',
      'QUERY_GUEST',
      'QUERY_OTA',
      'QUERY_SUMMARY',
      'QUERY_ROOM',
      'NAVIGATE'
    ]
  },
  hits: {
    type: Number,
    default: 1
  },
  lastUsedAt: {
    type: Date,
    default: Date.now
  }
}, { _id: false });

const voiceAgentMemorySchema = new mongoose.Schema({
  hostel: {
    type: mongoose.Schema.ObjectId,
    ref: 'Hostel',
    required: true,
    unique: true,
    index: true
  },
  // Learned exact/fuzzy phrases per hotel (grows automatically with daily usage & corrections)
  phrases: {
    type: [learnedPhraseSchema],
    default: []
  },
  // Naive-Bayes token-to-intent frequency map: { token: { INTENT: count } }
  tokenWeights: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  // Intent prior counts: { INTENT: count }
  intentCounts: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  totalCommands: {
    type: Number,
    default: 0
  },
  successfulCommands: {
    type: Number,
    default: 0
  },
  correctionsLearned: {
    type: Number,
    default: 0
  },
  lastTrainedAt: {
    type: Date,
    default: Date.now
  }
}, { timestamps: true });

module.exports = mongoose.model('VoiceAgentMemory', voiceAgentMemorySchema);
