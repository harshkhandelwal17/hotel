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
      'COLLECT_PAYMENT',
      'QUERY_VACANT',
      'QUERY_COLLECTION',
      'QUERY_DUES',
      'QUERY_ARRIVALS',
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
