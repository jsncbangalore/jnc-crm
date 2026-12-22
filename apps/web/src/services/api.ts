/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import axios from 'axios';
import { acquireCrossTabRefreshLock, broadcastSessionChanged } from '../utils/crossTabSync';
import { clearTabSessionUser } from '../utils/sessionSync';

export const getApiBaseUrl = () => {
  if (typeof window !== 'undefined') {
    // 1. Runtime window global override (e.g. window.__CRM_API_URL__ in test harness)
    if ((window as any).__CRM_API_URL__) {
      const url = String((window as any).__CRM_API_URL__).trim().replace(/\/+$/, '');
      if (url) return url.endsWith('/api/v1') ? url : `${url}/api/v1`;
    }
    // 2. Runtime localStorage override (strictly DEV-only to prevent prod token exfiltration)
    if (import.meta.env.DEV) {
      try {
        const stored = localStorage.getItem('crm_api_base_url');
        if (stored && stored.trim().startsWith('http')) {
          const url = stored.trim().replace(/\/+$/, '');
          return url.endsWith('/api/v1') ? url : `${url}/api/v1`;
        }
      } catch {}
    }

    const isTestTwoOrigin =
      window.location.port === '4173' &&
      (window.location.search.includes('originB=3333') ||
        Boolean((window as any).__ORIGIN_B__));
    if (isTestTwoOrigin) {
      return `${window.location.protocol}//${window.location.hostname}:3333/api/v1`;
    }
  }

  // 3. Build-time environment variable (single source of truth for production)
  const envUrl = (import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL) as string | undefined;
  if (envUrl && typeof envUrl === 'string' && envUrl.trim().length > 0) {
    const clean = envUrl.trim().replace(/\/+$/, '');
    return clean.endsWith('/api/v1') ? clean : `${clean}/api/v1`;
  }

  // 4. In development mode only, fallback to relative /api/v1
  if (import.meta.env.DEV) {
    return '/api/v1';
  }

  throw new Error('[API CONFIG ERROR] Missing VITE_API_URL. In production, VITE_API_URL must be configured.');
};

/**
 * Resolves the public HTTPS base URL for external incoming webhooks (Meta, IndiaMART, etc.)
 * Strictly avoids returning naked relative paths like "/api/v1".
 */
export const getPublicWebhookBaseUrl = (): string => {
  if (typeof window !== 'undefined') {
    const customTunnel = localStorage.getItem('crm_custom_webhook_domain');
    if (customTunnel && customTunnel.trim().startsWith('http')) {
      return customTunnel.trim().replace(/\/+$/, '');
    }
    const isDevHost = window.location.hostname.startsWith('local') || window.location.hostname.startsWith('127.');
    if (window.location.origin.startsWith('https://') && !isDevHost) {
      return window.location.origin;
    }
  }
  if (import.meta.env.VITE_PUBLIC_API_URL) {
    return (import.meta.env.VITE_PUBLIC_API_URL as string).replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return '';
};

export const api = axios.create({
  baseURL: getApiBaseUrl(),
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
  withCredentials: true,
});

// A form sent twice at the same moment (two very fast clicks) goes to the server once; both get the one answer
const sending = new Map<string, Promise<any>>();
const postOnce = api.post.bind(api);
api.post = ((url: string, data?: any, config?: any) => {
  if (data instanceof FormData) return postOnce(url, data, config);
  const key = JSON.stringify([url, data ?? null, config?.params ?? null]);
  const running = sending.get(key);
  if (running) return running;
  const now = postOnce(url, data, config).finally(() => sending.delete(key));
  sending.set(key, now);
  return now;
}) as typeof api.post;

if (typeof window !== 'undefined') {
  (window as any).api = api;
}

// Dangerous platform actions: the server answers PASSWORD_NEEDED, the window asks, and the same request goes again
let passwordOk: { token: string; until: number } | null = null;
let asking: Promise<boolean> | null = null;
const platformAction = (url?: string) => Boolean(url && (url.startsWith('/platform/') || url.startsWith('/system/backup')));
api.interceptors.request.use((config) => {
  if (passwordOk && passwordOk.until > Date.now() && platformAction(config.url) && !config.headers['x-step-up-token']) config.headers['x-step-up-token'] = passwordOk.token;
  return config;
});
api.interceptors.response.use(undefined, async (err) => {
  const { config, response } = err || {};
  if (response?.status !== 403 || !platformAction(config?.url) || config.askedPassword) throw err;
  const data = response.data instanceof Blob ? JSON.parse(await response.data.text().catch(() => '{}')) : response.data;
  if (data?.code !== 'PASSWORD_NEEDED') throw err;
  passwordOk = null;
  const { askPassword } = await import('../components/common/PasswordDialog');
  asking ||= askPassword(async (password) => {
    const { data: ok } = await api.post('/platform-auth/step-up', { password });
    passwordOk = { token: ok.stepUpToken, until: Date.now() + 4.5 * 60000 };
  }).finally(() => (asking = null));
  const entered = await asking;
  const token = (passwordOk as { token: string } | null)?.token;
  if (!entered || !token) {
    response.data = { ...data, message: 'Nothing was changed, because the password was not entered.' };
    throw err;
  }
  config.headers['x-step-up-token'] = token;
  return api({ ...config, askedPassword: true } as any);
});

/**
 * Maps API errors to safe, friendly plain sentences without any technical jargon or UUIDs:
 * - login failure on server error = 'We could not sign you in right now. Please try again in a few minutes.'
 * - schema or maintenance = 'The system is being updated. Please try again in a few minutes.'
 * - too many attempts = 'Too many attempts. Please wait N minutes.'
 * - network = 'Could not reach the server. Check your internet and try again.'
 */
export function getApiErrorMessage(err: any): string {
  // Case 1: No response at all (network, DNS, timeout, or CORS)
  if (!err?.response) {
    return 'Could not reach the server. Check your internet and try again.';
  }

  const status = err.response.status;
  const isLoginRoute = Boolean(
    err.config?.url?.includes('/auth/login') ||
    err.config?.url?.includes('/platform-auth/login') ||
    (typeof window !== 'undefined' && (window.location.pathname.includes('/login') || window.location.pathname.includes('/platform/login')))
  );

  // Case 2: 429 Too Many Requests
  if (status === 429) {
    const retryHeader = err.response.headers?.['retry-after'] || err.response.data?.retryAfter;
    const mins = retryHeader ? Math.max(1, Math.ceil(parseInt(String(retryHeader), 10) / 60)) : 15;
    return `Too many attempts. Please wait ${mins} minute${mins === 1 ? '' : 's'}.`;
  }

  // Case 3: 503 Service Unavailable / Maintenance / Schema update
  if (status === 503 || err.response.data?.code === 'SCHEMA_OUT_OF_DATE' || err.response.data?.code === 'SERVER_UPDATE_PENDING') {
    if (isLoginRoute) {
      return "We can't sign you in right now. Please try again in a few minutes.";
    }
    return "We could not complete your request right now. Please try again in a few minutes.";
  }

  // Case 4: 5xx Server Error
  if (status >= 500) {
    if (isLoginRoute) {
      return "We can't sign you in right now. Please try again in a few minutes.";
    }
    return 'We could not complete your request right now. Please try again in a few minutes.';
  }

  // Case 5: 401 Unauthorized
  if (status === 401) {
    const msg = err.response.data?.message;
    if (typeof msg === 'string' && msg.toLowerCase().includes('session')) {
      return 'Session expired. Please sign in again.';
    }
    return 'Invalid credentials.';
  }

  // Case 6: 403 Forbidden
  if (status === 403) {
    return 'You do not have permission to perform this action.';
  }

  // Case 7: 400 Bad Request
  if (status === 400) {
    const data = err.response.data;
    if (Array.isArray(data?.fieldErrors) && data.fieldErrors.length > 0) {
      return data.fieldErrors.map((f: any) => `${f.field}: ${f.message}`).join(', ');
    }
    if (Array.isArray(data?.message)) {
      return data.message.join(', ');
    }
    if (typeof data?.message === 'string' && data.message.trim()) {
      return data.message.trim();
    }
    return 'Please check the information entered and try again.';
  }

  // (Ref: ${reqId}) mapped to short support code in UI
  return 'We could not complete your request right now. Please try again in a few minutes.';
}

export const resolveFileUrl = (url: string | null | undefined): string => {
  if (!url) return '';
  const lower = url.trim().toLowerCase();
  if (lower === '/logo.png' || lower === 'logo.png' || lower.endsWith('/logo.png') || lower.includes('default-logo')) {
    return '';
  }
  if (url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  const apiBase = getApiBaseUrl();
  let apiOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  try {
    if (apiBase.startsWith('http://') || apiBase.startsWith('https://')) {
      apiOrigin = new URL(apiBase).origin;
    } else if (apiOrigin) {
      apiOrigin = new URL(apiBase, apiOrigin).origin;
    }
  } catch {
    apiOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  }
  if (url.startsWith('/')) {
    if (url.startsWith('/assets/')) {
      return url;
    }
    return `${apiOrigin}${url}`;
  }
  return `${apiBase}/${url}`;
};

export const fetchPrivateFile = async (url: string): Promise<Blob> => {
  let path = url;
  const apiBase = getApiBaseUrl();
  if (path.startsWith(apiBase)) {
    path = path.substring(apiBase.length);
  }
  if (path.startsWith('/api/v1/')) {
    path = path.substring('/api/v1'.length);
  }
  if (!path.startsWith('/') && !path.startsWith('http://') && !path.startsWith('https://')) {
    path = '/' + path;
  }
  const res = await api.get(path, { responseType: 'blob' });
  return res.data;
};

export const fetchPrivateFileBlobUrl = async (url: string): Promise<string> => {
  if (!url) return '';
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }
  return URL.createObjectURL(await fetchPrivateFile(url));
};

const STAFF_TOKEN_STORAGE_KEY = 'crm_staff_token';
const PLATFORM_TOKEN_STORAGE_KEY = 'crm_platform_token';
const STAFF_REFRESH_KEY = 'crm_refresh_token_fb';
const PLATFORM_REFRESH_KEY = 'platform_refresh_token_fb';

let _inMemoryStaffToken: string | null =
  typeof window !== 'undefined' && (window as any).__INITIAL_STAFF_TOKEN__
    ? (window as any).__INITIAL_STAFF_TOKEN__
    : null;
let _inMemoryPlatformToken: string | null =
  typeof window !== 'undefined' && (window as any).__INITIAL_PLATFORM_TOKEN__
    ? (window as any).__INITIAL_PLATFORM_TOKEN__
    : null;
let _currentTabUserId: string | null =
  typeof window !== 'undefined'
    ? sessionStorage.getItem('crm_tab_user_id')
    : null;
let _currentTabPlatformUserId: string | null =
  typeof window !== 'undefined'
    ? sessionStorage.getItem('crm_tab_platform_user_id')
    : null;

export const setCurrentTabUserId = (id: string | null, forcePlatform?: boolean) => {
  const isPlatform = forcePlatform !== undefined ? forcePlatform : isPlatformPath();
  if (isPlatform) {
    _currentTabPlatformUserId = id;
    if (typeof window !== 'undefined') {
      if (id) {
        sessionStorage.setItem('crm_tab_platform_user_id', id);
      } else {
        sessionStorage.removeItem('crm_tab_platform_user_id');
      }
      localStorage.removeItem('crm_tab_platform_user_id');
    }
  } else {
    _currentTabUserId = id;
    if (typeof window !== 'undefined') {
      if (id) {
        sessionStorage.setItem('crm_tab_user_id', id);
      } else {
        sessionStorage.removeItem('crm_tab_user_id');
      }
      localStorage.removeItem('crm_tab_user_id');
    }
  }
};

export const getCurrentTabUserId = (forcePlatform?: boolean): string | null => {
  const isPlatform = forcePlatform !== undefined ? forcePlatform : isPlatformPath();
  if (isPlatform) {
    if (_currentTabPlatformUserId) return _currentTabPlatformUserId;
    if (typeof window !== 'undefined') {
      return sessionStorage.getItem('crm_tab_platform_user_id');
    }
    return null;
  }
  if (_currentTabUserId) return _currentTabUserId;
  if (typeof window !== 'undefined') {
    return sessionStorage.getItem('crm_tab_user_id');
  }
  return null;
};

export const isPlatformPath = (pathname?: string): boolean => {
  const p = pathname || (typeof window !== 'undefined' ? window.location.pathname : '');
  return p.startsWith('/platform');
};

export const isPublicRoute = (pathname?: string): boolean => {
  const p = pathname || (typeof window !== 'undefined' ? window.location.pathname : '');
  return (
    p === '/' ||
    p === '/features' ||
    p === '/solutions' ||
    p === '/pricing' ||
    p === '/landing' ||
    p === '/login' ||
    p === '/get-started' ||
    p === '/signup' ||
    p === '/platform/login' ||
    p === '/forgot-password' ||
    p.startsWith('/reset-password') ||
    p === '/2fa' ||
    p.startsWith('/2fa') ||
    p === '/inquiry' ||
    p === '/quote-request' ||
    p === '/shared-cart' ||
    p.startsWith('/approve/') ||
    p === '/cart-share' ||
    p === '/cart' ||
    p === '/help' ||
    p === '/privacy' ||
    p === '/privacy-policy' ||
    p === '/terms' ||
    p === '/terms-of-service' ||
    p === '/contact' ||
    p === '/contact-us'
  );
};

let _inMemoryImpersonateToken: string | null = null;

export const setImpersonationAccessToken = (token: string | null) => {
  _inMemoryImpersonateToken = token;
  if (typeof window !== 'undefined') {
    try {
      if (token) {
        sessionStorage.setItem('crm_tab_impersonate_token', token);
      } else {
        sessionStorage.removeItem('crm_tab_impersonate_token');
      }
    } catch {}
  }
};

export const getImpersonationAccessToken = (): string | null => {
  if (_inMemoryImpersonateToken) return _inMemoryImpersonateToken;
  if (typeof window !== 'undefined') {
    try {
      return sessionStorage.getItem('crm_tab_impersonate_token');
    } catch {}
  }
  return null;
};

export const setAccessToken = (token: string | null, forcePlatform?: boolean) => {
  const isPlatform = forcePlatform !== undefined ? forcePlatform : isPlatformPath();
  if (isPlatform) {
    setPlatformAccessToken(token);
  } else {
    setStaffAccessToken(token);
  }
};

export const setStaffAccessToken = (token: string | null) => {
  _inMemoryStaffToken = token;
  if (typeof window !== 'undefined') {
    // Always clean up legacy localStorage key to ensure access token stays strictly in memory
    localStorage.removeItem(STAFF_TOKEN_STORAGE_KEY);
  }
};

export const setPlatformAccessToken = (token: string | null) => {
  _inMemoryPlatformToken = token;
  if (typeof window !== 'undefined') {
    // Always clean up legacy localStorage key to ensure access token stays strictly in memory
    localStorage.removeItem(PLATFORM_TOKEN_STORAGE_KEY);
  }
};

export const getAccessToken = (forcePlatform?: boolean) => {
  const impersonationToken = getImpersonationAccessToken();
  if (impersonationToken) {
    return impersonationToken;
  }
  const isPlatform = forcePlatform !== undefined ? forcePlatform : isPlatformPath();
  if (isPlatform) {
    return _inMemoryPlatformToken;
  } else {
    return _inMemoryStaffToken;
  }
};

let _cookieBlockedOverride: boolean | null = null;
let _cookieBlockedDetected: boolean = false;

export const setCookieBlockedOverride = (blocked: boolean | null) => {
  _cookieBlockedOverride = blocked;
};

export const markCookieBlocked = (blocked: boolean) => {
  _cookieBlockedDetected = blocked;
};

export const isBrowserCookieBlocked = (): boolean => {
  if (_cookieBlockedOverride !== null) {
    return _cookieBlockedOverride;
  }
  if (_cookieBlockedDetected) {
    return true;
  }
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.cookieEnabled === false) {
    return true;
  }
  try {
    if (typeof document !== 'undefined') {
      const testKey = '__crm_cookie_check__';
      document.cookie = `${testKey}=1; path=/; SameSite=Lax`;
      const supported = document.cookie.includes(testKey);
      document.cookie = `${testKey}=; path=/; max-age=0; SameSite=Lax`;
      if (!supported) return true;
    }
  } catch {
    return true;
  }
  return false;
};

