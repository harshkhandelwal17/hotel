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
  '/banquet',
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
 * @param {{ type: 'NAVIGATE'|'OPEN_MODAL'|'CLOSE_UI', path?: string, modal?: string, mode?: string, label?: string }} action
 * @param {{ navigate: Function, location?: Object, userRole?: string, modalHandlers: Record<string, Function>, onCloseAllModals?: Function }} ctx
 * @returns {{ ok: boolean, reason?: string }}
 */
export function dispatchVoiceFrontendAction(
  action,
  { navigate, location, userRole = '', modalHandlers = {}, onCloseAllModals } = {}
) {
  if (!action || typeof action !== 'object') return { ok: false, reason: 'Empty action' };

  if (action.type === 'CLOSE_UI') {
    const mode = action.mode || 'close';
    let closedSomething = false;

    // 1. Close any AppLayout global modals (Police Report, Shortcuts, Language, Password, Command Palette)
    if (typeof onCloseAllModals === 'function') {
      try {
        const hadGlobalModal = onCloseAllModals();
        if (hadGlobalModal) closedSomething = true;
      } catch (_) {}
    }

    // 2. Close any open page-level modal/dialog/drawer outside the NX Voice Agent drawer
    if (typeof document !== 'undefined') {
      try {
        const overlays = Array.from(
          document.querySelectorAll('[role="dialog"], .fixed.inset-0')
        ).filter((el) => !el.closest('[data-nx-voice-agent="true"]') && el.offsetParent !== null);

        if (overlays.length > 0) {
          closedSomething = true;
          // Dispatch Escape key (supported by most React modals)
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));

          // Also click explicit close button inside the topmost overlay if still present
          const topOverlay = overlays[overlays.length - 1];
          const closeBtn =
            topOverlay.querySelector('button[aria-label*="close" i], button[title*="close" i], button[data-close-modal="true"]') ||
            Array.from(topOverlay.querySelectorAll('button')).find((b) => {
              const txt = (b.textContent || '').trim().toLowerCase();
              return txt === '×' || txt === '✕' || txt === 'close' || txt === 'cancel' || (txt === '' && b.querySelector('svg.lucide-x'));
            });
          if (closeBtn) {
            closeBtn.click();
          }
        }
      } catch (_) {}
    }

    // 3. If user explicitly asked to go back / exit ("bahar jao", "back jao", "wapas jao")
    //    OR no modal was open when they said "band karo", exit the current tab/subpage cleanly!
    if (typeof navigate === 'function' && (mode === 'back' || mode === 'dashboard' || !closedSomething)) {
      const currPath = location?.pathname || (typeof window !== 'undefined' ? window.location.pathname : '/dashboard');
      const currSearch = location?.search || (typeof window !== 'undefined' ? window.location.search : '');

      if (mode === 'dashboard') {
        navigate('/dashboard');
        return { ok: true };
      }
      if (currSearch && mode === 'close') {
        // Strip tab/action query params first (e.g. /pos?tab=menu&action=add -> /pos)
        navigate(currPath);
        return { ok: true };
      }
      if (currPath && currPath !== '/dashboard') {
        navigate('/dashboard');
        return { ok: true };
      }
    }

    return { ok: true };
  }

  if (action.type === 'OPEN_MODAL') {
    const fn = modalHandlers[action.modal];
    if (typeof fn === 'function') {
      fn(action);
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
