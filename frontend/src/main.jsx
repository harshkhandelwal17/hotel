import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { registerServiceWorker } from './utils/pwaNotifications'
import { triggerChunkReloadOnce } from './utils/lazyWithRetry'

// Auto-recover if a new deploy invalidates lazy chunk/CSS URLs on an already-open tab
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  triggerChunkReloadOnce();
});

// Register PWA Service Worker for Mobile App-like notifications
registerServiceWorker();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
