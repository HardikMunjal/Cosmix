import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { StepAvatar } from './StepAvatar';

function lastSeriesDays(row, count = 5) {
  const series = Array.isArray(row?.series) ? row.series : [];
  return series.slice(-count).map((point) => ({
    date: point.date,
    steps: Number(point.steps || 0),
  }));
}

function PersonStatsPopup({ person, onClose }) {
  useEffect(() => {
    if (!person || typeof document === 'undefined') return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [person, onClose]);

  if (!person || typeof document === 'undefined') return null;
  const goals = goalDayCounts(person);
  const last5 = lastSeriesDays(person, 5);
  const maxLast = Math.max(1, ...last5.map((day) => day.steps), TODAY_GOAL);
  const color = userColor(person, 0);
  const tiles = [
    { label: 'Highest day', value: fmt(person.bestDaySteps), sub: niceDate(person.bestDayDate) || 'Best single day', accent: DARK.pink },
    { label: 'Avg / day', value: fmt(person.avgDailySteps), sub: 'Across tracked days', accent: DARK.cyan },
    { label: 'Total steps', value: fmt(person.totalSteps), sub: 'All counted steps', accent: DARK.gold },
    { label: 'Today', value: fmt(person.todaySteps), sub: `Goal ${fmt(TODAY_GOAL)}`, accent: DARK.cyan },
    { label: 'This week', value: fmt(person.weekSteps), sub: 'Last 7 days', accent: DARK.violet },
    { label: 'This month', value: fmt(person.monthSteps), sub: 'Calendar month', accent: DARK.orange },
    { label: '7k days', value: String(goals.days7k), sub: 'Days ≥ 7,000', accent: DARK.cyan },
    { label: '10k days', value: String(goals.days10k), sub: 'Days ≥ 10,000', accent: DARK.gold },
  ];
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${personLabel(person)} stats`}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(2,6,23,0.72)',
        display: 'grid',
        placeItems: 'center',
        padding: 'max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom))',
        boxSizing: 'border-box',
        overflow: 'auto',
        WebkitOverflowScrolling: 'touch',
      }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 520,
          maxHeight: 'min(88vh, 760px)',
          overflowY: 'auto',
          borderRadius: 24,
          background: 'linear-gradient(180deg, #152033 0%, #0b1220 100%)',
          border: '1px solid rgba(148,163,184,0.28)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
          padding: '14px 14px 18px',
          color: DARK.text,
          boxSizing: 'border-box',
          margin: 'auto',
        }}
      >
        <div style={{ width: 42, height: 4, borderRadius: 999, background: 'rgba(148,163,184,0.35)', margin: '0 auto 12px' }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <StepAvatar user={person} size={56} theme={DARK} rank={person.isSelf ? 1 : undefined} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: color }}>
              Member stats
            </div>
            <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: '-0.03em', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {personLabel(person)}{person.isSelf ? ' · you' : ''}
            </div>
            <div style={{ fontSize: 12, color: DARK.muted, marginTop: 3 }}>
              {streakCopy(person)}{hrOf(person, 'avgHeartRate') ? ` · ${hrOf(person, 'avgHeartRate')}` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              border: '1px solid rgba(148,163,184,0.28)',
              background: 'rgba(15,23,42,0.8)',
              color: DARK.text,
              borderRadius: 999,
              padding: '8px 12px',
              fontWeight: 800,
              fontSize: 12,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            Close
          </button>
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: 8,
          marginTop: 14,
        }}>
          {tiles.map((tile) => (
            <div
              key={tile.label}
              style={{
                borderRadius: 16,
                padding: '10px 10px',
                background: hexAlpha(tile.accent, 0.10),
                border: `1px solid ${hexAlpha(tile.accent, 0.28)}`,
                minWidth: 0,
              }}
            >
              <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: tile.accent }}>{tile.label}</div>
              <div style={{ fontSize: 20, fontWeight: 900, letterSpacing: '-0.03em', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{tile.value}</div>
              <div style={{ fontSize: 11, color: DARK.muted, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tile.sub}</div>
            </div>
          ))}
        </div>

        <div style={{
          marginTop: 14,
          borderRadius: 18,
          padding: '12px 12px 14px',
          background: 'rgba(15,23,42,0.72)',
          border: '1px solid rgba(148,163,184,0.16)',
        }}>
          <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: DARK.cyan }}>
            Last 5 days
          </div>
          {last5.length ? (
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${last5.length}, minmax(0, 1fr))`, gap: 8, marginTop: 12, alignItems: 'end', minHeight: 110 }}>
              {last5.map((day) => {
                const height = Math.max(8, Math.round((day.steps / maxLast) * 88));
                const hit10 = day.steps >= 10000;
                const hit7 = day.steps >= 7000;
                return (
                  <div key={day.date} style={{ display: 'grid', justifyItems: 'center', gap: 6, minWidth: 0 }}>
                    <div style={{ fontSize: 10, fontWeight: 800, color: hit10 ? DARK.gold : hit7 ? DARK.cyan : DARK.muted }}>
                      {day.steps ? short(day.steps) : '—'}
                    </div>
                    <div style={{
                      width: '100%',
                      maxWidth: 34,
                      height,
                      borderRadius: 10,
                      background: hit10
                        ? `linear-gradient(180deg, ${DARK.gold}, ${hexAlpha(DARK.gold, 0.45)})`
                        : hit7
                          ? `linear-gradient(180deg, ${DARK.cyan}, ${hexAlpha(DARK.cyan, 0.4)})`
                          : `linear-gradient(180deg, ${color}, ${hexAlpha(color, 0.35)})`,
                    }} />
                    <div style={{ fontSize: 10, fontWeight: 700, color: DARK.muted }}>{dayNum(day.date)}</div>
                    <div style={{ fontSize: 9, color: DARK.dim }}>{weekday(day.date)}</div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ marginTop: 10, fontSize: 13, color: DARK.muted }}>No recent day data yet.</div>
          )}
          <div style={{ marginTop: 10, fontSize: 11, color: DARK.dim }}>
            Gold bar = 10k day · cyan tint = 7k day
          </div>
        </div>

        {(person.bestWeekSteps || person.bestDaySteps) ? (
          <div style={{ marginTop: 12, fontSize: 12, color: DARK.muted, lineHeight: 1.45 }}>
            Best week: <span style={{ color: DARK.text, fontWeight: 700 }}>{fmt(person.bestWeekSteps)}</span>
            {person.bestWeekStart ? ` (${niceDate(person.bestWeekStart)} – ${niceDate(person.bestWeekEnd)})` : ''}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

const DARK = {
  text: '#f1f5f9',
  muted: '#94a3b8',
  dim: '#64748b',
  orange: '#fb923c',
  gold: '#fbbf24',
  cyan: '#22d3ee',
  violet: '#a78bfa',
  pink: '#f472b6',
  green: '#34d399',
};

const LINE = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#06b6d4', '#f97316', '#84cc16'];

function paintPeople(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const ids = [...new Set(list.map((row) => String(row?.userId || row?.username || '')).filter(Boolean))].sort();
  return list.map((row, index) => {
    const id = String(row?.userId || row?.username || index);
    const slot = Math.max(0, ids.indexOf(id));
    return { ...row, color: LINE[(slot < 0 ? index : slot) % LINE.length] };
  });
}

function userColor(row, index = 0) {
  if (row?.color) return row.color;
  const id = String(row?.userId || row?.username || index);
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return LINE[hash % LINE.length];
}
const TODAY_GOAL = 10000;
const WEEK_GOAL = 70000;
const MONTH_GOAL = 200000;

function fmt(n) {
  return Math.round(Number(n || 0)).toLocaleString('en-IN');
}

function short(n) {
  const v = Math.round(Number(n || 0));
  if (v >= 100000) return `${(v / 100000).toFixed(1)}L`;
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k`;
  return String(v);
}

function bpm(n) {
  const v = Math.round(Number(n || 0));
  return v > 0 ? `${v} bpm` : '';
}

function mean(values) {
  const nums = (values || []).map((value) => Number(value || 0)).filter((value) => value > 0);
  if (!nums.length) return 0;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

function hrOf(row, key) {
  return bpm(row?.[key] || row?.avgHeartRate || row?.todayAvgHeartRate || 0);
}

function syncedAgo(iso) {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 45 * 1000) return 'just now';
  if (ms < 60 * 60 * 1000) return `${Math.max(1, Math.round(ms / 60000))} min ago`;
  if (ms < 24 * 60 * 60 * 1000) return `${Math.max(1, Math.round(ms / 3600000))}h ago`;
  return niceDate(String(iso).slice(0, 10));
}

function niceDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function weekday(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('en-IN', { weekday: 'narrow' });
}

function monthName(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('en-IN', { month: 'short' });
}

function dayNum(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return d.getDate();
}

function monthKey(iso) {
  return String(iso || '').slice(0, 7);
}

function seriesDays(people, fallback = 30) {
  const dates = (people[0]?.series || []).map((row) => row.date).filter(Boolean);
  if (dates.length) return dates;
  return lastActiveDays(people, fallback);
}

function shiftDay(iso, days) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function lastActiveDays(people, count = 7) {
  const dates = new Set();
  for (const row of people || []) {
    for (const point of row.series || []) dates.add(point.date);
  }
  const sortedDays = [...dates].sort();
  const withSteps = sortedDays.filter((day) => (people || []).some((row) => {
    const hit = (row.series || []).find((point) => point.date === day);
    return Number(hit?.steps || 0) > 0;
  }));
  if (withSteps.length >= count) return withSteps.slice(-count);
  if (withSteps.length) return withSteps;
  if (sortedDays.length) return sortedDays.slice(-count);
  return Array.from({ length: count }, (_, i) => shiftDay(new Date().toISOString().slice(0, 10), i - (count - 1)));
}

function sorted(rows, key) {
  return [...(rows || [])].sort((a, b) => Number(b[key] || 0) - Number(a[key] || 0));
}

function rankOf(rows, pred) {
  const index = rows.findIndex(pred);
  return index >= 0 ? index + 1 : null;
}

function nicePersonName(raw) {
  const value = String(raw || '').trim();
  if (!value || value.toLowerCase() === 'you') return '';
  if (value.includes('@')) {
    const local = value.split('@')[0].replace(/[._]+/g, ' ').replace(/\d+$/, '').trim();
    return local || value.split('@')[0];
  }
  return value;
}

function personLabel(row) {
  if (!row) return '—';
  const name = nicePersonName(row.displayName);
  const username = nicePersonName(row.username);
  if (row.isSelf) return name || username || 'You';
  return name || username || 'Friend';
}

function hoursLeftIst() {
  const now = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return Math.max(0, 24 - now.getUTCHours() - now.getUTCMinutes() / 60);
}

function projectedToday(row) {
  const today = Number(row?.todaySteps || 0);
  const pace = Number(row?.paceSteps || row?.avgDailySteps || 0);
  return Math.round(today + Math.max(0, pace) * (hoursLeftIst() / 24));
}

function chaseCopy(me, people) {
  if (!me) return '';
  const ranked = sorted(people, 'todaySteps');
  const index = ranked.findIndex((row) => row.userId === me.userId);
  if (index < 0) return '';
  if (index === 0) {
    const hunter = ranked[1];
    if (!hunter) return 'You’re #1 today';
    const gap = Number(me.todaySteps || 0) - Number(hunter.todaySteps || 0);
    if (gap <= 0) return `Hold #1 — ${personLabel(hunter)} is tied with you`;
    return `Hold #1 — ${personLabel(hunter)} is ${fmt(gap)} behind`;
  }
  const above = ranked[index - 1];
  const need = Math.max(1, Number(above.todaySteps || 0) - Number(me.todaySteps || 0));
  return `Pass ${personLabel(above)} with ${fmt(need)} more steps`;
}

function streakCopy(row) {
  const days = Number(row?.streakDays || 0);
  if (row?.streakBrokenYesterday && days === 0) return '10k streak broken — hit 10,000 today to start again';
  if (days > 0 && !row?.streakLive) return `${days}-day 10k streak · hit 10,000 today to keep it`;
  if (days > 0) return `${days}-day 10k streak`;
  return 'Hit 10,000 today to start a streak';
}

const MEDAL_MIN_STEPS = 3000;

function dailyMedals(people, when = 'today') {
  const taken = new Set();
  const pick = (id, label, hint, emoji, scoreOf, { allowZero = false } = {}) => {
    const scored = (people || [])
      .filter((row) => !taken.has(row.userId))
      .map((row) => ({ row, score: scoreOf(row) }))
      .filter((item) => item.score != null && Number.isFinite(item.score) && (allowZero || item.score > 0))
      .sort((a, b) => b.score - a.score);
    const winner = scored[0];
    if (!winner) return null;
    taken.add(winner.row.userId);
    return { id, label, hint, emoji, row: winner.row };
  };
  const steps = (row) => Number(when === 'yesterday' ? row.yesterdaySteps : row.todaySteps || 0);
  const prev = (row) => Number(when === 'yesterday' ? row.dayBeforeYesterdaySteps : row.yesterdaySteps || 0);
  const morning = (row) => Number(when === 'yesterday' ? row.yesterdayMorningSteps : row.morningSteps || 0);
  const evening = (row) => Number(when === 'yesterday' ? row.yesterdayEveningSteps : row.eveningSteps || 0);
  const heart = (row) => {
    if (when === 'yesterday') {
      const bpm = Number(row.yesterdayAvgHeartRate || 0);
      return bpm > 0 ? (200 - bpm) : 0;
    }
    return Number(row.hrDaysWeek || 0);
  };
  return [
    pick('climber', 'Climber', 'Biggest jump vs the day before', '📈', (row) => {
      if (steps(row) < MEDAL_MIN_STEPS) return null;
      return steps(row) - prev(row);
    }),
    pick('early', 'Early bird', 'Most steps before 9am', '🌅', (row) => {
      if (steps(row) < MEDAL_MIN_STEPS) return null;
      return morning(row);
    }),
    pick('closer', 'Closer', 'Most steps after 6pm', '🌙', (row) => {
      if (steps(row) < MEDAL_MIN_STEPS) return null;
      return evening(row);
    }),
    pick('steady', 'On pace', 'Closest to their usual daily steps — not the lowest score', '🎯', (row) => {
      const avg = Number(row.paceSteps || row.avgDailySteps || 0);
      const value = steps(row);
      if (value < MEDAL_MIN_STEPS || avg < MEDAL_MIN_STEPS) return null;
      return -Math.abs(value - avg);
    }, { allowZero: true }),
    pick('heart', 'Heart', when === 'yesterday' ? 'Best logged heart rate yesterday' : 'Most days with heart-rate this week', '❤️', (row) => heart(row)),
  ].filter(Boolean);
}

function hexAlpha(color, a) {
  const n = Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, '0');
  return `${color}${n}`;
}