export const getStoredRefreshToken = (isPlatform?: boolean): string | null => {
  if (typeof window === 'undefined') return null;
  const key = isPlatform ? PLATFORM_REFRESH_KEY : STAFF_REFRESH_KEY;
  try {
    return localStorage.getItem(key) || sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

export const setStoredRefreshToken = (token: string | null, isPlatform?: boolean) => {
  if (typeof window === 'undefined') return;
  const key = isPlatform ? PLATFORM_REFRESH_KEY : STAFF_REFRESH_KEY;
  try {
    if (token) {
      // Security: crm_refresh_token_fb must be written ONLY after the browser cookie
      // is detected as blocked, never otherwise.
      if (!isBrowserCookieBlocked()) {
        localStorage.removeItem(key);
        sessionStorage.removeItem(key);
        return;
      }
      localStorage.setItem(key, token);
      sessionStorage.setItem(key, token);
    } else {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
};

// In-flight and save request tracking for activity management
let _inFlightRequestCount = 0;
let _saveRequestCount = 0;
let _lastUserActivityTimestamp = Date.now();

/**
 * Detects whether a request is background polling (e.g. notifications, automation, health, periodic status)
 * which must NEVER count as user activity or reset the idle timer or suppress inactivity.
 */
export const isBackgroundRequest = (config: any): boolean => {
  if (!config) return false;
  if (config.isBackground === true) return true;
  const bgHeader =
    config.headers?.['X-Background-Request'] ||
    config.headers?.['x-background-request'];
  if (bgHeader === 'true' || bgHeader === true) return true;
  const url = String(config.url || '').toLowerCase();
  if (
    url.includes('/health') ||
    url.includes('/notifications') ||
    url.includes('/automation') ||
    url.includes('/poll')
  ) {
    return true;
  }
  return false;
};

export const isUserInitiatedRequest = (config: any): boolean => {
  if (!config) return false;
  if (config.isUserInitiated === true) return true;
  const userHeader =
    config.headers?.['X-User-Initiated'] ||
    config.headers?.['x-user-initiated'];
  if (userHeader === 'true' || userHeader === true) return true;
  return !isBackgroundRequest(config);
};

export const hasInFlightRequests = (): boolean => _inFlightRequestCount > 0;
export const isSaveInProgress = (): boolean => _saveRequestCount > 0;
export const getInFlightRequestCount = (): number => _inFlightRequestCount;

export const notifyUserActivity = () => {
  _lastUserActivityTimestamp = Date.now();
};

export const getLastUserActivityTimestamp = (): number => _lastUserActivityTimestamp;
export const setLastUserActivityTimestamp = (ts: number) => {
  _lastUserActivityTimestamp = ts;
};

export const isUserActiveRecently = (thresholdMs: number = 5 * 60 * 1000): boolean => {
  return Date.now() - _lastUserActivityTimestamp < thresholdMs;
};

/**
 * Decodes JWT payload without signature verification (safe client-side exp inspection).
 */
export function decodeJwtPayload(token: string | null | undefined): { exp?: number; sub?: string } | null {
  if (!token || typeof token !== 'string') return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch {
    return null;
  }
}

/**
 * Returns milliseconds until access token expiration, or null if no token/exp.
 */
export function getTimeUntilTokenExpiry(isPlatform?: boolean): number | null {
  const token = getAccessToken(isPlatform);
  if (!token) return null;
  const payload = decodeJwtPayload(token);
  if (!payload?.exp) return null;
  return payload.exp * 1000 - Date.now();
}

// Connection Status and Non-blocking Banner State
export type ConnectionStatus =
  | { state: 'connected' }
  | { state: 'reconnecting'; attempt: number; maxAttempts: number }
  | { state: 'offline'; message: string };

let _currentConnectionStatus: ConnectionStatus = { state: 'connected' };
const _connectionListeners = new Set<(status: ConnectionStatus) => void>();

export const getConnectionStatus = (): ConnectionStatus => _currentConnectionStatus;

export const setConnectionStatus = (status: ConnectionStatus) => {
  _currentConnectionStatus = status;
  _connectionListeners.forEach((fn) => {
    try {
      fn(status);
    } catch {}
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('crm:connection-status', { detail: status })
    );
  }
};

export const subscribeConnectionStatus = (fn: (status: ConnectionStatus) => void) => {
  _connectionListeners.add(fn);
  fn(_currentConnectionStatus);
  return () => {
    _connectionListeners.delete(fn);
  };
};

export const REFRESH_BACKOFF_DELAYS = [2000, 5000, 10000, 20000]; // 2s, 5s, 10s, 20s

// Attach token to every request and track in-flight requests (excluding background polling)
api.interceptors.request.use((config) => {
  const isBg = isBackgroundRequest(config);
  if (!isBg) {
    _inFlightRequestCount++;
    const method = (config.method || 'get').toUpperCase();
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      _saveRequestCount++;
    }
    notifyUserActivity();
  }

  const isPlatformReq =
    config.url?.startsWith('/platform') ||
    config.url?.startsWith('/platform-auth') ||
    isPlatformPath();

  // Requirement 6: Impersonated tab cannot call platform administration endpoints
  const isImpersonatingTab = typeof window !== 'undefined' && (
    sessionStorage.getItem('crm_tab_impersonating') === 'true' ||
    getImpersonationAccessToken() !== null
  );
  if (isImpersonatingTab && (config.url?.startsWith('/platform') || config.url?.startsWith('/platform-auth')) && !config.url?.includes('/impersonate') && config.url !== '/platform-auth/step-up') {
    const err = new Error('Cannot access platform administration endpoints while impersonating a company workspace. Exit impersonation first.');
    (err as any).response = { status: 403, data: { statusCode: 403, message: err.message, code: 'FORBIDDEN' } };
    return Promise.reject(err);
  }

  const token = getAccessToken(isPlatformReq);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  config.headers['X-Requested-With'] = 'XMLHttpRequest';
  const expectedUserId = getCurrentTabUserId();
  if (expectedUserId) {
    config.headers['X-Expected-User-Id'] = expectedUserId;
  }
  return config;
});

/**
 * Checks whether any session indicator exists for staff or platform portal:
 * - Cookie indicator: crm_session_active or crm_platform_session_active
 * - Fallback storage refresh token: crm_refresh_token_fb or platform_refresh_token_fb
 * - Persisted user: crm_user or crm_platform_user in localStorage/sessionStorage
 * - Tab user id: crm_tab_user_id or crm_tab_platform_user_id
 * - In-memory access token
 */
export const hasSessionIndicator = (isPlatform: boolean = false): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    const cookieName = isPlatform ? 'crm_platform_session_active' : 'crm_session_active';
    const hasCookie = typeof document !== 'undefined' && document.cookie.includes(cookieName);
    if (hasCookie) return true;

    const inMemoryToken = isPlatform ? _inMemoryPlatformToken : _inMemoryStaffToken;
    if (inMemoryToken) return true;

    const fallbackRefreshToken = getStoredRefreshToken(isPlatform);
    if (fallbackRefreshToken) return true;

    const userKey = isPlatform ? 'crm_platform_user' : 'crm_user';
    const tabUserKey = isPlatform ? 'crm_tab_platform_user_id' : 'crm_tab_user_id';
    const fbRefreshKey = isPlatform ? 'platform_refresh_token_fb' : 'crm_refresh_token_fb';

    if (typeof localStorage !== 'undefined') {
      if (localStorage.getItem(userKey) || localStorage.getItem(fbRefreshKey)) return true;
    }
    if (typeof sessionStorage !== 'undefined') {
      if (sessionStorage.getItem(userKey) || sessionStorage.getItem(tabUserKey) || sessionStorage.getItem(fbRefreshKey)) return true;
    }
  } catch {}
  return false;
};

// Helper to terminate session and navigate to index page on expired refresh
export const handleSessionExpired = (isPlatform: boolean = false) => {
  const hadSession = hasSessionIndicator(isPlatform);

  // If no session existed, do NOT make unnecessary or failing POST /auth/logout calls
  if (!hadSession) {
    return;
  }

  // Best-effort POST /auth/logout once with CSRF headers (never call legacy /api/logout)
  try {
    const logoutUrl = `${getApiBaseUrl()}/${isPlatform ? 'platform-auth' : 'auth'}/logout`;
    const uid = getCurrentTabUserId();
    axios.post(
      logoutUrl,
      uid ? { expectedUserId: uid } : {},
      {
        withCredentials: true,
        timeout: 3000,
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/json',
        },
      }
    ).catch(() => {});
  } catch {}

  if (isPlatform) {
    setPlatformAccessToken(null);
    setStoredRefreshToken(null, true);
    if (typeof document !== 'undefined') {
      document.cookie = 'crm_platform_session_active=; Path=/; Max-Age=0; SameSite=Lax';
    }
  } else {
    setStaffAccessToken(null);
    setStoredRefreshToken(null, false);
    if (typeof document !== 'undefined') {
      document.cookie = 'crm_session_active=; Path=/; Max-Age=0; SameSite=Lax';
    }
  }

  // Session ended: let the auth context sign out and redirect quietly (no message shown)
  if (typeof window !== 'undefined' && hadSession && !isPublicRoute(window.location.pathname)) {
    window.dispatchEvent(new CustomEvent('crm:session-expired', { detail: { isPlatform } }));
    return;
  }

  if (typeof window !== 'undefined' && !isPublicRoute(window.location.pathname)) {
    window.location.href = '/';
  }
};

// Singleton mutex promises for in-flight refresh requests (Staff and Platform)
let _activeStaffRefreshPromise: Promise<any> | null = null;
let _activePlatformRefreshPromise: Promise<any> | null = null;

/**
 * Resilient refresh runner:
 * - Only a definitive 401 or 403 from the refresh endpoint ends the session.
 * - Network errors, timeouts, 5xx, 429, and CORS errors KEEP the session.
 * - Retries up to 4 times with exponential backoff (2s, 5s, 10s, 20s).
 * - Broadcasts connection status for the non-blocking banner.
 * - If all retries fail, shows 'Cannot reach the server. Your work is still here.' with a Retry button without logging out.
 */
