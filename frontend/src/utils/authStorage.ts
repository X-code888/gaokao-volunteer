const TOKEN_KEY = 'auth:token';
const USER_INFO_KEY = 'auth:userInfo';
const LEGACY_TOKEN_KEY = 'token';
const LEGACY_USER_INFO_KEY = 'userInfo';

function parseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function migrateLegacyAuthSession<T = unknown>() {
  const existingToken = sessionStorage.getItem(TOKEN_KEY);

  if (!existingToken) {
    const legacyToken = localStorage.getItem(LEGACY_TOKEN_KEY);
    const legacyUserInfo = localStorage.getItem(LEGACY_USER_INFO_KEY);
    if (legacyToken) sessionStorage.setItem(TOKEN_KEY, legacyToken);
    if (legacyUserInfo) sessionStorage.setItem(USER_INFO_KEY, legacyUserInfo);
  }

  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem(LEGACY_USER_INFO_KEY);

  return {
    token: getAuthToken(),
    userInfo: getStoredUserInfo<T>(),
  };
}

export function getAuthToken(): string {
  return sessionStorage.getItem(TOKEN_KEY) || '';
}

export function getStoredUserInfo<T = unknown>(): T | null {
  return parseJson<T>(sessionStorage.getItem(USER_INFO_KEY));
}

export function setAuthSession<T>(token: string, userInfo: T) {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_INFO_KEY, JSON.stringify(userInfo));
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem(LEGACY_USER_INFO_KEY);
}

export function setStoredUserInfo<T>(userInfo: T) {
  sessionStorage.setItem(USER_INFO_KEY, JSON.stringify(userInfo));
  localStorage.removeItem(LEGACY_USER_INFO_KEY);
}

export function clearStoredUserInfo() {
  sessionStorage.removeItem(USER_INFO_KEY);
  localStorage.removeItem(LEGACY_USER_INFO_KEY);
}

export function clearAuthSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_INFO_KEY);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem(LEGACY_USER_INFO_KEY);
}

export function getAuthHeaders(): HeadersInit {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}
