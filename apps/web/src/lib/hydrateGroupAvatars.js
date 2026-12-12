function firstNameFromLabel(raw) {
  let value = String(raw || '').trim();
  if (!value || value.toLowerCase() === 'you' || value.toLowerCase() === 'friend') return '';
  if (!value.includes('@')) return value;
  value = (value.split('@')[0].split(/[._+\s-]+/).find(Boolean) || value.split('@')[0]).replace(/\d+$/g, '');
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export async function hydrateGroupMembers(members, selfUser) {
  const list = Array.isArray(members) ? members.map((row) => ({ ...row })) : [];
  if (!list.length) return list;

  const names = [...new Set(list.map((row) => String(row.username || '').trim()).filter(Boolean))];
  let byName = new Map();
  if (names.length) {
    const data = await fetch('/api/chat/buddy-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: names }),
    }).then((r) => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] }));
    byName = new Map((Array.isArray(data?.results) ? data.results : []).map((row) => [
      String(row?.username || '').toLowerCase(),
      row,
    ]));
  }

  const selfId = String(selfUser?.id || '').trim();
  const selfUsername = String(selfUser?.username || '').trim().toLowerCase();
  const selfAvatar = String(selfUser?.avatar || '');

  return list.map((row) => {
    const hit = byName.get(String(row.username || '').toLowerCase());
    const isSelf = Boolean(
      row.isSelf
      || (selfId && String(row.userId || '') === selfId)
      || (selfUsername && String(row.username || '').toLowerCase() === selfUsername)
    );
    const avatar = (isSelf && selfAvatar) || row.avatar || hit?.avatar || '';
    const storedName = String(row.displayName || '').trim();
    const placeholder = !storedName || storedName.toLowerCase() === 'you' || storedName.includes('@');
    const displayName = firstNameFromLabel(
      (!placeholder ? storedName : '')
      || hit?.name
      || (isSelf && (selfUser?.name || selfUser?.username))
      || row.username
    ) || (isSelf ? 'You' : 'Friend');
    return {
      ...row,
      isSelf,
      avatar,
      username: row.username || hit?.username || (isSelf ? selfUser?.username : '') || '',
      displayName,
    };
  });
}
