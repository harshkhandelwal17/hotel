const express = require('express');
const upload = require('../middlewares/upload');
const { protect, authorize } = require('../middlewares/auth');
const {
  getWebsiteConfig,
  checkSlugAvailability,
  updateWebsiteConfig,
  verifyCustomDomain
} = require('../controllers/websiteController');

const router = express.Router();

router.use(protect);
router.use(authorize('admin', 'superadmin'));

router.get('/config', getWebsiteConfig);
router.get('/check-slug', checkSlugAvailability);
router.put('/config', updateWebsiteConfig);
router.post('/verify-domain', verifyCustomDomain);

router.post('/upload', upload.single('image'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: 'No image file uploaded' });
  }
  let fileUrl = '';
  if (req.file.location) {
    fileUrl = req.file.location;
    if (process.env.R2_PUBLIC_DOMAIN) {
      const domain = process.env.R2_PUBLIC_DOMAIN.trim().replace(/\/+$/, '');
      const base = domain.startsWith('http') ? domain : `https://${domain}`;
      fileUrl = `${base}/${req.file.key}`;
    }
  } else {
    fileUrl = `/uploads/${req.file.filename}`;
  }
  res.status(200).json({ success: true, url: fileUrl });
});

module.exports = router;
