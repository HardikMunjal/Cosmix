import { useCallback, useEffect, useMemo, useState } from 'react';
import { DepthBars, DepthMetric } from './RunningModernCharts';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function fmtDelta(n, unit = '') {
  const v = Number(n) || 0;
  if (v === 0) return `flat${unit ? ` ${unit}` : ''}`;
  const sign = v > 0 ? '+' : '';
  return `${sign}${v}${unit ? ` ${unit}` : ''}`;
}

export function HarborPanel({ theme, userId, apiBase = '' }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [date, setDate] = useState(todayIso());
  const [marks, setMarks] = useState(0);
  const [poursMl, setPoursMl] = useState(0);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const base = String(apiBase || '').replace(/\/$/, '');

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
        setMarks(today.marks || 0);
        setPoursMl(today.poursMl || 0);
        setNote(today.note || '');
      } else {
        setDate(todayIso());
        setMarks(0);
        setPoursMl(0);
        setNote('');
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
    if (match) {
      setMarks(match.marks || 0);
      setPoursMl(match.poursMl || 0);
      setNote(match.note || '');
    } else if (date === todayIso() && snapshot.stats?.today) {
      // keep
    } else if (!(snapshot.days || []).some((d) => d.date === date)) {
      setMarks(0);
      setPoursMl(0);
      setNote('');
    }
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
          marks: Number(marks) || 0,
          poursMl: Number(poursMl) || 0,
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
    } catch (err) {
      setError(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const bumpMarks = (delta) => setMarks((v) => Math.max(0, Math.min(200, Number(v || 0) + delta)));
  const bumpPours = (delta) => setPoursMl((v) => Math.max(0, Math.min(5000, Number((Number(v || 0) + delta).toFixed(0)))));

  const stats = snapshot?.stats;
  const weekBars = useMemo(
    () => (stats?.weeklySeries || []).map((row) => ({
      label: row.label,
      value: row.marks,
      isCurrent: row.week === (stats?.weeklySeries || []).slice(-1)[0]?.week,
    })),
    [stats],
  );
  const pourBars = useMemo(
    () => (stats?.weeklySeries || []).map((row) => ({
      label: row.label,
      value: row.poursMl,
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
            <div style={{ fontSize: 12, letterSpacing: 0.08, textTransform: 'uppercase', color: theme.textMuted, fontWeight: 700 }}>Private</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: theme.text }}>Harbor</div>
            <div style={{ fontSize: 13, color: theme.textMuted, marginTop: 4 }}>Quiet taper log — marks & pours. Only you.</div>
          </div>
          <div style={{ fontSize: 12, color: theme.textMuted, maxWidth: 280, textAlign: 'right' }}>{stats?.taperHint}</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }} className="sport-4col">
        <DepthMetric label="Clear streak" value={`${stats?.streakClearDays || 0}d`} sub={`best ${stats?.bestClearStreak || 0}d`} accent={theme.green || '#22c55e'} theme={theme} />
        <DepthMetric label="This week marks" value={String(stats?.week?.marks || 0)} sub={fmtDelta(stats?.weekDeltaMarks)} accent={theme.orange || '#f97316'} theme={theme} />
        <DepthMetric label="This week pours" value={`${stats?.week?.poursMl || 0}`} sub={`${fmtDelta(stats?.weekDeltaPours)} ml`} accent={theme.blue || '#38bdf8'} theme={theme} />
        <DepthMetric label="This month" value={`${stats?.month?.marks || 0} / ${stats?.month?.poursMl || 0}`} sub="marks / ml" accent={theme.purple || '#a855f7'} theme={theme} />
      </div>

      <div style={card}>
        <div style={{ fontWeight: 700, marginBottom: 12, color: theme.text }}>Log a day</div>
        <div style={{ display: 'grid', gap: 12 }}>
          <label style={{ display: 'grid', gap: 6, fontSize: 12, color: theme.textMuted }}>
            Date
            <input
              type="date"
              value={date}
              max={todayIso()}
              onChange={(e) => setDate(e.target.value)}
              style={{
                background: theme.inputBg || 'rgba(2,6,23,0.55)',
                border: `1px solid ${theme.cardBorder}`,
                color: theme.text,
                borderRadius: 10,
                padding: '10px 12px',
              }}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }} className="sport-2col">
            <div>
              <div style={{ fontSize: 12, color: theme.textMuted, marginBottom: 8 }}>Marks</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button type="button" onClick={() => bumpMarks(-1)} style={btn(theme)}>-</button>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={marks}
                  onChange={(e) => setMarks(Math.max(0, Number(e.target.value) || 0))}
                  style={{
                    width: '100%',
                    textAlign: 'center',
                    background: theme.inputBg || 'rgba(2,6,23,0.55)',
                    border: `1px solid ${theme.cardBorder}`,
                    color: theme.text,
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontWeight: 800,
                    fontSize: 18,
                  }}
                />
                <button type="button" onClick={() => bumpMarks(1)} style={btn(theme)}>+</button>
              </div>
            </div>
            <div>
              <div style={{ fontSize: 12, color: theme.textMuted, marginBottom: 8 }}>Pours (ml)</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button type="button" onClick={() => bumpPours(-30)} style={btn(theme)}>-30</button>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={10}
                  value={poursMl}
                  onChange={(e) => setPoursMl(Math.max(0, Number(e.target.value) || 0))}
                  style={{
                    width: '100%',
                    textAlign: 'center',
                    background: theme.inputBg || 'rgba(2,6,23,0.55)',
                    border: `1px solid ${theme.cardBorder}`,
                    color: theme.text,
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontWeight: 800,
                    fontSize: 18,
                  }}
                />
                <button type="button" onClick={() => bumpPours(30)} style={btn(theme)}>+30</button>
              </div>
            </div>
          </div>

          <label style={{ display: 'grid', gap: 6, fontSize: 12, color: theme.textMuted }}>
            Note (optional)
            <input
              type="text"
              value={note}
              maxLength={280}
              placeholder="Trigger, place, mood…"
              onChange={(e) => setNote(e.target.value)}
              style={{
                background: theme.inputBg || 'rgba(2,6,23,0.55)',
                border: `1px solid ${theme.cardBorder}`,
                color: theme.text,
                borderRadius: 10,
                padding: '10px 12px',
              }}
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
                setMarks(0);
                setPoursMl(0);
                setNote('');
              }}
              style={btn(theme)}
            >
              Mark clear
            </button>
          </div>
          {error ? <div style={{ color: theme.red || '#f87171', fontSize: 13 }}>{error}</div> : null}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }} className="sport-2col">
        <div style={card}>
          <div style={{ fontWeight: 700, marginBottom: 8, color: theme.text }}>Weekly marks</div>
          <DepthBars items={weekBars} accent={theme.orange || '#f97316'} theme={theme} unit="" />
        </div>
        <div style={card}>
          <div style={{ fontWeight: 700, marginBottom: 8, color: theme.text }}>Weekly pours (ml)</div>
          <DepthBars items={pourBars} accent={theme.blue || '#38bdf8'} theme={theme} unit="ml" />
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
                gridTemplateColumns: '88px 1fr 1fr',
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
              <span>{row.marks} marks</span>
              <span>{row.poursMl} ml</span>
            </div>
          ))}
          {!snapshot?.days?.length ? (
            <div style={{ color: theme.textMuted, fontSize: 13 }}>No days logged yet. Start with today.</div>
          ) : null}
        </div>
      </div>

      <div style={{ ...card, fontSize: 12, color: theme.textMuted }}>
        Month vs prior: marks {stats?.month?.marks || 0} (was {stats?.priorMonth?.marks || 0}) · pours {stats?.month?.poursMl || 0} ml (was {stats?.priorMonth?.poursMl || 0} ml)
      </div>
    </div>
  );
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
