// AA8-AA11: dashboard metrics, trends, analytics summary and CSV export.
import { Router } from 'express';
import { asyncHandler, audit, badRequest, db, getAuth, sendRaw } from '@nutrivedha/shared';
import { healthSummary } from './monitoring.js';

const TZ = 'Asia/Kolkata';
// Payment and order states counted as successful. Confirm these with the Orders owner (Member 3).
const PAID = `UPPER(p.status) IN ('SUCCESS','PAID','CAPTURED','COMPLETED')`;
const PAID_AT = `COALESCE(p.paid_at, p.created_at)`;
const PEOPLE = `FROM users u JOIN roles r ON r.id = u.role_id WHERE UPPER(r.name) NOT LIKE '%ADMIN%'`;

type Query = Record<string, unknown>;

/** Accepts ?days=30 (frontend), or ?period= / ?range= such as 7d, 30d, 90d, 6m (guide). */
export function parseDays(query: Query): number {
  const raw = String(query.days ?? query.period ?? query.range ?? '7d').toLowerCase();
  const match = /^(\d{1,3})(d|m)?$/.exec(raw);
  const days = match ? Number(match[1]) * (match[2] === 'm' ? 30 : 1) : 0;
  if (days < 1 || days > 366) throw badRequest('Use a period between 1 and 366 days, such as 7d, 30d or 6m.');
  return days;
}

export const changePct = (current: number, previous: number): number =>
  previous === 0 ? 0 : Math.round(((current - previous) / previous) * 1000) / 10;

/** Date buckets in Indian time: daily up to 92 days, monthly beyond. Empty buckets are kept. */
function buckets(days: number) {
  const unit = days > 92 ? 'month' : 'day';
  const count = unit === 'month' ? Math.ceil(days / 30) : days;
  const cte = `WITH b AS (
    SELECT generate_series(
      date_trunc($1::text, NOW() AT TIME ZONE '${TZ}') - ($2::int - 1) * ('1 ' || $1::text)::interval,
      date_trunc($1::text, NOW() AT TIME ZONE '${TZ}'),
      ('1 ' || $1::text)::interval) AS d)`;
  const label = unit === 'month' ? 'Mon YYYY' : 'Mon DD';
  return { cte, params: [unit, count], label };
}

const bucketOf = (column: string) => `date_trunc($1::text, ${column} AT TIME ZONE '${TZ}') = b.d`;

export async function registrationTrends(days: number) {
  const { cte, params, label } = buckets(days);
  return db.many(
    `${cte}
     SELECT to_char(b.d, '${label}') AS date, to_char(b.d, 'YYYY-MM-DD') AS "isoDate",
       COUNT(x.id)::int AS total,
       COUNT(x.id) FILTER (WHERE x.is_active)::int AS active,
       COUNT(x.id) FILTER (WHERE x.role = 'USER')::int AS users,
       COUNT(x.id) FILTER (WHERE x.role = 'DOCTOR')::int AS doctors,
       COUNT(x.id) FILTER (WHERE x.role = 'NUTRITIONIST')::int AS nutritionists,
       COUNT(x.id) FILTER (WHERE x.role IN ('TRAINER','FARMER','DELIVERYPARTNER'))::int AS partners
     FROM b LEFT JOIN (SELECT u.id, u.is_active, u.created_at, UPPER(r.name) AS role ${PEOPLE}) x
       ON ${bucketOf('x.created_at')}
     GROUP BY b.d ORDER BY b.d`,
    params,
  );
}

export async function revenueTrends(days: number) {
  const { cte, params, label } = buckets(days);
  const rows = await db.many(
    `${cte}
     SELECT to_char(b.d, '${label}') AS date, to_char(b.d, 'YYYY-MM-DD') AS "isoDate",
       COALESCE(SUM(p.amount), 0)::float AS revenue, COUNT(p.id)::int AS orders
     FROM b LEFT JOIN payments p ON ${PAID} AND p.currency = 'INR' AND ${bucketOf(PAID_AT)}
     GROUP BY b.d ORDER BY b.d`,
    params,
  );
  return rows.map((row: Record<string, any>) => ({ label: row.date, ...row }));
}

