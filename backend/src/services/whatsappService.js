const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  downloadMediaMessage,
  downloadContentFromMessage,
  fetchLatestWaWebVersion,
  DEFAULT_CONNECTION_CONFIG,
  Browsers,
  makeCacheableSignalKeyStore
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');

const Hostel = require('../models/Hostel');
const User = require('../models/User');
const Notification = require('../models/Notification');
const WhatsAppMedia = require('../models/WhatsAppMedia');
const { saveMediaBuffer } = require('../utils/mediaStorage');
const { maintainHostelMediaBuffer } = require('./mediaCleanupService');
const { sendWebPushToUsers } = require('../config/webPush');
const { emitHotelEvent } = require('./realtimeHub');

// In-memory active sockets, pending QR codes, connecting locks, pairing state, and explicit disconnects
const sessions = new Map();             // hostelId -> socket
const qrCodes = new Map();              // hostelId -> base64 qr image string
const connectingPromises = new Map();   // hostelId -> Promise<result>
const pairingStates = new Map();        // hostelId -> boolean (true when QR scanned / pairing in progress)
const connectionLocks = new Map();      // hostelId -> { inFlight: boolean, startedAt: number }
const connectionStates = new Map();     // hostelId -> 'connecting' | 'connected' | 'restarting_515' | 'disconnected'
const reconnectTimers = new Map();      // hostelId -> Timeout
const reconnectAttempts = new Map();    // hostelId -> number
const replacedHistory = new Map();      // hostelId -> { count: number, firstAt: number }
const pingFailCounts = new Map();       // hostelId -> consecutive failed XMPP ping count
const lastActivityAt = new Map();       // hostelId -> timestamp of last live socket activity
const issueAlertCooldown = new Map();   // hostelId -> timestamp of last disconnect notification
const recentMsgStores = new Map();      // hostelId -> Map<msgId, { message, ts }>
const explicitlyDisconnected = new Set(); // hostelId -> explicitly disconnected flag

function toUnixSeconds(ts) {
  if (!ts) return Math.floor(Date.now() / 1000);
  if (typeof ts === 'number') return ts;
  if (typeof ts?.toNumber === 'function') return ts.toNumber();
  if (typeof ts?.low === 'number') return ts.low >>> 0;
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? n : Math.floor(Date.now() / 1000);
}

function cacheIncomingProtoMsg(hostelId, msg) {
  const id = msg?.key?.id;
  if (!id || !msg?.message) return;
  let store = recentMsgStores.get(hostelId);
  if (!store) {
    store = new Map();
    recentMsgStores.set(hostelId, store);
  }
  if (store.size >= 250) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
  }
  store.set(id, { message: msg.message, ts: Date.now() });
}

function lookupCachedProtoMsg(hostelId, key) {
  const id = key?.id;
  if (!id) return { conversation: '' };
  const entry = recentMsgStores.get(hostelId)?.get(id);
  return entry?.message || { conversation: '' };
}

async function notifyHostelWhatsAppIssue(hostelId, title, message, { push = true, cooldownMs = 600000 } = {}) {
  try {
    const lastSent = issueAlertCooldown.get(hostelId) || 0;
    if (cooldownMs > 0 && Date.now() - lastSent < cooldownMs) {
      emitHotelEvent({ hostelId, type: 'whatsapp_status', notificationCreated: false, data: { status: 'disconnected', lastError: message } });
      return;
    }
    issueAlertCooldown.set(hostelId, Date.now());

    const hostelDoc = await Hostel.findById(hostelId).select('name owner createdBy').lean();
    if (!hostelDoc) return;
    const recipientSet = new Set();
    if (hostelDoc.owner) recipientSet.add(String(hostelDoc.owner));
    if (hostelDoc.createdBy) recipientSet.add(String(hostelDoc.createdBy));
    const staff = await User.find({ assignedHostel: hostelId, isActive: { $ne: false } }).select('_id').lean();
    for (const s of staff) recipientSet.add(String(s._id));
    const recipientIds = Array.from(recipientSet);
    if (recipientIds.length === 0) return;

    await Notification.insertMany(
      recipientIds.map((recId) => ({
        recipient: recId,
        hostel: hostelId,
        type: 'system',
        title,
        message,
        metadata: {
          hotelName: hostelDoc.name || 'Hotel',
          stayId: `wa-alert-${Date.now()}`
        }
      })),
      { ordered: false }
    ).catch(() => {});

    if (push) {
      sendWebPushToUsers(recipientIds, {
        title,
        body: message,
        icon: '/logo-192.png',
        badge: '/logo-192.png',
        tag: `wa-status-${hostelId}`,
        data: { url: '/checkin' }
      }).catch(() => {});
    }

    emitHotelEvent({
      hostelId,
      type: 'whatsapp_status',
      notificationCreated: true,
      data: { status: 'disconnected', lastError: message }
    });
  } catch (err) {
    console.warn(`[WhatsApp] Issue alert helper warning:`, err.message);
  }
}

// Cache WA Web version for 6 hours so reconnects don't stall or flap versions mid-session
let cachedWaVersion = {
  version: DEFAULT_CONNECTION_CONFIG?.version || [2, 3000, 1043857760],
  fetchedAt: 0
};
const WA_VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const SESSIONS_DIR = path.join(__dirname, '../../sessions');
if (!fs.existsSync(SESSIONS_DIR)) {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
}

const getAuthPath = (hostelId) => path.join(SESSIONS_DIR, `hostel_${hostelId}`);

const hasValidCredsFile = (hostelId) => {
  const credsPath = path.join(getAuthPath(hostelId), 'creds.json');
  try {
    return fs.existsSync(credsPath) && fs.statSync(credsPath).size > 50;
  } catch (_) {
    return false;
  }
};

const clearReconnectTimer = (hostelId) => {
  const existing = reconnectTimers.get(hostelId);
  if (existing) {
    clearTimeout(existing);
    reconnectTimers.delete(hostelId);
  }
};

const isWsConnectingOrOpen = (ws) => {
  if (!ws) return false;
  return Boolean(
    ws.isOpen === true ||
    ws.isConnecting === true ||
    ws.readyState === 0 ||
    ws.readyState === 1 ||
    ws.socket?.readyState === 0 ||
    ws.socket?.readyState === 1
  );
};

/**
 * Checks whether a Baileys socket is genuinely authenticated and active.
 * Supports both Baileys v7 WebSocketClient getters (ws.isOpen / ws.socket.readyState)
 * and raw ws readyState.
 */
const isSocketAlive = (sock) => {
  if (!sock || !sock.user) return false;
  try {
    const ws = sock.ws;
    if (!ws) return false;
    return Boolean(ws.isOpen === true || ws.readyState === 1 || ws.socket?.readyState === 1);
  } catch (_) {
    return false;
  }
};

/**
 * Checks whether an unauthenticated socket is currently handshaking/waiting for QR or pairing.
 * Used to avoid killing healthy startup/pairing sockets in Baileys v7.
 */
const isSocketHandshaking = (sock) => {
  if (!sock || sock.user) return false;
  try {
    if (!isWsConnectingOrOpen(sock.ws)) return false;
    return !sock._createdAt || (Date.now() - sock._createdAt < 120000);
  } catch (_) {
    return false;
  }
};

