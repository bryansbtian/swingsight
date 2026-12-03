import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { requireUser } from '../http.js';

export function registerAnalyticsRoutes(app: FastifyInstance, pool: Pool) {
  app.get('/api/analytics', async (request) => {
    const user = requireUser(request);
    const stats = (
      await pool.query(
        `SELECT count(*)::int AS "totalShots", count(*) FILTER (WHERE s.status='completed')::int AS "completedShots", count(DISTINCT s.session_id)::int AS sessions, count(p.shot_id)::int AS "predictedShots", avg(p.carry_yards) AS "averageCarry", stddev_samp(p.carry_yards) AS "carryStdDev" FROM shots s LEFT JOIN predictions p ON p.shot_id=s.id WHERE s.user_id=$1`,
        [user.id],
      )
    ).rows[0];
    const trends = (
      await pool.query(
        `SELECT to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS date, avg(p.carry_yards) AS "averageCarry", count(*)::int AS count FROM shots s JOIN predictions p ON p.shot_id=s.id WHERE s.user_id=$1 GROUP BY 1 ORDER BY 1 DESC LIMIT 60`,
        [user.id],
      )
    ).rows.reverse();
    return { ...stats, trends };
  });
}