/** Totals for the window of `days` that ended `offset` windows ago. */
async function windowTotals(days: number, offset: number) {
  const inWindow = (column: string) =>
    `${column} >= NOW() - ($1::int * ($2::int + 1)) * INTERVAL '1 day' AND ${column} < NOW() - ($1::int * $2::int) * INTERVAL '1 day'`;
  const row: any = await db.one(
    `SELECT
       (SELECT COUNT(*) ${PEOPLE} AND ${inWindow('u.created_at')})::int AS "newUsers",
       (SELECT COUNT(*) ${PEOPLE} AND UPPER(r.name) <> 'USER' AND ${inWindow('u.created_at')})::int AS "newProviders",
       (SELECT COUNT(*) FROM orders o WHERE ${inWindow('o.created_at')})::int AS orders,
       (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE ${PAID} AND p.currency = 'INR' AND ${inWindow(PAID_AT)})::float AS revenue,
       (SELECT COUNT(*) FROM payments p WHERE ${PAID} AND p.currency = 'INR' AND ${inWindow(PAID_AT)})::int AS "paidOrders"`,
    [days, offset],
  );
  return row as { newUsers: number; newProviders: number; orders: number; revenue: number; paidOrders: number };
}

export async function dashboardMetrics() {
  const row: any = await db.one(
    `SELECT
       (SELECT COUNT(*) ${PEOPLE})::int AS "totalUsers",
       (SELECT COUNT(*) ${PEOPLE} AND u.is_active)::int AS "activeUsers",
       (SELECT COUNT(*) ${PEOPLE} AND NOT u.is_active)::int AS "inactiveUsers",
       (SELECT COUNT(*) ${PEOPLE} AND (u.created_at AT TIME ZONE '${TZ}')::date = (NOW() AT TIME ZONE '${TZ}')::date)::int AS "newRegistrationsToday",
       (SELECT COUNT(*) ${PEOPLE} AND UPPER(r.name) = 'USER')::int AS "totalPatients",
       (SELECT COUNT(*) ${PEOPLE} AND UPPER(r.name) = 'USER' AND u.is_active)::int AS "activePatients",
       (SELECT COUNT(*) FROM doctor_profiles)::int AS "totalDoctors",
       (SELECT COUNT(*) FROM doctor_profiles WHERE verification_status IN ('PENDING','UNDER_REVIEW'))::int AS "pendingDoctorApprovals",
       (SELECT COUNT(*) FROM nutritionist_profiles)::int AS "totalNutritionists",
       (SELECT COUNT(*) ${PEOPLE} AND UPPER(r.name) IN ('TRAINER','FARMER','DELIVERYPARTNER') AND u.is_active)::int AS "activePartners",
       (SELECT COUNT(*) FROM orders)::int AS "totalOrders",
       (SELECT COUNT(*) FROM orders WHERE UPPER(status) = 'PENDING')::int AS "pendingOrders",
       (SELECT COUNT(*) FROM orders WHERE UPPER(status) IN ('DELIVERED','COMPLETED'))::int AS "completedOrders",
       (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE ${PAID} AND p.currency = 'INR')::float AS "totalRevenue"`,
  );
  const [current, previous] = [await windowTotals(30, 0), await windowTotals(30, 1)];
  const growth = changePct(current.newUsers, previous.newUsers);
  return {
    ...row,
    userGrowthPct: growth,
    monthlyGrowth: growth,
    revenueGrowthPct: changePct(current.revenue, previous.revenue),
    ...((await healthSummary()) ?? {
      // No recent health checks yet.
      systemHealthScore: 0,
      activeServicesCount: 0,
      totalServicesCount: 0,
      notAvailable: ['systemHealthScore', 'activeServicesCount', 'totalServicesCount'],
    }),
  };
}

const ACTIVITY = `(SELECT user_id, created_at FROM activity_events WHERE user_id IS NOT NULL
  UNION ALL SELECT user_id, created_at FROM refresh_tokens WHERE user_id IS NOT NULL) a`;

