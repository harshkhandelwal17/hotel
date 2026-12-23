require('dotenv').config();
process.env.TZ = 'Asia/Kolkata';
const app = require('./src/app');
const connectDB = require('./src/config/db');
const env = require('./src/config/env');

process.on('unhandledRejection', (reason, promise) => {
  console.error('[Process] ⚠️ Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Process] 🚨 Uncaught Exception:', err);
});

const PORT = env.port || 5000;

// Connect to Database first, then start server
connectDB().then(async () => {
  try {
    const mongoose = require('mongoose');
    await mongoose.connection.collection('guests').dropIndex('mobileNumber_1');
    console.log('Dropped legacy mobileNumber index');
  } catch (e) {
    // Index might not exist, ignore
  }

  app.listen(PORT, () => {
    console.log(`Server is running in ${env.nodeEnv} mode on port ${PORT}`);
    // Auto-resume active WhatsApp sessions
    const { initAllSavedWhatsAppSessions } = require('./src/services/whatsappService');
    initAllSavedWhatsAppSessions();

    // Auto-start 3-day rolling WhatsApp inbox media cleanup
    const { startScheduledCleanup } = require('./src/services/mediaCleanupService');
    startScheduledCleanup();

    // Auto-start periodic OTA iCal sync runner
    const { initOtaScheduler } = require('./src/services/otaSyncScheduler');
    initOtaScheduler();

    // Auto-start proactive 9 PM IST daily owner briefing scheduler
    const { initDailyBriefingScheduler } = require('./src/services/dailyBriefingScheduler');
    initDailyBriefingScheduler();
  });
}).catch(err => {
  console.error("Failed to start server due to DB connection error", err);
});
