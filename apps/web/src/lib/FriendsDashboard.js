import { useCallback, useEffect, useState } from 'react';
import { StepAvatar } from './StepAvatar';
import { GroupBoardView } from './GroupBoardView';
import { hydrateGroupMembers } from './hydrateGroupAvatars';
import { runGoogleFitAutoSync, syncFamilyFit } from './googleFitAutoSync';
import { setStartGroupCode, shareGroupUrl } from './groupStart';

const WATCHES = [
  { id: 'samsung', label: 'Samsung Watch' },
  { id: 'noise', label: 'Noise Watch' },
  { id: 'google_fit', label: 'Phone / Google Fit' },
  { id: 'other', label: 'Other' },
];

function fmt(n) {
  return Math.round(Number(n || 0)).toLocaleString('en-IN');
}

function bpm(n) {
  const v = Number(n || 0);
  return v > 0 ? `${Math.round(v)} bpm` : '—';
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
  const [status, setStatus] = useState(null);
  const [friends, setFriends] = useState([]);
  const [notice, setNotice] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');

  const active = groups.find((g) => g.id === activeId) || groups[0] || null;

  const refreshGroups = useCallback(async (preferId) => {
    if (!uid) return [];
    const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({ groups: [] }));
    const next = Array.isArray(payload?.groups) ? payload.groups : [];
    setGroups(next);
    setActiveId((current) => preferId || current || next.find((g) => (g.members || []).length > 1)?.id || next.find((g) => g.pinned)?.id || next[0]?.id || '');
    return next;
  }, [apiBase, uid]);

  const refreshBoard = useCallback(async (groupId) => {
    const id = groupId || activeId;
    if (!uid || !id) {
      setBoard(null);
      return;
    }
    await runGoogleFitAutoSync({ userId: uid, apiBase, days: 14, force: true });
    const shareCode = (groups.find((group) => group.id === id) || {}).shareCode || '';
    if (shareCode) await syncFamilyFit({ apiBase, shareCode, days: 14, force: true });
    const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(id)}/board?selfUserId=${encodeURIComponent(uid)}`)
      .then((r) => r.json())
      .catch(() => null);
    if (payload?.board) {
      setBoard(payload.board);
      const members = await hydrateGroupMembers(payload.board.members || [], user);
      setBoard({ ...payload.board, members });
    }
  }, [activeId, apiBase, uid, user]);

  useEffect(() => {
    if (!uid) return;
    void refreshGroups();
    Promise.all([
      fetch(`${apiBase}/wellness/google-fit/status/${encodeURIComponent(uid)}`).then((r) => r.json()).catch(() => null),
      fetch(`${apiBase}/wellness/strava/status/${encodeURIComponent(uid)}`).then((r) => r.json()).catch(() => null),
    ]).then(([fit, strava]) => {
      setStatus({ ...(fit || {}), stravaLinked: Boolean(strava?.connected) });
    });
    loadChatFriends(user).then(setFriends).catch(() => setFriends([]));
  }, [uid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (activeId) void refreshBoard(activeId);
  }, [activeId, refreshBoard]);

  useEffect(() => {
    const fit = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('fit') : '';
    if (fit === 'ok') setNotice('Google Fit connected. Steps will keep saving in Cosmix.');
    if (fit === 'fail') {
      fetch(`${apiBase}/wellness/google-fit/status/${encodeURIComponent(uid)}`)
        .then((r) => r.json())
        .then((payload) => {
          if (payload?.connected) {
            setStatus(payload);
            setNotice('Google Fit connected. Steps will keep saving in Cosmix.');
          } else {
            setNotice('Google Fit connect failed. Try again.');
          }
        })
        .catch(() => setNotice('Google Fit connect failed. Try again.'));
    }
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
      setNotice('Open this group again in a moment, then Share link.');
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

  function openSharedPage() {
    if (!active?.shareCode) return;
    window.location.href = shareGroupUrl(active.shareCode);
  }

  async function makeStartPage() {
    if (!active?.shareCode || !uid) return;
    setStartGroupCode(active.shareCode);
    await fetch(`${apiBase}/wellness/prefs/${encodeURIComponent(uid)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startShareCode: active.shareCode }),
    }).catch(() => {});
    setNotice(`${active.name} will open when Cosmix starts on this account.`);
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
      if (action === 'stop') setNotice('Race stopped. Totals freeze on today.');
      else setNotice(`Race started. Dashboards count from ${startedOn || 'the start date'}.`);
      await refreshGroups(active.id);
      await refreshBoard(active.id);
    } finally {
      setBusy('');
    }
  }

  async function setMemberPhoto(targetUserId, avatar) {
    if (!active || !uid) return;
    setBusy(`photo-${targetUserId}`);
    try {
      const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(active.id)}/member-photo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId, avatar }),
      }).then((r) => r.json()).catch(() => null);
      if (!payload?.ok) {
        setNotice(payload?.error || 'Could not save photo.');
        return;
      }
      setNotice('Photo saved.');
      await refreshBoard(active.id);
    } finally {
      setBusy('');
    }
  }

  async function renameGroup(nextName) {
    if (!active || !uid) return;
    const name = String(nextName || '').trim().slice(0, 40);
    if (!name) return;
    setBusy('rename');
    try {
      const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(active.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      }).then((r) => r.json()).catch(() => null);
      setGroups(payload?.groups || groups);
      setNotice(`Group renamed to ${name}.`);
    } finally {
      setBusy('');
    }
  }

  async function pinGroup() {
    if (!active) return;
    const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(active.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned: true }),
    }).then((r) => r.json());
    setGroups(payload?.groups || []);
    setNotice(`${active.name} is now on Home.`);
  }

  async function saveMembers(nextMembers) {
    if (!active) return;
    const payload = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(active.id)}/members`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ members: nextMembers.map((row) => compactMember(row)), owner: compactMember(me) }),
    }).then((r) => r.json());
    setGroups(payload?.groups || []);
    await refreshBoard(active.id);
  }

  async function addFriend(friend) {
    const current = active?.members || [];
    if (current.some((row) => row.userId === friend.userId || row.username === friend.username)) {
      setNotice(`${friend.displayName} is already in ${active?.name}.`);
      return;
    }
    await saveMembers([...current, friend]);
    setShowAdd(false);
    setNotice(`Added ${friend.displayName} to ${active?.name}.`);
  }

  async function addByUsername() {
    const query = search.trim();
    if (!query) return;
    const data = await fetch(`/api/chat/buddy-search?q=${encodeURIComponent(query)}`).then((r) => r.json()).catch(() => ({ results: [] }));
    const match = (Array.isArray(data?.results) ? data.results : []).find((row) => String(row?.username || '').toLowerCase() === query.toLowerCase())
      || (Array.isArray(data?.results) ? data.results[0] : null);
    if (!match) {
      setNotice(`No Cosmix user named ${query}. They need to sign up first.`);
      return;
    }
    await addFriend({
      userId: String(match.id || match.email || match.username),
      username: String(match.username || query),
      displayName: String(match.name || match.username || query),
      avatar: String(match.avatar || ''),
    });
  }

  async function removeMember(member) {
    if (member.userId === uid) return;
    await saveMembers((active?.members || []).filter((row) => row.userId !== member.userId));
  }

  async function connectFit() {
    setBusy('fit');
    try {
      const redirectUri = `${window.location.origin}/wellness/google-fit/callback`;
      const payload = await fetch(`${apiBase}/wellness/google-fit/auth-url?userId=${encodeURIComponent(uid)}&redirectUri=${encodeURIComponent(redirectUri)}`).then((r) => r.json());
      if (!payload?.configured || !payload?.url) {
        setNotice('Google Fit is not set up on the server yet. Add GOOGLE_FIT_CLIENT_ID / SECRET, then Connect works like Strava.');
        return;
      }
      window.location.href = payload.url;
    } finally {
      setBusy('');
    }
  }

  async function setWatch(watchType) {
    await fetch(`${apiBase}/wellness/google-fit/watch/${encodeURIComponent(uid)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ watchType }),
    });
    setStatus((prev) => ({ ...(prev || {}), watchType }));
  }

  const filteredFriends = friends.filter((friend) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${friend.displayName} ${friend.username}`.toLowerCase().includes(q);
  });

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', color: theme.textMuted }}>
            {active?.name || 'Family'}
          </div>
          <div style={{ fontSize: isNarrow ? 22 : 26, fontWeight: 900, color: theme.textHeading, letterSpacing: '-0.03em' }}>
            Steps
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
          {!status?.connected ? (
            <button type="button" onClick={connectFit} style={chip(theme, true)}>Connect Fit</button>
          ) : null}
          <button type="button" onClick={() => setMenuOpen((v) => !v)} style={chip(theme, menuOpen)} aria-label="Group options">
            {menuOpen ? 'Close' : 'Manage'}
          </button>
        </div>
      </div>

      {notice ? (
        <div style={{ padding: '10px 12px', borderRadius: 14, background: `${theme.orange}18`, border: `1px solid ${theme.orange}44`, color: theme.textHeading, fontSize: 13 }}>{notice}</div>
      ) : null}

      {menuOpen ? (
        <section style={{ borderRadius: 20, border: `1px solid ${theme.cardBorder}`, background: theme.panelBg, padding: 12, display: 'grid', gap: 10 }}>
          {!groups.length ? (
            <button type="button" disabled={busy === 'create'} onClick={createGroup} style={{ ...chip(theme, true), height: 40 }}>
              Create Family group
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
              {groups.map((group) => (
                <button key={group.id} type="button" onClick={() => setActiveId(group.id)} style={{ ...chip(theme, group.id === active?.id), whiteSpace: 'nowrap' }}>
                  {group.pinned ? '★ ' : ''}{group.name}
                </button>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {active ? (
              <>
                <button type="button" onClick={pinGroup} style={chip(theme, active.pinned)}>{active.pinned ? 'On Home' : 'Pin Home'}</button>
                <button type="button" onClick={() => setShowAdd((v) => !v)} style={chip(theme, showAdd)}>People</button>
                <button type="button" onClick={shareGroup} style={chip(theme, true)}>Share</button>
                <button type="button" onClick={openSharedPage} style={chip(theme)}>Open page</button>
                <button type="button" onClick={makeStartPage} style={chip(theme)}>Start here</button>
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
                border: `1px solid ${theme.cardBorder}`,
                background: theme.cardBg,
                color: theme.textHeading,
                padding: '0 12px',
                width: 130,
              }}
            />
            <button type="button" disabled={busy === 'create'} onClick={createGroup} style={chip(theme)}>+ Add</button>
          </div>

          {showAdd && active ? (
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ fontWeight: 800, color: theme.textHeading }}>Add people</div>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search friends or type a username"
                style={{ height: 40, borderRadius: 12, border: `1px solid ${theme.cardBorder}`, background: theme.cardBg, color: theme.textHeading, padding: '0 12px' }}
              />
              <button type="button" onClick={addByUsername} style={chip(theme)}>Add username</button>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {filteredFriends.map((friend) => (
                  <button key={friend.userId} type="button" onClick={() => addFriend(friend)} style={{ ...chip(theme), display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <StepAvatar user={friend} size={22} theme={theme} />
                    {friend.displayName}
                  </button>
                ))}
                {!filteredFriends.length ? <div style={{ color: theme.textMuted, fontSize: 13 }}>No friends yet. Add them in Chat first.</div> : null}
              </div>
              <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
                {(active.members || []).map((member) => (
                  <div key={member.userId} style={{ ...chip(theme), display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <StepAvatar user={member} size={22} theme={theme} />
                    {member.userId === uid ? 'You' : member.displayName}
                    {member.userId !== uid ? (
                      <button type="button" onClick={() => removeMember(member)} style={{ border: 'none', background: 'transparent', color: theme.textMuted, cursor: 'pointer' }}>×</button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {showSetup || !status?.connected ? (
            <div style={{ display: 'grid', gap: 8, fontSize: 13, color: theme.textSecondary, lineHeight: 1.55 }}>
              <div style={{ fontWeight: 800, color: theme.textHeading, fontSize: 15 }}>Watch setup</div>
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

      <div style={{ borderRadius: 28, padding: isNarrow ? 8 : 12, background: 'radial-gradient(120% 80% at 0% 0%, #1e293b 0%, #070b14 58%)' }}>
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
          groupName={active?.name}
          onRenameGroup={renameGroup}
          onSetMemberPhoto={setMemberPhoto}
        />
      </div>
    </div>
  );
}

export function PinnedFriendsHome({ user, theme, apiBase, onOpenFriends }) {
  const uid = String(user?.id || user?.email || user?.username || '').trim();
  const [groups, setGroups] = useState([]);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    (async () => {
      void runGoogleFitAutoSync({ userId: uid, apiBase, days: 3 });
      const listed = await fetch(`${apiBase}/wellness/step-groups/${encodeURIComponent(uid)}?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({ groups: [] }));
      if (!cancelled) setGroups(Array.isArray(listed.groups) ? listed.groups : []);
    })();
    return () => { cancelled = true; };
  }, [apiBase, uid]);

  if (!groups.length) return null;

  return (
    <section className="dashboard-home-club">
      <div className="dashboard-home-club-head">
        <div className="dashboard-home-club-kicker">Your groups</div>
        <button
          type="button"
          onClick={onOpenFriends}
          style={{ border: 'none', background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer', padding: 0 }}
        >
          Manage →
        </button>
      </div>
      <div className="dashboard-home-club-title">Open a Family</div>
      <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
        {groups.map((group) => {
          const people = group.members || [];
          const names = people.map((row) => (row.userId === uid ? 'You' : (row.displayName || row.username || 'Friend'))).slice(0, 4);
          return (
            <button
              key={group.id}
              type="button"
              onClick={() => {
                if (group.shareCode) window.location.href = shareGroupUrl(group.shareCode);
                else onOpenFriends?.();
              }}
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
                <div style={{ fontSize: 12, color: theme.textMuted, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {people.length} {people.length === 1 ? 'person' : 'people'}
                  {names.length ? ` · ${names.join(', ')}` : ''}
                </div>
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, color: theme.textMuted, flexShrink: 0 }}>Open →</div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function chip(theme, active = false) {
  return {
    border: `1px solid ${active ? theme.blue : theme.cardBorder}`,
    background: active ? `${theme.blue}22` : (theme.cardBg || theme.panelBg),
    color: theme.textHeading,
    borderRadius: 999,
    padding: '8px 12px',
    fontWeight: 800,
    fontSize: 12,
    cursor: 'pointer',
  };
}

