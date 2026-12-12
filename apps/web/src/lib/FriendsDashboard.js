import { useCallback, useEffect, useMemo, useState } from 'react';
import { StepAvatar } from './StepAvatar';
import { GroupBoardView } from './GroupBoardView';
import { hydrateGroupMembers } from './hydrateGroupAvatars';
import { runGoogleFitAutoSync, syncFamilyFit } from './googleFitAutoSync';
import { shareGroupUrl } from './groupStart';

const WATCHES = [
  { id: 'samsung', label: 'Samsung Watch' },
  { id: 'noise', label: 'Noise Watch' },
  { id: 'google_fit', label: 'Phone / Google Fit' },
  { id: 'other', label: 'Other' },
];

function ShareIcon({ color = 'currentColor' }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
    </svg>
  );
}

function compactMember(row, extra = {}) {
  const avatar = String(row?.avatar || '');
  const safeAvatar = /^https?:\/\//i.test(avatar) && avatar.length < 400 ? avatar : '';
  return {
    userId: String(row?.userId || row?.id || extra.userId || '').trim(),
    username: String(row?.username || extra.username || '').trim(),
    displayName: String(row?.displayName || row?.name || String(row?.username || extra.displayName || 'Friend').split('@')[0]).slice(0, 80),
    avatar: safeAvatar,
    isSelf: Boolean(row?.isSelf || extra.isSelf),
  };
}

function ownerMember(user) {
  return compactMember({
    userId: user?.id || user?.email || user?.username,
    username: user?.username,
    displayName: user?.name || user?.username || 'You',
    avatar: user?.avatar,
    isSelf: true,
  });
}

async function loadChatFriends(user) {
  const selfUsername = String(user?.username || '').trim();
  const selfId = String(user?.id || '').trim();
  const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  const chatBase = isLocal ? `http://${host}:3002/chat` : '/chat-api/chat';
  const bootstrap = await fetch(`${chatBase}/bootstrap?username=${encodeURIComponent(selfUsername)}`).then((r) => r.json()).catch(() => ({}));
  const names = Array.isArray(bootstrap?.friends) ? bootstrap.friends : [];
  if (!names.length) return [];
  const batch = await fetch('/api/chat/buddy-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usernames: names }),
  }).then((r) => r.json()).catch(() => ({ results: [] }));
  const map = new Map((Array.isArray(batch?.results) ? batch.results : []).map((row) => [String(row?.username || '').toLowerCase(), row]));
  return names.map((name) => {
    const match = map.get(String(name).toLowerCase());
    const userId = String(match?.id || match?.email || name).trim();
    if (!userId || userId === selfId) return null;
    return {
      userId,
      username: String(name),
      displayName: String(match?.name || match?.username || name),
      avatar: String(match?.avatar || ''),
    };
  }).filter(Boolean);
}