function Name({ row }) {
  const self = Boolean(row?.isSelf);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
      <span style={{
        flex: 1,
        minWidth: 0,
        fontWeight: 600,
        fontSize: 13,
        lineHeight: 1.25,
        color: self ? '#67e8f9' : DARK.text,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      }}>
        {personLabel(row)}
      </span>
      {self ? (
        <span style={{
          flexShrink: 0,
          fontSize: 9,
          fontWeight: 800,
          letterSpacing: '0.08em',
          color: '#042f2e',
          background: '#22d3ee',
          borderRadius: 999,
          padding: '2px 7px',
        }}>
          YOU
        </span>
      ) : null}
    </div>
  );
}

function Heart({ text }) {
  if (!text) return null;
  return <span style={{ fontSize: 10, fontWeight: 600, color: '#f87171', flexShrink: 0 }}>{text}</span>;
}

function LinkDot({ on, label }) {
  return (
    <span style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 5,
      fontSize: 11,
      fontWeight: 600,
      color: on ? '#6ee7b7' : DARK.dim,
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: on ? '#34d399' : '#475569' }} />
      {label}
    </span>
  );
}

function Slice({ children }) {
  return (
    <div style={{
      display: 'grid',
      gap: 14,
      padding: '4px 0 32px',
      marginBottom: 8,
      borderBottom: '1px solid rgba(148,163,184,0.10)',
      width: '100%',
      maxWidth: '100%',
      minWidth: 0,
      overflow: 'hidden',
      boxSizing: 'border-box',
    }}>
      {children}
    </div>
  );
}

function DashLabel({ children, accent }) {
  return (
    <div style={{
      fontSize: 11,
      fontWeight: 800,
      letterSpacing: '0.16em',
      textTransform: 'uppercase',
      color: accent || DARK.dim,
      padding: '2px 2px 0',
    }}>
      {children}
    </div>
  );
}

function Ring({ value, max, color, label, size = 92, stroke = 8 }) {
  const r = (size / 2) - stroke - 2;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, Math.max(0, Number(value || 0) / Math.max(1, max)));
  const dash = c * pct;
  const cx = size / 2;
  return (
    <div style={{ display: 'grid', justifyItems: 'center', gap: 6, width: '100%', minWidth: 0, maxWidth: '100%' }}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        width="100%"
        height="auto"
        style={{
          display: 'block',
          maxWidth: size,
          aspectRatio: '1 / 1',
          filter: `drop-shadow(0 0 10px ${hexAlpha(color, 0.35)})`,
        }}
      >
        <circle cx={cx} cy={cx} r={r} fill="none" stroke="rgba(148,163,184,0.14)" strokeWidth={stroke} />
        <circle
          cx={cx}
          cy={cx}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
          transform={`rotate(-90 ${cx} ${cx})`}
        />
        <text x={cx} y={cx - 2} textAnchor="middle" fill="#f8fafc" fontSize={size > 100 ? 18 : 14} fontWeight="800">{short(value)}</text>
        <text x={cx} y={cx + 14} textAnchor="middle" fill="#94a3b8" fontSize="9">{Math.round(pct * 100)}%</text>
      </svg>
      {label ? <div style={{ fontSize: 11, fontWeight: 700, color: DARK.muted, letterSpacing: '0.04em', textTransform: 'uppercase' }}>{label}</div> : null}
    </div>
  );
}

