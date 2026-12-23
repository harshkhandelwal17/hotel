const path = require('path');
const { S3Client, ListObjectsV2Command, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const WhatsAppMedia = require('../models/WhatsAppMedia');
const Guest = require('../models/Guest');
const { deleteMediaFile, extractStorageKey } = require('../utils/mediaStorage');

let s3Client = null;
if (process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET_NAME) {
  s3Client = new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    }
  });
}

const RETENTION_HOURS = 72; // Auto-clean inbox photos older than 3 days (72 hours)
const MAX_INBOX_BUFFER = 1000;

/**
 * Perform comprehensive cleanup of WhatsApp inbox media while preserving Guest ID proofs:
 * 1. Collects all image URLs currently linked to Guests (idProofImage / idProofImageBack) — NEVER deleted from storage.
 * 2. Deletes expired/unused WhatsAppMedia records and unreferenced physical files (Cloudflare R2 / local uploads).
 * 3. Prunes expired (3+ day old) 'used' inbox queue entries safely (keeps guest physical files 100% intact).
 * 4. Scans Cloudflare R2 & local uploads for orphaned wa- files past retention and purges them.
 *
 * @param {Object} options
 * @param {number} options.olderThanHours - delete items older than this (default 72h = 3 days)
 * @param {boolean} options.forceAllUnused - if true, deletes ALL unused items regardless of age
 * @param {boolean} options.pruneExpiredUsed - if true and !forceAllUnused, removes expired 'used' queue items from inbox
 */