const detachAndCloseSocket = (sock) => {
  if (!sock) return;
  try {
    sock.ev?.removeAllListeners('connection.update');
    sock.ev?.removeAllListeners('messages.upsert');
    sock.ev?.removeAllListeners('messaging-history.set');
    sock.ev?.removeAllListeners('creds.update');
  } catch (_) {}
  try {
    sock.end();
  } catch (_) {}
};

/**
 * Recursively unwrap nested WhatsApp message structures to find image or ID document
 */
const extractTargetMedia = (message) => {
  if (!message) return null;

  // 1. Direct Image Message
  if (message.imageMessage) {
    return { type: 'image', media: message.imageMessage };
  }

  // 2. Direct Document Message (if image format or PDF ID)
  if (message.documentMessage) {
    const mime = (message.documentMessage.mimetype || '').toLowerCase();
    const fn = (message.documentMessage.fileName || '').toLowerCase();
    if (
      mime.startsWith('image/') ||
      mime.includes('pdf') ||
      fn.endsWith('.jpg') ||
      fn.endsWith('.jpeg') ||
      fn.endsWith('.png') ||
      fn.endsWith('.webp') ||
      fn.endsWith('.pdf')
    ) {
      return { type: 'document', media: message.documentMessage };
    }
  }

  // 3. Ephemeral Message wrapper (Disappearing messages)
  if (message.ephemeralMessage?.message) {
    return extractTargetMedia(message.ephemeralMessage.message);
  }

  // 4. View Once Message wrappers
  if (message.viewOnceMessage?.message) {
    return extractTargetMedia(message.viewOnceMessage.message);
  }
  if (message.viewOnceMessageV2?.message) {
    return extractTargetMedia(message.viewOnceMessageV2.message);
  }
  if (message.viewOnceMessageV2Extension?.message) {
    return extractTargetMedia(message.viewOnceMessageV2Extension.message);
  }

  // 5. Document with caption wrapper
  if (message.documentWithCaptionMessage?.message) {
    return extractTargetMedia(message.documentWithCaptionMessage.message);
  }

  // 6. Template or interactive wrappers
  if (message.templateMessage?.hydratedTemplate) {
    return extractTargetMedia(message.templateMessage.hydratedTemplate);
  }
  if (message.interactiveMessage?.header) {
    return extractTargetMedia(message.interactiveMessage.header);
  }

  // 7. Edited message wrapper
  if (message.protocolMessage?.editedMessage) {
    return extractTargetMedia(message.protocolMessage.editedMessage);
  }

  // 8. Quoted message wrapper (replies to photos)
  if (message.extendedTextMessage?.contextInfo?.quotedMessage) {
    return extractTargetMedia(message.extendedTextMessage.contextInfo.quotedMessage);
  }

  return null;
};

/**
 * Safely collect chunks from an async stream with strict timeout and cleanup
 */
