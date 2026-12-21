import { getDevRole } from './devRole.js';

import {
  getAccessToken,
  getRefreshToken,
  saveSession,
  clearSession,
  getSessionGeneration,
  isCurrentSession,
} from './session.js';

const BASE =
  import.meta.env.VITE_API_URL || 'http://localhost:4000';

// Development bypass must never run in a production build.
export const DEV_BYPASS =
  import.meta.env.DEV &&
  import.meta.env.VITE_DEV_BYPASS_AUTH === 'true';

// Standard API error format.
export class ApiError extends Error {
  constructor(status, code, message, details, errorId) {
    super(message);

    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.errorId = errorId;
  }
}

// Notify AuthContext when a session expires.
let onSessionLost = () => {};

export function setSessionLostHandler(handler) {
  onSessionLost = handler || (() => {});
}

// Parse backend responses.
async function parseResponse(response) {
  if (response.status === 204) {
    return null;
  }

  try {
    return await response.json();
  } catch {
    return null;
  }
}

// Convert backend errors into ApiError.
function toError(response, data) {
  const error = data?.error;
  const message = error?.message || 'Something went wrong.';

  return new ApiError(
    response.status,
    error?.code || 'SERVER_ERROR',
    // A server error shows its ID wherever a page shows the message
    error?.errorId ? `${message} (Error ID: ${error.errorId})` : message,
    error?.details,
    error?.errorId
  );
}

// Build URL with query parameters.
function buildUrl(path, params) {
  const url = new URL(path, BASE);

  if (url.origin !== new URL(BASE).origin) {
    throw new ApiError(
      0,
      'INVALID_URL',
      'Invalid API destination.'
    );
  }

  Object.entries(params || {}).forEach(([key, value]) => {
    if (
      value !== undefined &&
      value !== null &&
      value !== ''
    ) {
      url.searchParams.set(key, value);
    }
  });

  return url.toString();
}

// Handle network failures.
async function sendRequest(url, options) {
  try {
    return await fetch(url, options);
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Cannot reach the server. Check your connection.'
    );
  }
}

// Only allow one refresh request at a time.
let refreshing = null;

function assertCurrentSession(generation) {
  if (!isCurrentSession(generation)) {
    throw new ApiError(
      0,
      'SESSION_CHANGED',
      'This request belongs to a previous session.'
    );
  }
}

export function refreshSession() {
  const generation = getSessionGeneration();

  // Reuse a refresh request only within the same session.
  if (refreshing?.generation === generation) {
    return refreshing.promise;
  }

  const refreshToken = getRefreshToken();

  const entry = {
    generation,
    promise: null,
  };

  entry.promise = (async () => {
    if (!refreshToken) {
      throw new ApiError(
        401,
        'UNAUTHENTICATED',
        'Please sign in.'
      );
    }

    const response = await sendRequest(
      buildUrl('/auth/refresh'),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refreshToken }),
      }
    );

    const data = await parseResponse(response);

    // Reject responses from previous sessions.
    assertCurrentSession(generation);

    if (!response.ok) {
      throw toError(response, data);
    }

    if (getRefreshToken() !== refreshToken) {
      throw new ApiError(
        0,
        'SESSION_CHANGED',
        'Session has changed.'
      );
    }

    saveSession(data.data);

    return data.data;
  })().finally(() => {
    // An older request must not clear a newer refresh request.
    if (refreshing === entry) {
      refreshing = null;
    }
  });

  refreshing = entry;

  return entry.promise;
}

function expireSession(generation) {
  if (!isCurrentSession(generation)) {
    return;
  }

  clearSession();
  onSessionLost();
}

// Main API request function.
export async function request(
  path,
  {
    method = 'GET',
    body,
    params,
    auth = true,
    retry = true,
    responseType = 'json',
  } = {}
) {
  const generation = getSessionGeneration();
  const headers = {};

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const token = auth ? getAccessToken() : null;

  if (auth) {
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    } else if (DEV_BYPASS) {
      headers['x-dev-role'] = getDevRole();
    }
  }

  const response = await sendRequest(
    buildUrl(path, params),
    {
      method,
      headers,
      body:
        body !== undefined
          ? JSON.stringify(body)
          : undefined,
    }
  );

  // Ignore responses from previous authenticated sessions.
  if (auth) {
    assertCurrentSession(generation);
  }

  // Refresh expired authentication once.
  if (
    response.status === 401 &&
    auth &&
    retry &&
    !DEV_BYPASS
  ) {
    try {
      if (
        !getAccessToken() ||
        getAccessToken() === token
      ) {
        await refreshSession();
      }

      assertCurrentSession(generation);

    } catch (error) {
      if (
        isCurrentSession(generation) &&
        (error.status === 401 || error.status === 403)
      ) {
        expireSession(generation);
      }

      throw error;
    }

    return request(path, {
      method,
      body,
      params,
      auth,
      retry: false,
      responseType,
    });
  }

  // The retried request also failed authentication.
  if (
    response.status === 401 &&
    auth &&
    !retry &&
    !DEV_BYPASS
  ) {
    expireSession(generation);
  }

  const data = response.ok && responseType === 'blob' ? await response.blob() : await parseResponse(response);

  if (!response.ok) {
    throw toError(response, data);
  }

  if (auth) {
    assertCurrentSession(generation);
  }

  return data;
}

// Shared API methods for all frontend modules.
export const api = {
  get: (path, params, options) =>
    request(path, {
      ...options,
      params,
    }),

  post: (path, body, options) =>
    request(path, {
      ...options,
      method: 'POST',
      body,
    }),

  put: (path, body, options) =>
    request(path, {
      ...options,
      method: 'PUT',
      body,
    }),

  patch: (path, body, options) =>
    request(path, {
      ...options,
      method: 'PATCH',
      body,
    }),

  delete: (path, options) =>
    request(path, {
      ...options,
      method: 'DELETE',
    }),
};