const executeResilientRefresh = async (isPlatform: boolean): Promise<any> => {
  // If there is no session indicator at all, do NOT make network requests to refresh
  if (!hasSessionIndicator(isPlatform)) {
    return Promise.reject({
      response: {
        status: 401,
        data: { message: 'No session indicator present' },
      },
    });
  }

  const maxRetries = 4;
  let lastError: any = null;
  const portal = isPlatform ? 'platform' : 'staff';

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) {
      const delay = REFRESH_BACKOFF_DELAYS[attempt - 1] ?? 20000;
      setConnectionStatus({
        state: 'reconnecting',
        attempt,
        maxAttempts: maxRetries,
      });
      await new Promise((r) => setTimeout(r, delay));
    }

    try {
      const expectedUserId = getCurrentTabUserId();
      const res = await acquireCrossTabRefreshLock(portal, expectedUserId, async () => {
        const refreshUrl = `${getApiBaseUrl()}/${isPlatform ? 'platform-auth' : 'auth'}/refresh`;
        const fallbackToken = getStoredRefreshToken(isPlatform);
        const payload: Record<string, any> = fallbackToken ? { refreshToken: fallbackToken } : {};
        if (expectedUserId) {
          payload.expectedUserId = expectedUserId;
        }

        return axios.post(
          refreshUrl,
          payload,
          {
            withCredentials: true,
            timeout: 60000,
            headers: {
              'X-Requested-With': 'XMLHttpRequest',
              'Content-Type': 'application/json',
              ...(expectedUserId ? { 'X-Expected-User-Id': expectedUserId } : {}),
            },
          }
        );
      });

      const data = res?.data;
      if (typeof window !== 'undefined' && data?.user) {
        if (expectedUserId && expectedUserId !== data.user.id) {
          const currentPath = window.location.pathname;
          if (!isPublicRoute(currentPath)) {
            if (isPlatform) {
              setPlatformAccessToken(null);
            } else {
              setStaffAccessToken(null);
            }
            clearTabSessionUser(isPlatform ? 'platform' : 'staff');
            const reqId = res?.headers?.['x-request-id'] || res?.config?.headers?.['X-Request-Id'] || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36));
            window.dispatchEvent(
              new CustomEvent('crm:session-conflict-reload', {
                detail: {
                  message: 'You signed in with another account in a different tab',
                  requestId: reqId,
                  expectedUserId,
                  incomingUserId: data.user.id,
                  portal: isPlatform ? 'platform' : 'staff',
                },
              })
            );
            const err = new Error('SESSION_CHANGED');
            (err as any).response = { status: 409, data: { code: 'SESSION_CHANGED', requestId: reqId } };
            throw err;
          }
        }
      }

      if (data?.accessToken) {
        if (isPlatform) {
          setPlatformAccessToken(data.accessToken);
        } else {
          setStaffAccessToken(data.accessToken);
        }
      }
      if (data?.refreshToken) {
        setStoredRefreshToken(data.refreshToken, isPlatform);
      }
      if (typeof window !== 'undefined' && data?.user && !getCurrentTabUserId(isPlatform)) {
        setCurrentTabUserId(data.user.id, isPlatform);
        if (isPlatform) {
          sessionStorage.setItem('crm_tab_platform_user_id', data.user.id);
          sessionStorage.setItem('crm_tab_platform_user_email', data.user.email);
          sessionStorage.setItem('crm_tab_portal', 'platform');
        } else {
          sessionStorage.setItem('crm_tab_user_email', data.user.email);
          sessionStorage.setItem('crm_tab_tenant_id', data.user.tenantId || '');
          sessionStorage.setItem('crm_tab_tenant_name', data.user.tenant?.name || '');
          sessionStorage.setItem('crm_tab_tenant_code', data.user.tenant?.code || '');
          sessionStorage.setItem('crm_tab_portal', 'staff');
        }
      }

      // Refresh succeeded: restore connected state
      setConnectionStatus({ state: 'connected' });
      return res;
    } catch (err: any) {
      lastError = err;
      const status = err?.response?.status;

      // 1. Session conflict: signed in with another account in another tab
      if (status === 409 && (err?.response?.data?.code === 'SESSION_CHANGED' || err?.response?.data?.message?.includes('Session changed'))) {
        if (isPlatform) {
          setPlatformAccessToken(null);
        } else {
          setStaffAccessToken(null);
        }
        clearTabSessionUser(isPlatform ? 'platform' : 'staff');
        if (typeof window !== 'undefined') {
          const currentPath = window.location.pathname;
          if (!isPublicRoute(currentPath)) {
            const reqId = err?.response?.data?.requestId || err?.response?.headers?.['x-request-id'] || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36));
            window.dispatchEvent(
              new CustomEvent('crm:session-conflict-reload', {
                detail: {
                  message: 'You signed in with another account in a different tab',
                  requestId: reqId,
                  portal: isPlatform ? 'platform' : 'staff',
                },
              })
            );
          }
        }
        throw err;
      }

      // 2. Definitive auth failure (401 ONLY) from refresh endpoint ends session. Never on 403.
      if (status === 401) {
        setConnectionStatus({ state: 'connected' });
        handleSessionExpired(isPlatform);
        throw err;
      }

      // 3. Transient error: network error, timeout, 5xx, 429, CORS error:
      // Keep the session alive and retry with backoff.
    }
  }

  // All 4 retries failed: show offline banner with Retry button, NEVER log out or navigate away
  setConnectionStatus({
    state: 'offline',
    message: 'Cannot reach the server. Your work is still here.',
  });

  throw lastError;
};

export const performStaffRefresh = async (): Promise<any> => {
  if (_activeStaffRefreshPromise) {
    return _activeStaffRefreshPromise;
  }

  _activeStaffRefreshPromise = executeResilientRefresh(false).finally(() => {
    _activeStaffRefreshPromise = null;
  });

  return _activeStaffRefreshPromise;
};

export const performPlatformRefresh = async (): Promise<any> => {
  if (_activePlatformRefreshPromise) {
    return _activePlatformRefreshPromise;
  }

  _activePlatformRefreshPromise = executeResilientRefresh(true).finally(() => {
    _activePlatformRefreshPromise = null;
  });

  return _activePlatformRefreshPromise;
};

/**
 * Triggers a manual connection retry when the user clicks 'Retry' on the offline banner.
 */
export const retryConnection = async (): Promise<any> => {
  const isPlatform = isPlatformPath();
  _activeStaffRefreshPromise = null;
  _activePlatformRefreshPromise = null;
  setConnectionStatus({
    state: 'reconnecting',
    attempt: 1,
    maxAttempts: 4,
  });

  const refreshPromise = isPlatform ? performPlatformRefresh() : performStaffRefresh();

  return refreshPromise
    .then((res) => {
      const newToken = res.data?.accessToken;
      processQueue(null, newToken);
      setConnectionStatus({ state: 'connected' });
      return res;
    })
    .catch((err) => {
      if (err?.response?.status !== 401 && err?.response?.status !== 403) {
        setConnectionStatus({
          state: 'offline',
          message: 'Cannot reach the server. Your work is still here.',
        });
      }
      throw err;
    });
};

/**
 * Proactive refresh: while the user is active, refreshes the access token ~2 minutes before it expires
 * using the existing cross-tab lock.
 */
export const checkAndPerformProactiveRefresh = async (): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  const isPlatform = isPlatformPath();
  const token = getAccessToken(isPlatform);
  if (!token) return false;

  const timeUntilExpiry = getTimeUntilTokenExpiry(isPlatform);
  if (timeUntilExpiry === null) return false;

  const PROACTIVE_LEAD_TIME_MS = 2 * 60 * 1000; // 2 minutes
  if (timeUntilExpiry > 0 && timeUntilExpiry <= PROACTIVE_LEAD_TIME_MS) {
    try {
      if (isPlatform) {
        await performPlatformRefresh();
      } else {
        await performStaffRefresh();
      }
      return true;
    } catch {
      return false;
    }
  }
  return false;
};

// Auth endpoints that should not trigger auto-refresh retry loop
const AUTH_NO_RETRY_URLS = [
  '/auth/login',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/2fa',
  '/platform-auth/login',
  '/platform-auth/logout',
];

// Auto-refresh queue and mutex
let _isRefreshing = false;
let _failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (error: any) => void;
  config?: any;
  wasRejectedWith401?: boolean;
}> = [];

const processQueue = (error: any, token: string | null = null) => {
  _failedQueue.forEach((item) => {
    if (error) {
      item.reject(error);
    } else if (token) {
      const method = (item.config?.method || 'get').toUpperCase();
      const isGet = method === 'GET';
      const was401 = Boolean(item.wasRejectedWith401 || item.config?._wasRejectedWith401);

      // Requirement 2: replay ONLY requests that were rejected with 401 before processing, and GET requests.
      if (isGet || was401) {
        item.resolve(token);
      } else {
        // For POST, PUT, PATCH and DELETE that failed with a network error or timeout:
        // Do not auto-replay! Show 'Not confirmed. Check before trying again' and keep form data.
        const unconfirmedError = new Error('Not confirmed. Check before trying again');
        (unconfirmedError as any).code = 'ERR_UNCONFIRMED_MUTATION';
        (unconfirmedError as any).userMessage = 'Not confirmed. Check before trying again';
        (unconfirmedError as any).isUnconfirmed = true;
        setConnectionStatus({
          state: 'offline',
          message: 'Not confirmed. Check before trying again',
        });
        item.reject(unconfirmedError);
      }
    }
  });
  _failedQueue = [];
};

// Auto-refresh on 401 and detection of identity change
api.interceptors.response.use(
  (res) => {
    const isBg = isBackgroundRequest(res?.config);
    if (!isBg) {
      _inFlightRequestCount = Math.max(0, _inFlightRequestCount - 1);
      const method = (res?.config?.method || 'get').toUpperCase();
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        _saveRequestCount = Math.max(0, _saveRequestCount - 1);
      }
      notifyUserActivity();
    }

    // Check for identity change ONLY on authenticated caller profile endpoints (/auth/me, /platform-auth/me)
    // General API responses (such as creating/editing another user) must NEVER be treated as session identity changes!
    const reqUrl = String(res?.config?.url || '');
    const isCallerProfileEndpoint = reqUrl.includes('/auth/me') || reqUrl.includes('/platform-auth/me');
    const incomingUser = isCallerProfileEndpoint ? (res?.data?.user || res?.data) : null;
    const incomingUserId = incomingUser?.id || null;

    if (incomingUserId) {
      const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';
      if (!isPublicRoute(currentPath)) {
        const isImpersonating = typeof window !== 'undefined' && (
          sessionStorage.getItem('crm_tab_impersonating') === 'true' ||
          getImpersonationAccessToken() !== null ||
          reqUrl.includes('/impersonate')
        );
        if (!isImpersonating) {
          const currentTabId = getCurrentTabUserId();
          if (currentTabId && currentTabId !== incomingUserId) {
            setStaffAccessToken(null);
            setPlatformAccessToken(null);
            clearTabSessionUser();
            const reqId = res.headers?.['x-request-id'] || res.config?.headers?.['X-Request-Id'] || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36));
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('crm:session-conflict-reload', {
                  detail: {
                    message: 'You signed in with another account in a different tab',
                    requestId: reqId,
                    expectedUserId: currentTabId,
                    incomingUserId: incomingUserId,
                  },
                })
              );
            }
          }
        }
      }
    }
    return res;
  },
  async (err) => {
    const isBg = isBackgroundRequest(err?.config);
    if (!isBg) {
      _inFlightRequestCount = Math.max(0, _inFlightRequestCount - 1);
      const method = (err?.config?.method || 'get').toUpperCase();
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        _saveRequestCount = Math.max(0, _saveRequestCount - 1);
      }
    }

    const original = err.config;
    const url: string = original?.url || '';
    const status = err.response?.status;

    // Trigger 4: Handle 409 Conflict: ONLY real SESSION_CHANGED triggers cross-tab logout.
    // Standard data / resource conflicts (unique constraints, duplicate entries) must NEVER log the user out!
    if (status === 409 && (
      err.response?.data?.code === 'SESSION_CHANGED' ||
      err.response?.data?.message?.includes('Session changed')
    )) {
      setStaffAccessToken(null);
      setPlatformAccessToken(null);
      clearTabSessionUser();
      const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';
      if (typeof window !== 'undefined' && !isPublicRoute(currentPath)) {
        const reqId = err.response?.data?.requestId || err.response?.headers?.['x-request-id'] || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36));
        window.dispatchEvent(
          new CustomEvent('crm:session-conflict-reload', {
            detail: {
              message: 'You signed in with another account in a different tab',
              requestId: reqId,
            },
          })
        );
      }
      return Promise.reject(err);
    }

    // Handle 401 directly on the refresh endpoints: session is permanently expired/invalidated. Never on 403.
    if (status === 401 && (url.includes('/auth/refresh') || url.includes('/platform-auth/refresh'))) {
      const isPlatform = url.includes('/platform-auth/refresh') || isPlatformPath();
      handleSessionExpired(isPlatform);
      return Promise.reject(err);
    }
    // Requirement 6: After any 403, dispatch event to refresh effective pages from /auth/me
    if (err.response?.status === 403) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('crm:page-access-revoked', {
            detail: {
              pageKey: err.response.data?.pageKey,
              message: 'Your access was changed',
            },
          }),
        );
      }
    }

    // Never retry credentials/login endpoints — let the caller handle error displays
    if (AUTH_NO_RETRY_URLS.some((p) => url.includes(p))) {
      return Promise.reject(err);
    }

    if (err.response?.status === 401 && !original._retry) {
      const isImpersonatingTab = typeof window !== 'undefined' && (
        sessionStorage.getItem('crm_tab_impersonating') === 'true' ||
        getImpersonationAccessToken() !== null
      );
      if (isImpersonatingTab) {
        return Promise.reject(err);
      }

      original._retry = true;

      const isPlatformReq =
        url.startsWith('/platform') ||
        url.startsWith('/platform-auth') ||
        isPlatformPath();

      original._wasRejectedWith401 = true;

      if (_isRefreshing) {
        return new Promise<string>((resolve, reject) => {
          _failedQueue.push({ resolve, reject, config: original, wasRejectedWith401: true });
        })
          .then((newToken) => {
            original.headers.Authorization = `Bearer ${newToken}`;
            return api(original);
          })
          .catch((queueErr) => {
            return Promise.reject(queueErr);
          });
      }

      _isRefreshing = true;

      const refreshPromise = isPlatformReq ? performPlatformRefresh() : performStaffRefresh();

      return refreshPromise
        .then((res) => {
          const newToken = res.data?.accessToken;
          processQueue(null, newToken);
          if (newToken) {
            original.headers.Authorization = `Bearer ${newToken}`;
          }
          return api(original);
        })
        .catch((refreshErr) => {
          if (refreshErr?.response?.status === 401) {
            processQueue(refreshErr, null);
            handleSessionExpired(isPlatformReq);
            return Promise.reject(refreshErr);
          }

          // For transient errors: keep the session and enqueue request to replay on reconnection
          return new Promise((resolve, reject) => {
            _failedQueue.push({
              resolve: (newToken: string) => {
                original.headers.Authorization = `Bearer ${newToken}`;
                resolve(api(original));
              },
              reject: (qErr: any) => reject(qErr),
              config: original,
              wasRejectedWith401: true,
            });
          });
        })
        .finally(() => {
          _isRefreshing = false;
        });
    }

    const reqMethod = (original?.method || err?.config?.method || 'get').toUpperCase();
    const cleanUrl = (url || '').split('?')[0];
    const requestId = err.response?.data?.requestId ||
      err.response?.headers?.['x-request-id'] ||
      original?.headers?.['X-Request-Id'] ||
      (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36));
    err.requestId = requestId;

    if (import.meta.env.DEV) {
      console.error(`[API Error] ${reqMethod} ${cleanUrl || '/'} -> Status: ${status || 'NETWORK_ERROR'} [Request ID: ${requestId}]`, err);
    }

    if (cleanUrl && !cleanUrl.includes('/client-errors') && typeof window !== 'undefined') {
      reportFailedApiCall(reqMethod, cleanUrl, status || 0, requestId);
    }

    const isNetworkOrTimeout =
      !err.response ||
      err.code === 'ECONNABORTED' ||
      err.message?.includes('timeout') ||
      err.message?.includes('Network Error');

    if (isNetworkOrTimeout && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(reqMethod)) {
      err.userMessage = 'Not confirmed. Check before trying again';
      err.isUnconfirmedMutation = true;
      setConnectionStatus({
        state: 'offline',
        message: 'Not confirmed. Check before trying again',
      });
    }

    return Promise.reject(err);
  },
);