export async function analyticsSummary(days: number) {
  const current = await windowTotals(days, 0);
  const previous = await windowTotals(days, 1);
  const activity: any = await db.one(
    `SELECT
       (SELECT COUNT(DISTINCT user_id) FROM ${ACTIVITY} WHERE created_at >= NOW() - INTERVAL '1 day')::int AS daily,
       (SELECT COUNT(DISTINCT user_id) FROM ${ACTIVITY} WHERE created_at >= NOW() - INTERVAL '30 days')::int AS monthly,
       (SELECT COUNT(DISTINCT user_id) FROM ${ACTIVITY}
         WHERE created_at < NOW() - $1::int * INTERVAL '1 day' AND created_at >= NOW() - 2 * $1::int * INTERVAL '1 day')::int AS earlier,
       (SELECT COUNT(DISTINCT a.user_id) FROM ${ACTIVITY}
         WHERE a.created_at >= NOW() - $1::int * INTERVAL '1 day' AND a.user_id IN (
           SELECT user_id FROM ${ACTIVITY}
            WHERE created_at < NOW() - $1::int * INTERVAL '1 day' AND created_at >= NOW() - 2 * $1::int * INTERVAL '1 day'))::int AS retained,
       (SELECT COUNT(*) FROM ai_requests WHERE request_type IN ('SYMPTOM_SCAN','IMAGE_SCREENING')
         AND created_at >= NOW() - $1::int * INTERVAL '1 day')::int AS scans`,
    [days],
  );
  const doshas = await db.many(
    `SELECT concat_ws('-', primary_dosha, secondary_dosha) AS dosha, COUNT(*)::int AS count
     FROM user_profiles WHERE primary_dosha IS NOT NULL GROUP BY 1 ORDER BY count DESC, dosha LIMIT 10`,
  );
  const sales = await db.many(
    `SELECT c.name AS category, SUM(i.subtotal)::float AS amount
     FROM order_items i JOIN products pr ON pr.id = i.product_id
     JOIN product_categories c ON c.id = pr.category_id
     JOIN payments p ON p.order_id = i.order_id
     WHERE ${PAID} AND ${PAID_AT} >= NOW() - $1::int * INTERVAL '1 day'
     GROUP BY c.name ORDER BY amount DESC`,
    [days],
  );
  const doshaTotal = doshas.reduce((sum: number, row: any) => sum + row.count, 0);
  const salesTotal = sales.reduce((sum: number, row: any) => sum + row.amount, 0);
  const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
  return {
    dailyActiveUsers: activity.daily,
    monthlyActiveUsers: activity.monthly,
    retentionRatePct: share(activity.retained, activity.earlier),
    avgOrderValue: current.paidOrders ? Math.round((current.revenue / current.paidOrders) * 100) / 100 : 0,
    totalAiScans: activity.scans,
    aiDiagnosticAccuracyFeedbackPct: 0,
    popularDoshaDistribution: doshas.map((row: any) => ({ ...row, percentage: share(row.count, doshaTotal) })),
    categorySalesShare: sales.map((row: any) => ({ category: row.category, sharePct: share(row.amount, salesTotal) })),
    totals: current,
    changePct: {
      newUsers: changePct(current.newUsers, previous.newUsers),
      newProviders: changePct(current.newProviders, previous.newProviders),
      orders: changePct(current.orders, previous.orders),
      revenue: changePct(current.revenue, previous.revenue),
    },
    notAvailable: ['aiDiagnosticAccuracyFeedbackPct'], // no feedback data is collected yet
  };
}

/** Quotes a CSV cell and disarms values a spreadsheet would run as a formula. */
export function csvCell(value: unknown): string {
  const text = String(value ?? '');
  const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Daily totals only: no personal or medical data leaves the service. */
export async function exportCsv(days: number): Promise<string> {
  const [people, money] = [await registrationTrends(days), await revenueTrends(days)];
  const header = ['period', 'registrations', 'users', 'doctors', 'nutritionists', 'partners', 'paid_orders', 'revenue_inr'];
  const rows = people.map((p: any, i: number) =>
    [p.isoDate, p.total, p.users, p.doctors, p.nutritionists, p.partners, (money[i] as any).orders, (money[i] as any).revenue]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Mounted inside the admin router, which already requires an admin. */
export function createDashboardRouter(): Router {
  const router = Router();

  router.get('/dashboard/metrics', asyncHandler(async (_req, res) => sendRaw(res, await dashboardMetrics())));
  router.get('/dashboard/registration-trends',
    asyncHandler(async (req, res) => sendRaw(res, await registrationTrends(parseDays(req.query as Query)))));
  router.get('/dashboard/revenue-trends',
    asyncHandler(async (req, res) => sendRaw(res, await revenueTrends(parseDays(req.query as Query)))));
  router.get('/analytics/summary',
    asyncHandler(async (req, res) => sendRaw(res, await analyticsSummary(parseDays(req.query as Query)))));

  router.get('/analytics/export', asyncHandler(async (req, res) => {
    const format = String(req.query.format ?? 'csv').toLowerCase();
    if (format !== 'csv') throw badRequest('Only CSV export is supported.');
    const days = parseDays(req.query as Query);
    const csv = await exportCsv(days);
    const auth = getAuth(req);
    await audit({ actorId: auth.userId, actorRole: auth.role, action: 'ANALYTICS_EXPORT',
      targetType: 'analytics_report', targetId: `${days}d`, description: `Exported ${days}-day report as CSV.` });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nutrivedha-analytics-${days}d.csv"`);
    res.send(csv);
  }));

  return router;
}
