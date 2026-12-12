import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useState } from 'react';
import { getCachedClientUser, restoreUserSession } from '../../lib/auth-client';
import { GroupBoardView } from '../../lib/GroupBoardView';
import { hydrateGroupMembers } from '../../lib/hydrateGroupAvatars';
import { runGoogleFitAutoSync, syncFamilyFit } from '../../lib/googleFitAutoSync';
import { setStartGroupCode, shareGroupUrl } from '../../lib/groupStart';
import { themes } from '../../lib/themes';

function compactMember(user) {
  const avatar = String(user?.avatar || '');
  const safeAvatar = /^https?:\/\//i.test(avatar) && avatar.length < 400 ? avatar : '';
  return {
    userId: String(user?.id || user?.email || user?.username || '').trim(),
    username: String(user?.username || '').trim(),
    displayName: String(user?.name || String(user?.username || '').split('@')[0] || 'You').slice(0, 80),
    avatar: safeAvatar,
  };
}

export default function SharedGroupPage() {
  const router = useRouter();
  const theme = themes.dark;
  const code = String(router.query.code || '').trim().toLowerCase();
  const [user, setUser] = useState(null);
  const [pack, setPack] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [opensHere, setOpensHere] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const uid = String(user?.id || user?.email || user?.username || '').trim();
  const apiBase = '';

  const loadBoard = useCallback(async () => {
    if (!router.isReady || !code) return;
    let payload = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      payload = await fetch(`/wellness/group-share/${encodeURIComponent(code)}?selfUserId=${encodeURIComponent(uid)}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (payload?.ok && payload.group) break;
      if (payload && payload.ok === false) break;
      await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
    }
    if (payload?.ok && payload.group) {
      const members = await hydrateGroupMembers(payload.board?.members || payload.group.members || [], user);
      setPack({ ...payload, board: { ...(payload.board || {}), members } });
    } else if (payload && payload.ok === false) {
      setPack({ missing: true });
    }
  }, [code, uid, user, router.isReady]);

  useEffect(() => {
    const cached = getCachedClientUser();
    if (cached) setUser(cached);
    void restoreUserSession(router, setUser, { requireAuth: false });
  }, [router]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  useEffect(() => {
    if (!code) return undefined;
    if (uid) {
      fetch(`/wellness/prefs/${encodeURIComponent(uid)}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((prefs) => setOpensHere(String(prefs?.startShareCode || '') === code))
        .catch(() => {});
    }
    let cancelled = false;
    const pullFit = async ({ force = false, days = 14 } = {}) => {
      if (uid) await runGoogleFitAutoSync({ userId: uid, apiBase, days, force });
      await syncFamilyFit({ apiBase, shareCode: code, days, force });
      if (!cancelled) await loadBoard();
    };
    void (async () => {
      setBusy((current) => current || 'sync');
      try {
        await pullFit({ force: true, days: 14 });
      } finally {
        if (!cancelled) setBusy((current) => (current === 'sync' ? '' : current));
      }
    })();
    const hourly = window.setInterval(() => {
      if (document.visibilityState === 'visible') void pullFit({ force: true, days: 14 });
    }, 60 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void pullFit({ force: false, days: 14 });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(hourly);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [uid, code, apiBase, loadBoard]);

  async function join() {
    if (!uid) {
      router.push(`/?next=/g/${code}`);
      return;
    }
    setBusy('join');
    try {
      const payload = await fetch(`/wellness/group-share/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member: compactMember(user) }),
      }).then((r) => r.json());
      if (payload?.ok) {
        const members = await hydrateGroupMembers(payload.board?.members || payload.group?.members || [], user);
        setPack({ ...payload, board: { ...(payload.board || {}), members } });
        setStartGroupCode(code);
        await fetch(`/wellness/prefs/${encodeURIComponent(uid)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ startShareCode: code }),
        }).catch(() => {});
        setNotice(`You’re in ${payload.group?.name || 'this group'}.`);
      } else {
        setNotice(payload?.error || 'Could not join.');
      }
    } finally {
      setBusy('');
    }
  }

  async function share() {
    const url = shareGroupUrl(code);
    try {
      if (navigator.share) {
        await navigator.share({ title: pack?.group?.name || 'Cosmix', text: `Open ${pack?.group?.name || 'our Cosmix group'}`, url });
        return;
      }
    } catch (_) { /* cancelled */ }
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Link copied. Send it on WhatsApp.');
    } catch (_) {
      setNotice(url);
    }
  }

  async function syncFit() {
    if (!uid) {
      router.push(`/?next=/g/${code}`);
      return;
    }
    setBusy('sync');
    try {
      await runGoogleFitAutoSync({ userId: uid, apiBase, days: 14, force: true });
      await syncFamilyFit({ apiBase, shareCode: code, days: 14 });
      await loadBoard();
      setNotice('Pulled the last 14 days from Google Fit for everyone in this group.');
    } finally {
      setBusy('');
    }
  }

  async function connectFit() {
    if (!uid) {
      router.push(`/?next=/g/${code}`);
      return;
    }
    setBusy('fit');
    try {
      const redirectUri = `${window.location.origin}/wellness/google-fit/callback`;
      const payload = await fetch(`/wellness/google-fit/auth-url?userId=${encodeURIComponent(uid)}&redirectUri=${encodeURIComponent(redirectUri)}`).then((r) => r.json());
      if (!payload?.configured || !payload?.url) {
        setNotice('Google Fit is not set up on the server yet.');
        return;
      }
      window.location.href = payload.url;
    } finally {
      setBusy('');
    }
  }

  async function connectStrava() {
    if (!uid) {
      router.push(`/?next=/g/${code}`);
      return;
    }
    setBusy('strava');
    try {
      const redirectUri = `${window.location.origin}/wellness`;
      const payload = await fetch(`/wellness/strava/auth-url?userId=${encodeURIComponent(uid)}&redirectUri=${encodeURIComponent(redirectUri)}`).then((r) => r.json());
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
    if (!uid) {
      router.push(`/?next=/g/${code}`);
      return;
    }
    setBusy('race');
    try {
      const payload = await fetch(`/wellness/group-share/${encodeURIComponent(code)}/race`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: uid, action, pin, startedOn }),
      }).then((r) => r.json()).catch(() => null);
      if (payload?.ok && payload.group) {
        const members = await hydrateGroupMembers(payload.board?.members || payload.group.members || [], user);
        setPack({ ...payload, board: { ...(payload.board || {}), members } });
        setNotice(action === 'stop'
          ? 'Race stopped. Totals freeze on today.'
          : `Race started. Dashboards count from ${startedOn || 'the start date'}.`);
      } else {
        setNotice(payload?.error || 'Could not update race.');
      }
    } finally {
      setBusy('');
    }
  }

  async function setMemberPhoto(targetUserId, avatar) {
    if (!uid) {
      router.push(`/?next=/g/${code}`);
      return;
    }
    setBusy(`photo-${targetUserId}`);
    try {
      const payload = await fetch(`/wellness/group-share/${encodeURIComponent(code)}/member-photo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: uid, targetUserId, avatar }),
      }).then((r) => r.json()).catch(() => null);
      if (payload?.ok && payload.group) {
        const members = await hydrateGroupMembers(payload.board?.members || payload.group.members || [], user);
        setPack({ ...payload, board: { ...(payload.board || {}), members } });
        setNotice('Photo saved.');
      } else {
        setNotice(payload?.error || 'Could not save photo.');
      }
    } finally {
      setBusy('');
    }
  }

  async function renameGroup(nextName) {
    if (!uid) {
      router.push(`/?next=/g/${code}`);
      return;
    }
    const groupId = pack?.group?.id;
    const name = String(nextName || '').trim().slice(0, 40);
    if (!groupId || !name) return;
    setBusy('rename');
    try {
      const payload = await fetch(`/wellness/step-groups/${encodeURIComponent(uid)}/${encodeURIComponent(groupId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      }).then((r) => r.json()).catch(() => null);
      if (payload?.groups || payload?.ok !== false) {
        setPack((prev) => prev ? { ...prev, group: { ...prev.group, name } } : prev);
        setNotice(`Group renamed to ${name}.`);
      } else {
        setNotice('Could not rename.');
      }
    } finally {
      setBusy('');
    }
  }

  async function toggleStart() {
    if (!uid) {
      router.push(`/?next=/g/${code}`);
      return;
    }
    const next = opensHere ? '' : code;
    setOpensHere(Boolean(next));
    setStartGroupCode(next);
    await fetch(`/wellness/prefs/${encodeURIComponent(uid)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startShareCode: next }),
    }).catch(() => {});
    setNotice(next ? 'Cosmix will open this page next time.' : 'Cosmix will open Home next time.');
  }

  const inGroup = Boolean(uid && pack?.group?.members?.some((row) => row.userId === uid));
  const members = pack?.board?.members || pack?.group?.members || [];

  return (
    <>
      <Head>
        <title>{pack?.group?.name ? `${pack.group.name} · Cosmix` : 'Cosmix group'}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#0f172a" />
      </Head>
      <div style={{
        minHeight: '100vh',
        background: 'radial-gradient(120% 80% at 10% -10%, #1e293b 0%, #020617 42%, #000 100%)',
        color: theme.textPrimary,
        padding: '18px 16px calc(28px + env(safe-area-inset-bottom))',
      }}>
        <main style={{ maxWidth: 520, width: '100%', margin: '0 auto', display: 'grid', gap: 12, minWidth: 0, overflowX: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <Link href="/dashboard?tab=home" style={{ color: theme.textMuted, textDecoration: 'none', fontWeight: 700, fontSize: 12 }}>Cosmix</Link>
              <h1 style={{ margin: '2px 0 0', fontSize: 24, lineHeight: 1.1, color: theme.textHeading }}>
                {pack?.missing ? 'Link not found' : (pack?.group?.name || 'Steps')}
              </h1>
            </div>
            <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
              {!inGroup && pack && !pack.missing ? (
                <button type="button" disabled={busy === 'join'} onClick={join} style={chip(theme, true)}>
                  {uid ? 'Join' : 'Log in'}
                </button>
              ) : null}
              <button type="button" onClick={() => setMenuOpen((v) => !v)} style={chip(theme, menuOpen)}>
                {menuOpen ? 'Close' : '•••'}
              </button>
            </div>
          </div>

          {notice ? (
            <div style={{ padding: '10px 12px', borderRadius: 14, background: `${theme.orange}18`, color: theme.textHeading, fontSize: 13 }}>{notice}</div>
          ) : null}

          {menuOpen ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={share} style={chip(theme, true)}>Share</button>
              {inGroup ? (
                <button type="button" onClick={toggleStart} style={chip(theme, opensHere)}>
                  {opensHere ? 'Opens at start' : 'Start here'}
                </button>
              ) : null}
              <Link href="/dashboard?tab=friends" style={{ ...chip(theme), textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Manage</Link>
            </div>
          ) : null}

          {!pack ? (
            <p style={{ color: theme.textSecondary }}>Loading Family stats…</p>
          ) : pack.missing ? (
            <p style={{ color: theme.textSecondary }}>This group link is old or wrong. Ask the owner to send a new one from Manage → Share.</p>
          ) : (
            <GroupBoardView
              members={members}
              status={{
                connected: Boolean(members.find((row) => row.isSelf)?.fitLinked),
                stravaLinked: Boolean(members.find((row) => row.isSelf)?.stravaLinked),
              }}
              race={pack?.board?.race || pack?.group?.race}
              isOwner={Boolean(uid && pack?.group?.ownerUserId === uid)}
              busy={busy}
              onRaceAction={setRace}
              loggedIn={Boolean(uid)}
              onConnectFit={connectFit}
              onConnectStrava={connectStrava}
              onLogin={() => router.push(`/?next=/g/${code}`)}
              onSync={syncFit}
              syncing={busy === 'sync'}
              groupName={pack?.group?.name}
              onRenameGroup={renameGroup}
              onSetMemberPhoto={setMemberPhoto}
            />
          )}
        </main>
      </div>
    </>
  );
}

function chip(theme, active = false) {
  return {
    border: `1px solid ${active ? theme.blue : theme.cardBorder}`,
    background: active ? `${theme.blue}22` : (theme.cardBg || theme.panelBg),
    color: theme.textHeading,
    borderRadius: 999,
    padding: '10px 14px',
    fontWeight: 800,
    fontSize: 13,
    cursor: 'pointer',
  };
}
