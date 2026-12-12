import { useCallback, useEffect, useMemo, useState } from 'react';
import { DepthBars, DepthMetric } from './RunningModernCharts';

const DEFAULT_SCORING = {
  cgtPerUnit: -10,
  whiskyPer10ml: -1,
  cleanDayBonus: 25,
};

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function fmtDelta(n, unit = '') {
  const v = Number(n) || 0;
  if (v === 0) return `flat${unit ? ` ${unit}` : ''}`;
  const sign = v > 0 ? '+' : '';
  return `${sign}${v}${unit ? ` ${unit}` : ''}`;
}

function previewPoints(cgt, whiskyMl, scoring = DEFAULT_SCORING) {
  const c = Math.max(0, Math.round(Number(cgt) || 0));
  const w = Math.max(0, Number(whiskyMl) || 0);
  const clean = c <= 0 && w <= 0;
  const cgtPoints = c * Number(scoring.cgtPerUnit || -10);
  const whiskyPoints = w > 0 ? Math.ceil(w / 10) * Number(scoring.whiskyPer10ml || -1) : 0;
  const cleanBonus = clean ? Number(scoring.cleanDayBonus || 25) : 0;
  return {
    points: Number((cgtPoints + whiskyPoints + cleanBonus).toFixed(1)),
    cgtPoints,
    whiskyPoints,
    cleanBonus,
    clean,
  };
}

