import { validateAadhaarNumber } from './aadhaarQrHelper';

let cachedWorkerPromise = null;

/**
 * Lazy-load and reuse a single Tesseract.js English OCR worker in-browser.
 * 100% self-hosted in client memory — zero 3rd-party AI APIs.
 */
async function getOcrWorker() {
  if (!cachedWorkerPromise) {
    cachedWorkerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng');
      return worker;
    })().catch((err) => {
      cachedWorkerPromise = null;
      throw err;
    });
  }
  return cachedWorkerPromise;
}

/**
 * Preprocess an uploaded/captured ID image on canvas (grayscale + contrast stretch)
 * to significantly improve local Tesseract OCR accuracy on phone photos.
 */
async function preprocessIdForOcr(source) {
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not load image for local OCR'));
    if (source instanceof File || source instanceof Blob) {
      el.src = URL.createObjectURL(source);
    } else {
      el.src = source;
    }
  });

  try {
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    // Upscale tiny photos, cap very large photos around 1500px longest side
    const longest = Math.max(srcW, srcH);
    const scale = longest < 900 ? Math.min(2, 1100 / Math.max(1, longest)) : longest > 1500 ? 1500 / longest : 1;
    const w = Math.max(100, Math.round(srcW * scale));
    const h = Math.max(100, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // Fast luminance grayscale + mild contrast boost (1.28x around midpoint)
    const factor = 1.28;
    for (let i = 0; i < data.length; i += 4) {
      const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const boosted = Math.max(0, Math.min(255, (gray - 128) * factor + 128));
      data[i] = boosted;
      data[i + 1] = boosted;
      data[i + 2] = boosted;
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  } finally {
    if (img.src.startsWith('blob:')) {
      URL.revokeObjectURL(img.src);
    }
  }
}

const NOISE_LINE_RE = /government|india|unique\s+identification|authority|uidai|aadhaar|mera\s*aadhaar|pehchan|income\s+tax|permanent\s+account|election\s+commission|republic\s+of|driving\s+licence|driving\s+license|transport|union\s+of|male|female|transgender|dob|date\s+of\s+birth|year\s+of\s+birth|father|husband|address|issue\s+date|valid\s+till|download|www\.|http|help@|1947/i;

function toTitleCase(str) {
  return str
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

/**
 * Parse raw OCR text from Indian ID documents (Aadhaar, PAN, DL, Voter ID, Passport)
 */
export function parseIndianIdText(rawText, side = 'front', hintType = '') {
  const text = String(rawText || '');
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/[|_~`]+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2);

  const upperText = text.toUpperCase();
  const result = {
    fullName: '',
    idProofType: '',
    idProofNumber: '',
    gender: '',
    dateOfBirth: '',
    address: '',
    pincode: ''
  };

  // 1. Detect ID Proof Number + ID Type
  // 1a. Aadhaar (12 digits with Verhoeff Checksum so random numbers are rejected)
  const aadhaarCandidates = upperText.match(/\b[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}\b/g) || [];
  for (const cand of aadhaarCandidates) {
    const clean12 = cand.replace(/\D/g, '');
    if (clean12.length === 12 && validateAadhaarNumber(clean12).valid) {
      result.idProofNumber = `${clean12.slice(0, 4)} ${clean12.slice(4, 8)} ${clean12.slice(8, 12)}`;
      result.idProofType = 'Aadhaar';
      break;
    }
  }

  // 1b. PAN Card ([A-Z]{5}[0-9]{4}[A-Z])
  if (!result.idProofNumber) {
    const panMatch = upperText.match(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/);
    if (panMatch) {
      result.idProofNumber = panMatch[0];
      result.idProofType = 'PAN';
    }
  }

  // 1c. Driving License (e.g. RJ14 20200012345 or MH-02-20190012345)
  if (!result.idProofNumber) {
    const dlMatch = upperText.match(/\b[A-Z]{2}[-\s]?\d{2}[-\s]?(?:19|20)\d{2}[-\s]?\d{5,8}\b/);
    if (dlMatch) {
      result.idProofNumber = dlMatch[0].replace(/\s+/g, '');
      result.idProofType = 'DL';
    }
  }

  // 1d. Voter ID (EPIC: 3 letters + 7 digits)
  if (!result.idProofNumber) {
    const epicMatch = upperText.match(/\b[A-Z]{3}[0-9]{7}\b/);
    if (epicMatch) {
      result.idProofNumber = epicMatch[0];
      result.idProofType = 'Voter ID';
    }
  }

  // 1e. Indian Passport (1 letter + 7 digits + keyword hint)
  if (!result.idProofNumber && /PASSPORT|REPUBLIC OF INDIA/i.test(upperText)) {
    const passMatch = upperText.match(/\b[A-Z][0-9]{7}\b/);
    if (passMatch) {
      result.idProofNumber = passMatch[0];
      result.idProofType = 'Passport';
    }
  }

  if (!result.idProofType) {
    if (/INCOME\s+TAX|PERMANENT\s+ACCOUNT/i.test(upperText)) result.idProofType = 'PAN';
    else if (/DRIVING\s+LICEN/i.test(upperText)) result.idProofType = 'DL';
    else if (/ELECTION\s+COMMISSION|ELECTOR/i.test(upperText)) result.idProofType = 'Voter ID';
    else if (/PASSPORT|REPUBLIC OF INDIA/i.test(upperText)) result.idProofType = 'Passport';
    else if (/AADHAAR|UNIQUE\s+IDENTIFICATION|GOVERNMENT\s+OF\s+INDIA/i.test(upperText)) result.idProofType = 'Aadhaar';
    else if (hintType) result.idProofType = hintType;
  }

  // 2. Gender
  if (/\bFEMALE\b|\bMAHILA\b/i.test(text)) {
    result.gender = 'Female';
  } else if (/\bMALE\b|\bPURUSH\b/i.test(text)) {
    result.gender = 'Male';
  }

  // 3. Date of Birth / Year of Birth
  const dobMatch = text.match(/(?:DOB|Date\s*of\s*Birth|Birth|D\.O\.B\.?)[:\s-]*(\d{2}[\/\-]\d{2}[\/\-]\d{4})/i)
    || text.match(/\b(\d{2}[\/\-]\d{2}[\/\-](?:19|20)\d{2})\b/);
  if (dobMatch) {
    result.dateOfBirth = dobMatch[1].replace(/-/g, '/');
  } else {
    const yobMatch = text.match(/(?:Year\s*of\s*Birth|YOB)[:\s-]*((?:19|20)\d{2})/i);
    if (yobMatch) {
      result.dateOfBirth = yobMatch[1];
    }
  }

  // 4. PIN Code & Address (primarily on Back side)
  const pinMatch = text.match(/\b([1-9][0-9]{5})\b/);
  if (pinMatch) {
    result.pincode = pinMatch[1];
  }

  if (side === 'back' || /Address|C\/O|S\/O|D\/O|W\/O/i.test(text)) {
    const addrStartIdx = lines.findIndex((l) => /^(?:Address|S\/O|D\/O|W\/O|C\/O)\b/i.test(l) || /\b(?:S\/O|D\/O|W\/O|C\/O)\b/i.test(l));
    if (addrStartIdx !== -1) {
      const addrChunk = [];
      for (let i = addrStartIdx; i < Math.min(lines.length, addrStartIdx + 6); i++) {
        const cleaned = lines[i].replace(/^Address\s*:?\s*/i, '').trim();
        if (!cleaned || /^(?:1947|help@|www\.|unique identification|aadhaar)/i.test(cleaned)) continue;
        addrChunk.push(cleaned);
        if (result.pincode && cleaned.includes(result.pincode)) break;
      }
      if (addrChunk.length > 0) {
        result.address = addrChunk.join(', ').replace(/,\s*,+/g, ', ').trim();
      }
    }
  }

  // 5. Full Name (Front side)
  const explicitNameMatch = text.match(/(?:^|\n)\s*Name\s*[:\-]\s*([A-Za-z][A-Za-z\s.]{2,45})/i);
  if (explicitNameMatch) {
    const cand = explicitNameMatch[1].replace(/\s+/g, ' ').trim();
    if (!NOISE_LINE_RE.test(cand)) {
      result.fullName = toTitleCase(cand);
    }
  }

  if (!result.fullName && side === 'front') {
    const dobLineIdx = lines.findIndex((l) => /DOB|Date\s*of\s*Birth|Year\s*of\s*Birth|\d{2}[\/\-]\d{2}[\/\-](?:19|20)\d{2}/i.test(l));
    const isLikelyName = (line) => {
      if (!line || line.length < 3 || line.length > 42) return false;
      if (/\d/.test(line)) return false; // Indian card names don't have digits
      if (NOISE_LINE_RE.test(line)) return false;
      const lettersOnly = line.replace(/[^A-Za-z\s.]/g, '').trim();
      if (lettersOnly.length < 3) return false;
      const words = lettersOnly.split(/\s+/).filter(Boolean);
      return words.length >= 1 && words.length <= 5 && words.every((w) => w.length >= 1);
    };

    // Prefer clean line immediately above DOB line (standard Aadhaar/PAN/DL layout)
    if (dobLineIdx > 0) {
      for (let i = dobLineIdx - 1; i >= Math.max(0, dobLineIdx - 3); i--) {
        const clean = lines[i].replace(/[^A-Za-z\s.]/g, ' ').replace(/\s+/g, ' ').trim();
        if (isLikelyName(clean)) {
          result.fullName = toTitleCase(clean);
          break;
        }
      }
    }

    // Fallback: first clean name line after header
    if (!result.fullName) {
      for (const l of lines) {
        const clean = l.replace(/[^A-Za-z\s.]/g, ' ').replace(/\s+/g, ' ').trim();
        if (isLikelyName(clean)) {
          result.fullName = toTitleCase(clean);
          break;
        }
      }
    }
  }

  return result;
}

/**
 * Scan an ID document completely in-browser using Tesseract.js.
 * Returns { success, data, rawText }
 */
export async function scanIdCardLocally(source, side = 'front', hintType = '') {
  if (!source) return { success: false, data: null };
  try {
    const [worker, preprocessedCanvas] = await Promise.all([
      getOcrWorker(),
      preprocessIdForOcr(source)
    ]);
    const ret = await worker.recognize(preprocessedCanvas);
    const rawText = ret?.data?.text || '';
    const parsed = parseIndianIdText(rawText, side, hintType);
    const hasUsefulField = Boolean(
      parsed.fullName ||
      parsed.idProofNumber ||
      parsed.dateOfBirth ||
      parsed.gender ||
      parsed.address
    );
    return {
      success: hasUsefulField,
      data: parsed,
      rawText
    };
  } catch (err) {
    console.warn('[LocalOCR] Scan error:', err?.message);
    return { success: false, data: null, error: err?.message };
  }
}
