const dns = require('dns').promises;
const net = require('net');

/**
 * Checks whether an IPv4 or IPv6 address belongs to a private, loopback,
 * link-local, multicast, or otherwise internal range.
 */
function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  let addr = String(ip).trim().toLowerCase();
  if (addr.startsWith('::ffff:')) {
    addr = addr.slice(7);
  }

  const version = net.isIP(addr);
  if (version === 4) {
    const parts = addr.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 cloud metadata & link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (version === 6) {
    if (addr === '::1' || addr === '::') return true;
    if (addr.startsWith('fc') || addr.startsWith('fd')) return true; // Unique local fc00::/7
    if (addr.startsWith('fe8') || addr.startsWith('fe9') || addr.startsWith('fea') || addr.startsWith('feb')) return true; // Link-local fe80::/10
    if (addr.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

/**
 * Validates that a remote URL is safe to fetch server-side (prevents SSRF).
 * Throws an error with statusCode 400 if invalid or resolves to a private network.
 */
async function assertSafeExternalUrl(rawUrl, { allowHttp = false } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    const err = new Error('Invalid URL format');
    err.statusCode = 400;
    throw err;
  }

  const allowedProtocols = allowHttp ? ['https:', 'http:'] : ['https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    const err = new Error(`Unsupported URL protocol (${parsed.protocol})`);
    err.statusCode = 400;
    throw err;
  }

  const hostname = (parsed.hostname || '').toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    const err = new Error('Internal or local URLs are not permitted');
    err.statusCode = 400;
    throw err;
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      const err = new Error('Private or loopback IP addresses are not permitted');
      err.statusCode = 400;
      throw err;
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      const err = new Error('Could not resolve remote host');
      err.statusCode = 400;
      throw err;
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        const err = new Error('Remote host resolves to a restricted private IP address');
        err.statusCode = 400;
        throw err;
      }
    }
  } catch (lookupErr) {
    if (lookupErr.statusCode) throw lookupErr;
    const err = new Error('Remote host DNS lookup failed');
    err.statusCode = 400;
    throw err;
  }

  return parsed;
}

module.exports = { isPrivateOrReservedIp, assertSafeExternalUrl };
