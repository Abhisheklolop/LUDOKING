const BACKEND_STORAGE_KEY = 'ludo_backend_url_v1';
const DEFAULT_PRODUCTION_BACKEND_URL = 'https://ludo-king-royale-backend.onrender.com';

export function getConfiguredBackendUrl(): string {
  if (typeof window === 'undefined') return '';

  // Allow URL query override ?api=https://your-backend.onrender.com
  const params = new URLSearchParams(window.location.search);
  const apiParam = params.get('api');
  if (apiParam && /^https?:\/\//i.test(apiParam)) {
    const clean = apiParam.replace(/\/+$/, '');
    try {
      localStorage.setItem(BACKEND_STORAGE_KEY, clean);
    } catch {
      // ignore
    }
    return clean;
  }

  const envUrl = String(import.meta.env.VITE_BACKEND_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;

  try {
    const saved = localStorage.getItem(BACKEND_STORAGE_KEY);
    if (saved && /^https?:\/\//i.test(saved)) {
      return saved.replace(/\/+$/, '');
    }
  } catch {
    // ignore
  }

  // On localhost / Render same-origin deployment, relative '' targets the Node server directly
  if (!window.location.hostname.endsWith('github.io') && window.location.protocol !== 'file:') {
    return '';
  }

  return DEFAULT_PRODUCTION_BACKEND_URL;
}

export function setConfiguredBackendUrl(url: string) {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) {
      localStorage.setItem(BACKEND_STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(BACKEND_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export function hasBackendServer(): boolean {
  if (typeof window === 'undefined') return false;
  if (!window.location.hostname.endsWith('github.io') && window.location.protocol !== 'file:') {
    return true;
  }
  return Boolean(getConfiguredBackendUrl());
}