function TodayStrip({ people, me }) {
  const ranked = sorted(people, 'todaySteps');
  const leader = ranked[0];
  if (!leader) return null;
  const hero = me || leader;
  const myRank = me ? rankOf(ranked, (row) => row.userId === me.userId) : null;
  const mySteps = Number(hero.todaySteps || 0);
  const leaderSteps = Number(leader.todaySteps || 0);
  const familyToday = people.reduce((sum, row) => sum + Number(row.todaySteps || 0), 0);
  const goalPct = Math.min(100, Math.round((mySteps / TODAY_GOAL) * 100));
  const gap = me && myRank > 1
    ? Math.max(0, Number(ranked[myRank - 2]?.todaySteps || 0) - mySteps)
    : 0;
  const chase = me ? chaseCopy(me, people) : '';
  const statusLine = me && myRank === 1
    ? (chase || 'You are leading today')
    : me
      ? `${personLabel(leader)} leads · you are ${fmt(gap)} behind`
      : `${personLabel(leader)} leads today`;
  return (
    <section style={{
      borderRadius: 24,
      padding: '14px 12px 14px',
      background: 'linear-gradient(145deg, rgba(34,211,238,0.18), rgba(251,191,36,0.10) 48%, #0b1220)',
      border: '1px solid rgba(34,211,238,0.32)',
      width: '100%',
      maxWidth: '100%',
      minWidth: 0,
      boxSizing: 'border-box',
      overflow: 'hidden',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', color: DARK.cyan }}>
            Today’s steps
          </div>
          <div style={{ fontSize: 34, fontWeight: 900, letterSpacing: '-0.04em', marginTop: 4, color: DARK.text, fontVariantNumeric: 'tabular-nums' }}>
            {fmt(mySteps)}
          </div>
          <div style={{ fontSize: 12, color: DARK.muted, marginTop: 2 }}>
            {me ? 'Your steps today' : `${personLabel(hero)} today`} · goal {fmt(TODAY_GOAL)}
          </div>
        </div>
        <div style={{ flexShrink: 0 }}>
          <Ring value={mySteps} max={TODAY_GOAL} color={DARK.cyan} label={`${goalPct}%`} size={78} stroke={7} />
        </div>
      </div>

      <div style={{ marginTop: 12, height: 8, borderRadius: 999, background: 'rgba(148,163,184,0.14)', overflow: 'hidden' }}>
        <div style={{
          width: `${goalPct}%`,
          height: '100%',
          borderRadius: 999,
          background: 'linear-gradient(90deg, #22d3ee, #67e8f9)',
        }} />
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
        gap: 8,
        marginTop: 12,
      }}>
        <div style={{
          borderRadius: 16,
          padding: '10px 8px',
          background: 'rgba(15,23,42,0.65)',
          border: '1px solid rgba(148,163,184,0.16)',
          minWidth: 0,
        }}>
          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: DARK.dim }}>Rank</div>
          <div style={{ fontSize: 20, fontWeight: 900, marginTop: 4, color: myRank === 1 ? DARK.gold : DARK.text }}>
            {myRank ? `#${myRank}` : '—'}
          </div>
          <div style={{ fontSize: 11, color: DARK.muted, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            of {people.length}
          </div>
        </div>
        <div style={{
          borderRadius: 16,
          padding: '10px 8px',
          background: 'rgba(15,23,42,0.65)',
          border: '1px solid rgba(148,163,184,0.16)',
          minWidth: 0,
        }}>
          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: DARK.dim }}>Leader</div>
          <div style={{ fontSize: 18, fontWeight: 900, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{fmt(leaderSteps)}</div>
          <div style={{ fontSize: 11, color: DARK.muted, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {personLabel(leader)}
          </div>
        </div>
        <div style={{
          borderRadius: 16,
          padding: '10px 8px',
          background: 'rgba(15,23,42,0.65)',
          border: '1px solid rgba(148,163,184,0.16)',
          minWidth: 0,
        }}>
          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: DARK.dim }}>Family</div>
          <div style={{ fontSize: 18, fontWeight: 900, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{short(familyToday)}</div>
          <div style={{ fontSize: 11, color: DARK.muted, marginTop: 2 }}>today total</div>
        </div>
      </div>

      <div style={{ marginTop: 12, fontSize: 13, fontWeight: 700, lineHeight: 1.35, color: DARK.text }}>
        {statusLine}
      </div>
    </section>
  );
}

function MedalList({ title, medals }) {
  if (!medals.length) return null;
  return (
    <section style={{
      borderRadius: 20,
      padding: '12px 14px',
      background: '#101a2c',
      border: '1px solid rgba(148,163,184,0.16)',
    }}>
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', color: DARK.gold, marginBottom: 10 }}>{title}</div>
      <div style={{ display: 'grid', gap: 8 }}>
        {medals.map((medal) => (
          <div key={`${title}-${medal.id}`} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 18, width: 24, textAlign: 'center', flexShrink: 0 }}>{medal.emoji}</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: DARK.muted }}>{medal.label}</div>
              <div style={{ fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{personLabel(medal.row)}</div>
              {medal.hint ? <div style={{ fontSize: 11, color: DARK.dim, marginTop: 1 }}>{medal.hint}</div> : null}
            </div>
            {medal.row.isSelf ? (
              <span style={{ fontSize: 10, fontWeight: 800, color: '#042f2e', background: '#22d3ee', borderRadius: 999, padding: '2px 7px' }}>YOU</span>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

function MedalsBar({ people }) {
  const today = dailyMedals(people, 'today');
  const yesterday = dailyMedals(people, 'yesterday');
  if (!today.length && !yesterday.length) return null;
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <MedalList title="Today’s medals" medals={today} />
      <MedalList title="Yesterday’s medals" medals={yesterday} />
    </div>
  );
}

function StreakStrip({ people, onPersonOpen }) {
  if (!people.length) return null;
  return (
    <div className="gh-streak-scroll" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
      {people.map((row) => (
        <button
          key={`st-${row.userId}`}
          type="button"
          onClick={onPersonOpen ? () => onPersonOpen(row) : undefined}
          style={{
            flex: '0 0 auto',
            borderRadius: 16,
            padding: '8px 10px',
            background: row.streakLive ? 'rgba(251,146,60,0.14)' : 'rgba(148,163,184,0.08)',
            border: `1px solid ${row.streakLive ? 'rgba(251,146,60,0.35)' : 'rgba(148,163,184,0.16)'}`,
            minWidth: 108,
            textAlign: 'left',
            color: 'inherit',
            cursor: onPersonOpen ? 'pointer' : 'default',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{personLabel(row)}</div>
          <div style={{ fontSize: 12, color: row.streakDays ? DARK.orange : DARK.muted, marginTop: 3 }}>
            {row.streakDays ? `🔥 ${row.streakDays}d 10k` : 'no 10k'} {row.streakBrokenYesterday && !row.streakDays ? 'broken' : ''}
          </div>
        </button>
      ))}
    </div>
  );
}

function MyKpis({ me, people, race, onPersonOpen }) {
  const hero = me || people[0] || null;
  if (!hero) return null;
  const raceFrom = race?.startedOn ? niceDate(race.startedOn) : '';
  const maxTotal = Math.max(10000, ...people.map((row) => Number(row.totalSteps || 0)));
  const chase = chaseCopy(hero, people);
  return (
    <section style={{
      borderRadius: 28,
      padding: '18px 12px 20px',
      background: 'radial-gradient(120% 140% at 0% 0%, rgba(34,211,238,0.22), #101a2c 52%)',
      border: '1px solid rgba(34,211,238,0.28)',
      boxShadow: '0 18px 40px rgba(0,0,0,0.28)',
      width: '100%',
      maxWidth: '100%',
      minWidth: 0,
      boxSizing: 'border-box',
      overflow: 'hidden',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <StepAvatar user={hero} size={52} theme={DARK} rank={1} onClick={onPersonOpen ? () => onPersonOpen(hero) : undefined} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', color: DARK.cyan }}>
            {me ? 'Your stats' : 'Stats'}
          </div>
          <Name row={hero} />
          <Heart text={hrOf(hero, 'avgHeartRate')} />
          <div style={{ fontSize: 12, color: DARK.orange, marginTop: 4, fontWeight: 700 }}>
            🔥 {streakCopy(hero)}
          </div>
        </div>
      </div>
      {chase ? (
        <div style={{
          borderRadius: 16,
          padding: '10px 12px',
          marginBottom: 14,
          background: 'rgba(34,211,238,0.12)',
          border: '1px solid rgba(34,211,238,0.28)',
          fontSize: 14,
          fontWeight: 700,
          lineHeight: 1.35,
        }}>
          {chase}
        </div>
      ) : null}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
        gap: 10,
        marginBottom: 14,
        width: '100%',
        minWidth: 0,
      }}>
        <div style={{
          borderRadius: 20,
          padding: '14px 12px',
          background: 'rgba(251,191,36,0.14)',
          border: '1px solid rgba(251,191,36,0.35)',
          minWidth: 0,
        }}>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: DARK.gold }}>Avg steps / day</div>
          <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: '-0.04em', marginTop: 6, color: DARK.text }}>{fmt(hero.avgDailySteps)}</div>
          <div style={{ fontSize: 12, color: DARK.muted, marginTop: 4 }}>{raceFrom ? `Since ${raceFrom}` : 'Across tracked days'}</div>
        </div>
        <div style={{
          borderRadius: 20,
          padding: '14px 12px',
          background: 'rgba(34,211,238,0.12)',
          border: '1px solid rgba(34,211,238,0.32)',
          minWidth: 0,
        }}>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: DARK.cyan }}>Total steps</div>
          <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: '-0.04em', marginTop: 6, color: DARK.text }}>{fmt(hero.totalSteps)}</div>
          <div style={{ fontSize: 12, color: DARK.muted, marginTop: 4 }}>{raceFrom ? `From ${raceFrom}` : 'All saved steps'}</div>
        </div>
      </div>
      <div style={{ display: 'grid', justifyItems: 'center', marginBottom: 14, width: '100%', minWidth: 0 }}>
        <Ring value={hero.totalSteps} max={maxTotal} color={DARK.gold} label="Total vs group" size={112} stroke={10} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, width: '100%', minWidth: 0 }}>
        <Ring value={hero.todaySteps} max={TODAY_GOAL} color={DARK.cyan} label="Today" />
        <Ring value={hero.weekSteps} max={WEEK_GOAL} color={DARK.violet} label="Week" />
        <Ring value={hero.monthSteps} max={MONTH_GOAL} color={DARK.orange} label="Month" />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 8, marginTop: 12, width: '100%', minWidth: 0 }}>
        <MiniStat color={DARK.pink} label="Best day" value={fmt(hero.bestDaySteps)} sub={niceDate(hero.bestDayDate)} />
        <MiniStat
          color={DARK.violet}
          label="Best week"
          value={fmt(hero.bestWeekSteps)}
          sub={hero.bestWeekStart ? `${niceDate(hero.bestWeekStart)} – ${niceDate(hero.bestWeekEnd)}` : ''}
        />
      </div>
    </section>
  );
}

