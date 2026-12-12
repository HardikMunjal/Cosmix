import { Injectable, OnModuleInit } from '@nestjs/common';

const { Pool } = require('pg');

const DATABASE_URL = process.env.DATABASE_URL || '';
const GOOGLE_FIT_CLIENT_ID = String(process.env.GOOGLE_FIT_CLIENT_ID || '').trim();
const GOOGLE_FIT_CLIENT_SECRET = String(process.env.GOOGLE_FIT_CLIENT_SECRET || '').trim();
const WEB_APP_URL = String(
  process.env.WEB_APP_URL
  || process.env.NEXT_PUBLIC_APP_URL
  || process.env.FRONTEND_URL
  || 'http://localhost:3005',
).replace(/\/$/, '');

const FIT_SCOPES = [
  'https://www.googleapis.com/auth/fitness.activity.read',
  'https://www.googleapis.com/auth/fitness.heart_rate.read',
].join(' ');

const IST_OFFSET = '+05:30';

interface FitTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  token_type?: string;
  scope?: string;
  watchType?: string;
  accountEmail?: string;
}

export interface DailyMetric {
  day: string;
  steps: number;
  avgHeartRate: number | null;
  minHeartRate: number | null;
  maxHeartRate: number | null;
  source: string;
  syncedAt: string | null;
  morningSteps?: number;
  eveningSteps?: number;
}

function isoDayFromMillis(ms: number) {
  return new Date(Number(ms) + (5.5 * 60 * 60 * 1000)).toISOString().slice(0, 10);
}

function dayBounds(isoDay: string) {
  const start = Date.parse(`${isoDay}T00:00:00${IST_OFFSET}`);
  return { start, end: start + 24 * 60 * 60 * 1000 };
}

function sameUser(a: unknown, b: unknown) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase() && Boolean(String(a || '').trim());
}

function todayIso() {
  return isoDayFromMillis(Date.now());
}

function shiftIsoDay(isoDay: string, delta: number) {
  const start = Date.parse(`${isoDay}T12:00:00${IST_OFFSET}`);
  return isoDayFromMillis(start + delta * 24 * 60 * 60 * 1000);
}

function enumerateDays(fromDay: string, toDay: string, cap = 120) {
  const start = isoDateOnly(fromDay);
  const end = isoDateOnly(toDay) || start;
  if (!start) return [];
  const first = start <= end ? start : end;
  const last = start <= end ? end : start;
  const days: string[] = [];
  let cursor = first;
  for (let i = 0; i < cap; i += 1) {
    days.push(cursor);
    if (cursor >= last) break;
    cursor = shiftIsoDay(cursor, 1);
  }
  return days;
}

function raceRange(race?: { startedOn?: string; endedOn?: string | null; live?: boolean } | null) {
  if (!race?.startedOn) return undefined;
    return {
      fromDay: isoDateOnly(race.startedOn) || todayIso(),
      toDay: isoDateOnly(race.endedOn) || todayIso(),
    };
}

function istHourFromMillis(ms: number) {
  return new Date(Number(ms) + (5.5 * 60 * 60 * 1000)).getUTCHours();
}

const STREAK_MIN_STEPS = 10000;

function walkStreak(history: DailyMetric[], today: string, fromDay?: string) {
  const byDay = new Map(history.map((row) => [row.day, Number(row.steps || 0)]));
  const floor = isoDateOnly(fromDay) || '';
  const walked = (day: string) => {
    if (floor && day < floor) return false;
    return Number(byDay.get(day) || 0) >= STREAK_MIN_STEPS;
  };
  const live = walked(today);
  let cursor = live ? today : shiftIsoDay(today, -1);
  let days = 0;
  while (walked(cursor) && days < 90) {
    days += 1;
    cursor = shiftIsoDay(cursor, -1);
  }
  const yesterday = shiftIsoDay(today, -1);
  const dayBefore = shiftIsoDay(today, -2);
  return {
    streakDays: days,
    streakLive: live,
    streakBrokenYesterday: !walked(yesterday) && walked(dayBefore) && (!floor || dayBefore >= floor),
    yesterdaySteps: Number(byDay.get(yesterday) || 0),
    dayBeforeYesterdaySteps: Number(byDay.get(dayBefore) || 0),
  };
}

function paceFromHistory(history: DailyMetric[], today: string) {
  const start = shiftIsoDay(today, -7);
  const end = shiftIsoDay(today, -1);
  const days = enumerateDays(start, end, 8);
  if (!days.length) return 0;
  const byDay = new Map(history.map((row) => [row.day, Number(row.steps || 0)]));
  const total = days.reduce((sum, day) => sum + Number(byDay.get(day) || 0), 0);
  return Math.round(total / days.length);
}

function friendlyName(displayName?: string, username?: string) {
  const pick = String(displayName || username || '').trim();
  if (!pick || pick.toLowerCase() === 'you' || pick.toLowerCase() === 'friend') {
    const user = String(username || '').trim();
    if (user && !user.includes('@') && user.toLowerCase() !== 'you' && user.toLowerCase() !== 'friend') return user;
    return '';
  }
  if (!pick.includes('@')) return pick;
  const first = (pick.split('@')[0].split(/[._+\s-]+/).find((part) => Boolean(part)) || pick.split('@')[0]).replace(/\d+$/g, '');
  if (!first) return '';
  return first.charAt(0).toUpperCase() + first.slice(1);
}

