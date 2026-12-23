process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const express = require('express');
const compression = require('compression');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const app = express();

// Trust proxy when running behind Nginx / Cloudflare / Vercel
app.set('trust proxy', 1);

const explicitCorsOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'https://nxhotel.nexisparkx.com',
  'http://nxhotel.nexisparkx.com',
  ...(process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',').map(s => s.trim()).filter(Boolean) : []),
  ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL.trim()] : [])
]);

const HotelWebsite = require('./models/HotelWebsite');

const customDomainCorsCache = new Map(); // hostname -> { allowed, ts }
async function isAllowedCustomDomainOrigin(origin) {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    const now = Date.now();
    const cached = customDomainCorsCache.get(host);
    if (cached && now - cached.ts < 60000) return cached.allowed;

    const bare = host.startsWith('www.') ? host.slice(4) : host;
    const variants = [host, bare, `www.${bare}`];
    const match = await HotelWebsite.exists({
      customDomain: { $in: variants },
      isPublished: true
    });
    const allowed = Boolean(match);
    customDomainCorsCache.set(host, { allowed, ts: now });
    return allowed;
  } catch (_) {
    return false;
  }
}

// Middlewares
app.use(cors({
  origin: async (origin, callback) => {
    // Allow non-browser / Electron file:// requests (no Origin or 'null')
    if (!origin || origin === 'null') return callback(null, true);
    if (
      explicitCorsOrigins.has(origin) ||
      /^https?:\/\/([a-z0-9-]+\.)?nexisparkx\.com$/i.test(origin) ||
      /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
    ) {
      return callback(null, true);
    }
    const allowedCustom = await isAllowedCustomDomainOrigin(origin);
    if (allowedCustom) {
      return callback(null, true);
    }
    return callback(new Error('CORS origin not allowed'));
  },
  credentials: true,
  maxAge: 86400 // Cache CORS preflight OPTIONS in browsers for 24 hours (cuts network latency in half)
}));
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use(compression()); // Compress all routes for blazing fast APIs
app.use(helmet({
  crossOriginResourcePolicy: false,
}));
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Lightweight Slow-API Profiler: warns when any endpoint exceeds 600ms
app.use((req, res, next) => {
  const startNs = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - startNs) / 1e6;
    if (ms >= 600) {
      console.warn(`[SLOW API] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Math.round(ms)}ms)`);
    }
  });
  next();
});

const websiteController = require('./controllers/websiteController');

// Basic route
app.get('/api/health', (req, res) => {
  res.status(200).json({ success: true, message: 'API is running...' });
});

app.get('/sitemap.xml', websiteController.getPublicSitemapXml);
app.get('/robots.txt', websiteController.getPublicRobotsTxt);

// Import Routes
const authRoutes = require('./routes/authRoutes');
const hostelRoutes = require('./routes/hostelRoutes');
const roomRoutes = require('./routes/roomRoutes');
const guestRoutes = require('./routes/guestRoutes');
const stayRoutes = require('./routes/stayRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const reportRoutes = require('./routes/reportRoutes');
const userRoutes = require('./routes/userRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const superAdminRoutes = require('./routes/superAdminRoutes');
const ocrRoutes = require('./routes/ocrRoutes');
const whatsappRoutes = require('./routes/whatsappRoutes');
const laundryRoutes = require('./routes/laundryRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const expenseRoutes = require('./routes/expenseRoutes');
const salesRoutes = require('./routes/salesRoutes');
const dailyRegisterRoutes = require('./routes/dailyRegisterRoutes');
const restaurantRoutes = require('./routes/restaurantRoutes');
const otaRoutes = require('./routes/otaRoutes');
const banquetRoutes = require('./routes/banquetRoutes');
const policeRoutes = require('./routes/policeRoutes');
const path = require('path');

app.use('/api/auth', authRoutes);
app.use('/api/hostels', hostelRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/guests', guestRoutes);
app.use('/api/stays', stayRoutes);
app.use('/api/reservations', require('./routes/reservationRoutes'));
app.use('/api/voice-agent', require('./routes/voiceAgentRoutes'));
app.use('/api/payments', paymentRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/daily-register', dailyRegisterRoutes);
app.use('/api/restaurant', restaurantRoutes);
app.use('/api/ota', otaRoutes);
app.use('/api/banquet', banquetRoutes);
app.use('/api/website', require('./routes/websiteRoutes'));
app.use('/api/public/site', require('./routes/publicSiteRoutes'));
app.use('/api/reports', reportRoutes);
app.use('/api/users', userRoutes);
app.use('/api/staff-payroll', require('./routes/staffPayrollRoutes'));
app.use('/api/upload', uploadRoutes);
app.use('/api/superadmin', superAdminRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/police', policeRoutes);
app.use('/api/ocr', ocrRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/laundry', laundryRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/uploads', express.static(path.join(__dirname, '../uploads'), {
  maxAge: '7d',
  etag: true,
  lastModified: true,
  dotfiles: 'deny',
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  }
}));

// Error Handling Middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  const statusCode = err.statusCode || 500;
  const isProd = process.env.NODE_ENV === 'production';
  res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 && isProd ? 'Internal Server Error' : (err.message || 'Internal Server Error'),
    ...(isProd ? {} : { errors: err.errors || [] })
  });
});

module.exports = app;
