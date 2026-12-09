/**
 * Centralized, Allowlist-Validated Frontend Action Dispatcher for NX AI Agent
 * Prevents arbitrary route injection, open redirects, or unrestricted DOM manipulation.
 */

const ALLOWED_ROUTE_PREFIXES = [
  '/dashboard',
  '/checkin',
  '/checkouts',
  '/rooms',
  '/reservations',
  '/payments',
  '/guests',
  '/pos',
  '/restaurant',
  '/laundry',
  '/register',
  '/daybook',
  '/ota-sync',
  '/ota',
  '/admin/hostels',
  '/admin/rooms',
  '/admin/reports',
  '/admin/staff',
  '/superadmin',
  '/sales'
];

/**
 * Safely execute a structured frontendAction returned by the NX AI backend orchestrator.
 * @param {{ type: 'NAVIGATE'|'OPEN_MODAL', path?: string, modal?: string, label?: string }} action
 * @param {{ navigate: Function, userRole?: string, modalHandlers: Record<string, Function> }} ctx
 * @returns {{ ok: boolean, reason?: string }}
 */
export function dispatchVoiceFrontendAction(action, { navigate, userRole = '', modalHandlers = {} } = {}) {
  if (!action || typeof action !== 'object') return { ok: false, reason: 'Empty action' };

  if (action.type === 'OPEN_MODAL') {
    const fn = modalHandlers[action.modal];
    if (typeof fn === 'function') {
      fn();
      return { ok: true };
    }
    return { ok: false, reason: `Modal "${action.modal}" not available` };
  }

  if (action.type === 'NAVIGATE' && typeof action.path === 'string') {
    const cleanPath = action.path.trim();
    if (!cleanPath.startsWith('/') || cleanPath.startsWith('//') || cleanPath.includes('javascript:')) {
      return { ok: false, reason: 'Invalid route format' };
    }
    const basePath = cleanPath.split('?')[0];
    const allowed = ALLOWED_ROUTE_PREFIXES.some((p) => basePath === p || basePath.startsWith(`${p}/`));
    if (!allowed) {
      return { ok: false, reason: `Route "${basePath}" not in allowlist` };
    }
    if (basePath.startsWith('/admin/') && !['admin', 'superadmin'].includes(userRole)) {
      return { ok: false, reason: 'Admin permission required' };
    }
    if (typeof navigate === 'function') {
      navigate(cleanPath);
      return { ok: true };
    }
  }

  return { ok: false, reason: 'Unsupported action type' };
}
