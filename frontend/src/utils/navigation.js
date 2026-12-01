/**
 * Navigates safely across both web BrowserRouter and Electron HashRouter (file:// protocol).
 */
export function navigateSafe(path, reload = true) {
  if (typeof window === 'undefined' || !path) return;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (window.location.protocol === 'file:') {
    window.location.hash = `#${cleanPath}`;
    if (reload) window.location.reload();
  } else {
    window.location.href = cleanPath;
  }
}