const readStreamWithTimeout = async (stream, timeoutMs = 12000) => {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let finished = false;

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        try { stream.destroy?.(); } catch (_) {}
        reject(new Error(`Stream read timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);

    stream.on('data', (chunk) => {
      chunks.push(chunk);
    });

    stream.on('end', () => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        resolve(Buffer.concat(chunks));
      }
    });

    stream.on('error', (err) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        reject(err);
      }
    });
  });
};

/**
 * Download media buffer with resilient fallback strategies and non-blocking timeouts
 */
const downloadMediaBuffer = async (sock, msg, target) => {
  let buffer = null;

  // Attempt 1: Direct stream with matching media type and strict timeout
  try {
    const mediaType = target.type === 'document' ? 'document' : 'image';
    const stream = await Promise.race([
      downloadContentFromMessage(target.media, mediaType),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Stream init timeout')), 8000))
    ]);
    buffer = await readStreamWithTimeout(stream, 12000);
  } catch (err1) {
    console.warn(`[WhatsApp] Direct stream (${target.type}) error:`, err1.message);
  }

  // Attempt 2: Alternative media type
  if (!buffer || buffer.length === 0) {
    try {
      const altType = target.type === 'document' ? 'image' : 'document';
      const stream = await Promise.race([
        downloadContentFromMessage(target.media, altType),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Stream init timeout')), 8000))
      ]);
      buffer = await readStreamWithTimeout(stream, 12000);
    } catch (_) {}
  }

  // Attempt 3: downloadMediaMessage with original msg (with 12s timeout)
  if (!buffer || buffer.length === 0) {
    try {
      buffer = await Promise.race([
        downloadMediaMessage(
          msg,
          'buffer',
          {},
          {
            logger: pino({ level: 'silent' }),
            reuploadRequest: sock.updateMediaMessage
          }
        ),
        new Promise((_, reject) => setTimeout(() => reject(new Error('downloadMediaMessage timeout')), 12000))
      ]);
    } catch (err3) {
      console.warn('[WhatsApp] downloadMediaMessage original msg failed:', err3.message);
    }
  }

  // Attempt 4: downloadMediaMessage with unwrapped synthetic message (with 12s timeout)
  if (!buffer || buffer.length === 0) {
    try {
      const syntheticMsg = {
        key: msg.key,
        message: {
          [target.type === 'image' ? 'imageMessage' : 'documentMessage']: target.media
        }
      };
      buffer = await Promise.race([
        downloadMediaMessage(
          syntheticMsg,
          'buffer',
          {},
          {
            logger: pino({ level: 'silent' }),
            reuploadRequest: sock.updateMediaMessage
          }
        ),
        new Promise((_, reject) => setTimeout(() => reject(new Error('downloadMediaMessage synthetic timeout')), 12000))
      ]);
    } catch (err4) {
      console.warn('[WhatsApp] downloadMediaMessage synthetic msg failed:', err4.message);
    }
  }

  return buffer;
};

/**
 * Process single incoming WhatsApp message and ingest ID photo
 */
const processIncomingMessage = async (sock, hostelId, msg, hostel) => {
  if (!msg) return;
  lastActivityAt.set(hostelId, Date.now());
  if (msg.message) {
    cacheIncomingProtoMsg(hostelId, msg);
  } else {
    // Log decryption/stub events (e.g., Bad MAC / Signal key desync) instead of failing silently
    if (msg.messageStubType) {
      console.warn(`[WhatsApp] Message stub ${msg.messageStubType} for Hostel ${hostelId} [MsgID: ${msg.key?.id || 'unknown'}]`);
    }
    return;
  }

  const target = extractTargetMedia(msg.message);
  if (!target) return;

  const rawSender = msg.key?.participant || msg.key?.remoteJid || '';
  if (rawSender === 'status@broadcast' || rawSender.includes('@broadcast')) return;

  const isFromSelf = !!msg.key?.fromMe;
  let senderPhone = '';

  if (isFromSelf) {
    senderPhone = hostel?.whatsappPhone || (sock.user?.id ? sock.user.id.split(':')[0].split('@')[0] : 'Reception');
  } else {
    const cleanJid = rawSender.split('@')[0].split(':')[0];
    senderPhone = cleanJid;
  }

  const senderName = isFromSelf ? 'Reception Phone' : (msg.pushName || 'Guest');
  const messageId = msg.key?.id;

  // Deduplicate against existing MongoDB entries
  if (messageId && typeof messageId === 'string') {
    const existing = await WhatsAppMedia.findOne({ messageId, hostel: hostelId }).select('_id').lean();
    if (existing) {
      return;
    }
  }

  console.log(`[WhatsApp] 📸 Processing incoming photo from ${senderPhone} (${senderName}, fromMe: ${isFromSelf}) [MsgID: ${messageId || 'unknown'}] for Hostel ${hostelId}`);

  try {
    let buffer = await downloadMediaBuffer(sock, msg, target);
    // Transient CDN / Signal re-upload retry once after 2.5s
    if (!buffer || buffer.length === 0) {
      await new Promise((r) => setTimeout(r, 2500));
      try { await sock.updateMediaMessage?.(msg); } catch (_) {}
      buffer = await downloadMediaBuffer(sock, msg, target);
    }

    if (buffer && buffer.length > 0) {
      const mimeType = target.media.mimetype || 'image/jpeg';
      const uploadedUrl = await saveMediaBuffer(buffer, mimeType);
      const tsSeconds = toUnixSeconds(msg.messageTimestamp);

      const record = await WhatsAppMedia.create({
        hostel: hostelId,
        senderPhone,
        senderName,
        imageUrl: uploadedUrl,
        messageId: messageId || undefined,
        messageTimestamp: new Date(tsSeconds * 1000),
        status: 'new'
      });

      await Hostel.findByIdAndUpdate(hostelId, {
        whatsappLastActive: new Date(),
        whatsappLastError: ''
      }).catch(() => {});

      // Keep rolling media buffer healthy asynchronously (1,000-photo rolling inbox per property)
      setImmediate(() => {
        maintainHostelMediaBuffer(hostelId, 1000).catch(() => {});
      });

      // Push instant real-time UI refresh to CheckIn WhatsApp Inbox
      emitHotelEvent({
        hostelId,
        type: 'whatsapp_media',
        notificationCreated: false,
        data: { mediaId: record._id.toString(), senderPhone, senderName }
      });

      console.log(`[WhatsApp] ✅ Successfully ingested and saved ID photo: ${uploadedUrl} [ID: ${record._id}]`);
    } else {
      const dlErrMsg = `WhatsApp photo (${senderName}) download nahi ho paaya (CDN/encryption timeout). Guest ko dubara send karne bolein ya Connect check karein.`;
      console.error(`[WhatsApp] ❌ Failed to extract media buffer for message ${messageId}`);
      await Hostel.findByIdAndUpdate(hostelId, { whatsappLastError: dlErrMsg }).catch(() => {});
      emitHotelEvent({
        hostelId,
        type: 'whatsapp_status',
        notificationCreated: false,
        data: { status: connectionStates.get(hostelId) || 'connected', lastError: dlErrMsg }
      });
    }
  } catch (dlErr) {
    console.error(`[WhatsApp] ❌ Error saving incoming media:`, dlErr);
  }
};

const hasSavedRegisteredSession = (hostelId) => {
  const credsPath = path.join(getAuthPath(hostelId), 'creds.json');
  try {
    if (!fs.existsSync(credsPath) || fs.statSync(credsPath).size <= 50) return false;
    const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
    return Boolean(creds?.registered || creds?.me?.id);
  } catch (_) {
    return false;
  }
};

const getWaWebVersion = async () => {
  const fallback = DEFAULT_CONNECTION_CONFIG?.version || [2, 3000, 1043857760];
  if (cachedWaVersion.fetchedAt && (Date.now() - cachedWaVersion.fetchedAt < WA_VERSION_CACHE_TTL_MS)) {
    return cachedWaVersion.version;
  }
  try {
    const waVersion = await Promise.race([
      fetchLatestWaWebVersion(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000))
    ]);
    if (waVersion?.version) {
      cachedWaVersion = { version: waVersion.version, fetchedAt: Date.now() };
      console.log(`[WhatsApp] Cached WhatsApp Web version: ${waVersion.version.join('.')}`);
      return waVersion.version;
    }
  } catch (_) {
    // Keep stable fallback version on timeout
  }
  cachedWaVersion = { version: fallback, fetchedAt: Date.now() };
  return fallback;
};

const scheduleReconnect = (hostelId, delayMs, { is515 = false } = {}) => {
  clearReconnectTimer(hostelId);
  const timer = setTimeout(async () => {
    reconnectTimers.delete(hostelId);
    if (explicitlyDisconnected.has(hostelId)) return;
    if (connectingPromises.has(hostelId)) return;

    const existingSock = sessions.get(hostelId);
    if (existingSock && (isSocketAlive(existingSock) || isSocketHandshaking(existingSock))) {
      return;
    }

    if (!is515 && !hasSavedRegisteredSession(hostelId)) {
      return;
    }

    try {
      connectionLocks.delete(hostelId);
      await startHostelWhatsApp(hostelId, { isReconnect: true });
    } catch (err) {
      console.warn(`[WhatsApp] Reconnect attempt failed for Hostel ${hostelId}:`, err.message);
    } finally {
      if (is515 && connectionStates.get(hostelId) === 'restarting_515' && !reconnectTimers.has(hostelId)) {
        connectionStates.delete(hostelId);
      }
    }
  }, delayMs);
  reconnectTimers.set(hostelId, timer);
};

/**
 * Initialize or get WhatsApp session for a specific hostel
 */
const startHostelWhatsApp = async (hostelId, options = {}) => {
  if (!hostelId || !mongoose.Types.ObjectId.isValid(hostelId)) {
    throw new Error('Valid Hostel ID is required');
  }

  const isPairingRequest = Boolean(options.isPairingRequest);
  const isReconnect = Boolean(options.isReconnect);
  const forceReset = Boolean(options.forceReset);

  if (forceReset) {
    console.log(`[WhatsApp] Force reset requested for Hostel ${hostelId}. Clearing previous locks and sockets...`);
    clearReconnectTimer(hostelId);
    connectingPromises.delete(hostelId);
    connectionLocks.delete(hostelId);
    connectionStates.delete(hostelId);
    reconnectAttempts.delete(hostelId);
    replacedHistory.delete(hostelId);
    qrCodes.delete(hostelId);
    pairingStates.delete(hostelId);
    const oldSock = sessions.get(hostelId);
    if (oldSock && !isSocketAlive(oldSock)) {
      detachAndCloseSocket(oldSock);
      sessions.delete(hostelId);
    }
  }

  // Deduplicate concurrent connection requests
  if (connectingPromises.has(hostelId)) {
    console.log(`[WhatsApp] Awaiting in-flight connection for Hostel ${hostelId}...`);
    return connectingPromises.get(hostelId);
  }

  // Connection lock: prevent multiple concurrent socket creations for same hotel
  const existingLock = connectionLocks.get(hostelId);
  if (!forceReset && existingLock && (Date.now() - existingLock.startedAt < 25000)) {
    console.log(`[WhatsApp] Socket connection lock active for Hostel ${hostelId}, reusing in-flight handshake...`);
    const s = sessions.get(hostelId);
    return {
      status: s?.user && isSocketAlive(s) ? 'connected' : 'connecting',
      phone: s?.user ? s.user.id.split(':')[0].split('@')[0] : '',
      qr: qrCodes.get(hostelId) || null,
      pairing: !!pairingStates.get(hostelId)
    };
  }
  connectionLocks.set(hostelId, { inFlight: true, startedAt: Date.now() });

  explicitlyDisconnected.delete(hostelId);
  if (!isReconnect) {
    // Manual connect/pair resets 440/backoff counters
    clearReconnectTimer(hostelId);
    reconnectAttempts.delete(hostelId);
    replacedHistory.delete(hostelId);
  }

  let connectPromise;
  connectPromise = (async () => {
    try {
      // Ensure WhatsApp Sync is enabled by Super Admin for this property
      const hostel = await Hostel.findById(hostelId);
      if (!hostel) throw new Error('Hostel not found');
      if (!hostel.whatsappSyncEnabled) {
        throw new Error('WhatsApp Sync module is disabled for this property. Please contact Super Admin to activate it.');
      }

      // If already connected or actively handshaking, reuse existing socket instead of spawning duplicate
      if (sessions.has(hostelId)) {
        const existingSock = sessions.get(hostelId);
        if (existingSock?.user && isSocketAlive(existingSock)) {
          return {
            status: 'connected',
            phone: hostel.whatsappPhone || existingSock.user.id.split(':')[0].split('@')[0],
            qr: null,
            pairing: false
          };
        }
        if (isSocketHandshaking(existingSock) || qrCodes.has(hostelId) || pairingStates.get(hostelId)) {
          return {
            status: 'connecting',
            phone: hostel.whatsappPhone || '',
            qr: qrCodes.get(hostelId) || null,
            pairing: !!pairingStates.get(hostelId)
          };
        }
        // Detach and clean dead socket BEFORE creating replacement socket
        detachAndCloseSocket(existingSock);
        if (sessions.get(hostelId) === existingSock) {
          sessions.delete(hostelId);
        }
      }

      const authPath = getAuthPath(hostelId);

      // Guard against corrupted or 0-byte creds.json with multi-attempt verification
      const credsPath = path.join(authPath, 'creds.json');
      if (fs.existsSync(credsPath)) {
        let validCreds = false;
        for (let readAttempt = 0; readAttempt < 3; readAttempt++) {
          try {
            const stats = fs.statSync(credsPath);
            if (stats.size > 20) {
              const raw = fs.readFileSync(credsPath, 'utf8');
              JSON.parse(raw);
              validCreds = true;
              break;
            }
          } catch (_) {
            await new Promise((r) => setTimeout(r, 250));
          }
        }
        if (!validCreds) {
          console.warn(`[WhatsApp] Corrupted creds.json verified for Hostel ${hostelId}. Purging session directory...`);
          try { fs.rmSync(authPath, { recursive: true, force: true }); } catch (_) {}
        }
      }

      const { state, saveCreds } = await useMultiFileAuthState(authPath);
      const version = await getWaWebVersion();
      const logger = pino({ level: 'warn' });

      console.log(`[WhatsApp] Initializing Baileys socket for Hostel ${hostelId} (v${version.join('.')})...`);

      const sock = makeWASocket({
        version,
        logger,
        auth: {
          creds: state.creds,
          keys: makeCacheableSignalKeyStore(state.keys, logger)
        },
        printQRInTerminal: false,
        browser: Browsers.macOS('Chrome'), // Standard WhatsApp Web companion fingerprint
        syncFullHistory: false,
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false,
        connectTimeoutMs: 60000,
        defaultQueryTimeoutMs: 60000,
        keepAliveIntervalMs: 25000,
        emitOwnEvents: true,
        fireInitQueries: true,
        retryRequestDelayMs: 500,
        maxMsgRetryCount: 5,
        getMessage: async (key) => lookupCachedProtoMsg(hostelId, key)
      });

      sock._createdAt = Date.now();
      lastActivityAt.set(hostelId, Date.now());
      pingFailCounts.delete(hostelId);
      sessions.set(hostelId, sock);
      connectionStates.set(hostelId, 'connecting');

      const isCurrentSocket = () => sessions.get(hostelId) === sock;
      let credsSaveChain = Promise.resolve();

      sock.ev.on('creds.update', async (update) => {
        // Serialize saveCreds calls so concurrent updates never write torn JSON
        credsSaveChain = credsSaveChain.then(() => saveCreds()).catch(() => {});
        await credsSaveChain;
        if (!isCurrentSocket()) return;

        // Only mark pairing progress when user identity (update.me) is actually received from phone
        if (update?.me) {
          const phone = update.me.id?.split(':')[0]?.split('@')[0] || '';
          const isAlreadyConnected = !!(sock.user || isSocketAlive(sock));
          if (!isAlreadyConnected) {
            console.log(`[WhatsApp] 📲 Handshake credentials received for Hostel ${hostelId} (+${phone}), pairing in progress...`);
            pairingStates.set(hostelId, true);
            qrCodes.delete(hostelId);
            await Hostel.findByIdAndUpdate(hostelId, {
              whatsappStatus: 'connecting',
              whatsappPhone: phone
            }).catch(() => {});
          } else {
            await Hostel.findByIdAndUpdate(hostelId, {
              whatsappPhone: phone,
              whatsappStatus: 'connected'
            }).catch(() => {});
          }
        }
      });

      sock.ev.on('connection.update', async (update) => {
        if (!isCurrentSocket()) return;
        const { connection, lastDisconnect, qr, isNewLogin } = update;

        if (isNewLogin) {
          console.log(`[WhatsApp] 📲 QR Scanned / New Login detected for Hostel ${hostelId}`);
          qrCodes.delete(hostelId);
          pairingStates.set(hostelId, true);
          await Hostel.findByIdAndUpdate(hostelId, { whatsappStatus: 'connecting' }).catch(() => {});
        }

        if (qr && !isPairingRequest) {
          try {
            const qrDataUrl = await QRCode.toDataURL(qr, { margin: 2, scale: 7 });
            if (!isCurrentSocket()) return;
            qrCodes.set(hostelId, qrDataUrl);
            pairingStates.delete(hostelId);
            await Hostel.findByIdAndUpdate(hostelId, { whatsappStatus: 'connecting' }).catch(() => {});
            console.log(`[WhatsApp] New QR generated for Hostel ${hostelId}`);
          } catch (qrErr) {
            console.error('Failed to generate QR data URL:', qrErr);
          }
        }

        if (connection === 'open') {
          const rawUser = sock.user?.id || '';
          const phone = rawUser.split(':')[0].split('@')[0];
          clearReconnectTimer(hostelId);
          reconnectAttempts.delete(hostelId);
          replacedHistory.delete(hostelId);
          pingFailCounts.delete(hostelId);
          issueAlertCooldown.delete(hostelId);
          lastActivityAt.set(hostelId, Date.now());
          qrCodes.delete(hostelId);
          pairingStates.delete(hostelId);
          connectionStates.set(hostelId, 'connected');
          connectionLocks.delete(hostelId);

          await Hostel.findByIdAndUpdate(hostelId, {
            whatsappStatus: 'connected',
            whatsappPhone: phone,
            whatsappLastActive: new Date(),
            whatsappLastError: ''
          }).catch(() => {});

          emitHotelEvent({
            hostelId,
            type: 'whatsapp_status',
            notificationCreated: false,
            data: { status: 'connected', phone, lastError: '' }
          });

          console.log(`[WhatsApp] ✅ Hostel ${hostelId} successfully connected as +${phone}`);
        }

        if (connection === 'close') {
          const statusCode = lastDisconnect?.error?.output?.statusCode;
          const isLoggedOut =
            statusCode === DisconnectReason.loggedOut ||
            statusCode === DisconnectReason.forbidden ||
            statusCode === DisconnectReason.multideviceMismatch;
          const isRestart = statusCode === DisconnectReason.restartRequired; // 515
          const isReplaced = statusCode === DisconnectReason.connectionReplaced; // 440

          console.log(`[WhatsApp] Hostel ${hostelId} connection closed. Code: ${statusCode}, Restart: ${isRestart}, LoggedOut: ${isLoggedOut}`);

          // Only remove THIS socket if it is still the active entry (never delete a newer replacement socket!)
          if (sessions.get(hostelId) === sock) {
            sessions.delete(hostelId);
          }
          connectionLocks.delete(hostelId);

          // If explicitly disconnected by user, do not attempt to reconnect or restart!
          if (explicitlyDisconnected.has(hostelId)) {
            console.log(`[WhatsApp] Hostel ${hostelId} was explicitly disconnected. Skipping reconnect.`);
            clearReconnectTimer(hostelId);
            qrCodes.delete(hostelId);
            pairingStates.delete(hostelId);
            connectionStates.set(hostelId, 'disconnected');
            return;
          }

          if (isRestart) {
            // Normal WhatsApp protocol pairing restart right after phone scans QR or pair-success
            console.log(`[WhatsApp] 🔄 Post-pairing restart (515) for Hostel ${hostelId}. Reconnecting safely in 1.2s...`);
            qrCodes.delete(hostelId);
            pairingStates.set(hostelId, true);
            connectionStates.set(hostelId, 'restarting_515');
            // Wait for any pending creds save before spinning up the next socket
            await credsSaveChain.catch(() => {});
            try {
              sock.ev.removeAllListeners('connection.update');
              sock.ev.removeAllListeners('messages.upsert');
              sock.ev.removeAllListeners('messaging-history.set');
              sock.end();
            } catch (_) {}
            await Hostel.findByIdAndUpdate(hostelId, { whatsappStatus: 'connecting' }).catch(() => {});
            scheduleReconnect(hostelId, 1200, { is515: true });
            return;
          }

          if (isLoggedOut) {
            const logoutReason = `WhatsApp phone se logout / unlink ho gaya hai (Code ${statusCode}). Kripya Check-In -> Connect se dubara QR scan ya Pairing Code link karein.`;
            console.log(`[WhatsApp] 🚨 Hostel ${hostelId} was logged out/unlinked from companion device (code: ${statusCode}).`);
            clearReconnectTimer(hostelId);
            reconnectAttempts.delete(hostelId);
            replacedHistory.delete(hostelId);
            pingFailCounts.delete(hostelId);
            qrCodes.delete(hostelId);
            pairingStates.delete(hostelId);
            connectionStates.set(hostelId, 'disconnected');
            try {
              fs.rmSync(authPath, { recursive: true, force: true });
            } catch (_) {}

            await Hostel.findByIdAndUpdate(hostelId, {
              whatsappStatus: 'disconnected',
              whatsappPhone: '',
              whatsappLastError: logoutReason
            }).catch(() => {});

            await notifyHostelWhatsAppIssue(
              hostelId,
              '🚨 WhatsApp Disconnected / Logged Out',
              logoutReason,
              { push: true, cooldownMs: 0 }
            );
            return;
          }

          if (isReplaced) {
            qrCodes.delete(hostelId);
            pairingStates.delete(hostelId);
            const now = Date.now();
            const prev = replacedHistory.get(hostelId);
            const recentCount = prev && (now - prev.firstAt < 45000) ? prev.count + 1 : 1;
            replacedHistory.set(hostelId, {
              count: recentCount,
              firstAt: recentCount === 1 ? now : prev.firstAt
            });

            if (recentCount >= 2) {
              const hasCredsStill = hasSavedRegisteredSession(hostelId);
              const errMsg = hasCredsStill
                ? 'WhatsApp par kisi doosri jagah se session conflict (440) hua — 60s me auto-reconnect ho raha hai.'
                : 'WhatsApp session conflict (440) — kripya Check-In se dubara Connect karein.';
              console.warn(`[WhatsApp] ⚠️ Hostel ${hostelId} received repeated 440 Connection Replaced (${recentCount}x). Cooling down 60s before recovery...`);
              connectionStates.set(hostelId, hasCredsStill ? 'connecting' : 'disconnected');
              await Hostel.findByIdAndUpdate(hostelId, {
                whatsappStatus: hasCredsStill ? 'connecting' : 'disconnected',
                whatsappLastError: errMsg
              }).catch(() => {});
              await notifyHostelWhatsAppIssue(hostelId, '⚠️ WhatsApp Session Conflict (Auto-Recovering)', errMsg, { push: false });
              if (hasCredsStill) {
                scheduleReconnect(hostelId, 60000);
              }
              return;
            }

            console.log(`[WhatsApp] Hostel ${hostelId} connection replaced (440). Retrying once cleanly in 5s...`);
            connectionStates.set(hostelId, 'connecting');
            await Hostel.findByIdAndUpdate(hostelId, {
              whatsappStatus: 'connecting',
              whatsappLastError: 'WhatsApp reconnect ho raha hai (5s)...'
            }).catch(() => {});
            scheduleReconnect(hostelId, 5000);
            return;
          }

          // Transient network/timeout drop: exponential backoff ONLY if session is genuinely registered
          qrCodes.delete(hostelId);
          if (hasSavedRegisteredSession(hostelId)) {
            const nextAttempt = (reconnectAttempts.get(hostelId) || 0) + 1;
            reconnectAttempts.set(hostelId, nextAttempt);
            const delayMs = Math.min(2500 * Math.pow(2, nextAttempt - 1), 30000);
            console.log(`[WhatsApp] Hostel ${hostelId} socket closed (code: ${statusCode}). Auto-reconnecting attempt #${nextAttempt} in ${delayMs}ms...`);
            connectionStates.set(hostelId, 'connecting');
            await Hostel.findByIdAndUpdate(hostelId, { whatsappStatus: 'connecting' }).catch(() => {});
            scheduleReconnect(hostelId, delayMs);
          } else {
            // Unlinked QR session timed out cleanly before user scanned
            pairingStates.delete(hostelId);
            connectionStates.set(hostelId, 'disconnected');
            await Hostel.findByIdAndUpdate(hostelId, { whatsappStatus: 'disconnected' }).catch(() => {});
          }
        }
      });

      // Listen for incoming messages and capture guest photos concurrently
      sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (!isCurrentSocket() || !messages || messages.length === 0) return;
        console.log(`[WhatsApp] 📥 messages.upsert received ${messages.length} message(s), type: ${type}`);
        await Promise.allSettled(
          messages.map(msg =>
            processIncomingMessage(sock, hostelId, msg, hostel).catch(err => {
              console.warn(`[WhatsApp] Error in message ingestion:`, err.message);
            })
          )
        );
      });

      // Listen for recent message history sync on socket reconnection (only recent 6 hours, max 25 items)
      sock.ev.on('messaging-history.set', async ({ messages }) => {
        if (!isCurrentSocket() || !messages || messages.length === 0) return;
        lastActivityAt.set(hostelId, Date.now());
        console.log(`[WhatsApp] 📜 messaging-history.set received ${messages.length} message(s)`);
        const sixHoursAgo = Math.floor(Date.now() / 1000) - (6 * 60 * 60);
        const recentMediaMsgs = (messages || [])
          .filter((m) => toUnixSeconds(m.messageTimestamp) >= sixHoursAgo)
          .slice(-60);
        for (const msg of recentMediaMsgs) {
          await processIncomingMessage(sock, hostelId, msg, hostel).catch(() => {});
        }
      });

      // If QR code is not cached yet, wait up to 8 seconds ONLY IF NOT pairing-code request
      if (!isPairingRequest && !qrCodes.has(hostelId) && !sock.user) {
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            sock.ev.off('connection.update', checkUpdate);
            resolve();
          }, 8000);

          function checkUpdate(up) {
            if (up.qr || up.connection === 'open') {
              clearTimeout(timer);
              sock.ev.off('connection.update', checkUpdate);
              resolve();
            }
          }

          sock.ev.on('connection.update', checkUpdate);
        });
      }

      const isAuth = !!(sock.user && isSocketAlive(sock));
      return {
        status: isAuth ? 'connected' : (qrCodes.has(hostelId) || pairingStates.get(hostelId) || isSocketHandshaking(sock) || reconnectTimers.has(hostelId) ? 'connecting' : 'disconnected'),
        qr: isAuth ? null : (qrCodes.get(hostelId) || null),
        pairing: !!pairingStates.get(hostelId),
        phone: isAuth ? (sock.user.id.split(':')[0].split('@')[0] || hostel.whatsappPhone || '') : ''
      };
    } finally {
      if (connectingPromises.get(hostelId) === connectPromise) {
        connectingPromises.delete(hostelId);
      }
      connectionLocks.delete(hostelId);
    }
  })();

  connectingPromises.set(hostelId, connectPromise);
  return connectPromise;
};

