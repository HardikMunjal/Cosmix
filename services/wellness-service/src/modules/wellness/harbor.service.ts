import { ForbiddenException, Injectable } from '@nestjs/common';

const { Pool } = require('pg');

const DATABASE_URL = process.env.DATABASE_URL || '';

type HarborDay = {
  date: string;
  marks: number;
  poursMl: number;
  note: string;
  updatedAt: string;
};

type HarborStats = {
  today: HarborDay | null;
  week: { marks: number; poursMl: number; daysLogged: number; clearDays: number };
  priorWeek: { marks: number; poursMl: number };
  month: { marks: number; poursMl: number; daysLogged: number; clearDays: number };
  priorMonth: { marks: number; poursMl: number };
  streakClearDays: number;
  bestClearStreak: number;
  weeklySeries: Array<{ week: string; label: string; marks: number; poursMl: number }>;
  dailySeries: Array<{ date: string; marks: number; poursMl: number }>;
  taperHint: string;
  weekDeltaMarks: number;
  weekDeltaPours: number;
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

@Injectable()
export class HarborService {
  private pool: any = null;
  private ready: Promise<void> | null = null;

  isAllowedUser(userId: string): boolean {
    const id = String(userId || '').trim().toLowerCase();
    if (!id) return false;
    if (id === 'usr-hardi' || id === 'hardi') return true;
    // Legacy numeric ids that still map to Hardi's account username in auth.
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
    return {
      date: this.toIsoDay(raw.day ?? raw.date),
      marks: Math.max(0, Math.round(Number(raw.marks) || 0)),
      poursMl: Math.max(0, Number(raw.pours_ml ?? raw.poursMl) || 0),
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
    body: { date?: string; marks?: number; poursMl?: number; note?: string },
  ): Promise<HarborDay> {
    this.assertAllowed(userId);
    const pool = await this.getPool();
    if (!pool) throw new Error('Harbor storage unavailable');

    const date = String(body.date || isoDate(new Date())).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date');

    const marks = Math.max(0, Math.min(200, Math.round(Number(body.marks) || 0)));
    const poursMl = Math.max(0, Math.min(5000, Math.round((Number(body.poursMl) || 0) * 10) / 10));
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
      [userId, date, marks, poursMl, note],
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

  private sumRange(byDate: Map<string, HarborDay>, from: string, to: string) {
    let marks = 0;
    let poursMl = 0;
    let daysLogged = 0;
    let clearDays = 0;
    const cursor = new Date(`${from}T12:00:00`);
    const end = new Date(`${to}T12:00:00`);
    while (cursor <= end) {
      const key = isoDate(cursor);
      const row = byDate.get(key);
      if (row) {
        daysLogged += 1;
        marks += row.marks;
        poursMl += row.poursMl;
        if (row.marks <= 0 && row.poursMl <= 0) clearDays += 1;
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    return { marks, poursMl: Number(poursMl.toFixed(1)), daysLogged, clearDays };
  }

  private buildTaperHint(weekMarks: number, priorMarks: number, weekPours: number, priorPours: number, streak: number): string {
    if (streak >= 7) return `Clear streak: ${streak} days. Keep the harbor quiet.`;
    if (weekMarks < priorMarks || weekPours < priorPours) {
      return 'Drift is down vs last week — lock in one quieter day next.';
    }
    if (weekMarks === 0 && weekPours === 0) return 'This week is clear so far. Protect the streak.';
    const markTarget = Math.max(0, weekMarks - 1);
    const pourTarget = Math.max(0, Number((weekPours * 0.85).toFixed(0)));
    return `Next week aim: marks ≤ ${markTarget}, pours ≤ ${pourTarget} ml. Small cuts compound.`;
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

    let streakClearDays = 0;
    for (let i = 0; i < 400; i += 1) {
      const key = isoDate(addDays(new Date(), -i));
      const row = byDate.get(key);
      if (!row) {
        if (i === 0) break;
        break;
      }
      if (row.marks <= 0 && row.poursMl <= 0) streakClearDays += 1;
      else break;
    }

    let bestClearStreak = 0;
    let run = 0;
    const chronological = [...days].sort((a, b) => a.date.localeCompare(b.date));
    chronological.forEach((row) => {
      if (row.marks <= 0 && row.poursMl <= 0) {
        run += 1;
        bestClearStreak = Math.max(bestClearStreak, run);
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
        marks: sum.marks,
        poursMl: sum.poursMl,
      });
    }

    const dailySeries: HarborStats['dailySeries'] = [];
    for (let i = 27; i >= 0; i -= 1) {
      const key = isoDate(addDays(new Date(), -i));
      const row = byDate.get(key);
      dailySeries.push({
        date: key,
        marks: row?.marks || 0,
        poursMl: row?.poursMl || 0,
      });
    }

    const stats: HarborStats = {
      today: byDate.get(today) || null,
      week,
      priorWeek: { marks: priorWeek.marks, poursMl: priorWeek.poursMl },
      month,
      priorMonth: { marks: priorMonth.marks, poursMl: priorMonth.poursMl },
      streakClearDays,
      bestClearStreak,
      weeklySeries,
      dailySeries,
      taperHint: this.buildTaperHint(week.marks, priorWeek.marks, week.poursMl, priorWeek.poursMl, streakClearDays),
      weekDeltaMarks: week.marks - priorWeek.marks,
      weekDeltaPours: Number((week.poursMl - priorWeek.poursMl).toFixed(1)),
    };

    return { allowed: true, days, stats };
  }
}
