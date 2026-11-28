const REFRESH_KEY = 'sr_refresh_token';
const DEVICE_KEY = 'sr_device_token';

// Access token is stored in memory only.
let accessToken = null;

// Identifies the current authentication lifecycle.
let sessionGeneration = 0;

// Handle browsers that restrict storage access.
function safeStorage(operation) {
  try {
    return operation();
  } catch {
    return null;
  }
}

// Get the current session generation.
export function getSessionGeneration() {
  return sessionGeneration;
}

// Check whether a request belongs to the current session.
export function isCurrentSession(generation) {
  return generation === sessionGeneration;
}

// Access token
export function getAccessToken() {
  return accessToken;
}

export function setAccessToken(token) {
  accessToken = token || null;
}

// Refresh token
export function getRefreshToken() {
  return safeStorage(() =>
    sessionStorage.getItem(REFRESH_KEY)
  );
}

export function setRefreshToken(token) {
  return safeStorage(() => {
    if (token) {
      sessionStorage.setItem(REFRESH_KEY, token);
    } else {
      sessionStorage.removeItem(REFRESH_KEY);
    }
  });
}

// Trusted device token
export function getDeviceToken() {
  return safeStorage(() =>
    localStorage.getItem(DEVICE_KEY)
  );
}

export function setDeviceToken(token) {
  return safeStorage(() => {
    if (token) {
      localStorage.setItem(DEVICE_KEY, token);
    } else {
      localStorage.removeItem(DEVICE_KEY);
    }
  });
}

// Save tokens without changing the session generation.
// Used when refreshing an existing session.
export function saveSession(session) {
  setAccessToken(session.accessToken);
  setRefreshToken(session.refreshToken);

  if (session.deviceToken) {
    setDeviceToken(session.deviceToken);
  }
}

// Start a new authentication lifecycle.
export function startSession(session) {
  sessionGeneration += 1;
  saveSession(session);
}

// Clear authentication tokens and invalidate old requests.
export function clearSession() {
  sessionGeneration += 1;

  setAccessToken(null);
  setRefreshToken(null);
}

// Remove trusted device information.
export function clearTrustedDevice() {
  setDeviceToken(null);
}