function MiniStat({ color, label, value, sub }) {
  return (
    <div style={{
      borderRadius: 18,
      padding: '10px 10px',
      background: hexAlpha(color, 0.10),
      border: `1px solid ${hexAlpha(color, 0.28)}`,
      minWidth: 0,
      maxWidth: '100%',
      overflow: 'hidden',
      boxSizing: 'border-box',
    }}>
      <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.03em', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value || '0'}</div>
      {sub ? <div style={{ fontSize: 11, color: DARK.muted, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</div> : null}
    </div>
  );
}

function goalDayCounts(row) {
  let days7k = 0;
  let days10k = 0;
  for (const point of row?.series || []) {
    const steps = Number(point?.steps || 0);
    if (steps >= 7000) days7k += 1;
    if (steps >= 10000) days10k += 1;
  }
  return { days7k, days10k };
}

function GoalDaysBoard({ people, onPersonOpen }) {
  const rows = people.map((row, index) => {
    const counts = goalDayCounts(row);
    return {
      ...row,
      color: userColor(row, index),
      days7k: counts.days7k,
      days10k: counts.days10k,
    };
  }).sort((a, b) => (b.days10k - a.days10k) || (b.days7k - a.days7k));
  if (!rows.length) return null;
  return (
    <section style={{
      borderRadius: 26,
      overflow: 'hidden',
      background: '#101a2c',
      border: '1px solid rgba(52,211,153,0.28)',
      width: '100%',
      maxWidth: '100%',
      minWidth: 0,
      boxSizing: 'border-box',
    }}>
      <div style={{ padding: '14px 14px 8px' }}>
        <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: DARK.green }}>
          7k & 10k days
        </div>
        <div style={{ fontSize: 12, color: DARK.muted, marginTop: 3 }}>
          Days each person hit 7,000 and 10,000 steps
        </div>
      </div>
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.4fr) 64px 64px',
        gap: 8,
        padding: '6px 14px 8px',
        fontSize: 11,
        fontWeight: 800,
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
        color: DARK.dim,
      }}>
        <div>Person</div>
        <div style={{ textAlign: 'right' }}>7k days</div>
        <div style={{ textAlign: 'right' }}>10k days</div>
      </div>
      {rows.map((row) => (
        <div
          key={`goal-${row.userId}`}
          role={onPersonOpen ? 'button' : undefined}
          tabIndex={onPersonOpen ? 0 : undefined}
          onClick={onPersonOpen ? () => onPersonOpen(row) : undefined}
          onKeyDown={onPersonOpen ? (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onPersonOpen(row);
            }
          } : undefined}
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.4fr) 64px 64px',
            gap: 8,
            alignItems: 'center',
            padding: '11px 14px',
            borderTop: '1px solid rgba(148,163,184,0.08)',
            background: row.isSelf ? 'rgba(52,211,153,0.10)' : 'transparent',
            cursor: onPersonOpen ? 'pointer' : 'default',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <StepAvatar user={row} size={28} theme={DARK} onClick={onPersonOpen ? () => onPersonOpen(row) : undefined} />
            <Name row={row} />
          </div>
          <div style={{ textAlign: 'right', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: DARK.cyan }}>
            {row.days7k}
          </div>
          <div style={{ textAlign: 'right', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: DARK.gold }}>
            {row.days10k}
          </div>
        </div>
      ))}
    </section>
  );
}

