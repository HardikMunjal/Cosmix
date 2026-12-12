import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { restoreUserSession } from '../lib/auth-client';
import { canAccessHarbor } from '../lib/harborAccess';
import { HarborPanel } from '../lib/HarborPanel';
import { MobileBottomNav } from '../lib/MobileNav';
import { useTheme } from '../lib/ThemePicker';
import { resolveWellnessApiBase } from '../lib/runningShoes';

export default function HarborPage() {
  const router = useRouter();
  const { theme } = useTheme();
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    restoreUserSession(router, setUser).finally(() => setReady(true));
  }, [router]);

  useEffect(() => {
    if (!ready || !user) return;
    if (!canAccessHarbor(user)) {
      router.replace('/dashboard');
    }
  }, [ready, user, router]);

  if (!ready || !user) {
    return (
      <div style={{ minHeight: '100vh', background: theme.bg || '#0f172a', color: theme.textMuted, padding: 24 }}>
        Loading…
      </div>
    );
  }

  if (!canAccessHarbor(user)) {
    return null;
  }

  return (
    <div style={{ minHeight: '100vh', background: theme.bg || '#0f172a', color: theme.text, padding: '16px 16px 96px' }}>
      <div style={{ maxWidth: 920, margin: '0 auto', display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <button
            type="button"
            onClick={() => router.push('/dashboard')}
            style={{
              background: 'transparent',
              border: 'none',
              color: theme.textMuted,
              fontWeight: 700,
              cursor: 'pointer',
              padding: 0,
            }}
          >
            ← Dashboard
          </button>
          <button
            type="button"
            onClick={() => router.push('/running-analytics?sport=ledger')}
            style={{
              background: 'transparent',
              border: `1px solid ${theme.cardBorder}`,
              color: theme.text,
              borderRadius: 999,
              padding: '8px 12px',
              fontWeight: 700,
              cursor: 'pointer',
              fontSize: 12,
            }}
          >
            Open in Other sports
          </button>
        </div>
        <HarborPanel theme={theme} userId={user.id} apiBase={resolveWellnessApiBase()} />
      </div>
      <MobileBottomNav
        theme={theme}
        activeId="home"
        items={[
          { id: 'home', label: 'Home', icon: '⌂', href: '/dashboard' },
          { id: 'run', label: 'Training', icon: '🏃', href: '/running-analytics' },
          { id: 'ledger', label: 'Ledger', icon: '📓', href: '/harbor' },
          { id: 'wellness', label: 'Wellness', icon: '✦', href: '/wellness' },
        ]}
      />
    </div>
  );
}