function isoDateOnly(value: any) {
  if (!value) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const raw = String(value).trim();
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = Date.parse(raw);
  if (!Number.isNaN(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  return '';
}

function mapRace(row: any) {
  if (!row) return null;
  const startedOn = isoDateOnly(row.started_on || row.startedOn);
  const endedOn = isoDateOnly(row.ended_on || row.endedOn);
  return {
    id: String(row.id),
    name: String(row.name || 'Race'),
    startedOn,
    endedOn: endedOn || null,
    live: !endedOn,
  };
}

@Injectable()
export class GoogleFitService implements OnModuleInit {
  private pool: any = null;
  private schemaPromise: Promise<unknown> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pollInFlight = false;

  async onModuleInit() {
    this.pollTimer = setInterval(() => {
      void this.syncAllConnected(14);
    }, 60 * 60 * 1000);
    setTimeout(() => {
      void this.syncAllConnected(14);
    }, 70 * 1000);
  }

  isConfigured() {
    return Boolean(GOOGLE_FIT_CLIENT_ID && GOOGLE_FIT_CLIENT_SECRET);
  }

  resolveRedirectUri(explicit?: string) {
    const fromEnv = String(process.env.GOOGLE_FIT_REDIRECT_URI || '').trim();
    if (fromEnv) return fromEnv;
    if (explicit) return explicit;
    return `${WEB_APP_URL}/wellness/google-fit/callback`;
  }

  getAuthUrl(userId: string, redirectUri?: string) {
    if (!this.isConfigured()) return '';
    const params = new URLSearchParams({
      client_id: GOOGLE_FIT_CLIENT_ID,
      redirect_uri: this.resolveRedirectUri(redirectUri),
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      scope: FIT_SCOPES,
      state: userId,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  private hasDatabase() {
    return Boolean(DATABASE_URL);
  }

  private getPool() {
    if (!this.hasDatabase()) return null;
    if (!this.pool) {
      const options: any = { connectionString: DATABASE_URL };
      if (DATABASE_URL.includes('sslmode=') || DATABASE_URL.includes('ssl=true') || DATABASE_URL.includes('rds.amazonaws.com')) {
        options.ssl = { rejectUnauthorized: false };
      }
      this.pool = new Pool(options);
    }
    return this.pool;
  }

  private async ensureSchema() {
    if (!this.hasDatabase()) return null;
    if (!this.schemaPromise) {
      const pool = this.getPool();
      this.schemaPromise = (async () => {
        await pool?.query(`
        CREATE TABLE IF NOT EXISTS wellness_googlefit_tokens (
          user_id TEXT PRIMARY KEY,
          payload JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS wellness_daily_metrics (
          user_id TEXT NOT NULL,
          day DATE NOT NULL,
          source TEXT NOT NULL DEFAULT 'google_fit',
          steps INTEGER NOT NULL DEFAULT 0,
          avg_heart_rate NUMERIC,
          min_heart_rate NUMERIC,
          max_heart_rate NUMERIC,
          payload JSONB,
          synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, day, source)
        );
        CREATE INDEX IF NOT EXISTS idx_wellness_daily_metrics_user_day
          ON wellness_daily_metrics(user_id, day DESC);
        CREATE TABLE IF NOT EXISTS wellness_step_groups (
          id TEXT PRIMARY KEY,
          owner_user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          pinned BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_wellness_step_groups_owner
          ON wellness_step_groups(owner_user_id);
        CREATE TABLE IF NOT EXISTS wellness_step_group_members (
          group_id TEXT NOT NULL,
          member_user_id TEXT NOT NULL,
          username TEXT,
          display_name TEXT,
          avatar TEXT,
          added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (group_id, member_user_id)
        );
        CREATE TABLE IF NOT EXISTS wellness_user_prefs (
          user_id TEXT PRIMARY KEY,
          start_share_code TEXT,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        `);
        await pool?.query('ALTER TABLE wellness_step_groups ADD COLUMN IF NOT EXISTS share_code TEXT');
        await pool?.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_step_groups_share_code ON wellness_step_groups (share_code)');
        await pool?.query(`
          CREATE TABLE IF NOT EXISTS wellness_step_races (
            id TEXT PRIMARY KEY,
            group_id TEXT NOT NULL,
            name TEXT,
            started_on DATE NOT NULL,
            ended_on DATE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);
        await pool?.query('CREATE INDEX IF NOT EXISTS idx_step_races_group ON wellness_step_races(group_id, created_at DESC)');
        const missing = await pool?.query(`SELECT id FROM wellness_step_groups WHERE share_code IS NULL OR share_code = ''`);
        for (const row of missing?.rows || []) {
          await this.assignShareCode(pool, row.id);
        }
      })();
    }
    await this.schemaPromise;
    return this.getPool();
  }

  private codeExchanges = new Map<string, Promise<boolean>>();

  async exchangeCode(code: string, userId: string, redirectUri?: string): Promise<boolean> {
    if (!this.isConfigured() || !code || !userId) return false;
    const key = `${userId}:${code}`;
    const existing = this.codeExchanges.get(key);
    if (existing) return existing;
    const pending = this.exchangeCodeOnce(code, userId, redirectUri).finally(() => {
      setTimeout(() => this.codeExchanges.delete(key), 60 * 1000);
    });
    this.codeExchanges.set(key, pending);
    return pending;
  }

  private async exchangeCodeOnce(code: string, userId: string, redirectUri?: string): Promise<boolean> {
    try {
      const body = new URLSearchParams({
        client_id: GOOGLE_FIT_CLIENT_ID,
        client_secret: GOOGLE_FIT_CLIENT_SECRET,
        code,
        grant_type: 'authorization_code',
        redirect_uri: this.resolveRedirectUri(redirectUri),
      });
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      const data: any = await res.json();
      if (!res.ok || !data.access_token) {
        console.error('Google Fit token exchange failed:', data?.error || res.status, data?.error_description || '');
        if (String(data?.error || '') === 'invalid_grant' && await this.isConnected(userId)) {
          return true;
        }
        return false;
      }
      const existing = await this.loadTokens(userId);
      await this.saveTokens(userId, {
        access_token: data.access_token,
        refresh_token: data.refresh_token || existing?.refresh_token || '',
        expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600) - 60,
        token_type: data.token_type,
        scope: data.scope,
        watchType: existing?.watchType || '',
      });
      void this.syncUser(userId, 30).catch((err) => {
        console.error('Google Fit first sync failed:', err);
      });
      return true;
    } catch (err) {
      console.error('Google Fit token exchange error:', err);
      return false;
    }
  }

  private async saveTokens(userId: string, tokens: FitTokens) {
    const pool = await this.ensureSchema();
    await pool?.query(
      `INSERT INTO wellness_googlefit_tokens (user_id, payload, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (user_id) DO UPDATE
       SET payload = EXCLUDED.payload, updated_at = NOW()`,
      [userId, JSON.stringify(tokens)],
    );
  }

  private async loadTokens(userId: string): Promise<FitTokens | null> {
    const pool = await this.ensureSchema();
    const result = await pool?.query(
      'SELECT payload FROM wellness_googlefit_tokens WHERE user_id = $1 LIMIT 1',
      [userId],
    );
    const payload = result?.rows?.[0]?.payload;
    return payload ? payload : null;
  }

  async isConnected(userId: string) {
    const tokens = await this.loadTokens(userId);
    return Boolean(tokens?.refresh_token || tokens?.access_token);
  }

  async isStravaConnected(userId: string) {
    const pool = await this.ensureSchema();
    const result = await pool?.query('SELECT 1 FROM wellness_strava_tokens WHERE user_id = $1 LIMIT 1', [userId]);
    return Boolean(result?.rows?.length);
  }

  async getStatus(userId: string) {
    const tokens = await this.loadTokens(userId);
    const connected = Boolean(tokens?.refresh_token || tokens?.access_token);
    const latest = connected ? await this.loadLatestMetric(userId) : null;
    const lifetime = connected ? await this.loadLifetimeStats(userId) : null;
    return {
      configured: this.isConfigured(),
      connected,
      watchType: tokens?.watchType || '',
      lastSyncAt: latest?.syncedAt || lifetime?.lastSyncAt || null,
      todaySteps: latest && latest.day === todayIso() ? latest.steps : 0,
      todayAvgHeartRate: latest && latest.day === todayIso() ? latest.avgHeartRate : null,
      weekSteps: lifetime?.weekSteps || 0,
      totalSteps: lifetime?.totalSteps || 0,
    };
  }

  async setWatchType(userId: string, watchType: string) {
    const tokens = await this.loadTokens(userId);
    if (!tokens) return { ok: false, error: 'Connect Google Fit first' };
    const allowed = ['samsung', 'noise', 'google_fit', 'other'];
    const next = allowed.includes(watchType) ? watchType : 'google_fit';
    await this.saveTokens(userId, { ...tokens, watchType: next });
    return { ok: true, watchType: next };
  }

  async disconnect(userId: string) {
    const pool = await this.ensureSchema();
    await pool?.query('DELETE FROM wellness_googlefit_tokens WHERE user_id = $1', [userId]);
    return { ok: true };
  }

  private async accessToken(userId: string): Promise<string | null> {
    const tokens = await this.loadTokens(userId);
    if (!tokens) return null;
    const now = Math.floor(Date.now() / 1000);
    if (tokens.access_token && tokens.expires_at > now + 30) return tokens.access_token;
    if (!tokens.refresh_token || !this.isConfigured()) return null;
    const body = new URLSearchParams({
      client_id: GOOGLE_FIT_CLIENT_ID,
      client_secret: GOOGLE_FIT_CLIENT_SECRET,
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token',
    });
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const data: any = await res.json();
    if (!res.ok || !data.access_token) {
      console.error('Google Fit refresh failed:', data?.error || res.status);
      return null;
    }
    await this.saveTokens(userId, {
      ...tokens,
      access_token: data.access_token,
      expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600) - 60,
    });
    return data.access_token;
  }

  private validBpm(value: number) {
    return Number.isFinite(value) && value >= 35 && value <= 230;
  }

  private emptyHrAcc() {
    return { sum: 0, count: 0, min: null as number | null, max: null as number | null };
  }

  private addBpm(acc: { sum: number; count: number; min: number | null; max: number | null }, raw: number) {
    if (!this.validBpm(raw)) return;
    acc.sum += raw;
    acc.count += 1;
    acc.min = acc.min == null ? raw : Math.min(acc.min, raw);
    acc.max = acc.max == null ? raw : Math.max(acc.max, raw);
  }

  private ingestHrValues(acc: { sum: number; count: number; min: number | null; max: number | null }, values: any[]) {
    const nums = (Array.isArray(values) ? values : []).map((value: any) => Number(value?.fpVal ?? value?.intVal ?? 0));
    if (nums.length >= 3 && this.validBpm(nums[0])) {
      this.addBpm(acc, nums[0]);
      const hi = Math.max(nums[1] || 0, nums[2] || 0);
      const lo = Math.min(nums[1] || hi, nums[2] || nums[1] || hi);
      if (this.validBpm(hi)) acc.max = acc.max == null ? hi : Math.max(acc.max, hi);
      if (this.validBpm(lo)) acc.min = acc.min == null ? lo : Math.min(acc.min, lo);
      return;
    }
    for (const num of nums) this.addBpm(acc, num);
  }

  private hrFromAcc(acc: { sum: number; count: number; min: number | null; max: number | null }) {
    if (!acc.count) return { avg: null as number | null, min: null as number | null, max: null as number | null };
    return {
      avg: Math.round(acc.sum / acc.count),
      min: acc.min == null ? null : Math.round(acc.min),
      max: acc.max == null ? null : Math.round(acc.max),
    };
  }

  private async fitAggregate(token: string, body: Record<string, unknown>) {
    return fetch('https://www.googleapis.com/fitness/v1/users/me/dataset:aggregate', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  private async loadMergedHrSamples(token: string, startMs: number, endMs: number) {
    const startNs = `${Math.floor(startMs)}000000`;
    const endNs = `${Math.floor(endMs)}000000`;
    const sourceId = encodeURIComponent('derived:com.google.heart_rate.bpm:com.google.android.gms:merge_heart_rate_bpm');
    const res = await fetch(
      `https://www.googleapis.com/fitness/v1/users/me/dataSources/${sourceId}/datasets/${startNs}-${endNs}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) return [] as Array<{ day: string; bpm: number }>;
    const samples: Array<{ day: string; bpm: number }> = [];
    for (const point of data?.point || []) {
      const nanos = String(point.startTimeNanos || point.endTimeNanos || '');
      const start = nanos.length > 6 ? Number(nanos.slice(0, -6)) : Number(nanos);
      const bpm = Number(point.value?.[0]?.fpVal ?? point.value?.[0]?.intVal ?? 0);
      if (!this.validBpm(bpm)) continue;
      samples.push({ day: isoDayFromMillis(start || startMs), bpm });
    }
    return samples;
  }

  async syncUser(userId: string, days = 7) {
    const uid = String(userId || '').trim();
    if (!uid) return { ok: false, daysSynced: 0 };
    const token = await this.accessToken(uid);
    if (!token) return { ok: false, connected: false, daysSynced: 0 };

    const endDay = todayIso();
    const windowDays = Math.max(1, Math.min(30, Number(days) || 7));
    const startDay = shiftIsoDay(endDay, -(windowDays - 1));
    const startMs = dayBounds(startDay).start;
    const endMs = Date.now();
    const mergeSteps = {
      dataTypeName: 'com.google.step_count.delta',
      dataSourceId: 'derived:com.google.step_count.delta:com.google.android.gms:estimated_steps',
    };
    const mergeHr = {
      dataTypeName: 'com.google.heart_rate.bpm',
      dataSourceId: 'derived:com.google.heart_rate.bpm:com.google.android.gms:merge_heart_rate_bpm',
    };

    const aggregateBody = (useMergeSteps: boolean, useMergeHr: boolean) => ({
      aggregateBy: [
        useMergeSteps ? mergeSteps : { dataTypeName: 'com.google.step_count.delta' },
        useMergeHr ? mergeHr : { dataTypeName: 'com.google.heart_rate.bpm' },
      ],
      bucketByTime: { durationMillis: 24 * 60 * 60 * 1000 },
      startTimeMillis: startMs,
      endTimeMillis: endMs,
    });

    let res = await this.fitAggregate(token, aggregateBody(true, true));
    if (!res.ok) res = await this.fitAggregate(token, aggregateBody(true, false));
    if (!res.ok) res = await this.fitAggregate(token, aggregateBody(false, false));
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error('Google Fit aggregate failed:', data?.error?.message || res.status);
      return { ok: false, error: data?.error?.message || `HTTP ${res.status}`, daysSynced: 0 };
    }

    const byDay = new Map<string, DailyMetric>();
    const hrAcc = new Map<string, ReturnType<GoogleFitService['emptyHrAcc']>>();
    const ensureDay = (day: string) => {
      const metric = byDay.get(day) || {
        day,
        steps: 0,
        avgHeartRate: null,
        minHeartRate: null,
        maxHeartRate: null,
        source: 'google_fit',
        syncedAt: new Date().toISOString(),
      };
      byDay.set(day, metric);
      if (!hrAcc.has(day)) hrAcc.set(day, this.emptyHrAcc());
      return metric;
    };

    for (const bucket of data.bucket || []) {
      const day = isoDayFromMillis(Number(bucket.startTimeMillis || startMs));
      const metric = ensureDay(day);
      const acc = hrAcc.get(day)!;
      for (const dataset of bucket.dataset || []) {
        const dataType = String(dataset.dataSourceId || dataset.dataTypeName || '');
        for (const point of dataset.point || []) {
          const values = Array.isArray(point.value) ? point.value : [];
          if (dataType.includes('step_count')) {
            metric.steps += values.reduce((sum: number, value: any) => sum + Number(value?.intVal || value?.fpVal || 0), 0);
          } else if (dataType.includes('heart_rate')) {
            this.ingestHrValues(acc, values);
          }
        }
      }
    }

    const mergedSamples = await this.loadMergedHrSamples(token, startMs, endMs).catch(() => []);
    for (const sample of mergedSamples) {
      ensureDay(sample.day);
      this.addBpm(hrAcc.get(sample.day)!, sample.bpm);
    }

    const splits = new Map<string, { morning: number; evening: number }>();
    try {
      const splitStart = dayBounds(shiftIsoDay(endDay, -1)).start;
      let hourlySteps = await this.fitAggregate(token, {
        aggregateBy: [mergeSteps],
        bucketByTime: { durationMillis: 60 * 60 * 1000 },
        startTimeMillis: splitStart,
        endTimeMillis: endMs,
      });
      if (!hourlySteps.ok) {
        hourlySteps = await this.fitAggregate(token, {
          aggregateBy: [{ dataTypeName: 'com.google.step_count.delta' }],
          bucketByTime: { durationMillis: 60 * 60 * 1000 },
          startTimeMillis: splitStart,
          endTimeMillis: endMs,
        });
      }
      if (hourlySteps.ok) {
        const hourlyData: any = await hourlySteps.json().catch(() => ({}));
        for (const bucket of hourlyData.bucket || []) {
          const start = Number(bucket.startTimeMillis || 0);
          const day = isoDayFromMillis(start || splitStart);
          const hour = istHourFromMillis(start || splitStart);
          let hourSteps = 0;
          for (const dataset of bucket.dataset || []) {
            for (const point of dataset.point || []) {
              const values = Array.isArray(point.value) ? point.value : [];
              hourSteps += values.reduce((sum: number, value: any) => sum + Number(value?.intVal || value?.fpVal || 0), 0);
            }
          }
          const slot = splits.get(day) || { morning: 0, evening: 0 };
          if (hour < 9) slot.morning += hourSteps;
          if (hour >= 18) slot.evening += hourSteps;
          splits.set(day, slot);
        }
      }
    } catch (_) {
      /* hourly splits are optional for medals */
    }

    const missingHrDays = [...byDay.values()]
      .filter((metric) => !this.hrFromAcc(hrAcc.get(metric.day) || this.emptyHrAcc()).avg)
      .map((metric) => metric.day)
      .slice(0, 10);
    for (const day of missingHrDays) {
      const bounds = dayBounds(day);
      const hourly = await this.fitAggregate(token, {
        aggregateBy: [mergeHr],
        bucketByTime: { durationMillis: 60 * 60 * 1000 },
        startTimeMillis: bounds.start,
        endTimeMillis: Math.min(bounds.end, endMs),
      }).catch(() => null);
      if (!hourly?.ok) continue;
      const hourlyData: any = await hourly.json().catch(() => ({}));
      const acc = hrAcc.get(day) || this.emptyHrAcc();
      hrAcc.set(day, acc);
      for (const bucket of hourlyData.bucket || []) {
        for (const dataset of bucket.dataset || []) {
          for (const point of dataset.point || []) this.ingestHrValues(acc, point.value || []);
        }
      }
    }

    for (const [day, metric] of byDay) {
      const hr = this.hrFromAcc(hrAcc.get(day) || this.emptyHrAcc());
      metric.avgHeartRate = hr.avg;
      metric.minHeartRate = hr.min;
      metric.maxHeartRate = hr.max;
    }

    const pool = await this.ensureSchema();
    let daysSynced = 0;
    let hrDays = 0;
    for (const metric of byDay.values()) {
      if (metric.avgHeartRate) hrDays += 1;
      await pool?.query(
        `INSERT INTO wellness_daily_metrics
           (user_id, day, source, steps, avg_heart_rate, min_heart_rate, max_heart_rate, payload, synced_at)
         VALUES ($1, $2::date, 'google_fit', $3, $4, $5, $6, $7::jsonb, NOW())
         ON CONFLICT (user_id, day, source) DO UPDATE
         SET steps = EXCLUDED.steps,
             avg_heart_rate = COALESCE(EXCLUDED.avg_heart_rate, wellness_daily_metrics.avg_heart_rate),
             min_heart_rate = COALESCE(EXCLUDED.min_heart_rate, wellness_daily_metrics.min_heart_rate),
             max_heart_rate = COALESCE(EXCLUDED.max_heart_rate, wellness_daily_metrics.max_heart_rate),
             payload = EXCLUDED.payload,
             synced_at = NOW()`,
        [
          uid,
          metric.day,
          Math.max(0, Math.round(metric.steps)),
          metric.avgHeartRate,
          metric.minHeartRate,
          metric.maxHeartRate,
          JSON.stringify({
            source: 'google_fit',
            hrSamples: hrAcc.get(metric.day)?.count || 0,
            morningSteps: Math.round(splits.get(metric.day)?.morning || 0),
            eveningSteps: Math.round(splits.get(metric.day)?.evening || 0),
          }),
        ],
      );
      daysSynced += 1;
    }

    return { ok: true, connected: true, daysSynced, hrDays, days: [...byDay.keys()].sort() };
  }

  async syncAllConnected(days = 14) {
    if (this.pollInFlight) return;
    this.pollInFlight = true;
    try {
      const ids = await this.listConnectedUserIds();
      for (const userId of ids) {
        try {
          const result = await this.syncUser(userId, days);
          if (result?.ok) {
            console.log(`Google Fit auto-sync ${userId}: ${result.daysSynced} day(s)`);
          }
        } catch (err) {
          console.error(`Google Fit auto-sync failed for ${userId}:`, err);
        }
      }
    } finally {
      this.pollInFlight = false;
    }
  }

  async listConnectedUserIds(): Promise<string[]> {
    const pool = await this.ensureSchema();
    const result = await pool?.query('SELECT user_id FROM wellness_googlefit_tokens');
    return (result?.rows || []).map((row: any) => String(row.user_id));
  }

  async loadMetrics(userId: string, days = 7, fromDay?: string): Promise<DailyMetric[]> {
    const pool = await this.ensureSchema();
    const windowDays = Math.max(1, days);
    const startDay = isoDateOnly(fromDay) || shiftIsoDay(todayIso(), -(windowDays - 1));
    const result = await pool?.query(
      `SELECT day::text AS day, steps, avg_heart_rate, min_heart_rate, max_heart_rate, source, synced_at, payload
       FROM wellness_daily_metrics
       WHERE user_id = $1
         AND source = 'google_fit'
         AND day >= $2::date
       ORDER BY day ASC`,
      [userId, startDay],
    );
    return (result?.rows || []).map((row: any) => {
      const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
      return {
        day: String(row.day).slice(0, 10),
        steps: Number(row.steps || 0),
        avgHeartRate: row.avg_heart_rate == null ? null : Number(row.avg_heart_rate),
        minHeartRate: row.min_heart_rate == null ? null : Number(row.min_heart_rate),
        maxHeartRate: row.max_heart_rate == null ? null : Number(row.max_heart_rate),
        source: String(row.source || 'google_fit'),
        syncedAt: row.synced_at ? new Date(row.synced_at).toISOString() : null,
        morningSteps: Number(payload.morningSteps || 0),
        eveningSteps: Number(payload.eveningSteps || 0),
      };
    });
  }

  private async loadLatestMetric(userId: string): Promise<DailyMetric | null> {
    const rows = await this.loadMetrics(userId, 2);
    return rows[rows.length - 1] || null;
  }

  async loadLifetimeStats(userId: string, fromDay?: string, toDay?: string) {
    const pool = await this.ensureSchema();
    const today = todayIso();
    const to = isoDateOnly(toDay) || today;
    const from = isoDateOnly(fromDay) || '';
    const weekStart = shiftIsoDay(today, -6);
    const monthStart = shiftIsoDay(today, -29);
    const result = await pool?.query(
      `SELECT
         COALESCE(SUM(steps) FILTER (WHERE day <= $3::date AND ($2::date IS NULL OR day >= $2::date)), 0)::int AS total_steps,
         COUNT(*) FILTER (WHERE steps > 0 AND day <= $3::date AND ($2::date IS NULL OR day >= $2::date))::int AS days_tracked,
         COALESCE(SUM(steps) FILTER (WHERE day >= GREATEST($4::date, COALESCE($2::date, $4::date)) AND day <= $3::date), 0)::int AS week_steps,
         COALESCE(SUM(steps) FILTER (WHERE day >= GREATEST($5::date, COALESCE($2::date, $5::date)) AND day <= $3::date), 0)::int AS month_steps,
         AVG(avg_heart_rate) FILTER (WHERE avg_heart_rate > 0 AND day <= $3::date AND ($2::date IS NULL OR day >= $2::date)) AS avg_hr,
         AVG(avg_heart_rate) FILTER (WHERE avg_heart_rate > 0 AND day >= GREATEST($4::date, COALESCE($2::date, $4::date)) AND day <= $3::date) AS week_hr,
         MAX(synced_at) AS last_sync
       FROM wellness_daily_metrics
       WHERE user_id = $1 AND source = 'google_fit'`,
      [userId, from || null, to, weekStart, monthStart],
    );
    const best = await pool?.query(
      `SELECT day::text AS day, steps
       FROM wellness_daily_metrics
       WHERE user_id = $1 AND source = 'google_fit' AND steps > 0
         AND day <= $3::date
         AND ($2::date IS NULL OR day >= $2::date)
       ORDER BY steps DESC, day DESC
       LIMIT 1`,
      [userId, from || null, to],
    );
    const bestWeek = await pool?.query(
      `SELECT d.day::text AS end_day, SUM(w.steps)::int AS week_steps
       FROM wellness_daily_metrics d
       JOIN wellness_daily_metrics w
         ON w.user_id = d.user_id
        AND w.source = d.source
        AND w.day BETWEEN (d.day - INTERVAL '6 days') AND d.day
       WHERE d.user_id = $1
         AND d.source = 'google_fit'
         AND d.day <= $3::date
         AND ($2::date IS NULL OR d.day >= $2::date)
         AND w.day <= $3::date
         AND ($2::date IS NULL OR w.day >= $2::date)
       GROUP BY d.day
       ORDER BY week_steps DESC, d.day DESC
       LIMIT 1`,
      [userId, from || null, to],
    );
    const row = result?.rows?.[0] || {};
    const totalSteps = Number(row.total_steps || 0);
    const daysTracked = Number(row.days_tracked || 0);
    const bestRow = best?.rows?.[0] || null;
    const bestWeekRow = bestWeek?.rows?.[0] || null;
    const bestWeekEnd = bestWeekRow ? String(bestWeekRow.end_day).slice(0, 10) : '';
    return {
      totalSteps,
      daysTracked,
      weekSteps: Number(row.week_steps || 0),
      monthSteps: Number(row.month_steps || 0),
      avgDailySteps: daysTracked ? Math.round(totalSteps / daysTracked) : 0,
      avgHeartRate: row.avg_hr == null ? null : Math.round(Number(row.avg_hr)),
      weekAvgHeartRate: row.week_hr == null ? null : Math.round(Number(row.week_hr)),
      lastSyncAt: row.last_sync ? new Date(row.last_sync).toISOString() : null,
      bestDaySteps: bestRow ? Number(bestRow.steps || 0) : 0,
      bestDayDate: bestRow ? String(bestRow.day).slice(0, 10) : '',
      bestWeekSteps: bestWeekRow ? Number(bestWeekRow.week_steps || 0) : 0,
      bestWeekEnd,
      bestWeekStart: bestWeekEnd ? shiftIsoDay(bestWeekEnd, -6) : '',
    };
  }

  async compareMembers(
    members: Array<{ userId: string; username?: string; displayName?: string; avatar?: string; isSelf?: boolean }>,
    days = 30,
    range?: { fromDay?: string; toDay?: string },
  ) {
    const today = todayIso();
    const toDay = isoDateOnly(range?.toDay) || today;
    const fromDay = isoDateOnly(range?.fromDay);
    const filledDays = fromDay
      ? enumerateDays(fromDay, toDay, 120)
      : Array.from({ length: Math.max(1, Math.min(31, Number(days) || 30)) }, (_, index) => shiftIsoDay(today, -((Math.max(1, Math.min(31, Number(days) || 30)) - 1) - index)));
    const windowDays = Math.max(1, filledDays.length);

    const rows = await Promise.all((members || []).map(async (member) => {
      const userId = String(member.userId || '').trim();
      const [connected, stravaLinked, status, metrics, history, lifetime, raceLife] = await Promise.all([
        this.isConnected(userId),
        this.isStravaConnected(userId),
        this.getStatus(userId),
        this.loadMetrics(userId, windowDays, fromDay || undefined),
        this.loadMetrics(userId, 60),
        this.loadLifetimeStats(userId),
        fromDay ? this.loadLifetimeStats(userId, fromDay, toDay) : Promise.resolve(null),
      ]);
      const byDay = new Map(metrics.map((row) => [row.day, row]));
      const historyByDay = new Map(history.map((row) => [row.day, row]));
      const series = filledDays.map((day) => {
        const hit = byDay.get(day) || historyByDay.get(day);
        return {
          date: day,
          steps: Number(hit?.steps || 0),
          avgHeartRate: hit?.avgHeartRate || null,
          minHeartRate: hit?.minHeartRate || null,
          maxHeartRate: hit?.maxHeartRate || null,
        };
      });
      const todayRow = byDay.get(today) || historyByDay.get(today);
      const yesterday = shiftIsoDay(today, -1);
      const yesterdayRow = byDay.get(yesterday) || historyByDay.get(yesterday);
      const streak = walkStreak(history, today, fromDay || undefined);
      const weekStart = shiftIsoDay(today, -6);
      const hrDaysWeek = history.filter((row) => row.day >= weekStart && row.day <= today && Number(row.avgHeartRate || 0) > 0).length;
      const window = fromDay && raceLife ? raceLife : lifetime;
      return {
        userId,
        username: member.username || '',
        displayName: friendlyName(member.displayName, member.username) || member.displayName || member.username || 'Friend',
        avatar: member.avatar || '',
        isSelf: Boolean(member.isSelf),
        connected,
        fitLinked: connected,
        stravaLinked: Boolean(stravaLinked),
        watchType: status.watchType || '',
        lastSyncAt: status.lastSyncAt || lifetime.lastSyncAt,
        todaySteps: Number(todayRow?.steps || 0),
        todayAvgHeartRate: todayRow?.avgHeartRate || null,
        weekSteps: window.weekSteps,
        monthSteps: window.monthSteps,
        weekAvgHeartRate: window.weekAvgHeartRate,
        totalSteps: window.totalSteps,
        raceSteps: window.totalSteps,
        bestDaySteps: window.bestDaySteps || 0,
        bestDayDate: window.bestDayDate || '',
        bestWeekSteps: window.bestWeekSteps || 0,
        bestWeekStart: window.bestWeekStart || '',
        bestWeekEnd: window.bestWeekEnd || '',
        avgDailySteps: window.avgDailySteps,
        daysTracked: window.daysTracked,
        avgHeartRate: window.avgHeartRate,
        paceSteps: paceFromHistory(history, today) || window.avgDailySteps,
        yesterdaySteps: streak.yesterdaySteps,
        dayBeforeYesterdaySteps: streak.dayBeforeYesterdaySteps,
        streakDays: streak.streakDays,
        streakLive: streak.streakLive,
        streakBrokenYesterday: streak.streakBrokenYesterday,
        morningSteps: Number(todayRow?.morningSteps || 0),
        eveningSteps: Number(todayRow?.eveningSteps || 0),
        yesterdayMorningSteps: Number(yesterdayRow?.morningSteps || 0),
        yesterdayEveningSteps: Number(yesterdayRow?.eveningSteps || 0),
        yesterdayAvgHeartRate: yesterdayRow?.avgHeartRate || null,
        hrDaysWeek,
        series,
      };
    }));

    const ranked = [...rows].sort((a, b) => Number(b.todaySteps || 0) - Number(a.todaySteps || 0));
    return {
      today,
      days: windowDays,
      fromDay: fromDay || null,
      toDay,
      groupTodaySteps: ranked.reduce((sum, row) => sum + Number(row.todaySteps || 0), 0),
      familyTodaySteps: ranked.reduce((sum, row) => sum + Number(row.todaySteps || 0), 0),
      members: ranked,
    };
  }

  private newGroupId() {
    return `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  private newShareCode() {
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    let code = '';
    for (let i = 0; i < 8; i += 1) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return code;
  }

  private async assignShareCode(pool: any, groupId: string, existing?: string) {
    if (existing) return existing;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = this.newShareCode();
      try {
        await pool?.query(
          'UPDATE wellness_step_groups SET share_code = $1 WHERE id = $2 AND (share_code IS NULL OR share_code = \'\')',
          [code, groupId],
        );
        const check = await pool?.query('SELECT share_code FROM wellness_step_groups WHERE id = $1', [groupId]);
        if (check?.rows?.[0]?.share_code) return String(check.rows[0].share_code);
      } catch (_) {
        // unique clash — retry
      }
    }
    return groupId.slice(-8);
  }

  async listGroups(ownerUserId: string, allowCreate = true): Promise<{ groups: any[] }> {
    const pool = await this.ensureSchema();
    const owner = String(ownerUserId || '').trim();
    const groups = await pool?.query(
      `SELECT g.id, g.name, g.pinned, g.created_at, g.share_code, g.owner_user_id,
              (SELECT COUNT(*)::int FROM wellness_step_group_members m2 WHERE m2.group_id = g.id) AS member_count
       FROM wellness_step_groups g
       WHERE g.owner_user_id = $1
          OR EXISTS (
            SELECT 1 FROM wellness_step_group_members m
            WHERE m.group_id = g.id AND m.member_user_id = $1
          )
       ORDER BY member_count DESC, g.pinned DESC, g.created_at ASC`,
      [owner],
    );
    const rows = groups?.rows || [];
    if (!rows.length && allowCreate) {
      await this.createGroup(owner, 'Family', {
        userId: owner,
        displayName: 'You',
      });
      return this.listGroups(owner, false);
    }
    const result: any[] = [];
    for (const group of rows) {
      const members = await pool?.query(
        `SELECT member_user_id, username, display_name, avatar, added_at
         FROM wellness_step_group_members
         WHERE group_id = $1
         ORDER BY added_at ASC`,
        [group.id],
      );
      const shareCode = await this.assignShareCode(pool, group.id, group.share_code);
      const race = await this.getLatestRace(group.id);
      result.push({
        id: group.id,
        name: group.name,
        pinned: Boolean(group.pinned),
        createdAt: group.created_at,
        shareCode,
        ownerUserId: group.owner_user_id || owner,
        memberCount: Number(group.member_count || members?.rows?.length || 0),
        race,
        members: (members?.rows || []).map((row: any) => ({
          userId: row.member_user_id,
          username: row.username || '',
          displayName: friendlyName(row.display_name, row.username) || row.username || 'Friend',
          avatar: row.avatar || '',
        })),
      });
    }
    return { groups: result };
  }

  async createGroup(ownerUserId: string, name: string, ownerMember: { userId: string; username?: string; displayName?: string; avatar?: string }): Promise<{ ok: boolean; id: string; pinned: boolean; groups: any[] }> {
    const pool = await this.ensureSchema();
    const owner = String(ownerUserId || '').trim();
    const label = String(name || '').trim().slice(0, 40) || 'Friends';
    const id = this.newGroupId();
    const existing = await pool?.query('SELECT COUNT(*)::int AS n FROM wellness_step_groups WHERE owner_user_id = $1', [owner]);
    const pinned = Number(existing?.rows?.[0]?.n || 0) === 0;
    const shareCode = this.newShareCode();
    await pool?.query(
      `INSERT INTO wellness_step_groups (id, owner_user_id, name, pinned, share_code) VALUES ($1, $2, $3, $4, $5)`,
      [id, owner, label, pinned, shareCode],
    );
    await pool?.query(
      `INSERT INTO wellness_step_group_members (group_id, member_user_id, username, display_name, avatar)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (group_id, member_user_id) DO NOTHING`,
      [id, ownerMember.userId || owner, ownerMember.username || '', ownerMember.displayName || 'You', ownerMember.avatar || ''],
    );
    const listed = await this.listGroups(owner, false);
    return { ok: true, id, pinned, groups: listed.groups };
  }

  async updateGroup(ownerUserId: string, groupId: string, patch: { name?: string; pinned?: boolean }) {
    const pool = await this.ensureSchema();
    const owner = String(ownerUserId || '').trim();
    if (patch.pinned) {
      await pool?.query('UPDATE wellness_step_groups SET pinned = FALSE WHERE owner_user_id = $1', [owner]);
    }
    await pool?.query(
      `UPDATE wellness_step_groups
       SET name = COALESCE($3, name),
           pinned = COALESCE($4, pinned)
       WHERE id = $1 AND owner_user_id = $2`,
      [groupId, owner, patch.name ? String(patch.name).trim().slice(0, 40) : null, typeof patch.pinned === 'boolean' ? patch.pinned : null],
    );
    return this.listGroups(owner);
  }

  async deleteGroup(ownerUserId: string, groupId: string) {
    const pool = await this.ensureSchema();
    const owner = String(ownerUserId || '').trim();
    await pool?.query('DELETE FROM wellness_step_group_members WHERE group_id = $1', [groupId]);
    await pool?.query('DELETE FROM wellness_step_groups WHERE id = $1 AND owner_user_id = $2', [groupId, owner]);
    return this.listGroups(owner);
  }

  async setGroupMembers(
    ownerUserId: string,
    groupId: string,
    members: Array<{ userId: string; username?: string; displayName?: string; avatar?: string }>,
    ownerMember: { userId: string; username?: string; displayName?: string; avatar?: string },
  ) {
    const pool = await this.ensureSchema();
    const owner = String(ownerUserId || '').trim();
    const owned = await pool?.query(
      'SELECT id FROM wellness_step_groups WHERE id = $1 AND owner_user_id = $2',
      [groupId, owner],
    );
    if (!owned?.rows?.length) return { ok: false, error: 'Group not found' };
    const unique = new Map<string, any>();
    unique.set(ownerMember.userId || owner, ownerMember);
    for (const member of members || []) {
      const userId = String(member.userId || '').trim();
      if (userId) unique.set(userId, member);
    }
    await pool?.query('DELETE FROM wellness_step_group_members WHERE group_id = $1', [groupId]);
    for (const member of unique.values()) {
      await pool?.query(
        `INSERT INTO wellness_step_group_members (group_id, member_user_id, username, display_name, avatar)
         VALUES ($1, $2, $3, $4, $5)`,
        [groupId, member.userId, member.username || '', member.displayName || member.username || 'Friend', member.avatar || ''],
      );
    }
    return this.listGroups(owner);
  }

  async groupBoard(ownerUserId: string, groupId: string, selfUserId: string) {
    const listed = await this.listGroups(ownerUserId);
    const group = listed.groups.find((row) => row.id === groupId) || listed.groups.find((row) => row.pinned) || listed.groups[0] || null;
    if (!group) return { group: null, board: { members: [] } };
    const members = group.members.map((member: { userId: string; username?: string; displayName?: string; avatar?: string }) => ({
      ...member,
      isSelf: sameUser(member.userId, selfUserId),
    }));
    const race = group.race || await this.getLatestRace(group.id);
    const board = await this.compareMembers(members, 30, raceRange(race));
    return { group: { ...group, race }, board: { ...board, race } };
  }

  async boardByShareCode(code: string, selfUserId = '') {
    const pool = await this.ensureSchema();
    const shareCode = String(code || '').trim().toLowerCase();
    const found = await pool?.query(
      `SELECT id, owner_user_id, name, pinned, created_at, share_code
       FROM wellness_step_groups WHERE lower(share_code) = $1 LIMIT 1`,
      [shareCode],
    );
    const row = found?.rows?.[0];
    if (!row) return { ok: false, error: 'Group not found', group: null, board: { members: [] } };
    const members = await pool?.query(
      `SELECT member_user_id, username, display_name, avatar
       FROM wellness_step_group_members WHERE group_id = $1 ORDER BY added_at ASC`,
      [row.id],
    );
    const race = await this.getLatestRace(row.id);
    const group = {
      id: row.id,
      name: row.name,
      pinned: Boolean(row.pinned),
      shareCode: row.share_code,
      ownerUserId: row.owner_user_id,
      race,
      members: (members?.rows || []).map((member: any) => ({
        userId: member.member_user_id,
        username: member.username || '',
        displayName: friendlyName(member.display_name, member.username) || member.username || 'Friend',
        avatar: member.avatar || '',
        isSelf: sameUser(member.member_user_id, selfUserId),
      })),
    };
    const board = await this.compareMembers(group.members, 30, raceRange(race));
    return { ok: true, group, board: { ...board, race } };
  }

  async syncShareGroup(code: string, days = 14) {
    const pack = await this.boardByShareCode(code, '');
    if (!pack?.ok || !pack.group) return { ok: false, error: pack?.error || 'Group not found', synced: 0 };
    const ids: string[] = [];
    for (const member of pack.group.members || []) {
      const userId = String((member as { userId?: string }).userId || '').trim();
      if (userId && !ids.includes(userId)) ids.push(userId);
    }
    let synced = 0;
    for (const userId of ids) {
      try {
        const result = await this.syncUser(userId, Math.max(7, Math.min(21, Number(days) || 14)));
        if (result?.ok) synced += 1;
      } catch (err) {
        console.error(`Google Fit group sync failed for ${userId}:`, err);
      }
    }
    return { ok: true, synced, members: ids.length, days: Math.max(7, Math.min(21, Number(days) || 14)) };
  }

  async getLatestRace(groupId: string) {
    const pool = await this.ensureSchema();
    const result = await pool?.query(
      `SELECT id, group_id, name, started_on, ended_on
       FROM wellness_step_races
       WHERE group_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [groupId],
    );
    return mapRace(result?.rows?.[0]);
  }

  private async requireOwnedGroup(ownerUserId: string, groupId: string) {
    const pool = await this.ensureSchema();
    const owner = String(ownerUserId || '').trim();
    const found = await pool?.query(
      'SELECT id, owner_user_id FROM wellness_step_groups WHERE id = $1 AND owner_user_id = $2',
      [groupId, owner],
    );
    return found?.rows?.[0] || null;
  }

  async setGroupRace(ownerUserId: string, groupId: string, action: 'start' | 'stop' | 'new', name?: string, pin?: string, startedOn?: string) {
    if (String(pin || '') !== '12345') return { ok: false, error: 'Wrong password' };
    const pool = await this.ensureSchema();
    const owned = await this.requireOwnedGroup(ownerUserId, groupId);
    if (!owned) return { ok: false, error: 'Only the group admin can start or stop' };
    const current = await this.getLatestRace(groupId);
    const today = todayIso();
    const verb = String(action || '').toLowerCase();
    const requestedStart = isoDateOnly(startedOn);
    const startDay = requestedStart && requestedStart <= today ? requestedStart : today;

    if (verb === 'stop') {
      if (!current?.live) return { ok: false, error: 'No live race to stop', groupId, race: current };
      await pool?.query(
        'UPDATE wellness_step_races SET ended_on = $2::date WHERE id = $1',
        [current.id, today],
      );
    } else if (verb === 'start' || verb === 'new') {
      if (current?.live && verb === 'start' && !requestedStart) {
        return { ok: true, groupId, race: current };
      }
      if (current?.live) {
        await pool?.query(
          'UPDATE wellness_step_races SET ended_on = $2::date WHERE id = $1',
          [current.id, today],
        );
      }
      const count = await pool?.query(
        'SELECT COUNT(*)::int AS n FROM wellness_step_races WHERE group_id = $1',
        [groupId],
      );
      const n = Number(count?.rows?.[0]?.n || 0) + 1;
      const id = `race_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const label = String(name || '').trim().slice(0, 40) || `Race ${n}`;
      await pool?.query(
        `INSERT INTO wellness_step_races (id, group_id, name, started_on) VALUES ($1, $2, $3, $4::date)`,
        [id, groupId, label, startDay],
      );
    } else {
      return { ok: false, error: 'Unknown race action' };
    }

    const race = await this.getLatestRace(groupId);
    return { ok: true, groupId, race };
  }

  async setRaceByShareCode(code: string, userId: string, action: 'start' | 'stop' | 'new', name?: string, pin?: string, startedOn?: string) {
    const pack = await this.boardByShareCode(code, userId);
    if (!pack.group) return pack;
    if (String(pack.group.ownerUserId) !== String(userId || '').trim()) {
      return { ok: false, error: 'Only the group admin can start or stop', group: pack.group, board: pack.board };
    }
    const result = await this.setGroupRace(userId, pack.group.id, action, name, pin, startedOn);
    if (!result.ok) return { ...result, group: pack.group, board: pack.board };
    return this.boardByShareCode(code, userId);
  }

  async joinByShareCode(
    code: string,
    member: { userId: string; username?: string; displayName?: string; avatar?: string },
  ) {
    const pool = await this.ensureSchema();
    const pack = await this.boardByShareCode(code, member.userId);
    if (!pack.group) return pack;
    const userId = String(member.userId || '').trim();
    if (!userId) return { ok: false, error: 'Sign in first', group: pack.group, board: pack.board };
    await pool?.query(
      `INSERT INTO wellness_step_group_members (group_id, member_user_id, username, display_name, avatar)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (group_id, member_user_id) DO UPDATE
       SET username = EXCLUDED.username, display_name = EXCLUDED.display_name`,
      [pack.group.id, userId, member.username || '', friendlyName(member.displayName, member.username) || 'Friend', member.avatar || ''],
    );
    if (pack.group.ownerUserId && !pack.group.members.some((row: any) => sameUser(row.userId, pack.group.ownerUserId))) {
      await pool?.query(
        `INSERT INTO wellness_step_group_members (group_id, member_user_id, username, display_name, avatar)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (group_id, member_user_id) DO NOTHING`,
        [pack.group.id, pack.group.ownerUserId, '', 'Friend', ''],
      );
    }
    await this.setPrefs(userId, { startShareCode: pack.group.shareCode });
    return this.boardByShareCode(code, userId);
  }

  async setMemberPhoto(ownerUserId: string, groupId: string, targetUserId: string, avatar: string) {
    const owned = await this.requireOwnedGroup(ownerUserId, groupId);
    if (!owned) return { ok: false, error: 'Only the group admin can add photos' };
    const target = String(targetUserId || '').trim();
    const photo = String(avatar || '').trim();
    if (!target) return { ok: false, error: 'Pick a member' };
    if (photo && !photo.startsWith('data:image/') && !/^https?:\/\//i.test(photo)) {
      return { ok: false, error: 'Invalid image' };
    }
    if (photo.length > 450000) return { ok: false, error: 'Image too large' };
    const pool = await this.ensureSchema();
    const updated = await pool?.query(
      `UPDATE wellness_step_group_members
       SET avatar = $3
       WHERE group_id = $1 AND member_user_id = $2`,
      [groupId, target, photo],
    );
    if (!updated?.rowCount) return { ok: false, error: 'Member not found' };
    return { ok: true, groupId, userId: target };
  }

  async setMemberPhotoByShareCode(code: string, userId: string, targetUserId: string, avatar: string) {
    const pack = await this.boardByShareCode(code, userId);
    if (!pack.group) return pack;
    if (String(pack.group.ownerUserId) !== String(userId || '').trim()) {
      return { ok: false, error: 'Only the group admin can add photos', group: pack.group, board: pack.board };
    }
    const result = await this.setMemberPhoto(userId, pack.group.id, targetUserId, avatar);
    if (!result.ok) return { ...result, group: pack.group, board: pack.board };
    return this.boardByShareCode(code, userId);
  }

  async getPrefs(userId: string) {
    const pool = await this.ensureSchema();
    const uid = String(userId || '').trim();
    const result = await pool?.query(
      'SELECT start_share_code FROM wellness_user_prefs WHERE user_id = $1',
      [uid],
    );
    return { startShareCode: String(result?.rows?.[0]?.start_share_code || '') };
  }

  async setPrefs(userId: string, patch: { startShareCode?: string | null }) {
    const pool = await this.ensureSchema();
    const uid = String(userId || '').trim();
    const current = await this.getPrefs(uid);
    const startShareCode = patch.startShareCode === undefined
      ? current.startShareCode
      : String(patch.startShareCode || '').trim();
    await pool?.query(
      `INSERT INTO wellness_user_prefs (user_id, start_share_code, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE
       SET start_share_code = EXCLUDED.start_share_code, updated_at = NOW()`,
      [uid, startShareCode || null],
    );
    return this.getPrefs(uid);
  }
}