function Leaderboard({ title, hint, rows, valueKey, hrKey, accent, onPersonOpen }) {
  const ranked = sorted(rows, valueKey);
  const max = Math.max(1, ...ranked.map((row) => Number(row[valueKey] || 0)));
  const meRank = rankOf(ranked, (row) => row.isSelf);
  return (
    <section style={{
      borderRadius: 26,
      overflow: 'hidden',
      background: '#101a2c',
      border: `1px solid ${hexAlpha(accent, 0.32)}`,
    }}>
      <div style={{ padding: '14px 14px 10px', display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: accent }}>{title}</div>
          {hint ? <div style={{ fontSize: 12, color: DARK.muted, marginTop: 3 }}>{hint}</div> : null}
        </div>
        {meRank ? <div style={{ fontSize: 12, color: accent, fontWeight: 700 }}>You #{meRank}</div> : null}
      </div>
      {ranked.map((row, index) => {
        const value = Number(row[valueKey] || 0);
        const width = Math.max(8, (value / max) * 100);
        const self = Boolean(row.isSelf);
        const leader = index === 0;
        return (
          <div key={`${title}-${row.userId}`} style={{
            padding: '12px 14px 13px',
            background: self
              ? `linear-gradient(90deg, ${hexAlpha(accent, 0.28)}, ${hexAlpha(accent, 0.08)} 62%, transparent)`
              : leader
                ? 'linear-gradient(90deg, rgba(251,191,36,0.12), transparent 70%)'
                : 'transparent',
            boxShadow: self ? `inset 4px 0 0 ${accent}` : 'none',
            borderTop: '1px solid rgba(148,163,184,0.08)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 22, textAlign: 'center', flexShrink: 0 }}>
                {leader ? <span style={{ fontSize: 16, filter: 'drop-shadow(0 0 6px #fbbf24)' }}>👑</span> : (
                  <span style={{ fontSize: 13, fontWeight: 800, color: DARK.dim }}>{index + 1}</span>
                )}
              </div>
              <StepAvatar
                user={row}
                size={36}
                theme={DARK}
                rank={index + 1}
                onClick={onPersonOpen ? () => onPersonOpen(row) : undefined}
              />
              <span style={{ width: 12, height: 12, borderRadius: 4, background: userColor(row, index), flexShrink: 0, boxShadow: `0 0 0 1px rgba(255,255,255,0.18)` }} />
              <Name row={row} />
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{
                  fontSize: 20,
                  fontWeight: 800,
                  letterSpacing: '-0.03em',
                  color: self ? accent : DARK.text,
                  fontVariantNumeric: 'tabular-nums',
                }}>
                  {fmt(value)}
                </div>
                <Heart text={hrOf(row, hrKey)} />
              </div>
            </div>
            <div style={{ margin: '8px 0 0 32px', height: 6, borderRadius: 999, background: 'rgba(148,163,184,0.12)', overflow: 'hidden' }}>
              <div style={{
                width: `${width}%`,
                height: '100%',
                borderRadius: 999,
                background: self
                  ? `linear-gradient(90deg, ${accent}, #818cf8)`
                  : leader
                    ? `linear-gradient(90deg, ${accent}, #fb923c)`
                    : 'linear-gradient(90deg, #334155, #94a3b8)',
              }} />
            </div>
          </div>
        );
      })}
    </section>
  );
}

function ChartCard({ title, hint, accent, children }) {
  return (
    <section style={{
      borderRadius: 26,
      padding: '14px 10px 16px 12px',
      background: 'linear-gradient(180deg, #121c30 0%, #0d1524 100%)',
      border: `1px solid ${hexAlpha(accent, 0.28)}`,
      overflow: 'hidden',
      maxWidth: '100%',
    }}>
      <DashLabel accent={accent}>{title}</DashLabel>
      {hint ? <div style={{ fontSize: 12, color: DARK.muted, marginTop: 4, paddingRight: 4 }}>{hint}</div> : null}
      <div style={{ marginTop: 10 }}>{children}</div>
    </section>
  );
}

function niceStep(span, target = 4) {
  const raw = Math.max(1, Number(span) || 1) / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const nrm = raw / mag;
  let step = 10;
  if (nrm <= 1) step = 1;
  else if (nrm <= 2) step = 2;
  else if (nrm <= 2.5) step = 2.5;
  else if (nrm <= 5) step = 5;
  return step * mag;
}

function axisTicks(rawMax, rawMin = 0) {
  const lo = Math.max(0, Number(rawMin) || 0);
  const hi = Math.max(lo + 1, Number(rawMax) || 1);
  const step = niceStep(Math.max(1, hi - lo), 4);
  const bottom = Math.max(0, Math.floor(lo / step) * step);
  const top = Math.max(bottom + step, Math.ceil(hi / step) * step);
  const ticks = [];
  for (let value = bottom; value <= top + step * 0.01; value += step) ticks.push(value);
  return { top, bottom, ticks };
}

function ScrollPlot({ height = 188, minInner = 240, yMax, yMin = 0, rightPad = 16, children }) {
  const scrollRef = useRef(null);
  const [viewW, setViewW] = useState(240);
  const AXIS = 40;
  const padT = 16;
  const padB = 36;
  const padL = 10;
  const padR = rightPad;
  const { top, bottom, ticks } = axisTicks(yMax, yMin);
  const plotWidth = Math.max(minInner + padL + padR, viewW || 0);
  const plotH = height - padT - padB;
  const span = Math.max(1, top - bottom);
  const yFor = (value) => padT + plotH - ((Number(value || 0) - bottom) / span) * plotH;

  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (!node) return undefined;
    const read = () => setViewW(node.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollLeft = Math.max(0, node.scrollWidth - node.clientWidth);
  }, [plotWidth]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return undefined;
    const onWheel = (event) => {
      const maxScroll = node.scrollWidth - node.clientWidth;
      if (maxScroll <= 0) return;
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      node.scrollLeft = Math.max(0, Math.min(maxScroll, node.scrollLeft + event.deltaX));
      event.preventDefault();
    };
    let dragging = false;
    let armed = false;
    let startX = 0;
    let startY = 0;
    let startScroll = 0;
    const onDown = (event) => {
      if (event.pointerType === 'touch' || event.button !== 0) return;
      armed = true;
      dragging = false;
      startX = event.clientX;
      startY = event.clientY;
      startScroll = node.scrollLeft;
    };
    const onMove = (event) => {
      if (!armed && !dragging) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!dragging) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) >= Math.abs(dx)) {
          armed = false;
          return;
        }
        dragging = true;
        node.setPointerCapture(event.pointerId);
        node.style.cursor = 'grabbing';
      }
      node.scrollLeft = startScroll - dx;
    };
    const onUp = () => {
      armed = false;
      dragging = false;
      node.style.cursor = 'grab';
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    node.addEventListener('pointerdown', onDown);
    node.addEventListener('pointermove', onMove);
    node.addEventListener('pointerup', onUp);
    node.addEventListener('pointercancel', onUp);
    return () => {
      node.removeEventListener('wheel', onWheel);
      node.removeEventListener('pointerdown', onDown);
      node.removeEventListener('pointermove', onMove);
      node.removeEventListener('pointerup', onUp);
      node.removeEventListener('pointercancel', onUp);
    };
  }, [plotWidth]);

  return (
    <div style={{ display: 'flex', alignItems: 'stretch', width: '100%', maxWidth: '100%', minWidth: 0, overflow: 'hidden' }}>
      <svg width={AXIS} height={height} style={{ flexShrink: 0, display: 'block' }}>
        {ticks.map((tick) => (
          <g key={`y-${tick}`}>
            <text x={AXIS - 8} y={yFor(tick) + 3} textAnchor="end" fill="#94a3b8" fontSize="10" fontWeight="600">{short(tick)}</text>
            <line x1={AXIS - 4} y1={yFor(tick)} x2={AXIS} y2={yFor(tick)} stroke="rgba(148,163,184,0.45)" strokeWidth="1" />
          </g>
        ))}
        <line x1={AXIS - 0.5} y1={padT} x2={AXIS - 0.5} y2={height - padB} stroke="rgba(148,163,184,0.55)" strokeWidth="1.25" />
      </svg>
      <div
        ref={scrollRef}
        className="gh-chart-scroll"
        style={{
          flex: 1,
          minWidth: 0,
          overflowX: plotWidth > (viewW || 0) + 2 ? 'auto' : 'hidden',
          overflowY: 'visible',
          cursor: 'grab',
          touchAction: 'pan-x pan-y',
          overscrollBehaviorY: 'auto',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <svg width={plotWidth} height={height} style={{ display: 'block' }}>
          {ticks.map((tick) => (
            <line
              key={`g-${tick}`}
              x1={0}
              y1={yFor(tick)}
              x2={plotWidth}
              y2={yFor(tick)}
              stroke={tick === 0 ? 'rgba(148,163,184,0.42)' : 'rgba(148,163,184,0.14)'}
              strokeWidth={tick === 0 ? 1.25 : 1}
            />
          ))}
          {typeof children === 'function'
            ? children({ yFor, padT, padB, padL, padR, plotH, plotWidth, height, top })
            : children}
        </svg>
      </div>
    </div>
  );
}

function xTickLabel({ x, top, sub, height, padB }) {
  return (
    <g>
      <line x1={x} y1={height - padB} x2={x} y2={height - padB + 4} stroke="rgba(148,163,184,0.45)" strokeWidth="1" />
      <text x={x} y={height - 16} textAnchor="middle" fill="#cbd5e1" fontSize="10" fontWeight="700">{top}</text>
      {sub ? <text x={x} y={height - 4} textAnchor="middle" fill="#64748b" fontSize="8">{sub}</text> : null}
    </g>
  );
}

function TodayBarChart({ people }) {
  const ranked = sorted(people, 'todaySteps');
  const colored = ranked.map((row, index) => ({ ...row, color: userColor(row, index) }));
  const max = Math.max(TODAY_GOAL, 1, ...colored.map((row) => Number(row.todaySteps || 0)));
  const family = colored.reduce((sum, row) => sum + Number(row.todaySteps || 0), 0);
  if (!colored.length) return null;
  return (
    <ChartCard
      title="Steps today"
      hint={`Who walked more today · family total ${fmt(family)}`}
      accent={DARK.cyan}
    >
      <ScrollPlot height={198} minInner={Math.max(280, colored.length * 56)} yMax={max}>
        {({ yFor, padL, padR, padB, plotWidth, height }) => {
          const inner = plotWidth - padL - padR;
          const groupW = inner / Math.max(1, colored.length);
          const barW = Math.max(18, Math.min(42, groupW - 16));
          return (
            <g>
              <line
                x1={padL}
                y1={yFor(TODAY_GOAL)}
                x2={plotWidth - padR}
                y2={yFor(TODAY_GOAL)}
                stroke="rgba(34,211,238,0.45)"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              {colored.map((row, index) => {
                const steps = Number(row.todaySteps || 0);
                const x = padL + index * groupW + (groupW - barW) / 2;
                const y = yFor(steps);
                const base = yFor(0);
                const name = personLabel(row);
                return (
                  <g key={`today-${row.userId}`}>
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={Math.max(2, base - y)}
                      fill={row.color}
                      opacity={row.isSelf ? 1 : 0.86}
                      rx="6"
                    />
                    <text x={x + barW / 2} y={Math.max(12, y - 6)} textAnchor="middle" fill={row.color} fontSize="10" fontWeight="700">
                      {short(steps)}
                    </text>
                    {xTickLabel({
                      x: x + barW / 2,
                      top: name.length > 8 ? `${name.slice(0, 7)}…` : name,
                      sub: row.isSelf ? 'you' : '',
                      height,
                      padB,
                    })}
                  </g>
                );
              })}
            </g>
          );
        }}
      </ScrollPlot>
      <Legend people={colored} />
      <div style={{ marginTop: 8, fontSize: 12, color: DARK.muted }}>Dashed line is 10,000 today.</div>
    </ChartCard>
  );
}

function WeeklyBarChart({ people }) {
  const allDays = seriesDays(people, 7);
  const dayKeys = allDays.slice(-7);
  const colored = people.map((row, index) => ({ ...row, color: userColor(row, index) }));
  const totals = dayKeys.map((day) => colored.reduce((sum, row) => {
    const hit = (row.series || []).find((point) => point.date === day);
    return sum + Number(hit?.steps || 0);
  }, 0));
  const max = Math.max(1, ...totals);
  const monthGaps = dayKeys.reduce((n, day, i) => n + (i && monthKey(day) !== monthKey(dayKeys[i - 1]) ? 1 : 0), 0);
  const gapW = 14;
  const focus = colored.find((row) => row.isSelf) || colored[0];
  const shownTotal = dayKeys.reduce((sum, day) => {
    const hit = (focus?.series || []).find((point) => point.date === day);
    return sum + Number(hit?.steps || 0);
  }, 0);

  return (
    <ChartCard
      title="Steps this week"
      hint={dayKeys[0] ? `${niceDate(dayKeys[0])} – ${niceDate(dayKeys[dayKeys.length - 1])} · each day’s steps` : 'This week'}
      accent={DARK.violet}
    >
      <ScrollPlot height={198} minInner={Math.max(320, dayKeys.length * 52 + monthGaps * gapW)} yMax={max}>
        {({ yFor, padL, padR, padB, plotWidth, height }) => {
          const inner = plotWidth - padL - padR - monthGaps * gapW;
          const groupW = inner / Math.max(1, dayKeys.length);
          let xCursor = padL;
          const laid = dayKeys.map((day, i) => {
            if (i && monthKey(day) !== monthKey(dayKeys[i - 1])) xCursor += gapW;
            const x = xCursor;
            xCursor += groupW;
            return { day, x, monthStart: !i || monthKey(day) !== monthKey(dayKeys[i - 1]) };
          });
          return (
            <g>
              {laid.map((slot, dayIndex) => {
                const barW = Math.max(14, groupW - 12);
                const x = slot.x + (groupW - barW) / 2;
                const focusHit = (focus?.series || []).find((point) => point.date === slot.day);
                const focusSteps = Number(focusHit?.steps || 0);
                const total = totals[dayIndex];
                const rects = [];
                let stacked = 0;
                colored.forEach((row) => {
                  const hit = (row.series || []).find((point) => point.date === slot.day);
                  const steps = Number(hit?.steps || 0);
                  const y0 = yFor(stacked);
                  stacked += steps;
                  const y1 = yFor(stacked);
                  rects.push(
                    <rect
                      key={`${slot.day}-${row.userId}`}
                      x={x}
                      y={y1}
                      width={barW}
                      height={Math.max(0, y0 - y1)}
                      fill={row.color}
                      opacity={row.isSelf ? 1 : 0.78}
                      rx="4"
                    />,
                  );
                });
                return (
                  <g key={slot.day}>
                    {rects}
                    {total ? (
                      <text x={x + barW / 2} y={Math.max(12, yFor(total) - 6)} textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700">
                        {focusSteps ? short(focusSteps) : short(total)}
                      </text>
                    ) : null}
                    {xTickLabel({
                      x: x + barW / 2,
                      top: dayNum(slot.day),
                      sub: slot.monthStart ? monthName(slot.day) : weekday(slot.day),
                      height,
                      padB,
                    })}
                  </g>
                );
              })}
            </g>
          );
        }}
      </ScrollPlot>
      <Legend people={colored} />
      {focus ? (
        <div style={{ marginTop: 8, fontSize: 13, fontWeight: 700, color: DARK.cyan }}>
          {personLabel(focus)} in these days · {fmt(shownTotal)}
        </div>
      ) : null}
    </ChartCard>
  );
}

function TotalLineChart({ people }) {
  const colored = people.map((row, index) => {
    let running = 0;
    const points = (row.series || []).map((point) => {
      running += Number(point.steps || 0);
      return { date: point.date, total: running };
    });
    return { ...row, color: userColor(row, index), points };
  }).filter((row) => row.points.length);
  const max = Math.max(1, ...colored.flatMap((row) => row.points.map((point) => point.total)));
  const len = Math.max(1, ...(colored.map((row) => row.points.length)));
  const dates = colored[0]?.points.map((point) => point.date) || [];

  const finals = colored
    .map((row) => ({
      ...row,
      total: Number(row.points[row.points.length - 1]?.total || 0),
    }))
    .sort((a, b) => b.total - a.total);

  return (
    <ChartCard title="Total steps over time" hint="Running total · how totals grow day by day" accent={DARK.gold}>
      <ScrollPlot height={198} minInner={Math.max(360, (len - 1) * 36)} yMax={max} rightPad={56}>
        {({ yFor, padL, padR, padB, plotWidth, height }) => {
          const spacing = (plotWidth - padL - padR) / Math.max(1, len - 1);
          const xFor = (index) => padL + index * spacing;
          const labelEvery = len > 16 ? 5 : len > 8 ? 3 : 1;
          return (
            <g>
              {colored.map((row, rowIndex) => {
                const d = row.points.map((point, index) => `${index === 0 ? 'M' : 'L'}${xFor(index).toFixed(1)} ${yFor(point.total).toFixed(1)}`).join(' ');
                const last = row.points[row.points.length - 1];
                const lastX = xFor(row.points.length - 1);
                const lastY = yFor(last?.total || 0);
                const labelX = Math.min(plotWidth - padR + 4, lastX + 6);
                return (
                  <g key={row.userId}>
                    <path d={d} fill="none" stroke={row.color} strokeWidth={row.isSelf ? 3.4 : 2.6} strokeLinecap="round" opacity={1} />
                    {row.points.map((point, index) => (
                      Number(point.total) > 0 && (index === row.points.length - 1 || index % Math.max(1, Math.floor(len / 8)) === 0) ? (
                        <circle key={`${row.userId}-${point.date}`} cx={xFor(index)} cy={yFor(point.total)} r={row.isSelf ? 3.2 : 2.4} fill={row.color} />
                      ) : null
                    ))}
                    {last ? (
                      <text
                        x={labelX}
                        y={Math.max(14, Math.min(height - padB - 4, lastY + 3 + (rowIndex % 3) * 11 - 11))}
                        fill={row.color}
                        fontSize="10"
                        fontWeight="700"
                      >
                        {short(last.total)}
                      </text>
                    ) : null}
                  </g>
                );
              })}
              {dates.map((day, index) => {
                const show = index === 0 || index === len - 1 || index % labelEvery === 0 || (index && monthKey(day) !== monthKey(dates[index - 1]));
                if (!show) return <line key={`t-${day}`} x1={xFor(index)} y1={height - padB} x2={xFor(index)} y2={height - padB + 3} stroke="rgba(148,163,184,0.28)" strokeWidth="1" />;
                return (
                  <g key={`x-${day}`}>
                    {xTickLabel({
                      x: xFor(index),
                      top: dayNum(day),
                      sub: monthName(day),
                      height,
                      padB,
                    })}
                  </g>
                );
              })}
            </g>
          );
        }}
      </ScrollPlot>
      <Legend people={colored} />
      <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
        {finals.map((row) => (
          <div key={`end-${row.userId}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: row.color, flexShrink: 0 }} />
              <span style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{personLabel(row)}</span>
            </div>
            <span style={{ fontSize: 14, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: row.isSelf ? DARK.gold : DARK.text, flexShrink: 0 }}>
              {fmt(row.total)}
            </span>
          </div>
        ))}
      </div>
    </ChartCard>
  );
}

function DailyStepsChart({ people }) {
  const dayKeys = lastActiveDays(people, 14);
  const colored = people.map((row, index) => ({
    ...row,
    color: userColor(row, index),
    points: dayKeys.map((day) => {
      const hit = (row.series || []).find((point) => point.date === day);
      return { date: day, steps: Number(hit?.steps || 0) };
    }),
  }));
  const max = Math.max(1, ...colored.flatMap((row) => row.points.map((point) => point.steps)));
  const len = Math.max(1, dayKeys.length);

  return (
    <ChartCard
      title="Daily steps"
      hint={dayKeys[0] ? `${niceDate(dayKeys[0])} – ${niceDate(dayKeys[dayKeys.length - 1])} · each day` : 'Daily steps'}
      accent={DARK.cyan}
    >
      <ScrollPlot height={198} minInner={Math.max(380, (len - 1) * 44)} yMax={max}>
        {({ yFor, padL, padR, padB, plotWidth, height }) => {
          const spacing = (plotWidth - padL - padR) / Math.max(1, len - 1);
          const xFor = (index) => padL + index * spacing;
          const labelEvery = len > 10 ? 2 : 1;
          return (
            <g>
              {colored.map((row) => {
                const d = row.points.map((point, index) => `${index === 0 ? 'M' : 'L'}${xFor(index).toFixed(1)} ${yFor(point.steps).toFixed(1)}`).join(' ');
                const last = row.points[row.points.length - 1];
                return (
                  <g key={row.userId}>
                    <path d={d} fill="none" stroke={row.color} strokeWidth={row.isSelf ? 3.4 : 2.6} strokeLinecap="round" opacity={1} />
                    {row.points.map((point, index) => (
                      <circle key={`${row.userId}-${point.date}`} cx={xFor(index)} cy={yFor(point.steps)} r={row.isSelf ? 3.2 : 2.4} fill={row.color} opacity={point.steps ? 1 : 0.35} />
                    ))}
                    {last ? (
                      <text x={Math.min(plotWidth - 4, xFor(len - 1) + 8)} y={yFor(last.steps) + 3} fill={row.color} fontSize="10" fontWeight="700">{short(last.steps)}</text>
                    ) : null}
                  </g>
                );
              })}
              {dayKeys.map((day, index) => {
                if (index !== 0 && index !== len - 1 && index % labelEvery !== 0) {
                  return <line key={`t-${day}`} x1={xFor(index)} y1={height - padB} x2={xFor(index)} y2={height - padB + 3} stroke="rgba(148,163,184,0.28)" strokeWidth="1" />;
                }
                return (
                  <g key={`x-${day}`}>
                    {xTickLabel({
                      x: xFor(index),
                      top: dayNum(day),
                      sub: monthName(day),
                      height,
                      padB,
                    })}
                  </g>
                );
              })}
            </g>
          );
        }}
      </ScrollPlot>
      <Legend people={colored} />
    </ChartCard>
  );
}

function MonthBarChart({ people, monthHint }) {
  const ranked = sorted(people, 'monthSteps').map((row, index) => ({ ...row, color: userColor(row, index) }));
  const max = Math.max(1, ...ranked.map((row) => Number(row.monthSteps || 0)));
  if (!ranked.length) return null;
  return (
    <ChartCard
      title="Steps this month"
      hint={monthHint || 'Simple month totals for everyone'}
      accent={DARK.orange}
    >
      <div style={{ display: 'grid', gap: 10, marginTop: 4 }}>
        {ranked.map((row, index) => {
          const value = Number(row.monthSteps || 0);
          const width = Math.max(6, (value / max) * 100);
          return (
            <div key={`month-bar-${row.userId}`} style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline', marginBottom: 5 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span style={{ fontSize: 12, fontWeight: 800, color: DARK.dim, width: 16 }}>{index + 1}</span>
                  <span style={{ width: 10, height: 10, borderRadius: 3, background: row.color, flexShrink: 0 }} />
                  <span style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {personLabel(row)}{row.isSelf ? ' · you' : ''}
                  </span>
                </div>
                <span style={{ fontSize: 14, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: row.isSelf ? DARK.orange : DARK.text, flexShrink: 0 }}>
                  {fmt(value)}
                </span>
              </div>
              <div style={{ height: 10, borderRadius: 999, background: 'rgba(148,163,184,0.12)', overflow: 'hidden' }}>
                <div style={{
                  width: `${width}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: `linear-gradient(90deg, ${row.color}, ${hexAlpha(row.color, 0.55)})`,
                }} />
              </div>
            </div>
          );
        })}
      </div>
    </ChartCard>
  );
}

