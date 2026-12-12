const SYNC_INTERVAL_MS = 5 * 60 * 1000;
const inflight = new Map();

function lastSyncKey(userId) {
  return `cosmix-fit-last-sync-${userId}`;
}

export function familyCacheKey(userId) {
  return `cosmix-family-snapshot-${userId}`;
}

export function readFamilySnapshot(userId) {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const raw = localStorage.getItem(familyCacheKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeFamilySnapshot(userId, payload) {
  if (typeof window === 'undefined' || !userId || !payload) return;
  try {
    localStorage.setItem(familyCacheKey(userId), JSON.stringify({
      ...payload,
      cachedAt: Date.now(),
    }));
  } catch {
    // ignore quota
  }
}

function withApiBase(apiBase, path) {
  return `${apiBase == null ? '' : String(apiBase)}${path}`;
}

export async function runGoogleFitAutoSync({ userId, apiBase, force = false, days = 7 }) {
  const uid = String(userId || '').trim();
  if (!uid || typeof window === 'undefined') return null;

  const lastSync = Number(localStorage.getItem(lastSyncKey(uid)) || 0);
  if (!force && lastSync && Date.now() - lastSync < SYNC_INTERVAL_MS) {
    return { skippedDueToInterval: true };
  }
  if (inflight.has(uid)) return inflight.get(uid);

  const promise = (async () => {
    const status = await fetch(withApiBase(apiBase, `/wellness/google-fit/status/${encodeURIComponent(uid)}`))
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
    if (!status?.connected) return status;
    const payload = await fetch(withApiBase(apiBase, `/wellness/google-fit/sync/${encodeURIComponent(uid)}?days=${days}`), {
      method: 'POST',
    }).then((response) => (response.ok ? response.json() : null)).catch(() => null);
    if (payload?.ok) localStorage.setItem(lastSyncKey(uid), String(Date.now()));
    return payload || status;
  })().finally(() => inflight.delete(uid));

  inflight.set(uid, promise);
  return promise;
}

export async function syncFamilyFit({ apiBase, shareCode, days = 14, force = true }) {
  const code = String(shareCode || '').trim().toLowerCase();
  if (!code || typeof window === 'undefined') return null;
  const key = `cosmix-family-fit-sync-${code}`;
  const last = Number(localStorage.getItem(key) || 0);
  if (!force && last && Date.now() - last < SYNC_INTERVAL_MS) {
    return { skippedDueToInterval: true };
  }
  const payload = await fetch(withApiBase(apiBase, `/wellness/group-share/${encodeURIComponent(code)}/sync-fit?days=${days}`), {
    method: 'POST',
    cache: 'no-store',
  }).then((response) => (response.ok ? response.json() : null)).catch(() => null);
  if (payload?.ok) localStorage.setItem(key, String(Date.now()));
  return payload;
}