/**
 * Get current session state and QR code
 */
const getHostelWhatsAppStatus = async (hostelId) => {
  if (!hostelId || !mongoose.Types.ObjectId.isValid(hostelId)) {
    return { status: 'disconnected', whatsappSyncEnabled: false, aiOcrEnabled: false, pairing: false };
  }

  const hostel = await Hostel.findById(hostelId);
  if (!hostel) return { status: 'disconnected', whatsappSyncEnabled: false, aiOcrEnabled: false, pairing: false };

  let activeSock = sessions.get(hostelId);
  const hasCreds = hasSavedRegisteredSession(hostelId);
  const isPairing = !!pairingStates.get(hostelId);
  const isConnectingState = Boolean(
    connectionStates.get(hostelId) === 'restarting_515' ||
    connectingPromises.has(hostelId) ||
    reconnectTimers.has(hostelId) ||
    isPairing ||
    qrCodes.has(hostelId) ||
    isSocketHandshaking(activeSock)
  );

  // If user explicitly disconnected or sync is disabled (or DB is disconnected with no active/saved session):
  if (
    explicitlyDisconnected.has(hostelId) ||
    !hostel.whatsappSyncEnabled ||
    (hostel.whatsappStatus === 'disconnected' && !activeSock && !isConnectingState && !hasCreds)
  ) {
    return {
      whatsappSyncEnabled: !!hostel.whatsappSyncEnabled,
      aiOcrEnabled: !!hostel.aiOcrEnabled,
      digitalAadhaarEnabled: !!hostel.digitalAadhaarEnabled,
      hostelName: hostel.name,
      hostelAddress: hostel.address,
      hostelContact: hostel.contactNumber,
      hostelEmail: hostel.email,
      status: 'disconnected',
      pairing: false,
      phone: '',
      qr: null,
      lastError: hostel.whatsappLastError || '',
      lastActiveAt: hostel.whatsappLastActive || null
    };
  }

  // Fast-path: if live socket is already open & authenticated, return connected immediately
  if (activeSock?.user && isSocketAlive(activeSock) && !explicitlyDisconnected.has(hostelId) && hostel.whatsappSyncEnabled) {
    return {
      whatsappSyncEnabled: !!hostel.whatsappSyncEnabled,
      aiOcrEnabled: !!hostel.aiOcrEnabled,
      digitalAadhaarEnabled: !!hostel.digitalAadhaarEnabled,
      hostelName: hostel.name,
      hostelAddress: hostel.address,
      hostelContact: hostel.contactNumber,
      hostelEmail: hostel.email,
      status: 'connected',
      pairing: false,
      phone: activeSock.user.id.split(':')[0].split('@')[0] || hostel.whatsappPhone || '',
      qr: null,
      lastError: hostel.whatsappLastError || '',
      lastActiveAt: hostel.whatsappLastActive || (lastActivityAt.get(hostelId) ? new Date(lastActivityAt.get(hostelId)) : null)
    };
  }

  // If currently in post-515 restart, scheduled reconnect, or pairing handshake, return connecting without spawning duplicate socket
  if (connectionStates.get(hostelId) === 'restarting_515' || reconnectTimers.has(hostelId) || isPairing) {
    return {
      whatsappSyncEnabled: !!hostel.whatsappSyncEnabled,
      aiOcrEnabled: !!hostel.aiOcrEnabled,
      digitalAadhaarEnabled: !!hostel.digitalAadhaarEnabled,
      hostelName: hostel.name,
      hostelAddress: hostel.address,
      hostelContact: hostel.contactNumber,
      hostelEmail: hostel.email,
      status: 'connecting',
      pairing: Boolean(isPairing || connectionStates.get(hostelId) === 'restarting_515'),
      phone: hostel.whatsappPhone || '',
      qr: null,
      lastError: hostel.whatsappLastError || '',
      lastActiveAt: hostel.whatsappLastActive || null
    };
  }

  // Auto-resume socket ONLY when genuinely no socket, registered creds exist, DB didn't mark disconnected, and no in-flight work
  if (
    !activeSock &&
    hasCreds &&
    hostel.whatsappSyncEnabled &&
    hostel.whatsappStatus !== 'disconnected' &&
    !explicitlyDisconnected.has(hostelId) &&
    !connectionLocks.has(hostelId) &&
    !connectingPromises.has(hostelId) &&
    !reconnectTimers.has(hostelId)
  ) {
    console.log(`[WhatsApp] Auto-resuming saved WhatsApp session for Hostel ${hostelId}...`);
    startHostelWhatsApp(hostelId, { isReconnect: true }).catch((err) => {
      console.warn(`[WhatsApp] Auto-resume warning for Hostel ${hostelId}:`, err.message);
    });
    activeSock = sessions.get(hostelId);
  }

  // ACCURATE LIVE CHECK: Socket must exist, user identity must exist, and WebSocket must be OPEN
  const isConnected = isSocketAlive(activeSock);

  // Only recycle a genuinely dead/closed socket (NEVER during handshaking, QR display, pairing, or active reconnect)
  const wsIsActuallyDead = activeSock && !isConnected && !isSocketHandshaking(activeSock) &&
    !qrCodes.has(hostelId) && !pairingStates.get(hostelId) &&
    !connectingPromises.has(hostelId) && !reconnectTimers.has(hostelId) &&
    connectionStates.get(hostelId) !== 'restarting_515';

  if (wsIsActuallyDead) {
    console.warn(`[WhatsApp] Dead/Zombie socket detected for Hostel ${hostelId}. Scheduling clean reconnect...`);
    detachAndCloseSocket(activeSock);
    if (sessions.get(hostelId) === activeSock) {
      sessions.delete(hostelId);
    }
    if (hasCreds && hostel.whatsappStatus !== 'disconnected' && !explicitlyDisconnected.has(hostelId)) {
      scheduleReconnect(hostelId, 1500);
    }
  }

  const stillConnecting = Boolean(
    isPairing ||
    isSocketHandshaking(sessions.get(hostelId)) ||
    qrCodes.has(hostelId) ||
    connectingPromises.has(hostelId) ||
    reconnectTimers.has(hostelId) ||
    connectionStates.get(hostelId) === 'restarting_515'
  );

  let status = 'disconnected';
  if (isConnected) {
    status = 'connected';
  } else if (stillConnecting) {
    status = 'connecting';
  }

  // Keep DB synced to 'connecting' during transient recovery, never poison to 'disconnected' mid-reconnect
  if (!isConnected && hostel.whatsappStatus === 'connected' && status === 'connecting') {
    await Hostel.findByIdAndUpdate(hostelId, {
      whatsappStatus: 'connecting'
    }).catch(() => {});
  }

  return {
    whatsappSyncEnabled: !!hostel.whatsappSyncEnabled,
    aiOcrEnabled: !!hostel.aiOcrEnabled,
    digitalAadhaarEnabled: !!hostel.digitalAadhaarEnabled,
    hostelName: hostel.name,
    hostelAddress: hostel.address,
    hostelContact: hostel.contactNumber,
    hostelEmail: hostel.email,
    status,
    pairing: isPairing,
    phone: isConnected ? (activeSock?.user?.id ? activeSock.user.id.split(':')[0].split('@')[0] : (hostel.whatsappPhone || '')) : '',
    qr: isConnected ? null : (qrCodes.get(hostelId) || null),
    lastError: hostel.whatsappLastError || '',
    lastActiveAt: hostel.whatsappLastActive || null
  };
};