function MyWeekPanel({ me }) {
  const series = Array.isArray(me?.series) ? me.series : [];
  const week = series.slice(-7);
  const prev = series.slice(-14, -7);
  const toHrDay = (row) => ({
    date: row.date,
    steps: Number(row.steps || 0),
    hr: Number(row.avgHeartRate || 0) || 0,
    minHr: Number(row.minHeartRate || 0) || 0,
    maxHr: Number(row.maxHeartRate || 0) || 0,
  });
  const stepDays = week.map(toHrDay);
  const weekSteps = stepDays.reduce((sum, row) => sum + row.steps, 0);
  const maxSteps = Math.max(1, ...stepDays.map((row) => row.steps), TODAY_GOAL);
  const weekHrs = stepDays.map((row) => row.hr).filter((value) => value > 0);
  const prevHrs = prev.map((row) => Number(row.avgHeartRate || 0)).filter((value) => value > 0);
  const hrDays = weekHrs.length ? stepDays : series.filter((row) => Number(row.avgHeartRate || 0) > 0).slice(-7).map(toHrDay);
  const hrThisWeek = Boolean(weekHrs.length);
  const hrValues = hrDays.map((row) => row.hr).filter((value) => value > 0);
  const weekAvgHr = mean(hrThisWeek ? weekHrs : hrValues);
  const prevAvgHr = mean(prevHrs);
  const high = hrDays.reduce((best, row) => (row.hr > Number(best?.hr || 0) ? row : best), null);
  const low = hrDays.filter((row) => row.hr > 0).reduce((best, row) => (!best || row.hr < best.hr ? row : best), null);
  const peak = hrDays.reduce((best, row) => {
    const peakHr = Math.max(row.maxHr, row.hr);
    return peakHr > Number(best?.peak || 0) ? { ...row, peak: peakHr } : best;
  }, null);
  const early = mean(hrValues.slice(0, Math.min(3, hrValues.length)));
  const late = mean(hrValues.slice(Math.max(0, hrValues.length - 3)));
  const vsLast = prevAvgHr > 0 && weekAvgHr > 0 ? weekAvgHr - prevAvgHr : 0;
  const vsEarly = early > 0 && late > 0 ? late - early : 0;
  const climb = hrValues.length >= 2 ? hrValues[hrValues.length - 1] - hrValues[0] : 0;
  const rising = (vsLast >= 5) || (vsEarly >= 4 && hrValues.length >= 4) || climb >= 8;
  const hrMax = Math.max(1, ...hrDays.map((row) => Math.max(row.hr, row.maxHr)), weekAvgHr, 80);
  const hrMinRaw = Math.min(...hrValues, weekAvgHr || 80);
  const hrMin = hrMinRaw > 0 ? Math.max(0, hrMinRaw - 12) : 0;
  const color = userColor(me || {}, 0);
  const weekHint = stepDays[0] ? `${niceDate(stepDays[0].date)} – ${niceDate(stepDays[stepDays.length - 1].date)}` : 'This week';
  const hrHint = hrThisWeek
    ? weekHint
    : (hrDays[0] ? `Latest readings ${niceDate(hrDays[0].date)} – ${niceDate(hrDays[hrDays.length - 1].date)}` : '');

  if (!me) return null;

  return (
    <section style={{
      borderRadius: 26,
      padding: '14px 12px 16px',
      background: 'linear-gradient(180deg, #15122a 0%, #0d1524 100%)',
      border: `1px solid ${hexAlpha(DARK.pink, 0.32)}`,
      overflow: 'hidden',
      maxWidth: '100%',
    }}>
      <DashLabel accent={DARK.pink}>Your week in detail</DashLabel>
      <div style={{ fontSize: 12, color: DARK.muted, marginTop: 4 }}>{weekHint} · only your steps and heart rate</div>

      <div style={{ marginTop: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: DARK.violet }}>Weekly steps</div>
          <div style={{ fontSize: 13, fontWeight: 800, color: DARK.text }}>{fmt(weekSteps)} / {fmt(WEEK_GOAL)}</div>
        </div>
        <div style={{ marginTop: 6, height: 10, borderRadius: 999, background: 'rgba(148,163,184,0.14)', overflow: 'hidden' }}>
          <div style={{
            width: `${Math.min(100, (weekSteps / WEEK_GOAL) * 100)}%`,
            height: '100%',
            borderRadius: 999,
            background: `linear-gradient(90deg, ${DARK.violet}, ${DARK.cyan})`,
          }} />
        </div>
      </div>

      <div style={{ marginTop: 12 }}>
        <ScrollPlot height={188} minInner={280} yMax={maxSteps}>
          {({ yFor, padL, padR, padB, plotWidth, height }) => {
            const n = Math.max(1, stepDays.length);
            const groupW = (plotWidth - padL - padR) / n;
            const goalY = yFor(TODAY_GOAL);
            return (
              <g>
                <line x1={padL} y1={goalY} x2={plotWidth - padR} y2={goalY} stroke="rgba(34,211,238,0.45)" strokeWidth="1" strokeDasharray="4 4" />
                <text x={plotWidth - padR} y={goalY - 4} textAnchor="end" fill={DARK.cyan} fontSize="8">10k</text>
                {stepDays.map((row, index) => {
                  const barW = Math.max(14, groupW - 10);
                  const x = padL + index * groupW + (groupW - barW) / 2;
                  const y1 = yFor(row.steps);
                  const y0 = yFor(0);
                  return (
                    <g key={row.date}>
                      <rect x={x} y={y1} width={barW} height={Math.max(0, y0 - y1)} fill={color} rx="5" />
                      {row.steps ? (
                        <text x={x + barW / 2} y={Math.max(12, y1 - 6)} textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700">{short(row.steps)}</text>
                      ) : null}
                      {xTickLabel({
                        x: x + barW / 2,
                        top: dayNum(row.date),
                        sub: weekday(row.date),
                        height,
                        padB,
                      })}
                    </g>
                  );
                })}
              </g>
            );
          }}
        </ScrollPlot>
      </div>

      {rising ? (
        <div style={{
          marginTop: 12,
          borderRadius: 16,
          padding: '10px 12px',
          background: 'rgba(248,113,113,0.12)',
          border: '1px solid rgba(248,113,113,0.42)',
        }}>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#fca5a5' }}>Heart rate alert</div>
          <div style={{ fontSize: 13, color: '#fecaca', marginTop: 4, lineHeight: 1.4 }}>
            {vsLast >= 5
              ? `Average heart rate is up ${Math.round(vsLast)} bpm vs last week.`
              : `Heart rate is climbing (${Math.round(hrValues[0] || early)} → ${Math.round(hrValues[hrValues.length - 1] || late)} bpm).`}
          </div>
        </div>
      ) : null}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
        <MiniStat color={DARK.pink} label="Week avg HR" value={weekAvgHr ? bpm(weekAvgHr) : '—'} sub={hrThisWeek ? (prevAvgHr ? `Last week ${bpm(prevAvgHr)}` : 'This week') : (hrHint || 'Latest')} />
        <MiniStat color="#f87171" label="HR record" value={peak?.peak ? bpm(peak.peak) : (high?.hr ? bpm(high.hr) : '—')} sub={peak?.date || high?.date ? niceDate(peak?.date || high?.date) : 'No HR yet'} />
        <MiniStat color={DARK.orange} label="Highest day" value={high?.hr ? bpm(high.hr) : '—'} sub={high?.date ? niceDate(high.date) : ''} />
        <MiniStat color={DARK.cyan} label="Lowest day" value={low?.hr ? bpm(low.hr) : '—'} sub={low?.date ? niceDate(low.date) : ''} />
      </div>

      <div style={{ marginTop: 14 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#f87171', marginBottom: 6 }}>Weekly heart rate</div>
        {hrHint && !hrThisWeek ? <div style={{ fontSize: 11, color: DARK.muted, marginBottom: 6 }}>{hrHint}</div> : null}
        {hrValues.length ? (
          <ScrollPlot height={176} minInner={280} yMax={hrMax + 8} yMin={hrMin}>
            {({ yFor, padL, padR, padB, plotWidth, height }) => {
              const n = Math.max(1, hrDays.length);
              const spacing = (plotWidth - padL - padR) / Math.max(1, n - 1);
              const xFor = (index) => padL + index * spacing;
              const d = hrDays.map((row, index) => `${index === 0 ? 'M' : 'L'}${xFor(index).toFixed(1)} ${yFor(row.hr || hrMin).toFixed(1)}`).join(' ');
              return (
                <g>
                  <path d={d} fill="none" stroke="#f87171" strokeWidth="2.4" strokeLinecap="round" />
                  {hrDays.map((row, index) => (
                    <g key={`hr-${row.date}`}>
                      <circle cx={xFor(index)} cy={yFor(row.hr || hrMin)} r="3.2" fill={row.hr ? '#f87171' : 'rgba(148,163,184,0.35)'} />
                      {row.hr ? (
                        <text x={xFor(index)} y={yFor(row.hr) - 8} textAnchor="middle" fill="#fecaca" fontSize="9" fontWeight="700">{Math.round(row.hr)}</text>
                      ) : null}
                      {xTickLabel({
                        x: xFor(index),
                        top: dayNum(row.date),
                        sub: monthName(row.date),
                        height,
                        padB,
                      })}
                    </g>
                  ))}
                </g>
              );
            }}
          </ScrollPlot>
        ) : (
          <div style={{ fontSize: 13, color: DARK.muted, padding: '12px 4px' }}>No heart-rate days this week. Wear your watch while walking.</div>
        )}
      </div>

      {hrValues.length ? (
        <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, hrDays.length)}, 1fr)`, gap: 4 }}>
          {hrDays.map((row) => (
            <div key={`log-${row.date}`} style={{ textAlign: 'center', padding: '6px 2px', borderRadius: 10, background: row.hr ? 'rgba(248,113,113,0.10)' : 'rgba(148,163,184,0.06)' }}>
              <div style={{ fontSize: 9, color: DARK.dim }}>{dayNum(row.date)}</div>
              <div style={{ fontSize: 11, fontWeight: 800, color: row.hr ? '#fecaca' : DARK.dim }}>{row.hr ? Math.round(row.hr) : '—'}</div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function GroupNameBar({ name, isOwner, busy, onRename }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name || 'Family');
  useEffect(() => {
    if (!editing) setValue(name || 'Family');
  }, [name, editing]);
  return (
    <section style={{
      borderRadius: 20,
      padding: '12px 14px',
      background: '#101a2c',
      border: '1px solid rgba(148,163,184,0.14)',
      display: 'grid',
      gap: 8,
    }}>
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#94a3b8' }}>Group name</div>
      {editing && isOwner ? (
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={40}
            style={{
              flex: 1,
              height: 40,
              borderRadius: 12,
              border: '1px solid rgba(148,163,184,0.35)',
              background: '#0b1220',
              color: '#f8fafc',
              WebkitTextFillColor: '#f8fafc',
              caretColor: '#f8fafc',
              padding: '0 12px',
              fontSize: 16,
              fontWeight: 700,
            }}
          />
          <button
            type="button"
            disabled={busy || !value.trim()}
            onClick={() => {
              onRename?.(value.trim());
              setEditing(false);
            }}
            style={actionBtn(true)}
          >
            Save
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{
            fontSize: 22,
            fontWeight: 800,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            color: '#f8fafc',
            letterSpacing: '-0.02em',
          }}
          >
            {name || 'Family'}
          </div>
          {isOwner && onRename ? (
            <button type="button" onClick={() => { setValue(name || 'Family'); setEditing(true); }} style={actionBtn(false)}>Rename</button>
          ) : null}
        </div>
      )}
    </section>
  );
}

function Legend({ people }) {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
      {people.slice(0, 6).map((row) => (
        <span key={`lg-${row.userId}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: DARK.muted, maxWidth: 90 }}>
          <span style={{ width: 12, height: 12, borderRadius: 4, background: row.color, flexShrink: 0, boxShadow: `0 0 0 1px rgba(255,255,255,0.18)` }} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{personLabel(row)}</span>
        </span>
      ))}
    </div>
  );
}