export function HarborPanel({ theme, userId, apiBase = '' }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [date, setDate] = useState(todayIso());
  const [cgt, setCgt] = useState(0);
  const [whiskyMl, setWhiskyMl] = useState(0);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const base = String(apiBase || '').replace(/\/$/, '');
  const scoring = snapshot?.stats?.scoring || DEFAULT_SCORING;
  const live = useMemo(() => previewPoints(cgt, whiskyMl, scoring), [cgt, whiskyMl, scoring]);

  const applyDay = (day) => {
    setCgt(day?.cgt || 0);
    setWhiskyMl(day?.whiskyMl || 0);
    setNote(day?.note || '');
  };

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${base}/wellness/harbor/${encodeURIComponent(userId)}`, { cache: 'no-store' });
      if (res.status === 403) {
        setError('Not available');
        setSnapshot(null);
        return;
      }
      if (!res.ok) throw new Error('Could not load Harbor');
      const payload = await res.json();
      setSnapshot(payload);
      const today = payload?.stats?.today;
      if (today) {
        setDate(today.date);
        applyDay(today);
      } else {
        setDate(todayIso());
        applyDay(null);
      }
    } catch (err) {
      setError(err.message || 'Load failed');
    } finally {
      setLoading(false);
    }
  }, [base, userId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!snapshot?.days) return;
    const match = (snapshot.days || []).find((d) => d.date === date);
    if (match) applyDay(match);
    else if (!(snapshot.days || []).some((d) => d.date === date)) applyDay(null);
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!userId || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`${base}/wellness/harbor/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date,
          cgt: Number(cgt) || 0,
          whiskyMl: Number(whiskyMl) || 0,
          note: String(note || '').slice(0, 280),
        }),
      });
      if (res.status === 403) {
        setError('Not available');
        return;
      }
      if (!res.ok) throw new Error('Save failed');
      const payload = await res.json();
      setSnapshot(payload);
      if (payload?.day) applyDay(payload.day);
    } catch (err) {
      setError(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const bumpCgt = (delta) => setCgt((v) => Math.max(0, Math.min(200, Number(v || 0) + delta)));
  const bumpWhisky = (delta) => setWhiskyMl((v) => Math.max(0, Math.min(5000, Number((Number(v || 0) + delta).toFixed(0)))));

  const stats = snapshot?.stats;
  const weekCgtBars = useMemo(
    () => (stats?.weeklySeries || []).map((row) => ({
      label: row.label,
      value: row.cgt,
      isCurrent: row.week === (stats?.weeklySeries || []).slice(-1)[0]?.week,
    })),
    [stats],
  );
  const weekWhiskyBars = useMemo(
    () => (stats?.weeklySeries || []).map((row) => ({
      label: row.label,
      value: row.whiskyMl,
      isCurrent: row.week === (stats?.weeklySeries || []).slice(-1)[0]?.week,
    })),
    [stats],
  );
  const weekPointsBars = useMemo(
    () => (stats?.weeklySeries || []).map((row) => ({
      label: row.label,
      value: row.points,
      isCurrent: row.week === (stats?.weeklySeries || []).slice(-1)[0]?.week,
    })),
    [stats],
  );

  const card = {
    background: theme.cardBg || 'rgba(15,23,42,0.72)',
    border: `1px solid ${theme.cardBorder || 'rgba(148,163,184,0.22)'}`,
    borderRadius: 16,
    padding: 16,
  };

  if (loading) {
    return <div style={{ ...card, color: theme.textMuted }}>Loading Harbor…</div>;
  }

  if (error && !snapshot) {
    return <div style={{ ...card, color: theme.red || '#f87171' }}>{error}</div>;
  }

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
          <div>
            <div style={{ fontSize: 12, letterSpacing: 0.08, textTransform: 'uppercase', color: theme.textMuted, fontWeight: 700 }}>Private · Hardi only</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: theme.text }}>Harbor</div>
            <div style={{ fontSize: 13, color: theme.textMuted, marginTop: 4 }}>
              Track CGT + whisky. Intake costs points; clean days earn +{scoring.cleanDayBonus}.
            </div>
          </div>
          <div style={{ fontSize: 12, color: theme.textMuted, maxWidth: 280, textAlign: 'right' }}>{stats?.taperHint}</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }} className="sport-4col">
        <DepthMetric
          label="Week points"
          value={fmtDelta(stats?.week?.points || 0)}
          sub={fmtDelta(stats?.weekDeltaPoints, 'vs last')}
          accent={(stats?.week?.points || 0) >= 0 ? (theme.green || '#22c55e') : (theme.red || '#f87171')}
          theme={theme}
        />
        <DepthMetric
          label="Clean streak"
          value={`${stats?.streakCleanDays || 0}d`}
          sub={`best ${stats?.bestCleanStreak || 0}d`}
          accent={theme.green || '#22c55e'}
          theme={theme}
        />
        <DepthMetric
          label="Week CGT"
          value={String(stats?.week?.cgt || 0)}
          sub={fmtDelta(stats?.weekDeltaCgt)}
          accent={theme.orange || '#f97316'}
          theme={theme}
        />
        <DepthMetric
          label="Week whisky"
          value={`${stats?.week?.whiskyMl || 0} ml`}
          sub={fmtDelta(stats?.weekDeltaWhisky, 'ml')}
          accent={theme.blue || '#38bdf8'}
          theme={theme}
        />
      </div>

      <div style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <div style={{ fontWeight: 700, color: theme.text }}>Log a day</div>
          <div style={{ fontSize: 13, fontWeight: 800, color: live.points >= 0 ? (theme.green || '#22c55e') : (theme.red || '#f87171') }}>
            Day points: {fmtDelta(live.points)}
          </div>
        </div>
        <div style={{ display: 'grid', gap: 12 }}>
          <label style={{ display: 'grid', gap: 6, fontSize: 12, color: theme.textMuted }}>
            Date
            <input
              type="date"
              value={date}
              max={todayIso()}
              onChange={(e) => setDate(e.target.value)}
              style={inputStyle(theme)}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }} className="sport-2col">
            <div>
              <div style={{ fontSize: 12, color: theme.textMuted, marginBottom: 8 }}>
                CGT <span style={{ opacity: 0.75 }}>({scoring.cgtPerUnit} pts each)</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button type="button" onClick={() => bumpCgt(-1)} style={btn(theme)}>-</button>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={cgt}
                  onChange={(e) => setCgt(Math.max(0, Number(e.target.value) || 0))}
                  style={{ ...inputStyle(theme), textAlign: 'center', fontWeight: 800, fontSize: 18 }}
                />
                <button type="button" onClick={() => bumpCgt(1)} style={btn(theme)}>+</button>
              </div>
            </div>
            <div>
              <div style={{ fontSize: 12, color: theme.textMuted, marginBottom: 8 }}>
                Whisky (ml) <span style={{ opacity: 0.75 }}>({scoring.whiskyPer10ml} / 10ml)</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button type="button" onClick={() => bumpWhisky(-30)} style={btn(theme)}>-30</button>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={10}
                  value={whiskyMl}
                  onChange={(e) => setWhiskyMl(Math.max(0, Number(e.target.value) || 0))}
                  style={{ ...inputStyle(theme), textAlign: 'center', fontWeight: 800, fontSize: 18 }}
                />
                <button type="button" onClick={() => bumpWhisky(30)} style={btn(theme)}>+30</button>
              </div>
            </div>
          </div>

          <div style={{ fontSize: 12, color: theme.textMuted }}>
            {live.clean
              ? `Clean day → +${live.cleanBonus} points`
              : `CGT ${fmtDelta(live.cgtPoints)} · whisky ${fmtDelta(live.whiskyPoints)}`}
          </div>

          <label style={{ display: 'grid', gap: 6, fontSize: 12, color: theme.textMuted }}>
            Note (optional)
            <input
              type="text"
              value={note}
              maxLength={280}
              placeholder="Trigger, place, mood…"
              onChange={(e) => setNote(e.target.value)}
              style={inputStyle(theme)}
            />
          </label>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              style={{
                ...btn(theme),
                background: theme.blue || '#38bdf8',
                color: '#0f172a',
                fontWeight: 800,
                padding: '12px 16px',
                border: 'none',
              }}
            >
              {saving ? 'Saving…' : 'Save day'}
            </button>
            <button
              type="button"
              onClick={() => {
                setCgt(0);
                setWhiskyMl(0);
                setNote('');
              }}
              style={btn(theme)}
            >
              Set clean day
            </button>
          </div>
          {error ? <div style={{ color: theme.red || '#f87171', fontSize: 13 }}>{error}</div> : null}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }} className="sport-3col">
        <div style={card}>
          <div style={{ fontWeight: 700, marginBottom: 8, color: theme.text }}>Weekly points</div>
          <DepthBars items={weekPointsBars} accent={theme.green || '#22c55e'} theme={theme} unit="pts" />
        </div>
        <div style={card}>
          <div style={{ fontWeight: 700, marginBottom: 8, color: theme.text }}>Weekly CGT</div>
          <DepthBars items={weekCgtBars} accent={theme.orange || '#f97316'} theme={theme} unit="" />
        </div>
        <div style={card}>
          <div style={{ fontWeight: 700, marginBottom: 8, color: theme.text }}>Weekly whisky (ml)</div>
          <DepthBars items={weekWhiskyBars} accent={theme.blue || '#38bdf8'} theme={theme} unit="ml" />
        </div>
      </div>

      <div style={card}>
        <div style={{ fontWeight: 700, marginBottom: 10, color: theme.text }}>Recent days</div>
        <div style={{ display: 'grid', gap: 0 }}>
          {(snapshot?.days || []).slice(0, 14).map((row, i) => (
            <div
              key={row.date}
              style={{
                display: 'grid',
                gridTemplateColumns: '72px 1fr 1fr auto',
                gap: 10,
                padding: '10px 0',
                borderTop: i > 0 ? `1px solid ${theme.cardBorder}` : 'none',
                color: theme.text,
                fontSize: 13,
                alignItems: 'center',
              }}
            >
              <button
                type="button"
                onClick={() => setDate(row.date)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: theme.blue || '#38bdf8',
                  textAlign: 'left',
                  padding: 0,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {row.date.slice(5)}
              </button>
              <span>{row.cgt} CGT</span>
              <span>{row.whiskyMl} ml whisky</span>
              <span style={{ fontWeight: 800, color: row.points >= 0 ? (theme.green || '#22c55e') : (theme.red || '#f87171') }}>
                {fmtDelta(row.points)}
              </span>
            </div>
          ))}
          {!snapshot?.days?.length ? (
            <div style={{ color: theme.textMuted, fontSize: 13 }}>No days logged yet. Start with today.</div>
          ) : null}
        </div>
      </div>

      <div style={{ ...card, fontSize: 12, color: theme.textMuted }}>
        Month: {stats?.month?.cgt || 0} CGT · {stats?.month?.whiskyMl || 0} ml whisky · {fmtDelta(stats?.month?.points || 0)} pts
        {' '}· clean days {stats?.month?.cleanDays || 0}
        <br />
        Scoring: CGT {scoring.cgtPerUnit}/each · whisky {scoring.whiskyPer10ml}/10ml · clean day +{scoring.cleanDayBonus}
      </div>
    </div>
  );
}

function inputStyle(theme) {
  return {
    background: theme.inputBg || 'rgba(2,6,23,0.55)',
    border: `1px solid ${theme.cardBorder}`,
    color: theme.text,
    borderRadius: 10,
    padding: '10px 12px',
    width: '100%',
  };
}

function btn(theme) {
  return {
    background: theme.cardBg || 'rgba(15,23,42,0.9)',
    border: `1px solid ${theme.cardBorder || 'rgba(148,163,184,0.28)'}`,
    color: theme.text || '#e2e8f0',
    borderRadius: 10,
    padding: '10px 12px',
    cursor: 'pointer',
    fontWeight: 700,
  };
}
