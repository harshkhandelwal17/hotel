// Verhoeff checksum constants for 12-digit Aadhaar validation (lightweight pure JS)
const d = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
];

const p = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]
];

/**
 * Validate 12-digit Aadhaar Number using Verhoeff Checksum
 * @param {string} aadhaarStr
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateAadhaarNumber(aadhaarStr) {
  if (!aadhaarStr) return { valid: false, error: 'Aadhaar number is required' };
  const clean = String(aadhaarStr).replace(/\s+/g, '');

  if (!/^\d{12}$/.test(clean)) {
    return { valid: false, error: 'Aadhaar number must be exactly 12 digits' };
  }

  if (/^[01]/.test(clean)) {
    return { valid: false, error: 'Invalid Aadhaar: Cannot start with 0 or 1' };
  }

  if (/^(\d)\1{11}$/.test(clean)) {
    return { valid: false, error: 'Invalid fake Aadhaar: All repeating digits' };
  }

  let c = 0;
  const invertedArray = clean.split('').map(Number).reverse();
  for (let i = 0; i < invertedArray.length; i++) {
    c = d[c][p[i % 8][invertedArray[i]]];
  }

  if (c !== 0) {
    return { valid: false, error: 'Invalid Aadhaar: Failed Verhoeff mathematical checksum' };
  }

  return { valid: true };
}
