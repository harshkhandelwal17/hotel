const OtaConfig = require('../models/OtaConfig');
const Hostel = require('../models/Hostel');
const { syncHostelExternalIcal } = require('../controllers/otaController');

let syncInterval = null;

/**
 * Executes background polling across all properties with OTA sync enabled
 */
const runScheduledSync = async () => {
  try {
    const activeHostels = await Hostel.find({ otaSyncEnabled: true }).select('_id');
    const activeHostelIds = activeHostels.map(h => h._id);

    const activeConfigs = await OtaConfig.find({ 
      hostel: { $in: activeHostelIds },
      enabled: true 
    });
    for (const config of activeConfigs) {
      const hasUrls = (config.channels || []).some(
        c => c.enabled && c.externalIcalUrl && c.externalIcalUrl.startsWith('http')
      );
      if (hasUrls) {
        await syncHostelExternalIcal(config).catch(err => {
          console.error(`[OTA Scheduler] Error syncing hostel ${config.hostel}:`, err.message);
        });
      }
    }
  } catch (error) {
    console.error('[OTA Scheduler] Background sync error:', error.message);
  }
};

/**
 * Initializes automatic background synchronization
 * Default cadence: Every 15 minutes
 */
const initOtaScheduler = () => {
  // First run after 30s of startup
  setTimeout(() => {
    runScheduledSync();
  }, 30000);

  // Periodic runner every 15 minutes
  if (!syncInterval) {
    syncInterval = setInterval(runScheduledSync, 15 * 60 * 1000);
    console.log('[OTA Scheduler] 🔄 Automatic 15-minute OTA iCal background sync runner active');
  }
};

module.exports = {
  initOtaScheduler,
  runScheduledSync
};