const cleanupUnusedMedia = async ({ olderThanHours = RETENTION_HOURS, forceAllUnused = false, pruneExpiredUsed = true, hostelId = null } = {}) => {
  console.log(`[MediaCleanup] 🧹 Starting cleanup (olderThanHours: ${olderThanHours}, forceAll: ${forceAllUnused}, pruneUsed: ${pruneExpiredUsed}, hostel: ${hostelId || 'all'})...`);

  let deletedDbCount = 0;
  let deletedR2Count = 0;
  let deletedLocalCount = 0;
  let protectedCount = 0;

  try {
    // 1. Gather all permanently protected URLs from checked-in Guests
    const guestQuery = {
      $or: [
        { idProofImage: { $exists: true, $ne: '' } },
        { idProofImageBack: { $exists: true, $ne: '' } }
      ]
    };
    if (hostelId) {
      guestQuery.hostel = hostelId;
    }
    const guests = await Guest.find(guestQuery).select('idProofImage idProofImageBack').lean();

    const protectedKeys = new Set();
    const protectedUrls = new Set();

    guests.forEach(g => {
      if (g.idProofImage) {
        protectedUrls.add(g.idProofImage);
        const k = extractStorageKey(g.idProofImage);
        if (k) protectedKeys.add(k);
      }
      if (g.idProofImageBack) {
        protectedUrls.add(g.idProofImageBack);
        const k = extractStorageKey(g.idProofImageBack);
        if (k) protectedKeys.add(k);
      }
    });

    const cutoff = new Date(Date.now() - olderThanHours * 60 * 60 * 1000);

    // 2. Find target unused WhatsAppMedia records to delete
    const unusedQuery = { status: 'new' };
    if (hostelId) {
      unusedQuery.hostel = hostelId;
    }
    if (!forceAllUnused) {
      unusedQuery.createdAt = { $lt: cutoff };
    }

    const unselectedMedia = await WhatsAppMedia.find(unusedQuery);

    for (const media of unselectedMedia) {
      const key = extractStorageKey(media.imageUrl);
      const isLinkedToGuest = protectedUrls.has(media.imageUrl) || (key && protectedKeys.has(key));

      if (isLinkedToGuest) {
        if (forceAllUnused) {
          await WhatsAppMedia.updateOne({ _id: media._id }, { status: 'used' });
        } else {
          // Past 3-day retention: remove from inbox queue while preserving guest physical file forever
          await WhatsAppMedia.deleteOne({ _id: media._id });
          deletedDbCount++;
        }
        protectedCount++;
        continue;
      }

      // Not linked to any guest: delete file from Cloudflare R2 / disk and DB
      await deleteMediaFile(media.imageUrl);
      await WhatsAppMedia.deleteOne({ _id: media._id });
      deletedDbCount++;
    }

    // 3. Auto-prune expired (3+ days old) 'used' inbox thumbnails so busy hotels never stay cluttered
    if (!forceAllUnused && pruneExpiredUsed) {
      const expiredUsedQuery = {
        status: 'used',
        createdAt: { $lt: cutoff }
      };
      if (hostelId) {
        expiredUsedQuery.hostel = hostelId;
      }
      const expiredUsedMedia = await WhatsAppMedia.find(expiredUsedQuery).select('_id imageUrl').lean();

      for (const media of expiredUsedMedia) {
        const key = extractStorageKey(media.imageUrl);
        const isLinkedToGuest = protectedUrls.has(media.imageUrl) || (key && protectedKeys.has(key));

        if (!isLinkedToGuest) {
          await deleteMediaFile(media.imageUrl);
        } else {
          protectedCount++;
        }
        await WhatsAppMedia.deleteOne({ _id: media._id });
        deletedDbCount++;
      }
    }

    // 4. Clean up truly orphaned files in Cloudflare R2 & local uploads (only on global sweep)
    if (!hostelId) {
      const fs = require('fs');
      const r2RetentionMs = Math.max(olderThanHours, RETENTION_HOURS) * 60 * 60 * 1000;

      // Also collect all active WhatsAppMedia URLs/keys in bulk so Step 4 avoids per-item DB queries
      const activeInbox = await WhatsAppMedia.find({}).select('imageUrl').lean();
      const activeInboxKeys = new Set();
      const activeInboxUrls = new Set();
      activeInbox.forEach(m => {
        if (m.imageUrl) {
          activeInboxUrls.add(m.imageUrl);
          const k = extractStorageKey(m.imageUrl);
          if (k) activeInboxKeys.add(k);
        }
      });

      if (s3Client && process.env.R2_BUCKET_NAME) {
        let continuationToken = null;

        do {
          const listParams = {
            Bucket: process.env.R2_BUCKET_NAME,
            Prefix: 'hotel_pms_uploads/wa-'
          };
          if (continuationToken) {
            listParams.ContinuationToken = continuationToken;
          }

          const listCmd = new ListObjectsV2Command(listParams);
          const listRes = await s3Client.send(listCmd);
          if (listRes.Contents && listRes.Contents.length > 0) {
            for (const item of listRes.Contents) {
              const r2Key = item.Key;

              if (protectedKeys.has(r2Key) || activeInboxKeys.has(r2Key)) {
                continue;
              }

              if (item.LastModified && (Date.now() - new Date(item.LastModified).getTime()) < r2RetentionMs) {
                continue;
              }

              try {
                await s3Client.send(new DeleteObjectCommand({
                  Bucket: process.env.R2_BUCKET_NAME,
                  Key: r2Key
                }));
                deletedR2Count++;
              } catch (delErr) {
                console.warn(`[MediaCleanup] Failed to delete R2 key ${r2Key}:`, delErr.message);
              }
            }
          }

          continuationToken = listRes.NextContinuationToken;
        } while (continuationToken);
      }

      // Sweep stale orphaned local /uploads/wa-* files older than 3 days
      const uploadsDir = path.join(__dirname, '../../uploads');
      if (fs.existsSync(uploadsDir)) {
        const files = await fs.promises.readdir(uploadsDir).catch(() => []);
        for (const file of files) {
          if (!file.startsWith('wa-')) continue;
          const localUrl = `/uploads/${file}`;
          if (protectedUrls.has(localUrl) || activeInboxUrls.has(localUrl)) continue;
          // Also check if any URL ending with this filename is protected
          let matchedProtected = false;
          for (const k of protectedKeys) {
            if (k.endsWith(file)) { matchedProtected = true; break; }
          }
          if (matchedProtected) continue;

          const filePath = path.join(uploadsDir, file);
          const stat = await fs.promises.stat(filePath).catch(() => null);
          if (stat && (Date.now() - stat.mtimeMs) >= r2RetentionMs) {
            await fs.promises.unlink(filePath).catch(() => {});
            deletedLocalCount++;
          }
        }
      }
    }

    console.log(`[MediaCleanup] ✅ 3-day cleanup finished: Deleted DB: ${deletedDbCount}, R2: ${deletedR2Count}, Local: ${deletedLocalCount}, Protected Guest Files: ${protectedCount}`);
    return {
      success: true,
      deletedDbCount,
      deletedR2Count,
      deletedLocalCount,
      protectedCount
    };
  } catch (err) {
    console.error('[MediaCleanup] ❌ Error during cleanup:', err);
    throw err;
  }
};