const reportedErrorsCache = new Map<string, number>();

function reportFailedApiCall(method: string, path: string, status: number, requestId: string) {
  const now = Date.now();
  const dedupKey = `${method}:${path}:${status}`;
  const lastReported = reportedErrorsCache.get(dedupKey);

  // De-duplicate: ignore if same method + path + status within 10 seconds
  if (lastReported && now - lastReported < 10000) {
    return;
  }
  reportedErrorsCache.set(dedupKey, now);

  if (reportedErrorsCache.size > 100) {
    for (const [k, v] of reportedErrorsCache.entries()) {
      if (now - v > 60000) reportedErrorsCache.delete(k);
    }
  }

  const page = typeof window !== 'undefined' ? window.location.pathname.split('?')[0] : '';
  const cleanPath = (path || '/').split('?')[0].split('#')[0].trim() || '/';
  const message = `API call failed: ${method} ${cleanPath} -> Status ${status || 'NETWORK_ERROR'}`;
  const componentStack = `Method: ${method}, URL: ${cleanPath}, Status: ${status}, RequestId: ${requestId}, Page: ${page}`;

  try {
    fetch(`${getApiBaseUrl()}/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: requestId,
        method,
        status,
        route: cleanPath.substring(0, 500),
        page: page.substring(0, 100),
        message: message.substring(0, 255),
        componentStack: componentStack.substring(0, 500),
        buildVersion: import.meta.env.VITE_APP_VERSION || '1.0.0',
      }),
    }).catch(() => {});
  } catch {}
}

if (typeof window !== 'undefined') {
  (window as any).getConnectionStatus = getConnectionStatus;
  (window as any).setConnectionStatus = setConnectionStatus;
  (window as any).retryConnection = retryConnection;
  (window as any).performStaffRefresh = performStaffRefresh;
  (window as any).performPlatformRefresh = performPlatformRefresh;
  (window as any).checkAndPerformProactiveRefresh = checkAndPerformProactiveRefresh;
  (window as any).getTimeUntilTokenExpiry = getTimeUntilTokenExpiry;
  (window as any).hasInFlightRequests = hasInFlightRequests;
  (window as any).isSaveInProgress = isSaveInProgress;
  (window as any).notifyUserActivity = notifyUserActivity;
  (window as any).isBackgroundRequest = isBackgroundRequest;
  (window as any).isUserInitiatedRequest = isUserInitiatedRequest;
  (window as any).getLastUserActivityTimestamp = getLastUserActivityTimestamp;
  (window as any).setLastUserActivityTimestamp = setLastUserActivityTimestamp;
}

export default api;

export type ColdStartListener = (isWakingUp: boolean) => void;
const coldStartListeners: Set<ColdStartListener> = new Set();

export const subscribeColdStart = (listener: ColdStartListener) => {
  coldStartListeners.add(listener);
  return () => {
    coldStartListeners.delete(listener);
  };
};

const notifyColdStart = (isWakingUp: boolean) => {
  coldStartListeners.forEach((fn) => fn(isWakingUp));
};

export async function requestWithColdStartRetry<T>(
  requestFn: () => Promise<T>,
  options: { retries?: number; timeoutMs?: number } = {}
): Promise<T> {
  const retries = options.retries ?? 2;
  let lastError: any = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    let timer: NodeJS.Timeout | null = null;
    let isWaking = false;

    timer = setTimeout(() => {
      isWaking = true;
      notifyColdStart(true);
    }, 2500);

    try {
      const result = await requestFn();
      if (timer) clearTimeout(timer);
      if (isWaking) notifyColdStart(false);
      return result;
    } catch (err: any) {
      if (timer) clearTimeout(timer);
      if (isWaking) notifyColdStart(false);
      lastError = err;

      const isNetworkOrTimeout =
        !err.response ||
        err.code === 'ERR_NETWORK' ||
        err.code === 'ECONNABORTED' ||
        err.message?.includes('timeout') ||
        [502, 503, 504].includes(err.response?.status);

      if (isNetworkOrTimeout && attempt < retries) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      break;
    }
  }

  throw lastError;
}

// ─── Auth ────────────────────────────────────────────────────────────────────
/** Public email-first entry and self sign-up (7-day trial). */
export const signupApi = {
  identify: (email: string, website?: string) =>
    requestWithColdStartRetry(() => api.post('/auth/identify', { email, website }, { timeout: 60000 })),
  requestCode: (email: string, website?: string) => api.post('/auth/signup/request-code', { email, website }),
  verifyCode: (email: string, code: string) => api.post('/auth/signup/verify-code', { email, code }),
  complete: (body: {
    signupToken: string;
    name: string;
    phone: string;
    password: string;
    companyName: string;
    companyCode: string;
    state: string;
    gstin?: string;
    businessTypes?: string[];
    acceptTerms: boolean;
    website?: string;
  }) => api.post('/auth/signup', body, { timeout: 60000 }),
};

/** Platform administrators have their own session, with its own cookie: My account asks the platform side for it */
const authBase = () => (isPlatformPath() ? '/platform-auth' : '/auth');

export const authApi = {
  getHealth: () => api.get('/health'),
  getPlatformHealth: () => api.get('/health/platform'),
  getSchemaStatus: () => api.get('/health/schema'),
  login: (identifier: string, password: string, companyCode?: string, keepSignedIn?: boolean) =>
    requestWithColdStartRetry(() =>
      api.post('/auth/login', { identifier, password, companyCode, keepSignedIn }, { timeout: 60000 })
    ),
  selectCompany: (selectionToken: string, companyCode: string) =>
    api.post('/auth/login/select-company', { selectionToken, companyCode }),
  platformLogin: (email: string, password: string, keepSignedIn?: boolean) =>
    requestWithColdStartRetry(() =>
      api.post('/platform-auth/login', { email, password, keepSignedIn }, { timeout: 60000 })
    ),
  getPasswordPolicy: () => api.get('/auth/password-policy'),
  forgotPasswordStart: (lookup: string, companyCode?: string) =>
    requestWithColdStartRetry(() =>
      api.post('/auth/forgot-password/start', { lookup, companyCode }, { timeout: 30000 })
    ),
  forgotPasswordVerifyPhoneFlow: (flowId: string, phone: string) =>
    requestWithColdStartRetry(() =>
      api.post('/auth/forgot-password/verify-phone', { flowId, phone }, { timeout: 30000 })
    ),
  forgotPasswordVerifyEmailFlow: (flowId: string, email: string) =>
    requestWithColdStartRetry(() =>
      api.post('/auth/forgot-password/verify-email', { flowId, email }, { timeout: 30000 })
    ),
  forgotPasswordSendCode: (flowId: string) =>
    requestWithColdStartRetry(() =>
      api.post('/auth/forgot-password/send-code', { flowId }, { timeout: 60000 })
    ),
  forgotPasswordVerifyCodeFlow: (flowId: string, code: string) =>
    api.post('/auth/forgot-password/verify-code', { flowId, code }),
  forgotPasswordLookup: (identifier: string, companyCode?: string) =>
    requestWithColdStartRetry(() =>
      api.post('/auth/forgot-password/lookup', { identifier, companyCode }, { timeout: 30000 })
    ),
  forgotPasswordVerifyPhone: (lookupToken: string, phone: string) =>
    requestWithColdStartRetry(() =>
      api.post('/auth/forgot-password/verify-phone', { lookupToken, phone }, { timeout: 30000 })
    ),
  forgotPasswordRequest: (email: string, companyCode?: string, phone?: string, phoneVerifiedToken?: string) =>
    requestWithColdStartRetry(() =>
      api.post('/auth/forgot-password/request', { email, companyCode, phone, phoneVerifiedToken }, { timeout: 60000 })
    ),
  forgotPasswordVerify: (email: string, code: string) =>
    api.post('/auth/forgot-password/verify', { email, code }),
  forgotPasswordReset: (resetTicket: string, accountIds: string[], newPassword: string) =>
    api.post('/auth/forgot-password/reset', { resetTicket, accountIds, newPassword }),
  forgotPassword: (email: string, companyCode?: string) =>
    requestWithColdStartRetry(() =>
      api.post('/auth/forgot-password/request', { email, companyCode }, { timeout: 60000 })
    ),
  resetPassword: (token: string, newPassword: string) =>
    api.post('/auth/reset-password', { token, newPassword }),
  me: () => api.get('/auth/me'),
  checkCurrentSession: async () => {
    return axios.get(`${getApiBaseUrl()}/auth/session-probe`, {
      withCredentials: true,
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
  },
  getRecentSignIns: () => api.get('/auth/recent-signins'),
  getSessions: () => api.get(`${authBase()}/sessions`),
  revokeSession: (id: string) => api.delete(`/auth/sessions/${id}`),
  revokeOtherSessions: () => api.delete(`${authBase()}/sessions`),
  getActivity: () => api.get('/auth/activity'),
  reportSuspiciousActivity: () => api.post('/auth/security-alert/signout-and-reset', {}),
  requestEmailChangeOtp: (currentPassword: string, newEmail: string) =>
    api.post('/auth/profile/email/request-otp', { currentPassword, newEmail }),
  verifyEmailChangeOtp: (newEmail: string, code: string) =>
    api.post('/auth/profile/email/verify-otp', { newEmail, code }),
  requestPhoneChangeOtp: (currentPassword: string, newPhone: string) =>
    api.post('/auth/profile/phone/request-otp', { currentPassword, newPhone }),
  verifyPhoneChangeOtp: (newPhone: string, code: string) =>
    api.post('/auth/profile/phone/verify-otp', { newPhone, code }),
  requestPhoneVerificationOtp: (currentPassword: string) =>
    api.post('/auth/profile/phone/verify-existing/request-otp', { currentPassword }),
  verifyExistingPhoneOtp: (code: string) =>
    api.post('/auth/profile/phone/verify-existing/confirm', { code }),
  refresh: () => performStaffRefresh(),
  logout: (expectedUserId?: string) => {
    const uid = expectedUserId || getCurrentTabUserId() || undefined;
    setStoredRefreshToken(null, false);
    return api.post('/auth/logout', { expectedUserId: uid });
  },
  logoutAll: (expectedUserId?: string) => {
    const uid = expectedUserId || getCurrentTabUserId() || undefined;
    setStoredRefreshToken(null, false);
    setStoredRefreshToken(null, true);
    return api.post('/auth/logout-all', { expectedUserId: uid });
  },
  updateProfile: (data: { name?: string; phone?: string; photoUrl?: string }) =>
    api.patch('/auth/profile', data),
  changePassword: (currentPass: string, newPass: string, logoutOthers?: boolean) =>
    api.post('/auth/change-password', { currentPass, newPass, logoutOthers: logoutOthers ?? true }),
  // 2-Step Verification
  verifyTwoFactor: (data: { loginTicket: string; code: string; trustDevice?: boolean }) =>
    api.post('/auth/login/verify-2fa', data),
  sendTwoFactorEmail: (data: { loginTicket: string }) =>
    api.post('/auth/login/send-2fa-email', data),
  getTwoFactorStatus: () => api.get(`${authBase()}/2fa/status`),
  setupTwoFactor: (data?: { currentPassword?: string; setupToken?: string }) => {
    const token = data?.setupToken;
    return api.post(`${authBase()}/2fa/setup`, data || {}, {
      headers: token ? { 'x-setup-token': token } : undefined,
    });
  },
  sendSetupEmailCode: (setupToken?: string) => {
    return api.post('/auth/2fa/setup/send-email-code', { setupToken }, {
      headers: setupToken ? { 'x-setup-token': setupToken } : undefined,
    });
  },
  verifySetupEmailCode: (data: { code: string; setupToken?: string }) => {
    const token = data?.setupToken;
    return api.post('/auth/2fa/setup/verify-email-code', data, {
      headers: token ? { 'x-setup-token': token } : undefined,
    });
  },
  enableTwoFactor: (data: { code: string; setupToken?: string; trustDevice?: boolean }) => {
    const token = data?.setupToken;
    return api.post(`${authBase()}/2fa/enable`, data, {
      headers: token ? { 'x-setup-token': token } : undefined,
    });
  },
  regenerateBackupCodes: (data: { currentPassword?: string; currentPass?: string; code: string }) =>
    api.post('/auth/2fa/backup-codes/regenerate', data),
  disableTwoFactor: (data: { currentPassword?: string; currentPass?: string; code: string }) =>
    api.post('/auth/2fa/disable', data),
  getTrustedDevices: () => api.get('/auth/devices/trusted'),
  revokeTrustedDevice: (id: string) => api.delete(`/auth/devices/trusted/${id}`),
  revokeAllTrustedDevices: () => api.delete('/auth/devices/trusted'),
};

// ─── Platform Auth ───────────────────────────────────────────────────────────
export const platformAuthApi = {
  login: (email: string, password: string, keepSignedIn?: boolean) =>
    requestWithColdStartRetry(() =>
      api.post('/platform-auth/login', { email, password, keepSignedIn }, { timeout: 60000 })
    ),
  verifyTwoFactor: (data: { loginTicket: string; code: string; trustDevice?: boolean }) =>
    api.post('/platform-auth/verify-2fa', data),
  sendTwoFactorEmail: (data: { loginTicket: string }) =>
    api.post('/platform-auth/send-2fa-email', data),
  getTwoFactorStatus: () => api.get('/platform-auth/2fa/status'),
  setupTwoFactor: (data?: { currentPassword?: string; setupToken?: string }) => {
    const token = data?.setupToken;
    return api.post('/platform-auth/2fa/setup', data || {}, {
      headers: token ? { 'x-setup-token': token } : undefined,
    });
  },
  sendSetupEmailCode: (setupToken?: string) => {
    return api.post('/platform-auth/2fa/setup/send-email-code', { setupToken }, {
      headers: setupToken ? { 'x-setup-token': setupToken } : undefined,
    });
  },
  verifySetupEmailCode: (data: { code: string; setupToken?: string }) => {
    const token = data?.setupToken;
    return api.post('/platform-auth/2fa/setup/verify-email-code', data, {
      headers: token ? { 'x-setup-token': token } : undefined,
    });
  },
  enableTwoFactor: (data: { code: string; setupToken?: string; trustDevice?: boolean }) => {
    const token = data?.setupToken;
    return api.post('/platform-auth/2fa/enable', data, {
      headers: token ? { 'x-setup-token': token } : undefined,
    });
  },
  me: () => api.get('/platform-auth/me'),
  checkCurrentSession: async () => {
    return axios.get(`${getApiBaseUrl()}/platform-auth/session-probe`, {
      withCredentials: true,
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
  },
  refresh: () => performPlatformRefresh(),
  logout: (expectedUserId?: string) => {
    const uid = expectedUserId || getCurrentTabUserId() || undefined;
    setStoredRefreshToken(null, true);
    return api.post('/platform-auth/logout', { expectedUserId: uid });
  },
};

// ─── Platform Multi-Tenant Master Portal ──────────────────────────────────────
export const platformApi = {
  listTenants: (includeDeactivated?: boolean) =>
    api.get('/platform/tenants', { params: includeDeactivated ? { includeDeactivated: 'true' } : undefined }),
  getTenant: (id: string) => api.get(`/platform/tenants/${id}`),
  getTenantRowCounts: (id: string) => api.get(`/platform/tenants/${id}/row-counts`),
  createTenant: (data: any) => api.post('/platform/tenants', data),
  updateTenant: (id: string, data: any) => api.put(`/platform/tenants/${id}`, data),
  deleteTenant: (id: string) => api.delete(`/platform/tenants/${id}`),
  permanentDeleteTenant: (id: string, data: { confirmCode: string; stepUpToken?: string }) =>
    api.delete(`/platform/tenants/${id}/permanent`, {
      data,
      headers: data.stepUpToken ? { 'x-step-up-token': data.stepUpToken } : undefined,
    }),
  impersonateTenant: (id: string) => api.post(`/platform/tenants/${id}/impersonate`),
  resetAdminPassword: (id: string, data?: { newPassword?: string; sendEmail?: boolean; mustResetPassword?: boolean; appUrl?: string; adminEmail?: string; adminPhone?: string }) =>
    api.post(`/platform/tenants/${id}/reset-admin-password`, data || {}),
  listTenantUsers: (tenantId: string) => api.get(`/platform/tenants/${tenantId}/users`),
  addTenantUser: (tenantId: string, data: any) => api.post(`/platform/tenants/${tenantId}/users`, data),
  deleteTenantUser: (tenantId: string, userId: string) => api.delete(`/platform/tenants/${tenantId}/users/${userId}`),
  listAdmins: () => api.get('/platform/admins'),
  createAdmin: (data: any) => api.post('/platform/admins', data),
  toggleAdminActive: (id: string, isActive?: boolean) => api.patch(`/platform/admins/${id}/toggle-active`, { isActive }),
  resetAdminUserPassword: (id: string) => api.post(`/platform/admins/${id}/reset-password`),
  deleteAdmin: (id: string) => api.delete(`/platform/admins/${id}`),
  setAdminAccess: (id: string, access: 'owner' | 'support' | 'sales' | 'technical') => api.patch(`/platform/admins/${id}/access`, { access }),
  getSystemInfo: () => api.get('/platform/system-info'),
  getMailStatus: () => api.get('/platform/mail-status'),
  sendMailTest: () => api.post('/platform/mail-test'),
  getRecentSignIns: () => api.get('/platform/recent-signins'),
  listAuditLogs: (params?: {
    page?: number;
    limit?: number;
    startDate?: string;
    endDate?: string;
    actor?: string;
    action?: string;
    tenantCode?: string;
    outcome?: string;
    search?: string;
    category?: string;
  }) => api.get('/platform/audit-logs', { params }),
  getAuditLogDetail: (id: string) => api.get(`/platform/audit-logs/${id}`),
  verifyAuditIntegrity: () => api.get('/platform/audit-logs/verify'),
  exportAuditLogs: (params?: any, stepUpToken?: string) =>
    api.get('/platform/audit-logs/export', {
      params,
      responseType: 'blob',
      headers: stepUpToken ? { 'x-step-up-token': stepUpToken } : undefined,
    }),
  exitImpersonation: (tenantId: string) => api.post(`/platform/tenants/${tenantId}/impersonate-exit`),
};

// ─── Dashboard ───────────────────────────────────────────────────────────────
export const dashboardApi = {
  getKpis: (range?: string) => api.get('/dashboard/kpis', { params: range ? { range } : undefined }),
  completeActivity: (id: string) => api.patch('/dashboard/activities/' + id + '/complete'),
  getConversion: () => api.get('/dashboard/conversion'),
  getLeadsAnalytics: (range?: string) => api.get('/dashboard/analytics/leads', { params: range ? { range } : undefined }),
  getQuotesAnalytics: (range?: string) => api.get('/dashboard/analytics/quotes', { params: range ? { range } : undefined }),
  getOrdersAnalytics: (range?: string) => api.get('/dashboard/analytics/orders', { params: range ? { range } : undefined }),
  getReceivablesAnalytics: () => api.get('/dashboard/analytics/receivables'),
  getOverdueAnalytics: () => api.get('/dashboard/analytics/overdue'),
  getActivityAnalytics: (range?: string) => api.get('/dashboard/analytics/activity', { params: range ? { range } : undefined }),
};

// ─── Notifications & Email Log ───────────────────────────────────────────────
export const notificationsApi = {
  list: (params?: Record<string, any>) => api.get('/notifications', { params }),
  syncGoDaddy: () => api.post('/notifications/sync-godaddy'),
  postInboundReply: (data: any) => api.post('/notifications/inbound-email', data),
  requestCompanySetup: (data?: { documentType?: string; missingFields?: string[] }) =>
    api.post('/notifications/request-company-setup', data || {}),
  requestAccess: (data: { pageKey?: string; pageLabel?: string; reason?: string }) =>
    api.post('/notifications/request-access', data),
};

// ─── Leads ───────────────────────────────────────────────────────────────────
/** What the CRM does by itself with leads */
export const flowsApi = {
  list: () => api.get('/flows'),
  create: (data: Record<string, any>) => api.post('/flows', data),
  update: (id: string, data: Record<string, any>) => api.patch(`/flows/${id}`, data),
  setOn: (id: string, on: boolean) => api.post(`/flows/${id}/switch`, { on }),
  remove: (id: string) => api.delete(`/flows/${id}`),
  runs: (id: string) => api.get(`/flows/${id}/runs`),
  history: (page: number, problems?: boolean) => api.get('/flows/history', { params: { page, ...(problems ? { problems: 1 } : {}) } }),
  tryOut: (data: { steps: any[]; leadId?: string }) => api.post('/flows/try', data),
  testEmail: (data: { subject: string; body: string }) => api.post('/flows/test-email', data),
};

/** What was saved before, to fill the next form */
export const rememberApi = { all: () => api.get('/remember') };

/** Inventory > Project items */
export const projectItemsApi = {
  list: () => api.get('/project-items'),
  get: (id: string) => api.get(`/project-items/${id}`),
  save: (data: Record<string, any>) => api.post('/project-items', data),
  remove: (id: string, product: string) => api.post(`/project-items/${id}/remove`, { product }),
  buy: (id: string) => api.post(`/project-items/${id}/buy`),
};

/** Numbers and lists for the detail pages in Settings */
export const leadSourcesApi = {
  overview: (source: string, page: number) => api.get(`/lead-sources/${source}`, { params: { page } }),
  sentMail: (page: number, failed?: boolean) => api.get('/sent-mail', { params: { page, ...(failed ? { failed: 1 } : {}) } }),
};

export const leadsApi = {
  getPipelineBoard: (params?: Record<string, any>) => api.get('/leads/pipeline-board', { params }),
  list: (params?: Record<string, any>) => api.get('/leads', { params }),
  get: (id: string) => api.get(`/leads/${id}`),
  create: (data: any) => api.post('/leads', data),
  createLead: (data: any) => api.post('/leads', data),
  update: (id: string, data: any) => api.patch(`/leads/${id}`, data),
  remove: (id: string) => api.delete(`/leads/${id}`),
  updateStatus: (id: string, data: any) => api.patch(`/leads/${id}/status`, data),
  addActivity: (id: string, data: any) => api.post(`/leads/${id}/activities`, data),
  shareLead: (id: string, targetUserId: string) => api.post(`/leads/${id}/share`, { targetUserId }),
  previewSpreadsheet: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post('/leads/import-preview', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  previewJson: (records: any[]) => api.post('/leads/import-preview-json', { records }),
  commitImport: (records: any[]) => api.post('/leads/import-commit', { records }),
};

// ─── Orders ──────────────────────────────────────────────────────────────────
export const ordersApi = {
  list: (params?: Record<string, any>) => api.get('/orders', { params }),
  getDispatchable: () => api.get<{ items: Array<{ id: string; orderNumber: string; customerName: string; status: string; destination?: string }> }>('/orders/dispatchable'),
  get: (id: string) => api.get(`/orders/${id}`),
  create: (data: any) => api.post('/orders', data),
  update: (id: string, data: any) => api.patch(`/orders/${id}`, data),
  updateStatus: (id: string, data: any) => api.patch(`/orders/${id}/status`, data),
  listShipments: (params?: Record<string, any>) => api.get('/orders/shipments/list', { params }),
  createShipment: (data: any) => api.post('/orders/shipments', data),
  updateShipmentStatus: (id: string, status: string) =>
    api.patch(`/orders/shipments/${id}/status`, { status }),
  updateShipment: (id: string, data: any) =>
    api.patch(`/orders/shipments/${id}`, data),
  verifyLiveTrackingUrl: (data: { trackingUrl?: string; courierName?: string; trackingNumber?: string }) =>
    api.post('/orders/shipments/verify-live-url', data),
  syncShipmentTracking: (id: string) => api.post(`/orders/shipments/${id}/sync-tracking`),
  getShipmentLiveTimeline: (id: string) => api.get(`/orders/shipments/${id}/live-timeline`),
  listUnbilledCourierCharges: (supplierId?: string) =>
    api.get('/orders/shipments/courier-charges/unbilled', { params: supplierId ? { supplierId } : {} }),
  createCourierBill: (data: { supplierId: string; invoiceNumber: string; invoiceDate?: string; shipmentIds: string[]; grandTotal?: number; gstRate?: number; notes?: string }) =>
    api.post('/orders/shipments/courier-bill', data),
  recordPayment: (id: string, data: any) => api.post(`/orders/${id}/payments`, data),
};

// ─── Quotations ───────────────────────────────────────────────────────────────
export const quotationsApi = {
  list: (params?: Record<string, any>) => api.get('/quotations', { params }),
  get: (id: string) => api.get(`/quotations/${id}`),
  create: (data: any) => api.post('/quotations', data),
  update: (id: string, data: any) => api.patch(`/quotations/${id}`, data),
  updateStatus: (id: string, status: string) => api.patch(`/quotations/${id}/status`, { status }),
  remove: (id: string) => api.delete(`/quotations/${id}`),
  convertToOrder: (id: string) => api.post(`/quotations/${id}/convert-to-order`),
};

// ─── Inventory ───────────────────────────────────────────────────────────────
export const inventoryApi = {
  getStock: (params?: Record<string, any>) => api.get('/inventory/stock', { params }),
  getItems: (params?: Record<string, any>) => api.get('/inventory/items', { params }),
  getItem: (id: string) => api.get(`/inventory/items/${id}`),
  deleteItem: (id: string) => api.delete(`/inventory/items/${id}`),
  setItemPhoto: (id: string, data: string) => api.patch(`/inventory/items/${id}/photo`, { data }),
  bulkItems: (data: Record<string, any>) => api.post('/inventory/items/bulk', data),
  stockAction: (data: Record<string, any>) => api.post('/inventory/stock-actions', data),
  getHistory: (params?: Record<string, any>) => api.get('/inventory/history', { params }),
  getStockChecks: () => api.get('/inventory/stock-checks'),
  resolveStockCheck: (id: string, quantity: number) => api.post(`/inventory/stock-checks/${id}`, { quantity }),
  /** Products: items with a parts list */
  getProductLists: () => api.get('/inventory/assemblies'),
  /** A list of names: new items are added, codes are made by the server */
  findDuplicates: () => api.get('/inventory/duplicates'),
  suggestItem: (name: string, category?: string) => api.get('/inventory/suggest', { params: { name, category: category || '' }, isBackground: true } as any),
  categoryFixes: () => api.get('/inventory/category-fixes'),
  fixCategories: (changes: { id: string; category: string }[]) => api.post('/inventory/category-fixes', { changes }),
  mergeItems: (keepId: string, mergeIds: string[]) => api.post('/inventory/duplicates/merge', { keepId, mergeIds }),
  checkList: (data: { rows: { reference?: string; name?: string; value?: string; package?: string; remark?: string; quantity?: number }[]; boards?: number }) => api.post('/inventory/check-list', data),
  applyCheckedList: (data: { project?: string; addToBuyList?: boolean; lines: ({ skuId: string; buy: number } | { create: { name: string; category: string; packageType?: string }; buy: number })[] }) => api.post('/inventory/check-list/apply', data),
  savePartsList: (data: { kind: 'materials' | 'product'; productId?: string; productName?: string; rows: { skuId?: string; name?: string; category?: string; unit?: string; quantity?: number }[] }) => api.post('/inventory/parts-list', data),
  saveProductParts: (id: string, parts: { skuId: string; quantity: number }[]) => api.put(`/inventory/assemblies/${id}`, { parts }),
  makeProduct: (id: string, data: Record<string, any>) => api.post(`/inventory/assemblies/${id}/make`, data),
  getBuyList: () => api.get('/inventory/buy-list'),
  addToBuyList: (lines: { skuId: string; project?: string; quantity: number }[]) => api.post('/inventory/buy-list', { lines }),
  setBuyQuantity: (id: string, quantity: number) => api.patch(`/inventory/buy-list/${id}`, { quantity }),
  removeFromBuyList: (id: string) => api.post(`/inventory/buy-list/${id}/remove`),
  clearBuyList: () => api.post('/inventory/buy-list/clear'),
  updateWarehouse: (id: string, data: any) => api.patch(`/inventory/warehouses/${id}`, data),
  recordMovement: (data: any) => api.post('/inventory/movements', data),
  getReorderAlerts: () => api.get('/inventory/reorder-alerts'),
  getWarehouses: () => api.get('/inventory/warehouses'),
  createWarehouse: (data: any) => api.post('/inventory/warehouses', data),
  getSkus: (search?: string) => api.get('/inventory/skus', { params: { search } }),
  getSku: (id: string) => api.get(`/inventory/skus/${id}`),
  createSku: (data: any) => api.post('/inventory/skus', data),
  updateSku: (id: string, data: any) => api.patch(`/inventory/skus/${id}`, data),
  deleteSku: (id: string) => api.delete(`/inventory/skus/${id}`),
  bulkDeleteSkus: (ids: string[], confirmation: string, company: string, count?: number) =>
    api.post('/inventory/skus/bulk-delete', { ids, confirmation, company, count: count ?? ids.length }),
  importCsv: (file: File, warehouseCode?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post('/inventory/import-csv', fd, {
      params: { warehouseCode },
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  importSpreadsheetFile: (file: File, warehouseCode?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post('/inventory/import-csv', fd, {
      params: { warehouseCode },
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  importJson: (records: any[], warehouseCode?: string) =>
    api.post('/inventory/import-json', { records, warehouseCode }),
  importSpreadsheetJson: (records: any[], warehouseCode?: string) =>
    api.post('/inventory/import-json', { records, warehouseCode }),
  getTransfers: (params?: Record<string, any>) => api.get('/inventory/transfers', { params }),
  getTransfersSummary: () => api.get('/inventory/transfers/summary'),
  initiateTransfer: (data: any) => api.post('/inventory/transfers', data),
  receiveTransfer: (id: string) => api.patch(`/inventory/transfers/${id}/receive`),
  cancelTransfer: (id: string) => api.patch(`/inventory/transfers/${id}/cancel`),
  getProjectStock: (params?: Record<string, any>) => api.get('/inventory/project-stock', { params }),
  getProjectStockSummary: () => api.get('/inventory/project-stock/summary'),
  createProjectStock: (data: any) => api.post('/inventory/project-stock', data),
  createProjectStockPosition: (data: any) => api.post('/inventory/project-stock', data),
  updateProjectStock: (id: string, data: any) => api.patch(`/inventory/project-stock/${id}`, data),
  updateProjectStockPosition: (id: string, data: any) => api.patch(`/inventory/project-stock/${id}`, data),
  deleteProjectStock: (id: string) => api.delete(`/inventory/project-stock/${id}`),
  deleteProjectStockPosition: (id: string) => api.delete(`/inventory/project-stock/${id}`),
  bulkImportProjectStock: (rows: any[]) => api.post('/inventory/project-stock/bulk', { rows }),
  // No defaults: the caller must pass the typed company phrase and the user's current password
  clearAll: (confirmPhrase: string, password: string) =>
    api.post('/inventory/clear-all', { confirmPhrase, password }),
  getProducts: () => api.get('/inventory/products'),
  seedProducts: () => api.post('/inventory/seed-products'),
  getDashboard: () => api.get('/inventory/dashboard'),
  uploadPurchaseDocument: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post('/inventory/purchase-documents/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  getSupplierPurchases: (supplierId: string) => api.get(`/inventory/suppliers/${supplierId}/purchases`),
  getPurchaseBills: (params?: Record<string, any>) => api.get('/inventory/purchase-bills', { params }),
  getPurchaseBill: (id: string) => api.get(`/inventory/purchase-bills/${id}`),
  createPurchaseBill: (data: any) => api.post('/inventory/purchase-bills', data),
  updatePurchaseBill: (id: string, data: any) => api.patch(`/inventory/purchase-bills/${id}`, data),
  cancelPurchaseBill: (id: string, reason?: string) => api.post(`/inventory/purchase-bills/${id}/cancel`, { reason }),
  checkBillPayment: (id: string, paid: boolean) => api.post(`/inventory/purchase-bills/${id}/payment-check`, { paid }),
  getBillFormData: () => api.get('/inventory/purchase-bills/form-data'),
  bulkEditComponents: (data: {
    items?: Array<{ id: string; skuId?: string; updates: Record<string, any> }>;
    ids?: string[];
    skuIds?: string[];
    updates?: Record<string, any>;
    rowUpdates?: any[];
  }) => api.post('/inventory/bulk-edit', data),
};

// ─── Suppliers ────────────────────────────────────────────────────────────────
export const suppliersApi = {
  list: (params?: Record<string, any>) => api.get('/suppliers', { params }),
  get: (id: string) => api.get(`/suppliers/${id}`),
  create: (data: any) => api.post('/suppliers', supplierBody(data, false)),
  update: (id: string, data: any) => api.patch(`/suppliers/${id}`, supplierBody(data, true)),
  delete: (id: string) => api.delete(`/suppliers/${id}`),
};

/** A blank optional box means "not given": the server checks any text it is sent, so '' failed as a bad name or phone.
 *  On a change, a box emptied on purpose clears the saved value. */
function supplierBody(data: Record<string, any>, editing: boolean) {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (typeof v === 'string' && !v.trim() && k !== 'name') {
      if (editing) out[k] = null;
      continue;
    }
    out[k] = v;
  }
  return out;
}

// ─── Invoices ─────────────────────────────────────────────────────────────────
export const invoicesApi = {
  list: (params?: Record<string, any>) => api.get('/invoices', { params }),
  get: (id: string) => api.get(`/invoices/${id}`),
  getNextNumber: (docType?: string, prefix?: string) =>
    api.get('/invoices/generate-number', { params: { docType, prefix } }),
  createDirect: (data: any) => api.post('/invoices/create-direct', data),
  /** What a document can become, and what is left of it */
  convertView: (id: string) => api.get(`/invoices/${id}/convert`),
  update: (id: string, data: any) => api.patch(`/invoices/${id}`, data),
  generateFromOrder: (orderId: string, data?: any) =>
    api.post(`/invoices/order/${orderId}/generate`, data),
  voidInvoice: (id: string, reason: string, reversePayments = false) =>
    api.patch(`/invoices/${id}/void`, { reason, reversePayments }),
  linkCustomer: (id: string, customerId?: string) =>
    api.patch(`/invoices/${id}/link-customer`, { customerId }),
  bulkLinkCustomer: (invoiceIds: string[], customerId: string) =>
    api.post(`/invoices/bulk-link-customer`, { invoiceIds, customerId }),
  recordPayment: (id: string, data: any) => api.post(`/invoices/${id}/payments`, data),
  /** A 30-day link to a purchase order's PDF, for the supplier on WhatsApp */
  shareLink: (id: string) => api.post(`/invoices/${id}/share-link`),
  emailInvoice: (id: string, data?: { recipientEmail?: string; customNote?: string; templateType?: string }) =>
    api.post(`/invoices/${id}/email`, data || {}),
  downloadPdf: (
    id: string,
    options?: { templateType?: string; copyLabel?: string; paperSize?: string; disposition?: string; letterhead?: string; mono?: string } | string,
  ) => {
    const params = typeof options === 'string' ? { templateType: options } : options || {};
    return api.get(`/invoices/${id}/pdf`, {
      params,
      responseType: 'blob',
    });
  },
  previewPdf: (
    data: any,
    options?: { templateType?: string; copyLabel?: string; paperSize?: string },
  ) =>
    api.post('/invoices/preview-pdf', data, {
      params: options || {},
      responseType: 'blob',
    }),
  getCompanyProfile: () => api.get('/invoices/company-profile'),
  getCompanyProfileCompleteness: (params?: { isSez?: boolean; docType?: string }) =>
    api.get('/invoices/company-profile/completeness', { params }),
  getSignatorySettings: () => api.get('/invoices/settings/signatory'),
  updateSignatorySettings: (data: {
    signatoryName?: string;
    signatoryDesignation?: string;
    signatureImage?: string | null;
    stampImage?: string | null;
  }) => api.post('/invoices/settings/signatory', data),
  getSeriesAudit: () => api.get('/invoices/series-audit'),
  getPrinters: () =>
    api.get<{
      printers: Array<{ deviceId: string; name: string; paperSizes?: string[] }>;
      defaultPrinter: { deviceId: string; name: string } | null;
    }>('/invoices/printers'),
  directPrintToPrinter: (
    id: string,
    data: {
      printerName?: string;
      copies?: number;
      copyType?: string;
      templateType?: string;
      paperSize?: string;
    },
  ) =>
    api.post<{
      success: boolean;
      message: string;
      printer: string;
      copies: number;
    }>(`/invoices/${id}/print-direct`, data),
};

// ─── Company Branding & Settings ───────────────────────────────────────────────
export const brandingApi = {
  inventoryMode: () => api.get('/settings/inventory-mode'),
  saveInventoryMode: (mode: string) => api.put('/settings/inventory-mode', { mode }),
  saveBusiness: (data: { businessTypes: string[]; hiddenPages: string[] }) => api.put('/settings/business', data),
  get: (tenantId?: string) => api.get('/settings/branding', { params: tenantId ? { tenantId } : undefined }),
  update: (data: {
    companyDisplayName?: string;
    companyPhone?: string;
    companyLogoUrl?: string | null;
    portalLogoUrl?: string | null;
  }) => api.post('/settings/branding', data),
  getProfile: () => api.get('/settings/company-profile'),
  updateProfile: (data: any) => api.post('/settings/company-profile', data),
  uploadLogo: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post<{ success: boolean; message: string; logoUrl: string }>('/settings/branding/logo', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  uploadStamp: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post<{ success: boolean; message: string; stampUrl: string }>('/settings/branding/stamp', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  deleteStamp: () => {
    return api.delete<{ success: boolean; message: string }>('/settings/branding/stamp');
  },
  getPortalLogoUrl: () => `${getApiBaseUrl()}/settings/branding/portal-logo`,
  uploadFavicon: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post<{ success: boolean; message: string; faviconUrl: string }>('/settings/branding/favicon', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
};

export const mailAccountsApi = {
  list: () => api.get('/settings/mail-accounts'),
  create: (data: any) => api.post('/settings/mail-accounts', data),
  update: (id: string, data: any) => api.put(`/settings/mail-accounts/${id}`, data),
  delete: (id: string) => api.delete(`/settings/mail-accounts/${id}`),
  detect: (email: string) => api.post('/settings/mail-accounts/detect', { email }),
  test: (data: {
    id?: string;
    email?: string;
    smtpHost?: string;
    smtpPort?: number;
    encryption?: 'starttls' | 'ssl';
    smtpUser?: string;
    smtpPass?: string;
    sendTestEmail?: boolean;
  }) => api.post('/settings/mail-accounts/test', data),
  domainHealth: (id: string) => api.get(`/settings/mail-accounts/${id}/domain-health`),
};

export const webFormApi = {
  getSettings: () => api.get('/settings/web-form'),
  updateSettings: (data: any) => api.put('/settings/web-form', data),
  getWebhookConfig: () => api.get('/webhooks/config'),
  regenerateKey: () => api.post('/webhooks/regenerate-key'),
};

// ─── Companies / Accounts ─────────────────────────────────────────────────────
export const companiesApi = {
  list: (params?: Record<string, any>) => api.get('/companies', { params }),
  get: (id: string) => api.get(`/companies/${id}`),
  create: (data: any) => api.post('/companies', data),
  update: (id: string, data: any) => api.patch(`/companies/${id}`, data),
  delete: (id: string) => api.delete(`/companies/${id}`),
  archive: (id: string) => api.post(`/companies/${id}/archive`),
  unarchive: (id: string) => api.post(`/companies/${id}/unarchive`),
  registerAndLink: (data: { name: string; gstin?: string; phone?: string; email?: string; address?: string; city?: string; state?: string }) =>
    api.post('/companies/register-and-link', data),
  merge: (data: { sourceCompanyId: string; targetCompanyId: string }) =>
    api.post('/companies/merge', data),
  getUnifiedCustomers: (params?: { search?: string; includeArchived?: boolean }) =>
    api.get('/companies/unified-customers', { params }),
};

// ─── Users & Team Management ──────────────────────────────────────────────────
export const usersApi = {
  list: (params?: Record<string, any>) => api.get('/users', { params }),
  getAssignees: () => api.get<Array<{ id: string; name: string; email: string; role: string }>>('/users/assignees'),
  get: (id: string) => api.get(`/users/${id}`),
  create: (data: any) => api.post('/users', data),
  update: (id: string, data: any) => api.patch(`/users/${id}`, data),
  resetCredentials: (id: string) => api.post(`/users/${id}/reset-credentials`),
  sendResetCode: (id: string) => api.post(`/users/${id}/send-reset-code`),
  revokeSessions: (id: string) => api.post(`/users/${id}/revoke-sessions`),
  resetTwoFactor: (id: string) => api.post(`/users/${id}/reset-2fa`),
  extendTwoFactorGrace: (
    id: string,
    days?: number,
    adminPasswordOrCreds?: string | { adminPassword?: string; adminTotp?: string },
    adminTotp?: string
  ) => {
    let payload: any = { days: days || 7 };
    if (typeof adminPasswordOrCreds === 'object' && adminPasswordOrCreds !== null) {
      payload = { ...payload, ...adminPasswordOrCreds };
    } else {
      if (adminPasswordOrCreds) payload.adminPassword = adminPasswordOrCreds;
      if (adminTotp) payload.adminTotp = adminTotp;
    }
    return api.post(`/users/${id}/extend-2fa-grace`, payload);
  },
  unlock: (id: string) => api.post(`/users/${id}/unlock`),
  forceResetAllPasswords: () => api.post('/users/force-reset-all'),
  toggleActive: (id: string, isActive: boolean) =>
    api.patch(`/users/${id}/toggle-active`, { isActive }),
  delete: (id: string) => api.delete(`/users/${id}`),
  downloadTemplate: () => api.get('/users/template-csv', { responseType: 'blob' }),
  importPreview: (records: any[]) => api.post('/users/import-preview', { records }),
  importCommit: (records: any[]) => api.post('/users/import-commit', { records }),
  getUserAccess: (id: string) => api.get(`/users/${id}/access`),
  updateUserAccess: (id: string, pages: string[], homePage?: string | null) =>
    api.put(`/users/${id}/access`, { pages, homePage }),
  resetUserAccess: (id: string) => api.delete(`/users/${id}/access`),
  runMigrationDryRun: () => api.post('/users/migration-dry-run'),
  getAccessTemplates: () => api.get('/users/access-templates'),
  createAccessTemplate: (data: { name: string; description?: string; pages: string[] }) =>
    api.post('/users/access-templates', data),
  updateAccessTemplate: (templateId: string, data: { name: string; description?: string; pages: string[] }) =>
    api.put(`/users/access-templates/${templateId}`, data),
  deleteAccessTemplate: (templateId: string) =>
    api.delete(`/users/access-templates/${templateId}`),
};

// ─── Audit ───────────────────────────────────────────────────────────────────
export const auditApi = {
  getLogs: (params?: Record<string, any>) => api.get('/audit-logs', { params }),
};

// ─── Daily Activities ─────────────────────────────────────────────────────────
export const projectsApi = {
  list: () => api.get('/projects'),
  options: () => api.get('/projects/options'),
  people: () => api.get('/projects/people'),
  get: (id: string) => api.get(`/projects/${id}`),
  create: (data: any) => api.post('/projects', data),
  update: (id: string, data: any) => api.patch(`/projects/${id}`, data),
  archive: (id: string) => api.post(`/projects/${id}/archive`),
  restore: (id: string) => api.post(`/projects/${id}/restore`),
  merge: (id: string, intoId: string) => api.post(`/projects/${id}/merge`, { intoId }),
  remove: (id: string) => api.delete(`/projects/${id}`),
  link: (id: string, kind: string, number: string) => api.post(`/projects/${id}/documents`, { kind, number }),
  unlink: (id: string, kind: string, documentId: string) => api.post(`/projects/${id}/documents/remove`, { kind, id: documentId }),
  addTask: (id: string, data: any) => api.post(`/projects/${id}/tasks`, data),
  updateTask: (id: string, taskId: string, data: any) => api.patch(`/projects/${id}/tasks/${taskId}`, data),
  removeTask: (id: string, taskId: string) => api.delete(`/projects/${id}/tasks/${taskId}`),
  /** Items and products to choose from */
  items: () => api.get('/projects/items'),
  parts: (id: string) => api.get(`/projects/${id}/parts`),
  addParts: (id: string, lines: { skuId?: string; skuCode?: string; quantity: number; group?: string }[], mode: 'add' | 'set' = 'add') => api.post(`/projects/${id}/parts`, { lines, mode }),
  addProduct: (id: string, data: { skuId: string; quantity: number; group?: string }) => api.post(`/projects/${id}/parts/from-product`, data),
  copyParts: (id: string, fromId: string) => api.post(`/projects/${id}/parts/copy`, { fromId }),
  changePart: (id: string, partId: string, data: { quantity?: number; group?: string }) => api.patch(`/projects/${id}/parts/${partId}`, data),
  removeParts: (id: string, ids: string[]) => api.post(`/projects/${id}/parts/remove`, { ids }),
  moveStock: (id: string, data: Record<string, any>) => api.post(`/projects/${id}/parts/stock`, data),
  buyMissing: (id: string) => api.post(`/projects/${id}/parts/buy`),
  templates: () => api.get('/projects/templates'),
  saveTemplate: (data: { projectId?: string; name: string; replace?: boolean; type?: string; tasks?: { title: string; day: number | null }[] }) => api.post('/projects/templates', data),
  removeTemplate: (templateId: string) => api.post(`/projects/templates/${templateId}/remove`),
  useTemplate: (id: string, templateId: string) => api.post(`/projects/${id}/template`, { templateId }),
  /** Invoices to make, what ends soon, open support requests */
  toDo: () => api.get('/projects/to-do'),
  moneyOverview: () => api.get('/projects/money'),
  staffCosts: () => api.get('/projects/staff-costs'),
  saveStaffCost: (data: { userId: string; perHour: number | null; fromDay: string }) => api.put('/projects/staff-costs', data),
  money: (id: string) => api.get(`/projects/${id}/money`),
  addCharges: (id: string, charges: Record<string, any>[]) => api.post(`/projects/${id}/charges`, { charges }),
  changeCharge: (id: string, chargeId: string, data: Record<string, any>) => api.patch(`/projects/${id}/charges/${chargeId}`, data),
  removeCharge: (id: string, chargeId: string) => api.post(`/projects/${id}/charges/${chargeId}/remove`),
  chargeDone: (id: string, chargeId: string, done: boolean) => api.post(`/projects/${id}/charges/${chargeId}/done`, { done }),
  chargeInvoiceValues: (id: string, chargeId: string, period: string) => api.get(`/projects/${id}/charges/${chargeId}/invoice`, { params: { period } }),
  settleCharge: (id: string, chargeId: string, data: { period: string; invoiceId?: string; skip?: boolean }) => api.post(`/projects/${id}/charges/${chargeId}/invoice`, data),
  unskipCharge: (id: string, chargeId: string, period: string) => api.post(`/projects/${id}/charges/${chargeId}/unskip`, { period }),
  setChargeable: (id: string, entryId: string, chargeable: boolean) => api.patch(`/projects/${id}/hours/${entryId}`, { chargeable }),
  support: (id: string) => api.get(`/projects/${id}/support`),
  addRequest: (id: string, data: Record<string, any>) => api.post(`/projects/${id}/support`, data),
  changeRequest: (id: string, requestId: string, data: Record<string, any>) => api.patch(`/projects/${id}/support/${requestId}`, data),
  removeRequest: (id: string, requestId: string) => api.post(`/projects/${id}/support/${requestId}/remove`),
  addRenewal: (id: string, data: Record<string, any>) => api.post(`/projects/${id}/renewals`, data),
  changeRenewal: (id: string, renewalId: string, data: Record<string, any>) => api.patch(`/projects/${id}/renewals/${renewalId}`, data),
  renew: (id: string, renewalId: string, data: { endDay: string; charge?: boolean }) => api.post(`/projects/${id}/renewals/${renewalId}/renew`, data),
  removeRenewal: (id: string, renewalId: string) => api.post(`/projects/${id}/renewals/${renewalId}/remove`),
  content: (id: string) => api.get(`/projects/${id}/content`),
  addContent: (id: string, data: Record<string, any>) => api.post(`/projects/${id}/content`, data),
  changeContent: (id: string, contentId: string, data: Record<string, any>) => api.patch(`/projects/${id}/content/${contentId}`, data),
  removeContent: (id: string, contentId: string) => api.post(`/projects/${id}/content/${contentId}/remove`),
  savePackage: (id: string, lines: { kind: string; perMonth: number }[]) => api.put(`/projects/${id}/package`, { lines }),
  approvalLink: (id: string, action: 'make' | 'renew' | 'stop') => api.post(`/projects/${id}/approval-link${action === 'make' ? '' : `/${action}`}`),
  report: (id: string, data: { month: string; note?: string }) => api.post(`/projects/${id}/report`, data, { responseType: 'blob' }),
  campaigns: (id: string) => api.get(`/projects/${id}/campaigns`),
  addCampaign: (id: string, data: Record<string, any>) => api.post(`/projects/${id}/campaigns`, data),
  changeCampaign: (id: string, campaignId: string, data: Record<string, any>) => api.patch(`/projects/${id}/campaigns/${campaignId}`, data),
  removeCampaign: (id: string, campaignId: string) => api.post(`/projects/${id}/campaigns/${campaignId}/remove`),
  saveFigures: (id: string, rows: Record<string, any>[]) => api.post(`/projects/${id}/campaigns/figures`, { rows }),
  removeFigure: (id: string, figureId: string) => api.post(`/projects/${id}/campaigns/figures/${figureId}/remove`),
  files: (id: string) => api.get(`/projects/${id}/files`),
  addFile: (id: string, file: File, contentId?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post(`/projects/${id}/files`, fd, { params: contentId ? { contentId } : undefined, headers: { 'Content-Type': 'multipart/form-data' } });
  },
  removeFile: (id: string, fileId: string) => api.post(`/projects/${id}/files/${fileId}/remove`),
};

/** The customer's approval page. The secret in the link is the only key. */
export const publicApprovalApi = {
  page: (token: string) => api.get(`/public-approval/${encodeURIComponent(token)}`),
  file: (token: string, fileId: string) => fetchPrivateFile(`/public-approval/${encodeURIComponent(token)}/files/${fileId}`),
  answer: (token: string, contentId: string, data: { answer: 'approve' | 'change'; name: string; note?: string }) => api.post(`/public-approval/${encodeURIComponent(token)}/${contentId}`, data),
};

export const activitiesApi = {
  listProjects: () => api.get('/activities/projects'),
  createProject: (data: { name: string; description?: string; status?: string }) =>
    api.post('/activities/projects', data),
  updateProject: (id: string, data: { name?: string; description?: string; status?: string }) =>
    api.put(`/activities/projects/${id}`, data),
  deleteProject: (id: string) => api.delete(`/activities/projects/${id}`),

  getAssignableUsers: () => api.get('/activities/assignable-users'),
  assignMembers: (projectId: string, memberIds: string[]) =>
    api.post(`/activities/projects/${projectId}/assign`, { memberIds }),

  // Typed daily work rows. The server sets the person (you) and the date (today, India time).
  listEntries: (params: { projectId?: string; from?: string; to?: string; userId?: string; mine?: boolean }) =>
    api.get('/activities/entries', {
      params: { ...params, mine: params.mine === undefined ? undefined : String(params.mine) },
    }),
  createEntry: (projectId: string, data: { workDone: string; hours: number; status?: string; remarks?: string; chargeable?: boolean; requestId?: string }) =>
    api.post(`/activities/projects/${projectId}/entries`, data),
  /** Your own row for today in your own folder; the project is optional. */
  createMyEntry: (data: { workDone: string; hours: number; status?: string; remarks?: string; projectId?: string }) =>
    api.post('/activities/entries', data),
  updateEntry: (id: string, data: { workDone?: string; hours?: number; status?: string; remarks?: string }) =>
    api.put(`/activities/entries/${id}`, data),
  deleteEntry: (id: string) => api.delete(`/activities/entries/${id}`),

  // Earlier Excel uploads: read-only now
  listLogs: (projectId: string) => api.get(`/activities/projects/${projectId}/logs`),
  deleteLog: (projectId: string, logId: string) =>
    api.delete(`/activities/projects/${projectId}/logs/${logId}`),
};

// ─── Webhooks & Ingestion Configuration ─────────────────────────────────────
/** The company's own WhatsApp account */
export const whatsappApi = {
  status: () => api.get('/whatsapp'),
  connect: (data: { phoneNumberId: string; wabaId: string; token?: string; appSecret?: string; pin?: string }) => api.post('/whatsapp/connect', data),
  setLimit: (dailyLimit: number) => api.patch('/whatsapp/limit', { dailyLimit }),
  saveAppSecret: (appSecret: string) => api.post('/whatsapp/app-secret', { appSecret }),
  disconnect: () => api.delete('/whatsapp'),
  check: () => api.post('/whatsapp/check'),
  received: (since: string) => api.get('/whatsapp/received', { params: { since }, isBackground: true } as any),
  templates: () => api.get('/whatsapp/templates'),
  test: (data: { to: string; name: string; language: string; values: string[] }) => api.post('/whatsapp/test', data),
  log: (page: number, failed?: boolean) => api.get('/whatsapp/log', { params: { page, ...(failed ? { failed: 1 } : {}) } }),
  talk: (leadId: string) => api.get(`/whatsapp/lead/${leadId}`),
  reply: (leadId: string, text: string) => api.post(`/whatsapp/lead/${leadId}`, { text }),
};

export const webhooksApi = {
  newVerifyToken: () => api.post('/webhooks/verify-token'),
  getConfig: () => api.get('/webhooks/config'),
  regenerateKey: () => api.post('/webhooks/regenerate-key'),
  getInquiryInfo: (key?: string) => api.get(key ? `/webhooks/inquiry-info/${key}` : '/webhooks/inquiry-info'),
  testHandshake: (data?: { url?: string; verifyToken?: string }) => api.post('/webhooks/test-handshake', data || {}),
  getDeliveries: () => api.get('/webhooks/deliveries'),
  getIndiaMartToken: () => api.get('/webhooks/indiamart-token'),
  regenerateIndiaMartToken: () => api.post('/webhooks/regenerate-indiamart-token'),
  saveMetaCredentials: (data: { pageAccessToken?: string; wabaId?: string; phoneNumberId?: string }) =>
    api.post('/webhooks/save-meta-credentials', data),
};

// ─── Party Ledger & Statements ─────────────────────────────────────────────
export interface LedgerParty {
  partyId: string;
  partyType: "customer" | "supplier";
  partyName: string;
  partyGstin?: string | null;
  partyEmail?: string | null;
  partyPhone?: string | null;
  closingBalance: number;
  balanceSide: "dr" | "cr" | "Dr" | "Cr";
  advanceAmount?: number;
  outstandingAmount?: number;
  hasOverdue?: boolean;
  hasPostedInvoices?: boolean;
  isUnlinked?: boolean;
  unlinkedCount?: number;
  isDemo?: boolean;
  source?: string;
  ageing?: {
    current: number;
    days31to60?: number;
    days61to90?: number;
    over90?: number;
    days30?: number;
    days60?: number;
    days90Plus?: number;
    total?: number;
  };
}

export interface LedgerOpenBill {
  documentId: string;
  documentNumber: string;
  documentType: string;
  date: string;
  dueDate: string;
  totalAmount: number;
  balanceDue: number;
  daysOverdue: number;
}

export interface LedgerStatementRow {
  id?: string;
  entryDate: string;
  particulars: string;
  voucherType: string;
  voucherNo: string;
  debit: number;
  credit: number;
  runningBalance: number;
  runningSide: "dr" | "cr";
  isOpening?: boolean;
  isClosing?: boolean;
  reversalOfId?: string | null;
}

export interface LedgerStatementResponse {
  party: {
    partyType: "customer" | "supplier";
    partyId: string;
    name: string;
    partyName?: string;
    gstin?: string;
    partyGstin?: string;
    email?: string;
    partyEmail?: string;
    phone?: string;
    partyPhone?: string;
    address?: string;
    creditPeriod?: number;
  };
  financialYear: string;
  fromDate: string;
  toDate: string;
  openingBalance: number;
  openingSide: "dr" | "cr";
  entries: LedgerStatementRow[];
  totals: {
    totalDebit: number;
    totalCredit: number;
  };
  closingBalance: number;
  closingSide: "dr" | "cr";
  lockedUntil: string | null;
  openBills?: LedgerOpenBill[];
  ageing?: {
    current: number;
    days30: number;
    days60: number;
    days90Plus: number;
    total: number;
  };
  availableFinancialYears?: string[];
  alternativeFyWithEntries?: string | null;
  explanation?: {
    openBillsTotal: number;
    openBillsCount: number;
    unallocatedAdvancesTotal: number;
    unallocatedAdvancesCount: number;
    deductionsTotal: number;
    deductionsCount: number;
    finalBalance: number;
    balanceSide: "dr" | "cr";
    plainText: string;
  };
}

export const ledgerApi = {
  getParties: (partyType: "customer" | "supplier", search?: string) =>
    api.get<LedgerParty[]>("/ledger/parties", { params: { partyType, search } }),
  getOpenDocuments: (partyType: "customer" | "supplier", partyId: string) =>
    api.get<Array<{
      documentId: string;
      documentNumber: string;
      documentType: string;
      date: string;
      dueDate?: string;
      totalAmount: number;
      balanceDue: number;
      referenceNo?: string;
    }>>("/ledger/open-documents", { params: { partyType, partyId } }),
  getStatement: (params: { partyType: "customer" | "supplier"; partyId: string; financialYear?: string; fromDate?: string; toDate?: string }) =>
    api.get<LedgerStatementResponse>("/ledger/statement", { params }),
  getLock: () => api.get<{ lockedUntil: string | null }>("/ledger/lock"),
  getUnlinkedInvoices: () =>
    api.get<Array<{
      id: string;
      invoiceNumber: string;
      invoiceDate: string;
      dueDate?: string;
      docType: string;
      customerName: string;
      customerGstin?: string | null;
      totalAmount: number;
      balanceDue: number;
      paymentStatus: string;
      reason: string;
    }>>("/ledger/unlinked-invoices"),
  getPartySourceReport: () => api.get<{
    totalCustomers: number;
    totalSuppliers: number;
    totalParties: number;
    bySource: Record<string, number>;
    byCreatedBy: Record<string, number>;
    byCreatedAt: Record<string, number>;
  }>("/ledger/party-source-report"),
  recordPayment: (data: {
    partyType: "customer" | "supplier";
    partyId: string;
    paymentDate: string;
    amount: number;
    paymentMethod?: string;
    referenceNumber?: string;
    reference?: string;
    notes?: string;
    autoAllocate?: boolean;
    allocations?: Array<{ documentId: string; amount: number }>;
    confirmDuplicate?: boolean;
  }) => api.post("/ledger/payments", data),
  recordManualEntry: (data: {
    partyType: "customer" | "supplier";
    partyId: string;
    entryDate: string;
    voucherType: string;
    voucherNo?: string;
    debit?: number;
    credit?: number;
    particulars: string;
    financialYear?: string;
    confirmOpening?: boolean;
  }) => api.post("/ledger/entries", data),
  setLockDate: (data: { lockedUntil: string | null; notes?: string }) =>
    api.post("/ledger/lock", data),
  rebuildHistory: (dryRun: boolean = false) =>
    api.post("/ledger/rebuild-history", { dryRun }),
  downloadPdf: (params: { partyType: "customer" | "supplier"; partyId: string; financialYear?: string; fromDate?: string; toDate?: string }) =>
    api.get("/ledger/statement/pdf", { params, responseType: "blob" }),
};

// ─── Single Payment Service & Document Chain ───────────────────────────────
export const paymentsApi = {
  record: (data: any, config?: any) => api.post("/payments", data, config),
  allocate: (id: string, data: { invoiceId: string; amount?: number }) => api.post(`/payments/${id}/allocate`, data),
  reverse: (id: string, reason: string) => api.post("/payments/" + id + "/reverse", { reason }),
  getRelated: (type: string, id: string, config?: any) => api.get("/documents/" + type + "/" + id + "/related", config),
  getCustomerAccountSummary: (customerId: string) => api.get("/customers/" + customerId + "/account-summary"),
  checkIdempotency: (key: string) => api.get(`/payments/idempotency/${encodeURIComponent(key)}`),
  getReceipt: (id: string) => api.get(`/payments/${id}/receipt`),
  sendReceiptEmail: (id: string, recipientEmail: string) => api.post(`/payments/${id}/email`, { recipientEmail }),
};

export const bankAccountsApi = {
  getAll: (includeInactive = false) => api.get(`/settings/bank-accounts${includeInactive ? '?includeInactive=true' : ''}`),
  getOne: (id: string) => api.get(`/settings/bank-accounts/${id}`),
  create: (data: any) => api.post('/settings/bank-accounts', data),
  update: (id: string, data: any) => api.put(`/settings/bank-accounts/${id}`, data),
  setDefault: (id: string) => api.patch(`/settings/bank-accounts/${id}/default`),
  setDocumentDefault: (id: string) => api.patch(`/settings/bank-accounts/${id}/document-default`),
  deactivate: (id: string) => api.patch(`/settings/bank-accounts/${id}/deactivate`),
  activate: (id: string) => api.patch(`/settings/bank-accounts/${id}/activate`),
};

export const systemErrorsApi = {
  getErrors: (params?: { page?: number; limit?: number; search?: string; tenantId?: string }) =>
    api.get('/admin/system-errors', { params }),
  reportClientError: (data: any) =>
    api.post('/client-errors', data),
};

/** Feedback to the makers of the CRM: people read only their own; the platform team reads all */
export const feedbackApi = {
  mine: () => api.get('/feedback'),
  unread: () => api.get('/feedback/unread', { isBackground: true } as any),
  open: (id: string) => api.get(`/feedback/${id}`),
  send: (data: { kind: string; text: string; page?: string; photo?: string; urgent?: boolean; helperAsked?: string[]; helperShown?: string[] }) => api.post('/feedback', data),
  answer: (id: string, text: string) => api.post(`/feedback/${id}/messages`, { text }),
};

export const platformFeedbackApi = {
  list: (params: { status?: string; kind?: string; tenantId?: string; search?: string; page?: number }) => api.get('/platform/feedback', { params }),
  newCount: () => api.get('/platform/feedback/new-count', { isBackground: true } as any),
  read: (id: string) => api.get(`/platform/feedback/${id}`),
  write: (id: string, text: string, internal: boolean) => api.post(`/platform/feedback/${id}/messages`, { text, internal }),
  setStatus: (id: string, status: string) => api.patch(`/platform/feedback/${id}`, { status }),
  notes: (id: string, data: { summary?: string; next?: string; nextAt?: string }) => api.patch(`/platform/feedback/${id}/notes`, data),
};

/** Asking for access and deciding on it (Settings > Access requests) */
export const accessRequestsApi = {
  list: () => api.get('/access-requests'),
  count: () => api.get('/access-requests/count', { isBackground: true } as any),
  ask: (data: { pageKey: string; pageLabel?: string; reason?: string }) => api.post('/access-requests', data),
  cancel: (id: string) => api.post(`/access-requests/${id}/cancel`),
  accept: (id: string, data: { note?: string; mode?: string; hours?: number } = {}) => api.post(`/access-requests/${id}/accept`, data),
  decline: (id: string, data: { note?: string } = {}) => api.post(`/access-requests/${id}/decline`, data),
  extra: () => api.get('/access-requests/extra'),
  removeExtra: (userId: string, pageKey: string) => api.delete(`/access-requests/extra/${userId}/${pageKey}`),
};

/** The CRM team asks a company to let it in */
export const platformAccessRequestsApi = {
  latest: (tenantId: string) => api.get(`/platform/access-requests/${tenantId}`),
  ask: (tenantId: string, data: { problem: string; mode: string; hours: number }) => api.post(`/platform/access-requests/${tenantId}`, data),
};

/** Book a time with the CRM team (Settings > Help) */
export const bookingsApi = {
  status: () => api.get('/support-bookings/status', { isBackground: true } as any),
  slots: () => api.get('/support-bookings/slots'),
  mine: () => api.get('/support-bookings'),
  book: (data: { startsAt: string; way: string; phone?: string; problem: string; feedbackId?: string }) => api.post('/support-bookings', data),
  cancel: (id: string) => api.post(`/support-bookings/${id}/cancel`),
};

/** All bookings and the booking hours (platform team, Feedback > Bookings) */
export const platformBookingsApi = {
  list: (when: string) => api.get('/platform/bookings', { params: { when } }),
  change: (id: string, data: { status?: string; link?: string; teamNote?: string }) => api.patch(`/platform/bookings/${id}`, data),
  hours: () => api.get('/platform/bookings/hours'),
  setHours: (data: { days: number[]; from: number; to: number }) => api.put('/platform/bookings/hours', data),
};

/** New companies, trials, call notes and website demo requests (platform team) */
export const signupsApi = {
  list: (days: number) => api.get('/platform/signups', { params: { days } }),
  demoRequests: (days: number) => api.get('/platform/signups/demo-requests', { params: { days } }),
  notes: (tenantId: string) => api.get(`/platform/signups/${tenantId}/notes`),
  addNote: (tenantId: string, data: { text: string; nextCallAt?: string }) => api.post(`/platform/signups/${tenantId}/notes`, data),
};

/** The platform Home page and the page of one company */
export const overviewApi = {
  home: () => { const d = new Date(); d.setHours(0, 0, 0, 0); return api.get('/platform/overview', { params: { dayStart: d.toISOString() } }); },
  company: (id: string) => api.get(`/platform/overview/companies/${id}`),
  search: (q: string) => api.get('/platform/overview/search', { params: { q } }),
};
