/*
  P26 helpers (no React): an error ID for the 500 page, and copy-to-clipboard.
  The ID looks like ERR-3F9A12BC. The backend makes the same kind of ID for server errors and prints it in its log
  next to the details, so support can search the log for what the admin read out.
*/
export function newErrorId() {
  const bytes = new Uint8Array(4);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); });
  return `ERR-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

// Returns true when the text was copied. False when the browser refused (then the person can select the ID by hand).
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// Only same-site paths are accepted as "where to go back to", so a crafted link cannot send someone elsewhere.
export function safePath(p) {
  if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\')) return '/';
  if (p.startsWith('/login') || p.startsWith('/accept-invite') || p.startsWith('/maintenance')) return '/';
  return p;
}