import { getFullImageUrl } from '../../utils/imageUrl';

export const DEFAULT_HOSPITALITY_IMAGES = {
  hero: 'https://images.unsplash.com/photo-1542314831-068cd1dbfeeb?auto=format&fit=crop&w=1800&q=85',
  about: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1200&q=85',
  experiences: 'https://images.unsplash.com/photo-1551882547-ff40c63fe5fa?auto=format&fit=crop&w=1400&q=85',
  rooms: [
    'https://images.unsplash.com/photo-1611892440504-42a792e24d32?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1578683010236-d716f9a3f461?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1566665797739-1674de7a421a?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&w=1200&q=80',
  ],
};

export function resolveMedia(url, fallback = '') {
  return getFullImageUrl(url) || fallback;
}

export function getRoomDefaultImage(index = 0) {
  return DEFAULT_HOSPITALITY_IMAGES.rooms[index % DEFAULT_HOSPITALITY_IMAGES.rooms.length];
}

export function buildThemeStyle(theme = {}) {
  const bg = theme.backgroundColor || '#FAF8F5';
  const surface = theme.surfaceColor || '#F2EFE9';
  const primary = theme.primaryColor || '#1F2421';
  const accent = theme.accentColor || '#9A7B4F';
  const headingFont = theme.headingFont || 'Playfair Display';
  const bodyFont = theme.bodyFont || 'Plus Jakarta Sans';

  return {
    '--site-bg': bg,
    '--site-surface': surface,
    '--site-primary': primary,
    '--site-accent': accent,
    '--site-heading-font': `"${headingFont}", Georgia, serif`,
    '--site-body-font': `"${bodyFont}", system-ui, -apple-system, sans-serif`,
    fontFamily: `"${bodyFont}", system-ui, -apple-system, sans-serif`,
    backgroundColor: bg,
    color: primary,
  };
}

let rzpLoadPromise = null;
export function loadRazorpayCheckoutScript() {
  if (typeof window !== 'undefined' && window.Razorpay) {
    return Promise.resolve(true);
  }
  if (rzpLoadPromise) return rzpLoadPromise;

  rzpLoadPromise = new Promise((resolve) => {
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });

  return rzpLoadPromise;
}

export function formatCurrencyINR(amount) {
  return `₹${Math.round(Number(amount) || 0).toLocaleString('en-IN')}`;
}

export function formatRoomSize(val) {
  if (!val) return '';
  const s = String(val).trim();
  if (!s) return '';
  return /sq|ft|m²|sqm/i.test(s) ? s : `${s} sq.ft`;
}

export function toDateInputValue(date) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysISO(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return toDateInputValue(d);
}
