export const START_GROUP_KEY = 'cosmix-start-group';

export function getStartGroupCode() {
  if (typeof window === 'undefined') return '';
  try {
    return String(localStorage.getItem(START_GROUP_KEY) || '').trim();
  } catch (_) {
    return '';
  }
}

export function setStartGroupCode(code) {
  if (typeof window === 'undefined') return;
  const next = String(code || '').trim();
  try {
    if (next) localStorage.setItem(START_GROUP_KEY, next);
    else localStorage.removeItem(START_GROUP_KEY);
  } catch (_) { /* ignore */ }
}

export function shareGroupPath(code) {
  return `/g/${String(code || '').trim()}`;
}

export function shareGroupUrl(code) {
  if (typeof window === 'undefined') return shareGroupPath(code);
  return `${window.location.origin}${shareGroupPath(code)}`;
}

export function safeNextPath(raw) {
  const value = String(raw || '');
  if (/^\/g\/[a-z0-9]{4,16}$/i.test(value)) return value;
  if (value === '/dashboard' || value.startsWith('/dashboard?')) return value;
  return '/dashboard';
}
