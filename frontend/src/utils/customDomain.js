const DEFAULT_PLATFORM_SUFFIXES = [
  'nexisparkx.com',
  'vercel.app',
  'onrender.com',
  'railway.app',
  'netlify.app',
];

export function isCustomDomainHost(hostname = typeof window !== 'undefined' ? window.location.hostname : '') {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return false;

  if (host === 'localhost' || host === '127.0.0.1' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    return false;
  }

  const extraHosts = String(import.meta.env.VITE_PLATFORM_HOSTS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (extraHosts.includes(host)) return false;

  if (DEFAULT_PLATFORM_SUFFIXES.some((sfx) => host === sfx || host.endsWith(`.${sfx}`))) {
    return false;
  }

  return true;
}
