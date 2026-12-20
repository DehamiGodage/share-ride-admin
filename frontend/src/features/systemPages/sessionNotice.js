/*
  "Your session expired" notice (P26). A tiny store outside React so the API client's session-lost handler
  (in AuthContext) can raise it, and RequireAuth can show the dialog.
    markSessionExpired(path)   the API says the session is over; remember where the admin was
    clearSessionExpired()      the dialog was answered, or the person signed in again
*/
import { useSyncExternalStore } from 'react';
import { safePath } from './errorId.js';

let notice = null;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

export function markSessionExpired(from) {
  notice = { from: safePath(from) };
  emit();
}
export function clearSessionExpired() {
  if (notice) { notice = null; emit(); }
}
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const getSnapshot = () => notice;

export function useSessionExpired() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}