/**
 * Disconnect and remove WhatsApp session
 */
const disconnectHostelWhatsApp = async (hostelId) => {
  if (!hostelId || !mongoose.Types.ObjectId.isValid(hostelId)) {
    return { status: 'disconnected' };
  }

  // 1. Mark explicitly disconnected and cancel all timers so no background reconnection occurs
  explicitlyDisconnected.add(hostelId);
  clearReconnectTimer(hostelId);
  reconnectAttempts.delete(hostelId);
  replacedHistory.delete(hostelId);
  connectingPromises.delete(hostelId);
  connectionLocks.delete(hostelId);
  connectionStates.set(hostelId, 'disconnected');
  pairingStates.delete(hostelId);
  qrCodes.delete(hostelId);

  // 2. Terminate socket and strip event listeners so saveCreds or reconnect handlers never run
  const sock = sessions.get(hostelId);
  if (sock) {
    try {
      sock.ev.removeAllListeners('connection.update');
      sock.ev.removeAllListeners('creds.update');
      sock.ev.removeAllListeners('messages.upsert');
      sock.ev.removeAllListeners('messaging-history.set');
    } catch (_) {}

    try {
      // Race logout with 2s timeout so unresponsive WhatsApp Web doesn't hang request
      await Promise.race([
        sock.logout(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Logout timeout')), 2000))
      ]);
    } catch (_) {}

    try {
      sock.end();
    } catch (_) {}

    if (sessions.get(hostelId) === sock) {
      sessions.delete(hostelId);
    }
  }
  qrCodes.delete(hostelId);

  // 3. Delete session directory on disk with retry
  const authPath = getAuthPath(hostelId);
  for (let i = 0; i < 3; i++) {
    try {
      if (fs.existsSync(authPath)) {
        fs.rmSync(authPath, { recursive: true, force: true });
      }
      break;
    } catch (_) {
      await new Promise(r => setTimeout(r, 150));
    }
  }

  // 4. Update MongoDB to disconnected
  await Hostel.findByIdAndUpdate(hostelId, {
    whatsappStatus: 'disconnected',
    whatsappPhone: '',
    whatsappLastActive: null,
    whatsappLastError: ''
  });

  // 5. Clean up unused/unattached incoming photos so disconnected WhatsApp leaves no ghost media
  try {
    const { cleanupUnusedMedia } = require('./mediaCleanupService');
    await cleanupUnusedMedia({ olderThanHours: 0, forceAllUnused: true, hostelId }).catch(() => {});
  } catch (_) {}

  console.log(`[WhatsApp] 🔌 Hostel ${hostelId} completely disconnected and session wiped.`);
  return { success: true, status: 'disconnected' };
};

/**
 * Request an 8-character pairing code for phone number link
 */
const requestHostelPairingCode = async (hostelId, phoneNumber) => {
  if (!phoneNumber) throw new Error('Phone number is required');
  explicitlyDisconnected.delete(hostelId);
  clearReconnectTimer(hostelId);
  const hCheck = await Hostel.findById(hostelId);
  if (!hCheck || !hCheck.whatsappSyncEnabled) {
    throw new Error('WhatsApp Sync module is disabled for this property. Please contact Super Admin to activate it.');
  }
  let cleanPhone = phoneNumber.replace(/\D/g, '');
  if (cleanPhone.startsWith('0') && cleanPhone.length === 11) {
    cleanPhone = cleanPhone.slice(1);
  }
  if (cleanPhone.length === 10) {
    cleanPhone = '91' + cleanPhone;
  }

  // If already connected, return immediately
  let existingSock = sessions.get(hostelId);
  if (existingSock?.user && isSocketAlive(existingSock)) {
    const phone = existingSock.user.id.split(':')[0].split('@')[0];
    return { alreadyConnected: true, phone };
  }

  // Clear QR and mark pairing in progress
  qrCodes.delete(hostelId);
  pairingStates.set(hostelId, true);

  const hasRegisteredCreds = hasSavedRegisteredSession(hostelId);

  // Reset unauthenticated/unregistered socket cleanly for fresh pairing code request
  if (existingSock && !existingSock.user && !hasRegisteredCreds) {
    console.log(`[WhatsApp] Resetting unauthenticated socket for fresh pairing on Hostel ${hostelId}`);
    detachAndCloseSocket(existingSock);
    if (sessions.get(hostelId) === existingSock) {
      sessions.delete(hostelId);
    }
  }

  try {
    // Start or resume socket in pairing mode (skips waiting for QR)
    await startHostelWhatsApp(hostelId, { isPairingRequest: true });
    const sock = sessions.get(hostelId);
    if (!sock) throw new Error('WhatsApp service could not be initialized');

    if (sock.user) {
      pairingStates.delete(hostelId);
      const phone = sock.user.id.split(':')[0].split('@')[0];
      return { alreadyConnected: true, phone };
    }

    // Wait for WebSocket connection to open (max 8s)
    for (let i = 0; i < 40; i++) {
      if (sock.ws?.isOpen || sock.ws?.socket?.readyState === 1 || sock.ws?.readyState === 1) break;
      await new Promise((r) => setTimeout(r, 200));
    }

    let rawCode = null;
    let lastErr = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        rawCode = await sock.requestPairingCode(cleanPhone);
        if (rawCode) break;
      } catch (err) {
        lastErr = err;
        console.warn(`[WhatsApp] Pairing code attempt ${attempt} warning for ${cleanPhone}:`, err.message);
        if (attempt < 2) await new Promise((r) => setTimeout(r, 600));
      }
    }

    if (!rawCode) {
      console.error(`[WhatsApp] Failed to request pairing code for ${cleanPhone}:`, lastErr);
      throw new Error('Could not generate pairing code. Please verify phone number (e.g. 9876543210) and try again.');
    }

    const formattedCode = rawCode ? (rawCode.slice(0, 4) + '-' + rawCode.slice(4)) : rawCode;
    console.log(`[WhatsApp] 🔑 Pairing code generated for Hostel ${hostelId} (${cleanPhone}): ${formattedCode}`);
    return { success: true, pairingCode: formattedCode, rawCode, phone: cleanPhone };
  } catch (err) {
    pairingStates.delete(hostelId);
    throw err;
  }
};

