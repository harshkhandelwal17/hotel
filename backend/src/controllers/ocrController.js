const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Hostel = require('../models/Hostel');
const { assertSafeExternalUrl } = require('../utils/urlSecurity');

// Bounded in-memory cache for instant OCR response
const ocrCache = new Map();
const CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes
const MAX_OCR_CACHE = 150;

// Periodic cache cleanup & cap
const cleanExpiredCache = () => {
  const now = Date.now();
  for (const [key, item] of ocrCache.entries()) {
    if (now - item.timestamp > CACHE_TTL_MS) {
      ocrCache.delete(key);
    }
  }
  while (ocrCache.size > MAX_OCR_CACHE) {
    const oldestKey = ocrCache.keys().next().value;
    ocrCache.delete(oldestKey);
  }
};

/**
 * Scan ID Proof using Google Gemini Vision AI
 * @route POST /api/ocr/scan-id
 * @access Private (Hostel Staff / Admin / Superadmin)
 */
exports.scanIdCard = async (req, res, next) => {
  const scanStartTime = Date.now();
  try {
    const { imageUrl, side = 'front', hostelId, idProofType = 'Aadhaar' } = req.body;

    if (!imageUrl) {
      return res.status(400).json({ success: false, message: 'Image URL is required for scanning' });
    }

    // 1. Resolve Hostel + ownership + active subscription check FIRST (before reading cache or image)
    const { assertHostelAccess, userId } = require('../utils/hostelAccess');
    let cleanHostelId = null;
    if (hostelId) {
      if (typeof hostelId === 'object' && hostelId._id) {
        cleanHostelId = String(hostelId._id);
      } else if (typeof hostelId === 'string' && hostelId !== 'all' && hostelId !== '[object Object]' && hostelId.trim() !== '') {
        cleanHostelId = hostelId.trim();
      }
    }
    let userAssigned = req.user?.assignedHostel;
    if (userAssigned && typeof userAssigned === 'object' && userAssigned._id) {
      userAssigned = String(userAssigned._id);
    }
    let targetHostelId = cleanHostelId || userAssigned;
    if (!targetHostelId && req.user.role === 'admin') {
      const myHostels = await Hostel.find({ owner: userId(req.user) });
      if (myHostels.length > 0) targetHostelId = myHostels[0]._id;
    }

    if (!targetHostelId && req.user.role !== 'superadmin') {
      return res.status(400).json({ success: false, message: 'Property context required for AI scanning' });
    }

    if (targetHostelId && req.user.role !== 'superadmin') {
      try {
        await assertHostelAccess(req.user, targetHostelId, true);
      } catch (accessErr) {
        return res.status(403).json({ success: false, message: accessErr.message });
      }
    }

    // 2. Check if property has AI OCR enabled (Superadmin bypasses)
    if (req.user.role !== 'superadmin' && targetHostelId) {
      const hostel = await Hostel.findById(targetHostelId);
      if (!hostel) {
        return res.status(404).json({ success: false, message: 'Property not found' });
      }

      if (!hostel.aiOcrEnabled) {
        return res.status(403).json({
          success: false,
          code: 'AI_OCR_DISABLED',
          message: `AI Scanner is not enabled for ${hostel.name}. Please contact Super Admin to activate AI features.`,
          aiOcrEnabled: false
        });
      }
    }

    // 3. Check in-memory cache for instant response (hashed key prevents storing huge base64 strings as keys)
    cleanExpiredCache();
    const cacheKey = crypto.createHash('sha1').update(`${imageUrl}:${side}:${idProofType}`).digest('hex');
    if (ocrCache.has(cacheKey)) {
      const cached = ocrCache.get(cacheKey);
      console.log(`[OCR] ⚡ Served from cache in ${Date.now() - scanStartTime}ms for ${side} ID`);
      return res.status(200).json({
        success: true,
        side,
        data: cached.data,
        cached: true
      });
    }

    // 4. Verify AI API Keys (Gemini or Groq)
    let apiKey = process.env.GEMINI_API_KEY;
    let groqApiKey = process.env.GROQ_API_KEY;
    if (!apiKey || !groqApiKey) {
      try {
        require('dotenv').config();
        apiKey = process.env.GEMINI_API_KEY;
        groqApiKey = process.env.GROQ_API_KEY;
      } catch (_) {}
    }
    if (!apiKey && !groqApiKey) {
      return res.status(500).json({
        success: false,
        message: 'Neither GEMINI_API_KEY nor GROQ_API_KEY is configured in backend environment.'
      });
    }

    // 5. Download Image Buffer and Convert to Base64 (High-speed local read if available)
    let base64Image = '';
    let mimeType = 'image/jpeg';

    if (imageUrl.startsWith('data:image/')) {
      const parts = imageUrl.split(',');
      const mimeMatch = parts[0].match(/:(.*?);/);
      if (mimeMatch) mimeType = mimeMatch[1];
      base64Image = parts[1];
    } else {
      // 🚀 SPEED OPTIMIZATION: Check if this file exists on local VPS disk first!
      // All WhatsApp photos and local uploads are written to uploads/ folder.
      // Reading from disk takes 1ms vs downloading from Cloudflare R2 (1000ms+).
      const cleanPath = imageUrl.split('?')[0];
      const filename = path.basename(cleanPath);
      const uploadsDir = path.resolve(__dirname, '../../uploads');
      const localPath = path.resolve(uploadsDir, filename);
      const isSafeLocal = localPath.startsWith(uploadsDir + path.sep) && /^[a-zA-Z0-9._-]+$/.test(filename);

      if (isSafeLocal && fs.existsSync(localPath)) {
        const buffer = await fs.promises.readFile(localPath);
        base64Image = buffer.toString('base64');
        const ext = filename.toLowerCase();
        mimeType = ext.endsWith('.pdf') ? 'application/pdf' : ext.endsWith('.png') ? 'image/png' : ext.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
      } else if (imageUrl.startsWith('/uploads/') || imageUrl.startsWith('uploads/')) {
        return res.status(404).json({ success: false, message: 'Local image file not found on server' });
      } else {
        // SSRF protection before fetching remote image URL
        await assertSafeExternalUrl(imageUrl, { allowHttp: false });
        const imgRes = await fetch(imageUrl, { signal: AbortSignal.timeout(8000), redirect: 'error' });
        if (!imgRes.ok) {
          return res.status(400).json({ success: false, message: 'Could not fetch uploaded ID image for AI analysis' });
        }
        const arrayBuffer = await imgRes.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        base64Image = buffer.toString('base64');
        const headerType = imgRes.headers.get('content-type');
        if (headerType) mimeType = headerType.split(';')[0];
      }
    }

    // 6. Unified high-accuracy prompt that extracts all visible ID details regardless of side
    const prompt = `Extract all visible Indian ${idProofType} card details from this image as JSON:
{
  "fullName": "Full name of the cardholder in English title case (e.g. Rahul Sharma) if visible, else empty string",
  "idProofNumber": "12-digit Aadhaar number (e.g. 1234 5678 9012) or ID number if visible, else empty string",
  "gender": "Male or Female or Other if visible, else empty string",
  "dateOfBirth": "DD/MM/YYYY or YYYY if visible, else empty string",
  "address": "Complete clean residential address formatted as single comma-separated line (House No, Street, City, State - PINCODE) if visible, else empty string",
  "pincode": "6-digit postal PIN code if visible, else empty string",
  "fatherName": "Father/husband/care-of name (S/O, D/O, W/O, C/O) if visible, else empty string"
}
Return ONLY valid JSON.`;

    // 7. Helper to clean and normalize extracted JSON
    const cleanOcrOutput = (data) => {
      if (!data || typeof data !== 'object') return {};
      if (data.idProofNumber) {
        const digitsOnly = String(data.idProofNumber).replace(/[^0-9]/g, '');
        if (digitsOnly.length === 12) {
          data.idProofNumber = `${digitsOnly.slice(0, 4)} ${digitsOnly.slice(4, 8)} ${digitsOnly.slice(8, 12)}`;
        }
      }
      if (data.gender) {
        const g = String(data.gender).toLowerCase();
        if (g.includes('fe') || g.includes('महिला')) data.gender = 'Female';
        else if (g.includes('ma') || g.includes('पुरुष')) data.gender = 'Male';
        else if (g.trim()) data.gender = 'Other';
      }
      if (data.dateOfBirth) {
        data.dateOfBirth = String(data.dateOfBirth).replace(/^(DOB|Date of Birth|Birth):?\s*/i, '').trim();
      }
      if (data.fullName) {
        data.fullName = String(data.fullName).replace(/^(Name|Full Name):?\s*/i, '').trim();
      }
      if (data.pincode) {
        const m = String(data.pincode).match(/\b\d{6}\b/);
        if (m) data.pincode = m[0];
      }
      if (data.address) {
        data.address = String(data.address).replace(/^(Address|Permanent Address):?\s*/i, '').trim();
      }
      return data;
    };

    const parseJsonText = (candidateText) => {
      try {
        const cleanedText = candidateText
          .replace(/```json/gi, '')
          .replace(/```/g, '')
          .trim();
        const firstBrace = cleanedText.indexOf('{');
        const lastBrace = cleanedText.lastIndexOf('}');
        if (firstBrace !== -1 && lastBrace !== -1) {
          return JSON.parse(cleanedText.substring(firstBrace, lastBrace + 1));
        }
        return JSON.parse(cleanedText);
      } catch (_) {
        return { rawText: candidateText };
      }
    };

    let extractedData = null;
    let successfulModel = '';
    let usedProvider = 'gemini';
    let lastErrorText = '';

    // 8. PRIMARY ENGINE: Google Gemini Vision AI
    // High-availability Vision candidate models in priority order.
    // 'lite' and 'preview' models have dedicated high-throughput capacity and recover fastest from spikes.
    const candidateModels = [
      'gemini-3.5-flash-lite',
      'gemini-3-flash-preview',
      'gemini-flash-lite-latest',
      'gemini-3.5-flash',
      'gemini-3.8-flash'
    ];

    const geminiPayload = {
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType,
                data: base64Image
              }
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 350,
        responseMimeType: "application/json"
      }
    };

    if (apiKey) {
      for (const modelName of candidateModels) {
        try {
          const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
          let response = await fetch(geminiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(geminiPayload),
            signal: AbortSignal.timeout(5500)
          });

          // Transient 503 high demand handler: Google's load balancer quickly shifts on brief delay
          if (response.status === 503) {
            console.warn(`[OCR] Gemini ${modelName} 503 high demand spike, retrying in 350ms...`);
            await new Promise(r => setTimeout(r, 350));
            try {
              response = await fetch(geminiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(geminiPayload),
                signal: AbortSignal.timeout(5000)
              });
            } catch (_) {}
          }

          if (response && response.ok) {
            const result = await response.json();
            const text = result.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
            extractedData = cleanOcrOutput(parseJsonText(text));
            successfulModel = modelName;
            usedProvider = 'gemini';
            break;
          } else if (response) {
            lastErrorText = await response.text();
            console.warn(`[OCR] Gemini ${modelName} (${response.status}):`, lastErrorText.slice(0, 120));
          }
        } catch (err) {
          lastErrorText = err.message;
          console.warn(`[OCR] Gemini ${modelName} error:`, err.message);
        }
      }
    }

    // 9. SECONDARY ENGINE (FALLBACK): Groq Vision (Llama 4 Scout / Maverick on LPU)
    if (!extractedData && groqApiKey) {
      console.log('[OCR] 🔄 Falling back to Groq Llama Vision engine...');
      const groqModels = [
        'meta-llama/llama-4-scout-17b-16e-instruct',
        'meta-llama/llama-4-maverick-17b-128e-instruct'
      ];
      for (const gModel of groqModels) {
        try {
          const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${groqApiKey}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              model: gModel,
              messages: [
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: prompt + '\nReturn ONLY a JSON object.' },
                    {
                      type: 'image_url',
                      image_url: {
                        url: `data:${mimeType};base64,${base64Image}`
                      }
                    }
                  ]
                }
              ],
              temperature: 0.1,
              max_tokens: 350,
              response_format: { type: 'json_object' }
            }),
            signal: AbortSignal.timeout(8000)
          });

          if (groqRes.ok) {
            const groqJson = await groqRes.json();
            const content = groqJson.choices?.[0]?.message?.content || '{}';
            extractedData = cleanOcrOutput(parseJsonText(content));
            successfulModel = gModel;
            usedProvider = 'groq';
            console.log(`[OCR] ⚡ Groq Vision succeeded with model: ${gModel}`);
            break;
          } else {
            const gErr = await groqRes.text();
            console.warn(`[OCR] Groq ${gModel} status ${groqRes.status}:`, gErr.slice(0, 120));
          }
        } catch (groqErr) {
          console.warn(`[OCR] Groq ${gModel} error:`, groqErr.message);
        }
      }
    }

    if (!extractedData) {
      console.error('[OCR] All AI Vision candidates failed:', lastErrorText);
      return res.status(502).json({
        success: false,
        message: 'AI OCR service busy or quota limit reached. Please fill fields manually or try again in a moment.',
        ...(process.env.NODE_ENV !== 'production' ? { details: lastErrorText } : {})
      });
    }

    // 10. Store in cache for instant re-use
    ocrCache.set(cacheKey, {
      timestamp: Date.now(),
      data: extractedData
    });

    const totalElapsed = Date.now() - scanStartTime;
    console.log(`[OCR] 🚀 Successfully scanned ID (${side}) using ${usedProvider} (${successfulModel}) in ${totalElapsed}ms`);

    res.status(200).json({
      success: true,
      side,
      data: extractedData,
      provider: usedProvider,
      modelUsed: successfulModel,
      latencyMs: totalElapsed
    });

  } catch (error) {
    console.error('[OCR] ID scanning failed:', error);
    next(error);
  }
};
