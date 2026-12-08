import React, { useState, useEffect } from 'react';
import { Download, Bell, Share, PlusSquare, X, Smartphone } from 'lucide-react';
import { getNotificationPermission, requestNotificationPermission, subscribeDeviceToPush } from '../../utils/pwaNotifications';

function detectIsIOS() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function detectIsStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator?.standalone === true
  );
}

export default function PwaInstallAndPushPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [notifPerm, setNotifPerm] = useState('default');
  const [dismissedInstall, setDismissedInstall] = useState(false);
  const [dismissedNotif, setDismissedNotif] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);

  useEffect(() => {
    const ios = detectIsIOS();
    const standalone = detectIsStandalone();
    setIsIOS(ios);
    setIsStandalone(standalone);
    setNotifPerm(getNotificationPermission());

    try {
      const d1 = Number(localStorage.getItem('nx_pwa_install_dismissed_at') || 0);
      if (d1 && Date.now() - d1 < 3 * 86400000) setDismissedInstall(true);
      const d2 = Number(localStorage.getItem('nx_pwa_notif_dismissed_at') || 0);
      if (d2 && Date.now() - d2 < 2 * 86400000) setDismissedNotif(true);
    } catch (_) {}

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleAndroidInstall = async () => {
    if (!deferredPrompt) return;
    try {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        setDeferredPrompt(null);
        setIsStandalone(true);
      }
    } catch (_) {}
  };

  const handleEnableNotifications = async () => {
    setEnablingPush(true);
    try {
      const perm = await requestNotificationPermission();
      setNotifPerm(perm);
      if (perm === 'granted') {
        await subscribeDeviceToPush(true);
      }
    } catch (_) {
    } finally {
      setEnablingPush(false);
    }
  };

  const dismissInstall = () => {
    setDismissedInstall(true);
    try { localStorage.setItem('nx_pwa_install_dismissed_at', String(Date.now())); } catch (_) {}
  };

  const dismissNotif = () => {
    setDismissedNotif(true);
    try { localStorage.setItem('nx_pwa_notif_dismissed_at', String(Date.now())); } catch (_) {}
  };

  // 1. iPhone / iPad NOT installed yet -> Show clear Safari Add-to-Home-Screen guide (needed on iOS for both App & Push!)
  if (isIOS && !isStandalone && !dismissedInstall) {
    return (
      <div className="mx-3 sm:mx-6 mt-3 mb-1 p-3.5 rounded-2xl bg-slate-900 text-white shadow-lg border border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300 shrink-0 mt-0.5">
            <Smartphone size={18} />
          </div>
          <div className="text-xs space-y-1">
            <p className="font-black text-sm text-white">Install NXHotel App on iPhone (for App + Push Alerts)</p>
            <p className="text-slate-300 leading-relaxed">
              iPhone Safari me niche <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/15 font-bold text-white"><Share size={11} /> Share</span> dabayein →{' '}
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/15 font-bold text-white"><PlusSquare size={11} /> Add to Home Screen</span> tap karein. Home Screen se open karne par Notifications bhi ON ho jayenge!
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={dismissInstall}
          className="self-end sm:self-center p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          title="Dismiss"
        >
          <X size={16} />
        </button>
      </div>
    );
  }

  // 2. Android / Desktop Chrome Install Banner
  if (!isStandalone && deferredPrompt && !dismissedInstall) {
    return (
      <div className="mx-3 sm:mx-6 mt-3 mb-1 p-3 rounded-2xl bg-slate-900 text-white shadow-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs">
          <Download size={16} className="text-emerald-400 shrink-0" />
          <span className="font-bold">Install NXHotel App for faster access &amp; instant alerts</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleAndroidInstall}
            className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer"
          >
            Install App
          </button>
          <button type="button" onClick={dismissInstall} className="p-1 text-slate-400 hover:text-white cursor-pointer">
            <X size={15} />
          </button>
        </div>
      </div>
    );
  }

  // 3. Push Notification Enable Banner (works inside iOS Home Screen PWA 16.4+ AND Android/Desktop!)
  if (notifPerm === 'default' && !dismissedNotif && (!isIOS || isStandalone)) {
    return (
      <div className="mx-3 sm:mx-6 mt-3 mb-1 p-3 rounded-2xl bg-indigo-50 border border-indigo-200/80 text-indigo-950 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs">
          <Bell size={16} className="text-indigo-600 shrink-0" />
          <span className="font-bold">Enable Push Notifications for instant Check-In, Checkout &amp; Booking alerts!</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={enablingPush}
            onClick={handleEnableNotifications}
            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer"
          >
            {enablingPush ? 'Enabling...' : 'Enable Notifications'}
          </button>
          <button type="button" onClick={dismissNotif} className="p-1 text-indigo-400 hover:text-indigo-700 cursor-pointer">
            <X size={15} />
          </button>
        </div>
      </div>
    );
  }

  return null;
}