function ConnectCard({ fitOn, stravaOn, loggedIn, onConnectFit, onConnectStrava, onLogin }) {
  if (fitOn && stravaOn) return null;
  return (
    <section style={{
      borderRadius: 20,
      padding: '12px 14px',
      background: 'rgba(251,146,60,0.08)',
      border: '1px solid rgba(251,146,60,0.28)',
      display: 'grid',
      gap: 10,
    }}>
      <div>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: DARK.orange }}>Link your data</div>
        <div style={{ fontSize: 13, color: DARK.muted, marginTop: 4, lineHeight: 1.4 }}>
          {loggedIn ? 'Connect Fit for all-day steps and heart rate. Strava is optional for runs.' : 'Log in, then connect Google Fit and Strava so your steps show here.'}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {!loggedIn ? (
          <button type="button" onClick={onLogin} style={actionBtn(true)}>Log in to connect</button>
        ) : (
          <>
            {!fitOn ? <button type="button" onClick={onConnectFit} style={actionBtn(true)}>Connect Google Fit</button> : null}
            {!stravaOn ? <button type="button" onClick={onConnectStrava} style={actionBtn(false)}>Connect Strava</button> : null}
          </>
        )}
      </div>
    </section>
  );
}

function todayInput() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 280;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read image'));
    };
    img.src = url;
  });
}