/**
 * Rolling FIFO Buffer:
 * Automatically ensures that the number of WhatsApp inbox images for a hotel
 * never exceeds maxBuffer (default 1000).
 * When new images arrive beyond maxBuffer, oldest 'used' entries are evicted first,
 * followed by oldest unused entries — keeping recent incoming photos safe at the top.
 * Any photos linked to checked-in guests remain 100% permanently protected in Cloudflare R2 / Disk!
 */
const maintainHostelMediaBuffer = async (hostelId, maxBuffer = MAX_INBOX_BUFFER) => {
  if (!hostelId) return { purgedCount: 0 };

  try {
    // 1. Fetch all WhatsApp media for this hostel, sorted newest first (descending)
    const allMedia = await WhatsAppMedia.find({
      hostel: hostelId
    })
      .sort({ createdAt: -1 })
      .select('_id imageUrl status')
      .lean();

    if (allMedia.length <= maxBuffer) {
      return { purgedCount: 0 };
    }

    // 2. Evict oldest 'used' items first so unattached 'new' photos stay longest
    const overflowCount = allMedia.length - maxBuffer;
    const oldestFirst = [...allMedia].reverse();
    const usedOldest = oldestFirst.filter(item => item.status === 'used');
    const newOldest = oldestFirst.filter(item => item.status !== 'used');
    const excessItems = [...usedOldest, ...newOldest].slice(0, overflowCount);

    // 3. Collect all protected image URLs from checked-in guests
    const guests = await Guest.find({
      hostel: hostelId,
      $or: [
        { idProofImage: { $exists: true, $ne: '' } },
        { idProofImageBack: { $exists: true, $ne: '' } }
      ]
    }).select('idProofImage idProofImageBack').lean();

    const protectedUrls = new Set();
    const protectedKeys = new Set();
    guests.forEach(g => {
      if (g.idProofImage) {
        protectedUrls.add(g.idProofImage);
        const k = extractStorageKey(g.idProofImage);
        if (k) protectedKeys.add(k);
      }
      if (g.idProofImageBack) {
        protectedUrls.add(g.idProofImageBack);
        const k = extractStorageKey(g.idProofImageBack);
        if (k) protectedKeys.add(k);
      }
    });

    let purgedCount = 0;
    for (const item of excessItems) {
      const key = extractStorageKey(item.imageUrl);
      const isLinkedToGuest = protectedUrls.has(item.imageUrl) || (key && protectedKeys.has(key));

      if (isLinkedToGuest) {
        // Physical file is 100% PRESERVED for the guest; only trim inbox queue entry
        await WhatsAppMedia.deleteOne({ _id: item._id }).catch(() => {});
        purgedCount++;
      } else {
        await deleteMediaFile(item.imageUrl).catch(() => {});
        await WhatsAppMedia.deleteOne({ _id: item._id }).catch(() => {});
        purgedCount++;
      }
    }

    if (purgedCount > 0) {
      console.log(`[WhatsApp Rolling Buffer] 🔄 Auto-trimmed ${purgedCount} excess oldest photos for Hostel ${hostelId} (Cap: ${maxBuffer}).`);
    }

    return { purgedCount };
  } catch (err) {
    console.warn(`[WhatsApp Rolling Buffer] ⚠️ Warning while maintaining buffer for Hostel ${hostelId}:`, err.message);
    return { purgedCount: 0 };
  }
};

/**
 * Scheduled automatic cleanup (3-day / 72-hour rolling retention)
 */
let intervalHandle = null;
const startScheduledCleanup = () => {
  if (intervalHandle) return;

  // Initial backlog sweep 45s after boot (non-blocking)
  setTimeout(() => {
    cleanupUnusedMedia({ olderThanHours: RETENTION_HOURS, forceAllUnused: false, pruneExpiredUsed: true }).catch(err => {
      console.warn('[MediaCleanup] Boot sweep notice:', err.message);
    });
  }, 45 * 1000);

  // Repeat every 6 hours so hotels never hit limits across busy multi-day check-ins
  const SIX_HOURS = 6 * 60 * 60 * 1000;
  intervalHandle = setInterval(() => {
    cleanupUnusedMedia({ olderThanHours: RETENTION_HOURS, forceAllUnused: false, pruneExpiredUsed: true }).catch(err => {
      console.warn('[MediaCleanup] Periodic cleanup notice:', err.message);
    });
  }, SIX_HOURS);
};

module.exports = {
  cleanupUnusedMedia,
  maintainHostelMediaBuffer,
  startScheduledCleanup
};