export function FriendsDashboard({ user, theme, apiBase, isNarrow }) {
  const uid = String(user?.id || user?.email || user?.username || '').trim();
  const me = ownerMember(user);
  const [groups, setGroups] = useState([]);
  const [activeId, setActiveId] = useState('');
  const [board, setBoard] = useState(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [status, setStatus] = useState(null);
  const [friends, setFriends] = useState([]);
  const [friendsLoaded, setFriendsLoaded] = useState(false);
  const [notice, setNotice] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');

  const active = useMemo(
    () => groups.find((g) => g.id === activeId) || groups[0] || null,
    [groups, activeId],
  );

  const refreshGroups = useCallback(async (preferId) => {
    if (!uid) return [];
    const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .catch(() => ({ groups: [] }));
    const next = Array.isArray(payload?.groups) ? payload.groups : [];
    setGroups(next);
    setActiveId((current) => preferId || current || next.find((g) => (g.members || []).length > 1)?.id || next.find((g) => g.pinned)?.id || next[0]?.id || '');
    return next;
  }, [apiBase, uid]);

  const refreshBoard = useCallback(async (groupId, { sync = false } = {}) => {
    const id = groupId || activeId;
    if (!uid || !id) {
      setBoard(null);
      return;
    }
    setBoardLoading(true);
    try {
      const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(id)}/board?selfUserId=${encodeURIComponent(uid)}`)
        .then((r) => r.json())
        .catch(() => null);
      if (payload?.board) {
        setBoard(payload.board);
        const members = await hydrateGroupMembers(payload.board.members || [], user);
        setBoard({ ...payload.board, members });
      }
      if (sync) {
        const shareCode = (groups.find((group) => group.id === id) || {}).shareCode || '';
        void (async () => {
          await runGoogleFitAutoSync({ userId: uid, apiBase, days: 7, force: false });
          if (shareCode) await syncFamilyFit({ apiBase, shareCode, days: 7, force: false });
          const again = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(id)}/board?selfUserId=${encodeURIComponent(uid)}`)
            .then((r) => r.json())
            .catch(() => null);
          if (again?.board) {
            const members = await hydrateGroupMembers(again.board.members || [], user);
            setBoard({ ...again.board, members });
          }
        })();
      }
    } finally {
      setBoardLoading(false);
    }
  }, [activeId, apiBase, groups, uid, user]);

  useEffect(() => {
    if (!uid) return;
    void refreshGroups();
    fetch(`${apiBase}/wellness/google-fit/status/${encodeURIComponent(uid)}`)
      .then((r) => r.json())
      .then((fit) => setStatus(fit || null))
      .catch(() => setStatus(null));
  }, [uid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!activeId) return;
    void refreshBoard(activeId, { sync: true });
  }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!menuOpen || !showAdd || friendsLoaded) return;
    loadChatFriends(user).then((list) => {
      setFriends(list);
      setFriendsLoaded(true);
    }).catch(() => {
      setFriends([]);
      setFriendsLoaded(true);
    });
  }, [menuOpen, showAdd, friendsLoaded, user]);

  useEffect(() => {
    const fit = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('fit') : '';
    if (fit === 'ok') setNotice('Google Fit connected. Steps will keep saving in Cosmix.');
    if (fit === 'fail') setNotice('Google Fit connect failed. Try again.');
    if (fit && window.history.replaceState) {
      const next = new URL(window.location.href);
      next.searchParams.delete('fit');
      window.history.replaceState({}, '', next.pathname + next.search);
    }
  }, []);

  const members = board?.members || active?.members || [];

  async function createGroup() {
    const name = newName.trim() || 'Family';
    setBusy('create');
    try {
      const response = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, owner: compactMember(me) }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setNotice(payload?.message || 'Could not create group. Try again.');
        return;
      }
      setNewName('');
      const next = payload?.groups || [];
      setGroups(next);
      setActiveId(payload?.id || next[0]?.id || '');
      setNotice(`${name} is ready.`);
    } catch (_) {
      setNotice('Could not create group. Check your connection.');
    } finally {
      setBusy('');
    }
  }

  async function shareGroup() {
    if (!active?.shareCode) {
      setNotice('Open this group again in a moment, then Share.');
      return;
    }
    const url = shareGroupUrl(active.shareCode);
    try {
      if (navigator.share) {
        await navigator.share({ title: active.name, text: `Open ${active.name} on Cosmix`, url });
        return;
      }
    } catch (_) { /* cancelled */ }
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Link copied. Send it to family on WhatsApp.');
    } catch (_) {
      setNotice(url);
    }
  }

  async function connectStrava() {
    if (!uid) return;
    setBusy('strava');
    try {
      const redirectUri = `${window.location.origin}/wellness`;
      const payload = await fetch(`${apiBase}/wellness/strava/auth-url?userId=${encodeURIComponent(uid)}&redirectUri=${encodeURIComponent(redirectUri)}`).then((r) => r.json());
      if (!payload?.url) {
        setNotice('Strava is not set up on the server yet.');
        return;
      }
      window.location.href = payload.url;
    } finally {
      setBusy('');
    }
  }

  async function setRace(action, pin, startedOn) {
    if (!active || !uid) return;
    setBusy('race');
    try {
      const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(active.id)}/race`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, pin, startedOn }),
      }).then((r) => r.json()).catch(() => null);
      if (!payload?.ok) {
        setNotice(payload?.error || 'Could not update race.');
        return;
      }
      setNotice(action === 'start' ? 'Race started.' : action === 'stop' ? 'Race stopped.' : 'Race updated.');
      await refreshBoard(active.id, { sync: false });
    } finally {
      setBusy('');
    }
  }

  async function setMemberPhoto(memberUserId, dataUrl) {
    if (!active || !uid) return;
    setBusy('photo');
    try {
      const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(active.id)}/member-photo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberUserId, avatar: dataUrl }),
      }).then((r) => r.json()).catch(() => null);
      if (!payload?.ok) {
        setNotice(payload?.error || 'Could not save photo.');
        return;
      }
      await refreshBoard(active.id, { sync: false });
    } finally {
      setBusy('');
    }
  }

  async function renameGroup(name) {
    if (!active || !uid) return;
    const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(active.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    }).then((r) => r.json()).catch(() => null);
    if (payload?.groups) setGroups(payload.groups);
  }

  async function pinGroup() {
    if (!active || !uid) return;
    const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(active.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned: !active.pinned }),
    }).then((r) => r.json()).catch(() => null);
    if (payload?.groups) setGroups(payload.groups);
  }

  async function addFriend(friend) {
    if (!active || !uid) return;
    const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(active.id)}/members`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add', member: compactMember(friend) }),
    }).then((r) => r.json()).catch(() => null);
    if (payload?.groups) setGroups(payload.groups);
    await refreshBoard(active.id, { sync: false });
  }

  async function addByUsername() {
    const username = search.trim();
    if (!username) return;
    await addFriend({ username, displayName: username, userId: username });
    setSearch('');
  }

  async function removeMember(member) {
    if (!active || !uid) return;
    const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(active.id)}/members`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'remove', memberUserId: member.userId }),
    }).then((r) => r.json()).catch(() => null);
    if (payload?.groups) setGroups(payload.groups);
    await refreshBoard(active.id, { sync: false });
  }

  async function connectFit() {
    if (!uid) return;
    setBusy('fit');
    try {
      const redirectUri = `${window.location.origin}/wellness/google-fit/callback`;
      const payload = await fetch(`${apiBase}/wellness/google-fit/auth-url?userId=${encodeURIComponent(uid)}&redirectUri=${encodeURIComponent(redirectUri)}`).then((r) => r.json());
      if (!payload?.url) {
        setNotice('Google Fit is not set up on the server yet.');
        return;
      }
      window.location.href = payload.url;
    } finally {
      setBusy('');
    }
  }

  async function setWatch(watchType) {
    if (!uid) return;
    await fetch(`${apiBase}/wellness/google-fit/watch/${encodeURIComponent(uid)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ watchType }),
    }).catch(() => {});
    setStatus((prev) => ({ ...(prev || {}), watchType }));
  }

  async function syncFit() {
    setBusy('sync');
    try {
      await runGoogleFitAutoSync({ userId: uid, apiBase, days: 14, force: true });
      if (active?.shareCode) await syncFamilyFit({ apiBase, shareCode: active.shareCode, days: 14, force: true });
      await refreshBoard(active?.id, { sync: false });
      setNotice('Steps refreshed.');
    } finally {
      setBusy('');
    }
  }

  const filteredFriends = friends.filter((friend) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${friend.displayName} ${friend.username}`.toLowerCase().includes(q);
  });

  return (
    <div
      style={{
        margin: 0,
        padding: '18px 16px 24px',
        borderRadius: 28,
        background: 'radial-gradient(120% 80% at 10% -10%, #1e293b 0%, #020617 42%, #000 100%)',
        color: theme.textHeading || '#f8fafc',
        minHeight: 520,
      }}
    >
      <div style={{ maxWidth: 520, width: '100%', margin: '0 auto', display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: theme.textMuted || '#94a3b8' }}>Cosmix Family</div>
            {groups.length > 1 ? (
              <select
                value={active?.id || ''}
                onChange={(e) => setActiveId(e.target.value)}
                aria-label="Select group"
                style={{
                  marginTop: 4,
                  width: '100%',
                  maxWidth: 280,
                  appearance: 'none',
                  WebkitAppearance: 'none',
                  border: `1px solid ${theme.cardBorder || 'rgba(148,163,184,0.28)'}`,
                  background: 'rgba(15,23,42,0.85)',
                  color: theme.textHeading || '#f8fafc',
                  borderRadius: 12,
                  padding: '10px 36px 10px 12px',
                  fontWeight: 900,
                  fontSize: isNarrow ? 20 : 22,
                  letterSpacing: '-0.02em',
                  backgroundImage: `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'8\' viewBox=\'0 0 12 8\' fill=\'none\'><path d=\'M1 1l5 5 5-5\' stroke=\'%2394a3b8\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/></svg>')}")`,
                  backgroundRepeat: 'no-repeat',
                  backgroundPosition: 'right 12px center',
                }}
              >
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.pinned ? '★ ' : ''}{group.name || 'Family'}
                  </option>
                ))}
              </select>
            ) : (
              <h1 style={{ margin: '2px 0 0', fontSize: isNarrow ? 24 : 26, lineHeight: 1.1, color: theme.textHeading || '#f8fafc' }}>
                {active?.name || 'Steps'}
              </h1>
            )}
            {groups.length > 1 ? (
              <div style={{ marginTop: 4, fontSize: 12, color: theme.textMuted || '#94a3b8' }}>
                {groups.length} groups · switch above
              </div>
            ) : null}
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            {!status?.connected ? (
              <button type="button" onClick={connectFit} style={chip(theme, true)}>Connect Fit</button>
            ) : null}
            <button type="button" onClick={() => setMenuOpen((v) => !v)} style={chip(theme, menuOpen)}>
              {menuOpen ? 'Close' : 'Manage'}
            </button>
          </div>
        </div>

        {notice ? (
          <div style={{ padding: '10px 12px', borderRadius: 14, background: `${theme.orange || '#fb923c'}18`, color: theme.textHeading || '#f8fafc', fontSize: 13 }}>{notice}</div>
        ) : null}

        {menuOpen ? (
          <section style={{ borderRadius: 20, border: `1px solid ${theme.cardBorder || 'rgba(148,163,184,0.22)'}`, background: 'rgba(15,23,42,0.72)', padding: 12, display: 'grid', gap: 10 }}>
            {!groups.length ? (
              <button type="button" disabled={busy === 'create'} onClick={createGroup} style={{ ...chip(theme, true), height: 40 }}>
                Create Family group
              </button>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: theme.textMuted || '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  All groups
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {groups.map((group) => (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => setActiveId(group.id)}
                      style={{ ...chip(theme, group.id === active?.id), whiteSpace: 'nowrap' }}
                    >
                      {group.pinned ? '★ ' : ''}{group.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {active ? (
                <>
                  <button type="button" onClick={shareGroup} style={{ ...chip(theme, true), display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <ShareIcon />
                    Share
                  </button>
                  <button type="button" onClick={() => setShowAdd((v) => !v)} style={chip(theme, showAdd)}>People</button>
                  <button type="button" onClick={pinGroup} style={chip(theme, active.pinned)}>{active.pinned ? 'Pinned' : 'Pin'}</button>
                  <button type="button" onClick={() => setShowSetup((v) => !v)} style={chip(theme, showSetup)}>Watch</button>
                </>
              ) : null}
            </div>

            <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="New group"
                style={{
                  height: 36,
                  borderRadius: 999,
                  border: `1px solid ${theme.cardBorder || 'rgba(148,163,184,0.28)'}`,
                  background: 'rgba(2,6,23,0.55)',
                  color: theme.textHeading || '#f8fafc',
                  padding: '0 12px',
                  width: 130,
                }}
              />
              <button type="button" disabled={busy === 'create'} onClick={createGroup} style={chip(theme)}>+ Add</button>
            </div>

            {showAdd && active ? (
              <div style={{ display: 'grid', gap: 10 }}>
                <div style={{ fontWeight: 800 }}>Add people</div>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search friends or type a username"
                  style={{
                    height: 40,
                    borderRadius: 12,
                    border: `1px solid ${theme.cardBorder || 'rgba(148,163,184,0.28)'}`,
                    background: 'rgba(2,6,23,0.55)',
                    color: theme.textHeading || '#f8fafc',
                    padding: '0 12px',
                  }}
                />
                <button type="button" onClick={addByUsername} style={chip(theme)}>Add username</button>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {filteredFriends.map((friend) => (
                    <button key={friend.userId} type="button" onClick={() => addFriend(friend)} style={{ ...chip(theme), display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <StepAvatar user={friend} size={22} theme={theme} />
                      {friend.displayName}
                    </button>
                  ))}
                  {!friendsLoaded ? <div style={{ color: theme.textMuted || '#94a3b8', fontSize: 13 }}>Loading friends…</div> : null}
                  {friendsLoaded && !filteredFriends.length ? <div style={{ color: theme.textMuted || '#94a3b8', fontSize: 13 }}>No friends yet. Add them in Chat first.</div> : null}
                </div>
                <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
                  {(active.members || []).map((member) => (
                    <div key={member.userId} style={{ ...chip(theme), display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <StepAvatar user={member} size={22} theme={theme} />
                      {member.userId === uid ? 'You' : member.displayName}
                      {member.userId !== uid ? (
                        <button type="button" onClick={() => removeMember(member)} style={{ border: 'none', background: 'transparent', color: theme.textMuted || '#94a3b8', cursor: 'pointer' }}>×</button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {showSetup || !status?.connected ? (
              <div style={{ display: 'grid', gap: 8, fontSize: 13, color: theme.textSecondary || '#cbd5e1', lineHeight: 1.55 }}>
                <div style={{ fontWeight: 800, fontSize: 15 }}>Watch setup</div>
                <div>Connect Google Fit with the same Google account as Samsung Health or NoiseFit.</div>
                <button type="button" disabled={busy === 'fit'} onClick={connectFit} style={chip(theme, true)}>
                  {status?.connected ? 'Google Fit connected' : 'Connect Google Fit'}
                </button>
                {status?.connected ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {WATCHES.map((watch) => (
                      <button key={watch.id} type="button" onClick={() => setWatch(watch.id)} style={chip(theme, status?.watchType === watch.id)}>{watch.label}</button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {boardLoading && !board ? (
          <p style={{ color: theme.textSecondary || '#cbd5e1', margin: 0 }}>Loading Family stats…</p>
        ) : (
          <GroupBoardView
            members={members}
            status={status}
            race={board?.race || active?.race}
            isOwner={Boolean(active?.ownerUserId && active.ownerUserId === uid)}
            busy={busy}
            onRaceAction={setRace}
            loggedIn={Boolean(uid)}
            onConnectFit={connectFit}
            onConnectStrava={connectStrava}
            onSync={syncFit}
            syncing={busy === 'sync'}
            groupName={active?.name}
            onRenameGroup={renameGroup}
            onSetMemberPhoto={setMemberPhoto}
          />
        )}
      </div>
    </div>
  );
}

export function PinnedFriendsHome({ user, theme, apiBase, onOpenFriends, fitStats = null }) {
  const uid = String(user?.id || user?.email || user?.username || '').trim();
  const [groups, setGroups] = useState([]);

  useEffect(() => {
    if (!uid) return undefined;
    let cancelled = false;
    (async () => {
      void runGoogleFitAutoSync({ userId: uid, apiBase, days: 3, force: false });
      const listed = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}?t=${Date.now()}`, { cache: 'no-store' })
        .then((r) => r.json())
        .catch(() => ({ groups: [] }));
      if (!cancelled) setGroups(Array.isArray(listed.groups) ? listed.groups : []);
    })();
    return () => { cancelled = true; };
  }, [apiBase, uid]);

  const today = Number(fitStats?.todaySteps || 0);
  const week = Number(fitStats?.weekSteps || fitStats?.lifetime?.weekSteps || 0);
  const total = Number(fitStats?.totalSteps || fitStats?.lifetime?.totalSteps || 0);

  return (
    <section className="dashboard-home-club">
      <div className="dashboard-home-club-head">
        <div className="dashboard-home-club-kicker">Walking · steps</div>
        <button
          type="button"
          onClick={onOpenFriends}
          style={{ border: 'none', background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer', padding: 0 }}
        >
          Friends →
        </button>
      </div>
      <div className="dashboard-home-club-title">Your step pulse</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginTop: 12 }}>
        <StepStat label="Today" value={today} theme={theme} />
        <StepStat label="Week" value={week} theme={theme} />
        <StepStat label="Total" value={total} theme={theme} />
      </div>
      {groups.length ? (
        <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          {groups.slice(0, 4).map((group) => {
            const people = group.members || [];
            return (
              <button
                key={group.id}
                type="button"
                onClick={onOpenFriends}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  textAlign: 'left',
                  width: '100%',
                  border: `1px solid ${theme.cardBorder}`,
                  background: theme.cardBg,
                  color: theme.textHeading,
                  borderRadius: 16,
                  padding: '12px 12px',
                  cursor: 'pointer',
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {group.pinned ? '★ ' : ''}{group.name || 'Family'}
                  </div>
                  <div style={{ fontSize: 12, color: theme.textMuted, marginTop: 3 }}>
                    {people.length} {people.length === 1 ? 'person' : 'people'}
                  </div>
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, color: theme.textMuted, flexShrink: 0 }}>Open →</div>
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function StepStat({ label, value, theme }) {
  return (
    <div style={{
      borderRadius: 14,
      border: `1px solid ${theme.cardBorder}`,
      background: theme.cardBg,
      padding: '10px 8px',
      textAlign: 'center',
    }}
    >
      <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: theme.textMuted }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 900, color: theme.textHeading, marginTop: 4 }}>
        {Math.round(Number(value || 0)).toLocaleString('en-IN')}
      </div>
    </div>
  );
}

function chip(theme, active = false) {
  return {
    border: `1px solid ${active ? (theme.blue || '#38bdf8') : (theme.cardBorder || 'rgba(148,163,184,0.28)')}`,
    background: active ? `${theme.blue || '#38bdf8'}22` : (theme.cardBg || 'rgba(15,23,42,0.85)'),
    color: theme.textHeading || '#f8fafc',
    borderRadius: 999,
    padding: '8px 12px',
    fontWeight: 800,
    fontSize: 12,
    cursor: 'pointer',
  };
}