/**
 * Active Background Health Watchdog:
 * Runs periodically to verify Baileys WebSocket sockets are genuinely alive.
 * Never interrupts active QR, pairing, or 515 restart handshakes.
 */
let watchdogHandle = null;

const checkSocketHealthAndHeartbeat = async (hostelId) => {
  if (explicitlyDisconnected.has(hostelId)) return;
  if (
    connectingPromises.has(hostelId) ||
    reconnectTimers.has(hostelId) ||
    connectionLocks.has(hostelId) ||
    connectionStates.get(hostelId) === 'restarting_515' ||
    qrCodes.has(hostelId) ||
    pairingStates.get(hostelId)
  ) {
    return;
  }

  const hostel = await Hostel.findById(hostelId).select('whatsappSyncEnabled whatsappStatus').lean();
  if (!hostel || !hostel.whatsappSyncEnabled) return;

  const hasCreds = hasSavedRegisteredSession(hostelId);
  const sock = sessions.get(hostelId);

  // If registered credentials exist and session isn't marked disconnected, auto-resume if socket missing
  if (!sock) {
    if (hasCreds && hostel.whatsappStatus !== 'disconnected') {
      console.log(`[WhatsApp Watchdog] 🔄 Auto-reconnecting saved session for Hostel ${hostelId}...`);
      startHostelWhatsApp(hostelId, { isReconnect: true }).catch((err) => {
        console.warn(`[WhatsApp Watchdog] Auto-resume warning for Hostel ${hostelId}:`, err.message);
      });
    }
    return;
  }

  // Active XMPP IQ ping verification catches silent "half-dead" TCP/WS zombie sockets after 1-2 days idle
  if (isSocketAlive(sock)) {
    try {
      await Promise.race([
        sock.query({ tag: 'iq', attrs: { to: '@s.whatsapp.net', type: 'get', xmlns: 'w:p' } }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('XMPP ping timeout')), 6500))
      ]);
      pingFailCounts.delete(hostelId);
      lastActivityAt.set(hostelId, Date.now());
      return;
    } catch (pingErr) {
      const fails = (pingFailCounts.get(hostelId) || 0) + 1;
      pingFailCounts.set(hostelId, fails);
      if (fails < 2) {
        console.warn(`[WhatsApp Watchdog] ⚠️ Hostel ${hostelId} missed XMPP heartbeat (${fails}/2): ${pingErr.message}`);
        return;
      }
      console.warn(`[WhatsApp Watchdog] 🚨 Hostel ${hostelId} silent zombie socket detected (2 failed pings). Recycling now...`);
    }
  } else if (isSocketHandshaking(sock)) {
    return;
  }

  // Dead/zombie socket: detach safely and schedule reconnect if session is still registered
  pingFailCounts.delete(hostelId);
  console.warn(`[WhatsApp Watchdog] ⚠️ Dead/stale socket found for Hostel ${hostelId}. Recycling connection...`);
  detachAndCloseSocket(sock);
  if (sessions.get(hostelId) === sock) {
    sessions.delete(hostelId);
  }
  if (hasCreds && hostel.whatsappStatus !== 'disconnected') {
    scheduleReconnect(hostelId, 2000);
  }
};

