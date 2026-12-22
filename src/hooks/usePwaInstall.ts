import { useCallback, useEffect, useState } from 'react';

const DISMISS_KEY = 'ludo_install_banner_dismissed_at';
const DISMISS_TTL_MS = 3 * 24 * 60 * 60 * 1000;

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function checkIsIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function usePwaInstall() {
  const [isStandalone, setIsStandalone] = useState<boolean>(() => checkIsStandalone());
  const [canPromptNatively, setCanPromptNatively] = useState<boolean>(() =>
    typeof window !== 'undefined' ? Boolean(window.__ludoDeferredInstallPrompt) : false
  );
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(() => {
    try {
      const raw = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return Boolean(raw && Date.now() - raw < DISMISS_TTL_MS);
    } catch {
      return false;
    }
  });
  const [manualGuideMode, setManualGuideMode] = useState<'none' | 'ios' | 'browser'>('none');

  const isIos = checkIsIos();

  useEffect(() => {
    const syncPrompt = () => {
      setCanPromptNatively(Boolean(window.__ludoDeferredInstallPrompt));
    };
    const onInstalled = () => {
      window.__ludoDeferredInstallPrompt = null;
      setCanPromptNatively(false);
      setIsStandalone(true);
      setManualGuideMode('none');
    };
    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayChange = () => setIsStandalone(checkIsStandalone());

    window.addEventListener('ludo-install-ready', syncPrompt);
    window.addEventListener('appinstalled', onInstalled);
    mq?.addEventListener?.('change', onDisplayChange);
    return () => {
      window.removeEventListener('ludo-install-ready', syncPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      mq?.removeEventListener?.('change', onDisplayChange);
    };
  }, []);

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
  }, []);

  const triggerInstall = useCallback(async () => {
    const promptEvt = typeof window !== 'undefined' ? window.__ludoDeferredInstallPrompt : null;
    if (promptEvt && typeof promptEvt.prompt === 'function') {
      try {
        await promptEvt.prompt();
        const choice = await promptEvt.userChoice;
        if (choice?.outcome === 'accepted') {
          window.__ludoDeferredInstallPrompt = null;
          setCanPromptNatively(false);
          setIsStandalone(true);
        }
        return choice?.outcome || 'dismissed';
      } catch {
        // fall through to manual guide
      }
    }
    setManualGuideMode(isIos ? 'ios' : 'browser');
    return isIos ? 'manual_ios' : 'manual_browser';
  }, [isIos]);

  return {
    isStandalone,
    isIos,
    canPromptNatively,
    showBanner: !isStandalone && !bannerDismissed,
    manualGuideMode,
    closeManualGuide: () => setManualGuideMode('none'),
    dismissBanner,
    triggerInstall,
  };
}
