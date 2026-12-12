/** Private Harbor gate — Hardi only. Keep labels coded in UI. */
export function canAccessHarbor(user) {
  if (!user) return false;
  const id = String(user.id || '').trim().toLowerCase();
  const username = String(user.username || '').trim().toLowerCase();
  if (id === 'usr-hardi' || id === 'hardi') return true;
  if (username === 'hardi') return true;
  if (id.endsWith('-hardi')) return true;
  return false;
}
