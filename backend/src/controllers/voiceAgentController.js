const mongoose = require('mongoose');
const VoiceAgentMemory = require('../models/VoiceAgentMemory');
const Hostel = require('../models/Hostel');
const { assertHostelAccess } = require('../utils/hostelAccess');

const VALID_INTENTS = new Set([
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
]);

const STOP_WORDS = new Set([
  'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'me', 'mein', 'se', 'par', 'pe',
  'the', 'a', 'an', 'is', 'are', 'to', 'of', 'in', 'for', 'please', 'bhai',
  'bro', 'sir', 'ji', 'karo', 'kar', 'do', 'de', 'dena', 'karna', 'kardo'
]);

function tokenizeForLearning(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\b\d+\b/g, ' ') // strip room numbers / amounts so model learns pure phrasing
    .replace(/[^a-z\u0900-\u097F\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
    .slice(0, 12);
}

async function resolveTargetHostel(req) {
  const input = req.query.hostel || req.body.hostel;
  if (input && input !== 'all' && mongoose.Types.ObjectId.isValid(input)) {
    await assertHostelAccess(req.user, input, false);
    return input;
  }
  if (req.user?.assignedHostel) {
    const id = typeof req.user.assignedHostel === 'object' ? req.user.assignedHostel._id : req.user.assignedHostel;
    return id.toString();
  }
  if (req.user?.role === 'admin') {
    const owned = await Hostel.findOne({ owner: req.user.id || req.user._id }).select('_id').lean();
    if (owned) return owned._id.toString();
  }
  return null;
}

// @desc    Get hotel's self-learned voice brain (phrases + Naive-Bayes weights + stats)
// @route   GET /api/voice-agent/brain
// @access  Private
exports.getVoiceBrain = async (req, res, next) => {
  try {
    const hostelId = await resolveTargetHostel(req);
    if (!hostelId) {
      return res.status(200).json({
        success: true,
        data: { phrases: [], tokenWeights: {}, intentCounts: {}, totalCommands: 0, successfulCommands: 0, correctionsLearned: 0 }
      });
    }

    const mem = await VoiceAgentMemory.findOne({ hostel: hostelId }).lean();
    if (!mem) {
      return res.status(200).json({
        success: true,
        data: { phrases: [], tokenWeights: {}, intentCounts: {}, totalCommands: 0, successfulCommands: 0, correctionsLearned: 0 }
      });
    }

    res.status(200).json({
      success: true,
      data: {
        phrases: (mem.phrases || []).slice(-120),
        tokenWeights: mem.tokenWeights || {},
        intentCounts: mem.intentCounts || {},
        totalCommands: mem.totalCommands || 0,
        successfulCommands: mem.successfulCommands || 0,
        correctionsLearned: mem.correctionsLearned || 0,
        lastTrainedAt: mem.lastTrainedAt
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Self-learn from a confirmed/corrected command (updates hotel's own model daily)
// @route   POST /api/voice-agent/learn
// @access  Private
exports.learnVoiceCommand = async (req, res, next) => {
  try {
    const hostelId = await resolveTargetHostel(req);
    if (!hostelId) {
      return res.status(400).json({ success: false, message: 'Property context required' });
    }

    const { phrase, intent, isCorrection = false } = req.body;
    if (!phrase || !VALID_INTENTS.has(intent)) {
      return res.status(400).json({ success: false, message: 'Valid phrase and intent are required' });
    }

    const cleanPhrase = String(phrase).trim().toLowerCase().slice(0, 140);
    const tokens = tokenizeForLearning(cleanPhrase);
    if (tokens.length === 0) {
      return res.status(200).json({ success: true, message: 'No learnable tokens' });
    }

    let mem = await VoiceAgentMemory.findOne({ hostel: hostelId });
    if (!mem) {
      mem = new VoiceAgentMemory({ hostel: hostelId });
    }

    // 1. Update phrase memory (keep latest 200 phrases per hotel)
    const existingIdx = mem.phrases.findIndex((p) => p.phrase === cleanPhrase);
    if (existingIdx !== -1) {
      mem.phrases[existingIdx].intent = intent;
      mem.phrases[existingIdx].hits = (mem.phrases[existingIdx].hits || 1) + (isCorrection ? 3 : 1);
      mem.phrases[existingIdx].lastUsedAt = new Date();
    } else {
      mem.phrases.push({
        phrase: cleanPhrase,
        tokens,
        intent,
        hits: isCorrection ? 3 : 1,
        lastUsedAt: new Date()
      });
      if (mem.phrases.length > 200) {
        mem.phrases = mem.phrases.slice(-200);
      }
    }

    // 2. Update Naive-Bayes token weights (corrections carry 3x weight so agent adapts immediately!)
    const weightDelta = isCorrection ? 3 : 1;
    const weights = { ...(mem.tokenWeights || {}) };
    for (const tok of tokens) {
      if (!weights[tok] || typeof weights[tok] !== 'object') {
        weights[tok] = {};
      }
      weights[tok][intent] = (Number(weights[tok][intent]) || 0) + weightDelta;
    }
    // Cap vocabulary size to top 500 tokens so document stays tiny & ultra-fast
    const vocabKeys = Object.keys(weights);
    if (vocabKeys.length > 500) {
      vocabKeys.slice(0, vocabKeys.length - 500).forEach((k) => delete weights[k]);
    }
    mem.tokenWeights = weights;
    mem.markModified('tokenWeights');

    const intentCounts = { ...(mem.intentCounts || {}) };
    intentCounts[intent] = (Number(intentCounts[intent]) || 0) + weightDelta;
    mem.intentCounts = intentCounts;
    mem.markModified('intentCounts');

    mem.totalCommands = (mem.totalCommands || 0) + 1;
    mem.successfulCommands = (mem.successfulCommands || 0) + 1;
    if (isCorrection) {
      mem.correctionsLearned = (mem.correctionsLearned || 0) + 1;
    }
    mem.lastTrainedAt = new Date();

    await mem.save();

    res.status(200).json({
      success: true,
      data: {
        phrases: mem.phrases.slice(-120),
        tokenWeights: mem.tokenWeights,
        intentCounts: mem.intentCounts,
        totalCommands: mem.totalCommands,
        successfulCommands: mem.successfulCommands,
        correctionsLearned: mem.correctionsLearned,
        lastTrainedAt: mem.lastTrainedAt
      }
    });
  } catch (err) {
    next(err);
  }
};
