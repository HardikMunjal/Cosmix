import { ForbiddenException, Injectable } from '@nestjs/common';

const { Pool } = require('pg');

const DATABASE_URL = process.env.DATABASE_URL || '';

/** Scoring: intake costs points; a clean day earns points. */
export const HARBOR_SCORING = {
  cgtPerUnit: -10,
  whiskyPer10ml: -1,
  cleanDayBonus: 25,
};

type HarborDay = {
  date: string;
  cgt: number;
  whiskyMl: number;
  note: string;
  points: number;
  cgtPoints: number;
  whiskyPoints: number;
  cleanBonus: number;
  isClean: boolean;
  updatedAt: string;
};

type RangeSum = {
  cgt: number;
  whiskyMl: number;
  points: number;
  daysLogged: number;
  cleanDays: number;
};

type HarborStats = {
  today: HarborDay | null;
  week: RangeSum;
  priorWeek: RangeSum;
  month: RangeSum;
  priorMonth: RangeSum;
  streakCleanDays: number;
  bestCleanStreak: number;
  weeklySeries: Array<{ week: string; label: string; cgt: number; whiskyMl: number; points: number }>;
  dailySeries: Array<{ date: string; cgt: number; whiskyMl: number; points: number }>;
  taperHint: string;
  weekDeltaCgt: number;
  weekDeltaWhisky: number;
  weekDeltaPoints: number;
  scoring: typeof HARBOR_SCORING;
};

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function startOfWeekMonday(d: Date): Date {
  const x = new Date(d);
  x.setHours(12, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function scoreDay(cgt: number, whiskyMl: number) {
  const cgtCount = Math.max(0, Math.round(Number(cgt) || 0));
  const whisky = Math.max(0, Number(whiskyMl) || 0);
  const isClean = cgtCount <= 0 && whisky <= 0;
  const cgtPoints = cgtCount * HARBOR_SCORING.cgtPerUnit;
  const whiskyUnits = Math.ceil(whisky / 10);
  const whiskyPoints = whisky > 0 ? whiskyUnits * HARBOR_SCORING.whiskyPer10ml : 0;
  const cleanBonus = isClean ? HARBOR_SCORING.cleanDayBonus : 0;
  const points = Number((cgtPoints + whiskyPoints + cleanBonus).toFixed(1));
  return { cgt: cgtCount, whiskyMl: Number(whisky.toFixed(1)), points, cgtPoints, whiskyPoints, cleanBonus, isClean };
}

@Injectable()
export class HarborService {
  private pool: any = null;
  private ready: Promise<void> | null = null;

  isAllowedUser(userId: string): boolean {
    const id = String(userId || '').trim().toLowerCase();
    if (!id) return false;
    if (id === 'usr-hardi' || id === 'hardi') return true;
    if (id.endsWith('-hardi')) return true;
    return false;
  }

  assertAllowed(userId: string) {
    if (!this.isAllowedUser(userId)) {
      throw new ForbiddenException('Not available');
    }
  }

  private dbEnabled() {
    return Boolean(DATABASE_URL);
  }

  private async getPool() {
    if (!this.dbEnabled()) return null;
    if (!this.pool) {
      const options: any = { connectionString: DATABASE_URL };
      if (DATABASE_URL.includes('sslmode=') || DATABASE_URL.includes('ssl=true') || DATABASE_URL.includes('rds.amazonaws.com')) {
        options.ssl = { rejectUnauthorized: false };
        options.connectionString = String(DATABASE_URL)
          .replace(/[?&]sslmode=[^&]*/g, '')
          .replace(/[?&]ssl=[^&]*/g, '');
      }
      this.pool = new Pool(options);
    }
    if (!this.ready) {
      this.ready = this.ensureSchema();
    }
    await this.ready;
    return this.pool;
  }

  private async ensureSchema() {
    const pool = this.pool;
    if (!pool) return;
    await pool.query(`
      CREATE TABLE IF NOT EXISTS wellness_harbor_log (
        user_id TEXT NOT NULL,
        day DATE NOT NULL,
        marks INTEGER NOT NULL DEFAULT 0,
        pours_ml DOUBLE PRECISION NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, day)
      );
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS wellness_harbor_log_user_day_idx
        ON wellness_harbor_log (user_id, day DESC);
    `);
  }

  private toIsoDay(value: any): string {
    if (!value) return '';
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return value.toISOString().slice(0, 10);
    }
    const raw = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return raw.slice(0, 10);
  }

  private normalizeDay(raw: any): HarborDay {
    const cgt = Math.max(0, Math.round(Number(raw.marks ?? raw.cgt) || 0));
    const whiskyMl = Math.max(0, Number(raw.pours_ml ?? raw.whiskyMl ?? raw.poursMl) || 0);
    const scored = scoreDay(cgt, whiskyMl);
    return {
      date: this.toIsoDay(raw.day ?? raw.date),
      ...scored,
      note: String(raw.note || '').slice(0, 280),
      updatedAt: raw.updated_at ? new Date(raw.updated_at).toISOString() : new Date().toISOString(),
    };
  }

  async listDays(userId: string, days = 120): Promise<HarborDay[]> {
    this.assertAllowed(userId);
    const pool = await this.getPool();
    if (!pool) return [];
    const since = isoDate(addDays(new Date(), -Math.max(14, Number(days) || 120)));
    const result = await pool.query(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, marks, pours_ml, note, updated_at
       FROM wellness_harbor_log
       WHERE user_id = $1 AND day >= $2::date
       ORDER BY day DESC`,
      [userId, since],
    );
    return (result.rows || []).map((row: any) => this.normalizeDay(row));
  }

  async upsertDay(
    userId: string,
    body: {
      date?: string;
      cgt?: number;
      whiskyMl?: number;
      marks?: number;
      poursMl?: number;
      note?: string;
    },
  ): Promise<HarborDay> {
    this.assertAllowed(userId);
    const pool = await this.getPool();
    if (!pool) throw new Error('Harbor storage unavailable');

    const date = String(body.date || isoDate(new Date())).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date');

    const cgt = Math.max(0, Math.min(200, Math.round(Number(body.cgt ?? body.marks) || 0)));
    const whiskyMl = Math.max(
      0,
      Math.min(5000, Math.round((Number(body.whiskyMl ?? body.poursMl) || 0) * 10) / 10),
    );
    const note = String(body.note || '').slice(0, 280);

    const result = await pool.query(
      `INSERT INTO wellness_harbor_log (user_id, day, marks, pours_ml, note, updated_at)
       VALUES ($1, $2::date, $3, $4, $5, NOW())
       ON CONFLICT (user_id, day) DO UPDATE SET
         marks = EXCLUDED.marks,
         pours_ml = EXCLUDED.pours_ml,
         note = EXCLUDED.note,
         updated_at = NOW()
       RETURNING to_char(day, 'YYYY-MM-DD') AS day, marks, pours_ml, note, updated_at`,
      [userId, date, cgt, whiskyMl, note],
    );
    return this.normalizeDay(result.rows[0]);
  }

  async deleteDay(userId: string, date: string): Promise<{ ok: boolean }> {
    this.assertAllowed(userId);
    const pool = await this.getPool();
    if (!pool) return { ok: false };
    const day = String(date || '').slice(0, 10);
    await pool.query(`DELETE FROM wellness_harbor_log WHERE user_id = $1 AND day = $2::date`, [userId, day]);
    return { ok: true };
  }

  private sumRange(byDate: Map<string, HarborDay>, from: string, to: string): RangeSum {
    let cgt = 0;
    let whiskyMl = 0;
    let points = 0;
    let daysLogged = 0;
    let cleanDays = 0;
    const cursor = new Date(`${from}T12:00:00`);
    const end = new Date(`${to}T12:00:00`);
    while (cursor <= end) {
      const key = isoDate(cursor);
      const row = byDate.get(key);
      if (row) {
        daysLogged += 1;
        cgt += row.cgt;
        whiskyMl += row.whiskyMl;
        points += row.points;
        if (row.isClean) cleanDays += 1;
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    return {
      cgt,
      whiskyMl: Number(whiskyMl.toFixed(1)),
      points: Number(points.toFixed(1)),
      daysLogged,
      cleanDays,
    };
  }

  private buildTaperHint(week: RangeSum, prior: RangeSum, streak: number): string {
    if (streak >= 7) return `Clean streak: ${streak} days. Keep stacking +${HARBOR_SCORING.cleanDayBonus} point days.`;
    if (week.points > prior.points) return 'Points are up vs last week — fewer hits, more clean days.';
    if (week.cgt === 0 && week.whiskyMl === 0) return 'This week is clean so far. Protect the streak.';
    if (week.cgt < prior.cgt || week.whiskyMl < prior.whiskyMl) {
      return 'Intake is lower than last week. Aim for one more clean day.';
    }
    const cgtTarget = Math.max(0, week.cgt - 1);
    const whiskyTarget = Math.max(0, Number((week.whiskyMl * 0.85).toFixed(0)));
    return `Next week aim: CGT ≤ ${cgtTarget}, whisky ≤ ${whiskyTarget} ml.`;
  }

  async getSnapshot(userId: string): Promise<{ allowed: true; days: HarborDay[]; stats: HarborStats }> {
    this.assertAllowed(userId);
    const days = await this.listDays(userId, 180);
    const byDate = new Map(days.map((d) => [d.date, d]));
    const today = isoDate(new Date());
    const weekStart = isoDate(startOfWeekMonday(new Date()));
    const weekEnd = today;
    const priorWeekEnd = isoDate(addDays(new Date(`${weekStart}T12:00:00`), -1));
    const priorWeekStart = isoDate(addDays(new Date(`${weekStart}T12:00:00`), -7));

    const monthStart = `${today.slice(0, 7)}-01`;
    const priorMonthDate = addDays(new Date(`${monthStart}T12:00:00`), -1);
    const priorMonthKey = isoDate(priorMonthDate).slice(0, 7);
    const priorMonthStart = `${priorMonthKey}-01`;
    const priorMonthEnd = isoDate(priorMonthDate);

    const week = this.sumRange(byDate, weekStart, weekEnd);
    const priorWeek = this.sumRange(byDate, priorWeekStart, priorWeekEnd);
    const month = this.sumRange(byDate, monthStart, today);
    const priorMonth = this.sumRange(byDate, priorMonthStart, priorMonthEnd);

    let streakCleanDays = 0;
    for (let i = 0; i < 400; i += 1) {
      const key = isoDate(addDays(new Date(), -i));
      const row = byDate.get(key);
      if (!row) break;
      if (row.isClean) streakCleanDays += 1;
      else break;
    }

    let bestCleanStreak = 0;
    let run = 0;
    const chronological = [...days].sort((a, b) => a.date.localeCompare(b.date));
    chronological.forEach((row) => {
      if (row.isClean) {
        run += 1;
        bestCleanStreak = Math.max(bestCleanStreak, run);
      } else {
        run = 0;
      }
    });

    const weeklySeries: HarborStats['weeklySeries'] = [];
    const monday = startOfWeekMonday(new Date());
    for (let w = 11; w >= 0; w -= 1) {
      const start = addDays(monday, -7 * w);
      const end = addDays(start, 6);
      const key = isoDate(start);
      const sum = this.sumRange(byDate, key, isoDate(end > new Date() ? new Date() : end));
      weeklySeries.push({
        week: key,
        label: start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        cgt: sum.cgt,
        whiskyMl: sum.whiskyMl,
        points: sum.points,
      });
    }

    const dailySeries: HarborStats['dailySeries'] = [];
    for (let i = 27; i >= 0; i -= 1) {
      const key = isoDate(addDays(new Date(), -i));
      const row = byDate.get(key);
      dailySeries.push({
        date: key,
        cgt: row?.cgt || 0,
        whiskyMl: row?.whiskyMl || 0,
        points: row?.points || 0,
      });
    }

    const stats: HarborStats = {
      today: byDate.get(today) || null,
      week,
      priorWeek,
      month,
      priorMonth,
      streakCleanDays,
      bestCleanStreak,
      weeklySeries,
      dailySeries,
      taperHint: this.buildTaperHint(week, priorWeek, streakCleanDays),
      weekDeltaCgt: week.cgt - priorWeek.cgt,
      weekDeltaWhisky: Number((week.whiskyMl - priorWeek.whiskyMl).toFixed(1)),
      weekDeltaPoints: Number((week.points - priorWeek.points).toFixed(1)),
      scoring: HARBOR_SCORING,
    };

    return { allowed: true, days, stats };
  }
}
