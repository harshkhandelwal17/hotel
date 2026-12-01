const express = require('express');
const path = require('path');
const fs = require('fs');
const upload = require('../middlewares/upload');
const { protect } = require('../middlewares/auth');
const { createRateLimiter } = require('../middlewares/rateLimiter');
const { assertSafeExternalUrl } = require('../utils/urlSecurity');
const router = express.Router();

const proxyLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many image proxy requests. Please wait a moment.'
});

router.use(protect);

// CORS-safe authenticated image proxy so browser QR scanner / cropper can read Cloudflare R2 ID photos onto <canvas>
router.get('/proxy', proxyLimiter, async (req, res) => {
  try {
    const { url } = req.query;
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ success: false, message: 'Image URL required' });
    }

    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

    // Only read local uploads folder when client passed a /uploads/... path or relative filename
    const cleanPathPart = url.split('?')[0];
    if (cleanPathPart.startsWith('/uploads/') || cleanPathPart.startsWith('uploads/') || !/^https?:\/\//i.test(cleanPathPart)) {
      const filename = path.basename(cleanPathPart);
      if (!filename || filename.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
        return res.status(400).json({ success: false, message: 'Invalid image path' });
      }
      const uploadsDir = path.resolve(__dirname, '../../uploads');
      const localPath = path.resolve(uploadsDir, filename);
      if (!localPath.startsWith(uploadsDir + path.sep)) {
        return res.status(400).json({ success: false, message: 'Invalid local path' });
      }
      if (fs.existsSync(localPath)) {
        return res.sendFile(localPath);
      }
      return res.status(404).json({ success: false, message: 'Local image not found' });
    }

    await assertSafeExternalUrl(url, { allowHttp: false });

    const imgRes = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!imgRes.ok) {
      return res.status(imgRes.status).json({ success: false, message: 'Failed to fetch remote image' });
    }

    const contentType = (imgRes.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/') && contentType !== 'application/pdf') {
      return res.status(400).json({ success: false, message: 'Remote URL did not return an allowed image type' });
    }

    const arrayBuffer = await imgRes.arrayBuffer();
    if (arrayBuffer.byteLength > 10 * 1024 * 1024) {
      return res.status(413).json({ success: false, message: 'Image exceeds 10MB limit' });
    }

    res.setHeader('Content-Type', contentType);
    return res.send(Buffer.from(arrayBuffer));
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Image proxy error' });
  }
});

router.post('/', upload.single('image'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: 'No file uploaded' });
  }
  
  let fileUrl = '';
  if (req.file.location) {
    // R2 Upload
    fileUrl = req.file.location;
    // If public domain is configured, use it instead of the ugly s3 url
    if (process.env.R2_PUBLIC_DOMAIN) {
      const domain = process.env.R2_PUBLIC_DOMAIN.trim().replace(/\/+$/, '');
      const base = domain.startsWith('http') ? domain : `https://${domain}`;
      fileUrl = `${base}/${req.file.key}`;
    }
  } else {
    // Local Upload
    fileUrl = `/uploads/${req.file.filename}`;
  }
  
  res.status(200).json({ success: true, url: fileUrl });
});

module.exports = router;
