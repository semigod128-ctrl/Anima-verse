/** API Client & In-Memory Bearer Auth Token Store (never persisted to localStorage). */

let inMemoryAuthToken = null;

export function setAuthToken(token) {
  inMemoryAuthToken = typeof token === 'string' && token.trim() ? token.trim() : null;
}

export function getAuthToken() {
  return inMemoryAuthToken;
}

export async function apiFetch(url, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  const response = await fetch(url, { ...options, headers });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const msg = (data && data.error) || `Request failed (${response.status})`;
    throw new Error(msg);
  }
  return data;
}