const startWhatsAppWatchdog = () => {
  if (watchdogHandle) return;
  watchdogHandle = setInterval(async () => {
    try {
      const activeHostels = await Hostel.find({ whatsappSyncEnabled: true }).select('_id').lean();
      for (const h of activeHostels) {
        await checkSocketHealthAndHeartbeat(h._id.toString()).catch(() => {});
      }
    } catch (_) {}
  }, 30000);
};

/**
 * Auto-resume all active WhatsApp sessions on server startup
 */
const initAllSavedWhatsAppSessions = async () => {
  try {
    const activeHostels = await Hostel.find({
      whatsappSyncEnabled: true,
      whatsappStatus: { $ne: 'disconnected' }
    }).select('_id name').lean();

    for (const h of activeHostels) {
      if (hasSavedRegisteredSession(h._id.toString())) {
        console.log(`[WhatsApp] 🔌 Boot auto-resuming WhatsApp session for ${h.name} (${h._id})...`);
        startHostelWhatsApp(h._id.toString(), { isReconnect: true }).catch((err) => {
          console.warn(`[WhatsApp] Failed to boot-resume session for ${h.name}:`, err.message);
        });
      }
    }

    // Launch active health watchdog
    startWhatsAppWatchdog();
  } catch (err) {
    console.error('[WhatsApp] Error in initAllSavedWhatsAppSessions:', err);
  }
};

const getLiveWhatsAppSocket = (hostelId) => {
  if (!hostelId) return null;
  const key = String(hostelId);
  if (explicitlyDisconnected.has(key)) return null;
  const sock = sessions.get(key);
  return isSocketAlive(sock) ? sock : null;
};

module.exports = {
  startHostelWhatsApp,
  getHostelWhatsAppStatus,
  disconnectHostelWhatsApp,
  requestHostelPairingCode,
  initAllSavedWhatsAppSessions,
  isSocketAlive,
  getLiveWhatsAppSocket
};