function RaceBar({ race, isOwner, busy, onRaceAction }) {
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [startDay, setStartDay] = useState(race?.startedOn || todayInput());
  const live = Boolean(race?.live);
  const started = Boolean(race?.startedOn);
  let status = 'No race yet. Pick a start date so dashboards count from that day.';
  if (live) status = `${race.name || 'Race'} · dashboards from ${niceDate(race.startedOn)}`;
  else if (started) status = `${race.name || 'Race'} stopped · ${niceDate(race.startedOn)} – ${niceDate(race.endedOn)}`;

  function go(action) {
    if (String(pin) !== '12345') {
      setPinError('Enter password 12345');
      return;
    }
    if ((action === 'start' || action === 'new') && !startDay) {
      setPinError('Pick a start date');
      return;
    }
    setPinError('');
    onRaceAction?.(action, pin, startDay);
  }

  return (
    <section style={{
      borderRadius: 20,
      padding: '12px 14px',
      background: live ? 'rgba(34,211,238,0.08)' : '#101a2c',
      border: `1px solid ${live ? 'rgba(34,211,238,0.28)' : 'rgba(148,163,184,0.14)'}`,
      display: 'grid',
      gap: 10,
    }}>
      <div>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: live ? DARK.cyan : DARK.dim }}>
          {live ? 'Counting now' : started ? 'Stopped' : 'Race'}
        </div>
        <div style={{ fontSize: 13, color: DARK.muted, marginTop: 4, lineHeight: 1.4 }}>{status}</div>
      </div>
      {isOwner && onRaceAction ? (
        <div style={{ display: 'grid', gap: 8 }}>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: DARK.muted }}>Count from date</span>
            <input
              type="date"
              value={startDay}
              max={todayInput()}
              onChange={(e) => setStartDay(e.target.value)}
              style={{
                height: 40,
                borderRadius: 12,
                border: '1px solid rgba(148,163,184,0.22)',
                background: '#0b1220',
                color: '#f8fafc',
                padding: '0 12px',
                fontSize: 14,
              }}
            />
          </label>
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Password"
            autoComplete="off"
            style={{
              height: 40,
              borderRadius: 12,
              border: `1px solid ${pinError ? 'rgba(248,113,113,0.5)' : 'rgba(148,163,184,0.22)'}`,
              background: '#0b1220',
              color: '#f8fafc',
              padding: '0 12px',
              fontSize: 14,
            }}
          />
          {pinError ? <div style={{ fontSize: 12, color: '#f87171' }}>{pinError}</div> : null}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!live ? (
              <button type="button" disabled={busy} onClick={() => go(started ? 'new' : 'start')} style={actionBtn(true)}>
                {started ? 'New race' : 'Start'}
              </button>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => go('stop')} style={actionBtn(false)}>Stop</button>
                <button type="button" disabled={busy} onClick={() => go('new')} style={actionBtn(true)}>New race</button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function MemberPhotos({ people, isOwner, busy, onSetPhoto, onPersonOpen }) {
  const others = (people || []).filter((row) => !row.isSelf);
  if (!isOwner || !onSetPhoto || !others.length) return null;
  return (
    <section style={{
      borderRadius: 20,
      padding: '12px 14px',
      background: '#101a2c',
      border: '1px solid rgba(148,163,184,0.14)',
      display: 'grid',
      gap: 10,
    }}>
      <div>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: DARK.pink }}>Pictures</div>
        <div style={{ fontSize: 13, color: DARK.muted, marginTop: 4, lineHeight: 1.4 }}>Only you can add photos for other members. Tap a photo to see stats.</div>
      </div>
      {others.map((row) => (
        <div key={`photo-${row.userId}`} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <StepAvatar user={row} size={44} theme={DARK} onClick={onPersonOpen ? () => onPersonOpen(row) : undefined} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{personLabel(row)}</div>
            <div style={{ fontSize: 11, color: DARK.dim }}>{row.avatar ? 'Photo set' : 'No photo'}</div>
          </div>
          <label style={{ ...actionBtn(true), display: 'inline-flex', alignItems: 'center' }}>
            {busy === `photo-${row.userId}` ? 'Saving' : 'Add photo'}
            <input
              type="file"
              accept="image/*"
              hidden
              disabled={Boolean(busy)}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                try {
                  const dataUrl = await compressImageFile(file);
                  await onSetPhoto(row.userId, dataUrl);
                } catch (_) {
                  /* ignore */
                }
              }}
            />
          </label>
        </div>
      ))}
    </section>
  );
}

function actionBtn(primary) {
  return {
    border: `1px solid ${primary ? 'rgba(34,211,238,0.45)' : 'rgba(148,163,184,0.22)'}`,
    background: primary ? 'rgba(34,211,238,0.16)' : 'transparent',
    color: '#f8fafc',
    borderRadius: 999,
    padding: '8px 12px',
    fontWeight: 700,
    fontSize: 12,
    cursor: 'pointer',
  };
}

export function GroupBoardView({
  members,
  status,
  race,
  isOwner,
  busy,
  onRaceAction,
  loggedIn,
  onConnectFit,
  onConnectStrava,
  onLogin,
  onSync,
  syncing,
  groupName,
  onRenameGroup,
  onSetMemberPhoto,
}) {
  const people = useMemo(
    () => paintPeople(Array.isArray(members) ? members.filter((row) => !String(row.userId || '').startsWith('demo-')) : []),
    [members],
  );
  const [selectedPersonId, setSelectedPersonId] = useState('');
  const me = people.find((row) => row.isSelf) || null;
  const fitOn = status?.connected ?? Boolean(me?.fitLinked);
  const stravaOn = status?.stravaLinked ?? Boolean(me?.stravaLinked);
  const lastSync = me?.lastSyncAt || '';
  const days = seriesDays(people, 30);
  const weekDays = days.slice(-7);
  const monthHint = days[0] ? `${monthName(days[0])} ${dayNum(days[0])} – ${monthName(days[days.length - 1])} ${dayNum(days[days.length - 1])}` : 'Last 30 days';
  const weekHint = weekDays[0] ? `${niceDate(weekDays[0])} – ${niceDate(weekDays[weekDays.length - 1])}` : 'Last 7 days';
  const selectedPerson = people.find((row) => String(row.userId) === String(selectedPersonId)) || null;
  const openPerson = (row) => {
    if (!row?.userId) return;
    setSelectedPersonId(String(row.userId));
  };

  return (
    <div style={{ display: 'grid', gap: 12, color: DARK.text, fontFamily: "ui-sans-serif, system-ui, -apple-system, sans-serif", minWidth: 0, width: '100%', maxWidth: '100%', overflowX: 'hidden', boxSizing: 'border-box' }}>
      <style>{`
        .gh-chart-scroll { scrollbar-width: none; -ms-overflow-style: none; }
        .gh-chart-scroll::-webkit-scrollbar { display: none; width: 0; height: 0; }
        .gh-streak-scroll { scrollbar-width: none; -ms-overflow-style: none; }
        .gh-streak-scroll::-webkit-scrollbar { display: none; width: 0; height: 0; }
      `}</style>
      <PersonStatsPopup person={selectedPerson} onClose={() => setSelectedPersonId('')} />
      <TodayStrip people={people} me={me} />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, padding: '0 2px', flexWrap: 'wrap', minWidth: 0, width: '100%' }}>
        <div style={{ minWidth: 0, flex: '1 1 160px' }}>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', color: DARK.dim }}>Family steps</div>
          <div style={{ fontSize: 11, color: DARK.muted, marginTop: 3 }}>
            {me?.avgDailySteps ? `Your avg ${fmt(me.avgDailySteps)} steps/day` : ''}
            {me?.avgDailySteps && (syncing || lastSync) ? ' · ' : ''}
            {syncing ? 'Syncing Google Fit…' : lastSync ? `Synced ${syncedAgo(lastSync)}` : (!me?.avgDailySteps ? 'Refresh or tap Sync to pull Fit' : '')}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>
          <LinkDot on={fitOn} label="Fit" />
          <LinkDot on={stravaOn} label="Strava" />
          {loggedIn && fitOn && onSync ? (
            <button
              type="button"
              onClick={onSync}
              disabled={Boolean(syncing)}
              style={{
                border: '1px solid rgba(34,211,238,0.35)',
                background: 'rgba(34,211,238,0.12)',
                color: '#a5f3fc',
                borderRadius: 999,
                padding: '6px 10px',
                fontSize: 11,
                fontWeight: 800,
                cursor: syncing ? 'wait' : 'pointer',
              }}
            >
              {syncing ? 'Syncing' : 'Sync'}
            </button>
          ) : null}
        </div>
      </div>

      <Slice>
        <Leaderboard
          title="Total steps"
          hint={race?.startedOn
            ? `Everyone’s total from ${niceDate(race.startedOn)}${race.endedOn ? ` – ${niceDate(race.endedOn)}` : ''}`
            : 'Everyone’s total steps'}
          rows={people}
          valueKey="totalSteps"
          hrKey="avgHeartRate"
          accent={DARK.gold}
          onPersonOpen={openPerson}
        />
        <GoalDaysBoard people={people} onPersonOpen={openPerson} />
        <Leaderboard
          title="Avg steps / day"
          hint="Most important pace figure · higher average wins long term"
          rows={people}
          valueKey="avgDailySteps"
          hrKey="avgHeartRate"
          accent={DARK.cyan}
          onPersonOpen={openPerson}
        />
      </Slice>

      <Slice>
        <Leaderboard
          title="Steps today"
          hint="Who has more steps today"
          rows={people}
          valueKey="todaySteps"
          hrKey="todayAvgHeartRate"
          accent={DARK.cyan}
          onPersonOpen={openPerson}
        />
        <TodayBarChart people={people} />
      </Slice>

      <Slice>
        <MyKpis me={me} people={people} race={race} onPersonOpen={openPerson} />
        <StreakStrip people={people} onPersonOpen={openPerson} />
        <MedalsBar people={people} />
      </Slice>

      <Slice>
        <TotalLineChart people={people} />
      </Slice>

      <Slice>
        <Leaderboard title="Steps this week" hint={weekHint} rows={people} valueKey="weekSteps" hrKey="weekAvgHeartRate" accent={DARK.violet} onPersonOpen={openPerson} />
        <WeeklyBarChart people={people} />
      </Slice>

      <Slice>
        <Leaderboard title="Steps this month" hint={monthHint} rows={people} valueKey="monthSteps" hrKey="avgHeartRate" accent={DARK.orange} onPersonOpen={openPerson} />
        <MonthBarChart people={people} monthHint={monthHint} />
      </Slice>

      <Slice>
        <MyWeekPanel me={me || people[0]} />
      </Slice>

      <Slice>
        <DashLabel>Start</DashLabel>
        <ConnectCard
          fitOn={fitOn}
          stravaOn={stravaOn}
          loggedIn={Boolean(loggedIn || me)}
          onConnectFit={onConnectFit}
          onConnectStrava={onConnectStrava}
          onLogin={onLogin}
        />
        <GroupNameBar name={groupName} isOwner={isOwner} busy={busy} onRename={onRenameGroup} />
        <RaceBar race={race} isOwner={isOwner} busy={busy} onRaceAction={onRaceAction} />
        <MemberPhotos people={people} isOwner={isOwner} busy={busy} onSetPhoto={onSetMemberPhoto} onPersonOpen={openPerson} />
      </Slice>
    </div>
  );
}
